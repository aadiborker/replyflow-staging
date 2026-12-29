import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { config, deliver, parseSubscription } from '@/lib/push/send';
import { defaults, parsePreferences } from '@/lib/push/preferences';

const failure = (error: string, status = 400) =>
  Response.json({ error }, { status });
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export async function POST(request: Request) {
  if (
    !request.headers.get('content-type')?.startsWith('application/json') ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  )
    return failure('Invalid request', 403);
  try {
    const { accountId, userId, supabase } = await requireRole('agent');
    const body = await request.json().catch(() => null);
    if (!body || typeof body.action !== 'string')
      return failure('Invalid request');
    const db = supabaseAdmin();
    const owner = { account_id: accountId, user_id: userId };
    const { data: claims } = await supabase.auth.getClaims();
    const session = claims?.claims.session_id;
    if (!session || claims?.claims.sub !== userId)
      return failure('Please sign in again.', 401);
    const devices = () => db.from('desktop_subscriptions');
    const prefs = () => db.from('desktop_preferences');
    const vapid = config();
    if (body.action === 'settings') {
      const preferences = parsePreferences(body.preferences);
      if (!preferences) return failure('Invalid preferences');
      await prefs()
        .upsert({ ...owner, ...preferences })
        .throwOnError();
      return Response.json({ ok: true });
    }
    if (body.action === 'focus') {
      if (!uuid.test(body.id) || (body.chat !== null && !uuid.test(body.chat)))
        return failure('Invalid chat');
      const update = devices()
        .update({
          focused_chat: body.chat,
          focused_until: body.chat
            ? new Date(Date.now() + 65000).toISOString()
            : null,
        })
        .match({ ...owner, id: body.id, session_id: session });
      if (body.chat === null) update.eq('focused_chat', body.previous);
      await update.throwOnError();
      return Response.json({ ok: true });
    }
    const sub = parseSubscription(body.subscription);
    if (body.action === 'load') {
      const { data } = await prefs()
        .select('sound,preview,assigned,unassigned,others,active_chat,paused')
        .match(owner)
        .maybeSingle()
        .throwOnError();
      const device = sub
        ? (
            await devices()
              .select('id')
              .match({
                ...owner,
                session_id: session,
                endpoint: sub.endpoint,
                ...sub.keys,
              })
              .maybeSingle()
              .throwOnError()
          ).data
        : null;
      return Response.json({
        preferences: data ?? defaults,
        publicKey: vapid?.publicKey ?? null,
        id: device?.id ?? null,
      });
    }
    if (!sub) return failure('Invalid or unsupported browser subscription.');
    const match = { ...owner, endpoint: sub.endpoint, ...sub.keys };
    if (body.action === 'disable') {
      await devices().delete().match(match).throwOnError();
      return Response.json({ ok: true });
    }
    if (!vapid) return failure('Web Push keys are missing.', 503);
    if (body.action === 'enable') {
      await prefs().upsert(owner, { ignoreDuplicates: true }).throwOnError();
      const { data } = await devices()
        .upsert(
          {
            ...match,
            session_id: session,
            focused_chat: null,
            focused_until: null,
          },
          { onConflict: 'endpoint' }
        )
        .select('id')
        .single()
        .throwOnError();
      return Response.json({ id: data.id });
    }
    if (body.action === 'test') {
      const { data } = await devices()
        .select('id,endpoint,p256dh,auth')
        .match({ ...match, session_id: session })
        .maybeSingle()
        .throwOnError();
      if (!data) return failure('Enable this browser first.', 404);
      const { data: settings } = await prefs()
        .select('sound')
        .match(owner)
        .single()
        .throwOnError();
      if (!(await deliver(data, { test: true, sound: settings.sound })))
        return failure(
          'Push failed. Re-enable notifications and try again.',
          502
        );
      return Response.json({ ok: true });
    }
    return failure('Unknown action');
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error) {
      console.warn('[push] settings error', error.code);
      return failure(
        error.code === 'PGRST205' || error.code === '42P01'
          ? 'Apply database migration 093 to enable notifications.'
          : 'Unable to save or load notification settings.',
        503
      );
    }
    return toErrorResponse(error);
  }
}
