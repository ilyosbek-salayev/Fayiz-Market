// Fayz Inventory (V2.0 Phase 10): stock units, journal, reservations, codes, suppliers, receipts, stock counts, damage,
// goods returned by customers, import with preview, reconciliation. Docs: docs/v2/INVENTORY_ARCHITECTURE.md
//
//  • `stock` keeps its meaning for every app: units that can be sold now. It is taken by the order's own batch and given back
//    by a cancellation — triggers of migrations 0002/0009, untouched. Migration 0014 writes the journal next to them.
//  • What this module changes itself goes through one door: a row in stock_movements with applied=1. The database refuses a
//    negative result, a second use of the same key and more returned goods than were sold.
//  • Flag `inventory` defaults to off. While off, every route here answers 404 and checkout behaves exactly as before.
//  • Rights: the owner everything; a manager what the owner granted (no row = nothing); couriers never.
import { z } from 'zod';
import { variantLabel, type ProductOption } from '@fayz/shared';
import type { App, Bindings } from './lib';
import { audit, fail, idFrom, orderEvent, ownerOnly, parse, settingsMap, sha256, staffOnly } from './lib';
import { ctxOf, limitFrom, pageFrom } from './http';
import { isFeatureEnabled, requireFeature } from './features';
import { approvedFor } from './crm';
import { isoUtc } from './commerce';
import { pushCustomer } from './push';
import { LOW_STOCK } from './admin-catalog';

// ---------- Rights ----------
export const STOCK_CAPS = ['view', 'receipts', 'post', 'adjust', 'cost'] as const;
export type StockCap = typeof STOCK_CAPS[number];
type StaffContext = { env: Bindings; get: (k: 'admin') => { id: number; role: string } };
async function stockCaps(c: StaffContext): Promise<Set<StockCap>> {
  const me = c.get('admin');
  if (me.role === 'owner') return new Set(STOCK_CAPS);
  if (me.role !== 'manager') return new Set();
  const row = await c.env.DB.prepare('SELECT caps FROM inventory_access WHERE admin_id=?').bind(me.id).first<{ caps: string }>();
  return new Set(((row ? JSON.parse(row.caps) : []) as StockCap[]).filter(x => STOCK_CAPS.includes(x)));
}
const REFUSED = 'Bu amal uchun doʻkon egasi sizga ruxsat bermagan';
async function needStock(c: StaffContext, ...need: StockCap[]) {
  const caps = await stockCaps(c); if (need.some(n => !caps.has(n))) fail(403, 'INVENTORY_FORBIDDEN', REFUSED);
  return caps;
}
/** The quick stock edit of Phase 04.1 follows the same right while this module is on; off = as before. */
export async function adjustGate(c: StaffContext) {
  if (isFeatureEnabled(await settingsMap(c.env.DB), 'inventory', c.env)) await needStock(c, 'adjust');
}

// ---------- Owner's policy ----------
export const inventoryPolicySchema = z.object({
  /** How long an untouched order holds its goods; null = until somebody cancels it (how the shop works today). */
  reserve: z.object({ minutes: z.number().int().min(5).max(43_200), scope: z.enum(['online_unpaid', 'all_new']) }).strict().nullable(),
  /** Warning limit of units without their own one; null = the built-in warning of the product list. */
  lowStock: z.number().int().min(0).max(100_000).nullable(),
}).strict();
export type InventoryPolicy = z.infer<typeof inventoryPolicySchema>;
async function latestInventoryPolicy(db: D1Database) {
  const r = await db.prepare('SELECT version,config,source,created_at FROM inventory_policy ORDER BY version DESC LIMIT 1').first<{ version: number; config: string; source: 'test' | 'owner'; created_at: string }>();
  return r ? { version: r.version, config: JSON.parse(r.config) as InventoryPolicy, source: r.source, createdAt: isoUtc(r.created_at) } : null;
}
/** The reservation rule in force at checkout, or null. Costs no database read while the flag is off. */
export async function reservePolicy(env: Bindings, s: Record<string, string>): Promise<NonNullable<InventoryPolicy['reserve']> | null> {
  if (!isFeatureEnabled(s, 'inventory', env)) return null;
  const policy = await latestInventoryPolicy(env.DB);
  return approvedFor(env, policy) ? policy!.config.reserve : null;
}
export const reserveApplies = (r: NonNullable<InventoryPolicy['reserve']>, paymentMethod: string) => r.scope === 'all_new' || paymentMethod === 'payme' || paymentMethod === 'click';
/** Part of the order's own batch, so an order never exists without its limit. */
export const reserveStatement = (db: D1Database, orderNumber: string, r: NonNullable<InventoryPolicy['reserve']>) =>
  db.prepare("UPDATE stock_reservations SET expires_at=datetime('now',?) WHERE order_id=(SELECT id FROM orders WHERE order_number=?)").bind(`+${r.minutes} minutes`, orderNumber);

/**
 * Expiry = the ordinary cancellation, made by the system under conditions checked inside the UPDATE itself: still new, no
 * money, no payment in progress. Whoever commits first wins: a started payment stops the expiry; after the expiry the
 * provider is refused (trigger payment_txn_perform_check) and takes no money. Stock, promo use and points come back through
 * the same triggers as any cancellation, once.
 */
const EXPIRABLE = `status='new' AND payment_status IN ('pending','failed') AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id)
  AND NOT EXISTS(SELECT 1 FROM payment_transactions t WHERE t.order_id=orders.id AND t.state IN ('created','performed'))
  AND EXISTS(SELECT 1 FROM stock_reservations r WHERE r.order_id=orders.id AND r.state='active' AND r.expires_at IS NOT NULL AND r.expires_at<=datetime('now'))`;
export async function expireReservations(env: Bindings, ctx: { waitUntil(p: Promise<unknown>): void } | undefined, limit = 20): Promise<number[]> {
  const due = (await env.DB.prepare(`SELECT id,order_number,customer_id FROM orders WHERE id IN (SELECT order_id FROM stock_reservations WHERE state='active' AND expires_at IS NOT NULL AND expires_at<=datetime('now')) AND ${EXPIRABLE} ORDER BY id LIMIT ?`).bind(limit).all<{ id: number; order_number: string; customer_id: number | null }>()).results;
  const done: number[] = [];
  for (const o of due) {
    const [cancelled] = await env.DB.batch([
      env.DB.prepare(`UPDATE orders SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=? AND ${EXPIRABLE}`).bind(o.id),
      env.DB.prepare("UPDATE stock_reservations SET reason='expired' WHERE order_id=? AND changes()>0").bind(o.id),
      env.DB.prepare("UPDATE orders SET payment_status='cancelled' WHERE id=? AND status='cancelled' AND payment_status IN ('pending','failed')").bind(o.id),
    ]);
    if (!cancelled.meta.changes) continue; // a payment or a person was faster
    done.push(o.id);
    await orderEvent(env.DB, o.id, 'system', null, 'reservation_expired');
    await pushCustomer(env, ctx, o.customer_id, { orderId: o.id, kind: 'order_cancelled', title: 'Buyurtma vaqti tugadi', body: `${o.order_number}: toʻlov qilinmagani uchun bekor qilindi` });
  }
  return done;
}

// ---------- Stock units ----------
/** One row per thing that is counted: a product without active variants, or one variant (switched-off ones while they hold stock). */
const UNITS = `SELECT p.id AS product_id,0 AS variant_id,p.name,'{}' AS options,p.options AS axes,p.price,p.compare_price,p.stock AS available,p.active AS active FROM products p WHERE NOT EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.active=1)
  UNION ALL SELECT v.product_id,v.id,p.name,v.options,p.options,v.price,v.compare_price,v.stock,p.active AND v.active FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.active=1 OR v.stock>0 OR v.id IN (SELECT variant_id FROM stock_movements WHERE damaged!=0)
    OR v.id IN (SELECT i.variant_id FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.status IN ('new','confirmed','preparing','shipped') AND i.variant_id IS NOT NULL)`;
