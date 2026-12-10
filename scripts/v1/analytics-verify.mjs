// Fayz Market 1.2.4 — Business Analytics, against an ISOLATED local Worker (fresh D1). Production is never contacted.
//   node scripts/v1/analytics-verify.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = Number(process.env.QA_PORT || 8833), API = `http://127.0.0.1:${PORT}`;
const RESULTS = path.join(ROOT, process.env.RESULTS || 'docs/v1/evidence/v1.2.4/analytics-verify.txt');
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 400) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-analytics-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }

const call = async (p, { method = 'GET', body, auth, raw, headers = {} } = {}) => {
  const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': raw ? 'text/plain' : 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, cache: r.headers.get('cache-control'), data: r.status === 204 ? null : await r.json().catch(() => null) };
};
const login = async (email, password) => { const r = await call('/admin/login', { method: 'POST', body: { email, password } }); return r.data?.token ? 'Bearer ' + r.data.token : null; };
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'[b & 63]).join('') + 'xyz';
const session = (over = {}) => ({ id: rid(), visitor: rid(), start: true, platform: 'android', appVersion: '1.2.4', build: '12', os: 'android', source: 'direct', campaign: '', ...over });
const send = (s, events, extra = {}) => call('/analytics/events', { method: 'POST', body: { session: { ...s, ...extra }, events } });
const OWNER = { email: 'an-owner@example.invalid', password: 'AnalyticsOwner-2026' }, MANAGER = { email: 'an-manager@example.invalid', password: 'AnalyticsManager-2026' }, COURIER = { email: 'an-courier@example.invalid', password: 'AnalyticsCourier-2026' };
const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);

