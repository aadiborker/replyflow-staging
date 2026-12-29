import type { AudienceConfig, CustomFieldFilter } from '@/hooks/use-broadcast-sending';
import type { createClient } from '@/lib/supabase/client';

type Supabase = ReturnType<typeof createClient>;
const PAGE_SIZE = 500;

async function collectContactIds(
  fetchPage: (from: number, to: number) => PromiseLike<{
    data: { contact_id: string }[] | null;
    error: { message: string } | null;
  }>,
) {
  const ids = new Set<string>();
  let offset = 0;
  for (;;) {
    const { data, error } = await fetchPage(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    if (!data?.length) return ids;
    for (const row of data) ids.add(row.contact_id);
    offset += data.length;
    if (data.length < PAGE_SIZE) return ids;
  }
}

export function fetchTaggedContactIds(supabase: Supabase, tagIds: string[]) {
  return collectContactIds((from, to) =>
    supabase
      .from('contact_tags')
      .select('contact_id')
      .in('tag_id', tagIds)
      .order('contact_id')
      .order('tag_id')
      .range(from, to),
  );
}

export function fetchCustomFieldContactIds(supabase: Supabase, filter: CustomFieldFilter) {
  const { fieldId, operator, value } = filter;
  return collectContactIds((from, to) => {
    let query = supabase
      .from('contact_custom_values')
      .select('contact_id')
      .eq('custom_field_id', fieldId);
    if (operator === 'is') query = query.eq('value', value);
    else if (operator === 'is_not') query = query.neq('value', value);
    else query = query.ilike('value', `%${value}%`);
    return query.order('contact_id').range(from, to);
  });
}

async function countViaRpc(
  supabase: Supabase,
  includeTagIds: string[] | null,
  excludeTagIds: string[] | undefined,
): Promise<number> {
  const { data, error } = await supabase.rpc('count_broadcast_audience', {
    p_include_tag_ids: includeTagIds,
    p_exclude_tag_ids: excludeTagIds?.length ? excludeTagIds : null,
    p_require_all_include: true,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

export async function countBroadcastAudience(
  supabase: Supabase,
  audience: AudienceConfig,
): Promise<number | null> {
  const { type, tagIds, customField, contactIds, csvContacts, excludeTagIds } = audience;
  if (type === 'csv') return csvContacts?.length || null;

  // all / tags → one SQL count (includes exclude-tag anti-join)
  if (type === 'all') {
    return countViaRpc(supabase, null, excludeTagIds);
  }

  if (type === 'tags' && tagIds?.length) {
    return countViaRpc(supabase, tagIds, excludeTagIds);
  }

  // Hand-picked / custom field still need set math (small or already paged).
  let included: Set<string>;
  if (type === 'contacts' && contactIds?.length) {
    included = new Set(contactIds);
  } else if (type === 'custom_field' && customField?.fieldId && customField.value) {
    included = await fetchCustomFieldContactIds(supabase, customField);
  } else {
    return null;
  }

  if (excludeTagIds?.length) {
    const excluded = await fetchTaggedContactIds(supabase, excludeTagIds);
    for (const id of excluded) included.delete(id);
  }
  return included.size;
}
