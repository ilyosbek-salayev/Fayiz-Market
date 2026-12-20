// Fayz Live Delivery Engine V1 — courier publisher (docs/v2/LIVE_GPS_ENGINE.md).
// One GPS watch for the app; each active delivery has its own WebSocket to its live session. Device GPS sampling
// (watchPosition) is separate from network publishing (shouldPublish: ≈4 s moving, ≈8 s slow, ≈25 s stationary,
// immediately on a new route version / status). Only the LATEST fix is ever sent: nothing is queued while offline,
// so no private GPS history is uploaded after a reconnect. Publishing exists only while a delivery is active and the
// courier has not paused it; signing out or the delivery ending closes everything.
import { useEffect, useRef, useState } from 'react';
import { GpsFilter } from '../../shared/src/nav/gps';
import { LIVE_PROTOCOL, backoffMs, shouldPublish, type CourierFix } from '../../shared/src/nav/live';
import { liveLocationSent, liveLocationStart, liveLocationStop, liveLocationSupported } from './native';

/** Route progress reported by the navigation screen (per order), read by the publisher. */
export type LiveProgress = { routeVersion: number; remainingM: number | null; etaAt: number | null; etaLowS: number | null; etaHighS: number | null; confidence: 'high' | 'medium' | 'low' | null; routeStatus: CourierFix['routeStatus']; matched: CourierFix['matched'] };
const progress = new Map<number, LiveProgress>();
export const setLiveProgress = (orderId: number, p: LiveProgress | null) => { if (p) progress.set(orderId, p); else progress.delete(orderId); };

type Conn = { ws: WebSocket | null; epoch: string | null; seq: number; last: CourierFix | null; lastSentAt: number; attempt: number; timer: number; state: 'connecting' | 'open' | 'closed' | 'ended'; reject?: string };
export type LiveTracker = {
  state: 'off' | 'starting' | 'on' | 'denied' | 'error' | 'paused';
  last: { lat: number; lng: number; accuracy: number } | null; sentAt: number; message: string;
  connections: Record<number, Conn['state']>; quality: 'good' | 'poor' | 'stale' | 'none'; paused: boolean;
  pause(): void; resume(): void;
};
const ENDED_CODES = [4410, 4409, 4401];

/**
 * Live publishing for the courier's active deliveries. `active` = ids whose customer may currently follow the
 * courier (the current stop); every other active delivery gets `activeStop: false` (staff still see the position).
 */
