// Fayz Market V2.0 Phase 02 — feature flag API, literal search, unchanged public contracts, against an ISOLATED local
// Worker (fresh D1). Production is never contacted.   node scripts/v1/phase02-verify.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = Number(process.env.QA_PORT || 8851), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p02-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, { method = 'GET', body, auth } = {}) => {
  const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const login = async (email, password) => 'Bearer ' + (await call('/admin/login', { method: 'POST', body: { email, password } })).data?.token;
let exitCode = 0;
try {
  const OWNER = { email: 'p02-owner@example.invalid', password: 'Phase02Owner-2026-check' };
  const MANAGER = { email: 'p02-manager@example.invalid', password: 'Phase02Manager-2026-check' };
  const COURIER = { email: 'p02-courier@example.invalid', password: 'Phase02Courier-2026-check' };
  await call('/admin/bootstrap', { method: 'POST', body: OWNER });
  const owner = await login(OWNER.email, OWNER.password);
  await call('/admin/users', { method: 'POST', auth: owner, body: { ...MANAGER, role: 'manager', name: 'Menejer' } });
  const cc = await call('/admin/users', { method: 'POST', auth: owner, body: { ...COURIER, role: 'courier', name: 'Kuryer', phone: '+998901112233' } });
  if (cc.status !== 201) console.log('courier create', cc.status, JSON.stringify(cc.data));
  const manager = await login(MANAGER.email, MANAGER.password), courier = await login(COURIER.email, COURIER.password);

  // Feature flags
  check((await call('/admin/features')).status === 401, 'GET /admin/features without session → 401');
  const cr = await call('/admin/features', { auth: courier });
  check(cr.status === 403, 'courier cannot read features → 403', cr.status + ' ' + JSON.stringify(cr.data) + ' token:' + String(courier).length);
  const list = await call('/admin/features', { auth: manager });
  const byKey = Object.fromEntries((list.data?.features || []).map(f => [f.key, f]));
  check(list.status === 200 && byKey.analytics?.enabled === true && byKey.promotions?.enabled === false && byKey.promotions?.ready === false, 'manager reads registry: analytics on, unfinished modules off', JSON.stringify(list.data).slice(0, 200));
  check(Object.values(byKey).filter(f => f.enabled).length === 1, 'fresh store: only analytics enabled');
  check((await call('/admin/features/analytics', { method: 'PUT', auth: manager, body: { enabled: false } })).status === 403, 'manager cannot switch a feature → 403');
  const notReady = await call('/admin/features/promotions', { method: 'PUT', auth: owner, body: { enabled: true } });
  check(notReady.status === 409 && notReady.data?.error?.code === 'FEATURE_NOT_READY', 'owner cannot enable an unfinished module → 409 FEATURE_NOT_READY');
  check((await call('/admin/features/nope', { method: 'PUT', auth: owner, body: { enabled: true } })).status === 404, 'unknown feature → 404');
  check((await call('/admin/features/analytics', { method: 'PUT', auth: owner, body: { enabled: 'yes' } })).status === 400, 'non-boolean body → 400');
  const off = await call('/admin/features/analytics', { method: 'PUT', auth: owner, body: { enabled: false } });
  check(off.status === 200 && off.data.enabled === false, 'owner switches analytics off → 200');
  const sf = await call('/storefront');
  check(sf.data?.features?.analytics === false && Object.keys(sf.data.features).length === 1, '/storefront.features keeps its shape ({ analytics: false } only)', JSON.stringify(sf.data?.features));
  check((await call('/admin/analytics/settings', { auth: owner })).data?.enabled === false, 'existing analytics settings endpoint sees the same switch');
  await call('/admin/features/analytics', { method: 'PUT', auth: owner, body: { enabled: true } });
  check((await call('/storefront')).data?.features?.analytics === true, 'switching back on is visible in /storefront');
  const audit = await call('/admin/audit', { auth: owner });
  check(JSON.stringify(audit.data || {}).includes('feature.set'), 'feature changes are written to the audit log');

  // Literal search (SEC-007)
  const cat = await call('/admin/categories', { method: 'POST', auth: owner, body: { name: 'Kiyim', slug: 'kiyim' } });
  for (const [name, slug] of [['Futbolka 100% paxta', 'futbolka'], ['Shim', 'shim'], ['Ko_ylak', 'koylak']]) await call('/admin/products', { method: 'POST', auth: owner, body: { name, slug, description: 'QA', categoryId: cat.data.id, price: 50000, stock: 5, active: true, featured: false, images: [] } });
  const pct = await call('/products?q=' + encodeURIComponent('%'));
  check(pct.status === 200 && pct.data.products.length === 1 && pct.data.products[0].slug === 'futbolka', 'search "%" matches only the product containing %', JSON.stringify(pct.data?.products?.map(p => p.slug)));
  const under = await call('/products?q=' + encodeURIComponent('o_y'));
  check(under.data.products.length === 1 && under.data.products[0].slug === 'koylak', 'search "o_y" matches the literal underscore only');
  check((await call('/products?q=shim')).data.products.length === 1, 'ordinary search still works');

  // Unchanged contracts after the index.ts split
  check((await call('/products?sort=bad')).data?.error?.code === 'INVALID_SORT', 'GET /products invalid sort → INVALID_SORT (unchanged)');
  check((await call('/admin/users', { auth: manager })).data?.error?.message === 'Faqat egasi ruxsat etilgan', 'owner-only message of moved routes unchanged');
  check((await call('/orders/1')).status === 401, 'GET /orders/:id without token → 401 (unchanged)');
} catch (error) {
  check(false, 'phase 02 verification completed', error?.stack || error);
} finally {
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  await pause(500); rmSync(dir, { recursive: true, force: true });
}
const failed = results.filter(r => r.startsWith('FAIL')).length;
console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`);
if (failed) exitCode = 1;
process.exit(exitCode);
