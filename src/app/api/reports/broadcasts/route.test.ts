import { describe, it, expect, vi } from 'vitest';
import { GET, PATCH, POST } from './route';
import { requireRole } from '@/lib/auth/account';
import { buildPrintableTableHtml } from '@/lib/reports/export-table';

const { rpc, upsert } = vi.hoisted(() => ({
  rpc: vi.fn(),
  upsert: vi.fn(() => ({ throwOnError: async () => ({}) })),
}));
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({ rpc, from: () => ({ upsert }) }),
}));
vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({
    accountId: 'workspace1',
    account: { enabled_modules: ['reports_usage', 'broadcasts'] },
  })),
  ForbiddenError: Error,
  toErrorResponse: () => Response.json({}, { status: 403 }),
}));
const query =
  'https://test.invalid/api/reports/broadcasts?from=2026-12-01&to=2026-12-31';
const campaigns = Array.from({ length: 425 }, (_, i) => ({
  name: 'Sale ' + i,
  id: String(i),
  launch: '2026-12-01T00:00:00',
  status: 'sent',
  template_name: 'sale',
  segments: [],
  total_recipients: 5,
}));
rpc.mockResolvedValue({ data: { hours: 72, campaigns }, error: null });

describe('broadcast reports API', () => {
  it('checks access before serving even a cached page and keeps filters server-side', async () => {
    const [a, b] = await Promise.all(
      ['&page=1', '&page=2'].map((s) =>
        GET(new Request(query + s)).then((r) => r.json())
      )
    );
    expect(a.rows.length).toBe(20);
    expect(a.campaigns).toBeUndefined();
    expect(b.rows[0].id).toBe('20');
    expect(a.total.recipients).toBe(2125);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('broadcast_report', {
      p_account: 'workspace1',
      p_from: '2026-12-01',
      p_to: '2026-12-31',
    });
    expect(requireRole).toHaveBeenCalledWith('admin');
    vi.mocked(requireRole).mockRejectedValueOnce(new Error('denied'));
    expect((await GET(new Request(query))).status).toBe(403);
    const filtered = await (
      await GET(new Request(query + '&campaign=410'))
    ).json();
    expect(filtered.count).toBe(1);
    expect(filtered.rows[0].id).toBe('410');
  });
  it('pages searchable dropdown options without sending the report or recipient segments', async () => {
    const options = query + '&options=broadcasts';
    const page = await (await GET(new Request(options + '&offset=20'))).json();
    expect(page.items).toHaveLength(20);
    expect(page.more).toBe(true);
    expect(page.items[0].id).toBe('20');
    expect(page.items[0]).not.toHaveProperty('segments');
    expect(page).not.toHaveProperty('total');
    const match = await (
      await GET(new Request(options + '&search=sALE%20424'))
    ).json();
    expect(match.items.map((item: { id: string }) => item.id)).toEqual(['424']);
    expect(match.more).toBe(false);
    expect((await GET(new Request(options + '&offset=-1'))).status).toBe(400);
  });
  it('combines only selected batches across pages and exports the full selection once', async () => {
    const params = new URL(query).searchParams;
    const ids = Array.from({ length: 25 }, (_, i) => String(i * 2));
    params.set('campaign', [...ids, '2', 'unavailable'].join(','));
    params.set('page', '2');
    const send = (body: URLSearchParams) =>
      POST(new Request(query.split('?')[0], { method: 'POST', body }));
    const page = await (await send(params)).json();
    expect(page.count).toBe(25);
    expect(page.rows.map((row: { id: string }) => row.id)).toEqual(
      ids.slice(20)
    );
    expect(page.total.recipients).toBe(125);
    expect(page.combined[4]).toBe('125');
    const csv = await (
      await send(
        new URLSearchParams({ filters: params.toString(), export: 'csv' })
      )
    ).text();
    expect(csv.trim().split('\n')).toHaveLength(27);
    expect(csv).toContain('Sale 48,');
    expect(csv).not.toContain('Sale 1,');
    expect(csv).toContain('Combined total,,,,125,');
  });

  it('streams all CSV rows and returns a downloadable Excel workbook', async () => {
    const csv = await (await GET(new Request(query + '&export=csv'))).text();
    expect(csv.trim().split('\n')).toHaveLength(426);
    expect(csv).toContain('Sale 424');
    const excel = await GET(new Request(query + '&export=xlsx'));
    expect(excel.headers.get('Content-Disposition')).toContain('.xlsx');
    expect(new Uint8Array(await excel.arrayBuffer()).slice(0, 2)).toEqual(
      new Uint8Array([80, 75])
    );
  });
  it('validates the interval and workspace reply setting', async () => {
    expect(
      (await GET(new Request(query.replace('12-01', '13-01')))).status
    ).toBe(400);
    const save = (hours: number) =>
      PATCH(
        new Request(query, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hours }),
        })
      );
    expect((await save(0)).status).toBe(400);
    expect((await save(48)).status).toBe(200);
    expect(upsert).toHaveBeenCalledWith({
      account_id: 'workspace1',
      reply_hours: 48,
    });
  });
  it('escapes names and includes a chart in the printable page', () => {
    const html = buildPrintableTableHtml(
      'A & B',
      'December',
      ['Campaign'],
      [['<sale>']],
      [],
      [{ label: 'Sent', value: 10 }]
    );
    expect(html).toContain('A &amp; B');
    expect(html).toContain('&lt;sale&gt;');
    expect(html).toContain('width:100%');
  });
});
