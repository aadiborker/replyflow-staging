import {
  intervals,
  ranks,
  views,
  summarize,
  table,
  slicePage,
  spreadsheetText,
  type Report,
} from '@/lib/reports/broadcasts';
import { csvEscape, toXlsxBlob } from '@/lib/reports/export-table';
import {
  requireRole,
  toErrorResponse,
  ForbiddenError,
} from '@/lib/auth/account';
import { normalizeEnabledModules } from '@/lib/account-modules';
import { supabaseAdmin } from '@/lib/flows/admin-client';

async function workspace() {
  const { account, accountId } = await requireRole('admin');
  const modules = normalizeEnabledModules(account.enabled_modules);
  if (!modules.includes('reports_usage') || !modules.includes('broadcasts'))
    throw new ForbiddenError('Broadcast reports are disabled.');
  return accountId;
}

function day(value: string | null) {
  if (!value || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : null;
}
const bad = (error: string) => Response.json({ error }, { status: 400 });

// Only aggregate rows are cached. Every request checks role and modules before
// accessing the account-specific entry. Coalesce concurrent chart/table requests.
type Snapshot = { data: Report; stamp: number };
const cache = new Map<
  string,
  { accountId: string; expires: number; value: Promise<Snapshot> }
>();
async function load(
  accountId: string,
  from: string,
  to: string,
  refresh: boolean
) {
  const key = [accountId, from, to].join(':');
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now() && !refresh) return hit.value;
  const value = (async () => {
    const { data, error } = await supabaseAdmin().rpc('broadcast_report', {
      p_account: accountId,
      p_from: from,
      p_to: to,
    });
    if (error) throw error;
    return { data: data as Report, stamp: Date.now() };
  })();
  if (cache.size >= 6) cache.delete(cache.keys().next().value!);
  cache.set(key, { accountId, expires: Date.now() + 60000, value });
  try {
    const snapshot = await value;
    if (
      snapshot.data.campaigns.length > 3000 &&
      cache.get(key)?.value === value
    )
      cache.delete(key);
    return snapshot;
  } catch (e) {
    if (cache.get(key)?.value === value) cache.delete(key);
    throw e;
  }
}
export function GET(request: Request) {
  return report(request);
}
// A POST body keeps long selections out of the URL, including file downloads.
export function POST(request: Request) {
  return report(request);
}
async function report(request: Request) {
  try {
    const accountId = await workspace();
    let params = new URL(request.url).searchParams;
    if (request.method === 'POST') {
      if (
        request.headers.get('sec-fetch-site') === 'cross-site' ||
        !request.headers
          .get('content-type')
          ?.startsWith('application/x-www-form-urlencoded')
      )
        return bad('Invalid request.');
      const form = new URLSearchParams(await request.text());
      params = form.has('filters')
        ? new URLSearchParams(form.get('filters')!)
        : form;
      if (form.has('export')) params.set('export', form.get('export')!);
    }
    const from = day(params.get('from')),
      to = day(params.get('to'));
    if (!from || !to || from > to) return bad('Choose a valid date range.');
    const pick = <T extends string>(options: readonly T[], key: string): T =>
      options.find((v) => v === params.get(key)) ?? options[0];
    const view = pick(views, 'view');
    const { data, stamp } = await load(
      accountId,
      from,
      to,
      params.get('refresh') === '1'
    );
    if (params.get('options') === 'broadcasts') {
      // The snapshot is ordered by launch (IST), newest first. Stop as soon
      // as we know another page exists, without building the analytics table.
      const search = (params.get('search') ?? '').trim().toLowerCase();
      const offset = Number(params.get('offset') ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0)
        return bad('Invalid offset.');
      const items = [];
      let skipped = 0;
      for (const {
        id,
        name,
        launch,
        template_name,
        status,
      } of data.campaigns) {
        if (!name.toLowerCase().includes(search)) continue;
        if (skipped++ < offset) continue;
        items.push({ id, name, launch, template_name, status });
        if (items.length > 20) break;
      }
      return Response.json(
        { items: items.slice(0, 20), more: items.length > 20 },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    const result = summarize(
      data.campaigns,
      {
        search: params.get('search') ?? '',
        template: params.get('template') ?? '',
        status: params.get('status') ?? '',
        sender: params.get('sender') ?? '',
        campaign: params.get('campaign') ?? '',
      },
      pick(intervals, 'unit'),
      pick(ranks, 'rank')
    );
    const combined =
      view === 'Campaigns' &&
      !!params.get('campaign') &&
      result.rows.length > 1;
    const format = params.get('export');
    if (format === 'csv' || format === 'xlsx') {
      const t = table(result, view, combined);
      const headers = {
        'Cache-Control': 'private, no-store',
        'Content-Disposition':
          'attachment; filename="broadcast-' +
          view.replaceAll(' ', '-') +
          '-' +
          from +
          '-' +
          to +
          '.' +
          format +
          '"',
      };
      if (format === 'xlsx') {
        const rows = Array.from({ length: t.count }, (_, i) =>
          t.row(i).cells.map(spreadsheetText)
        );
        return new Response(toXlsxBlob(view, t.headers, rows), { headers });
      }
      const encoder = new TextEncoder();
      let offset = 0;
      return new Response(
        new ReadableStream({
          pull(controller) {
            let chunk =
              offset === 0
                ? '\uFEFF' + t.headers.map(csvEscape).join(',') + '\r\n'
                : '';
            const end = Math.min(offset + 200, t.count);
            while (offset < end)
              chunk +=
                t
                  .row(offset++)
                  .cells.map((cell) => csvEscape(spreadsheetText(cell)))
                  .join(',') + '\r\n';
            controller.enqueue(encoder.encode(chunk));
            if (offset >= t.count) controller.close();
          },
        }),
        { headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' } }
      );
    }
    const page = Number(params.get('page'));
    return Response.json(
      {
        ...slicePage(
          data,
          result,
          view,
          Number.isSafeInteger(page) ? page : 1,
          stamp
        ),
        combined: combined
          ? table(result, view, true).row(result.rows.length).cells
          : undefined,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === 'PGRST202')
      return Response.json(
        { error: 'Apply migration 094 to enable broadcast reports.' },
        { status: 503 }
      );
    if (code === '57014')
      return bad('The report timed out. Choose a shorter date range.');
    return toErrorResponse(e);
  }
}

export async function PATCH(request: Request) {
  try {
    const account_id = await workspace();
    if (
      !request.headers.get('content-type')?.startsWith('application/json') ||
      request.headers.get('sec-fetch-site') === 'cross-site'
    )
      return bad('Invalid request.');
    const hours = (await request.json().catch(() => null))?.hours;
    if (!Number.isInteger(hours) || hours < 1 || hours > 720)
      return bad('Enter 1 to 720 whole hours.');
    await supabaseAdmin()
      .from('broadcast_report_settings')
      .upsert({ account_id, reply_hours: hours })
      .throwOnError();
    for (const [key, entry] of cache)
      if (entry.accountId === account_id) cache.delete(key);
    return Response.json({ hours });
  } catch (e) {
    return toErrorResponse(e);
  }
}
