import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET } from './route';
import { requireRole } from '@/lib/auth/account';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => ({
  rpc,
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'connection' }, error: null }) }) }) }),
}) }));
vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({
    accountId: 'workspace',
    account: { enabled_modules: ['commerce'] },
  })),
  ForbiddenError: Error,
  toErrorResponse: () => Response.json({}, { status: 403 }),
}));
const query =
  'https://example.org/api/reports/store?from=2026-12-01&to=2026-12-16&platform=';
const get = (s: string) => GET(new Request(query + s));
const rows = Array.from({ length: 201 }, (_, i) => ({
  id: '00000000-0000-0000-0000-' + String(i).padStart(12, '0'),
  event_at: '2026-12-15T10:00:00.123456+00:00',
  customer_name: 'Test ' + i,
}));
const reply = (data: unknown) => ({
  abortSignal: async () => ({ data, error: null }),
});
beforeEach(() => {
  rpc.mockReset();
});
describe('store reports', () => {
  it.each(['woocommerce', 'shopify'])(
    'requests only the %s summary for the signed-in workspace',
    async (platform) => {
      rpc.mockReturnValue(reply({ counts: { sent: 20000 } }));
      const res = await get(platform + '&account=other');
      expect(await res.json()).toEqual({ counts: { sent: 20000 } });
      expect(requireRole).toHaveBeenCalledWith('admin');
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith('commerce_report_summary', {
        p_account: 'workspace',
        p_platform: platform,
        p_start: '2026-11-30T18:30:00.000Z',
        p_end: '2026-12-16T18:30:00.000Z',
      });
    }
  );
  it('limits pages and preserves microseconds and IDs across tied timestamps', async () => {
    rpc
      .mockReturnValueOnce(reply(rows.slice(0, 21)))
      .mockReturnValueOnce(reply(rows.slice(20, 21)));
    const first = await (await get('shopify&kind=recovered')).json();
    expect(first.rows).toHaveLength(20);
    const second = await (
      await get(
        'shopify&kind=recovered&cursor=' + encodeURIComponent(first.next)
      )
    ).json();
    expect(second.next).toBeNull();
    expect(rpc).toHaveBeenLastCalledWith(
      'commerce_report_page',
      expect.objectContaining({
        p_before: rows[19].event_at,
        p_id: rows[19].id,
        p_limit: 21,
        p_platform: 'shopify',
      })
    );
  });
  it('streams the full export from bounded batches', async () => {
    rpc
      .mockReturnValueOnce(reply(rows))
      .mockReturnValueOnce(reply(rows.slice(200)));
    const res = await get('woocommerce&kind=sent&export=csv');
    expect((await res.text()).trim().split('\n')).toHaveLength(202);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenLastCalledWith(
      'commerce_report_page',
      expect.objectContaining({ p_limit: 201, p_id: rows[199].id })
    );
  });
  it('rejects disabled modules, malformed dates, cursors and unknown lists', async () => {
    vi.mocked(requireRole, { partial: true }).mockResolvedValueOnce({
      accountId: 'workspace',
      account: { id: 'workspace', name: 'Demo', enabled_modules: [] },
    });
    expect((await get('shopify')).status).toBe(403);
    for (const suffix of [
      'other',
      'shopify&kind=unknown',
      'woocommerce&kind=sent&cursor=bad',
    ])
      expect((await get(suffix)).status).toBe(400);
    expect(
      (await GET(new Request(query.replace('12-01', '02-30') + 'shopify')))
        .status
    ).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});
