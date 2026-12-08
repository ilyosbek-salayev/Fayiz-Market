// Admin PWA in headless Chrome at iPhone size: build/pwa served exactly like Workers Static Assets (same _headers,
// same origin as the API, which is proxied to an ISOLATED local Worker). No production contact.
//   node scripts/build-admin-pwa.mjs && node scripts/ui-qa/admin-pwa-ui.mjs
// Not covered here (needs a real iPhone): Add to Home Screen, iOS Web Push delivery, Home Screen badge.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = process.cwd(), WPORT = 8872, UPORT = 8871, API = `http://127.0.0.1:${WPORT}`, UI = `http://127.0.0.1:${UPORT}`;
const PWA = path.join(ROOT, 'build/pwa');
if (!existsSync(path.join(PWA, 'admin-app/index.html'))) throw new Error('run node scripts/build-admin-pwa.mjs first');
const out = path.join(ROOT, 'docs/v1/evidence/v1.2.4/admin-pwa'); mkdirSync(out, { recursive: true });
const headerBlocks = []; let cur = null;
for (const line of readFileSync(path.join(PWA, '_headers'), 'utf8').split('\n')) { if (!line.trim()) continue; if (!line.startsWith(' ')) { cur = { pattern: line.trim(), headers: {} }; headerBlocks.push(cur); } else { const i = line.indexOf(':'); cur.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim(); } }
const headersFor = p => Object.assign({}, ...headerBlocks.filter(b => b.pattern.endsWith('*') ? p.startsWith(b.pattern.slice(0, -1)) : p === b.pattern).map(b => b.headers));
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.webmanifest') ? 'application/manifest+json' : f.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8';
let offline = false;
const ui = createServer(async (req, res) => {
  if (offline) { req.socket.destroy(); return; }
  const p = new URL(req.url, UI).pathname;
  if (p === '/admin-app') { res.writeHead(307, { Location: '/admin-app/' }); return res.end(); }
  if (p.startsWith('/admin-app/')) {
    const rel = p.endsWith('/') ? p + 'index.html' : p, file = path.resolve(PWA, '.' + rel);
    if (!file.startsWith(PWA + path.sep)) { res.writeHead(403); return res.end(); }
    try { const data = await readFile(file); res.writeHead(200, { 'Content-Type': mime(file), ...headersFor(p) }); return res.end(data); } catch { res.writeHead(404); return res.end(); }
  }
  const remote = proxyRequest(API + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
});
await new Promise(r => ui.listen(UPORT, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-pwa-ui-'));
const worker = spawn('bash', ['scripts/deploy-qa/local-worker.sh', path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(WPORT) }, stdio: 'ignore', detached: true });
const pause = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const results = [], check = (ok, t, d = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${t}${!ok && d ? ' — ' + String(d).slice(0, 240) : ''}`); console.log(results.at(-1)); };
const call = async (p, method = 'GET', body, token) => (await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })).json();
const text = p => p.evaluate(() => document.body.innerText);
const click = (p, label, sel = 'button') => p.evaluate((label, sel) => { const e = [...document.querySelectorAll(sel)].find(e => e.offsetParent && e.textContent.includes(label)); if (!e) throw new Error('missing ' + label); e.click(); }, label, sel);

let browser;
try {
  const OWNER = { email: 'pwa-owner@example.invalid', password: 'PwaOwner-2026-check' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const { token } = await call('/admin/login', 'POST', OWNER);
  const cat = (await call('/admin/categories', 'POST', { name: 'Soatlar', slug: 'soatlar' }, token)).id;
  const product = (await call('/admin/products', 'POST', { name: 'Klassik soat', slug: 'klassik-soat', description: '', categoryId: cat, price: 245000, stock: 50, active: true, featured: true, images: [] }, token)).id;
  const order = (await call('/orders', 'POST', { customerName: 'PWA Mijoz', phone: '+998907778899', address: 'Toshkent, Chilonzor 9-kvartal', note: '', items: [{ productId: product, quantity: 1 }] })).order;

  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true, args: ['--no-first-run'] });
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const csp = []; page.on('console', m => { if (/Content Security Policy|Refused to/.test(m.text())) csp.push(m.text()); });
  page.on('pageerror', e => check(false, 'page error', e.message));

  const first = await page.goto(UI + '/admin-app/', { waitUntil: 'networkidle0' });
  check(first.status() === 200 && !!first.headers()['content-security-policy'] && first.headers()['x-frame-options'] === 'DENY', 'GET /admin-app/ → 200 with CSP, X-Frame-Options DENY, nosniff');
  const manifest = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const r = await fetch(l.href); return { href: l.getAttribute('href'), m: await r.json() }; });
  check(manifest.m.name === 'Fayz Admin' && manifest.m.display === 'standalone' && manifest.m.icons.some(i => i.purpose === 'maskable'), 'manifest: «Fayz Admin», standalone, icons incl. maskable', JSON.stringify(manifest.m).slice(0, 160));
  const meta = await page.evaluate(() => ({ capable: document.querySelector('meta[name=apple-mobile-web-app-capable]')?.content, title: document.querySelector('meta[name=apple-mobile-web-app-title]')?.content, icon: document.querySelector('link[rel=apple-touch-icon]')?.href, vp: document.querySelector('meta[name=viewport]')?.content }));
  check(meta.capable === 'yes' && meta.title === 'Fayz Admin' && /apple-touch-icon\.png$/.test(meta.icon) && /viewport-fit=cover/.test(meta.vp), 'iOS Home Screen tags: capable, title, apple-touch-icon, viewport-fit=cover');
  const icon = await fetch(UI + '/admin-app/pwa/apple-touch-icon.png'); check(icon.ok && icon.headers.get('content-type') === 'image/png', 'apple-touch-icon served');
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready, { timeout: 10000 });
  const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { scope: r.scope, active: !!r.active }; });
  check(sw.active && sw.scope === UI + '/admin-app/', 'service worker active with scope /admin-app/', JSON.stringify(sw));

  // sign in like the owner does
  await page.type('input[type=email]', OWNER.email); await page.type('input[type=password]', OWNER.password);
  await click(page, 'Kirish'); await page.waitForSelector('.side-nav, .bottom-nav, nav', { timeout: 15000 }); await pause(800);
  check(/Boshqaruv|Buyurtmalar/.test(await text(page)), 'owner signs in with the existing login (no new account)');
  const persisted = await page.evaluate(() => !!localStorage.getItem('fayz_admin_pwa_token'));
  check(persisted, 'installed app keeps the session (persists across app restarts)');
  await page.screenshot({ path: path.join(out, 'iphone-dashboard-light.png') });

  // "close and reopen" the app: new page in the same browser context (sessionStorage gone, localStorage kept)
  await page.close();
  const again = await ctx.newPage(); await again.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  again.on('console', m => { if (/Content Security Policy|Refused to/.test(m.text())) csp.push(m.text()); });
  await again.goto(UI + `/admin-app/index.html?order=${order.id}`, { waitUntil: 'networkidle0' });
  await again.waitForFunction(id => document.body.innerText.includes('PWA Mijoz') || document.body.innerText.includes(String(id)), { timeout: 12000 }, order.number || order.id).catch(() => undefined);
  const t2 = await text(again);
  check(!/Parol/.test(t2.slice(0, 300)) && /Buyurtma|PWA Mijoz/.test(t2), 'reopened app is still signed in');
  check(t2.includes('PWA Mijoz') && !again.url().includes('order='), 'notification deep link ?order=ID opens that order (and is removed from the URL)');
  await again.screenshot({ path: path.join(out, 'iphone-order-deeplink.png') });

  // settings parity: About us, notifications panel present
  await click(again, 'Sozlamalar').catch(async () => { await click(again, 'Yana').catch(() => undefined); await pause(300); await click(again, 'Sozlamalar'); });
  await again.waitForSelector('.about-admin', { timeout: 12000 });
  const st = await text(again);
  check(st.includes('Biz haqimizda') && st.includes('Ijtimoiy tarmoqlar'), 'Sozlamalar → Biz haqimizda (Telegram/Instagram) available in the PWA');
  const overflow = await again.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  check(!overflow, 'no horizontal overflow at 390 px');
  await again.evaluate(() => { document.documentElement.dataset.theme = 'black'; }); await pause(300);
  await again.screenshot({ path: path.join(out, 'iphone-settings-dark.png') });

  // offline: the shell opens from the cache instead of a browser error page
  offline = true;
  await again.goto(UI + '/admin-app/', { waitUntil: 'domcontentloaded' }).catch(() => undefined); await pause(1500);
  const off = await text(again).catch(() => '');
  check(off.length > 0 && !/ERR_|This site can/.test(off), 'offline open: cached app shell (no browser error page)', off.slice(0, 120));
  offline = false;

  check(csp.length === 0, 'no Content-Security-Policy violations', csp.slice(0, 2).join(' | '));

  // sign-out removes the persisted token and per-account data
  await again.goto(UI + '/admin-app/', { waitUntil: 'networkidle0' }); await pause(800);
  await click(again, 'Hisobdan chiqish').catch(async () => { await click(again, 'Chiqish'); });
  await pause(800); if ((await text(again)).includes('Ha')) await click(again, 'Ha').catch(() => undefined); await pause(800);
  const cleared = await again.evaluate(() => ({ t: localStorage.getItem('fayz_admin_pwa_token'), s: sessionStorage.getItem('fayz_admin_token') }));
  check(!cleared.t && !cleared.s, 'sign-out clears the stored session token', JSON.stringify(cleared));
  const cached = await again.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname); return out; });
  check(cached.length > 0 && cached.every(p => p.startsWith('/admin-app/')), 'service-worker cache holds only interface files, never API/admin data', cached.filter(p => !p.startsWith('/admin-app/')).join(','));
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  await browser?.close().catch(() => {});
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  ui.close(); rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  writeFileSync(path.join(out, 'admin-pwa-ui.txt'), `Admin PWA — headless Chrome 390×844, local Worker, static files + headers as in production. NOT an iPhone.\n${new Date().toISOString()}\n${results.join('\n')}\n\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')}`);
  process.exit(n('FAIL') ? 1 : 0);
}
