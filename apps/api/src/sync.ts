// Dashboard sync: one cheap call that tells an app whether anything changed and what the badges should show.
//   version      = newest order event the caller may see (orders, statuses, payments, deliveries)
//   latestNotice = newest notification in the caller's feed
//   counters     = server-side badge numbers (never computed from local app state)
import type { Hono } from 'hono';
import { fail, idFrom, staffOnly, type Env } from './lib';
import { liveFlag } from './live';
import { noticeScope, unreadNotices } from './notices';

export function registerSync(app: Hono<Env>) {
  app.get('/admin/sync', async c => {
    const me = c.get('admin'), db = c.env.DB;
    // Phase 12: the unread number of the notification centre; absent while the flag is off.
    const scope = await noticeScope(c), centre = await liveFlag(c.env, 'notification_center'), extra = centre ? [unreadNotices(db, me.id, scope)] : [];
    const notices = (r: D1Result | undefined) => (r ? { notices: (r.results[0] as { v: number }).v } : {});
    if (me.role === 'courier') {
      const [v, n, k, u] = await db.batch([
        db.prepare('SELECT COALESCE(MAX(e.id),0) AS v FROM order_events e JOIN deliveries d ON d.order_id=e.order_id WHERE d.courier_id=?').bind(me.id),
        db.prepare("SELECT COALESCE(MAX(id),0) AS v FROM notifications WHERE audience='courier' AND recipient_id=?").bind(me.id),
        db.prepare("SELECT SUM(status='assigned') AS assigned, SUM(status IN ('accepted','picked_up','on_the_way','arrived')) AS active FROM deliveries WHERE courier_id=?").bind(me.id), ...extra,
      ]);
      const row = (k.results[0] || {}) as { assigned: number | null; active: number | null };
      return c.json({ version: (v.results[0] as { v: number }).v, latestNotice: (n.results[0] as { v: number }).v, counters: { assigned: row.assigned || 0, active: row.active || 0, ...notices(u) } });
    }
    const [v, n, k, u] = await db.batch([
      db.prepare('SELECT COALESCE(MAX(id),0) AS v FROM order_events'),
      db.prepare(`SELECT COALESCE(MAX(id),0) AS v FROM notifications n WHERE ${scope.sql}`),
      db.prepare(`SELECT
          (SELECT COUNT(*) FROM orders WHERE status='new') AS pending,
          (SELECT COUNT(*) FROM orders o WHERE o.status='new' AND NOT EXISTS (SELECT 1 FROM order_views v WHERE v.admin_id=? AND v.order_id=o.id)) AS unread,
          (SELECT COUNT(*) FROM orders WHERE status='delivered' AND payment_status IN ('pending','verifying','failed')) AS awaitingPayment`).bind(me.id), ...extra,
    ]);
    return c.json({ version: (v.results[0] as { v: number }).v, latestNotice: (n.results[0] as { v: number }).v, counters: { ...(k.results[0] as object), ...notices(u) } });
  });

  // Opening an order marks it seen for this person on every device; it stays «pending» until it is confirmed.
  app.post('/admin/orders/:id/view', async c => {
    staffOnly(c);
    const id = idFrom(c.req.param('id'));
    const res = await c.env.DB.prepare('INSERT INTO order_views(admin_id,order_id) SELECT ?,id FROM orders WHERE id=? ON CONFLICT(admin_id,order_id) DO NOTHING').bind(c.get('admin').id, id).run();
    if (!res.meta.changes && !(await c.env.DB.prepare('SELECT 1 FROM orders WHERE id=?').bind(id).first())) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi');
    return c.json({ ok: true });
  });
}
