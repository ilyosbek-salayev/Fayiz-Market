// Fayz Commerce Engine — staff side (V2.0 Phase 08): promotions and promo codes, commercial policy, customer points,
// partial returns and the figures Phase 11 will build on. Registered after the admin auth middleware: couriers and
// customers never reach these routes (confineCourier / requireAdmin); owner-only actions check the role again here.
//   owner + manager: promotions, preview, statistics · owner only: policy, manual points, returns
import { z } from 'zod';
import type { App, Bindings } from './lib';
import { audit, fail, idFrom, orderEvent, ownerOnly, parse, settingsMap, staffOnly } from './lib';
import { mulDiv, shareOf, type PromoRules, type Promotion } from '@fayz/shared/src/pricing';
import { priceLines } from './cart-lines';
import { requireFeature, isFeatureEnabled } from './features';
import { crmGate, customerSearch, maskPhone } from './crm';
import { buildQuote, commerceState, isoUtc, latestPolicy, loyaltyAccount, loyaltyView, normalizeCode, policySchema, policyUsable, promotionState, sqlNow, type Commerce, type PromotionRow } from './commerce';

const id = z.number().int().positive(), soum = z.number().int().min(0).max(1_000_000_000);
const item = z.object({ productId: id, variantId: id.nullish(), quantity: z.number().int().min(1).max(99) }).strict();
const utc = z.string().datetime({ offset: true }).nullable().transform(v => (v ? sqlNow(Date.parse(v)) : null));
const promotionSchema = z.object({
  name: z.string().trim().min(2).max(80), nameRu: z.string().trim().max(80).default(''),
  code: z.string().max(40).nullable().default(null).transform(v => (v && normalizeCode(v) ? normalizeCode(v) : null)).refine(v => v === null || /^[A-Z0-9-]{4,24}$/.test(v), 'Kod 4–24 belgi: lotin harflari, raqam, «-»'),
  kind: z.enum(['percent', 'fixed', 'bxgy', 'gift', 'bundle', 'free_delivery']), target: z.enum(['items', 'cart']).default('items'),
  campaign: z.enum(['regular', 'temporary', 'seasonal']).default('regular'), audience: z.enum(['all', 'customers', 'first', 'repeat']).default('all'),
  rules: z.object({
    value: z.number().int().min(1).max(1_000_000_000).optional(), maxDiscount: soum.optional(), minSubtotal: soum.optional(), minQuantity: z.number().int().min(0).max(999).optional(),
    scope: z.object({ type: z.enum(['all', 'products', 'variants', 'categories']), ids: z.array(id).max(200).default([]) }).strict(),
    buy: z.number().int().min(1).max(50).optional(), get: z.number().int().min(1).max(50).optional(),
    gift: item.optional(), bundle: z.object({ items: z.array(item).min(1).max(10), price: soum }).strict().optional(),
    customers: z.array(id).max(500).optional(),
  }).strict(),
  stackable: z.boolean().default(false), priority: z.number().int().min(-100).max(100).default(0),
  totalLimit: z.number().int().min(1).max(10_000_000).nullable().default(null), customerLimit: z.number().int().min(1).max(10_000).nullable().default(null),
  startsAt: utc.default(null), endsAt: utc.default(null),
}).strict();
type PromotionInput = z.infer<typeof promotionSchema>;

