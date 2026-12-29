"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { CircleDollarSign } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toIsoDateLocal } from "@/lib/reports/date-range";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { MessageCostEstimate } from "@/lib/whatsapp/pricing-estimate";
import { useAuth } from "@/hooks/use-auth";
import {
  formatExportTimestamp,
  ReportExportButtons,
} from "@/components/reports/report-export-buttons";

type ResultState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: MessageCostEstimate }
  | {
      status: "error";
      message: string;
      code?: string;
      data?: MessageCostEstimate;
    };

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

function formatCount(n: number): string {
  return new Intl.NumberFormat(undefined).format(n);
}

export function MessageCostCard() {
  const t = useTranslations("Reports");
  const { account } = useAuth();
  const [from, setFrom] = useState(() => {
    const now = new Date();
    return toIsoDateLocal(new Date(now.getFullYear(), now.getMonth(), 1));
  });
  const [to, setTo] = useState(() => toIsoDateLocal(new Date()));
  const [state, setState] = useState<ResultState>({ status: "idle" });
  const rangeInverted = Boolean(from && to && from > to);
  const rangeReady = Boolean(from && to && !rangeInverted);

  const run = useCallback(async () => {
    if (!rangeReady) return;
    setState({ status: "loading" });
    try {
      const params = new URLSearchParams({ from, to });
      const res = await fetch(`/api/reports/message-cost?${params}`, {
        cache: "no-store",
      });
      const body = (await res.json()) as {
        data?: MessageCostEstimate;
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        setState({
          status: "error",
          message: body.error || t("costError"),
          code: body.code,
          data: body.data,
        });
        return;
      }
      if (!body.data) {
        setState({ status: "error", message: t("costError") });
        return;
      }
      setState({ status: "success", data: body.data });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setState({
        status: "error",
        message: `${t("costError")}: ${detail}`,
      });
    }
  }, [from, to, rangeReady, t]);

  const data =
    state.status === "success"
      ? state.data
      : state.status === "error"
        ? state.data
        : undefined;

  return (
    <Card className="h-full">
      <CardHeader className="space-y-1.5">
        <CardTitle className="flex items-center gap-2 text-base">
          <CircleDollarSign className="h-4 w-4 text-muted-foreground" />
          {t("costTitle")}
        </CardTitle>
        <CardDescription>{t("costDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <fieldset disabled={state.status === "loading"} className="grid flex-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cost-from">{t("costFrom")}</Label>
              <Input id="cost-from" type="date" value={from} onChange={(event) => {
                setFrom(event.target.value);
                setState({ status: "idle" });
              }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cost-to">{t("costTo")}</Label>
              <Input id="cost-to" type="date" value={to} onChange={(event) => {
                setTo(event.target.value);
                setState({ status: "idle" });
              }} />
            </div>
          </fieldset>
          <Button
            type="button"
            onClick={() => void run()}
            disabled={state.status === "loading" || !rangeReady}
          >
            {state.status === "loading" ? t("volumeLoading") : t("costRun")}
          </Button>
        </div>
        {rangeInverted && (
          <p className="text-xs text-destructive">{t("costRangeOrder")}</p>
        )}
        <p className="text-xs text-muted-foreground">{t("costDateHint")}</p>

        {state.status === "idle" && (
          <p className="text-sm text-muted-foreground">{t("costIdle")}</p>
        )}

        {state.status === "error" && !data && (
          <div className="rounded-lg border border-border bg-muted/40 p-4">
            <p className="text-sm text-foreground">{state.message}</p>
            {state.code === "whatsapp_not_configured" && (
              <p className="mt-1 text-xs text-muted-foreground">
                {t("balanceNotConfiguredHint")}
              </p>
            )}
            {state.code === "meta_permission" && (
              <p className="mt-1 text-xs text-muted-foreground">
                {t("costPermissionHint")}
              </p>
            )}
          </div>
        )}

        {data && (
          <div className="space-y-4">
            {state.status === "error" && (
              <p className="text-sm text-muted-foreground">{state.message}</p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <CategoryBlock
                title={t("costMarketing")}
                unitLabel={t("costPerMessage")}
                unit={formatMoney(data.marketing.unit_cost, data.currency)}
                countLabel={t("costDelivered")}
                count={formatCount(data.marketing.message_count)}
                estimateLabel={t("costEstimated")}
                estimate={formatMoney(
                  data.marketing.estimated_cost,
                  data.currency,
                )}
              />
              <CategoryBlock
                title={t("costUtility")}
                unitLabel={t("costPerMessage")}
                unit={formatMoney(data.utility.unit_cost, data.currency)}
                countLabel={t("costDelivered")}
                count={formatCount(data.utility.message_count)}
                estimateLabel={t("costEstimated")}
                estimate={formatMoney(
                  data.utility.estimated_cost,
                  data.currency,
                )}
              />
            </div>
            <div className="rounded-lg border border-border bg-muted/30 p-4">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {t("costTotal")}
              </p>
              <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                {formatMoney(data.estimated_total, data.currency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("costTotalHint")}
              </p>
              {data.used_rate_card_fallback && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("costRateCardFallback")}
                </p>
              )}
            </div>
            <ReportExportButtons
              disabled={false}
              fileStem={`message-cost-${data.from}-to-${data.to}`}
              sheetName="Message cost"
              title={t("costTitle")}
              subtitle={t("volumeRangeLabel", {
                from: data.from,
                to: data.to,
              })}
              headers={[
                t("templateMessagesColCategory"),
                t("costPerMessage"),
                t("costDelivered"),
                t("costEstimated"),
              ]}
              rows={[
                [
                  t("costMarketing"),
                  data.marketing.unit_cost == null
                    ? ""
                    : data.marketing.unit_cost.toFixed(4),
                  String(data.marketing.message_count),
                  data.marketing.estimated_cost == null
                    ? ""
                    : data.marketing.estimated_cost.toFixed(2),
                ],
                [
                  t("costUtility"),
                  data.utility.unit_cost == null
                    ? ""
                    : data.utility.unit_cost.toFixed(4),
                  String(data.utility.message_count),
                  data.utility.estimated_cost == null
                    ? ""
                    : data.utility.estimated_cost.toFixed(2),
                ],
                [
                  t("costTotal"),
                  "",
                  String(
                    data.marketing.message_count + data.utility.message_count,
                  ),
                  data.estimated_total == null
                    ? ""
                    : data.estimated_total.toFixed(2),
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
                    from: data.from,
                    to: data.to,
                  }),
                },
                {
                  label: t("exportPdfGeneratedAt"),
                  value: formatExportTimestamp(),
                },
                {
                  label: t("costTotal"),
                  value: formatMoney(data.estimated_total, data.currency),
                },
              ]}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CategoryBlock(props: {
  title: string;
  unitLabel: string;
  unit: string;
  countLabel: string;
  count: string;
  estimateLabel: string;
  estimate: string;
}) {
  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
      <p className="text-sm font-medium text-foreground">{props.title}</p>
      <div>
        <p className="text-xs text-muted-foreground">{props.unitLabel}</p>
        <p className="text-lg font-semibold text-foreground">{props.unit}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-xs text-muted-foreground">{props.countLabel}</p>
          <p className="text-sm font-medium text-foreground">{props.count}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{props.estimateLabel}</p>
          <p className="text-sm font-medium text-foreground">{props.estimate}</p>
        </div>
      </div>
    </div>
  );
}