/** Ordered and not handed over; `away` of it is with a courier and not in the shop. */
const HELD = `SELECT i.product_id,COALESCE(i.variant_id,0) AS variant_id,SUM(i.quantity) AS reserved,SUM(CASE WHEN o.status='shipped' AND o.fulfillment!='pickup' THEN i.quantity ELSE 0 END) AS away FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.status IN ('new','confirmed','preparing','shipped') GROUP BY i.product_id,COALESCE(i.variant_id,0)`;
const DAMAGED = 'SELECT product_id,variant_id,SUM(damaged) AS damaged FROM stock_movements WHERE damaged!=0 GROUP BY product_id,variant_id';
const FULL = `SELECT u.*,k.sku,k.min_stock,COALESCE(h.reserved,0) AS reserved,COALESCE(h.away,0) AS away,COALESCE(d.damaged,0) AS damaged FROM (${UNITS}) u
  LEFT JOIN stock_items k ON k.product_id=u.product_id AND k.variant_id=u.variant_id LEFT JOIN (${HELD}) h ON h.product_id=u.product_id AND h.variant_id=u.variant_id LEFT JOIN (${DAMAGED}) d ON d.product_id=u.product_id AND d.variant_id=u.variant_id`;
type UnitRow = { product_id: number; variant_id: number; name: string; options: string; axes: string; price: number; compare_price: number; available: number; active: number; sku: string | null; min_stock: number | null; reserved: number; away: number; damaged: number };
const json = <T,>(raw: string, fallback: T): T => { try { return JSON.parse(raw) as T; } catch { return fallback; } };
const unitName = (r: { name: string; options: string; axes: string }) => { const label = variantLabel(json(r.options, {}), json<ProductOption[]>(r.axes, [])); return label ? `${r.name} (${label})` : r.name; };
const unitView = (r: UnitRow, low: number) => {
  const limit = r.min_stock ?? low;
  return { productId: r.product_id, variantId: r.variant_id, name: unitName(r), sku: r.sku, price: r.price, available: r.available, reserved: r.reserved, away: r.away, damaged: r.damaged, inShop: r.available + r.reserved - r.away, minStock: r.min_stock, active: !!r.active, state: r.available <= 0 ? 'out' as const : r.available <= limit ? 'low' as const : 'ok' as const };
};
const unitKey = (p: number, v: number) => `${p}:${v}`;
/** Names and codes for any list of units (documents, journal), found or already deleted. */
async function unitNames(db: D1Database, pairs: { productId: number; variantId: number }[]) {
  if (!pairs.length) return new Map<string, { name: string; sku: string | null }>();
  const rows = (await db.prepare(`SELECT j.value->>'p' AS product_id,j.value->>'v' AS variant_id,p.name,COALESCE(v.options,'{}') AS options,COALESCE(p.options,'[]') AS axes,k.sku FROM json_each(?) j LEFT JOIN products p ON p.id=j.value->>'p' LEFT JOIN product_variants v ON v.id=j.value->>'v' LEFT JOIN stock_items k ON k.product_id=j.value->>'p' AND k.variant_id=j.value->>'v'`)
    .bind(JSON.stringify([...new Map(pairs.map(x => [unitKey(x.productId, x.variantId), { p: x.productId, v: x.variantId }])).values()])).all<{ product_id: number; variant_id: number; name: string | null; options: string; axes: string; sku: string | null }>()).results;
  return new Map(rows.map(r => [unitKey(r.product_id, r.variant_id), { name: r.name ? unitName({ ...r, name: r.name }) : `#${r.product_id} (oʻchirilgan)`, sku: r.sku }]));
}

// ---------- Input ----------
const id = z.number().int().positive(), uuid = z.string().uuid(), count = z.number().int().min(1).max(1_000_000), text = (max: number) => z.string().trim().max(max).default('');
const reason = z.string().trim().min(3, 'Sababini yozing').max(250);
const unit = { productId: id, variantId: z.number().int().min(0).default(0) };
export const normalizeSku = (raw: string) => raw.trim().toUpperCase();
const sku = z.string().max(60).transform(normalizeSku).refine(v => /^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(v), 'SKU: lotin harflari, raqam va . _ / - (40 belgigacha)');
/** Whatever a scanner types: EAN/UPC digits or the text of a QR label. Never looked up outside the shop. */
const barcode = z.string().trim().min(4).max(64).refine(v => /^[\x21-\x7e]+$/.test(v) && !/^[=+@]/.test(v), 'Shtrix-kod: 4–64 belgi, boʻsh joysiz');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => !Number.isNaN(Date.parse(v)));
const uniqueUnits = (l: { productId: number; variantId: number }[]) => new Set(l.map(x => unitKey(x.productId, x.variantId))).size === l.length;
const receiptInput = z.object({ supplierId: id.nullable().default(null), receivedOn: date, reference: text(80), note: text(300), items: z.array(z.object({ ...unit, quantity: count, unitCost: z.number().int().min(0).max(10_000_000_000).nullable().optional() }).strict()).min(1).max(200).refine(uniqueUnits, 'Mahsulot ikki marta kiritilgan') }).strict();
const countInput = z.object({ note: text(300), items: z.array(z.object({ ...unit, counted: z.number().int().min(0).max(1_000_000) }).strict()).min(1).max(200).refine(uniqueUnits, 'Mahsulot ikki marta kiritilgan') }).strict();
const raw = z.union([z.string().max(60), z.number()]).optional().transform(v => (v === undefined ? undefined : String(v).trim()));
const batchInput = z.object({ rows: z.array(z.object({ line: z.number().int().min(1), sku: raw, barcode: raw, productId: raw, variantId: raw, price: raw, stock: raw }).strict()).min(1).max(500) });

const DB_ERRORS: [RegExp, string, string][] = [
  [/STOCK_CONFLICT/, 'STOCK_CONFLICT', 'Qoldiq yetarli emas — sahifani yangilab, sonni tekshiring'], [/DOCUMENT_CLOSED/, 'DOCUMENT_CLOSED', 'Hujjat yopilgan va oʻzgarmaydi. Xatoni yangi hujjat bilan tuzating'],
  [/DOCUMENT_EMPTY/, 'DOCUMENT_EMPTY', 'Hujjatda mahsulot yoʻq'], [/RETURN_EXCEEDS/, 'RETURN_EXCEEDS', 'Qaytarilayotgan miqdor ruxsat etilganidan koʻp'],
  [/RETURN_NOT_ALLOWED/, 'RETURN_NOT_ALLOWED', 'Faqat topshirilgan buyurtmadagi mahsulot qaytadi'], [/stock_items\.sku/, 'SKU_TAKEN', 'Bu SKU boshqa mahsulotga berilgan'], [/stock_barcodes\.code/, 'BARCODE_TAKEN', 'Bu shtrix-kod boshqa mahsulotga berilgan'],
  [/VARIANT_REQUIRED/, 'VARIANT_REQUIRED', 'Variantni tanlang'], [/stock_count_items\.count_id/, 'STALE', 'Hujjat boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring'],
];
/** Turns a refusal of the database into an answer the staff can act on; everything else goes to the common handler. */
const guarded = async <T,>(task: () => Promise<T>): Promise<T> => { try { return await task(); } catch (error) { const hit = DB_ERRORS.find(([re]) => re.test(String(error))); if (hit) fail(409, hit[1], hit[2]); throw error; } };

