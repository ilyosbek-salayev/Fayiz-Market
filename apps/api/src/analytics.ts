// Business analytics (docs/ANALYTICS_ARCHITECTURE.md, privacy rules: docs/ANALYTICS_PRIVACY.md).
// The customer app sends small batches of whitelisted events; they are aggregated on arrival into per-day counters
// (`analytics_daily`) and one pseudonymous row per session (`analytics_sessions`). Raw events, personal data, IPs,
// free text and device fingerprints are never stored. Orders and payments are read from their own tables (server
// truth); the app can never report an order or a payment itself.
import { z } from 'zod';
import { fail, ownerOnly, parse, putSettings, settingsMap, sha256, clientIp, hit, type App, type Bindings } from './lib';

export const SESSION_ID = /^[A-Za-z0-9_-]{16,40}$/;
/** Events the app may send. order_created / order_confirmed / order_cancelled / payment_confirmed are server-side only. */
export const CLIENT_EVENTS = ['app_open', 'session_start', 'session_end', 'screen_view', 'catalog_view', 'category_view', 'product_view', 'search', 'search_no_results', 'button_click', 'banner_click', 'add_to_cart', 'remove_from_cart', 'checkout_start', 'registration_completed', 'login_success', 'logout', 'about_us_view', 'telegram_click', 'instagram_click'] as const;
export const SCREENS = ['home', 'catalog', 'product', 'cart', 'checkout', 'orders', 'profile', 'about', 'account', 'settings'] as const;
/** Business buttons that are counted; anything else is rejected (no generic click tracking). */
export const BUTTONS = ['search_open', 'category_chip', 'product_card', 'add_to_cart', 'buy_now', 'checkout', 'place_order', 'share', 'call_store', 'reorder', 'sort', 'filter', 'load_more', 'notifications', 'theme', 'pay_online', 'confirm_delivery', 'review', 'about', 'support'] as const;
export const PLATFORMS = ['android', 'ios_pwa', 'ios_app', 'browser', 'unknown'] as const;
export const SOURCES = ['direct', 'telegram', 'instagram', 'facebook', 'google', 'utm', 'unknown'] as const;
const CLICKS = new Set(['button_click', 'banner_click', 'telegram_click', 'instagram_click']);
/** Funnel bits on analytics_sessions.stages. 32 (order) is set only by POST /orders. */
export const STAGE = { visit: 1, catalog: 2, product: 4, cart: 8, checkout: 16, order: 32 } as const;
const STAGE_OF: Record<string, number> = { catalog_view: 2, category_view: 2, search: 2, search_no_results: 2, product_view: 4, add_to_cart: 8, checkout_start: 16 };
const MAX_SESSION_EVENTS = 5000;

const short = (max: number) => z.string().trim().max(max).regex(/^[\w.+-]*$/).catch('');
const eventSchema = z.object({
  seq: z.number().int().min(1).max(1_000_000),
  name: z.enum(CLIENT_EVENTS),
  screen: z.enum(SCREENS).optional().catch(undefined),
  target: z.enum(BUTTONS).optional().catch(undefined),
  banner: z.number().int().positive().max(1e9).optional().catch(undefined),
  productId: z.number().int().positive().max(1e12).optional().catch(undefined),
  categoryId: z.number().int().positive().max(1e12).optional().catch(undefined),
  term: z.string().max(200).optional().catch(undefined),
});
export const batchSchema = z.object({
  session: z.object({
    id: z.string().regex(SESSION_ID), visitor: z.string().regex(SESSION_ID), start: z.boolean().default(false), end: z.boolean().default(false),
    platform: z.enum(PLATFORMS).catch('unknown'), appVersion: short(20), build: short(40), os: z.enum(['android', 'ios', 'other']).catch('other'),
    source: z.enum(SOURCES).catch('unknown'), campaign: z.string().max(200).catch(''),
  }),
  events: z.array(eventSchema).max(40).default([]),
});
export type Batch = z.infer<typeof batchSchema>;

/**
 * Search text reduced to something that cannot carry personal data: lower case, letters/digits/space/hyphen only,
 * at most 4 words and 40 characters. Anything that looks like a phone, card number or e-mail is dropped ('').
 */
