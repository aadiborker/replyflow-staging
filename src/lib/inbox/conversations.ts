import type { SupabaseClient } from "@supabase/supabase-js";
import type { Conversation, Contact, Tag } from "@/types";

/**
 * Full embed (contact + tags). Fine for single-row hydrate; too heavy for
 * large Inbox list fetches under RLS / statement_timeout.
 */
export const CONVERSATION_SELECT =
  "*, contact:contacts(*, contact_tags(tags(*)))";

/**
 * List fetch: contact only. Tags are loaded in a second batched query
 * ({@link attachContactTagsToConversations}) for the page's contact ids.
 */
/** Contact columns for list hydrate — avoids wide unused contact fields. */
const CONTACT_LIST_EMBED = [
  "id",
  "user_id",
  "account_id",
  "phone",
  "phone_normalized",
  "name",
  "email",
  "company",
  "avatar_url",
  "created_source",
  "created_at",
  "updated_at",
].join(",");

export const CONVERSATION_LIST_SELECT = `*, contact:contacts(${CONTACT_LIST_EMBED})`;

/** Page size for the Inbox list — keep small so nested RLS stays under ~8s. */
export const INBOX_PAGE_SIZE = 50;

/**
 * Default Inbox window. Large accounts (Campco ~38k broadcast threads)
 * should not present an endless Load-more through every historical send.
 */
export const INBOX_RECENT_DAYS = 7;

/** Raw shape returned by {@link CONVERSATION_SELECT} before flattening. */
type RawContact = Contact & { contact_tags?: { tags: Tag | null }[] };
type RawConversation = Omit<Conversation, "contact"> & {
  contact?: RawContact | null;
};

/**
 * Flatten the embedded `contact_tags(tags(*))` join into `contact.tags`.
 * Safe to call on rows fetched with {@link CONVERSATION_SELECT}; a row with
 * no contact (e.g. a freshly-inserted conversation) passes through untouched.
 */
export function normalizeConversation(raw: RawConversation): Conversation {
  const rawContact = raw.contact;
  if (!rawContact) return raw as Conversation;

  const { contact_tags, ...contact } = rawContact;
  return {
    ...raw,
    contact: {
      ...contact,
      tags: (contact_tags ?? [])
        .map((ct) => ct.tags)
        .filter((t): t is Tag => t != null),
    },
  };
}

export function normalizeConversations(
  rows: RawConversation[],
): Conversation[] {
  return rows.map(normalizeConversation);
}

/**
 * Attach `contact.tags` for a page of conversations via one contact_tags
 * query (avoids PostgREST nested embeds that time out on large accounts).
 */
export async function attachContactTagsToConversations(
  db: SupabaseClient,
  conversations: Conversation[],
): Promise<Conversation[]> {
  const contactIds = [
    ...new Set(
      conversations
        .map((c) => c.contact_id || c.contact?.id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (contactIds.length === 0) return conversations;

  const tagsByContact = new Map<string, Tag[]>();
  const chunk = 100;
  for (let i = 0; i < contactIds.length; i += chunk) {
    const slice = contactIds.slice(i, i + chunk);
    const { data, error } = await db
      .from("contact_tags")
      .select("contact_id, tags(*)")
      .in("contact_id", slice);
    if (error) {
      console.error("Failed to load contact tags for inbox:", {
        message: error.message,
        details: error.details,
        hint: error.hint,
        code: error.code,
      });
      break;
    }
    for (const row of data ?? []) {
      const contactId = row.contact_id as string;
      // PostgREST may type the many-to-one embed as Tag or Tag[].
      const embedded = row.tags as Tag | Tag[] | null;
      const tags = !embedded
        ? []
        : Array.isArray(embedded)
          ? embedded
          : [embedded];
      if (tags.length === 0) continue;
      const list = tagsByContact.get(contactId) ?? [];
      list.push(...tags);
      tagsByContact.set(contactId, list);
    }
  }

  return conversations.map((conv) => {
    const contactId = conv.contact_id || conv.contact?.id;
    if (!contactId || !conv.contact) return conv;
    return {
      ...conv,
      contact: {
        ...conv.contact,
        tags: tagsByContact.get(contactId) ?? conv.contact.tags ?? [],
      },
    };
  });
}

/**
 * Newest activity first. Rows with no `last_message_at` (empty shells that
 * still show "No messages yet") sink to the bottom — Postgres DESC puts
 * NULLs first by default, which buried real threads under empty contacts.
 */
export function sortConversationsByRecent(
  conversations: Conversation[],
): Conversation[] {
  return [...conversations].sort((a, b) => {
    const aAt = a.last_message_at
      ? new Date(a.last_message_at).getTime()
      : 0;
    const bAt = b.last_message_at
      ? new Date(b.last_message_at).getTime()
      : 0;
    if (bAt !== aAt) return bAt - aAt;
    return (b.created_at ?? "").localeCompare(a.created_at ?? "");
  });
}

export interface ContactFilters {
  /** Tag ids; a conversation matches if its contact has ANY of them (OR). */
  tagIds: string[];
  /** Exact company match, or null for no company filter. */
  company: string | null;
}

/**
 * Whether a conversation passes the contact-based Inbox filters (issue #272).
 * Empty `tagIds` and null `company` are no-ops, so the default (no filters)
 * always matches. Tags use OR logic, consistent with Broadcast audiences.
 */
export function matchesContactFilters(
  conversation: Conversation,
  { tagIds, company }: ContactFilters,
): boolean {
  if (tagIds.length > 0) {
    const contactTagIds = conversation.contact?.tags ?? [];
    if (!contactTagIds.some((t) => tagIds.includes(t.id))) return false;
  }

  if (company !== null && conversation.contact?.company?.trim() !== company) {
    return false;
  }

  return true;
}
