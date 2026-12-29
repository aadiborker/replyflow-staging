"use client";

import { useCallback, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/hooks/use-auth";
import { ReportDateRange } from "@/components/reports/report-date-range";
import type { IsoDateRange } from "@/lib/reports/date-range";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  formatExportTimestamp,
  ReportExportButtons,
} from "@/components/reports/report-export-buttons";

type TemplateRow = {
  template_name: string;
  category: string | null;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  messages: number;
  unit_cost: number | null;
  estimated_cost: number | null;
};

type Totals = {
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  messages: number;
  estimated_cost: number | null;
};

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "success";
      from: string;
      to: string;
      currency: string;
      company_name: string | null;
      used_rate_card_fallback: boolean;
      rows: TemplateRow[];
      totals: Totals;
    };

function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const fromDate = new Date(now);
  fromDate.setUTCDate(fromDate.getUTCDate() - 29);
  return { from: fromDate.toISOString().slice(0, 10), to };
}

function formatCount(n: number): string {
  return new Intl.NumberFormat(undefined).format(n);
}

function formatMoney(amount: number | null, currency: string): string {
  if (amount == null || !Number.isFinite(amount)) return "—";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function exportMatrix(
  rows: TemplateRow[],
  totals: Totals,
  currency: string,
  labels: {
    template: string;
    category: string;
    messages: string;
    sent: string;
    delivered: string;
    read: string;
    failed: string;
    unitCost: string;
    cost: string;
    total: string;
  },
): { headers: string[]; cells: string[][] } {
  const headers = [
    labels.template,
    labels.category,
    labels.messages,
    labels.sent,
    labels.delivered,
    labels.read,
    labels.failed,
    `${labels.unitCost} (${currency})`,
    `${labels.cost} (${currency})`,
  ];
  const cells = rows.map((row) => [
    row.template_name,
    row.category ?? "",
    String(row.messages),
    String(row.sent),
    String(row.delivered),
    String(row.read),
    String(row.failed),
    row.unit_cost == null ? "" : row.unit_cost.toFixed(4),
    row.estimated_cost == null ? "" : row.estimated_cost.toFixed(2),
  ]);
  cells.push([
    labels.total,
    "",
    String(totals.messages),
    String(totals.sent),
    String(totals.delivered),
    String(totals.read),
    String(totals.failed),
    "",
    totals.estimated_cost == null ? "" : totals.estimated_cost.toFixed(2),
  ]);
  return { headers, cells };
}

export function TemplateMessagesCard() {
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
      const res = await fetch(`/api/reports/template-messages?${params}`, {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        from?: string;
        to?: string;
        currency?: string;
        company_name?: string | null;
        used_rate_card_fallback?: boolean;
        rows?: TemplateRow[];
        totals?: Totals;
      };
      if (!res.ok) {
        setState({
          status: "error",
          message: json.error || t("templateMessagesError"),
        });
        return;
      }
      setState({
        status: "success",
        from: json.from ?? fromDay,
        to: json.to ?? toDay,
        currency: json.currency ?? "INR",
        company_name: json.company_name ?? null,
        used_rate_card_fallback: Boolean(json.used_rate_card_fallback),
        rows: json.rows ?? [],
        totals: json.totals ?? {
          sent: 0,
          delivered: 0,
          read: 0,
          failed: 0,
          messages: 0,
          estimated_cost: null,
        },
      });
    } catch {
      setState({ status: "error", message: t("templateMessagesError") });
    }
  }, [from, to, t]);

  const exportLabels = useMemo(
    () => ({
      template: t("templateMessagesColTemplate"),
      category: t("templateMessagesColCategory"),
      messages: t("templateMessagesColMessages"),
      sent: t("templateMessagesColSent"),
      delivered: t("templateMessagesColDelivered"),
      read: t("templateMessagesColRead"),
      failed: t("templateMessagesColFailed"),
      unitCost: t("templateMessagesColUnitCost"),
      cost: t("templateMessagesColCost"),
      total: t("templateMessagesTotal"),
    }),
    [t],
  );

  const exportTable = state.status === "success"
    ? exportMatrix(state.rows, state.totals, state.currency, exportLabels)
    : null;

  const fileStem =
    state.status === "success"
      ? `template-messages-report-${state.from}-to-${state.to}`
      : "template-messages-report";

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1">
          <CardTitle>{t("templateMessagesTitle")}</CardTitle>
          <CardDescription>{t("templateMessagesDescription")}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <ReportDateRange
          idPrefix="tpl"
          from={from}
          to={to}
          loading={state.status === "loading"}
          runLabel={t("templateMessagesRun")}
          onChange={(range) => {
            setFrom(range.from);
            setTo(range.to);
          }}
          onApply={(range) => void load(range)}
        />

        {state.status === "idle" && (
          <p className="text-sm text-muted-foreground">
            {t("templateMessagesIdle")}
          </p>
        )}
        {state.status === "error" && (
          <p className="text-sm text-destructive">{state.message}</p>
        )}
        {state.status === "success" && exportTable && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">
                  {t("templateMessagesColMessages")}
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {formatCount(state.totals.messages)}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">
                  {t("templateMessagesColDelivered")}
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {formatCount(state.totals.delivered)}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">
                  {t("templateMessagesColCost")}
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {formatMoney(state.totals.estimated_cost, state.currency)}
                </p>
              </div>
            </div>

            {state.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("templateMessagesEmpty")}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">
                        {t("templateMessagesColTemplate")}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {t("templateMessagesColCategory")}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {t("templateMessagesColMessages")}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {t("templateMessagesColSent")}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {t("templateMessagesColDelivered")}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {t("templateMessagesColRead")}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {t("templateMessagesColFailed")}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {t("templateMessagesColCost")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.rows.map((row) => (
                      <tr
                        key={row.template_name}
                        className="border-t border-border"
                      >
                        <td className="px-3 py-2 font-medium">
                          {row.template_name}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {row.category ?? "—"}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatCount(row.messages)}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatCount(row.sent)}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatCount(row.delivered)}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatCount(row.read)}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatCount(row.failed)}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatMoney(row.estimated_cost, state.currency)}
                        </td>
                      </tr>
                    ))}
                    <tr className="border-t border-border bg-muted/30 font-medium">
                      <td className="px-3 py-2" colSpan={2}>
                        {t("templateMessagesTotal")}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatCount(state.totals.messages)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatCount(state.totals.sent)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatCount(state.totals.delivered)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatCount(state.totals.read)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatCount(state.totals.failed)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatMoney(
                          state.totals.estimated_cost,
                          state.currency,
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            <ReportExportButtons
              disabled={state.rows.length === 0}
              fileStem={fileStem}
              sheetName="Template messages"
              title={t("templateMessagesTitle")}
              subtitle={t("volumeRangeLabel", {
                from: state.from,
                to: state.to,
              })}
              headers={exportTable.headers}
              rows={exportTable.cells}
              meta={[
                {
                  label: t("exportPdfCompany"),
                  value:
                    state.company_name?.trim() ||
                    account?.name?.trim() ||
                    "—",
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
                  label: t("templateMessagesPdfCurrency"),
                  value: state.currency,
                },
                {
                  label: t("templateMessagesPdfTotalMessages"),
                  value: formatCount(state.totals.messages),
                },
                {
                  label: t("templateMessagesPdfTotalDelivered"),
                  value: formatCount(state.totals.delivered),
                },
                {
                  label: t("templateMessagesPdfTotalCost"),
                  value: formatMoney(
                    state.totals.estimated_cost,
                    state.currency,
                  ),
                },
                {
                  label: t("templateMessagesPdfRateSource"),
                  value: state.used_rate_card_fallback
                    ? t("templateMessagesPdfRateCard")
                    : t("templateMessagesPdfRateMeta"),
                },
              ]}
            />

            <p className="text-xs text-muted-foreground">
              {state.used_rate_card_fallback
                ? t("costRateCardFallback")
                : t("templateMessagesHint")}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
