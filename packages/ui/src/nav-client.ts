// Fayz Navigation Engine V1 — device worker client (shared by courier navigation and the customer route-to-store).
// The graph comes from the offline package first, then /maps/v1; never from an external routing service.
import { loadManifest, mapsBaseUrl, regionFor, type LatLng } from './maps';
import { offlineFile, packageState, type RegionInfo } from './map-offline';
import type { WorkerIn, WorkerOut } from './nav-worker';
import type { Profile } from '../../shared/src/nav/profiles';
import type { RouteStatus } from '../../shared/src/nav/router';
// ---------- worker client ----------
let worker: Worker | null = null; let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
export function call<T>(msg: Omit<WorkerIn, 'id'> & { type: WorkerIn['type'] }, transfer: Transferable[] = []): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('./nav-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerOut>) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); e.data.ok ? p.resolve(e.data.result) : p.reject(new Error(e.data.error)); };
    worker.onerror = () => { pending.forEach(p => p.reject(new Error('ROUTE_CALCULATION_FAILED'))); pending.clear(); worker = null; };
  }
  const id = ++seq;
  return new Promise<T>((resolve, reject) => { pending.set(id, { resolve: resolve as (v: unknown) => void, reject }); worker!.postMessage({ ...msg, id }, transfer); });
}

/** Loads the region graph into the worker: offline package first (checksummed at download), else /maps/v1. */
export async function loadGraph(near?: LatLng | null): Promise<{ region: RegionInfo; source: 'offline' | 'network'; ms: number }> {
  const manifest = await loadManifest();
  const region = regionFor(manifest, near);
  if (!region.graph) throw new Error('GRAPH_UNAVAILABLE');
  const g = region.graph;
  const st = await packageState(region.id);
  let blob = st?.version === region.version && st.files[g.path]?.sha256 === g.sha256 ? await offlineFile(region.id, region.version, g.path) : null;
  const source = blob ? 'offline' : 'network';
  if (!blob) {
    const base = mapsBaseUrl(); if (!base) throw new Error('GRAPH_UNAVAILABLE');
    const res = await fetch(`${base}/${g.path.split('/').map(encodeURIComponent).join('/')}`);
    if (!res.ok) throw new Error(res.status === 404 ? 'GRAPH_UNAVAILABLE' : 'NETWORK');
    blob = await res.blob();
  }
  const buf = await blob.arrayBuffer();
  if (source === 'network') {
    const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (sum !== g.sha256) throw new Error('GRAPH_VERSION_MISMATCH');
  }
  const r = await call<{ ms?: number }>({ type: 'load', sha256: g.sha256, gz: buf } as never, [buf]);
  return { region, source, ms: r.ms ?? 0 };
}


/** One route on the device (no session): used by the customer «Doʻkonga yoʻl» screen in independent mode. */
export async function routeOnDevice(from: LatLng, to: LatLng, profile: Profile): Promise<{ status: RouteStatus | 'GRAPH_UNAVAILABLE' | 'NETWORK'; route: { geometry: [number, number][]; distanceM: number; durationS: number; finalWalkM: number | null } | null }> {
  try { await loadGraph(to); } catch (e) { const m = String((e as Error)?.message || e); return { status: m === 'NETWORK' ? 'NETWORK' : m === 'GRAPH_VERSION_MISMATCH' ? 'GRAPH_VERSION_MISMATCH' : 'GRAPH_UNAVAILABLE', route: null }; }
  return call({ type: 'route', profile, from, to, overlay: null } as never);
}
