// Business Analytics end to end in headless Chrome: a shopper uses the real customer PWA (/app/) → its events reach an
// ISOLATED local Worker → the owner opens Admin → Analitika (desktop + phone, light + dark). No production contact.
//   node scripts/build-pwa.mjs && node scripts/ui-qa/analytics-ui.mjs
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = process.cwd(), WPORT = 8882, UPORT = 8881, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
const PWA = path.join(ROOT, 'build/pwa');
if (!existsSync(path.join(PWA, 'app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
const out = path.join(ROOT, 'docs/v1/evidence/v1.2.4/analytics'); mkdirSync(out, { recursive: true });
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.png') ? 'image/png' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.webmanifest') ? 'application/manifest+json' : f.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8';
const ui = createServer(async (req, res) => {
  const p = new URL(req.url, UI).pathname;
  for (const app of ['admin-app', 'app']) if (p.startsWith(`/${app}/`)) {
    const rel = p.endsWith('/') ? p + 'index.html' : p, file = path.resolve(PWA, '.' + rel);
    if (!file.startsWith(PWA + path.sep)) { res.writeHead(403); return res.end(); }
    try { const data = await readFile(file); res.writeHead(200, { 'Content-Type': mime(file) }); return res.end(data); } catch { res.writeHead(404); return res.end(); }
  }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-an-ui-'));
const worker = spawn('bash', ['scripts/deploy-qa/local-worker.sh', path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
const pause = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const results = [], check = (ok, t, d = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${t}${!ok && d ? ' — ' + String(d).slice(0, 300) : ''}`); console.log(results.at(-1)); };
const call = async (p, method = 'GET', body, token) => (await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })).json();
const text = p => p.evaluate(() => document.body.innerText);
const click = (p, label, sel = 'button') => p.evaluate((label, sel) => { const e = [...document.querySelectorAll(sel)].find(e => e.offsetParent && e.textContent.includes(label)); if (!e) throw new Error('missing ' + label); e.click(); }, label, sel);
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

let browser;
try {
  const OWNER = { email: 'an-ui-owner@example.invalid', password: 'AnalyticsUi-2026' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const { token } = await call('/admin/login', 'POST', OWNER);
  const cat = (await call('/admin/categories', 'POST', { name: 'Soatlar', slug: 'soatlar' }, token)).id;
  for (const [i, name] of ['Klassik soat', 'Sport soat', 'Aqlli soat'].entries()) await call('/admin/products', 'POST', { name, slug: `soat-${i}`, description: 'Sinov', categoryId: cat, price: 100000 + i * 50000, stock: 20, active: true, featured: true, images: [] }, token);

  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run'] });
  // 1. Shopper on the customer PWA (phone size, opened from an Instagram campaign link).
  const shop = await (await browser.createBrowserContext()).newPage();
  await shop.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const sent = []; shop.on('request', r => { if (r.url().endsWith('/analytics/events')) sent.push(r.postData() || ''); });
  shop.on('pageerror', e => check(false, 'customer page error', e.message));
  await shop.goto(UI + '/app/?utm_source=instagram&utm_campaign=qish_aksiya', { waitUntil: 'networkidle0' }); await pause(800);
  await shop.evaluate(() => [...document.querySelectorAll('article.pcard')].find(a => a.offsetParent && a.textContent.includes('Klassik soat')).querySelector('.pcard-media-hit').click()); await pause(1000);
  await shop.evaluate(() => [...document.querySelectorAll('.btn.btn-primary.btn-lg')].find(b => b.offsetParent)?.click()); await pause(500);
  await click(shop, 'Katalog', '.tabbar button'); await pause(400);
  await shop.type('input[type=search]', 'qizil sumka'); await pause(2600);
  await shop.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // no-op while visible
  await shop.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await pause(1500);
  const all = sent.join('\n');
  console.log('events:', [...all.matchAll(/"name":"([a-z_]+)"/g)].map(m => m[1]).join(','));
  check(sent.length > 0 && /"source":"instagram"/.test(all) && /qish_aksiya/.test(all), 'customer PWA sent batches with the campaign attribution', all.slice(0, 200));
  check(/"name":"product_view"/.test(all) && /"name":"add_to_cart"/.test(all) && /"name":"search_no_results"/.test(all), 'product_view, add_to_cart, search_no_results delivered');
  const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  const srv = await call(`/admin/analytics?from=${today}&to=${today}`, 'GET', undefined, token);
  check(srv.kpi?.endedSessions === 1 && srv.kpi?.sessions === 1, 'hidden app → session_end beacon recorded by the server (1 session, ended)', JSON.stringify(srv.kpi));
  check(!/998|@|customerName|address/.test(all), 'no phone, e-mail, name or address in any analytics request');
  // Opt-out: Profil → Maxfiylik → Anonim statistika off → no more requests.
  await shop.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); });
  await click(shop, 'Profil', '.tabbar button'); await pause(500);
  // V2.0 Phase 04: Maxfiylik is a row in Profil that opens its own sheet.
  await click(shop, 'Maxfiylik', '.info-row'); await pause(500);
  check(/Maxfiylik/.test(await text(shop)) && /Anonim statistika/.test(await text(shop)) && /Maxfiylik siyosati/.test(await text(shop)), 'Profil shows Maxfiylik: statistics switch + privacy policy');
  await shop.screenshot({ path: path.join(out, 'customer-profile-privacy.png'), fullPage: true });
  await shop.evaluate(() => { const l = [...document.querySelectorAll('label')].find(x => x.textContent.includes('Anonim statistika')); l.querySelector('input').click(); });
  const before = sent.length; await click(shop, 'Bosh', '.tabbar button').catch(() => undefined); await pause(62000); // longer than the 60 s between two batches
  check(sent.length === before, 'after opt-out the app sends nothing', `${before} → ${sent.length}`);

  // 2. Owner opens Analitika.
  const ctx = await browser.createBrowserContext(), admin = await ctx.newPage();
  admin.on('pageerror', e => check(false, 'admin page error', e.message));
  await admin.setViewport({ width: 1280, height: 900 });
  await admin.goto(UI + '/admin-app/', { waitUntil: 'networkidle0' });
  await admin.type('input[type=email]', OWNER.email); await admin.type('input[type=password]', OWNER.password);
  await click(admin, 'Kirish'); await admin.waitForSelector('.side-nav', { timeout: 15000 }); await pause(500);
  await click(admin, 'Statistika', '.side-nav button'); await admin.waitForSelector('.an-view', { timeout: 10000 }); await pause(1500);
  const t = await text(admin);
  check(/Tashrifchilar/.test(t) && /Konversiya voronkasi/.test(t) && /hozir ilovada/.test(t), 'Analitika page: KPI cards, funnel, live strip');
  check(/Reklama \(UTM\)|Instagram/.test(t) && /qish_aksiya/.test(t), 'traffic source shows Instagram campaign');
  check(/Klassik soat/.test(t), 'top products list shows the viewed product');
  check((await overflow(admin)) <= 0, 'desktop 1280: no horizontal overflow');
  await admin.screenshot({ path: path.join(out, 'admin-analytics-desktop-light.png'), fullPage: true });
  await admin.evaluate(() => { document.documentElement.dataset.theme = 'black'; }); await pause(300);
  await admin.screenshot({ path: path.join(out, 'admin-analytics-desktop-dark.png'), fullPage: true });
  await click(admin, '30 kun', '.chips-row button'); await pause(1200);
  check(/Kunlar boʻyicha/.test(await text(admin)), '30-day period switches the chart to days');
  await admin.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await pause(1500); // isMobile reloads the page
  await admin.evaluate(() => document.querySelector('.menu-btn')?.click()); await pause(400);
  await click(admin, 'Statistika', '.side-nav button'); await admin.waitForSelector('.an-view', { timeout: 10000 }); await pause(1500);
  await admin.evaluate(() => { document.documentElement.dataset.theme = 'black'; }); await pause(300);
  check((await overflow(admin)) <= 0, 'phone 390: no horizontal overflow', await overflow(admin));
  await admin.screenshot({ path: path.join(out, 'admin-analytics-phone-dark.png'), fullPage: true });
  await admin.evaluate(() => { document.documentElement.dataset.theme = 'yellow'; }); await pause(300);
  await admin.screenshot({ path: path.join(out, 'admin-analytics-phone-light.png'), fullPage: true });

  // Android Admin update notice: the APK bridge reports versionCode 13, the owner published 14.
  await call('/admin/app-release', 'PUT', { adminAndroid: { versionCode: 14, url: 'https://example.invalid/FayzMarket-Admin-v1.2.4.apk', sha256: 'ab'.repeat(32), notes: 'Yangi versiya: analitika' } }, token);
  const apk = await (await browser.createBrowserContext()).newPage(); await apk.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await apk.evaluateOnNewDocument(() => { window.__opened = []; window.FayzNative = { appVersionCode: () => 13, openExternal: u => window.__opened.push(u) }; });
  await apk.goto(UI + '/admin-app/', { waitUntil: 'networkidle0' });
  await apk.type('input[type=email]', OWNER.email); await apk.type('input[type=password]', OWNER.password);
  await click(apk, 'Kirish'); await pause(2500);
  check(/Ilovaning yangi versiyasi bor/.test(await text(apk)) && /SHA-256/.test(await text(apk)), 'admin APK (code 13) shows the update notice for code 14 with its SHA-256');
  await apk.screenshot({ path: path.join(out, 'admin-update-notice.png') });
  await click(apk, 'Yuklab olish'); await pause(300);
  check((await apk.evaluate(() => window.__opened[0])) === 'https://example.invalid/FayzMarket-Admin-v1.2.4.apk', '«Yuklab olish» opens the https APK link outside the app (Android asks to confirm the install)');
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  await browser?.close().catch(() => undefined);
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  ui.close(); rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  writeFileSync(path.join(out, 'analytics-ui.txt'), `Fayz Market 1.2.4 — Analytics UI (headless Chrome, isolated local Worker)\n${new Date().toISOString()}\n${results.join('\n')}\n\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')}`);
  process.exit(n('FAIL') ? 1 : 0);
}
