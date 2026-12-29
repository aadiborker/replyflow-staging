import type { SupabaseClient } from '@supabase/supabase-js';
import type { Contact } from '@/types';
import { CONTACT_LIST_SELECT } from '@/lib/contacts/select';

export type ContactsPageResult = {
  contacts: Contact[];
  totalCount: number;
  /** True when totalCount may be approximate (fallback path). */
  estimated: boolean;
};

/**
 * Load one Contacts table page.
 *
 * Prefers `list_contacts_page` (migration 083) so Campco-scale accounts
 * avoid PostgREST `count=exact` under RLS. If the RPC is missing or
 * fails, falls back to a narrow select with `count=estimated` so the UI
 * still shows rows instead of an empty table + timeout toast.
 */
export async function fetchContactsPage(
  db: SupabaseClient,
  opts: {
    search?: string | null;
    tagIds?: string[];
    limit: number;
    offset: number;
  },
): Promise<ContactsPageResult> {
  const term = opts.search?.trim() || null;
  const tagIds = opts.tagIds ?? [];

  if (tagIds.length > 0) {
    const { data, error } = await db.rpc('filter_contacts_by_all_tags', {
      p_tag_ids: tagIds,
      p_search: term,
      p_limit: opts.limit,
      p_offset: opts.offset,
    });
    if (error) throw error;
    const rows = (data ?? []) as { contact: Contact; total_count: number }[];
    return {
      contacts: rows.map((r) => r.contact),
      totalCount: rows.length > 0 ? Number(rows[0].total_count) : 0,
      estimated: false,
    };
  }

  const { data, error } = await db.rpc('list_contacts_page', {
    p_search: term,
    p_limit: opts.limit,
    p_offset: opts.offset,
  });

  if (!error) {
    const rows = (data ?? []) as { contact: Contact; total_count: number }[];
    return {
      contacts: rows.map((r) => r.contact),
      totalCount: rows.length > 0 ? Number(rows[0].total_count) : 0,
      estimated: false,
    };
  }

  // RPC missing / not migrated yet — never use count=exact (Campco timeout).
  console.warn(
    '[contacts] list_contacts_page unavailable, using estimated count fallback:',
    error.message,
  );

  let query = db
    .from('contacts')
    .select(CONTACT_LIST_SELECT, { count: 'estimated' })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(opts.offset, opts.offset + opts.limit - 1);

  if (term) {
    const like = `%${term}%`;
    query = query.or(
      `name.ilike.${like},phone.ilike.${like},email.ilike.${like}`,
    );
  }

  const { data: rows, count, error: fallbackError } = await query;
  if (fallbackError) throw fallbackError;

  const contacts = (rows ?? []) as unknown as Contact[];
  // If planner estimate is null/0 but we got a full page, keep pagination usable.
  let totalCount = count ?? 0;
  if (contacts.length === opts.limit && totalCount < opts.offset + opts.limit) {
    totalCount = opts.offset + opts.limit + 1;
  } else if (contacts.length > 0 && totalCount < opts.offset + contacts.length) {
    totalCount = opts.offset + contacts.length;
  }

  return { contacts, totalCount, estimated: true };
}