export function cleanTerm(raw: string): string {
  if (/@/.test(raw) || (raw.match(/\d/g) || []).length >= 5) return '';
  const words = raw.normalize('NFKC').toLowerCase().replace(/[‘’ʼʻ`']/g, 'ʻ').replace(/[^\p{L}\p{N}ʻ\s-]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 4) return '';
  return words.join(' ').slice(0, 40).trim();
}
export const cleanCampaign = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

/** Asia/Tashkent is UTC+5 all year (no daylight saving). */
const TZ_MS = 5 * 3600_000;
export const tashkentDay = (ms = Date.now()) => new Date(ms + TZ_MS).toISOString().slice(0, 10);
const sqlTime = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
/** UTC bounds (D1 CURRENT_TIMESTAMP format) of the Tashkent days [from, to]. */
export const utcRange = (from: string, to: string) => {
  const start = Date.parse(`${from}T00:00:00Z`) - TZ_MS, end = Date.parse(`${to}T00:00:00Z`) + 86_400_000 - TZ_MS;
  return { start: sqlTime(start), end: sqlTime(end), startMs: start, endMs: end };
};
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Rows for analytics_daily: one total per event name plus a per-item key where the item matters. */
export function dailyRows(events: Batch['events']) {
  const rows: { s: number; m: string; k: string }[] = [];
  for (const e of events) {
    rows.push({ s: e.seq, m: e.name, k: '' });
    if ((e.name === 'product_view' || e.name === 'add_to_cart' || e.name === 'remove_from_cart') && e.productId) rows.push({ s: e.seq, m: e.name, k: `p:${e.productId}` });
    if (e.name === 'category_view' && e.categoryId) rows.push({ s: e.seq, m: e.name, k: `c:${e.categoryId}` });
    if (e.name === 'button_click' && e.target) rows.push({ s: e.seq, m: e.name, k: `t:${e.target}` });
    if (e.name === 'banner_click' && e.banner) rows.push({ s: e.seq, m: e.name, k: `b:${e.banner}` });
    if (e.name === 'screen_view' && e.screen) rows.push({ s: e.seq, m: e.name, k: `s:${e.screen}` });
    if (e.name === 'search_no_results' && e.term) { const term = cleanTerm(e.term); if (term) rows.push({ s: e.seq, m: e.name, k: `q:${term}` }); }
  }
  return rows;
}

// The switch is read at most every 30 s per isolate (one D1 read less per batch); the owner's change applies within 30 s.
let flag: { at: number; on: boolean } | null = null;
export const analyticsEnabled = async (db: D1Database) => {
  if (flag && Date.now() - flag.at < 30_000) return flag.on;
  flag = { at: Date.now(), on: (await db.prepare("SELECT value FROM settings WHERE key='feature_analytics'").first<{ value: string }>())?.value !== '0' };
  return flag.on;
};

/** Builds the statements for one batch (exported for unit tests). Duplicates (retries) are dropped by `last_seq`. */
export function batchStatements(db: D1Database, b: Batch, day: string) {
  const s = b.session, list: D1PreparedStatement[] = [];
  const events = b.events.filter(e => e.name !== 'button_click' || e.target).filter(e => e.name !== 'screen_view' || e.screen);
  if (s.start) {
    list.push(db.prepare(`INSERT INTO analytics_sessions(session_id,visitor_id,platform,app_version,build,os,source,campaign,new_visitor)
      VALUES(?,?,?,?,?,?,?,?,NOT EXISTS(SELECT 1 FROM analytics_visitors WHERE visitor_id=?)) ON CONFLICT(session_id) DO NOTHING`)
      .bind(s.id, s.visitor, s.platform, s.appVersion, s.build, s.os, s.source, s.source === 'utm' || s.campaign ? cleanCampaign(s.campaign) : '', s.visitor));
    list.push(db.prepare('INSERT INTO analytics_visitors(visitor_id) VALUES(?) ON CONFLICT(visitor_id) DO UPDATE SET last_seen_at=CURRENT_TIMESTAMP').bind(s.visitor));
  }
  const rows = JSON.stringify(dailyRows(events)), all = JSON.stringify(events.map(e => ({ s: e.seq, n: e.name })));
  const guard = `(SELECT last_seq FROM analytics_sessions WHERE session_id=?3 AND visitor_id=?4 AND events<${MAX_SESSION_EVENTS})`;
  if (events.length) list.push(db.prepare(`INSERT INTO analytics_daily(day,metric,key,value)
      SELECT ?1, json_extract(value,'$.m'), json_extract(value,'$.k'), COUNT(*) FROM json_each(?2)
      WHERE json_extract(value,'$.s') > COALESCE(${guard}, 1e18) GROUP BY 2,3
      ON CONFLICT(day,metric,key) DO UPDATE SET value=value+excluded.value`).bind(day, rows, s.id, s.visitor));
  const stages = events.reduce((bits, e) => bits | (STAGE_OF[e.name] || 0), 0);
  const fresh = (filter: string) => `(SELECT COUNT(*) FROM json_each(?1) WHERE json_extract(value,'$.s') > last_seq${filter})`;
  const clickList = [...CLICKS].map(n => `'${n}'`).join(',');
  list.push(db.prepare(`UPDATE analytics_sessions SET last_seen_at=CURRENT_TIMESTAMP, ended_at=CASE WHEN ?2 THEN CURRENT_TIMESTAMP ELSE NULL END,
      stages=stages|?3, events=events+${fresh('')}, page_views=page_views+${fresh(" AND json_extract(value,'$.n')='screen_view'")},
      clicks=clicks+${fresh(` AND json_extract(value,'$.n') IN (${clickList})`)}, last_seq=MAX(last_seq,?4)
      WHERE session_id=?5 AND visitor_id=?6 AND events<${MAX_SESSION_EVENTS}`)
    .bind(all, s.end ? 1 : 0, stages, events.reduce((m, e) => Math.max(m, e.seq), 0), s.id, s.visitor));
  return list;
}

/** Opportunistic retention (≈1 in 200 batches): sessions/visitors 400 days, daily counters 2 years. Analytics tables only. */
async function retention(db: D1Database) {
  await db.batch([
    db.prepare("DELETE FROM analytics_sessions WHERE session_id IN (SELECT session_id FROM analytics_sessions WHERE started_at < datetime('now','-400 days') LIMIT 2000)"),
    db.prepare("DELETE FROM analytics_visitors WHERE visitor_id IN (SELECT visitor_id FROM analytics_visitors WHERE last_seen_at < datetime('now','-400 days') LIMIT 2000)"),
    db.prepare("DELETE FROM analytics_orders WHERE order_id IN (SELECT order_id FROM analytics_orders WHERE created_at < datetime('now','-400 days') LIMIT 2000)"),
    db.prepare("DELETE FROM analytics_daily WHERE day < date('now','-730 days')"),
  ]);
}

type Ctx = { waitUntil(p: Promise<unknown>): void } | undefined;
/** Called after POST /orders succeeded. Never throws and never delays the order response. */
export function linkOrder(env: Bindings, ctx: Ctx, orderId: number, sessionId: string | undefined) {
  if (!sessionId || !SESSION_ID.test(sessionId)) return;
  const work = env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO analytics_orders(order_id,session_id) VALUES(?,?)').bind(orderId, sessionId),
    env.DB.prepare(`UPDATE analytics_sessions SET stages=stages|${STAGE.order}, last_seen_at=CURRENT_TIMESTAMP WHERE session_id=?`).bind(sessionId),
  ]).catch(error => console.error(JSON.stringify({ event: 'analytics_order_link_failed', error: String(error) })));
  if (ctx) ctx.waitUntil(work); else void work;
}

const canSeeAnalytics = async (c: any) => {
  const me = c.get('admin');
  if (me.role === 'owner') return;
  if (me.role === 'manager' && (await c.env.DB.prepare("SELECT value FROM settings WHERE key='analytics_manager_access'").first())?.value === '1') return;
  fail(403, 'FORBIDDEN', 'Analitika faqat doʻkon egasi (yoki ruxsat berilgan menejer) uchun');
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
type Num = Record<string, number | null>;
const n = (v: unknown) => Number(v) || 0;

async function kpis(db: D1Database, from: string, to: string) {
  const r = utcRange(from, to);
  const [sessions, regs, orders, paid, revenue, auth] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS sessions, COUNT(DISTINCT visitor_id) AS visitors, COUNT(DISTINCT CASE WHEN new_visitor=1 THEN visitor_id END) AS newVisitors,
      COALESCE(SUM(page_views),0) AS pageViews, COALESCE(SUM(clicks),0) AS clicks, SUM(CASE WHEN ended_at IS NOT NULL THEN 1 ELSE 0 END) AS endedSessions,
      ROUND(AVG((julianday(last_seen_at)-julianday(started_at))*86400)) AS avgSessionSec, SUM(CASE WHEN stages&${STAGE.order} THEN 1 ELSE 0 END) AS orderingSessions
      FROM analytics_sessions WHERE started_at>=? AND started_at<?`).bind(r.start, r.end),
    db.prepare('SELECT COUNT(*) AS registrations FROM customers WHERE created_at>=? AND created_at<?').bind(r.start, r.end),
    db.prepare(`SELECT COUNT(*) AS orders, SUM(CASE WHEN status IN ('confirmed','preparing','shipped','delivered') THEN 1 ELSE 0 END) AS confirmedOrders,
      SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) AS cancelledOrders, COALESCE(SUM(CASE WHEN status!='cancelled' THEN total ELSE 0 END),0) AS orderedTotal
      FROM orders WHERE created_at>=? AND created_at<?`).bind(r.start, r.end),
    db.prepare("SELECT COUNT(*) AS paidOrders FROM orders WHERE +payment_status='paid' AND paid_at>=? AND paid_at<?").bind(r.start, r.end),
    // Received money only: staff-recorded ledger (orders not refunded) + provider-performed transactions. Pending is never revenue.
    db.prepare(`SELECT (SELECT COALESCE(SUM(p.amount),0) FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.payment_status!='refunded' AND p.created_at>=?1 AND p.created_at<?2)
      + (SELECT COALESCE(SUM(amount),0) FROM payment_transactions WHERE state='performed' AND mode!='test' AND performed_ms>=?3 AND performed_ms<?4) AS revenue`).bind(r.start, r.end, r.startMs, r.endMs),
    db.prepare("SELECT COALESCE(SUM(CASE WHEN metric='login_success' THEN value END),0) AS logins, COALESCE(SUM(CASE WHEN metric='logout' THEN value END),0) AS logouts, COALESCE(SUM(CASE WHEN metric='app_open' THEN value END),0) AS appOpens FROM analytics_daily WHERE day>=? AND day<=? AND key='' AND metric IN ('login_success','logout','app_open')").bind(from, to),
  ]);
  const k = { ...(sessions.results[0] as Num), ...(regs.results[0] as Num), ...(orders.results[0] as Num), ...(paid.results[0] as Num), ...(revenue.results[0] as Num), ...(auth.results[0] as Num) } as Record<string, number | null>;
  const out: Record<string, number | null> = {};
  for (const [key, v] of Object.entries(k)) out[key] = key === 'avgSessionSec' ? (v == null ? null : n(v)) : n(v);
  out.returningVisitors = Math.max(0, n(out.visitors) - n(out.newVisitors));
  // Share of sessions that placed an order (analytics sessions only; null until sessions exist).
  out.conversionRate = n(out.sessions) ? Math.round((n(out.orderingSessions) / n(out.sessions)) * 10000) / 100 : null;
  return out;
}

