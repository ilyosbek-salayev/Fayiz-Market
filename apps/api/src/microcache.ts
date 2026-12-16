// Short in-memory cache for the public catalogue reads that every app start and every scroll repeats.
// Why: one D1 database answered "D1 DB is overloaded" at ≈250 requests/s in the staging load test
// (docs/PERFORMANCE_REPORT.md); the Cache API is not available on *.workers.dev. Each Worker isolate keeps a copy for
// TTL_MS, so D1 sees roughly one read per isolate per URL per 15 s instead of one per request.
// Safety: only public, user-independent GET responses (status 200) are kept; any successful write handled by this
// isolate clears the cache; other isolates converge within TTL_MS. Prices and stock are always re-checked by POST
// /orders and the app re-reads the product page before checkout, so a stale list can never change what is charged.
import type { MiddlewareHandler } from 'hono';
import type { Env } from './lib';

const TTL_MS = 15_000, MAX_ENTRIES = 300, MAX_BYTES = 512 * 1024;
const CACHEABLE = /^\/(storefront|categories|settings|products)$/;
type Entry = { at: number; body: ArrayBuffer; type: string; etag: string | null; cacheControl: string | null };
const entries = new Map<string, Entry>();
const listeners: (() => void)[] = [];
/** Other per-isolate copies of shop data (commerce.ts) that must go when anything is written. */
export const onCacheClear = (fn: () => void) => { listeners.push(fn); };
export const clearMicroCache = () => { entries.clear(); listeners.forEach(fn => fn()); };

/** Parameters GET /products reads (catalog-public.ts). Anything else in the address is not part of the answer. */
const PARAMS = new Set(['page', 'limit', 'q', 'category', 'featured', 'sort', 'minPrice', 'maxPrice', 'inStock', 'option', 'promo']);
/** The same question has the same key in any order of parameters, and an invented parameter cannot force a new read of D1. */
export function cacheKey(address: string): string {
  const url = new URL(address), list: [string, string][] = [];
  if (url.pathname === '/products') url.searchParams.forEach((value, k) => { if (PARAMS.has(k)) list.push([k, value]); });
  // Only `option` may be repeated; of the others the route reads the first one. A stable sort keeps that order.
  return `${url.origin}${url.pathname}?${new URLSearchParams(list.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)))}`;
}

export const microCache: MiddlewareHandler<Env> = async (c, next) => {
  if (c.req.method !== 'GET' || !CACHEABLE.test(c.req.path)) return next();
  const key = cacheKey(c.req.url), hit = entries.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) {
    c.header('X-Fayz-Cache', 'hit');
    if (hit.cacheControl) c.header('Cache-Control', hit.cacheControl);
    if (hit.etag) {
      c.header('ETag', hit.etag);
      // Same rule as the storefront route: a list of tags, weak (W/) form accepted — the CDN weakens tags when it compresses.
      const inm = c.req.header('If-None-Match');
      if (inm && inm.split(',').map(v => v.trim().replace(/^W\//, '')).includes(hit.etag.replace(/^W\//, ''))) return c.body(null, 304);
    }
    c.header('Content-Type', hit.type);
    return c.body(hit.body.slice(0), 200);
  }
  await next();
  if (c.res.status !== 200 || c.res.headers.get('Cache-Control')?.includes('no-store')) return;
  const body = await c.res.clone().arrayBuffer();
  if (body.byteLength > MAX_BYTES) return;
  if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value!);
  entries.set(key, { at: Date.now(), body, type: c.res.headers.get('Content-Type') || 'application/json', etag: c.res.headers.get('ETag'), cacheControl: c.res.headers.get('Cache-Control') });
};
