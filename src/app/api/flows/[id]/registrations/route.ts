import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { hasModule, normalizeEnabledModules } from '@/lib/account-modules';
import { supabaseAdmin } from '@/lib/flows/admin-client';

const pageSize = 50;
const exportBatchSize = 500;
/** Hard cap so `?all=1` cannot pull unbounded rows into one JSON payload. */
const maxExportRows = 20_000;
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { accountId, account, supabase } = await getCurrentAccount();
    if (!hasModule(normalizeEnabledModules(account.enabled_modules), 'flows')) {
      return Response.json({ error: 'Flows is disabled' }, { status: 403, headers });
    }
    const { data: flow, error: flowError } = await supabase
      .from('flows')
      .select('id, name')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle();
    if (flowError) throw flowError;
    if (!flow)
      return Response.json(
        { error: 'Flow not found' },
        { status: 404, headers }
      );

    const searchParams = new URL(request.url).searchParams;
    const search = (searchParams.get('q') ?? '').trim().slice(0, 120);
    const page = Number(searchParams.get('page') ?? '1');
    const all = searchParams.get('all') === '1';
    if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
      return Response.json({ error: 'Invalid page' }, { status: 400, headers });
    }

    const db = supabaseAdmin();
    function query(count?: 'exact') {
      const result = db
        .from('flow_registrations')
        .select('id, name, phone, registered_at', { count })
        .eq('account_id', accountId)
        .eq('flow_id', id)
        .order('id', { ascending: false });
      if (!search) return result;
      const digits = search.replace(/\D/g, '');
      if (digits && /^[+\d\s().-]+$/.test(search)) {
        return result.like('phone', `%${digits}%`);
      }
      const literal = search.replace(/[\\%_]/g, '\\$&');
      return result.ilike('name', `%${literal}%`);
    }

    if (!all) {
      const offset = (page - 1) * pageSize;
      const { data, count, error } = await query('exact').range(
        offset,
        offset + pageSize - 1
      );
      if (error) throw error;
      return Response.json(
        { flow, entries: data, total: count, pageSize },
        { headers }
      );
    }

    const entries = [];
    let before: number | undefined;
    let truncated = false;
    while (true) {
      const batch = query().limit(exportBatchSize);
      if (before !== undefined) batch.lt('id', before);
      const { data, error } = await batch;
      if (error) throw error;
      if (!data.length) break;
      const room = maxExportRows - entries.length;
      if (data.length > room) {
        entries.push(...data.slice(0, room));
        truncated = true;
        break;
      }
      entries.push(...data);
      before = data[data.length - 1].id;
      if (entries.length >= maxExportRows) {
        truncated = true;
        break;
      }
    }
    return Response.json({ flow, entries, truncated }, { headers });
  } catch (error) {
    return toErrorResponse(error);
  }
}
