// LOCAL MEASUREMENT ONLY (V2.0 Phase 14) — never deployed: no wrangler config names this file as `main`.
// Runs the real application code and counts what every request costs: SQL statements, rows read and written as the local
// D1 engine (the same workerd SQLite `rowsRead`/`rowsWritten` cursors that D1 reports in `meta`), R2 operations by class,
// calls to the OrderHub object, its incoming WebSocket messages and its storage rows. GET /__measure returns the totals
// since the last GET /__measure?reset=1, per route and per SQL text.
// It does NOT measure Worker CPU or billed Durable Object duration: those exist only on Cloudflare.
import app, { OrderHub as RealHub } from '../../../apps/api/src/index';

type Bucket = { requests: number; statements: number; read: number; written: number; r2a: number; r2b: number; bytes: number; hub: number };
const empty = (): Bucket => ({ requests: 0, statements: 0, read: 0, written: 0, r2a: 0, r2b: 0, bytes: 0, hub: 0 });
let total = empty(), routes = new Map<string, Bucket>(), sqls = new Map<string, { n: number; read: number; written: number }>();
let hub = { requests: 0, upgrades: 0, messagesIn: 0, bytesIn: 0, alarms: 0, read: 0, written: 0, activeMs: 0 };
const reset = () => { total = empty(); routes = new Map(); sqls = new Map(); hub = { requests: 0, upgrades: 0, messagesIn: 0, bytesIn: 0, alarms: 0, read: 0, written: 0, activeMs: 0 }; };

/** ?break=signals: only the question «which couriers» (realtime.ts) fails. ?break=d1: every statement fails the way it does when the account's daily D1 allowance is used up; ?break= ends it. */
let broken = '';
const guard = (sql = '') => { if (broken === 'signals' && sql.includes('courier_reassigned')) throw new Error('D1_ERROR: simulated'); if (broken === 'd1') throw new Error('D1_ERROR: Your account has exceeded D1\'s daily read limit (simulated)'); };
const RAW = Symbol('raw');
function countedDb(db: any, b: Bucket): any {
  const note = (sql: string, meta: any) => {
    const read = meta?.rows_read || 0, written = meta?.rows_written || 0;
    for (const x of [b, total]) { x.statements++; x.read += read; x.written += written; }
    const key = sql.replace(/\s+/g, ' ').trim().slice(0, 400), row = sqls.get(key) || { n: 0, read: 0, written: 0 };
    row.n++; row.read += read; row.written += written; sqls.set(key, row);
  };
  const wrap = (sql: string, st: any): any => ({
    [RAW]: st, sql,
    bind: (...v: unknown[]) => wrap(sql, st.bind(...v)),
    all: async () => { guard(sql); const r = await st.all(); note(sql, r.meta); return r; },
    run: async () => { guard(); const r = await st.run(); note(sql, r.meta); return r; },
    first: async (column?: string) => { guard(); const r = await st.all(); note(sql, r.meta); const row = r.results[0]; return row === undefined ? null : column ? row[column] : row; },
    raw: (...v: unknown[]) => st.raw(...v),
  });
  return { prepare: (sql: string) => wrap(sql, db.prepare(sql)), exec: (s: string) => db.exec(s),
    batch: async (list: any[]) => { guard(); const r = await db.batch(list.map(s => s[RAW])); r.forEach((x: any, i: number) => note(list[i].sql, x.meta)); return r; } };
}
/** Class A: put, list. Class B: get, head. Deletes are free (r2/pricing). */
function countedBucket(r2: any, b: Bucket): any {
  const A = new Set(['put', 'list', 'createMultipartUpload']), B = new Set(['get', 'head']);
  return new Proxy(r2, { get(t, k: string) { const v = t[k]; if (typeof v !== 'function') return v; return (...args: unknown[]) => { for (const x of [b, total]) { if (A.has(k)) x.r2a++; else if (B.has(k)) x.r2b++; } return v.apply(t, args); }; } });
}
/** Every RPC call or upgrade on a stub is one billed Durable Object request. */
function countedHub(ns: any, b: Bucket): any {
  const stub = (s: any) => new Proxy(s, { get(t, k: string) { const v = t[k]; if (typeof v !== 'function') return v; return (...args: unknown[]) => { b.hub++; total.hub++; hub.requests++; return t[k](...args); }; } });
  return { getByName: (n: string) => stub(ns.getByName(n)), idFromName: (n: string) => ns.idFromName(n), get: (id: any) => stub(ns.get(id)) };
}
const routeOf = (method: string, path: string) => method + ' ' + path.replace(/\/images\/[a-f0-9]{32}\.\w+/, '/images/:key').replace(/\/maps\/v1\/tiles.*/, '/maps/v1/tiles/…').replace(/\/maps\/v1\/fonts.*/, '/maps/v1/fonts/…').replace(/\/(products|p)\/[a-z0-9-]+/, (m, p) => `/${p}/:slug`).replace(/\/\d+(?=\/|$)/g, '/:id');

export class OrderHub extends RealHub {
  constructor(ctx: any, env: any) {
    super(ctx, env);
    // Key-value calls are rows of a hidden table; setAlarm is one written row, deletes are written rows (pricing, footnotes 2-4).
    for (const [name, kind] of [['get', 'read'], ['put', 'written'], ['delete', 'written'], ['setAlarm', 'written'], ['deleteAlarm', 'written'], ['deleteAll', 'written']] as const) {
      const real = ctx.storage[name].bind(ctx.storage); Object.defineProperty(ctx.storage, name, { configurable: true, value: (...args: any[]) => { hub[kind] += Array.isArray(args[0]) ? args[0].length : 1; return real(...args); } });
    }
  }
  private async timed<T>(run: () => Promise<T> | T): Promise<T> {
    const before = Date.now();
    try { return await run(); } finally { hub.activeMs += Date.now() - before; }
  }
  async fetch(r: Request) { hub.upgrades++; return this.timed(() => super.fetch(r)); }
  async webSocketMessage(ws: WebSocket, m: string | ArrayBuffer) { hub.messagesIn++; hub.bytesIn += typeof m === 'string' ? new TextEncoder().encode(m).length : m.byteLength; return this.timed(() => super.webSocketMessage(ws, m)); }
  async alarm() { hub.alarms++; return this.timed(() => super.alarm()); }
}

export default {
  async fetch(request: Request, env: any, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/__measure') {
      const body = { total, hub, routes: Object.fromEntries(routes), sql: [...sqls].map(([sql, v]) => ({ sql, ...v })).sort((a, b) => b.read - a.read).slice(0, 60) };
      const text = JSON.stringify(body); if (url.searchParams.get('reset')) reset(); if (url.searchParams.has('break')) broken = url.searchParams.get('break') || '';
      return new Response(text, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    if (url.pathname === '/__sql' && request.method === 'POST') { const { sql, binds = [] } = await request.json<{ sql: string; binds?: unknown[] }>(), r = await env.DB.prepare(sql).bind(...binds).all(); return Response.json({ read: r.meta.rows_read, n: r.results.length, rows: r.results.slice(0, 50) }); } // trying a query on this run's own database
    const key = routeOf(request.method, url.pathname), b = routes.get(key) || empty(); routes.set(key, b); b.requests++; total.requests++;
    const res: Response = await (app as any).fetch(request, { ...env, DB: countedDb(env.DB, b), IMAGES: countedBucket(env.IMAGES, b), ...(env.HUB ? { HUB: countedHub(env.HUB, b) } : {}) }, ctx);
    const length = Number(res.headers.get('Content-Length') || 0); b.bytes += length; total.bytes += length;
    return res;
  },
};
