'use client';

import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { BroadcastPicker } from './broadcast-picker';
import {
  ArrowUpRight,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { printTableAsPdf } from '@/lib/reports/export-table';
import {
  allFilters,
  istRange,
  intervals,
  ranks,
  views,
  pageSize,
  pct,
  type BroadcastPage,
  type View,
  type Interval,
  type Ranking,
} from '@/lib/reports/broadcasts';
import { broadcastStatusConfig } from '@/lib/broadcast-status';

const endpoint = '/api/reports/broadcasts';
const input = 'h-9 min-w-0 rounded-lg border bg-background px-3 text-sm';
const panel = 'rounded-xl border bg-card p-4 shadow-sm';
const subtle = 'text-xs text-muted-foreground';
const format = (n: number) => n.toLocaleString('en-IN');
const initial = () => ({
  ...istRange(30),
  ...allFilters,
  campaign: new Map<string, string>(),
});
const periods = [
  ['Today', 1],
  ['Yesterday', 0],
  ['7 days', 7],
  ['30 days', 30],
  ['90 days', 90],
] as const;
const metrics = ['sent', 'delivered', 'reads', 'replies', 'failed'] as const;
const metricNames = ['Sent', 'Delivered', 'Read', 'Replied', 'Failed'];

export function BroadcastReport() {
  const { account } = useAuth();
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [unit, setUnit] = useState<Interval>('Day');
  const [rank, setRank] = useState<Ranking>('Latest');
  const [view, setView] = useState<View>('Campaigns');
  const [page, setPage] = useState(1);
  const refreshed = useRef(0);
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<BroadcastPage | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [metric, setMetric] = useState<(typeof metrics)[number]>('delivered');
  const query = new URLSearchParams({
    ...filters,
    campaign: [...filters.campaign.keys()].join(','),
    rank,
    unit,
    view,
    page: String(page),
  }).toString();
  const singleId =
    filters.campaign.size === 1 ? [...filters.campaign.keys()][0] : null;
  useEffect(() => {
    const controller = new AbortController();
    async function run() {
      setLoading(true);
      setError('');
      try {
        const force = version !== refreshed.current;
        refreshed.current = version;
        const res = await fetch(endpoint, {
          method: 'POST',
          body: new URLSearchParams(query + (force ? '&refresh=1' : '')),
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.error || 'Report unavailable');
        if (!controller.signal.aborted) setData(payload);
      } catch (e) {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : 'Could not load report');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void run();
    return () => controller.abort();
  }, [query, version]);
  function apply(next: typeof draft) {
    setDraft(next);
    setFilters(next);
    setPage(1);
  }
  const total = data?.total;
  const bars = total
    ? metrics
        .slice(0, 4)
        .map((m, i) => ({ label: metricNames[i], value: total[m] }))
    : [];
  const peak = Math.max(0, ...(data?.trend.map((r) => r[metric]) ?? []));
  const busy = loading || !!error;
  const summary = filters.from + ' to ' + filters.to + ' (IST)';
  return (
    <section className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Broadcast performance</h2>
          <p className={subtle}>
            Campaigns by first send in India, or scheduled or creation date if
            unsent.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {data && (
            <span className={subtle}>
              Updated {new Date(data.timestamp).toLocaleTimeString()}
            </span>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => setVersion((v) => v + 1)}
          >
            <RefreshCw className={loading ? 'animate-spin' : ''} />
            Refresh
          </Button>
        </div>
      </div>
      <form
        className={panel + ' space-y-3'}
        onSubmit={(e) => {
          e.preventDefault();
          apply(draft);
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          {periods.map(([label, days]) => {
            const range = istRange(days);
            return (
              <Button
                type="button"
                key={label}
                size="sm"
                variant={
                  filters.from === range.from && filters.to === range.to
                    ? 'default'
                    : 'outline'
                }
                onClick={() =>
                  apply({ ...draft, ...range, campaign: new Map() })
                }
              >
                {label}
              </Button>
            );
          })}
          <input
            className={input}
            type="date"
            required
            aria-label="Start date"
            value={draft.from}
            onChange={(e) =>
              setDraft({ ...draft, campaign: new Map(), from: e.target.value })
            }
          />
          <span className={subtle}>to</span>
          <input
            className={input}
            type="date"
            required
            min={draft.from}
            aria-label="End date"
            value={draft.to}
            onChange={(e) =>
              setDraft({ ...draft, campaign: new Map(), to: e.target.value })
            }
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1fr_auto_auto]">
          <BroadcastPicker
            from={draft.from}
            to={draft.to}
            value={draft.campaign}
            onSelect={(campaign) => setDraft({ ...draft, campaign })}
          />
          <input
            className={input}
            list="broadcast-templates"
            placeholder="All templates"
            aria-label="Exact template name"
            value={draft.template}
            onChange={(e) => setDraft({ ...draft, template: e.target.value })}
          />
          <datalist id="broadcast-templates">
            {data?.templates.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <select
            aria-label="Sending number ID"
            className={input}
            value={draft.sender}
            onChange={(e) => setDraft({ ...draft, sender: e.target.value })}
          >
            <option value="">All WhatsApp numbers</option>
            {data?.senders.map((s) => (
              <option key={s} value={s}>
                {s === 'unknown' ? 'Sender unavailable' : 'ID ' + s}
              </option>
            ))}
          </select>
          <select
            aria-label="Campaign status"
            className={input + ' capitalize'}
            value={draft.status}
            onChange={(e) => setDraft({ ...draft, status: e.target.value })}
          >
            <option value="">All statuses</option>
            {Object.keys(broadcastStatusConfig).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <Button type="submit">Apply</Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => apply(initial())}
          >
            Reset
          </Button>
        </div>
        {filters.campaign.size > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => apply({ ...draft, campaign: new Map() })}
          >
            Clear campaign filter
          </Button>
        )}
      </form>
      {loading && (
        <p role="status" className={subtle}>
          Loading broadcast totals...
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      {data && total && !error && (
        <div
          className={
            'space-y-5 ' + (busy ? 'pointer-events-none opacity-60' : '')
          }
          aria-busy={loading}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              {singleId
                ? data.campaignName || 'No matching campaign'
                : format(total.campaigns) + ' campaigns'}{' '}
              <span className="text-muted-foreground ml-2 font-normal">
                {summary}
              </span>
            </h3>
            <span className={subtle}>
              {format(total.recipients)} recipient entries across campaigns
            </span>
          </div>
          {!total.campaigns ? (
            <div className={panel + ' text-center text-sm'}>
              No campaigns match these filters. Try a different date range or
              reset your filters.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                {metrics.map((m, i) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={metric === m}
                    onClick={() => setMetric(m)}
                    className={
                      panel +
                      ' text-left aria-pressed:border-emerald-500 aria-pressed:ring-1 aria-pressed:ring-emerald-500'
                    }
                  >
                    <span className={subtle}>{metricNames[i]}</span>
                    <strong
                      className={
                        'my-1 block text-xl tabular-nums ' +
                        (m === 'failed' && total.failed ? 'text-red-600' : '')
                      }
                    >
                      {format(total[m])}
                    </strong>
                    <span className={subtle}>
                      {
                        [
                          pct(total.sent, total.recipients) + ' of recipients',
                          pct(total.delivered, total.sent) + ' of sent',
                          pct(total.reads, total.delivered) + ' of delivered',
                          pct(total.replies, total.delivered) + ' of delivered',
                          format(total.retryable) + ' retry eligible',
                        ][i]
                      }
                    </span>
                  </button>
                ))}
              </div>
              <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
                <div className={panel}>
                  <h3 className="font-semibold">Delivery funnel</h3>
                  <div className="mt-4 space-y-3">
                    {bars.map((bar, i) => (
                      <div key={bar.label}>
                        <div className="mb-1 flex justify-between text-xs">
                          <span>{bar.label}</span>
                          <span>
                            {format(bar.value)} · {pct(bar.value, total.sent)}
                          </span>
                        </div>
                        <div className="bg-muted h-2.5 rounded-full">
                          <div
                            className={
                              [
                                'bg-emerald-600',
                                'bg-emerald-500',
                                'bg-teal-400',
                                'bg-sky-500',
                              ][i] + ' h-full rounded-full'
                            }
                            style={{
                              width:
                                (100 * bar.value) / Math.max(1, total.sent) +
                                '%',
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className={panel + ' min-w-0'}>
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-semibold">
                      {metricNames[metrics.indexOf(metric)]} by launch date
                    </h3>
                    <select
                      className={input}
                      aria-label="Trend interval"
                      value={unit}
                      onChange={(e) => {
                        setUnit(e.target.value as Interval);
                        setPage(1);
                      }}
                    >
                      {intervals.map((u) => (
                        <option key={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                  <div className="mt-3 flex h-36 items-end gap-1 overflow-x-auto border-b">
                    {data.trend.map((r) => (
                      <div
                        key={r.name}
                        title={r.name + ' · ' + format(r[metric])}
                        aria-label={r.name + ' ' + format(r[metric])}
                        role="img"
                        className="flex h-full min-w-2 flex-1 flex-col items-center justify-end"
                      >
                        {data.trend.length <= 6 && (
                          <span className={subtle}>{format(r[metric])}</span>
                        )}
                        <div
                          className="w-full max-w-12 rounded-t bg-emerald-500 hover:bg-emerald-600"
                          style={{
                            height:
                              Math.max(
                                1,
                                (r[metric] * 84) / Math.max(1, peak)
                              ) + '%',
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  <div className={'mt-2 flex justify-between ' + subtle}>
                    <span>{data.trend[0]?.name}</span>
                    <span>Peak {format(peak)}</span>
                    <span>{data.trend.at(-1)?.name}</span>
                  </div>
                  <p className={'mt-2 ' + subtle}>
                    Latest {data.trend.length} active periods. Select a metric
                    above to change the chart.
                  </p>
                </div>
              </div>
              <div className={panel + ' min-w-0 space-y-4'}>
                <div className="flex flex-wrap gap-1">
                  {views.map((v) => (
                    <Button
                      key={v}
                      size="sm"
                      variant={view === v ? 'secondary' : 'ghost'}
                      aria-pressed={view === v}
                      onClick={() => {
                        setView(v);
                        setPage(1);
                      }}
                    >
                      {v}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {view === 'Campaigns' || view === 'Templates' ? (
                    <select
                      className={input}
                      aria-label="Rank by"
                      value={rank}
                      onChange={(e) => {
                        setRank(e.target.value as Ranking);
                        setPage(1);
                      }}
                    >
                      {ranks.map((r) => (
                        <option key={r} value={r}>
                          {r === 'Latest' && view === 'Templates'
                            ? 'Most sent'
                            : r}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-sm font-medium">{view}</span>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {data.count > 0 && (
                      <>
                        <form
                          action={endpoint}
                          method="post"
                          className="flex gap-2"
                        >
                          <input type="hidden" name="filters" value={query} />
                          <Button
                            size="sm"
                            variant="outline"
                            type="submit"
                            name="export"
                            value="csv"
                          >
                            CSV
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            type="submit"
                            name="export"
                            value="xlsx"
                          >
                            Excel
                          </Button>
                        </form>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            if (
                              !printTableAsPdf(
                                (account?.name || 'ReplyFlow') + ' · ' + view,
                                summary + ' · Page ' + data.page,
                                data.headers,
                                data.combined
                                  ? [
                                      ...data.rows.map((r) => r.cells),
                                      data.combined,
                                    ]
                                  : data.rows.map((r) => r.cells),
                                [
                                  {
                                    label: 'Campaigns',
                                    value: format(total.campaigns),
                                  },
                                  {
                                    label: 'Failed',
                                    value: format(total.failed),
                                  },
                                ],
                                bars
                              )
                            )
                              setError(
                                'Printing failed. Please allow printing and retry.'
                              );
                          }}
                        >
                          PDF · this page
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {view === 'Failures' && (
                  <p className={subtle}>
                    {format(total.retryable)} eligible by error code ·{' '}
                    {format(total.recovered)} delivered after retry. Open a
                    campaign to review failed contacts, download or retry them.
                  </p>
                )}
                {view === 'Quick replies' && (
                  <p className={subtle}>
                    Latest recorded quick reply per recipient in each campaign.
                    Website and call buttons are excluded.
                  </p>
                )}
                {view === 'Launch times' && (
                  <p className={subtle}>
                    Ranked by reply rate for each weekday and launch hour in
                    IST. Check sample sizes before choosing a send time.
                  </p>
                )}
                {view === 'Trends' && (
                  <p className={subtle}>
                    Grouped by {unit.toLowerCase()} of launch. Weeks start on
                    Monday.
                  </p>
                )}
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-right text-sm whitespace-nowrap tabular-nums">
                    <thead className="bg-muted text-muted-foreground text-xs">
                      <tr>
                        {data.headers.map((h) => (
                          <th className="px-3 py-3 first:text-left" key={h}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.rows.map((row, i) => (
                        <tr key={row.id || i} className="hover:bg-muted/40">
                          {row.cells.map((cell, j) => (
                            <td key={j} className="px-3 py-3 first:text-left">
                              {j === 0 && row.id ? (
                                <div className="flex items-center gap-3">
                                  <Link
                                    prefetch={false}
                                    className="text-primary-text inline-flex items-center gap-1 font-medium hover:underline"
                                    href={'/broadcasts/' + row.id}
                                  >
                                    {cell}
                                    <ArrowUpRight className="size-3" />
                                  </Link>
                                  <button
                                    className="text-muted-foreground text-xs underline"
                                    onClick={() => {
                                      apply({
                                        ...filters,
                                        campaign: new Map([[row.id!, cell]]),
                                      });
                                    }}
                                  >
                                    Isolate
                                  </button>
                                </div>
                              ) : data.headers[j] === 'Failed' &&
                                row.id &&
                                Number(cell) > 0 ? (
                                <Link
                                  prefetch={false}
                                  className="text-destructive underline"
                                  href={
                                    '/broadcasts/' + row.id + '?status=failed'
                                  }
                                >
                                  {format(Number(cell))}
                                </Link>
                              ) : j === 0 && row.code && singleId ? (
                                <Link
                                  prefetch={false}
                                  className="text-primary-text underline"
                                  href={
                                    '/broadcasts/' +
                                    encodeURIComponent(singleId) +
                                    '?status=failed&error=' +
                                    encodeURIComponent(row.code)
                                  }
                                >
                                  {cell}
                                </Link>
                              ) : j === 0 && view === 'Templates' ? (
                                <button
                                  className="text-primary-text hover:underline"
                                  onClick={() => {
                                    apply({ ...filters, template: cell });
                                    setView('Campaigns');
                                  }}
                                >
                                  {cell}
                                </button>
                              ) : /^[0-9]+$/.test(cell) &&
                                j > 0 &&
                                data.headers[j] !== 'Template' ? (
                                format(Number(cell))
                              ) : (
                                cell
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.count === 0 && (
                    <p className="text-muted-foreground p-6 text-center text-sm">
                      No {view.toLowerCase()} in this selection.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className={subtle}>
                    {format(data.count)} rows · CSV and Excel include all
                    matching rows.
                  </p>
                  <div className="flex items-center gap-3">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label="Previous page"
                      disabled={busy || data.page <= 1}
                      onClick={() => setPage(data.page - 1)}
                    >
                      <ChevronLeft />
                    </Button>
                    <span className={subtle}>
                      {data.page} /{' '}
                      {Math.max(1, Math.ceil(data.count / pageSize))}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label="Next page"
                      disabled={busy || data.page * pageSize >= data.count}
                      onClick={() => setPage(data.page + 1)}
                    >
                      <ChevronRight />
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}
          <details className={panel}>
            <summary className="cursor-pointer text-sm font-medium">
              Reply attribution · {data.hours} hours
            </summary>
            <p className="text-muted-foreground my-3 text-sm">
              Direct replies match the quoted message. Other replies match the
              latest eligible send within this window. Changes apply to new
              replies across this workspace. Historical records retain their
              original attribution. Sender IDs and retry outcomes are recorded
              from migration 094 onward.
            </p>
            <form
              key={data.hours}
              className="flex flex-wrap items-center gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const hours = Number(
                  new FormData(e.currentTarget).get('hours')
                );
                try {
                  const res = await fetch(endpoint, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ hours }),
                  });
                  if (!res.ok) throw new Error('Could not save reply window.');
                  setData((prev) => (prev ? { ...prev, hours } : prev));
                } catch {
                  setError(
                    'Could not save reply window. Refresh and try again.'
                  );
                }
              }}
            >
              <input
                aria-label="Reply window in hours"
                className={input}
                type="number"
                min={1}
                max={720}
                name="hours"
                required
                defaultValue={data.hours}
              />
              hours
              <Button size="sm">Save window</Button>
            </form>
          </details>
        </div>
      )}
    </section>
  );
}
