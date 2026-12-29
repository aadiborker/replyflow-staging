import type { SupabaseClient } from '@supabase/supabase-js';
import type { BroadcastRecipient, RecipientStatus } from '@/types';
import {
  DEFAULT_UNDELIVERED_RETRY_HOURS,
  undeliveredSentBeforeIso,
} from '@/lib/broadcasts/undelivered';
import {
  isRetryableBroadcastErrorCode,
  type BroadcastErrorSummaryRow,
} from '@/lib/broadcasts/error-summary';
import type { BroadcastButtonTapRow } from '@/lib/broadcasts/button-taps';

export const RECIPIENT_PAGE_SIZE = 100;

export const RECIPIENT_SELECT =
  'id, broadcast_id, contact_id, status, send_claimed, sent_at, delivered_at, read_at, replied_at, tapped_button, error_message, whatsapp_message_id, created_at, contact:contacts(id, name, phone)';

export type RecipientFilter = RecipientStatus | 'all' | 'undelivered';

type Db = SupabaseClient;

function applyRecipientFilters(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query: any,
  opts: {
    statusFilter: RecipientFilter;
    errorCodeFilter: string | null;
    buttonFilter: string | null;
  },
) {
  let q = query;
  const { statusFilter, errorCodeFilter, buttonFilter } = opts;

  if (statusFilter === 'undelivered') {
    q = q
      .eq('status', 'sent')
      .is('delivered_at', null)
      .lt('sent_at', undeliveredSentBeforeIso(DEFAULT_UNDELIVERED_RETRY_HOURS));
  } else if (statusFilter !== 'all') {
    q = q.eq('status', statusFilter);
  }

  if (buttonFilter) {
    q = q.eq('tapped_button', buttonFilter);
  }

  if (errorCodeFilter) {
    q = q.eq('status', 'failed');
    if (errorCodeFilter === 'other') {
      // No Meta `#NNNNN` code in the error string (POSIX regex via PostgREST).
      q = q.or(
        'error_message.is.null,error_message.not.match.#\\d{5,6}',
      );
    } else {
      q = q.ilike('error_message', `%#${errorCodeFilter}%`);
    }
  }

  return q;
}

export async function fetchRecipientPage(
  db: Db,
  broadcastId: string,
  opts: {
    page: number;
    pageSize?: number;
    statusFilter: RecipientFilter;
    errorCodeFilter: string | null;
    buttonFilter: string | null;
  },
): Promise<{ rows: BroadcastRecipient[]; total: number }> {
  const pageSize = opts.pageSize ?? RECIPIENT_PAGE_SIZE;
  const from = opts.page * pageSize;
  const to = from + pageSize - 1;

  let query = db
    .from('broadcast_recipients')
    .select(RECIPIENT_SELECT, { count: 'exact' })
    .eq('broadcast_id', broadcastId)
    // Chronological by send time (pending/null sent_at last), then stable id.
    .order('sent_at', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true })
    .order('id');

  query = applyRecipientFilters(query, opts);

  const { data, error, count } = await query.range(from, to);
  if (error) throw error;

  return {
    rows: (data ?? []) as unknown as BroadcastRecipient[],
    total: count ?? 0,
  };
}

/** Stream all matching recipients for CSV export (page size 500). */
export async function fetchAllRecipientsForExport(
  db: Db,
  broadcastId: string,
  opts: {
    statusFilter: RecipientFilter;
    errorCodeFilter: string | null;
    buttonFilter: string | null;
  },
): Promise<BroadcastRecipient[]> {
  const pageSize = 500;
  const all: BroadcastRecipient[] = [];
  for (let page = 0; ; page++) {
    const { rows } = await fetchRecipientPage(db, broadcastId, {
      ...opts,
      page,
      pageSize,
    });
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}

export async function fetchBroadcastErrorSummary(
  db: Db,
  broadcastId: string,
): Promise<BroadcastErrorSummaryRow[]> {
  const { data, error } = await db.rpc('summarize_broadcast_error_codes', {
    p_broadcast_id: broadcastId,
  });
  if (error) throw error;
  return ((data ?? []) as { code: string; cnt: number }[]).map((r) => ({
    code: r.code,
    count: Number(r.cnt),
  }));
}

export async function fetchBroadcastButtonTapSummary(
  db: Db,
  broadcastId: string,
): Promise<BroadcastButtonTapRow[]> {
  const { data, error } = await db.rpc('summarize_broadcast_button_taps', {
    p_broadcast_id: broadcastId,
  });
  if (error) throw error;
  return ((data ?? []) as { button: string; cnt: number }[]).map((r) => ({
    button: r.button,
    count: Number(r.cnt),
  }));
}

export function canResendRecipient(recipient: BroadcastRecipient): boolean {
  return (
    (recipient.status === 'pending' || recipient.status === 'failed') &&
    !recipient.send_claimed &&
    !recipient.whatsapp_message_id &&
    !recipient.sent_at
  );
}

export async function countResendablePending(
  db: Db,
  broadcastId: string,
): Promise<number> {
  const { count, error } = await db
    .from('broadcast_recipients')
    .select('id', { count: 'exact', head: true })
    .eq('broadcast_id', broadcastId)
    .eq('status', 'pending')
    .eq('send_claimed', false)
    .is('whatsapp_message_id', null)
    .is('sent_at', null);
  if (error) throw error;
  return count ?? 0;
}

export async function countResendableFailed(
  db: Db,
  broadcastId: string,
  errorCodeFilter: string | null,
): Promise<number> {
  // Use the same RPC as the "Why deliveries failed" cards.
  // Embedding `#` inside PostgREST `.or('…ilike.%#131049%…')` breaks the
  // filter URL and the UI was swallowing that as Retry (0).
  if (
    errorCodeFilter &&
    errorCodeFilter !== 'other' &&
    !isRetryableBroadcastErrorCode(errorCodeFilter)
  ) {
    return 0;
  }

  const summary = await fetchBroadcastErrorSummary(db, broadcastId);
  if (errorCodeFilter) {
    return summary.find((row) => row.code === errorCodeFilter)?.count ?? 0;
  }
  return summary.reduce((sum, row) => {
    if (!isRetryableBroadcastErrorCode(row.code)) return sum;
    return sum + row.count;
  }, 0);
}

export async function fetchRepliedRecipientsPage(
  db: Db,
  broadcastId: string,
  limit = 500,
): Promise<BroadcastRecipient[]> {
  const { data, error } = await db
    .from('broadcast_recipients')
    .select(RECIPIENT_SELECT)
    .eq('broadcast_id', broadcastId)
    .eq('status', 'replied')
    .order('replied_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as BroadcastRecipient[];
}