async function names(db: D1Database, table: 'products' | 'categories', ids: number[]) {
  if (!ids.length) return new Map<number, string>();
  const rows = await db.prepare(`SELECT id,name FROM ${table} WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<{ id: number; name: string }>();
  return new Map(rows.results.map(r => [r.id, r.name]));
}

export function registerAnalytics(app: App) {
  // Public ingest. Best effort: the app ignores failures; checkout never depends on it.
  app.post('/analytics/events', async c => {
    if (!(await analyticsEnabled(c.env.DB))) return c.body(null, 204);
    const batch = await parse(c, batchSchema);
    // Only a session start creates rows; it is rate limited per (hashed) IP. Later batches can only update the
    // session they know both random ids of.
    if (batch.session.start && !(await hit(c.env.DB, `an:${(await sha256(clientIp(c))).slice(0, 20)}`, 240, 600))) fail(429, 'RATE_LIMITED', 'Juda koʻp soʻrov');
    const done = await c.env.DB.batch(batchStatements(c.env.DB, batch, tashkentDay()));
    // The app believes its visit is registered but this server does not know it (e.g. its start arrived while statistics
    // were switched off): nothing was stored, so the app re-sends the same events with start=true.
    if (!batch.session.start && done.at(-1)?.meta.changes === 0) return c.json({ restart: true });
    if (Math.random() < 0.005) { const job = retention(c.env.DB).catch(e => console.error(JSON.stringify({ event: 'analytics_retention_failed', error: String(e) }))); try { c.executionCtx.waitUntil(job); } catch { await job; } }
    return c.body(null, 204);
  });

  app.get('/admin/analytics/settings', async c => {
    ownerOnly(c);
    const s = await settingsMap(c.env.DB);
    return c.json({ enabled: s.feature_analytics !== '0', managerAccess: s.analytics_manager_access === '1' });
  });
  app.put('/admin/analytics/settings', async c => {
    ownerOnly(c);
    const input = await parse(c, z.object({ enabled: z.boolean(), managerAccess: z.boolean() }).partial());
    const entries: [string, string][] = [];
    if (input.enabled !== undefined) entries.push(['feature_analytics', input.enabled ? '1' : '0']);
    if (input.managerAccess !== undefined) entries.push(['analytics_manager_access', input.managerAccess ? '1' : '0']);
    if (entries.length) await c.env.DB.batch(putSettings(c.env.DB, entries));
    flag = null;
    return c.json({ ok: true });
  });

  app.get('/admin/analytics/live', async c => {
    await canSeeAnalytics(c);
    const row = await c.env.DB.prepare("SELECT COUNT(DISTINCT visitor_id) AS users, COUNT(*) AS sessions FROM analytics_sessions WHERE last_seen_at >= datetime('now','-3 minutes') AND ended_at IS NULL").first<Num>();
    return c.json({ activeUsers: n(row?.users), activeSessions: n(row?.sessions), windowMinutes: 3, approximate: true, at: new Date().toISOString() });
  });

  app.get('/admin/analytics', async c => {
    await canSeeAnalytics(c);
    const today = tashkentDay();
    const from = c.req.query('from') || today, to = c.req.query('to') || today;
    if (!DAY.test(from) || !DAY.test(to) || from > to || to > today) fail(400, 'INVALID_RANGE', 'Sana oraligʻi notoʻgʻri');
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    if (days > 366) fail(400, 'INVALID_RANGE', 'Eng koʻpi bilan 366 kun');
    const prevTo = addDays(from, -1), prevFrom = addDays(from, -days);
    const r = utcRange(from, to), db = c.env.DB;
    const hourly = days === 1, bucket = (col: string) => hourly ? `strftime('%H',${col},'+5 hours')` : `date(${col},'+5 hours')`;
    const reached = (mask: number) => `SUM(CASE WHEN stages & ${mask} THEN 1 ELSE 0 END)`;
    const [current, previous, any] = await Promise.all([kpis(db, from, to), kpis(db, prevFrom, prevTo), db.prepare('SELECT EXISTS(SELECT 1 FROM analytics_sessions) AS any').first<Num>()]);
    const [sSeries, oSeries, pSeries, funnel, ordered, platforms, versions, sources, viewed, carted, cats, buttons, search, noResults, sold, screens] = await db.batch([
      db.prepare(`SELECT ${bucket('started_at')} AS b, COUNT(*) AS sessions, COUNT(DISTINCT visitor_id) AS visitors FROM analytics_sessions WHERE started_at>=? AND started_at<? GROUP BY b`).bind(r.start, r.end),
      db.prepare(`SELECT ${bucket('created_at')} AS b, COUNT(*) AS orders FROM orders WHERE created_at>=? AND created_at<? AND status!='cancelled' GROUP BY b`).bind(r.start, r.end),
      db.prepare(`SELECT b, SUM(amount) AS revenue FROM (SELECT ${bucket('p.created_at')} AS b, p.amount FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.payment_status!='refunded' AND p.created_at>=?1 AND p.created_at<?2
        UNION ALL SELECT ${bucket("datetime(performed_ms/1000,'unixepoch')")} AS b, amount FROM payment_transactions WHERE state='performed' AND mode!='test' AND performed_ms>=?3 AND performed_ms<?4) GROUP BY b`).bind(r.start, r.end, r.startMs, r.endMs),
      db.prepare(`SELECT COUNT(*) AS visit, ${reached(62)} AS catalog, ${reached(60)} AS product, ${reached(56)} AS cart, ${reached(48)} AS checkout, ${reached(32)} AS ordered,
        ${reached(8)} - SUM(CASE WHEN stages & 8 AND stages & 32 THEN 1 ELSE 0 END) AS abandonedCarts FROM analytics_sessions WHERE started_at>=? AND started_at<?`).bind(r.start, r.end),
      db.prepare(`SELECT COUNT(DISTINCT s.session_id) AS confirmed, COUNT(DISTINCT CASE WHEN o.payment_status='paid' THEN s.session_id END) AS paid
        FROM analytics_sessions s JOIN analytics_orders ao ON ao.session_id=s.session_id JOIN orders o ON o.id=ao.order_id
        WHERE s.started_at>=? AND s.started_at<? AND (+o.status IN ('confirmed','preparing','shipped','delivered') OR +o.payment_status='paid')`).bind(r.start, r.end), // from the visits of the period to their orders, not the other way round
      db.prepare(`SELECT platform, COUNT(*) AS sessions, COUNT(DISTINCT visitor_id) AS visitors, ${reached(32)} AS ordering FROM analytics_sessions WHERE started_at>=? AND started_at<? GROUP BY platform ORDER BY sessions DESC`).bind(r.start, r.end),
      db.prepare(`SELECT platform, app_version AS appVersion, build, os, COUNT(*) AS sessions FROM analytics_sessions WHERE started_at>=? AND started_at<? GROUP BY 1,2,3,4 ORDER BY sessions DESC LIMIT 12`).bind(r.start, r.end),
      db.prepare(`SELECT source, campaign, COUNT(*) AS sessions, COUNT(DISTINCT visitor_id) AS visitors, ${reached(32)} AS ordering FROM analytics_sessions WHERE started_at>=? AND started_at<? GROUP BY source, campaign ORDER BY sessions DESC LIMIT 20`).bind(r.start, r.end),
      db.prepare("SELECT CAST(substr(key,3) AS INTEGER) AS id, SUM(value) AS n FROM analytics_daily WHERE day>=? AND day<=? AND metric='product_view' AND key LIKE 'p:%' GROUP BY key ORDER BY n DESC LIMIT 40").bind(from, to),
      db.prepare("SELECT CAST(substr(key,3) AS INTEGER) AS id, SUM(value) AS n FROM analytics_daily WHERE day>=? AND day<=? AND metric='add_to_cart' AND key LIKE 'p:%' GROUP BY key ORDER BY n DESC LIMIT 10").bind(from, to),
      db.prepare("SELECT CAST(substr(key,3) AS INTEGER) AS id, SUM(value) AS n FROM analytics_daily WHERE day>=? AND day<=? AND metric='category_view' AND key LIKE 'c:%' GROUP BY key ORDER BY n DESC LIMIT 10").bind(from, to),
      db.prepare("SELECT metric, key, SUM(value) AS n FROM analytics_daily WHERE day>=? AND day<=? AND ((metric='button_click' AND key LIKE 't:%') OR (key='' AND metric IN ('banner_click','telegram_click','instagram_click','about_us_view','remove_from_cart','app_open'))) GROUP BY metric, key ORDER BY n DESC").bind(from, to),
      db.prepare("SELECT COALESCE(SUM(CASE WHEN metric='search' THEN value END),0) AS searches, COALESCE(SUM(CASE WHEN metric='search_no_results' THEN value END),0) AS noResults FROM analytics_daily WHERE day>=? AND day<=? AND key='' AND metric IN ('search','search_no_results')").bind(from, to),
      // Privacy: a term is shown only when it was searched at least twice.
      db.prepare("SELECT substr(key,3) AS term, SUM(value) AS n FROM analytics_daily WHERE day>=? AND day<=? AND metric='search_no_results' AND key LIKE 'q:%' GROUP BY key HAVING n>=2 ORDER BY n DESC LIMIT 10").bind(from, to),
      db.prepare(`SELECT oi.product_id AS id, MAX(oi.name) AS name, SUM(oi.quantity) AS units, SUM(oi.price*oi.quantity) AS amount FROM order_items oi JOIN orders o ON o.id=oi.order_id
        WHERE o.status!='cancelled' AND o.created_at>=? AND o.created_at<? GROUP BY oi.product_id ORDER BY units DESC LIMIT 200`).bind(r.start, r.end),
      db.prepare("SELECT substr(key,3) AS screen, SUM(value) AS n FROM analytics_daily WHERE day>=? AND day<=? AND metric='screen_view' AND key LIKE 's:%' GROUP BY key ORDER BY n DESC").bind(from, to),
    ]);
    const rows = <T,>(x: D1Result) => x.results as T[];
    const soldRows = rows<{ id: number; name: string; units: number; amount: number }>(sold), soldBy = new Map(soldRows.map(s => [s.id, s]));
    const viewRows = rows<{ id: number; n: number }>(viewed), cartRows = rows<{ id: number; n: number }>(carted), catRows = rows<{ id: number; n: number }>(cats);
    const productNames = await names(db, 'products', [...new Set([...viewRows, ...cartRows].map(x => x.id))]);
    const catNames = await names(db, 'categories', catRows.map(x => x.id));
    const productName = (id: number) => productNames.get(id) || soldBy.get(id)?.name || `#${id}`;
    const views = viewRows.map(v => ({ id: v.id, name: productName(v.id), views: n(v.n), units: n(soldBy.get(v.id)?.units), conversion: n(v.n) ? Math.round((n(soldBy.get(v.id)?.units) / n(v.n)) * 1000) / 10 : null }));
    // Series: every bucket present (zeros where nothing happened), so charts never skip a day/hour.
    const buckets = hourly ? Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')) : Array.from({ length: days }, (_, i) => addDays(from, i));
    const by = (x: D1Result) => new Map(rows<Record<string, unknown>>(x).map(row => [String(row.b), row]));
    const sb = by(sSeries), ob = by(oSeries), pb = by(pSeries);
    const f = funnel.results[0] as Num, o = ordered.results[0] as Num;
    const paidStage = n(o.paid), confirmedStage = n(o.confirmed);
    const steps = [['visit', f.visit], ['catalog', f.catalog], ['product', f.product], ['cart', f.cart], ['checkout', f.checkout], ['order', f.ordered], ['confirmed', confirmedStage], ['paid', paidStage]] as const;
    const top = n(f.visit);
    return c.json({
      range: { from, to, days, timezone: 'Asia/Tashkent', granularity: hourly ? 'hour' : 'day' }, previousRange: { from: prevFrom, to: prevTo },
      collecting: n(any?.any) === 1,
      kpi: current, previous,
      series: buckets.map(b => ({ bucket: b, sessions: n(sb.get(b)?.sessions), visitors: n(sb.get(b)?.visitors), orders: n(ob.get(b)?.orders), revenue: n(pb.get(b)?.revenue) })),
      funnel: steps.map(([stage, value], i) => {
        const count = n(value), prev = i ? n(steps[i - 1][1]) : count;
        return { stage, sessions: count, conversion: top ? Math.round((count / top) * 1000) / 10 : null, dropOff: i && prev ? Math.round((1 - count / prev) * 1000) / 10 : null };
      }),
      abandonedCarts: n(f.abandonedCarts),
      platforms: rows(platforms), versions: rows(versions),
      sources: rows<{ source: string; campaign: string }>(sources),
      products: {
        viewed: views.slice(0, 10),
        carted: cartRows.map(x => ({ id: x.id, name: productName(x.id), adds: n(x.n), units: n(soldBy.get(x.id)?.units) })),
        sold: soldRows.slice(0, 10).map(s => ({ id: s.id, name: s.name, units: n(s.units), amount: n(s.amount) })),
        lowConversion: views.filter(v => v.views >= 10 && (v.conversion ?? 0) < 2).slice(0, 8),
      },
      categories: catRows.map(x => ({ id: x.id, name: catNames.get(x.id) || `#${x.id}`, views: n(x.n) })),
      screens: rows<{ screen: string; n: number }>(screens).map(x => ({ screen: x.screen, views: n(x.n) })),
      clicks: rows<{ metric: string; key: string; n: number }>(buttons).map(x => ({ name: x.key ? x.key.slice(2) : x.metric, count: n(x.n) })),
      search: { ...(search.results[0] as Num), topNoResults: rows(noResults) },
    });
  });
}
