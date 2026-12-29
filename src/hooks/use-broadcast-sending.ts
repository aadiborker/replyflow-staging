'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { MessageTemplate } from '@/types';

/** Minimal contact shape for audience resolution — avoids loading full rows. */
export type AudienceContact = { id: string; created_at?: string };
import type { VariableMapping } from '@/lib/broadcasts/variables';
import { fetchCustomFieldContactIds, fetchTaggedContactIds } from '@/lib/broadcasts/audience-count';
import { applyRecipientLimit } from '@/lib/broadcasts/audience-limit';
import {
  normalizeSendWindowInput,
  toBroadcastSendWindowFields,
  type SendWindowConfig,
} from '@/lib/broadcasts/send-window';

export type CustomFieldOperator = 'is' | 'is_not' | 'contains';

export interface CustomFieldFilter {
  fieldId: string;
  operator: CustomFieldOperator;
  value: string;
}

export interface AudienceConfig {
  type: 'all' | 'tags' | 'custom_field' | 'csv' | 'contacts';
  tagIds?: string[];
  customField?: CustomFieldFilter;
  csvContacts?: { phone: string; name?: string }[];
  /** Hand-picked contacts.id values for the `contacts` audience type. */
  contactIds?: string[];
  /** Contacts carrying any of these tags are subtracted from the result. */
  excludeTagIds?: string[];
  /** Max recipients after filters — oldest contacts first (testing / staged sends). */
  recipientLimit?: number;
}

interface BroadcastPayload {
  name: string;
  template: MessageTemplate;
  audience: AudienceConfig;
  variables: Record<string, VariableMapping>;
  headerMediaUrl?: string;
  sendWindow?: SendWindowConfig;
}

interface UseBroadcastSendingReturn {
  createAndSendBroadcast: (payload: BroadcastPayload) => Promise<string>;
  createScheduledBroadcast: (
    payload: BroadcastPayload & { scheduledAt: string },
  ) => Promise<string>;
  isProcessing: boolean;
  progress: number;
}

/** `broadcast_recipients` inserts are independent of the send rate. */
const INSERT_BATCH_SIZE = 200;

function buildAudienceFilter(
  audience: AudienceConfig,
  headerMediaUrl?: string,
): Record<string, unknown> {
  return {
    type: audience.type,
    tagIds: audience.tagIds,
    customField: audience.customField,
    csvContacts: audience.csvContacts,
    contactIds: audience.contactIds,
    excludeTagIds: audience.excludeTagIds,
    recipientLimit: audience.recipientLimit,
    ...(headerMediaUrl?.trim() ? { headerMediaUrl: headerMediaUrl.trim() } : {}),
  };
}

/** PostgREST default max rows per request. */
const CONTACT_FETCH_PAGE = 1000;

/**
 * Server-side audience materialization (migration 081). Applies include /
 * exclude tags in SQL and pages contact ids — avoids shipping full
 * contact tables to the browser for type=all / tagged audiences.
 */
async function fetchAudienceContactIds(
  supabase: ReturnType<typeof createClient>,
  opts: {
    includeTagIds?: string[];
    excludeTagIds?: string[];
    requireAllInclude?: boolean;
    /** Soft cap while paging (recipientLimit). */
    maxRows?: number;
  } = {},
): Promise<AudienceContact[]> {
  const all: AudienceContact[] = [];
  let offset = 0;
  const maxRows = opts.maxRows && opts.maxRows > 0 ? opts.maxRows : Number.POSITIVE_INFINITY;

  while (all.length < maxRows) {
    const pageLimit = Math.min(
      CONTACT_FETCH_PAGE,
      Number.isFinite(maxRows) ? maxRows - all.length : CONTACT_FETCH_PAGE,
    );
    const { data, error } = await supabase.rpc(
      'list_broadcast_audience_contact_ids',
      {
        p_include_tag_ids: opts.includeTagIds?.length
          ? opts.includeTagIds
          : null,
        p_exclude_tag_ids: opts.excludeTagIds?.length
          ? opts.excludeTagIds
          : null,
        p_require_all_include: opts.requireAllInclude !== false,
        p_limit: pageLimit,
        p_offset: offset,
      },
    );
    if (error) {
      throw new Error(`Failed to fetch contacts: ${error.message}`);
    }
    const rows = (data ?? []) as {
      id: string;
      created_at?: string;
      total_count: number;
    }[];
    if (rows.length === 0) break;
    for (const row of rows) {
      all.push({ id: row.id, created_at: row.created_at });
    }
    offset += rows.length;
    const total = Number(rows[0].total_count ?? 0);
    if (all.length >= total || rows.length < pageLimit) break;
  }

  return all;
}

