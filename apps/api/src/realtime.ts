// Realtime signals for the dashboards (admin app, desktop admin, courier panel).
//
// One Durable Object («OrderHub», instance "store") holds every open dashboard WebSocket using the hibernation
// API, so idle connections cost nothing. After any successful change (new order, status, payment, view …) the
// Worker calls hub.ping() and every dashboard receives the bare text "sync". Signals carry NO data: each
// dashboard then calls GET /admin/sync with its own session, so authorization stays in the REST API.
// Couriers hear only about their own orders (`concerned`).
// D1 (`order_events`, `notifications`) is the durable record: a missed signal is caught by the dashboards'
// fallback /admin/sync poll, a reconnect, or the app coming back to the foreground.
import { DurableObject } from 'cloudflare:workers';
import type { Bindings } from './lib';
import { sha256 } from './lib';
import { LiveSession, isLiveSocket, type LiveMeta, type LiveRoute } from './live-hub';

export const REALTIME_PROTOCOL = 'fayz.v1';
type Attachment = { adminId: number; role: string };

export class OrderHub extends DurableObject<Bindings> {
  /** Live delivery sessions use instances named `live:<orderId>` of this same class (no new DO migration). */
  private live: LiveSession;
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    this.live = new LiveSession(ctx);
    // Client heartbeats are answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  /** Upgrade forwarded by the Worker after it checked the session (X-Fayz-Admin: "<id>:<role>"). */
  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname.startsWith('/live/')) return this.live.fetch(request);
    const who = /^(\d+):(owner|manager|courier)$/.exec(request.headers.get('X-Fayz-Admin') || '');
    if (!who || request.headers.get('Upgrade') !== 'websocket') return new Response('Bad request', { status: 400 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server, [`admin:${who[1]}`, who[2] === 'courier' ? 'courier' : 'staff']);
    server.serializeAttachment({ adminId: Number(who[1]), role: who[2] } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': REALTIME_PROTOCOL } });
  }
  /**
   * Tells the open dashboards to refresh from the API: every owner and manager, and of the couriers only those named (all of
   * them when the list is missing). Each signal makes a phone ask /admin/sync once, so 40 couriers hearing every change of the
   * shop would be 40 requests per change. Returns how many sockets were signalled.
   */
  async ping(couriers?: number[]): Promise<number> {
    let sent = 0;
    const sockets = couriers ? [...this.ctx.getWebSockets('staff'), ...couriers.flatMap(id => this.ctx.getWebSockets(`admin:${id}`)).filter(ws => (ws.deserializeAttachment() as Attachment | null)?.role === 'courier')] : this.ctx.getWebSockets();
    for (const ws of sockets) { try { ws.send('sync'); sent++; } catch { /* closing */ } }
    return sent;
  }
  /** Closes the sockets of one person (sign-out, deactivated account). */
  async disconnect(adminId: number): Promise<void> {
    for (const ws of this.ctx.getWebSockets(`admin:${adminId}`)) { try { ws.close(4401, 'signed out'); } catch { /* closed */ } }
  }
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (isLiveSocket(ws)) return this.live.message(ws, message); // dashboards only send heartbeats (auto-answered)
  }
  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    if (isLiveSocket(ws)) return this.live.close(ws);
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* already closed */ }
  }
  async alarm(): Promise<void> { await this.live.end('expired'); } // only live sessions set alarms
  // ---- live delivery RPC (called by the Worker after its own authorization checks) ----
  liveOpen(m: Omit<LiveMeta, 'session' | 'key' | 'openedAt'>) { return this.live.open(m); }
  liveStatus(status: string) { return this.live.status(status); }
  liveRoute(route: LiveRoute) { return this.live.route(route); }
  liveEnd(reason: string) { return this.live.end(reason); }
  liveRevoke(reason: string) { return this.live.revoke(reason); }
  liveKick(courierId: number, sid: string) { return this.live.kick(courierId, sid); }
  liveTicket(role: 'customer' | 'staff') { return this.live.ticket(role); }
  liveSnapshot(role: 'customer' | 'staff') { return this.live.snapshot(role); }
  liveSummary() { return this.live.summary(); }
  liveIngest(courierId: number, epoch: string, body: Parameters<LiveSession['ingest']>[2]) { return this.live.ingest(courierId, epoch, body); }
}

/** The session token travels as the second subprotocol: `new WebSocket(url, ['fayz.v1', token])`. */
export function protocolToken(header: string | null): string | null {
  const parts = (header || '').split(',').map(p => p.trim());
  return parts[0] === REALTIME_PROTOCOL && /^[a-f0-9]{64}$/.test(parts[1] || '') ? parts[1] : null;
}

/** GET /admin/realtime — authenticates like requireAdmin, then hands the upgrade to the hub. */
export async function realtimeUpgrade(request: Request, env: Bindings): Promise<Response> {
  if (request.headers.get('Upgrade') !== 'websocket') return Response.json({ error: { code: 'UPGRADE_REQUIRED', message: 'WebSocket kerak' } }, { status: 426 });
  if (!env.HUB) return Response.json({ error: { code: 'REALTIME_OFF', message: 'Realtime yoqilmagan' } }, { status: 503 });
  const token = protocolToken(request.headers.get('Sec-WebSocket-Protocol'));
  const row = token ? await env.DB.prepare('SELECT a.id,a.role FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE s.token_hash=? AND s.expires_at > CURRENT_TIMESTAMP AND a.active=1').bind(await sha256(token)).first<{ id: number; role: string }>() : null;
  if (!row) return Response.json({ error: { code: 'UNAUTHORIZED', message: 'Sessiya tugagan' } }, { status: 401 });
  const headers = new Headers(request.headers); headers.set('X-Fayz-Admin', `${row.id}:${row.role}`);
  return hub(env)!.fetch(new Request(request.url, { headers }));
}

/** Couriers of the orders that changed just now, and the one an order was taken from. Their version (sync.ts) can move only with
 *  an order event, so nobody else has anything to read. */
async function concerned(env: Bindings): Promise<number[]> {
  const rows = (await env.DB.prepare(`SELECT d.courier_id AS id,CASE WHEN e.event='courier_reassigned' THEN json_extract(e.detail,'$.previous') END AS previous
    FROM (SELECT order_id,event,detail FROM order_events WHERE created_at>=datetime('now','-5 seconds') AND id>(SELECT COALESCE(MAX(id),0)-20 FROM order_events)) e JOIN deliveries d ON d.order_id=e.order_id`).all<{ id: number; previous: number | null }>()).results;
  return [...new Set(rows.flatMap(r => [r.id, Number(r.previous) || 0]))].filter(Boolean);
}

export const hub = (env: Bindings) => env.HUB?.getByName('store');
/** Fire-and-forget signal; a failure never affects the request that changed data. */
export function publishSync(env: Bindings, ctx: { waitUntil(p: Promise<unknown>): void } | undefined) {
  const h = hub(env); if (!h) return;
  // When that read fails everybody is told, as before: a dashboard must never miss an order because of it.
  const job = concerned(env).catch(() => undefined).then(couriers => h.ping(couriers)).catch(error => console.error(JSON.stringify({ event: 'realtime_ping_failed', error: String(error) })));
  if (ctx) ctx.waitUntil(job);
}
