// Fayz CRM (V2.0 Phase 09): customer list and card, owner-defined segments, staff notes, cases, marketing consent.
// Nothing is copied: people are `customers`, purchases `orders`, points the Phase 08 ledger, personal offers Phase 08
// promotions (the pricing engine stays the only place that changes a price).
//
//  • Flag `crm` is off and not ready: every route here answers 404 and no other route behaves differently.
//  • Rights: the owner may everything; a manager only what the owner granted (crm_access, no row = nothing); couriers and
//    customers never get here (confineCourier / requireAdmin). Docs: docs/v2/CRM_PERMISSIONS.md
//  • A guest order is never attached to a customer, and two customers are never merged.
//  • Marketing consent: only the customer can give it; a refusal blocks waiting candidates in the same transaction
//    (migration 0013). Order notifications (push.ts) do not look at it. Docs: docs/v2/CONSENT_POLICY.md
import { z } from 'zod';
import type { App, Bindings, Customer } from './lib';
import { audit, fail, idFrom, isProduction, limitOr429, ownerOnly, parse, settingsMap, staffOnly } from './lib';
import { matches, recentSince, segmentSql, segmentsOf, type CrmPolicy, type CustomerStats, type Segment } from '@fayz/shared/src/segments';
import { limitFrom, pageFrom } from './http';
import { isFeatureEnabled, requireFeature } from './features';
import { commerceState, isoUtc, loyaltyView, promotionState, type PromotionRow } from './commerce';

// ---------- Rights ----------
export const CAPS = ['view', 'contact', 'notes', 'cases', 'offers'] as const;
export type Cap = typeof CAPS[number];
export const CHANNELS = ['push', 'sms', 'telegram', 'email'] as const;
export type Channel = typeof CHANNELS[number];
type StaffContext = { env: Bindings; get: (k: 'admin') => { id: number; role: string } };

export async function crmCaps(c: StaffContext): Promise<Set<Cap>> {
  const me = c.get('admin');
  if (me.role === 'owner') return new Set(CAPS);
  if (me.role !== 'manager') return new Set();
  const row = await c.env.DB.prepare('SELECT caps FROM crm_access WHERE admin_id=?').bind(me.id).first<{ caps: string }>();
  return new Set(((row ? JSON.parse(row.caps) : []) as Cap[]).filter(x => CAPS.includes(x)));
}
/** The caller's rights; 403 unless every one of `need` is granted. */
export async function needCap(c: StaffContext, ...need: Cap[]) {
  const caps = await crmCaps(c);
  if (need.some(n => !caps.has(n))) fail(403, 'CRM_FORBIDDEN', 'Bu amal uchun doʻkon egasi sizga ruxsat bermagan');
  return caps;
}
/** Phase 08 screens that show customers: with the CRM on they follow the same rights; with it off nothing changes (null). */
export async function crmGate(c: StaffContext, ...anyOf: Cap[]): Promise<Set<Cap> | null> {
  if (!isFeatureEnabled(await settingsMap(c.env.DB), 'crm', c.env)) return null;
  const caps = await crmCaps(c);
  if (anyOf.length && !anyOf.some(n => caps.has(n))) fail(403, 'CRM_FORBIDDEN', 'Bu amal uchun doʻkon egasi sizga ruxsat bermagan');
  return caps;
}
export const maskPhone = (phone: string | null) => (phone ? `+998 •• ••• ${phone.slice(-4, -2)} ${phone.slice(-2)}` : null);
export const maskEmail = (email: string | null) => (email ? `${email[0]}•••${email.slice(email.indexOf('@'))}` : null);
/** Without the right to see contacts a number finds a customer only when typed in full: no guessing digit by digit. */
export function customerSearch(raw: string | undefined, contact: boolean): { sql: string; values: string[] } | null {
  const q = (raw || '').trim().slice(0, 60), digits = q.replace(/\D/g, ''); if (q.length < 2) return null;
  const byPhone = contact ? digits.length >= 3 : digits.length === 12 || digits.length === 9;
  return {
    sql: `(c.name LIKE ? ESCAPE '\\'${byPhone ? ` OR c.phone ${contact ? 'LIKE ?' : '=?'}` : ''})`,
    values: [`%${q.replace(/[\\%_]/g, ch => '\\' + ch)}%`, ...(byPhone ? [contact ? `%${digits}%` : `+998${digits.slice(-9)}`] : [])],
  };
}

// ---------- Owner's policy ----------
const days = z.number().int().min(1).max(3650), bands = z.array(z.object({ name: z.string().trim().min(1).max(40), min: z.number().int().min(1).max(10_000_000_000) }).strict()).max(6)
  .refine(l => new Set(l.map(b => b.min)).size === l.length, 'Chegaralar takrorlanmasin');
