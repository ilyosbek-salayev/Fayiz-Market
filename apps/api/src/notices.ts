// Notification centre (V2.0 Phase 12, flag `notification_center`): one list per person with a read state kept on the server, so
// two sessions always agree. Rows are written by push.ts from the order events that already existed; who gets what is unchanged.
//
//  • One business event = one row per recipient: the key is the kind, the order and the number of that event in `order_events`
//    (or the message). A repeated call finds the key taken; a second real event (another courier declines) has another number.
//  • The internal row and the phone push are separate results (`customer_notices.push`, `push_deliveries`).
//  • A row is only a pointer: the order or case it opens checks the rights again. No address, coordinates or message text here.
import { z } from 'zod';
import type { App, Bindings, Customer, Staff } from './lib';
import { fail, parse } from './lib';
import { limitFrom, pageFrom } from './http';
import { requireFeature } from './features';
import { liveFlag } from './live';
import { crmCaps } from './crm';
import { isoUtc } from './commerce';

/** The feed runs along the row ids (newest first), so a page reads a page. `+` keeps SQLite from the audience index: it would
 *  read every staff notice ever written and sort them. Couriers have their own index (audience, recipient, id).
 *  Case notices reach only staff with the «cases» right (crm_access); couriers see only their own rows. */
export async function noticeScope(c: { env: Bindings; get: (k: 'admin') => Staff }): Promise<{ sql: string; binds: number[] }> {
  const me = c.get('admin');
  if (me.role === 'courier') return { sql: "n.audience='courier' AND n.recipient_id=?", binds: [me.id] };
  const cases = me.role === 'owner' || !(await liveFlag(c.env, 'chat')) || (await crmCaps(c)).has('cases');
  return { sql: `+n.audience='staff'${cases ? '' : ' AND n.case_id IS NULL'}`, binds: [] };
}
/** Unread = after the person's mark and not opened one by one. Someone hired later starts with what came after that day. */
const UNREAD = `n.id>COALESCE((SELECT upto_id FROM notification_marks WHERE admin_id=?),(SELECT o.id FROM notifications o WHERE o.created_at<(SELECT created_at FROM admins WHERE id=?) ORDER BY o.created_at DESC,o.id DESC LIMIT 1),0)
  AND NOT EXISTS(SELECT 1 FROM notification_reads r WHERE r.admin_id=? AND r.notification_id=n.id)`;
export const newestNotice = (db: D1Database, scope: { sql: string; binds: number[] }) => db.prepare(`SELECT COALESCE((SELECT n.id FROM notifications n WHERE ${scope.sql} ORDER BY n.id DESC LIMIT 1),0) AS v`).bind(...scope.binds);
export const unreadNotices = (db: D1Database, me: number, scope: { sql: string; binds: number[] }) =>
  db.prepare(`SELECT COUNT(*) AS v FROM (SELECT 1 FROM notifications n WHERE ${scope.sql} AND ${UNREAD} LIMIT 100)`).bind(...scope.binds, me, me, me);

const readInput = z.union([z.object({ id: z.number().int().positive() }).strict(), z.object({ upTo: z.number().int().positive() }).strict()]);
type Row = { id: number; createdAt: string; read: number };
const view = <T extends Row>(r: T) => ({ ...r, read: !!r.read, createdAt: isoUtc(r.createdAt) });

