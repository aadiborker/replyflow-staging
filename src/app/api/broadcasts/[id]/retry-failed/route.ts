import { after, NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import {
  claimBroadcastRun,
  runBroadcast,
} from '@/lib/broadcasts/execute';
import {
  isRetryableBroadcastErrorCode,
  isRetryableBroadcastFailure,
  recipientMatchesErrorCode,
} from '@/lib/broadcasts/error-summary';

export const maxDuration = 300;

/**
 * POST /api/broadcasts/[id]/retry-failed
 *
 * Re-sends the template to failed recipients that are retryable
 * (`#131049`, `#130472`, Other). `#131026` is never retried.
 * Optional body: `{ "errorCode": "131049" }` retries only that reason.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: broadcastId } = await params;
    const supabase = await createClient();

    const body = (await request.json().catch(() => null)) as {
      errorCode?: string;
    } | null;
    const errorCode =
      typeof body?.errorCode === 'string' && body.errorCode.trim()
        ? body.errorCode.trim()
        : undefined;

    if (
      errorCode &&
      errorCode !== 'other' &&
      !isRetryableBroadcastErrorCode(errorCode)
    ) {
      return NextResponse.json(
        {
          error:
            errorCode === '131026'
              ? 'Undeliverable failures (#131026) are not retried. Fix the phone number first.'
              : `Error code #${errorCode} is not eligible for retry`,
        },
        { status: 400 },
      );
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('account_id, account_role')
      .eq('user_id', user.id)
      .maybeSingle();

    const accountId = profile?.account_id as string | undefined;
    if (!accountId) {
      return NextResponse.json(
        { error: 'Your profile is not linked to an account.' },
        { status: 403 },
      );
    }

    const role = profile?.account_role;
    if (role === 'viewer') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { data: broadcast, error: bcErr } = await supabase
      .from('broadcasts')
      .select('id, status, account_id')
      .eq('id', broadcastId)
      .eq('account_id', accountId)
      .maybeSingle();

    if (bcErr || !broadcast) {
      return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    }

    if (broadcast.status === 'sending') {
      return NextResponse.json(
        { error: 'Broadcast is still sending' },
        { status: 409 },
      );
    }

    // Include Meta webhook failures (already have sent_at / wamid).
    // Filter codes in JS — PostgREST `.or()` with `#` in the filter string
    // is unreliable. #131026 is excluded via isRetryableBroadcastFailure.
    const admin = supabaseAdmin();
    const recipientIds: string[] = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data: rows, error } = await admin
        .from('broadcast_recipients')
        .select('id, error_message')
        .eq('broadcast_id', broadcastId)
        .eq('status', 'failed')
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (error) {
        return NextResponse.json({ error: 'Failed to load failed recipients' }, { status: 500 });
      }
      for (const row of rows ?? []) {
        const recipient = {
          status: 'failed' as const,
          error_message: row.error_message,
        };
        if (!isRetryableBroadcastFailure(recipient)) continue;
        if (
          !errorCode ||
          recipientMatchesErrorCode(recipient, errorCode)
        ) {
          recipientIds.push(row.id);
        }
      }
      if ((rows?.length ?? 0) < pageSize) break;
    }

    if (recipientIds.length === 0) {
      return NextResponse.json(
        {
          error: errorCode
            ? 'No failed recipients match that error code'
            : 'No failed recipients to retry',
        },
        { status: 400 },
      );
    }

    // Clear prior Meta acceptance so runBroadcast can claim + resend.
    const resetChunk = 500;
    for (let i = 0; i < recipientIds.length; i += resetChunk) {
      const chunk = recipientIds.slice(i, i + resetChunk);
      const { error: resetErr } = await admin
        .from('broadcast_recipients')
        .update({
          sent_at: null,
          whatsapp_message_id: null,
          delivered_at: null,
          read_at: null,
          send_claimed: false,
          error_message: null,
          status: 'failed',
        })
        .eq('broadcast_id', broadcastId)
        .eq('status', 'failed')
        .in('id', chunk);
      if (resetErr) {
        return NextResponse.json(
          { error: resetErr.message || 'Failed to prepare recipients for retry' },
          { status: 500 },
        );
      }
    }

    const runId = await claimBroadcastRun(admin, broadcastId, broadcast.status);
    if (!runId) {
      return NextResponse.json(
        { error: 'Broadcast status changed. Try again.' },
        { status: 409 },
      );
    }

    after(async () => {
      try {
        await runBroadcast(admin, broadcastId, runId, {
          recipientIds,
          recipientStatus: 'failed',
        });
      } catch (sendError) {
        console.error('[broadcasts/retry-failed] send failed', broadcastId, sendError);
      }
    });

    return NextResponse.json({ success: true, queued: recipientIds.length }, { status: 202 });
  } catch (err) {
    console.error('[broadcasts/retry-failed]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Retry failed' },
      { status: 500 },
    );
  }
}
