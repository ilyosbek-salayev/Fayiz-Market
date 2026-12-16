// V2.0 Phase 12 — migration and rollback rehearsal on an ISOLATED local D1: a shop working on the PREVIOUS code and schema (git
// archive of ROLLBACK_COMMIT, default 8fb29b7) gets migration 0015, the new Worker uses it, the previous Worker runs on it, then the
// new one again. Nothing is deleted on the way back.      node scripts/v1/phase12-rollback.mjs
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), OLD = process.env.ROLLBACK_COMMIT || '8fb29b7';
const PORT = Number(process.env.QA_PORT || 8904), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 400) : ''}`); console.log(results.at(-1)); };
const alive = () => fetch(API + '/health').then(r => r.json(), () => null), pause = ms => new Promise(r => setTimeout(r, ms));
if (await alive()) { console.error(`Port ${PORT} is in use`); process.exit(2); }
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p12rb-')), db = path.join(dir, 'db'), old = path.join(dir, 'old'); mkdirSync(old); mkdirSync(db);
execFileSync('bash', ['-c', `git -C "${ROOT}" archive ${OLD} apps/api packages package.json tsconfig.base.json | tar -x -C "${old}"`]);
// Third-party modules are shared; the workspace package must be the OLD one.
mkdirSync(path.join(old, 'node_modules/@fayz'), { recursive: true });
for (const e of readdirSync(path.join(ROOT, 'node_modules'))) if (e !== '@fayz') symlinkSync(path.join(ROOT, 'node_modules', e), path.join(old, 'node_modules', e));
symlinkSync(path.join(old, 'packages/shared'), path.join(old, 'node_modules/@fayz/shared'));
const migrate = root => execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'fayz-market', '--local', '--persist-to', db], { cwd: path.join(root, 'apps/api'), env: { ...process.env, CI: '1' }, stdio: 'ignore' });
let worker;
const start = async root => { worker = spawn('npx', ['wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(PORT), '--inspector-port', '0', '--persist-to', db, ...['ENVIRONMENT:development', 'OTP_DEV_ECHO:1', 'BOOTSTRAP_SECRET:qa-bootstrap', `PUBLIC_BASE_URL:${API}`, `APP_ORIGIN:${API}`, 'FEATURE_PREVIEW:promotions,loyalty,crm,inventory,finance,smart_search,chat,notification_center'].flatMap(v => ['--var', v])], { cwd: path.join(root, 'apps/api'), stdio: 'ignore', detached: true }); for (let i = 0; i < 120; i++) { const h = await alive(); if (h) return h; await pause(500); } throw new Error('Worker did not start'); };
const stop = async () => { try { process.kill(-worker.pid); } catch { /* gone */ } for (let i = 0; i < 40 && await alive(); i++) await pause(250); };
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
const sql = command => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'fayz-market', '--local', '--persist-to', db, '--json', '--command', command], { cwd: path.join(ROOT, 'apps/api'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0].results;
let code = 1;
try {
  // ---------- A working shop before Phase 12 ----------
  migrate(old); let h = await start(old); check(h.schema.ok && h.schema.applied < '0015', `previous Worker (${OLD}) on its own schema ${h.schema.applied}`, h.schema); const hasCrm = h.schema.applied >= '0013';
  const who = { email: 'p12rb@example.invalid', password: 'Phase12Rollback-2026' }; await call('/admin/bootstrap', 'POST', who); const owner = 'Bearer ' + (await call('/admin/login', 'POST', who)).data.token;
  await call('/admin/payment-settings', 'PUT', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'free' }, owner);
  const cat = (await call('/admin/categories', 'POST', { name: 'Sinov', slug: 'sinov' }, owner)).data.id, base = { description: '', categoryId: cat, price: 100000, stock: 50, active: true, featured: false, images: [] };
  const ids = {}; for (const [slug, name] of [['gilof', 'Telefon gʻilofi'], ['kabel', 'USB kabel'], ['soat', 'Aqlli soat']]) ids[slug] = (await call('/admin/products', 'POST', { ...base, name, slug }, owner)).data.id;
  const otp = await call('/auth/otp', 'POST', { phone: '+998905000001', purpose: 'register' }), reg = (await call('/auth/register', 'POST', { phone: '+998905000001', code: otp.data.devCode, password: 'Mijoz-parol-2026', name: 'Ali Sinov' })).data, ali = { id: reg.customer.id, auth: 'Customer ' + reg.token };
  const buy = async () => (await call('/orders', 'POST', { customerName: 'Ali Sinov', phone: '+998905000001', address: 'Toshkent, 1-uy', note: '', items: [{ productId: ids.gilof, quantity: 1 }] }, ali.auth)).data.order, to = async (id, ...l) => { let r; for (const status of l) r = await call(`/admin/orders/${id}/status`, 'PATCH', { status }, owner); return r.status; };
  const o1 = await buy(); await to(o1.id, 'confirmed'); if (hasCrm) { await call('/admin/features/crm', 'PUT', { enabled: true }, owner); await call('/admin/crm/cases', 'POST', { customerId: ali.id, kind: 'question', subject: 'Eski ichki ish', body: 'Eski matn' }, owner); } await stop();

  // ---------- Migration on real data ----------
  const COUNT = `SELECT (SELECT COUNT(*) FROM orders) AS o,(SELECT COUNT(*) FROM products) AS p,(SELECT SUM(stock) FROM products) AS s,(SELECT COUNT(*) FROM notifications) AS n,(SELECT COUNT(*) FROM customers) AS c,(SELECT COUNT(*) FROM order_events) AS e${hasCrm ? ',(SELECT COUNT(*) FROM crm_cases) AS k,(SELECT COUNT(*) FROM crm_case_events) AS ke' : ''}`;
  const before = sql(COUNT)[0]; migrate(ROOT); const after = sql(COUNT)[0]; check(JSON.stringify(before) === JSON.stringify(after), 'the migration changes no existing row', { before, after });
  h = await start(ROOT); check(h.schema.applied >= '0015_search_chat_notices.sql' && h.schema.ok, 'new Worker on 0015', h.schema); const find = async q => (await call('/products?sort=relevance&q=' + encodeURIComponent(q))).data.products.map(p => p.slug);
  check((await find('telfon')).length === 0 && (await call('/admin/notifications?after=0', 'GET', undefined, owner)).data.notifications.length === 1, 'flags still off: the same answers as before');
  for (const f of ['smart_search', 'crm', 'chat', 'notification_center']) await call('/admin/features/' + f, 'PUT', { enabled: true }, owner);
  check((await find('telfon')).join() === 'gilof' && (await call('/admin/notifications/feed', 'GET', undefined, owner)).data.unread === 0, 'switched on: products made before are found; old notices are not suddenly unread');
  const list0 = (await call('/customer/cases', 'GET', undefined, ali.auth)).data.total, k = (await call('/customer/cases', 'POST', { kind: 'question', orderId: o1.id, body: 'Qachon keladi?', sendKey: 'rollback-key-0000001' }, ali.auth)).data.case; await call(`/admin/crm/cases/${k.id}/messages`, 'POST', { body: 'Ertaga', sendKey: 'rollback-key-0000002' }, owner); check(list0 === 0 && k.id, 'an old internal case stays invisible to the customer; a new conversation works'); await stop();

  // ---------- The previous Worker on the new schema ----------
  h = await start(old); check(h.schema.applied >= '0015' && h.schema.ok, `previous Worker (${OLD}) is healthy on the new schema`, h.schema);
  const o2 = await buy(), st = await to(o2.id, 'confirmed', 'preparing', 'shipped', 'delivered'), ren = await call('/admin/products/' + ids.kabel, 'PUT', { ...base, name: 'Tezkor quvvatlagich', slug: 'kabel' }, owner), made = await call('/admin/products', 'POST', { ...base, name: 'Simsiz quloqchin', slug: 'quloqchin' }, owner), gone = await call('/admin/products/' + ids.soat, 'PUT', { ...base, name: 'Aqlli soat', slug: 'soat', active: false }, owner);
  check(o2?.id && st === 200 && ren.status === 200 && made.status === 201 && gone.status === 200 && (await call('/products?q=quloqchin')).data.total === 1 && (await call('/customer/cases', 'GET', undefined, ali.auth)).status === 404 && (await call('/admin/notifications?after=0', 'GET', undefined, owner)).data.notifications.some(n => n.orderId === o2.id), 'previous Worker: checkout, delivery, product edits, plain search and notices work as before', { st, ren: ren.status, made: made.data });
  if (hasCrm) { const l = await call('/admin/crm/cases', 'GET', undefined, owner); check(l.status === 200 && l.data.total === 2, 'previous Worker: the case list still opens', l.data); } await stop();

  // ---------- Forward again ----------
  await start(ROOT); check((await find('зарядка')).join() === 'kabel' && (await find('наушники')).join() === 'quloqchin' && (await find('soat')).length === 0, 'forward again: what the old code renamed, added and hid is already right in the search', [await find('зарядка'), await find('soat')]);
  const t = (await call('/customer/cases/' + k.id, 'GET', undefined, ali.auth)).data; check(t.messages.map(m => m.body).join() === 'Qachon keladi?,Ertaga' && (await call('/customer/notices', 'GET', undefined, ali.auth)).data.notices.some(n => n.kind === 'case_reply'), 'messages and notices survived both switches', t);
} catch (e) { check(false, 'script completed', String(e?.stack || e)); }
finally { await stop(); rmSync(dir, { recursive: true, force: true }); const failed = results.filter(r => r.startsWith('FAIL')).length; console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`); code = failed ? 1 : 0; }
process.exit(code);
