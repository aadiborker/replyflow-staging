"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/hooks/use-auth";
import { ReportDateRange } from "@/components/reports/report-date-range";
import type { IsoDateRange } from "@/lib/reports/date-range";
import {
  formatExportTimestamp,
  ReportExportButtons,
} from "@/components/reports/report-export-buttons";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  CATEGORY_KEYS,
  formatDdMmYyyy,
  parseDdMmYyyy,
  type CategoryBreakdown,
  type OutboundMessageCounts,
  type TemplateCategoryKey,
} from "@/lib/reports/message-volume";

type ResultState =
  | { status: "idle" }
  | { status: "loading" }
  | {
      status: "success";
      from: string;
      to: string;
      truncated: boolean;
      counts: OutboundMessageCounts;
      by_category: CategoryBreakdown;
    }
  | { status: "error"; message: string };

/** Calendar input value: YYYY-MM-DD */
function toIsoDateInput(ddMmYyyy: string): string {
  const p = parseDdMmYyyy(ddMmYyyy);
  if (!p) return "";
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

function fromIsoDateInput(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return "";
  return formatDdMmYyyy(Number(m[1]), Number(m[2]), Number(m[3]));
}

function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const to = formatDdMmYyyy(
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate(),
  );
  const weekAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
  const from = formatDdMmYyyy(
    weekAgo.getFullYear(),
    weekAgo.getMonth() + 1,
    weekAgo.getDate(),
  );
  return { from, to };
}

function formatCount(n: number): string {
  return new Intl.NumberFormat(undefined).format(n);
}

const CATEGORY_LABEL_KEY: Record<TemplateCategoryKey, string> = {
  Marketing: "categoryMarketing",
  Utility: "categoryUtility",
  Authentication: "categoryAuthentication",
  Session: "categorySession",
  Unknown: "categoryUnknown",
};

const CATEGORY_HINT_KEY: Record<TemplateCategoryKey, string> = {
  Marketing: "categoryMarketingHint",
  Utility: "categoryUtilityHint",
  Authentication: "categoryAuthenticationHint",
  Session: "categorySessionHint",
  Unknown: "categoryUnknownHint",
};

