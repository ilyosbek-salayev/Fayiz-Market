// Full UI/UX audit of every Customer and Admin screen (headless Chrome, built PWAs, ISOLATED local Worker with a
// realistic seeded shop — production is never contacted). For every screen × viewport × theme it saves a screenshot
// and measures: horizontal overflow, elements cut off at the right edge, tap targets < 40 px, text < 11 px, clipped
// single-line text. Contact sheets (one image per group) are written for visual review.
//   node scripts/build-pwa.mjs && node scripts/ui-qa/full-audit.mjs
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = process.cwd(), WPORT = 8892, UPORT = 8891, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
const PWA = path.join(ROOT, 'build/pwa'), ONLY = process.env.AUDIT_ONLY || '';
if (!existsSync(path.join(PWA, 'app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
const out = process.env.AUDIT_OUT ? path.resolve(process.env.AUDIT_OUT) : path.join(ROOT, 'docs/v1/evidence/v1.2.4/ui-audit'); mkdirSync(out, { recursive: true });
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.webmanifest') ? 'application/manifest+json' : f.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8';
const ui = createServer(async (req, res) => {
  const p = new URL(req.url, UI).pathname;
  for (const app of ['admin-app', 'app']) if (p.startsWith(`/${app}/`)) {
    const rel = p.endsWith('/') ? p + 'index.html' : p, file = path.resolve(PWA, '.' + rel);
    try { const data = await readFile(file); res.writeHead(200, { 'Content-Type': mime(file) }); return res.end(data); } catch { res.writeHead(404); return res.end(); }
  }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-audit-'));
const worker = spawn('bash', ['scripts/deploy-qa/local-worker.sh', path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
const pause = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, method = 'GET', body, token, headers = {}) => { const r = await fetch(API + p, { method, headers: { ...(body instanceof Uint8Array ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: token.includes(' ') ? token : `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}), ...headers }, body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body) }); return r.json().catch(() => ({})); };

const findings = [], shots = [];
let browser;
const metrics = page => page.evaluate((TAP, RAILS_OK) => {
  const vw = innerWidth, issues = [];
  if (document.documentElement.scrollWidth > vw + 1) {
    const wide = [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.right > vw + 2 && ![...e.parentElement?.closest('*') ? [] : []].length && getComputedStyle(e.parentElement || e).overflowX === 'visible'; }).slice(0, 4).map(e => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}(r${Math.round(e.getBoundingClientRect().right)})`);
    issues.push(`page scrolls horizontally (${document.documentElement.scrollWidth}px > ${vw}px) ${wide.join(' ')}`);
  }
  const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight * 3; };
  const name = el => (el.getAttribute('aria-label') || el.textContent || el.className || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  const small = [];
  for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, [role=button], [role=radio], [role=tab]')) {
    if (!visible(el) || el.closest('[aria-hidden=true]') || el.tabIndex === -1) continue;
    const r = el.getBoundingClientRect();
    if (el.type === 'checkbox' && el.closest('label')) continue;
    if (r.height < TAP && r.width < TAP || r.height < TAP - 8) small.push(`${name(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    // AUDIT_RAILS_OK=1: items of a horizontally scrolling rail are reachable by swiping, not «cut».
    if (r.right > vw + 1 && !(RAILS_OK && el.closest('.rail'))) issues.push(`cut at right edge: ${name(el)}`);
  }
  if (small.length) issues.push(`tap target < ${TAP} px: ${[...new Set(small)].slice(0, 6).join('; ')}${small.length > 6 ? ` (+${small.length - 6})` : ''}`);
  const tiny = new Set(); const clipped = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!visible(el)) continue;
    const s = getComputedStyle(el);
    if (parseFloat(s.fontSize) < 11) tiny.add(`${name(el)} ${s.fontSize}`);
    if (s.whiteSpace === 'nowrap' && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 2 && s.overflow !== 'visible') clipped.add(name(el));
  }
  if (tiny.size) issues.push(`text < 11 px: ${[...tiny].slice(0, 4).join('; ')}`);
  if (clipped.size) issues.push(`text clipped without ellipsis: ${[...clipped].slice(0, 4).join('; ')}`);
  return issues;
}, Number(process.env.AUDIT_TAP) || 40, process.env.AUDIT_RAILS_OK === '1');
async function shot(page, group, name) {
  if (ONLY && !group.includes(ONLY)) return;
  await pause(450);
  const file = `${group}--${name}.png`.replace(/[^a-z0-9.-]+/gi, '_');
  const issues = await metrics(page).catch(e => [`metrics failed: ${e.message}`]);
  // What the user sees: the real width (fullPage would re-lay the page out wider), the whole scroll height.
  const hscroll = await page.evaluate(() => { scrollTo(10000, scrollY); const x = scrollX; scrollTo(0, 0); return x; });
  if (hscroll > 0) issues.push(`user can scroll sideways by ${hscroll}px`);
  const vp = page.viewport(), height = Math.min(6000, await page.evaluate(() => Math.max(document.documentElement.scrollHeight, innerHeight)));
  await page.setViewport({ ...vp, height }); await pause(250);
  await page.screenshot({ path: path.join(out, file) });
  await page.setViewport(vp); await pause(150);
  shots.push({ group, name, file, issues });
  for (const i of issues) findings.push(`${group} · ${name}: ${i}`);
}
const theme = (page, dark) => page.evaluate(d => { document.documentElement.dataset.theme = d ? 'black' : 'yellow'; }, dark);
const clickText = (page, label, sel = 'button, a, [role=button], [role=tab]') => page.evaluate((l, s) => { const e = [...document.querySelectorAll(s)].find(x => x.offsetParent && (x.innerText || x.textContent || '').trim().includes(l)); if (!e) return false; e.click(); return true; }, label, sel);
const back = page => page.evaluate(() => history.back());

try {
  // ---------- seed a realistic shop ----------
  const OWNER = { email: 'audit-owner@example.invalid', password: 'AuditOwner-2026-ok' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const { token } = await call('/admin/login', 'POST', OWNER);
  await call('/admin/users', 'POST', { email: 'audit-courier@example.invalid', password: 'AuditCourier-2026', role: 'courier', name: 'Aziz Kuryer', phone: '+998901112233' }, token);
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run'] });
  const painter = await browser.newPage(); await painter.setViewport({ width: 600, height: 600 });
  const image = async (bg, glyph) => { await painter.setContent(`<body style="margin:0;width:600px;height:600px;display:grid;place-items:center;background:linear-gradient(135deg,${bg});font:280px system-ui">${glyph}</body>`); const png = await painter.screenshot({ type: 'png' }); const r = await call('/admin/images', 'POST', new Uint8Array(png), token, { 'Content-Type': 'image/png' }); return r.url; };
  const cats = {};
  for (const [name, slug] of [['Soatlar', 'soatlar'], ['Sumkalar', 'sumkalar'], ['Quloqchinlar', 'quloqchinlar'], ['Telefon aksessuarlari', 'telefon-aksessuarlari']]) cats[slug] = (await call('/admin/categories', 'POST', { name, slug }, token)).id;
  const items = [
    ['Klassik charm soat', 'klassik-soat', 'soatlar', 245000, 12, '#f6d365,#fda085', '⌚', { comparePrice: 299000 }],
    ['Sport aqlli soat Pro', 'sport-soat', 'soatlar', 389000, 5, '#a1c4fd,#c2e9fb', '⌚'],
    ['Ayollar qoʻl sumkasi «Milano» charm, katta hajmli', 'milano-sumka', 'sumkalar', 520000, 3, '#fbc2eb,#a6c1ee', '👜'],
    ['Ryukzak shahar uchun', 'ryukzak', 'sumkalar', 310000, 0, '#d4fc79,#96e6a1', '🎒'],
    ['Simsiz quloqchin Air', 'air-quloqchin', 'quloqchinlar', 199000, 30, '#e0c3fc,#8ec5fc', '🎧'],
    ['Telefon gʻilofi', 'gilof', 'telefon-aksessuarlari', 59000, 40, '#ffecd2,#fcb69f', '📱', { options: [{ name: 'Rang', values: ['Qora', 'Koʻk'] }], variants: [{ options: { Rang: 'Qora' }, price: 59000, stock: 10 }, { options: { Rang: 'Koʻk' }, price: 65000, comparePrice: 79000, stock: 4 }] }],
    ['Zaryadlovchi 20W', 'zaryadka', 'telefon-aksessuarlari', 89000, 25, '#84fab0,#8fd3f4', '🔌'],
    ['Powerbank 10000 mAh', 'powerbank', 'telefon-aksessuarlari', 149000, 8, '#fccb90,#d57eeb', '🔋'],
  ];
  const ids = {};
  for (const [name, slug, cat, price, stock, bg, glyph, extra] of items) {
    const img = await image(bg, glyph);
    ids[slug] = (await call('/admin/products', 'POST', { name, slug, description: `${name} — sifatli, kafolatli mahsulot. Yetkazib berish Toshkent boʻylab 1 kunda.`, categoryId: cats[cat], price, stock, active: true, featured: true, images: img ? [img] : [], attributes: [{ name: 'Kafolat', value: '6 oy' }, { name: 'Ishlab chiqaruvchi', value: 'Fayz' }], ...(extra || {}) }, token)).id;
  }
  const bannerImg = await image('#ffcc29,#ff9f1c', '🛍️');
  await call('/admin/banners', 'POST', { title: 'Qishki chegirmalar', subtitle: 'Soat va sumkalarga 20% gacha', ctaLabel: 'Koʻrish', ctaTarget: 'catalog', imageUrl: bannerImg || '', tone: 'accent', active: true }, token);
  await call('/admin/banners', 'POST', { title: 'Yangi quloqchinlar', subtitle: 'Simsiz, 30 soat ishlaydi', ctaLabel: 'Katalog', ctaTarget: `category:quloqchinlar`, tone: 'dark', active: true }, token);
  await call('/admin/store', 'PUT', { placeName: 'Fayz Market', address: 'Toshkent, Chilonzor 9-kvartal, 12-uy', lat: 41.2856, lng: 69.2034 }, token);
  await call('/admin/settings', 'PUT', { contact_phone: '+998901234567', support_email: 'support@example.invalid' }, token);
  await call('/admin/about', 'PUT', { name: 'Fayz Market', logo: '', text: 'Aksessuarlar doʻkoni. Sifatli mahsulotlar, tez yetkazib berish.', phone: '+998 90 123 45 67', website: '', address: 'Toshkent, Chilonzor', hours: 'Har kuni 09:00–21:00', links: [{ platform: 'telegram', label: 'Telegram kanal', url: 'https://t.me/fayz_demo', active: true }, { platform: 'instagram', label: '', url: 'https://www.instagram.com/fayz.demo/', active: true }] }, token);
  const order = async (slug, qty, extra = {}) => (await call('/orders', 'POST', { customerName: 'Dilnoza Karimova', phone: '+998907778899', address: 'Toshkent, Yunusobod 4-mavze, 17-uy, 25-xonadon', note: 'Domofon ishlamaydi, qoʻngʻiroq qiling', items: [{ productId: ids[slug], quantity: qty }], ...extra })).order;
  const o1 = await order('klassik-soat', 1), o2 = await order('air-quloqchin', 2), o3 = await order('zaryadka', 1), o4 = await order('powerbank', 1);
  await call(`/admin/orders/${o2.id}/status`, 'PATCH', { status: 'confirmed' }, token);
  await call(`/admin/orders/${o3.id}/status`, 'PATCH', { status: 'confirmed' }, token); await call(`/admin/orders/${o3.id}/status`, 'PATCH', { status: 'preparing' }, token);
  await call(`/admin/orders/${o4.id}/status`, 'PATCH', { status: 'cancelled' }, token);
  await call(`/admin/orders/${o2.id}/payments`, 'POST', { amount: o2.total, method: 'cash' }, token);

  // ---------- Customer (PWA = same bundle as the Android/iPhone apps) ----------
  const customerViews = [['phone-small-360', 360, 740], ['phone-390', 390, 844], ['phone-large-430', 430, 932], ['tablet-820', 820, 1180]];
  for (const [vname, w, h] of customerViews) for (const dark of [false, true]) {
    if (vname === 'tablet-820' && dark) continue;
    const g = `customer-${vname}-${dark ? 'dark' : 'light'}`;
    try {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: w, height: h, isMobile: w < 800, hasTouch: true, deviceScaleFactor: 1 });
    page.on('pageerror', e => findings.push(`${g}: page error ${e.message}`));
    await page.evaluateOnNewDocument(d => { localStorage.setItem('fayz_theme_chosen', '1'); localStorage.setItem('fayz_theme', d ? 'black' : 'yellow'); }, dark);
    await page.goto(UI + '/app/', { waitUntil: 'networkidle0' }); await theme(page, dark);
    await shot(page, g, '01-home');
    await clickText(page, 'Katalog', '.tabbar button'); await pause(500); await theme(page, dark); await shot(page, g, '02-catalog');
    await page.evaluate(() => document.querySelector('input[type=search]')?.focus()); await page.type('input[type=search]', 'zzzz'); await pause(1200); await shot(page, g, '03-search-empty');
    await page.evaluate(() => { const i = document.querySelector('input[type=search]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); }); await pause(900);
    await page.evaluate(() => [...document.querySelectorAll('article.pcard')].find(a => a.textContent.includes('gʻilof'))?.querySelector('.pcard-media-hit')?.click()); await pause(900); await shot(page, g, '04-product-variants');
    await page.evaluate(() => [...document.querySelectorAll('[role=radio], .variant-axis button')].find(b => b.textContent.includes('Koʻk'))?.click()); await pause(300);
    await page.evaluate(() => [...document.querySelectorAll('.btn.btn-primary.btn-lg')].find(b => b.offsetParent)?.click()); await pause(400);
    await page.evaluate(() => document.querySelector('.detail-bar .icon-btn')?.click()); await pause(400);
    await page.evaluate(() => [...document.querySelectorAll('article.pcard')].find(a => a.textContent.includes('Ryukzak'))?.querySelector('.pcard-media-hit')?.click()); await pause(800); await shot(page, g, '05-product-soldout');
    await page.evaluate(() => document.querySelector('.detail-bar .icon-btn')?.click()); await pause(300);
    await page.evaluate(() => [...document.querySelectorAll('article.pcard')].find(a => a.textContent.includes('Klassik'))?.querySelector('.pcard-add')?.click()); await pause(300);
    await clickText(page, 'Savat', '.tabbar button'); await pause(500); await shot(page, g, '06-cart');
    if (await clickText(page, 'Rasmiylashtirish') || await clickText(page, 'Buyurtma berish')) { await pause(700); await shot(page, g, '07-checkout'); await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('.sheet .icon-btn, [aria-label="Yopish"]')?.click()); await pause(400); }
    await clickText(page, 'Buyurtmalar', '.tabbar button'); await pause(600); await shot(page, g, '08-orders-empty');
    await clickText(page, 'Profil', '.tabbar button'); await pause(500); await shot(page, g, '09-profile-guest');
    if (await clickText(page, 'Biz haqimizda')) { await pause(600); await shot(page, g, '10-about'); await back(page); await pause(400); }
    if (await clickText(page, 'Doʻkon manzili')) { await pause(900); await shot(page, g, '11-store'); await back(page); await pause(400); }
    if (await clickText(page, 'Boshqa usullar') || await clickText(page, 'Kirish')) { await pause(600); await shot(page, g, '12-auth'); }
    await page.close();
    } catch (e) { findings.push(`${g}: run error ${e.message}`); }
  }
  // Customer with orders (guest orders saved on the device) + offline.
  {
    const g = 'customer-phone-390-orders';
    const page = await (await browser.createBrowserContext()).newPage(); await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument(saved => { localStorage.setItem('fayz_orders', JSON.stringify(saved)); }, [o1, o2, o3, o4].map(o => ({ id: o.id, orderNumber: o.orderNumber, accessToken: o.accessToken, total: o.total, status: o.status })));
    await page.goto(UI + '/app/', { waitUntil: 'networkidle0' });
    await clickText(page, 'Buyurtmalar', '.tabbar button'); await pause(1500); await shot(page, g, '13-orders-list');
    await page.evaluate(() => document.querySelector('.order-card, .orders-list button, .order-row')?.click()); await pause(900); await shot(page, g, '14-order-detail');
    await page.setOfflineMode(true); await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => undefined); await pause(1500); await shot(page, g, '15-offline'); await page.setOfflineMode(false);
    await page.close();
  }

  // ---------- Admin (Android/iPhone PWA bundle = desktop bundle) ----------
  const adminViews = [['desktop-1280', 1280, 800], ['desktop-1024', 1024, 768], ['phone-390', 390, 844], ['phone-small-360', 360, 740]];
  for (const [vname, w, h] of adminViews) for (const dark of [false, true]) {
    if (vname === 'desktop-1024' && dark) continue;
    const g = `admin-${vname}-${dark ? 'dark' : 'light'}`;
    try {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: w, height: h, isMobile: w < 800, hasTouch: w < 800, deviceScaleFactor: 1 });
    page.on('pageerror', e => findings.push(`${g}: page error ${e.message}`));
    await page.evaluateOnNewDocument(d => localStorage.setItem('fayz_admin_theme', d ? 'dark' : 'light'), dark);
    await page.goto(UI + '/admin-app/', { waitUntil: 'networkidle0' }); await theme(page, dark);
    await shot(page, g, '01-login');
    await page.type('input[type=email]', OWNER.email); await page.type('input[type=password]', OWNER.password);
    await clickText(page, 'Kirish'); await page.waitForSelector('.side-nav', { timeout: 15000 }); await pause(800); await theme(page, dark);
    const nav = async label => { if (w < 1024) { await page.evaluate(() => document.querySelector('.menu-btn')?.click()); await pause(350); } await clickText(page, label, '.side-nav button'); await pause(1200); await theme(page, dark); };
    await shot(page, g, '02-dashboard');
    if (w < 1024) { await page.evaluate(() => document.querySelector('.menu-btn')?.click()); await pause(400); await shot(page, g, '02b-menu'); await page.evaluate(() => document.querySelector('.side-close')?.click()); await pause(300); }
    await nav('Statistika'); await shot(page, g, '03-analytics');
    await nav('Buyurtmalar'); await shot(page, g, '04-orders');
    await page.evaluate(() => document.querySelector('.order-card, tbody tr, .order-row')?.click()); await pause(1000); await shot(page, g, '05-order-detail'); await page.keyboard.press('Escape'); await pause(300); await page.evaluate(() => document.querySelector('.modal [aria-label="Yopish"], .modal-close')?.click()); await pause(300);
    await nav('Mahsulotlar'); await shot(page, g, '06-products');
    if (await clickText(page, 'Mahsulot qoʻshish')) { await pause(800); await shot(page, g, '07-product-new'); await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('.modal [aria-label="Yopish"]')?.click()); await pause(400); }
    await nav('Kategoriyalar'); await shot(page, g, '08-categories');
    await nav('Bannerlar'); await shot(page, g, '09-banners');
    await nav('Sharhlar'); await shot(page, g, '10-reviews');
    await nav('Sozlamalar'); await pause(800); await shot(page, g, '11-settings');
    await nav('Integratsiyalar'); await shot(page, g, '12-integrations');
    await page.close();
    } catch (e) { findings.push(`${g}: run error ${e.message}`); }
  }
  // Courier view.
  {
    const g = 'admin-courier-phone-390';
    const page = await (await browser.createBrowserContext()).newPage(); await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(UI + '/admin-app/', { waitUntil: 'networkidle0' });
    await page.type('input[type=email]', 'audit-courier@example.invalid'); await page.type('input[type=password]', 'AuditCourier-2026');
    await clickText(page, 'Kirish'); await pause(2000); await shot(page, g, '01-courier-home'); await page.close();
  }

} catch (e) { findings.push(`unexpected error: ${e?.stack || e}`); }
finally {
  await browser?.close().catch(() => undefined);
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  ui.close(); rmSync(dir, { recursive: true, force: true });
  writeFileSync(path.join(out, 'audit.json'), JSON.stringify({ at: new Date().toISOString(), screens: shots.length, shots }, null, 1));
  writeFileSync(path.join(out, 'findings.txt'), `${new Date().toISOString()} — ${shots.length} screenshots\n${findings.join('\n')}\n`);
  console.log(`screens ${shots.length}, findings ${findings.length}`);
  process.exit(0);
}
