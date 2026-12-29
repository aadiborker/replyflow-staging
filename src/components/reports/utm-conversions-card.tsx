"use client";

import { useCallback, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth";
import { ReportDateRange } from "@/components/reports/report-date-range";
import type { IsoDateRange } from "@/lib/reports/date-range";
import {
  formatExportTimestamp,
  ReportExportButtons,
} from "@/components/reports/report-export-buttons";

type CampaignRow = {
  campaign: string;
  clicks: number;
  orders: number;
  revenue: number;
  currency: string | null;
  sources: string[];
};

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "success";
      from: string;
      to: string;
      total_clicks: number;
      total_orders: number;
      total_revenue: number;
      currency: string | null;
      campaigns: CampaignRow[];
    };

function formatCount(n: number): string {
  return new Intl.NumberFormat(undefined).format(n);
}

function formatMoney(amount: number, currency: string | null): string {
  if (!Number.isFinite(amount)) return "—";
  if (!currency) return formatCount(amount);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const fromDate = new Date(now);
  fromDate.setUTCDate(fromDate.getUTCDate() - 29);
  return { from: fromDate.toISOString().slice(0, 10), to };
}

export function UtmConversionsCard() {
  const t = useTranslations("Reports");
  const { account } = useAuth();
  const initial = useMemo(() => defaultRange(), []);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [state, setState] = useState<State>({ status: "idle" });

  const load = useCallback(async (range?: IsoDateRange) => {
    const fromDay = range?.from ?? from;
    const toDay = range?.to ?? to;
    setState({ status: "loading" });
    try {
      const params = new URLSearchParams({ from: fromDay, to: toDay });
      const res = await fetch(`/api/reports/utm-conversions?${params}`, {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        from?: string;
        to?: string;
        total_clicks?: number;
        total_orders?: number;
        total_revenue?: number;
        currency?: string | null;
        campaigns?: CampaignRow[];
      };
      if (!res.ok) {
        setState({
          status: "error",
          message: json.error || t("utmConversionsError"),
        });
        return;
      }
      setState({
        status: "success",
        from: json.from ?? fromDay,
        to: json.to ?? toDay,
        total_clicks: json.total_clicks ?? 0,
        total_orders: json.total_orders ?? 0,
        total_revenue: json.total_revenue ?? 0,
        currency: json.currency ?? null,
        campaigns: json.campaigns ?? [],
      });
    } catch {
      setState({ status: "error", message: t("utmConversionsError") });
    }
  }, [from, to, t]);

  return (
    <Card className="h-full">
      <CardHeader className="space-y-1">
        <CardTitle>{t("utmConversionsTitle")}</CardTitle>
        <CardDescription>{t("utmConversionsDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ReportDateRange
          idPrefix="utm"
          from={from}
          to={to}
          loading={state.status === "loading"}
          runLabel={t("utmConversionsRun")}
          onChange={(range) => {
            setFrom(range.from);
            setTo(range.to);
          }}
          onApply={(range) => void load(range)}
        />

        {state.status === "idle" && (
          <p className="text-sm text-muted-foreground">
            {t("utmConversionsIdle")}
          </p>
        )}
        {state.status === "error" && (
          <p className="text-sm text-destructive">{state.message}</p>
        )}
        {state.status === "success" && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">
                  {t("utmConversionsTotalClicks")}
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">
                  {formatCount(state.total_clicks)}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">
                  {t("utmConversionsTotalOrders")}
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">
                  {formatCount(state.total_orders)}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">
                  {t("utmConversionsTotalRevenue")}
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">
                  {formatMoney(state.total_revenue, state.currency)}
                </p>
              </div>
            </div>

            {state.campaigns.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("utmConversionsEmpty")}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">
                        {t("utmConversionsColCampaign")}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {t("utmConversionsColClicks")}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {t("utmConversionsColOrders")}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {t("utmConversionsColRevenue")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.campaigns.map((row) => (
                      <tr
                        key={row.campaign}
                        className="border-t border-border"
                      >
                        <td className="px-3 py-2">
                          <div className="break-words font-medium">
                            {row.campaign}
                          </div>
                          {row.sources.length > 0 ? (
                            <div className="break-words text-xs text-muted-foreground">
                              {row.sources.join(" · ")}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatCount(row.clicks)}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatCount(row.orders)}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatMoney(
                            row.revenue,
                            row.currency || state.currency,
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <ReportExportButtons
              disabled={state.campaigns.length === 0}
              fileStem={`utm-conversions-${state.from}-to-${state.to}`}
              sheetName="UTM conversions"
              title={t("utmConversionsTitle")}
              subtitle={t("volumeRangeLabel", {
                from: state.from,
                to: state.to,
              })}
              headers={[
                t("utmConversionsColCampaign"),
                t("utmConversionsColClicks"),
                t("utmConversionsColOrders"),
                t("utmConversionsColRevenue"),
              ]}
              rows={[
                ...state.campaigns.map((row) => [
                  row.sources.length
                    ? `${row.campaign} (${row.sources.join(", ")})`
                    : row.campaign,
                  String(row.clicks),
                  String(row.orders),
                  row.revenue.toFixed(2),
                ]),
                [
                  t("exportTotal"),
                  String(state.total_clicks),
                  String(state.total_orders),
                  state.total_revenue.toFixed(2),
                ],
              ]}
              meta={[
                {
                  label: t("exportPdfCompany"),
                  value: account?.name?.trim() || "—",
                },
                {
                  label: t("exportPdfPeriod"),
                  value: t("volumeRangeLabel", {
                    from: state.from,
                    to: state.to,
                  }),
                },
                {
                  label: t("exportPdfGeneratedAt"),
                  value: formatExportTimestamp(),
                },
                {
                  label: t("utmConversionsTotalClicks"),
                  value: formatCount(state.total_clicks),
                },
                {
                  label: t("utmConversionsTotalOrders"),
                  value: formatCount(state.total_orders),
                },
                {
                  label: t("utmConversionsTotalRevenue"),
                  value: formatMoney(state.total_revenue, state.currency),
                },
              ]}
            />
            <p className="text-xs text-muted-foreground">
              {t("utmConversionsHint")}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
