// Fayz Market customer PWA service worker (scope /app/). Caches ONLY the static interface; API responses
// (catalog, orders, account) are never intercepted or stored — the app keeps its own offline copy of the storefront. HTML is network-first, so every deploy reaches the phone on
// the next open without reinstalling and without interrupting a form that is open right now.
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
