// Customer ↔ shop messages (V2.0 Phase 12, flag `chat`, needs `crm`). A conversation is a Phase 09 case (`crm_cases`): the same
// list, rights («cases»), statuses, assignment and closing rule. Only the messages themselves are new (`case_messages`).
//
//  • A customer sees only cases they opened themselves, and never the staff's own comments, names or assignment.
//  • Staff answer; they do not start a conversation. A closed case takes no more messages (trigger); staff may reopen it.
//  • Text only, 1000 characters, limited in frequency. A repeated send (`sendKey` made on the device) is the same message.
//  • OPEN (owner): who answers and when, how long messages are kept, phone push for messages. Until then: preview only, no push.
import { z } from 'zod';
import type { App, Bindings, Customer } from './lib';
import { audit, fail, idFrom, limitOr429, parse } from './lib';
import { limitFrom, pageFrom, ctxOf } from './http';
import { requireFeature } from './features';
import { isoUtc } from './commerce';
import { needCap, plainText } from './crm';
import { notify, pushCustomer } from './push';

const sendKey = z.string().regex(/^[A-Za-z0-9-]{16,64}$/), messageInput = z.object({ body: plainText(1, 1000), sendKey }).strict(), readInput = z.object({ upTo: z.number().int().positive() }).strict();
const openInput = z.object({ kind: z.enum(['question', 'complaint', 'return', 'other']), orderId: z.number().int().positive().optional(), body: plainText(1, 1000), sendKey }).strict();
const MAX_OPEN = 10, PAGE = 50;
type CaseRow = { id: number; status: string; customer_id: number | null; order_id: number | null; origin: string; order_number: string | null };
type Message = { id: number; author: 'customer' | 'staff'; body: string; createdAt: string; name?: string };

