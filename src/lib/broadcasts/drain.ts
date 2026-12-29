import type { SupabaseClient } from '@supabase/supabase-js';

import {
  claimBroadcastRun,
  pauseBroadcastForWindow,
  reclaimStaleBroadcastRuns,
  releaseOrphanRecipientClaims,
  runBroadcast,
} from '@/lib/broadcasts/execute';
import {
  isWithinSendWindow,
  sendWindowFromBroadcast,
} from '@/lib/broadcasts/send-window';

export interface DrainBroadcastsResult {
  processed: number;
  reclaimed: number;
  claimsReleased: number;
  pausedOutsideWindow: number;
  /** Why nothing may be draining — useful for operators curling cron. */
  snapshot: {
    sendingLocked: number;
    sendingUnlocked: number;
    pausedWindowed: number;
    stoppedWithPending: number;
  };
  errors: string[];
}

/**
 * Continue scheduled / paused / chunked broadcasts.
 *
 * This is the durable queue consumer: `broadcast_recipients` rows with
 * status=pending are the work items; each cron tick claims unlocked
 * campaigns and sends another budgeted chunk. Safe to call from the
 * shared automations cron so operators do not need a separate
 * `/api/broadcasts/cron` schedule.
 */
export async function drainBroadcasts(
  admin: SupabaseClient,
  now: Date = new Date(),
): Promise<DrainBroadcastsResult> {
  const nowIso = now.toISOString();
  const errors: string[] = [];
  const drainLimit = Math.min(
    25,
    Math.max(1, Number(process.env.BROADCAST_DRAIN_LIMIT ?? 10) || 10),
  );

  const reclaimed = await reclaimStaleBroadcastRuns(admin);
  const claimsReleased = await releaseOrphanRecipientClaims(admin);

  const snapshot = await buildDrainSnapshot(admin);
  let processed = 0;
  let pausedOutsideWindow = 0;

  // 1) Due scheduled broadcasts.
  const { data: due, error: dueError } = await admin
    .from('broadcasts')
    .select(
      'id, send_window_enabled, send_window_start, send_window_end, send_window_timezone',
    )
    .eq('status', 'scheduled')
    .lte('scheduled_at', nowIso)
    .is('send_run_id', null)
    .order('scheduled_at', { ascending: true })
    .limit(drainLimit);
  if (dueError) throw dueError;

  for (const row of due ?? []) {
    const id = row.id as string;
    const window = sendWindowFromBroadcast(row);
    try {
      if (window.enabled && !isWithinSendWindow(now, window)) {
        if (await pauseBroadcastForWindow(admin, id, ['scheduled'])) {
          pausedOutsideWindow++;
        }
        continue;
      }
      const runId = await claimBroadcastRun(admin, id, 'scheduled');
      if (!runId) continue;
      await runBroadcast(admin, id, runId);
      processed++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push(`scheduled:${id}:${message}`);
      console.error('[broadcasts/drain] scheduled send failed:', id, err);
    }
  }

  // 2) Window-paused campaigns that are inside hours again.
  const { data: paused, error: pausedError } = await admin
    .from('broadcasts')
    .select(
      'id, send_window_enabled, send_window_start, send_window_end, send_window_timezone',
    )
    .eq('status', 'paused')
    .eq('send_window_enabled', true)
    .is('send_run_id', null)
    .order('created_at', { ascending: true })
    .limit(drainLimit);
  if (pausedError) throw pausedError;

  for (const row of paused ?? []) {
    const id = row.id as string;
    const window = sendWindowFromBroadcast(row);
    if (!isWithinSendWindow(now, window)) continue;
    try {
      const runId = await claimBroadcastRun(admin, id, 'paused');
      if (!runId) continue;
      await runBroadcast(admin, id, runId, { recipientStatus: 'pending' });
      processed++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push(`paused:${id}:${message}`);
      console.error('[broadcasts/drain] paused resume failed:', id, err);
    }
  }

  // 3) Continue incomplete sending runs (budget chunking / reclaimed).
  const { data: sending, error: sendingError } = await admin
    .from('broadcasts')
    .select(
      'id, send_window_enabled, send_window_start, send_window_end, send_window_timezone',
    )
    .eq('status', 'sending')
    .is('send_run_id', null)
    .order('created_at', { ascending: true })
    .limit(drainLimit);
  if (sendingError) throw sendingError;

  for (const row of sending ?? []) {
    const id = row.id as string;
    const window = sendWindowFromBroadcast(row);
    try {
      if (window.enabled && !isWithinSendWindow(now, window)) {
        if (await pauseBroadcastForWindow(admin, id, ['sending'])) {
          pausedOutsideWindow++;
        }
        continue;
      }

      const { data: pending, error: pendingError } = await admin
        .from('broadcast_recipients')
        .select('id')
        .eq('broadcast_id', id)
        .eq('status', 'pending')
        .eq('send_claimed', false)
        .limit(1);
      if (pendingError) throw pendingError;
      if (!pending?.length) {
        const { data: bc } = await admin
          .from('broadcasts')
          .select('sent_count')
          .eq('id', id)
          .maybeSingle();
        await admin
          .from('broadcasts')
          .update({
            status: (bc?.sent_count ?? 0) > 0 ? 'sent' : 'failed',
            send_run_id: null,
            send_run_started_at: null,
          })
          .eq('id', id)
          .eq('status', 'sending')
          .is('send_run_id', null);
        continue;
      }

      const runId = await claimBroadcastRun(admin, id, 'sending');
      if (!runId) continue;
      await runBroadcast(admin, id, runId, { recipientStatus: 'pending' });
      processed++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push(`sending:${id}:${message}`);
      console.error('[broadcasts/drain] sending continue failed:', id, err);
    }
  }

  return {
    processed,
    reclaimed,
    claimsReleased,
    pausedOutsideWindow,
    snapshot,
    errors,
  };
}

async function buildDrainSnapshot(admin: SupabaseClient) {
  const { count: sendingLocked } = await admin
    .from('broadcasts')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'sending')
    .not('send_run_id', 'is', null);

  const { count: sendingUnlocked } = await admin
    .from('broadcasts')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'sending')
    .is('send_run_id', null);

  const { count: pausedWindowed } = await admin
    .from('broadcasts')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'paused')
    .eq('send_window_enabled', true);

  // Approximate: stopped campaigns that still have pending (need Resend).
  const { data: stopped } = await admin
    .from('broadcasts')
    .select('id')
    .eq('status', 'stopped')
    .limit(25);

  let stoppedWithPending = 0;
  for (const row of stopped ?? []) {
    const { data: pending } = await admin
      .from('broadcast_recipients')
      .select('id')
      .eq('broadcast_id', row.id)
      .eq('status', 'pending')
      .limit(1);
    if (pending?.length) stoppedWithPending++;
  }

  return {
    sendingLocked: sendingLocked ?? 0,
    sendingUnlocked: sendingUnlocked ?? 0,
    pausedWindowed: pausedWindowed ?? 0,
    stoppedWithPending,
  };
}
