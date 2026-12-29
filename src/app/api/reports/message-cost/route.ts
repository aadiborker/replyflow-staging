import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { decrypt } from "@/lib/whatsapp/encryption";
import {
  broadcastDeliveredByCategory,
  monthRangeToIsoBounds,
  monthToIsoBounds,
  normalizeTemplateCategory,
  rangeToIsoBounds,
} from "@/lib/reports/message-volume";
import {
  PricingEstimateError,
  assembleMessageCostEstimate,
  resolveCategoryRates,
} from "@/lib/whatsapp/pricing-estimate";

/**
 * GET /api/reports/message-cost?from=2026-09-05&to=2026-10-12
 * GET /api/reports/message-cost?month=9&year=2026
 * GET /api/reports/message-cost?fromMonth=8&fromYear=2026&toMonth=10&toYear=2026
 *
 * Meta unit rates (marketing / utility) × local delivered counts
 * for an inclusive date range.
 * Admin+ only. Never returns the access token.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole("admin");
    const url = new URL(request.url);
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const fromMonthRaw = url.searchParams.get("fromMonth");
    const fromYearRaw = url.searchParams.get("fromYear");
    const toMonthRaw = url.searchParams.get("toMonth");
    const toYearRaw = url.searchParams.get("toYear");
    const bounds =
      from !== null || to !== null
        ? rangeToIsoBounds(
            (from ?? "").replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1"),
            (to ?? "").replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1"),
          )
        : fromMonthRaw != null &&
            fromYearRaw != null &&
            toMonthRaw != null &&
            toYearRaw != null
          ? monthRangeToIsoBounds(
              Number(fromYearRaw),
              Number(fromMonthRaw),
              Number(toYearRaw),
              Number(toMonthRaw),
            )
          : monthToIsoBounds(
              Number(url.searchParams.get("year")),
              Number(url.searchParams.get("month")),
            );
    if (!bounds.ok) {
      return NextResponse.json(
        { error: bounds.error, code: "bad_request" },
        { status: 400 },
      );
    }

    const { data: config, error: configError } = await supabase
      .from("whatsapp_config")
      .select("waba_id, access_token")
      .eq("account_id", accountId)
      .maybeSingle();

    if (configError) {
      console.error("[reports/message-cost] config:", configError);
      return NextResponse.json(
        { error: "Failed to load WhatsApp configuration", code: "internal" },
        { status: 500 },
      );
    }

    if (!config?.waba_id || !config.access_token) {
      return NextResponse.json(
        {
          error:
            "WhatsApp is not fully configured. Add WABA ID and access token in Settings → WhatsApp.",
          code: "whatsapp_not_configured",
        },
        { status: 400 },
      );
    }

    let accessToken: string;
    try {
      accessToken = decrypt(config.access_token);
    } catch (err) {
      console.error("[reports/message-cost] token decrypt failed:", err);
      return NextResponse.json(
        {
          error:
            "Stored access token cannot be decrypted. Re-save the WhatsApp token in Settings.",
          code: "token_decrypt_failed",
        },
        { status: 400 },
      );
    }

    const { data: templates, error: tplError } = await supabase
      .from("message_templates")
      .select("name, category")
      .eq("account_id", accountId);

    if (tplError) {
      console.error("[reports/message-cost] templates:", tplError);
      return NextResponse.json(
        { error: "Failed to load templates", code: "internal" },
        { status: 500 },
      );
    }

    const categoryByName = new Map<string, string>();
    for (const row of templates ?? []) {
      const name = row.name as string;
      if (!categoryByName.has(name) && row.category) {
        categoryByName.set(name, row.category as string);
      }
    }

    let marketingCount = 0;
    let utilityCount = 0;

    const { data: deliveredAgg, error: msgError } = await supabase.rpc(
      "report_outbound_delivered_by_template",
      {
        p_account_id: accountId,
        p_from: bounds.fromIso,
        p_to: bounds.toIso,
      },
    );

    if (msgError) {
      console.error("[reports/message-cost] messages:", msgError);
      return NextResponse.json(
        { error: "Failed to load messages", code: "internal" },
        { status: 500 },
      );
    }

    for (const row of (deliveredAgg ?? []) as Array<{
      template_name: string | null;
      cnt: number | string;
    }>) {
      const n = Number(row.cnt) || 0;
      const name = row.template_name?.trim() || null;
      const key = normalizeTemplateCategory(
        name ? (categoryByName.get(name) ?? null) : null,
        Boolean(name),
      );
      if (key === "Marketing") marketingCount += n;
      else if (key === "Utility") utilityCount += n;
    }

    const { data: broadcasts, error: bcError } = await supabase
      .from("broadcasts")
      .select(
        "template_name, sent_count, delivered_count, read_count, failed_count",
      )
      .eq("account_id", accountId)
      .in("status", ["sent", "failed", "sending"])
      .gte("created_at", bounds.fromIso)
      .lte("created_at", bounds.toIso);

    if (bcError) {
      console.error("[reports/message-cost] broadcasts:", bcError);
      return NextResponse.json(
        { error: "Failed to load broadcasts", code: "internal" },
        { status: 500 },
      );
    }

    const bcDelivered = broadcastDeliveredByCategory(
      broadcasts ?? [],
      categoryByName,
    );
    marketingCount += bcDelivered.marketing;
    utilityCount += bcDelivered.utility;

    const startSec = Math.floor(new Date(bounds.fromIso).getTime() / 1000);
    const endSec = Math.floor(new Date(bounds.toIso).getTime() / 1000);

    const { rates, currency, source, used_rate_card_fallback } =
      await resolveCategoryRates({
        accessToken,
        wabaId: config.waba_id,
        startSec,
        endSec,
      });

    const data = assembleMessageCostEstimate({
      currency,
      from: bounds.from,
      to: bounds.to,
      rates,
      marketingCount,
      utilityCount,
      source,
      used_rate_card_fallback,
    });

    if (
      data.marketing.unit_cost == null &&
      data.utility.unit_cost == null
    ) {
      return NextResponse.json(
        {
          error:
            "No Marketing/Utility per-message rate available for this account. Meta cost analytics may be blocked, and no matching rate card fallback applied.",
          code: "no_pricing_data",
          data,
        },
        { status: 404 },
      );
    }

    return NextResponse.json({ data });
  } catch (err) {
    if (
      err instanceof PricingEstimateError ||
      (typeof err === "object" &&
        err !== null &&
        "code" in err &&
        "message" in err &&
        (err as { name?: string }).name === "PricingEstimateError")
    ) {
      const e = err as PricingEstimateError;
      console.error("[reports/message-cost] Meta/upstream:", e.code, e.message);
      const status =
        e.code === "meta_permission"
          ? 403
          : e.code === "no_pricing_data"
            ? 404
            : 422;
      return NextResponse.json(
        { error: e.message, code: e.code },
        { status },
      );
    }
    return toErrorResponse(err);
  }
}
