// V2.0 Phase 09 — «Mijozlar» (admin PWA) and «Reklama xabarlari» (customer PWA) in the real bundles against an ISOLATED
// local Worker with synthetic data. Temporary browser profile; production is never contacted.
//   node scripts/build-pwa.mjs && node scripts/ui-qa/phase09-ui.mjs      Screenshots: artifacts/reports/phase09/ui
import puppeteer from 'puppeteer-core';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, request as proxyRequest } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PWA = path.join(ROOT, 'build/pwa'), WPORT = 8932, UPORT = 8931, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
if (!existsSync(path.join(PWA, 'admin-app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
if (await fetch(API + '/health').then(() => true, () => false)) throw new Error(`port ${WPORT} is in use`);
const OUT = path.join(ROOT, 'artifacts/reports/phase09/ui'); mkdirSync(OUT, { recursive: true });
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const MIME = { js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', json: 'application/json', webmanifest: 'application/manifest+json', html: 'text/html' };
const ui = createServer(async (req, res) => {
  const p = new URL(req.url, UI).pathname;
  for (const app of ['admin-app', 'app']) if (p.startsWith(`/${app}/`)) { const rel = p.endsWith('/') ? p + 'index.html' : p; try { const data = await readFile(path.resolve(PWA, '.' + rel)); res.writeHead(200, { 'Content-Type': MIME[rel.split('.').pop()] || 'application/octet-stream' }); return res.end(data); } catch { res.writeHead(404); return res.end(); } }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p09ui-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT), QA_FEATURE_PREVIEW: 'promotions,loyalty,crm' }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { if (await fetch(API + '/health').then(r => r.ok, () => false)) break; await pause(500); }
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null) }; };
const norm = s => s.replace(/[  \s]+/g, ' ');
const text = async (page, sel = 'body') => norm(await page.evaluate(s => document.querySelector(s)?.innerText || '', sel));
const until = async (page, fn, ms = 8000) => { for (let t = 0; t < ms; t += 200) { if (await fn()) return true; await pause(200); } return false; };
const sees = (page, want, sel) => until(page, async () => (await text(page, sel)).includes(want));
const tap = (page, label, sel = 'button') => page.evaluate((l, s) => { const e = [...document.querySelectorAll(s)].filter(x => x.offsetParent !== null && !x.disabled).find(x => (x.innerText || x.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().includes(l) || (x.getAttribute('aria-label') || '').includes(l)); if (!e) return false; e.click(); return true; }, label, sel);
const fill = async (page, label, value) => { const el = await page.evaluateHandle(l => { const f = [...document.querySelectorAll('.field')].filter(x => x.offsetParent !== null).find(x => x.querySelector('.field-label')?.textContent.startsWith(l)); return f?.querySelector('input,select,textarea') || null; }, label); const node = el.asElement(); if (!node) throw new Error('no field ' + label); if (await node.evaluate(e => e.tagName === 'SELECT')) await node.select(value); else { await node.click({ clickCount: 3 }); await page.keyboard.press('Backspace'); await node.type(value); } };
const problems = page => page.evaluate(() => { const wide = document.documentElement.scrollWidth > innerWidth + 1; const cut = [...document.querySelectorAll('.crm-row .num, .crm-row .badge, .crm-sum .num, .crm-actions .btn, .metric-value, .modal-foot .btn, .marketing-rows .info-row, .chip')].filter(e => e.offsetParent !== null).filter(e => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline'; }).map(e => e.textContent.slice(0, 40)); return { wide, cut }; });
const shot = async (page, name) => { await pause(300); await page.screenshot({ path: path.join(OUT, name + '.png') }); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const closeAll = async page => { for (let i = 0; i < 5 && await page.$('.modal'); i++) { await page.keyboard.press('Escape'); await pause(250); } };
let browser, exitCode = 0;
try {
  const pw = 'Phase09Ui-2026-check', mail = n => ({ email: `p09ui-${n}@example.invalid`, password: pw }), OWNER = mail('owner'), MANAGER = mail('manager'), LIMITED = mail('limited'), COURIER = mail('courier');
  await call('/admin/bootstrap', 'POST', OWNER); const owner = 'Bearer ' + (await call('/admin/login', 'POST', OWNER)).data.token, ids = {};
  for (const [n, who, role, name] of [['manager', MANAGER, 'manager', 'Nodira'], ['limited', LIMITED, 'manager', 'Sardor'], ['courier', COURIER, 'courier', 'Aziz']]) ids[n] = (await call('/admin/users', 'POST', { ...who, role, name, phone: '+998901112233' }, owner)).data.id;
  const cat = (await call('/admin/categories', 'POST', { name: 'Quloqchinlar', slug: 'quloqchinlar' }, owner)).data.id;
  const buds = (await call('/admin/products', 'POST', { name: 'Simsiz quloqchin Pro', slug: 'buds', description: 'Sinov', categoryId: cat, price: 200000, stock: 90, active: true, featured: true, images: [] }, owner)).data.id;
  await call('/admin/payment-settings', 'PUT', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'fixed', deliveryFee: 15000 }, owner);
  const register = async (phone, name) => { const otp = await call('/auth/otp', 'POST', { phone, purpose: 'register' }), r = (await call('/auth/register', 'POST', { phone, code: otp.data.devCode, password: 'Mijoz-parol-2026', name })).data; return { id: r.customer.id, phone, name, token: r.token, auth: 'Customer ' + r.token }; };
  const dil = await register('+998901230011', 'Dilnoza Karimova'), twin = await register('+998901230022', 'Dilnoza Karimova');
  // 23 more people straight into this run's own database file: the SMS limit (20 per hour and address) stays in force.
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'fayz-market', '--local', '--persist-to', path.join(dir, 'db'), '--command', `INSERT INTO customers(name,phone,phone_verified_at,created_at) VALUES ${Array.from({ length: 23 }, (_, i) => `('Sinov Mijoz ${i + 1}','+99890555${1000 + i}',CURRENT_TIMESTAMP,datetime('now','-1 day'))`).join(',')}`], { cwd: path.join(ROOT, 'apps/api'), stdio: 'ignore' });
  const place = async (who, quantity = 1) => (await call('/orders', 'POST', { customerName: who.name, phone: who.phone, address: 'Toshkent, Chilonzor 9', note: '', items: [{ productId: buds, quantity }] }, who.auth)).data.order;
  const finish = async id => { for (const st of ['confirmed', 'preparing', 'shipped', 'delivered']) await call(`/admin/orders/${id}/status`, 'PATCH', { status: st }, owner); await call(`/admin/orders/${id}/payment/confirm`, 'POST', {}, owner); };
  check(dil.token && twin.token && buds, 'seed: staff, two customers with one name, more customers, a product');
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || [`${process.env.HOME}/Desktop/Google Chrome.app`, '/Applications/Google Chrome.app'].find(existsSync) + '/Contents/MacOS/Google Chrome', headless: true, args: ['--no-first-run'] });
  const errors = [];
  const open = async (url, width, { height = 844, store = {} } = {}) => {
    const ctx = await browser.createBrowserContext(), page = await ctx.newPage(); page.on('pageerror', e => errors.push(`${url} ${width}: ${e.message}`));
    await page.setViewport({ width, height, isMobile: width < 700, hasTouch: width < 700 });
    await page.evaluateOnNewDocument(s => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, store);
    await page.goto(UI + url, { waitUntil: 'networkidle2' }); return { page, ctx };
  };
  const signIn = async (page, who) => { await page.type('input[type=email]', who.email); await page.type('input[type=password]', who.password); await tap(page, 'Kirish'); await until(page, async () => (await page.$('.shell, .courier-app, .side-nav')) !== null); await pause(1500); };
  const section = async (page, label) => { const ok = await page.evaluate(l => { const b = [...document.querySelectorAll('.side-nav button')].find(x => x.getAttribute('aria-label')?.startsWith(l)); b?.click(); return !!b; }, label); await pause(900); return ok; };
  const store = who => ({ fayz_customer_token: who.token, fayz_profile: JSON.stringify({ customerName: who.name, phone: who.phone, address: 'Toshkent, Chilonzor 9-mavze, 12-uy' }) });
  const find = async (page, q) => { await closeAll(page); await fill(page, 'Mijozni qidirish', q); await pause(900); };
  const openCard = async (page, phoneEnd) => { await page.evaluate(e => [...document.querySelectorAll('.crm-row')].find(x => x.innerText.replace(/\s/g, '').includes(e))?.click(), phoneEnd); await sees(page, 'Xaridlar tarixi', '.modal'); await pause(700); };
  const card = page => text(page, '.crm-card');

  // ================= Flag off =================
  { const { page, ctx } = await open('/admin-app/', 1280, { height: 900 }); await signIn(page, OWNER); check(!(await section(page, 'Mijozlar')), 'flag off: the owner has no «Mijozlar» section'); await ctx.close(); }
  { const { page, ctx } = await open('/app/', 390, { store: store(dil) }); await tap(page, 'Profil', '.tabbar button'); check(await sees(page, 'Maxfiylik') && !(await text(page)).includes('Reklama xabarlari'), 'flag off: the customer profile is unchanged'); await ctx.close(); }
  for (const f of ['promotions', 'loyalty', 'crm']) await call('/admin/features/' + f, 'PUT', { enabled: true }, owner);
  await call('/admin/commerce/policy', 'PUT', { approved: false, baseVersion: 0, config: { stacking: 'stack', promoWithAuto: true, bonusWithPromotions: true, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 100, earnWhen: 'delivered_paid', ttlDays: 0, maxRedeemBp: 5000, minOrderForRedeem: 0, tiers: [{ name: 'Standard', minSpent: 0, earnBp: 100 }] } } }, owner);
  const code = (await call('/admin/promotions', 'POST', { name: 'Yigirma ming', kind: 'fixed', target: 'cart', code: 'CRM20', stackable: true, rules: { value: 20000, scope: { type: 'all', ids: [] } } }, owner)).data.promotion; await call(`/admin/promotions/${code.id}/state`, 'POST', { action: 'enable', version: 1 }, owner);
  await call(`/admin/loyalty/customers/${dil.id}/adjust`, 'POST', { points: 10000, reason: 'Sinov uchun', requestId: randomUUID() }, owner);

  // ================= Owner: settings through the interface =================
  const A = await open('/admin-app/', 1280, { height: 900 }), adm = A.page; await signIn(adm, OWNER);
  check(await section(adm, 'Mijozlar') && await sees(adm, 'ta mijoz', '.crm-count') && await sees(adm, 'mezonlari hali belgilanmagan'), 'owner: the list opens and says that no segment is defined yet');
  check((await adm.$$('.crm-row')).length === 20 && await sees(adm, '1 / 2', '.crm-pages'), 'list: 20 per page, two pages', (await adm.$$('.crm-row')).length); await tap(adm, 'Keyingi', '.crm-pages button'); check(await sees(adm, '2 / 2', '.crm-pages') && await until(adm, async () => (await adm.$$('.crm-row')).length < 20), 'list: second page'); await shot(adm, 'admin-1280-list-first');
  await tap(adm, 'Sozlamalar', '[role=tab]'); check(await sees(adm, 'Segment mezonlari') && (await text(adm)).includes('Hali kiritilmagan') && (await adm.$$eval('.policy-form input.num, .policy-form input[inputmode=numeric]', l => l.every(i => !i.value || i.value === '0'))), 'settings: empty, no suggested business values');
  await fill(adm, 'Yangi mijoz', '30'); await fill(adm, 'Takroriy xaridor', '2'); await fill(adm, 'Anchadan beri', '60'); await adm.evaluate(() => [...document.querySelectorAll('.policy-form .wide')].find(x => x.innerText.includes('VIP'))?.querySelector('button.btn').click()); await pause(200);
  await (await adm.$('.crm-band input')).type('VIP'); await (await adm.$$('.crm-band input'))[1].type('300000'); await tap(adm, 'Mezonlarni saqlash'); check(await sees(adm, 'sinov qiymati sifatida saqlanadi', '.modal'), 'settings: saving asks first'); await shot(adm, 'admin-1280-settings'); await tap(adm, 'Saqlash', '.modal button'); await sees(adm, 'Mezonlar saqlandi');
  const cfg = (await call('/admin/crm/settings', 'GET', undefined, owner)).data.policy; check(cfg?.source === 'test' && same(cfg.config, { newDays: 30, repeatOrders: 2, frequent: null, dormantDays: 60, orderBands: [], spendBands: [{ name: 'VIP', min: 300000 }] }), 'settings: stored exactly as typed, marked as test values', cfg);
  const access = (who, label) => adm.evaluate((w, l) => { const f = [...document.querySelectorAll('.crm-access')].find(x => x.querySelector('legend').textContent === w), t = [...f.querySelectorAll('label.toggle')].find(x => x.innerText.includes(l)); t.querySelector('input').click(); }, who, label);
  await access('Nodira', 'Mijozlarni koʻrish'); await pause(700); await access('Nodira', 'Murojaatlar'); await pause(700); await access('Nodira', 'Ichki eslatmalar'); await pause(700);
  check(same((await call('/admin/crm/settings', 'GET', undefined, owner)).data.staff.map(s => [s.name, s.caps.sort()]), [['Nodira', ['cases', 'notes', 'view']], ['Sardor', []]]), 'settings: rights given to one manager only', (await call('/admin/crm/settings', 'GET', undefined, owner)).data.staff);
  await fill(adm, 'Matn (oʻzbekcha)', 'Fayz Market aksiya va yangiliklari haqida xabar olishga roziman. Istalgan payt bekor qilaman.'); await fill(adm, 'Matn (ruscha)', 'Согласен получать сообщения об акциях Fayz Market. Могу отказаться в любой момент.');
  await tap(adm, 'SMS', '.pick-chips .chip'); await tap(adm, 'Ilova bildirishnomasi', '.pick-chips .chip'); await tap(adm, 'Email', '.pick-chips .chip'); await tap(adm, 'Matnni saqlash'); await sees(adm, 'Mijozlar yangi matnni koʻradi', '.modal'); await tap(adm, 'Saqlash', '.modal button'); check(await sees(adm, 'Matn saqlandi'), 'settings: consent text saved'); await shot(adm, 'admin-1280-settings-text');

  // ================= Customer: consent =================
  const C = await open('/app/', 390, { store: store(dil) }), cus = C.page; await tap(cus, 'Profil', '.tabbar button'); check(await sees(cus, 'Reklama xabarlari'), 'customer: «Reklama xabarlari» in the profile'); await shot(cus, 'customer-390-profile'); await tap(cus, 'Reklama xabarlari', '.info-row, .row-card, button');
  check(await sees(cus, 'Istalgan payt bekor qilaman', '.sheet') && (await cus.$$eval('.marketing-rows input', l => l.length === 3 && l.every(i => !i.checked))), 'consent: the owner’s text, three channels, nothing ticked in advance');
  check(await cus.$$eval('.marketing-rows input', l => l[2].disabled) && await sees(cus, 'Avval emailni tasdiqlang', '.sheet'), 'consent: an unverified email cannot be ticked'); await shot(cus, 'customer-390-consent-empty');
  const toggle = n => cus.$$eval('.marketing-rows input', (l, i) => l[i].click(), n); await toggle(1); check(await sees(cus, 'Rozilik saqlandi', '.sheet') && await sees(cus, 'dan beri roziman', '.sheet'), 'consent: SMS agreed, date shown'); await shot(cus, 'customer-390-consent-on');
  check(same((await call('/customer/marketing', 'GET', undefined, dil.auth)).data.marketing.channels.map(c => c.granted), [false, true, false]), 'consent: only that channel on the server'); await cus.keyboard.press('Escape'); await pause(400);

  // ================= Promo order in the history =================
  await finish((await place(dil)).id);
  const product = (await call('/products/buds')).data.product; await cus.evaluate((id, p) => { localStorage.setItem('fayz_cart', JSON.stringify({ [id]: 1 })); localStorage.setItem('fayz_cart_products', JSON.stringify({ [id]: p })); }, buds, product); await cus.reload({ waitUntil: 'networkidle2' }); await tap(cus, 'Savat', '.tabbar button'); await cus.waitForSelector('.promo-code input');
  await cus.type('.promo-code input', 'crm20'); await tap(cus, 'Qoʻllash'); await sees(cus, 'Promokod qoʻllandi', '.promo-code'); await tap(cus, 'Hammasi', '.bonus-box button'); const sum = await until(cus, async () => (await text(cus, '.action-bar .action-meta')).includes('183 000')); await tap(cus, 'Buyurtma berish', '.action-bar button'); await sees(cus, 'Yakuniy jami', '.sheet'); await tap(cus, 'Buyurtmani yuborish', '.sheet button');
  const placed = await sees(cus, 'Buyurtma qabul qilindi'); check(sum && placed, 'customer: order with code and points for 183 000 (200 000 − 20 000 − 12 000 points + 15 000)', await text(cus, '.action-bar .action-meta'));
  const promo = (await call('/admin/orders', 'GET', undefined, owner)).data.orders[0];
  await adm.evaluate(() => scrollTo(0, document.body.scrollHeight)); await tap(adm, 'Mijozlar', '[role=tab]'); await sees(adm, 'ta mijoz', '.crm-count'); check(await adm.evaluate(() => scrollY) === 0, 'changing the tab from a long page starts at the top of the list'); await find(adm, 'Dilnoza'); check((await adm.$$('.crm-row')).length === 2, 'admin: the name finds two different people'); await find(adm, '901230011'); check(await until(adm, async () => (await adm.$$('.crm-row')).length === 1), 'admin: the number finds one'); await openCard(adm, '1230011'); let t = await card(adm);
  check(t.includes(promo.orderNumber) && t.includes('183 000 soʻm') && t.includes('promokod CRM20') && t.includes('chegirma 20 000 soʻm') && t.includes('ball 12 000 soʻm') && t.includes('hisobga kirmaydi'), 'card: the promo order with its real sum, code and points', t.slice(0, 900));
  const metric = label => adm.evaluate(l => [...document.querySelectorAll('.crm-card .metric')].find(x => x.innerText.includes(l))?.querySelector('.metric-value').innerText.replace(/\s+/g, ' ') || '', label).then(norm);
  check(await metric('Sof xaridlar') === '200 000 soʻm' && (await metric('Bonus balans')).startsWith('0 ball'), 'card: net purchases 200 000 (the finished order), all points used', [await metric('Sof xaridlar'), await metric('Bonus balans')]); check(t.includes('SMS') && t.includes('matn 1-versiya'), 'card: the consent given a minute ago, with its text version'); await shot(adm, 'admin-1280-card');
  await tap(adm, promo.orderNumber, '.crm-orders .link-btn'); const orderOnTop = await until(adm, () => adm.evaluate(n => { const m = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.modal'); return !!m && m.getAttribute('aria-label') === n; }, promo.orderNumber)); check(orderOnTop, 'card: the order opens above the card'); await shot(adm, 'admin-1280-order');
  await tap(adm, 'Bekor', '.status-actions .btn-danger'); await pause(500); await adm.evaluate(() => [...document.querySelectorAll('.modal-sm .modal-foot button, .modal .btn-danger-solid')].at(-1)?.click()); await until(adm, async () => (await call('/admin/orders/' + promo.id, 'GET', undefined, owner)).data.order.status === 'cancelled');
  const c1 = (await call('/admin/crm/customers/' + dil.id, 'GET', undefined, owner)).data; check(c1.stats.spent === 200000 && c1.stats.cancelled === 1 && c1.loyalty.balance === 12000, 'cancelled in the admin: net purchases unchanged, the 12 000 points are back', c1.stats);
  await closeAll(adm); await find(adm, '901230011'); await openCard(adm, '1230011'); t = await card(adm); check(t.includes('Bekor qilingan') && t.includes('bekor qilingan: 1') && (await metric('Bonus balans')).startsWith('12 000'), 'card after cancelling: status, counter and points'); await shot(adm, 'admin-1280-card-cancelled'); await closeAll(adm);
  const second = await place(dil); await finish(second.id); await find(adm, '901230011'); check(await sees(adm, '400 000 soʻm', '.crm-row') && await sees(adm, 'VIP', '.crm-row') && await sees(adm, 'Takroriy xaridor', '.crm-row'), 'second purchase: 400 000, now a repeat buyer and VIP');
  await call(`/admin/orders/${second.id}/refund`, 'POST', { reason: 'Mijoz bilan kelishildi' }, owner); await find(adm, 'x'); await find(adm, '901230011'); check(await sees(adm, '200 000 soʻm', '.crm-row') && !(await text(adm, '.crm-row')).includes('VIP'), 'refund: 200 000 again and no longer VIP', await text(adm, '.crm-row'));
  await finish((await place(dil)).id);

  // ================= Segment and personal offer =================
  await find(adm, ' '); await tap(adm, 'VIP', '.crm-segments .chip'); check(await sees(adm, '1 ta mijoz', '.crm-count') && (await text(adm, '.crm-list')).includes('Dilnoza Karimova'), 'segment «VIP»: exactly one customer'); await shot(adm, 'admin-1280-segment');
  await tap(adm, 'Segmentga taklif'); check(await sees(adm, 'Yangi aksiya', '.modal') && await sees(adm, 'Dilnoza Karimova', '.modal .pick-chip') && (await adm.$$eval('.modal select', l => l.some(s => s.value === 'customers'))), 'offer: the promotion editor opens with this segment’s customers'); await fill(adm, 'Promokod', 'VIP30'); await fill(adm, 'Turi', 'fixed'); await pause(200); await fill(adm, 'Chegirma summasi', '30000'); await shot(adm, 'admin-1280-offer'); await tap(adm, 'Saqlash', '.modal-foot button');
  const made = await until(adm, async () => (await call('/admin/promotions', 'GET', undefined, owner)).data.promotions.some(p => p.code === 'VIP30' && same(p.rules.customers, [dil.id]) && !p.enabled)); check(made, 'offer: saved for that customer, switched off, through the ordinary promotion engine', (await call('/admin/promotions', 'GET', undefined, owner)).data.promotions[0]);
  await closeAll(adm); await A.ctx.close();

  // ================= Manager with part of the rights =================
  const M = await open('/admin-app/', 1280, { height: 900 }), man = M.page; await signIn(man, MANAGER); check(await section(man, 'Mijozlar') && await sees(man, '••', '.crm-row') && !/\+998 ?\d\d ?\d/.test(await text(man, '.crm-list')), 'manager: sees the list, numbers are masked');
  check(!(await text(man, '[role=tablist]')).includes('Sozlamalar'), 'manager: no settings'); await find(man, '901230011'); await openCard(man, '0011'); t = await card(man); check(!t.includes(dil.phone) && t.includes('doʻkon egasining ruxsati kerak') && !(await text(man, '.modal-foot')).includes('Shaxsiy taklif'), 'manager: masked card, no offer button');
  await fill(man, 'Yangi eslatma', 'Kechqurun qoʻngʻiroq maʼqul'); await tap(man, 'Saqlash', '.crm-note button'); check(await sees(man, 'Nodira ·', '.crm-card'), 'manager: note saved with the author'); await tap(man, 'Murojaat', '.modal-foot button'); await pause(500); await fill(man, 'Turi', 'complaint'); await fill(man, 'Mavzu', 'Quti ezilgan holda keldi'); await fill(man, 'Buyurtma', String(promo.id)); await fill(man, 'Masʼul xodim', String(ids.manager)); await shot(man, 'admin-1280-case-new'); await man.evaluate(() => [...document.querySelectorAll('.modal')].at(-1).querySelector('.modal-foot .btn-primary').click());
  check(await sees(man, 'Izoh yoki natija'), 'case: opened and shown'); await fill(man, 'Izoh yoki natija', 'Yangi quti berildi'); await tap(man, 'Yopish', '.crm-actions button'); check(await until(man, async () => (await call('/admin/crm/cases?status=closed', 'GET', undefined, owner)).data.total === 1), 'case: closed with a result'); await pause(500); await shot(man, 'admin-1280-case-closed');
  await closeAll(man); await tap(man, 'Murojaatlar', '[role=tab]'); await tap(man, 'Yopilgan', '.chip'); check(await sees(man, 'Quti ezilgan holda keldi', '.crm-case'), 'case: stays in the closed list'); await M.ctx.close();

  // ================= Customer takes the consent back =================
  await cus.reload({ waitUntil: 'networkidle2' }); await tap(cus, 'Profil', '.tabbar button'); await sees(cus, 'Reklama xabarlari'); await tap(cus, 'Reklama xabarlari', '.info-row, .row-card, button'); await cus.waitForSelector('.marketing-rows input'); const queued = (await call('/admin/crm/marketing/candidates', 'POST', { campaign: 'ui-sinov', channel: 'sms', customerIds: [dil.id, twin.id] }, owner)).data; await toggle(1);
  check(await sees(cus, 'Reklama toʻxtatildi', '.sheet') && await sees(cus, 'da toʻxtatilgan', '.sheet'), 'consent: taken back with one tap'); await shot(cus, 'customer-390-consent-off'); const cand = (await call('/admin/crm/marketing/candidates?campaign=ui-sinov', 'GET', undefined, owner)).data.candidates; check(queued.queued === 1 && cand.length === 1 && cand[0].status === 'blocked', 'consent: the waiting synthetic message is blocked at once', cand);
  await cus.keyboard.press('Escape'); await C.ctx.close();

  // ================= Other roles =================
  { const { page, ctx } = await open('/admin-app/', 390); await signIn(page, LIMITED); check(!(await section(page, 'Mijozlar')) && await section(page, 'Buyurtmalar'), 'manager without rights: no «Mijozlar», orders as before'); await ctx.close(); }
  { const { page, ctx } = await open('/admin-app/', 390); await signIn(page, COURIER); check(!(await text(page)).includes('Mijozlar'), 'courier: no customer section'); await ctx.close(); }
  { const { page, ctx } = await open('/app/', 390); await tap(page, 'Profil', '.tabbar button'); await sees(page, 'Maxfiylik'); check(!(await text(page)).includes('Reklama xabarlari'), 'guest: no consent row without an account'); await ctx.close(); }

  // ================= Sizes =================
  for (const [width, height, theme, lang] of [[320, 640, 'black', 'ru'], [360, 740, 'yellow', 'uz'], [412, 915, 'black', 'uz'], [768, 1024, 'yellow', 'ru'], [1280, 900, 'black', 'uz']]) {
    const ru = lang === 'ru', { page, ctx } = await open('/app/', width, { height, store: { ...store(dil), fayz_theme: theme, fayz_theme_chosen: '1', fayz_lang: lang } }); await tap(page, ru ? 'Профиль' : 'Profil', '.tabbar button'); const row = ru ? 'Рекламные сообщения' : 'Reklama xabarlari', listed = await sees(page, row), p1 = await problems(page); await tap(page, row, '.info-row, .row-card, button');
    const ok = await sees(page, ru ? 'Согласен получать' : 'xabar olishga roziman', '.sheet') && await sees(page, ru ? 'Отключено' : 'da toʻxtatilgan', '.sheet'), p2 = await problems(page); await shot(page, `customer-${width}-${theme}-${lang}`); check(listed && ok && ![p1, p2].some(p => p.wide || p.cut.length), `customer ${width}px ${theme === 'black' ? 'dark' : 'light'} ${lang}: consent sheet complete`, { listed, ok, p1, p2 }); await ctx.close();
  }
  for (const [width, height, dark] of [[320, 640, false], [360, 740, true], [412, 915, false], [768, 1024, true], [1440, 900, true]]) {
    const { page, ctx } = await open('/admin-app/', width, { height, store: { fayz_admin_theme: dark ? 'dark' : 'light' } }), bad = {}; await signIn(page, OWNER); await section(page, 'Mijozlar'); const list = await sees(page, 'ta mijoz', '.crm-count'); await until(page, () => page.$('.crm-row')); bad.list = await problems(page); const tag = `admin-${width}-${dark ? 'dark' : 'light'}`; await shot(page, tag + '-list');
    await find(page, '901230011'); await openCard(page, '1230011'); const full = (await card(page)).includes('Reklama xabarlariga rozilik'); bad.card = await problems(page); await shot(page, tag + '-card'); await page.evaluate(() => document.querySelector('.crm-consent').scrollIntoView()); await shot(page, tag + '-card-2'); await closeAll(page);
    await tap(page, 'Sozlamalar', '[role=tab]'); const set = await sees(page, 'Menejerlar ruxsati'); bad.settings = await problems(page); await shot(page, tag + '-settings'); check(list && full && set && !Object.values(bad).some(p => p.wide || p.cut.length), `admin ${width}px ${dark ? 'dark' : 'light'}: list, card, settings fit`, bad); await ctx.close();
  }
  check(!errors.length, 'no page errors', errors);
} catch (e) { check(false, 'script completed', e?.stack || String(e)); }
finally {
  await browser?.close().catch(() => undefined); ui.close(); try { process.kill(-worker.pid); } catch { /* gone */ } rmSync(dir, { recursive: true, force: true });
  const failed = results.filter(r => r.startsWith('FAIL')).length; console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`); exitCode = failed ? 1 : 0;
}
process.exit(exitCode);
