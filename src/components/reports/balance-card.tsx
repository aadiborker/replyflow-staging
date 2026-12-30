"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { format } from "date-fns";
import { RefreshCw, Wallet } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { BillingBalance } from "@/lib/whatsapp/billing-balance";

type ResultState =
  | { status: "loading" }
  | { status: "success"; data: BillingBalance }
  | { status: "error"; message: string; code?: string };

function formatMoney(amount: string, currency: string): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return `${amount} ${currency}`;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${amount} ${currency}`;
  }
}

export function BalanceCard() {
  const t = useTranslations("Reports");
  const [state, setState] = useState<ResultState>({ status: "loading" });

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const res = await fetch("/api/meta/billing-balance", {
        cache: "no-store",
      });
      const raw = await res.text();
      let body: {
        data?: BillingBalance;
        error?: string;
        code?: string;
      } = {};
      try {
        body = raw ? (JSON.parse(raw) as typeof body) : {};
      } catch {
        setState({
          status: "error",
          message: `${t("balanceError")} (HTTP ${res.status}${raw ? `: ${raw.slice(0, 160)}` : ""})`,
          code: "bad_response",
        });
        return;
      }
      if (!res.ok || !body.data) {
        setState({
          status: "error",
          message:
            body.error ||
            `${t("balanceError")} (HTTP ${res.status})`,
          code: body.code,
        });
        return;
      }
      setState({ status: "success", data: body.data });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setState({
        status: "error",
        message: `${t("balanceError")}: ${detail}`,
      });
    }
  }, [t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Refresh this card when its loader changes.
    void load();
  }, [load]);

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="h-4 w-4 text-muted-foreground" />
            {t("balanceTitle")}
          </CardTitle>
          <CardDescription>{t("balanceDescription")}</CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void load()}
          disabled={state.status === "loading"}
        >
          <RefreshCw
            className={`mr-1.5 h-3.5 w-3.5 ${state.status === "loading" ? "animate-spin" : ""}`}
          />
          {t("balanceRefresh")}
        </Button>
      </CardHeader>
      <CardContent>
        {state.status === "loading" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="h-20 animate-pulse rounded-lg bg-muted" />
            <div className="h-20 animate-pulse rounded-lg bg-muted" />
          </div>
        )}

        {state.status === "error" && (
          <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-4">
            <p className="text-sm text-foreground">{state.message}</p>
            {state.code && (
              <p className="font-mono text-xs text-muted-foreground">
                {state.code}
              </p>
            )}
            {state.code === "whatsapp_not_configured" && (
              <p className="text-xs text-muted-foreground">
                {t("balanceNotConfiguredHint")}
              </p>
            )}
            {(state.code === "meta_permission" ||
              state.code === "token_decrypt_failed") && (
              <p className="text-xs text-muted-foreground">
                {t("balancePermissionHint")}
              </p>
            )}
            {state.code === "meta_bsp_required" && (
              <p className="text-xs text-muted-foreground">
                {t("balanceBspHint")}
              </p>
            )}
            {state.code === "no_credit_line" && (
              <p className="text-xs text-muted-foreground">
                {t("balanceNoCreditHint")}
              </p>
            )}
            <a
              href="https://business.facebook.com/billing_hub/payment_activity"
              target="_blank"
              rel="noreferrer"
              className="inline-block text-xs font-medium text-primary-text underline-offset-2 hover:underline"
            >
              {t("balanceViewInMeta")}
            </a>
          </div>
        )}

        {state.status === "success" && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-muted/30 p-4">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {t("balanceAvailable")}
                </p>
                <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  {formatMoney(state.data.amount, state.data.currency)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-4">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {t("balanceUsed")}
                </p>
                <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  {state.data.amount_used != null
                    ? formatMoney(state.data.amount_used, state.data.currency)
                    : t("balanceUsedUnknown")}
                </p>
              </div>
            </div>
            {state.data.max_balance != null && (
              <p className="text-xs text-muted-foreground">
                {t("balanceLimit", {
                  amount: formatMoney(
                    state.data.max_balance,
                    state.data.currency,
                  ),
                })}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {t("balanceUpdated", {
                  time: format(new Date(state.data.fetched_at), "PPpp"),
                })}
              </p>
              <a
                href="https://business.facebook.com/billing_hub/payment_activity"
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-primary-text underline-offset-2 hover:underline"
              >
                {t("balanceViewInMeta")}
              </a>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
