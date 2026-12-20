// V2.0 Phase 04 — Admin / courier / customer interface checks against the 62 mockups' behaviour, on the PWA bundles
// (same bundles as Android/iPhone/desktop) and an ISOLATED local Worker with synthetic data. Production is never
// contacted.   node scripts/build-pwa.mjs && node scripts/ui-qa/phase04-ui.mjs   (PHASE04_FAST=1 skips the 2-minute
// stale-signal wait). Screenshots: artifacts/reports/phase04/after.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PWA = path.join(ROOT, 'build/pwa'), WPORT = 8902, UPORT = 8901, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
if (!existsSync(path.join(PWA, 'admin-app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
const OUT = path.join(ROOT, 'artifacts/reports/phase04/after'); mkdirSync(OUT, { recursive: true });
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') || f.endsWith('.webmanifest') ? 'application/json' : 'text/html';
const ui = createServer(async (req, res) => {
  const p = new URL(req.url, UI).pathname;
  for (const app of ['admin-app', 'app']) if (p.startsWith(`/${app}/`)) { const rel = p.endsWith('/') ? p + 'index.html' : p; try { const data = await readFile(path.resolve(PWA, '.' + rel)); res.writeHead(200, { 'Content-Type': mime(rel) }); return res.end(data); } catch { res.writeHead(404); return res.end(); } }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p04-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { ...(body instanceof Uint8Array ? { 'Content-Type': 'image/png' } : { 'Content-Type': 'application/json' }), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
const text = page => page.evaluate(() => document.body.innerText);
const clickText = (page, label, sel = 'button, a, [role=button], [role=radio], [role=tab]') => page.evaluate((l, s) => { const e = [...document.querySelectorAll(s)].find(x => x.offsetParent !== null && (x.innerText || x.textContent || '').trim().includes(l)); if (!e) return false; e.click(); return true; }, label, sel);
const hscroll = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const shot = async (page, name) => { await pause(350); await page.screenshot({ path: path.join(OUT, `${name}.png`) }); const wide = await hscroll(page); if (wide) check(false, `${name}: no sideways scrolling`); return wide; };
const LAT = 41.2995, LNG = 69.2401;

let browser, exitCode = 0, staleOrder = null;
try {
  // ---------------- seed ----------------
  const OWNER = { email: 'p04-owner@example.invalid', password: 'Phase04Owner-2026-check' }, MANAGER = { email: 'p04-manager@example.invalid', password: 'Phase04Manager-2026-check' }, COURIER = { email: 'p04-courier@example.invalid', password: 'Phase04Courier-2026-check' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const owner = 'Bearer ' + (await call('/admin/login', 'POST', OWNER)).data.token;
  // The courier button checks below exercise in-app directions on this disposable Worker.
  for (const key of ['map_engine', 'navigation']) {
    const result = await call('/admin/features/' + key, 'PUT', { enabled: true }, owner);
    check(result.status === 200, 'local fixture enables ' + key, result.status);
  }
  await call('/admin/users', 'POST', { ...MANAGER, role: 'manager', name: 'Menejer' }, owner);
  const courierId = (await call('/admin/users', 'POST', { ...COURIER, role: 'courier', name: 'Aziz Kuryer', phone: '+998901112233' }, owner)).data.id;
  const cat = (await call('/admin/categories', 'POST', { name: 'Kabellar', slug: 'kabellar' }, owner)).data.id;
  const pid = (await call('/admin/products', 'POST', { name: 'USB-C kabel', slug: 'usb-c', description: 'Sinov', categoryId: cat, price: 59000, stock: 50, active: true, featured: true, images: [] }, owner)).data.id;
  await call('/admin/store', 'PUT', { placeName: 'Fayz Market', address: 'Toshkent, Chilonzor 9-kvartal', lat: 41.2856, lng: 69.2034 }, owner);
  await call('/admin/settings', 'PUT', { contact_phone: '+998901234567' }, owner);
  const order = async (extra = {}) => (await call('/orders', 'POST', { customerName: 'Sinov Mijoz', phone: '+998907778899', address: 'Toshkent, Yunusobod 4-mavze, 17-uy', note: '', items: [{ productId: pid, quantity: 1 }], ...extra })).data.order;
  const withPin = await order({ location: { lat: LAT, lng: LNG } }), noPin = await order(), fresh = await order();
  for (const o of [withPin, noPin]) { await call(`/admin/orders/${o.id}/status`, 'PATCH', { status: 'confirmed' }, owner); await call(`/admin/orders/${o.id}/assign`, 'POST', { courierId }, owner); }
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run'] });
  const errors = [];
  const open = async (app, width, height, { theme, touch = width < 800, geo } = {}) => {
    const ctx = await browser.createBrowserContext();
    if (geo) await ctx.overridePermissions(UI, ['geolocation']);
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(`${app} ${width}: ${e.message}`));
    await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
    if (geo) await page.setGeolocation({ latitude: geo[0], longitude: geo[1], accuracy: 10 });
    if (theme) await page.evaluateOnNewDocument(t => { localStorage.setItem('fayz_admin_theme', t); localStorage.setItem('fayz_theme_chosen', '1'); localStorage.setItem('fayz_theme', t === 'dark' ? 'black' : 'yellow'); }, theme);
    await page.goto(`${UI}/${app}/`, { waitUntil: 'networkidle0' });
    return { page, ctx };
  };
  const adminLogin = async (page, who) => { await page.type('input[type=email]', who.email); await page.type('input[type=password]', who.password); await clickText(page, 'Kirish'); await pause(2500); };

  // ---------------- Admin owner, phone 390 ----------------
  for (const [w, h, theme] of [[390, 844, 'light'], [360, 740, 'light'], [390, 844, 'dark']]) {
    const tag = `admin-owner-${w}-${theme}`;
    const { page, ctx } = await open('admin-app', w, h, { theme });
    await shot(page, `${tag}--01-login`);
    await adminLogin(page, OWNER);
    const tabs = await page.$$eval('.adm-tabs button', b => b.map(x => ({ t: x.innerText.trim().split('\n').pop(), h: Math.round(x.getBoundingClientRect().height) })));
    check(JSON.stringify(tabs.map(x => x.t)) === JSON.stringify(['Panel', 'Buyurtmalar', 'Kuryer', 'Xodimlar']) && tabs.every(x => x.h >= 48), `${tag}: bottom bar Panel/Buyurtmalar/Kuryer/Xodimlar, ≥ 48 px`, JSON.stringify(tabs));
    const panel = await text(page);
    check(['Yangi buyurtmalar', 'Mijoz kirishlari', 'Sahifa koʻrishlar', 'Tugma bosishlar', 'Soʻnggi buyurtmalar'].every(s => panel.includes(s)), `${tag}: Panel stat cards + recent orders`);
    check(/Maʼlumot yoʻq|\d/.test(panel), `${tag}: analytics shows a real value or «Maʼlumot yoʻq»`);
    await shot(page, `${tag}--02-panel`);
    await page.evaluate(() => document.querySelector('.menu-btn').click()); await pause(500);
    const menu = await page.$$eval('.sidebar.open .side-nav button', b => b.map(x => x.querySelector('.nav-text span')?.textContent));
    check(menu.includes('Statistika') && menu.includes('Integratsiyalar') && menu.includes('Mahsulotlar') && await page.$eval('.side-title-phone', e => getComputedStyle(e).display !== 'none'), `${tag}: «Barcha boʻlimlar» sheet lists all owner sections`, menu.join(','));
    await shot(page, `${tag}--24-barcha-bolimlar`);
    await page.evaluate(() => document.querySelector('.side-close').click()); await pause(400);
    await page.evaluate(() => [...document.querySelectorAll('.adm-tabs button')][1].click()); await pause(1500);
    await shot(page, `${tag}--03-buyurtmalar`);
    if (w === 390 && theme === 'light') {
      const before = (await call(`/admin/orders/${fresh.id}`, 'GET', undefined, owner)).data.order.status;
      await page.evaluate(() => [...document.querySelectorAll('.m-card .card-acts .btn-primary')][0]?.click()); await pause(1500);
      const after = (await call(`/admin/orders/${fresh.id}`, 'GET', undefined, owner)).data.order.status;
      check(before === 'new' && after === 'confirmed', 'order card «Qabul qilish» confirms a new order with the existing rule', `${before} → ${after}`);
      await page.evaluate(() => document.querySelector('.bell-btn').click()); await pause(600);
      check((await text(page)).includes('Bildirishnomalar') && !!(await page.$('.modal')), 'bell opens «Bildirishnomalar» (notices + device permission)');
      await shot(page, `${tag}--19-bildirishnomalar`);
      await page.keyboard.press('Escape'); await pause(300);
      // Long press = hint, no action (mockup admin 22).
      const bell = await page.$('.bell-btn'); const box = await bell.boundingBox();
      await page.touchscreen.touchStart(box.x + box.width / 2, box.y + box.height / 2); await pause(800);
      const hintShown = await page.evaluate(() => !!document.querySelector('.hint-bubble.show'));
      await page.touchscreen.touchEnd(); await pause(400);
      check(hintShown && !(await page.$('.modal')), 'long-press on an icon shows its hint and does not open it');
      await shot(page, `${tag}--22-ikonka-izohi`);
      await page.evaluate(() => document.querySelector('.hint-bubble.show') && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))); await pause(2100);
      await page.evaluate(() => [...document.querySelectorAll('.adm-tabs button')][2].click()); await pause(1500);
      check((await text(page)).includes('Aziz Kuryer'), 'Kuryer tab lists couriers from /admin/couriers');
      await shot(page, `${tag}--13-kuryer`);
      await page.evaluate(() => [...document.querySelectorAll('.adm-tabs button')][3].click()); await pause(1500);
      check(/Menejer|p04-manager/.test(await text(page)), 'Xodimlar tab shows the existing staff panel');
      await shot(page, `${tag}--15-xodimlar`);
      await page.evaluate(() => document.querySelector('.menu-btn').click()); await pause(400); await clickText(page, 'Sozlamalar', '.side-nav button'); await pause(1800);
      check((await page.$$('.settings-index .nav-row-card')).length >= 6, 'Sozlamalar index rows (brand, store, payment, staff, notifications, security…)');
      await shot(page, `${tag}--11-sozlamalar`);
    }
    await ctx.close();
  }
  // ---------------- Admin manager (no Xodimlar, no Integratsiyalar) ----------------
  { const { page, ctx } = await open('admin-app', 390, 844); await adminLogin(page, MANAGER);
    const tabs = await page.$$eval('.adm-tabs button', b => b.map(x => x.innerText.trim().split('\n').pop()));
    await page.evaluate(() => document.querySelector('.menu-btn').click()); await pause(400);
    const menu = await page.$$eval('.side-nav button', b => b.map(x => x.querySelector('.nav-text span')?.textContent));
    check(!tabs.includes('Xodimlar') && tabs.includes('Kuryer') && !menu.includes('Integratsiyalar'), 'manager: no Xodimlar tab, no Integratsiyalar', `${tabs} | ${menu}`);
    await page.evaluate(() => document.querySelector('.side-close').click()); await pause(300);
    check(/Ruxsat yoʻq/.test(await text(page)), 'manager without analytics access: stat cards say «Ruxsat yoʻq» (no invented numbers)');
    await shot(page, 'admin-manager-390--02-panel'); await ctx.close(); }
  // ---------------- Desktop rail + 2 s hover hint ----------------
  { const { page, ctx } = await open('admin-app', 1280, 800, { touch: false }); await adminLogin(page, OWNER);
    const railW = await page.$eval('.sidebar', e => Math.round(e.getBoundingClientRect().width));
    check(railW <= 120 && !(await page.$eval('.adm-tabs', e => getComputedStyle(e).display !== 'none')), 'desktop: icon rail (≤ 120 px), no phone bottom bar', railW);
    const btns = await page.$$('.side-nav button'); let ordersBtn; for (const x of btns) if (/^Buyurtmalar/.test(await x.evaluate(e => e.getAttribute('aria-label') || ''))) ordersBtn = x;
    const b = await ordersBtn.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await pause(1000);
    const early = await page.evaluate(() => !!document.querySelector('.hint-bubble.show'));
    await pause(1400);
    const late = await page.evaluate(() => document.querySelector('.hint-bubble.show')?.innerText || '');
    check(!early && /Buyurtmalar/.test(late), 'desktop hint appears after 2 s hover, not after 1 s', `${early} ${late}`);
    await shot(page, 'admin-desktop-1280--23-ikonka-izohi');
    await page.mouse.move(700, 600); await pause(300);
    check(!(await page.evaluate(() => !!document.querySelector('.hint-bubble.show'))), 'hint hides when the pointer leaves');
    await ordersBtn.click(); await pause(1500);
    check((await text(page)).includes('Holat, kuryer va toʻlovlar'), 'a normal click on a rail icon opens its section');
    await ctx.close(); }

  // ---------------- Courier flow (mockups delivery 02–06, 08) ----------------
  { const { page, ctx } = await open('admin-app', 390, 844, { geo: [41.29, 69.25] }); await adminLogin(page, COURIER);
    check(!(await page.$('.menu-btn')) && !(await page.$('.side-nav')), 'courier: no owner menu');
    const ctabs = await page.$$eval('.courier-tabs button', b => b.map(x => x.innerText.trim().replace(/\s*\(\d+\)/, '')));
    check(JSON.stringify(ctabs) === JSON.stringify(['Faol', 'Tarix', 'Profil']), 'courier bottom bar Faol / Tarix / Profil', ctabs.join(','));
    await page.evaluate(() => document.querySelector('.bell-btn').click()); await pause(500);
    check(/Bildirishnomalar/.test(await text(page)), 'courier bell: notifications + device permission');
    await shot(page, 'courier-390--08-bildirishnoma'); await page.keyboard.press('Escape'); await pause(300);
    const openDelivery = async num => { await page.evaluate(n => [...document.querySelectorAll('.delivery-card')].find(c => c.textContent.includes(n))?.click(), num); await pause(1800); };
    const acts = () => page.$$eval('.courier-actions button', b => b.map(x => ({ t: x.innerText.trim(), primary: x.classList.contains('btn-primary') })));
    await openDelivery(withPin.orderNumber);
    let a = await acts();
    check(a.some(x => x.t === 'Rad etish' && !x.primary) && a.some(x => x.t === 'Qabul qilish' && x.primary) && /Yangi yetkazma/.test(await text(page)), '02 assigned: secondary «Rad etish», primary «Qabul qilish»', JSON.stringify(a));
    await shot(page, 'courier-390--02-qabul-qilish');
    const ct0 = 'Bearer ' + (await call('/admin/login', 'POST', COURIER)).data.token;
    const vBefore = (await call('/courier/deliveries', 'GET', undefined, ct0)).data.deliveries.find(d => d.orderNumber === withPin.orderNumber).version;
    await page.evaluate(() => { const b = [...document.querySelectorAll('.courier-actions button')].find(x => x.innerText.includes('Qabul qilish')); b.click(); b.click(); }); await pause(2500);
    const dAfter = (await call('/courier/deliveries', 'GET', undefined, ct0)).data.deliveries.find(d => d.orderNumber === withPin.orderNumber);
    a = await acts();
    check(a.some(x => /Mahsulotni oldim/.test(x.t) && !x.primary) && a.some(x => /Doʻkonga navigatsiya/.test(x.t) && x.primary), '03 accepted: «Mahsulotni oldim» + primary «Doʻkonga navigatsiya»', JSON.stringify(a));
    check(dAfter?.status === 'accepted' && dAfter.version === vBefore + 1, 'double tap on «Qabul qilish» = one transition (status accepted, version +1 only)', JSON.stringify(dAfter));
    await shot(page, 'courier-390--03-dokonga-navigatsiya');
    await clickText(page, 'Mahsulotni oldim', '.courier-actions button'); await pause(2200);
    a = await acts();
    check(a.some(x => /Yoʻlga chiqdim/.test(x.t)) && a.some(x => /Mijozga navigatsiya/.test(x.t) && x.primary), 'picked up: separate «Yoʻlga chiqdim» + «Mijozga navigatsiya» (navigation does not change state)', JSON.stringify(a));
    await clickText(page, 'Yoʻlga chiqdim', '.courier-actions button'); await pause(2200);
    a = await acts();
    check(a.some(x => /Manzilga yetib keldim/.test(x.t) && !x.primary) && a.some(x => /Mijozga navigatsiya/.test(x.t) && x.primary), '04 on the way: «Manzilga yetib keldim» + primary «Mijozga navigatsiya»', JSON.stringify(a));
    await shot(page, 'courier-390--04-mijozga-navigatsiya');
    // Customer tracking while the courier shares a real (emulated) position: live state.
    const cust = await open('app', 390, 844);
    await cust.page.evaluate(o => { localStorage.setItem('fayz_orders', JSON.stringify([{ id: o.id, orderNumber: o.orderNumber, accessToken: o.accessToken, total: o.total, status: 'confirmed' }])); }, withPin);
    await cust.page.reload({ waitUntil: 'networkidle0' });
    await cust.page.evaluate(() => [...document.querySelectorAll('.tabbar button')][3].click()); await pause(2000);
    await clickText(cust.page, 'Kuzatish'); await pause(2500);
    const trackLive = await text(cust.page);
    check(/Kuryerni kuzatish/.test(trackLive) && /Kuryer yoʻlda/.test(trackLive) && /Oxirgi yangilanish/.test(trackLive), 'delivery 01 live: «Kuryer yoʻlda» + last update time');
    await shot(cust.page, 'customer-390--yetkazish-01-kuzatuv-jonli');
    await clickText(page, 'Manzilga yetib keldim', '.courier-actions button'); await pause(2200);
    a = await acts();
    check(a.some(x => /Mijozga topshirdim/.test(x.t) && x.primary), '05 arrived: primary «Mijozga topshirdim»', JSON.stringify(a));
    await shot(page, 'courier-390--05-topshirish');
    await clickText(page, 'Mijozga topshirdim', '.courier-actions button'); await pause(2200);
    check(/Topshirildi/.test(await text(page)) && /kutilmoqda/.test(await text(page)), 'after hand-over: «mijoz tasdigʻi kutilmoqda», not «yakunlandi»');
    await cust.page.evaluate(() => document.querySelector('.sheet .icon-btn')?.click()); await pause(500);
    await cust.page.evaluate(() => [...document.querySelectorAll('.tabbar button')][3].click()); await pause(3500);
    await clickText(cust.page, 'Kuzatish'); await pause(2000);
    check(/Qabul qilishni tasdiqlash/.test(await text(cust.page)), 'tracking after hand-over: tracking stops, existing confirmation button shown');
    await shot(cust.page, 'customer-390--yetkazish-01-topshirildi');
    await cust.ctx.close();
    // No pin (mockup delivery 06)
    await page.evaluate(() => document.querySelector('.courier-top .icon-btn').click()); await pause(1500);
    await openDelivery(noPin.orderNumber);
    for (const step of ['Qabul qilish', 'Mahsulotni oldim', 'Yoʻlga chiqdim']) { await clickText(page, step, '.courier-actions button'); await pause(2000); }
    a = await acts(); const np = await text(page);
    check(/Matnli manzil/.test(np) && /Xaritada manzil belgilanmagan/.test(np) && a.some(x => /Mijozga qoʻngʻiroq qilish/.test(x.t) && x.primary) && !a.some(x => /Mijozga navigatsiya/.test(x.t)), '06 no pin: text address, call button, no fake route', JSON.stringify(a));
    await shot(page, 'courier-390--06-manzil-belgisi-yoq');
    await ctx.close(); }
  // Customer: waiting for signal (order with a courier but no location yet) and stale signal.
  { const o3 = await order({ location: { lat: LAT, lng: LNG } });
    await call(`/admin/orders/${o3.id}/status`, 'PATCH', { status: 'confirmed' }, owner); await call(`/admin/orders/${o3.id}/assign`, 'POST', { courierId }, owner);
    const cp = await open('app', 390, 844);
    await cp.page.evaluate(o => localStorage.setItem('fayz_orders', JSON.stringify([{ id: o.id, orderNumber: o.orderNumber, accessToken: o.accessToken, total: o.total, status: 'confirmed' }])), o3);
    await cp.page.reload({ waitUntil: 'networkidle0' }); await cp.page.evaluate(() => [...document.querySelectorAll('.tabbar button')][3].click()); await pause(2000);
    await clickText(cp.page, 'Kuzatish'); await pause(2000);
    check(/Joylashuv kutilmoqda/.test(await text(cp.page)) && /Buyurtma tafsiloti/.test(await text(cp.page)), 'delivery 01 waiting: «Joylashuv kutilmoqda» + «Buyurtma tafsiloti»');
    await shot(cp.page, 'customer-390--yetkazish-01-signal-kutilmoqda');
    if (!process.env.PHASE04_FAST) staleOrder = o3;

    await cp.ctx.close(); }

  // ---------------- Customer screens (uz/ru, light/dark, 390/360) ----------------
  for (const [w, h, theme, lang] of [[390, 844, 'light', 'uz'], [360, 740, 'light', 'uz'], [390, 844, 'dark', 'uz'], [390, 844, 'light', 'ru']]) {
    const tag = `customer-${w}-${theme}-${lang}`;
    const { page, ctx } = await open('app', w, h, { theme: theme === 'dark' ? 'dark' : 'light' });
    await page.evaluate(l => localStorage.setItem('fayz_lang', l), lang); await page.reload({ waitUntil: 'networkidle0' });
    check(!!(await page.$('.app-header.glass .header-search')), `${tag}: glass header with search`);
    await shot(page, `${tag}--01-bosh`);
    await page.evaluate(() => [...document.querySelectorAll('.tabbar button')][1].click()); await pause(900); await shot(page, `${tag}--02-katalog`);
    await page.evaluate(() => document.querySelector('.pcard-add')?.click()); await pause(400);
    await page.evaluate(() => [...document.querySelectorAll('.tabbar button')][2].click()); await pause(700); await shot(page, `${tag}--08-savat`);
    await page.evaluate(() => document.querySelector('.action-bar .btn-primary')?.click()); await pause(800); await shot(page, `${tag}--09-rasmiylashtirish`);
    await page.keyboard.press('Escape'); await pause(300);
    await page.evaluate(() => [...document.querySelectorAll('.tabbar button')][4].click()); await pause(700);
    const rows = await page.$$eval('.row-cards .info-row', r => r.length);
    check(rows >= 5, `${tag}: Profil list rows`, rows); await shot(page, `${tag}--17-profil`);
    if (lang === 'uz' && theme === 'light' && w === 390) {
      await clickText(page, 'Til va koʻrinish', '.info-row'); await pause(500);
      check(!!(await page.$('.sheet .lang-pick')) && !!(await page.$('.sheet .themes')), 'Profil → «Til va koʻrinish» sheet (language + themes)'); await shot(page, `${tag}--19-til-korinish`); await page.keyboard.press('Escape'); await pause(300);
      await clickText(page, 'Bildirishnomalar', '.info-row'); await pause(500);
      check(/Hali bildirishnoma yoʻq/.test(await text(page)), 'delivery 11 empty notification history'); await shot(page, `${tag}--21-bildirishnomalar`); await page.keyboard.press('Escape'); await pause(300);
      await clickText(page, 'Maxfiylik', '.info-row'); await pause(500);
      check(/Maxfiylik siyosati/.test(await text(page)) && /Anonim statistika/.test(await text(page)), 'Profil → «Maxfiylik» (policy, analytics switch)'); await shot(page, `${tag}--24-maxfiylik`); await page.keyboard.press('Escape'); await pause(300);
    }
    await ctx.close();
  }
  // Stale signal (mockup delivery 01 «eski signal»): the courier sends one real position and goes silent; after the
  // API freshness limit (120 s) the customer sees the last known place. A fresh browser is used after the wait.
  if (staleOrder) {
    const o3 = staleOrder;
    const ct = 'Bearer ' + (await call('/admin/login', 'POST', COURIER)).data.token;
    // The API shares the courier position with the customer only after pickup (TRACKABLE), so walk the real flow.
    const find = async () => (await call('/courier/deliveries', 'GET', undefined, ct)).data.deliveries.find(d => d.orderNumber === o3.orderNumber);
    for (const action of ['accept', 'pickup', 'depart']) { const d = await find(); await call(`/courier/deliveries/${d.id}/${action}`, 'POST', { version: d.version }, ct); }
    const del = await find();
    await call(`/courier/deliveries/${del.id}/location`, 'POST', { lat: 41.3, lng: 69.26, accuracy: 15 }, ct);
    await browser.close(); console.log('… waiting 125 s for the courier signal to become stale');
    await pause(125_000);
    browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run'] });
    const cp = await open('app', 390, 844);
    await cp.page.evaluate(o => localStorage.setItem('fayz_orders', JSON.stringify([{ id: o.id, orderNumber: o.orderNumber, accessToken: o.accessToken, total: o.total, status: 'confirmed' }])), o3);
    await cp.page.reload({ waitUntil: 'networkidle0' }); await cp.page.evaluate(() => [...document.querySelectorAll('.tabbar button')][3].click()); await pause(2500);
    await clickText(cp.page, 'Kuzatish'); await pause(2500);
    check(/Signal vaqtincha yoʻq/.test(await text(cp.page)) && /Oxirgi maʼlum joy/.test(await text(cp.page)), 'delivery 01 stale: «Signal vaqtincha yoʻq» + last known place and time');
    await shot(cp.page, 'customer-390--yetkazish-01-eski-signal');
  } else check(true, 'stale-signal wait skipped (PHASE04_FAST) — NOT RUN');
  check(!errors.length, 'no JavaScript errors', errors.slice(0, 3).join(' | '));
} catch (e) { check(false, 'phase 04 UI run completed', e?.stack || e); }
finally {
  await browser?.close().catch(() => undefined);
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  ui.close(); rmSync(dir, { recursive: true, force: true });
}
const failed = results.filter(r => r.startsWith('FAIL')).length;
writeFileSync(path.join(OUT, 'results.txt'), results.join('\n') + `\nPASS ${results.length - failed} · FAIL ${failed}\n`);
console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`);
if (failed) exitCode = 1;
process.exit(exitCode);
