// Fayz Admin PWA service worker (scope /admin-app/). Caches ONLY the static interface; API responses (orders,
// customers, settings) are never intercepted or stored. HTML is network-first, so every deploy reaches the phone on
// the next open without reinstalling and without interrupting a form that is open right now.
const SHELL = 'fayz-admin-shell-v1';
const scope = self.registration.scope; // https://…/admin-app/

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(c => c.addAll([`${scope}index.html`, `${scope}offline.html`])).catch(() => undefined));
  self.skipWaiting(); // the new worker only changes caching; open pages keep running their loaded code
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== SHELL) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(scope)) return; // API and everything else: straight to the network
  const url = new URL(req.url);
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req, { cache: 'no-store' });
        if (fresh.ok) { const copy = fresh.clone(); caches.open(SHELL).then(c => c.put(`${scope}index.html`, copy)).catch(() => undefined); }
        return fresh;
      } catch {
        return (await caches.match(`${scope}index.html`)) || (await caches.match(`${scope}offline.html`)) || new Response('Offline', { status: 503 });
      }
    })());
    return;
  }
  if (url.pathname.startsWith(new URL(scope).pathname + 'assets/') || url.pathname.includes('/pwa/')) {
    // Hashed, immutable files: cache first, then network (and remember).
    event.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then(c => c.put(req, copy)).catch(() => undefined); }
      return res;
    })));
  }
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'Fayz Admin', body: event.data ? event.data.text() : '' }; }
  const orderId = data.orderId || null;
  event.waitUntil((async () => {
    if (typeof data.badge === 'number' && self.navigator.setAppBadge) await (data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(() => undefined);
    // One notification per order on screen: a repeat for the same order replaces it instead of stacking.
    await self.registration.showNotification(data.title || 'Fayz Admin', {
      body: data.body || '', tag: orderId ? `order-${orderId}` : `notice-${data.notificationId || Date.now()}`, renotify: !!orderId,
      icon: `${scope}pwa/icon-192.png`, badge: `${scope}pwa/icon-192.png`,
      data: { url: data.url || `${scope}index.html`, orderId },
    });
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const { url, orderId } = event.notification.data || {};
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = open.find(c => c.url.startsWith(scope));
    if (client) { await client.focus(); if (orderId) client.postMessage({ type: 'open-order', orderId }); return; }
    await self.clients.openWindow(url ? new URL(url, scope).href : `${scope}index.html`);
  })());
});
