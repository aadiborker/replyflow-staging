'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/hooks/use-auth';
import { defaults, type Preferences } from '@/lib/push/preferences';
import { deviceKey, pushRequest, removeLocalPush } from '@/lib/push/browser';

const options: [keyof Preferences, string, string][] = [
  ['paused', 'Do not disturb', 'Pause incoming alerts on all your browsers.'],
  ['assigned', 'Assigned to me', 'Messages in conversations you own.'],
  [
    'unassigned',
    'Unassigned conversations',
    'New messages waiting for an agent.',
  ],
  [
    'others',
    'Assigned to teammates',
    'Include conversations owned by other agents.',
  ],
  [
    'active_chat',
    'While reading the chat',
    'Notify even when this conversation has focus.',
  ],
  [
    'sound',
    'Notification sound',
    'Use the system sound when your browser allows it.',
  ],
  [
    'preview',
    'Message preview',
    'Show the sender and message text, including on the lock screen.',
  ],
];

export function DesktopNotifications() {
  const { accountRole, user, accountId } = useAuth();
  const [preferences, setPreferences] = useState<Preferences>(defaults);
  const [entry, setEntry] = useState<{
    publicKey: string | null;
    id: string | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let stopped = false;
    async function load() {
      if (
        !window.isSecureContext ||
        !('serviceWorker' in navigator) ||
        !('Notification' in window) ||
        !('PushManager' in window)
      )
        throw new Error(
          'Use a browser that supports Web Push over HTTPS or localhost.'
        );
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      const result = await pushRequest({ action: 'load', subscription });
      if (stopped) return;
      if (result.id) localStorage.setItem(deviceKey, result.id);
      else localStorage.removeItem(deviceKey);
      setPreferences(result.preferences);
      setEntry(result);
      setError(
        Notification.permission === 'denied'
          ? 'Notifications are blocked. Allow them in browser site settings, then retry.'
          : ''
      );
    }
    if (accountRole && accountRole !== 'viewer')
      void load().catch((e) => {
        if (!stopped) setError(e.message);
      });
    return () => {
      stopped = true;
    };
  }, [accountRole, user?.id, accountId, retry]);

  if (accountRole === 'viewer')
    return (
      <p>Desktop notifications are available to agents, admins and owners.</p>
    );

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await task();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not update notifications.'
      );
    } finally {
      setBusy(false);
    }
  }
  async function toggle(enabled: boolean) {
    if (!enabled) {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const subscription = await reg?.pushManager.getSubscription();
      if (subscription) await pushRequest({ action: 'disable', subscription });
      await removeLocalPush();
      setEntry((current) => current && { ...current, id: null });
      return;
    }
    if (!entry?.publicKey) return;
    if ((await Notification.requestPermission()) !== 'granted')
      throw new Error(
        'Allow notifications in browser site settings to continue.'
      );
    await navigator.serviceWorker.register('/replyflow-push.js', {
      scope: '/',
      updateViaCache: 'none',
    });
    const registration = await navigator.serviceWorker.ready;
    const manager = registration.pushManager;
    const key = Uint8Array.from(
      atob(entry.publicKey.replaceAll('-', '+').replaceAll('_', '/')),
      (c) => c.charCodeAt(0)
    );
    let subscription = await manager.getSubscription();
    const existing = subscription?.options.applicationServerKey;
    if (
      subscription &&
      existing &&
      new Uint8Array(existing).join() !== key.join()
    ) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await manager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    });
    const result = await pushRequest({ action: 'enable', subscription });
    localStorage.setItem(deviceKey, result.id);
    setEntry({ ...entry, id: result.id });
  }
  async function test() {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager.getSubscription();
    await pushRequest({ action: 'test', subscription });
    setInfo(
      'Test sent. If you see no alert, check browser and system notification settings.'
    );
  }

  return (
    <section className="space-y-5">
      <div className="bg-card space-y-4 rounded-xl border p-5">
        <div className="flex items-center gap-4">
          <div className="bg-muted rounded-xl p-3">
            {entry?.id ? (
              <Bell className="text-primary size-5" />
            ) : (
              <BellOff className="size-5" />
            )}
          </div>
          <div className="flex-1">
            <h2 className="font-semibold">Desktop notifications</h2>
            <p className="text-muted-foreground text-sm">
              Receive WhatsApp alerts on this browser, even when the ReplyFlow
              tab is closed.
            </p>
          </div>
          <Switch
            aria-label="Desktop notifications"
            checked={Boolean(entry?.id)}
            disabled={busy || (!entry?.id && !entry?.publicKey)}
            onCheckedChange={(v) => void run(() => toggle(v))}
          />
        </div>
        {entry && !entry.publicKey && (
          <p role="alert">
            Your administrator needs to configure the Web Push keys.
          </p>
        )}
        {error && (
          <div role="alert" className="text-destructive text-sm">
            {error}{' '}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRetry((v) => v + 1)}
            >
              Retry
            </Button>
          </div>
        )}
        {info && (
          <p role="status" className="text-muted-foreground text-sm">
            {info}
          </p>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !entry?.id}
          onClick={() => void run(test)}
        >
          <Send className="size-4" />
          Send test notification
        </Button>
      </div>
      <div className="bg-card divide-y rounded-xl border px-5">
        <div className="py-4">
          <h3 className="font-semibold">Your preferences</h3>
          <p className="text-muted-foreground text-sm">
            Applies to all your enabled browsers in this workspace.
          </p>
        </div>
        {options.map(([key, title, description]) => (
          <div
            key={key}
            className="flex items-center justify-between gap-4 py-4"
          >
            <div>
              <label htmlFor={'push-' + key} className="text-sm font-medium">
                {title}
              </label>
              <p className="text-muted-foreground text-sm">{description}</p>
            </div>
            <Switch
              id={'push-' + key}
              checked={preferences[key]}
              disabled={!entry || busy}
              onCheckedChange={(value) =>
                void run(async () => {
                  const next = { ...preferences, [key]: value };
                  await pushRequest({ action: 'settings', preferences: next });
                  setPreferences(next);
                })
              }
            />
          </div>
        ))}
      </div>
    </section>
  );
}
