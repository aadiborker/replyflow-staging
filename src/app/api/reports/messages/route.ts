import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import {
  applyBroadcastAggregates,
  rangeToIsoBounds,
  tallyByCategoryFromAgg,
  tallyOutboundStatusesFromAgg,
} from "@/lib/reports/message-volume";

/**
 * GET /api/reports/messages?from=DD/MM/YYYY&to=DD/MM/YYYY
 *
 * Outbound (agent + bot + broadcasts) message counts for the account in the
 * inclusive date range, plus Marketing / Utility / Authentication / Session split.
 * Admin+ only. Message tallies come from SQL aggregates (not a 50k row scan).
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole("admin");
    const url = new URL(request.url);
    const fromParam = url.searchParams.get("from") ?? "";
    const toParam = url.searchParams.get("to") ?? "";

    const bounds = rangeToIsoBounds(fromParam, toParam);
    if (!bounds.ok) {
      return NextResponse.json(
        { error: bounds.error, code: "bad_request" },
        { status: 400 },
      );
    }

    const { data: templates, error: tplError } = await supabase
      .from("message_templates")
      .select("name, category")
      .eq("account_id", accountId);

    if (tplError) {
      console.error("[reports/messages] templates:", tplError);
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

    const { data: aggRows, error: aggError } = await supabase.rpc(
      "report_outbound_message_agg",
      {
        p_account_id: accountId,
        p_from: bounds.fromIso,
        p_to: bounds.toIso,
      },
    );

    if (aggError) {
      console.error("[reports/messages] agg:", aggError);
      return NextResponse.json(
        { error: "Failed to load messages", code: "internal" },
        { status: 500 },
      );
    }

    const normalized = ((aggRows ?? []) as Array<{
      status: string | null;
      template_name: string | null;
      cnt: number | string;
    }>).map((row) => ({
      status: row.status,
      template_name: row.template_name,
      cnt: Number(row.cnt) || 0,
    }));

    const counts = tallyOutboundStatusesFromAgg(normalized);
    const by_category = tallyByCategoryFromAgg(normalized, categoryByName);

    const { data: broadcasts, error: bcError } = await supabase
      .from("broadcasts")
      .select(
        "template_name, sent_count, delivered_count, read_count, failed_count, created_at",
      )
      .eq("account_id", accountId)
      .in("status", ["sent", "failed", "sending"])
      .gte("created_at", bounds.fromIso)
      .lte("created_at", bounds.toIso);

    if (bcError) {
      console.error("[reports/messages] broadcasts:", bcError);
      return NextResponse.json(
        { error: "Failed to load broadcasts", code: "internal" },
        { status: 500 },
      );
    }

    applyBroadcastAggregates(
      counts,
      by_category,
      broadcasts ?? [],
      categoryByName,
    );

    return NextResponse.json({
      data: {
        from: bounds.from,
        to: bounds.to,
        from_iso: bounds.fromIso,
        to_iso: bounds.toIso,
        truncated: false,
        counts,
        by_category,
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
