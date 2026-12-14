// Fayz Map Engine V1 — regional offline map packages (docs/v2/OFFLINE_MAP_GUIDE.md).
// Storage: IndexedDB (database "fayz-maps") — the same API in the PWA, the Android WebView and the Electron desktop.
// A package = the region archive (.pmtiles) + its address index + fonts + sprite, exactly the files the manifest lists.
// Download: user-initiated only, in 2 MB HTTP ranges saved one by one, so an interrupted download resumes where it
// stopped; every file is checked against the manifest SHA-256 before the package is marked ready. The HTTP cache or
// the service worker is NOT relied on: the browser may evict them at any time.
export type OfflineFile = { path: string; bytes: number; sha256: string };
export type RegionInfo = { id: string; version: string; name: { uz: string; ru: string }; bounds: number[]; center: number[]; minzoom: number; maxzoom: number; osmTimestamp: string;
  tiles: { template: string; archive: string; bytes: number; sha256: string }; search: { path: string; bytes: number; sha256: string; counts: Record<string, number> };
  offline: { totalBytes: number; files: OfflineFile[] };
  /** Phase 06: road graph for on-device routing (absent in Phase 05 manifests). */
  graph?: { path: string; bytes: number; sha256: string; rawBytes: number; version: string; format: string; compression: 'gzip'; builtAt: string; counts: Record<string, number>; profiles: string[]; minClient: string } };
export type Manifest = { v: number; schema: string; fonts: { template: string; stacks: string[] }; sprite: string; styles: Record<string, string>; regions: RegionInfo[]; attribution: string };
export type PackageState = { region: string; version: string; status: 'ready' | 'partial'; bytes: number; files: Record<string, { sha256: string; bytes: number }>; savedAt: number };