/**
 * Resolve hand-picked contact ids to full rows, preserving the order the
 * user selected them. Chunked because `in.(…)` goes into the query
 * string — a few hundred UUIDs is enough to blow past proxy URL limits.
 */
async function fetchContactsByIds(
  supabase: ReturnType<typeof createClient>,
  ids: string[],
): Promise<AudienceContact[]> {
  const ID_CHUNK = 100;
  const byId = new Map<string, AudienceContact>();

  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const chunk = ids.slice(i, i + ID_CHUNK);
    const { data, error } = await supabase
      .from('contacts')
      .select('id, created_at')
      .in('id', chunk);
    if (error) throw new Error(`Failed to fetch contacts: ${error.message}`);
    for (const c of (data ?? []) as AudienceContact[]) byId.set(c.id, c);
  }

  // Silently drops ids deleted between selection and send.
  return ids
    .map((id) => byId.get(id))
    .filter((c): c is AudienceContact => Boolean(c));
}

export function useBroadcastSending(): UseBroadcastSendingReturn {
  const { accountId } = useAuth();
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);

  async function resolveAudience(audience: AudienceConfig): Promise<AudienceContact[]> {
    const supabase = createClient();

    let contacts: AudienceContact[] = [];
    /** When true, exclude tags were already applied in SQL. */
    let excludeAppliedServerSide = false;

    if (audience.type === 'all') {
      contacts = await fetchAudienceContactIds(supabase, {
        excludeTagIds: audience.excludeTagIds,
        maxRows: audience.recipientLimit,
      });
      excludeAppliedServerSide = true;
    } else if (
      audience.type === 'tags' &&
      audience.tagIds &&
      audience.tagIds.length > 0
    ) {
      contacts = await fetchAudienceContactIds(supabase, {
        includeTagIds: audience.tagIds,
        excludeTagIds: audience.excludeTagIds,
        requireAllInclude: true,
        maxRows: audience.recipientLimit,
      });
      excludeAppliedServerSide = true;
    } else if (audience.type === 'custom_field' && audience.customField) {
      const ids = await fetchCustomFieldContactIds(supabase, audience.customField);
      contacts = await fetchContactsByIds(supabase, [...ids]);
      contacts.sort(
        (a, b) =>
          (b.created_at ?? '').localeCompare(a.created_at ?? '') ||
          a.id.localeCompare(b.id),
      );
    } else if (
      audience.type === 'contacts' &&
      audience.contactIds &&
      audience.contactIds.length > 0
    ) {
      contacts = await fetchContactsByIds(supabase, audience.contactIds);
    } else if (audience.type === 'csv' && audience.csvContacts) {
      contacts = await upsertCsvContacts(supabase, audience.csvContacts);
    }

    // Apply exclude tags for audience types that still resolve client-side.
    if (
      !excludeAppliedServerSide &&
      audience.excludeTagIds &&
      audience.excludeTagIds.length > 0
    ) {
      const excludedIds = await fetchTaggedContactIds(
        supabase,
        audience.excludeTagIds,
      );
      contacts = contacts.filter((c) => !excludedIds.has(c.id));
    }

    return applyRecipientLimit(contacts, audience.recipientLimit);
  }

  /**
   * CSV uploads arrive as raw phone/name pairs, not DB rows. Before we
   * can insert broadcast_recipients (whose contact_id FKs contacts.id),
   * we need real contacts.id UUIDs. So: look up each CSV phone in the
   * caller's contacts table; insert any that don't exist; return the
   * resolved set.
   *
   * Pre-existing implementation synthesized `csv-N` strings as
   * contact_id, which failed the UUID cast on insert — every CSV
   * broadcast silently created zero recipients.
   */
  async function upsertCsvContacts(
    supabase: ReturnType<typeof createClient>,
    csvRows: { phone: string; name?: string }[],
  ): Promise<AudienceContact[]> {
    if (csvRows.length === 0) return [];

    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      throw new Error('You are not signed in.');
    }
    if (!accountId) {
      throw new Error('Your profile is not linked to an account.');
    }

    // De-duplicate by phone within the CSV (users can paste duplicates).
    const uniqueByPhone = new Map<string, { phone: string; name?: string }>();
    for (const row of csvRows) {
      if (row.phone) uniqueByPhone.set(row.phone, row);
    }
    const phones = [...uniqueByPhone.keys()];

    type CsvContactRow = AudienceContact & { phone: string };
    const byPhone = new Map<string, CsvContactRow>();
    const PHONE_LOOKUP_CHUNK = 200;
    for (let i = 0; i < phones.length; i += PHONE_LOOKUP_CHUNK) {
      const chunk = phones.slice(i, i + PHONE_LOOKUP_CHUNK);
      const { data: existing, error: lookupErr } = await supabase
        .from('contacts')
        .select('id, phone, created_at')
        .eq('user_id', user.id)
        .in('phone', chunk);
      if (lookupErr) {
        throw new Error(`Failed to look up CSV contacts: ${lookupErr.message}`);
      }
      for (const c of (existing ?? []) as CsvContactRow[]) {
        if (c.phone) byPhone.set(c.phone, c);
      }
    }

    // Insert only missing contacts, in one batch per 200 rows (PostgREST
    // has a default payload cap — 200 keeps individual requests small).
    const missing = phones
      .filter((p) => !byPhone.has(p))
      .map((phone) => ({
        user_id: user.id,
        account_id: accountId,
        phone,
        name: uniqueByPhone.get(phone)?.name ?? null,
        created_source: 'broadcast' as const,
      }));

    const INSERT_CHUNK = 200;
    for (let i = 0; i < missing.length; i += INSERT_CHUNK) {
      const chunk = missing.slice(i, i + INSERT_CHUNK);
      const { data: inserted, error: insertErr } = await supabase
        .from('contacts')
        .insert(chunk)
        .select('id, phone, created_at');
      if (insertErr) {
        throw new Error(`Failed to create CSV contacts: ${insertErr.message}`);
      }
      for (const c of (inserted ?? []) as CsvContactRow[]) {
        if (c.phone) byPhone.set(c.phone, c);
      }
    }

    // Preserve input order so analytics roughly matches the CSV order.
    const resolved: AudienceContact[] = [];
    for (const p of phones) {
      const row = byPhone.get(p);
      if (row) resolved.push({ id: row.id, created_at: row.created_at });
    }
    return resolved;
  }

  async function createAndSendBroadcast(payload: BroadcastPayload): Promise<string> {
    setIsProcessing(true);
    setProgress(0);

    const supabase = createClient();

    try {
      // ── Step 0: Resolve current user ──────────────────────────────
      // broadcasts.user_id is NOT NULL + guarded by RLS
      // (auth.uid() = user_id). Without this, the INSERT below was
      // silently failing with 23502 / 42501 — the wizard would
      // no-op with no feedback.
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) {
        throw new Error('You are not signed in.');
      }
      if (!accountId) {
        throw new Error('Your profile is not linked to an account.');
      }

      // ── Step 1: Resolve audience contacts ─────────────────────────
      setProgress(5);
      const contacts = await resolveAudience(payload.audience);

      if (contacts.length === 0) {
        throw new Error('No contacts found for this audience.');
      }

      // ── Step 2: Create broadcast row ──────────────────────────────
      setProgress(10);
      const sendWindow =
        normalizeSendWindowInput({
          enabled: Boolean(payload.sendWindow?.enabled),
          start: payload.sendWindow?.start,
          end: payload.sendWindow?.end,
        }) ?? normalizeSendWindowInput({ enabled: false })!;
      const sendWindowFields = toBroadcastSendWindowFields(sendWindow);

      const { data: broadcast, error: broadcastError } = await supabase
        .from('broadcasts')
        .insert({
          user_id: user.id,
          account_id: accountId,
          name: payload.name,
          template_name: payload.template.name,
          template_language: payload.template.language ?? 'en_US',
          template_variables: payload.variables,
          audience_filter: buildAudienceFilter(
            payload.audience,
            payload.headerMediaUrl,
          ),
          status: 'draft',
          total_recipients: contacts.length,
          sent_count: 0,
          delivered_count: 0,
          read_count: 0,
          replied_count: 0,
          failed_count: 0,
          ...sendWindowFields,
        })
        .select()
        .single();

      if (broadcastError || !broadcast) {
        throw new Error(
          `Failed to create broadcast: ${broadcastError?.message ?? 'unknown error'}`,
        );
      }

      // ── Step 3: Insert recipient rows ─────────────────────────────
      setProgress(20);
      const recipientRows = contacts.map((contact) => ({
        broadcast_id: broadcast.id,
        contact_id: contact.id,
        status: 'pending' as const,
      }));

      for (let i = 0; i < recipientRows.length; i += INSERT_BATCH_SIZE) {
        const batch = recipientRows.slice(i, i + INSERT_BATCH_SIZE);
        const { error: recipientError } = await supabase
          .from('broadcast_recipients')
          .insert(batch);
        if (recipientError) {
          // Previous impl logged and marched on — the broadcast then ran
          // with an incomplete recipient set, so webhook status updates
          // couldn't find some rows and the aggregate counts drifted.
          // Flip the broadcast to failed so the user sees the problem
          // immediately, then throw to abort the send loop.
          await supabase
            .from('broadcasts')
            .update({
              status: 'failed',
              failed_count: contacts.length,
            })
            .eq('id', broadcast.id);
          throw new Error(
            `Failed to insert recipient batch ${i / INSERT_BATCH_SIZE + 1}: ${recipientError.message}`,
          );
        }
      }

      const response = await fetch(`/api/broadcasts/${broadcast.id}/delivery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start' }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error || 'Failed to start broadcast');
      }
      setProgress(100);

      return broadcast.id;
    } finally {
      setIsProcessing(false);
    }
  }

  async function createScheduledBroadcast(
    payload: BroadcastPayload & { scheduledAt: string },
  ): Promise<string> {
    setIsProcessing(true);
    setProgress(0);

    const supabase = createClient();

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) {
        throw new Error('You are not signed in.');
      }
      if (!accountId) {
        throw new Error('Your profile is not linked to an account.');
      }

      const scheduledAt = new Date(payload.scheduledAt);
      if (Number.isNaN(scheduledAt.getTime())) {
        throw new Error('Invalid schedule time.');
      }
      if (scheduledAt.getTime() <= Date.now() + 60_000) {
        throw new Error('Schedule time must be at least 1 minute in the future.');
      }

      setProgress(10);
      const contacts = await resolveAudience(payload.audience);

      if (contacts.length === 0) {
        throw new Error('No contacts found for this audience.');
      }

      setProgress(25);
      const sendWindow =
        normalizeSendWindowInput({
          enabled: Boolean(payload.sendWindow?.enabled),
          start: payload.sendWindow?.start,
          end: payload.sendWindow?.end,
        }) ?? normalizeSendWindowInput({ enabled: false })!;
      const sendWindowFields = toBroadcastSendWindowFields(sendWindow);

      const { data: broadcast, error: broadcastError } = await supabase
        .from('broadcasts')
        .insert({
          user_id: user.id,
          account_id: accountId,
          name: payload.name,
          template_name: payload.template.name,
          template_language: payload.template.language ?? 'en_US',
          template_variables: payload.variables,
          audience_filter: buildAudienceFilter(
            payload.audience,
            payload.headerMediaUrl,
          ),
          scheduled_at: scheduledAt.toISOString(),
          status: 'scheduled',
          total_recipients: contacts.length,
          sent_count: 0,
          delivered_count: 0,
          read_count: 0,
          replied_count: 0,
          failed_count: 0,
          ...sendWindowFields,
        })
        .select()
        .single();

      if (broadcastError || !broadcast) {
        throw new Error(
          `Failed to schedule broadcast: ${broadcastError?.message ?? 'unknown error'}`,
        );
      }

      setProgress(50);
      const recipientRows = contacts.map((contact) => ({
        broadcast_id: broadcast.id,
        contact_id: contact.id,
        status: 'pending' as const,
      }));

      for (let i = 0; i < recipientRows.length; i += INSERT_BATCH_SIZE) {
        const batch = recipientRows.slice(i, i + INSERT_BATCH_SIZE);
        const { error: recipientError } = await supabase
          .from('broadcast_recipients')
          .insert(batch);
        if (recipientError) {
          await supabase
            .from('broadcasts')
            .update({ status: 'failed' })
            .eq('id', broadcast.id);
          throw new Error(
            `Failed to insert recipient batch: ${recipientError.message}`,
          );
        }
      }

      setProgress(100);
      return broadcast.id;
    } finally {
      setIsProcessing(false);
    }
  }

  return {
    createAndSendBroadcast,
    createScheduledBroadcast,
    isProcessing,
    progress,
  };
}
