// Fayz Market V2.0 Phase 08 — Commerce Engine against an ISOLATED local Worker with a fresh D1: server price (TEST A),
// parallel promo code (B), stacking (C), parallel points (D), cancel / refund / partial return (E), price snapshot (F),
// authorization (G), old-app contract, flags off/on, append-only data. Synthetic data; production is never contacted.
//   node scripts/v1/phase08-verify.mjs        (QA_PORT to change the port)
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = Number(process.env.QA_PORT || 8871), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
// A server already on this port would answer for ours: refuse to test somebody else's process.
if (await fetch(API + '/health').then(() => true, () => false)) { console.error(`Port ${PORT} is already in use — set QA_PORT`); process.exit(2); }
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p08-')), db = path.join(dir, 'db');
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), db], { env: { ...process.env, QA_PORT: String(PORT), QA_FEATURE_PREVIEW: 'promotions,loyalty' }, stdio: 'ignore', detached: true });
let up = false; for (let i = 0; i < 240 && !up; i++) { up = await fetch(API + '/health').then(r => r.ok, () => false); if (!up) await pause(500); }
const call = async (p, { method = 'GET', body, auth, headers } = {}) => {
  const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const post = (p, body, auth) => call(p, { method: 'POST', body, auth }), put = (p, body, auth) => call(p, { method: 'PUT', body, auth });
/** Direct access to this run's own database file: only for moving time and proving what the database itself refuses. */
const sql = command => { try { return JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'fayz-market', '--local', '--persist-to', db, '--json', '--command', command], { cwd: path.join(ROOT, 'apps/api'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0].results; } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); } };
const iso = ms => new Date(Date.now() + ms).toISOString();
let exitCode = 0;
try {
  const health = await call('/health');
  check(up && health.data?.schema?.applied >= '0012_commerce_engine.sql' && health.data.schema.ok, 'isolated Worker of this run on schema 0012 or newer', health.data);
  const pw = 'Phase08Check-2026-local', mail = r => `p08-${r}@example.invalid`;
  await post('/admin/bootstrap', { email: mail('owner'), password: pw });
  const login = async r => 'Bearer ' + (await post('/admin/login', { email: mail(r), password: pw })).data?.token;
  const owner = await login('owner');
  for (const role of ['manager', 'courier']) await post('/admin/users', { email: mail(role), password: pw, role, name: role, phone: '+998901112233' }, owner);
  const manager = await login('manager'), courier = await login('courier');
  const register = async (phone, name) => { const otp = await post('/auth/otp', { phone, purpose: 'register' }); const r = await post('/auth/register', { phone, code: otp.data?.devCode, password: 'Mijoz-parol-2026', name }); return { auth: 'Customer ' + r.data?.token, id: r.data?.customer?.id, phone, name }; };
  const ali = await register('+998901000001', 'Ali Sinov'), vali = await register('+998901000002', 'Vali Sinov'), guli = await register('+998901000003', 'Guli Sinov');
  const cat = (await post('/admin/categories', { name: 'Sinov', slug: 'sinov' }, owner)).data.id, cat2 = (await post('/admin/categories', { name: 'Boshqa', slug: 'boshqa' }, owner)).data.id;
  const add = async (slug, price, stock, extra = {}) => (await post('/admin/products', { name: 'Mahsulot ' + slug, slug, description: '', categoryId: cat, price, stock, active: true, featured: false, images: [], ...extra }, owner)).data?.id;
  const tv = await add('tv', 500_000, 1000), cup = await add('cup', 30_000, 1000, { categoryId: cat2 }), gift = await add('gift', 7_000, 3, { categoryId: cat2 });
  const shirt = await add('shirt', 80_000, 0, { categoryId: cat2, options: [{ name: 'Rang', values: ['Qora', 'Oq'] }], variants: [{ options: { Rang: 'Qora' }, price: 80_000, comparePrice: 0, stock: 50, image: '', active: true }, { options: { Rang: 'Oq' }, price: 90_000, comparePrice: 0, stock: 50, image: '', active: true }] });
  const white = (await call('/products/shirt')).data.product.variants.find(v => v.label === 'Oq').id;
  const stockOf = async slug => (await call('/products/' + slug)).data.product.stock;
  check(ali.id && vali.id && guli.id && tv && cup && gift && shirt && white, 'fixtures: staff, three customers, products');
  await put('/admin/payment-settings', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'free' }, owner);

  const quote = (items, opt = {}, auth) => post('/pricing/quote', { items, ...opt }, auth);
  const place = (who, items, pricing, extra = {}) => post('/orders', { customerName: who?.name || 'Mehmon Sinov', phone: who?.phone || '+998909990000', address: 'Toshkent, Chilonzor 9', note: '', items, ...(pricing ? { pricing } : {}), ...extra }, who?.auth);
  /** Quote, then order exactly what was quoted. */
  const buy = async (who, items, opt = {}, extra = {}) => { const q = (await quote(items, { ...opt, phone: who?.phone }, who?.auth)).data.quote; return { q, r: await place(who, items, { quote: q.quote, ...opt }, extra) }; };

  // ---------- Flags off: nothing exists, the shop is unchanged ----------
  check((await quote([{ productId: tv, quantity: 1 }])).status === 404 && (await call('/admin/promotions', { auth: owner })).status === 404 && (await call('/customer/loyalty', { auth: ali.auth })).status === 404, 'flags off: quote, admin and loyalty routes answer 404');
  const sf0 = (await call('/storefront')).data, p0 = (await call('/products/tv')).data.product;
  check(!('commerce' in sf0) && !('promo' in p0) && !('promoLabels' in p0), 'flags off: storefront and product payloads have no new fields');
  const before = (await place(ali, [{ productId: tv, quantity: 1 }])).data.order;
  check(before.total === 500_000 && !sql('SELECT order_id FROM order_pricing').length, 'flags off: checkout as before, no snapshot row');
  for (const f of ['promotions', 'loyalty']) check((await put('/admin/features/' + f, { enabled: true }, owner)).status === 200, `flag ${f} on (preview Worker only)`);
  // ---------- No policy: nothing may be activated ----------
  const base = { name: 'Aksiya', kind: 'percent', rules: { value: 1000, scope: { type: 'all', ids: [] } }, stackable: true };
  const make = async (body, auth = owner) => (await post('/admin/promotions', { ...base, ...body }, auth));
  const state = async (p, action, auth = owner) => post(`/admin/promotions/${p.id}/state`, { action, version: p.version }, auth);
  const live = async (body) => { const c = await make(body); if (c.status !== 201) throw new Error('create: ' + JSON.stringify(c.data)); const e = await state(c.data.promotion, 'enable'); if (e.status !== 200) throw new Error('enable: ' + JSON.stringify(e.data)); return e.data.promotion; };
  const off = async p => { const now = (await call('/admin/promotions/' + p.id, { auth: owner })).data.promotion; return state(now, 'disable'); };
  const early = (await make({ name: 'Siyosatsiz' })).data.promotion;
  check(early.state === 'disabled' && (await state(early, 'enable')).data?.error?.code === 'POLICY_REQUIRED', 'without a policy a promotion cannot be switched on');
  check((await quote([{ productId: tv, quantity: 1 }])).status === 404, 'without a policy no price is calculated by the engine');
  const policy = { stacking: 'stack', promoWithAuto: true, bonusWithPromotions: true, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 100, earnWhen: 'delivered_paid', ttlDays: 30, maxRedeemBp: 5000, minOrderForRedeem: 0, tiers: [{ name: 'Standard', minSpent: 0, earnBp: 100 }, { name: 'Silver', minSpent: 1_000_000, earnBp: 200 }] } };
  let pv = 0; const setPolicy = async (over = {}, auth = owner) => { const r = await put('/admin/commerce/policy', { config: { ...policy, ...over }, approved: false, baseVersion: pv }, auth); if (r.status === 200) pv = r.data.policy.version; return r; };
  check((await setPolicy({}, manager)).status === 403, 'policy: manager → 403 (owner only)');
  check((await setPolicy()).data?.policy?.source === 'test', 'policy saved as a synthetic test policy');
  check((await put('/admin/commerce/policy', { config: policy, approved: false, baseVersion: 0 }, owner)).status === 409, 'policy: a stale window cannot overwrite (409)');
  check((await put('/admin/commerce/policy', { config: { ...policy, floorBp: 10.5 }, approved: false, baseVersion: pv }, owner)).status === 400, 'policy: fractions are refused');

  // ---------- TEST G: authorization ----------
  for (const [who, auth, want] of [['guest', undefined, 401], ['customer', ali.auth, 401], ['courier', courier, 403]]) {
    const codes = [await post('/admin/promotions', base, auth), await put('/admin/promotions/1', { ...base, version: 1 }, auth), await post('/admin/promotions/1/state', { action: 'enable', version: 1 }, auth), await put('/admin/commerce/policy', { config: policy, approved: true, baseVersion: pv }, auth), await post(`/admin/loyalty/customers/${ali.id}/adjust`, { points: 1000, reason: 'ruxsatsiz urinish', requestId: randomUUID() }, auth), await post(`/admin/orders/${before.id}/returns`, { requestId: randomUUID(), reason: 'ruxsatsiz', items: [{ orderItemId: 1, quantity: 1 }] }, auth), await call('/admin/commerce/stats', { auth }), await call('/admin/commerce/customers?q=ali', { auth })].map(r => r.status);
    check(codes.every(c => c === want), `TEST G: ${who} → ${want} on every promotion, policy, points and return route`, codes);
  }
  check((await post(`/admin/loyalty/customers/${ali.id}/adjust`, { points: 1000, reason: 'menejer urinishi', requestId: randomUUID() }, manager)).status === 403, 'TEST G: manager cannot change points (owner only)');
  const grant = (c, points, requestId = randomUUID()) => post(`/admin/loyalty/customers/${c.id}/adjust`, { points, reason: 'Sinov uchun ball', requestId }, owner);
  const balance = async c => (await call('/customer/loyalty', { auth: c.auth })).data?.loyalty?.balance;
  const rid = randomUUID(); await grant(ali, 10_000, rid); await grant(ali, 10_000, rid);
  check(await balance(ali) === 10_000, 'manual points: the same request twice counts once');

  // ---------- TEST A ----------
  const ten = await live({ name: 'Oʻn foiz', nameRu: 'Десять процентов', rules: { value: 1000, scope: { type: 'products', ids: [tv] } } });
  const code20 = await live({ name: 'Yigirma ming', kind: 'fixed', target: 'cart', code: 'minus20', rules: { value: 20_000, scope: { type: 'all', ids: [] } } });
  const one = [{ productId: tv, quantity: 1 }], A = { promoCode: ' Minus20 ', bonusPoints: 10_000 };
  const qa = (await quote(one, A, ali.auth)).data.quote;
  check(qa.subtotal === 500_000 && qa.productDiscount === 50_000 && qa.promoDiscount === 20_000 && qa.bonus.amount === 10_000 && qa.total === 420_000, 'TEST A: 500 000 − 50 000 − 20 000 − 10 000 = 420 000', qa);
  const cheat = await place(ali, one, { quote: qa.quote, ...A }, { total: 1, price: 1, amount: 1 });
  check(cheat.status === 201 && cheat.data.order.total === 420_000, 'TEST A: a client total of 1 soʻm is ignored, the order is 420 000', cheat.data);
  const forged = await place(ali, one, { quote: '0'.repeat(32), ...A });
  check(forged.status === 409 && forged.data.error.code === 'QUOTE_CHANGED' && forged.data.quote.total === 480_000 - 50_000, 'TEST A: an unknown quote → 409 with the real price (points are spent now)', forged.data);
  check(await balance(ali) === 0, 'points used by the order are gone from the balance');
  const view = (await call('/orders/' + cheat.data.order.id, { auth: ali.auth })).data.order;
  check(view.total === 420_000 && view.pricing.promotions.length === 2 && view.pricing.bonus.points === 10_000 && !('balance' in view.pricing.bonus) && view.discountTotal === 70_000, 'the customer sees the applied breakdown on the order');
  const token = randomBytes(32).toString('hex'), qi = (await quote(one, {}, vali.auth)).data.quote;
  const twice = await Promise.all([1, 2, 3].map(() => place(vali, one, { quote: qi.quote }, { orderToken: token })));
  check(new Set(twice.map(r => r.data.order?.id)).size === 1 && sql(`SELECT COUNT(*) AS n FROM promotion_redemptions WHERE order_id=${twice[0].data.order.id}`)[0].n === 1, 'idempotent checkout: three parallel retries → one order, one promo use', twice.map(r => r.status));

  // ---------- Old app ----------
  const old = await place(vali, one);
  check(old.status === 201 && old.data.order.total === 500_000, 'old app (no pricing field): full price, exactly what it displays', old.data);
  check(sql(`SELECT earn_points AS e,product_discount AS d FROM order_pricing WHERE order_id=${old.data.order.id}`)[0]?.e === 5000, 'old app, signed-in customer: the order still earns points');
  check((await place(null, one)).data.order.total === 500_000, 'old app, guest: unchanged');

  // ---------- TEST B ----------
  const last = await live({ name: 'Oxirgisi', kind: 'fixed', target: 'cart', code: 'LAST1', totalLimit: 1, rules: { value: 15_000, scope: { type: 'all', ids: [] } } });
  const cups = [{ productId: cup, quantity: 2 }], B = { promoCode: 'LAST1' };
  const [b1, b2] = [(await quote(cups, B, ali.auth)).data.quote, (await quote(cups, B, vali.auth)).data.quote];
  check(b1.total === 45_000 && b2.total === 45_000, 'TEST B: both customers are quoted the last use');
  const stockBefore = await stockOf('cup'), ordersBefore = sql('SELECT COUNT(*) AS n FROM orders')[0].n;
  const race = await Promise.all([place(ali, cups, { quote: b1.quote, ...B }), place(vali, cups, { quote: b2.quote, ...B })]);
  const won = race.filter(r => r.status === 201), lost = race.find(r => r.status === 409);
  check(won.length === 1 && won[0].data.order.total === 45_000 && lost?.data.error.code === 'QUOTE_CHANGED', 'TEST B: exactly one of two parallel checkouts gets the code', race.map(r => [r.status, r.data?.error?.code]));
  check(lost?.data.quote.total === 60_000 && lost.data.quote.promo.reason === 'LIMIT', 'TEST B: the other one is shown the price without the code and why');
  check(sql('SELECT COUNT(*) AS n FROM orders')[0].n === ordersBefore + 1 && await stockOf('cup') === stockBefore - 2, 'TEST B: the refused checkout left no order and took no stock');
  check(sql(`SELECT COUNT(*) AS n FROM promotion_redemptions WHERE promotion_id=${last.id}`)[0].n === 1, 'TEST B: one use recorded');
  const burst = await live({ name: 'Uchta', kind: 'fixed', target: 'cart', code: 'BURST3', totalLimit: 3, rules: { value: 1000, scope: { type: 'all', ids: [] } } });
  const bq = (await quote(cups, { promoCode: 'BURST3' })).data.quote;
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => post('/orders', { customerName: 'Mehmon', phone: `+99890777${String(1000 + i)}`, address: 'Toshkent, 1-uy', note: '', items: cups, pricing: { quote: bq.quote, promoCode: 'BURST3' } })));
  check(many.filter(r => r.status === 201).length === 3 && many.filter(r => r.status === 409).length === 9, 'TEST B: 12 parallel checkouts for 3 uses → 3 orders', many.map(r => r.status));
  const loser = race[0].status === 409 ? ali : vali, agreed = await place(loser, cups, { quote: lost.data.quote.quote, ...B });
  check(agreed.status === 201 && agreed.data.order.total === 60_000, 'TEST B: after agreeing to the shown price the second customer orders without the discount', agreed.data);
  await off(burst); await off(last);
  // Per-customer limit, also for a guest by phone.
  const once = await live({ name: 'Bir marta', kind: 'fixed', target: 'cart', code: 'ONCE', customerLimit: 1, rules: { value: 1000, scope: { type: 'all', ids: [] } } }), guest = { name: 'Mehmon', phone: '+998905554433' };
  check((await buy(guest, cups, { promoCode: 'ONCE' })).r.status === 201 && (await quote(cups, { promoCode: 'ONCE', phone: guest.phone })).data.quote.promo.reason === 'CUSTOMER_LIMIT', 'per-customer limit counts a guest by phone');
  const hidden = (await quote(cups, { promoCode: 'ONCE' })).data.quote, caught = await place(guest, cups, { quote: hidden.quote, promoCode: 'ONCE' });
  check(caught.status === 409 && caught.data.quote.total === 60_000, 'per-customer limit is enforced at the order even when the quote had no phone');
  await off(once);

  // ---------- TEST C ----------
  await off(ten);
  const c1 = await live({ name: 'A 10%', stackable: false, rules: { value: 1000, scope: { type: 'all', ids: [] } } }), c2 = await live({ name: 'B 70 000', kind: 'fixed', target: 'cart', stackable: false, rules: { value: 70_000, scope: { type: 'all', ids: [] } } });
  const { q: qc, r: rc } = await buy(ali, one);
  check(qc.total === 430_000 && qc.promotions.length === 1 && qc.promotions[0].id === c2.id, 'TEST C: two exclusive promotions → only the better one', qc.promotions);
  const sum = sql(`SELECT o.total AS t,p.total AS pt,p.subtotal-p.product_discount-p.cart_discount-p.promo_discount-p.bonus_amount+p.delivery_fee AS calc FROM orders o JOIN order_pricing p ON p.order_id=o.id WHERE o.id=${rc.data.order.id}`)[0];
  check(sum.t === 430_000 && sum.pt === sum.t && sum.calc === sum.t, 'TEST C: order, snapshot and recalculated sum are equal', sum);
  await setPolicy({ stacking: 'best_only' }); check((await quote(one, { promoCode: 'MINUS20' }, ali.auth)).data.quote.promo.reason === 'NOT_COMBINABLE', 'TEST C: «one promotion per order» policy tells the customer why the code is not added');
  await setPolicy(); await off(c1); await off(c2);

  // ---------- TEST D ----------
  await grant(guli, 100); const D = { bonusPoints: 80 }, dq = (await quote(cups, D, guli.auth)).data.quote;
  check(dq.bonus.points === 80 && dq.bonus.balance === 100, 'TEST D: 80 of 100 points quoted');
  const dr = await Promise.all([place(guli, cups, { quote: dq.quote, ...D }), place(guli, cups, { quote: dq.quote, ...D })]);
  check(dr.filter(r => r.status === 201).length === 1 && dr.find(r => r.status === 409)?.data.quote.bonus.points === 20, 'TEST D: one order takes 80, the other is offered the remaining 20', dr.map(r => r.status));
  check(await balance(guli) === 20, 'TEST D: balance 20, never negative');
  const d2 = await place(guli, cups, { quote: dr.find(r => r.status === 409).data.quote.quote, ...D });
  check(d2.status === 201 && d2.data.order.total === 59_980 && await balance(guli) === 0, 'TEST D: the same request confirmed again uses the 20 points that are left', d2.data); await grant(guli, 20);
  check(String(sql(`INSERT INTO loyalty_ledger(customer_id,kind,points,idem_key) VALUES(${guli.id},'REDEEM',-21,'raw')`)).includes('BONUS_INSUFFICIENT'), 'TEST D: the database itself refuses a negative balance');
  check((await quote(cups, { bonusPoints: 50 })).data.quote.bonus.points === 0, 'a guest cannot use points');

  // ---------- TEST E ----------
  const status = (id, s) => call(`/admin/orders/${id}/status`, { method: 'PATCH', auth: owner, body: { status: s } });
  const deliver = async id => { for (const s of ['confirmed', 'preparing', 'shipped', 'delivered']) await status(id, s); };
  await grant(vali, 40_000); const E = { promoCode: 'MINUS20', bonusPoints: 30_000 }, v0 = await balance(vali), cupStock = await stockOf('cup');
  const usesOf = async p => (await call('/admin/promotions/' + p.id, { auth: owner })).data.promotion.uses, u0 = await usesOf(code20);
  const { q: eq, r: er } = await buy(vali, [{ productId: cup, quantity: 5 }], E), eid = er.data.order.id;
  check(eq.total === 100_000 && await balance(vali) === v0 - 30_000 && await usesOf(code20) === u0 + 1, 'TEST E: order with code and 30 000 points', eq);
  const cancels = await Promise.all([status(eid, 'cancelled'), status(eid, 'cancelled')]); const again = await status(eid, 'cancelled');
  check(cancels.filter(r => r.status === 200).length === 1 && again.status === 409, 'TEST E: cancelled three times → one takes effect', [...cancels, again].map(r => r.status));
  check(await balance(vali) === v0 && await usesOf(code20) === u0 && await stockOf('cup') === cupStock, 'TEST E: points, promo use and stock returned exactly once');
  // Provider callback repeated: Payme refund of a paid order.
  const KEY = 'payme-test-' + randomBytes(6).toString('hex');
  await put('/admin/integrations/payme', { payme_merchant_id: randomBytes(12).toString('hex'), payme_mode: 'test' }, owner); await put('/admin/integrations/payme/secrets', { PAYME_TEST_KEY: KEY }, owner); await put('/admin/integrations/payme', { enabled: true }, owner);
  const payme = (method, params) => call('/payments/payme', { method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from('Paycom:' + KEY).toString('base64') }, body: { jsonrpc: '2.0', id: 1, method, params } });
  const { r: pr } = await buy(vali, [{ productId: cup, quantity: 5 }], E, { paymentMethod: 'payme' }), pid = pr.data.order?.id, txn = randomBytes(12).toString('hex');
  check((await payme('CheckPerformTransaction', { amount: 15_000_000, account: { order_id: String(pid) } })).data.error?.code === -31001, 'Payme: the undiscounted sum is refused', pr.data);
  await payme('CreateTransaction', { id: txn, time: Date.now(), amount: 10_000_000, account: { order_id: String(pid) } }); const performed = await payme('PerformTransaction', { id: txn });
  check(performed.data.result?.state === 2, 'Payme: the discounted total is paid', performed.data);
  const refunds = await Promise.all([1, 2].map(() => payme('CancelTransaction', { id: txn, reason: 5 }))); await payme('CancelTransaction', { id: txn, reason: 5 });
  check(refunds.every(r => r.data.result?.state === -2) && await balance(vali) === v0, 'TEST E: refund callback repeated three times → points returned once', [await balance(vali), v0]);
  // Earned points and partial return.
  const bal0 = await balance(vali), { q: rq, r: rr } = await buy(vali, [{ productId: cup, quantity: 3 }, { productId: shirt, variantId: white, quantity: 1 }], E), roid = rr.data.order.id;
  check(rq.total === 130_000, 'partial return: order of 180 000 paid with 20 000 code and 30 000 points', rq);
  await deliver(roid); check(await balance(vali) === bal0 - 30_000, 'delivered but unpaid: nothing earned yet');
  const pays = await Promise.all([1, 2].map(() => post(`/admin/orders/${roid}/payment/confirm`, {}, owner)));
  check(pays.every(r => r.status === 200) && await balance(vali) === bal0 - 30_000 + rq.earnPoints && rq.earnPoints > 0, 'delivered + paid (confirmed twice): points earned once', [await balance(vali), rq.earnPoints]);
  const det = (await call('/admin/orders/' + roid, { auth: owner })).data, [cupItem, shirtItem] = det.order.items.map(i => i.id);
  const ret = (items, requestId = randomUUID()) => post(`/admin/orders/${roid}/returns`, { requestId, reason: 'Mijoz qaytardi', items }, owner);
  const req = randomUUID(), r1 = await Promise.all([ret([{ orderItemId: cupItem, quantity: 1 }], req), ret([{ orderItemId: cupItem, quantity: 1 }], req)]);
  check(r1.map(r => r.status).sort().join() === '200,201' && r1[0].data.return.id === r1[1].data.return.id, 'TEST E: the same partial return sent twice → one record', r1.map(r => [r.status, r.data]));
  const expected = Math.floor(det.pricing.lines[0].net / 3);
  check(r1[0].data.return.money === expected, 'TEST E: returned money is the paid share of one unit, not its list price', [r1[0].data.return, expected]);
  check((await ret([{ orderItemId: cupItem, quantity: 3 }])).data.error?.code === 'RETURN_EXCEEDS', 'TEST E: more units than sold → 409');
  const split = await Promise.all([ret([{ orderItemId: cupItem, quantity: 1 }]), ret([{ orderItemId: cupItem, quantity: 1 }])]);
  const restR = await ret([{ orderItemId: shirtItem, quantity: 1 }]), parts = [r1[0], ...split, restR].map(r => r.data.return);
  check(parts.reduce((a, p) => a + p.money, 0) === 130_000 && parts.reduce((a, p) => a + p.bonusPoints, 0) === 30_000 && parts.reduce((a, p) => a + p.earnReversed, 0) === rq.earnPoints && parts.reduce((a, p) => a + p.discount, 0) === 20_000, 'TEST E: all parts together give back exactly what was paid, used, earned and discounted', parts);
  check(await balance(vali) === bal0, 'TEST E: the balance is back where it started');
  const rep = (await call('/admin/reports/summary', { auth: owner })).data.payments.received_total;
  check(rep === 0, 'summary: money received no longer counts returned goods', rep);
  const full = (await buy(vali, cups, { bonusPoints: 1000 })).r.data.order.id, f0 = await balance(vali); await deliver(full); await post(`/admin/orders/${full}/payment/confirm`, {}, owner);
  const rf = await Promise.all([1, 2].map(() => post(`/admin/orders/${full}/refund`, { reason: 'Toʻliq qaytarildi' }, owner)));
  check(rf.filter(r => r.status === 200).length === 1 && await balance(vali) === f0 + 1000, 'TEST E: full refund twice → used points back, earned points removed, once', [await balance(vali), f0]);

  // ---------- TEST F ----------
  const snap = JSON.stringify(view.pricing); await state((await call('/admin/promotions/' + code20.id, { auth: owner })).data.promotion, 'cancel'); await call(`/admin/products/${tv}/price`, { method: 'PATCH', auth: owner, body: { price: 900_000 } });
  const after = (await call('/orders/' + cheat.data.order.id, { auth: ali.auth })).data.order;
  check(after.total === 420_000 && JSON.stringify(after.pricing) === snap, 'TEST F: promotion cancelled and price changed → the old order is identical');
  check(String(sql(`UPDATE order_pricing SET total=1 WHERE order_id=${cheat.data.order.id}`)).includes('APPEND_ONLY') && String(sql('DELETE FROM loyalty_ledger')).includes('APPEND_ONLY') && String(sql('DELETE FROM promotion_history')).includes('APPEND_ONLY'), 'TEST F: snapshot, ledger and history refuse UPDATE/DELETE in the database');
  check((await quote(cups, { promoCode: 'MINUS20' })).data.quote.promo.reason === 'CANCELLED', 'cancelled code: clear reason');
  await call(`/admin/products/${tv}/price`, { method: 'PATCH', auth: owner, body: { price: 500_000 } });
  // Time is the server's.
  const soon = await live({ name: 'Ertaga', kind: 'fixed', target: 'cart', code: 'SOON', startsAt: iso(86_400_000), endsAt: iso(172_800_000), rules: { value: 1000, scope: { type: 'all', ids: [] } } });
  const flash = await live({ name: 'Uch soniya', campaign: 'temporary', kind: 'fixed', target: 'cart', code: 'FLASH', endsAt: iso(4000), rules: { value: 1000, scope: { type: 'all', ids: [] } } });
  const fq = (await quote(cups, { promoCode: 'FLASH' })).data.quote;
  check(soon.state === 'scheduled' && (await quote(cups, { promoCode: 'SOON' })).data.quote.promo.reason === 'NOT_STARTED' && fq.total === 59_000, 'scheduled code does not work yet; running one does');
  await pause(5200); const late = await place(null, cups, { quote: fq.quote, promoCode: 'FLASH' });
  check(late.status === 409 && late.data.quote.total === 60_000 && late.data.quote.promo.reason === 'ENDED', 'ended while the customer was at checkout → 409, the higher sum needs a new confirmation', late.data?.quote?.promo);

  // ---------- Audience, gift, bundle, buy X get Y, delivery ----------
  const mine = await live({ name: 'Shaxsiy', kind: 'fixed', target: 'cart', code: 'FORALI', audience: 'customers', rules: { value: 5000, customers: [ali.id], scope: { type: 'all', ids: [] } } }), why = async (auth) => (await quote(cups, { promoCode: 'FORALI' }, auth)).data.quote.promo.reason;
  check(await why() === 'SIGN_IN' && await why(vali.auth) === 'NOT_ASSIGNED' && await why(ali.auth) === null, 'personal code: guest, wrong customer and right customer');
  await off(mine); const nodir = await register('+998901000004', 'Nodir Sinov');
  const first = await live({ name: 'Birinchi xarid', audience: 'first', kind: 'percent', rules: { value: 1000, scope: { type: 'all', ids: [] } } });
  const nq = (await quote(cups, {}, nodir.auth)).data.quote, nr = await Promise.all([1, 2].map(() => place(nodir, cups, { quote: nq.quote })));
  check(nq.total === 54_000 && nr.filter(r => r.status === 201).length === 1 && (await quote(cups, {}, ali.auth)).data.quote.total === 60_000, 'first purchase: two parallel «first» orders → one discount; regular customer → none', nr.map(r => r.status));
  await off(first); const loyal = await live({ name: 'Doimiy mijoz', audience: 'repeat', rules: { value: 500, scope: { type: 'all', ids: [] } } });
  check((await quote(cups, {}, nodir.auth)).data.quote.total === 57_000 && (await quote(cups)).data.quote.total === 60_000, 'repeat purchase: returning customer yes, guest no'); await off(loyal);
  const g = await live({ name: 'Ikki olsangiz sovgʻa', kind: 'gift', rules: { buy: 2, scope: { type: 'products', ids: [cup] }, gift: { productId: gift, quantity: 1 } } });
  const { q: gq, r: gr } = await buy(null, cups);
  check(gq.total === 60_000 && gq.lines.at(-1).gift && gr.status === 201 && await stockOf('gift') === 2, 'gift: added at 0 soʻm and taken from real stock', gq.lines);
  const held = (await quote([{ productId: cup, quantity: 4 }])).data.quote; await post(`/admin/products/${gift}/adjust-stock`, { delta: -1, reason: 'Sinov kamomadi' }, owner);
  const none = await place(null, [{ productId: cup, quantity: 4 }], { quote: held.quote });
  check(none.status === 409 && none.data.quote.lines.length === 1 && none.data.quote.notices[0]?.reason === 'GIFT_OUT_OF_STOCK', 'gift out of stock: checkout does not confirm it, the customer is told', none.data);
  const [g1, g2] = await Promise.all([1, 2].map(async () => place(null, cups, { quote: (await quote(cups)).data.quote.quote })));
  check([g1, g2].filter(r => r.status === 201).length === 1 && await stockOf('gift') === 0, 'one gift left, two parallel orders → stock never negative', [g1.status, g2.status]); await off(g);
  const b = await live({ name: '2+1', kind: 'bxgy', rules: { buy: 2, get: 1, scope: { type: 'categories', ids: [cat2] } } });
  check((await quote([{ productId: cup, quantity: 1 }, { productId: shirt, variantId: white, quantity: 2 }])).data.quote.total === 180_000, 'buy 2 get 1 by category: the cheapest unit is free');
  const lb = (await call('/products/cup')).data.product; check(lb.promoLabels?.[0]?.kind === 'bxgy' && !lb.promo, 'product label for buy X get Y, without a false price'); await off(b);
  const set = await live({ name: 'Komplekt', kind: 'bundle', rules: { scope: { type: 'all', ids: [] }, bundle: { price: 100_000, items: [{ productId: cup, quantity: 1 }, { productId: shirt, variantId: white, quantity: 1 }] } } });
  check((await quote([{ productId: cup, quantity: 1 }, { productId: shirt, variantId: white, quantity: 1 }])).data.quote.total === 100_000, 'bundle price'); await off(set);
  await put('/admin/payment-settings', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'quote', deliveryFee: 0 }, owner);
  const fd = await live({ name: 'Bepul yetkazish', kind: 'free_delivery', rules: { minSubtotal: 50_000, scope: { type: 'all', ids: [] } } }), { q: dq2, r: dr2 } = await buy(null, cups);
  check(!dq2.delivery.pending && dq2.delivery.free && (await call(`/admin/orders/${dr2.data.order.id}/delivery-fee`, { method: 'PATCH', auth: owner, body: { fee: 20_000 } })).data.error?.code === 'FREE_DELIVERY_PROMISED', 'promised free delivery cannot be charged later');
  await off(fd); await put('/admin/payment-settings', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'fixed', deliveryFee: 15_000 }, owner);
  check((await quote(cups)).data.quote.total === 75_000 && (await place(null, cups)).data.order.total === 75_000, 'fixed courier fee: quote and old-app order agree');

  // ---------- Catalogue ----------
  const sale = await live({ name: 'Oq koʻylak', rules: { value: 2500, scope: { type: 'variants', ids: [white] } } }), mug = await live({ name: 'Piyola', nameRu: 'Пиала', rules: { value: 1000, scope: { type: 'products', ids: [cup] } } });
  const sv = (await call('/products/shirt')).data.product.variants, cp = (await call('/products/cup')).data.product;
  check(sv.find(v => v.id === white).promo?.price === 67_500 && !sv.find(v => v.id !== white).promo && cp.promo.price === 27_000 && cp.promo.percent === 10 && cp.price === 30_000, 'product page: real price kept, promotion price beside it, per variant', cp.promo);
  check((await call('/products?promo=1')).data.products.map(p => p.slug).sort().join() === 'cup,shirt' && (await call('/promotions')).data.promotions.length === 2, '«Aksiyadagi mahsulotlar» lists only promoted products');
  await off(sale); await off(mug); check((await call('/products?promo=1')).data.total === 0, 'no running promotion → empty promo list');

  // ---------- Admin: history, stale windows, validation, preview ----------
  const h = (await make({ name: 'Tahrir' })).data.promotion, edit = v => put('/admin/promotions/' + h.id, { ...base, name: 'Tahrir ' + v, version: h.version }, manager);
  const edits = await Promise.all([edit(1), edit(2)]), hist = (await call('/admin/promotions/' + h.id, { auth: manager })).data;
  check(edits.map(r => r.status).sort().join() === '200,409' && hist.history.map(x => x.action).join() === 'update,create', 'two windows edit at once → one saved, history has both states', edits.map(r => [r.status, r.data?.error]));
  const bad = [{ rules: { value: 10_001, scope: { type: 'all', ids: [] } } }, { rules: { value: 100, scope: { type: 'products', ids: [99_999] } } }, { kind: 'gift', rules: { buy: 2, scope: { type: 'all', ids: [] }, gift: { productId: shirt, quantity: 1 } } }, { startsAt: iso(2000), endsAt: iso(1000) }, { code: 'a!' }, { campaign: 'seasonal' }];
  check((await Promise.all(bad.map(x => make(x)))).every(r => r.status === 400), 'invalid rules are refused (percent, unknown product, gift without variant, dates, code, season without end)');
  check((await make({ code: 'last1' })).data.error?.code === 'CODE_TAKEN', 'a code is unique whatever its case');
  const tables = () => JSON.stringify(sql('SELECT (SELECT COUNT(*) FROM promotions) AS p,(SELECT COUNT(*) FROM promotion_history) AS h,(SELECT COUNT(*) FROM orders) AS o')), t0 = tables();
  const pre = await post('/admin/promotions/preview', { items: [{ productId: cup, quantity: 2 }], draft: { ...base, rules: { value: 5000, scope: { type: 'all', ids: [] } } } }, manager);
  check(pre.data.quote?.productDiscount === 30_000 && tables() === t0, 'preview calculates an unsaved rule and writes nothing', pre.data);

  // ---------- Expiry, deleted account, figures ----------
  sql(`INSERT INTO loyalty_ledger(customer_id,kind,points,order_id,expires_at,idem_key) VALUES(${nodir.id},'EARN',500,NULL,datetime('now','-1 day'),'qa-old')`); await grant(nodir, 70);
  const exp = await Promise.all([1, 2, 3].map(() => balance(nodir)));
  check(exp.every(x => x === 70) && sql(`SELECT COUNT(*) AS n FROM loyalty_ledger WHERE customer_id=${nodir.id} AND kind='EXPIRE'`)[0].n === 1, 'expired points: written off once under parallel reads', exp);
  const st = (await call('/admin/commerce/stats', { auth: manager })).data;
  const raw = sql("SELECT (SELECT SUM(i.price*i.quantity) FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status!='cancelled') AS gross")[0].gross;
  check(st.grossSales === raw && st.netSales === st.grossSales - st.discounts.total - st.bonus.redeemedAmount - st.returns && !('profit' in st) && st.discounts.returned > 0 && st.promotions.length > 3, 'figures: gross, discounts, points, returns and net agree with the orders; no invented profit', st);
  const ACTIONS = ['promotion.create', 'promotion.update', 'promotion.enable', 'promotion.disable', 'promotion.cancel', 'commerce.policy', 'loyalty.adjust', 'order.return'], logged = sql('SELECT DISTINCT action FROM audit_log').map(r => r.action);
  check(ACTIONS.every(a => logged.includes(a)), 'audit log has every important change', ACTIONS.filter(a => !logged.includes(a)));

  // ---------- Rollback by flags ----------
  const rows = () => JSON.stringify(sql('SELECT (SELECT COUNT(*) FROM promotions) AS p,(SELECT COUNT(*) FROM promotion_redemptions) AS r,(SELECT COUNT(*) FROM loyalty_ledger) AS l,(SELECT COUNT(*) FROM order_pricing) AS s'));
  await grant(ali, 5000); const open = (await buy(ali, cups, { bonusPoints: 2000 })).r.data.order.id, kept = rows(), ab = await balance(ali);
  for (const f of ['promotions', 'loyalty']) await put('/admin/features/' + f, { enabled: false }, owner);
  const plain = await place(ali, cups), stale = await place(ali, cups, { quote: dq.quote, bonusPoints: 10 });
  check(plain.status === 201 && plain.data.order.total === 75_000 && stale.status === 409 && stale.data.quote.total === 75_000, 'rollback by flags: old checkout works; an open new-style checkout is shown the plain price', [plain.status, stale.status]);
  check((await place(ali, cups, { quote: stale.data.quote.quote })).status === 201, 'rollback: after confirming it the order goes through');
  check(rows() === kept, 'rollback: promotions, uses, ledger and snapshots are all kept');
  check((await call('/orders/' + cheat.data.order.id, { auth: ali.auth })).data.order.pricing?.promotions.length === 2, 'rollback: old orders still show their breakdown');
  await status(open, 'cancelled'); for (const f of ['promotions', 'loyalty']) await put('/admin/features/' + f, { enabled: true }, owner);
  check(await balance(ali) === ab + 2000, 'rollback: an order cancelled while the flags were off returned its points');
} catch (e) {
  check(false, 'script completed', e?.stack || String(e));
} finally {
  try { process.kill(-worker.pid); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
  const failed = results.filter(r => r.startsWith('FAIL')).length;
  console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`);
  exitCode = failed ? 1 : 0;
}
process.exit(exitCode);
