'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  ChevronRight,
} from 'lucide-react';
import type {
  OutboundMessageCounts,
  CategoryBreakdown,
} from '@/lib/reports/message-volume';

type Template = {
  template_name: string;
  sent: number;
  delivered: number;
  estimated_cost: number | null;
};
type TemplateReport = {
  currency: string;
  rows: Template[];
  totals: { estimated_cost: number | null };
};
type MessageReport = {
  data: { counts: OutboundMessageCounts; by_category: CategoryBreakdown };
};
type CommerceReport = {
  total_clicks: number;
  total_orders: number;
  total_revenue: number;
  currency: string | null;
  channels: { id: string; clicks: number; orders: number; revenue: number }[];
};
type Snapshot = {
  messages?: MessageReport;
  templates?: TemplateReport;
  commerce?: CommerceReport;
  errors: string[];
};

const fmt = (n: number) => new Intl.NumberFormat().format(n);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const shift = (s: string, days: number) =>
  iso(new Date(day(s).getTime() + days * 86400000));
const ddmmyyyy = (s: string) =>
  `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
const money = (
  n: number | null | undefined,
  currency: string | null | undefined
) => {
  if (n == null || !currency) return '—';
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${fmt(n)} ${currency}`;
  }
};

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, cache: 'no-store' });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || 'Report unavailable');
  return body as T;
}

async function loadSnapshot(
  from: string,
  to: string,
  showUsage: boolean,
  showCommerce: boolean,
  signal: AbortSignal
): Promise<Snapshot> {
  const result: Snapshot = { errors: [] };
  const query = new URLSearchParams({ from, to });
  const messageQuery = new URLSearchParams({
    from: ddmmyyyy(from),
    to: ddmmyyyy(to),
  });
  const jobs: Promise<void>[] = [];
  if (showUsage) {
    jobs.push(
      getJson<MessageReport>(`/api/reports/messages?${messageQuery}`, signal)
        .then((v) => {
          result.messages = v;
        })
        .catch((e) => {
          if (!signal.aborted) result.errors.push(`Messages: ${e.message}`);
        })
    );
    jobs.push(
      getJson<TemplateReport>(`/api/reports/template-messages?${query}`, signal)
        .then((v) => {
          result.templates = v;
        })
        .catch((e) => {
          if (!signal.aborted) result.errors.push(`Templates: ${e.message}`);
        })
    );
  }
  if (showCommerce)
    jobs.push(
      getJson<CommerceReport>(`/api/reports/utm-conversions?${query}`, signal)
        .then((v) => {
          result.commerce = v;
        })
        .catch((e) => {
          if (!signal.aborted) result.errors.push(`Commerce: ${e.message}`);
        })
    );
  await Promise.all(jobs);
  return result;
}

function Change({
  current,
  previous,
  inverse = false,
}: {
  current?: number | null;
  previous?: number | null;
  inverse?: boolean;
}) {
  if (current == null || previous == null || previous === 0)
    return <span className="text-muted-foreground text-xs">No comparison</span>;
  const percent = ((current - previous) / previous) * 100;
  const good = inverse ? percent <= 0 : percent >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium ${good ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}
    >
      {percent >= 0 ? (
        <ArrowUpRight className="size-3" />
      ) : (
        <ArrowDownRight className="size-3" />
      )}
      {Math.abs(percent).toFixed(1)}%
    </span>
  );
}

