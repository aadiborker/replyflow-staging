import { sendNotification, type PushSubscription } from 'web-push';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export function config() {
  const {
    VAPID_PUBLIC_KEY: publicKey,
    VAPID_PRIVATE_KEY: privateKey,
    VAPID_SUBJECT: subject,
  } = process.env;
  return publicKey && privateKey && subject
    ? { publicKey, privateKey, subject }
    : null;
}

// Only send to browser push providers, never to arbitrary client-supplied URLs.
export function parseSubscription(value: unknown): PushSubscription | null {
  const sub = value as PushSubscription | undefined;
  if (typeof sub?.endpoint !== 'string' || sub.endpoint.length > 1800)
    return null;
  let url: URL;
  try {
    url = new URL(sub.endpoint);
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    !/^(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|(?:[a-z0-9-]+[.])*push[.]apple[.]com|(?:[a-z0-9-]+[.])*notify[.]windows[.]com)$/.test(
      url.hostname
    )
  )
    return null;
  const { auth, p256dh } = sub.keys ?? {};
  if (
    typeof auth !== 'string' ||
    typeof p256dh !== 'string' ||
    !/^[a-zA-Z0-9_-]{22}$/.test(auth) ||
    !/^[a-zA-Z0-9_-]{87}$/.test(p256dh)
  )
    return null;
  return { endpoint: url.href, keys: { auth, p256dh } };
}

type Device = { id: string; endpoint: string; auth: string; p256dh: string };
export async function deliver(
  device: Device,
  payload: Record<string, unknown>
) {
  const vapidDetails = config();
  const sub = parseSubscription({ endpoint: device.endpoint, keys: device });
  if (!sub || !vapidDetails) return false;
  try {
    await sendNotification(sub, JSON.stringify(payload), {
      vapidDetails,
      TTL: 120,
      timeout: 4000,
    });
    return true;
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      await supabaseAdmin()
        .from('desktop_subscriptions')
        .delete()
        .eq('id', device.id)
        .eq('auth', device.auth);
    } else console.warn('[push] delivery failed', status ?? 'transport');
    return false;
  }
}

export async function notifyInbound(
  accountId: string,
  chat: string,
  name: string,
  text: string
) {
  if (!config()) return;
  const { data, error } = await supabaseAdmin().rpc('desktop_recipients', {
    p_account: accountId,
    p_chat: chat,
  });
  if (error) {
    console.warn('[push] recipients unavailable', error.code);
    return;
  }
  const devices: (Device & { sound: boolean; preview: boolean })[] = data ?? [];
  for (let i = 0; i < devices.length; i += 12) {
    await Promise.allSettled(
      devices.slice(i, i + 12).map((d) =>
        deliver(d, {
          chat,
          sound: d.sound,
          device: d.id,
          ...(d.preview
            ? { name: name.slice(0, 60), text: text.slice(0, 180) }
            : {}),
        })
      )
    );
  }
}