/** Rules that make no sense are refused with a message the admin can act on. */
async function checkPromotion(db: D1Database, p: PromotionInput): Promise<PromotionInput> {
  const r = p.rules as PromoRules, bad = (message: string) => fail(400, 'PROMOTION_INVALID', message);
  if (p.startsAt && p.endsAt && p.endsAt <= p.startsAt) bad('Tugash vaqti boshlanishidan keyin boʻlishi kerak');
  if (p.campaign !== 'regular' && !p.endsAt) bad('Vaqtinchalik va mavsumiy aksiya uchun tugash vaqtini kiriting');
  if (p.kind === 'percent' && !(r.value! >= 1 && r.value! <= 10_000)) bad('Foiz 0,01 dan 100 gacha boʻlishi kerak');
  if (p.kind === 'fixed' && !r.value) bad('Chegirma summasini kiriting');
  if (p.kind === 'bxgy' && (!r.buy || !r.get)) bad('Nechta olib, nechtasi bepul ekanini kiriting');
  if (p.kind === 'gift' && (!r.buy || !r.gift)) bad('Sovgʻa mahsuloti va nechta xaridga berilishini kiriting');
  if (p.kind === 'bundle') {
    if (!r.bundle || r.bundle.items.reduce((a, i) => a + i.quantity, 0) < 2) bad('Komplektda kamida ikkita mahsulot boʻlishi kerak');
    r.scope = { type: 'products', ids: [...new Set(r.bundle!.items.map(i => i.productId))] };
  }
  if (p.kind === 'free_delivery') p.target = 'cart';
  if (['bxgy', 'gift', 'bundle'].includes(p.kind)) p.target = 'items';
  if (r.scope.type !== 'all' && !r.scope.ids.length) bad('Kamida bitta mahsulot yoki kategoriya tanlang');
  if (r.scope.type === 'all') r.scope.ids = [];
  if (p.audience === 'customers' && !r.customers?.length) bad('Kamida bitta mijozni tanlang');
  if (p.audience !== 'customers') delete r.customers;
  const exists = async (table: string, ids: number[], what: string) => {
    for (let i = 0; i < ids.length; i += 50) { const part = [...new Set(ids)].slice(i, i + 50); if (!part.length) break; const n = (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).first<{ n: number }>())!.n; if (n !== part.length) bad(`${what} topilmadi — roʻyxatni yangilang`); }
  };
  const pairs = [...(r.gift ? [r.gift] : []), ...(r.bundle?.items || [])];
  await exists('products', [...(r.scope.type === 'products' ? r.scope.ids : []), ...pairs.map(x => x.productId)], 'Mahsulot');
  await exists('product_variants', [...(r.scope.type === 'variants' ? r.scope.ids : []), ...pairs.flatMap(x => (x.variantId ? [x.variantId] : []))], 'Variant');
  await exists('categories', r.scope.type === 'categories' ? r.scope.ids : [], 'Kategoriya');
  await exists('customers', r.customers || [], 'Mijoz');
  for (const x of pairs) {
    const v = await db.prepare('SELECT (SELECT COUNT(*) FROM product_variants WHERE product_id=? AND active=1) AS n,(SELECT product_id FROM product_variants WHERE id=?) AS owner').bind(x.productId, x.variantId ?? null).first<{ n: number; owner: number | null }>();
    if (x.variantId ? v!.owner !== x.productId : v!.n > 0) bad('Variantli mahsulot uchun aniq variantni tanlang');
  }
  return p;
}
const rowView = (r: PromotionRow & { uses?: number; discount?: number }) => ({
  id: r.id, version: r.version, name: r.name, nameRu: r.name_ru, code: r.code, kind: r.kind, target: r.target, campaign: r.campaign, audience: r.audience, rules: JSON.parse(r.rules) as PromoRules,
  stackable: r.stackable === 1, priority: r.priority, totalLimit: r.total_limit, customerLimit: r.customer_limit, startsAt: isoUtc(r.starts_at), endsAt: isoUtc(r.ends_at), enabled: r.enabled === 1,
  state: promotionState(r), createdAt: isoUtc(r.created_at), updatedAt: isoUtc(r.updated_at), uses: r.uses ?? 0, discount: r.discount ?? 0,
});
const withUse = `SELECT p.*,(SELECT COALESCE(SUM(CASE kind WHEN 'use' THEN 1 ELSE -1 END),0) FROM promotion_redemptions r WHERE r.promotion_id=p.id) AS uses,
  (SELECT COALESCE(SUM(CASE kind WHEN 'use' THEN amount ELSE -amount END),0) FROM promotion_redemptions r WHERE r.promotion_id=p.id) AS discount FROM promotions p`;
const getRow = async (db: D1Database, promotionId: number) => { const row = await db.prepare(`${withUse} WHERE p.id=?`).bind(promotionId).first<PromotionRow>(); if (!row) fail(404, 'NOT_FOUND', 'Aksiya topilmadi'); return row!; };
const STALE = 'Aksiya boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring';
/** History row of the state the update statement just before it produced; nothing is written when that update lost a race. */
const historyRow = (db: D1Database, promotionId: number, version: number, action: string, snapshot: unknown, adminId: number) =>
  db.prepare('INSERT INTO promotion_history(promotion_id,version,action,snapshot,admin_id) SELECT ?,?,?,?,? WHERE changes()>0').bind(promotionId, version, action, JSON.stringify(snapshot), adminId);

async function stateOrFail(env: Bindings): Promise<Commerce> {
  const state = await commerceState(env, await settingsMap(env.DB));
  if (!state) fail(409, 'POLICY_REQUIRED', 'Avval savdo siyosatini kiriting va tasdiqlang');
  return state!;
}