export function ReportsOverview({
  showUsage,
  showCommerce,
  children,
}: {
  showUsage: boolean;
  showCommerce: boolean;
  children: ReactNode;
}) {
  const [to, setTo] = useState(() => iso(new Date()));
  const [from, setFrom] = useState(() => shift(iso(new Date()), -29));
  const [current, setCurrent] = useState<Snapshot | null>(null);
  const [previous, setPrevious] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [details, setDetails] = useState(false);
  const valid =
    from <= to &&
    Boolean(from && to) &&
    (day(to).getTime() - day(from).getTime()) / 86400000 <= 365;
  const days = valid
    ? Math.round((day(to).getTime() - day(from).getTime()) / 86400000) + 1
    : 0;
  const priorTo = valid ? shift(from, -1) : '';
  const priorFrom = valid ? shift(from, -days) : '';

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    void Promise.all([
      loadSnapshot(from, to, showUsage, showCommerce, controller.signal),
      loadSnapshot(
        priorFrom,
        priorTo,
        showUsage,
        showCommerce,
        controller.signal
      ),
    ]).then(([now, before]) => {
      if (!controller.signal.aborted) {
        setCurrent(now);
        setPrevious(before);
        setLoading(false);
      }
    });
    return () => controller.abort();
  }, [from, to, valid, priorFrom, priorTo, showUsage, showCommerce]);

  const metrics = useMemo(() => {
    const count = current?.messages?.data.counts;
    const old = previous?.messages?.data.counts;
    return [
      ...(showUsage
        ? [
            {
              label: 'Total messages',
              value: count ? fmt(count.total) : '—',
              now: count?.total,
              before: old?.total,
            },
            {
              label: 'Delivery rate',
              value: count?.total
                ? `${((count.delivered_or_read / count.total) * 100).toFixed(1)}%`
                : '—',
              now: count?.total ? count.delivered_or_read / count.total : null,
              before: old?.total ? old.delivered_or_read / old.total : null,
            },
            {
              label: 'Estimated template cost',
              value: money(
                current?.templates?.totals.estimated_cost,
                current?.templates?.currency
              ),
              now: current?.templates?.totals.estimated_cost,
              before: previous?.templates?.totals.estimated_cost,
              inverse: true,
            },
          ]
        : []),
      ...(showCommerce
        ? [
            {
              label: 'Revenue attributed',
              value: money(
                current?.commerce?.total_revenue,
                current?.commerce?.currency
              ),
              now: current?.commerce?.total_revenue,
              before: previous?.commerce?.total_revenue,
            },
          ]
        : []),
    ];
  }, [current, previous, showUsage, showCommerce]);
  const categories = current?.messages?.data.by_category;
  const maxCategory = Math.max(
    1,
    ...Object.values(categories ?? {}).map((v) => v.total)
  );
  const topTemplates = [...(current?.templates?.rows ?? [])]
    .sort((a, b) => b.sent - a.sent)
    .slice(0, 5);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Reports overview</h2>
          <p className="text-muted-foreground text-sm">
            Performance over time, compared with the previous period
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-muted-foreground text-xs">
            From
            <input
              aria-label="Report start date"
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
              className="border-input bg-background text-foreground mt-1 block rounded-md border px-3 py-2 text-sm"
            />
          </label>
          <label className="text-muted-foreground text-xs">
            To
            <input
              aria-label="Report end date"
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
              className="border-input bg-background text-foreground mt-1 block rounded-md border px-3 py-2 text-sm"
            />
          </label>
        </div>
      </div>
      {!valid && (
        <p className="text-destructive text-sm">
          Choose a range of 366 days or fewer, with the start before the end.
        </p>
      )}
      {valid && (
        <p className="text-muted-foreground text-xs">
          {from} to {to} · compared with {priorFrom} to {priorTo}
        </p>
      )}
      {loading && (
        <p role="status" className="text-muted-foreground text-sm">
          Loading report…
        </p>
      )}
      {current?.errors.length ? (
        <div
          role="alert"
          className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
        >
          {current.errors.join(' · ')}
        </div>
      ) : null}
      <div
        className={`bg-card grid overflow-hidden rounded-xl border sm:grid-cols-2 ${metrics.length > 2 ? 'xl:grid-cols-4' : ''}`}
      >
        {metrics.map((m) => (
          <div
            key={m.label}
            className="border-b p-5 last:border-b-0 sm:border-r xl:border-b-0"
          >
            <p className="text-muted-foreground text-xs">{m.label}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <strong className="text-2xl font-semibold">{m.value}</strong>
              <Change current={m.now} previous={m.before} inverse={m.inverse} />
            </div>
            <p className="text-muted-foreground mt-1 text-xs">
              vs. previous {days} days
            </p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {showUsage && (
          <section className="bg-card rounded-xl border p-5">
            <h3 className="font-semibold">Message volume by category</h3>
            <p className="text-muted-foreground text-sm">
              Messages in the selected period
            </p>
            <div className="mt-6 space-y-4">
              {Object.entries(categories ?? {}).map(([name, bucket]) => (
                <div
                  key={name}
                  className="grid grid-cols-[110px_1fr_55px] items-center gap-3 text-sm"
                >
                  <span>{name}</span>
                  <div className="bg-muted h-3 overflow-hidden rounded-full">
                    <div
                      className="h-full rounded-full bg-green-600"
                      style={{
                        width: `${(bucket.total / maxCategory) * 100}%`,
                      }}
                    />
                  </div>
                  <span className="text-right tabular-nums">
                    {fmt(bucket.total)}
                  </span>
                </div>
              ))}
              {categories &&
                Object.values(categories).every((v) => v.total === 0) && (
                  <p className="text-muted-foreground text-sm">
                    No messages in this period.
                  </p>
                )}
            </div>
          </section>
        )}
        {showCommerce && (
          <section className="bg-card rounded-xl border p-5">
            <h3 className="font-semibold">Commerce attribution</h3>
            <p className="text-muted-foreground text-sm">
              WhatsApp clicks and attributed orders
            </p>
            <div className="mt-5 grid grid-cols-3 gap-2 rounded-lg bg-green-50 p-4 text-center">
              <div>
                <strong className="block text-xl">
                  {fmt(current?.commerce?.total_clicks ?? 0)}
                </strong>
                <span className="text-muted-foreground text-xs">Clicks</span>
              </div>
              <div>
                <strong className="block text-xl">
                  {fmt(current?.commerce?.total_orders ?? 0)}
                </strong>
                <span className="text-muted-foreground text-xs">Orders</span>
              </div>
              <div>
                <strong className="block text-xl">
                  {current?.commerce?.total_clicks
                    ? `${((current.commerce.total_orders / current.commerce.total_clicks) * 100).toFixed(1)}%`
                    : '—'}
                </strong>
                <span className="text-muted-foreground text-xs">
                  Orders per click
                </span>
              </div>
            </div>
            <div className="mt-4 space-y-2">
              {(current?.commerce?.channels ?? []).map((c) => (
                <div
                  key={c.id}
                  className="flex justify-between border-b py-2 text-sm"
                >
                  <span className="capitalize">
                    {c.id.replaceAll('_', ' ')}
                  </span>
                  <span className="tabular-nums">
                    {fmt(c.clicks)} clicks · {fmt(c.orders)} orders
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
      {showUsage && (
        <section className="bg-card rounded-xl border p-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-semibold">Top templates</h3>
              <p className="text-muted-foreground text-sm">
                By messages sent in this period
              </p>
            </div>
            <BarChart3 className="text-muted-foreground size-5" />
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="bg-muted text-muted-foreground text-left">
                <tr>
                  <th className="rounded-l-md px-3 py-2 font-medium">
                    Template
                  </th>
                  <th className="px-3 py-2 text-right font-medium">Sent</th>
                  <th className="px-3 py-2 text-right font-medium">
                    Delivery rate
                  </th>
                  <th className="rounded-r-md px-3 py-2 text-right font-medium">
                    Cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {topTemplates.map((row) => (
                  <tr
                    key={row.template_name}
                    className="border-b last:border-0"
                  >
                    <td className="px-3 py-3 font-medium">
                      {row.template_name}
                    </td>
                    <td className="px-3 py-3 text-right">{fmt(row.sent)}</td>
                    <td className="px-3 py-3 text-right">
                      {row.sent
                        ? `${((row.delivered / row.sent) * 100).toFixed(1)}%`
                        : '—'}
                    </td>
                    <td className="px-3 py-3 text-right">
                      {money(row.estimated_cost, current?.templates?.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!topTemplates.length && (
              <p className="text-muted-foreground py-6 text-center text-sm">
                No template messages in this period.
              </p>
            )}
          </div>
        </section>
      )}
      <button
        type="button"
        onClick={() => setDetails(!details)}
        className="text-primary flex items-center gap-1 text-sm font-medium"
      >
        {details ? 'Hide detailed reports' : 'Show detailed reports'}
        <ChevronRight
          className={`size-4 transition-transform ${details ? 'rotate-90' : ''}`}
        />
      </button>
      {details && (
        <div id="detailed-reports" className="space-y-5">
          {children}
        </div>
      )}
    </div>
  );
}
