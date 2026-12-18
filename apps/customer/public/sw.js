// Fayz Market customer PWA service worker (scope /app/). Caches ONLY the static interface; API responses
// (catalog, orders, account) are never intercepted or stored — the app keeps its own offline copy of the storefront. HTML is network-first, so every deploy reaches the phone on
// the next open without reinstalling and without interrupting a form that is open right now.
// It also shows the Web Push messages of the shop (Firebase Cloud Messaging, data only). This is the ONLY worker of /app/: the Firebase
// SDK on the page is given this registration (src/web-push.ts) and never registers firebase-messaging-sw.js.
const SHELL = 'fayz-customer-shell-v1';
const scope = self.registration.scope; // https://…/app/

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

// Every push must show a notification (iPhone withdraws the permission otherwise). Only a title and an order number arrive here.
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data.json().data || {}; } catch { /* shown as a plain message */ }
  const orderId = /^[1-9]\d{0,15}$/.test(data.orderId || '') ? Number(data.orderId) : null;
  event.waitUntil(self.registration.showNotification(String(data.title || 'Fayz Market').slice(0, 120), {
    body: String(data.body || '').slice(0, 240), icon: `${scope}pwa/icon-192.png`, badge: `${scope}pwa/icon-192.png`,
    tag: orderId ? `${data.kind || 'order'}-${orderId}` : 'fayz-market', // a repeat replaces the same message silently
    data: { orderId },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const orderId = event.notification.data && event.notification.data.orderId;
  event.waitUntil((async () => {
    const pages = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => c.url.startsWith(scope));
    const page = pages.find(c => c.visibilityState === 'visible') || pages[0];
    if (page) { if (orderId) page.postMessage({ type: 'open-order', orderId }); await page.focus().catch(() => undefined); return; }
    await self.clients.openWindow(orderId ? `${scope}#/order/${orderId}` : scope);
  })());
});