export const crmPolicySchema = z.object({
  newDays: days.nullable(), repeatOrders: z.number().int().min(2).max(1000).nullable(), frequent: z.object({ orders: z.number().int().min(2).max(1000), days }).strict().nullable(),
  dormantDays: days.nullable(), orderBands: bands, spendBands: bands,
}).strict();
type Approved = { source: 'test' | 'owner' };
/** Production works only with values and texts the owner approved. */
export const approvedFor = (env: Bindings, row: Approved | null) => !!row && (row.source === 'owner' || !isProduction(env));
async function latestCrmPolicy(db: D1Database) {
  const r = await db.prepare('SELECT version,config,source,created_at FROM crm_policy ORDER BY version DESC LIMIT 1').first<{ version: number; config: string; source: 'test' | 'owner'; created_at: string }>();
  return r ? { version: r.version, config: JSON.parse(r.config) as CrmPolicy, source: r.source, createdAt: isoUtc(r.created_at) } : null;
}
type ConsentText = { version: number; uz: string; ru: string; channels: Channel[]; renew: boolean; source: 'test' | 'owner'; createdAt: string | null };
async function latestText(db: D1Database): Promise<ConsentText | null> {
  const r = await db.prepare('SELECT version,text_uz,text_ru,channels,renew,source,created_at FROM consent_texts ORDER BY version DESC LIMIT 1').first<{ version: number; text_uz: string; text_ru: string; channels: string; renew: number; source: 'test' | 'owner'; created_at: string }>();
  return r ? { version: r.version, uz: r.text_uz, ru: r.text_ru, channels: JSON.parse(r.channels), renew: r.renew === 1, source: r.source, createdAt: isoUtc(r.created_at) } : null;
}
/** Everything the owner's numbers define right now. Loyalty levels are added while that module is on. */
async function crmState(env: Bindings) {
  const s = await settingsMap(env.DB), policy = await latestCrmPolicy(env.DB), commerce = await commerceState(env, s), usable = approvedFor(env, policy), now = Date.now();
  const config = usable ? policy!.config : null;
  return { policy, usable, commerce, segments: segmentsOf(config, commerce?.loyalty ? commerce.policy.config.loyalty.tiers : [], now), since: recentSince(config, now) };
}

// ---------- Purchases ----------
/** A completed purchase: delivered, paid, and at least one unit kept. Cancelled, unpaid and refunded orders never count. */
// `+`: read along the customer's own orders; the status indexes would read every finished order of the shop.
const PURCHASE = `+o.status='delivered' AND +o.payment_status='paid' AND (NOT EXISTS(SELECT 1 FROM order_returns r WHERE r.order_id=o.id)
  OR (SELECT SUM(x.quantity) FROM order_return_items x JOIN order_returns r ON r.id=x.return_id WHERE r.order_id=o.id)<(SELECT SUM(i.quantity) FROM order_items i WHERE i.order_id=o.id))`;
const RETURNED = '(SELECT COALESCE(SUM(money),0) FROM order_returns r WHERE r.order_id=o.id)';
/** Same base as the Phase 08 level (`goodsSpent`): money paid for goods, without delivery, minus what was given back. */
const statsSql = (where: string) => `SELECT o.customer_id AS id,COUNT(*) AS purchases,SUM(o.total-o.delivery_fee-${RETURNED}) AS spent,MAX(o.created_at) AS last_at,SUM(o.created_at>=?) AS recent
  FROM orders o WHERE ${where} AND ${PURCHASE} GROUP BY o.customer_id`;
const LIVE = "(c.name!='' OR c.phone IS NOT NULL OR c.email IS NOT NULL OR c.telegram_id IS NOT NULL)"; // a deleted account has none of these
const marks = (n: number) => Array(n).fill('?').join(',');
type ListRow = { id: number; name: string; phone: string | null; phone_verified_at: string | null; created_at: string; purchases: number | null; spent: number | null; last_at: string | null; recent: number | null };
const statsOf = (r: ListRow): CustomerStats => ({ registeredAt: r.created_at, purchases: r.purchases || 0, spent: r.spent || 0, lastPurchaseAt: r.last_at, recent: r.recent || 0 });
const labels = (segments: Segment[], s: CustomerStats) => segments.filter(x => matches(s, x.rule)).map(x => ({ key: x.key, name: x.name }));

/** Consent in force of `m` = latest row of the channel, given for a text that is still valid. */
const CONSENT_FLOOR = 'COALESCE((SELECT MAX(version) FROM consent_texts WHERE renew=1),0)';
const consentLive = (customer: string, channel: string) => `COALESCE((SELECT m.granted=1 AND m.text_version>=${CONSENT_FLOOR} FROM marketing_consents m WHERE m.customer_id=${customer} AND m.channel=${channel} ORDER BY m.id DESC LIMIT 1),0)=1`;
type ConsentRow = { channel: Channel; granted: number; live: number; textVersion: number | null; source: string; createdAt: string; grantedAt: string | null };
/** Latest state of every channel the customer ever decided about. */
async function consentsOf(db: D1Database, customerId: number) {
  const rows = (await db.prepare(`SELECT m.channel,m.granted,m.granted=1 AND m.text_version>=${CONSENT_FLOOR} AS live,m.text_version AS textVersion,m.source,m.created_at AS createdAt,
    (SELECT MAX(g.created_at) FROM marketing_consents g WHERE g.customer_id=m.customer_id AND g.channel=m.channel AND g.granted=1) AS grantedAt
    FROM marketing_consents m WHERE m.customer_id=? AND m.id=(SELECT MAX(x.id) FROM marketing_consents x WHERE x.customer_id=m.customer_id AND x.channel=m.channel)`).bind(customerId).all<ConsentRow>()).results;
  return rows.map(r => ({ channel: r.channel, granted: !!r.live, outdated: !!r.granted && !r.live, grantedAt: isoUtc(r.grantedAt), revokedAt: r.granted ? null : isoUtc(r.createdAt), textVersion: r.textVersion, source: r.source }));
}

// ---------- Text typed by staff ----------
/** Card numbers, PINFL and passport numbers have no place in a note. */
export const plainText = (min: number, max: number) => z.string().trim().min(min).max(max)
  .refine(v => !/(?:\d[ -]?){13,19}/.test(v) && !/\b[A-Z]{2}\s?\d{7}\b/i.test(v), 'Karta, pasport yoki JSHSHIR raqamini yozmang');
const caseInput = z.object({ customerId: z.number().int().positive().optional(), orderId: z.number().int().positive().optional(), kind: z.enum(['question', 'complaint', 'return', 'other']), subject: plainText(3, 120), body: plainText(0, 1000).default(''), assignedTo: z.number().int().positive().nullable().default(null) }).strict()
  .refine(v => v.customerId || v.orderId, 'Mijoz yoki buyurtmani koʻrsating');
