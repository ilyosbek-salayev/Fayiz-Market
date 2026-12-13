// Customer app performance, measured the same way for two builds (V2.0 Phase 03 before/after).
//   node scripts/ui-qa/customer-perf.mjs <build/pwa dir> [label]
// ISOLATED local Worker with a seeded shop (24 products, 4 categories) — production is never contacted. Headless
// Chrome, 390×844, mobile, CPU throttled ×4 and «Fast 3G»-like network so differences are visible. Reports medians of
// 3 runs: time to the first product card, API requests and transferred bytes at start-up, requests caused by typing a
// search, changing sort and picking a category.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PWA = path.resolve(process.argv[2] || 'build/pwa'), LABEL = process.argv[3] || 'build';
const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const WPORT = 8894, UPORT = 8893, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
const pause = ms => new Promise(r => setTimeout(r, ms));
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.png') ? 'image/png' : f.endsWith('.json') || f.endsWith('.webmanifest') ? 'application/json' : 'text/html';
const ui = createServer(async (req, res) => {
  const p = new URL(req.url, UI).pathname;
  if (p.startsWith('/app/')) { const rel = p.endsWith('/') ? p + 'index.html' : p; try { const data = await readFile(path.resolve(PWA, '.' + rel)); res.writeHead(200, { 'Content-Type': mime(rel) }); return res.end(data); } catch { res.writeHead(404); return res.end(); } }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-perf-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, method = 'GET', body, token) => (await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
let browser; const runs = [];
try {
  const OWNER = { email: 'perf-owner@example.invalid', password: 'PerfOwner-2026-check' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const { token } = await call('/admin/login', 'POST', OWNER);
  const cats = [];
  for (const [name, slug] of [['Soatlar', 'soatlar'], ['Sumkalar', 'sumkalar'], ['Quloqchinlar', 'quloqchinlar'], ['Aksessuarlar', 'aksessuarlar']]) cats.push((await call('/admin/categories', 'POST', { name, slug }, token)).id);
  for (let i = 0; i < 24; i++) await call('/admin/products', 'POST', { name: `${['Soat', 'Sumka', 'Quloqchin', 'Gʻilof'][i % 4]} model ${i + 1}`, slug: `p-${i + 1}`, description: 'QA', categoryId: cats[i % 4], price: 50000 + i * 7000, stock: 5 + i, active: true, featured: i < 8, images: [] }, token);
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run'] });
  for (let run = 0; run < 3; run++) {
    const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    const cdp = await page.createCDPSession();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
    let apiCalls = 0, bytes = 0;
    page.on('request', r => { if (!r.url().includes('/app/') && r.url().startsWith(UI)) apiCalls++; });
    cdp.on('Network.loadingFinished', e => { bytes += e.encodedDataLength || 0; });
    const t0 = Date.now();
    await page.goto(UI + '/app/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('article.pcard', { timeout: 60000 });
    const firstCard = Date.now() - t0;
    await page.waitForNetworkIdle({ idleTime: 800, timeout: 30000 }).catch(() => undefined);
    const startupCalls = apiCalls, startupKB = Math.round(bytes / 1024);
    const count = async action => { const before = apiCalls; await action(); await pause(2500); await page.waitForNetworkIdle({ idleTime: 600, timeout: 20000 }).catch(() => undefined); return apiCalls - before; };
    await page.evaluate(() => [...document.querySelectorAll('.tabbar button')][1].click()); await pause(800);
    const searchCalls = await count(async () => { await page.focus('input[type=search]'); await page.type('input[type=search]', 'soat', { delay: 120 }); });
    const clearSearch = async () => page.evaluate(() => { const i = document.querySelector('input[type=search]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); });
    await count(clearSearch);
    const sortCalls = await count(async () => {
      const select = await page.$('.sort-select select');
      if (select) await page.select('.sort-select select', 'price_asc'); // before Phase 03
      else { await page.evaluate(() => document.querySelector('.cat-tool-btns .tool-btn')?.click()); await pause(400); await page.evaluate(() => [...document.querySelectorAll('.sheet [role=radio]')][1]?.click()); }
    });
    const categoryCalls = await count(async () => page.evaluate(() => [...document.querySelectorAll('.chips .chip')][1]?.click()));
    runs.push({ firstCard, startupCalls, startupKB, searchCalls, sortCalls, categoryCalls });
    await ctx.close();
  }
  const result = Object.fromEntries(Object.keys(runs[0]).map(k => [k, median(runs.map(r => r[k]))]));
  result.mainJsKB = Math.round((await readFile(path.join(PWA, 'app', 'index.html'), 'utf8')).match(/assets\/index-[^"]+\.js/) ? (await readFile(path.join(PWA, 'app', (await readFile(path.join(PWA, 'app', 'index.html'), 'utf8')).match(/assets\/index-[^"]+\.js/)[0]))).length / 1024 : 0);
  console.log(JSON.stringify({ label: LABEL, ...result, runs }));
  mkdirSync(path.join(ROOT, 'artifacts/reports/phase03'), { recursive: true });
  writeFileSync(path.join(ROOT, 'artifacts/reports/phase03', `perf-${LABEL}.json`), JSON.stringify({ label: LABEL, at: new Date().toISOString(), median: result, runs }, null, 1));
} finally {
  await browser?.close().catch(() => undefined);
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  ui.close(); rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
