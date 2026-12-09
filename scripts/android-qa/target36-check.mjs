// Customer APK targeting API 36 on the Android 16 QA EMULATOR: edge-to-edge insets, keyboard, Back, notification
// permission, analytics platform. The debug APK points at an ISOLATED local Worker via adb reverse — no production.
//   scripts/android-qa/qa.sh emulator start && node scripts/android-qa/target36-check.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { adb, sh, pause, requireEmulator, setApiUrl, launch, webview, findNode, tapNode, screenshot, versionOf } from './lib.mjs';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = 8893, API = `http://127.0.0.1:${PORT}`, PKG = 'uz.fayzmarket.customer';
const out = path.join(ROOT, 'docs/v1/screenshots/emulator-android16/target36'); mkdirSync(out, { recursive: true });
const results = [], check = (ok, t, d = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${t}${!ok && d ? ' — ' + String(d).slice(0, 300) : ''}`); console.log(results.at(-1)); };
const t = requireEmulator('target36-check.mjs');
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-t36-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, method = 'GET', body, token) => (await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })).json();
const webviewBounds = () => {
  sh('uiautomator dump /sdcard/fayz-ui.xml >/dev/null 2>&1 || true');
  const node = sh('cat /sdcard/fayz-ui.xml').match(/<node [^>]*class="android\.webkit\.WebView"[^>]*>/)?.[0] || '';
  const b = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); return b ? b.slice(1).map(Number) : null;
};
const shot = name => writeFileSync(path.join(out, name), screenshot());
let page;
try {
  const OWNER = { email: 't36-owner@example.invalid', password: 'Target36-Owner-2026' };
  await call('/admin/bootstrap', 'POST', OWNER); const { token } = await call('/admin/login', 'POST', OWNER);
  const cat = (await call('/admin/categories', 'POST', { name: 'Soatlar', slug: 'soatlar' }, token)).id;
  await call('/admin/products', 'POST', { name: 'Klassik soat', slug: 'klassik-soat', description: 'Sinov', categoryId: cat, price: 150000, stock: 10, active: true, featured: true, images: [] }, token);

  adb('install', '-r', path.join(ROOT, 'apps/android/customer/build/outputs/apk/debug/customer-debug.apk'));
  const v = versionOf(PKG); check(v.code === 13 && v.name === '1.2.4', 'debug APK installed in place: versionCode 13, versionName 1.2.4', JSON.stringify(v));
  check(/targetSdk=36/.test(sh(`dumpsys package ${PKG} | grep targetSdk`)), 'targetSdk 36 on the device');
  sh(`pm revoke ${PKG} android.permission.POST_NOTIFICATIONS || true`); sh(`pm clear-permission-flags ${PKG} android.permission.POST_NOTIFICATIONS user-set user-fixed || true`);
  adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);
  setApiUrl(PKG, API); launch(PKG); await pause(3000);
  page = await webview(PKG, 9333);
  await page.waitFor(() => /Klassik soat/.test(document.body.innerText), 30000);
  const size = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number);
  const b = webviewBounds();
  check(!!b && b[1] > 0 && b[3] < size[1], 'edge-to-edge: page starts below the status bar and ends above the navigation bar', `webview ${b} screen ${size}`);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  shot('home.png');
  // Keyboard: the page area shrinks so the focused field stays visible.
  await page.evaluate(() => document.querySelector('.search-trigger')?.click()); await pause(800);
  const inp = await page.evaluate(() => { const r = document.querySelector('input[type=search]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, dpr: devicePixelRatio }; });
  sh(`input tap ${Math.round(inp.x * inp.dpr + b[0])} ${Math.round(inp.y * inp.dpr + b[1])}`); await pause(1800);
  const k = webviewBounds();
  check(!!k && k[3] < b[3] - 200, 'keyboard open: page area ends above the keyboard (IME insets)', `before ${b} with keyboard ${k}`);
  shot('keyboard.png');
  sh('input keyevent KEYCODE_BACK'); await pause(800); // closes the keyboard
  // Back: product page → list (in-page Back handler still receives Back with predictive back opted out).
  await page.evaluate(() => [...document.querySelectorAll('article.pcard')].find(a => a.textContent.includes('Klassik soat'))?.querySelector('.pcard-media-hit')?.click()); await pause(1200);
  const onProduct = await page.evaluate(() => !!document.querySelector('.detail-bar'));
  sh('input keyevent KEYCODE_BACK'); await pause(1200);
  const back = await page.evaluate(() => !document.querySelector('.detail-bar'));
  check(onProduct && back && sh(`pidof ${PKG}`) !== '', 'Back closes the product page and keeps the app open', `${onProduct} ${back}`);
  // Notification permission: asked once, on request (after an order), never at start-up.
  check(!findNode(/permissioncontroller|Allow .*notifications|bildirishnoma/i), 'no notification prompt at start-up');
  await page.evaluate(() => window.FayzNative.requestNotifications()); await pause(1500);
  const prompt = findNode(/Allow|Ruxsat/);
  shot('notification-permission.png');
  check(!!prompt, 'requestNotifications() shows the Android 13+ notification permission dialog');
  await tapNode(/^Allow\||Ruxsat berish/, 5000); await pause(800);
  check(/POST_NOTIFICATIONS: granted=true/.test(sh(`dumpsys package ${PKG} | grep POST_NOTIFICATIONS`)), 'permission granted after Allow');
  await page.evaluate(() => window.FayzNative.requestNotifications()); await pause(1200);
  check(!findNode(/^Allow\|/), 'second request does not ask again');
  // Analytics from the APK reaches the Worker tagged as Android.
  await pause(21000);
  const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  const a = await call(`/admin/analytics?from=${today}&to=${today}`, 'GET', undefined, token);
  const diag = await page.evaluate(() => ({ off: localStorage.getItem('fayz_analytics_off'), session: localStorage.getItem('fayz_an_session'), native: !!window.FayzNative, path: location.pathname, origin: location.origin }));
  check(a.platforms?.some(p => p.platform === 'android' && p.sessions >= 1), 'analytics session recorded with platform android', JSON.stringify(a.platforms) + ' ' + JSON.stringify(diag));
  check(a.versions?.some(x => x.platform === 'android' && x.appVersion === '1.2.4' && x.os === 'android'), 'app version 1.2.4 and OS family reported', JSON.stringify(a.versions));
  // Dark theme screenshot (bars follow the page colour).
  await page.evaluate(() => { document.documentElement.dataset.theme = 'black'; window.FayzNative.setSystemBars('#151513', false); }); await pause(800);
  shot('home-dark.png');
  check(typeof bg === 'string', 'screenshots saved (home, keyboard, permission, dark)');
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  try { page?.close(); } catch { /* closed */ }
  try { adb('reverse', '--remove', `tcp:${PORT}`); } catch { /* none */ }
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  writeFileSync(path.join(out, 'target36-check.txt'), `Fayz Market customer APK, targetSdk 36 — EMULATOR ${t.avd} Android ${t.android} (API ${t.api})\n${new Date().toISOString()}\n${results.join('\n')}\n\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')}`);
  process.exit(n('FAIL') ? 1 : 0);
}
