import type { SupabaseClient } from '@supabase/supabase-js';

import { extractOrderStatus } from './order';

export async function observeOrderStatus(
  ctx: { db: SupabaseClient; accountId: string; storeUrl: string; payload: Record<string, unknown> },
  isUpdate: boolean,
) {
  const { db, accountId, storeUrl, payload } = ctx;
  const status = extractOrderStatus(payload);
  const modifiedAt = payload.date_modified_gmt ?? payload.date_created_gmt;
  if (!status || payload.id == null || typeof modifiedAt !== 'string') {
    return null;
  }

  const timestamp = /(?:Z|[+-]\d{2}:\d{2})$/i.test(modifiedAt)
    ? modifiedAt
    : `${modifiedAt}Z`;
  if (!Number.isFinite(Date.parse(timestamp))) return null;

  const { data, error } = await db.rpc('observe_woocommerce_order_status', {
    p_account_id: accountId,
    p_store_url: storeUrl,
    p_order_id: String(payload.id),
    p_status: status,
    p_modified_at: timestamp,
    p_is_update: isUpdate,
  });
  if (error) throw error;
  // PostgREST may return uuid as string; coerce so a valid transition is never dropped.
  if (data == null || data === '') return null;
  return String(data);
}
