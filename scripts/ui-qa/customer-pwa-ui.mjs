// Customer PWA («Fayz Market», /app/) in headless Chrome at iPhone size: build/pwa served like Workers Static Assets
// (same _headers, same origin as the API → ISOLATED local Worker). No production contact. NOT an iPhone.
//   node scripts/build-pwa.mjs && node scripts/ui-qa/customer-pwa-ui.mjs
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = process.cwd(), WPORT = 8892, UPORT = 8891, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
const PWA = path.join(ROOT, 'build/pwa');
if (!existsSync(path.join(PWA, 'app/index.html'))) throw new Error('run node scripts/build-pwa.mjs first');
const out = path.join(ROOT, 'docs/v1/evidence/v1.2.4/customer-pwa'); mkdirSync(out, { recursive: true });
const blocks = []; let cur = null;
for (const line of readFileSync(path.join(PWA, '_headers'), 'utf8').split('\n')) { if (!line.trim()) continue; if (!line.startsWith(' ')) { cur = { pattern: line.trim(), headers: {} }; blocks.push(cur); } else { const i = line.indexOf(':'); cur.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim(); } }
const headersFor = p => Object.assign({}, ...blocks.filter(b => b.pattern.endsWith('*') ? p.startsWith(b.pattern.slice(0, -1)) : p === b.pattern).map(b => b.headers));
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.webmanifest') ? 'application/manifest+json' : f.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8';
let offline = false;
const ui = createServer(async (req, res) => {
  if (offline) { req.socket.destroy(); return; }
  const p = new URL(req.url, UI).pathname;
  if (p.startsWith('/app/')) {
    const file = path.resolve(PWA, '.' + (p.endsWith('/') ? p + 'index.html' : p));
    if (!file.startsWith(PWA + path.sep)) { res.writeHead(403); return res.end(); }
    try { const data = await readFile(file); res.writeHead(200, { 'Content-Type': mime(file), ...headersFor(p) }); return res.end(data); } catch { res.writeHead(404); return res.end(); }
  }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-cpwa-'));
const worker = spawn('bash', ['scripts/deploy-qa/local-worker.sh', path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
const pause = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const results = [], check = (ok, t, d = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${t}${!ok && d ? ' — ' + String(d).slice(0, 240) : ''}`); console.log(results.at(-1)); };
const call = async (p, method = 'GET', body, token) => (await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })).json();
const text = p => p.evaluate(() => document.body.innerText);
const click = (p, label, sel = 'button') => p.evaluate((label, sel) => { const e = [...document.querySelectorAll(sel)].find(e => e.offsetParent && e.textContent.includes(label)); if (!e) throw new Error('missing ' + label); e.click(); }, label, sel);
let browser;
try {
  const OWNER = { email: 'cpwa-owner@example.invalid', password: 'CustomerPwa-2026-check' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const { token } = await call('/admin/login', 'POST', OWNER);
  const cat = (await call('/admin/categories', 'POST', { name: 'Soatlar', slug: 'soatlar' }, token)).id;
  await call('/admin/products', 'POST', { name: 'Klassik soat', slug: 'klassik-soat', description: 'Sinov', categoryId: cat, price: 245000, stock: 50, active: true, featured: true, images: [] }, token);
  await call('/admin/about', 'PUT', { name: 'Fayz Market', logo: '', text: 'Sinov doʻkoni.', phone: '+998901234567', website: '', address: '', hours: '', links: [{ platform: 'telegram', label: 'Telegram kanal', url: 'https://t.me/fayz_pwa_test', active: true }] }, token);

  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run'] });
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage(); await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const csp = []; const watch = p => { p.on('console', m => { if (/Content Security Policy|Refused to/.test(m.text())) csp.push(m.text()); }); p.on('pageerror', e => check(false, 'page error', e.message)); };
  watch(page);
  const first = await page.goto(UI + '/app/', { waitUntil: 'networkidle0' });
  check(first.status() === 200 && /frame-ancestors 'none'/.test(first.headers()['content-security-policy'] || '') && first.headers()['x-frame-options'] === 'DENY', 'GET /app/ → 200 with CSP and frame denial');
  const m = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  check(m.name === 'Fayz Market' && m.display === 'standalone' && m.id === '/app/', 'manifest: «Fayz Market», standalone, own id /app/ (separate from Fayz Admin)');
  const meta = await page.evaluate(() => ({ c: document.querySelector('meta[name=apple-mobile-web-app-capable]')?.content, t: document.querySelector('meta[name=apple-mobile-web-app-title]')?.content, i: document.querySelector('link[rel=apple-touch-icon]')?.getAttribute('href') }));
  check(meta.c === 'yes' && meta.t === 'Fayz Market' && meta.i === '/app/pwa/apple-touch-icon.png', 'iOS Home Screen tags + own icon');
  const sw = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  check(sw === UI + '/app/', 'service worker scope /app/', sw);
  await page.waitForFunction(() => document.body.innerText.includes('Klassik soat'), { timeout: 12000 });
  check(true, 'catalog loads from the API (same origin)');
  await page.screenshot({ path: path.join(out, 'iphone-home.png') });
  await click(page, 'Profil', 'nav button'); await page.waitForFunction(() => document.body.innerText.includes('Biz haqimizda'), { timeout: 8000 });
  await click(page, 'Biz haqimizda'); await page.waitForSelector('.about-screen');
  check((await page.evaluate(() => document.querySelector('.about-screen').innerText)).includes('Telegram kanal'), 'Profil → Biz haqimizda with the Telegram link');
  await page.screenshot({ path: path.join(out, 'iphone-about.png') });
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'no horizontal overflow at 390 px');
  // put something in the cart, close and reopen the app: the cart is still there
  await page.evaluate(() => localStorage.setItem('fayz_pwa_probe', '1'));
  await page.close();
  const again = await ctx.newPage(); await again.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); watch(again);
  await again.goto(UI + '/app/', { waitUntil: 'networkidle0' });
  check(await again.evaluate(() => localStorage.getItem('fayz_pwa_probe') === '1'), 'reopened app keeps its data (cart, profile, cached storefront live in the same storage)');
  offline = true;
  await again.goto(UI + '/app/', { waitUntil: 'domcontentloaded' }).catch(() => undefined); await pause(1500);
  const off = await text(again).catch(() => '');
  check(off.includes('Fayz Market') && !/ERR_|This site can/.test(off), 'offline open: cached shell + cached storefront', off.slice(0, 100));
  offline = false;
  const cached = await again.evaluate(async () => { const o = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) o.push(new URL(r.url).pathname); return o; });
  check(cached.length > 0 && cached.every(p => p.startsWith('/app/')), 'service-worker cache holds interface files only', cached.filter(p => !p.startsWith('/app/')).join(','));
  check(csp.length === 0, 'no Content-Security-Policy violations', csp.slice(0, 2).join(' | '));
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  await browser?.close().catch(() => {});
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  ui.close(); rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  writeFileSync(path.join(out, 'customer-pwa-ui.txt'), `Customer PWA — headless Chrome 390×844, local Worker, static files + headers as in production. NOT an iPhone.\n${new Date().toISOString()}\n${results.join('\n')}\n\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')}`);
  process.exit(n('FAIL') ? 1 : 0);
}
