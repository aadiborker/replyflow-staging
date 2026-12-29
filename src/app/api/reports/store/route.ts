import {
  requireRole,
  ForbiddenError,
  toErrorResponse,
} from '@/lib/auth/account';
import { normalizeEnabledModules } from '@/lib/account-modules';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  cells,
  headers,
  lists,
  stores,
  cursorFor,
  splitCursor,
  storeBounds,
  type Kind,
  type StoreRow,
} from '@/lib/reports/store';
import { csvEscape } from '@/lib/reports/export-table';
import { spreadsheetText } from '@/lib/reports/broadcasts';

const noCache = { 'Cache-Control': 'private, no-store' };
const invalid = (error: string) => Response.json({ error }, { status: 400 });
export async function GET(request: Request) {
  try {
    const { accountId, account } = await requireRole('admin');
    if (!normalizeEnabledModules(account.enabled_modules).includes('commerce'))
      throw new ForbiddenError('Commerce reports are disabled.');
    const params = new URL(request.url).searchParams;
    const platform = params.get('platform') ?? '';
    const from = params.get('from') ?? '',
      to = params.get('to') ?? '';
    const bounds = storeBounds(from, to);
    if (!Object.hasOwn(stores, platform) || !bounds)
      return invalid('Choose a store and valid date range.');
    const db = supabaseAdmin();
    const connectionTable = platform === 'shopify' ? 'shopify_connections' : 'woocommerce_connections';
    const connection = await db.from(connectionTable).select('id').eq('account_id', accountId).maybeSingle();
    if (connection.error) throw connection.error;
    if (!connection.data) throw new ForbiddenError('Store is not connected.');
    const scope = { p_account: accountId, p_platform: platform, ...bounds };
    const kind = params.get('kind') as Kind | null;
    if (!kind) {
      const { data, error } = await db
        .rpc('commerce_report_summary', scope)
        .abortSignal(request.signal);
      if (error) throw error;
      return Response.json(data, { headers: noCache });
    }
    if (!Object.hasOwn(lists, kind)) return invalid('Unknown report.');
    const csv = params.get('export') === 'csv';
    const cursor = splitCursor(csv ? '' : (params.get('cursor') ?? ''));
    if (!cursor) return invalid('Invalid page cursor.');
    const size = csv ? 200 : 20;
    async function fetchPage(after: NonNullable<typeof cursor>) {
      const { data, error } = await db
        .rpc('commerce_report_page', {
          ...scope,
          p_kind: kind,
          ...after,
          p_limit: size + 1,
        })
        .abortSignal(request.signal);
      if (error) throw error;
      const rows: StoreRow[] = data ?? [];
      return {
        rows: rows.slice(0, size),
        next: rows.length > size ? cursorFor(rows[size - 1]) : null,
      };
    }
    let page = await fetchPage(cursor);
    if (!csv) return Response.json(page, { headers: noCache });
    const encoder = new TextEncoder();
    let first = true;
    return new Response(
      new ReadableStream({
        async pull(controller) {
          if (request.signal.aborted) {
            controller.close();
            return;
          }
          if (!first && page.next)
            page = await fetchPage(splitCursor(page.next)!);
          let text = first ? '\uFEFF' + headers(kind!).join(',') + '\r\n' : '';
          first = false;
          for (const row of page.rows)
            text +=
              cells(row)
                .map((v) => csvEscape(spreadsheetText(v)))
                .join(',') + '\r\n';
          controller.enqueue(encoder.encode(text));
          if (!page.next) controller.close();
        },
      }),
      {
        headers: {
          ...noCache,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition':
            'attachment; filename="' +
            platform +
            '-' +
            kind +
            '-' +
            (kind === 'pending' ? 'current' : from + '-' + to) +
            '.csv"',
        },
      }
    );
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === 'PGRST202')
      return Response.json(
        { error: 'Apply migration 095 to enable store reports.' },
        { status: 503 }
      );
    if (code === '57014')
      return invalid('Report timed out. Choose a shorter date range.');
    return toErrorResponse(e);
  }
}
