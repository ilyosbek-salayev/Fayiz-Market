// Web Push for the customer site (/app/), flag `customer_web_push`: Firebase Cloud Messaging web tokens of signed-in customers.
//  • A channel and a table of its own (customer_web_push). The Admin PWA and the Android devices (push_tokens) know nothing of it.
//  • A token belongs to the sign-in that registered it: it is used only while that session lives, and goes away together with it.
//  • Only the kinds listed here are sent. No basket reminders, no promotions.
//  • The message is data only; the site's own service worker (apps/customer/public/sw.js) shows it and opens the order.
import { z } from 'zod';
import type { App, Bindings, Customer } from './lib';
import { fail, parse, sha256 } from './lib';
import { requireFeature } from './features';

/** What a customer's browser may be told, in the words of the notification. */
export const WEB_KINDS: Record<string, string> = { order_confirmed: 'Buyurtma qabul qilindi' };
const MAX_BROWSERS = 10;
const token = z.string().min(80).max(4096).regex(/^[A-Za-z0-9_:-]+$/);

export const webTokens = (env: Bindings, customerId: number) => env.DB.prepare(`SELECT w.token FROM customer_web_push w JOIN customer_sessions s ON s.token_hash=w.session_hash AND s.customer_id=w.customer_id AND s.expires_at>CURRENT_TIMESTAMP
  WHERE w.customer_id=? AND w.failures<5`).bind(customerId);

export function registerCustomerWebPush(app: App) {
  const who = async (c: { get: (k: 'customer') => Customer; req: { header: (k: string) => string | undefined } }) => { const me = c.get('customer') as Customer | undefined; if (!me) fail(401, 'UNAUTHORIZED', 'Avval tizimga kiring'); return { me: me!, session: await sha256(c.req.header('Authorization')!.slice(9)) }; };
  app.post('/customer/web-push', async (c, next) => { await who(c); await next(); }, requireFeature('customer_web_push'), async c => {
    const { me, session } = await who(c), db = c.env.DB, input = await parse(c, z.object({ token, previousToken: token.optional() }).strict());
    // The session is read again by the insert itself: a sign-out that arrives in between leaves no row behind.
    const [saved] = await db.batch([
      db.prepare(`INSERT INTO customer_web_push(token,customer_id,session_hash) SELECT ?1,customer_id,token_hash FROM customer_sessions WHERE token_hash=?2 AND customer_id=?3 AND expires_at>CURRENT_TIMESTAMP
        ON CONFLICT(token) DO UPDATE SET customer_id=excluded.customer_id,session_hash=excluded.session_hash,last_seen_at=CURRENT_TIMESTAMP,failures=0`).bind(input.token, session, me.id),
      db.prepare(`DELETE FROM customer_web_push WHERE customer_id=?1 AND token<>?2 AND (token=?3 OR session_hash IN (SELECT token_hash FROM customer_sessions WHERE customer_id=?1 AND expires_at<=CURRENT_TIMESTAMP)
        OR token NOT IN (SELECT token FROM customer_web_push WHERE customer_id=?1 ORDER BY last_seen_at DESC,rowid DESC LIMIT ${MAX_BROWSERS}))`).bind(me.id, input.token, input.previousToken ?? ''),
    ]);
    if (!saved.meta.changes) fail(401, 'UNAUTHORIZED', 'Avval tizimga kiring');
    return c.json({ ok: true });
  });
  // Switching off always works, also after the module was switched off.
  app.delete('/customer/web-push', async c => {
    const { me, session } = await who(c), input = await parse(c, z.object({ token }).strict());
    await c.env.DB.prepare('DELETE FROM customer_web_push WHERE token=? AND customer_id=? AND session_hash=?').bind(input.token, me.id, session).run();
    return c.json({ ok: true });
  });
}
