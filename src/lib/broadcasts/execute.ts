// Server-side broadcast fan-out — scheduled cron + retry failed.

import type { SupabaseClient } from '@supabase/supabase-js';

import type { Contact, MessageTemplate } from '@/types';
import {
  BATCH_SEND_ATTEMPTS,
  metaRateLimitBackoffMs,
} from '@/lib/broadcast-retry';
import {
  isMetaRateLimitError,
  sendTemplateMessage,
  UnconfirmedTemplateSendError,
} from '@/lib/whatsapp/meta-api';
import { decrypt } from '@/lib/whatsapp/encryption';
import { isMessageTemplate } from '@/lib/whatsapp/template-row-guard';
import { isTemplateUnavailable, TEMPLATE_UNAVAILABLE_MESSAGE } from '@/lib/whatsapp/template-availability';
import {
  phoneVariants,
  isRecipientNotAllowedError,
} from '@/lib/whatsapp/phone-utils';

import {
  BROADCAST_CONTACT_EMBED,
  BROADCAST_SEND_SELECT,
  WHATSAPP_CONFIG_SEND_SELECT,
} from '@/lib/whatsapp/config-select';
import {
  fetchCustomValueIndex,
  parseHeaderMediaUrl,
  parseVariableMappings,
  resolveVariables,
} from './variables';
import { persistBroadcastTemplateToInbox } from './persist-inbox';
import {
  isWithinSendWindow,
  sendWindowFromBroadcast,
} from './send-window';

/**
 * Recipients claimed + sent per outer tick. Previously these ran
 * one-after-another (≈0.2–0.3 msg/s on Campco). Now each batch is
 * sent concurrently via Promise.all.
 *
 * Pending `broadcast_recipients` rows are the durable queue; cron
 * (`drainBroadcasts`) continues leftover pending after each budgeted run.
 */
const SEND_BATCH_SIZE = 8;
/** Pause between concurrent batches — was 1000ms; keep a small gap for Meta. */
const SEND_BATCH_DELAY_MS = 250;
const SEND_TIMEOUT_MS = 12_000;
/** Leave headroom under serverless maxDuration (300s). */
export const SEND_RUN_BUDGET_MS = 4 * 60 * 1000;
/** Runs older than this with a live send_run_id are treated as orphaned. */
export const STALE_SEND_RUN_MS = 6 * 60 * 1000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface RecipientRow {
  id: string;
  contact_id: string | null;
  status: string;
  send_params: string[] | null;
  contact?: Contact | null;
}

export interface ExecuteBroadcastOptions {
  /** When set, only these recipient row ids are sent. */
  recipientIds?: string[];
  /** Restricts a retry to one recipient status. */
  recipientStatus?: 'pending' | 'failed';
}

export type FinalizeReason = 'complete' | 'window' | 'budget';

export interface ExecuteBroadcastResult {
  sent: number;
  failed: number;
  total: number;
  reason: FinalizeReason;
}

/**
 * Fan out template sends for an existing broadcast + recipient rows.
 * Used by the scheduled cron and the retry-failed API.
 */
