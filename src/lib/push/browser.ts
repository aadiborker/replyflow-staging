export const deviceKey = 'replyflow.push.device';
export async function pushRequest(
  body: Record<string, unknown>,
  keepalive = false
) {
  const res = await fetch('/api/desktop-notifications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive,
  });
  const result = await res.json();
  if (!res.ok)
    throw new Error(result.error || 'Notification settings unavailable.');
  return result;
}

export async function removeLocalPush() {
  localStorage.removeItem(deviceKey);
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration('/');
  if (!registration?.active?.scriptURL.endsWith('/replyflow-push.js')) return;
  const subscription = await registration.pushManager.getSubscription();
  await subscription?.unsubscribe();
  for (const alert of await registration.getNotifications()) alert.close();
}

// Only the focused tab reports presence. Expiry covers crashes or dropped blur events.
export function watchActiveChat(chat: string) {
  let lastId: string | null = null;
  function update() {
    const id = localStorage.getItem(deviceKey);
    if (!id || document.hidden || !document.hasFocus()) return clear();
    lastId = id;
    void pushRequest({ action: 'focus', id, chat }).catch(() => {});
  }
  function clear() {
    if (!lastId) return;
    void pushRequest(
      { action: 'focus', id: lastId, chat: null, previous: chat },
      true
    ).catch(() => {});
    lastId = null;
  }
  update();
  const timer = setInterval(update, 45000);
  window.addEventListener('focus', update);
  window.addEventListener('blur', clear);
  window.addEventListener('pagehide', clear);
  document.addEventListener('visibilitychange', update);
  return () => {
    clearInterval(timer);
    window.removeEventListener('focus', update);
    window.removeEventListener('blur', clear);
    window.removeEventListener('pagehide', clear);
    document.removeEventListener('visibilitychange', update);
    clear();
  };
}
