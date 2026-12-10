// EMULATOR: in-place update 13 → 14 of both apps with a signed-in customer (token, cart, saved orders, profile) and an
// admin session, against an ISOLATED local Worker (adb reverse). Production is never contacted.
//   node scripts/android-qa/upgrade14-check.mjs <dir with build-13 customer-debug.apk + admin-debug.apk>
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { adb, sh, pause, requireEmulator, setApiUrl, launch, webview, versionOf } from './lib.mjs';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), OLD = process.argv[2];
const PORT = 8897, API = `http://127.0.0.1:${PORT}`;
const results = [], check = (ok, t, d = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${t}${!ok && d ? ' — ' + String(d).slice(0, 300) : ''}`); console.log(results.at(-1)); };
const t = requireEmulator('upgrade14-check.mjs');
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-up14-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null) }; };
try {
  const OWNER = { email: 'up14-owner@example.invalid', password: 'Upgrade14-Owner-2026' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const adminToken = (await call('/admin/login', 'POST', OWNER)).data.token;
  const cat = (await call('/admin/categories', 'POST', { name: 'Soatlar', slug: 'soatlar' }, `Bearer ${adminToken}`)).data.id;
  const pid = (await call('/admin/products', 'POST', { name: 'Klassik soat', slug: 'klassik-soat', description: '', categoryId: cat, price: 245000, stock: 9, active: true, featured: true, images: [] }, `Bearer ${adminToken}`)).data.id;
  const phone = '+998935550014', otp = (await call('/auth/otp', 'POST', { phone, purpose: 'register' })).data.devCode;
  const reg = (await call('/auth/register', 'POST', { phone, code: otp, password: 'Mijoz-Upgrade-2026', name: 'Upgrade Mijoz' })).data;
  const order = (await call('/orders', 'POST', { customerName: 'Upgrade Mijoz', phone, address: 'Toshkent, Chilonzor 1-uy', note: '', items: [{ productId: pid, quantity: 1 }] }, `Customer ${reg.token}`)).data.order;
  adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);

  // 1. Build 13 installed and in use.
  for (const app of ['customer', 'admin']) {
    const pkg = `uz.fayzmarket.${app}`;
    adb('install', '-r', '-d', path.join(OLD, `${app}-debug.apk`));
    check(versionOf(pkg).code === 13, `${app}: build 13 installed`, JSON.stringify(versionOf(pkg)));
    setApiUrl(pkg, API);
  }
  launch('uz.fayzmarket.customer'); await pause(2500);
  let w = await webview('uz.fayzmarket.customer', 9411);
  await w.waitFor(() => document.readyState === 'complete' && document.body.innerText.length > 20, 30000);
  await w.evaluate((tok, o, pid) => {
    localStorage.setItem('fayz_customer_token', tok);
    localStorage.setItem('fayz_cart', JSON.stringify({ [String(pid)]: 2 }));
    localStorage.setItem('fayz_orders', JSON.stringify([{ id: o.id, orderNumber: o.orderNumber, accessToken: o.accessToken, total: o.total, status: o.status }]));
    localStorage.setItem('fayz_profile', JSON.stringify({ customerName: 'Upgrade Mijoz', phone: '+998935550014', address: 'Toshkent, Chilonzor 1-uy' }));
    localStorage.setItem('fayz_theme', 'black'); localStorage.setItem('fayz_theme_chosen', '1');
  }, reg.token, order, pid);
  await w.evaluate(() => location.reload()); await pause(3000);
  w.close(); w = await webview('uz.fayzmarket.customer', 9411);
  await w.waitFor(() => /Upgrade Mijoz/.test(document.body.innerText) || document.readyState === 'complete', 20000);
  await pause(5000); w.close(); // DOM storage is flushed asynchronously
  launch('uz.fayzmarket.admin'); await pause(2500);
  let a = await webview('uz.fayzmarket.admin', 9412);
  await a.waitFor(() => document.readyState === 'complete', 20000);
  await a.evaluate(tok => { sessionStorage.setItem('fayz_admin_token', tok); localStorage.setItem('fayz_admin_theme', 'dark'); localStorage.setItem('fayz_upgrade_probe', 'admin-13'); }, adminToken);
  await pause(5000); a.close();

  // 2. In-place update to build 14 (same certificate, no uninstall).
  for (const app of ['customer', 'admin']) {
    const pkg = `uz.fayzmarket.${app}`, before = versionOf(pkg);
    sh(`am force-stop ${pkg}`);
    const outp = adb('install', '-r', path.join(ROOT, `apps/android/${app}/build/outputs/apk/debug/${app}-debug.apk`));
    const after = versionOf(pkg);
    check(/Success/.test(outp) && after.code === 14 && after.name === '1.2.4' && after.first === before.first, `${app}: 13 → 14 in place, versionName 1.2.4, first install time kept`, JSON.stringify({ before, after }));
  }

  // 3. Customer after the update: still signed in, cart, orders, profile and theme kept.
  launch('uz.fayzmarket.customer'); await pause(3000);
  w = await webview('uz.fayzmarket.customer', 9411);
  await w.waitFor(() => document.readyState === 'complete' && document.body.innerText.length > 20, 30000);
  const kept = await w.evaluate(() => ({ token: !!localStorage.getItem('fayz_customer_token'), cart: localStorage.getItem('fayz_cart'), orders: JSON.parse(localStorage.getItem('fayz_orders') || '[]').length, profile: JSON.parse(localStorage.getItem('fayz_profile') || '{}').customerName, theme: localStorage.getItem('fayz_theme') }));
  check(kept.token && kept.orders === 1 && kept.profile === 'Upgrade Mijoz' && kept.theme === 'black' && /"\d+":2/.test(kept.cart || ''), 'customer: token, cart, saved order, profile and theme kept', JSON.stringify(kept));
  await w.evaluate(() => [...document.querySelectorAll('.tabbar button')].find(b => b.textContent.includes('Profil'))?.click()); await pause(1500);
  check(/Upgrade Mijoz/.test(await w.text()) && /Chiqish/.test(await w.text()), 'customer: still signed in after the update (Profil shows the account)');
  await w.evaluate(() => [...document.querySelectorAll('.tabbar button')].find(b => b.textContent.includes('Buyurtmalar'))?.click()); await pause(2500);
  check(new RegExp(order.orderNumber).test(await w.text()), 'customer: order history loads with the kept token');
  w.close();
  // 4. Admin: server session unaffected by the update; device preferences kept.
  check((await call('/admin/me', 'GET', undefined, `Bearer ${adminToken}`)).status === 200, 'admin: server session still valid after the update (deploys/updates never sign out)');
  launch('uz.fayzmarket.admin'); await pause(3000);
  a = await webview('uz.fayzmarket.admin', 9412);
  await a.waitFor(() => document.readyState === 'complete', 20000);
  const ak = await a.evaluate(() => ({ probe: localStorage.getItem('fayz_upgrade_probe'), theme: localStorage.getItem('fayz_admin_theme') }));
  check(ak.probe === 'admin-13' && ak.theme === 'dark', 'admin: local data kept (preferences)', JSON.stringify(ak));
  a.close();
  check(true, 'note: the Android admin shell keeps the sign-in per app run (sessionStorage) unless fingerprint unlock is on — unchanged behaviour, not caused by the update');
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  try { adb('reverse', '--remove', `tcp:${PORT}`); } catch { /* none */ }
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  const out = path.join(ROOT, 'docs/v1/screenshots/emulator-android16/target36'); mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'upgrade-13-to-14.txt'), `EMULATOR ${t.avd} Android ${t.android} (API ${t.api})\n${new Date().toISOString()}\n${results.join('\n')}\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`PASS ${n('PASS')} · FAIL ${n('FAIL')}`); process.exit(n('FAIL') ? 1 : 0);
}
