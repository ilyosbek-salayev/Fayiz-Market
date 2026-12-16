// WebSocket invalidations plus authenticated reconciliation; a missed signal is recovered by polling or wake.
import { useCallback, useEffect, useRef, useState } from 'react';
export type SyncInfo = { version: number; latestNotice: number; counters: Record<string, number> };
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export type DesktopRealtime = { start(token: string): void; stop(): void; onSignal(cb: (kind: 'sync' | 'open' | 'closed') => void): void };
const FALLBACK_MS = 20_000, SAFETY_MS = 120_000, HEARTBEAT_MS = 25_000;
/** The newest value, but never more often than every `ms`: the first change passes at once, the last one is never lost. */
export function useCalm<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value), at = useRef(0);
  useEffect(() => {
    if (value === shown) return;
    const wait = at.current + ms - Date.now(), take = () => { at.current = Date.now(); setShown(value); };
    if (shown === undefined || wait <= 0) { take(); return; }
    const timer = window.setTimeout(take, wait); return () => window.clearTimeout(timer);
  }, [value, shown, ms]);
  return shown;
}
/**
 * How long a signal waits before this window asks the server: not at all in a quiet shop, half a second more for every other signal
 * of the last minute, ten seconds at most. Signals that come while one is waiting are answered by the same request.
 */
export const signalDelay = (othersInMinute: number, sinceLast: number) => Math.max(0, Math.min(10_000, othersInMinute * 500) - sinceLast);
export const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

export function useLiveSync(request: Request, apiBase: string, token: string, enabled: boolean, onVersion: () => void) {
  const [info, setInfo] = useState<SyncInfo | null>(null), [connected, setConnected] = useState(false);
  const req = useRef(request), changed = useRef(onVersion), syncRef = useRef<() => Promise<void>>(async () => {});
  req.current = request; changed.current = onVersion;
  const sync = useCallback(() => syncRef.current(), []);
  useEffect(() => {
    setInfo(null); setConnected(false);
    if (!enabled || !token) { syncRef.current = async () => {}; return; }
    let stopped = false, last: SyncInfo | null = null, inflight: Promise<void> | null = null, again = false;
    let ws: WebSocket | null = null, retry = 0, retryTimer = 0, beat = 0, pongWait = 0, poll = 0;
    const desktop = window.fayzDesktop?.realtime;
    const visible = () => document.visibilityState === 'visible';
    const reconcile = (): Promise<void> => {
      if (stopped) return Promise.resolve();
      if (inflight) { again = true; return inflight; }
      inflight = (async () => {
        do {
          again = false;
          try {
            const next = await req.current<SyncInfo>('/admin/sync');
            if (stopped) return; // responses from an old account must never update a new session
            const prev = last; last = next; setInfo(next);
            if (prev && (next.version !== prev.version || JSON.stringify(next.counters) !== JSON.stringify(prev.counters))) changed.current();
          } catch { /* offline: next signal, wake or fallback retries */ }
        } while (again && !stopped);
      })().finally(() => { inflight = null; });
      return inflight;
    };
    syncRef.current = reconcile;
    let signals: number[] = [], lastAsked = 0, waiting = 0;
    const signalled = () => {
      const now = Date.now(); signals = signals.filter(t => now - t < 60_000); const delay = signalDelay(signals.length, now - lastAsked); signals.push(now);
      if (waiting) return;
      const ask = () => { waiting = 0; lastAsked = Date.now(); void reconcile(); };
      if (delay) waiting = window.setTimeout(ask, delay); else ask();
    };
    const schedulePoll = (on: boolean) => { window.clearInterval(poll); poll = window.setInterval(() => { if (visible() || desktop) void reconcile(); }, on ? SAFETY_MS : FALLBACK_MS); };
    const state = (on: boolean) => { if (stopped) return; setConnected(on); schedulePoll(on); if (on) { retry = 0; void reconcile(); } };
    const reconnectLater = () => {
      if (stopped || desktop) return;
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(open, [1000, 2000, 5000, 10000, 30000][Math.min(retry++, 4)]);
    };
    function open() {
      if (stopped || desktop || !navigator.onLine) return;
      window.clearTimeout(retryTimer); window.clearInterval(beat); window.clearTimeout(pongWait);
      const previous = ws; ws = null; try { previous?.close(); } catch { /* closed */ }
      let current: WebSocket;
      try { current = new WebSocket(realtimeBase(apiBase).replace(/^http/, 'ws') + '/admin/realtime', ['fayz.v1', token]); ws = current; } catch { reconnectLater(); return; }
      current.onopen = () => {
        if (stopped || ws !== current) return;
        state(true);
        beat = window.setInterval(() => { try { current.send('ping'); } catch { /* closing */ } window.clearTimeout(pongWait); pongWait = window.setTimeout(() => current.close(), 10_000); }, HEARTBEAT_MS);
      };
      current.onmessage = e => { if (stopped || ws !== current) return; if (e.data === 'pong') window.clearTimeout(pongWait); else signalled(); };
      current.onclose = () => { if (stopped || ws !== current) return; ws = null; window.clearInterval(beat); window.clearTimeout(pongWait); state(false); reconnectLater(); };
      current.onerror = () => { /* close follows */ };
    }
    const wake = () => { if (!visible()) return; void reconcile(); if (!desktop && (!ws || ws.readyState > 1)) { retry = 0; open(); } };
    const online = () => { void reconcile(); if (!desktop) { retry = 0; open(); } };
    document.addEventListener('visibilitychange', wake); window.addEventListener('focus', wake); window.addEventListener('online', online);
    schedulePoll(false);
    if (desktop) { desktop.onSignal(kind => { if (stopped) return; if (kind === 'open') state(true); else if (kind === 'closed') state(false); else signalled(); }); desktop.start(token); }
    else open();
    void reconcile();
    return () => {
      stopped = true; syncRef.current = async () => {};
      window.clearTimeout(retryTimer); window.clearInterval(beat); window.clearTimeout(pongWait); window.clearInterval(poll); window.clearTimeout(waiting);
      document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', wake); window.removeEventListener('online', online);
      if (desktop) desktop.stop(); else { try { ws?.close(); } catch { /* closed */ } }
    };
  }, [enabled, token, apiBase]);
  return { info, connected, sync };
}

/** The iPhone shell serves the app from fayzapp://app; its WebSocket goes straight to the production API it names. */
function realtimeBase(apiBase: string): string {
  if (!/^https?:/.test(apiBase)) { try { const b = (window as unknown as { FayzNative?: { apiBase?: () => string } }).FayzNative?.apiBase?.(); if (b && /^https:\/\//.test(b)) return b; } catch { /* old shell */ } }
  return apiBase;
}
