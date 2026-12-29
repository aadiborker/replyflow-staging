import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { decrypt } from "@/lib/whatsapp/encryption";
import {
  emptyCategoryRate,
  resolveCategoryRates,
} from "@/lib/whatsapp/pricing-estimate";
import type { CategoryRate, PricingCategory } from "@/lib/whatsapp/pricing-estimate";
import {
  aggregateTemplateStatusCounts,
  applyTemplateCosts,
  buildTemplateMessageReport,
  mergeTemplateMetrics,
} from "@/lib/reports/template-messages";

function dayBounds(fromParam: string, toParam: string): {
  fromDay: string;
  toDay: string;
  fromIso: string;
  toIso: string;
} {
  const now = new Date();
  const defaultTo = now.toISOString().slice(0, 10);
  const defaultFromDate = new Date(now);
  defaultFromDate.setUTCDate(defaultFromDate.getUTCDate() - 29);
  const defaultFrom = defaultFromDate.toISOString().slice(0, 10);
  const fromDay = /^\d{4}-\d{2}-\d{2}$/.test(fromParam) ? fromParam : defaultFrom;
  const toDay = /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : defaultTo;
  return {
    fromDay,
    toDay,
    fromIso: `${fromDay}T00:00:00.000Z`,
    toIso: `${toDay}T23:59:59.999Z`,
  };
}

/**
 * GET /api/reports/template-messages?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Per-template send counts + estimated cost. Uses SQL aggregates for
 * inbox template messages and for broadcast recipients not already
 * counted as inbox rows (matched on WhatsApp message id).
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId, account } = await requireRole("admin");
    const url = new URL(request.url);
    const bounds = dayBounds(
      url.searchParams.get("from")?.trim() || "",
      url.searchParams.get("to")?.trim() || "",
    );
    if (bounds.toDay < bounds.fromDay) {
      return NextResponse.json(
        { error: "End date must be on or after the start date.", code: "bad_request" },
        { status: 400 },
      );
    }

    const [templatesRes, messagesAgg, recipientsAgg, configRes] =
      await Promise.all([
        supabase
          .from("message_templates")
          .select("name, category")
          .eq("account_id", accountId),
        supabase.rpc("report_template_message_status_agg", {
          p_account_id: accountId,
          p_from: bounds.fromIso,
          p_to: bounds.toIso,
        }),
        supabase.rpc("report_template_broadcast_recipient_agg", {
          p_account_id: accountId,
          p_from: bounds.fromIso,
          p_to: bounds.toIso,
        }),
        supabase
          .from("whatsapp_config")
          .select("waba_id, access_token")
          .eq("account_id", accountId)
          .maybeSingle(),
      ]);

    if (templatesRes.error) {
      console.error("[reports/template-messages] templates:", templatesRes.error);
      return NextResponse.json(
        { error: "Failed to load templates", code: "internal" },
        { status: 500 },
      );
    }
    if (messagesAgg.error) {
      console.error("[reports/template-messages] messages:", messagesAgg.error);
      return NextResponse.json(
        { error: "Failed to load messages", code: "internal" },
        { status: 500 },
      );
    }
    if (recipientsAgg.error) {
      console.error("[reports/template-messages] recipients:", recipientsAgg.error);
      return NextResponse.json(
        { error: "Failed to load broadcast recipients", code: "internal" },
        { status: 500 },
      );
    }

    const categoryByName = new Map<string, string>();
    for (const row of templatesRes.data ?? []) {
      const name = row.name as string;
      if (name && !categoryByName.has(name) && row.category) {
        categoryByName.set(name, row.category as string);
      }
    }

    const toStatusRows = (
      rows: Array<{
        template_name: string | null;
        status: string | null;
        cnt: number | string;
      }> | null,
    ) =>
      (rows ?? [])
        .map((row) => ({
          templateName: (row.template_name ?? "").trim(),
          status: row.status,
          cnt: Number(row.cnt) || 0,
        }))
        .filter((row) => row.templateName);

    const inboxMetrics = aggregateTemplateStatusCounts(
      toStatusRows(
        messagesAgg.data as Array<{
          template_name: string | null;
          status: string | null;
          cnt: number | string;
        }> | null,
      ),
    );
    const broadcastMetrics = aggregateTemplateStatusCounts(
      toStatusRows(
        recipientsAgg.data as Array<{
          template_name: string | null;
          status: string | null;
          cnt: number | string;
        }> | null,
      ),
    );
    const metrics = mergeTemplateMetrics(inboxMetrics, broadcastMetrics);

    let rates: Record<PricingCategory, CategoryRate> = {
      MARKETING: emptyCategoryRate(),
      UTILITY: emptyCategoryRate(),
    };
    let currency = "INR";
    let usedRateCardFallback = false;

    const config = configRes.data;
    if (config?.waba_id && config.access_token) {
      try {
        const accessToken = decrypt(config.access_token);
        const startSec = Math.floor(new Date(bounds.fromIso).getTime() / 1000);
        const endSec = Math.floor(new Date(bounds.toIso).getTime() / 1000);
        const resolved = await resolveCategoryRates({
          accessToken,
          wabaId: config.waba_id,
          startSec,
          endSec,
        });
        rates = resolved.rates;
        currency = resolved.currency;
        usedRateCardFallback = resolved.used_rate_card_fallback;
      } catch (err) {
        console.warn(
          "[reports/template-messages] rates unavailable:",
          err instanceof Error ? err.message : err,
        );
      }
    }

    const rows = applyTemplateCosts(metrics, categoryByName, rates);
    const report = buildTemplateMessageReport({
      from: bounds.fromDay,
      to: bounds.toDay,
      currency,
      usedRateCardFallback,
      rows,
    });

    return NextResponse.json({
      company_name: account.name,
      from: report.from,
      to: report.to,
      currency: report.currency,
      used_rate_card_fallback: report.usedRateCardFallback,
      rows: report.rows.map((row) => ({
        template_name: row.templateName,
        category: row.category,
        sent: row.sent,
        delivered: row.delivered,
        read: row.read,
        failed: row.failed,
        messages: row.messages,
        unit_cost: row.unitCost,
        estimated_cost: row.estimatedCost,
      })),
      totals: {
        sent: report.totals.sent,
        delivered: report.totals.delivered,
        read: report.totals.read,
        failed: report.totals.failed,
        messages: report.totals.messages,
        estimated_cost: report.totals.estimatedCost,
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
