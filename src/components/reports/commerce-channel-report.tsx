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
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { ReportDateRange } from "@/components/reports/report-date-range";
import type { IsoDateRange } from "@/lib/reports/date-range";
import {
  formatExportTimestamp,
  ReportExportButtons,
} from "@/components/reports/report-export-buttons";
import type { CommerceChannelId } from "@/lib/reports/commerce-channels";
import { PRIMARY_COMMERCE_CHANNELS } from "@/lib/reports/commerce-channels";

type ChannelRow = {
  id: CommerceChannelId;
  clicks: number;
  orders: number;
  revenue: number;
  currency: string | null;
};

type DetailRow = {
  channel: CommerceChannelId;
  key: string;
  label: string;
  clicks: number;
  orders: number;
  revenue: number;
  currency: string | null;
};

type FilterId = "all" | CommerceChannelId;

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
      channels: ChannelRow[];
      details: DetailRow[];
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

function channelLabel(
  id: CommerceChannelId,
  t: ReturnType<typeof useTranslations<"Reports">>,
): string {
  switch (id) {
    case "shop":
      return t("commerceChannelShop");
    case "abandoned_cart":
      return t("commerceChannelAbandoned");
    case "payment_failed":
      return t("commerceChannelPaymentFailed");
    default:
      return t("commerceChannelOther");
  }
}