export function registerCommerceAdmin(app: App) {
  const promotionsOn = requireFeature('promotions'), loyaltyOn = requireFeature('loyalty');
  /** Policy and figures belong to both modules: one of them must be on. */
  const anyOn: typeof promotionsOn = async (c, next) => { const s = await settingsMap(c.env.DB); if (!isFeatureEnabled(s, 'promotions', c.env) && !isFeatureEnabled(s, 'loyalty', c.env)) fail(404, 'FEATURE_DISABLED', 'Bu boʻlim hozircha yoqilmagan'); await next(); };

  // ---------- Policy ----------
  app.get('/admin/commerce/policy', anyOn, async c => {
    staffOnly(c);
    const s = await settingsMap(c.env.DB), p = await latestPolicy(c.env.DB);
    return c.json({ policy: p, usable: policyUsable(c.env, p), features: { promotions: isFeatureEnabled(s, 'promotions', c.env), loyalty: isFeatureEnabled(s, 'loyalty', c.env) }, canEdit: c.get('admin').role === 'owner' });
  });
  app.put('/admin/commerce/policy', anyOn, async c => {
    ownerOnly(c);
    const { config, approved, baseVersion } = await parse(c, z.object({ config: policySchema, approved: z.boolean(), baseVersion: z.number().int().min(0) }).strict());
    const row = await c.env.DB.prepare('INSERT INTO commerce_policy(config,source,created_by) SELECT ?,?,? WHERE COALESCE((SELECT MAX(version) FROM commerce_policy),0)=? RETURNING version').bind(JSON.stringify(config), approved ? 'owner' : 'test', c.get('admin').id, baseVersion).first<{ version: number }>();
    if (!row) fail(409, 'STALE', 'Siyosat boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring');
    await audit(c.env.DB, c.get('admin').id, 'commerce.policy', `policy:${row!.version}`, { approved, config });
    return c.json({ policy: await latestPolicy(c.env.DB) });
  });

  // ---------- Promotions ----------
  app.get('/admin/promotions', promotionsOn, async c => {
    staffOnly(c);
    const rows = (await c.env.DB.prepare(`${withUse} ORDER BY p.id DESC LIMIT 200`).all<PromotionRow>()).results;
    return c.json({ promotions: rows.map(rowView) });
  });
  app.get('/admin/promotions/:id', promotionsOn, async c => {
    staffOnly(c);
    const db = c.env.DB, row = await getRow(db, idFrom(c.req.param('id')));
    const history = (await db.prepare('SELECT h.version,h.action,h.snapshot,h.created_at AS createdAt,COALESCE(NULLIF(a.name,\'\'),a.email) AS admin FROM promotion_history h LEFT JOIN admins a ON a.id=h.admin_id WHERE h.promotion_id=? ORDER BY h.version DESC LIMIT 50').bind(row.id).all<{ snapshot: string; createdAt: string }>()).results;
    const orders = (await db.prepare("SELECT o.id,o.order_number AS orderNumber,o.status,o.total,r.amount,r.created_at AS createdAt FROM promotion_redemptions r JOIN orders o ON o.id=r.order_id WHERE r.promotion_id=? AND r.kind='use' ORDER BY r.id DESC LIMIT 20").bind(row.id).all<{ createdAt: string }>()).results;
    const customers = row.audience === 'customers' ? (JSON.parse(row.rules) as PromoRules).customers || [] : [];
    const caps = customers.length ? await crmGate(c) : null; // Phase 09: names and numbers follow the CRM rights
    const people = customers.length && (!caps || caps.has('view')) ? (await db.prepare(`SELECT id,name,phone FROM customers WHERE id IN (${customers.slice(0, 90).map(() => '?').join(',')})`).bind(...customers.slice(0, 90)).all<{ id: number; name: string; phone: string | null }>()).results.map(p => (caps && !caps.has('contact') ? { ...p, phone: maskPhone(p.phone) } : p)) : [];
    return c.json({ promotion: rowView(row), history: history.map(h => ({ ...h, snapshot: JSON.parse(h.snapshot), createdAt: isoUtc(h.createdAt) })), orders: orders.map(o => ({ ...o, createdAt: isoUtc(o.createdAt) })), customers: people });
  });
  app.post('/admin/promotions', promotionsOn, async c => {
    staffOnly(c);
    const p = await checkPromotion(c.env.DB, await parse(c, promotionSchema)), me = c.get('admin').id, db = c.env.DB;
    if (p.audience === 'customers') await crmGate(c, 'offers');
    if (p.code && await db.prepare('SELECT 1 FROM promotions WHERE code=?').bind(p.code).first()) fail(409, 'CODE_TAKEN', 'Bu kod avval yaratilgan — boshqa kod tanlang');
    // Always created switched off: going live is a separate, confirmed action.
    const [created] = await db.batch([
      db.prepare('INSERT INTO promotions(name,name_ru,code,kind,target,campaign,audience,rules,stackable,priority,total_limit,customer_limit,starts_at,ends_at,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id').bind(p.name, p.nameRu, p.code, p.kind, p.target, p.campaign, p.audience, JSON.stringify(p.rules), Number(p.stackable), p.priority, p.totalLimit, p.customerLimit, p.startsAt, p.endsAt, me),
      db.prepare("INSERT INTO promotion_history(promotion_id,version,action,snapshot,admin_id) VALUES(last_insert_rowid(),1,'create',?,?)").bind(JSON.stringify({ ...p, enabled: false }), me),
    ]);
    const newId = (created.results as { id: number }[])[0].id;
    await audit(db, me, 'promotion.create', `promotion:${newId}`, { name: p.name, kind: p.kind, code: p.code });
    return c.json({ promotion: rowView(await getRow(db, newId)) }, 201);
  });
  app.put('/admin/promotions/:id', promotionsOn, async c => {
    staffOnly(c);
    const db = c.env.DB, me = c.get('admin').id, body = await parse(c, promotionSchema.extend({ version: z.number().int() }).strict());
    const { version, ...input } = body, row = await getRow(db, idFrom(c.req.param('id')));
    if (row.cancelled_at) fail(409, 'PROMOTION_CANCELLED', 'Bekor qilingan aksiya oʻzgarmaydi — yangisini yarating');
    const p = await checkPromotion(db, input as PromotionInput);
    if (p.audience === 'customers' || row.audience === 'customers') await crmGate(c, 'offers');
    const used = await db.prepare('SELECT 1 FROM promotion_redemptions WHERE promotion_id=? LIMIT 1').bind(row.id).first();
    if (used && p.code !== row.code) fail(409, 'CODE_USED', 'Ishlatilgan kodni almashtirib boʻlmaydi — yangi promokod yarating');
    if (p.code && await db.prepare('SELECT 1 FROM promotions WHERE code=? AND id!=?').bind(p.code, row.id).first()) fail(409, 'CODE_TAKEN', 'Bu kod avval yaratilgan — boshqa kod tanlang');
    const [done] = await db.batch([
      db.prepare('UPDATE promotions SET name=?,name_ru=?,code=?,kind=?,target=?,campaign=?,audience=?,rules=?,stackable=?,priority=?,total_limit=?,customer_limit=?,starts_at=?,ends_at=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=? AND cancelled_at IS NULL').bind(p.name, p.nameRu, p.code, p.kind, p.target, p.campaign, p.audience, JSON.stringify(p.rules), Number(p.stackable), p.priority, p.totalLimit, p.customerLimit, p.startsAt, p.endsAt, row.id, version),
      historyRow(db, row.id, version + 1, 'update', { ...p, enabled: row.enabled === 1 }, me),
    ]);
    if (!done.meta.changes) fail(409, 'STALE', STALE);
    await audit(db, me, 'promotion.update', `promotion:${row.id}`, { version: version + 1 });
    return c.json({ promotion: rowView(await getRow(db, row.id)) });
  });
  app.post('/admin/promotions/:id/state', promotionsOn, async c => {
    staffOnly(c);
    const db = c.env.DB, me = c.get('admin').id, { action, version } = await parse(c, z.object({ action: z.enum(['enable', 'disable', 'cancel']), version: z.number().int() }).strict());
    const row = await getRow(db, idFrom(c.req.param('id')));
    if (row.cancelled_at) fail(409, 'PROMOTION_CANCELLED', 'Aksiya bekor qilingan');
    if (row.audience === 'customers') await crmGate(c, 'offers');
    if (action === 'enable') { await stateOrFail(c.env); if (promotionState({ ...row, enabled: 1 }) === 'ended') fail(409, 'PROMOTION_ENDED', 'Aksiya muddati tugagan — avval tugash vaqtini oʻzgartiring'); }
    const set = action === 'cancel' ? 'enabled=0,cancelled_at=CURRENT_TIMESTAMP' : `enabled=${action === 'enable' ? 1 : 0}`;
    const [done] = await db.batch([
      db.prepare(`UPDATE promotions SET ${set},version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=? AND cancelled_at IS NULL`).bind(row.id, version),
      historyRow(db, row.id, version + 1, action, { ...rowView(row), enabled: action === 'enable' }, me),
    ]);
    if (!done.meta.changes) fail(409, 'STALE', STALE);
    await audit(db, me, `promotion.${action}`, `promotion:${row.id}`, { version: version + 1 });
    return c.json({ promotion: rowView(await getRow(db, row.id)) });
  });
  /** What a cart would cost with this rule (saved or not). Writes nothing. */
  app.post('/admin/promotions/preview', promotionsOn, async c => {
    staffOnly(c);
    const input = await parse(c, z.object({ items: z.array(item).min(1).max(50), fulfillment: z.enum(['delivery', 'pickup']).default('delivery'), draft: promotionSchema, id: id.optional() }).strict());
    const d = await checkPromotion(c.env.DB, input.draft), state = await stateOrFail(c.env);
    const draft: Promotion = { id: input.id ?? Number.MAX_SAFE_INTEGER, version: 0, name: d.name, nameRu: d.nameRu, code: d.code, kind: d.kind, target: d.target, rules: d.rules as PromoRules, stackable: d.stackable, priority: d.priority, startsAt: d.startsAt, endsAt: d.endsAt, audience: 'all' };
    const { view } = await buildQuote(c.env, await settingsMap(c.env.DB), state, { lines: await priceLines(c.env.DB, input.items.map(i => ({ ...i, variantId: i.variantId ?? undefined }))), fulfillment: input.fulfillment, draft });
    return c.json({ quote: view });
  });

  // ---------- Customers: assignment and points ----------
  /** Small lookup for «shaxsiy aksiya» and points. While the CRM is on it follows the CRM rights (crm.ts). */
  app.get('/admin/commerce/customers', anyOn, async c => {
    staffOnly(c);
    const caps = await crmGate(c, 'view'), contact = !caps || caps.has('contact'), q = customerSearch(c.req.query('q'), contact); if (!q) return c.json({ customers: [] });
    const rows = (await c.env.DB.prepare(`SELECT c.id,c.name,c.phone,(SELECT COALESCE(SUM(points),0) FROM loyalty_ledger l WHERE l.customer_id=c.id) AS balance FROM customers c WHERE (c.name!='' OR c.phone IS NOT NULL) AND ${q.sql} ORDER BY c.id DESC LIMIT 20`).bind(...q.values).all<{ phone: string | null }>()).results;
    return c.json({ customers: contact ? rows : rows.map(r => ({ ...r, phone: maskPhone(r.phone) })) });
  });
  app.get('/admin/loyalty/customers/:id', loyaltyOn, async c => {
    staffOnly(c);
    const caps = await crmGate(c, 'view'), customer = await c.env.DB.prepare('SELECT id,name,phone FROM customers WHERE id=?').bind(idFrom(c.req.param('id'))).first<{ id: number; phone: string | null }>();
    if (!customer) fail(404, 'NOT_FOUND', 'Mijoz topilmadi');
    return c.json({ customer: caps && !caps.has('contact') ? { ...customer, phone: maskPhone(customer!.phone) } : customer, loyalty: await loyaltyView(c.env.DB, (await stateOrFail(c.env)).policy.config, customer!.id) });
  });
  /** Manual correction: owner only, always with a reason; the request id makes a repeated press harmless. */
  app.post('/admin/loyalty/customers/:id/adjust', loyaltyOn, async c => {
    ownerOnly(c);
    const customerId = idFrom(c.req.param('id')), me = c.get('admin').id, db = c.env.DB;
    const input = await parse(c, z.object({ points: z.number().int().min(-100_000_000).max(100_000_000).refine(n => n !== 0, 'Ball sonini kiriting'), reason: z.string().trim().min(5, 'Sababini yozing').max(300), requestId: z.string().uuid() }).strict());
    await stateOrFail(c.env);
    if (!await db.prepare('SELECT 1 FROM customers WHERE id=?').bind(customerId).first()) fail(404, 'NOT_FOUND', 'Mijoz topilmadi');
    await loyaltyAccount(db, customerId); // expired points are written off first
    const key = `adjust:${input.requestId}`;
    try {
      const done = await db.prepare("INSERT INTO loyalty_ledger(customer_id,kind,points,note,admin_id,idem_key) VALUES(?,'ADJUST',?,?,?,?) ON CONFLICT(idem_key) DO NOTHING").bind(customerId, input.points, input.reason, me, key).run();
      if (done.meta.changes) await audit(db, me, 'loyalty.adjust', `customer:${customerId}`, { points: input.points, reason: input.reason });
    } catch (error) { if (String(error).includes('BONUS_INSUFFICIENT')) fail(409, 'BONUS_INSUFFICIENT', 'Mijozda buncha ball yoʻq'); throw error; }
    return c.json({ balance: (await loyaltyAccount(db, customerId)).balance });
  });

  // ---------- Partial return ----------
  /**
   * Records which units came back and what is owed: money in proportion to what was really paid for the line, bonus points
   * back as points, earned points taken back. Money leaves the till by hand, stock is corrected by staff (Phase 10).
   */
  app.post('/admin/orders/:id/returns', async c => {
    ownerOnly(c);
    const orderId = idFrom(c.req.param('id')), me = c.get('admin').id, db = c.env.DB;
    const input = await parse(c, z.object({ requestId: z.string().uuid(), reason: z.string().trim().min(5, 'Sababini yozing').max(300), items: z.array(z.object({ orderItemId: id, quantity: z.number().int().min(1).max(99) }).strict()).min(1).max(50) }).strict());
    if (new Set(input.items.map(i => i.orderItemId)).size !== input.items.length) fail(400, 'VALIDATION_ERROR', 'Mahsulot ikki marta koʻrsatilgan');
    const s = await settingsMap(db);
    for (let attempt = 0; ; attempt++) {
      const before = await returnByRequest(db, orderId, input.requestId); if (before) return c.json({ return: before, duplicate: true });
      const order = await db.prepare("SELECT o.customer_id,o.status,o.payment_status,p.bonus_amount,p.bonus_points,p.earn_points,p.detail,(SELECT provider FROM payment_transactions t WHERE t.order_id=o.id AND t.state='performed') AS online FROM orders o LEFT JOIN order_pricing p ON p.order_id=o.id WHERE o.id=?").bind(orderId).first<{ customer_id: number | null; status: string; payment_status: string; bonus_amount: number | null; bonus_points: number | null; earn_points: number | null; detail: string | null; online: string | null }>();
      if (!order) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi');
      // Orders with a price snapshot keep this right even after the modules are switched off.
      if (!order!.detail && !isFeatureEnabled(s, 'promotions', c.env) && !isFeatureEnabled(s, 'loyalty', c.env)) fail(404, 'FEATURE_DISABLED', 'Bu boʻlim hozircha yoqilmagan');
      if (order!.online) fail(409, 'ONLINE_REFUND', 'Onlayn toʻlangan buyurtmada pul provayder kabinetida qaytariladi');
      if (order!.status !== 'delivered' || order!.payment_status !== 'paid') fail(409, 'RETURN_NOT_ALLOWED', 'Faqat topshirilgan va toʻlangan buyurtmadan mahsulot qaytariladi');
      const rows = (await db.prepare('SELECT i.id,i.price,i.quantity,(SELECT COALESCE(SUM(quantity),0) FROM order_return_items r WHERE r.order_item_id=i.id) AS returned FROM order_items i WHERE i.order_id=? ORDER BY i.id').bind(orderId).all<{ id: number; price: number; quantity: number; returned: number }>()).results;
      const lines = order!.detail ? (JSON.parse(order!.detail) as { lines: { net: number; bonus: number }[] }).lines : null; // same order as the items were inserted
      const all = rows.map((r, i) => ({ ...r, gross: r.price * r.quantity, net: lines ? lines[i].net : r.price * r.quantity, bonus: lines ? lines[i].bonus : 0 }));
      const parts = input.items.map(want => {
        const r = all.find(x => x.id === want.orderItemId); if (!r) fail(400, 'VALIDATION_ERROR', 'Mahsulot bu buyurtmada yoʻq');
        if (r!.returned + want.quantity > r!.quantity) fail(409, 'RETURN_EXCEEDS', 'Qaytarilayotgan miqdor sotilganidan koʻp');
        const share = (n: number) => shareOf(n, r!.quantity, r!.returned, want.quantity);
        return { id: r!.id, quantity: want.quantity, money: share(r!.net), bonus: share(r!.bonus), discount: share(r!.gross - r!.net - r!.bonus) };
      });
      const total = (pick: (p: typeof parts[number]) => number) => parts.reduce((a, p) => a + pick(p), 0), money = total(p => p.money), bonusAmount = total(p => p.bonus);
      // Points follow the cumulative amount, so several returns together give back exactly what was used or earned.
      const was = { money: all.reduce((a, r) => a + mulDiv(r.net, r.returned, r.quantity), 0), bonus: all.reduce((a, r) => a + mulDiv(r.bonus, r.returned, r.quantity), 0) };
      const goods = all.reduce((a, r) => a + r.net, 0), part = (points: number, whole: number, from: number, add: number) => (whole ? mulDiv(points, from + add, whole) - mulDiv(points, from, whole) : 0);
      const bonusPoints = order!.customer_id ? part(order!.bonus_points || 0, order!.bonus_amount || 0, was.bonus, bonusAmount) : 0;
      const balance = order!.customer_id ? (await loyaltyAccount(db, order!.customer_id)).balance : 0;
      const earned = order!.customer_id ? (await db.prepare("SELECT COALESCE(SUM(points),0) AS n FROM loyalty_ledger WHERE order_id=? AND (kind='EARN' OR reverses='EARN')").bind(orderId).first<{ n: number }>())!.n : 0;
      const earnReversed = Math.max(0, Math.min(part(order!.earn_points || 0, goods, was.money, money), earned, balance + bonusPoints));
      const seq = (await db.prepare('SELECT COUNT(*) AS n FROM order_returns WHERE order_id=?').bind(orderId).first<{ n: number }>())!.n + 1, ref = '(SELECT id FROM order_returns WHERE request_id=?)';
      const ttl = "(SELECT CASE WHEN ttl_days>0 THEN datetime('now','+'||ttl_days||' days') END FROM order_pricing WHERE order_id=?)";
      try {
        await db.batch([
          db.prepare('INSERT INTO order_returns(order_id,request_id,seq,money,discount,bonus_points,earn_reversed,reason,admin_id) VALUES(?,?,?,?,?,?,?,?,?)').bind(orderId, input.requestId, seq, money, total(p => p.discount), bonusPoints, earnReversed, input.reason, me),
          ...parts.map(p => db.prepare(`INSERT INTO order_return_items(return_id,order_item_id,quantity,money) VALUES(${ref},?,?,?)`).bind(input.requestId, p.id, p.quantity, p.money)),
          ...(bonusPoints ? [db.prepare(`INSERT INTO loyalty_ledger(customer_id,kind,reverses,points,order_id,expires_at,idem_key) VALUES(?,'REVERSE','REDEEM',?,?,${ttl},?)`).bind(order!.customer_id, bonusPoints, orderId, orderId, `return:${orderId}:${seq}:redeem`)] : []),
          ...(earnReversed ? [db.prepare("INSERT INTO loyalty_ledger(customer_id,kind,reverses,points,order_id,idem_key) VALUES(?,'REVERSE','EARN',?,?,?)").bind(order!.customer_id, -earnReversed, orderId, `return:${orderId}:${seq}:earn`)] : []),
        ]);
      } catch (error) {
        // A simultaneous return (or the same request twice) won: calculate again from what is now recorded.
        if (/UNIQUE|BONUS_INSUFFICIENT|RETURN_EXCEEDS/.test(String(error)) && attempt < 3) continue;
        if (String(error).includes('RETURN_')) fail(409, 'RETURN_NOT_ALLOWED', 'Buyurtma holati oʻzgargan — sahifani yangilang');
        throw error;
      }
      await orderEvent(db, orderId, 'admin', me, 'items_returned', { money, bonusPoints, earnReversed });
      await audit(db, me, 'order.return', `order:${orderId}`, { money, bonusPoints, earnReversed, reason: input.reason });
      return c.json({ return: await returnByRequest(db, orderId, input.requestId), duplicate: false }, 201);
    }
  });

  // ---------- Figures (foundation for Phase 11) ----------
  app.get('/admin/commerce/stats', anyOn, async c => {
    staffOnly(c);
    const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/), from = day.safeParse(c.req.query('from')), to = day.safeParse(c.req.query('to')), db = c.env.DB;
    const range = [from.success ? from.data : '2000-01-01', to.success ? to.data : '2999-12-31'];
    // Days are Tashkent days (UTC+5, no DST). Sales count orders by creation day, without cancelled ones.
    const inRange = (col: string) => `${col}>=datetime(?,'-5 hours') AND ${col}<datetime(?,'+1 day','-5 hours')`;
    const sales = (await db.prepare(`SELECT COUNT(*) AS orders,COALESCE(SUM(g),0) AS gross,COALESCE(SUM(p.product_discount),0) AS productDiscount,COALESCE(SUM(p.cart_discount),0) AS cartDiscount,COALESCE(SUM(p.promo_discount),0) AS promoDiscount,COALESCE(SUM(p.bonus_points),0) AS bonusPoints,COALESCE(SUM(p.bonus_amount),0) AS bonusAmount,COALESCE(SUM(p.delivery_discount),0) AS deliveryDiscount,COALESCE(SUM(p.promo_code!=''),0) AS codeOrders
      FROM (SELECT o.id,(SELECT COALESCE(SUM(price*quantity),0) FROM order_items i WHERE i.order_id=o.id) AS g FROM orders o WHERE o.status!='cancelled' AND ${inRange('o.created_at')}) x LEFT JOIN order_pricing p ON p.order_id=x.id`).bind(...range).first<Record<string, number>>())!;
    // Given back: partial returns, plus the rest of orders refunded as a whole.
    const back = (await db.prepare(`SELECT COALESCE(SUM(money),0) AS money,COALESCE(SUM(discount),0) AS discount FROM (
      SELECT r.money,r.discount FROM order_returns r JOIN orders o ON o.id=r.order_id WHERE o.payment_status!='refunded' AND o.status!='cancelled' AND ${inRange('o.created_at')}
      UNION ALL SELECT o.total-o.delivery_fee,COALESCE(p.product_discount+p.cart_discount+p.promo_discount,0) FROM orders o LEFT JOIN order_pricing p ON p.order_id=o.id WHERE o.payment_status='refunded' AND o.status!='cancelled' AND ${inRange('o.created_at')})`).bind(...range, ...range).first<{ money: number; discount: number }>())!;
    const points = (await db.prepare(`SELECT kind,COALESCE(reverses,'') AS reverses,SUM(points) AS points,COUNT(*) AS n FROM loyalty_ledger WHERE ${inRange('created_at')} GROUP BY kind,reverses`).bind(...range).all<{ kind: string; reverses: string; points: number; n: number }>()).results;
    const promotions = (await db.prepare(`SELECT p.id,p.name,p.code,p.kind,SUM(CASE r.kind WHEN 'use' THEN 1 ELSE -1 END) AS orders,SUM(CASE r.kind WHEN 'use' THEN r.amount ELSE -r.amount END) AS discount,COUNT(DISTINCT r.phone_key) AS customers FROM promotion_redemptions r JOIN promotions p ON p.id=r.promotion_id WHERE ${inRange('r.created_at')} GROUP BY p.id ORDER BY discount DESC LIMIT 100`).bind(...range).all()).results;
    const discounts = sales.productDiscount + sales.cartDiscount + sales.promoDiscount, of = (kind: string, reverses = '') => points.find(p => p.kind === kind && p.reverses === reverses)?.points || 0;
    return c.json({
      from: range[0], to: range[1], orders: sales.orders, grossSales: sales.gross,
      discounts: { product: sales.productDiscount, cart: sales.cartDiscount, promo: sales.promoDiscount, total: discounts, delivery: sales.deliveryDiscount, returned: back.discount },
      promoCodeOrders: sales.codeOrders,
      bonus: { earned: of('EARN'), redeemed: -of('REDEEM'), redeemedAmount: sales.bonusAmount, returned: of('REVERSE', 'REDEEM'), takenBack: -of('REVERSE', 'EARN'), expired: -of('EXPIRE'), adjusted: of('ADJUST') },
      returns: back.money,
      // Goods only, without delivery. No cost prices exist in the shop, so no profit is calculated.
      netSales: sales.gross - discounts - sales.bonusAmount - back.money, promotions,
    });
  });
}

