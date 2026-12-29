'use client';

import { useEffect, useState } from 'react';
import { RefreshCw, Download, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { istRange, spreadsheetText } from '@/lib/reports/broadcasts';
import {
  cells,
  headers,
  lists,
  stores,
  type Store,
  type Kind,
  type StorePage,
  type StoreSummary,
} from '@/lib/reports/store';
import { ReportExportButtons } from './report-export-buttons';

const box = 'min-w-0 rounded-xl border bg-card p-4 shadow-sm';
const hint = 'text-xs leading-5 text-muted-foreground';
const count = (n: number) => n.toLocaleString('en-IN');
const kinds: Kind[] = ['recovered', 'sent', 'pending', 'orders'];

function money(value: number, code: string) {
  if (!/^[A-Z]{3}$/.test(code))
    return value.toLocaleString('en-IN') + ' (currency unknown)';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: code,
    maximumFractionDigits: 3,
    minimumFractionDigits: 0,
  }).format(value);
}

function useReport<T>(url: string): { data?: T; error?: string } {
  const [result, setResult] = useState<{
    url: string;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Report unavailable.');
        if (!controller.signal.aborted) setResult({ url, data });
      } catch (e) {
        if (!controller.signal.aborted)
          setResult({
            url,
            error: e instanceof Error ? e.message : 'Report unavailable.',
          });
      }
    }
    void load();
    return () => controller.abort();
  }, [url]);
  return result?.url === url ? result : {};
}

export function StoreReport({ platform }: { platform: Store }) {
  const [draft, setDraft] = useState(() => istRange(30));
  const [range, setRange] = useState(draft);
  const [revision, setRevision] = useState(0);
  const url =
    '/api/reports/store?' +
    new URLSearchParams({ platform, ...range, revision: String(revision) });
  const { data, error } = useReport<StoreSummary>(url);
  function apply(next: typeof draft) {
    setDraft(next);
    setRange(next);
  }
  return (
    <section className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            {stores[platform]} performance
          </h2>
          <p className={hint}>
            Cart recovery and WhatsApp-tagged orders · India Standard Time
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setRevision((r) => r + 1)}
        >
          <RefreshCw className="size-4" />
          Refresh
        </Button>
      </header>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          apply(draft);
        }}
      >
        {[1, 7, 30, 90].map((days) => {
          const next = istRange(days);
          return (
            <Button
              key={days}
              type="button"
              size="sm"
              variant={
                range.from === next.from && range.to === next.to
                  ? 'default'
                  : 'outline'
              }
              onClick={() => apply(next)}
            >
              {days === 1 ? 'Today' : days + ' days'}
            </Button>
          );
        })}
        <input
          aria-label="Start date"
          className="bg-background rounded-lg border px-2 py-1.5 text-sm"
          type="date"
          required
          value={draft.from}
          onChange={(e) => setDraft({ ...draft, from: e.target.value })}
        />
        <span className={hint}>to</span>
        <input
          aria-label="End date"
          className="bg-background rounded-lg border px-2 py-1.5 text-sm"
          type="date"
          required
          min={draft.from}
          value={draft.to}
          onChange={(e) => setDraft({ ...draft, to: e.target.value })}
        />
        <Button size="sm" type="submit">
          Apply
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : !data ? (
        <p role="status" className={hint}>
          Loading summary…
        </p>
      ) : (
        <Overview
          key={url}
          platform={platform}
          url={url}
          data={data}
          {...range}
        />
      )}
    </section>
  );
}