const casePatch = z.object({ version: z.number().int(), status: z.enum(['open', 'in_progress', 'closed']).optional(), assignedTo: z.number().int().positive().nullable().optional(), comment: plainText(0, 1000).default('') }).strict();
const CASE_COLUMNS = `k.id,k.customer_id AS customerId,k.order_id AS orderId,k.kind,k.subject,k.status,k.assigned_to AS assignedTo,k.version,k.created_at AS createdAt,k.updated_at AS updatedAt,k.closed_at AS closedAt,
  k.origin,(SELECT COUNT(*) FROM case_messages m WHERE m.case_id=k.id AND m.author='customer' AND m.id>k.staff_read_id) AS unread,
  o.order_number AS orderNumber,COALESCE(c.name,o.customer_name,'') AS customerName,COALESCE(NULLIF(a.name,''),a.email) AS assignee`;
const CASE_FROM = 'FROM crm_cases k LEFT JOIN customers c ON c.id=k.customer_id LEFT JOIN orders o ON o.id=k.order_id LEFT JOIN admins a ON a.id=k.assigned_to';
type CaseRow = { id: number; customerId: number | null; status: string; version: number; createdAt: string; updatedAt: string; closedAt: string | null; assignedTo: number | null };
const caseView = <T extends CaseRow>(r: T) => ({ ...r, createdAt: isoUtc(r.createdAt), updatedAt: isoUtc(r.updatedAt), closedAt: isoUtc(r.closedAt) });

