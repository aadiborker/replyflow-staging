'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, MousePointerClick, RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatCurrency } from '@/lib/currency';
import { useAuth } from '@/hooks/use-auth';

type RecoveryTotals = {
  tagged_orders?: number;
  revenue_by_currency?: Record<string, number> | null;
  recovered_count: number;
  recovered_revenue: number;
  reminders_sent: number;
  pending: number;
  complete_order_clicks: number;
};

type RecoveryRow = {
  id: string;
  phone: string | null;
  email: string | null;
  customer_name: string | null;
  recovered_total: number | string | null;
  currency?: string | null;
  products: string | null;
  recovered_at: string | null;
};

type SentRow = {
  id: string;
  phone: string | null;
  email: string | null;
  customer_name: string | null;
  cart_total: number | string | null;
  currency?: string | null;
  products: string | null;
  sent_at: string | null;
};

type ListMode = 'recovered' | 'sent';

function displayPhone(phone: string | null): string {
  if (!phone?.trim()) return '—';
  return phone.trim();
}

function formatCount(n: number): string {
  return new Intl.NumberFormat(undefined).format(n);
}

function StatTile({
  label,
  value,
  hint,
  active,
  clickable,
  accent,
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  active?: boolean;
  clickable?: boolean;
  accent?: boolean;
  onClick?: () => void;
}) {
  const className = cn(
    'flex min-h-[88px] w-full flex-col justify-between rounded-lg border px-3.5 py-3 text-left transition-colors',
    accent
      ? 'border-primary/30 bg-primary-soft/40'
      : 'border-border bg-background',
    clickable &&
      'cursor-pointer hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    active && 'border-primary bg-primary-soft/60 ring-1 ring-primary/30'
  );

  const body = (
    <>
      <p className="text-muted-foreground text-xs leading-snug font-medium">
        {label}
      </p>
      <p className="text-foreground mt-2 text-2xl font-semibold tracking-tight tabular-nums">
        {value}
      </p>
      {hint ? (
        <p className="text-muted-foreground mt-1 text-[11px] leading-snug">
          {hint}
        </p>
      ) : null}
    </>
  );

  if (clickable) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {body}
      </button>
    );
  }

  return <div className={className}>{body}</div>;
}

