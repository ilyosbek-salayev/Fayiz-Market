// V2.0 Phase 07 — live delivery end to end in the real PWA bundles (customer, courier, dispatcher) against an ISOLATED
// local Worker with Durable Objects (synthetic data, simulated GPS in headless Chrome — NOT a field or device test).
// Every request is recorded: nothing may leave the test origin; no /store/route, no legacy /route in independent mode.
//   node scripts/maps/publish.mjs --dry-run && node scripts/build-pwa.mjs && node scripts/ui-qa/phase07-ui.mjs
import puppeteer from 'puppeteer-core';
import { spawn, execFileSync } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import net from 'node:net';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const sharp = createRequire(path.join(ROOT, 'package.json'))('sharp');
const PWA = path.join(ROOT, 'build/pwa'), WPORT = 8942, UPORT = 8941, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
const PUBLISH = path.join(process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild'), 'publish/maps/v1');
if (!existsSync(path.join(PWA, 'app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
if (!existsSync(path.join(PUBLISH, 'manifest.json'))) throw new Error('run node scripts/maps/publish.mjs --dry-run first');
const manifest = JSON.parse(readFileSync(path.join(PUBLISH, 'manifest.json'), 'utf8')), region = manifest.regions[0];
const OUT = path.join(ROOT, 'artifacts/reports/phase07/ui'); mkdirSync(OUT, { recursive: true });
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
// WebSocket upgrades (live delivery) are tunnelled to the Worker as raw TCP; `offline` cuts them like HTTP.
ui.on('upgrade', (req, socket, head) => {
  if (offline) { socket.destroy(); return; }
  const up = net.connect(WPORT, '127.0.0.1', () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`]; for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    up.write(lines.join('\r\n') + '\r\n\r\n'); if (head?.length) up.write(head); socket.pipe(up); up.pipe(socket);
  });
  up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy());
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p07ui-')), db = path.join(dir, 'db');
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), db], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 600; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
if (!region.graph) throw new Error('assembled map set has no graph — run build-graph.mjs and publish --dry-run');
for (const f of [...region.offline.files.map(x => x.path), region.graph.path, 'manifest.json', 'styles/light.json', 'styles/dark.json', 'LICENSE.txt']) execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `fayz-market-images/maps/v1/${f}`, '--file', path.join(PUBLISH, f), '--local', '--persist-to', db], { cwd: path.join(ROOT, 'apps/api'), stdio: 'ignore' });
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
const text = page => page.evaluate(() => document.body.innerText);
const clickText = (page, label, sel = 'button, a, [role=button]') => page.evaluate((l, s) => { const e = [...document.querySelectorAll(s)].find(x => x.offsetParent !== null && (x.innerText || x.textContent || '').trim().includes(l)); if (!e) return false; e.click(); return true; }, label, sel);
const hscroll = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const shot = async (page, name, el) => { await pause(400); const file = path.join(OUT, `${name}.png`); if (el) await (await page.$(el)).screenshot({ path: file }); else await page.screenshot({ path: file }); if (await hscroll(page)) check(false, `${name}: no sideways scrolling`); return file; };
/** Standard deviation of the map area: a drawn map has roads, labels and buildings; an empty canvas is flat. */
const mapDetail = async (page, name) => { const file = await shot(page, name, '.map-box'); const st = await sharp(file).stats(); return Math.round(st.channels.slice(0, 3).reduce((s, c) => s + c.stdev, 0) / 3); };
const waitMap = async (page, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await page.evaluate(() => ({ p: document.querySelector('.map-box')?.getAttribute('data-provider'), loading: !!document.querySelector('.map-loading'), failed: !!document.querySelector('.map-fallback') })); if (s.failed) return { ...s, ms: Date.now() - t0 }; if (s.p && !s.loading) { await pause(1500); return { ...s, ms: Date.now() - t0 }; } await pause(150); } return { p: null, loading: true, failed: false, ms }; };

const tab = (page, i) => page.evaluate(n => [...document.querySelectorAll('.tabbar button')][n].click(), i);


const along = (pts, f) => { let total = 0; const seg = []; for (let i = 1; i < pts.length; i++) { const d = Math.hypot((pts[i][0] - pts[i - 1][0]) * 111000, (pts[i][1] - pts[i - 1][1]) * 83000); seg.push(d); total += d; } let need = f * total; for (let i = 1; i < pts.length; i++) { if (need <= seg[i - 1]) { const t = seg[i - 1] ? need / seg[i - 1] : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; } need -= seg[i - 1]; } return pts.at(-1); };
const decode = s => { let i = 0, lat = 0, lng = 0; const out = []; while (i < s.length) { for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; if (k === 0) lat += d; else lng += d; } out.push([lat / 1e5, lng / 1e5]); } return out; };
let browser, exitCode = 0;
const external = [];
try {
  const OWNER = { email: 'p07ui-owner@example.invalid', password: 'Phase07UiOwner-2026-check' }, COURIER = { email: 'p07ui-courier@example.invalid', password: 'Phase07UiCourier-2026-check' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const owner = 'Bearer ' + (await call('/admin/login', 'POST', OWNER)).data.token;
  const courierId = (await call('/admin/users', 'POST', { ...COURIER, role: 'courier', name: 'Aziz Kuryer', phone: '+998901112233' }, owner)).data.id;
  for (const k of ['map_engine', 'map_offline', 'map_search', 'navigation', 'navigation_offline', 'navigation_matching', 'navigation_eta', 'route_sync', 'road_closures', 'live_delivery', 'courier_management', 'multi_stop_delivery', 'delivery_notifications', 'offline_overlay_cache']) await call(`/admin/features/${k}`, 'PUT', { enabled: true }, owner);
  const STORE = { lat: 41.5506, lng: 60.6335 }, DEST = { lat: 41.5571, lng: 60.6201 };
  await call('/admin/store', 'PUT', { placeName: 'Fayz Market — Urganch', address: 'Urganch, Al-Xorazmiy koʻchasi', lat: STORE.lat, lng: STORE.lng }, owner);
  const cat = (await call('/admin/categories', 'POST', { name: 'Kabellar', slug: 'kabellar' }, owner)).data.id;
  const pid = (await call('/admin/products', 'POST', { name: 'USB-C kabel', slug: 'usb-c', description: 'Sinov', categoryId: cat, price: 59000, stock: 50, active: true, featured: true, images: [] }, owner)).data.id;
  const o1 = (await call('/orders', 'POST', { customerName: 'Sinov Mijoz', phone: '+998907770031', address: 'Urganch, Gʻalaba koʻchasi 12', note: '', items: [{ productId: pid, quantity: 1 }], location: DEST })).data.order;
  await call(`/admin/orders/${o1.id}/status`, 'PATCH', { status: 'confirmed' }, owner);
  const ct = 'Bearer ' + (await call('/admin/login', 'POST', COURIER)).data.token;
  await pause(31_000); // flag caches

  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [], requests = [];
  const open = async (app, width, height, { theme = 'light', geo, storage = {}, ru = false } = {}) => {
    const ctx = await browser.createBrowserContext();
    if (geo) await ctx.overridePermissions(UI, ['geolocation']);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${app} ${width}: ${e.message}`));
    page.on('request', r => { const u = new URL(r.url()); requests.push(`${r.method()} ${u.href}`); if (!['127.0.0.1:' + UPORT, '127.0.0.1:' + WPORT].includes(u.host) && !['data:', 'blob:', 'fayzmap:', 'chrome-extension:'].includes(u.protocol)) external.push(`${app}: ${u.href.slice(0, 120)}`); });
    const cdp = await page.createCDPSession(); await cdp.send('Network.enable'); cdp.on('Network.webSocketCreated', e => requests.push(`WS ${e.url}`));
    await page.setViewport({ width, height, isMobile: width < 800, hasTouch: width < 800 });
    if (geo) await page.setGeolocation({ latitude: geo[0], longitude: geo[1], accuracy: geo[2] ?? 12 });
    await page.evaluateOnNewDocument((t, s, r) => { localStorage.setItem('fayz_admin_theme', t); localStorage.setItem('fayz_theme_chosen', '1'); localStorage.setItem('fayz_theme', t === 'dark' ? 'black' : 'yellow'); if (r) localStorage.setItem('fayz_lang', 'ru'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, theme, storage, ru);
    await page.goto(`${UI}/${app}/`, { waitUntil: 'networkidle0' });
    return { page, ctx };
  };
  const tab = (page, i) => page.evaluate(n => [...document.querySelectorAll('.tabbar button')][n].click(), i);
  const login = async (page, who) => { await page.type('input[type=email]', who.email); await page.type('input[type=password]', who.password); await clickText(page, 'Kirish'); await pause(2500); };
  const custStorage = { fayz_orders: JSON.stringify([{ id: o1.id, orderNumber: o1.orderNumber, accessToken: o1.accessToken, total: o1.total, status: 'confirmed' }]) };

  // ================= Dispatcher: quick assignment (admin 1280) =================
  {
    const { page, ctx } = await open('admin-app', 1280, 900);
    await login(page, OWNER);
    await page.evaluate(() => [...document.querySelectorAll('.side-nav button')].find(b => /Kuryer/.test(b.getAttribute('aria-label') || b.textContent))?.click()); await pause(2500);
    const t = await text(page);
    check(/Dispetcher/.test(t) && /Kuryer kutayotgan buyurtmalar \(1\)/.test(t) && /Aziz Kuryer/.test(t), 'dispatcher: unassigned order and courier listed', t.match(/Dispetcher[\s\S]{0,200}/)?.[0]);
    await page.select(`select[aria-label="${o1.orderNumber} uchun kuryer"]`, String(courierId));
    await clickText(page, 'Tayinlash', '.dispatcher button'); await pause(2500);
    const d = (await call('/courier/deliveries', 'GET', undefined, ct)).data.deliveries.find(x => x.orderNumber === o1.orderNumber);
    check(d?.status === 'assigned' && /Kuryer tayinlandi/.test(await text(page)), 'quick assignment from the dispatcher uses the existing assign flow', d?.status);
    await shot(page, 'admin-1280--dispetcher');
    await ctx.close();
  }

  // ================= Courier 390: accept → pickup → depart; live strip =================
  const courier = await open('admin-app', 390, 844, { geo: [STORE.lat, STORE.lng, 9] });
  await login(courier.page, COURIER);
  const openDelivery = async page => { await page.evaluate(n => [...document.querySelectorAll('.delivery-card')].find(c => c.textContent.includes(n))?.click(), o1.orderNumber); await pause(1500); };
  await openDelivery(courier.page);
  // Keep tracking open across transitions. A new sheet would hide a stale polling snapshot.
  const early = await open('app', 390, 844, { storage: custStorage });
  await tab(early.page, 3); await early.page.waitForSelector('.order-actions button');
  await clickText(early.page, 'Kuzatish'); await early.page.waitForSelector('.live-card');
  for (const [label, stage] of [['Qabul qilish', 'Kuryer qabul qildi'], ['Mahsulotni oldim', 'Kuryerda'], ['Yoʻlga chiqdim', 'Yoʻlda']]) {
    await clickText(courier.page, label, '.courier-actions button'); await pause(2200);
    const heading = await early.page.$eval('.track-sub', e => e.innerText);
    check(heading.endsWith(stage), 'open tracking sheet follows ' + stage + ' before the next poll', heading);
    check(!await early.page.$('.live-eta,.eta-card') && !/tirbandlik maʼlumotisiz/.test(await early.page.$eval('.live-card', e => e.innerText)),
      'no ETA or estimate caption before customer navigation: ' + stage);
  }
  await early.ctx.close();
  let ctext = await text(courier.page);
  check(/Yoʻldaman/.test(ctext) && /Jonli kuzatuv yoqilgan|Joylashuv aniqlanmoqda|Aloqa tiklanmoqda/.test(ctext), 'courier: on the way, live tracking strip visible with a stop control', ctext.match(/(Jonli kuzatuv[^\n]*|Joylashuv[^\n]*)/)?.[0]);
  check(requests.some(u => /\/live\/courier\//.test(u)), 'courier app opened the live WebSocket');
  check(!requests.some(u => /\/courier\/deliveries\/\d+\/location/.test(u)), 'no D1 location POSTs from the courier in live mode');
  // in-app navigation → route version synced
  await clickText(courier.page, 'Mijozga navigatsiya');
  // Headless emulation hands a position to a NEW watcher only when the emulated value changes; a real GPS keeps
  // producing fixes, so the next fix is simulated here.
  for (let k = 0; k < 3; k++) { await pause(800); await courier.page.setGeolocation({ latitude: STORE.lat + k * 0.00002, longitude: STORE.lng, accuracy: 9 }); }
  for (let i = 0; i < 80 && !(await courier.page.$('.nav-card.maneuver')); i++) await pause(250);
  await pause(2500); await shot(courier.page, 'courier-390--navigatsiya-jonli');
  check(!!(await courier.page.$('.nav-card.maneuver')), 'courier in-app navigation open', (await text(courier.page)).slice(0, 160));
  const tr = await call(`/orders/${o1.id}/tracking`, 'GET', undefined, `Order ${o1.accessToken}`);
  const routePts = tr.data?.route?.polyline ? decode(tr.data.route.polyline) : null;
  check(!!routePts && tr.data.route.version >= 1, 'courier navigation synced route version to the server', tr.data?.route?.version);

  // ================= Customer 390: live tracking =================
  const customer = await open('app', 390, 844, { storage: custStorage });
  await tab(customer.page, 3); await pause(1500);
  await clickText(customer.page, 'Kuzatish'); await pause(3500);
  // drive a bit (realistic pace)
  // ≈ 10 m/s (36 km/h): one fix per second along the synced route
  if (routePts) { const total = routePts.reduce((s, p, i) => i ? s + Math.hypot((p[0] - routePts[i - 1][0]) * 111000, (p[1] - routePts[i - 1][1]) * 83000) : 0, 0); for (let k = 1; k <= 10; k++) { const [la, ln] = along(routePts, Math.min(1, k * 10 / total)); await courier.page.setGeolocation({ latitude: la, longitude: ln, accuracy: 8 }); await pause(1000); } }
  await pause(3000);
  let t = await text(customer.page);
  check(/Kuryer yoʻlda/.test(t) && /Joylashuv \d+ soniya oldin yangilandi/.test(t), 'customer: live card «Kuryer yoʻlda» with the last observation age', t.match(/Kuryer yoʻlda[\s\S]{0,120}/)?.[0]);
  check(/Taxminan \d+–\d+ daqiqa/.test(t) && /Qolgan masofa: [\d,]+ (km|m)/.test(t) && /Taxminiy kelish: \d\d:\d\d/.test(t), 'customer: ETA interval, remaining distance and arrival clock from the courier', t.match(/Taxminan[\s\S]{0,120}/)?.[0]);
  check(/tirbandlik maʼlumotisiz/.test(t), 'customer: ETA labelled without traffic data');
  // Marker positions relative to the visible map area (a marker in the DOM but outside the view does not count).
  const onMap = () => customer.page.evaluate(() => { const m = document.querySelector('.map-box')?.getBoundingClientRect(); const at = k => { const e = document.querySelector(`.map-dot-${k}`); if (!e || !m) return null; const r = e.getBoundingClientRect(), x = r.x + r.width / 2 - m.x, y = r.y + r.height / 2 - m.y; return { x, y, visible: x >= 0 && y >= 0 && x <= m.width && y <= m.height }; }; return { courier: at('courier'), destination: at('destination') }; });
  const seen0 = await onMap();
  check(seen0.courier?.visible && seen0.destination?.visible, 'customer: courier and destination markers both inside the visible map after live updates', JSON.stringify(seen0));
  check(requests.some(u => /\/live\/watch\//.test(u)) && requests.some(u => /live-ticket/.test(u)), 'customer: ticket + live socket used');
  const ticketReq = requests.find(u => /live-ticket/.test(u)) || '';
  check(!/[a-f0-9]{64}/.test(ticketReq) && !requests.some(u => /\/live\/(watch|courier)\/\d+\?/.test(u)) && !requests.some(u => u.includes(o1.accessToken)), 'no order token, session token or ticket in any URL (WebSocket URLs included)');
  const polls0 = requests.filter(u => new RegExp(`/orders/${o1.id}/tracking`).test(u)).length; await pause(25_000);
  const polls1 = requests.filter(u => new RegExp(`/orders/${o1.id}/tracking`).test(u)).length;
  check(polls1 - polls0 <= 1, `no 10-second polling while the socket is healthy (${polls1 - polls0} polls in 25 s)`);
  await shot(customer.page, 'customer-390--jonli-kuzatuv');
  // Pan away, let live updates arrive: the camera must stay; «Markazlash» brings courier and destination back.
  const box = await customer.page.$eval('.map-box', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await customer.page.mouse.move(box.x, box.y); await customer.page.mouse.down(); await customer.page.mouse.move(box.x + 120, box.y + 90, { steps: 8 }); await customer.page.mouse.up(); await pause(1500);
  const panned = await onMap();
  if (routePts) for (let k = 11; k <= 13; k++) { const [la, ln] = along(routePts, Math.min(0.9, 0.1 + k * 0.01)); await courier.page.setGeolocation({ latitude: la, longitude: ln, accuracy: 8 }); await pause(1500); }
  await pause(3000); const held = await onMap();
  check(Math.hypot(panned.destination?.x - seen0.destination?.x, panned.destination?.y - seen0.destination?.y) > 40 && Math.hypot(held.destination?.x - panned.destination?.x, held.destination?.y - panned.destination?.y) < 3, 'live updates do not move the camera after the customer pans the map', JSON.stringify({ panned, held }));
  const tapped = await clickText(customer.page, 'Markazlash'); await pause(800); const back = await onMap();
  check(tapped && back.courier?.visible && back.destination?.visible, '«Markazlash» shows courier and destination again', JSON.stringify(back));
  // courier goes offline → stale, no fabricated movement
  const posBefore = await customer.page.evaluate(() => document.querySelector('.live-card')?.innerText || '');
  await courier.ctx.close(); await pause(5000);
  t = await text(customer.page);
  check(/Signal vaqtincha yoʻq/.test(t) && !/Taxminan \d+–\d+ daqiqa|Taxminiy kelish:/.test(t), 'courier disconnected → customer shows «Signal vaqtincha yoʻq», no ETA minutes or arrival clock', t.match(/Signal[\s\S]{0,100}/)?.[0]);
  await shot(customer.page, 'customer-390--signal-yoq');
  // courier returns
  const courier2 = await open('admin-app', 390, 844, { geo: along(routePts || [[STORE.lat, STORE.lng]], 0.1), storage: {} });
  await login(courier2.page, COURIER); await pause(6000);
  if (routePts) for (let k = 0; k < 4; k++) { const [la, ln] = along(routePts, 0.1 + k * 0.01); await courier2.page.setGeolocation({ latitude: la, longitude: ln, accuracy: 8 }); await pause(1500); }
  await pause(3000);
  t = await text(customer.page);
  check(/Kuryer yoʻlda/.test(t) && /Joylashuv \d+ soniya oldin/.test(t), 'courier back online → latest state restored on the customer screen', t.match(/(Kuryer yoʻlda|Signal)[\s\S]{0,80}/)?.[0]);
  // Russian + dark at 360 for the same order (second customer screen)
  const ruCust = await open('app', 360, 760, { storage: custStorage, ru: true, theme: 'dark' });
  await tab(ruCust.page, 3); await pause(1500); await clickText(ruCust.page, 'Отследить'); await pause(4500);
  const rt = await text(ruCust.page);
  check(/Курьер в пути|Сигнал временно отсутствует|Местоположение/.test(rt) && await hscroll(ruCust.page) === false, 'Russian, dark, 360 px: live card localised, no sideways scroll', rt.match(/(Курьер|Сигнал)[\s\S]{0,80}/)?.[0]);
  await shot(ruCust.page, 'customer-360-dark-ru--jonli');
  await ruCust.ctx.close();
  // handover through the existing workflow → tracking stops
  await openDelivery(courier2.page);
  for (const label of ['Manzilga yetib keldim', 'Mijozga topshirdim']) { await clickText(courier2.page, label, '.courier-actions button'); await pause(2500); }
  await pause(3000);
  t = await text(customer.page);
  check(!/Kuryer yoʻlda/.test(t) && /tasdiqlang|Topshirildi|qabul qil/i.test(t), 'handover → live card replaced by the existing confirmation state', t.slice(0, 200));
  const after = (await call('/admin/live/couriers', 'GET', undefined, owner)).data;
  check(!after.couriers.some(k => k.deliveries.some(d => d.orderId === o1.id)), 'dispatcher: finished delivery removed');
  await shot(customer.page, 'customer-390--topshirildi');
  await customer.ctx.close(); await courier2.ctx.close();

  // ================= Route to store: on-device route (no /store/route) =================
  {
    const { page, ctx } = await open('app', 390, 844, { geo: [41.5560, 60.6250, 10] });
    await page.waitForSelector('.promo').catch(() => undefined);
    const r0 = requests.length;
    await page.click('.header-go').catch(() => undefined); await pause(1500);
    await clickText(page, 'Aniqlash').catch(() => undefined); await clickText(page, 'Joylashuvimni').catch(() => undefined);
    for (let i = 0; i < 40 && !(await page.$('.route-stats')); i++) await pause(500);
    const reqs = requests.slice(r0);
    const st = await page.evaluate(() => document.querySelector('.route-stats')?.innerText || document.querySelector('.store-screen')?.innerText?.slice(0, 200) || '');
    check(!!(await page.$('.route-stats')) && !reqs.some(u => /\/store\/route/.test(u)) && reqs.some(u => /graph\.bin\.gz/.test(u)), 'route to store calculated on the device (graph from /maps/v1, no /store/route)', st);
    await shot(page, 'customer-390--dokonga-yol-qurilmada');
    // Shared MapView regression: both ends of the route are inside the map, and the camera stays where the person left it.
    const dots = () => page.evaluate(() => { const m = document.querySelector('.store-screen .map-box')?.getBoundingClientRect(); const at = k => { const e = document.querySelector(`.store-screen .map-dot-${k}`); if (!e || !m) return null; const r = e.getBoundingClientRect(), x = r.x + r.width / 2 - m.x, y = r.y + r.height / 2 - m.y; return { x: Math.round(x), y: Math.round(y), visible: x >= 0 && y >= 0 && x <= m.width && y <= m.height }; }; return { store: at('store'), user: at('user') }; });
    const d0 = await dots();
    check(d0.store?.visible && d0.user?.visible && Math.hypot(d0.store.x - d0.user.x, d0.store.y - d0.user.y) > 60, 'route to store: store and own position both inside the visible map', JSON.stringify(d0));
    const c = await page.$eval('.store-screen .map-box', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 3 }; });
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x - 90, c.y + 70, { steps: 8 }); await page.mouse.up(); await pause(1500);
    const d1 = await dots(); await pause(5000); const d2 = await dots();
    check(Math.hypot(d1.store?.x - d0.store?.x, d1.store?.y - d0.store?.y) > 40 && Math.hypot(d2.store?.x - d1.store?.x, d2.store?.y - d1.store?.y) < 3, 'route to store: the map stays where the customer moved it', JSON.stringify({ d0, d1, d2 }));
    await ctx.close();
  }

  // ================= Address picker: GPS centres the pin, a pan picks another point and the map does not jump back =================
  {
    const GPS = [41.5560, 60.6250];
    const { page, ctx } = await open('app', 390, 844, { geo: [...GPS, 10] });
    await tab(page, 4); await pause(700);
    await page.evaluate(() => [...document.querySelectorAll('.info-row, button')].find(x => x.offsetParent && /Manzillarim/.test(x.innerText))?.click());
    await page.waitForSelector('.address-sheet'); const m = await waitMap(page);
    const picked = () => page.evaluate(() => { const t = document.querySelector('.address-sheet .loc-summary'); const n = (t?.innerText.match(/(\d+[.,]\d{4,})\D+(\d+[.,]\d{4,})/) || []).slice(1).map(v => Number(v.replace(',', '.'))); return { label: t?.querySelector('strong')?.innerText || '', lat: n[0], lng: n[1], pin: !!document.querySelector('.address-sheet .map-pin') }; });
    const metres = (a, la, ln) => Math.hypot((a.lat - la) * 111000, (a.lng - ln) * 83000);
    await clickText(page, 'Joylashuvimni aniqlash', '.address-sheet button'); await pause(3500);
    const g = await picked();
    check(m.p === 'fayz' && g.pin && /GPS/.test(g.label) && metres(g, ...GPS) < 5, 'address picker: GPS position under the pin', JSON.stringify({ m, g }));
    await page.$eval('.address-sheet .map-box', e => e.scrollIntoView({ block: 'center' })); await pause(400);
    const b = await page.$eval('.address-sheet .map-box', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.move(b.x - 40, b.y + 40); await page.mouse.down(); await page.mouse.move(b.x + 70, b.y - 30, { steps: 8 }); await page.mouse.up(); await pause(2000);
    const p1 = await picked(); await pause(5000); const p2 = await picked();
    check(/Xaritada belgilangan/.test(p1.label) && metres(p1, ...GPS) > 20 && metres(p2, p1.lat, p1.lng) < 1, 'address picker: panning picks another point and the map does not jump back', JSON.stringify({ g, p1, p2 }));
    await shot(page, 'customer-390--manzil-tanlash-surilgan');
    await ctx.close();
  }

  // ================= Responsive dispatcher (412, 768) =================
  for (const w of [412, 768]) {
    const { page, ctx } = await open('admin-app', w, 900);
    await login(page, OWNER);
    await page.evaluate(() => [...document.querySelectorAll('.side-nav button, .adm-tabs button')].find(b => /Kuryer/.test(b.getAttribute('aria-label') || b.textContent))?.click()); await pause(2500);
    check(/Dispetcher/.test(await text(page)) && await hscroll(page) === false, `dispatcher ${w} px: visible, no sideways scroll`);
    await shot(page, `admin-${w}--dispetcher`);
    await ctx.close();
  }
  check(external.length === 0, 'no request left the test origin (all pages)', external.slice(0, 5).join(' | '));
  check(!requests.some(u => /\/courier\/deliveries\/\d+\/route(\?|$)/.test(u)), 'legacy /route endpoint never called in independent mode');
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