export function CommerceChannelReport() {
  const t = useTranslations("Reports");
  const { account } = useAuth();
  const initial = useMemo(() => defaultRange(), []);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [filter, setFilter] = useState<FilterId>("all");
  const [state, setState] = useState<State>({ status: "idle" });

  const load = useCallback(
    async (range?: IsoDateRange) => {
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
          channels?: ChannelRow[];
          details?: DetailRow[];
        };
        if (!res.ok) {
          setState({
            status: "error",
            message: json.error || t("commerceReportError"),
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
          channels: json.channels ?? [],
          details: json.details ?? [],
        });
      } catch {
        setState({ status: "error", message: t("commerceReportError") });
      }
    },
    [from, to, t],
  );

  const visibleChannels = useMemo(() => {
    if (state.status !== "success") return [];
    if (filter === "all") {
      return state.channels.filter(
        (c) =>
          PRIMARY_COMMERCE_CHANNELS.includes(c.id) ||
          c.clicks > 0 ||
          c.orders > 0,
      );
    }
    return state.channels.filter((c) => c.id === filter);
  }, [state, filter]);

  const visibleDetails = useMemo(() => {
    if (state.status !== "success" || filter === "all") return [];
    return state.details.filter((d) => d.channel === filter);
  }, [state, filter]);

  const showProductTable = filter !== "all";

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle>{t("commerceReportTitle")}</CardTitle>
        <CardDescription>{t("commerceReportDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ReportDateRange
          idPrefix="commerce"
          from={from}
          to={to}
          loading={state.status === "loading"}
          runLabel={t("commerceReportRun")}
          onChange={(range) => {
            setFrom(range.from);
            setTo(range.to);
          }}
          onApply={(range) => void load(range)}
        />

        {state.status === "idle" ? (
          <p className="text-sm text-muted-foreground">
            {t("commerceReportIdle")}
          </p>
        ) : null}
        {state.status === "error" ? (
          <p className="text-sm text-destructive">{state.message}</p>
        ) : null}

        {state.status === "success" ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">
                  {t("commerceReportTotalClicks")}
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">
                  {formatCount(state.total_clicks)}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">
                  {t("commerceReportTotalOrders")}
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">
                  {formatCount(state.total_orders)}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">
                  {t("commerceReportTotalRevenue")}
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">
                  {formatMoney(state.total_revenue, state.currency)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  "all",
                  "shop",
                  "abandoned_cart",
                  "payment_failed",
                ] as FilterId[]
              ).map((id) => (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant={filter === id ? "default" : "outline"}
                  onClick={() => setFilter(id)}
                >
                  {id === "all"
                    ? t("commerceChannelAll")
                    : channelLabel(id, t)}
                </Button>
              ))}
            </div>

            {filter === "all" ? (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">
                        {t("commerceColChannel")}
                      </th>
                      <th className="px-3 py-2.5 font-medium">
                        {t("commerceColClicks")}
                      </th>
                      <th className="px-3 py-2.5 font-medium">
                        {t("commerceColOrders")}
                      </th>
                      <th className="px-3 py-2.5 font-medium">
                        {t("commerceColRevenue")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleChannels.map((row) => (
                      <tr
                        key={row.id}
                        className="border-t border-border"
                      >
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            className="font-medium text-foreground hover:underline"
                            onClick={() => setFilter(row.id)}
                          >
                            {channelLabel(row.id, t)}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {formatCount(row.clicks)}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {formatCount(row.orders)}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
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
            ) : null}

            {showProductTable ? (
              visibleDetails.length === 0 &&
              visibleChannels.every(
                (c) => c.clicks === 0 && c.orders === 0,
              ) ? (
                <p className="text-sm text-muted-foreground">
                  {t("commerceReportEmptyChannel")}
                </p>
              ) : (
                <div className="space-y-3">
                  {visibleChannels.map((row) => (
                    <div
                      key={row.id}
                      className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-3"
                    >
                      <div>
                        <p className="text-xs text-muted-foreground">
                          {t("commerceColClicks")}
                        </p>
                        <p className="text-lg font-semibold tabular-nums">
                          {formatCount(row.clicks)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">
                          {t("commerceColOrders")}
                        </p>
                        <p className="text-lg font-semibold tabular-nums">
                          {formatCount(row.orders)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">
                          {t("commerceColRevenue")}
                        </p>
                        <p className="text-lg font-semibold tabular-nums">
                          {formatMoney(
                            row.revenue,
                            row.currency || state.currency,
                          )}
                        </p>
                      </div>
                    </div>
                  ))}

                  {visibleDetails.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t("commerceReportNoProducts")}
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-border">
                      <table className="w-full text-sm">
                        <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                          <tr>
                            <th className="px-3 py-2.5 font-medium">
                              {t("commerceColProduct")}
                            </th>
                            <th className="px-3 py-2.5 font-medium">
                              {t("commerceColClicks")}
                            </th>
                            <th className="px-3 py-2.5 font-medium">
                              {t("commerceColOrders")}
                            </th>
                            <th className="px-3 py-2.5 font-medium">
                              {t("commerceColRevenue")}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleDetails.map((row) => (
                            <tr
                              key={`${row.channel}-${row.key}`}
                              className="border-t border-border"
                            >
                              <td className="px-3 py-2.5">
                                <div className="break-words font-medium">
                                  {row.label}
                                </div>
                                {row.key !== row.label ? (
                                  <div className="break-words text-xs text-muted-foreground">
                                    {row.key}
                                  </div>
                                ) : null}
                              </td>
                              <td className="px-3 py-2.5 tabular-nums">
                                {formatCount(row.clicks)}
                              </td>
                              <td className="px-3 py-2.5 tabular-nums">
                                {formatCount(row.orders)}
                              </td>
                              <td className="px-3 py-2.5 tabular-nums">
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
                </div>
              )
            ) : null}

            <ReportExportButtons
              disabled={
                state.total_clicks === 0 && state.total_orders === 0
              }
              fileStem={`whatsapp-commerce-${state.from}-to-${state.to}`}
              sheetName="WhatsApp commerce"
              title={t("commerceReportTitle")}
              subtitle={t("volumeRangeLabel", {
                from: state.from,
                to: state.to,
              })}
              headers={[
                t("commerceColChannel"),
                t("commerceColProduct"),
                t("commerceColClicks"),
                t("commerceColOrders"),
                t("commerceColRevenue"),
              ]}
              rows={[
                ...state.channels.map((row) => [
                  channelLabel(row.id, t),
                  "",
                  String(row.clicks),
                  String(row.orders),
                  row.revenue.toFixed(2),
                ]),
                ...state.details.map((row) => [
                  channelLabel(row.channel, t),
                  row.label,
                  String(row.clicks),
                  String(row.orders),
                  row.revenue.toFixed(2),
                ]),
                [
                  t("exportTotal"),
                  "",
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
              ]}
            />

            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("commerceReportHint")}
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