export async function executeBroadcastSend(
  db: SupabaseClient,
  broadcastId: string,
  runId: string,
  options: ExecuteBroadcastOptions = {},
): Promise<ExecuteBroadcastResult> {
  const { data: broadcastRaw, error: bcErr } = await db
    .from('broadcasts')
    .select(BROADCAST_SEND_SELECT)
    .eq('id', broadcastId)
    .single();

  if (bcErr || !broadcastRaw) {
    throw new Error('Broadcast not found');
  }

  const broadcast = broadcastRaw as unknown as {
    account_id: string;
    template_name: string;
    template_language: string | null;
    template_variables: Record<string, unknown> | null;
    audience_filter: Record<string, unknown> | null;
    send_window_enabled?: boolean | null;
    send_window_start?: string | null;
    send_window_end?: string | null;
    send_window_timezone?: string | null;
  };

  const window = sendWindowFromBroadcast(broadcast);
  if (!isWithinSendWindow(new Date(), window)) {
    return { sent: 0, failed: 0, total: 0, reason: 'window' };
  }

  const accountId = broadcast.account_id;

  const { data: configRaw, error: configError } = await db
    .from('whatsapp_config')
    .select(WHATSAPP_CONFIG_SEND_SELECT)
    .eq('account_id', accountId)
    .single();

  if (configError || !configRaw) {
    throw new Error('WhatsApp not configured');
  }

  const config = configRaw as unknown as {
    phone_number_id: string;
    access_token: string;
  };

  const accessToken = decrypt(config.access_token);

  // Keep delivery bookkeeping working during a rolling migration. Only retry
  // the database write on a missing column, never the Meta send.
  let recordSender = true;
  async function saveOutcome(id: string, patch: Record<string, unknown>) {
    const write = (fields: Record<string, unknown>) =>
      db.from('broadcast_recipients').update(fields).eq('id', id);
    if (!recordSender) return write(patch);
    const result = await write({ ...patch, sender_phone_id: config.phone_number_id });
    if (result.error?.code !== 'PGRST204' && result.error?.code !== '42703') return result;
    recordSender = false;
    return write(patch);
  }

  const templateQuery = (columns: '*' | 'availability') => db
    .from('message_templates')
    .select(columns)
    .eq('account_id', accountId)
    .eq('name', broadcast.template_name)
    .eq('language', broadcast.template_language || 'en_US')
    .maybeSingle();
  const { data: rawTemplateRow, error: templateError } = await templateQuery('*');
  if (templateError) throw templateError;

  if (rawTemplateRow && !isMessageTemplate(rawTemplateRow)) {
    throw new Error('Template row is malformed locally');
  }
  const templateRow = (rawTemplateRow as MessageTemplate | null) ?? null;
  if (isTemplateUnavailable(templateRow)) throw new Error(TEMPLATE_UNAVAILABLE_MESSAGE);

  const headerType = templateRow?.header_type;
  const isMediaHeader =
    headerType === 'image' ||
    headerType === 'video' ||
    headerType === 'document';
  const headerMediaUrl = parseHeaderMediaUrl(
    broadcast.audience_filter as Record<string, unknown> | undefined,
  );
  const messageParams =
    isMediaHeader && headerMediaUrl ? { headerMediaUrl } : undefined;

  const variables = parseVariableMappings(
    broadcast.template_variables as Record<string, unknown> | undefined,
  );

  let recipientQuery = db
    .from('broadcast_recipients')
    .select(
      `id, contact_id, status, send_params, contact:contacts(${BROADCAST_CONTACT_EMBED})`,
    )
    .eq('broadcast_id', broadcastId)
    .eq('send_claimed', false)
    .is('sent_at', null)
    .is('whatsapp_message_id', null);

  if (options.recipientStatus) {
    recipientQuery = recipientQuery.eq('status', options.recipientStatus);
  } else {
    recipientQuery = recipientQuery.in('status', ['pending', 'failed']);
  }
  const selected = options.recipientIds && new Set(options.recipientIds);
  // Cap how many recipients we preload per drain chunk. Loading all
  // ~24k with contact embeds can exceed the run budget / statement
  // timeout before the first Meta send — leaving status=sending,
  // sent_count=0, and a stuck send_run_id until stale reclaim.
  // Raised from 500 now that batches send concurrently (~fits 4 min).
  const MAX_RECIPIENTS_PER_RUN = 1000;
  const rows: RecipientRow[] = [];
  const pageSize = 250;
  let lastId: string | undefined;
  const loadStartedAt = Date.now();
  while (rows.length < MAX_RECIPIENTS_PER_RUN) {
    if (Date.now() - loadStartedAt >= SEND_RUN_BUDGET_MS) break;
    const query = lastId ? recipientQuery.gt('id', lastId) : recipientQuery;
    const { data, error } = await query.order('id').limit(pageSize);
    if (error || !data) throw new Error('Failed to load recipients');
    const page = data as unknown as RecipientRow[];
    rows.push(...page.filter((row) => !selected || selected.has(row.id)));
    if (page.length < pageSize) break;
    lastId = page[page.length - 1].id;
    if (rows.length >= MAX_RECIPIENTS_PER_RUN) {
      rows.length = MAX_RECIPIENTS_PER_RUN;
      break;
    }
  }
  if (rows.length === 0) {
    return { sent: 0, failed: 0, total: 0, reason: 'complete' };
  }
  // If we stopped at the cap, more pending remain — finalize as budget
  // so cron keeps draining (not 'stopped').
  const loadCapped = rows.length >= MAX_RECIPIENTS_PER_RUN;

  const contactIds = rows
    .map((r) => r.contact?.id)
    .filter((id): id is string => Boolean(id));
  const customValueIndex = await fetchCustomValueIndex(db, contactIds);

  let sent = 0;
  let failed = 0;
  let reason: FinalizeReason = loadCapped ? 'budget' : 'complete';
  const startedAt = Date.now();

  outer: for (let i = 0; i < rows.length; i += SEND_BATCH_SIZE) {
    if (Date.now() - startedAt >= SEND_RUN_BUDGET_MS) {
      reason = 'budget';
      break;
    }
    // Check window once per batch (not mid-flight concurrent sends).
    if (!isWithinSendWindow(new Date(), window)) {
      reason = 'window';
      break;
    }

    const { data: currentTemplate, error } = await templateQuery('availability');
    if (error) throw error;
    if (isTemplateUnavailable(currentTemplate)) throw new Error(TEMPLATE_UNAVAILABLE_MESSAGE);
    const batch = rows.slice(i, i + SEND_BATCH_SIZE);

    const outcomes = await Promise.all(
      batch.map(async (recipient) => {
        if (!(await claimBroadcastRecipient(
          db, broadcastId, runId, recipient.id, recipient.status,
        ))) {
          const { data, error: lockErr } = await db.from('broadcasts').select('id')
            .eq('id', broadcastId).eq('send_run_id', runId).maybeSingle();
          if (lockErr) throw lockErr;
          // Run stolen / unlocked — signal caller to stop the outer loop.
          if (!data) return { kind: 'abort' as const };
          return { kind: 'skip' as const };
        }

        const contact = recipient.contact;
        const phone = contact?.phone;

        if (!phone) {
          const { error: failErr } = await saveOutcome(recipient.id, {
            status: 'failed',
            error_message: 'No phone number on contact',
            send_claimed: false,
          });
          if (failErr) throw failErr;
          return { kind: 'failed' as const };
        }

        const params = recipient.send_params ?? (contact
          ? resolveVariables(
              variables,
              contact,
              customValueIndex.get(contact.id),
            )
          : []);

        const variants = phoneVariants(phone);
        let sentMessageId: string | null = null;
        let lastError: string | null = null;
        let unconfirmed = false;
        let rateLimited = false;

        variantLoop: for (const variant of variants) {
          for (let attempt = 1; attempt <= BATCH_SEND_ATTEMPTS; attempt++) {
            try {
              const result = await sendTemplateMessage({
                phoneNumberId: config.phone_number_id,
                accessToken,
                to: variant,
                templateName: broadcast.template_name,
                language: broadcast.template_language || 'en_US',
                template: templateRow ?? undefined,
                messageParams,
                params,
                timeoutMs: SEND_TIMEOUT_MS,
              });
              sentMessageId = result.messageId;
              lastError = null;
              rateLimited = false;
              break variantLoop;
            } catch (error) {
              const message =
                error instanceof Error ? error.message : 'Unknown error';
              lastError = message;
              unconfirmed = error instanceof UnconfirmedTemplateSendError;

              if (isMetaRateLimitError(error)) {
                rateLimited = true;
                if (attempt < BATCH_SEND_ATTEMPTS) {
                  await sleep(
                    metaRateLimitBackoffMs(attempt, error.retryAfter),
                  );
                  continue;
                }
                break variantLoop;
              }

              rateLimited = false;
              // Sandbox / allow-list: try the next phone shape.
              if (isRecipientNotAllowedError(message)) {
                continue variantLoop;
              }
              break variantLoop;
            }
          }
        }

        if (sentMessageId) {
          const { error: sentErr } = await saveOutcome(recipient.id, {
            status: 'sent',
            sent_at: new Date().toISOString(),
            whatsapp_message_id: sentMessageId,
            error_message: null,
            send_claimed: false,
          });
          if (sentErr) throw sentErr;
          // Don't block the next Meta batch on inbox writes.
          void persistBroadcastTemplateToInbox(db, {
            accountId,
            contactId: contact?.id,
            phone,
            templateName: broadcast.template_name,
            templateLanguage: broadcast.template_language,
            template: templateRow,
            params,
            messageParams,
            whatsappMessageId: sentMessageId,
          }).catch((err) => {
            console.error('[broadcasts] inbox persist failed:', recipient.id, err);
          });
          return { kind: 'sent' as const };
        }

        // 429 exhausted: leave pending so cron/drain retries later —
        // do not burn the recipient as permanently failed.
        if (rateLimited) {
          const { error: requeueErr } = await db
            .from('broadcast_recipients')
            .update({
              status: 'pending',
              error_message: 'Meta rate limited (429) — queued for retry',
              send_claimed: false,
            })
            .eq('id', recipient.id);
          if (requeueErr) throw requeueErr;
          return { kind: 'rate_limited' as const };
        }

        const { error: failErr } = await saveOutcome(recipient.id, {
          status: 'failed',
          error_message: lastError || 'Unknown error',
          send_claimed: unconfirmed,
        });
        if (failErr) throw failErr;
        return { kind: 'failed' as const };
      }),
    );

    let hitRateLimit = false;
    for (const outcome of outcomes) {
      if (outcome.kind === 'abort') {
        return { sent, failed, total: sent + failed, reason };
      }
      if (outcome.kind === 'sent') sent++;
      else if (outcome.kind === 'failed') failed++;
      else if (outcome.kind === 'rate_limited') hitRateLimit = true;
    }

    // Back off the rest of this run so cron can resume pending rows.
    if (hitRateLimit) {
      reason = 'budget';
      await sleep(metaRateLimitBackoffMs(2, null));
      break outer;
    }

    if (i + SEND_BATCH_SIZE < rows.length) {
      if (Date.now() - startedAt >= SEND_RUN_BUDGET_MS) {
        reason = 'budget';
        break outer;
      }
      await sleep(SEND_BATCH_DELAY_MS);
    }
  }

  return { sent, failed, total: sent + failed, reason };
}