// ---------- Import / bulk edit: plan first, write only the plan that was shown ----------
export type BatchRow = { line: number; productId?: number; variantId?: number; name?: string; sku?: string | null; price?: [number, number]; stock?: [number, number]; error?: string };
/** A whole number as people and Excel write it; null = not acceptable. Formulas are never evaluated. */
export function cellNumber(value: string): { ok: number } | { error: string } {
  const v = value.replace(/[\s  ]/g, '').replace(/^'/, '');
  if (/^[=@]/.test(v) || /^[+-]?[A-Za-z]/.test(v) || /^\+/.test(v)) return { error: 'Formula qabul qilinmaydi — faqat son yozing' };
  if (/^-/.test(v)) return { error: 'Manfiy qiymat boʻlmaydi' };
  return /^\d{1,10}$/.test(v) ? { ok: Number(v) } : { error: 'Butun son boʻlishi kerak' };
}
async function planBatch(db: D1Database, rows: z.infer<typeof batchInput>['rows']): Promise<BatchRow[]> {
  const list = (pick: (r: typeof rows[number]) => string | undefined) => JSON.stringify([...new Set(rows.map(pick).filter(Boolean))]);
  const units = (await db.prepare(`SELECT u.*,k.sku,k.min_stock,0 AS reserved,0 AS away,0 AS damaged,(SELECT json_group_array(code) FROM stock_barcodes b WHERE b.product_id=u.product_id AND b.variant_id=u.variant_id) AS codes FROM (${UNITS}) u LEFT JOIN stock_items k ON k.product_id=u.product_id AND k.variant_id=u.variant_id
    WHERE k.sku IN (SELECT value FROM json_each(?1)) OR u.product_id IN (SELECT CAST(value AS INTEGER) FROM json_each(?2)) OR EXISTS(SELECT 1 FROM stock_barcodes b JOIN json_each(?3) j ON j.value=b.code WHERE b.product_id=u.product_id AND b.variant_id=u.variant_id)`)
    .bind(list(r => r.sku && normalizeSku(r.sku)), list(r => r.productId), list(r => r.barcode)).all<UnitRow & { codes: string }>()).results;
  const bySku = new Map(units.filter(u => u.sku).map(u => [u.sku!, u])), byCode = new Map(units.flatMap(u => json<string[]>(u.codes, []).map(code => [code, u] as const))), seen = new Map<string, number>();
  return rows.map(r => {
    const out: BatchRow = { line: r.line }, bad = (error: string) => ({ ...out, error });
    let u: UnitRow | undefined;
    if (r.sku) { u = bySku.get(normalizeSku(r.sku)); if (!u) return bad(`SKU topilmadi: ${r.sku.slice(0, 40)}`); }
    else if (r.barcode) { u = byCode.get(r.barcode); if (!u) return bad(`Shtrix-kod topilmadi: ${r.barcode.slice(0, 40)}`); }
    else if (r.productId) {
      const own = units.filter(x => String(x.product_id) === r.productId), variant = r.variantId && r.variantId !== '0' ? r.variantId : '';
      u = variant ? own.find(x => String(x.variant_id) === variant) : own.find(x => x.variant_id === 0);
      if (!u) return bad(own.length && !variant ? 'Variantli mahsulot — variant yoki SKU koʻrsating' : 'Mahsulot topilmadi');
    } else return bad('SKU, shtrix-kod yoki id koʻrsatilmagan');
    Object.assign(out, { productId: u.product_id, variantId: u.variant_id, name: unitName(u), sku: u.sku });
    const key = unitKey(u.product_id, u.variant_id), first = seen.get(key); if (first) return bad(`Takroriy satr (${first}-satrda bor)`); seen.set(key, r.line);
    for (const [field, from] of [['price', u.price], ['stock', u.available]] as const) {
      const value = r[field]; if (value === undefined || value === '') continue;
      const n = cellNumber(value); if ('error' in n) return bad(`${field === 'price' ? 'Narx' : 'Qoldiq'}: ${n.error}`);
      if (field === 'stock' && n.ok > 1_000_000) return bad('Qoldiq: juda katta son');
      if (n.ok !== from) out[field] = [from, n.ok];
    }
    if (out.price && u.compare_price && u.compare_price <= out.price[1]) return { line: r.line, productId: out.productId, variantId: out.variantId, name: out.name, sku: out.sku, error: 'Narx «chegirmagacha narx»dan past boʻlishi kerak' };
    return out;
  });
}
const changed = (plan: BatchRow[]) => plan.filter(r => !r.error && (r.price || r.stock));
/** Signature of exactly what the person saw: any other change of price or stock in between gives another one. */
const planToken = async (plan: BatchRow[]) => (await sha256(JSON.stringify(plan.map(r => [r.line, r.productId, r.variantId, r.price, r.stock, r.error])))).slice(0, 32);

export function registerInventory(app: App) {
  const on = requireFeature('inventory');
  app.use('/admin/inventory/*', on, async (c, next) => { staffOnly(c); await next(); });
  const lowLimit = async (env: Bindings) => { const p = await latestInventoryPolicy(env.DB); return (approvedFor(env, p) ? p!.config.lowStock : null) ?? LOW_STOCK; };
  const units = async (c: { req: { param: (k: string) => string } }) => ({ p: idFrom(c.req.param('product')), v: c.req.param('variant') === '0' ? 0 : idFrom(c.req.param('variant')) });
  const unitOr404 = async (db: D1Database, p: number, v: number) => { const row = await db.prepare(`SELECT * FROM (${FULL}) WHERE product_id=? AND variant_id=?`).bind(p, v).first<UnitRow>(); if (!row) fail(404, 'NOT_FOUND', 'Mahsulot yoki variant topilmadi'); return row!; };

  app.get('/admin/inventory/me', async c => c.json({ caps: [...await stockCaps(c)] }));

  // ---------- Stock list, card, journal ----------
  app.get('/admin/inventory/items', async c => {
    await needStock(c, 'view');
    const page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit')), q = (c.req.query('q') || '').trim().slice(0, 100), filter = c.req.query('filter') || '', sort = c.req.query('sort') || 'name', low = await lowLimit(c.env);
    const filters: Record<string, string> = { '': '1=1', low: `active=1 AND available BETWEEN 1 AND COALESCE(min_stock,${low})`, out: 'active=1 AND available<=0', reserved: 'reserved>0', damaged: 'damaged>0', nosku: 'sku IS NULL' };
    const sorts: Record<string, string> = { name: 'name COLLATE NOCASE,product_id,variant_id', available: 'available,product_id,variant_id', reserved: 'reserved DESC,product_id,variant_id' };
    if (!Object.hasOwn(filters, filter)) fail(400, 'INVALID_FILTER', 'Filtr notoʻgʻri'); if (!Object.hasOwn(sorts, sort)) fail(400, 'INVALID_SORT', 'Saralash notoʻgʻri');
    const like = `%${q.replace(/[\\%_]/g, ch => '\\' + ch)}%`, search = q ? " AND (name LIKE ? ESCAPE '\\' OR options LIKE ? ESCAPE '\\' OR sku LIKE ? ESCAPE '\\' OR EXISTS(SELECT 1 FROM stock_barcodes b WHERE b.code=? AND b.product_id=f.product_id AND b.variant_id=f.variant_id))" : '';
    const rows = (await c.env.DB.prepare(`SELECT *,COUNT(*) OVER() AS total FROM (${FULL}) f WHERE ${filters[filter]}${search} ORDER BY ${sorts[sort]} LIMIT ? OFFSET ?`).bind(...(q ? [like, like, like, q] : []), limit, (page - 1) * limit).all<UnitRow & { total: number }>()).results;
    return c.json({ items: rows.map(r => unitView(r, low)), page, limit, total: rows[0]?.total || 0, low });
  });
  app.get('/admin/inventory/items/:product/:variant', async c => {
    const caps = await needStock(c, 'view'), { p, v } = await units(c), db = c.env.DB, row = await unitOr404(db, p, v);
    const barcodes = (await db.prepare('SELECT code FROM stock_barcodes WHERE product_id=? AND variant_id=? ORDER BY code').bind(p, v).all<{ code: string }>()).results.map(x => x.code);
    const costs = caps.has('cost') ? (await db.prepare("SELECT unit_cost AS unitCost,available AS quantity,document,created_at AS createdAt FROM stock_movements WHERE product_id=? AND variant_id=? AND kind='RECEIPT' ORDER BY id DESC LIMIT 5").bind(p, v).all<{ createdAt: string }>()).results.map(x => ({ ...x, createdAt: isoUtc(x.createdAt) })) : undefined;
    return c.json({ item: { ...unitView(row, await lowLimit(c.env)), barcodes }, ...(costs ? { costs } : {}) });
  });
  app.put('/admin/inventory/items/:product/:variant', async c => {
    await needStock(c, 'view', 'adjust');
    const { p, v } = await units(c), db = c.env.DB, me = c.get('admin').id, input = await parse(c, z.object({ sku: sku.nullable(), barcodes: z.array(barcode).max(10).refine(l => new Set(l).size === l.length, 'Kod takrorlangan'), minStock: z.number().int().min(0).max(100_000).nullable() }).strict());
    await unitOr404(db, p, v);
    await guarded(() => db.batch([
      db.prepare('INSERT INTO stock_items(product_id,variant_id,sku,min_stock) VALUES(?,?,?,?) ON CONFLICT(product_id,variant_id) DO UPDATE SET sku=excluded.sku,min_stock=excluded.min_stock,updated_at=CURRENT_TIMESTAMP').bind(p, v, input.sku, input.minStock),
      db.prepare('DELETE FROM stock_barcodes WHERE product_id=? AND variant_id=?').bind(p, v),
      db.prepare('INSERT INTO stock_barcodes(code,product_id,variant_id) SELECT value,?,? FROM json_each(?)').bind(p, v, JSON.stringify(input.barcodes)),
    ]));
    await audit(db, me, 'inventory.codes', `unit:${p}:${v}`, input);
    return c.json({ ok: true });
  });
  app.get('/admin/inventory/movements', async c => {
    const caps = await needStock(c, 'view'), page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit')), where: string[] = [], binds: (string | number)[] = [];
    const product = c.req.query('product'), variant = c.req.query('variant'), kind = c.req.query('kind'), order = c.req.query('order');
    if (product) { where.push('m.product_id=?'); binds.push(idFrom(product)); } if (variant) { where.push('m.variant_id=?'); binds.push(variant === '0' ? 0 : idFrom(variant)); }
    if (kind) { where.push('m.kind=?'); binds.push(kind.slice(0, 20)); } if (order) { where.push('m.order_id=?'); binds.push(idFrom(order)); }
    const rows = (await c.env.DB.prepare(`SELECT m.id,m.product_id AS productId,m.variant_id AS variantId,m.kind,m.available,m.reserved,m.damaged,m.order_id AS orderId,o.order_number AS orderNumber,m.document,m.unit_cost AS unitCost,m.reason,COALESCE(NULLIF(a.name,''),a.email) AS author,m.created_at AS createdAt
      FROM stock_movements m LEFT JOIN orders o ON o.id=m.order_id LEFT JOIN admins a ON a.id=m.admin_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.id DESC LIMIT ? OFFSET ?`).bind(...binds, limit + 1, (page - 1) * limit).all<{ productId: number; variantId: number; unitCost: number | null; createdAt: string }>()).results;
    const names = await unitNames(c.env.DB, rows), more = rows.length > limit;
    return c.json({ movements: rows.slice(0, limit).map(({ unitCost, ...m }) => ({ ...m, name: names.get(unitKey(m.productId, m.variantId))?.name, createdAt: isoUtc(m.createdAt), ...(caps.has('cost') ? { unitCost } : {}) })), page, limit, more });
  });

  // ---------- Damaged goods ----------
  app.post('/admin/inventory/damage', async c => {
    await needStock(c, 'view', 'adjust');
    const input = await parse(c, z.object({ ...unit, kind: z.enum(['DAMAGE', 'REPAIR', 'WRITE_OFF']), quantity: count, reason, requestId: uuid }).strict()), db = c.env.DB, me = c.get('admin').id;
    const row = await unitOr404(db, input.productId, input.variantId), n = input.quantity, d = input.kind === 'DAMAGE' ? { a: -n, d: n } : input.kind === 'REPAIR' ? { a: n, d: -n } : { a: 0, d: -n };
    const done = await guarded(() => db.prepare('INSERT INTO stock_movements(product_id,variant_id,kind,available,damaged,applied,reason,admin_id,idem_key) VALUES(?,?,?,?,?,1,?,?,?) ON CONFLICT(idem_key) DO NOTHING').bind(row.product_id, row.variant_id, input.kind, d.a, d.d, input.reason, me, `damage:${input.requestId}`).run());
    if (done.meta.changes) await audit(db, me, 'inventory.damage', `unit:${input.productId}:${input.variantId}`, { kind: input.kind, quantity: n, reason: input.reason });
    return c.json({ item: unitView(await unitOr404(db, input.productId, input.variantId), await lowLimit(c.env)) });
  });

  // ---------- Suppliers ----------
  const supplierInput = z.object({ name: z.string().trim().min(2).max(120), phone: text(40), note: text(300), active: z.boolean().default(true) }).strict();
  app.get('/admin/inventory/suppliers', async c => { await needStock(c, 'receipts'); return c.json({ suppliers: (await c.env.DB.prepare('SELECT s.id,s.name,s.phone,s.note,s.active=1 AS active,(SELECT COUNT(*) FROM stock_receipts r WHERE r.supplier_id=s.id AND r.status=\'posted\') AS receipts FROM suppliers s ORDER BY s.active DESC,s.name COLLATE NOCASE LIMIT 500').all<{ active: number }>()).results.map(s => ({ ...s, active: !!s.active })) }); });
  app.post('/admin/inventory/suppliers', async c => { await needStock(c, 'receipts'); const i = await parse(c, supplierInput), me = c.get('admin').id, row = await c.env.DB.prepare('INSERT INTO suppliers(name,phone,note,active,created_by) VALUES(?,?,?,?,?) RETURNING id').bind(i.name, i.phone, i.note, Number(i.active), me).first<{ id: number }>(); await audit(c.env.DB, me, 'inventory.supplier', `supplier:${row!.id}`); return c.json({ id: row!.id }, 201); });
  app.put('/admin/inventory/suppliers/:id', async c => { await needStock(c, 'receipts'); const i = await parse(c, supplierInput), sid = idFrom(c.req.param('id')), done = await c.env.DB.prepare('UPDATE suppliers SET name=?,phone=?,note=?,active=? WHERE id=?').bind(i.name, i.phone, i.note, Number(i.active), sid).run(); if (!done.meta.changes) fail(404, 'NOT_FOUND', 'Yetkazib beruvchi topilmadi'); await audit(c.env.DB, c.get('admin').id, 'inventory.supplier', `supplier:${sid}`); return c.json({ ok: true }); });

  // ---------- Receipts and returns to the supplier ----------
  const receiptSql = `SELECT r.id,r.kind,r.origin_id AS originId,r.supplier_id AS supplierId,s.name AS supplier,r.status,r.received_on AS receivedOn,r.reference,r.note,r.version,r.created_at AS createdAt,r.posted_at AS postedAt,COALESCE(NULLIF(a.name,''),a.email) AS author,COALESCE(NULLIF(b.name,''),b.email) AS postedBy,
    (SELECT COUNT(*) FROM stock_receipt_items i WHERE i.receipt_id=r.id) AS lines,(SELECT COALESCE(SUM(quantity),0) FROM stock_receipt_items i WHERE i.receipt_id=r.id) AS units,(SELECT SUM(quantity*unit_cost) FROM stock_receipt_items i WHERE i.receipt_id=r.id) AS cost,(SELECT COUNT(*) FROM stock_receipt_items i WHERE i.receipt_id=r.id AND unit_cost IS NULL) AS unpriced
    FROM stock_receipts r LEFT JOIN suppliers s ON s.id=r.supplier_id JOIN admins a ON a.id=r.created_by LEFT JOIN admins b ON b.id=r.posted_by`;
  type ReceiptRow = { id: number; kind: 'receipt' | 'return'; originId: number | null; supplierId: number | null; status: string; version: number; createdAt: string; postedAt: string | null; cost: number | null; unpriced: number };
  const receiptView = (r: ReceiptRow, cost: boolean) => { const { cost: sum, unpriced, ...rest } = r; return { ...rest, createdAt: isoUtc(r.createdAt), postedAt: isoUtc(r.postedAt), ...(cost ? { cost: sum, unpriced } : {}) }; };
  const receipt = async (db: D1Database, rid: number, cost: boolean) => {
    const row = await db.prepare(`${receiptSql} WHERE r.id=?`).bind(rid).first<ReceiptRow>(); if (!row) fail(404, 'NOT_FOUND', 'Hujjat topilmadi');
    const items = (await db.prepare(`SELECT i.product_id AS productId,i.variant_id AS variantId,i.quantity,i.unit_cost AS unitCost,(SELECT COALESCE(SUM(x.quantity),0) FROM stock_receipt_items x JOIN stock_receipts r ON r.id=x.receipt_id WHERE r.origin_id=i.receipt_id AND r.status='posted' AND x.product_id=i.product_id AND x.variant_id=i.variant_id) AS sentBack FROM stock_receipt_items i WHERE i.receipt_id=? ORDER BY i.id`).bind(rid).all<{ productId: number; variantId: number; quantity: number; unitCost: number | null; sentBack: number }>()).results, names = await unitNames(db, items);
    return { receipt: receiptView(row!, cost), items: items.map(({ unitCost, ...i }) => ({ ...i, ...names.get(unitKey(i.productId, i.variantId)), ...(cost ? { unitCost } : {}) })) };
  };
  /** Lines go in as one JSON value: any number of lines is one statement. Unknown products or variants of another product are refused. */
  const receiptLines = async (db: D1Database, items: { productId: number; variantId: number }[]) => {
    const n = (await db.prepare(`SELECT COUNT(*) AS n FROM json_each(?) j WHERE CASE WHEN j.value->>'variantId'=0 THEN EXISTS(SELECT 1 FROM products p WHERE p.id=j.value->>'productId' AND NOT EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.active=1)) ELSE EXISTS(SELECT 1 FROM product_variants v WHERE v.id=j.value->>'variantId' AND v.product_id=j.value->>'productId') END`).bind(JSON.stringify(items)).first<{ n: number }>())!.n;
    if (n !== items.length) fail(400, 'UNIT_INVALID', 'Mahsulot topilmadi yoki uning varianti tanlanmagan');
  };
  const putLines = (db: D1Database, where: string, key: string | number, items: unknown[]) => [
    db.prepare(`DELETE FROM stock_receipt_items WHERE receipt_id=(SELECT id FROM stock_receipts WHERE ${where})`).bind(key),
    db.prepare(`INSERT INTO stock_receipt_items(receipt_id,product_id,variant_id,quantity,unit_cost) SELECT (SELECT id FROM stock_receipts WHERE ${where}),j.value->>'productId',j.value->>'variantId',j.value->>'quantity',j.value->>'unitCost' FROM json_each(?) j`).bind(key, JSON.stringify(items)),
  ];
  app.get('/admin/inventory/receipts', async c => {
    const caps = await needStock(c, 'receipts'), page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit')), status = c.req.query('status') || '';
    if (status && !['draft', 'posted', 'cancelled'].includes(status)) fail(400, 'INVALID_STATUS', 'Holat notoʻgʻri');
    const rows = (await c.env.DB.prepare(`${receiptSql} ${status ? 'WHERE r.status=?' : ''} ORDER BY r.id DESC LIMIT ? OFFSET ?`).bind(...(status ? [status] : []), limit + 1, (page - 1) * limit).all<ReceiptRow>()).results;
    return c.json({ receipts: rows.slice(0, limit).map(r => receiptView(r, caps.has('cost'))), page, limit, more: rows.length > limit });
  });
  app.get('/admin/inventory/receipts/:id', async c => { const caps = await needStock(c, 'receipts'); return c.json(await receipt(c.env.DB, idFrom(c.req.param('id')), caps.has('cost'))); });
  app.post('/admin/inventory/receipts', async c => {
    const caps = await needStock(c, 'receipts'), input = await parse(c, receiptInput.extend({ requestId: uuid })), db = c.env.DB, me = c.get('admin').id;
    const found = () => db.prepare('SELECT id FROM stock_receipts WHERE request_id=?').bind(input.requestId).first<{ id: number }>(), before = await found();
    if (before) return c.json(await receipt(db, before.id, caps.has('cost')));
    await receiptLines(db, input.items);
    if (input.supplierId && !await db.prepare('SELECT 1 FROM suppliers WHERE id=?').bind(input.supplierId).first()) fail(400, 'SUPPLIER_INVALID', 'Yetkazib beruvchi topilmadi');
    try { await db.batch([db.prepare("INSERT INTO stock_receipts(supplier_id,received_on,reference,note,request_id,created_by) VALUES(?,?,?,?,?,?)").bind(input.supplierId, input.receivedOn, input.reference, input.note, input.requestId, me), ...putLines(db, 'request_id=?', input.requestId, input.items.map(i => ({ ...i, unitCost: i.unitCost ?? null })))]); }
    catch (error) { if (!String(error).includes('stock_receipts.request_id')) throw error; } // the same request twice at once
    const rid = (await found())!.id; await audit(db, me, 'inventory.receipt_draft', `receipt:${rid}`, { lines: input.items.length });
    return c.json(await receipt(db, rid, caps.has('cost')), 201);
  });
  app.put('/admin/inventory/receipts/:id', async c => {
    const caps = await needStock(c, 'receipts'), input = await parse(c, receiptInput.extend({ version: z.number().int() })), db = c.env.DB, rid = idFrom(c.req.param('id')), old = await receipt(db, rid, true);
    if (old.receipt.status !== 'draft') fail(409, 'DOCUMENT_CLOSED', 'Hujjat yopilgan va oʻzgarmaydi. Xatoni yangi hujjat bilan tuzating');
    if (old.receipt.version !== input.version) fail(409, 'STALE', 'Hujjat boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring');
    await receiptLines(db, input.items);
    // Somebody who may not see costs does not send them: what was entered before stays.
    const known = new Map((old.items as { productId: number; variantId: number; unitCost?: number | null }[]).map(i => [unitKey(i.productId, i.variantId), i.unitCost ?? null]));
    const [done] = await guarded(() => db.batch([
      db.prepare("UPDATE stock_receipts SET supplier_id=?,received_on=?,reference=?,note=?,version=version+1 WHERE id=? AND version=? AND status='draft'").bind(old.receipt.kind === 'return' ? old.receipt.supplierId : input.supplierId, input.receivedOn, input.reference, input.note, rid, input.version),
      // A lost race leaves the version different: then the lines stay as the winner wrote them.
      db.prepare('DELETE FROM stock_receipt_items WHERE receipt_id=? AND (SELECT version FROM stock_receipts WHERE id=?)=?').bind(rid, rid, input.version + 1),
      db.prepare("INSERT INTO stock_receipt_items(receipt_id,product_id,variant_id,quantity,unit_cost) SELECT ?,j.value->>'productId',j.value->>'variantId',j.value->>'quantity',j.value->>'unitCost' FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM stock_receipt_items WHERE receipt_id=?)").bind(rid, JSON.stringify(input.items.map(i => ({ ...i, unitCost: i.unitCost === undefined ? known.get(unitKey(i.productId, i.variantId)) ?? null : i.unitCost }))), rid),
    ]));
    if (!done.meta.changes) fail(409, 'STALE', 'Hujjat boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring');
    return c.json(await receipt(db, rid, caps.has('cost')));
  });
  /** Closes a draft: posting moves the stock (trigger receipt_post), once. A second press answers with the same document. */
  const close = async (db: D1Database, table: 'stock_receipts' | 'stock_counts', docId: number, version: number, status: 'posted' | 'cancelled', me: number) => {
    const now = await db.prepare(`SELECT status,version FROM ${table} WHERE id=?`).bind(docId).first<{ status: string; version: number }>(); if (!now) fail(404, 'NOT_FOUND', 'Hujjat topilmadi');
    if (now!.status === status) return false;
    if (now!.status !== 'draft') fail(409, 'DOCUMENT_CLOSED', 'Hujjat yopilgan va oʻzgarmaydi');
    const done = await guarded(() => db.prepare(`UPDATE ${table} SET status=?,posted_by=?,posted_at=CURRENT_TIMESTAMP,version=version+1 WHERE id=? AND version=? AND status='draft'`).bind(status, me, docId, version).run());
    if (!done.meta.changes) fail(409, 'STALE', 'Hujjat boshqa oynada oʻzgardi. Yangilab, qayta tekshiring');
    return true;
  };
  const closing = z.object({ version: z.number().int() }).strict();
  for (const [path, status] of [['post', 'posted'], ['cancel', 'cancelled']] as const) {
    app.post(`/admin/inventory/receipts/:id/${path}`, async c => {
      const caps = await needStock(c, 'receipts', ...(status === 'posted' ? ['post' as const] : [])), rid = idFrom(c.req.param('id')), me = c.get('admin').id, { version } = await parse(c, closing);
      if (await close(c.env.DB, 'stock_receipts', rid, version, status, me)) await audit(c.env.DB, me, `inventory.receipt_${path}`, `receipt:${rid}`);
      return c.json(await receipt(c.env.DB, rid, caps.has('cost')));
    });
    app.post(`/admin/inventory/counts/:id/${path}`, async c => {
      await needStock(c, 'view', 'adjust', ...(status === 'posted' ? ['post' as const] : [])); const cid = idFrom(c.req.param('id')), me = c.get('admin').id, { version } = await parse(c, closing);
      if (await close(c.env.DB, 'stock_counts', cid, version, status, me)) await audit(c.env.DB, me, `inventory.count_${path}`, `count:${cid}`);
      return c.json(await countDoc(c.env.DB, cid));
    });
  }
  /** Goods going back to the supplier: a draft with the costs of the original delivery; posting takes them off the stock. */
  app.post('/admin/inventory/receipts/:id/return', async c => {
    const caps = await needStock(c, 'receipts'), db = c.env.DB, me = c.get('admin').id, origin = await receipt(db, idFrom(c.req.param('id')), true);
    const input = await parse(c, z.object({ requestId: uuid, note: reason, receivedOn: date, items: z.array(z.object({ ...unit, quantity: count }).strict()).min(1).max(200).refine(uniqueUnits, 'Mahsulot ikki marta kiritilgan') }).strict());
    if (origin.receipt.kind !== 'receipt' || origin.receipt.status !== 'posted') fail(409, 'RETURN_NOT_ALLOWED', 'Faqat kirim qilingan hujjatdan qaytariladi');
    const lines = input.items.map(i => { const was = (origin.items as { productId: number; variantId: number; quantity: number; sentBack: number; unitCost?: number | null }[]).find(x => x.productId === i.productId && x.variantId === i.variantId); if (!was || i.quantity > was.quantity - was.sentBack) fail(409, 'RETURN_EXCEEDS', 'Qaytarilayotgan miqdor kirimdagidan koʻp'); return { ...i, unitCost: was!.unitCost ?? null }; });
    const found = () => db.prepare('SELECT id FROM stock_receipts WHERE request_id=?').bind(input.requestId).first<{ id: number }>();
    if (!await found()) { await db.batch([db.prepare("INSERT INTO stock_receipts(kind,origin_id,supplier_id,received_on,note,request_id,created_by) VALUES('return',?,?,?,?,?,?)").bind(origin.receipt.id, origin.receipt.supplierId, input.receivedOn, input.note, input.requestId, me), ...putLines(db, 'request_id=?', input.requestId, lines)]); await audit(db, me, 'inventory.supplier_return_draft', `receipt:${origin.receipt.id}`); }
    return c.json(await receipt(db, (await found())!.id, caps.has('cost')), 201);
  });

  // ---------- Stock count ----------
  const countDoc = async (db: D1Database, cid: number) => {
    const row = await db.prepare("SELECT k.id,k.status,k.note,k.version,k.created_at AS createdAt,k.posted_at AS postedAt,COALESCE(NULLIF(a.name,''),a.email) AS author,COALESCE(NULLIF(b.name,''),b.email) AS postedBy FROM stock_counts k JOIN admins a ON a.id=k.created_by LEFT JOIN admins b ON b.id=k.posted_by WHERE k.id=?").bind(cid).first<{ createdAt: string; postedAt: string | null; version: number; status: string }>(); if (!row) fail(404, 'NOT_FOUND', 'Hujjat topilmadi');
    const items = (await db.prepare('SELECT product_id AS productId,variant_id AS variantId,expected,counted FROM stock_count_items WHERE count_id=? ORDER BY id').bind(cid).all<{ productId: number; variantId: number; expected: number; counted: number }>()).results, names = await unitNames(db, items);
    return { count: { ...row!, createdAt: isoUtc(row!.createdAt), postedAt: isoUtc(row!.postedAt) }, items: items.map(i => ({ ...i, ...names.get(unitKey(i.productId, i.variantId)), difference: i.counted - i.expected })) };
  };
  /** `expected` is taken at this very moment and kept for lines whose number did not change since the last save. */
  const countLines = (db: D1Database, where: string, key: string | number, items: unknown[]) => db.prepare(`INSERT INTO stock_count_items(count_id,product_id,variant_id,expected,counted) SELECT (SELECT id FROM stock_counts WHERE ${where}),u.product_id,u.variant_id,MAX(0,COALESCE(j.value->>'expected',u.available+u.reserved-u.away)),j.value->>'counted' FROM json_each(?) j JOIN (${FULL}) u ON u.product_id=j.value->>'productId' AND u.variant_id=j.value->>'variantId'`).bind(key, JSON.stringify(items));
  app.get('/admin/inventory/counts', async c => { await needStock(c, 'view', 'adjust'); const page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit')), rows = (await c.env.DB.prepare("SELECT k.id,k.status,k.note,k.version,k.created_at AS createdAt,k.posted_at AS postedAt,COALESCE(NULLIF(a.name,''),a.email) AS author,(SELECT COUNT(*) FROM stock_count_items i WHERE i.count_id=k.id) AS lines,(SELECT COALESCE(SUM(counted-expected),0) FROM stock_count_items i WHERE i.count_id=k.id) AS difference FROM stock_counts k JOIN admins a ON a.id=k.created_by ORDER BY k.id DESC LIMIT ? OFFSET ?").bind(limit + 1, (page - 1) * limit).all<{ createdAt: string; postedAt: string | null }>()).results; return c.json({ counts: rows.slice(0, limit).map(r => ({ ...r, createdAt: isoUtc(r.createdAt), postedAt: isoUtc(r.postedAt) })), page, limit, more: rows.length > limit }); });
  app.get('/admin/inventory/counts/:id', async c => { await needStock(c, 'view', 'adjust'); return c.json(await countDoc(c.env.DB, idFrom(c.req.param('id')))); });
  app.post('/admin/inventory/counts', async c => {
    await needStock(c, 'view', 'adjust'); const input = await parse(c, countInput.extend({ requestId: uuid })), db = c.env.DB, me = c.get('admin').id, found = () => db.prepare('SELECT id FROM stock_counts WHERE request_id=?').bind(input.requestId).first<{ id: number }>();
    if (!await found()) { await receiptLines(db, input.items); await db.batch([db.prepare('INSERT INTO stock_counts(note,request_id,created_by) VALUES(?,?,?)').bind(input.note, input.requestId, me), countLines(db, 'request_id=?', input.requestId, input.items)]); }
    return c.json(await countDoc(db, (await found())!.id), 201);
  });
  app.put('/admin/inventory/counts/:id', async c => {
    await needStock(c, 'view', 'adjust'); const input = await parse(c, countInput.extend({ version: z.number().int() })), db = c.env.DB, cid = idFrom(c.req.param('id')), old = await countDoc(db, cid);
    if (old.count.status !== 'draft') fail(409, 'DOCUMENT_CLOSED', 'Hujjat yopilgan va oʻzgarmaydi'); if (old.count.version !== input.version) fail(409, 'STALE', 'Hujjat boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring');
    await receiptLines(db, input.items); const same = new Map(old.items.map(i => [`${unitKey(i.productId, i.variantId)}:${i.counted}`, i.expected]));
    const [done] = await guarded(() => db.batch([
      db.prepare("UPDATE stock_counts SET note=?,version=version+1 WHERE id=? AND version=? AND status='draft'").bind(input.note, cid, input.version),
      db.prepare('DELETE FROM stock_count_items WHERE count_id=? AND (SELECT version FROM stock_counts WHERE id=?)=?').bind(cid, cid, input.version + 1),
      countLines(db, 'id=? AND NOT EXISTS(SELECT 1 FROM stock_count_items x WHERE x.count_id=stock_counts.id)', cid, input.items.map(i => ({ ...i, expected: same.get(`${unitKey(i.productId, i.variantId)}:${i.counted}`) ?? null }))),
    ]));
    if (!done.meta.changes) fail(409, 'STALE', 'Hujjat boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring');
    return c.json(await countDoc(db, cid));
  });

  // ---------- Goods that came back from a customer (apart from the money: see POST /admin/orders/:id/returns) ----------
  const goodsBack = async (db: D1Database, orderId: number) => {
    const order = await db.prepare('SELECT id,status,payment_status AS paymentStatus FROM orders WHERE id=?').bind(orderId).first<{ status: string; paymentStatus: string }>(); if (!order) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi');
    const items = (await db.prepare("SELECT i.id AS orderItemId,i.name,i.quantity,(SELECT COALESCE(SUM(quantity),0) FROM order_return_items r WHERE r.order_item_id=i.id) AS refunded,(SELECT COALESCE(SUM(available),0) FROM stock_movements m WHERE m.order_item_id=i.id AND m.kind='RETURN') AS restocked,(SELECT COALESCE(SUM(damaged),0) FROM stock_movements m WHERE m.order_item_id=i.id AND m.kind='RETURN_DAMAGED') AS damaged FROM order_items i WHERE i.order_id=? ORDER BY i.id").bind(orderId).all<{ orderItemId: number; quantity: number; restocked: number; damaged: number }>()).results;
    return { order, items, allowed: order!.status === 'delivered' && items.some(i => i.restocked + i.damaged < i.quantity) };
  };
  app.get('/admin/inventory/orders/:id/goods', async c => { await needStock(c, 'view'); return c.json(await goodsBack(c.env.DB, idFrom(c.req.param('id')))); });
  app.post('/admin/inventory/orders/:id/goods', async c => {
    await needStock(c, 'view', 'adjust');
    const orderId = idFrom(c.req.param('id')), db = c.env.DB, me = c.get('admin').id, input = await parse(c, z.object({ requestId: uuid, reason, items: z.array(z.object({ orderItemId: id, quantity: count, condition: z.enum(['resell', 'damaged']) }).strict()).min(1).max(100).refine(l => new Set(l.map(i => i.orderItemId + i.condition)).size === l.length, 'Mahsulot ikki marta koʻrsatilgan') }).strict());
    await goodsBack(db, orderId);
    const rows = input.items.map(i => ({ i: i.orderItemId, k: i.condition === 'resell' ? 'RETURN' : 'RETURN_DAMAGED', a: i.condition === 'resell' ? i.quantity : 0, d: i.condition === 'damaged' ? i.quantity : 0, key: `goods:${input.requestId}:${i.orderItemId}:${i.condition}` }));
    const done = await guarded(() => db.prepare("INSERT INTO stock_movements(product_id,variant_id,kind,available,damaged,applied,order_id,order_item_id,reason,admin_id,idem_key) SELECT o.product_id,COALESCE(o.variant_id,0),j.value->>'k',j.value->>'a',j.value->>'d',1,?,o.id,?,?,j.value->>'key' FROM json_each(?) j JOIN order_items o ON o.id=j.value->>'i' AND o.order_id=? WHERE true ON CONFLICT(idem_key) DO NOTHING").bind(orderId, input.reason, me, JSON.stringify(rows), orderId).run());
    if (done.meta.changes) { await orderEvent(db, orderId, 'admin', me, 'goods_returned', { items: input.items }); await audit(db, me, 'inventory.goods_returned', `order:${orderId}`, { items: input.items, reason: input.reason }); }
    return c.json({ ...(await goodsBack(db, orderId)), duplicate: !done.meta.changes });
  });

  // ---------- Import and bulk edit ----------
  app.post('/admin/inventory/batch/preview', async c => { await needStock(c, 'view', 'adjust'); const { rows } = await parse(c, batchInput.strict()), plan = await planBatch(c.env.DB, rows); return c.json({ plan, changes: changed(plan).length, errors: plan.filter(r => r.error).length, token: await planToken(plan) }); });
  app.post('/admin/inventory/batch/apply', async c => {
    await needStock(c, 'view', 'adjust');
    const input = await parse(c, batchInput.extend({ token: z.string().regex(/^[a-f0-9]{32}$/), skipErrors: z.boolean(), reason, requestId: uuid }).strict()), db = c.env.DB, me = c.get('admin').id, done = `import:${input.requestId}`;
    if (await db.prepare("SELECT 1 FROM audit_log WHERE action='inventory.batch' AND target=?").bind(done).first()) return c.json({ ok: true, duplicate: true, changed: 0 });
    const plan = await planBatch(db, input.rows), rows = changed(plan), errors = plan.filter(r => r.error).length, token = await planToken(plan);
    if (token !== input.token) return c.json({ error: { code: 'PREVIEW_CHANGED', message: 'Narx yoki qoldiq shu orada oʻzgardi. Yangi koʻrinishni tekshirib, qayta tasdiqlang' }, plan, changes: rows.length, errors, token }, 409);
    if (errors && !input.skipErrors) fail(409, 'ROWS_INVALID', `${errors} ta satrda xato bor. Faylni tuzating yoki xato satrlarsiz davom eting`);
    if (!rows.length) fail(400, 'NOTHING_TO_SAVE', 'Oʻzgarish yoʻq');
    const stock = rows.filter(r => r.stock).map(r => ({ p: r.productId, v: r.variantId, n: r.stock![1] - r.stock![0] })), prices = rows.filter(r => r.price).map(r => ({ p: r.productId, v: r.variantId, n: r.price![1] })), simple = JSON.stringify(prices.filter(x => !x.v)), variants = JSON.stringify(prices.filter(x => x.v));
    const from = (key: string, value: string) => `(SELECT j.value->>'n' FROM json_each(?1) j WHERE j.value->>'${key}'=${value})`;
    // One transaction: either every row of the plan is in, or none.
    await guarded(() => db.batch([
      db.prepare('INSERT INTO audit_log(admin_id,action,target,detail) VALUES(?,\'inventory.batch\',?,?)').bind(me, done, JSON.stringify({ rows: rows.length, stock: stock.length, prices: prices.length, skipped: errors, reason: input.reason })),
      db.prepare("INSERT INTO stock_movements(product_id,variant_id,kind,available,applied,document,reason,admin_id,idem_key) SELECT j.value->>'p',j.value->>'v','ADJUST',j.value->>'n',1,?,?,?,?||':'||(j.value->>'p')||':'||(j.value->>'v') FROM json_each(?) j").bind(done, input.reason, me, done, JSON.stringify(stock)),
      db.prepare(`UPDATE products SET price=${from('p', 'products.id')},updated_at=CURRENT_TIMESTAMP WHERE id IN (SELECT j.value->>'p' FROM json_each(?1) j)`).bind(simple),
      db.prepare(`UPDATE product_variants SET price=${from('v', 'product_variants.id')},updated_at=CURRENT_TIMESTAMP WHERE id IN (SELECT j.value->>'v' FROM json_each(?1) j)`).bind(variants),
      // Sorting and older apps read products.price: the lowest active variant, as the product form keeps it.
      db.prepare("UPDATE products SET price=COALESCE((SELECT MIN(price) FROM product_variants v WHERE v.product_id=products.id AND v.active=1),price) WHERE id IN (SELECT j.value->>'p' FROM json_each(?1) j)").bind(variants),
    ]));
    return c.json({ ok: true, changed: rows.length, skipped: errors });
  });

  // ---------- Reservations and reconciliation ----------
  app.get('/admin/inventory/reservations', async c => { await needStock(c, 'view'); const rows = (await c.env.DB.prepare("SELECT r.order_id AS orderId,o.order_number AS orderNumber,o.status,o.payment_status AS paymentStatus,o.payment_method AS paymentMethod,r.created_at AS createdAt,r.expires_at AS expiresAt,(SELECT SUM(quantity) FROM order_items i WHERE i.order_id=o.id) AS units FROM stock_reservations r JOIN orders o ON o.id=r.order_id WHERE r.state='active' ORDER BY r.expires_at IS NULL,r.expires_at,r.order_id LIMIT 200").all<{ createdAt: string; expiresAt: string | null }>()).results; return c.json({ reservations: rows.map(r => ({ ...r, createdAt: isoUtc(r.createdAt), expiresAt: isoUtc(r.expiresAt) })) }); });
  app.post('/admin/inventory/reservations/expire', async c => { await needStock(c, 'view', 'adjust'); return c.json({ expired: await expireReservations(c.env, ctxOf(c), 50) }); });
  /** Compares the journal with what the shop really uses. Reads only; nothing is corrected silently. */
  app.get('/admin/inventory/reconcile', async c => {
    await needStock(c, 'view');
    const db = c.env.DB, [differences, open, stuck, late] = await Promise.all([
      db.prepare(`SELECT u.product_id AS productId,u.variant_id AS variantId,u.stock,COALESCE(m.available,0) AS journal,COALESCE(h.reserved,0) AS reserved,COALESCE(m.reserved,0) AS journalReserved,COALESCE(m.damaged,0) AS damaged FROM (SELECT id AS product_id,0 AS variant_id,stock FROM products UNION ALL SELECT product_id,id,stock FROM product_variants) u
        LEFT JOIN (SELECT product_id,variant_id,SUM(available) AS available,SUM(reserved) AS reserved,SUM(damaged) AS damaged FROM stock_movements GROUP BY product_id,variant_id) m ON m.product_id=u.product_id AND m.variant_id=u.variant_id LEFT JOIN (${HELD}) h ON h.product_id=u.product_id AND h.variant_id=u.variant_id
        WHERE u.stock!=COALESCE(m.available,0) OR COALESCE(h.reserved,0)!=COALESCE(m.reserved,0) OR COALESCE(m.damaged,0)<0 LIMIT 100`).all<{ productId: number; variantId: number }>().then(r => r.results),
      db.prepare("SELECT o.id AS orderId,o.order_number AS orderNumber,o.status,r.state FROM orders o LEFT JOIN stock_reservations r ON r.order_id=o.id WHERE (o.status IN ('new','confirmed','preparing','shipped') AND r.state IS NOT 'active') OR (r.state='active' AND o.status IN ('delivered','cancelled')) LIMIT 100").all().then(r => r.results),
      // Money went back, the goods never left: the units stay held until somebody decides.
      db.prepare("SELECT o.id AS orderId,o.order_number AS orderNumber,o.status,EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id) AS manualPayment FROM orders o WHERE o.payment_status='refunded' AND o.status IN ('new','confirmed','preparing','shipped') ORDER BY o.id DESC LIMIT 100").all<{ manualPayment: number }>().then(r => r.results.map(x => ({ ...x, manualPayment: !!x.manualPayment }))),
      db.prepare("SELECT o.id AS orderId,o.order_number AS orderNumber,t.provider,t.amount FROM payment_transactions t JOIN orders o ON o.id=t.order_id WHERE t.state='performed' AND o.status='cancelled' LIMIT 100").all().then(r => r.results),
    ]);
    const names = await unitNames(db, differences);
    return c.json({ ok: !differences.length && !open.length && !late.length, differences: differences.map(d => ({ ...d, name: names.get(unitKey(d.productId, d.variantId))?.name })), reservations: open, refundedHeld: stuck, paidCancelled: late });
  });

  // ---------- Owner's settings ----------
  app.get('/admin/inventory/settings', async c => { ownerOnly(c); const db = c.env.DB, policy = await latestInventoryPolicy(db), staff = (await db.prepare("SELECT a.id,a.email,a.name,COALESCE(x.caps,'[]') AS caps FROM admins a LEFT JOIN inventory_access x ON x.admin_id=a.id WHERE a.role='manager' AND a.active=1 ORDER BY a.id").all<{ caps: string }>()).results; return c.json({ policy, policyUsable: approvedFor(c.env, policy), builtInLow: LOW_STOCK, staff: staff.map(s => ({ ...s, caps: JSON.parse(s.caps) })) }); });
  app.put('/admin/inventory/policy', async c => {
    ownerOnly(c); const { config, approved, baseVersion } = await parse(c, z.object({ config: inventoryPolicySchema, approved: z.boolean(), baseVersion: z.number().int().min(0) }).strict()), me = c.get('admin').id;
    const row = await c.env.DB.prepare('INSERT INTO inventory_policy(config,source,created_by) SELECT ?,?,? WHERE COALESCE((SELECT MAX(version) FROM inventory_policy),0)=? RETURNING version').bind(JSON.stringify(config), approved ? 'owner' : 'test', me, baseVersion).first<{ version: number }>(); if (!row) fail(409, 'STALE', 'Siyosat boshqa oynada oʻzgardi. Yangilab, qayta urinib koʻring');
    await audit(c.env.DB, me, 'inventory.policy', `inventory-policy:${row!.version}`, { approved, config }); return c.json({ policy: await latestInventoryPolicy(c.env.DB) });
  });
  app.put('/admin/inventory/access/:id', async c => {
    ownerOnly(c); const aid = idFrom(c.req.param('id')), me = c.get('admin').id, { caps } = await parse(c, z.object({ caps: z.array(z.enum(STOCK_CAPS)).refine(l => new Set(l).size === l.length) }).strict());
    if (!await c.env.DB.prepare("SELECT 1 FROM admins WHERE id=? AND role='manager'").bind(aid).first()) fail(404, 'NOT_FOUND', 'Menejer topilmadi'); if (caps.length && !caps.includes('view')) fail(400, 'VIEW_REQUIRED', 'Avval «Omborni koʻrish» ruxsatini bering');
    await c.env.DB.prepare('INSERT INTO inventory_access(admin_id,caps,updated_by) VALUES(?,?,?) ON CONFLICT(admin_id) DO UPDATE SET caps=excluded.caps,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP').bind(aid, JSON.stringify(caps), me).run(); await audit(c.env.DB, me, 'inventory.access', `admin:${aid}`, { caps }); return c.json({ caps });
  });
}
