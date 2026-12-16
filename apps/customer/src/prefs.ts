// Device-local customer preferences (V2.0 Phase 03): favourites, search history, catalogue cache for offline browsing,
// order-notice history. Pure helpers over a Storage, so they are unit-tested without a browser. Nothing here is sent
// to the server; prices and stock shown from the cache are always re-checked by the server at checkout.
import type { Product } from '@fayz/shared';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const read = <T,>(s: Store, key: string, fallback: T): T => { try { const v = s.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const write = (s: Store, key: string, value: unknown) => { try { s.setItem(key, JSON.stringify(value)); } catch { /* quota or private mode: preferences are optional */ } };

// ---------- Favourites ----------
export const FAV_KEY = 'fayz_favorites';
/** Minimal snapshot so the list renders offline; opened products are refreshed from the API. */
export type FavItem = { id: number; slug: string; name: string; price: number; image?: string; at: number };
export const favSnapshot = (p: Product): FavItem => ({ id: p.id, slug: p.slug, name: p.name, price: p.price, image: p.images?.[0], at: Date.now() });
export const loadFavorites = (s: Store): FavItem[] => read<FavItem[]>(s, FAV_KEY, []).filter(f => f && typeof f.id === 'number' && typeof f.slug === 'string');
export function toggleFavorite(s: Store, product: Product): { list: FavItem[]; added: boolean } {
  const list = loadFavorites(s), exists = list.some(f => f.id === product.id);
  const next = exists ? list.filter(f => f.id !== product.id) : [favSnapshot(product), ...list].slice(0, 200);
  write(s, FAV_KEY, next);
  return { list: next, added: !exists };
}

// ---------- Search history and suggestions ----------
export const HISTORY_KEY = 'fayz_search_history';
const norm = (q: string) => q.trim().replace(/\s+/g, ' ');
export const loadHistory = (s: Store): string[] => read<string[]>(s, HISTORY_KEY, []).filter(x => typeof x === 'string');
/** Most recent first, case-insensitive de-duplication, 8 entries, 2–60 characters. */
export function rememberSearch(s: Store, query: string): string[] {
  const q = norm(query);
  if (q.length < 2 || q.length > 60) return loadHistory(s);
  const next = [q, ...loadHistory(s).filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
  write(s, HISTORY_KEY, next);
  return next;
}
export const clearHistory = (s: Store) => { try { s.removeItem(HISTORY_KEY); } catch { /* ignore */ } return [] as string[]; };

/** Folds Uzbek apostrophe variants and case so «koʻk», «ko'k», «KO`K» match each other. */
export const fold = (text: string) => text.toLowerCase().replace(/[ʻʼ‘’`']/g, "'").replace(/ё/g, 'е');
/**
 * Suggestions from data already on the device (no search service): product and category names that contain the
 * typed text, word-start matches first. Never more than `limit`.
 */
export function suggest(query: string, names: string[], limit = 6): string[] {
  const q = fold(norm(query));
  if (q.length < 2) return [];
  const seen = new Set<string>(), tiers: string[][] = [[], [], []];
  for (const name of names) {
    const f = fold(name);
    if (!f.includes(q) || seen.has(f) || f === q) continue;
    seen.add(f);
    tiers[f.startsWith(q) ? 0 : f.includes(' ' + q) ? 1 : 2].push(name);
  }
  return tiers.flat().slice(0, limit);
}

// ---------- Catalogue cache (offline browsing, read-only) ----------
export const CATALOG_KEY = 'fayz_catalog_cache';
export type CatalogCache = { at: number; products: Product[]; total: number; featured: Product[]; categories: { id: number; name: string; slug: string }[] };
export const saveCatalog = (s: Store, data: Omit<CatalogCache, 'at'>) => write(s, CATALOG_KEY, { ...data, products: data.products.slice(0, 60), at: Date.now() });
/** Cached first page, at most 7 days old. */
export function loadCatalog(s: Store, now = Date.now()): CatalogCache | null {
  const c = read<CatalogCache | null>(s, CATALOG_KEY, null);
  return c && Array.isArray(c.products) && now - c.at < 7 * 86_400_000 ? c : null;
}

// ---------- Order notice history ----------
export const NOTICE_KEY = 'fayz_notice_log';
export type Notice = { orderId: number; orderNumber: string; stage: string; at: number };
export const loadNotices = (s: Store): Notice[] => read<Notice[]>(s, NOTICE_KEY, []);
export function logNotice(s: Store, notice: Notice): Notice[] {
  const next = [notice, ...loadNotices(s).filter(n => !(n.orderId === notice.orderId && n.stage === notice.stage))].slice(0, 30);
  write(s, NOTICE_KEY, next);
  return next;
}

// ---------- Filters ----------
export type Filters = { minPrice: number; maxPrice: number; inStock: boolean; /** only goods in a running promotion (Phase 08) */ promo?: boolean; /** variant values: {Rang:'Qora'} (Phase 12) */ options?: Record<string, string> };
export const NO_FILTERS: Filters = { minPrice: 0, maxPrice: 0, inStock: false };
export const activeFilterCount = (f: Filters) => (f.minPrice > 0 ? 1 : 0) + (f.maxPrice > 0 ? 1 : 0) + (f.inStock ? 1 : 0) + (f.promo ? 1 : 0) + Object.keys(f.options || {}).length;
/** Query parameters understood by GET /products (older servers ignore them, so results are then unfiltered). */
export function filterParams(f: Filters): Record<string, string> {
  const out: Record<string, string> = {};
  const lo = Math.max(0, Math.round(f.minPrice || 0)), hi = Math.max(0, Math.round(f.maxPrice || 0));
  if (lo > 0) out.minPrice = String(lo);
  if (hi > 0) out.maxPrice = String(hi >= lo ? hi : lo);
  if (f.inStock) out.inStock = '1';
  if (f.promo) out.promo = '1';
  return out;
}
/** One `option=Rang:Qora` per chosen variant value (several may have the same parameter name). */
export const optionParams = (f: Filters): [string, string][] => Object.entries(f.options || {}).map(([name, value]) => ['option', `${name}:${value}`]);
