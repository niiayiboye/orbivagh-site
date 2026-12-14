// Minimal service worker — exists purely so Chrome/Android treats the admin
// portal as installable. Deliberately does NOT cache anything, since this
// tool manages live orders, stock and pricing and should never show stale
// offline data.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  event.respondWith(fetch(event.request));
});

// Phone alerts (new orders, cart leads). Sent by the notify-push function.
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) {}
  event.waitUntil(self.registration.showNotification(d.title || 'Orbiva', {
    body: d.body || '', tag: d.tag || undefined, data: { url: d.url || '/admin.html' },
    icon: '/img/logo.jpeg', badge: '/img/logo.jpeg', renotify: !!d.tag
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/admin.html';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if (c.url.indexOf('admin.html') > -1 && 'focus' in c) { c.navigate(url); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