export function registerNotices(app: App) {
  const on = requireFeature('notification_center');
  // ---------- Staff and couriers ----------
  app.get('/admin/notifications/feed', on, async c => {
    const me = c.get('admin').id, db = c.env.DB, scope = await noticeScope(c), page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit')), only = c.req.query('filter') === 'unread';
    const [rows, total, unread] = await db.batch([
      db.prepare(`SELECT n.id,n.kind,n.title,n.body,n.order_id AS orderId,n.case_id AS caseId,n.created_at AS createdAt,NOT (${UNREAD}) AS read FROM notifications n WHERE ${scope.sql}${only ? ` AND ${UNREAD}` : ''} ORDER BY n.id DESC LIMIT ? OFFSET ?`).bind(me, me, me, ...scope.binds, ...(only ? [me, me, me] : []), limit, (page - 1) * limit),
      db.prepare(`SELECT COUNT(*) AS v FROM notifications n WHERE ${scope.sql}${only ? ` AND ${UNREAD}` : ''}`).bind(...scope.binds, ...(only ? [me, me, me] : [])),
      unreadNotices(db, me, scope),
    ]);
    const n = (r: D1Result) => (r.results[0] as { v: number }).v;
    return c.json({ notifications: (rows.results as Row[]).map(view), page, limit, total: n(total), unread: n(unread) });
  });
  app.post('/admin/notifications/read', on, async c => {
    const me = c.get('admin').id, db = c.env.DB, scope = await noticeScope(c), input = await parse(c, readInput);
    if ('id' in input) {
      if (!await db.prepare(`SELECT 1 FROM notifications n WHERE n.id=? AND ${scope.sql}`).bind(input.id, ...scope.binds).first()) fail(404, 'NOT_FOUND', 'Xabar topilmadi');
      await db.prepare('INSERT INTO notification_reads(admin_id,notification_id) VALUES(?,?) ON CONFLICT DO NOTHING').bind(me, input.id).run();
    } else await db.batch([
      // Never beyond what exists: an invented number must not hide tomorrow's orders.
      db.prepare('INSERT INTO notification_marks(admin_id,upto_id) SELECT ?1,MIN(?2,COALESCE(MAX(id),0)) FROM notifications WHERE true ON CONFLICT(admin_id) DO UPDATE SET upto_id=MAX(upto_id,excluded.upto_id)').bind(me, input.upTo),
      db.prepare('DELETE FROM notification_reads WHERE admin_id=?1 AND notification_id<=(SELECT upto_id FROM notification_marks WHERE admin_id=?1)').bind(me),
    ]);
    return c.json({ unread: (await unreadNotices(db, me, scope).first<{ v: number }>())!.v });
  });

  // ---------- Customer ----------
  const customerOf = (c: { get: (k: 'customer') => Customer }): Customer => { const me = c.get('customer') as Customer | undefined; if (!me) fail(401, 'UNAUTHORIZED', 'Avval tizimga kiring'); return me!; };
  const unreadOf = (db: D1Database, id: number) => db.prepare('SELECT COUNT(*) AS v FROM (SELECT 1 FROM customer_notices WHERE customer_id=? AND read_at IS NULL LIMIT 100)').bind(id);
  app.get('/customer/notices', async (c, next) => { customerOf(c); await next(); }, on, async c => {
    const me = customerOf(c).id, db = c.env.DB, page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit'));
    const [rows, total, unread] = await db.batch([
      db.prepare('SELECT n.id,n.kind,n.title,n.body,n.order_id AS orderId,o.order_number AS orderNumber,n.case_id AS caseId,n.created_at AS createdAt,n.read_at IS NOT NULL AS read FROM customer_notices n LEFT JOIN orders o ON o.id=n.order_id WHERE n.customer_id=? ORDER BY n.id DESC LIMIT ? OFFSET ?').bind(me, limit, (page - 1) * limit),
      db.prepare('SELECT COUNT(*) AS v FROM customer_notices WHERE customer_id=?').bind(me), unreadOf(db, me),
    ]);
    c.header('Cache-Control', 'no-store');
    return c.json({ notices: (rows.results as Row[]).map(view), page, limit, total: (total.results[0] as { v: number }).v, unread: (unread.results[0] as { v: number }).v });
  });
  app.post('/customer/notices/read', async (c, next) => { customerOf(c); await next(); }, on, async c => {
    const me = customerOf(c).id, db = c.env.DB, input = await parse(c, readInput);
    const done = await db.prepare(`UPDATE customer_notices SET read_at=CURRENT_TIMESTAMP WHERE customer_id=? AND read_at IS NULL AND ${'id' in input ? 'id=?' : 'id<=?'}`).bind(me, 'id' in input ? input.id : input.upTo).run();
    if ('id' in input && !done.meta.changes && !await db.prepare('SELECT 1 FROM customer_notices WHERE id=? AND customer_id=?').bind(input.id, me).first()) fail(404, 'NOT_FOUND', 'Xabar topilmadi');
    return c.json({ unread: (await unreadOf(db, me).first<{ v: number }>())!.v });
  });
}
