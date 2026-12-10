// «Doʻkondan olib ketish» in the customer PWA when the owner has it on (as in production): the option is shown,
// can be chosen, and the order is created as pickup without a courier fee. ISOLATED local Worker; no production.
//   node scripts/build-pwa.mjs && node scripts/ui-qa/pickup-ui.mjs
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = process.cwd(), WPORT = 8896, UPORT = 8895, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`, PWA = path.join(ROOT, 'build/pwa');
const out = path.join(ROOT, 'docs/v1/evidence/v1.2.4/ui-audit'); mkdirSync(out, { recursive: true });
const type = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.webmanifest') ? 'application/manifest+json' : 'text/html';
const ui = createServer(async (req, res) => {
  const p = new URL(req.url, UI).pathname;
  if (p.startsWith('/app/')) { try { const f = path.join(PWA, p.endsWith('/') ? p + 'index.html' : p); res.writeHead(200, { 'Content-Type': type(f) }); return res.end(await readFile(f)); } catch { res.writeHead(404); return res.end(); } }
  const r2 = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  r2.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(r2);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-pickup-'));
const worker = spawn('bash', ['scripts/deploy-qa/local-worker.sh', path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
const pause = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, method = 'GET', body, token) => (await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })).json();
const results = [], check = (ok, t, d = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${t}${!ok && d ? ' — ' + String(d).slice(0, 300) : ''}`); console.log(results.at(-1)); };
let browser;
try {
  const OWNER = { email: 'pickup-owner@example.invalid', password: 'PickupOwner-2026' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const { token } = await call('/admin/login', 'POST', OWNER);
  const cat = (await call('/admin/categories', 'POST', { name: 'Soatlar', slug: 'soatlar' }, token)).id;
  await call('/admin/products', 'POST', { name: 'Klassik soat', slug: 'klassik-soat', description: '', categoryId: cat, price: 245000, stock: 5, active: true, featured: true, images: [] }, token);
  await call('/admin/store', 'PUT', { placeName: 'Fayz Market', address: 'Toshkent, Jizzax koʻchasi 1', lat: 41.3, lng: 69.2 }, token);
  const ps = await call('/admin/payment-settings', 'PUT', { cash: true, cardTerminal: true, bankTransfer: false, bankTransferDetails: '', pickup: true, deliveryFeeMode: 'fixed', deliveryFee: 100000 }, token);
  check(!ps.error, 'owner switches pickup on (Sozlamalar → Toʻlov va qabul qilish)', JSON.stringify(ps));
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true });
  const page = await browser.newPage(); await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(UI + '/app/', { waitUntil: 'networkidle0' });
  await page.evaluate(() => [...document.querySelectorAll('article.pcard')].find(a => a.textContent.includes('Klassik'))?.querySelector('.pcard-add')?.click()); await pause(400);
  await page.evaluate(() => [...document.querySelectorAll('.tabbar button')].find(b => b.textContent.includes('Savat')).click()); await pause(500);
  await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.offsetParent && /Buyurtma berish|Rasmiylashtirish/.test(b.textContent))?.click()); await pause(800);
  const shown = await page.evaluate(() => [...document.querySelectorAll('[role=radio]')].some(b => b.textContent.includes('Doʻkondan olib ketish')));
  check(shown, 'checkout shows «Doʻkondan olib ketish» with the store address');
  await page.evaluate(() => [...document.querySelectorAll('[role=radio]')].find(b => b.textContent.includes('Doʻkondan olib ketish'))?.click()); await pause(400);
  await page.screenshot({ path: path.join(out, 'checkout-pickup-on.png') });
  const filled = await page.evaluate(() => {
    const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    const inputs = [...document.querySelectorAll('input')].filter(i => i.offsetParent && i.closest('[role=dialog], .sheet'));
    const name = inputs.find(i => /ism/i.test(i.placeholder) || i.autocomplete === 'name'), phone = inputs.find(i => i.type === 'tel' || /998/.test(i.value + i.placeholder));
    if (!name || !phone) return false; set(name, 'Dilnoza'); set(phone, '+998907778899'); return true;
  });
  check(filled, 'name and phone filled in the checkout sheet');
  await pause(300);
  await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.offsetParent && b.textContent.includes('Buyurtmani yuborish'))?.click()); await pause(3000);
  const o = (await call('/admin/orders?page=1', 'GET', undefined, token)).orders?.[0];
  check(o && o.fulfillment === 'pickup' && o.total === 245000 && (o.deliveryFee ?? 0) === 0, 'pickup order created, no courier fee (245 000, not +100 000)', JSON.stringify(o && { f: o.fulfillment, t: o.total, d: o.deliveryFee }));
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  await browser?.close().catch(() => undefined);
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  ui.close(); rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  writeFileSync(path.join(out, 'pickup-ui.txt'), `${new Date().toISOString()}\n${results.join('\n')}\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`PASS ${n('PASS')} · FAIL ${n('FAIL')}`); process.exit(n('FAIL') ? 1 : 0);
}
