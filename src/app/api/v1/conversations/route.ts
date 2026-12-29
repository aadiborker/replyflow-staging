// ============================================================
// GET /api/v1/conversations — list conversations (scope: conversations:read)
//
// Keyset-paginated (newest first). Filters: `?status=` (open/pending/
// closed) and `?contact_id=`. Each conversation embeds its contact +
// tags via the shared CONVERSATION_SELECT.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { okList, fail, toApiErrorResponse } from '@/lib/api/v1/respond';
import {
  parseListParams,
  keysetFilterOn,
  buildPageBy,
} from '@/lib/api/v1/pagination';
import {
  CONVERSATION_SELECT,
  normalizeConversation,
} from '@/lib/inbox/conversations';
import { serializeConversation } from '@/lib/api/v1/conversations';
import type { Conversation } from '@/types';

type ConversationListRow = Conversation & {
  last_message_at?: string | null;
  created_at: string;
  id: string;
};

export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'conversations:read');
    const { limit, cursor } = parseListParams(request);
    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    const contactId = url.searchParams.get('contact_id');
    // Default: recent activity (matches Inbox). Opt into created_at for
    // legacy integrators: ?sort=created_at
    const sort =
      url.searchParams.get('sort') === 'created_at'
        ? 'created_at'
        : 'last_message_at';

    let query = ctx.supabase
      .from('conversations')
      .select(CONVERSATION_SELECT)
      .eq('account_id', ctx.accountId);

    if (status) query = query.eq('status', status);
    if (contactId) query = query.eq('contact_id', contactId);

    query = query
      .order(sort, { ascending: false, nullsFirst: false })
      .order('id', { ascending: false })
      .limit(limit + 1);

    const kf = keysetFilterOn(cursor, sort);
    if (kf) query = query.or(kf);

    const { data, error } = await query;
    if (error) {
      console.error('[api/v1/conversations] list error:', error);
      return fail('internal', 'Failed to list conversations', 500);
    }

    const rows = (data ?? []) as ConversationListRow[];
    const { items, nextCursor } = buildPageBy(rows, limit, (row) =>
      sort === 'last_message_at'
        ? row.last_message_at ?? row.created_at
        : row.created_at,
    );
    return okList(
      items.map((r) =>
        serializeConversation(normalizeConversation(r as Conversation))
      ),
      nextCursor
    );
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