try {
  await call('/admin/bootstrap', { method: 'POST', body: OWNER });
  const owner = await login(OWNER.email, OWNER.password);
  await call('/admin/users', { method: 'POST', auth: owner, body: { ...MANAGER, role: 'manager', name: 'Menejer' } });
  await call('/admin/users', { method: 'POST', auth: owner, body: { ...COURIER, role: 'courier', name: 'Kuryer', phone: '+998901112233' } });
  const manager = await login(MANAGER.email, MANAGER.password), courier = await login(COURIER.email, COURIER.password);
  const cat = (await call('/admin/categories', { method: 'POST', auth: owner, body: { name: 'Soatlar', slug: 'soatlar' } })).data.id;
  const product = (await call('/admin/products', { method: 'POST', auth: owner, body: { name: 'Klassik soat', slug: 'klassik-soat', description: '', categoryId: cat, price: 100000, stock: 50, active: true, featured: false, images: [] } })).data.id;
  const other = (await call('/admin/products', { method: 'POST', auth: owner, body: { name: 'Sport soat', slug: 'sport-soat', description: '', categoryId: cat, price: 50000, stock: 50, active: true, featured: false, images: [] } })).data.id;

  // Empty state: nothing invented.
  let a = await call(`/admin/analytics?from=${today}&to=${today}`, { auth: owner });
  check(a.status === 200 && a.data.collecting === false && a.data.kpi.sessions === 0 && a.data.kpi.conversionRate === null && a.data.kpi.avgSessionSec === null, 'no data yet: collecting=false, zero counts, conversion/duration null (no fake numbers)', JSON.stringify(a.data?.kpi));
  check(a.data.range.timezone === 'Asia/Tashkent' && a.data.range.granularity === 'hour' && a.data.series.length === 24, 'today = 24 hourly buckets, Asia/Tashkent');

  // Access control.
  check((await call('/admin/analytics')).status === 401, 'anonymous → 401');
  check((await call('/admin/analytics', { auth: courier })).status === 403, 'courier → 403');
  check((await call('/admin/analytics', { auth: manager })).status === 403, 'manager without permission → 403');
  check((await call('/admin/analytics/settings', { method: 'PUT', auth: manager, body: { managerAccess: true } })).status === 403, 'manager cannot grant himself access → 403');
  check((await call('/admin/analytics/settings', { method: 'PUT', auth: owner, body: { managerAccess: true } })).status === 200 && (await call('/admin/analytics', { auth: manager })).status === 200, 'owner grants manager access → manager 200');

  // Validation and privacy.
  const s1 = session({ source: 'telegram' });
  check((await send(s1, [{ seq: 1, name: 'order_created' }])).status === 400, 'client cannot send order_created (server-side only) → 400');
  check((await send(s1, [{ seq: 1, name: 'payment_confirmed' }])).status === 400, 'client cannot send payment_confirmed → 400');
  check((await send(s1, [{ seq: 1, name: 'keystroke' }])).status === 400, 'unknown event name → 400');
  check((await send({ ...s1, id: 'short' }, [])).status === 400, 'malformed session id → 400');
  check((await send(s1, Array.from({ length: 41 }, (_, i) => ({ seq: i + 1, name: 'screen_view', screen: 'home' })))).status === 400, 'more than 40 events in one batch → 400');

  // Session 1 (Telegram): full journey to an order.
  const journey = [
    { seq: 1, name: 'app_open' }, { seq: 2, name: 'session_start' }, { seq: 3, name: 'screen_view', screen: 'home' },
    { seq: 4, name: 'catalog_view' }, { seq: 5, name: 'category_view', categoryId: cat }, { seq: 6, name: 'product_view', productId: product },
    { seq: 7, name: 'add_to_cart', productId: product }, { seq: 8, name: 'button_click', target: 'checkout' }, { seq: 9, name: 'checkout_start' },
    { seq: 10, name: 'search', term: 'soat' }, { seq: 11, name: 'search_no_results', term: 'qizil sumka' }, { seq: 12, name: 'search_no_results', term: '+998 90 123 45 67' },
    { seq: 13, name: 'search_no_results', term: 'ali@mail.uz' }, { seq: 14, name: 'search_no_results', term: 'Qizil  Sumka!' }, { seq: 15, name: 'telegram_click' },
  ];
  let r = await send(s1, journey);
  check(r.status === 204, 'journey batch accepted (204)', r.status);
  r = await send({ ...s1, start: false }, journey);
  check(r.status === 204, 'retry of the same batch accepted (idempotent)');
  const order = (await call('/orders', { method: 'POST', body: { customerName: 'Sinov Mijoz', phone: '+998907778899', address: 'Toshkent, Chilonzor 9-kvartal', note: '', items: [{ productId: product, quantity: 2 }], analyticsSession: s1.id } })).data.order;
  check(!!order?.id, 'order with analyticsSession accepted');
  const badSid = (await call('/orders', { method: 'POST', body: { customerName: 'Sinov Mijoz', phone: '+998907778899', address: 'Toshkent, Chilonzor 9-kvartal', note: '', items: [{ productId: other, quantity: 1 }], analyticsSession: '<script>' } }));
  check(badSid.status === 201, 'malformed analyticsSession never blocks an order (201)', badSid.status);
  await call(`/admin/orders/${order.id}/status`, { method: 'PATCH', auth: owner, body: { status: 'confirmed' } });
  await call(`/admin/orders/${order.id}/payments`, { method: 'POST', auth: owner, body: { amount: order.total, method: 'cash' } });

  // Session 2 (Instagram campaign, iPhone PWA): views only, cart abandoned. Session 3: second session of visitor 2.
  const s2 = session({ platform: 'ios_pwa', os: 'ios', source: 'utm', campaign: 'Yangi Yil 2027!' });
  await send(s2, [{ seq: 1, name: 'app_open' }, { seq: 2, name: 'product_view', productId: product }, { seq: 3, name: 'product_view', productId: other }, { seq: 4, name: 'add_to_cart', productId: other }, { seq: 5, name: 'search_no_results', term: 'qizil sumka' }]);
  await send({ ...s2, start: false, end: true }, [{ seq: 6, name: 'session_end' }]);
  const s3 = session({ visitor: s2.visitor, platform: 'ios_pwa', os: 'ios' });
  await send(s3, [{ seq: 1, name: 'app_open' }]);
  // A visit the server does not know (start lost or sent while statistics were off) is asked to restart.
  const lost = session();
  const lr = await send({ ...lost, start: false }, [{ seq: 1, name: 'app_open' }]);
  check(lr.status === 200 && lr.data?.restart === true, 'unknown session → {restart:true} so the app re-sends with start', `${lr.status} ${JSON.stringify(lr.data)}`);
  // Session for which no start was ever accepted cannot create rows.
  const ghost = session();
  await send({ ...ghost, start: false }, [{ seq: 1, name: 'product_view', productId: product }]);

  a = await call(`/admin/analytics?from=${today}&to=${today}`, { auth: owner });
  const k = a.data.kpi;
  check(a.data.collecting === true, 'collecting=true after first sessions');
  check(k.sessions === 3 && k.visitors === 2 && k.newVisitors === 2 && k.returningVisitors === 0, 'sessions 3, visitors 2 (unique), new 2', JSON.stringify(k));
  check(k.pageViews === 1 && k.clicks === 2, 'page views 1 and business clicks 2 (retry did not double count)', `${k.pageViews} ${k.clicks}`);
  check(k.orders === 2 && k.confirmedOrders === 1 && k.paidOrders === 1 && k.revenue === order.total, 'orders 2, confirmed 1, paid 1, revenue = received payment only', JSON.stringify(k));
  check(k.orderingSessions === 1 && k.conversionRate === 33.33, 'conversion = sessions with an order / sessions = 33.33%', k.conversionRate);
  check(k.endedSessions === 1, 'session_end recorded (best effort)');
  check(k.appOpens === 3 && k.logins === 0, 'app opens (entries) counted: 3', JSON.stringify({ appOpens: k.appOpens, logins: k.logins }));
  check(a.data.screens?.[0]?.screen === 'home' && a.data.screens[0].views === 1, 'page views per screen', JSON.stringify(a.data.screens));
  const f = Object.fromEntries(a.data.funnel.map(x => [x.stage, x.sessions]));
  check(f.visit === 3 && f.catalog === 2 && f.product === 2 && f.cart === 2 && f.checkout === 1 && f.order === 1 && f.confirmed === 1 && f.paid === 1, 'funnel 3→2→2→2→1→1→1→1 (server-confirmed order/payment stages)', JSON.stringify(f));
  check(a.data.funnel[1].conversion === 66.7 && a.data.funnel[4].dropOff === 50, 'funnel conversion and drop-off rates', JSON.stringify(a.data.funnel));
  check(a.data.abandonedCarts === 1, 'abandoned carts: 1 session with cart but no order');
  const plat = Object.fromEntries(a.data.platforms.map(p => [p.platform, p.sessions]));
  check(plat.android === 1 && plat.ios_pwa === 2, 'platform split android 1 / ios_pwa 2', JSON.stringify(a.data.platforms));
  const src = a.data.sources.map(s => `${s.source}:${s.campaign}:${s.sessions}:${s.ordering}`).sort();
  check(src.includes('telegram::1:1') && src.includes('utm:yangi_yil_2027:1:0') && src.includes('direct::1:0'), 'traffic sources incl. sanitized UTM campaign and orders per source', JSON.stringify(src));
  const viewed = Object.fromEntries(a.data.products.viewed.map(p => [p.name, p.views]));
  check(viewed['Klassik soat'] === 2 && viewed['Sport soat'] === 1, 'most viewed products (ghost session ignored, retry not doubled)', JSON.stringify(a.data.products.viewed));
  check(a.data.products.sold[0]?.name === 'Klassik soat' && a.data.products.sold[0].units === 2, 'best sellers from real order items', JSON.stringify(a.data.products.sold));
  check(a.data.categories[0]?.name === 'Soatlar' && a.data.categories[0].views === 1, 'popular categories');
  check(a.data.search.searches === 1 && a.data.search.noResults === 5, 'searches 1, no-result searches 5', JSON.stringify(a.data.search));
  const terms = a.data.search.topNoResults.map(t => `${t.term}:${t.n}`);
  check(terms.length === 1 && terms[0] === 'qizil sumka:3', 'no-result terms: normalized, shown only if ≥2, phone/e-mail never stored', JSON.stringify(terms));
  check(JSON.stringify(a.data).indexOf('998') === -1 && JSON.stringify(a.data).indexOf('@') === -1, 'no phone number or e-mail anywhere in the analytics response');
  check(a.data.series.reduce((s, x) => s + x.sessions, 0) === 3 && a.data.series.reduce((s, x) => s + x.revenue, 0) === order.total, 'hourly series adds up (sessions, revenue)');
  check(a.cache === 'no-store', 'admin analytics response is never cached by the network (no-store)');

  // Live activity.
  const live = await call('/admin/analytics/live', { auth: owner });
  check(live.status === 200 && live.data.activeSessions === 2 && live.data.activeUsers === 2 && live.data.approximate === true, 'live: 2 active sessions / users (ended session excluded), marked approximate', JSON.stringify(live.data));

  // Login / logout statistics are separate from visits.
  await send({ ...s3, start: false }, [{ seq: 2, name: 'login_success' }, { seq: 3, name: 'logout' }, { seq: 4, name: 'button_click', target: 'reorder' }]);
  const la = (await call(`/admin/analytics?from=${today}&to=${today}`, { auth: owner })).data;
  check(la.kpi.logins === 1 && la.kpi.logouts === 1 && la.kpi.sessions === 3, 'logins 1 / logouts 1 counted separately; visits unchanged', JSON.stringify({ l: la.kpi.logins, o: la.kpi.logouts, s: la.kpi.sessions }));
  check(la.clicks.some(c => c.name === 'reorder' && c.count === 1) && la.kpi.clicks === 3, 'top business buttons list and total clicks', JSON.stringify(la.clicks));

  // Ranges and comparison.
  check((await call(`/admin/analytics?from=2020-01-01&to=2021-12-31`, { auth: owner })).status === 400, 'range over 366 days → 400');
  check((await call(`/admin/analytics?from=2099-01-01&to=2099-01-02`, { auth: owner })).status === 400, 'future range → 400');
  const week = await call(`/admin/analytics?from=${new Date(Date.parse(today) - 6 * 864e5).toISOString().slice(0, 10)}&to=${today}`, { auth: owner });
  check(week.status === 200 && week.data.series.length === 7 && week.data.range.granularity === 'day' && week.data.previous.sessions === 0, 'last 7 days: 7 daily buckets + previous period for comparison');

  // Kill switch: analytics off → events dropped, shop unaffected.
  await call('/admin/analytics/settings', { method: 'PUT', auth: owner, body: { enabled: false } });
  const s4 = session();
  check((await send(s4, [{ seq: 1, name: 'app_open' }])).status === 204, 'analytics disabled: ingest answers 204 without storing');
  const sf = await call('/storefront');
  check(sf.data.features?.analytics === false, 'storefront tells the apps analytics is off');
  check((await call(`/admin/analytics?from=${today}&to=${today}`, { auth: owner })).data.kpi.sessions === 3, 'no session stored while disabled');
  check((await call('/products')).status === 200, 'catalog unaffected');
  await call('/admin/analytics/settings', { method: 'PUT', auth: owner, body: { enabled: true } });

  // Realtime: analytics traffic must not wake the dashboards (QUIET path) — indirect: endpoint answers fast.
  const t0 = Date.now(); for (let i = 0; i < 20; i++) await send({ ...s3, start: false }, []);
  check(Date.now() - t0 < 4000, '20 heartbeats < 4 s locally', `${Date.now() - t0} ms`);

  // Micro cache for public catalogue reads (microcache.ts): repeated reads hit memory, an admin write clears it.
  await fetch(API + '/categories'); const c2 = await fetch(API + '/categories'); const before = (await c2.json()).categories.length;
  check(c2.headers.get('x-fayz-cache') === 'hit', 'repeated GET /categories served from the 15 s micro cache');
  await call('/admin/categories', { method: 'POST', auth: owner, body: { name: 'Yangi boʻlim', slug: 'yangi-bolim' } });
  const c3 = await fetch(API + '/categories');
  check(c3.headers.get('x-fayz-cache') !== 'hit' && (await c3.json()).categories.length === before + 1, 'admin change clears the cache: new category visible at once');
  check((await fetch(API + '/admin/orders', { headers: { Authorization: owner } })).headers.get('x-fayz-cache') === null, 'admin and personal data are never cached');
  await fetch(API + '/storefront'); const sf1 = await fetch(API + '/storefront'), tag = sf1.headers.get('etag');
  check(sf1.headers.get('x-fayz-cache') === 'hit' && (await fetch(API + '/storefront', { headers: { 'If-None-Match': `W/${tag}` } })).status === 304, 'cached storefront still answers 304 to a weak (W/) If-None-Match');

  // Idempotent checkout: retries with the same orderToken return the order already created (no duplicate, stock once).
  const otok = 'c'.repeat(64), stockOf = async () => (await call('/products/sport-soat')).data.product.stock;
  const s0 = await stockOf(), body = { customerName: 'Sinov Mijoz', phone: '+998907778899', address: 'Toshkent, Chilonzor 9-kvartal', note: '', items: [{ productId: other, quantity: 1 }], orderToken: otok };
  const first = await call('/orders', { method: 'POST', body }), again = await call('/orders', { method: 'POST', body });
  check(first.status === 201 && again.status === 200 && again.data.order.id === first.data.order.id && again.data.order.duplicate === true && again.data.order.accessToken === otok, 'retry with the same orderToken returns the same order (200, duplicate)', `${first.status} ${again.status}`);
  const burst = await Promise.all(Array.from({ length: 6 }, () => call('/orders', { method: 'POST', body: { ...body, orderToken: 'd'.repeat(64) } })));
  check(new Set(burst.map(b => b.data?.order?.id)).size === 1 && burst.filter(b => b.status === 201).length === 1, '6 simultaneous retries of one checkout → exactly one order', burst.map(b => b.status).join(','));
  check(await stockOf() === s0 - 2, 'stock decremented once per real order (2), never for retries', `${s0} → ${await stockOf()}`);
  check((await call('/orders', { method: 'POST', body: { ...body, orderToken: 'short' } })).status === 400, 'malformed orderToken → 400');
  check((await call(`/orders/${first.data.order.id}`, { headers: { Authorization: `Order ${otok}` } })).status === 200, 'the client-chosen token opens its order (tracking works)');

  // Maintenance / write freeze is enforced by the server, not only by the apps.
  check((await call('/admin/settings', { method: 'PUT', auth: manager, body: { maintenance_mode: '1' } })).status === 403, 'manager cannot switch maintenance → 403');
  check((await call('/admin/settings', { method: 'PUT', auth: owner, body: { maintenance_mode: '1', maintenance_message: 'Texnik ishlar, 10 daqiqa' } })).status === 200, 'owner switches maintenance on');
  const frozen = await call('/orders', { method: 'POST', body: { customerName: 'Sinov Mijoz', phone: '+998907778899', address: 'Toshkent, Chilonzor 9-kvartal', note: '', items: [{ productId: product, quantity: 1 }] } });
  check(frozen.status === 503 && frozen.data?.error?.code === 'MAINTENANCE' && /Texnik ishlar/.test(frozen.data.error.message), 'maintenance: POST /orders refused with the owner message (old apps too)', `${frozen.status} ${JSON.stringify(frozen.data)}`);
  check((await call('/products')).status === 200 && (await call('/storefront')).data.maintenance?.enabled === true, 'maintenance: browsing works, apps see the notice');
  await call('/admin/settings', { method: 'PUT', auth: owner, body: { maintenance_mode: '0' } });
  check((await call('/orders', { method: 'POST', body: { customerName: 'Sinov Mijoz', phone: '+998907778899', address: 'Toshkent, Chilonzor 9-kvartal', note: '', items: [{ productId: product, quantity: 1 }] } })).status === 201, 'maintenance off: orders accepted again');

  // Android Admin update notice.
  const rel = { versionCode: 14, url: 'https://example.invalid/FayzMarket-Admin-v1.2.4.apk', sha256: 'a'.repeat(64), notes: 'Sinov' };
  check((await call('/admin/app-release', { method: 'PUT', auth: manager, body: { adminAndroid: rel } })).status === 403, 'manager cannot publish an app release → 403');
  check((await call('/admin/app-release', { method: 'PUT', auth: owner, body: { adminAndroid: { ...rel, url: 'http://example.invalid/a.apk' } } })).status === 400, 'release URL must be https → 400');
  check((await call('/admin/app-release', { method: 'PUT', auth: owner, body: { adminAndroid: { ...rel, sha256: 'xyz' } } })).status === 400, 'release needs a 64-hex SHA-256 → 400');
  check((await call('/admin/app-release', { method: 'PUT', auth: owner, body: { adminAndroid: rel } })).status === 200, 'owner publishes the release notice');
  const seen = await call('/admin/app-release', { auth: courier });
  check(seen.status === 200 && seen.data.adminAndroid?.versionCode === 14, 'courier (admin APK user) sees the release notice', JSON.stringify(seen.data));
  check((await call('/admin/app-release')).status === 401, 'release notice requires a staff session');
  const pub = (await call('/settings')).data.settings;
  check(!('release_admin_android' in pub) && !('analytics_manager_access' in pub), 'public /settings hides internal keys (release link, analytics access)', Object.keys(pub).join(','));

  // APK download route: only the expected file names, never other R2 objects.
  check((await fetch(API + '/downloads/FayzMarket-Admin-v1.2.4-99.apk')).status === 404, 'missing APK → 404');
  check((await fetch(API + '/downloads/..%2Fsecret.apk')).status === 404 && (await fetch(API + '/downloads/logo.png')).status === 404, 'download route refuses other names / path tricks');

  // Account deletion (store requirement) and public legal pages.
  const phone = '+998935551122';
  let otp = await call('/auth/otp', { method: 'POST', body: { phone, purpose: 'register' } });
  const reg = await call('/auth/register', { method: 'POST', body: { phone, code: otp.data?.devCode, password: 'Mijoz-parol-2026', name: 'Oʻchiriladigan Mijoz' } });
  const cust = reg.data?.token ? 'Customer ' + reg.data.token : null;
  check(!!cust, 'test customer registered (dev OTP)', JSON.stringify(reg.data));
  const co = (await call('/orders', { method: 'POST', auth: cust, body: { customerName: 'Oʻchiriladigan Mijoz', phone, address: 'Toshkent, Yunusobod 4', note: '', items: [{ productId: other, quantity: 1 }] } })).data.order;
  check((await call('/auth/me', { method: 'DELETE', auth: cust, body: {} })).status === 400, 'account deletion requires explicit confirmation → 400');
  check((await call('/auth/me', { method: 'DELETE', body: { confirm: 'DELETE' } })).status === 401, 'account deletion without session → 401');
  check((await call('/auth/me', { method: 'DELETE', auth: cust, body: { confirm: 'DELETE' } })).status === 200, 'customer deletes own account → 200');
  check((await call('/auth/me', { auth: cust })).status === 401, 'session revoked after deletion');
  check((await call('/auth/login', { method: 'POST', body: { phone, password: 'Mijoz-parol-2026' } })).status === 401, 'old phone + password no longer sign in');
  const kept = await call(`/admin/orders/${co.id}`, { auth: owner });
  check(kept.status === 200 && kept.data.order?.total === co.total, 'order kept as a business record after account deletion', kept.status);
  otp = await call('/auth/otp', { method: 'POST', body: { phone, purpose: 'register' } });
  check(otp.status !== 409, 'the phone is free for a new registration (not PHONE_TAKEN; 60 s resend rule still applies)', `${otp.status} ${JSON.stringify(otp.data)}`);
  const priv = await fetch(API + '/privacy'), privText = await priv.text();
  check(priv.status === 200 && /Maxfiylik siyosati/.test(privText) && /Anonim foydalanish statistikasi/.test(privText) && /default-src 'none'/.test(priv.headers.get('content-security-policy') || ''), 'GET /privacy: policy incl. analytics disclosure, strict CSP');
  const del = await fetch(API + '/account-deletion'), delText = await del.text();
  check(del.status === 200 && /Hisobni oʻchirish/.test(delText) && /\/app\//.test(delText) && !/<script/i.test(delText), 'GET /account-deletion: in-app + web steps, no scripts');
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  mkdirSync(path.dirname(RESULTS), { recursive: true });
  writeFileSync(RESULTS, `Fayz Market 1.2.4 — Business Analytics. Isolated local Worker.\n${new Date().toISOString()}\n${results.join('\n')}\n\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')}`);
  process.exit(n('FAIL') ? 1 : 0);
}