export function MessageVolumeCard() {
  const t = useTranslations("Reports");
  const { account } = useAuth();
  const defaults = defaultRange();
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const [state, setState] = useState<ResultState>({ status: "idle" });

  const run = useCallback(async (range?: IsoDateRange) => {
    const fromDay = range ? fromIsoDateInput(range.from) : from;
    const toDay = range ? fromIsoDateInput(range.to) : to;
    setState({ status: "loading" });
    try {
      const params = new URLSearchParams({ from: fromDay, to: toDay });
      const res = await fetch(`/api/reports/messages?${params}`, {
        cache: "no-store",
      });
      const body = (await res.json()) as {
        data?: {
          from: string;
          to: string;
          truncated: boolean;
          counts: OutboundMessageCounts;
          by_category: CategoryBreakdown;
        };
        error?: string;
      };
      if (!res.ok || !body.data) {
        setState({
          status: "error",
          message: body.error || t("volumeError"),
        });
        return;
      }
      setState({
        status: "success",
        from: body.data.from,
        to: body.data.to,
        truncated: body.data.truncated,
        counts: body.data.counts,
        by_category: body.data.by_category,
      });
    } catch (err) {
      setState({
        status: "error",
        message: err instanceof Error ? err.message : t("volumeError"),
      });
    }
  }, [from, to, t]);

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{t("volumeTitle")}</CardTitle>
        <CardDescription>{t("volumeDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <ReportDateRange
          idPrefix="volume"
          from={toIsoDateInput(from)}
          to={toIsoDateInput(to)}
          loading={state.status === "loading"}
          runLabel={t("volumeRun")}
          onChange={(range) => {
            setFrom(fromIsoDateInput(range.from));
            setTo(fromIsoDateInput(range.to));
          }}
          onApply={(range) => void run(range)}
        />
        <p id="reports-date-hint" className="text-xs text-muted-foreground">
          {t("volumeDateHint")}
        </p>

        {state.status === "error" ? (
          <p className="text-sm text-destructive">{state.message}</p>
        ) : null}

        {state.status === "success" ? (
          <div className="space-y-6">
            <p className="text-sm text-muted-foreground">
              {t("volumeRangeLabel", { from: state.from, to: state.to })}
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Metric
                label={t("volumeTotal")}
                hint={t("volumeTotalHint")}
                value={formatCount(state.counts.total)}
                emphasize
              />
              <Metric
                label={t("volumeDelivered")}
                hint={t("volumeDeliveredHint")}
                value={formatCount(state.counts.delivered_or_read)}
                emphasize
              />
              <Metric
                label={t("volumeSent")}
                hint={t("volumeSentHint")}
                value={formatCount(state.counts.sent)}
              />
              <Metric
                label={t("volumeDeliveredOnly")}
                hint={t("volumeDeliveredOnlyHint")}
                value={formatCount(state.counts.delivered)}
              />
              <Metric
                label={t("volumeRead")}
                hint={t("volumeReadHint")}
                value={formatCount(state.counts.read)}
              />
              <Metric
                label={t("volumeFailed")}
                hint={t("volumeFailedHint")}
                value={formatCount(state.counts.failed)}
              />
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-medium text-foreground">
                {t("categoryTitle")}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("categoryDescription")}
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {CATEGORY_KEYS.filter(
                  (key) => state.by_category[key].total > 0 || key === "Marketing" || key === "Utility",
                ).map((key) => {
                  const bucket = state.by_category[key];
                  return (
                    <div
                      key={key}
                      className="rounded-lg border border-border bg-muted/30 px-3 py-3"
                    >
                      <p className="text-xs text-muted-foreground">
                        {t(CATEGORY_LABEL_KEY[key])}
                      </p>
                      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                        {formatCount(bucket.total)}
                      </p>
                      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                        {t(CATEGORY_HINT_KEY[key])}
                      </p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {t("categoryDeliveredLine", {
                          count: formatCount(bucket.delivered_or_read),
                        })}
                        {" · "}
                        {t("categoryFailedLine", {
                          count: formatCount(bucket.failed),
                        })}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            <ReportExportButtons
              disabled={false}
              fileStem={`message-volume-${state.from.replace(/\//g, "-")}-to-${state.to.replace(/\//g, "-")}`}
              sheetName="Message volume"
              title={t("volumeTitle")}
              subtitle={t("volumeRangeLabel", {
                from: state.from,
                to: state.to,
              })}
              headers={[
                t("exportColName"),
                t("volumeTotal"),
                t("volumeDeliveredOnly"),
                t("volumeFailed"),
              ]}
              rows={[
                [
                  t("volumeTotal"),
                  String(state.counts.total),
                  String(state.counts.delivered_or_read),
                  String(state.counts.failed),
                ],
                [
                  t("volumeSent"),
                  String(state.counts.sent),
                  "",
                  "",
                ],
                [
                  t("volumeDeliveredOnly"),
                  String(state.counts.delivered),
                  "",
                  "",
                ],
                [t("volumeRead"), String(state.counts.read), "", ""],
                ...CATEGORY_KEYS.filter(
                  (key) =>
                    state.by_category[key].total > 0 ||
                    key === "Marketing" ||
                    key === "Utility",
                ).map((key) => [
                  t(CATEGORY_LABEL_KEY[key]),
                  String(state.by_category[key].total),
                  String(state.by_category[key].delivered_or_read),
                  String(state.by_category[key].failed),
                ]),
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
                  label: t("volumeTotal"),
                  value: formatCount(state.counts.total),
                },
                {
                  label: t("volumeDelivered"),
                  value: formatCount(state.counts.delivered_or_read),
                },
              ]}
            />

            {state.truncated ? (
              <p className="text-xs text-amber-600">
                {t("volumeTruncated")}
              </p>
            ) : null}
          </div>
        ) : null}

        {state.status === "idle" ? (
          <p className="text-sm text-muted-foreground">{t("volumeIdle")}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Metric({
  label,
  hint,
  value,
  emphasize,
}: {
  label: string;
  hint: string;
  value: string;
  emphasize?: boolean;
}) {
  return (
    <div
      className={
        emphasize
          ? "rounded-lg border border-primary/30 bg-primary/5 px-3 py-3"
          : "rounded-lg border border-border bg-muted/30 px-3 py-3"
      }
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
        {value}
      </p>
      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}