async function returnByRequest(db: D1Database, orderId: number, requestId: string) {
  const row = await db.prepare('SELECT id,order_id,money,discount,bonus_points AS bonusPoints,earn_reversed AS earnReversed,reason,created_at AS createdAt FROM order_returns WHERE request_id=?').bind(requestId).first<{ id: number; order_id: number; createdAt: string }>();
  if (!row) return null;
  if (row.order_id !== orderId) fail(409, 'REQUEST_ID_USED', 'Soʻrov raqami boshqa buyurtmada ishlatilgan');
  const { order_id: _order, ...view } = row;
  return { ...view, createdAt: isoUtc(row.createdAt) };
}
/** Price snapshot, returns and earned points for the staff order view. */
export async function adminPricingView(db: D1Database, orderId: number) {
  const [row, returns, points] = await Promise.all([
    db.prepare('SELECT detail,policy_version AS policyVersion,earn_points AS earnPoints FROM order_pricing WHERE order_id=?').bind(orderId).first<{ detail: string; policyVersion: number; earnPoints: number }>(),
    db.prepare('SELECT r.id,r.money,r.discount,r.bonus_points AS bonusPoints,r.earn_reversed AS earnReversed,r.reason,r.created_at AS createdAt,(SELECT json_group_array(json_object(\'orderItemId\',order_item_id,\'quantity\',quantity)) FROM order_return_items x WHERE x.return_id=r.id) AS items FROM order_returns r WHERE r.order_id=? ORDER BY r.id').bind(orderId).all<{ createdAt: string; items: string }>(),
    db.prepare('SELECT kind,reverses,points,created_at AS createdAt FROM loyalty_ledger WHERE order_id=? ORDER BY id').bind(orderId).all<{ createdAt: string }>(),
  ]);
  return { pricing: row ? { ...JSON.parse(row.detail), policyVersion: row.policyVersion } : null, returns: returns.results.map(r => ({ ...r, items: JSON.parse(r.items), createdAt: isoUtc(r.createdAt) })), points: points.results.map(p => ({ ...p, createdAt: isoUtc(p.createdAt) })) };
}