function Overview({
  platform,
  url,
  data,
  from,
  to,
}: {
  platform: Store;
  url: string;
  data: StoreSummary;
  from: string;
  to: string;
}) {
  const { defaultCurrency, account } = useAuth();
  const [selected, setSelected] = useState<Kind | null>(null);
  const [series, setSeries] = useState('recovered');
  const currency = (code: string) =>
    code === 'unknown' && platform === 'woocommerce' ? defaultCurrency : code;
  const revenue = data.amounts.filter((a) => a.kind === 'recovered');
  const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  const width = Math.ceil(days / 30);
  const points = new Map(data.trend.map((row) => [row.bucket, row]));
  const buckets = Array.from(
    {
      length: Math.ceil(days / width),
    },
    (_, i) => {
      const row = points.get(i);
      const date = new Date(Date.parse(from) + i * width * 86400000)
        .toISOString()
        .slice(0, 10);
      const value =
        series === 'recovered'
          ? row?.recovered
          : series === 'sent'
            ? row?.sent
            : row?.revenue[series];
      return { date, value: value ?? 0 };
    }
  );
  const peak = Math.max(...buckets.map((b) => b.value));
  const display = (n: number) =>
    series === 'sent' || series === 'recovered'
      ? count(n)
      : money(n, currency(series));
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kinds.map((kind) => {
          const n =
            kind === 'pending' ? data.pending : (data.counts[kind] ?? 0);
          const amounts = data.amounts.filter((a) => a.kind === kind);
          return (
            <button
              key={kind}
              type="button"
              aria-expanded={selected === kind}
              className={
                box +
                ' hover:border-primary aria-expanded:border-primary text-left'
              }
              onClick={() => setSelected(selected === kind ? null : kind)}
            >
              <div className="flex justify-between gap-1 text-sm font-medium">
                {lists[kind]}
                <ChevronRight className="size-4 shrink-0" />
              </div>
              <div className="my-2 text-2xl font-semibold tabular-nums">
                {count(n)}
              </div>
              <div className={hint}>
                {amounts.length
                  ? amounts
                      .map((a) =>
                        money(
                          a.value,
                          kind === 'recovered'
                            ? currency(a.currency)
                            : a.currency
                        )
                      )
                      .join(' / ')
                  : kind === 'pending'
                    ? 'Current queue · all dates'
                    : kind === 'sent'
                      ? 'Sent during this period'
                      : kind === 'orders'
                        ? 'Tagged order value'
                        : 'Recovery value unavailable'}
              </div>
            </button>
          );
        })}
      </div>
      {selected ? (
        <Details
          key={selected}
          url={url}
          kind={selected}
          platform={platform}
          dates={selected === 'pending' ? 'Current queue' : from + ' to ' + to}
          close={() => setSelected(null)}
        />
      ) : (
        <p className={hint}>
          Select a card to view or download its records. Tagged orders and
          recoveries can overlap. Tagged order values are recorded at order
          creation.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <div className={box}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Recovery trends</h3>
            <select
              aria-label="Trend metric"
              value={series}
              onChange={(e) => setSeries(e.target.value)}
              className="bg-background max-w-full rounded-md border px-2 py-1 text-sm"
            >
              <option value="recovered">Recovered carts</option>
              <option value="sent">Reminders sent</option>
              {revenue.map((a) => (
                <option key={a.currency} value={a.currency}>
                  Revenue · {currency(a.currency)}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-4 flex h-36 items-end gap-1 border-b">
            {buckets.map((b) => (
              <div
                key={b.date}
                className="flex h-full min-w-0 flex-1 items-end justify-center"
                role="img"
                aria-label={b.date + ' · ' + display(b.value)}
                title={b.date + ' · ' + display(b.value)}
              >
                <div
                  className="w-full max-w-14 rounded-t bg-emerald-500 hover:bg-emerald-600"
                  style={{ height: peak ? (100 * b.value) / peak + '%' : 0 }}
                />
              </div>
            ))}
          </div>
          <div className={'mt-2 flex flex-wrap justify-between gap-2 ' + hint}>
            <span>{from}</span>
            <span>
              Peak {display(peak)} ·{' '}
              {width === 1 ? 'daily' : width + '-day periods'}
            </span>
            <span>{to}</span>
          </div>
        </div>
        <div className={box}>
          <h3 className="font-semibold">Top recovered baskets</h3>
          <p className={hint}>Product combinations by recovered cart count</p>
          {data.products.length ? (
            <ol className="mt-3 divide-y">
              {data.products.map((p) => (
                <li
                  key={p.products}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <span className="line-clamp-2 break-words" title={p.products}>
                    {p.products}
                  </span>
                  <b>{count(p.n)}</b>
                </li>
              ))}
            </ol>
          ) : (
            <p className={'mt-6 ' + hint}>
              No product names recorded for this period.
            </p>
          )}
        </div>
      </div>
      <details className={box}>
        <summary className="cursor-pointer text-sm font-medium">
          Download summary
        </summary>
        <div className="mt-3">
          <ReportExportButtons
            disabled={false}
            fileStem={platform + '-' + from + '-' + to}
            sheetName={stores[platform]}
            title={(account?.name ?? 'ReplyFlow') + ' / ' + stores[platform]}
            subtitle={from + ' to ' + to + ' (IST)'}
            headers={['Metric', 'Records', 'Value by currency']}
            rows={kinds.map((kind) => [
              lists[kind] + (kind === 'pending' ? ' (current)' : ''),
              String(
                kind === 'pending' ? data.pending : (data.counts[kind] ?? 0)
              ),
              data.amounts
                .filter((a) => a.kind === kind)
                .map(
                  (a) =>
                    a.value +
                    ' ' +
                    (kind === 'recovered' ? currency(a.currency) : a.currency)
                )
                .join(' / '),
            ])}
          />
        </div>
      </details>
      <p className={hint}>
        {platform === 'woocommerce'
          ? 'WooCommerce recovery amounts use the workspace currency (' +
            defaultCurrency +
            ').'
          : 'Shopify recoveries use paid orders matched to a reminded checkout, excluding cancellations and full refunds.'}{' '}
        Clicks without a verified store are available in Overview.
      </p>
    </>
  );
}

function Details({
  url,
  platform,
  kind,
  dates,
  close,
}: {
  url: string;
  platform: Store;
  kind: Kind;
  dates: string;
  close: () => void;
}) {
  const { account, defaultCurrency } = useAuth();
  const [history, setHistory] = useState<string[]>(['']);
  const base = url + '&kind=' + kind;
  const { data, error } = useReport<StorePage>(
    base + '&cursor=' + encodeURIComponent(history.at(-1) ?? '')
  );
  const columns = headers(kind);
  const rows = (data?.rows ?? []).map((row) =>
    cells({
      ...row,
      currency:
        row.currency ??
        (platform === 'woocommerce' && kind !== 'orders' && row.amount
          ? defaultCurrency
          : null),
    })
  );
  const name = stores[platform] + ' · ' + lists[kind];
  return (
    <section className={box + ' space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">{lists[kind]}</h3>
          <p className={hint}>
            {dates} · Page {history.length}
          </p>
        </div>
        <div className="flex gap-3">
          <a
            download
            href={base + '&export=csv'}
            className="inline-flex items-center gap-2 text-sm font-medium"
          >
            <Download className="size-4" />
            Full CSV
          </a>
          <Button size="sm" variant="outline" onClick={close}>
            Close
          </Button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : !data ? (
        <p role="status">Loading records…</p>
      ) : !rows.length ? (
        <p className={hint}>No matching records.</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs">
                <tr>
                  {columns.map((h) => (
                    <th className="p-3 whitespace-nowrap" key={h}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((row, i) => (
                  <tr key={data.rows[i].id}>
                    {row.map((v, j) => (
                      <td key={j} className="max-w-64 px-3 py-2">
                        <span className="block truncate" title={v}>
                          {v || '—'}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={hint}>Export this page</p>
          <ReportExportButtons
            disabled={!rows.length}
            fileStem={platform + '-' + kind + '-page-' + history.length}
            sheetName={lists[kind]}
            title={(account?.name ?? 'ReplyFlow') + ' · ' + name}
            subtitle={dates + ' · Page ' + history.length}
            headers={columns}
            rows={rows.map((row) => row.map(spreadsheetText))}
          />
        </>
      )}
      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={history.length === 1}
          onClick={() => setHistory(history.slice(0, -1))}
        >
          Previous
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!data?.next}
          onClick={() => {
            if (data?.next) setHistory([...history, data.next]);
          }}
        >
          Next
        </Button>
      </div>
    </section>
  );
}
