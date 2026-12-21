// Fayz Live Delivery Engine V1 — the per-delivery live session inside the existing OrderHub Durable Object class
// (instance name `live:<orderId>`; the dashboards keep using instance `store`). docs/v2/FAYZ_LIVE_DELIVERY_ARCHITECTURE.md
//
//  • Publisher: the assigned courier's WebSocket (one at a time; a new connection replaces the old one).
//  • Subscribers: the order's customer and staff, admitted with a short-lived HMAC ticket the Worker requested after
//    its own authorization check — no D1 read on connect, no permanent token in a URL.
//  • State: `meta` and `route` in DO storage (written only on open / status / new route); the latest position lives
//    in the courier socket attachment (survives hibernation for free) and is copied to storage only when the courier
//    disconnects. No timers (they would block hibernation); an alarm ends forgotten sessions after 6 h.
//  • Termination: `end()` tells subscribers DELIVERY_ENDED, closes every socket and deletes all storage.
import { LIVE_PROTOCOL, LIVE_RULES, freshness, validateCourierMessage, type CourierFix, type LiveEvent, type LiveProfile } from '@fayz/shared/src/nav/live';

export type LiveMeta = { orderId: number; session: string; epoch: string; courierId: number; status: string; profile: LiveProfile; bounds: number[] | null; key: string; openedAt: number };
export type LiveRoute = NonNullable<LiveEvent['route']>;
type CourierAttachment = { live: true; role: 'courier'; courierId: number; sid: string; epoch: string; seq: number; last: CourierFix | null; window: number; count: number };
type WatchAttachment = { live: true; role: 'customer' | 'staff'; exp: number };
// Internal only. A hibernated session must distinguish an HTTP fix from a disconnected socket's last fix.
type LastFix = CourierFix & { background?: true };
type Attachment = CourierAttachment | WatchAttachment;
/** Statuses in which the customer may see the courier's position (same rule as Phase 04 `TRACKABLE`). */
const CUSTOMER_TRACKABLE = ['picked_up', 'on_the_way', 'arrived'];
const ENDED = ['handed_over', 'confirmed', 'resolved', 'cancelled', 'declined', 'disputed'];
const enc = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function hmac(keyB64: string, data: string) {
  const key = await crypto.subtle.importKey('raw', unb64u(keyB64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

/**
 * Server-initiated close: an explicit {type:'CLOSE', code} message first, then the WebSocket close. On staging a close
 * started from an RPC call reached the client as a close frame but the TCP close did not complete within 8 s; the
 * message lets every client stop (and not reconnect) without depending on the close handshake.
 */
export function closeWith(ws: WebSocket, code: number, reason: string) {
  try { ws.send(JSON.stringify({ v: 1, type: 'CLOSE', code, reason })); } catch { /* already closing */ }
  try { ws.close(code, reason); } catch { /* closed */ }
}

/** True for sockets that belong to a live delivery session (dashboard sockets of instance `store` have no such flag). */
export const isLiveSocket = (ws: WebSocket) => (ws.deserializeAttachment() as { live?: boolean } | null)?.live === true;

export class LiveSession {
  private meta: LiveMeta | null | undefined; private seq = 0; private used = new Set<string>();
  constructor(private ctx: DurableObjectState) {}

  async getMeta(): Promise<LiveMeta | null> { if (this.meta === undefined) this.meta = (await this.ctx.storage.get<LiveMeta>('meta')) ?? null; return this.meta; }
  private nextSeq() { this.seq = Math.max(this.seq + 1, Date.now()); return this.seq; } // monotonic, also after hibernation
  /** The open publisher socket (a socket that is closing still appears in getWebSockets for a moment — staging showed
   *  a reconnecting customer getting LIVE right after the courier dropped). */
  private courier(): WebSocket | null { return this.ctx.getWebSockets('courier').find(w => w.readyState === 1) ?? null; }
  /** A closed socket is offline. HTTP observations have no socket heartbeat, so use the same
   *  moving/standing age thresholds as an already connected subscriber. */
  private liveness(last: LastFix | null): LiveEvent['freshness'] {
    const courierConnected = !!this.courier();
    if (!courierConnected && !last?.background) return 'OFFLINE';
    return freshness(last, Date.now(), { courierConnected });
  }
  private bgLast: LastFix | null = null;
  private bgSavedAt = 0;
  private async lastFix(attachment?: CourierAttachment | null): Promise<LastFix | null> {
    return attachment?.last ?? this.bgLast ?? (await this.ctx.storage.get<LastFix>('last')) ?? null;
  }
  private clearBackground() { this.bgLast = null; this.bgSavedAt = 0; }

  /** Opens (or re-keys after a reassignment) the session. Idempotent for the same epoch. */
  async open(m: Omit<LiveMeta, 'session' | 'key' | 'openedAt'>): Promise<{ session: string; epoch: string; revoked: boolean }> {
    const cur = await this.getMeta();
    if (cur && cur.epoch === m.epoch) {
      if (cur.status !== m.status || cur.profile !== m.profile) { cur.status = m.status; cur.profile = m.profile; await this.ctx.storage.put('meta', cur); }
      return { session: cur.session, epoch: cur.epoch, revoked: false };
    }
    let revoked = false;
    this.clearBackground();
    if (cur) { // reassignment: the old courier's socket and position must not reach anyone any more
      revoked = true;
      for (const ws of this.ctx.getWebSockets('courier')) { closeWith(ws, 4409, 'reassigned'); }
      this.broadcast({ type: 'SESSION_REVOKED', reason: 'reassigned', position: null, progress: null, route: null }, cur);
      await this.ctx.storage.delete(['route', 'last']);
    }
    const meta: LiveMeta = { ...m, session: crypto.randomUUID().replace(/-/g, '').slice(0, 20), key: b64u(crypto.getRandomValues(new Uint8Array(32))), openedAt: Date.now() };
    // Subscribers keep their order-scoped connection (they were told SESSION_REVOKED); tickets stay order-scoped.
    if (cur) meta.key = cur.key;
    this.meta = meta;
    await this.ctx.storage.put('meta', meta);
    await this.ctx.storage.setAlarm(Date.now() + LIVE_RULES.sessionMaxMs);
    return { session: meta.session, epoch: meta.epoch, revoked };
  }

  async status(status: string): Promise<void> {
    const meta = await this.getMeta(); if (!meta) return;
    if (ENDED.includes(status)) return this.end(status);
    meta.status = status; await this.ctx.storage.put('meta', meta);
    this.broadcast({ type: 'DELIVERY_STATUS_UPDATE', status }, meta);
  }

  async route(route: LiveRoute): Promise<void> {
    const meta = await this.getMeta(); if (!meta) return;
    await this.ctx.storage.put('route', route);
    this.broadcast({ type: 'ROUTE_UPDATE', route }, meta);
  }

  /** Reassignment / revocation: the courier socket is closed at once, position and route are dropped, subscribers stay. */
  async revoke(reason: string): Promise<void> {
    const meta = await this.getMeta(); if (!meta) return;
    for (const ws of this.ctx.getWebSockets('courier')) { closeWith(ws, 4409, reason); }
    this.broadcast({ type: 'SESSION_REVOKED', reason, position: null, progress: null, route: null }, meta);
    meta.epoch = `revoked-${Date.now()}`; meta.courierId = 0;
    this.clearBackground();
    await this.ctx.storage.delete(['route', 'last']);
    await this.ctx.storage.put('meta', meta);
  }
  /** Sign-out: only the socket opened with THAT session is closed (another device of the same courier keeps working). */
  kick(courierId: number, sid: string): void {
    for (const ws of this.ctx.getWebSockets('courier')) { const a = ws.deserializeAttachment() as CourierAttachment; if (a?.courierId === courierId && a.sid === sid) closeWith(ws, 4401, 'signed out'); }
  }

  /** Ends the session: subscribers are told, every socket is closed and all transient state is deleted. */
  async end(reason: string): Promise<void> {
    const meta = await this.getMeta();
    if (meta) this.broadcast({ type: 'DELIVERY_ENDED', reason, position: null, progress: null, route: null, freshness: 'DELIVERY_ENDED' }, meta);
    for (const ws of this.ctx.getWebSockets()) { closeWith(ws, 4410, 'delivery ended'); }
    this.meta = null;
    this.clearBackground();
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  /** Short-lived ticket (HMAC with the session key) for one subscriber connection. */
  async ticket(role: 'customer' | 'staff'): Promise<string | null> {
    const meta = await this.getMeta(); if (!meta) return null;
    const payload = b64u(enc.encode(JSON.stringify({ o: meta.orderId, r: role, e: Date.now() + LIVE_RULES.ticketTtlMs, n: b64u(crypto.getRandomValues(new Uint8Array(12))) })));
    return `${payload}.${await hmac(meta.key, payload)}`;
  }
  private async checkTicket(ticket: string): Promise<{ role: 'customer' | 'staff'; exp: number } | null> {
    const meta = await this.getMeta(); if (!meta) return null;
    const [payload, sig] = ticket.split('.');
    if (!payload || !sig || sig !== await hmac(meta.key, payload)) return null;
    let p: { o: number; r: string; e: number; n: string };
    try { p = JSON.parse(new TextDecoder().decode(unb64u(payload))); } catch { return null; }
    if (p.o !== meta.orderId || p.e < Date.now() || !['customer', 'staff'].includes(p.r) || this.used.has(p.n)) return null;
    this.used.add(p.n); if (this.used.size > 200) this.used.clear(); // single use while in memory; TTL bounds the rest
    return { role: p.r as 'customer' | 'staff', exp: p.e };
  }

  /** Latest authorized state for a subscriber role (or the dispatcher summary). */
  async snapshot(role: 'customer' | 'staff'): Promise<LiveEvent | null> {
    const meta = await this.getMeta(); if (!meta) return null;
    const route = (await this.ctx.storage.get<LiveRoute>('route')) ?? null;
    const last = await this.lastFix(this.courier()?.deserializeAttachment());
    const e = this.event('SNAPSHOT', meta, { route, freshness: this.liveness(last) });
    return this.view({ ...e, ...this.payloadOf(last) }, role, meta);
  }

  private event(type: LiveEvent['type'], meta: LiveMeta, extra: Partial<LiveEvent> = {}): LiveEvent {
    return { v: 1, type, orderId: meta.orderId, session: meta.session, epoch: meta.epoch, seq: this.nextSeq(), serverAt: Date.now(), status: meta.status, ...extra };
  }
  private payloadOf(f: CourierFix | null): Partial<LiveEvent> {
    if (!f) return { position: null, progress: null };
    const p = f.matched && f.matched.conf >= 0.5 ? { lat: f.matched.lat, lng: f.matched.lng, matched: true } : { lat: f.lat, lng: f.lng, matched: false };
    return { position: { ...p, acc: Math.round(f.acc), observedAt: f.at, heading: f.heading, moving: f.moving }, progress: { routeVersion: f.routeVersion, remainingM: f.remainingM, etaAt: f.etaAt, etaLowS: f.etaLowS, etaHighS: f.etaHighS, confidence: f.confidence, routeStatus: f.routeStatus }, waitingOtherStop: !f.activeStop };
  }
  /** Customer view: no position while the delivery is not trackable or the courier serves another stop. */
  private view(e: LiveEvent, role: 'customer' | 'staff', meta: LiveMeta): LiveEvent {
    if (role === 'staff') return e;
    const hide = !CUSTOMER_TRACKABLE.includes(meta.status) || e.waitingOtherStop === true;
    if (!hide) return e;
    return { ...e, position: null, progress: null, route: null };
  }
  private broadcast(partial: Partial<LiveEvent> & { type: LiveEvent['type'] }, meta: LiveMeta) {
    const e = this.event(partial.type, meta, partial);
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (!a || a.role === 'courier') continue;
      try { ws.send(JSON.stringify(this.view(e, a.role, meta))); } catch { /* closing */ }
    }
  }

  /** WebSocket upgrades forwarded by the Worker. */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Bad request', { status: 400 });
    const meta = await this.getMeta();
    const path = new URL(request.url).pathname;
    const pair = new WebSocketPair(), [client, server] = [pair[0], pair[1]];
    if (path === '/live/courier') {
      const who = /^(\d+)\|([^|]+)\|([a-f0-9]{16})$/.exec(request.headers.get('X-Fayz-Live-Courier') || '');
      if (!meta || !who || Number(who[1]) !== meta.courierId || who[2] !== meta.epoch) return new Response('Forbidden', { status: 403 });
      // One publisher: a newer connection (reconnect, second tab) replaces the old one; the last position is kept.
      let carry: CourierAttachment | null = null;
      for (const old of this.ctx.getWebSockets('courier')) { carry = old.deserializeAttachment() as CourierAttachment; closeWith(old, 4408, 'replaced'); }
      const last = await this.lastFix(carry);
      this.bgLast = null; // the socket attachment now owns the latest observation
      this.ctx.acceptWebSocket(server, ['courier']);
      server.serializeAttachment({ live: true, role: 'courier', courierId: meta.courierId, sid: who[3], epoch: meta.epoch, seq: carry?.seq ?? last?.seq ?? 0, last, window: 0, count: 0 } satisfies CourierAttachment);
      server.send(JSON.stringify({ v: 1, type: 'ACK', epoch: meta.epoch, lastSeq: carry?.seq ?? last?.seq ?? 0, routeVersion: ((await this.ctx.storage.get<LiveRoute>('route')) ?? null)?.version ?? 0 }));
      if (!carry) this.broadcast({ type: 'SIGNAL_RECOVERED', freshness: freshness(last, Date.now(), { courierConnected: true }) }, meta);
      return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': LIVE_PROTOCOL } });
    }
    if (path === '/live/watch') {
      const parts = (request.headers.get('Sec-WebSocket-Protocol') || '').split(',').map(s => s.trim());
      const ok = parts[0] === LIVE_PROTOCOL && parts[1] ? await this.checkTicket(parts[1]) : null;
      if (!ok || !meta) return new Response('Unauthorized', { status: 401 });
      if (this.ctx.getWebSockets('watch').length >= LIVE_RULES.maxSubscribers) return new Response('Too many subscribers', { status: 429 });
      this.ctx.acceptWebSocket(server, ['watch', ok.role]);
      server.serializeAttachment({ live: true, role: ok.role, exp: ok.exp } satisfies WatchAttachment);
      const snap = await this.snapshot(ok.role);
      if (snap) server.send(JSON.stringify(snap));
      return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': LIVE_PROTOCOL } });
    }
    return new Response('Not found', { status: 404 });
  }

  async message(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a || a.role !== 'courier' || typeof raw !== 'string') return; // subscribers only send heartbeats (auto-answered)
    const meta = await this.getMeta();
    if (!meta || meta.epoch !== a.epoch) { closeWith(ws, 4409, 'session revoked'); return; }
    const now = Date.now();
    // Flood guard: at most maxFixesPerMinute accepted messages per rolling minute.
    if (now - a.window > 60_000) { a.window = now; a.count = 0; }
    if (++a.count > LIVE_RULES.maxFixesPerMinute) { ws.serializeAttachment(a); try { ws.send(JSON.stringify({ v: 1, type: 'REJECT', code: 'RATE_LIMITED' })); } catch { /* */ } return; }
    const r = validateCourierMessage(raw, { epoch: meta.epoch, lastSeq: a.seq, last: a.last, profile: meta.profile, now, bounds: meta.bounds });
    if (!r.ok) { ws.serializeAttachment(a); try { ws.send(JSON.stringify({ v: 1, type: 'REJECT', code: r.code, message: r.message })); } catch { /* */ } return; }
    a.seq = r.msg.seq;
    if (r.msg.t === 'signal') {
      ws.serializeAttachment(a);
      this.broadcast({ type: r.msg.state === 'resumed' ? 'SIGNAL_RECOVERED' : 'SIGNAL_STALE', reason: r.msg.state, freshness: r.msg.state === 'resumed' ? freshness(a.last, now) : 'STALE' }, meta);
      return;
    }
    const prev = a.last; a.last = r.msg; ws.serializeAttachment(a);
    const routeChanged = !prev || prev.routeVersion !== r.msg.routeVersion || prev.routeStatus !== r.msg.routeStatus;
    this.broadcast({ type: routeChanged && !prev ? 'LOCATION_UPDATE' : routeChanged ? 'ETA_UPDATE' : 'LOCATION_UPDATE', ...this.payloadOf(r.msg), freshness: freshness(r.msg, now, { courierConnected: true }) }, meta);
  }

  async close(ws: WebSocket): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    try { ws.close(1000, 'bye'); } catch { /* closed */ }
    if (!a || a.role !== 'courier') return;
    const meta = await this.getMeta();
    if (!meta || meta.epoch !== a.epoch || this.ctx.getWebSockets('courier').some(w => w !== ws)) return; // replaced / revoked
    if (a.last) await this.ctx.storage.put('last', a.last); // the only periodic-free copy: on disconnect
    this.broadcast({ type: 'SIGNAL_STALE', reason: 'courier_offline', freshness: freshness(a.last, Date.now(), { courierConnected: false }) }, meta);
  }

  /**
   * Background fix from the Android foreground service (HTTP, no socket). Uses the same validator; route progress is
   * not recomputed by the native service, so remaining distance / ETA minutes are cleared (only the absolute arrival
   * clock of the last foreground fix is kept). Storage copy at most once a minute (Free plan row-write budget).
   */
  async ingest(courierId: number, epoch: string, body: { at: number; lat: number; lng: number; acc: number; speed: number | null; heading: number | null }): Promise<{ ok: boolean; code?: string }> {
    const meta = await this.getMeta();
    if (!meta || meta.epoch !== epoch || meta.courierId !== courierId) return { ok: false, code: 'EPOCH' };
    const sock = this.courier(), a = sock ? sock.deserializeAttachment() as CourierAttachment : null;
    const prior = await this.lastFix(a);
    const lastSeq = Math.max(a?.seq ?? 0, prior?.seq ?? 0);
    const msg = { v: 1, t: 'fix', seq: Math.max(lastSeq + 1, Date.now()), epoch, at: body.at, lat: body.lat, lng: body.lng, acc: body.acc, speed: body.speed, heading: body.heading,
      moving: (body.speed ?? 0) > 0.8, matched: null, routeVersion: prior?.routeVersion ?? 0, remainingM: null, etaAt: prior?.etaAt ?? null, etaLowS: null, etaHighS: null,
      confidence: prior?.etaAt ? 'low' : null, routeStatus: prior?.routeStatus ?? 'UNAVAILABLE', activeStop: prior?.activeStop ?? true };
    const r = validateCourierMessage(JSON.stringify(msg), { epoch, lastSeq, last: prior, profile: meta.profile, now: Date.now(), bounds: meta.bounds });
    if (!r.ok) return { ok: false, code: r.code };
    const fix = r.msg as CourierFix;
    if (sock && a) { a.last = fix; a.seq = fix.seq; sock.serializeAttachment(a); }
    else {
      this.bgLast = { ...fix, background: true };
      if (Date.now() - this.bgSavedAt > 60_000) { this.bgSavedAt = Date.now(); await this.ctx.storage.put('last', this.bgLast); }
    }
    this.broadcast({ type: 'LOCATION_UPDATE', ...this.payloadOf(fix), freshness: freshness(fix, Date.now(), { courierConnected: true }) }, meta);
    return { ok: true };
  }

  /** Dispatcher summary (staff view). */
  async summary() {
    const meta = await this.getMeta(); if (!meta) return null;
    const last = await this.lastFix(this.courier()?.deserializeAttachment());
    const connected = !!this.courier();
    return { orderId: meta.orderId, courierId: meta.courierId, status: meta.status, connected, freshness: this.liveness(last),
      position: last ? { lat: last.lat, lng: last.lng, acc: Math.round(last.acc), observedAt: last.at } : null,
      remainingM: last?.remainingM ?? null, etaAt: last?.etaAt ?? null, etaLowS: last?.etaLowS ?? null, etaHighS: last?.etaHighS ?? null, routeStatus: last?.routeStatus ?? null, activeStop: last?.activeStop ?? null, subscribers: this.ctx.getWebSockets('watch').length };
  }
}
