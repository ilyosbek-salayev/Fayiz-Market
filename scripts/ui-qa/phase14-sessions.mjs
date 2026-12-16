// V2.0 Phase 14 — how many Worker requests and D1 rows the REAL apps cause: the shipped bundles in Chrome with a temporary
// profile against an isolated local Worker with a synthetic shop. Real clock, nothing simulated.
//   node scripts/build-pwa.mjs && node scripts/ui-qa/phase14-sessions.mjs --label after      (MEASURE_ROOT = another checkout)
// Output: artifacts/reports/phase14/sessions-<label>.json
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PASSWORD, pause, register, seedShop, serveApps, startWorker } from '../ops/measure/lib.mjs';

const label = process.argv[process.argv.indexOf('--label') + 1] || 'run', OUT = path.join(new URL('../..', import.meta.url).pathname, 'artifacts/reports/phase14'); mkdirSync(OUT, { recursive: true });
const w = await startWorker({ port: Number(process.env.QA_PORT || 8943) }), { API, call } = w, web = await serveApps(API, Number(process.env.UI_PORT || 8942)), result = {}; let version = '';
const alive = new Set();
const until = async (fn, ms = 10_000) => { for (let t = 0; t < ms; t += 200) { if (await fn()) return true; await pause(200); } return false; };
try {
  const s = await seedShop(w, { pictures: 500 }), { owner } = s; // one picture per product, as in a real shop
  for (let i = 0; i < 8; i++) await call('/products?q=soat&minPrice=' + (9000 + i)); // the search index is built once, before anything is counted
  // A browser of its own for every person, so one that macOS closes cannot spoil the next measurement.
  const person = async () => { const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || [`${process.env.HOME}/Desktop/Google Chrome.app`, '/Applications/Google Chrome.app'].find(existsSync) + '/Contents/MacOS/Google Chrome', headless: true, args: ['--no-first-run'] }); alive.add(b); version = await b.version(); return { b, close: async () => { alive.delete(b); await b.close(); } }; };
  const open = async (url, width, store = {}, ctx) => {
    ctx ||= await person(); const page = await ctx.b.newPage(); await page.setViewport({ width, height: width < 700 ? 844 : 900, isMobile: width < 700, hasTouch: width < 700 });
    const cdp = await page.createCDPSession(); await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await page.evaluateOnNewDocument(x => { for (const [k, v] of Object.entries(x)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, store);
    await page.goto(web.UI + url, { waitUntil: 'networkidle2' }); return { page, ctx };
  };
  const take = async (name, note) => { await pause(1500); const m = await w.measured(); const routes = Object.fromEntries(Object.entries(m.routes).sort((a, b) => b[1].requests - a[1].requests).map(([k, v]) => [k, { n: v.requests, read: v.read, written: v.written }])); result[name] = { note, requests: m.total.requests, statements: m.total.statements, read: m.total.read, written: m.total.written, r2b: m.total.r2b, hub: m.hub, routes }; console.log(`${name}: ${m.total.requests} requests, ${m.total.read} rows read, ${m.total.written} written, ${m.total.r2b} R2 reads, hub ${m.hub.requests}\n   ${Object.entries(routes).slice(0, 12).map(([k, v]) => `${k} ${v.n}`).join(' · ')}`); };
  const tab = (page, label) => page.evaluate(l => [...document.querySelectorAll('.tabbar button')].find(b => b.innerText.includes(l))?.click(), label);
  const scroll = async (page, times) => { for (let i = 0; i < times; i++) { await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pause(900); } };
  const profile = { fayz_profile: JSON.stringify({ customerName: 'Mehmon Sinov', phone: '+998901230000', address: 'Urganch, Sinov koʻchasi, 12-uy' }) };

  // 1. A first visit: home, two more catalogue pages, a search, three products.
  await w.measured(); const shop = await open('/app/', 390, profile), page = shop.page;
  await tab(page, 'Katalog'); await until(() => page.$('.pcard')); await scroll(page, 2); await take('firstVisitCatalog', 'birinchi kirish: bosh sahifa, katalog, yana 2 sahifa');
  await page.evaluate(() => window.scrollTo(0, 0)); await page.focus('input[type=search]'); await page.type('input[type=search]', 'quloqchin', { delay: 140 }); await until(() => page.$('.pcard')); await take('search', 'bitta soʻz terildi');
  for (let i = 0; i < 3; i++) { await page.evaluate(n => document.querySelectorAll('.pcard')[n]?.querySelector('a,button,img')?.click(), i); await pause(1800); await page.evaluate(() => history.back()); await pause(700); }
  await take('threeProducts', '3 ta mahsulot ochildi');
  // 2. The same person again: what the phone still has to ask for.
  await page.close(); const again = await open('/app/', 390, {}, shop.ctx); await tab(again.page, 'Katalog'); await until(() => again.page.$('.pcard')); await scroll(again.page, 2); await take('secondVisitCatalog', 'shu qurilmada ikkinchi kirish, xuddi shu yoʻl'); await shop.ctx.close();

  // 3. A guest with six finished orders and one open order leaves the app open for 100 seconds.
  const saved = []; for (let i = 0; i < 7; i++) { const r = await call('/orders', { method: 'POST', body: { customerName: 'Mehmon Sinov', phone: '+998901230000', address: 'Urganch, Sinov koʻchasi, 12-uy', items: [{ productId: 10 + i, quantity: 1 }], paymentMethod: 'cash' } }); saved.push({ ...r.data.order, paymentMethod: 'cash' }); }
  w.sqlFile(['confirmed', 'preparing', 'shipped', 'delivered'].map(x => `UPDATE orders SET status='${x}' WHERE id IN (${saved.slice(0, 6).map(o => o.id).join(',')});`).join('\n'));
  const guest = await open('/app/', 390, { ...profile, fayz_orders: JSON.stringify([...saved].reverse()) }); await pause(2000); await w.measured(); await pause(100_000); await take('guestIdle100s', 'mehmon: 6 ta yakunlangan + 1 ta faol buyurtma, ilova 100 s ochiq'); await guest.ctx.close();
  // 4. The same for a signed-in customer (orders on the account and on this phone).
  const ali = await register(w, '+998901234567'); const own = []; for (let i = 0; i < 7; i++) { const r = await call('/orders', { method: 'POST', auth: ali.auth, body: { customerName: 'Ali Sinov', phone: ali.phone, address: 'Urganch, Sinov koʻchasi, 14-uy', items: [{ productId: 30 + i, quantity: 1 }], paymentMethod: 'cash' } }); own.push({ ...r.data.order, paymentMethod: 'cash' }); }
  w.sqlFile(['confirmed', 'preparing', 'shipped', 'delivered'].map(x => `UPDATE orders SET status='${x}' WHERE id IN (${own.slice(0, 6).map(o => o.id).join(',')});`).join('\n'));
  const signed = await open('/app/', 390, { ...profile, fayz_customer_token: ali.auth.slice(9), fayz_orders: JSON.stringify([...own].reverse()) }); await pause(2000); await w.measured(); await pause(100_000); await take('customerIdle100s', 'kirgan mijoz: 6 ta yakunlangan + 1 ta faol buyurtma, 100 s ochiq'); await signed.ctx.close();

  // 5. Owner's dashboard: 130 quiet seconds, then five changes made by somebody else.
  const typeIn = async (p, who) => { await until(() => p.$('input[type=email]')); await p.type('input[type=email]', `p14-${who}@example.invalid`); await p.type('input[type=password]', PASSWORD); await p.evaluate(() => [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Kirish')?.click()); };
  await w.measured(); const desk = await open('/admin-app/', 1280); await typeIn(desk.page, 'owner'); await until(() => desk.page.$('.side-nav')); await pause(3000); await take('adminOpen', 'egasi: kirish va Panel');
  await pause(130_000); await take('adminQuiet130s', 'Panel ochiq, oʻzgarish yoʻq, 130 s');
  const manager = s.manager, change = async () => { for (const [i, st] of [[0, 'confirmed'], [1, 'confirmed'], [0, 'preparing'], [1, 'preparing'], [2, 'confirmed']]) { await call(`/admin/orders/${extra[i]}/status`, { method: 'PATCH', auth: manager, body: { status: st } }); await pause(6000); } };
  const extra = []; const more = async () => { extra.length = 0; for (let i = 0; i < 3; i++) extra.push((await call('/orders', { method: 'POST', body: { customerName: 'Sinov', phone: '+99890123000' + i, address: 'Urganch, Sinov 1-uy', items: [{ productId: 50 + i, quantity: 1 }], paymentMethod: 'cash' } })).data.order.id); await pause(4000); };
  await more(); await w.measured(); await change(); await take('adminFiveSignals', 'Panel ochiq, boshqa xodim 5 ta oʻzgarish qildi (30 s)');
  await desk.page.evaluate(() => [...document.querySelectorAll('.side-nav button')].find(b => b.innerText.includes('Savdo va tushum'))?.click()); await pause(3000); await more(); await w.measured(); await change(); await take('financeFiveSignals', '«Savdo va tushum» ochiq, 5 ta oʻzgarish'); await desk.ctx.close();

  // 6. Courier: one accepted delivery, the app open with a healthy socket.
  const job = extra[2]; await call(`/admin/orders/${job}/status`, { method: 'PATCH', auth: owner, body: { status: 'preparing' } }); await call(`/admin/orders/${job}/assign`, { method: 'POST', auth: owner, body: { courierId: s.staffId.courier } });
  const bike = await open('/admin-app/', 390); await typeIn(bike.page, 'courier'); await pause(5000); await w.measured(); await pause(100_000); await take('courierIdle100s', 'kuryer ilovasi ochiq, 100 s');
  await more(); await pause(6000); await w.measured(); await change(); await take('courierFiveForeign', 'kuryer ilovasi ochiq, BOSHQA buyurtmalarda 5 ta oʻzgarish'); await bike.ctx.close();
  writeFileSync(path.join(OUT, `sessions-${label}.json`), JSON.stringify({ label, at: new Date().toISOString(), chrome: version, result }, null, 1));
} catch (e) { console.error(e); process.exitCode = 1; } finally { for (const b of alive) await b.close().catch(() => undefined); web.close(); await w.stop(); }
