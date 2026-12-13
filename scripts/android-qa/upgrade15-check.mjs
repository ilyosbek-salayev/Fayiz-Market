// EMULATOR: in-place update of the CUSTOMER app 14 → 15 (V2.0 Phase 03, Customer Experience 2.0) with a signed-in
// customer, cart, saved order, profile and theme, against an ISOLATED local Worker (adb reverse). Then checks the new
// screens inside the real Android WebView: Russian language switch, filters sheet, larger system font. Production is
// never contacted.   node scripts/android-qa/upgrade15-check.mjs <dir with build-14 customer-debug.apk>
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { adb, sh, pause, requireEmulator, setApiUrl, launch, webview, versionOf, screenshot } from './lib.mjs';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), OLD = process.argv[2];
const PORT = 8898, API = `http://127.0.0.1:${PORT}`, PKG = 'uz.fayzmarket.customer';
const OUT = path.join(ROOT, 'artifacts/reports/phase03/emulator'); mkdirSync(OUT, { recursive: true });
const results = [], check = (ok, t, d = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${t}${!ok && d ? ' — ' + String(d).slice(0, 300) : ''}`); console.log(results.at(-1)); };
const t = requireEmulator('upgrade15-check.mjs');
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-up15-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
try {
  const OWNER = { email: 'up15-owner@example.invalid', password: 'Upgrade15-Owner-2026' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const adminToken = (await call('/admin/login', 'POST', OWNER)).data.token;
  const cat = (await call('/admin/categories', 'POST', { name: 'Soatlar', slug: 'soatlar' }, `Bearer ${adminToken}`)).data.id;
  const pids = [];
  for (const [name, slug, price, stock] of [['Klassik soat', 'klassik-soat', 245000, 9], ['Sport soat', 'sport-soat', 389000, 0], ['Qoʻl soati mini', 'mini-soat', 99000, 4]]) pids.push((await call('/admin/products', 'POST', { name, slug, description: '', categoryId: cat, price, stock, active: true, featured: true, images: [] }, `Bearer ${adminToken}`)).data.id);
  const phone = '+998935550015', otp = (await call('/auth/otp', 'POST', { phone, purpose: 'register' })).data.devCode;
  const reg = (await call('/auth/register', 'POST', { phone, code: otp, password: 'Mijoz-Upgrade-2026', name: 'Upgrade Mijoz' })).data;
  const order = (await call('/orders', 'POST', { customerName: 'Upgrade Mijoz', phone, address: 'Toshkent, Chilonzor 1-uy', note: '', items: [{ productId: pids[0], quantity: 1 }] }, `Customer ${reg.token}`)).data.order;
  adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);

  // 1. Build 14 installed and in use.
  adb('install', '-r', '-d', path.join(OLD, 'customer-debug.apk'));
  check(versionOf(PKG).code === 14, 'customer: build 14 installed', JSON.stringify(versionOf(PKG)));
  setApiUrl(PKG, API);
  launch(PKG); await pause(2500);
  let w = await webview(PKG, 9415);
  await w.waitFor(() => document.readyState === 'complete' && document.body.innerText.length > 20, 30000);
  await w.evaluate((tok, o, pid) => {
    localStorage.setItem('fayz_customer_token', tok);
    localStorage.setItem('fayz_cart', JSON.stringify({ [String(pid)]: 2 }));
    localStorage.setItem('fayz_orders', JSON.stringify([{ id: o.id, orderNumber: o.orderNumber, accessToken: o.accessToken, total: o.total, status: o.status }]));
    localStorage.setItem('fayz_profile', JSON.stringify({ customerName: 'Upgrade Mijoz', phone: '+998935550015', address: 'Toshkent, Chilonzor 1-uy' }));
    localStorage.setItem('fayz_theme', 'black'); localStorage.setItem('fayz_theme_chosen', '1');
  }, reg.token, order, pids[0]);
  await pause(5000); w.close(); // DOM storage is flushed asynchronously

  // 2. In-place update to build 15 (same certificate, no uninstall).
  const before = versionOf(PKG);
  sh(`am force-stop ${PKG}`);
  const outp = adb('install', '-r', path.join(ROOT, 'apps/android/customer/build/outputs/apk/debug/customer-debug.apk'));
  const after = versionOf(PKG);
  check(/Success/.test(outp) && after.code === 15 && after.name === '1.2.4' && after.first === before.first, 'customer: 14 → 15 in place, versionName 1.2.4, first install time kept', JSON.stringify({ before, after }));

  // 3. Data kept, still signed in, Uzbek by default.
  launch(PKG); await pause(3000);
  w = await webview(PKG, 9415);
  await w.waitFor(() => document.readyState === 'complete' && document.body.innerText.length > 20, 30000);
  const kept = await w.evaluate(() => ({ token: !!localStorage.getItem('fayz_customer_token'), cart: localStorage.getItem('fayz_cart'), orders: JSON.parse(localStorage.getItem('fayz_orders') || '[]').length, profile: JSON.parse(localStorage.getItem('fayz_profile') || '{}').customerName, theme: localStorage.getItem('fayz_theme') }));
  check(kept.token && kept.orders === 1 && kept.profile === 'Upgrade Mijoz' && kept.theme === 'black' && /"\d+":2/.test(kept.cart || ''), 'customer: token, cart, saved order, profile and theme kept', JSON.stringify(kept));
  check(/Bosh sahifa/.test(await w.text()), 'customer: Uzbek stays the default language after the update');
  await w.evaluate(() => [...document.querySelectorAll('.tabbar button')][4].click()); await pause(1500);
  check(/Upgrade Mijoz/.test(await w.text()) && /Chiqish/.test(await w.text()) && /Til/.test(await w.text()), 'customer: still signed in; Profil shows the new «Til» section');
  // 4. New catalogue tools in the real WebView.
  await w.evaluate(() => [...document.querySelectorAll('.tabbar button')][1].click()); await pause(1500);
  await w.evaluate(() => document.querySelectorAll('.tool-btn')[1].click()); await pause(700);
  await w.evaluate(() => document.querySelector('.sheet input[type=checkbox]').click()); await pause(200);
  await w.evaluate(() => [...document.querySelectorAll('.sheet button')].find(b => /Natijalarni/.test(b.textContent)).click()); await pause(2000);
  const count = await w.evaluate(() => document.querySelectorAll('.grid .pcard').length);
  check(count === 2, 'catalog filter «Faqat sotuvda borlari» works in the Android WebView', count);
  writeFileSync(path.join(OUT, 'android-catalog-filter.png'), screenshot());
  // 5. Russian.
  await w.evaluate(() => { localStorage.setItem('fayz_lang', 'ru'); location.reload(); }); await pause(4000);
  w.close(); w = await webview(PKG, 9415); await w.waitFor(() => document.readyState === 'complete', 20000); await pause(1500);
  check(/Главная/.test(await w.text()) && /Каталог/.test(await w.text()), 'Russian interface in the Android WebView');
  writeFileSync(path.join(OUT, 'android-home-ru.png'), screenshot());
  // 6. Larger system font (Android font scale 1.3): no sideways scrolling.
  sh('settings put system font_scale 1.3'); sh(`am force-stop ${PKG}`); launch(PKG); await pause(3500);
  w.close(); w = await webview(PKG, 9415); await w.waitFor(() => document.readyState === 'complete', 20000); await pause(1500);
  const wide = await w.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(wide <= 1, 'font scale 130 %: no sideways scrolling on the home screen', wide);
  writeFileSync(path.join(OUT, 'android-home-ru-font130.png'), screenshot());
  await w.evaluate(() => { localStorage.setItem('fayz_lang', 'uz'); });
  w.close();
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  try { sh('settings put system font_scale 1.0'); } catch { /* emulator gone */ }
  try { adb('reverse', '--remove', `tcp:${PORT}`); } catch { /* none */ }
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  writeFileSync(path.join(OUT, 'upgrade-14-to-15.txt'), `EMULATOR ${t.avd} Android ${t.android} (API ${t.api})\n${new Date().toISOString()}\n${results.join('\n')}\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`PASS ${n('PASS')} · FAIL ${n('FAIL')}`); process.exit(n('FAIL') ? 1 : 0);
}
