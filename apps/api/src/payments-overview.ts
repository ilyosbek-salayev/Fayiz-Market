// «Toʻlovlar» for the shop owner (V2.0 Phase 13, flag `online_payments`): one plain state per way to pay, and the payments a person
// has to look at. Owner only, reading and writing. No credential value, only whether it is there. Nothing here moves money.
import { z } from 'zod';
import type { App, Bindings } from './lib';
import { audit, fail, idFrom, isProduction, ownerOnly, parse, settingsMap } from './lib';
import { isoUtc } from './commerce';
import { requireFeature } from './features';
import { limitFrom, pageFrom } from './http';
import { onlineReady, PAYMENT_LABELS, paymeKey } from './payments';
import { smsReady, smsStatus } from './otp';

/** on = customers use it · tested = only our own check with a mock or sandbox passed · setup / off / check. */
export type MethodState = 'on' | 'tested' | 'setup' | 'off' | 'check';
type Check = { ok: boolean; at: string } | null;
export function onlineState(configured: boolean, enabled: boolean, offered: boolean, live: boolean, check: Check): { state: MethodState; hint: string } {
  if (!configured) return { state: 'setup', hint: 'Shartnoma va kalitlar kiritilmagan' };
  if (check && !check.ok) return { state: 'check', hint: 'Oxirgi tekshiruv oʻtmadi. Kalitlarni qayta kiriting va tekshiring' };
  if (!enabled) return check ? { state: 'tested', hint: 'Ichki tekshiruv oʻtgan, mijozlarga hali koʻrinmaydi' } : { state: 'off', hint: 'Kalitlar bor. Avval «Tekshirish», keyin yoqish mumkin' };
  if (!offered) return { state: 'off', hint: live ? 'Yoqilgan, lekin onlayn toʻlov hali ishga tushirilmagan' : 'Sinov rejimida: mijozlarga koʻrinmaydi' };
  return live ? { state: 'on', hint: 'Mijozlar shu usulda toʻlay oladi' } : { state: 'tested', hint: 'Sinov rejimi: bu haqiqiy pul emas' };
}
/** A started payment nobody finished: Payme gives up after 12 hours, Click has no written limit. */
const STUCK = "t.state='created' AND COALESCE(t.provider_time,t.created_ms)<(strftime('%s','now')-43200)*1000";

async function reviews(db: D1Database) {
  const stored = (await db.prepare(`SELECT r.id,r.kind,r.created_at AS at,o.id AS orderId,o.order_number AS orderNumber,o.status,o.total,COALESCE(t.provider,o.payment_method) AS provider,t.provider_txn_id AS providerTxnId
    FROM payment_reviews r JOIN orders o ON o.id=r.order_id LEFT JOIN payment_transactions t ON t.id=r.txn_id WHERE r.resolved_at IS NULL ORDER BY r.id DESC LIMIT 100`).all<{ at: string }>()).results;
  const stuck = (await db.prepare(`SELECT NULL AS id,'unfinished' AS kind,datetime(t.created_ms/1000,'unixepoch') AS at,o.id AS orderId,o.order_number AS orderNumber,o.status,o.total,t.provider,t.provider_txn_id AS providerTxnId
    FROM payment_transactions t JOIN orders o ON o.id=t.order_id WHERE ${STUCK} ORDER BY t.id DESC LIMIT 100`).all<{ at: string }>()).results;
  return [...stored, ...stuck].map(r => ({ ...r, at: isoUtc(r.at) }));
}