/** The newest messages, or the ones before / after an id; always oldest first. */
async function messages(db: D1Database, caseId: number, q: (k: string) => string | undefined, names: boolean) {
  const before = Number(q('before')) || 0, after = Number(q('after')) || 0;
  const rows = (await db.prepare(`SELECT m.id,m.author,m.body,m.created_at AS createdAt${names ? ",COALESCE(NULLIF(a.name,''),a.email) AS name" : ''} FROM case_messages m LEFT JOIN admins a ON a.id=m.admin_id
    WHERE m.case_id=? AND m.id>? AND (?=0 OR m.id<?) ORDER BY m.id ${after ? 'ASC' : 'DESC'} LIMIT ?`).bind(caseId, after, before, before, PAGE + 1).all<Message>()).results;
  const more = rows.length > PAGE, list = rows.slice(0, PAGE); if (!after) list.reverse();
  return { messages: list.map(m => ({ ...m, createdAt: isoUtc(m.createdAt) })), more };
}
/** Stores a message once. null = this very message is already stored. */
async function store(db: D1Database, caseId: number, author: 'customer' | 'staff', adminId: number | null, body: string, key: string) {
  try {
    const [row] = await db.batch([
      db.prepare('INSERT INTO case_messages(case_id,author,admin_id,body,send_key) VALUES(?,?,?,?,?) ON CONFLICT(send_key) DO NOTHING RETURNING id').bind(caseId, author, adminId, body, key),
      db.prepare('UPDATE crm_cases SET updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(caseId),
    ]);
    return (row.results[0] as { id: number } | undefined)?.id ?? null;
  } catch (e) { if (String(e).includes('CASE_CLOSED')) fail(409, 'CASE_CLOSED', 'Bu murojaat yopilgan. Yangi murojaat yozing'); throw e; }
}

export function registerCaseMessages(app: App) {
  const on = requireFeature('chat');
  const customerOf = (c: { get: (k: 'customer') => Customer }): Customer => { const me = c.get('customer') as Customer | undefined; if (!me) fail(401, 'UNAUTHORIZED', 'Avval tizimga kiring'); return me!; };

  // ---------- Customer ----------
  app.use('/customer/cases', async (c, next) => { customerOf(c); await next(); }, on); app.use('/customer/cases/*', async (c, next) => { customerOf(c); await next(); }, on);
  /** Somebody else's case and a missing one look the same. */
  const ownCase = async (env: Bindings, me: number, raw: string) => {
    const row = await env.DB.prepare("SELECT k.id,k.status,k.customer_id,k.order_id,k.origin,o.order_number FROM crm_cases k LEFT JOIN orders o ON o.id=k.order_id WHERE k.id=? AND k.customer_id=? AND k.origin='customer'").bind(idFrom(raw), me).first<CaseRow>();
    if (!row) fail(404, 'NOT_FOUND', 'Murojaat topilmadi');
    return row!;
  };
  const VIEW = `k.id,k.kind,k.subject,k.status,k.order_id AS orderId,o.order_number AS orderNumber,k.created_at AS createdAt,k.updated_at AS updatedAt,k.closed_at AS closedAt,
    (SELECT COUNT(*) FROM case_messages m WHERE m.case_id=k.id AND m.author='staff' AND m.id>k.customer_read_id) AS unread`;
  type View = { createdAt: string; updatedAt: string; closedAt: string | null }; const view = <T extends View>(r: T) => ({ ...r, createdAt: isoUtc(r.createdAt), updatedAt: isoUtc(r.updatedAt), closedAt: isoUtc(r.closedAt) });
  const oneView = async (db: D1Database, id: number) => view((await db.prepare(`SELECT ${VIEW} FROM crm_cases k LEFT JOIN orders o ON o.id=k.order_id WHERE k.id=?`).bind(id).first<View & { id: number }>())!);
  app.get('/customer/cases', async c => {
    const me = customerOf(c).id, db = c.env.DB, page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit'));
    const [rows, total] = await db.batch([
      db.prepare(`SELECT ${VIEW} FROM crm_cases k LEFT JOIN orders o ON o.id=k.order_id WHERE k.customer_id=? AND k.origin='customer' ORDER BY k.status='closed',k.updated_at DESC,k.id DESC LIMIT ? OFFSET ?`).bind(me, limit, (page - 1) * limit),
      db.prepare("SELECT COUNT(*) AS v FROM crm_cases WHERE customer_id=? AND origin='customer'").bind(me),
    ]);
    c.header('Cache-Control', 'no-store');
    return c.json({ cases: (rows.results as View[]).map(view), page, limit, total: (total.results[0] as { v: number }).v });
  });
  app.post('/customer/cases', async c => {
    const me = customerOf(c).id, db = c.env.DB, input = await parse(c, openInput), key = `c${me}:${input.sendKey}`;
    const known = () => db.prepare('SELECT case_id AS id FROM case_messages WHERE send_key=?').bind(key).first<{ id: number }>(), again = await known(); if (again) return c.json({ case: await oneView(db, again.id) });
    if (input.orderId && !await db.prepare('SELECT 1 FROM orders WHERE id=? AND customer_id=?').bind(input.orderId, me).first()) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi');
    await limitOr429(db, `case-open:${me}`, 5, 3600);
    if ((await db.prepare("SELECT COUNT(*) AS n FROM crm_cases WHERE customer_id=? AND origin='customer' AND status!='closed'").bind(me).first<{ n: number }>())!.n >= MAX_OPEN) fail(409, 'TOO_MANY_OPEN', 'Ochiq murojaatlaringiz koʻp. Yangi savolni ulardan biriga yozing');
    const subject = input.body.replace(/\s+/g, ' ').slice(0, 80);
    // `created_by` cannot be empty (0013): it names the responsible owner, `origin` says who really opened it.
    const [, first] = await db.batch([
      db.prepare("INSERT INTO crm_cases(customer_id,order_id,kind,subject,created_by,origin) SELECT ?,?,?,?,(SELECT id FROM admins WHERE role='owner' ORDER BY active DESC,id LIMIT 1),'customer' WHERE NOT EXISTS(SELECT 1 FROM case_messages WHERE send_key=?)").bind(me, input.orderId ?? null, input.kind, subject, key),
      db.prepare("INSERT INTO case_messages(case_id,author,body,send_key) SELECT last_insert_rowid(),'customer',?,? WHERE changes()>0 RETURNING id,case_id").bind(input.body, key),
    ]);
    const row = first.results[0] as { id: number; case_id: number } | undefined, id = row?.case_id ?? (await known())!.id, made = await oneView(db, id);
    if (row) await notify(c.env, ctxOf(c), { audience: 'staff', caseId: id, orderId: null, kind: 'case_opened', key: `case:${row.id}`, push: false, title: 'Yangi murojaat', body: (made as unknown as { orderNumber: string | null }).orderNumber || 'Mijoz doʻkonga yozdi' });
    return c.json({ case: made }, row ? 201 : 200);
  });
  app.get('/customer/cases/:id', async c => { const row = await ownCase(c.env, customerOf(c).id, c.req.param('id')); c.header('Cache-Control', 'no-store'); return c.json({ case: await oneView(c.env.DB, row.id), ...(await messages(c.env.DB, row.id, k => c.req.query(k), false)) }); });
  app.post('/customer/cases/:id/messages', async c => {
    const me = customerOf(c).id, db = c.env.DB, input = await parse(c, messageInput), row = await ownCase(c.env, me, c.req.param('id')), key = `c${me}:${input.sendKey}`;
    if (await db.prepare('SELECT 1 FROM case_messages WHERE send_key=? AND case_id=?').bind(key, row.id).first()) return c.json({ ok: true, duplicate: true });
    await limitOr429(db, `case-msg:${me}`, 20, 600, 'Juda koʻp xabar. Birozdan keyin yozing.');
    const id = await store(db, row.id, 'customer', null, input.body, key);
    if (id) await notify(c.env, ctxOf(c), { audience: 'staff', caseId: row.id, orderId: null, kind: 'case_message', key: `case:${id}`, push: false, title: 'Murojaatga yangi xabar', body: row.order_number || 'Mijoz javob yozdi' });
    return c.json({ ok: true, id, duplicate: !id }, id ? 201 : 200);
  });
  app.post('/customer/cases/:id/read', async c => {
    const me = customerOf(c).id, db = c.env.DB, { upTo } = await parse(c, readInput), row = await ownCase(c.env, me, c.req.param('id'));
    await db.batch([
      db.prepare('UPDATE crm_cases SET customer_read_id=MAX(customer_read_id,COALESCE((SELECT MAX(id) FROM case_messages WHERE case_id=?1 AND id<=?2),0)) WHERE id=?1').bind(row.id, upTo),
      db.prepare('UPDATE customer_notices SET read_at=CURRENT_TIMESTAMP WHERE customer_id=? AND case_id=? AND read_at IS NULL').bind(me, row.id),
    ]);
    return c.json({ ok: true });
  });

  // ---------- Staff with the «cases» right (the /admin/crm/* guards of crm.ts run first) ----------
  const staffCase = async (db: D1Database, raw: string) => { const row = await db.prepare('SELECT k.id,k.status,k.customer_id,k.order_id,k.origin,o.order_number FROM crm_cases k LEFT JOIN orders o ON o.id=k.order_id WHERE k.id=?').bind(idFrom(raw)).first<CaseRow>(); if (!row) fail(404, 'NOT_FOUND', 'Murojaat topilmadi'); return row!; };
  app.get('/admin/crm/cases/:id/messages', on, async c => { await needCap(c, 'cases'); const row = await staffCase(c.env.DB, c.req.param('id')); return c.json({ canReply: row.origin === 'customer' && row.status !== 'closed', ...(await messages(c.env.DB, row.id, k => c.req.query(k), true)) }); });
  app.post('/admin/crm/cases/:id/messages', on, async c => {
    await needCap(c, 'cases');
    const me = c.get('admin').id, db = c.env.DB, input = await parse(c, messageInput), row = await staffCase(db, c.req.param('id')), key = `a${me}:${input.sendKey}`;
    if (row.origin !== 'customer') fail(409, 'NOT_A_CONVERSATION', 'Bu ichki murojaat — mijoz uni koʻrmaydi');
    if (await db.prepare('SELECT 1 FROM case_messages WHERE send_key=? AND case_id=?').bind(key, row.id).first()) return c.json({ ok: true, duplicate: true });
    await limitOr429(db, `case-reply:${me}`, 60, 600);
    const id = await store(db, row.id, 'staff', me, input.body, key);
    if (id) {
      await audit(db, me, 'crm.case_reply', `case:${row.id}`, { message: id }); // never the text itself
      await pushCustomer(c.env, ctxOf(c), row.customer_id, { caseId: row.id, orderId: null, kind: 'case_reply', key: `case:${id}`, push: false, title: 'Murojaatingizga javob keldi', body: row.order_number || '' });
    }
    return c.json({ ok: true, id, duplicate: !id }, id ? 201 : 200);
  });
  app.post('/admin/crm/cases/:id/read', on, async c => {
    await needCap(c, 'cases');
    const me = c.get('admin').id, db = c.env.DB, { upTo } = await parse(c, readInput), row = await staffCase(db, c.req.param('id'));
    await db.batch([
      db.prepare('UPDATE crm_cases SET staff_read_id=MAX(staff_read_id,COALESCE((SELECT MAX(id) FROM case_messages WHERE case_id=?1 AND id<=?2),0)) WHERE id=?1').bind(row.id, upTo),
      db.prepare("INSERT INTO notification_reads(admin_id,notification_id) SELECT ?,id FROM notifications WHERE audience='staff' AND case_id=? ON CONFLICT DO NOTHING").bind(me, row.id),
    ]);
    return c.json({ ok: true });
  });
}
