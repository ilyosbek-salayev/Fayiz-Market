// V2.0 Phase 04.1 — Admin daily-work tools in the real PWA bundle against an ISOLATED local Worker (synthetic data,
// production never contacted): dashboard priorities, product search/filter/sort, bulk + undo, quick price + undo,
// duplicate, stock undo, CSV export/import, order filters/search/sort, quick next step, cancel confirmation, universal
// search, keyboard shortcuts, notification history, staff/key confirmations, per-person workspace, roles, 360–1280 px.
//   node scripts/build-pwa.mjs && node scripts/ui-qa/phase041-ui.mjs      Screenshots: artifacts/reports/phase041/ui
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PWA = path.join(ROOT, 'build/pwa'), WPORT = 8912, UPORT = 8911, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
if (!existsSync(path.join(PWA, 'admin-app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
const OUT = path.join(ROOT, 'artifacts/reports/phase041/ui'); mkdirSync(OUT, { recursive: true });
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
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p041ui-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
const text = page => page.evaluate(() => document.body.innerText);
const clickText = (page, label, sel = 'button, a, [role=button]') => page.evaluate((l, s) => { const e = [...document.querySelectorAll(s)].find(x => x.offsetParent !== null && (x.innerText || x.textContent || '').trim().includes(l)); if (!e) return false; e.click(); return true; }, label, sel);
const rowButton = (page, rowText, title) => page.evaluate((t, b) => { const row = [...document.querySelectorAll('.table tbody tr')].find(r => r.textContent.includes(t)); const btn = row?.querySelector(`button[title="${b}"]`); if (!btn) return false; btn.click(); return true; }, rowText, title);
const setInput = (page, selector, value) => page.evaluate((s, v) => { const el = document.querySelector(s); const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); }, selector, value);
const hscroll = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const shot = async (page, name) => { await pause(350); await page.screenshot({ path: path.join(OUT, `${name}.png`) }); const wide = await hscroll(page); if (wide) check(false, `${name}: no sideways scrolling`); return wide; };
const product = async (id, auth) => (await call(`/admin/products/${id}`, 'GET', undefined, auth)).data.product;

let browser, exitCode = 0;
try {
  // ---------------- seed ----------------
  const OWNER = { email: 'p041-owner@example.invalid', password: 'Phase041Owner-2026-check' }, MANAGER = { email: 'p041-manager@example.invalid', password: 'Phase041Manager-2026-check' }, COURIER = { email: 'p041-courier@example.invalid', password: 'Phase041Courier-2026-check' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const owner = 'Bearer ' + (await call('/admin/login', 'POST', OWNER)).data.token;
  await call('/admin/users', 'POST', { ...MANAGER, role: 'manager', name: 'Menejer Nodira' }, owner);
  await call('/admin/users', 'POST', { ...COURIER, role: 'courier', name: 'Aziz Kuryer', phone: '+998901112233' }, owner);
  const cat = (await call('/admin/categories', 'POST', { name: 'Kabellar', slug: 'kabellar' }, owner)).data.id;
  const add = async (name, slug, price, stock, extra = {}) => (await call('/admin/products', 'POST', { name, slug, description: 'Sinov', categoryId: cat, price, stock, active: true, featured: false, images: [], ...extra }, owner)).data.id;
  const usb = await add('USB-C kabel', 'usb-c', 59000, 50), light = await add('Lightning kabel', 'lightning', 49000, 3), zaryad = await add('Zaryadlovchi', 'zaryad', 99000, 0);
  const quloq = await add('Quloqchin', 'quloqchin', 150000, 20), eski = await add('Eski quloqchin', 'eski', 10000, 9, { active: false });
  const gilof = await add('Gʻilof', 'gilof', 30000, 0, { options: [{ name: 'Rang', values: ['Qora', 'Oq'] }], variants: [{ options: { Rang: 'Qora' }, price: 30000, comparePrice: 0, stock: 2, image: '', active: true }, { options: { Rang: 'Oq' }, price: 32000, comparePrice: 0, stock: 0, image: '', active: true }] });
  const order = async (customerName, phone) => (await call('/orders', 'POST', { customerName, phone, address: 'Toshkent, Yunusobod 4-mavze, 17-uy', note: '', items: [{ productId: usb, quantity: 1 }] })).data.order;
  const o1 = await order('Dilnoza Karimova', '+998907778899'); await pause(1100);
  const o2 = await order('Sardor Aliyev', '+998901234567'); await pause(1100);
  const o3 = await order('Malika Yusupova', '+998935556677');
  check([usb, light, zaryad, quloq, eski, gilof, o1?.id, o2?.id, o3?.id].every(Boolean), 'seed: 6 products, 3 orders');

  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run'] });
  const errors = [];
  const open = async (width, height, { theme = 'light', ctx: given } = {}) => {
    const ctx = given || await browser.createBrowserContext();
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(`${width}: ${e.message}`));
    await page.setViewport({ width, height, isMobile: width < 800, hasTouch: width < 800 });
    await page.evaluateOnNewDocument(t => {
      localStorage.setItem('fayz_admin_theme', t);
      // Capture exported CSV text and the download name (the real <a download> click still happens).
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = blob => { blob.arrayBuffer().then(b => { const u = new Uint8Array(b); window.__bom = u[0] === 0xef && u[1] === 0xbb && u[2] === 0xbf; window.__csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(u); }); return create(blob); };
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { if (this.download) window.__download = this.download; return click.call(this); };
    }, theme);
    await page.goto(`${UI}/admin-app/`, { waitUntil: 'networkidle0' });
    return { page, ctx };
  };
  const login = async (page, who) => { await page.type('input[type=email]', who.email); await page.type('input[type=password]', who.password); await clickText(page, 'Kirish'); await pause(2500); };
  const nav = async (page, label) => { await page.evaluate(l => [...document.querySelectorAll('.side-nav button')].find(b => b.getAttribute('aria-label')?.startsWith(l))?.click(), label); await pause(1300); };
  const csv = async page => { for (let i = 0; i < 20; i++) { const v = await page.evaluate(() => window.__csv); if (v) { await page.evaluate(() => { window.__csv = ''; }); return v; } await pause(250); } return ''; };

  // ================= Owner, desktop 1280 =================
  {
    const { page, ctx } = await open(1280, 900);
    await login(page, OWNER);
    let t = await text(page);
    check(t.includes('Bugungi buyurtmalar summasi') && t.includes('Bugun tushgan pul') && t.includes('Bugun qaytarilgan pul') && /177\s000/.test(t.replace(/ | /g, ' ')), 'dashboard: «Bugungi buyurtmalar summasi» = today’s three orders (177 000 soʻm)', t.slice(0, 400));
    const attention = await page.$$eval('.attention .nav-row-card', rows => rows.map(r => r.innerText.replace(/\s+/g, ' ')));
    check(attention.length === 3 && /Tasdiqlanmagan buyurtmalar.*3/.test(attention[0]) && /Tugagan mahsulotlar.*1/.test(attention[1]) && /Kam qolgan mahsulotlar.*2/.test(attention[2]), 'dashboard «Diqqat talab qiladi»: new orders 3, out of stock 1, low stock 2 — most urgent first', JSON.stringify(attention));
    await shot(page, 'admin-1280-light--01-panel');
    await page.evaluate(() => [...document.querySelectorAll('.attention .nav-row-card')].find(r => r.innerText.includes('Kam qolgan'))?.click()); await pause(1500);
    t = await text(page);
    let rows = await page.$$eval('.table tbody tr', r => r.map(x => x.querySelector('strong')?.textContent));
    check(t.includes('Mahsulotlar') && rows.length === 2 && rows.includes('Lightning kabel') && rows.includes('Gʻilof') && await page.$eval('.chips-row .chip.active', e => e.textContent) === 'Kam qolgan', 'attention «Kam qolgan» opens products filtered to low stock', JSON.stringify(rows));
    check(t.includes('Kam qoldi'), 'low-stock badge «Kam qoldi» on the rows');
    await shot(page, 'admin-1280-light--02-kam-qolgan');
    // search / filter / sort
    await clickText(page, 'Hammasi', '.chips-row .chip'); await pause(900);
    await page.type('.search-input input', 'usb'); await pause(1300);
    rows = await page.$$eval('.table tbody tr', r => r.map(x => x.querySelector('strong')?.textContent));
    check(rows.join() === 'USB-C kabel', 'product search «usb» → 1 row', JSON.stringify(rows));
    await setInput(page, '.search-input input', ''); await pause(1200);
    await clickText(page, 'Yashirin', '.chips-row .chip'); await pause(1000);
    rows = await page.$$eval('.table tbody tr', r => r.map(x => x.querySelector('strong')?.textContent));
    check(rows.join() === 'Eski quloqchin', 'filter «Yashirin» → hidden product only', JSON.stringify(rows));
    await page.evaluate(() => [...document.querySelectorAll('.table tbody tr button[title="Koʻrsatish"]')][0]?.click()); await pause(1500);
    check((await product(eski, owner)).active === true, 'hidden row «Koʻrsatish» shows the product again');
    check(/Qaytarish/.test(await text(page)), 'show-again offers «Qaytarish»');
    await clickText(page, 'Qaytarish', '.undo-toast button'); await pause(1500);
    check((await product(eski, owner)).active === false, 'undo hides it again');
    await clickText(page, 'Hammasi', '.chips-row .chip'); await pause(900);
    await setInput(page, '.list-tools select', 'stock'); await pause(1200);
    rows = await page.$$eval('.table tbody tr', r => r.map(x => x.querySelector('strong')?.textContent));
    check(rows[0] === 'Zaryadlovchi' || rows[0] === 'Gʻilof' || rows[0] === 'Lightning kabel', 'sort «Avval qoldigʻi kamlari» puts empty/low stock first', JSON.stringify(rows));
    await setInput(page, '.list-tools select', 'newest'); await pause(1200);
    // bulk hide with confirmation and undo
    await page.evaluate(names => { for (const n of names) [...document.querySelectorAll('.table tbody tr')].find(r => r.textContent.includes(n))?.querySelector('input[type=checkbox]')?.click(); }, ['Quloqchin', 'Zaryadlovchi']); await pause(400);
    check(/2 ta tanlandi/.test(await text(page)), 'selecting two rows shows the bulk bar «2 ta tanlandi»');
    await shot(page, 'admin-1280-light--03-bulk');
    await clickText(page, 'Yashirish', '.bulk-bar button'); await pause(500);
    check(/2 ta mahsulotni yashirish/.test(await text(page)) && /Qaytarish/.test(await text(page)), 'bulk hide asks for confirmation first');
    await clickText(page, 'Yashirish', '.modal-foot button'); await pause(1800);
    const hid = [await product(quloq, owner), await product(zaryad, owner)];
    check(hid.every(p => !p.active), 'confirmed bulk hide: both hidden on the server');
    await clickText(page, 'Qaytarish', '.undo-toast button'); await pause(1800);
    check([await product(quloq, owner), await product(zaryad, owner)].every(p => p.active), '«Qaytarish» restores both');
    // quick price + undo
    check(await rowButton(page, 'USB-C kabel', 'Narx'), 'row action «Narx» exists for a product without variants');
    await pause(500);
    await page.evaluate(() => { const el = document.querySelector('.modal input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '61 000'); el.dispatchEvent(new Event('input', { bubbles: true })); }); await pause(200);
    await shot(page, 'admin-1280-light--04-narx');
    await clickText(page, 'Saqlash', '.modal-foot button'); await pause(1500);
    check((await product(usb, owner)).price === 61000, 'quick price saved (61 000)');
    await clickText(page, 'Qaytarish', '.undo-toast button'); await pause(1500);
    check((await product(usb, owner)).price === 59000, 'price undo restores 59 000');
    check(!(await page.evaluate(() => !![...document.querySelectorAll('.table tbody tr')].find(r => r.textContent.includes('Gʻilof'))?.querySelector('button[title="Narx"]'))), 'variant product has no quick price (variant prices stay in the form)');
    // stock + undo
    await rowButton(page, 'Quloqchin', 'Qoldiq'); await pause(500);
    await page.evaluate(() => { const els = document.querySelectorAll('.modal input.input'); const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }; set(els[0], '5'); set(els[1], 'Yangi partiya'); }); await pause(200);
    await clickText(page, 'Saqlash', '.modal-foot button'); await pause(1500);
    check((await product(quloq, owner)).stock === 25, 'stock +5 saved');
    await clickText(page, 'Qaytarish', '.undo-toast button'); await pause(1500);
    check((await product(quloq, owner)).stock === 20, 'stock undo writes −5 with a reason (back to 20)');
    // duplicate
    await rowButton(page, 'USB-C kabel', 'Nusxa olish'); await pause(1200);
    t = await page.$eval('.modal', e => e.innerText);
    const dupName = await page.$eval('.modal input.input', e => e.value);
    check(t.includes('Yangi mahsulot') && dupName === 'USB-C kabel (nusxa)', 'duplicate opens a new-product form prefilled «(nusxa)»', dupName);
    await clickText(page, 'Saqlash', '.modal-foot button'); await pause(1800);
    const dup = (await call('/admin/products?q=nusxa', 'GET', undefined, owner)).data.products[0];
    check(dup && dup.active === false && dup.stock === 0 && /^usb-c-nusxa-[a-z0-9]+$/.test(dup.slug) && dup.price === 59000, 'duplicate saved as a hidden draft: stock 0, unique slug, same price', JSON.stringify(dup).slice(0, 200));
    // export
    await clickText(page, 'Eksport', '.tool-acts button'); await pause(1500);
    const exported = await csv(page);
    const lines = exported.replace(/^﻿/, '').trim().split(/\r\n/);
    check(await page.evaluate(() => window.__bom) === true && lines[0] === 'id,nomi,slug,kategoriya,narx,chegirmagacha_narx,qoldiq,variantlar,faol,tanlangan' && lines.length === 8 && await page.evaluate(() => /^fayz-mahsulotlar-\d{4}-\d{2}-\d{2}\.csv$/.test(window.__download || '')), 'product CSV export: BOM, header, 7 products, dated file name', lines[0] + ' / ' + lines.length);
    // import: one price change, one stock change, a variant product and an unknown id
    const importFile = path.join(dir, 'import.csv');
    writeFileSync(importFile, `id;nomi;narx;qoldiq\n${usb};USB-C kabel;"58 000";50\n${light};Lightning kabel;49000;10\n${gilof};Gʻilof;1;1\n99999;Yoʻq;1;1\n`);
    await clickText(page, 'Import', '.tool-acts button'); await pause(600);
    const fileInput = await page.$('.modal input[type=file]'); await fileInput.uploadFile(importFile); await pause(2500);
    t = await page.$eval('.modal', e => e.innerText);
    check(/2 ta oʻzgarish/.test(t) && /2 ta qator qoʻllanmaydi/.test(t) && t.includes('Variantli mahsulot') && t.includes('Bunday id li mahsulot yoʻq'), 'import preview: 2 changes, variant + unknown rows explained, nothing applied yet', t.slice(0, 300));
    check((await product(usb, owner)).price === 59000, 'preview does not change data');
    await shot(page, 'admin-1280-light--05-import');
    await clickText(page, 'ta oʻzgarishni qoʻllash', '.modal-foot button'); await pause(3000);
    check((await product(usb, owner)).price === 58000 && (await product(light, owner)).stock === 10 && (await product(gilof, owner)).price === 30000, 'import applied: price 58 000, stock 10; variant product untouched');
    await clickText(page, 'Yopish', '.modal-foot button'); await pause(800);
    await call(`/admin/products/${usb}/price`, 'PATCH', { price: 59000 }, owner);

    // ---------- Orders ----------
    await nav(page, 'Buyurtmalar');
    t = await text(page);
    check(['Raqam va sana', 'Keyingi amal'].every(s => t.includes(s)), 'orders table: number+date and next-action columns');
    const fits = await page.$eval('.orders-table', tb => { const wrap = tb.closest('.table-wrap'); return wrap.scrollWidth <= wrap.clientWidth + 1; });
    check(fits, 'orders table fits at 1280 (no hidden column)');
    await setInput(page, '.list-tools select', 'new'); await pause(1200);
    check((await page.$$('.orders-table tbody tr')).length === 3, 'status filter «Yangi» → 3');
    await page.type('.search-input input', 'Sardor'); await pause(1300);
    rows = await page.$$eval('.orders-table tbody tr', r => r.map(x => x.innerText));
    check(rows.length === 1 && rows[0].includes(o2.orderNumber), 'order search by customer name', JSON.stringify(rows));
    await setInput(page, '.search-input input', ''); await pause(1200);
    await setInput(page, '.list-tools select:nth-of-type(2)', 'oldest'); await pause(1200);
    rows = await page.$$eval('.orders-table tbody tr', r => r.map(x => x.innerText));
    check(rows[0]?.includes(o1.orderNumber), 'sort «Avval eskilari» puts the oldest order first (queue)', rows[0]);
    await page.evaluate(n => [...document.querySelectorAll('.orders-table tbody tr')].find(r => r.innerText.includes(n))?.querySelector('.btn-primary')?.click(), o1.orderNumber); await pause(1600);
    let st = (await call(`/admin/orders/${o1.id}`, 'GET', undefined, owner)).data.order.status;
    check(st === 'confirmed', 'row «Qabul qilish» confirms (same PATCH rule)', st);
    await setInput(page, '.list-tools select', ''); await pause(1200);
    const nextLabel = await page.evaluate(n => [...document.querySelectorAll('.orders-table tbody tr')].find(r => r.innerText.includes(n))?.querySelector('.btn-primary')?.innerText, o1.orderNumber);
    check(nextLabel === 'Tayyorlash', 'confirmed order shows the next step «Tayyorlash»', nextLabel);
    await page.evaluate(n => [...document.querySelectorAll('.orders-table tbody tr')].find(r => r.innerText.includes(n))?.querySelector('.btn-primary')?.click(), o1.orderNumber); await pause(1600);
    st = (await call(`/admin/orders/${o1.id}`, 'GET', undefined, owner)).data.order.status;
    check(st === 'preparing', 'row «Tayyorlash» → preparing', st);
    await shot(page, 'admin-1280-light--06-buyurtmalar');
    // cancel needs confirmation
    await page.evaluate(n => [...document.querySelectorAll('.orders-table tbody tr')].find(r => r.innerText.includes(n))?.click(), o3.orderNumber); await page.waitForSelector('.modal'); await pause(800);
    await clickText(page, 'Bekor qilingan', '.status-actions button'); await pause(500);
    t = await text(page);
    check(t.includes('Buyurtmani bekor qilish') && t.includes('qaytib boʻlmaydi'), 'cancel asks for confirmation and says it cannot be undone');
    await clickText(page, 'Orqaga', '.modal-foot button'); await pause(600);
    check((await call(`/admin/orders/${o3.id}`, 'GET', undefined, owner)).data.order.status === 'new', '«Orqaga» keeps the order unchanged');
    await page.keyboard.press('Escape'); await pause(600);
    // export (owner) — current filter
    await clickText(page, 'Eksport', '.tool-acts button'); await pause(1500);
    const orderCsv = (await csv(page)).replace(/^﻿/, '').trim().split(/\r\n/);
    check(orderCsv[0].startsWith('raqam,sana,xaridor,telefon,holat') && orderCsv.length === 4 && orderCsv.some(l => l.includes("'+998907778899")), 'order CSV export: header, 3 orders, phone protected from formulas', orderCsv.join(' | ').slice(0, 300));
    // ---------- universal search + shortcuts ----------
    await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control'); await pause(500);
    check(!!(await page.$('.gsearch')), 'Ctrl+K opens universal search');
    await page.type('.gsearch input', o2.orderNumber.slice(-6)); await pause(1500);
    t = await page.$eval('.modal', e => e.innerText);
    check(t.includes(o2.orderNumber), 'search finds the order by part of its number', t.slice(0, 200));
    await shot(page, 'admin-1280-light--07-qidiruv');
    await page.keyboard.press('Enter'); await pause(1500);
    check((await page.$eval('.modal h2', e => e.textContent)) === o2.orderNumber, 'Enter opens the found order');
    await page.bringToFront();
    await page.keyboard.press('Escape'); await page.waitForSelector('.modal', { hidden:true });
    await page.keyboard.press('/'); await page.waitForSelector('.gsearch input', { visible:true });
    await page.type('.gsearch input', 'sozla'); await pause(900);
    await page.keyboard.press('Enter'); await pause(1500);
    check((await page.$eval('.page-head h1', e => e.textContent)) === 'Sozlamalar', '«/» + «sozla» + Enter opens Sozlamalar (section result)');
    await page.keyboard.press('g'); await page.keyboard.press('o'); await pause(1300);
    check((await page.$eval('.page-head h1', e => e.textContent)) === 'Buyurtmalar', 'shortcut G then O → Buyurtmalar');
    await page.focus('.search-input input'); await page.keyboard.press('g'); await page.keyboard.press('p'); await pause(800);
    check((await page.$eval('.page-head h1', e => e.textContent)) === 'Buyurtmalar' && (await page.$eval('.search-input input', e => e.value)) === 'gp', 'typing in a field never triggers shortcuts');
    await setInput(page, '.search-input input', ''); await page.evaluate(() => document.activeElement.blur()); await pause(1000);
    await page.keyboard.press('?'); await pause(500);
    t = await text(page);
    check(t.includes('Klaviatura yorliqlari') && t.includes('Yangi mahsulot'), '«?» opens the shortcut list');
    await shot(page, 'admin-1280-light--08-yorliqlar');
    await page.keyboard.press('Escape'); await pause(400);
    // ---------- notification history ----------
    await page.evaluate(() => document.querySelector('.bell-btn').click()); await pause(1500);
    t = await page.$eval('.modal', e => e.innerText);
    check(t.includes('Tarix') && /3 ta oʻqilmagan/.test(t) && (t.match(/Yangi buyurtma/g) || []).length >= 3, 'notification history: 3 new-order notices, unread count', t.slice(0, 400));
    await shot(page, 'admin-1280-light--09-bildirishnomalar');
    await clickText(page, 'Kuryer', '.notice-center .chip'); await pause(300);
    check((await page.$eval('.modal', e => e.innerText)).includes('Bu boʻlimda xabar yoʻq'), 'filter «Kuryer»: honest empty state');
    await clickText(page, 'Hammasi oʻqildi', '.notice-center button'); await pause(300);
    check(!/oʻqilmagan/.test(await page.$eval('.notice-center h3', e => e.innerText)), '«Hammasi oʻqildi» clears unread on this device');
    await page.keyboard.press('Escape'); await pause(400);
    // ---------- staff + integration confirmations ----------
    await nav(page, 'Xodimlar');
    await page.evaluate(() => [...document.querySelectorAll('.rows li')].find(li => li.textContent.includes('Menejer Nodira'))?.querySelector('button.act-danger')?.click()); await pause(500);
    t = await text(page);
    check(t.includes('Xodimni oʻchirish') && t.includes('kira olmaydi'), 'disabling a staff member asks first');
    await clickText(page, 'Bekor qilish', '.modal-foot button'); await pause(500);
    check((await call('/admin/users', 'GET', undefined, owner)).data.users.find(u => u.email === MANAGER.email)?.active === 1, 'cancel keeps the staff member active');
    await call('/admin/integrations/routing/secrets', 'PUT', { ORS_API_KEY: 'test-key-not-real-0123456789' }, owner);
    await nav(page, 'Integratsiyalar');
    await page.evaluate(() => [...document.querySelectorAll('button, [role=button]')].find(b => b.textContent.includes('Marshrut'))?.click()); await pause(900);
    const removeAsked = await page.evaluate(() => { const b = [...document.querySelectorAll('.modal .link-btn.danger-text')].find(x => x.textContent.includes('Oʻchirish')); if (!b) return 'no button'; b.click(); return 'ok'; }); await pause(400);
    t = await page.$eval('.modal', e => e.innerText).catch(() => '');
    check(removeAsked === 'ok' && t.includes('integratsiya ishlamay qoladi') && t.includes('Ha, oʻchirish'), 'deleting an integration key asks inline first', removeAsked);
    await clickText(page, 'Yoʻq', '.modal .inline-confirm button'); await pause(300);
    await page.keyboard.press('Escape'); await pause(400);
    // ---------- workspace: filters come back after a reload ----------
    await nav(page, 'Mahsulotlar'); await clickText(page, 'Tugagan', '.chips-row .chip'); await pause(1000);
    await page.reload({ waitUntil: 'networkidle0' }); await pause(2500);
    check((await page.$eval('.page-head h1', e => e.textContent)) === 'Mahsulotlar' && (await page.$eval('.chips-row .chip.active', e => e.textContent)) === 'Tugagan', 'workspace: last section and filter return after reload (this person, this device)');
    await clickText(page, 'Hammasi', '.chips-row .chip'); await pause(800);
    await shot(page, 'admin-1280-light--10-mahsulotlar');
    await ctx.close();
  }

  // ================= Desktop 1024 + dark =================
  for (const [w, theme] of [[1024, 'light'], [1280, 'dark']]) {
    const { page, ctx } = await open(w, 800, { theme });
    await login(page, OWNER);
    await shot(page, `admin-${w}-${theme}--01-panel`);
    await nav(page, 'Buyurtmalar');
    const fit = await page.$eval('.orders-table', tb => { const wrap = tb.closest('.table-wrap'); return [wrap.scrollWidth, wrap.clientWidth, ...[...tb.querySelectorAll('thead th')].map(th => Math.round(th.getBoundingClientRect().width))]; });
    check(fit[0] <= fit[1] + 1, `orders table at ${w} ${theme}: every column visible`, JSON.stringify(fit));
    await shot(page, `admin-${w}-${theme}--06-buyurtmalar`);
    await nav(page, 'Mahsulotlar');
    const acts = await page.$$eval('.table .act', b => b.map(x => { const r = x.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
    check(acts.length > 0 && acts.every(([bw, bh]) => bw >= 40 && bh >= 40), `product row actions ≥ 40 × 40 at ${w}`, JSON.stringify(acts.slice(0, 4)));
    await shot(page, `admin-${w}-${theme}--10-mahsulotlar`);
    const rail = await page.evaluate(() => { const side = document.querySelector('.sidebar'); const out = document.querySelector('.side-foot .btn-quiet'); out.scrollIntoView({ block: 'nearest' }); const r = out.getBoundingClientRect(); return [Math.round(r.bottom), innerHeight, side.scrollHeight > side.clientHeight ? 'scrolls' : 'fits']; });
    check(rail[0] <= rail[1], `desktop rail at ${w}×800: «Hisobdan chiqish» reachable (${rail[2]})`, JSON.stringify(rail));
    await ctx.close();
  }

  // ================= Phone 390 / 360, light + dark =================
  for (const [w, h, theme] of [[390, 844, 'light'], [360, 740, 'light'], [390, 844, 'dark']]) {
    const tag = `admin-${w}-${theme}`;
    const { page, ctx } = await open(w, h, { theme });
    await login(page, OWNER);
    await shot(page, `${tag}--01-panel`);
    await page.evaluate(() => [...document.querySelectorAll('.adm-tabs button')][1].click()); await pause(1500);
    await shot(page, `${tag}--06-buyurtmalar`);
    const tools = await page.$$eval('.list-tools .input', els => els.map(e => Math.round(e.getBoundingClientRect().height)));
    check(tools.every(hh => hh >= 44), `${tag}: order search/filter controls ≥ 44 px`, JSON.stringify(tools));
    await page.evaluate(() => document.querySelector('.search-btn').click()); await pause(500);
    check(!!(await page.$('.gsearch')), `${tag}: search button opens universal search`);
    await page.keyboard.press('Escape'); await pause(400);
    await page.evaluate(() => document.querySelector('.menu-btn').click()); await pause(500);
    await page.evaluate(() => [...document.querySelectorAll('.sidebar.open .side-nav button')].find(b => b.textContent.includes('Mahsulotlar'))?.click()); await pause(1500);
    const cardActs = await page.$$eval('.m-card .acts-grid .act', b => b.map(x => Math.round(x.getBoundingClientRect().height)));
    check(cardActs.length > 0 && cardActs.every(hh => hh >= 44), `${tag}: product card actions ≥ 44 px`, JSON.stringify(cardActs.slice(0, 5)));
    await page.evaluate(() => document.querySelector('.m-card .card-check input').click()); await pause(400);
    check(/1 ta tanlandi/.test(await text(page)), `${tag}: card checkbox selects for bulk actions`);
    await shot(page, `${tag}--10-mahsulotlar`);
    if (w === 390 && theme === 'light') {
      await page.evaluate(() => document.querySelector('.menu-btn').click()); await pause(500);
      await page.evaluate(() => [...document.querySelectorAll('.sidebar.open .side-nav button')].find(b => b.textContent.includes('Statistika'))?.click()); await pause(1800);
      const chips = await page.$$eval('.an-toolbar .chip', c => c.map(x => { const r = x.getBoundingClientRect(); return r.right <= innerWidth && r.left >= 0; }));
      check(chips.length === 7 && chips.every(Boolean), 'analytics periods all visible on a 390 px phone (incl. «Shu yil», «Oraliq»)', JSON.stringify(chips));
      await shot(page, `${tag}--03-statistika`);
    }
    await ctx.close();
  }

  // ================= Manager and courier roles =================
  {
    const { page, ctx } = await open(1280, 900);
    await login(page, MANAGER);
    await nav(page, 'Buyurtmalar');
    check(!(await page.$('.tool-acts')), 'manager: no order export (customer phones stay with the owner)');
    await nav(page, 'Mahsulotlar');
    check(!!(await page.$('.tool-acts')) && (await page.$$('.table tbody input[type=checkbox]')).length > 0, 'manager: product export/import and bulk selection available');
    check(!(await page.$$eval('.side-nav button', b => b.map(x => x.getAttribute('aria-label')))).some(l => /Xodimlar|Integratsiyalar/.test(l || '')), 'manager: no Xodimlar / Integratsiyalar');
    await page.keyboard.press('g'); await page.keyboard.press('s'); await pause(1200);
    check((await page.$eval('.page-head h1', e => e.textContent)) === 'Sozlamalar', 'manager: shortcuts work for allowed sections');
    await ctx.close();
  }
  {
    const { page, ctx } = await open(390, 844);
    await login(page, COURIER);
    check((await text(page)).includes('Kuryer paneli') && !(await page.$('.search-btn')) && !(await page.$('.adm-tabs:not(.courier-tabs)')), 'courier: courier app only, no admin search or owner menu');
    await page.keyboard.press('/'); await pause(300);
    check(!(await page.$('.gsearch')), 'courier: «/» does nothing');
    await ctx.close();
  }
  check(!errors.length, 'no JavaScript errors', errors.join(' | '));
} catch (e) {
  check(false, 'phase 04.1 UI run completed', e?.stack || e);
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