export function registerCrm(app: App) {
  const on = requireFeature('crm');
  app.use('/admin/crm/*', on, async (c, next) => { staffOnly(c); await next(); });
  const liveCustomer = async (db: D1Database, id: number) => {
    const row = await db.prepare(`SELECT c.id,c.name,c.phone,c.phone_verified_at,c.email,c.email_verified_at,c.telegram_id,c.telegram_username,c.created_at FROM customers c WHERE c.id=? AND ${LIVE}`).bind(id).first<{ id: number; name: string; phone: string | null; phone_verified_at: string | null; email: string | null; email_verified_at: string | null; telegram_id: string | null; telegram_username: string; created_at: string }>();
    if (!row) fail(404, 'NOT_FOUND', 'Mijoz topilmadi');
    return row!;
  };

  /** What this member of staff may open (the app hides the rest; every route checks again). */
  app.get('/admin/crm/me', async c => c.json({ caps: [...await crmCaps(c)] }));

  // ---------- Customers ----------
  app.get('/admin/crm/customers', async c => {
    const caps = await needCap(c, 'view'), db = c.env.DB, state = await crmState(c.env), contact = caps.has('contact');
    const page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit')), sort = c.req.query('sort') || 'newest', key = c.req.query('segment') || '';
    const order: Record<string, string> = { newest: 'c.id DESC', oldest: 'c.id', spent: 'spent DESC,c.id DESC', orders: 'purchases DESC,c.id DESC', last: 'last_at DESC,c.id DESC' };
    if (!Object.hasOwn(order, sort)) fail(400, 'INVALID_SORT', 'Saralash notoʻgʻri');
    const segment = key ? state.segments.find(s => s.key === key) : undefined;
    if (key && !segment) fail(404, 'SEGMENT_NOT_FOUND', 'Bu segment mezoni belgilanmagan');
    const q = customerSearch(c.req.query('q'), contact), rule = segment ? segmentSql(segment.rule) : null;
    // Purchases of everybody are added up only when the filter or the order needs them; otherwise only for this page.
    const all = !!rule || ['spent', 'orders', 'last'].includes(sort);
    const from = all ? `FROM customers c LEFT JOIN (${statsSql('o.customer_id IS NOT NULL')}) s ON s.id=c.id` : 'FROM customers c';
    const where = `WHERE ${LIVE}${q ? ` AND ${q.sql}` : ''}`, columns = all ? 'COALESCE(s.purchases,0) AS purchases,COALESCE(s.spent,0) AS spent,COALESCE(s.recent,0) AS recent,s.last_at AS last_at' : '0 AS purchases';
    const inner = `SELECT c.id,c.name,c.phone,c.phone_verified_at,c.created_at,c.created_at AS registered_at,${columns} ${from} ${where}`;
    const source = rule ? `SELECT * FROM (${inner}) WHERE ${rule.sql}` : inner, binds = [...(all ? [state.since] : []), ...(q?.values || []), ...(rule?.values || [])];
    // One pass gives the page and the total: a filtered list reads every purchase, so it must not be read twice.
    const rows = (await db.prepare(`SELECT c.*,COUNT(*) OVER() AS total FROM (${source}) c ORDER BY ${order[sort]} LIMIT ? OFFSET ?`).bind(...binds, limit, (page - 1) * limit).all<ListRow & { total: number }>()).results;
    const ids = rows.map(r => r.id);
    if (!all && ids.length) {
      const stats = new Map((await db.prepare(statsSql(`o.customer_id IN (${marks(ids.length)})`)).bind(state.since, ...ids).all<ListRow>()).results.map(r => [r.id, r]));
      rows.forEach(r => Object.assign(r, { purchases: 0, spent: 0, recent: 0, last_at: null }, stats.get(r.id), { id: r.id }));
    }
    const more = new Map(ids.length ? (await db.prepare(`SELECT c.id,(SELECT COALESCE(SUM(points),0) FROM loyalty_ledger l WHERE l.customer_id=c.id) AS balance,(SELECT COUNT(*) FROM crm_cases k WHERE k.customer_id=c.id AND k.status!='closed') AS cases,
      (SELECT GROUP_CONCAT(m.channel) FROM marketing_consents m WHERE m.customer_id=c.id AND m.granted=1 AND m.text_version>=${CONSENT_FLOOR} AND m.id=(SELECT MAX(x.id) FROM marketing_consents x WHERE x.customer_id=c.id AND x.channel=m.channel)) AS consent
      FROM customers c WHERE c.id IN (${marks(ids.length)})`).bind(...ids).all<{ id: number; balance: number; cases: number; consent: string | null }>()).results.map(r => [r.id, r]) : []);
    return c.json({
      customers: rows.map(r => { const s = statsOf(r), m = more.get(r.id)!; return { id: r.id, name: r.name, phone: contact ? r.phone : maskPhone(r.phone), phoneVerified: !!r.phone_verified_at, registeredAt: isoUtc(r.created_at), purchases: s.purchases, spent: s.spent, lastPurchaseAt: isoUtc(s.lastPurchaseAt), segments: labels(state.segments, s), marketing: m.consent ? m.consent.split(',').sort() : [], openCases: m.cases, ...(state.commerce?.loyalty ? { balance: m.balance } : {}) }; }),
      page, limit, total: rows[0]?.total || 0, segments: state.segments.map(s => ({ key: s.key, name: s.name })), policyReady: state.usable,
    });
  });
  app.get('/admin/crm/customers/:id', async c => {
    const caps = await needCap(c, 'view'), db = c.env.DB, me = await liveCustomer(db, idFrom(c.req.param('id'))), state = await crmState(c.env), contact = caps.has('contact');
    const [stats, counts, consents, reviews, offers] = await Promise.all([
      db.prepare(statsSql('o.customer_id=?')).bind(state.since, me.id).first<ListRow>(),
      db.prepare(`SELECT COUNT(*) AS placed,COALESCE(SUM(o.status='cancelled'),0) AS cancelled,COALESCE(SUM(o.payment_status='refunded'),0) AS refunded,COALESCE(SUM(${RETURNED}),0) AS returned,
        COALESCE(SUM(o.status='delivered' AND o.payment_status IN ('pending','verifying','failed')),0) AS unpaid,COALESCE(SUM(EXISTS(SELECT 1 FROM deliveries d WHERE d.order_id=o.id AND d.status='disputed')),0) AS disputes FROM orders o WHERE o.customer_id=?`).bind(me.id).first<Record<string, number>>(),
      consentsOf(db, me.id),
      db.prepare("SELECT r.id,r.rating,r.body,r.status,r.created_at AS createdAt,p.name AS product FROM product_reviews r JOIN products p ON p.id=r.product_id WHERE r.customer_id=? ORDER BY r.id DESC LIMIT 5").bind(me.id).all<{ createdAt: string }>().then(r => r.results),
      state.commerce?.promotions ? db.prepare("SELECT p.* FROM promotions p WHERE p.audience='customers' AND p.cancelled_at IS NULL AND EXISTS(SELECT 1 FROM json_each(p.rules,'$.customers') j WHERE j.value=?) ORDER BY p.id DESC LIMIT 10").bind(me.id).all<PromotionRow>().then(r => r.results) : [],
    ]);
    // Guest orders with the same, verified number. Shown as a fact to check by hand: they belong to nobody's statistics.
    const guests = contact && me.phone && me.phone_verified_at ? (await db.prepare('SELECT COUNT(*) AS n FROM orders WHERE phone=? AND customer_id IS NULL').bind(me.phone).first<{ n: number }>())!.n : 0;
    const s = statsOf({ ...me, ...stats, id: me.id, created_at: me.created_at } as ListRow);
    const loyalty = state.commerce?.loyalty ? await loyaltyView(db, state.commerce.policy.config, me.id) : null;
    return c.json({
      customer: { id: me.id, name: me.name, phone: contact ? me.phone : maskPhone(me.phone), phoneVerified: !!me.phone_verified_at, email: contact ? me.email : maskEmail(me.email), emailVerified: !!me.email_verified_at, telegram: me.telegram_id ? (contact && me.telegram_username ? '@' + me.telegram_username : 'ulangan') : null, registeredAt: isoUtc(me.created_at) },
      stats: { purchases: s.purchases, spent: s.spent, lastPurchaseAt: isoUtc(s.lastPurchaseAt), ...counts }, segments: labels(state.segments, s), policyReady: state.usable,
      loyalty: loyalty && { balance: loyalty.balance, tier: loyalty.tier, nextTier: loyalty.nextTier, expiring: loyalty.expiring },
      consents, reviews: reviews.map(r => ({ ...r, createdAt: isoUtc(r.createdAt) })), guestOrders: guests,
      offers: offers.map(p => ({ id: p.id, name: p.name, code: p.code, kind: p.kind, state: promotionState(p), endsAt: isoUtc(p.ends_at) })), caps: [...caps],
    });
  });
  /** Purchase history of one account. No address, location or order note: those belong to the order itself. */
  app.get('/admin/crm/customers/:id/orders', async c => {
    await needCap(c, 'view');
    const db = c.env.DB, me = await liveCustomer(db, idFrom(c.req.param('id'))), page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit'));
    const [rows, total] = await Promise.all([
      db.prepare(`SELECT o.id,o.order_number AS orderNumber,o.status,o.payment_status AS paymentStatus,o.total,o.delivery_fee AS deliveryFee,o.created_at AS createdAt,${RETURNED} AS returned,
        COALESCE(p.promo_code,'') AS promoCode,COALESCE(p.product_discount+p.cart_discount+p.promo_discount,0) AS discount,COALESCE(p.bonus_points,0) AS bonusPoints,COALESCE(p.bonus_amount,0) AS bonusAmount,(${PURCHASE}) AS counted
        FROM orders o LEFT JOIN order_pricing p ON p.order_id=o.id WHERE o.customer_id=? ORDER BY o.id DESC LIMIT ? OFFSET ?`).bind(me.id, limit, (page - 1) * limit).all<{ total: number; deliveryFee: number; returned: number; counted: number; createdAt: string }>().then(r => r.results),
      db.prepare('SELECT COUNT(*) AS n FROM orders WHERE customer_id=?').bind(me.id).first<{ n: number }>(),
    ]);
    return c.json({ orders: rows.map(r => ({ ...r, createdAt: isoUtc(r.createdAt), counted: !!r.counted, net: r.counted ? r.total - r.deliveryFee - r.returned : 0 })), page, limit, total: total?.n || 0 });
  });
  /** Ids of a segment, for a personal promotion (which keeps this fixed list: later changes of the segment do not touch it). */
  app.get('/admin/crm/segments/:key/members', async c => {
    await needCap(c, 'view', 'offers');
    const state = await crmState(c.env), segment = state.segments.find(s => s.key === c.req.param('key')); if (!segment) fail(404, 'SEGMENT_NOT_FOUND', 'Bu segment mezoni belgilanmagan');
    const rule = segmentSql(segment!.rule), rows = (await c.env.DB.prepare(`SELECT id,name FROM (SELECT c.id,c.name,c.created_at AS registered_at,COALESCE(s.purchases,0) AS purchases,COALESCE(s.spent,0) AS spent,COALESCE(s.recent,0) AS recent,s.last_at AS last_at
      FROM customers c LEFT JOIN (${statsSql('o.customer_id IS NOT NULL')}) s ON s.id=c.id WHERE ${LIVE}) WHERE ${rule.sql} ORDER BY id LIMIT 501`).bind(state.since, ...rule.values).all<{ id: number; name: string }>()).results;
    if (rows.length > 500) fail(409, 'SEGMENT_TOO_LARGE', 'Segmentda 500 dan koʻp mijoz bor — mezonni toraytiring yoki umumiy aksiya yarating');
    return c.json({ segment: { key: segment!.key, name: segment!.name }, customers: rows });
  });

  // ---------- Notes ----------
  app.get('/admin/crm/customers/:id/notes', async c => {
    await needCap(c, 'notes');
    const me = await liveCustomer(c.env.DB, idFrom(c.req.param('id'))), actor = c.get('admin');
    const rows = (await c.env.DB.prepare("SELECT n.id,n.body,n.admin_id AS adminId,n.created_at AS createdAt,COALESCE(NULLIF(a.name,''),a.email) AS author FROM crm_notes n JOIN admins a ON a.id=n.admin_id WHERE n.customer_id=? AND n.erased_at IS NULL ORDER BY n.id DESC LIMIT 100").bind(me.id).all<{ adminId: number; createdAt: string }>()).results;
    return c.json({ notes: rows.map(({ adminId, ...n }) => ({ ...n, createdAt: isoUtc(n.createdAt), canErase: actor.role === 'owner' || adminId === actor.id })) });
  });
  app.post('/admin/crm/customers/:id/notes', async c => {
    await needCap(c, 'notes');
    const { body } = await parse(c, z.object({ body: plainText(2, 500) }).strict()), me = await liveCustomer(c.env.DB, idFrom(c.req.param('id'))), actor = c.get('admin').id;
    const row = await c.env.DB.prepare('INSERT INTO crm_notes(customer_id,body,admin_id) VALUES(?,?,?) RETURNING id').bind(me.id, body, actor).first<{ id: number }>();
    await audit(c.env.DB, actor, 'crm.note', `customer:${me.id}`, { note: row!.id }); // never the text itself
    return c.json({ id: row!.id }, 201);
  });
  app.delete('/admin/crm/notes/:id', async c => {
    await needCap(c, 'notes');
    const id = idFrom(c.req.param('id')), actor = c.get('admin');
    const row = await c.env.DB.prepare('SELECT admin_id,customer_id FROM crm_notes WHERE id=? AND erased_at IS NULL').bind(id).first<{ admin_id: number; customer_id: number }>();
    if (!row) fail(404, 'NOT_FOUND', 'Eslatma topilmadi');
    if (actor.role !== 'owner' && row!.admin_id !== actor.id) fail(403, 'FORBIDDEN', 'Faqat oʻz eslatmangizni oʻchira olasiz');
    await c.env.DB.prepare("UPDATE crm_notes SET body='',erased_at=CURRENT_TIMESTAMP,erased_by=? WHERE id=?").bind(actor.id, id).run();
    await audit(c.env.DB, actor.id, 'crm.note_erase', `customer:${row!.customer_id}`, { note: id });
    return c.json({ ok: true });
  });

  // ---------- Cases ----------
  const oneCase = async (db: D1Database, id: number) => {
    const row = await db.prepare(`SELECT ${CASE_COLUMNS} ${CASE_FROM} WHERE k.id=?`).bind(id).first<CaseRow>(); if (!row) fail(404, 'NOT_FOUND', 'Murojaat topilmadi');
    const events = (await db.prepare("SELECT e.id,e.body,e.status,e.assigned_to AS assignedTo,e.created_at AS createdAt,COALESCE(NULLIF(a.name,''),a.email) AS author,COALESCE(NULLIF(t.name,''),t.email) AS assignee FROM crm_case_events e JOIN admins a ON a.id=e.admin_id LEFT JOIN admins t ON t.id=e.assigned_to WHERE e.case_id=? ORDER BY e.id").bind(id).all<{ createdAt: string }>()).results;
    return { case: caseView(row!), events: events.map(e => ({ ...e, createdAt: isoUtc(e.createdAt) })) };
  };
  /** Staff who can really open cases: owners, and managers with that right. */
  const caseStaff = async (db: D1Database) => (await db.prepare("SELECT a.id,COALESCE(NULLIF(a.name,''),a.email) AS name FROM admins a WHERE a.active=1 AND (a.role='owner' OR (a.role='manager' AND EXISTS(SELECT 1 FROM crm_access x,json_each(x.caps) j WHERE x.admin_id=a.id AND j.value='cases'))) ORDER BY a.id").all<{ id: number; name: string }>()).results;
  const checkAssignee = async (db: D1Database, id: number | null | undefined) => { if (id && !(await caseStaff(db)).some(s => s.id === id)) fail(400, 'ASSIGNEE_INVALID', 'Bu xodimga murojaat biriktirib boʻlmaydi'); };
  app.get('/admin/crm/cases', async c => {
    await needCap(c, 'cases');
    const page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit')), status = c.req.query('status') || '', customer = c.req.query('customer'), where: string[] = [], binds: (string | number)[] = [];
    if (status && !['open', 'in_progress', 'closed', 'active'].includes(status)) fail(400, 'INVALID_STATUS', 'Holat notoʻgʻri');
    if (status === 'active') where.push("k.status!='closed'"); else if (status) { where.push('k.status=?'); binds.push(status); }
    if (customer) { where.push('k.customer_id=?'); binds.push(idFrom(customer)); }
    if (c.req.query('mine') === '1') { where.push('k.assigned_to=?'); binds.push(c.get('admin').id); }
    const sql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = (await c.env.DB.prepare(`SELECT ${CASE_COLUMNS} ${CASE_FROM} ${sql} ORDER BY k.id DESC LIMIT ? OFFSET ?`).bind(...binds, limit, (page - 1) * limit).all<CaseRow>()).results;
    const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM crm_cases k ${sql}`).bind(...binds).first<{ n: number }>();
    return c.json({ cases: rows.map(caseView), page, limit, total: total?.n || 0, staff: await caseStaff(c.env.DB) });
  });
  app.get('/admin/crm/cases/:id', async c => { await needCap(c, 'cases'); return c.json({ ...(await oneCase(c.env.DB, idFrom(c.req.param('id')))), staff: await caseStaff(c.env.DB) }); });
  app.post('/admin/crm/cases', async c => {
    await needCap(c, 'cases');
    const input = await parse(c, caseInput), db = c.env.DB, actor = c.get('admin').id; let customerId = input.customerId ?? null;
    if (input.orderId) {
      const order = await db.prepare('SELECT customer_id FROM orders WHERE id=?').bind(input.orderId).first<{ customer_id: number | null }>(); if (!order) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi');
      if (customerId && order!.customer_id !== customerId) fail(400, 'ORDER_NOT_OF_CUSTOMER', 'Bu buyurtma tanlangan mijozniki emas');
      customerId = order!.customer_id;
    }
    if (customerId) await liveCustomer(db, customerId);
    await checkAssignee(db, input.assignedTo);
    const [row] = await db.batch([
      db.prepare('INSERT INTO crm_cases(customer_id,order_id,kind,subject,assigned_to,created_by) VALUES(?,?,?,?,?,?) RETURNING id').bind(customerId, input.orderId ?? null, input.kind, input.subject, input.assignedTo, actor),
      db.prepare("INSERT INTO crm_case_events(case_id,body,status,assigned_to,admin_id) VALUES(last_insert_rowid(),?,'open',?,?)").bind(input.body, input.assignedTo, actor),
    ]);
    const id = (row.results as { id: number }[])[0].id;
    await audit(db, actor, 'crm.case_open', `case:${id}`, { kind: input.kind, customerId, orderId: input.orderId ?? null });
    return c.json(await oneCase(db, id), 201);
  });
  app.patch('/admin/crm/cases/:id', async c => {
    await needCap(c, 'cases');
    const input = await parse(c, casePatch), db = c.env.DB, actor = c.get('admin').id, { case: now } = await oneCase(db, idFrom(c.req.param('id')));
    const status = input.status ?? now.status, assigned = input.assignedTo === undefined ? now.assignedTo : input.assignedTo, moved = status !== now.status, given = assigned !== now.assignedTo;
    if (!moved && !given && !input.comment) fail(400, 'NOTHING_TO_SAVE', 'Oʻzgarish yoʻq');
    if (moved && status === 'closed' && input.comment.length < 3) fail(400, 'RESULT_REQUIRED', 'Yopish uchun natijani yozing');
    if (given) await checkAssignee(db, assigned);
    const [done] = await db.batch([
      db.prepare(`UPDATE crm_cases SET status=?,assigned_to=?,version=version+1,updated_at=CURRENT_TIMESTAMP,closed_at=CASE WHEN ?='closed' THEN COALESCE(closed_at,CURRENT_TIMESTAMP) END WHERE id=? AND version=?`).bind(status, assigned, status, now.id, input.version),
      db.prepare('INSERT INTO crm_case_events(case_id,body,status,assigned_to,admin_id) SELECT ?,?,?,?,? WHERE changes()>0').bind(now.id, input.comment, moved ? status : null, given ? assigned : null, actor),
    ]);
    if (!done.meta.changes) fail(409, 'STALE', 'Murojaat boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring');
    if (moved || given) await audit(db, actor, 'crm.case_update', `case:${now.id}`, { status, assignedTo: assigned });
    return c.json(await oneCase(db, now.id));
  });

  // ---------- Consent: staff side ----------
  /** A customer who asks staff to stop: staff can only refuse on their behalf, never agree. */
  app.post('/admin/crm/customers/:id/consent/revoke', async c => {
    await needCap(c, 'view');
    const { channel } = await parse(c, z.object({ channel: z.enum(CHANNELS) }).strict()), db = c.env.DB, me = await liveCustomer(db, idFrom(c.req.param('id'))), actor = c.get('admin').id;
    const done = await revoke(db, me.id, channel, 'staff', actor);
    if (done) await audit(db, actor, 'crm.consent_revoke', `customer:${me.id}`, { channel });
    return c.json({ consents: await consentsOf(db, me.id) });
  });

  // ---------- Owner's settings ----------
  app.get('/admin/crm/settings', async c => {
    ownerOnly(c);
    const db = c.env.DB, [policy, text, staff] = await Promise.all([latestCrmPolicy(db), latestText(db), db.prepare("SELECT a.id,a.email,a.name,COALESCE(x.caps,'[]') AS caps FROM admins a LEFT JOIN crm_access x ON x.admin_id=a.id WHERE a.role='manager' AND a.active=1 ORDER BY a.id").all<{ caps: string }>()]);
    return c.json({ policy, policyUsable: approvedFor(c.env, policy), text, textUsable: approvedFor(c.env, text), staff: staff.results.map(s => ({ ...s, caps: JSON.parse(s.caps) })), caps: CAPS, channels: CHANNELS });
  });
  app.put('/admin/crm/policy', async c => {
    ownerOnly(c);
    const { config, approved, baseVersion } = await parse(c, z.object({ config: crmPolicySchema, approved: z.boolean(), baseVersion: z.number().int().min(0) }).strict()), me = c.get('admin').id;
    const row = await c.env.DB.prepare('INSERT INTO crm_policy(config,source,created_by) SELECT ?,?,? WHERE COALESCE((SELECT MAX(version) FROM crm_policy),0)=? RETURNING version').bind(JSON.stringify(config), approved ? 'owner' : 'test', me, baseVersion).first<{ version: number }>();
    if (!row) fail(409, 'STALE', 'Mezonlar boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring');
    await audit(c.env.DB, me, 'crm.policy', `crm-policy:${row!.version}`, { approved, config });
    return c.json({ policy: await latestCrmPolicy(c.env.DB) });
  });
  app.put('/admin/crm/consent-text', async c => {
    ownerOnly(c);
    const text = z.string().trim().min(20).max(1500);
    const input = await parse(c, z.object({ uz: text, ru: text, channels: z.array(z.enum(CHANNELS)).min(1).refine(l => new Set(l).size === l.length), renew: z.boolean(), approved: z.boolean(), baseVersion: z.number().int().min(0) }).strict()), me = c.get('admin').id;
    const row = await c.env.DB.prepare('INSERT INTO consent_texts(text_uz,text_ru,channels,renew,source,created_by) SELECT ?,?,?,?,?,? WHERE COALESCE((SELECT MAX(version) FROM consent_texts),0)=? RETURNING version').bind(input.uz, input.ru, JSON.stringify(input.channels), Number(input.renew), input.approved ? 'owner' : 'test', me, input.baseVersion).first<{ version: number }>();
    if (!row) fail(409, 'STALE', 'Matn boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring');
    await audit(c.env.DB, me, 'crm.consent_text', `consent-text:${row!.version}`, { approved: input.approved, channels: input.channels, renew: input.renew });
    return c.json({ text: await latestText(c.env.DB) });
  });
  app.put('/admin/crm/access/:id', async c => {
    ownerOnly(c);
    const id = idFrom(c.req.param('id')), me = c.get('admin').id, { caps } = await parse(c, z.object({ caps: z.array(z.enum(CAPS)).refine(l => new Set(l).size === l.length) }).strict());
    if (!await c.env.DB.prepare("SELECT 1 FROM admins WHERE id=? AND role='manager'").bind(id).first()) fail(404, 'NOT_FOUND', 'Menejer topilmadi');
    // Contacts, notes and offers mean nothing without the customer list itself.
    if (caps.some(x => x !== 'view' && x !== 'cases') && !caps.includes('view')) fail(400, 'VIEW_REQUIRED', 'Avval «Mijozlarni koʻrish» ruxsatini bering');
    await c.env.DB.prepare('INSERT INTO crm_access(admin_id,caps,updated_by) VALUES(?,?,?) ON CONFLICT(admin_id) DO UPDATE SET caps=excluded.caps,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP').bind(id, JSON.stringify(caps), me).run();
    await audit(c.env.DB, me, 'crm.access', `admin:${id}`, { caps });
    return c.json({ caps });
  });

  // ---------- Campaign candidates (owner only; nothing is sent — no sender exists) ----------
  const campaign = z.string().trim().regex(/^[a-z0-9-]{3,40}$/, 'Kampaniya nomi: lotin harflari, raqam va «-»');
  const usableText = async (env: Bindings) => { const text = await latestText(env.DB); if (!approvedFor(env, text)) fail(409, 'CONSENT_TEXT_REQUIRED', 'Rozilik matni tasdiqlanmagan'); return text!; };
  const CONTACT: Record<Channel, string> = { push: "EXISTS(SELECT 1 FROM push_tokens t WHERE t.audience='customer' AND t.principal_id=c.id)", sms: 'c.phone IS NOT NULL AND c.phone_verified_at IS NOT NULL', telegram: 'c.telegram_id IS NOT NULL', email: 'c.email IS NOT NULL AND c.email_verified_at IS NOT NULL' };
  app.post('/admin/crm/marketing/candidates', async c => {
    ownerOnly(c);
    const input = await parse(c, z.object({ campaign, channel: z.enum(CHANNELS), customerIds: z.array(z.number().int().positive()).min(1).max(500) }).strict()), text = await usableText(c.env), me = c.get('admin').id, ids = [...new Set(input.customerIds)];
    if (!text.channels.includes(input.channel)) fail(409, 'CHANNEL_NOT_ALLOWED', 'Bu kanal rozilik matnida yoʻq');
    let queued = 0;
    for (let i = 0; i < ids.length; i += 80) { const part = ids.slice(i, i + 80); queued += (await c.env.DB.prepare(`INSERT INTO marketing_queue(campaign,customer_id,channel,created_by) SELECT ?,c.id,?,? FROM customers c WHERE c.id IN (${marks(part.length)}) AND ${CONTACT[input.channel]} AND ${consentLive('c.id', '?')} ON CONFLICT DO NOTHING`).bind(input.campaign, input.channel, me, ...part, input.channel).run()).meta.changes; }
    await audit(c.env.DB, me, 'crm.campaign_queue', `campaign:${input.campaign}`, { channel: input.channel, asked: ids.length, queued });
    return c.json({ queued, skipped: ids.length - queued });
  });
  /** The last check before anything could leave: consent and contact are read again, whatever was true when it was queued. */
  app.post('/admin/crm/marketing/release', async c => {
    ownerOnly(c);
    const input = await parse(c, z.object({ campaign }).strict()), me = c.get('admin').id; await usableText(c.env);
    const ready = `(CASE marketing_queue.channel ${CHANNELS.map(ch => `WHEN '${ch}' THEN EXISTS(SELECT 1 FROM customers c WHERE c.id=marketing_queue.customer_id AND ${CONTACT[ch]})`).join(' ')} END) AND ${consentLive('marketing_queue.customer_id', 'marketing_queue.channel')}`;
    const [blocked, cleared] = await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE marketing_queue SET status='blocked',decided_at=CURRENT_TIMESTAMP WHERE campaign=? AND status='queued' AND NOT (${ready})`).bind(input.campaign),
      c.env.DB.prepare("UPDATE marketing_queue SET status='cleared',decided_at=CURRENT_TIMESTAMP WHERE campaign=? AND status='queued'").bind(input.campaign),
    ]);
    await audit(c.env.DB, me, 'crm.campaign_release', `campaign:${input.campaign}`, { cleared: cleared.meta.changes, blocked: blocked.meta.changes });
    return c.json({ cleared: cleared.meta.changes, blocked: blocked.meta.changes, sent: 0, sender: null });
  });
  app.get('/admin/crm/marketing/candidates', async c => {
    ownerOnly(c);
    const name = campaign.parse(c.req.query('campaign') || ''), rows = (await c.env.DB.prepare('SELECT customer_id AS customerId,channel,status,decided_at AS decidedAt FROM marketing_queue WHERE campaign=? ORDER BY id LIMIT 500').bind(name).all<{ decidedAt: string | null }>()).results;
    return c.json({ candidates: rows.map(r => ({ ...r, decidedAt: isoUtc(r.decidedAt) })) });
  });

  // ---------- Customer: own marketing settings ----------
  const customerOf = (c: { get: (k: 'customer') => Customer }): Customer => { const me = c.get('customer') as Customer | undefined; if (!me) fail(401, 'UNAUTHORIZED', 'Avval tizimga kiring'); return me!; };
  const marketingView = async (env: Bindings, me: Customer) => {
    const text = await latestText(env.DB), usable = approvedFor(env, text), decided = await consentsOf(env.DB, me.id);
    const row = (await env.DB.prepare('SELECT phone_verified_at AS phone,telegram_id AS telegram,email_verified_at AS email FROM customers WHERE id=?').bind(me.id).first<{ phone: string | null; telegram: string | null; email: string | null }>())!;
    const reachable = { push: true, sms: !!row.phone, telegram: !!row.telegram, email: !!row.email };
    // A channel the owner no longer offers stays visible while the customer still has a consent there to withdraw.
    const channels = CHANNELS.filter(ch => (usable && text!.channels.includes(ch)) || decided.some(d => d.channel === ch && d.granted));
    return { available: usable, text: usable ? { version: text!.version, uz: text!.uz, ru: text!.ru } : null, channels: channels.map(ch => { const d = decided.find(x => x.channel === ch); return { channel: ch, granted: d?.granted ?? false, outdated: d?.outdated ?? false, grantedAt: d?.grantedAt ?? null, revokedAt: d?.revokedAt ?? null, textVersion: d?.textVersion ?? null, offered: usable && text!.channels.includes(ch), reachable: reachable[ch] }; }) };
  };
  app.get('/customer/marketing', async (c, next) => { customerOf(c); await next(); }, on, async c => { c.header('Cache-Control', 'no-store'); return c.json({ marketing: await marketingView(c.env, customerOf(c)) }); });
  app.put('/customer/marketing', async (c, next) => { customerOf(c); await next(); }, on, async c => {
    const me = customerOf(c), db = c.env.DB, input = await parse(c, z.object({ channel: z.enum(CHANNELS), granted: z.boolean(), textVersion: z.number().int().positive().optional() }).strict());
    if (!input.granted) await revoke(db, me.id, input.channel, 'customer', null); // never limited: a refusal always goes through
    else {
      await limitOr429(db, `consent:${me.id}`, 30, 3600);
      const view = await marketingView(c.env, me), channel = view.channels.find(x => x.channel === input.channel);
      if (!view.available || !channel?.offered) fail(409, 'CHANNEL_NOT_ALLOWED', 'Bu kanal orqali xabar yuborilmaydi');
      if (input.textVersion !== view.text!.version) fail(409, 'CONSENT_TEXT_CHANGED', 'Rozilik matni yangilandi. Yangi matnni oʻqib, qayta tanlang');
      if (!channel!.reachable) fail(409, 'CONTACT_REQUIRED', 'Avval bu aloqa maʼlumotini tasdiqlang');
      if (!channel!.granted) await db.prepare("INSERT INTO marketing_consents(customer_id,channel,granted,text_version,source) VALUES(?,?,1,?,'customer')").bind(me.id, input.channel, input.textVersion).run();
    }
    return c.json({ marketing: await marketingView(c.env, me) });
  });
}
/** Writes a refusal unless the latest word on this channel is already «no». Returns whether something changed. */
async function revoke(db: D1Database, customerId: number, channel: Channel, source: 'customer' | 'staff', adminId: number | null) {
  return (await db.prepare(`INSERT INTO marketing_consents(customer_id,channel,granted,text_version,source,admin_id) SELECT m.customer_id,m.channel,0,m.text_version,?,? FROM marketing_consents m
    WHERE m.customer_id=? AND m.channel=? AND m.granted=1 AND m.id=(SELECT MAX(x.id) FROM marketing_consents x WHERE x.customer_id=m.customer_id AND x.channel=m.channel)`).bind(source, adminId, customerId, channel).run()).meta.changes > 0;
}