export function registerPaymentsOverview(app: App) {
  const on = requireFeature('online_payments');
  app.get('/admin/payments/overview', on, async c => {
    ownerOnly(c);
    const db = c.env.DB, env = c.env as Bindings, s = await settingsMap(db);
    const checks = (await db.prepare("SELECT target,action,created_at AS at FROM audit_log WHERE id IN (SELECT MAX(id) FROM audit_log WHERE action IN ('integration.test_ok','integration.test_failed') AND target IN ('payme','click','sms') GROUP BY target)").all<{ target: string; action: string; at: string }>()).results;
    const check = (k: string): Check => { const x = checks.find(v => v.target === k); return x ? { ok: x.action === 'integration.test_ok', at: isoUtc(x.at)! } : null; };
    const plain = (key: 'cash' | 'card_terminal' | 'bank_transfer') => ((s[`payment_${key}`] ?? (key === 'cash' ? '1' : '0')) === '1' ? { state: 'on' as const, hint: 'Pul olingach xodim qayd etadi' } : { state: 'off' as const, hint: 'Checkoutda koʻrinmaydi' });
    const payme = onlineState(/^[0-9a-f]{24}$/i.test(s.payme_merchant_id || '') && !!paymeKey(env, s), s.payme_enabled === '1', onlineReady.payme(env, s), s.payme_mode === 'production' && isProduction(env), check('payme')); // only the live shop can take real money
    const click = onlineState(/^\d{1,12}$/.test(s.click_service_id || '') && /^\d{1,12}$/.test(s.click_merchant_id || '') && !!env.CLICK_SECRET_KEY, s.click_enabled === '1', onlineReady.click(env, s), isProduction(env), check('click'));
    const sms = smsStatus(env), smsView = !sms.configured ? { state: sms.devEcho ? 'tested' as const : 'setup' as const, hint: sms.devEcho ? 'Lokal sinov: SMS yuborilmaydi, kod ekranda chiqadi' : 'SMS provayderi va joʻnatuvchi nomi tanlanmagan' } : check('sms') && !check('sms')!.ok ? { state: 'check' as const, hint: 'Oxirgi tekshiruv oʻtmadi' } : await smsReady(env) && isProduction(env) ? { state: 'on' as const, hint: 'Mijozlar SMS kod bilan kira oladi' } : { state: 'off' as const, hint: 'Sozlangan, hali yoqilmagan' };
    const test = (await db.prepare("SELECT COUNT(*) AS n,COALESCE(SUM(amount),0) AS amount FROM payment_transactions WHERE mode='test' AND state='performed'").first<{ n: number; amount: number }>())!;
    return c.json({
      methods: [...(['cash', 'card_terminal', 'bank_transfer'] as const).map(k => ({ key: k, label: PAYMENT_LABELS[k], online: false, ...plain(k) })), { key: 'payme', label: 'Payme', online: true, ...payme }, { key: 'click', label: 'Click', online: true, ...click }],
      sms: smsView, reviews: await reviews(db), test,
    });
  });
  app.get('/admin/payments/reviews', on, async c => {
    ownerOnly(c);
    const page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit'));
    const rows = (await c.env.DB.prepare("SELECT r.id,r.kind,r.note,r.created_at AS at,r.resolved_at AS resolvedAt,o.id AS orderId,o.order_number AS orderNumber,COALESCE(NULLIF(a.name,''),a.email) AS resolvedBy FROM payment_reviews r JOIN orders o ON o.id=r.order_id LEFT JOIN admins a ON a.id=r.resolved_by WHERE r.resolved_at IS NOT NULL ORDER BY r.resolved_at DESC,r.id DESC LIMIT ? OFFSET ?").bind(limit, (page - 1) * limit).all<{ at: string; resolvedAt: string }>()).results;
    return c.json({ reviews: rows.map(r => ({ ...r, at: isoUtc(r.at), resolvedAt: isoUtc(r.resolvedAt) })), page, limit });
  });
  /** The owner looked in the provider's cabinet and writes down what was found. The payment and the order stay as they are. */
  app.post('/admin/payments/reviews/:id/resolve', on, async c => {
    ownerOnly(c);
    const id = idFrom(c.req.param('id')), me = c.get('admin').id, { note } = await parse(c, z.object({ note: z.string().trim().min(5, 'Nima aniqlanganini yozing').max(300) }).strict());
    const row = await c.env.DB.prepare('UPDATE payment_reviews SET resolved_at=CURRENT_TIMESTAMP,resolved_by=?,note=? WHERE id=? AND resolved_at IS NULL RETURNING order_id AS orderId').bind(me, note, id).first<{ orderId: number }>();
    if (!row) fail(409, 'ALREADY_RESOLVED', 'Bu holat allaqachon yopilgan');
    await audit(c.env.DB, me, 'payment.review_closed', `order:${row!.orderId}`, { review: id });
    return c.json({ ok: true });
  });
}
