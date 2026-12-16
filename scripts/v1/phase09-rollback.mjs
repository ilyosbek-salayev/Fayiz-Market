// V2.0 Phase 09 — rollback rehearsal on an ISOLATED local D1: the PREVIOUS Worker code (git archive of ROLLBACK_COMMIT,
// default 99c6961) runs on the database that already has migration 0013 and CRM data; then the new code again.
//   node scripts/v1/phase09-rollback.mjs
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), OLD = process.env.ROLLBACK_COMMIT || '99c6961';
const PORT = Number(process.env.QA_PORT || 8884), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 400) : ''}`); console.log(results.at(-1)); };
const alive = () => fetch(API + '/health').then(r => r.json(), () => null), pause = ms => new Promise(r => setTimeout(r, ms));
if (await alive()) { console.error(`Port ${PORT} is in use`); process.exit(2); }
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p09rb-')), db = path.join(dir, 'db'), old = path.join(dir, 'old'); mkdirSync(old); mkdirSync(db);
execFileSync('bash', ['-c', `git -C "${ROOT}" archive ${OLD} apps/api packages package.json tsconfig.base.json | tar -x -C "${old}"`]);
// Third-party modules are shared; the workspace package must be the OLD one.
mkdirSync(path.join(old, 'node_modules/@fayz'), { recursive: true });
for (const e of readdirSync(path.join(ROOT, 'node_modules'))) if (e !== '@fayz') symlinkSync(path.join(ROOT, 'node_modules', e), path.join(old, 'node_modules', e));
symlinkSync(path.join(old, 'packages/shared'), path.join(old, 'node_modules/@fayz/shared'));
const migrate = () => execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'fayz-market', '--local', '--persist-to', db], { cwd: path.join(ROOT, 'apps/api'), env: { ...process.env, CI: '1' }, stdio: 'ignore' });
let worker;
const start = async root => { worker = spawn('npx', ['wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(PORT), '--inspector-port', '0', '--persist-to', db, ...['ENVIRONMENT:development', 'OTP_DEV_ECHO:1', 'BOOTSTRAP_SECRET:qa-bootstrap', `PUBLIC_BASE_URL:${API}`, `APP_ORIGIN:${API}`, 'FEATURE_PREVIEW:promotions,loyalty,crm'].flatMap(v => ['--var', v])], { cwd: path.join(root, 'apps/api'), stdio: 'ignore', detached: true }); for (let i = 0; i < 120; i++) { const h = await alive(); if (h) return h; await pause(500); } throw new Error('Worker did not start'); };
const stop = async () => { try { process.kill(-worker.pid); } catch { /* gone */ } for (let i = 0; i < 40 && await alive(); i++) await pause(250); };
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
const sql = command => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'fayz-market', '--local', '--persist-to', db, '--json', '--command', command], { cwd: path.join(ROOT, 'apps/api'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0].results;
let code = 1;
try {
  migrate(); let h = await start(ROOT); check(h.schema.required >= '0013_crm.sql' && h.schema.ok, 'new Worker on 0013 or newer', h.schema);
  const who = { email: 'p09rb@example.invalid', password: 'Phase09Rollback-2026' }; await call('/admin/bootstrap', 'POST', who); const owner = 'Bearer ' + (await call('/admin/login', 'POST', who)).data.token;
  await call('/admin/payment-settings', 'PUT', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'free' }, owner); await call('/admin/features/crm', 'PUT', { enabled: true }, owner);
  const cat = (await call('/admin/categories', 'POST', { name: 'Sinov', slug: 'sinov' }, owner)).data.id, pid = (await call('/admin/products', 'POST', { name: 'Mahsulot', slug: 'mahsulot', description: '', categoryId: cat, price: 100000, stock: 50, active: true, featured: false, images: [] }, owner)).data.id;
  const register = async (phone, name) => { const otp = (await call('/auth/otp', 'POST', { phone, purpose: 'register' })).data.devCode, r = (await call('/auth/register', 'POST', { phone, code: otp, password: 'Mijoz-parol-2026', name })).data; return { id: r.customer.id, phone, name, auth: 'Customer ' + r.token }; };
  const one = await register('+998901230091', 'Birinchi Sinov'), two = await register('+998901230092', 'Ikkinchi Sinov');
  const buy = who => call('/orders', 'POST', { customerName: who.name, phone: who.phone, address: 'Toshkent, 1-uy', note: '', items: [{ productId: pid, quantity: 1 }] }, who.auth);
  const finish = async id => { for (const s of ['confirmed', 'preparing', 'shipped', 'delivered']) await call(`/admin/orders/${id}/status`, 'PATCH', { status: s }, owner); return call(`/admin/orders/${id}/payment/confirm`, 'POST', {}, owner); };
  await finish((await buy(one)).data.order.id);
  await call('/admin/crm/consent-text', 'PUT', { uz: 'Aksiyalar haqida xabar olishga roziman (sinov).', ru: 'Согласен получать сообщения об акциях (тест).', channels: ['sms'], renew: true, approved: false, baseVersion: 0 }, owner);
  for (const w of [one, two]) { await call('/customer/marketing', 'PUT', { channel: 'sms', granted: true, textVersion: 1 }, w.auth); await call(`/admin/crm/customers/${w.id}/notes`, 'POST', { body: 'Eslatma: ' + w.name }, owner); await call('/admin/crm/cases', 'POST', { customerId: w.id, kind: 'question', subject: 'Savol: ' + w.name, body: 'Matn' }, owner); }
  check((await call('/admin/crm/marketing/candidates', 'POST', { campaign: 'sinov-1', channel: 'sms', customerIds: [one.id, two.id] }, owner)).data.queued === 2, 'CRM data of two customers: consent, note, case, waiting campaign');
  await stop();

  h = await start(old); check(h.schema.applied >= '0013_crm.sql' && h.schema.ok && h.schema.required < '0013', `previous Worker (${OLD}) is healthy on the new schema`, h.schema);
  check((await call('/admin/crm/customers', 'GET', undefined, owner)).status === 404 && (await call('/customer/marketing', 'GET', undefined, one.auth)).status === 404, 'previous Worker: there is no CRM');
  const login = await call('/auth/login', 'POST', { phone: one.phone, password: 'Mijoz-parol-2026' }), order = await buy(one); check(login.status === 200 && order.status === 201 && order.data.order.total === 100000, 'previous Worker: sign-in and checkout work', order.data);
  check((await call('/customer/orders', 'GET', undefined, one.auth)).data.orders.length === 2 && (await call('/auth/me', 'PATCH', { name: 'Birinchi Yangi' }, one.auth)).data.customer.name === 'Birinchi Yangi', 'previous Worker: order history and profile work');
  check((await finish(order.data.order.id)).status === 200, 'previous Worker: order completed and paid');
  check((await call('/auth/me', 'DELETE', { confirm: 'DELETE' }, two.auth)).status === 200, 'previous Worker: account deletion works');
  await stop();
  const gone = sql(`SELECT (SELECT body FROM crm_notes WHERE customer_id=${two.id}) AS note,(SELECT subject FROM crm_cases WHERE customer_id=${two.id}) AS subject,(SELECT status FROM marketing_queue WHERE customer_id=${two.id}) AS queue,(SELECT granted FROM marketing_consents WHERE customer_id=${two.id} ORDER BY id DESC LIMIT 1) AS consent`)[0];
  check(gone.note === '' && gone.subject === '' && gone.queue === 'blocked' && gone.consent === 0, 'deletion by the previous Worker still erased staff texts and withdrew the consent', gone);

  await start(ROOT); const card = (await call('/admin/crm/customers/' + one.id, 'GET', undefined, owner)).data;
  check(card.stats.spent === 200000 && card.stats.purchases === 2 && card.customer.name === 'Birinchi Yangi', 'back on the new Worker: statistics include what happened meanwhile', card.stats);
  check(card.consents[0].granted && (await call(`/admin/crm/customers/${one.id}/notes`, 'GET', undefined, owner)).data.notes.length === 1 && (await call('/admin/crm/cases', 'GET', undefined, owner)).data.total === 2, 'consent, note and cases survived both switches');
} catch (e) { check(false, 'script completed', String(e?.stack || e)); }
finally { await stop(); rmSync(dir, { recursive: true, force: true }); const failed = results.filter(r => r.startsWith('FAIL')).length; console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`); code = failed ? 1 : 0; }
process.exit(code);
