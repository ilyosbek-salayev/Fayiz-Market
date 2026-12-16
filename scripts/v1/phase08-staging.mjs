// Fayz Market V2.0 Phase 08 — BOUNDED Commerce Engine check on the ISOLATED STAGING Worker and its real D1 (≈ 250
// requests, paced under the order limits): the approval guard of production rules, TEST A–G, repeated races, returns,
// rollback by flags, latency. Refuses any host but staging. Synthetic accounts and goods only; promotions cover the QA
// category only. At the end: promotions cancelled, flags off, an unapproved policy on top, QA accounts switched off.
//   node scripts/v1/phase08-staging.mjs
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID, webcrypto } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), cwd = path.join(ROOT, 'apps/api');
const API = 'https://fayz-market-api-staging.ilyosbeksalayev240.workers.dev', DB = 'fayz-market-staging';
if (!/^https:\/\/fayz-market-api-staging\./.test(API)) throw new Error('staging only');
if (!execFileSync('npx', ['wrangler', 'whoami'], { cwd, encoding: 'utf8' }).includes('8c9b943ebbbb7bcff4386e624c4482ca')) throw new Error('wrong Cloudflare account');
const OUT = path.join(ROOT, 'artifacts/reports/phase08'); mkdirSync(OUT, { recursive: true });
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const times = { quote: [], order: [], plainOrder: [] };
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
const sql = command => { try { return JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', DB, '--remote', '-c', 'wrangler.staging.toml', '--json', '--command', command], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0].results; } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); } };
const hex = b => Buffer.from(b).toString('hex');
async function passwordHash(password) { const salt = randomBytes(32).toString('hex'), key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']); return `${salt}:100000:${hex(await webcrypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100_000 }, key, 256))}`; }
const stamp = Date.now().toString(36), pw = randomBytes(18).toString('base64url'), mail = r => `qa-p08-${r}-${stamp}@example.invalid`;
const login = async r => 'Bearer ' + (await call('/admin/login', 'POST', { email: mail(r), password: pw })).data?.token;
/** Order attempts in the last minute stay under the production limit (30 per address); a 429 is a set-up error. */
const sent = []; const budget = async n => { for (;;) { const now = Date.now(); while (sent.length && now - sent[0] > 63_000) sent.shift(); if (sent.length + n <= 26) { for (let i = 0; i < n; i++) sent.push(now); return; } await pause(sent[0] + 63_100 - now); } };
let phoneNo = Math.floor(Date.now() / 1000) % 1_000_000; const freshPhone = () => `+9989${String(phoneNo++ % 100_000_000).padStart(8, '0')}`;
let owner = null, qa = null; const users = [], customers = [];
const all = () => ({ type: 'categories', ids: [qa.cat] });
try {
  // ---------- set-up ----------
  const h = (await call('/health')).data; check(h?.schema?.applied === '0012_commerce_engine.sql' && h.schema.ok && h.environment === 'production' && h.database === 'ok', `staging ${String(h?.commit).slice(0, 7)}: schema 0012, production rules`, h);
  sql(`INSERT INTO admins(email,password_hash,role,name) VALUES('${mail('owner')}','${await passwordHash(pw)}','owner','QA Phase 08')`); owner = await login('owner'); if (owner.length < 30) throw new Error('QA owner cannot sign in');
  for (const role of ['manager', 'courier']) users.push((await call('/admin/users', 'POST', { email: mail(role), password: pw, role, name: 'QA ' + role, phone: '+998900000088' }, owner)).data.id);
  const manager = await login('manager'), courier = await login('courier');
  for (const name of ['QA Ali', 'QA Vali', 'QA Guli']) { const token = randomBytes(32).toString('hex'); customers.push({ name, token, auth: 'Customer ' + token, hash: createHash('sha256').update(token).digest('hex'), key: `${name} ${stamp}` }); }
  sql(customers.map(c => `INSERT INTO customers(name) VALUES('${c.key}')`).join(';')); sql(customers.map(c => `INSERT INTO customer_sessions(token_hash,customer_id,expires_at) SELECT '${c.hash}',id,datetime('now','+1 day') FROM customers WHERE name='${c.key}'`).join(';'));
  for (const c of customers) c.id = (await call('/auth/me', 'GET', undefined, c.auth)).data.customer.id;
  const [ali, vali, guli] = customers;
  qa = { cat: (await call('/admin/categories', 'POST', { name: `QA P08 ${stamp}`, slug: `qa-p08-${stamp}` }, owner)).data.id };
  const body = (slug, price, stock) => ({ name: `QA ${slug} ${stamp}`, slug: `qa-${slug}-${stamp}`, description: 'QA Phase 08', categoryId: qa.cat, price, stock, active: true, featured: false, images: [] });
  const tvB = body('tv', 500_000, 500), cupB = body('cup', 30_000, 500), giftB = body('gift', 7_000, 1);
  for (const [k, b] of [['tv', tvB], ['cup', cupB], ['gift', giftB]]) qa[k] = (await call('/admin/products', 'POST', b, owner)).data.id;
  const stock = async () => (await call('/products/' + cupB.slug)).data.product.stock;
  const items = (id, quantity = 1) => [{ productId: id, quantity }], one = items(qa.tv), cups = items(qa.cup, 2);
  const quote = async (its, opt = {}, auth) => { const t = performance.now(), r = await call('/pricing/quote', 'POST', { items: its, ...opt }, auth); times.quote.push(performance.now() - t); return r; };
  const place = async (who, its, pricing, extra = {}) => { const t = performance.now(), r = await call('/orders', 'POST', { customerName: 'QA Mijoz', phone: freshPhone(), address: 'Urganch, QA sinov manzili', note: 'QA Phase 08 staging', items: its, ...(pricing ? { pricing } : {}), ...extra }, who?.auth); if (r.status === 429) throw new Error('order limit reached: pacing is wrong'); (pricing ? times.order : times.plainOrder).push(performance.now() - t); return r; };
  const buy = async (who, its, opt = {}) => { const q = (await quote(its, opt, who?.auth)).data.quote; await budget(1); return { q, r: await place(who, its, { quote: q.quote, ...opt }) }; };
  const grant = (c, points, requestId = randomUUID()) => call(`/admin/loyalty/customers/${c.id}/adjust`, 'POST', { points, reason: 'QA staging sinovi', requestId }, owner);
  const balance = async c => (await call('/customer/loyalty', 'GET', undefined, c.auth)).data?.loyalty?.balance;

  // ---------- guards under production rules ----------
  check((await quote(one)).status === 404, 'flags off: the engine does not exist');
  for (const f of ['promotions', 'loyalty']) check((await call('/admin/features/' + f, 'PUT', { enabled: true }, owner)).status === 200, `flag ${f} on (staging preview list)`);
  const config = { stacking: 'stack', promoWithAuto: true, bonusWithPromotions: true, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 100, earnWhen: 'delivered_paid', ttlDays: 30, maxRedeemBp: 5000, minOrderForRedeem: 0, tiers: [] } };
  const setPolicy = async (approved, over = {}) => call('/admin/commerce/policy', 'PUT', { config: { ...config, ...over }, approved, baseVersion: (await call('/admin/commerce/policy', 'GET', undefined, owner)).data.policy?.version || 0 }, owner);
  qa.policy = setPolicy;
  const create = async b => (await call('/admin/promotions', 'POST', { name: 'QA', kind: 'fixed', target: 'cart', stackable: true, ...b, rules: { scope: all(), ...b.rules } }, owner)).data.promotion;
  const state = async (p, action) => call(`/admin/promotions/${p.id}/state`, 'POST', { action, version: (await call('/admin/promotions/' + p.id, 'GET', undefined, owner)).data.promotion.version }, owner);
  const live = async b => { const p = await create(b), r = await state(p, 'enable'); if (r.status !== 200) throw new Error('enable ' + JSON.stringify(r.data)); return p; };
  const early = await create({ rules: { value: 1 } }); await setPolicy(false);
  check((await quote(one)).status === 404 && (await state(early, 'enable')).data.error?.code === 'POLICY_REQUIRED', 'an unapproved policy changes nothing under production rules');
  check((await setPolicy(true)).status === 200 && (await quote(one)).status === 200, 'works only after the owner role approves the policy (synthetic values, staging only)');

  // ---------- TEST G ----------
  for (const [who, auth, want] of [['guest', undefined, 401], ['customer', ali.auth, 401], ['courier', courier, 403]]) { const c = [await call('/admin/promotions', 'POST', {}, auth), await call('/admin/commerce/policy', 'PUT', {}, auth), await call(`/admin/loyalty/customers/${ali.id}/adjust`, 'POST', {}, auth), await call('/admin/orders/1/returns', 'POST', {}, auth)].map(r => r.status); check(c.every(s => s === want), `TEST G: ${who} → ${want}`, c); }
  check((await call(`/admin/loyalty/customers/${ali.id}/adjust`, 'POST', { points: 5, reason: 'menejer', requestId: randomUUID() }, manager)).status === 403, 'TEST G: manager cannot change points');

  // ---------- TEST A ----------
  await grant(ali, 10_000); const ten = await live({ name: 'QA 10%', kind: 'percent', target: 'items', rules: { value: 1000, scope: { type: 'products', ids: [qa.tv] } } }), codeA = `QA-A-${stamp}`.toUpperCase(), twenty = await live({ name: 'QA 20 000', code: codeA, rules: { value: 20_000 } });
  const A = { promoCode: codeA, bonusPoints: 10_000 }, qaQ = (await quote(one, A, ali.auth)).data.quote; check(qaQ.total === 420_000 && qaQ.productDiscount === 50_000, 'TEST A: 420 000 on real D1', qaQ);
  await budget(2); const a = await place(ali, one, { quote: qaQ.quote, ...A }, { total: 1, price: 1 }), forged = await place(ali, one, { quote: '0'.repeat(32), promoCode: codeA });
  check(a.data.order?.total === 420_000 && a.data.order.deliveryFeePending === true, 'TEST A: client total 1 ignored; the courier fee stays «to be confirmed» as the shop set it', a.data); check(forged.status === 409 && forged.data.error.code === 'QUOTE_CHANGED', 'TEST A: unknown quote → 409, no order');
  const token = randomBytes(32).toString('hex'), qi = (await quote(one)).data.quote, phone = freshPhone(); await budget(3);
  const same = await Promise.all([1, 2, 3].map(() => place(null, one, { quote: qi.quote }, { orderToken: token, phone }))); check(new Set(same.map(r => r.data.order?.id)).size === 1 && same[0].data.order?.id, 'idempotent checkout: three parallel retries → one order', same.map(r => [r.status, r.data?.error?.code]));
  await budget(1); check((await place(null, one)).data.order.total === 500_000, 'old app (no pricing): full price, unchanged');

  // ---------- TEST B: repeated on real D1 ----------
  let good = 0; const odd = []; const ROUNDS = 6, s0 = await stock();
  for (let i = 0; i < ROUNDS; i++) { const code = `QB${i}-${stamp}`.toUpperCase(), p = await live({ code, totalLimit: 1, rules: { value: 15_000 } }), [x, y] = [(await quote(cups, { promoCode: code })).data.quote, (await quote(cups, { promoCode: code })).data.quote]; await budget(2); const r = await Promise.all([x, y].map(q => place(null, cups, { quote: q.quote, promoCode: code }))); const win = r.filter(z => z.status === 201), lose = r.find(z => z.status === 409); if (win.length === 1 && win[0].data.order.total === 45_000 && lose?.data.quote?.total === 60_000 && lose.data.quote.promo.reason === 'LIMIT') good++; else odd.push(r.map(z => [z.status, z.data?.error?.code])); await state(p, 'cancel'); }
  check(good === ROUNDS, `TEST B: last use, two parallel checkouts, ${ROUNDS} rounds → exactly one discount each time`, odd); check(await stock() === s0 - ROUNDS * 2, 'TEST B: refused checkouts took no stock');
  const c3 = `QBURST-${stamp}`.toUpperCase(), p3 = await live({ code: c3, totalLimit: 3, rules: { value: 1000 } }), b3 = (await quote(cups, { promoCode: c3 })).data.quote; await budget(12);
  const burst = await Promise.all(Array.from({ length: 12 }, () => place(null, cups, { quote: b3.quote, promoCode: c3 }))); check(burst.filter(r => r.status === 201).length === 3 && burst.filter(r => r.status === 409).length === 9, 'TEST B: 12 parallel checkouts, 3 uses → 3 orders', burst.map(r => [r.status, r.data?.error?.code])); await state(p3, 'cancel');

  // ---------- TEST C ----------
  const e1 = await live({ name: 'QA C1', kind: 'percent', target: 'items', stackable: false, rules: { value: 1000, scope: { type: 'products', ids: [qa.cup] } } }), e2 = await live({ name: 'QA C2', stackable: false, rules: { value: 10_000, scope: { type: 'products', ids: [qa.cup] } } });
  const { q: cq, r: cr } = await buy(null, cups); check(cq.total === 50_000 && cq.promotions.length === 1 && cq.promotions[0].id === e2.id && cr.data.order?.total === 50_000, 'TEST C: two exclusive promotions → the better one only; order equals the quote', cq.promotions); await state(e1, 'cancel'); await state(e2, 'cancel');

  // ---------- TEST D: repeated ----------
  let fine = 0; const bad = []; for (let i = 0; i < 5; i++) { const have = await balance(guli); if (100 - have) await grant(guli, 100 - have); const D = { bonusPoints: 80 }, q = (await quote(cups, D, guli.auth)).data.quote; await budget(2); const r = await Promise.all([1, 2].map(() => place(guli, cups, { quote: q.quote, ...D }))), left = await balance(guli); if (q.bonus.points === 80 && r.filter(z => z.status === 201).length === 1 && r.find(z => z.status === 409)?.data.quote?.bonus.points === 20 && left === 20) fine++; else bad.push([r.map(z => [z.status, z.data?.error?.code]), left]); }
  check(fine === 5, 'TEST D: 100 points, two parallel uses of 80, 5 rounds → one order, balance 20 every time', bad);

  // ---------- TEST E ----------
  const status = (id, s) => call(`/admin/orders/${id}/status`, 'PATCH', { status: s }, owner), uses = async () => (await call('/admin/promotions/' + twenty.id, 'GET', undefined, owner)).data.promotion.uses;
  const finish = async id => { await call(`/admin/orders/${id}/delivery-fee`, 'PATCH', { fee: 0 }, owner); for (const s of ['confirmed', 'preparing', 'shipped', 'delivered']) await status(id, s); return Promise.all([1, 2].map(() => call(`/admin/orders/${id}/payment/confirm`, 'POST', {}, owner))); };
  await grant(vali, 40_000); const E = { promoCode: codeA, bonusPoints: 30_000 }, u0 = await uses(), five = items(qa.cup, 5), st0 = await stock(), { q: eq, r: er } = await buy(vali, five, E); check(eq.total === 100_000 && await balance(vali) === 10_000, 'TEST E: order with a code and 30 000 points', eq);
  const cancels = await Promise.all([1, 2, 3].map(() => status(er.data.order.id, 'cancelled'))); check(cancels.filter(r => r.status === 200).length === 1 && await balance(vali) === 40_000 && await uses() === u0 && await stock() === st0, 'TEST E: cancelled three times in parallel → points, promo use and stock back exactly once', cancels.map(r => r.status));
  const { q: rq, r: rr } = await buy(vali, five, E), rid = rr.data.order.id, paid = await finish(rid); check(paid.every(r => r.status === 200) && await balance(vali) === 10_000 + rq.earnPoints && rq.earnPoints === 1000, 'delivered + paid (confirmed twice in parallel) → 1 000 points earned once', [await balance(vali), paid.map(r => r.data)]);
  const line = (await call('/admin/orders/' + rid, 'GET', undefined, owner)).data.order.items[0].id, back = (quantity, requestId = randomUUID()) => call(`/admin/orders/${rid}/returns`, 'POST', { requestId, reason: 'QA qaytarish', items: [{ orderItemId: line, quantity }] }, owner), id = randomUUID();
  const r1 = await Promise.all([back(2, id), back(2, id)]), r2 = await Promise.all([back(1), back(2)]), parts = [r1[0], ...r2].map(r => r.data.return);
  check(r1.map(r => r.status).sort().join() === '200,201' && r1[0].data.return.id === r1[1].data.return.id, 'TEST E: the same partial return twice in parallel → one record', r1.map(r => [r.status, r.data?.error?.code])); check(r2.every(r => r.status === 201) && parts.reduce((s, p) => s + p.money, 0) === 100_000 && parts.reduce((s, p) => s + p.bonusPoints, 0) === 30_000 && parts.reduce((s, p) => s + p.earnReversed, 0) === 1000 && await balance(vali) === 40_000, 'TEST E: parallel partial returns add up exactly (100 000 soʻm, 30 000 points, earned 1 000 taken back)', r2.map(r => r.data)); check((await back(1)).data.error?.code === 'RETURN_EXCEEDS', 'TEST E: nothing more can be returned');
  const { r: fr } = await buy(vali, cups, { bonusPoints: 1000 }); await finish(fr.data.order.id); const rf = await Promise.all([1, 2].map(() => call(`/admin/orders/${fr.data.order.id}/refund`, 'POST', { reason: 'QA toʻliq qaytarish' }, owner))); check(rf.filter(r => r.status === 200).length === 1 && await balance(vali) === 40_000, 'TEST E: full refund twice in parallel → balance restored once', [rf.map(r => r.status), await balance(vali)]);

  // ---------- gift, TEST F, database guards ----------
  const g = await live({ name: 'QA sovgʻa', kind: 'gift', target: 'items', rules: { buy: 2, scope: { type: 'products', ids: [qa.cup] }, gift: { productId: qa.gift, quantity: 1 } } }), gq = (await quote(cups)).data.quote; await budget(2); const gr = await Promise.all([1, 2].map(() => place(null, cups, { quote: gq.quote }))); check(gq.lines.at(-1).gift && gr.filter(r => r.status === 201).length === 1 && gr.find(r => r.status === 409)?.data.quote?.notices[0]?.reason === 'GIFT_OUT_OF_STOCK', 'one gift left, two parallel orders → one gets it, the other is told', gr.map(r => [r.status, r.data?.error?.code])); await state(g, 'cancel');
  const before = (await call('/orders/' + a.data.order.id, 'GET', undefined, ali.auth)).data.order; await state(ten, 'cancel'); await state(twenty, 'cancel'); await call(`/admin/products/${qa.tv}/price`, 'PATCH', { price: 900_000 }, owner); const after = (await call('/orders/' + a.data.order.id, 'GET', undefined, ali.auth)).data.order;
  check(after.total === 420_000 && JSON.stringify(after.pricing) === JSON.stringify(before.pricing) && after.pricing.promotions.length === 2, 'TEST F: promotions cancelled, price changed → the old order is identical');
  check([`UPDATE order_pricing SET total=1 WHERE order_id=${a.data.order.id}`, `DELETE FROM loyalty_ledger WHERE customer_id=${vali.id}`].every(x => String(sql(x)).includes('APPEND_ONLY')) && String(sql(`INSERT INTO loyalty_ledger(customer_id,kind,points,idem_key) VALUES(${vali.id},'REDEEM',-99999999,'qa-raw-${stamp}')`)).includes('BONUS_INSUFFICIENT'), 'real D1 itself refuses edits of the snapshot and ledger and a negative balance');
  const bad2 = sql(`SELECT (SELECT COUNT(*) FROM order_pricing p JOIN orders o ON o.id=p.order_id WHERE o.total-o.delivery_fee!=p.total-p.delivery_fee) AS mismatched,(SELECT COUNT(*) FROM (SELECT customer_id FROM loyalty_ledger GROUP BY customer_id HAVING SUM(points)<0)) AS negative,(SELECT COUNT(*) FROM order_pricing WHERE order_id NOT IN (SELECT id FROM orders)) AS orphans`)[0]; check(bad2.mismatched === 0 && bad2.negative === 0 && bad2.orphans === 0, 'staging D1 totals: no mismatched order, negative balance or orphan snapshot', bad2);

  // ---------- rollback by flags ----------
  for (const f of ['promotions', 'loyalty']) await call('/admin/features/' + f, 'PUT', { enabled: false }, owner); await budget(1); const plain = await place(ali, cups);
  check(plain.data.order?.total === 60_000 && (await quote(cups)).status === 404 && (await call('/orders/' + a.data.order.id, 'GET', undefined, ali.auth)).data.order.pricing.promotions.length === 2, 'rollback by flags: ordinary checkout works, old orders keep their breakdown');
} catch (e) { check(false, 'script completed', e?.stack || String(e)); }
finally {
  const clean = []; const step = async (name, fn) => { try { await fn(); } catch (e) { clean.push(`${name}: ${e.message}`); } };
  if (owner) {
    await step('promotions', async () => { for (const f of ['promotions']) await call('/admin/features/' + f, 'PUT', { enabled: true }, owner); for (const p of (await call('/admin/promotions', 'GET', undefined, owner)).data.promotions) if (p.state !== 'cancelled') await call(`/admin/promotions/${p.id}/state`, 'POST', { action: 'cancel', version: p.version }, owner); });
    await step('policy', async () => { if (qa?.policy) await qa.policy(false); });
    for (const f of ['promotions', 'loyalty']) await step(f, () => call('/admin/features/' + f, 'PUT', { enabled: false }, owner));
    for (const k of ['tv', 'cup', 'gift']) if (qa?.[k]) await step(k, () => call(`/admin/products/${qa[k]}`, 'DELETE', undefined, owner));
    for (const c of customers) await step('customer', () => call('/auth/me', 'DELETE', { confirm: 'DELETE' }, c.auth));
    for (const u of users) await step('user', () => call(`/admin/users/${u}`, 'PATCH', { active: false }, owner));
  }
  sql(`UPDATE admins SET active=0 WHERE email='${mail('owner')}'`); sql(`DELETE FROM sessions WHERE admin_id IN (SELECT id FROM admins WHERE email='${mail('owner')}')`);
  const left = sql(`SELECT (SELECT COUNT(*) FROM promotions WHERE enabled=1) AS live,(SELECT source FROM commerce_policy ORDER BY version DESC LIMIT 1) AS policy,(SELECT GROUP_CONCAT(value) FROM settings WHERE key IN ('feature_promotions','feature_loyalty')) AS flags,(SELECT COUNT(*) FROM admins WHERE email LIKE 'qa-p08-%' AND active=1) AS admins,(SELECT COUNT(*) FROM customers WHERE name LIKE 'QA % ${stamp}') AS people,(SELECT COUNT(*) FROM products WHERE slug LIKE 'qa-%-${stamp}' AND active=1) AS goods`)[0];
  check(left?.live === 0 && left.policy === 'test' && left.flags === '0,0' && left.admins === 0 && left.people === 0 && left.goods === 0 && !clean.length, 'clean-up: no live promotion, flags off, unapproved policy on top, QA accounts and goods switched off', [left, clean]);
  const q = (list, p) => { const s = [...list].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] || 0); };
  const latency = Object.fromEntries(Object.entries(times).map(([k, v]) => [k, { n: v.length, p50: q(v, .5), p95: q(v, .95) }])); console.log('latency ms (this Mac → staging):', JSON.stringify(latency));
  const failed = results.filter(r => r.startsWith('FAIL')).length; writeFileSync(path.join(OUT, 'phase08-staging.txt'), results.join('\n') + `\n\n${JSON.stringify(latency)}\nPASS ${results.length - failed} · FAIL ${failed}\n`); console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`); process.exit(failed ? 1 : 0);
}
