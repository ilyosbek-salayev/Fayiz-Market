// Fayz Market V2.0 Phase 09 — CRM against an ISOLATED local Worker with a fresh D1: staff rights (TEST A), data
// minimization (B), marketing consent and campaign candidates (C), net purchases and segments (D), identity (E), ownership
// (F), promo order → cancel / refund, notes, cases, account deletion, flag off. A local mock stands in for FCM, so the
// service messages are really delivered somewhere. Synthetic data; production is never contacted.
//   node scripts/v1/phase09-verify.mjs        (QA_PORT to change the port)
import { execFileSync, spawn } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = Number(process.env.QA_PORT || 8881), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 600) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms)), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
if (await fetch(API + '/health').then(() => true, () => false)) { console.error(`Port ${PORT} is already in use — set QA_PORT`); process.exit(2); }
const pushes = [];
const mock = createServer(async (req, res) => {
  const chunks = []; for await (const ch of req) chunks.push(ch); const raw = Buffer.concat(chunks).toString(), json = b => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
  if (req.url === '/google-oauth/token') return json({ access_token: 'mock', expires_in: 3600 });
  if (/messages:send$/.test(req.url)) { pushes.push(JSON.parse(raw).message); return json({ name: 'x' }); }
  json({});
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p09-')), db = path.join(dir, 'db'), envFile = path.join(dir, 'providers.env');
const account = { type: 'service_account', project_id: 'fayz-qa-mock', client_email: 'fcm@fayz-qa-mock.iam.gserviceaccount.com', private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) };
writeFileSync(envFile, `DEV_MOCK_PROVIDERS=http://127.0.0.1:${mock.address().port}\nFCM_SERVICE_ACCOUNT='${JSON.stringify(account)}'\n`, { mode: 0o600 });
const log = path.join(dir, 'worker.log'), logFd = openSync(log, 'a');
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), db], { env: { ...process.env, QA_PORT: String(PORT), QA_ENV_FILE: envFile, QA_FEATURE_PREVIEW: 'promotions,loyalty,crm,delivery_notifications' }, stdio: ['ignore', logFd, logFd], detached: true });
let up = false; for (let i = 0; i < 240 && !up; i++) { up = await fetch(API + '/health').then(r => r.ok, () => false); if (!up) await pause(500); }
const call = async (p, { method = 'GET', body, auth } = {}) => {
  const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const get = (p, auth) => call(p, { auth }), post = (p, body, auth) => call(p, { method: 'POST', body, auth }), put = (p, body, auth) => call(p, { method: 'PUT', body, auth }), patch = (p, body, auth) => call(p, { method: 'PATCH', body, auth }), del = (p, body, auth) => call(p, { method: 'DELETE', body, auth });
/** This run's own database file: only for moving time and proving what the database itself refuses. */
const sql = command => { try { return JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'fayz-market', '--local', '--persist-to', db, '--json', '--command', command], { cwd: path.join(ROOT, 'apps/api'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0].results; } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); } };
const code = r => r.data?.error?.code;
let exitCode = 0;
try {
  const health = await get('/health');
  check(up && health.data?.schema?.applied >= '0013_crm.sql' && health.data.schema.ok, 'isolated Worker of this run on schema 0013 or newer', health.data);
  const pw = 'Phase09Check-2026-local', mail = r => `p09-${r}@example.invalid`;
  await post('/admin/bootstrap', { email: mail('owner'), password: pw });
  const login = async r => 'Bearer ' + (await post('/admin/login', { email: mail(r), password: pw })).data?.token;
  const owner = await login('owner'), staffId = {};
  for (const [name, role] of [['manager', 'manager'], ['limited', 'manager'], ['courier', 'courier'], ['courier2', 'courier']]) staffId[name] = (await post('/admin/users', { email: mail(name), password: pw, role, name, phone: '+998901112233' }, owner)).data.id;
  const manager = await login('manager'), limited = await login('limited'), courier = await login('courier'), courier2 = await login('courier2');
  const register = async (phone, name) => { const otp = await post('/auth/otp', { phone, purpose: 'register' }); const r = await post('/auth/register', { phone, code: otp.data?.devCode, password: 'Mijoz-parol-2026', name }); return { auth: 'Customer ' + r.data?.token, id: r.data?.customer?.id, phone, name }; };
  const ali = await register('+998901000001', 'Ali Valiyev'), ali2 = await register('+998901000002', 'Ali Valiyev'), guli = await register('+998901000003', 'Guli Sinov');
  const cat = (await post('/admin/categories', { name: 'Sinov', slug: 'sinov' }, owner)).data.id;
  const add = async (slug, price) => (await post('/admin/products', { name: 'Mahsulot ' + slug, slug, description: '', categoryId: cat, price, stock: 1000, active: true, featured: false, images: [] }, owner)).data?.id;
  const item = await add('item', 100_000);
  await put('/admin/payment-settings', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'fixed', deliveryFee: 15_000 }, owner);
  check(ali.id && ali2.id && guli.id && item && staffId.courier2, 'fixtures: five staff, three customers, a product');
  const place = async (who, n, pricing) => (await post('/orders', { customerName: who?.name || 'Mehmon', phone: who?.phone || '+998909990000', address: 'Toshkent, Maxfiy koʻcha 77', note: 'eshik kodi 4321', items: [{ productId: item, quantity: n }], ...(pricing ? { pricing } : {}) }, who?.auth)).data.order;
  const finish = async o => { for (const status of ['confirmed', 'preparing', 'shipped', 'delivered']) await patch(`/admin/orders/${o.id}/status`, { status }, owner); await post(`/admin/orders/${o.id}/payment/confirm`, {}, owner); };
  const crm = (p, auth = owner) => get('/admin/crm' + p, auth), card = async (who, auth) => (await crm('/customers/' + who.id, auth)).data;

  // ---------- Flag off ----------
  const paths = ['/admin/crm/me', '/admin/crm/customers', `/admin/crm/customers/${ali.id}`, '/admin/crm/cases', '/admin/crm/settings'];
  check((await Promise.all(paths.map(p => get(p, owner)))).every(r => r.status === 404 && code(r) === 'FEATURE_DISABLED') && (await get('/customer/marketing', ali.auth)).status === 404, 'flag off: every CRM and consent route answers 404');
  for (const f of ['promotions', 'loyalty']) await put('/admin/features/' + f, { enabled: true }, owner);
  const lookupOff = await get('/admin/commerce/customers?q=Guli', manager); check(lookupOff.data.customers[0]?.phone === guli.phone, 'flag off: the Phase 08 customer lookup of a manager is unchanged', lookupOff.data);
  check((await put('/admin/features/crm', { enabled: true }, manager)).status === 403 && (await put('/admin/features/crm', { enabled: true }, owner)).status === 200, 'flag crm: owner only (preview Worker)');

  // ---------- TEST A: rights ----------
  const routes = [['GET', '/me'], ['GET', '/customers'], ['GET', `/customers/${ali.id}`], ['GET', `/customers/${ali.id}/orders`], ['GET', `/customers/${ali.id}/notes`], ['POST', `/customers/${ali.id}/notes`], ['POST', `/customers/${ali.id}/consent/revoke`], ['GET', '/cases'], ['POST', '/cases'], ['PATCH', '/cases/1'], ['GET', '/settings'], ['PUT', '/policy'], ['PUT', '/consent-text'], ['PUT', `/access/${staffId.manager}`], ['POST', '/marketing/candidates'], ['POST', '/marketing/release'], ['GET', '/segments/new/members'], ['DELETE', '/notes/1']];
  const sweep = async auth => [...new Set(await Promise.all(routes.map(async ([method, p]) => (await call('/admin/crm' + p, { method, auth, body: method === 'GET' ? undefined : {} })).status)))];
  check(same(await sweep(undefined), [401]), 'TEST A: no session → 401 on all 18 CRM routes', await sweep(undefined));
  check(same(await sweep(ali.auth), [401]), 'TEST A: a customer session → 401 on all 18');
  check(same(await sweep(courier), [403]), 'TEST A: courier → 403 on all 18', await sweep(courier));
  check((await crm('/customers')).status === 200, 'TEST A: owner reads the customer list');
  check((await crm('/customers', manager)).status === 403 && same((await crm('/me', manager)).data.caps, []), 'TEST A: a manager without a grant sees nothing (no default right)');
  const grant = (who, caps, auth = owner) => put(`/admin/crm/access/${staffId[who]}`, { caps }, auth);
  check((await grant('manager', ['view'], manager)).status === 403, 'TEST A: a manager cannot grant rights, not even to themself');
  check((await grant('courier', ['view'])).status === 404, 'TEST A: a courier cannot be given CRM rights');
  check((await grant('limited', ['contact'])).status === 400 && (await grant('limited', ['view', 'root'])).status === 400, 'TEST A: meaningless or unknown rights are refused');
  await grant('manager', ['view', 'contact', 'notes', 'cases', 'offers']); await grant('limited', ['view']);
  const asOwner = (await crm('/customers')).data.customers, asManager = (await crm('/customers', manager)).data.customers, asLimited = (await crm('/customers', limited)).data.customers;
  check(same(asOwner.map(x => x.phone), asManager.map(x => x.phone)) && asManager.some(x => x.phone === ali.phone), 'TEST A: the granted manager sees what the owner sees');
  check(asLimited.length === 3 && asLimited.every(x => /^\+998 •• ••• \d\d \d\d$/.test(x.phone)) && !JSON.stringify(await card(ali, limited)).includes(ali.phone), 'TEST A: restricted staff get masked numbers in the list and on the card', asLimited);
  check((await crm(`/customers/${ali.id}/notes`, limited)).status === 403 && (await crm('/cases', limited)).status === 403 && (await post(`/admin/crm/customers/${ali.id}/notes`, { body: 'salom' }, limited)).status === 403 && (await crm('/settings', manager)).status === 403, 'TEST A: rights are separate: no notes, no cases; settings are the owner’s');
  check((await crm('/customers?q=9010000', limited)).data.total === 0 && (await crm('/customers?q=901000001', limited)).data.total === 1 && (await crm('/customers?q=9010000', manager)).data.total === 3, 'TEST A: restricted staff cannot fish out a number digit by digit');
  const masked = (await get('/admin/commerce/customers?q=Guli', limited)).data.customers[0]; check(masked?.phone.includes('••') && (await grant('limited', [])).status === 200 && (await get('/admin/commerce/customers?q=Guli', limited)).status === 403, 'TEST A: the Phase 08 lookup is no way around the rights', masked);
  await grant('limited', ['view']);

  // ---------- TEST D: net purchases ----------
  const o1 = await place(ali, 1), o2 = await place(ali, 2), o3 = await place(ali, 3);
  check([o1, o2, o3].map(o => o.total - 15_000).join() === '100000,200000,300000', 'TEST D: three orders of 100 000, 200 000 and 300 000 (+15 000 delivery each)');
  await finish(o1); await finish(o3); check((await patch(`/admin/orders/${o2.id}/status`, { status: 'cancelled' }, owner)).status === 200, 'TEST D: the second one is cancelled');
  check((await card(ali)).stats.spent === 400_000, 'TEST D: before the return 100 000 + 300 000, cancelled and delivery left out', (await card(ali)).stats);
  // A policy is needed by Phase 08 for returns of orders without a snapshot; the numbers are synthetic.
  const policy = { stacking: 'stack', promoWithAuto: true, bonusWithPromotions: true, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 100, earnWhen: 'delivered_paid', ttlDays: 0, maxRedeemBp: 5000, minOrderForRedeem: 0, tiers: [{ name: 'Standard', minSpent: 0, earnBp: 100 }, { name: 'Silver', minSpent: 300_000, earnBp: 200 }] } };
  await put('/admin/commerce/policy', { config: policy, approved: false, baseVersion: 0 }, owner);
  const line = (await get(`/admin/orders/${o3.id}`, owner)).data.order.items[0].id;
  check((await post(`/admin/orders/${o3.id}/returns`, { requestId: randomUUID(), reason: 'Mijoz qaytardi', items: [{ orderItemId: line, quantity: 1 }] }, owner)).data.return.money === 100_000, 'TEST D: 100 000 of the third order is returned');
  const d = await card(ali), points = (await get(`/admin/loyalty/customers/${ali.id}`, owner)).data.loyalty;
  check(d.stats.spent === 300_000 && d.stats.purchases === 2 && d.stats.cancelled === 1 && d.stats.returned === 100_000 && d.stats.placed === 3, 'TEST D: CRM net purchases = 300 000, two purchases', d.stats);
  check(points.spent === 300_000 && d.loyalty.tier.name === 'Silver', 'TEST D: the same 300 000 as the Phase 08 level, no second formula', points);
  check((await crm('/customers?sort=spent')).data.customers[0].spent === 300_000 && (await crm('/customers')).data.customers.find(x => x.id === ali.id).spent === 300_000, 'TEST D: list and card agree, whichever way the list is sorted');
  const unpaid = await place(ali2, 5); for (const status of ['confirmed', 'preparing', 'shipped', 'delivered']) await patch(`/admin/orders/${unpaid.id}/status`, { status }, owner);
  const a2 = (await card(ali2)).stats; check(a2.spent === 0 && a2.purchases === 0 && a2.unpaid === 1, 'a delivered but unpaid order is not a purchase yet', a2);
  const g1 = await place(guli, 1); await finish(g1); const gl = (await get(`/admin/orders/${g1.id}`, owner)).data.order.items[0].id; await post(`/admin/orders/${g1.id}/returns`, { requestId: randomUUID(), reason: 'Hammasi qaytdi', items: [{ orderItemId: gl, quantity: 1 }] }, owner);
  const gs = (await card(guli)).stats; check(gs.purchases === 0 && gs.spent === 0 && gs.returned === 100_000, 'an order returned completely is no purchase at all', gs);

  // ---------- Segments ----------
  const empty = { newDays: null, repeatOrders: null, frequent: null, dormantDays: null, orderBands: [], spendBands: [] };
  check((await crm('/customers')).data.policyReady === false && (await crm('/customers?segment=repeat')).status === 404, 'no criteria yet: no segment exists, the list says so');
  const setPolicy = (config, baseVersion, auth = owner, approved = false) => put('/admin/crm/policy', { config, approved, baseVersion }, auth);
  check((await setPolicy(empty, 0, manager)).status === 403, 'segment criteria: owner only');
  check((await setPolicy({ ...empty, newDays: 30, repeatOrders: 2, frequent: { orders: 2, days: 30 }, dormantDays: 90, orderBands: [{ name: '2+ xarid', min: 2 }], spendBands: [{ name: 'Doimiy', min: 200_000 }, { name: 'VIP', min: 1_000_000 }] }, 0)).data?.policy?.source === 'test', 'segment criteria saved as synthetic test values');
  check((await setPolicy(empty, 0)).status === 409, 'segment criteria: a stale window cannot overwrite');
  const seg = async key => (await crm(`/customers?segment=${encodeURIComponent(key)}`)).data.customers.map(x => x.id);
  const expected = { new: [guli.id, ali2.id, ali.id], repeat: [ali.id], frequent: [ali.id], dormant: [], 'orders:0': [ali.id], 'spend:0': [ali.id], 'spend:1': [], 'tier:0': [guli.id, ali2.id], 'tier:1': [ali.id] };
  const got = Object.fromEntries(await Promise.all(Object.keys(expected).map(async k => [k, await seg(k)]))); check(same(got, expected), 'segments: new, repeat, frequent, dormant, by orders, by sum, by level', got);
  const labels = (await card(ali)).segments.map(s => s.key); check(Object.entries(expected).every(([k, ids]) => ids.includes(ali.id) === labels.includes(k)), 'segments: labels on the card match the filter', labels);
  sql(`UPDATE orders SET created_at=datetime('now','-120 days') WHERE customer_id=${ali.id}`); sql(`UPDATE customers SET created_at=datetime('now','-200 days') WHERE id=${ali.id}`);
  check(same(await seg('dormant'), [ali.id]) && same(await seg('frequent'), []) && !(await seg('new')).includes(ali.id) && same(await seg('repeat'), [ali.id]), 'segments follow time: 120 days later dormant, no longer frequent or new');
  check((await seg('spend:0')).length === 1 && (await crm('/customers?segment=spend:0&q=Guli')).data.total === 0, 'segment and search combine');

  // ---------- TEST B: minimization ----------
  await post('/admin/crm/customers/' + ali.id + '/notes', { body: 'Kechqurun qoʻngʻiroq qilish maʼqul' }, manager);
  const list = JSON.stringify((await crm('/customers', manager)).data), hist = JSON.stringify((await crm(`/customers/${ali.id}/orders`, manager)).data), keys = Object.keys((await crm('/customers', manager)).data.customers[0]).sort();
  check(same(keys, ['balance', 'id', 'lastPurchaseAt', 'marketing', 'name', 'openCases', 'phone', 'phoneVerified', 'purchases', 'registeredAt', 'segments', 'spent']), 'TEST B: the list carries exactly the agreed fields', keys);
  const leaks = ['Maxfiy koʻcha', 'eshik kodi', 'Kechqurun', 'password', 'hash', 'token', 'delivery_lat', 'location', 'address', '@example']; check(leaks.every(w => !list.includes(w) && !hist.includes(w)), 'TEST B: no address, location, order note, staff note, hash or token in the list or the history', leaks.filter(w => list.includes(w) || hist.includes(w)));
  const detail = JSON.stringify(await card(ali, manager)); check(['Maxfiy koʻcha', 'eshik kodi', 'Kechqurun', 'password_hash', 'access_hash'].every(w => !detail.includes(w)), 'TEST B: the card has neither notes (own right, own route) nor secrets');
  check((await crm('/customers?limit=2')).data.customers.length === 2 && (await crm('/customers?limit=2&page=2')).data.customers.length === 1 && (await crm('/customers?limit=9999')).data.limit === 50, 'TEST B: pages; nobody can load everybody in one answer');

  // ---------- TEST E: identity ----------
  const twins = (await crm('/customers?q=Ali%20Valiyev')).data.customers; check(twins.length === 2 && twins[0].id !== twins[1].id && twins.find(x => x.id === ali.id).spent === 300_000 && twins.find(x => x.id === ali2.id).spent === 0, 'TEST E: two people with one name stay two accounts with their own purchases', twins);
  await post(`/admin/loyalty/customers/${ali.id}/adjust`, { points: 30_000, reason: 'Sinov uchun', requestId: randomUUID() }, owner);
  const balance = async w => (await card(w)).loyalty.balance; check(await balance(ali) >= 30_000 && await balance(ali2) === 0, 'TEST E: points belong to one account only');
  const guest = await place({ name: 'Ali Valiyev', phone: ali.phone }, 4); await finish(guest);
  const ge = await card(ali); check(ge.stats.spent === 300_000 && ge.stats.placed === 3 && ge.guestOrders === 1 && sql(`SELECT customer_id AS c FROM orders WHERE id=${guest.id}`)[0].c === null, 'TEST E: a guest order with the same phone is mentioned, not attached', ge.stats);
  check((await card(ali, limited)).guestOrders === 0, 'TEST E: the guest hint needs the contact right');

  // ---------- TEST F: ownership ----------
  const swaps = [await get(`/orders/${o1.id}`, ali2.auth), await get(`/orders/${o1.id}/tracking`, ali2.auth), await get(`/customer/orders?customerId=${ali.id}&id=${ali.id}`, ali2.auth), await get(`/customer/marketing?customerId=${ali.id}`, ali2.auth)];
  check(swaps[0].status === 404 && swaps[1].status === 404 && swaps[2].data.orders.every(o => o.phone === ali2.phone), 'TEST F: another customer’s order, tracking and history are out of reach by changing the id', swaps.map(s => s.status));

  // ---------- TEST C: consent ----------
  check((await get('/customer/marketing')).status === 401, 'TEST C: consent settings need the customer’s own session');
  let m = (await get('/customer/marketing', ali.auth)).data.marketing; check(m.available === false && m.channels.length === 0, 'TEST C: without an approved text nothing can be agreed to');
  check((await put('/customer/marketing', { channel: 'push', granted: true, textVersion: 1 }, ali.auth)).status === 409, 'TEST C: … not even by a direct request');
  const text = { uz: 'Aksiya va yangiliklar haqida xabar olishga roziman. Sinov matni.', ru: 'Согласен получать сообщения об акциях и новостях. Тестовый текст.', channels: ['push', 'sms', 'email'], renew: true, approved: false };
  check((await put('/admin/crm/consent-text', { ...text, baseVersion: 0 }, manager)).status === 403 && (await put('/admin/crm/consent-text', { ...text, baseVersion: 0 }, owner)).data?.text?.version === 1, 'TEST C: the text is the owner’s');
  m = (await get('/customer/marketing', ali.auth)).data.marketing; check(m.available && m.channels.length === 3 && m.channels.every(x => x.granted === false && x.grantedAt === null), 'TEST C: nothing is pre-selected', m);
  const agree = (who, channel, granted, textVersion = 1) => put('/customer/marketing', { channel, granted, ...(granted ? { textVersion } : {}) }, who.auth);
  const queue = (campaign, channel, who, auth = owner) => post('/admin/crm/marketing/candidates', { campaign, channel, customerIds: who.map(w => w.id) }, auth), release = campaign => post('/admin/crm/marketing/release', { campaign }, owner), rows = async campaign => (await get('/admin/crm/marketing/candidates?campaign=' + campaign, owner)).data.candidates;
  check(same((await queue('bahor-1', 'sms', [ali, ali2, guli])).data, { queued: 0, skipped: 3 }), 'TEST C: nobody agreed → no candidate');
  check((await agree(ali, 'email', true)).data?.error?.code === 'CONTACT_REQUIRED' && code(await agree(ali, 'telegram', true)) === 'CHANNEL_NOT_ALLOWED' && code(await agree(ali, 'sms', true, 9)) === 'CONSENT_TEXT_CHANGED', 'TEST C: no consent for an unreachable or not offered channel, or for another text');
  await agree(ali, 'sms', true); await agree(ali, 'sms', true); m = (await agree(guli, 'sms', true)).data.marketing;
  check(m.channels.find(x => x.channel === 'sms').granted && !m.channels.find(x => x.channel === 'push').granted && m.channels.find(x => x.channel === 'sms').grantedAt && sql(`SELECT COUNT(*) AS n FROM marketing_consents WHERE customer_id=${ali.id}`)[0].n === 1, 'TEST C: one channel agreed, others untouched, repeated taps write one row');
  const ev = sql(`SELECT type,channel,granted,text_version,source,created_at FROM marketing_consents WHERE customer_id=${ali.id}`)[0]; check(ev.type === 'marketing' && ev.channel === 'sms' && ev.granted === 1 && ev.text_version === 1 && ev.source === 'customer' && ev.created_at, 'TEST C: evidence: type, channel, state, time, text version, source', ev);
  check((await queue('bahor-1', 'sms', [ali], manager)).status === 403 && same((await queue('bahor-1', 'sms', [ali, ali2, guli])).data, { queued: 2, skipped: 1 }) && same((await queue('bahor-1', 'push', [ali])).data, { queued: 0, skipped: 1 }), 'TEST C: synthetic campaign: only those who agreed, only on that channel, owner only');
  await agree(ali, 'sms', false); check(same((await rows('bahor-1')).map(r => [r.customerId, r.status]), [[ali.id, 'blocked'], [guli.id, 'queued']]), 'TEST C: opt-out blocks the waiting message at once', await rows('bahor-1'));
  const rel = (await release('bahor-1')).data; check(rel.cleared === 1 && rel.blocked === 0 && rel.sent === 0 && rel.sender === null, 'TEST C: release clears only the remaining consent; nothing is sent, there is no sender', rel);
  check(String(sql(`INSERT INTO marketing_queue(campaign,customer_id,channel) VALUES('yashirin',${ali.id},'sms')`)).includes('CONSENT_REQUIRED') && String(sql(`UPDATE marketing_queue SET status='cleared' WHERE customer_id=${ali.id}`)).includes('CONSENT_REQUIRED'), 'TEST C: the database itself refuses a candidate without consent');
  // Queued with a valid consent, then the text is replaced: the re-check before sending must notice.
  await agree(ali, 'sms', true); await queue('yoz-1', 'sms', [ali, guli]); await put('/admin/crm/consent-text', { ...text, uz: text.uz + ' Yangi maqsad.', baseVersion: 1 }, owner);
  const re = (await release('yoz-1')).data; check(re.cleared === 0 && re.blocked === 2, 'TEST C: consent is checked again right before sending (a renewed text ends the old consents)', re);
  m = (await get('/customer/marketing', guli.auth)).data.marketing.channels.find(x => x.channel === 'sms'); check(!m.granted && m.outdated, 'TEST C: the customer is asked again after the text changed', m);
  await agree(guli, 'sms', true, 2); await agree(ali, 'sms', true, 2);
  check((await post(`/admin/crm/customers/${guli.id}/consent/revoke`, { channel: 'sms' }, limited)).status === 200 && (await card(guli)).consents.find(x => x.channel === 'sms').source === 'staff', 'TEST C: staff can record a refusal');
  check((await post(`/admin/crm/customers/${guli.id}/consent/grant`, { channel: 'sms' }, owner)).status === 404 && String(sql(`INSERT INTO marketing_consents(customer_id,channel,granted,text_version,source,admin_id) VALUES(${guli.id},'sms',1,2,'staff',1)`)).includes('CHECK'), 'TEST C: staff can never agree for a customer (no route, refused by the database)');
  check(String(sql('UPDATE marketing_consents SET granted=1')).includes('APPEND_ONLY') && String(sql('DELETE FROM marketing_consents')).includes('APPEND_ONLY'), 'TEST C: the consent journal cannot be rewritten');
  // Service message: Guli has refused everything, her order message still arrives.
  await post('/customer/push-token', { token: 'qa-device-token-guli-000000000001', platform: 'android' }, guli.auth); const svc = await place(guli, 1); pushes.length = 0; await patch(`/admin/orders/${svc.id}/status`, { status: 'confirmed' }, owner);
  for (let i = 0; i < 30 && !pushes.some(p => p.data?.audience === 'customer'); i++) await pause(200); const order = pushes.find(p => p.data?.audience === 'customer');
  check(order?.token === 'qa-device-token-guli-000000000001' && order.data.orderId === String(svc.id) && !(await card(guli)).consents.some(x => x.granted), 'TEST C: the order message is delivered to a customer who refused all marketing (FCM mock)', pushes);
  check(pushes.every(p => p.data.orderId) && !pushes.some(p => /bahor|yoz-1/.test(JSON.stringify(p))), 'TEST C: no campaign ever reached the push provider');

  // ---------- Promo order in the history, cancel, refund ----------
  const make = async (body, auth = owner) => { const r = await post('/admin/promotions', { name: 'Sinov', kind: 'fixed', target: 'cart', stackable: true, rules: { value: 20_000, scope: { type: 'all', ids: [] } }, ...body }, auth); if (r.status === 201) await post(`/admin/promotions/${r.data.promotion.id}/state`, { action: 'enable', version: 1 }, auth); return r; };
  await make({ code: 'CRM20' });
  const buy = async (who, n, opt) => { const q = (await post('/pricing/quote', { items: [{ productId: item, quantity: n }], ...opt }, who.auth)).data.quote; return place(who, n, { quote: q.quote, ...opt }); };
  const had = await balance(ali), p1 = await buy(ali, 2, { promoCode: 'CRM20', bonusPoints: 10_000 }), row = async id => (await crm(`/customers/${ali.id}/orders`)).data.orders.find(o => o.id === id);
  let h = await row(p1.id); check(p1.total === 185_000 && h.total === 185_000 && h.promoCode === 'CRM20' && h.discount === 20_000 && h.bonusAmount === 10_000 && h.net === 0 && !h.counted, 'promo order: history shows 200 000 − 20 000 − 10 000 + 15 000 = 185 000, not a purchase yet', h);
  check(await balance(ali) === had - 10_000, 'promo order: 10 000 points left the balance');
  await patch(`/admin/orders/${p1.id}/status`, { status: 'cancelled' }, owner); let after = await card(ali); h = await row(p1.id);
  check(after.loyalty.balance === had && after.stats.spent === 300_000 && h.status === 'cancelled' && h.net === 0, 'cancelled: points are back, net purchases stay 300 000', after.stats);
  const p2 = await buy(ali, 2, { promoCode: 'CRM20', bonusPoints: 10_000 }); await finish(p2); after = await card(ali);
  check(after.stats.spent === 470_000 && after.stats.purchases === 3 && (await row(p2.id)).net === 170_000 && after.loyalty.balance === had - 10_000 + 3_400, 'completed: net purchases +170 000 (no delivery), points −10 000 + 3 400 earned (2 %)', { s: after.stats, b: after.loyalty.balance, had });
  const refund = await post(`/admin/orders/${p2.id}/refund`, { reason: 'Mijoz bilan kelishildi' }, owner); after = await card(ali);
  check(refund.status === 200 && after.stats.spent === 300_000 && after.stats.purchases === 2 && after.stats.refunded === 1 && after.loyalty.balance === had, 'refunded: net purchases and points return to what they were', { r: refund, s: after.stats, b: after.loyalty.balance, had });

  // ---------- Personal offers through the pricing engine ----------
  const members = (await get('/admin/crm/segments/repeat/members', manager)).data; check(same(members.customers.map(x => x.id), [ali.id]), 'offer: a segment gives the fixed list for a personal promotion', members);
  check((await get('/admin/crm/segments/repeat/members', limited)).status === 403 && (await make({ name: 'Ruxsatsiz', audience: 'customers', rules: { value: 5_000, customers: [ali.id], scope: { type: 'all', ids: [] } } }, limited)).status === 403, 'offer: staff without that right cannot create a personal promotion');
  const offer = (await make({ name: 'Faqat Ali', code: 'ALIGA', audience: 'customers', rules: { value: 30_000, customers: members.customers.map(x => x.id), scope: { type: 'all', ids: [] } } }, manager)).data.promotion;
  const quote = async who => (await post('/pricing/quote', { items: [{ productId: item, quantity: 1 }], promoCode: 'ALIGA' }, who.auth)).data.quote;
  check((await quote(ali)).total === 85_000 && (await quote(ali2)).promo.reason === 'NOT_ASSIGNED' && (await quote(ali2)).total === 115_000, 'offer: the assigned customer gets 30 000 off, the namesake does not');
  check((await card(ali)).offers.some(o => o.id === offer.id && o.state === 'active') && !(await card(ali2)).offers.length, 'offer: shown on the right card');
  const people = (await get(`/admin/promotions/${offer.id}`, limited)).data.customers; check(people.length === 1 && people[0].phone.includes('••'), 'offer: numbers stay masked for restricted staff', people);

  // ---------- Notes and cases ----------
  const note = async (body, auth = manager) => post(`/admin/crm/customers/${guli.id}/notes`, { body }, auth);
  check((await note('Karta 8600 1234 5678 9012')).status === 400 && (await note('Pasport AB1234567')).status === 400 && (await note('x'.repeat(501))).status === 400, 'notes: card, passport numbers and long texts are refused');
  await grant('limited', ['view', 'notes']); const n1 = (await note('Doʻkonga oʻzi keladi')).data.id, n2 = (await note('Egasining eslatmasi', owner)).data.id;
  check((await del('/admin/crm/notes/' + n1, undefined, limited)).status === 403 && (await del('/admin/crm/notes/' + n2, undefined, manager)).status === 403 && (await del('/admin/crm/notes/' + n1, undefined, manager)).status === 200, 'notes: one’s own can be erased, others’ only by the owner');
  check(same((await crm(`/customers/${guli.id}/notes`, manager)).data.notes.map(x => [x.body, x.canErase]), [['Egasining eslatmasi', false]]) && sql(`SELECT body,erased_by FROM crm_notes WHERE id=${n1}`)[0].body === '', 'notes: an erased text is really gone, who and when stays');
  check(String(sql(`UPDATE crm_notes SET body='boshqa matn' WHERE id=${n2}`)).includes('APPEND_ONLY'), 'notes: nobody rewrites a note');
  const open = (body, auth = manager) => post('/admin/crm/cases', { kind: 'complaint', subject: 'Quti ezilgan', body: 'Mijoz rasm yubordi', ...body }, auth);
  check((await open({})).status === 400 && code(await open({ customerId: guli.id, orderId: o1.id })) === 'ORDER_NOT_OF_CUSTOMER' && code(await open({ customerId: guli.id, assignedTo: staffId.limited })) === 'ASSIGNEE_INVALID', 'cases: need a customer or an order that match, and staff who may open cases');
  const k = (await open({ orderId: g1.id, assignedTo: staffId.manager })).data.case; check(k.customerId === guli.id && k.status === 'open' && k.assignee === 'manager' && k.orderNumber === g1.orderNumber, 'cases: an order brings its customer along', k);
  check(code(await patch('/admin/crm/cases/' + k.id, { version: 1, status: 'closed' }, manager)) === 'RESULT_REQUIRED', 'cases: closing needs the result');
  const closed = (await patch('/admin/crm/cases/' + k.id, { version: 1, status: 'closed', comment: 'Yangi quti berildi' }, manager)).data; check(closed.case.status === 'closed' && closed.case.closedAt && same(closed.events.map(e => [e.status, e.author]), [['open', 'manager'], ['closed', 'manager']]), 'cases: closed with its full history', closed);
  check((await patch('/admin/crm/cases/' + k.id, { version: 1, comment: 'eski oyna' }, manager)).status === 409 && (await crm('/cases?status=active', manager)).data.total === 0 && (await crm('/cases?status=closed&customer=' + guli.id, manager)).data.total === 1, 'cases: a stale window is refused; closed ones stay in the list');
  const gk = (await open({ orderId: guest.id })).data.case; check(gk.customerId === null && gk.customerName === 'Ali Valiyev' && (await crm('/cases?customer=' + ali.id, manager)).data.total === 0, 'cases: a guest order keeps its case without becoming somebody’s');
  check(String(sql(`DELETE FROM crm_case_events`)).includes('APPEND_ONLY') && !JSON.stringify(sql("SELECT detail FROM audit_log WHERE action LIKE 'crm.%'")).match(/Kechqurun|Quti|eslatmasi/) && sql("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'crm.%'")[0].n > 10, 'audit: every change is recorded, the private text is not copied into the log');

  // ---------- Courier ----------
  const dl = await place(ali2, 1); for (const status of ['confirmed', 'preparing']) await patch(`/admin/orders/${dl.id}/status`, { status }, owner); await post(`/admin/orders/${dl.id}/assign`, { courierId: staffId.courier }, owner);
  const own = (await get(`/courier/deliveries/${dl.id}`, courier)).data.order, other = await get(`/courier/deliveries/${dl.id}`, courier2); check(own?.phone === ali2.phone && other.status === 404, 'courier: the contact of the assigned active delivery only', { own, other: other.status });

  // ---------- Account deletion ----------
  await agree(guli, 'sms', true, 2); await queue('kuz-1', 'sms', [guli]); const orders = sql(`SELECT COUNT(*) AS n FROM orders WHERE customer_id=${guli.id}`)[0].n;
  check((await del('/auth/me', { confirm: 'DELETE' }, guli.auth)).status === 200, 'deletion: the existing customer route still works');
  const gone = sql(`SELECT (SELECT COUNT(*) FROM crm_notes WHERE customer_id=${guli.id} AND body!='') AS notes,(SELECT COUNT(*) FROM crm_cases WHERE customer_id=${guli.id} AND subject!='') AS subjects,(SELECT COUNT(*) FROM crm_case_events e JOIN crm_cases k ON k.id=e.case_id WHERE k.customer_id=${guli.id} AND e.body!='') AS texts,(SELECT granted FROM marketing_consents WHERE customer_id=${guli.id} ORDER BY id DESC LIMIT 1) AS consent,(SELECT status FROM marketing_queue WHERE campaign='kuz-1') AS queue,(SELECT COUNT(*) FROM orders WHERE customer_id=${guli.id}) AS orders`)[0];
  check(gone.notes === 0 && gone.subjects === 0 && gone.texts === 0 && gone.consent === 0 && gone.queue === 'blocked' && gone.orders === orders, 'deletion: staff texts erased, consent withdrawn, waiting message blocked; orders stay', gone);
  check((await crm('/customers/' + guli.id)).status === 404 && (await crm('/customers')).data.customers.every(x => x.id !== guli.id) && (await crm('/cases?status=closed', manager)).data.cases[0].customerName === '', 'deletion: the person is no longer in the CRM; the case keeps only dates and status');
  sql("UPDATE otp_codes SET created_at=datetime('now','-2 minutes')"); // the 60 s resend rule stays in force
  const again = await register('+998901000003', 'Guli Sinov'); check(again.id && again.id !== guli.id && (await card(again)).stats.placed === 0 && (await balance(again)) === 0, 'deletion: the same phone later is a new person without the old history');

  // ---------- Flag off again ----------
  await put('/admin/features/crm', { enabled: false }, owner);
  check((await crm('/customers')).status === 404 && (await get('/customer/marketing', ali.auth)).status === 404 && (await post('/admin/crm/marketing/release', { campaign: 'kuz-1' }, owner)).status === 404, 'flag off: CRM, consent and campaigns are gone at once');
  const me = await post('/auth/login', { phone: ali.phone, password: 'Mijoz-parol-2026' }), still = await place(ali, 1); check(me.status === 200 && still.total === 115_000 && (await get('/customer/orders', ali.auth)).status === 200 && (await patch('/auth/me', { name: 'Ali Valiyev' }, ali.auth)).status === 200, 'flag off: sign-in, checkout, order history and profile work');
  check((await get('/admin/commerce/customers?q=Ali', limited)).data.customers[0].phone.startsWith('+99890') && sql('SELECT COUNT(*) AS n FROM crm_cases')[0].n === 2, 'flag off: Phase 08 screens as before, CRM data is kept');
} catch (e) {
  // A dropped connection says nothing by itself: show its cause, whether the Worker still answers, and its own last words.
  const alive = await fetch(API + '/health').then(r => r.status, x => String(x.cause?.code || x));
  check(false, 'script completed', `${e?.stack || e} | cause: ${e?.cause?.code || e?.cause?.message || '-'} | health now: ${alive}`);
  console.log(readFileSync(log, 'utf8').split('\n').slice(-25).join('\n'));
}
finally {
  try { process.kill(-worker.pid); } catch { /* gone */ } mock.close(); await pause(300); rmSync(dir, { recursive: true, force: true });
  const failed = results.filter(r => r.startsWith('FAIL')).length; console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`); exitCode = failed ? 1 : 0;
}
process.exit(exitCode);
