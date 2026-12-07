// «Biz haqimizda» UI check: admin editor (desktop width) → customer Profil → Biz haqimizda (phone width, light/dark,
// offline). Isolated local Worker + local proxy; headless Chrome; native bridge MOCKED. No production contact.
//   npm run build:admin && npm run build:customer && node scripts/ui-qa/about-ui.mjs
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = process.cwd(), WPORT = 8852, UPORT = 8851, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
const out = path.join(ROOT, 'docs/v1/evidence/v1.2.4/about'); mkdirSync(out, { recursive: true });
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-about-ui-')), webRoot = path.join(dir, 'web');
for (const app of ['admin', 'customer']) {
  cpSync(path.join(ROOT, 'apps', app, 'dist'), path.join(webRoot, app), { recursive: true });
  for (const f of readdirSync(path.join(webRoot, app, 'assets')).filter(f => f.endsWith('.js')))
    if (readFileSync(path.join(webRoot, app, 'assets', f), 'utf8').includes('workers.dev')) throw new Error(`${app} bundle targets production — rebuild without VITE_API_URL`);
}
const worker = spawn('bash', ['scripts/deploy-qa/local-worker.sh', path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
const pause = ms => new Promise(r => setTimeout(r, ms));
const results = [], check = (ok, t, d = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${t}${!ok && d ? ' — ' + String(d).slice(0, 200) : ''}`); console.log(results.at(-1)); };
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.woff2') ? 'font/woff2' : 'text/html';
const ui = createServer(async (req, res) => {
  const m = /^\/__app\/(admin|customer)\/(.+)$/.exec(new URL(req.url, UI).pathname);
  if (m) { const file = path.resolve(webRoot, m[1], m[2]); if (!file.startsWith(path.resolve(webRoot, m[1]) + path.sep)) { res.writeHead(403); return res.end(); }
    try { const data = await readFile(file); res.writeHead(200, { 'Content-Type': mime(file) }); return res.end(data); } catch { res.writeHead(404); return res.end(); } }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, method = 'GET', body, token) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return r.json(); };
const click = (p, label, selector = 'button') => p.evaluate((label, selector) => { const e = [...document.querySelectorAll(selector)].find(e => e.offsetParent && e.textContent.includes(label)); if (!e) throw new Error('missing: ' + label); e.click(); }, label, selector);
const text = p => p.evaluate(() => document.body.innerText);
const typeInto = async (p, selector, value) => { const h = await p.$(selector); if (!h) throw new Error('missing input ' + selector); await h.click({ clickCount: 3 }); await h.type(value); };

let browser;
try {
  const OWNER = { email: 'about-ui-owner@example.invalid', password: 'AboutUi-Owner-2026' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const { token } = await call('/admin/login', 'POST', OWNER);
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run'] });

  // ---- Admin: Sozlamalar → Biz haqimizda
  const actx = await browser.createBrowserContext(), admin = await actx.newPage();
  await admin.setViewport({ width: 1280, height: 900 });
  admin.on('pageerror', e => check(false, 'admin page error', e.message));
  await admin.evaluateOnNewDocument(t => sessionStorage.setItem('fayz_admin_token', t), token);
  await admin.goto(UI + '/__app/admin/index.html'); await admin.waitForSelector('.side-nav');
  await click(admin, 'Sozlamalar'); await admin.waitForSelector('.about-admin', { timeout: 15000 });
  check(true, 'admin: «Biz haqimizda» panel in Sozlamalar');
  await typeInto(admin, '.about-admin textarea', 'Fayz Market — aksessuarlar doʻkoni.');
  await typeInto(admin, '.about-admin input[inputmode="tel"]', '+998901234567');
  await click(admin, 'Telegram', '.about-add button'); await click(admin, 'Instagram', '.about-add button');
  await typeInto(admin, '.about-link:nth-child(1) input[inputmode="url"]', 'https://t.me/fayz_ui_test');
  await typeInto(admin, '.about-link:nth-child(2) input[inputmode="url"]', 'https://instagram.com/');
  await click(admin, 'Saqlash', '.about-admin button'); await pause(800);
  check(/instagram havolasi/i.test(await text(admin)), 'admin: invalid Instagram URL rejected with a clear message');
  await typeInto(admin, '.about-link:nth-child(2) input[inputmode="url"]', 'https://instagram.com/fayz.ui.test');
  await click(admin, 'Boshqa tarmoq', '.about-add button');
  await admin.select('.about-link:nth-child(3) select', 'tiktok');
  await typeInto(admin, '.about-link:nth-child(3) input[inputmode="url"]', 'https://www.tiktok.com/@fayz.ui');
  await admin.evaluate(() => document.querySelector('.about-link:nth-child(3) input[type="checkbox"]')?.click());
  await click(admin, 'Saqlash', '.about-admin button'); await admin.waitForFunction(() => document.body.innerText.includes('Saqlandi'), { timeout: 8000 });
  check(true, 'admin: owner saves company text, phone, Telegram, Instagram, disabled TikTok');
  await admin.evaluate(() => document.querySelector('.about-admin')?.scrollIntoView());
  await admin.screenshot({ path: path.join(out, 'admin-about.png') });
  const saved = await call('/admin/about', 'GET', undefined, token);
  check(saved.about?.links?.length === 3 && saved.about.links[2].active === false, 'admin: saved to the database (3 links, TikTok inactive)', JSON.stringify(saved.about?.links));

  // ---- Customer: Profil → Biz haqimizda
  const cctx = await browser.createBrowserContext(), cust = await cctx.newPage();
  await cust.setViewport({ width: 384, height: 820, isMobile: true, hasTouch: true });
  cust.on('pageerror', e => check(false, 'customer page error', e.message));
  await cust.evaluateOnNewDocument(() => { window.__opened = []; window.FayzNative = { openExternal: u => window.__opened.push(u) }; });
  await cust.goto(UI + '/__app/customer/index.html'); await cust.waitForSelector('nav button');
  await click(cust, 'Profil', 'nav button'); await cust.waitForFunction(() => document.body.innerText.includes('Biz haqimizda'), { timeout: 8000 });
  check(true, 'customer: Profil shows «Biz haqimizda»');
  await click(cust, 'Biz haqimizda'); await cust.waitForSelector('.about-screen');
  const t = await cust.evaluate(() => document.querySelector('.about-screen').innerText);
  check(t.includes('Fayz Market — aksessuarlar') && t.includes('+998901234567') && t.includes('Telegram') && t.includes('Instagram'), 'customer: company text, phone, Telegram, Instagram shown');
  check(!/tiktok/i.test(t), 'customer: disabled TikTok not shown');
  check(!/Veb-sayt|Ish vaqti|Manzil/.test(t), 'customer: empty website/hours/address rows not rendered');
  await cust.screenshot({ path: path.join(out, 'customer-about-light.png') });
  await click(cust, 'Telegram', '.about-social'); await click(cust, 'Instagram', '.about-social');
  const opened = await cust.evaluate(() => window.__opened);
  check(JSON.stringify(opened) === JSON.stringify(['https://t.me/fayz_ui_test', 'https://instagram.com/fayz.ui.test']), 'customer: Telegram/Instagram open via native openExternal (app or browser)', JSON.stringify(opened));
  const tel = await cust.evaluate(() => document.querySelector('.about-screen a[href^="tel:"]')?.getAttribute('href'));
  check(tel === 'tel:+998901234567', 'customer: phone row uses tel: (system dialer)', tel);
  await cust.evaluate(() => { document.documentElement.dataset.theme = 'black'; }); await pause(300); // the app's dark theme (Profil → Koʻrinish → Qora)
  await cust.screenshot({ path: path.join(out, 'customer-about-dark.png') });
  const overflow = await cust.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!overflow, 'customer: no horizontal overflow at 384 px');

  // Admin changes the Telegram link → the customer gets it on the next foreground sync (no new build)
  const cur = saved.about; await call('/admin/about', 'PUT', { ...cur, links: cur.links.map(l => l.platform === 'telegram' ? { ...l, url: 'https://t.me/fayz_ui_changed' } : l) }, token);
  await cust.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await pause(1200); await cust.evaluate(() => { window.__opened = []; }); await click(cust, 'Telegram', '.about-social');
  check((await cust.evaluate(() => window.__opened[0])) === 'https://t.me/fayz_ui_changed', 'customer: new Telegram URL after foreground sync');

  // Offline: the request fails, the cached storefront keeps the page, the screen says it is offline
  await cust.evaluate(() => { document.documentElement.dataset.theme = 'yellow'; });
  await cust.setOfflineMode(true);
  await cust.evaluate(() => { window.dispatchEvent(new Event('offline')); document.dispatchEvent(new Event('visibilitychange')); });
  await pause(1200);
  const ot = await cust.evaluate(() => document.querySelector('.about-screen')?.innerText || '');
  check(ot.includes('Internet yoʻq') && ot.includes('Telegram'), 'customer offline: cached About stays with an offline notice', ot.slice(0, 120));
  await cust.screenshot({ path: path.join(out, 'customer-about-offline.png') });
  await cust.setOfflineMode(false);
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  await browser?.close().catch(() => {});
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  ui.close(); rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  writeFileSync(path.join(out, 'about-ui.txt'), `About us UI — headless Chrome, isolated local Worker, native bridge mocked.\n${new Date().toISOString()}\n${results.join('\n')}\n\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')}`);
  process.exit(n('FAIL') ? 1 : 0);
}
