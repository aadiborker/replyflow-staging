// No fetch handler or offline cache. This worker only handles browser notifications.
self.addEventListener('install', (event) =>
  event.waitUntil(self.skipWaiting())
);
self.addEventListener('activate', (event) =>
  event.waitUntil(self.clients.claim())
);
self.addEventListener('push', (event) => {
  if (!event.data) return;
  const { test, chat, name, text, sound } = event.data.json();
  if (!test && !/^[0-9a-f-]{36}$/i.test(chat)) return;
  const path = test
    ? '/settings?tab=notifications'
    : '/inbox?c=' + encodeURIComponent(chat);
  event.waitUntil(
    self.registration.showNotification(
      test ? 'ReplyFlow test' : name ? 'ReplyFlow \u00b7 ' + name : 'ReplyFlow',
      {
        body: test
          ? 'Desktop notifications are working.'
          : text || 'New WhatsApp message',
        tag: test ? 'replyflow-test' : 'replyflow-' + chat,
        silent: !sound,
        renotify: Boolean(sound),
        icon: '/logo-mark.svg',
        data: { path },
      }
    )
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const url = new URL(event.notification.data.path, self.location.origin);
      if (url.origin !== self.location.origin) return;
      const tabs = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const match = tabs.find((tab) => tab.url === url.href);
      if (match) return match.focus();
      return self.clients.openWindow(url.href);
    })()
  );
});
