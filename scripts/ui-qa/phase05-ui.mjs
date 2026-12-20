// V2.0 Phase 05 — Fayz Map Engine V1 in the real PWA bundles against an ISOLATED local Worker with the map set in its
// local R2 (synthetic data; production never contacted). Records EVERY network request of every page: in independent
// mode nothing may leave the test origin (the Worker behind a local proxy).
//   node scripts/maps/publish.mjs --dry-run && node scripts/build-pwa.mjs && node scripts/ui-qa/phase05-ui.mjs
// Screenshots + results: artifacts/reports/phase05/ui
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
const PWA = path.join(ROOT, 'build/pwa'), WPORT = 8922, UPORT = 8921, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
const PUBLISH = path.join(process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild'), 'publish/maps/v1');
if (!existsSync(path.join(PWA, 'app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
if (!existsSync(path.join(PUBLISH, 'manifest.json'))) throw new Error('run node scripts/maps/publish.mjs --dry-run first');
const manifest = JSON.parse(readFileSync(path.join(PUBLISH, 'manifest.json'), 'utf8')), region = manifest.regions[0];
const OUT = path.join(ROOT, 'artifacts/reports/phase05/ui'); mkdirSync(OUT, { recursive: true });
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') || f.endsWith('.webmanifest') ? 'application/json' : 'text/html';
let offline = false; // proxy-level network cut (in addition to Chrome's offline emulation)
const ui = createServer(async (req, res) => {
  const p = new URL(req.url, UI).pathname;
  for (const app of ['admin-app', 'app']) if (p.startsWith(`/${app}/`)) { const rel = p.endsWith('/') ? p + 'index.html' : p; try { const data = await readFile(path.resolve(PWA, '.' + rel)); res.writeHead(200, { 'Content-Type': mime(rel) }); return res.end(data); } catch { res.writeHead(404); return res.end(); } }
  if (offline && p.startsWith('/maps/')) { req.socket.destroy(); return; }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p05ui-')), db = path.join(dir, 'db');
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), db], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 600; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
for (const f of [...region.offline.files.map(x => x.path), 'manifest.json', 'styles/light.json', 'styles/dark.json', 'LICENSE.txt']) execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `fayz-market-images/maps/v1/${f}`, '--file', path.join(PUBLISH, f), '--local', '--persist-to', db], { cwd: path.join(ROOT, 'apps/api'), stdio: 'ignore' });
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

let browser, exitCode = 0;
const external = [];
try {
  // ---------------- seed ----------------
  const OWNER = { email: 'p05-owner@example.invalid', password: 'Phase05Owner-2026-check' }, COURIER = { email: 'p05-courier@example.invalid', password: 'Phase05Courier-2026-check' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const owner = 'Bearer ' + (await call('/admin/login', 'POST', OWNER)).data.token;
  const courierId = (await call('/admin/users', 'POST', { ...COURIER, role: 'courier', name: 'Aziz Kuryer', phone: '+998901112233' }, owner)).data.id;
  for (const k of ['map_engine', 'map_offline', 'map_search']) await call(`/admin/features/${k}`, 'PUT', { enabled: true }, owner);
  await call('/admin/store', 'PUT', { placeName: 'Fayz Market — Urganch', address: 'Urganch, Al-Xorazmiy koʻchasi', lat: 41.5506, lng: 60.6335, deliveryAreaKm: 8 }, owner);
  const cat = (await call('/admin/categories', 'POST', { name: 'Kabellar', slug: 'kabellar' }, owner)).data.id;
  const pid = (await call('/admin/products', 'POST', { name: 'USB-C kabel', slug: 'usb-c', description: 'Sinov', categoryId: cat, price: 59000, stock: 50, active: true, featured: true, images: [] }, owner)).data.id;
  const order = async (phone, location) => (await call('/orders', 'POST', { customerName: 'Sinov Mijoz', phone, address: 'Urganch, Gʻalaba koʻchasi 12', note: '', items: [{ productId: pid, quantity: 1 }], location })).data.order;
  const o1 = await order('+998907770011', { lat: 41.5571, lng: 60.6201 }), o2 = await order('+998907770012', { lat: 41.5480, lng: 60.6402 });
  for (const o of [o1, o2]) { await call(`/admin/orders/${o.id}/status`, 'PATCH', { status: 'confirmed' }, owner); await call(`/admin/orders/${o.id}/assign`, 'POST', { courierId }, owner); }
  const ct = 'Bearer ' + (await call('/admin/login', 'POST', COURIER)).data.token;
  const find = async n => (await call('/courier/deliveries', 'GET', undefined, ct)).data.deliveries.find(d => d.orderNumber === n);
  for (const a of ['accept', 'pickup', 'depart']) { const d = await find(o2.orderNumber); await call(`/courier/deliveries/${d.id}/${a}`, 'POST', { version: d.version }, ct); }
  await call(`/courier/deliveries/${(await find(o2.orderNumber)).id}/location`, 'POST', { lat: 41.5522, lng: 60.6300, accuracy: 12 }, ct);

  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [], requests = [];
  const open = async (app, width, height, { theme = 'light', langRu = false, geo, deny = false, storage = {} } = {}) => {
    const ctx = await browser.createBrowserContext();
    if (geo) await ctx.overridePermissions(UI, deny ? [] : ['geolocation']);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${app} ${width}: ${e.message}`));
    page.on('request', r => { const u = new URL(r.url()); requests.push(u.href); if (!['127.0.0.1:' + UPORT, '127.0.0.1:' + WPORT].includes(u.host) && !['data:', 'blob:', 'fayzmap:', 'chrome-extension:'].includes(u.protocol)) external.push(`${app}: ${u.href.slice(0, 120)}`); });
    await page.setViewport({ width, height, isMobile: width < 800, hasTouch: width < 800 });
    if (geo) await page.setGeolocation({ latitude: geo[0], longitude: geo[1], accuracy: geo[2] ?? 12 });
    await page.evaluateOnNewDocument((t, ru, s) => { localStorage.setItem('fayz_admin_theme', t); localStorage.setItem('fayz_theme_chosen', '1'); localStorage.setItem('fayz_theme', t === 'dark' ? 'black' : 'yellow'); if (ru) localStorage.setItem('fayz_lang', 'ru'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, theme, langRu, storage);
    await page.goto(`${UI}/${app}/`, { waitUntil: 'networkidle0' });
    return { page, ctx };
  };
  const tab = (page, i) => page.evaluate(n => [...document.querySelectorAll('.tabbar button')][n].click(), i);
  const openAddresses = async page => { await tab(page, 4); await pause(700); await page.evaluate(() => [...document.querySelectorAll('.info-row, button')].find(x => x.offsetParent && /Manzillarim|Мои адреса/.test(x.innerText))?.click()); await page.waitForSelector('.address-sheet'); return waitMap(page); };

  // ================= Customer 390 light: address picker =================
  {
    const { page, ctx } = await open('app', 390, 844, { geo: [41.5506, 60.6335, 12] });
    const sf = await page.evaluate(async () => (await fetch('/storefront').then(r => r.json())).maps);
    check(sf?.engine === 'fayz' && sf.base === '/maps/v1', 'storefront.maps tells the app to use Fayz Map Engine', JSON.stringify(sf));
    const t0 = requests.length;
    const m = await openAddresses(page);
    check(m.p === 'fayz' && !m.failed, 'address picker map: provider fayz, loaded', JSON.stringify(m));
    check(m.ms < 15000, `first map frame within 15 s in headless software WebGL (${m.ms} ms)`, m.ms);
    const detail = await mapDetail(page, 'customer-390-light--manzil-xarita');
    check(detail > 12, `map area is drawn (pixel stdev ${detail})`, detail);
    const mapReqs = requests.slice(t0).filter(u => u.includes('/maps/v1/'));
    check(mapReqs.some(u => u.includes('/tiles/khorezm/')) && mapReqs.some(u => u.includes('/fonts/')) && mapReqs.some(u => u.includes('/sprite/')), 'tiles, fonts and sprite come from /maps/v1 (own server)', mapReqs.slice(0, 4).join(' '));
    check(!requests.slice(t0).some(u => /openfreemap|openstreetmap\.org\/[^c]|googleapis|google\.com|mapbox|maptiler|yandex/.test(u)), 'no request to a third-party map service');
    const attr = await page.evaluate(() => { const a = document.querySelector('.maplibregl-ctrl-attrib'); if (!a) return null; const r = a.getBoundingClientRect(); return { text: a.innerText, visible: r.width > 0 && r.height > 0 }; });
    check(!!attr?.visible && /OpenStreetMap/.test(attr.text), 'OpenStreetMap attribution visible on the map', JSON.stringify(attr));
    const zoomBtn = await page.$eval('.maplibregl-ctrl-zoom-in', b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    check(zoomBtn[0] >= 44 && zoomBtn[1] >= 44, 'map zoom controls ≥ 44 px', JSON.stringify(zoomBtn));
    // search
    await page.type('.map-search input', 'Al-Xorazmiy'); await pause(1800);
    let res = await page.$$eval('.map-search-results button', b => b.map(x => x.innerText.replace(/\s+/g, ' ')));
    check(res.length > 0 && res.some(r => /Xorazmiy/i.test(r)), 'search «Al-Xorazmiy» finds the street', JSON.stringify(res.slice(0, 3)));
    await shot(page, 'customer-390-light--manzil-qidiruv');
    await page.evaluate(() => { const i = document.querySelector('.map-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); }); await pause(400);
    await page.type('.map-search input', 'Хива'); await pause(1500);
    res = await page.$$eval('.map-search-results button', b => b.map(x => x.innerText.replace(/\s+/g, ' ')));
    check(res.some(r => /Xiva|Хива|Khiva/i.test(r)), 'Cyrillic «Хива» finds Khiva (normalisation)', JSON.stringify(res.slice(0, 3)));
    await page.evaluate(() => { const i = document.querySelector('.map-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); }); await pause(400);
    // house number search: take a real number of the index near the store
    const idx = JSON.parse(readFileSync(path.join(PUBLISH, region.search.path), 'utf8'));
    const st = idx.streets.findIndex(s => /Xorazmiy/i.test(s[0]) && idx.houses.some(h => h[0] === idx.streets.indexOf(s)));
    const house = idx.houses.find(h => h[0] === st);
    if (house) {
      await page.type('.map-search input', `${idx.streets[st][0]} ${house[1]}`); await pause(1500);
      res = await page.$$eval('.map-search-results button', b => b.map(x => x.innerText.replace(/\s+/g, ' ')));
      check(res[0]?.includes(house[1]) && /^.*Uy/.test(res[0]), `house search «${idx.streets[st][0]} ${house[1]}» → exact house first`, JSON.stringify(res.slice(0, 2)));
      await page.evaluate(() => document.querySelector('.map-search-results button').click()); await pause(2500);
      const filled = await page.$eval('.address-sheet textarea', e => e.value);
      check(filled.includes(house[1]) && /Aniq uy/.test(await text(page)), 'selecting it fills the address and says «Aniq uy»', filled);
    } else check(false, 'index has a house on Al-Xorazmiy street');
    // The nearest house is not the place the customer selected from search.
    await page.type('.map-search input', 'MIR JAXON');
    await page.waitForFunction(() => [...document.querySelectorAll('.map-search-results button')].some(b => b.innerText.includes('MIR JAXON')));
    await clickText(page, 'MIR JAXON', '.map-search-results button');
    await pause(2500); // allow reverse lookup after the camera settles
    check((await page.$eval('.address-sheet textarea', e => e.value)).includes('MIR JAXON'), 'selected POI keeps its name after reverse lookup');
    // delivery area warning (8 km): Khiva is ~28 km away
    await page.type('.map-search input', 'Xiva'); await pause(1500);
    await page.evaluate(() => [...document.querySelectorAll('.map-search-results button')].find(b => /Aholi punkti/.test(b.innerText))?.click()); await pause(2500);
    check(/yetkazib berish hududidan tashqarida/.test(await text(page)), 'a point outside the 8 km area shows the warning before checkout');
    await shot(page, 'customer-390-light--hududdan-tashqari');
    // GPS with low accuracy
    await page.setGeolocation({ latitude: 41.5506, longitude: 60.6335, accuracy: 400 });
    // The first tap may return the browser's cached fix (maximumAge 30 s); a second tap asks for a fresh one — the app's own rule.
    await clickText(page, 'Joylashuvimni aniqlash', '.address-sheet button'); await pause(1500); await clickText(page, 'Joylashuvimni aniqlash', '.address-sheet button'); await pause(2500);
    check(/GPS aniqligi past/.test(await text(page)) && await page.$eval('.sheet-foot .btn-primary, .sheet .btn-primary', b => b.disabled).catch(() => true), 'low-accuracy GPS (±400 m) cannot be confirmed until corrected');
    await ctx.close();
  }
  // GPS permission denied
  {
    const { page, ctx } = await open('app', 360, 740, { geo: [41.55, 60.63], deny: true });
    await openAddresses(page);
    await clickText(page, 'Joylashuvimni aniqlash', '.address-sheet button'); await pause(2500);
    const t = await text(page);
    check(/ruxsat berilmadi|aniqlanmadi/.test(t) && !!(await page.$('.address-sheet textarea')), 'GPS denied: honest message; map and written address still usable', t.match(/Joylashuv[^.]*\./)?.[0]);
    await page.type('.address-sheet textarea', 'Urganch, Gʻalaba koʻchasi 12'); await pause(300);
    check(await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.innerText.includes('Shu joyni tasdiqlash'))?.disabled === false), 'a written address can be confirmed without GPS');
    await shot(page, 'customer-360-light--gps-rad-etildi');
    await ctx.close();
  }
  // Dark + Russian + widths
  for (const [w, h, theme, ru] of [[320, 640, 'light', false], [412, 915, 'dark', false], [390, 844, 'dark', true], [768, 1024, 'light', false], [1280, 900, 'light', true]]) {
    const { page, ctx } = await open('app', w, h, { theme, langRu: ru });
    const m = await openAddresses(page);
    const detail = await mapDetail(page, `customer-${w}-${theme}${ru ? '-ru' : ''}--manzil-xarita`);
    check(m.p === 'fayz' && detail > 12, `customer ${w} ${theme}${ru ? ' ru' : ''}: map drawn (stdev ${detail})`, JSON.stringify(m));
    if (ru) check(/Поиск адреса|Улица, номер дома/.test(await page.evaluate(() => document.querySelector('.map-search input')?.placeholder + ' ' + document.querySelector('.map-search input')?.getAttribute('aria-label'))), 'Russian: search box translated');
    await shot(page, `customer-${w}-${theme}${ru ? '-ru' : ''}--manzil-sheet`);
    await ctx.close();
  }

  // ================= Offline package: download, interruption, offline rendering, corruption =================
  {
    const { page, ctx } = await open('app', 390, 844);
    const cdp = await page.createCDPSession();
    await tab(page, 4); await pause(600);
    await clickText(page, 'Oflayn xarita', '.info-row, button'); await page.waitForSelector('.offline-region'); await pause(800);
    let t = await page.$eval('.offline-maps', e => e.innerText);
    const expectMb = `${(region.offline.totalBytes / 1048576).toFixed(region.offline.totalBytes > 10 * 1048576 ? 0 : 1).replace('.', ',')} MB`; // exact size of the assembled package
    check(/Xorazm viloyati/.test(t) && /Yuklanmagan/.test(t) && t.includes(expectMb), `offline panel lists Khorezm with its size (${expectMb}), not downloaded`, t.slice(0, 200));
    await shot(page, 'customer-390-light--oflayn-paket');
    // start, then cut the network after the first chunks
    const before = requests.filter(u => u.includes('khorezm.pmtiles')).length;
    await clickText(page, 'Yuklab olish', '.offline-acts button'); await confirmMetered(page);
    for (let i = 0; i < 60; i++) { const v = await page.$eval('.offline-progress', e => Number(e.getAttribute('aria-valuenow'))).catch(() => 0); if (v >= 20) break; await pause(100); }
    offline = true; await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await pause(2500);
    t = await page.$eval('.offline-maps', e => e.innerText);
    check(/Internet uzildi|Toʻliq emas/.test(t) && /Davom ettirish/.test(t), 'network loss mid-download: saved part kept, «Davom ettirish» offered', t.slice(0, 260));
    await shot(page, 'customer-390-light--oflayn-uzildi');
    offline = false; await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const mid = requests.filter(u => u.includes('khorezm.pmtiles')).length;
    await clickText(page, 'Davom ettirish', '.offline-acts button'); await confirmMetered(page);
    for (let i = 0; i < 200; i++) { if (/Yuklangan/.test(await page.$eval('.offline-maps', e => e.innerText))) break; await pause(150); }
    t = await page.$eval('.offline-maps', e => e.innerText);
    const total = requests.filter(u => u.includes('khorezm.pmtiles')).length;
    const chunks = Math.ceil(region.tiles.bytes / (2 * 1024 * 1024));
    check(/Yuklangan/.test(t), 'resumed download completes and the package is «Yuklangan» (checksums verified)', t.slice(0, 200));
    check(total - before <= chunks + 2 && mid - before >= 1, `resume re-used saved chunks (${total - before} archive requests for ${chunks} chunks)`, `${before} ${mid} ${total}`);
    await shot(page, 'customer-390-light--oflayn-yuklangan');
    // offline rendering after a real network cut
    await page.keyboard.press('Escape'); await pause(500);
    offline = true; await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const r0 = requests.length;
    await clickText(page, 'Manzillarim', '.info-row, button'); await page.waitForSelector('.address-sheet');
    const m = await waitMap(page);
    const detail = await mapDetail(page, 'customer-390-light--oflayn-xarita');
    const net = requests.slice(r0).filter(u => u.includes('/maps/v1/tiles/') || u.includes('/fonts/'));
    check(m.p === 'fayz' && !m.failed && detail > 12, `offline (network cut): map drawn from the device package (stdev ${detail})`, JSON.stringify(m));
    check(net.length === 0, 'offline: no tile/font requests attempted — everything from IndexedDB', net.slice(0, 3).join(' '));
    await page.type('.map-search input', 'Gʻalaba'); await pause(1500);
    check((await page.$$('.map-search-results button')).length > 0, 'offline: address search works from the package');
    offline = false; await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await page.keyboard.press('Escape'); await pause(400);
    // corruption: damage the stored archive, «Tekshirish» detects it
    await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fayz-maps', 1); r.onsuccess = () => { const d = r.result, tx = d.transaction('files', 'readwrite'), s = tx.objectStore('files'); const c = s.openCursor(); c.onsuccess = () => { const cur = c.result; if (!cur) return; if (String(cur.key).endsWith('.pmtiles')) cur.update(new Blob([new Uint8Array(1000)])); else cur.continue(); }; tx.oncomplete = () => res(); }; }));
    await clickText(page, 'Oflayn xarita', '.info-row, button'); await page.waitForSelector('.offline-region'); await pause(600);
    await clickText(page, 'Tekshirish', '.offline-acts button'); await pause(2500);
    t = await page.$eval('.offline-maps', e => e.innerText);
    check(/shikastlangan/.test(t) && /Toʻliq emas|Davom ettirish/.test(t), 'corrupted package detected by «Tekshirish» and offered for re-download', t.slice(0, 220));
    await clickText(page, 'Oʻchirish', '.offline-acts button'); await pause(800);
    check(/Yuklanmagan/.test(await page.$eval('.offline-maps', e => e.innerText)), '«Oʻchirish» removes the package');
    await ctx.close();
  }

  // ================= Customer tracking (live) on the independent map =================
  {
    const { page, ctx } = await open('app', 390, 844, { storage: { fayz_orders: JSON.stringify([{ id: o2.id, orderNumber: o2.orderNumber, accessToken: o2.accessToken, total: o2.total, status: 'confirmed' }]) } });
    await tab(page, 3); await pause(1500);
    await clickText(page, 'Kuzatish'); await pause(1500);
    const m = await waitMap(page);
    const t = await text(page);
    check(m.p === 'fayz' && /Kuryer yoʻlda/.test(t), 'tracking: live state unchanged, map is the independent one', JSON.stringify(m));
    await shot(page, 'customer-390-light--kuzatuv-fayz');
    await ctx.close();
  }

  // ================= Courier =================
  {
    const { page, ctx } = await open('admin-app', 390, 844, { geo: [41.5530, 60.6310, 15] });
    await page.type('input[type=email]', COURIER.email); await page.type('input[type=password]', COURIER.password); await clickText(page, 'Kirish'); await pause(2500);
    await page.evaluate(n => [...document.querySelectorAll('.delivery-card')].find(c => c.textContent.includes(n))?.click(), o1.orderNumber); await pause(1500);
    const m = await waitMap(page);
    const markers = await page.$$eval('.map-dot', d => d.map(x => x.className));
    check(m.p === 'fayz' && markers.some(c => c.includes('destination')) && markers.some(c => c.includes('store')), 'courier detail: independent map with store and destination markers', JSON.stringify({ m, markers }));
    check(/Qabul qilish/.test(await text(page)) && /Rad etish/.test(await text(page)), 'courier actions unchanged');
    await shot(page, 'courier-390-light--xarita-fayz');
    await page.evaluate(() => document.querySelector('.courier-top .icon-btn')?.click()); await pause(1200);
    await page.evaluate(() => [...document.querySelectorAll('.courier-tabs button')][2].click()); await pause(1200);
    check(/Oflayn xarita/.test(await text(page)) && !!(await page.$('.offline-region')), 'courier profile: offline map panel');
    await ctx.close();
  }

  // ================= Admin: settings map panel, store search, delivery area =================
  {
    const { page, ctx } = await open('admin-app', 1280, 900);
    await page.type('input[type=email]', OWNER.email); await page.type('input[type=password]', OWNER.password); await clickText(page, 'Kirish'); await pause(2500);
    await page.evaluate(() => [...document.querySelectorAll('.side-nav button')].find(b => b.getAttribute('aria-label')?.startsWith('Sozlamalar'))?.click()); await pause(2000);
    const t = await text(page);
    check(/Fayz Map Engine/.test(t) && /Yetkazish hududi: doʻkondan 8 km/.test(t), 'admin Sozlamalar → Xarita: engine and delivery area shown');
    const field = await page.evaluateHandle(() => [...document.querySelectorAll('label.field')].find(f => f.textContent.includes('Yetkazish hududi (km)'))?.querySelector('input'));
    await field.click({ clickCount: 3 }); await page.keyboard.type('12');
    await page.evaluate(() => { const panel = [...document.querySelectorAll('.panel')].find(p => p.textContent.includes('Doʻkon joylashuvi')); [...panel.querySelectorAll('button')].find(b => b.innerText.trim() === 'Saqlash')?.click(); }); await pause(1800);
    check((await call('/storefront')).data.maps.deliveryAreaKm === 12, 'owner saves a 12 km delivery area from the store panel');
    const m = await waitMap(page);
    check(m.p === 'fayz', 'admin store picker uses the independent map', JSON.stringify(m));
    await page.evaluate(() => document.getElementById('set-map')?.scrollIntoView()); await pause(500);
    await shot(page, 'admin-1280-light--sozlamalar-xarita');
    await ctx.close();
  }

  // ================= Flag off: back to the existing map, no /maps requests =================
  {
    await call('/admin/features/map_engine', 'PUT', { enabled: false }, owner);
    const { page, ctx } = await open('app', 390, 844);
    await page.setRequestInterception(true);
    page.on('request', r => { if (/openfreemap|google/.test(r.url())) r.abort(); else r.continue(); });
    const r0 = requests.length;
    await tab(page, 4); await pause(700); await clickText(page, 'Manzillarim', '.info-row, button'); await page.waitForSelector('.address-sheet'); await pause(3000);
    const prov = await page.evaluate(() => document.querySelector('.map-box')?.getAttribute('data-provider') || (document.querySelector('.map-fallback') ? 'fallback' : 'loading'));
    check(prov !== 'fayz' && !requests.slice(r0).some(u => u.includes('/maps/v1/')) && !(await page.$('.map-search')), 'flag off: existing map path, no /maps requests, no search box', prov);
    await ctx.close();
    for (const k of ['map_engine']) await call(`/admin/features/${k}`, 'PUT', { enabled: true }, owner);
    external.splice(0, external.length, ...external.filter(u => !/openfreemap|google/.test(u)));
  }

  check(!external.length, 'independent mode: zero requests outside the test origin (all map files self-hosted)', external.slice(0, 5).join(' | '));
  const tileReqs = requests.filter(u => u.includes('/maps/v1/tiles/')).length, fontReqs = requests.filter(u => u.includes('/maps/v1/fonts/')).length;
  writeFileSync(path.join(OUT, 'requests.json'), JSON.stringify({ total: requests.length, tiles: tileReqs, fonts: fontReqs, sprite: requests.filter(u => u.includes('/maps/v1/sprite/')).length, archiveRanges: requests.filter(u => u.includes('.pmtiles')).length }, null, 1));
  check(!errors.length, 'no JavaScript errors', errors.slice(0, 3).join(' | '));
} catch (e) {
  check(false, 'phase 05 UI run completed', e?.stack || e);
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
