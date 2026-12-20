// V2.0 Phase 06 — Fayz Navigation Engine V1 in the real PWA bundles against an ISOLATED local Worker (synthetic data,
// simulated GPS in headless Chrome — NOT a field test). Records every request: nothing may leave the test origin.
//   node scripts/maps/publish.mjs --dry-run && node scripts/build-pwa.mjs && node scripts/ui-qa/phase06-ui.mjs
// Screenshots + results: artifacts/reports/phase06/ui
import puppeteer from 'puppeteer-core';
import { spawn, execFileSync } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const sharp = createRequire(path.join(ROOT, 'package.json'))('sharp');
const PWA = path.join(ROOT, 'build/pwa'), WPORT = 8932, UPORT = 8931, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
const PUBLISH = path.join(process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild'), 'publish/maps/v1');
if (!existsSync(path.join(PWA, 'app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
if (!existsSync(path.join(PUBLISH, 'manifest.json'))) throw new Error('run node scripts/maps/publish.mjs --dry-run first');
const manifest = JSON.parse(readFileSync(path.join(PUBLISH, 'manifest.json'), 'utf8')), region = manifest.regions[0];
const OUT = path.join(ROOT, 'artifacts/reports/phase06/ui'); mkdirSync(OUT, { recursive: true });
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') || f.endsWith('.webmanifest') ? 'application/json' : 'text/html';
let offline = false; // proxy-level network cut (in addition to Chrome's offline emulation)
const ui = createServer(async (req, res) => {
  const p = new URL(req.url, UI).pathname;
  for (const app of ['admin-app', 'app']) if (p.startsWith(`/${app}/`)) { const rel = p.endsWith('/') ? p + 'index.html' : p; try { const data = await readFile(path.resolve(PWA, '.' + rel)); res.writeHead(200, { 'Content-Type': mime(rel) }); return res.end(data); } catch { res.writeHead(404); return res.end(); } }
  // Network cut at the proxy: only the app shell (static files above) stays reachable. Chrome's own offline
  // emulation is not used here because it also stops emulated geolocation in headless Chrome (test artefact).
  if (offline) { req.socket.destroy(); return; }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p06ui-')), db = path.join(dir, 'db');
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), db], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 600; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
if (!region.graph) throw new Error('assembled map set has no graph — run build-graph.mjs and publish --dry-run');
for (const f of [...region.offline.files.map(x => x.path), region.graph.path, 'manifest.json', 'styles/light.json', 'styles/dark.json', 'LICENSE.txt']) execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `fayz-market-images/maps/v1/${f}`, '--file', path.join(PUBLISH, f), '--local', '--persist-to', db], { cwd: path.join(ROOT, 'apps/api'), stdio: 'ignore' });
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
const text = page => page.evaluate(() => document.body.innerText);
// QA-001: when Chrome rates the connection «3g» or slower the app asks before a large download (by design): say yes, like a person.
// Looks at what came first, the question or the progress bar, so a fast download is not given a head start.
const confirmMetered = async page => { for (let i = 0; i < 100; i++) { if (await page.$('[role=alertdialog]')) return clickText(page, 'Ha, yuklab olish', '[role=alertdialog] button'); if (await page.$('.offline-progress')) return true; await pause(20); } return false; };
const clickText = (page, label, sel = 'button, a, [role=button]') => page.evaluate((l, s) => { const e = [...document.querySelectorAll(s)].find(x => x.offsetParent !== null && (x.innerText || x.textContent || '').trim().includes(l)); if (!e) return false; e.click(); return true; }, label, sel);
const hscroll = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const shot = async (page, name, el) => { await pause(400); const file = path.join(OUT, `${name}.png`); if (el) await (await page.$(el)).screenshot({ path: file }); else await page.screenshot({ path: file }); if (await hscroll(page)) check(false, `${name}: no sideways scrolling`); return file; };
/** Standard deviation of the map area: a drawn map has roads, labels and buildings; an empty canvas is flat. */
const mapDetail = async (page, name) => { const file = await shot(page, name, '.map-box'); const st = await sharp(file).stats(); return Math.round(st.channels.slice(0, 3).reduce((s, c) => s + c.stdev, 0) / 3); };
const waitMap = async (page, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await page.evaluate(() => ({ p: document.querySelector('.map-box')?.getAttribute('data-provider'), loading: !!document.querySelector('.map-loading'), failed: !!document.querySelector('.map-fallback') })); if (s.failed) return { ...s, ms: Date.now() - t0 }; if (s.p && !s.loading) { await pause(1500); return { ...s, ms: Date.now() - t0 }; } await pause(150); } return { p: null, loading: true, failed: false, ms }; };

const tab = (page, i) => page.evaluate(n => [...document.querySelectorAll('.tabbar button')][n].click(), i);

// Simulated GPS along a polyline (lat,lng pairs) — positions are synthetic; this is NOT field validation.
const along = (pts, f) => { let total = 0; const seg = []; for (let i = 1; i < pts.length; i++) { const d = Math.hypot((pts[i][0] - pts[i - 1][0]) * 111000, (pts[i][1] - pts[i - 1][1]) * 83000); seg.push(d); total += d; } let need = f * total; for (let i = 1; i < pts.length; i++) { if (need <= seg[i - 1]) { const t = seg[i - 1] ? need / seg[i - 1] : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; } need -= seg[i - 1]; } return pts.at(-1); };
let browser, exitCode = 0;
const external = [];
try {
  const OWNER = { email: 'p06-owner@example.invalid', password: 'Phase06Owner-2026-check' }, COURIER = { email: 'p06-courier@example.invalid', password: 'Phase06Courier-2026-check' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const owner = 'Bearer ' + (await call('/admin/login', 'POST', OWNER)).data.token;
  const courierId = (await call('/admin/users', 'POST', { ...COURIER, role: 'courier', name: 'Aziz Kuryer', phone: '+998901112233' }, owner)).data.id;
  for (const k of ['map_engine', 'map_offline', 'map_search', 'navigation', 'navigation_offline', 'navigation_matching', 'navigation_eta', 'route_sync', 'road_closures']) await call(`/admin/features/${k}`, 'PUT', { enabled: true }, owner);
  const STORE = { lat: 41.5506, lng: 60.6335 }, DEST = { lat: 41.5571, lng: 60.6201 };
  await call('/admin/store', 'PUT', { placeName: 'Fayz Market — Urganch', address: 'Urganch, Al-Xorazmiy koʻchasi', lat: STORE.lat, lng: STORE.lng }, owner);
  const cat = (await call('/admin/categories', 'POST', { name: 'Kabellar', slug: 'kabellar' }, owner)).data.id;
  const pid = (await call('/admin/products', 'POST', { name: 'USB-C kabel', slug: 'usb-c', description: 'Sinov', categoryId: cat, price: 59000, stock: 50, active: true, featured: true, images: [] }, owner)).data.id;
  const o1 = (await call('/orders', 'POST', { customerName: 'Sinov Mijoz', phone: '+998907770021', address: 'Urganch, Gʻalaba koʻchasi 12', note: '', items: [{ productId: pid, quantity: 1 }], location: DEST })).data.order;
  await call(`/admin/orders/${o1.id}/status`, 'PATCH', { status: 'confirmed' }, owner); await call(`/admin/orders/${o1.id}/assign`, 'POST', { courierId }, owner);
  const ct = 'Bearer ' + (await call('/admin/login', 'POST', COURIER)).data.token;
  const find = async n => (await call('/courier/deliveries', 'GET', undefined, ct)).data.deliveries.find(d => d.orderNumber === n);
  for (const a of ['accept', 'pickup', 'depart']) { const d = await find(o1.orderNumber); await call(`/courier/deliveries/${d.id}/${a}`, 'POST', { version: d.version }, ct); }

  browser = await puppeteer.launch({ pipe: true, executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [], requests = [];
  const open = async (app, width, height, { theme = 'light', geo, storage = {} } = {}) => {
    const ctx = await browser.createBrowserContext();
    if (geo) await ctx.overridePermissions(UI, ['geolocation']);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${app} ${width}: ${e.message}`));
    page.on('request', r => { const u = new URL(r.url()); requests.push(`${r.method()} ${u.href}`); if (!['127.0.0.1:' + UPORT, '127.0.0.1:' + WPORT].includes(u.host) && !['data:', 'blob:', 'fayzmap:', 'chrome-extension:'].includes(u.protocol)) external.push(`${app}: ${u.href.slice(0, 120)}`); });
    await page.setViewport({ width, height, isMobile: width < 800, hasTouch: width < 800 });
    if (geo) await page.setGeolocation({ latitude: geo[0], longitude: geo[1], accuracy: geo[2] ?? 12 });
    await page.evaluateOnNewDocument((t, s) => { localStorage.setItem('fayz_admin_theme', t); localStorage.setItem('fayz_theme_chosen', '1'); localStorage.setItem('fayz_theme', t === 'dark' ? 'black' : 'yellow'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, theme, storage);
    await page.goto(`${UI}/${app}/`, { waitUntil: 'networkidle0' });
    return { page, ctx };
  };
  const courierLogin = async page => { await page.type('input[type=email]', COURIER.email); await page.type('input[type=password]', COURIER.password); await clickText(page, 'Kirish'); await pause(2500); };
  const openDelivery = async page => { await page.evaluate(n => [...document.querySelectorAll('.delivery-card')].find(c => c.textContent.includes(n))?.click(), o1.orderNumber); await pause(1500); };
  const waitNav = async (page, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await page.evaluate(() => ({ ready: !!document.querySelector('.nav-card.maneuver'), err: document.querySelector('.nav-screen .banner-error')?.innerText || '', code: document.querySelector('.nav-screen .banner-error')?.getAttribute('data-code') || '' })); if (s.ready || s.err) return { ...s, ms: Date.now() - t0 }; await pause(100); } return { ready: false, err: 'timeout', ms }; };

  // ================= Courier 390: in-app navigation (online) =================
  let routePts = null;
  {
    const { page, ctx } = await open('admin-app', 390, 844, { geo: [STORE.lat, STORE.lng, 10] });
    await courierLogin(page); await openDelivery(page);
    const t = await text(page);
    check(/Mijozga navigatsiya/.test(t) && /Tashqi xarita ilovasida ochish/.test(t) && !/Masofa va vaqt/.test(t), 'delivery screen: in-app navigation primary, external maps kept as fallback, legacy routing button hidden');
    const r0 = requests.length;
    await clickText(page, 'Mijozga navigatsiya');
    const nav = await waitNav(page);
    check(nav.ready && !nav.err, `in-app navigation ready (${nav.ms} ms incl. graph download + parse + first route, headless)`, JSON.stringify(nav));
    const reqs = requests.slice(r0);
    check(reqs.some(u => u.includes(region.graph.path.split('/').pop())), 'graph downloaded from /maps/v1 (own server)', reqs.filter(u => u.includes('/maps/')).slice(0, 3).join(' '));
    check(!reqs.some(u => /\/courier\/deliveries\/\d+\/route(\?|$)/.test(u)), 'independent mode never calls the legacy /route endpoint');
    check(!reqs.some(u => /googleapis|openrouteservice|mapbox|yandex|graphhopper|osrm|valhalla/.test(u)), 'no external routing service requested');
    let tx = await text(page);
    check(/qoldi/.test(tx) && /Taxminan \d+/.test(tx) && /Taxminiy kelish vaqti: \d\d:\d\d/.test(tx), 'remaining distance, ETA interval and Tashkent clock shown', tx.slice(0, 300));
    check(/Tirbandlik maʼlumotisiz/i.test(tx), 'ETA note present');
    check((await page.$$('.maplibregl-canvas, .map-box')).length > 0, 'navigation map present');
    await shot(page, 'courier-390--navigatsiya');
    // route geometry for simulated driving (from the synced route the customer also sees)
    const tr = await call(`/orders/${o1.id}/tracking`, 'GET', undefined, `Order ${o1.accessToken}`);
    check(!!tr.data?.route?.polyline && tr.data.route.version >= 1, 'route synced to the server right after the start (customer can read it)', JSON.stringify(tr.data?.route)?.slice(0, 120));
    const decode = s => { let i = 0, lat = 0, lng = 0; const out = []; while (i < s.length) { for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; if (k === 0) lat += d; else lng += d; } out.push([lat / 1e5, lng / 1e5]); } return out; };
    routePts = tr.data?.route?.polyline ? decode(tr.data.route.polyline) : null;
    // Simulated progress along the route (synthetic GPS; not a field test).
    const before = await page.evaluate(() => document.querySelector('.nav-card.eta strong')?.innerText);
    // Realistic pace: one fix per second at ≈ 9 m/s (the GPS filter rightly rejects teleporting fixes).
    if (routePts) { const total = routePts.reduce((s, p, i) => i ? s + Math.hypot((p[0] - routePts[i - 1][0]) * 111000, (p[1] - routePts[i - 1][1]) * 83000) : 0, 0); for (let k = 1; k <= 30; k++) { const [la, ln] = along(routePts, Math.min(1, k * 9 / total)); await page.setGeolocation({ latitude: la, longitude: ln, accuracy: 8 }); await pause(1000); } await pause(1500); }
    const after = await page.evaluate(() => document.querySelector('.nav-card.eta strong')?.innerText);
    const num = s => { const m = String(s || '').match(/([\d,]+)\s*(km|m)/); return m ? parseFloat(m[1].replace(',', '.')) * (m[2] === 'km' ? 1000 : 1) : NaN; };
    check(num(after) < num(before), `remaining distance decreases with simulated progress (${before} → ${after})`);
    // Language switch for instructions
    await clickText(page, 'Рус', '.seg button'); await pause(2500);
    tx = await page.evaluate(() => document.querySelector('.nav-card.maneuver')?.innerText || '');
    check(/[А-Яа-я]/.test(tx) && /Примерно|≈/.test(await text(page)), 'instructions and ETA switch to Russian', tx);
    await clickText(page, 'Oʻzb', '.seg button'); await pause(1500);
    // Voice toggle (no Uzbek voice in headless Chrome → honest text-only notice)
    await page.click('.nav-top button[aria-label="Ovozli yoʻriqnoma"]'); await pause(500);
    check(await page.$eval('.nav-top button[aria-pressed]', b => b.getAttribute('aria-pressed')) === 'true' && /ovoz yoʻq|yoʻriqnoma faqat matnda/.test(await text(page)), 'voice can be switched on; without a device voice the app says text only');
    // Off-route: the courier drives away from the route at a realistic pace (≈ 9 m/s, one fix per second) → after the
    // deviation rule (≥ 3 fixes, ≥ 8 s, > 35 m) a new route version is calculated and synced.
    const v1 = (await call(`/orders/${o1.id}/tracking`, 'GET', undefined, `Order ${o1.accessToken}`)).data.route?.version;
    { const here = await page.evaluate(() => new Promise(r => navigator.geolocation.getCurrentPosition(p => r([p.coords.latitude, p.coords.longitude]), () => r(null), { maximumAge: 60000 })));
      const [la0, ln0] = here || along(routePts, 0.3);
      for (let k = 1; k <= 22; k++) { await page.setGeolocation({ latitude: la0 + k * 0.00008, longitude: ln0 + k * 0.00008, accuracy: 8 }); await pause(1000); } }
    await pause(2500);
    const v2 = (await call(`/orders/${o1.id}/tracking`, 'GET', undefined, `Order ${o1.accessToken}`)).data.route?.version;
    check(v2 > v1, `sustained deviation → recalculated route synced (version ${v1} → ${v2})`);
    // Road issue report
    await clickText(page, 'Yoʻl muammosi'); await pause(400);
    await clickText(page, 'Yoʻl yopiq', '.nav-report button'); await pause(1500);
    check(/Xabar yuborildi/.test(await text(page)), 'courier sends a road report from navigation');
    const reps = await call('/admin/nav/reports', 'GET', undefined, owner);
    check(reps.data?.reports?.[0]?.status === 'pending' && reps.data.reports[0].courierName === 'Aziz Kuryer', 'report waits for staff approval (pending)');
    await shot(page, 'courier-390--navigatsiya-xabar');
    // Delivery status untouched by navigation
    check((await find(o1.orderNumber)).status === 'on_the_way', 'navigation did not change the delivery status');
    await page.click('.nav-top button[aria-label="Navigatsiyani yopish"]'); await pause(1200);
    check(/Manzilga yetdim|Yetib keldim|Qoʻngʻiroq/.test(await text(page)) || !!(await page.$('.courier-actions')), 'closing navigation returns to the delivery screen');
    await ctx.close();
  }

  // ================= Courier: offline routing from the downloaded package =================
  {
    const { page, ctx } = await open('admin-app', 390, 844, { geo: [STORE.lat, STORE.lng, 10] });
    await courierLogin(page);
    await page.evaluate(() => [...document.querySelectorAll('.courier-tabs button')][2].click()); await pause(1500);
    const size = await page.evaluate(() => document.querySelector('.offline-region .t-caption')?.innerText || '');
    const mb = parseFloat((size.match(/([\d,.]+) MB/) || [])[1]?.replace(',', '.'));
    check(mb >= 18, `offline package size includes the road graph (${size}; map-only ≈ 14 MB)`, size);
    await clickText(page, 'Yuklab olish'); await confirmMetered(page);
    for (let i = 0; i < 120 && !/Yuklangan/.test(await text(page)); i++) await pause(500);
    check(/Yuklangan/.test(await text(page)), 'package (map + graph) downloaded and verified');
    // Open the delivery once online (detail is kept in memory for the session), then lose the network.
    await page.evaluate(() => [...document.querySelectorAll('.courier-tabs button')][0].click()); await pause(1200);
    await openDelivery(page); await pause(800);
    await page.evaluate(() => document.querySelector('.courier-top .icon-btn')?.click()); await pause(1000);
    offline = true;
    // Network is off: the delivery list may come from the app's own cache or not at all; open via API data instead.
    const listed = await page.evaluate(n => !![...document.querySelectorAll('.delivery-card')].find(c => c.textContent.includes(n)), o1.orderNumber);
    if (listed) {
      await openDelivery(page);
      check(/oxirgi yuklangan maʼlumot/.test(await text(page)), 'offline banner on the cached delivery');
      await page.setGeolocation({ latitude: STORE.lat, longitude: STORE.lng, accuracy: 10 });
      if (await clickText(page, 'Mijozga navigatsiya')) {
        const nav = await waitNav(page);
        const t = await text(page);
        check(nav.ready && /qurilmadan \(oflayn\)/.test(t), `offline: route computed on the device from the stored graph (${nav.ms} ms)`, JSON.stringify(nav) + t.slice(0, 200));
        await shot(page, 'courier-390--navigatsiya-oflayn');
      } else check(false, 'offline: delivery detail shows the navigation button (detail needs the network in this build)', (await text(page)).slice(0, 200));
    } else {
      // The delivery detail itself needs the API; test the offline graph path directly in the page instead.
      const r = await page.evaluate(async () => { const m = await import('/admin-app/assets/' + [...document.scripts].map(s => s.src).find(s => s.includes('/assets/index-')).split('/assets/')[1]); return !!m; }).catch(() => false);
      check(false, 'offline: delivery list unavailable without network in this build — offline routing checked via the package only', String(r));
    }
    offline = false;
    await ctx.close();
  }

  // ================= Low-end device approximation: 6× CPU throttling (emulation, not a real phone) =================
  {
    const { page, ctx } = await open('admin-app', 390, 844, { geo: [STORE.lat, STORE.lng, 10] });
    await courierLogin(page); await openDelivery(page);
    const cdp = await page.createCDPSession(); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await clickText(page, 'Mijozga navigatsiya');
    const nav = await waitNav(page, 60000);
    check(nav.ready, `6× CPU throttling: navigation ready in ${nav.ms} ms (graph download + parse + index + route; EMULATION)`, JSON.stringify(nav));
    writeFileSync(path.join(OUT, 'timing.json'), JSON.stringify({ throttled6xMs: nav.ms }, null, 1));
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await ctx.close();
  }

  // ================= Customer: ETA + route from the courier =================
  {
    const { page, ctx } = await open('app', 390, 844, { storage: { fayz_orders: JSON.stringify([{ id: o1.id, orderNumber: o1.orderNumber, accessToken: o1.accessToken, total: o1.total, status: 'confirmed' }]) } });
    await tab(page, 3); await pause(1500);
    await clickText(page, 'Kuzatish'); await pause(2500);
    const t = await text(page);
    check(/Taxminan \d+–\d+ daqiqada · kelish ≈ \d\d:\d\d|ETA yangilanmayapti/.test(t) && /tirbandlik maʼlumotisiz/.test(t), 'customer tracking: ETA interval from the courier route, labelled without traffic data', t.slice(0, 400));
    check(!/Aziz Kuryer.*\d{2}\.\d{4,}/.test(t), 'no raw courier coordinates in the customer text');
    await shot(page, 'customer-390--kuzatuv-eta');
    await ctx.close();
  }

  // ================= Admin 1280: navigation panel, approve report =================
  {
    const { page, ctx } = await open('admin-app', 1280, 900);
    await page.type('input[type=email]', OWNER.email); await page.type('input[type=password]', OWNER.password); await clickText(page, 'Kirish'); await pause(2500);
    await page.evaluate(() => [...document.querySelectorAll('.side-nav button')].find(b => b.getAttribute('aria-label')?.startsWith('Sozlamalar'))?.click()); await pause(2500);
    await page.evaluate(() => document.getElementById('set-nav')?.scrollIntoView()); await pause(800);
    const t = await text(page);
    check(/Navigatsiya/.test(t) && /yoʻl grafi 2026-12-13-g1/.test(t) && /Kuryer transporti/.test(t) && /Kutilayotgan xabarlar: 1/.test(t), 'admin navigation panel: graph version, transport, pending report', t.match(/khorezm:[^\n]*/)?.[0]);
    await shot(page, 'admin-1280--navigatsiya');
    await clickText(page, 'Tasdiqlash'); await pause(2000);
    check(/Tasdiqlandi/.test(await text(page)) && (await call('/courier/nav/overlay', 'GET', undefined, ct)).data.closures.length === 1, 'approving the report adds a closure visible to couriers');
    await page.select('select[aria-label$="transporti"]', 'car'); await pause(1500);
    check((await call('/courier/nav/config', 'GET', undefined, ct)).data.profile === 'car', 'staff change the courier transport profile from the panel');
    await ctx.close();
  }

  // ================= Flags off: only an explicit external action =================
  {
    await call('/admin/features/navigation', 'PUT', { enabled: false }, owner);
    const { page, ctx } = await open('admin-app', 390, 844, { geo: [STORE.lat, STORE.lng, 10] });
    await courierLogin(page); await openDelivery(page);
    const t = await text(page);
    check(!/Mijozga navigatsiya/.test(t) && /Fayz navigatsiyasi yoqilmagan/.test(t) && /Tashqi xarita ilovasida ochish/.test(t) && /Masofa va vaqt/.test(t), 'navigation off: reason, explicit external directions and legacy route button');
    await page.evaluate(() => { window.links = []; window.open = url => window.links.push(url); });
    const r0 = requests.length; await clickText(page, 'Tashqi xarita ilovasida ochish'); await pause(1500);
    const links = await page.evaluate(() => window.links);
    check(links.length === 1 && new URL(links[0]).searchParams.get('destination') === `${DEST.lat},${DEST.lng}`, 'external action opens the customer destination exactly once');
    check(!requests.slice(r0).some(u => /graph\.bin/.test(u)) && !(await page.$('.nav-screen')), 'navigation off: no graph download, no in-app navigation');
    await ctx.close();
  }
  check(external.length === 0, 'no request left the test origin (all pages)', external.slice(0, 5).join(' | '));
  check(errors.length === 0, 'no page errors', errors.slice(0, 5).join(' | '));
} catch (e) {
  check(false, 'script completed', e?.stack || e);
} finally {
  await browser?.close();
  ui.close();
  try { process.kill(-worker.pid); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
  const failed = results.filter(r => r.startsWith('FAIL')).length;
  writeFileSync(path.join(OUT, 'results.txt'), results.join('\n') + `\n\nPASS ${results.length - failed} · FAIL ${failed}\n`);
  console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`);
  exitCode = failed ? 1 : 0;
}
process.exit(exitCode);
