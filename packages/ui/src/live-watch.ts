// Fayz Live Delivery Engine V1 — subscriber (customer order screen, admin order view). docs/v2/LIVE_EVENT_CONTRACT.md
// Ticket (POST, existing authorization) → WebSocket with the ticket as subprotocol → SNAPSHOT, then events applied
// only when newer (seq) and from the current assignment epoch. Freshness is recomputed locally every second from the
// observation time (server clock offset applied), so a silent connection never looks "live". Nothing is interpolated
// or extrapolated: the marker stays at the last confirmed position. Reconnects use jittered backoff with a new ticket.
import { useEffect, useMemo, useRef, useState } from 'react';
import { LIVE_PROTOCOL, acceptEvent, backoffMs, freshness, type LiveEvent, type LiveFreshness } from '../../shared/src/nav/live';
import { decodePolyline } from '../../shared/src/nav/geo';

export type LiveWatch = {
  connected: boolean; status: string | null; ended: string | null; revoked: boolean; waitingOtherStop: boolean;
  position: NonNullable<LiveEvent['position']> | null; progress: NonNullable<LiveEvent['progress']> | null;
  route: { version: number; line: [number, number][] } | null; freshness: LiveFreshness; ageS: number | null; error: string;
};
type Fetcher = (path: string, init?: RequestInit) => Promise<{ ticket: string; socket: string; protocol: string }>;
const EMPTY: LiveWatch = { connected: false, status: null, ended: null, revoked: false, waitingOtherStop: false, position: null, progress: null, route: null, freshness: 'WAITING_FOR_LOCATION', ageS: null, error: '' };

export function useLiveWatch(apiBase: string, ticketPath: string, getTicket: Fetcher, enabled: boolean): LiveWatch {
  const [w, setW] = useState<LiveWatch>(EMPTY);
  const st = useRef({ seq: 0, epoch: null as string | null, offset: 0, attempt: 0, polyline: '' });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!enabled) { setW(EMPTY); return; }
    let ws: WebSocket | null = null, timer = 0, stopped = false;
    const apply = (e: LiveEvent) => {
      if (!acceptEvent(st.current, e)) return;
      if (e.type === 'DELIVERY_ENDED') { stopped = true; try { ws?.close(1000, 'ended'); } catch { /* */ } }
      st.current.seq = Math.max(st.current.seq, e.seq); st.current.epoch = e.epoch; st.current.offset = Date.now() - e.serverAt;
      setW(prev => {
        const next = { ...prev, status: e.status ?? prev.status };
        if (e.type === 'DELIVERY_ENDED') return { ...next, ended: e.reason || 'ended', position: null, progress: null, route: null, freshness: 'DELIVERY_ENDED' };
        if (e.type === 'SESSION_REVOKED') return { ...next, revoked: true, position: null, progress: null, route: null };
        if ('route' in e && e.route !== undefined) {
          if (e.route && e.route.polyline !== st.current.polyline) { st.current.polyline = e.route.polyline; next.route = { version: e.route.version, line: decodePolyline(e.route.polyline) }; }
          else if (!e.route) next.route = null;
        }
        if ('position' in e) next.position = e.position ?? null;
        if ('progress' in e) next.progress = e.progress ?? null;
        if (e.type === 'LOCATION_UPDATE' || e.type === 'ETA_UPDATE' || e.type === 'SNAPSHOT') next.waitingOtherStop = !!e.waitingOtherStop;
        if (e.type !== 'SNAPSHOT') next.revoked = false;
        if (e.type === 'SIGNAL_STALE' && e.reason === 'courier_offline') next.freshness = 'OFFLINE';
        else if (['LOCATION_UPDATE', 'ETA_UPDATE', 'SIGNAL_RECOVERED', 'SNAPSHOT'].includes(e.type)) next.freshness = e.freshness === 'OFFLINE' ? 'OFFLINE' : 'LIVE';
        return next;
      });
    };
    const connect = async () => {
      if (stopped) return;
      let t;
      try { t = await getTicket(ticketPath, { method: 'POST' }); }
      catch (err) {
        const msg = (err as Error).message || '';
        setW(p => ({ ...p, connected: false, error: msg }));
        if (/faol emas|NOT_TRACKABLE|topilmadi|yoqilmagan/i.test(msg)) return; // not trackable / off: no reconnect loop
        timer = window.setTimeout(connect, backoffMs(st.current.attempt++)); return;
      }
      if (stopped) return;
      try { ws = new WebSocket(`${apiBase.replace(/^http/, 'ws')}${t.socket}`, [LIVE_PROTOCOL, t.ticket]); } catch { timer = window.setTimeout(connect, backoffMs(st.current.attempt++)); return; }
      const mine = ws;
      ws.onopen = () => { if (ws === mine) { st.current.attempt = 0; setW(p => ({ ...p, connected: true, error: '' })); } };
      ws.onmessage = ev => {
        let m: { type?: string; code?: number }; try { m = JSON.parse(ev.data); } catch { return; }
        // Server-initiated end (4410): stop for good without waiting for the close handshake.
        if (m.type === 'CLOSE') { stopped = true; ws = null; try { mine.close(1000, 'ack'); } catch { /* */ } setW(p => ({ ...p, connected: false, ended: p.ended || (m.code === 4410 ? 'ended' : p.ended) })); return; }
        try { apply(m as LiveEvent); } catch { /* ignore malformed */ }
      };
      ws.onclose = ev => {
        if (ws !== mine) return; ws = null; setW(p => ({ ...p, connected: false }));
        if (ev.code === 4410 || stopped) return; // delivery ended: never reconnect
        timer = window.setTimeout(connect, backoffMs(st.current.attempt++));
      };
    };
    void connect();
    const wake = () => { if (document.visibilityState === 'visible' && !ws && !stopped) { window.clearTimeout(timer); st.current.attempt = 0; void connect(); } };
    document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake);
    const beat = window.setInterval(() => { try { ws?.send('ping'); } catch { /* */ } }, 25_000);
    return () => { stopped = true; window.clearTimeout(timer); window.clearInterval(beat); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake); try { ws?.close(1000, 'bye'); } catch { /* */ } };
  }, [enabled, ticketPath]);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  return useMemo(() => {
    if (w.ended) return { ...w, freshness: 'DELIVERY_ENDED' as LiveFreshness, ageS: null };
    const p = w.position;
    const observed = p ? p.observedAt + st.current.offset : null;
    // A courier who disconnected is shown as offline at once (the last position stays, clearly labelled).
    const f = w.freshness === 'OFFLINE' && p ? 'OFFLINE' as LiveFreshness : freshness(p ? { at: observed!, acc: p.acc, moving: p.moving } : null, now, { courierConnected: w.freshness === 'OFFLINE' ? false : undefined });
    return { ...w, freshness: w.waitingOtherStop ? 'WAITING_FOR_LOCATION' : f, ageS: observed ? Math.max(0, Math.round((now - observed) / 1000)) : null };
  }, [w, now]);
}
