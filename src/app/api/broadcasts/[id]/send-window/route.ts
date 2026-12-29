import { NextResponse } from 'next/server';

import {
  normalizeSendWindowInput,
  toBroadcastSendWindowFields,
} from '@/lib/broadcasts/send-window';
import { createClient } from '@/lib/supabase/server';

const EDITABLE_STATUSES = new Set(['stopped', 'sent', 'failed', 'paused', 'draft', 'scheduled']);

/**
 * POST /api/broadcasts/[id]/send-window
 * Body: { enabled: boolean, start?: string, end?: string }
 *
 * Lets operators attach/edit an IST send window on an existing campaign
 * (e.g. before Resend pending on a legacy broadcast).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    const enabled = Boolean(body?.enabled);
    const normalized = normalizeSendWindowInput({
      enabled,
      start: typeof body?.start === 'string' ? body.start : undefined,
      end: typeof body?.end === 'string' ? body.end : undefined,
    });
    if (!normalized) {
      return NextResponse.json(
        { error: 'Send window end must be after start (IST). Overnight windows are not supported.' },
        { status: 400 },
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data: profile } = await supabase
      .from('profiles')
      .select('account_id, account_role')
      .eq('user_id', user.id)
      .maybeSingle();
    if (!profile?.account_id || profile.account_role === 'viewer') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { data: broadcast, error } = await supabase
      .from('broadcasts')
      .select('id, status')
      .eq('id', id)
      .eq('account_id', profile.account_id)
      .maybeSingle();
    if (error) throw error;
    if (!broadcast) {
      return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    }
    if (!EDITABLE_STATUSES.has(broadcast.status)) {
      return NextResponse.json(
        { error: 'Stop the broadcast before changing its send window.' },
        { status: 409 },
      );
    }

    const fields = toBroadcastSendWindowFields(normalized);
    const { data: updated, error: updateError } = await supabase
      .from('broadcasts')
      .update(fields)
      .eq('id', id)
      .eq('account_id', profile.account_id)
      .in('status', [...EDITABLE_STATUSES])
      .select(
        'id, send_window_enabled, send_window_start, send_window_end, send_window_timezone, status',
      )
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updated) {
      return NextResponse.json(
        { error: 'Broadcast status changed. Try again.' },
        { status: 409 },
      );
    }

    return NextResponse.json({ success: true, broadcast: updated });
  } catch (error) {
    console.error('[broadcasts/send-window]', error);
    return NextResponse.json({ error: 'Could not update send window' }, { status: 500 });
  }
}