/** Finalize broadcast status after a send or retry pass. */
export async function finalizeBroadcastStatus(
  db: SupabaseClient,
  broadcastId: string,
  runId: string,
  reason: FinalizeReason = 'complete',
): Promise<void> {
  const { data, error } = await db
    .from('broadcasts')
    .select('sent_count, send_window_enabled, send_window_start, send_window_end, send_window_timezone')
    .eq('id', broadcastId)
    .eq('send_run_id', runId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return;

  const { data: pending, error: pendingError } = await db.from('broadcast_recipients')
    .select('id').eq('broadcast_id', broadcastId).eq('status', 'pending').limit(1);
  if (pendingError) throw pendingError;

  const hasPending = Boolean(pending?.length);
  let status: string;
  if (!hasPending) {
    status = data.sent_count > 0 ? 'sent' : 'failed';
  } else if (reason === 'window') {
    status = 'paused';
  } else if (reason === 'budget') {
    // Incomplete pass — keep drainable. Outside a configured window → paused.
    const window = sendWindowFromBroadcast(data);
    status =
      window.enabled && !isWithinSendWindow(new Date(), window)
        ? 'paused'
        : 'sending';
  } else {
    // Full pass of the selected recipients with pending left (e.g. failed-only
    // retry) — match prior Stopped semantics so cron does not auto-drain them.
    status = 'stopped';
  }

  const { error: updateError } = await db
    .from('broadcasts')
    .update({
      status,
      send_run_id: null,
      send_run_started_at: null,
    })
    .eq('id', broadcastId)
    .eq('send_run_id', runId);
  if (updateError) throw updateError;
}

export async function claimBroadcastRun(
  db: SupabaseClient,
  broadcastId: string,
  expectedStatus: string,
): Promise<string | null> {
  const runId = crypto.randomUUID();
  let query = db
    .from('broadcasts')
    .update({
      status: 'sending',
      send_run_id: runId,
      send_run_started_at: new Date().toISOString(),
    })
    .eq('id', broadcastId)
    .eq('status', expectedStatus)
    .is('send_run_id', null);
  if (expectedStatus === 'scheduled') {
    query = query.lte('scheduled_at', new Date().toISOString());
  }
  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw error;
  return data ? runId : null;
}

/**
 * Mark a broadcast paused for its send window without starting a run.
 * Used when start/resend is requested outside the allowed hours.
 */
export async function pauseBroadcastForWindow(
  db: SupabaseClient,
  broadcastId: string,
  expectedStatuses: string[],
): Promise<boolean> {
  const { data, error } = await db
    .from('broadcasts')
    .update({
      status: 'paused',
      send_run_id: null,
      send_run_started_at: null,
    })
    .eq('id', broadcastId)
    .in('status', expectedStatuses)
    .is('send_run_id', null)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

/**
 * Clear recipient claim flags left by killed runs (pending/failed, no WAMID).
 * Only touches broadcasts that are not mid-send (`send_run_id` is null).
 */
export async function releaseOrphanRecipientClaims(
  db: SupabaseClient,
): Promise<number> {
  const { data: idle, error } = await db
    .from('broadcasts')
    .select('id')
    .is('send_run_id', null)
    .in('status', ['sending', 'paused', 'stopped', 'failed', 'sent'])
    .limit(50);
  if (error) throw error;
  if (!idle?.length) return 0;

  let released = 0;
  for (const row of idle) {
    const { data, error: updateError } = await db
      .from('broadcast_recipients')
      .update({ send_claimed: false })
      .eq('broadcast_id', row.id)
      .eq('send_claimed', true)
      .is('whatsapp_message_id', null)
      .is('sent_at', null)
      .in('status', ['pending', 'failed'])
      .select('id');
    if (updateError) throw updateError;
    released += data?.length ?? 0;
  }
  return released;
}

/** Clear orphaned send locks so cron / resend can continue. */
export async function reclaimStaleBroadcastRuns(
  db: SupabaseClient,
  olderThanMs: number = STALE_SEND_RUN_MS,
): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMs).toISOString();

  // Timed-out runs (have a start timestamp older than the budget window).
  const { data: timedOut, error: timedOutError } = await db
    .from('broadcasts')
    .select(
      'id, send_window_enabled, send_window_start, send_window_end, send_window_timezone',
    )
    .eq('status', 'sending')
    .not('send_run_id', 'is', null)
    .lt('send_run_started_at', cutoff)
    .limit(25);
  if (timedOutError) throw timedOutError;

  // Legacy orphans from before send_run_started_at existed.
  const { data: legacy, error: legacyError } = await db
    .from('broadcasts')
    .select(
      'id, send_window_enabled, send_window_start, send_window_end, send_window_timezone',
    )
    .eq('status', 'sending')
    .not('send_run_id', 'is', null)
    .is('send_run_started_at', null)
    .limit(25);
  if (legacyError) throw legacyError;

  const staleById = new Map<
    string,
    {
      id: string;
      send_window_enabled?: boolean | null;
      send_window_start?: string | null;
      send_window_end?: string | null;
      send_window_timezone?: string | null;
    }
  >();
  for (const row of [...(timedOut ?? []), ...(legacy ?? [])]) {
    staleById.set(row.id, row);
  }
  if (staleById.size === 0) return 0;

  let reclaimed = 0;
  for (const row of staleById.values()) {
    const window = sendWindowFromBroadcast(row);
    const nextStatus =
      window.enabled && !isWithinSendWindow(new Date(), window)
        ? 'paused'
        : 'sending';
    const { data, error: updateError } = await db
      .from('broadcasts')
      .update({
        status: nextStatus,
        send_run_id: null,
        send_run_started_at: null,
      })
      .eq('id', row.id)
      .eq('status', 'sending')
      .not('send_run_id', 'is', null)
      .select('id')
      .maybeSingle();
    if (updateError) throw updateError;
    if (data) reclaimed++;
  }
  return reclaimed;
}

export async function claimBroadcastRecipient(
  db: SupabaseClient,
  broadcastId: string,
  runId: string,
  recipientId: string,
  status: string,
): Promise<boolean> {
  const { data, error } = await db.rpc('claim_broadcast_recipient', {
    p_broadcast_id: broadcastId,
    p_run_id: runId,
    p_recipient_id: recipientId,
    p_status: status,
    p_allow_resend: false,
  });
  if (error) throw error;
  return data === true;
}

export async function runBroadcast(
  db: SupabaseClient,
  broadcastId: string,
  runId: string,
  options?: ExecuteBroadcastOptions,
) {
  // Default to budget so a mid-run throw leaves the campaign drainable.
  let reason: FinalizeReason = 'budget';
  try {
    const result = await executeBroadcastSend(db, broadcastId, runId, options);
    reason = result.reason;
    return result;
  } finally {
    await finalizeBroadcastStatus(db, broadcastId, runId, reason);
  }
}
