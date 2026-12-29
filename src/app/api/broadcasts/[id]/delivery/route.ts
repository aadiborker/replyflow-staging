import { after, NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/automations/admin-client';
import {
  claimBroadcastRun,
  pauseBroadcastForWindow,
  runBroadcast,
} from '@/lib/broadcasts/execute';
import {
  isWithinSendWindow,
  sendWindowFromBroadcast,
} from '@/lib/broadcasts/send-window';
import { createClient } from '@/lib/supabase/server';
import { isTemplateUnavailable, TEMPLATE_UNAVAILABLE_MESSAGE } from '@/lib/whatsapp/template-availability';

export const maxDuration = 300;

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    const action = body?.action;
    if (!['start', 'stop', 'resend', 'resend-pending'].includes(action)) {
      return NextResponse.json({ error: 'Invalid broadcast action' }, { status: 400 });
    }

    const recipientIds: string[] | undefined = body?.recipientIds;
    if (recipientIds !== undefined && (
      action !== 'resend' || !Array.isArray(recipientIds) ||
      recipientIds.length === 0 || recipientIds.some((recipientId) =>
        typeof recipientId !== 'string' || !uuidPattern.test(recipientId),
      )
    )) {
      return NextResponse.json({ error: 'Invalid recipient selection' }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data: profile } = await supabase.from('profiles')
      .select('account_id, account_role').eq('user_id', user.id).maybeSingle();
    if (!profile?.account_id || profile.account_role === 'viewer') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { data: broadcast, error } = await supabase.from('broadcasts')
      .select(
        'id, status, total_recipients, send_run_id, template_name, template_language, send_window_enabled, send_window_start, send_window_end, send_window_timezone',
      )
      .eq('id', id).eq('account_id', profile.account_id).maybeSingle();
    if (error) throw error;
    if (!broadcast) {
      return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    }

    const admin = supabaseAdmin();
    if (action === 'stop') {
      if (broadcast.status === 'paused') {
        const { data, error: stopError } = await admin
          .from('broadcasts')
          .update({
            status: 'stopped',
            send_run_id: null,
            send_run_started_at: null,
          })
          .eq('id', id)
          .eq('status', 'paused')
          .select('id')
          .maybeSingle();
        if (stopError) throw stopError;
        if (!data) {
          return NextResponse.json({ error: 'Broadcast is no longer paused' }, { status: 409 });
        }
        await admin
          .from('broadcast_recipients')
          .update({ send_claimed: false })
          .eq('broadcast_id', id)
          .eq('send_claimed', true)
          .is('whatsapp_message_id', null)
          .is('sent_at', null);
        return NextResponse.json({ success: true });
      }

      const stopQuery = admin.from('broadcasts')
        .update({
          status: 'stopped',
          send_run_id: null,
          send_run_started_at: null,
        })
        .eq('id', id)
        .eq('status', 'sending');
      const { data, error: stopError } = await (
        broadcast.send_run_id
          ? stopQuery.eq('send_run_id', broadcast.send_run_id)
          : stopQuery.is('send_run_id', null)
      ).select('id').maybeSingle();
      if (stopError) throw stopError;
      if (!data) {
        return NextResponse.json({ error: 'Broadcast is no longer sending' }, { status: 409 });
      }
      await admin
        .from('broadcast_recipients')
        .update({ send_claimed: false })
        .eq('broadcast_id', id)
        .eq('send_claimed', true)
        .is('whatsapp_message_id', null)
        .is('sent_at', null);
      return NextResponse.json({ success: true });
    }

    const allowedStatuses =
      action === 'start'
        ? ['draft']
        : ['stopped', 'sent', 'failed', 'paused'];
    if (!allowedStatuses.includes(broadcast.status)) {
      return NextResponse.json({ error: 'Broadcast is not ready to send' }, { status: 409 });
    }

    const { data: template, error: templateError } = await supabase.from('message_templates')
      .select('availability')
      .eq('account_id', profile.account_id)
      .eq('name', broadcast.template_name)
      .eq('language', broadcast.template_language || 'en_US')
      .maybeSingle();
    if (templateError) throw templateError;
    if (isTemplateUnavailable(template)) {
      return NextResponse.json({ error: TEMPLATE_UNAVAILABLE_MESSAGE }, { status: 409 });
    }

    if (action === 'start') {
      const { count, error: countError } = await admin.from('broadcast_recipients')
        .select('id', { count: 'exact', head: true }).eq('broadcast_id', id);
      if (countError) throw countError;
      if (!count || count !== broadcast.total_recipients) {
        return NextResponse.json({ error: 'Broadcast audience is incomplete' }, { status: 409 });
      }
    }

    const window = sendWindowFromBroadcast(broadcast);
    if (window.enabled && !isWithinSendWindow(new Date(), window)) {
      const paused = await pauseBroadcastForWindow(admin, id, allowedStatuses);
      if (!paused) {
        return NextResponse.json({ error: 'Broadcast status changed. Try again.' }, { status: 409 });
      }
      return NextResponse.json({ success: true, paused: true }, { status: 202 });
    }

    const runId = await claimBroadcastRun(admin, id, broadcast.status);
    if (!runId) {
      return NextResponse.json({ error: 'Broadcast status changed. Try again.' }, { status: 409 });
    }

    after(async () => {
      try {
        await runBroadcast(admin, id, runId, {
          recipientIds,
          recipientStatus: action === 'resend-pending' ? 'pending' : undefined,
        });
      } catch (sendError) {
        console.error('[broadcasts/delivery] send failed', id, sendError);
      }
    });
    return NextResponse.json({ success: true }, { status: 202 });
  } catch (error) {
    console.error('[broadcasts/delivery]', error);
    return NextResponse.json({ error: 'Could not update broadcast delivery' }, { status: 500 });
  }
}
