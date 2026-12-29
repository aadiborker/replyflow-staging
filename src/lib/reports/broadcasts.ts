import { isRetryableBroadcastErrorCode } from '@/lib/broadcasts/error-summary';

const fields = [
  'recipients',
  'sent',
  'delivered',
  'reads',
  'replies',
  'failed',
  'recovered',
] as const;
export type Counts = Record<(typeof fields)[number], number>;
export type Segment = Counts & {
  sender: string | null;
  errors: Record<string, number> | null;
  buttons: Record<string, number> | null;
};
export type Campaign = {
  id: string;
  name: string;
  template_name: string;
  launch: string;
  status: string;
  total_recipients: number;
  segments: Segment[];
};
export type Report = { hours: number; campaigns: Campaign[] };
export const allFilters = {
  search: '',
  template: '',
  sender: '',
  status: '',
  campaign: '',
};
export type Interval = 'Day' | 'Week' | 'Month';
export type Line = Counts & {
  name: string;
  id?: string;
  template?: string;
  launch?: string;
  status?: string;
  campaigns: number;
  retryable: number;
  buttons: number;
};
export type Ranking =
  'Latest' | 'Delivery rate' | 'Read rate' | 'Reply rate' | 'Failures';

export function istRange(days: number, now = Date.now()) {
  const day = (offset: number) =>
    new Date(now + 19800000 - offset * 86400000).toISOString().slice(0, 10);
  return { from: day(days === 0 ? 1 : days - 1), to: day(days === 0 ? 1 : 0) };
}
function blank(name: string): Line {
  return {
    name,
    recipients: 0,
    sent: 0,
    delivered: 0,
    reads: 0,
    replies: 0,
    failed: 0,
    recovered: 0,
    campaigns: 0,
    retryable: 0,
    buttons: 0,
  };
}
function add(line: Line, counts: Counts) {
  for (const key of fields) line[key] += counts[key];
}
function group(map: Map<string, Line>, name: string, line: Line) {
  const item = map.get(name) ?? blank(name);
  add(item, line);
  item.campaigns++;
  item.retryable += line.retryable;
  item.buttons += line.buttons;
  map.set(name, item);
}
function period(day: string, unit: Interval) {
  if (unit === 'Day') return day;
  if (unit === 'Month') return day.slice(0, 7);
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}
export function pct(n: number, d: number) {
  return d ? ((100 * n) / d).toFixed(1) + '%' : '\u2014';
}
export function score(row: Line, rank: Ranking) {
  switch (rank) {
    case 'Delivery rate':
      return row.sent ? row.delivered / row.sent : -1;
    case 'Read rate':
      return row.delivered ? row.reads / row.delivered : -1;
    case 'Reply rate':
      return row.delivered ? row.replies / row.delivered : -1;
    case 'Failures':
      return row.failed;
    default:
      return row.sent;
  }
}
export function summarize(
  campaigns: Campaign[],
  filter: typeof allFilters,
  unit: Interval,
  rank: Ranking
) {
  const templates = new Map<string, Line>(),
    periods = new Map<string, Line>(),
    timing = new Map<string, Line>();
  const failures = new Map<string, number>(),
    buttons = new Map<string, number>();
  const rows: Line[] = [];
  const total = blank('Total');
  const selected = new Set(filter.campaign.split(',').filter(Boolean));
  const search = filter.search.trim().toLowerCase();
  for (const c of campaigns) {
    if (
      (selected.size && !selected.has(c.id)) ||
      (filter.template && c.template_name !== filter.template) ||
      (filter.status && c.status !== filter.status) ||
      !c.name.toLowerCase().includes(search)
    )
      continue;
    const segments = c.segments.filter(
      (s) => !filter.sender || (s.sender ?? 'unknown') === filter.sender
    );
    if (filter.sender && !segments.length) continue;
    const row: Line = {
      ...blank(c.name),
      campaigns: 1,
      id: c.id,
      template: c.template_name,
      launch: c.launch,
      status: c.status,
    };
    for (const s of segments) {
      add(row, s);
      for (const [key, n] of Object.entries(s.errors ?? {})) {
        failures.set(key, (failures.get(key) ?? 0) + n);
        if (isRetryableBroadcastErrorCode(key)) row.retryable += n;
      }
      for (const [key, n] of Object.entries(s.buttons ?? {})) {
        buttons.set(key, (buttons.get(key) ?? 0) + n);
        row.buttons += n;
      }
    }
    if (!c.segments.length) row.recipients = c.total_recipients;
    add(total, row);
    total.campaigns++;
    total.retryable += row.retryable;
    total.buttons += row.buttons;
    rows.push(row);
    group(templates, c.template_name, row);
    const day = c.launch.slice(0, 10);
    group(periods, period(day, unit), row);
    if (row.sent) {
      const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][
        new Date(day + 'T00:00:00Z').getUTCDay()
      ];
      group(timing, weekday + ' ' + c.launch.slice(11, 13) + ':00', row);
    }
  }
  const sorted = (a: Line, b: Line) =>
    score(b, rank) - score(a, rank) || b.sent - a.sent;
  if (rank !== 'Latest') rows.sort(sorted);
  const breakdown = (map: Map<string, number>) =>
    [...map.entries()].sort((a, b) => b[1] - a[1]);
  return {
    rows,
    total,
    templates: [...templates.values()].sort(sorted),
    periods: [...periods.values()].sort((a, b) => a.name.localeCompare(b.name)),
    timing: [...timing.values()].sort(
      (a, b) =>
        score(b, 'Reply rate') - score(a, 'Reply rate') ||
        b.delivered - a.delivered
    ),
    failures: breakdown(failures),
    buttons: breakdown(buttons),
  };
}

