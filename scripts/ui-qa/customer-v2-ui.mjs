// Customer Experience 2.0 (V2.0 Phase 03) — functional UI checks of the customer PWA bundle (the same bundle the
// Android and iPhone apps load) against an ISOLATED local Worker with a seeded shop. Production is never contacted.
//   node scripts/build-pwa.mjs && node scripts/ui-qa/customer-v2-ui.mjs
// Screenshots + layout metrics for 320/360/390/412/820 px × light/dark × uz/ru go to artifacts/reports/phase03/after.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PWA = path.join(ROOT, 'build/pwa'), WPORT = 8896, UPORT = 8895, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
if (!existsSync(path.join(PWA, 'app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
const OUT = path.join(ROOT, 'artifacts/reports/phase03/after'); mkdirSync(OUT, { recursive: true });
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.png') ? 'image/png' : f.endsWith('.json') || f.endsWith('.webmanifest') ? 'application/json' : 'text/html';
const ui = createServer(async (req, res) => {
  const p = new URL(req.url, UI).pathname;
  if (p.startsWith('/app/')) { const rel = p.endsWith('/') ? p + 'index.html' : p; try { const data = await readFile(path.resolve(PWA, '.' + rel)); res.writeHead(200, { 'Content-Type': mime(rel) }); return res.end(data); } catch { res.writeHead(404); return res.end(); } }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-cx2-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, method = 'GET', body, token) => { const r = await fetch(API + p, { method, headers: { ...(body instanceof Uint8Array ? { 'Content-Type': 'image/png' } : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };

// Layout metrics of the visible screen (Phase 03 targets: 48 px touch targets, no sideways scroll, text ≥ 11 px).
const metrics = page => page.evaluate(() => {
  const vw = innerWidth, out = { hscroll: document.documentElement.scrollWidth > vw + 1, small: [], tiny: [], clipped: [] };
  const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight; };
  const name = el => (el.getAttribute('aria-label') || el.textContent || el.className || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 32);
  for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]):not([type=checkbox]), select, [role=radio]')) {
    if (!visible(el) || el.closest('[aria-hidden=true]') || el.tabIndex === -1) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 44 && r.width < 44) out.small.push(`${name(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
  }
  for (const el of document.querySelectorAll('body *')) {
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || !visible(el) || el.closest('.visually-hidden')) continue;
    const s = getComputedStyle(el);
    if (parseFloat(s.fontSize) < 11) out.tiny.push(`${name(el)} ${s.fontSize}`);
    if (s.whiteSpace === 'nowrap' && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 2 && s.overflow !== 'visible') out.clipped.push(name(el));
  }
  return out;
});
const clickText = (page, label, sel = 'button, a, [role=button], [role=radio]') => page.evaluate((l, s) => { const e = [...document.querySelectorAll(s)].find(x => x.offsetParent && (x.innerText || x.textContent || '').trim().includes(l)); if (!e) return false; e.click(); return true; }, label, sel);
const tab = (page, i) => page.evaluate(i => [...document.querySelectorAll('.tabbar button')][i].click(), i);
const setInput = (page, sel, value) => page.evaluate((s, v) => { const i = document.querySelector(s); const set = Object.getOwnPropertyDescriptor(i.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set; set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); }, sel, value);
const text = page => page.evaluate(() => document.body.innerText);

let browser, exitCode = 0;
try {
  // ---------- seed ----------
  const OWNER = { email: 'cx2-owner@example.invalid', password: 'Cx2Owner-2026-check' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const token = (await call('/admin/login', 'POST', OWNER)).data.token;
  const launch = () => puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run'] });
  browser = await launch();
  const painter = await browser.newPage(); await painter.setViewport({ width: 400, height: 400 });
  const image = async (bg, glyph) => { await painter.setContent(`<body style="margin:0;width:400px;height:400px;display:grid;place-items:center;background:${bg};font:180px system-ui">${glyph}</body>`); return (await call('/admin/images', 'POST', new Uint8Array(await painter.screenshot({ type: 'png' })), token)).data?.url; };
  const cats = {};
  for (const [name, slug] of [['Soatlar', 'soatlar'], ['Sumkalar', 'sumkalar'], ['Telefon aksessuarlari', 'telefon-aksessuarlari']]) cats[slug] = (await call('/admin/categories', 'POST', { name, slug }, token)).data.id;
  const ids = {};
  const items = [['Klassik charm soat', 'klassik-soat', 'soatlar', 245000, 12, '#f6d365', '⌚'], ['Sport aqlli soat Pro', 'sport-soat', 'soatlar', 389000, 5, '#a1c4fd', '⌚'], ['Ayollar qoʻl sumkasi «Milano» charm, katta hajmli', 'milano-sumka', 'sumkalar', 520000, 3, '#fbc2eb', '👜'], ['Ryukzak shahar uchun', 'ryukzak', 'sumkalar', 310000, 0, '#d4fc79', '🎒'], ['Telefon gʻilofi', 'gilof', 'telefon-aksessuarlari', 59000, 40, '#ffecd2', '📱'], ['Zaryadlovchi 20W', 'zaryadka', 'telefon-aksessuarlari', 89000, 25, '#84fab0', '🔌']];
  for (const [name, slug, cat, price, stock, bg, glyph] of items) {
    const a = await image(bg, glyph), b = await image('#eee', glyph);
    ids[slug] = (await call('/admin/products', 'POST', { name, slug, description: `${name} — sifatli mahsulot.`, categoryId: cats[cat], price, stock, active: true, featured: true, images: [a, b].filter(Boolean) }, token)).data.id;
  }
  await call('/admin/settings', 'PUT', { contact_phone: '+998901234567' }, token);
  const orderCount = async () => (await call('/admin/orders?limit=50', 'GET', undefined, token)).data?.total ?? (await call('/admin/orders?limit=50', 'GET', undefined, token)).data?.orders?.length;

  // ---------- API compatibility of the additive filters ----------
  const plain = await call('/products?limit=50');
  check(plain.status === 200 && Array.isArray(plain.data.products) && typeof plain.data.total === 'number', 'GET /products without new params: same shape');
  const inStock = await call('/products?limit=50&inStock=1');
  check(inStock.data.products.every(p => p.stock > 0) && inStock.data.total === plain.data.total - 1, 'inStock=1 hides the sold-out product');
  const range = await call('/products?limit=50&minPrice=100000&maxPrice=400000');
  check(range.data.products.length === 3 && range.data.products.every(p => p.price >= 100000 && p.price <= 400000), 'minPrice/maxPrice filter the price range');
  check((await call('/products?limit=50&minPrice=abc')).data.total === plain.data.total, 'invalid price parameter is ignored (no error)');

  // ---------- functional flows (390 px, Uzbek) ----------
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(UI + '/app/', { waitUntil: 'networkidle0' });
  check(await page.$$eval('.tabbar button', b => b.length === 5 && b.every(x => x.getBoundingClientRect().height >= 48)), 'tab bar: 5 destinations, each ≥ 48 px tall');
  await tab(page, 1); await pause(600);
  const tools = await page.$$eval('.tool-btn', b => b.map(x => Math.round(x.getBoundingClientRect().height)));
  check(tools.length === 2 && tools.every(h => h >= 48), 'catalog: sort and filter buttons are 48 px', tools.join(','));
  // sort
  await page.evaluate(() => document.querySelectorAll('.tool-btn')[0].click()); await pause(400);
  await clickText(page, 'Arzonroq', '.sheet [role=radio]'); await pause(1200);
  const prices = await page.$$eval('.grid .pcard .price', e => e.map(x => Number(x.textContent.replace(/\D/g, ''))));
  check(prices.length >= 5 && prices.every((p, i) => !i || p >= prices[i - 1]), 'sort «Arzonroq» orders by price ascending', prices.join(','));
  // filters
  await page.evaluate(() => document.querySelectorAll('.tool-btn')[1].click()); await pause(400);
  await setInput(page, '.price-range input', '100000');
  await page.evaluate(() => { const c = document.querySelector('.sheet input[type=checkbox]'); c.click(); });
  await clickText(page, 'Natijalarni koʻrsatish'); await pause(1300);
  const filtered = await page.$$eval('.grid .pcard', c => c.map(x => ({ out: x.classList.contains('is-out'), price: Number(x.querySelector('.price').textContent.replace(/\D/g, '')) })));
  check(filtered.length === 3 && filtered.every(f => !f.out && f.price >= 100000), 'filter: price ≥ 100 000 and in stock only (3 of the seeded products)', JSON.stringify(filtered));
  check(await page.$eval('.tool-badge', e => e.textContent.trim()) === '2' && (await page.$$('.active-filters .chip')).length === 2, 'active filter count badge and removable chips');
  await clickText(page, 'Hammasini tozalash', '.active-filters button'); await pause(1200);
  check((await page.$$('.grid .pcard')).length === 6 && !(await page.$('.active-filters')), '«Hammasini tozalash» resets every filter');
  // search, history, suggestions
  await page.focus('input[type=search]'); await page.type('input[type=search]', 'soat'); await pause(1200);
  check((await page.$$('.grid .pcard')).length === 2, 'search «soat» finds 2 products');
  await page.keyboard.press('Enter'); await pause(400);
  await setInput(page, 'input[type=search]', ''); await pause(900); await page.focus('input[type=search]'); await pause(300);
  check((await text(page)).includes('Oxirgi qidiruvlar') && (await page.$$eval('.search-opt span', s => s.map(x => x.textContent))).includes('soat'), 'search history shows the last search');
  await page.type('input[type=search]', 'sum'); await pause(400);
  check((await page.$$eval('.search-opt span', s => s.map(x => x.textContent))).some(x => /sumka/i.test(x)), 'local suggestions while typing «sum»');
  await setInput(page, 'input[type=search]', 'zzzz'); await pause(1200);
  check((await text(page)).includes('Mahsulot topilmadi'), 'no-result state');
  await setInput(page, 'input[type=search]', ''); await page.evaluate(() => document.activeElement.blur()); await pause(1200);
  // favourites
  await page.evaluate(() => document.querySelector('.grid .pcard .pcard-fav').click()); await pause(300);
  check(await page.$eval('.grid .pcard .pcard-fav', b => b.getAttribute('aria-pressed') === 'true'), 'heart marks a favourite');
  // scroll restoration
  await page.setViewport({ width: 390, height: 500, isMobile: true, hasTouch: true }); await pause(300);
  await page.evaluate(() => scrollTo(0, 420)); await pause(300); const y0 = await page.evaluate(() => scrollY);
  await page.evaluate(() => [...document.querySelectorAll('.grid .pcard .pcard-hit')].at(-1).click()); await pause(900);
  await page.evaluate(() => document.querySelector('.detail-bar .icon-btn').click()); await pause(700);
  const y1 = await page.evaluate(() => scrollY);
  check(y0 > 200 && Math.abs(y1 - y0) < 40, 'returning from a product restores the list scroll position', `${y0} → ${y1}`);
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  // product: viewer, quantity, add
  await page.evaluate(() => [...document.querySelectorAll('.grid .pcard')].find(c => c.textContent.includes('Klassik')).querySelector('.pcard-hit').click()); await pause(1200);
  await page.evaluate(() => document.querySelector('.gallery .slide').click()); await pause(400);
  check(!!(await page.$('.viewer img')), 'tapping a photo opens the full-screen viewer');
  await page.evaluate(() => [...document.querySelectorAll('.viewer button')].find(b => /Kattalashtirish/.test(b.textContent))?.click()); await pause(200);
  check(!!(await page.$('.viewer-stage.zoomed')), 'viewer zoom toggles');
  await page.keyboard.press('Escape'); await pause(300);
  await page.evaluate(() => document.querySelector('.qty-picker button:last-child').click()); await pause(150);
  await page.evaluate(() => document.querySelector('.action-bar .btn-primary').click()); await pause(400);
  check(await page.$eval('.tab-badge', e => e.textContent.trim()) === '2', 'quantity picker adds 2 pieces at once');
  // cart persistence + undo
  await page.reload({ waitUntil: 'networkidle0' }); await tab(page, 2); await pause(600);
  check((await page.$$('.cart-row')).length === 1 && (await page.$eval('.stepper b', b => b.textContent)) === '2', 'cart survives an app restart');
  const stepH = await page.$$eval('.cart-row .stepper button', b => b.map(x => Math.round(x.getBoundingClientRect().height)));
  check(stepH.every(h => h >= 48), 'cart −/+ buttons are 48 px', stepH.join(','));
  await page.evaluate(() => document.querySelector('.cart-row .stepper button').click()); await pause(150);
  await page.evaluate(() => document.querySelector('.cart-row .stepper button').click()); await pause(300);
  check((await page.$$('.cart-row')).length === 0 && (await text(page)).includes('Qaytarish'), 'removing the last piece offers «Qaytarish»');
  await page.evaluate(() => [...document.querySelectorAll('.toast button')].find(b => b.textContent.includes('Qaytarish')).click()); await pause(400);
  check((await page.$$('.cart-row')).length === 1, 'undo puts the line back');
  // checkout offline → nothing sent
  const before = await orderCount();
  await clickText(page, 'Buyurtma berish'); await pause(700);
  await setInput(page, '.sheet input[autocomplete=name]', 'Sinov Mijoz'); await setInput(page, '.sheet input[type=tel]', '+998901234567');
  await setInput(page, '.sheet textarea[autocomplete=street-address]', 'Toshkent, Chilonzor 1, 2-uy');
  await page.setOfflineMode(true); await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.evaluate(() => document.querySelector('.sheet-foot .btn-primary').click()); await pause(900);
  const offlineMsg = await page.$eval('.sheet .banner-error', e => e.textContent).catch(() => '');
  await page.setOfflineMode(false); await page.evaluate(() => window.dispatchEvent(new Event('online')));
  check(/Internet yoʻq/.test(offlineMsg) && (await orderCount()) === before, 'offline checkout: clear message, no order created', offlineMsg);
  // checkout online, double tap → exactly one order
  await page.evaluate(() => { const b = document.querySelector('.sheet-foot .btn-primary'); b.click(); b.click(); }); await pause(2500);
  check((await orderCount()) === before + 1 && (await text(page)).includes('Buyurtma qabul qilindi'), 'double tap on «Buyurtmani yuborish» creates exactly one order');
  // order detail + timeline + repeat order
  await pause(800); await page.evaluate(() => document.querySelector('.order-card').click()); await pause(700);
  check((await page.$$('.sheet .tl-step')).length >= 5 && (await page.$$('.sheet .tl-step.done')).length >= 1, 'order detail shows the status timeline from real data');
  await clickText(page, 'Qayta buyurtma berish', '.sheet button'); await pause(1500);
  check((await page.$$('.cart-row')).length === 1, 'repeat order puts the items back in the cart');
  // profile: language, favourites, saved addresses, support
  await tab(page, 4); await pause(500);
  const profileText = await text(page);
  check(['Til', 'Sevimlilar', 'Saqlangan manzillar', 'Yordam: doʻkonga qoʻngʻiroq', 'Maxfiylik siyosati'].every(s => profileText.includes(s)), 'profile: language, favourites, addresses, support, privacy');
  await clickText(page, 'Sevimlilar', '.info-row'); await pause(400);
  check((await page.$$('.fav-row')).length === 1, 'favourites list shows the saved product');
  await page.keyboard.press('Escape'); await pause(300);
  // offline browsing from cache (the first catalogue page was cached during the session)
  await page.setOfflineMode(true); await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => undefined); await pause(2500);
  const offlineHome = await text(page);
  check((await page.$$('.pcard')).length > 0 && /Internet yoʻq/.test(offlineHome), 'offline start shows the cached catalogue with a notice');
  await page.setOfflineMode(false);
  // Russian
  await page.evaluate(() => localStorage.setItem('fayz_lang', 'ru')); await page.reload({ waitUntil: 'networkidle0' });
  const ruTabs = await page.$$eval('.tab-label', t => t.map(x => x.textContent));
  check(JSON.stringify(ruTabs) === JSON.stringify(['Главная', 'Каталог', 'Корзина', 'Заказы', 'Профиль']), 'Russian: tab bar translated', ruTabs.join(','));
  await tab(page, 1); await pause(800);
  check(/6 товаров/.test(await text(page)) && /сум/.test(await text(page)), 'Russian: plural «6 товаров» and «сум»');
  await tab(page, 3); await pause(1200);
  check(/(Мои заказы)/.test(await text(page)) && /(декабря|января|ноября)/.test(await text(page)), 'Russian: orders and Tashkent date in Russian');
  const uzLeft = await page.evaluate(() => [...document.querySelectorAll('button, h1, h2, .t-caption, .badge')].map(e => e.textContent).filter(s => /\b(Buyurtma|Savat|Mahsulot|Yetkaz|Toʻlov)/.test(s)));
  check(!uzLeft.length, 'Russian: no Uzbek UI words left on the orders screen', uzLeft.slice(0, 3).join(' | '));
  await page.evaluate(() => localStorage.setItem('fayz_lang', 'uz'));
  check(!errors.length, 'no JavaScript errors during the flows', errors.join(' | '));
  await ctx.close();

  // ---------- responsive matrix: screenshots + metrics ----------
  const views = [['320', 320, 640], ['360', 360, 740], ['390', 390, 844], ['412', 412, 915], ['tablet-820', 820, 1180]];
  const summary = [];
  for (const [vname, w, h] of views) for (const dark of [false, true]) for (const lang of ['uz', 'ru']) {
    if (vname === 'tablet-820' && dark && lang === 'ru') continue;
    // Bound renderer memory across the full screenshot matrix.
    if (summary.length % 16 === 0) { await browser.close(); browser = await launch(); }
    const c = await browser.createBrowserContext(); const p = await c.newPage();
    await p.setViewport({ width: w, height: h, isMobile: w < 800, hasTouch: true });
    await p.evaluateOnNewDocument((d, l) => { localStorage.setItem('fayz_theme_chosen', '1'); localStorage.setItem('fayz_theme', d ? 'black' : 'yellow'); localStorage.setItem('fayz_lang', l); localStorage.setItem('fayz_cart', JSON.stringify({})); }, dark, lang);
    await p.goto(UI + '/app/', { waitUntil: 'networkidle0' });
    const g = `${vname}-${dark ? 'dark' : 'light'}-${lang}`;
    const screens = [['01-home', async () => {}], ['02-catalog', async () => { await tab(p, 1); await pause(700); }], ['03-filter', async () => { await p.evaluate(() => document.querySelectorAll('.tool-btn')[1]?.click()); await pause(500); }],
      ['04-product', async () => { await p.keyboard.press('Escape'); await pause(300); await p.evaluate(() => [...document.querySelectorAll('.grid .pcard')][0]?.querySelector('.pcard-hit')?.click()); await pause(900); }],
      ['05-cart', async () => { await p.evaluate(() => document.querySelector('.action-bar .btn-primary')?.click()); await pause(300); await p.evaluate(() => document.querySelector('.detail-bar .icon-btn')?.click()); await pause(300); await tab(p, 2); await pause(500); }],
      ['06-checkout', async () => { await p.evaluate(() => document.querySelector('.action-bar .btn-primary')?.click()); await pause(700); }],
      ['07-orders', async () => { await p.keyboard.press('Escape'); await pause(300); await tab(p, 3); await pause(800); }], ['08-profile', async () => { await tab(p, 4); await pause(600); }]];
    for (const [name, go] of screens) {
      await go();
      const m = await metrics(p);
      summary.push({ g, name, hscroll: m.hscroll, small: m.small.length, tiny: m.tiny.length, clipped: m.clipped.length, detail: [...m.small.slice(0, 3), ...m.clipped.slice(0, 2), ...m.tiny.slice(0, 3)] });
      if (vname !== '412' || name === '01-home') await p.screenshot({ path: path.join(OUT, `${g}--${name}.png`) });
    }
    await c.close();
  }
  writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify(summary, null, 1));
  const bad = summary.filter(s => s.hscroll), small = summary.reduce((a, s) => a + s.small, 0), tiny = summary.reduce((a, s) => a + s.tiny, 0), clipped = summary.reduce((a, s) => a + s.clipped, 0);
  check(!bad.length, `no sideways scrolling on ${summary.length} screens (320–820 px, light/dark, uz/ru)`, bad.map(b => b.g + ' ' + b.name).join(', '));
  check(!tiny, 'no text smaller than 11 px', summary.filter(s => s.tiny).slice(0, 4).map(s => s.g + ' ' + s.name + ' ' + s.detail.join('/')).join(' | '));
  check(!clipped, 'no single-line text clipped without an ellipsis', summary.filter(s => s.clipped).slice(0, 3).map(s => s.g + ' ' + s.name + ' ' + s.detail.join('/')).join(' | '));
  check(small === 0, 'no visible control below 44×44 px', summary.filter(s => s.small).slice(0, 4).map(s => s.g + ' ' + s.name + ' ' + s.detail.join('/')).join(' | '));
} catch (error) {
  check(false, 'customer v2 UI run completed', error?.stack || error);
} finally {
  await browser?.close().catch(() => undefined);
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  ui.close(); rmSync(dir, { recursive: true, force: true });
}
const failed = results.filter(r => r.startsWith('FAIL')).length;
writeFileSync(path.join(OUT, 'results.txt'), results.join('\n') + `\nPASS ${results.length - failed} · FAIL ${failed}\n`);
console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`);
if (failed) exitCode = 1;
process.exit(exitCode);