const DB = 'fayz-maps', CHUNK = 2 * 1024 * 1024;
let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbp) dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB yoʻq')); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { const d = req.result; d.createObjectStore('files'); d.createObjectStore('chunks'); d.createObjectStore('packages'); };
    req.onsuccess = () => resolve(req.result); req.onerror = () => { dbp = null; reject(req.error); };
  });
  return dbp;
}
async function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode), r = run(t.objectStore(store));
    t.oncomplete = () => resolve(r ? r.result : (undefined as T)); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error || new Error('aborted'));
  });
}
const get = <T>(store: string, key: string) => tx<T>(store, 'readonly', s => s.get(key) as IDBRequest<T>);
const put = (store: string, key: string, value: unknown) => tx(store, 'readwrite', s => { s.put(value, key); });
const del = (store: string, range: IDBKeyRange | string) => tx(store, 'readwrite', s => { s.delete(range); });
const fileKey = (region: string, version: string, path: string) => `${region}@${version}/${path}`;

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Saved package state of a region (any version). */
export async function packageState(region: string): Promise<PackageState | null> {
  try { return (await get<PackageState>('packages', region)) ?? null; } catch { return null; }
}
/** A stored, verified file of the ready package (archive, index, glyphs, sprite) or null. */
export async function offlineFile(region: string, version: string, path: string): Promise<Blob | null> {
  try { return (await get<Blob>('files', fileKey(region, version, path))) ?? null; } catch { return null; }
}
/** Finds a stored file of any ready package (fonts and sprite are shared by every region). */
export async function anyOfflineFile(path: string): Promise<Blob | null> {
  try {
    const d = await db();
    const states: PackageState[] = await new Promise((res, rej) => { const r = d.transaction('packages').objectStore('packages').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    for (const st of states) if (st.status === 'ready' && st.files[path]) { const b = await offlineFile(st.region, st.version, path); if (b) return b; }
  } catch { /* no storage */ }
  return null;
}

export type Progress = { done: number; total: number; file: string };
/**
 * Downloads (or resumes) a region package. `base` is the API origin + manifest base path (…/maps/v1).
 * Throws on network loss, cancellation (AbortSignal) or a checksum mismatch; what was saved stays for the next try.
 */
/** Files of a package: the map files, plus the road graph when offline routing is on (navigation_offline). */
export const packageFiles = (region: RegionInfo, withGraph: boolean): OfflineFile[] => [...region.offline.files, ...(withGraph && region.graph ? [{ path: region.graph.path, bytes: region.graph.bytes, sha256: region.graph.sha256 }] : [])];
export async function downloadPackage(base: string, region: RegionInfo, onProgress: (p: Progress) => void, signal?: AbortSignal, withGraph = false): Promise<PackageState> {
  if (navigator.storage?.persist) { try { await navigator.storage.persist(); } catch { /* best effort */ } }
  const previous = await packageState(region.id);
  const state: PackageState = previous && previous.version === region.version ? previous : { region: region.id, version: region.version, status: 'partial', bytes: 0, files: {}, savedAt: Date.now() };
  state.status = 'partial';
  await put('packages', region.id, state);
  const list = packageFiles(region, withGraph), total = list.reduce((s, f) => s + f.bytes, 0);
  let done = Object.values(state.files).reduce((s, f) => s + f.bytes, 0);
  for (const f of list) {
    if (state.files[f.path]?.sha256 === f.sha256) continue;
    const parts: Blob[] = [];
    for (let offset = 0; offset < f.bytes; offset += CHUNK) {
      signal?.throwIfAborted();
      const ckey = `${fileKey(region.id, region.version, f.path)}#${offset}`;
      let chunk = await get<Blob>('chunks', ckey);
      if (!chunk) {
        const end = Math.min(f.bytes, offset + CHUNK) - 1;
        const res = await fetch(`${base}/${f.path.split('/').map(encodeURIComponent).join('/')}`, { headers: f.bytes > CHUNK ? { Range: `bytes=${offset}-${end}` } : {}, signal, cache: 'no-store' });
        if (!(res.status === 206 || (res.status === 200 && f.bytes <= CHUNK))) throw new Error(`Xarita fayli yuklanmadi (${res.status})`);
        chunk = await res.blob();
        if (chunk.size !== end - offset + 1) throw new Error('Yuklash toʻliq emas — qayta urinib koʻring');
        await put('chunks', ckey, chunk);
      }
      parts.push(chunk); done += chunk.size; onProgress({ done: Math.min(done, total), total, file: f.path });
    }
    const blob = new Blob(parts);
    if ((await sha256Hex(await blob.arrayBuffer())) !== f.sha256) {
      await del('chunks', IDBKeyRange.bound(`${fileKey(region.id, region.version, f.path)}#`, `${fileKey(region.id, region.version, f.path)}#￿`));
      throw new Error('Yuklangan fayl buzilgan (nazorat summasi mos emas) — qayta yuklanadi');
    }
    await put('files', fileKey(region.id, region.version, f.path), blob);
    await del('chunks', IDBKeyRange.bound(`${fileKey(region.id, region.version, f.path)}#`, `${fileKey(region.id, region.version, f.path)}#￿`));
    state.files[f.path] = { sha256: f.sha256, bytes: f.bytes }; state.bytes = Object.values(state.files).reduce((s, x) => s + x.bytes, 0);
    await put('packages', region.id, state);
  }
  state.status = 'ready'; state.savedAt = Date.now();
  await put('packages', region.id, state);
  if (previous && previous.version !== region.version) await removeVersion(region.id, previous.version);
  return state;
}

async function removeVersion(region: string, version: string) {
  const prefix = `${region}@${version}/`;
  await del('files', IDBKeyRange.bound(prefix, prefix + '￿'));
  await del('chunks', IDBKeyRange.bound(prefix, prefix + '￿'));
}
/** Deletes a region package (every version and unfinished chunk). */
export async function removePackage(region: string) {
  const st = await packageState(region);
  if (st) await removeVersion(region, st.version);
  await del('chunks', IDBKeyRange.bound(`${region}@`, `${region}@￿`));
  await del('packages', region);
}
/** Checks every stored file of a ready package against its checksum (used after an app update or on request). */
export async function verifyPackage(region: string): Promise<boolean> {
  const st = await packageState(region);
  if (!st || st.status !== 'ready') return false;
  for (const [path, f] of Object.entries(st.files)) {
    const b = await offlineFile(region, st.version, path);
    if (!b || (await sha256Hex(await b.arrayBuffer())) !== f.sha256) { st.status = 'partial'; delete st.files[path]; await put('packages', region, st); return false; }
  }
  return true;
}
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try { const e = await navigator.storage?.estimate?.(); return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0 } : null; } catch { return null; }
}
/** Metered/save-data connections: the app asks before a large download (never starts one by itself). */
export const meteredConnection = () => { const c = (navigator as unknown as { connection?: { saveData?: boolean; type?: string; effectiveType?: string } }).connection; return !!c && (c.saveData === true || c.type === 'cellular' || /2g|3g/.test(c.effectiveType || '')); };