export function useLiveCourier(apiBase: string, token: string, deliveries: { id: number; status: string }[], currentStop: number | null, enabled: boolean, onEnded?: (id: number) => void, background = false): LiveTracker {
  const [view, setView] = useState<Omit<LiveTracker, 'pause' | 'resume'>>({ state: 'off', last: null, sentAt: 0, message: '', connections: {}, quality: 'none', paused: false });
  const conns = useRef(new Map<number, Conn>()), paused = useRef(false), filter = useRef(new GpsFilter(30)), stopRef = useRef(currentStop);
  stopRef.current = currentStop;
  const key = enabled ? deliveries.map(d => d.id).sort().join(',') : '';
  const refresh = (patch: Partial<typeof view> = {}) => setView(v => ({ ...v, ...patch, connections: Object.fromEntries([...conns.current].map(([id, c]) => [id, c.state])) }));

  // ---- sockets: one per active delivery ----
  useEffect(() => {
    const wanted = new Set(enabled && token ? deliveries.map(d => d.id) : []);
    for (const [id, c] of conns.current) if (!wanted.has(id)) { window.clearTimeout(c.timer); c.state = 'ended'; try { c.ws?.close(1000, 'done'); } catch { /* closed */ } conns.current.delete(id); }
    const open = (id: number) => {
      const c = conns.current.get(id); if (!c || c.state === 'ended') return;
      c.state = 'connecting'; refresh();
      let ws: WebSocket;
      try { ws = new WebSocket(`${apiBase.replace(/^http/, 'ws')}/live/courier/${id}`, [LIVE_PROTOCOL, token]); } catch { retry(id); return; }
      c.ws = ws;
      ws.onmessage = e => {
        let m: { type?: string; epoch?: string; lastSeq?: number; code?: string | number } = {}; try { m = JSON.parse(e.data); } catch { return; }
        if (m.type === 'ACK') { c.epoch = m.epoch!; c.seq = Math.max(c.seq, m.lastSeq || 0); c.attempt = 0; c.state = 'open'; c.last = null; refresh(); }
        // Server-initiated end (reassigned 4409, signed out 4401, delivery ended 4410, replaced by another connection 4408):
        // stop for good and never reconnect, without waiting for the close handshake.
        else if (m.type === 'CLOSE') { c.state = 'ended'; c.ws = null; try { ws.close(1000, 'ack'); } catch { /* */ } refresh(); if (m.code !== 4408) onEnded?.(id); }
        else if (m.type === 'REJECT') { c.reject = String(m.code); if (m.code === 'EPOCH') { try { ws.close(); } catch { /* */ } } }
      };
      ws.onclose = e => {
        if (c.ws !== ws) return; c.ws = null;
        if (ENDED_CODES.includes(e.code)) { c.state = 'ended'; refresh(); onEnded?.(id); return; } // ended / reassigned / signed out: no retry
        c.state = 'closed'; refresh(); retry(id);
      };
    };
    const retry = (id: number) => { const c = conns.current.get(id); if (!c || c.state === 'ended') return; window.clearTimeout(c.timer); c.timer = window.setTimeout(() => open(id), backoffMs(c.attempt++)); };
    for (const id of wanted) if (!conns.current.has(id)) { conns.current.set(id, { ws: null, epoch: null, seq: 0, last: null, lastSentAt: 0, attempt: 0, timer: 0, state: 'connecting' }); open(id); }
    const online = () => { for (const [id, c] of conns.current) if (c.state === 'closed') { c.attempt = 0; window.clearTimeout(c.timer); open(id); } };
    window.addEventListener('online', online); document.addEventListener('visibilitychange', online);
    refresh();
    return () => { window.removeEventListener('online', online); document.removeEventListener('visibilitychange', online); };
  }, [key, token, enabled]);
  // Android (flag background_location): the visible foreground service keeps sending while the screen is off. Started
  // after the foreground watch has obtained permission and a fix, including a first-time grant.
  const gpsReady = view.state === 'on';
  useEffect(() => {
    if (!background || !liveLocationSupported()) return;
    if (key && token && gpsReady && !paused.current) liveLocationStart(apiBase, token, key.split(',').map(Number)); else liveLocationStop();
    return () => liveLocationStop();
  }, [key, background, token, apiBase, gpsReady, view.paused]);
  // close everything on unmount (sign-out, app closed)
  useEffect(() => () => { for (const c of conns.current.values()) { window.clearTimeout(c.timer); c.state = 'ended'; try { c.ws?.close(1000, 'bye'); } catch { /* */ } } conns.current.clear(); }, []);

  // ---- GPS: one watch while anything is active ----
  useEffect(() => {
    if (!key) { setView(v => ({ ...v, state: 'off' })); return; }
    if (!navigator.geolocation) { setView(v => ({ ...v, state: 'error', message: 'Qurilmada GPS yoʻq' })); return; }
    setView(v => ({ ...v, state: paused.current ? 'paused' : 'starting' }));
    const send = (now: number) => {
      const st = filter.current.state, last = st.last;
      if (!last || paused.current || !st.accepted) return;
      for (const [id, c] of conns.current) {
        if (c.state !== 'open' || !c.ws || !c.epoch) continue;
        const p = progress.get(id);
        const body = { at: last.at, lat: last.lat, lng: last.lng, acc: Math.round(last.accuracy), speed: st.speedMps, heading: last.heading ?? null, moving: !st.stationary && (st.speedMps ?? 0) > 0.8,
          matched: p?.matched ?? null, routeVersion: p?.routeVersion ?? 0, remainingM: p?.remainingM ?? null, etaAt: p?.etaAt ?? null, etaLowS: p?.etaLowS ?? null, etaHighS: p?.etaHighS ?? null,
          confidence: p?.confidence ?? null, routeStatus: p?.routeStatus ?? 'UNAVAILABLE', activeStop: stopRef.current === null || stopRef.current === id };
        if (!shouldPublish(c.last, body as CourierFix, now, c.lastSentAt)) continue;
        // Time-based monotonic seq: the Android background service (live-fix) uses the same scheme, so both publishers order correctly.
        c.seq = Math.max(c.seq + 1, Date.now());
        const fix: CourierFix = { v: 1, t: 'fix', seq: c.seq, epoch: c.epoch, ...body } as CourierFix;
        try { c.ws.send(JSON.stringify(fix)); c.last = fix; c.lastSentAt = now; liveLocationSent(); setView(v => ({ ...v, sentAt: now })); } catch { /* socket closing: next fix goes after reconnect */ }
      }
    };
    const watch = navigator.geolocation.watchPosition(pos => {
      const now = Date.now();
      const st = filter.current.push({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, at: pos.timestamp || now, speed: pos.coords.speed, heading: pos.coords.heading }, now);
      setView(v => ({ ...v, state: paused.current ? 'paused' : 'on', message: st.accepted ? '' : v.message, quality: st.quality, last: st.last ? { lat: st.last.lat, lng: st.last.lng, accuracy: Math.round(st.last.accuracy) } : v.last }));
      send(now);
    }, err => {
      setView(v => ({ ...v, state: err.code === 1 ? 'denied' : 'error', message: err.code === 1 ? 'Joylashuvga ruxsat berilmagan. Mijoz sizni xaritada koʻrmaydi.' : 'GPS signali yoʻq — joylashuv yangilanmayapti.' }));
      for (const c of conns.current.values()) if (c.state === 'open' && c.ws && c.epoch) try { c.seq = Math.max(c.seq + 1, Date.now()); c.ws.send(JSON.stringify({ v: 1, t: 'signal', seq: c.seq, epoch: c.epoch, at: Date.now(), state: 'gps_lost' })); } catch { /* */ }
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
    // stationary keep-alive / staleness tick (no fix events while standing still on some devices)
    const tick = window.setInterval(() => { filter.current.tick(Date.now()); send(Date.now()); }, 5000);
    return () => { navigator.geolocation.clearWatch(watch); window.clearInterval(tick); };
  }, [key]);

  const signal = (state: 'paused' | 'resumed') => { for (const c of conns.current.values()) if (c.state === 'open' && c.ws && c.epoch) try { c.seq = Math.max(c.seq + 1, Date.now()); c.ws.send(JSON.stringify({ v: 1, t: 'signal', seq: c.seq, epoch: c.epoch, at: Date.now(), state })); } catch { /* */ } };
  return {
    ...view, paused: paused.current || view.paused,
    pause() { paused.current = true; signal('paused'); liveLocationStop(); setView(v => ({ ...v, state: 'paused', paused: true })); },
    resume() { paused.current = false; signal('resumed'); for (const c of conns.current.values()) c.last = null; setView(v => ({ ...v, state: 'on', paused: false })); },
  };
}