// Keep spreadsheet applications from evaluating contact-supplied button labels or campaign names.
export function spreadsheetText(value: string) {
  return /^[\s]*[=+@-]/.test(value) ? "'" + value : value;
}

export const views = [
  'Campaigns',
  'Templates',
  'Trends',
  'Launch times',
  'Failures',
  'Quick replies',
] as const;
export const ranks = [
  'Latest',
  'Delivery rate',
  'Read rate',
  'Reply rate',
  'Failures',
] as const;
export const intervals = ['Day', 'Week', 'Month'] as const;
export type View = (typeof views)[number];
export const pageSize = 20;
export type ReportRow = { id?: string; cells: string[]; code?: string };
export type BroadcastPage = {
  combined?: string[];
  total: Line;
  hours: number;
  count: number;
  page: number;
  rows: ReportRow[];
  headers: string[];
  trend: Line[];
  trendCount: number;
  senders: string[];
  templates: string[];
  campaignName?: string;
  timestamp: number;
};
type Summary = ReturnType<typeof summarize>;
export function table(summary: Summary, view: View, includeTotal = false) {
  const campaign = view === 'Campaigns';
  if (view === 'Failures' || view === 'Quick replies') {
    const failed = view === 'Failures';
    const list = failed ? summary.failures : summary.buttons;
    return {
      count: list.length,
      headers: failed
        ? [
            'Meta code',
            'Reason',
            'Failed',
            'Share of failures',
            'Retry eligible',
          ]
        : ['Quick reply', 'Recipients', 'Share of delivered'],
      row: (i: number): ReportRow => {
        const [key, n] = list[i];
        if (!failed)
          return { cells: [key, String(n), pct(n, summary.total.delivered)] };
        const reason =
          key === '131026'
            ? 'Undeliverable'
            : key === '131049'
              ? 'Marketing delivery limit'
              : key === '130472'
                ? 'WhatsApp experiment'
                : key === 'other'
                  ? 'No Meta code'
                  : 'Other Meta error';
        return {
          code: key,
          cells: [
            key === 'other' ? 'Other' : '#' + key,
            reason,
            String(n),
            pct(n, summary.total.failed),
            isRetryableBroadcastErrorCode(key) ? 'Yes' : 'No',
          ],
        };
      },
    };
  }
  const list = campaign
    ? summary.rows
    : view === 'Templates'
      ? summary.templates
      : view === 'Trends'
        ? summary.periods
        : summary.timing;
  const headers = [
    ...(campaign
      ? ['Campaign', 'Template', 'Start (IST)', 'Status']
      : [
          view === 'Templates'
            ? 'Template'
            : view === 'Trends'
              ? 'Period start'
              : 'Start (IST)',
          'Campaigns',
        ]),
    'Recipients',
    'Sent',
    'Delivered',
    'Delivery %',
    'Read',
    'Read %',
    'Replied',
    'Reply %',
    'Failed',
    'Retry eligible',
    'Delivered after retry',
    'Quick replies',
  ];
  return {
    headers,
    count: list.length + (includeTotal && campaign ? 1 : 0),
    row: (i: number): ReportRow => {
      const r = list[i] ?? { ...summary.total, name: 'Combined total' };
      return {
        id: r.id,
        cells: [
          r.name,
          ...(campaign
            ? [
                r.template ?? '',
                r.launch?.slice(0, 16).replace('T', ' ') ?? '',
                r.status ?? '',
              ]
            : [String(r.campaigns)]),
          String(r.recipients),
          String(r.sent),
          String(r.delivered),
          pct(r.delivered, r.sent),
          String(r.reads),
          pct(r.reads, r.delivered),
          String(r.replies),
          pct(r.replies, r.delivered),
          String(r.failed),
          String(r.retryable),
          String(r.recovered),
          String(r.buttons),
        ],
      };
    },
  };
}
export function slicePage(
  data: Report,
  summary: Summary,
  view: View,
  page: number,
  stamp: number
): BroadcastPage {
  const t = table(summary, view);
  const current = Math.max(1, Math.min(Math.ceil(t.count / pageSize), page));
  const start = (current - 1) * pageSize;
  const senders = new Set<string>(),
    templates = new Set<string>();
  for (const campaign of data.campaigns) {
    if (templates.size < 100) templates.add(campaign.template_name);
    for (const s of campaign.segments)
      if (senders.size < 100) senders.add(s.sender ?? 'unknown');
  }
  return {
    total: summary.total,
    hours: data.hours,
    count: t.count,
    page: current,
    headers: t.headers,
    rows: Array.from({ length: Math.min(pageSize, t.count - start) }, (_, i) =>
      t.row(start + i)
    ),
    trend: summary.periods.slice(-30),
    trendCount: summary.periods.length,
    senders: [...senders].sort(),
    templates: [...templates].sort(),
    campaignName: summary.rows.length === 1 ? summary.rows[0].name : undefined,
    timestamp: stamp,
  };
}
