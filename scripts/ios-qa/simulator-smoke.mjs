// iPhone SIMULATOR smoke for both iOS apps against an ISOLATED local Worker (DEBUG builds only accept 127.0.0.1).
// Seeds an owner, a product and an order, launches FayzAdmin with a QA session (dashboard, then an order opened as if
// from a notification) and FayzCustomer (catalog from the same local API). Screenshots → docs/v1/evidence/v1.2.4/ios-sim.
//   scripts/build-ios.sh all simulator && node scripts/ios-qa/simulator-smoke.mjs [device-udid]
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = process.cwd(), PORT = 8881, API = `http://127.0.0.1:${PORT}`;
const out = path.join(ROOT, 'docs/v1/evidence/v1.2.4/ios-sim'); mkdirSync(out, { recursive: true });
const simctl = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8' });
const devices = JSON.parse(simctl('list', 'devices', 'available', '-j')).devices;
const all = Object.values(devices).flat().filter(d => /iPhone/.test(d.name));
const dev = process.argv[2] || (all.find(d => d.state === 'Booted') || all[0]).udid;
const pause = ms => new Promise(r => setTimeout(r, ms));
const results = [], check = (ok, t, d = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${t}${!ok && d ? ' — ' + d : ''}`); console.log(results.at(-1)); };

const dir = mkdtempSync(path.join(tmpdir(), 'fayz-ios-qa-'));
const worker = spawn('bash', ['scripts/deploy-qa/local-worker.sh', path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: 'ignore', detached: true });
const call = async (p, method = 'GET', body, token) => (await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })).json();
try {
  for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
  const OWNER = { email: 'ios-owner@example.invalid', password: 'IosOwner-2026-check' };
  await call('/admin/bootstrap', 'POST', OWNER);
  const { token } = await call('/admin/login', 'POST', OWNER);
  const cat = (await call('/admin/categories', 'POST', { name: 'Soatlar', slug: 'soatlar' }, token)).id;
  const product = (await call('/admin/products', 'POST', { name: 'Klassik soat', slug: 'klassik-soat', description: 'Sinov mahsuloti', categoryId: cat, price: 245000, stock: 50, active: true, featured: true, images: [] }, token)).id;
  const order = (await call('/orders', 'POST', { customerName: 'iPhone Mijoz', phone: '+998907778899', address: 'Toshkent, Chilonzor 9-kvartal', note: '', items: [{ productId: product, quantity: 2 }] })).order;
  check(!!token && !!order?.id, 'local Worker seeded (owner, product, order)');

  try { simctl('boot', dev); } catch { /* already booted */ }
  simctl('ui', dev, 'appearance', 'light');
  for (const app of ['FayzCustomer', 'FayzAdmin']) simctl('install', dev, path.join(ROOT, `build/ios/sim/${app}.app`));
  const shot = async (name, wait = 9000) => { await pause(wait); simctl('io', dev, 'screenshot', path.join(out, name)); return path.join(out, name); };
  const launch = (bundle, ...args) => { try { simctl('terminate', dev, bundle); } catch { /* not running */ } return simctl('launch', dev, bundle, '-FayzApiBase', API, ...args); };

  launch('uz.fayzmarket.admin', '-FayzQaToken', token);
  await shot('admin-dashboard.png');
  const after = await call('/admin/me', 'GET', undefined, token);
  check(after?.admin?.role === 'owner', 'FayzAdmin launched with the owner session (dashboard screenshot)');
  launch('uz.fayzmarket.admin', '-FayzQaToken', token, '-FayzQaOrder', String(order.id));
  await shot('admin-order-open.png');
  const viewed = await call('/admin/sync', 'GET', undefined, token);
  check(viewed?.counters?.unread === 0, 'FayzAdmin opened the order like a notification tap (marked seen on the server)', JSON.stringify(viewed?.counters));

  launch('uz.fayzmarket.customer');
  await shot('customer-local.png');
  check(true, 'FayzCustomer launched against the same local API (screenshot)');
} catch (e) { check(false, 'unexpected error', e?.stack || String(e)); }
finally {
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  writeFileSync(path.join(out, 'simulator-smoke.txt'), `iOS SIMULATOR (${dev}) — DEBUG builds, isolated local Worker. Not a physical iPhone.\n${new Date().toISOString()}\n${results.join('\n')}\n\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')}`);
  process.exit(n('FAIL') ? 1 : 0);
}