export function AbandonedRecoveryReport({
  platform,
}: {
  platform: 'shopify' | 'woocommerce';
}) {
  const shopify = platform === 'shopify';
  const t = useTranslations('Settings.integrations');
  const { defaultCurrency } = useAuth();
  const [days, setDays] = useState<7 | 30 | 90>(7);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState<RecoveryTotals | null>(null);
  const [recent, setRecent] = useState<RecoveryRow[]>([]);
  const [recentSent, setRecentSent] = useState<SentRow[]>([]);
  const [listMode, setListMode] = useState<ListMode>('recovered');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/account/${platform}/abandoned-recovery?days=${days}`,
        { cache: 'no-store' }
      );
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        totals?: RecoveryTotals;
        recent?: RecoveryRow[];
        recent_sent?: SentRow[];
      };
      if (!res.ok) {
        setError(json.error || t('wooRecoveryLoadFailed'));
        setTotals(null);
        setRecent([]);
        setRecentSent([]);
        return;
      }
      const nextRecent = json.recent ?? [];
      const nextSent = json.recent_sent ?? [];
      setTotals(json.totals ?? null);
      setRecent(nextRecent);
      setRecentSent(nextSent);
      // If nothing recovered yet but reminders went out, open the sent list.
      setListMode((prev) =>
        prev === 'recovered' && nextRecent.length === 0 && nextSent.length > 0
          ? 'sent'
          : prev
      );
    } catch {
      setError(t('wooRecoveryLoadFailed'));
      setTotals(null);
      setRecent([]);
      setRecentSent([]);
    } finally {
      setLoading(false);
    }
  }, [days, t, platform]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="border-border bg-muted/20 space-y-4 rounded-lg border p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-foreground text-sm font-semibold">
            {t('wooRecoveryTitle')}
          </p>
          <p className="text-muted-foreground max-w-xl text-xs leading-relaxed">
            {t(shopify ? 'shopifyRecoveryHint' : 'wooRecoveryHint')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {([7, 30, 90] as const).map((d) => (
            <Button
              key={d}
              type="button"
              size="sm"
              variant={days === d ? 'default' : 'outline'}
              onClick={() => setDays(d)}
            >
              {t('wooRecoveryDays', { count: d })}
            </Button>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void load()}
            disabled={loading}
            aria-label={t('wooRecoveryRefresh')}
          >
            {loading ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
          </Button>
        </div>
      </div>

      {error ? (
        <p className="text-destructive text-sm">{error}</p>
      ) : loading && !totals ? (
        <p className="text-muted-foreground text-sm">
          {t('wooRecoveryLoading')}
        </p>
      ) : totals ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <StatTile
              accent
              label={t(
                shopify ? 'shopifyTagged' : 'wooRecoveryCompleteOrderClicks'
              )}
              value={formatCount(
                (shopify
                  ? totals.tagged_orders
                  : totals.complete_order_clicks) ?? 0
              )}
              hint={t(
                shopify ? 'shopifyTaggedHint' : 'wooRecoveryClicksTileHint'
              )}
            />
            <StatTile
              label={t('wooRecoveryRecovered')}
              value={formatCount(totals.recovered_count)}
              hint={t('wooRecoveryRecoveredHint')}
              clickable
              active={listMode === 'recovered'}
              onClick={() => setListMode('recovered')}
            />
            <StatTile
              label={t('wooRecoveryRevenue')}
              value={
                shopify
                  ? Object.entries(totals.revenue_by_currency ?? {})
                      .map(([currency, amount]) =>
                        formatCurrency(amount, currency)
                      )
                      .join(' / ') || '\u2014'
                  : formatCurrency(totals.recovered_revenue, defaultCurrency)
              }
            />
            <StatTile
              label={t('wooRecoverySent')}
              value={formatCount(totals.reminders_sent)}
              hint={t('wooRecoverySentHint')}
              clickable
              active={listMode === 'sent'}
              onClick={() => setListMode('sent')}
            />
            <StatTile
              label={t('wooRecoveryPending')}
              value={formatCount(totals.pending)}
              hint={t('wooRecoveryPendingHint')}
            />
          </div>

          <div className="border-border/80 bg-background/60 flex items-start gap-2 rounded-md border border-dashed px-3 py-2.5">
            <MousePointerClick className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
            <p className="text-muted-foreground text-[11px] leading-relaxed">
              {t(shopify ? 'shopifyRecoveryNote' : 'wooRecoveryClicksHint')}
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-foreground text-sm font-medium">
                {listMode === 'sent'
                  ? t('wooRecoverySentListTitle')
                  : t('wooRecoveryRecoveredListTitle')}
              </p>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant={listMode === 'recovered' ? 'secondary' : 'ghost'}
                  onClick={() => setListMode('recovered')}
                >
                  {t('wooRecoveryRecovered')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={listMode === 'sent' ? 'secondary' : 'ghost'}
                  onClick={() => setListMode('sent')}
                >
                  {t('wooRecoverySent')}
                </Button>
              </div>
            </div>

            {listMode === 'sent' ? (
              recentSent.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  {t('wooRecoverySentEmpty')}
                </p>
              ) : (
                <div className="border-border bg-background overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead className="bg-muted/40 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">
                          {t('wooRecoveryColWhen')}
                        </th>
                        <th className="px-3 py-2.5 font-medium">
                          {t('wooRecoveryColContact')}
                        </th>
                        <th className="px-3 py-2.5 font-medium">
                          {t('wooRecoveryColProducts')}
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          {t('wooRecoveryColCart')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentSent.map((row) => (
                        <tr key={row.id} className="border-border border-t">
                          <td className="text-muted-foreground px-3 py-2.5">
                            {row.sent_at
                              ? new Date(row.sent_at).toLocaleString()
                              : '—'}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium">
                              {row.customer_name?.trim() ||
                                displayPhone(row.phone)}
                            </div>
                            <div className="text-muted-foreground text-xs">
                              {displayPhone(row.phone)}
                            </div>
                          </td>
                          <td className="text-muted-foreground max-w-[320px] px-3 py-2.5 break-words whitespace-normal">
                            {row.products || '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                            {shopify &&
                            (row.cart_total == null || !row.currency)
                              ? '\u2014'
                              : formatCurrency(
                                  Number(row.cart_total) || 0,
                                  row.currency ?? defaultCurrency
                                )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : recent.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {t('wooRecoveryEmpty')}
              </p>
            ) : (
              <div className="border-border bg-background overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">
                        {t('wooRecoveryColWhen')}
                      </th>
                      <th className="px-3 py-2.5 font-medium">
                        {t('wooRecoveryColContact')}
                      </th>
                      <th className="px-3 py-2.5 font-medium">
                        {t('wooRecoveryColProducts')}
                      </th>
                      <th className="px-3 py-2.5 text-right font-medium">
                        {t('wooRecoveryColTotal')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((row) => (
                      <tr key={row.id} className="border-border border-t">
                        <td className="text-muted-foreground px-3 py-2.5">
                          {row.recovered_at
                            ? new Date(row.recovered_at).toLocaleString()
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium">
                            {row.customer_name?.trim() ||
                              displayPhone(row.phone)}
                          </div>
                          <div className="text-muted-foreground text-xs">
                            {displayPhone(row.phone)}
                          </div>
                        </td>
                        <td className="text-muted-foreground max-w-[320px] px-3 py-2.5 break-words whitespace-normal">
                          {row.products || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {shopify &&
                          (row.recovered_total == null || !row.currency)
                            ? '\u2014'
                            : formatCurrency(
                                Number(row.recovered_total) || 0,
                                row.currency ?? defaultCurrency
                              )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
