// V2.0 Phase 08 — promotions, promo code, points, price breakdown (customer PWA) and «Aksiyalar» (admin PWA) in the real
// bundles against an ISOLATED local Worker with synthetic data. Temporary browser profile; production is never contacted.
//   node scripts/build-pwa.mjs && node scripts/ui-qa/phase08-ui.mjs      Screenshots: artifacts/reports/phase08/ui
import puppeteer from 'puppeteer-core';
import { customerKey, customerSession } from './customer-fixture.mjs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, request as proxyRequest } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PWA = path.join(ROOT, 'build/pwa'), WPORT = 8922, UPORT = 8921, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
if (!existsSync(path.join(PWA, 'admin-app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
if (await fetch(API + '/health').then(() => true, () => false)) throw new Error(`port ${WPORT} is in use`);
const OUT = path.join(ROOT, 'artifacts/reports/phase08/ui'); mkdirSync(OUT, { recursive: true });
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const MIME = { js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', json: 'application/json', webmanifest: 'application/manifest+json', html: 'text/html' };
let beforeOrder = null; // runs between the tap on «Buyurtmani yuborish» and the server: a change while the customer pays
const ui = createServer(async (req, res) => {
  const p = new URL(req.url, UI).pathname;
  for (const app of ['admin-app', 'app']) if (p.startsWith(`/${app}/`)) { const rel = p.endsWith('/') ? p + 'index.html' : p; try { const data = await readFile(path.resolve(PWA, '.' + rel)); res.writeHead(200, { 'Content-Type': MIME[rel.split('.').pop()] || 'application/octet-stream' }); return res.end(data); } catch { res.writeHead(404); return res.end(); } }
  if (p === '/orders' && req.method === 'POST' && beforeOrder) { const run = beforeOrder; beforeOrder = null; req.pause(); await run(); }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p08ui-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT), QA_FEATURE_PREVIEW: 'promotions,loyalty' }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await pause(500); }
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null) }; };
const norm = s => s.replace(/[  \s]+/g, ' ');
const text = async (page, sel = 'body') => norm(await page.evaluate(s => document.querySelector(s)?.innerText || '', sel));
const until = async (page, fn, ms = 8000) => { for (let t = 0; t < ms; t += 200) { if (await fn()) return true; await pause(200); } return false; };
const sees = (page, want, sel) => until(page, async () => (await text(page, sel)).includes(want));
const tap = (page, label, sel = 'button') => page.evaluate((l, s) => { const e = [...document.querySelectorAll(s)].filter(x => x.offsetParent !== null && !x.disabled).find(x => (x.innerText || x.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().includes(l) || (x.getAttribute('aria-label') || '').includes(l)); if (!e) return false; e.click(); return true; }, label, sel);
const fill = async (page, label, value) => { const el = await page.evaluateHandle(l => { const f = [...document.querySelectorAll('.field')].filter(x => x.offsetParent !== null).find(x => x.querySelector('.field-label')?.textContent.startsWith(l)); return f?.querySelector('input,select') || null; }, label); const node = el.asElement(); if (!node) throw new Error('no field ' + label); if (await node.evaluate(e => e.tagName === 'SELECT')) await node.select(value); else { await node.click({ clickCount: 3 }); await page.keyboard.press('Backspace'); await node.type(value); } };
const problems = page => page.evaluate(() => { const wide = document.documentElement.scrollWidth > innerWidth + 1; const cut = [...document.querySelectorAll('.quote-lines .num, .promo-row .btn, .summary-total strong, .btn-total, .promo-actions .btn, .metric-value')].filter(e => e.offsetParent !== null).filter(e => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline'; }).map(e => e.textContent.slice(0, 40)); return { wide, cut }; });
const shot = async (page, name) => { await pause(300); await page.screenshot({ path: path.join(OUT, name + '.png') }); };

let browser, exitCode = 0;
try {
  const pw = 'Phase08Ui-2026-check', OWNER = { email: 'p08ui-owner@example.invalid', password: pw }, MANAGER = { email: 'p08ui-manager@example.invalid', password: pw }, COURIER = { email: 'p08ui-courier@example.invalid', password: pw };
  await call('/admin/bootstrap', 'POST', OWNER); const owner = 'Bearer ' + (await call('/admin/login', 'POST', OWNER)).data.token;
  await call('/admin/users', 'POST', { ...MANAGER, role: 'manager', name: 'Nodira' }, owner); await call('/admin/users', 'POST', { ...COURIER, role: 'courier', name: 'Aziz', phone: '+998901112233' }, owner);
  const cat = (await call('/admin/categories', 'POST', { name: 'Quloqchinlar', slug: 'quloqchinlar' }, owner)).data.id, cat2 = (await call('/admin/categories', 'POST', { name: 'Kabellar', slug: 'kabellar' }, owner)).data.id;
  const add = async (name, slug, price, stock, categoryId) => (await call('/admin/products', 'POST', { name, slug, description: 'Sinov mahsuloti', categoryId, price, stock, active: true, featured: false, images: [] }, owner)).data.id;
  const buds = await add('Simsiz quloqchin Pro', 'buds', 500000, 40, cat), cable = await add('USB-C kabel 2 metr, mustahkam', 'cable', 30000, 100, cat2), bag = await add('Sayohat gʻilofi', 'bag', 25000, 5, cat2);
  await call('/admin/payment-settings', 'PUT', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'fixed', deliveryFee: 15000 }, owner);
  const phone = '+998901230008', otp = await call('/auth/otp', 'POST', { phone, purpose: 'register' }), reg = (await call('/auth/register', 'POST', { phone, code: otp.data.devCode, password: 'Mijoz-parol-2026', name: 'Dilnoza Sinov' })).data;
  check(buds && cable && bag && reg?.token, 'seed: staff, customer, three products');
  browser = await puppeteer.launch({ pipe: true, executablePath: process.env.CHROME_PATH || [`${process.env.HOME}/Desktop/Google Chrome.app`, '/Applications/Google Chrome.app'].find(existsSync) + '/Contents/MacOS/Google Chrome', headless: true, args: ['--no-first-run'] });
  const errors = [];
  const open = async (url, width, { height = 844, store = {}, ctx: given } = {}) => {
    const ctx = given || await browser.createBrowserContext(), page = await ctx.newPage(); page.on('pageerror', e => errors.push(`${url} ${width}: ${e.message}`));
    await page.setViewport({ width, height, isMobile: width < 700, hasTouch: width < 700 });
    await page.evaluateOnNewDocument(s => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, store);
    await page.goto(UI + url, { waitUntil: 'networkidle2' }); return { page, ctx };
  };
  const signIn = async (page, who) => { await page.type('input[type=email]', who.email); await page.type('input[type=password]', who.password); await tap(page, 'Kirish'); await until(page, async () => (await page.$('.shell, .courier-app, .side-nav')) !== null); await pause(1500); };
  const section = async (page, label) => { const ok = await page.evaluate(l => { const b = [...document.querySelectorAll('.side-nav button')].find(x => x.getAttribute('aria-label')?.startsWith(l)); b?.click(); return !!b; }, label); await pause(900); return ok; };
  const session = customerSession({ id: reg.customer.id, token: reg.token, name: 'Dilnoza Sinov', phone });

  // ================= Flags off: nothing new anywhere =================
  { const { page, ctx } = await open('/app/', 390, { store: session }); const t = await text(page);
    check(!t.includes('Aksiya') && !(await page.$('.promo-badge')), 'flags off: the customer home has no promotion'); await ctx.close(); }
  { const { page, ctx } = await open('/admin-app/', 1280, { height: 900 }); await signIn(page, OWNER); check(!(await section(page, 'Aksiyalar')), 'flags off: admin has no «Aksiyalar» section'); await ctx.close(); }
  for (const f of ['promotions', 'loyalty']) await call('/admin/features/' + f, 'PUT', { enabled: true }, owner);

  // ================= Owner: policy and the first promotion through the interface =================
  const A = await open('/admin-app/', 1280, { height: 900 }); const adm = A.page; await signIn(adm, OWNER);
  check(await section(adm, 'Aksiyalar') && await sees(adm, 'Aksiya yoʻq'), 'owner: «Aksiyalar» opens with an empty list');
  await tap(adm, 'Siyosat', '[role=tab]'); check(await sees(adm, 'Hali kiritilmagan') && await sees(adm, 'tasdiqlanmagan'), 'policy: says it is not set and not approved');
  await fill(adm, 'Aksiyalarni qoʻshish', 'stack'); await fill(adm, 'Yigʻish foizi', '1'); await fill(adm, 'Buyurtmaning eng koʻp', '50');
  await tap(adm, 'Promokod avtomatik aksiya', 'label.toggle'); await tap(adm, 'Ball aksiya bor buyurtmada', 'label.toggle'); await tap(adm, 'Daraja qoʻshish'); await shot(adm, 'admin-1280-policy');
  await tap(adm, 'Saqlash'); check(await sees(adm, 'Siyosat sinov qiymati sifatida saqlanadi', '.modal'), 'policy: saving asks for confirmation'); await tap(adm, 'Saqlash', '.modal button'); await sees(adm, '1-versiya');
  const pol = (await call('/admin/commerce/policy', 'GET', undefined, owner)).data.policy;
  check(pol?.source === 'test' && pol.config.stacking === 'stack' && pol.config.promoWithAuto && pol.config.bonusWithPromotions && pol.config.loyalty.earnBp === 100 && pol.config.loyalty.maxRedeemBp === 5000 && pol.config.loyalty.tiers.length === 1, 'policy: stored exactly as typed, marked as test values', pol);
  await tap(adm, 'Aksiyalar', '[role=tab]'); await pause(500); await tap(adm, 'Yangi aksiya'); await pause(400);
  await fill(adm, 'Nomi (oʻzbekcha)', 'Quloqchin haftaligi'); await fill(adm, 'Nomi (ruscha)', 'Неделя наушников'); await fill(adm, 'Chegirma, %', '10'); await fill(adm, 'Qaysi mahsulotlar', 'categories'); await pause(200); await tap(adm, 'Quloqchinlar', '.modal .chip');
  await tap(adm, 'Boshqa aksiyalar bilan', '.modal label.toggle'); await fill(adm, 'Sinov savatiga', 'Simsiz'); await until(adm, () => adm.$('.promo-preview .picker-list button')); await adm.$eval('.promo-preview .picker-list button', b => b.click()); await pause(200); await tap(adm, 'Hisoblash', '.modal button');
  check(await sees(adm, '450 000 soʻm', '.promo-preview'), 'editor: preview shows 500 000 → 450 000 before saving'); await shot(adm, 'admin-1280-editor');
  await tap(adm, 'Saqlash', '.modal-foot button'); check(await sees(adm, 'Oʻchirilgan', '.promo-list'), 'a new promotion is saved switched off');
  await tap(adm, 'Yoqish', '.promo-card button'); check(await sees(adm, 'yangi buyurtmalar narxiga taʼsir qiladi', '.modal'), 'switching on asks for confirmation'); await tap(adm, 'Ha, yoqish', '.modal button'); check(await sees(adm, 'Faol', '.promo-list .badge'), 'promotion is live');

  const api = async (body) => { const base = { name: 'x', kind: 'fixed', target: 'cart', stackable: true, rules: { value: 1000, scope: { type: 'all', ids: [] } } }, c = (await call('/admin/promotions', 'POST', { ...base, ...body }, owner)).data.promotion; await call(`/admin/promotions/${c.id}/state`, 'POST', { action: 'enable', version: 1 }, owner); return c; };
  await api({ name: 'Yigirma ming', code: 'BAHOR20', rules: { value: 20000, minSubtotal: 100000, scope: { type: 'all', ids: [] } } });
  const giftPromo = await api({ name: 'Ikki kabelga gʻilof', nameRu: 'Чехол за два кабеля', kind: 'gift', target: 'items', rules: { buy: 2, scope: { type: 'products', ids: [cable] }, gift: { productId: bag, quantity: 1 } } });
  await call(`/admin/loyalty/customers/${reg.customer.id}/adjust`, 'POST', { points: 10000, reason: 'Sinov uchun', requestId: randomUUID() }, owner);

  // ================= Customer 390: home → product → cart → checkout =================
  const C = await open('/app/', 390, { store: session }); const cus = C.page;
  check(await sees(cus, 'Aksiyadagi mahsulotlar') && await sees(cus, '−10%', '.promoted'), 'home: «Aksiyadagi mahsulotlar» with the real percent');
  const cardText = norm(await cus.$$eval('.promoted .pcard', l => l.find(e => e.innerText.includes('Simsiz'))?.innerText || '')); check(cardText.includes('450 000 soʻm') && cardText.includes('500 000 soʻm'), 'card: promotion price and the real former price', cardText); await shot(cus, 'customer-390-home');
  await cus.$$eval('.promoted .pcard', l => l.find(e => e.innerText.includes('Simsiz')).querySelector('.pcard-hit').click()); await sees(cus, 'Quloqchin haftaligi'); await shot(cus, 'customer-390-product');
  check((await text(cus, '.detail-price-row')).includes('450 000') && (await text(cus, '.action-bar')).includes('450 000'), 'product page: same price in the header and on the button');
  await tap(cus, 'Savatga qoʻshish', '.action-bar button'); await tap(cus, 'Savat', '.tabbar button'); check(await sees(cus, 'Siz 50 000 soʻm tejadingiz'), 'cart: the amount saved');
  const total = () => text(cus, '.action-bar .action-meta'); const is = v => until(cus, async () => (await total()).includes(v));
  check(await is('465 000'), 'cart: 450 000 + 15 000 delivery', await total());
  await cus.type('.promo-code input', 'yoqkod'); await tap(cus, 'Qoʻllash'); check(await sees(cus, 'Bunday promokod topilmadi', '.promo-code'), 'promo code: unknown code says so'); await tap(cus, 'Olib tashlash', '.promo-code button'); await pause(300);
  await cus.type('.promo-code input', 'bahor20'); await tap(cus, 'Qoʻllash'); check(await sees(cus, 'Promokod qoʻllandi', '.promo-code') && await is('445 000'), 'promo code: applied, total 445 000', await total());
  await tap(cus, 'Hammasi', '.bonus-box button'); check(await is('435 000') && await sees(cus, 'Bonus ball (10 000)', '.summary'), 'points: all 10 000 used, total 435 000', await total());
  await cus.evaluate(() => document.querySelector('.commerce-panel').scrollIntoView()); await shot(cus, 'customer-390-cart'); let bad = await problems(cus); check(!bad.wide && !bad.cut.length, 'cart 390: nothing cut off', bad);
  await tap(cus, 'Buyurtma berish', '.action-bar button'); await sees(cus, 'Yakuniy jami', '.sheet'); check((await text(cus, '.sheet-foot')).includes('435 000') && (await text(cus, '.co-summary')).includes('Promokod BAHOR20'), 'checkout: full breakdown and the same sum on the button'); await shot(cus, 'customer-390-checkout');
  // The price rises while the customer is paying.
  const cheap = (await call('/admin/promotions', 'GET', undefined, owner)).data.promotions.find(p => p.name === 'Quloqchin haftaligi');
  beforeOrder = async () => { await call(`/admin/promotions/${cheap.id}/state`, 'POST', { action: 'disable', version: cheap.version }, owner); };
  const orders = async () => (await call('/admin/orders', 'GET', undefined, owner)).data.total;
  await tap(cus, 'Buyurtmani yuborish', '.sheet button'); check(await sees(cus, 'Narx oʻzgardi: 435 000 soʻm oʻrniga 485 000 soʻm', '.sheet') && await orders() === 0, 'promotion ended during checkout: no order, the new sum is shown openly', await text(cus, '.sheet .banner')); await shot(cus, 'customer-390-quote-changed');
  check((await text(cus, '.sheet-foot')).includes('485 000'), 'the button now carries the new sum');
  await tap(cus, 'Buyurtmani yuborish', '.sheet button'); check(await sees(cus, 'Buyurtma qabul qilindi') && await sees(cus, '485 000 soʻm', '.order-card'), 'after confirming it the order is placed for exactly that sum');
  const first = (await call('/admin/orders', 'GET', undefined, owner)).data.orders[0]; check(first?.total === 485000, 'server total equals the confirmed sum', first);
  check((await text(cus, '.order-card')).includes('Promokod BAHOR20') && (await text(cus, '.order-card')).includes('Bonus ball (10 000)'), 'order history: applied discounts are listed'); await shot(cus, 'customer-390-order');
  // Gift
  await tap(cus, 'Katalog', '.tabbar button'); await sees(cus, 'USB-C kabel'); check(await sees(cus, 'Sovgʻa', '.pcard .promo-badge'), 'catalogue: gift label on the product');
  await tap(cus, 'Aksiyada', '.chips .chip'); check(await until(cus, async () => (await cus.$$('.pcard:not(.pcard-skeleton)')).length === 1), 'catalogue: «Aksiyada» filter shows promoted goods only'); await tap(cus, 'Aksiyada', '.chips .chip');
  await until(cus, async () => (await cus.$$('.pcard:not(.pcard-skeleton)')).length === 3); for (let i = 0; i < 2; i++) { await tap(cus, 'USB-C kabel 2 metr, mustahkam — savatga', '.pcard-add'); await pause(300); }
  await tap(cus, 'Savat', '.tabbar button'); check(await sees(cus, 'Sovgʻa × 1', '.gift-row') && await is('75 000'), 'cart: the gift is a separate free line, total 60 000 + 15 000', await total()); await shot(cus, 'customer-390-gift');
  await call(`/admin/products/${bag}/adjust-stock`, 'POST', { delta: -5, reason: 'Sinov: tugadi' }, owner); await tap(cus, 'Koʻpaytirish', '.cart-row button'); check(await sees(cus, 'sovgʻa mahsuloti tugagan', '.summary') && !(await cus.$('.gift-row')), 'gift ran out: it disappears and the reason is shown');
  await tap(cus, 'Profil', '.tabbar button'); await tap(cus, 'Bonus ballar', '.info-row'); check(await sees(cus, 'Buyurtmada ishlatildi', '.sheet') && await sees(cus, 'pulga almashtirilmaydi', '.sheet'), 'points page: balance, history and the rule'); await shot(cus, 'customer-390-points'); await C.ctx.close();

  // ================= Guest, Russian, dark, all widths =================
  const product = (await call('/products/buds')).data.product, cart = { [customerKey(reg.customer.id, 'fayz_cart')]: JSON.stringify({ [buds]: 2 }), [customerKey(reg.customer.id, 'fayz_cart_products')]: JSON.stringify({ [buds]: product }) };
  await call(`/admin/promotions/${cheap.id}/state`, 'POST', { action: 'enable', version: cheap.version + 1 }, owner);
  for (const [width, height, theme, lang] of [[320, 640, 'black', 'ru'], [360, 740, 'yellow', 'uz'], [390, 844, 'black', 'uz'], [412, 915, 'yellow', 'ru'], [768, 1024, 'yellow', 'uz'], [1280, 900, 'black', 'ru']]) {
    const { page, ctx } = await open('/app/', width, { height, store: { ...session, ...cart, fayz_theme: theme, fayz_theme_chosen: '1', fayz_lang: lang } });
    const ru = lang === 'ru'; await tap(page, ru ? 'Корзина' : 'Savat', '.tabbar button'); const ok = await sees(page, ru ? 'Неделя наушников' : 'Quloqchin haftaligi', '.summary') && await sees(page, ru ? 'Вы сэкономили 100 000 сум' : 'Siz 100 000 soʻm tejadingiz', '.summary'), cutCart = await problems(page);
    await page.evaluate(() => document.querySelector('.commerce-panel').scrollIntoView()); await shot(page, `customer-${width}-${theme}-${lang}-cart`);
    await tap(page, ru ? 'Оформить' : 'Buyurtma berish', '.action-bar button'); const sheet = await until(page, async () => /915 000/.test(await text(page, '.sheet-foot'))), cutSheet = await problems(page); await shot(page, `customer-${width}-${theme}-${lang}-checkout`);
    check(ok && sheet && !cutCart.wide && !cutCart.cut.length && !cutSheet.wide && !cutSheet.cut.length, `customer ${width}px ${theme === 'black' ? 'dark' : 'light'} ${lang}: breakdown complete, nothing cut off`, { ok, sheet, cutCart, cutSheet, t: (await text(page, '.summary')).slice(0, 200) }); await ctx.close();
  }

  // ================= Admin: order, partial return, points, figures, roles, widths =================
  for (const st of ['confirmed', 'preparing', 'shipped', 'delivered']) await call(`/admin/orders/${first.id}/status`, 'PATCH', { status: st }, owner); await call(`/admin/orders/${first.id}/payment/confirm`, 'POST', {}, owner);
  await section(adm, 'Buyurtmalar'); await until(adm, async () => (await text(adm)).includes(first.orderNumber)); await adm.evaluate(n => [...document.querySelectorAll('button,a,tr,article')].filter(e => e.textContent.includes(n)).at(-1)?.click(), first.orderNumber); if (!await sees(adm, 'Chegirmalar hisobi', '.modal')) { await tap(adm, 'Ochish'); await tap(adm, 'Batafsil'); }
  check(await sees(adm, 'Chegirmalar hisobi', '.modal') && (await text(adm, '.modal')).includes('Promokod BAHOR20'), 'admin order: discount account'); await shot(adm, 'admin-1280-order');
  await tap(adm, 'Qisman qaytarish', '.modal button'); await pause(400); await fill(adm, 'Simsiz quloqchin Pro', '1'); await fill(adm, 'Sabab', 'Mijoz qaytardi'); await tap(adm, 'Qaytarishni yozish', '.modal button');
  check(await sees(adm, '470 000 soʻm', '.modal') && await sees(adm, '+10 000 ball', '.modal'), 'partial return: money really paid (470 000) and 10 000 points back'); await shot(adm, 'admin-1280-return'); await adm.keyboard.press('Escape'); await pause(400);
  await section(adm, 'Aksiyalar'); await tap(adm, 'Ballar', '[role=tab]'); await fill(adm, 'Mijozni qidirish', 'Dilnoza'); await until(adm, () => adm.$('.picker-list button')); await adm.$eval('.picker-list button', b => b.click()); check(await sees(adm, '10 000 ball', '.metrics'), 'points: staff see the same balance');
  await fill(adm, 'Tuzatish', '500'); await fill(adm, 'Sabab', 'Uzr sifatida'); await tap(adm, 'Tuzatishni yozish'); check(await sees(adm, '+500 ball', '.modal'), 'points: manual change asks for confirmation'); await tap(adm, 'Tasdiqlash', '.modal button'); check(await sees(adm, '10 500 ball', '.metrics'), 'points: written once, balance 10 500');
  await tap(adm, 'Hisobot', '[role=tab]'); check(await sees(adm, 'Sof savdo') && await sees(adm, 'foyda hisoblanmaydi'), 'figures: net sales, no profit claimed'); await shot(adm, 'admin-1280-stats'); await A.ctx.close();
  for (const [width, height, dark] of [[360, 740, true], [412, 915, false], [768, 1024, true]]) {
    const { page, ctx } = await open('/admin-app/', width, { height, store: { fayz_admin_theme: dark ? 'dark' : 'light' } }); await signIn(page, MANAGER); await section(page, 'Aksiyalar'); const list = await sees(page, 'Quloqchin haftaligi', '.promo-list'), p1 = await problems(page); await shot(page, `admin-${width}-${dark ? 'dark' : 'light'}-list`);
    await tap(page, 'Tahrirlash', '.promo-card button'); await pause(700); const p2 = await problems(page); await shot(page, `admin-${width}-${dark ? 'dark' : 'light'}-editor`); await page.keyboard.press('Escape'); await pause(300); await tap(page, 'Siyosat', '[role=tab]'); const ro = await sees(page, 'Siyosatni faqat doʻkon egasi oʻzgartiradi'), locked = await page.$eval('.policy-form', f => f.disabled), p3 = await problems(page);
    check(list && ro && locked && ![p1, p2, p3].some(p => p.wide || p.cut.length), `admin ${width}px ${dark ? 'dark' : 'light'}, manager: list, editor, read-only policy`, { list, ro, locked, p1, p2, p3 }); await ctx.close();
  }
  { const { page, ctx } = await open('/admin-app/', 390); await signIn(page, COURIER); check(!(await text(page)).includes('Aksiyalar'), 'courier: no promotion section'); await ctx.close(); }
  check(!errors.length, 'no page errors', errors);
} catch (e) { check(false, 'script completed', e?.stack || String(e)); }
finally {
  await browser?.close().catch(() => undefined); ui.close(); try { process.kill(-worker.pid); } catch { /* gone */ } rmSync(dir, { recursive: true, force: true });
  const failed = results.filter(r => r.startsWith('FAIL')).length; console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`); exitCode = failed ? 1 : 0;
}
process.exit(exitCode);
