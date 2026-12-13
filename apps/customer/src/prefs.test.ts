import { describe, expect, it } from 'vitest';
import type { Product } from '@fayz/shared';
import { activeFilterCount, clearHistory, filterParams, fold, loadCatalog, loadFavorites, loadHistory, logNotice, rememberSearch, saveCatalog, suggest, toggleFavorite } from './prefs';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };
const product = (id: number, name = `P${id}`) => ({ id, slug: `p-${id}`, name, price: 1000 * id, images: [`/images/${id}.png`], stock: 3 }) as unknown as Product;

describe('customer preferences (device only)', () => {
  it('toggles favourites and survives corrupt storage', () => {
    const s = mem();
    expect(toggleFavorite(s, product(1)).added).toBe(true);
    expect(toggleFavorite(s, product(2)).list.map(f => f.id)).toEqual([2, 1]);
    expect(toggleFavorite(s, product(1)).added).toBe(false);
    expect(loadFavorites(s).map(f => f.id)).toEqual([2]);
    s.setItem('fayz_favorites', '{broken'); expect(loadFavorites(s)).toEqual([]);
  });
  it('keeps 8 recent searches, newest first, without duplicates', () => {
    const s = mem();
    for (const q of ['soat', 'sumka', 'Soat', 'a', ' quloqchin  air ']) rememberSearch(s, q);
    expect(loadHistory(s)).toEqual(['quloqchin air', 'Soat', 'sumka']);
    for (let i = 0; i < 12; i++) rememberSearch(s, 'q' + i);
    expect(loadHistory(s)).toHaveLength(8);
    expect(clearHistory(s)).toEqual([]); expect(loadHistory(s)).toEqual([]);
  });
  it('suggests from local names, apostrophe- and case-insensitive, word starts first', () => {
    const names = ['Telefon gʻilofi', 'Simsiz quloqchin Air', 'Gʻilof charm', 'Ayollar sumkasi', 'Sumka shahar uchun'];
    expect(suggest("g'il", names)).toEqual(['Gʻilof charm', 'Telefon gʻilofi']);
    expect(suggest('SUMK', names)).toEqual(['Sumka shahar uchun', 'Ayollar sumkasi']);
    expect(suggest('a', names)).toEqual([]);
    expect(fold('KOʻK')).toBe("ko'k");
  });
  it('caches the catalogue for 7 days only', () => {
    const s = mem();
    saveCatalog(s, { products: [product(1)], total: 1, featured: [], categories: [] });
    expect(loadCatalog(s)?.products).toHaveLength(1);
    expect(loadCatalog(s, Date.now() + 8 * 86_400_000)).toBeNull();
  });
  it('logs each order stage once', () => {
    const s = mem();
    logNotice(s, { orderId: 1, orderNumber: 'FM-1', stage: 'confirmed', at: 1 });
    expect(logNotice(s, { orderId: 1, orderNumber: 'FM-1', stage: 'confirmed', at: 2 })).toHaveLength(1);
    expect(logNotice(s, { orderId: 1, orderNumber: 'FM-1', stage: 'on_the_way', at: 3 })[0].stage).toBe('on_the_way');
  });
  it('builds filter parameters the API understands', () => {
    expect(filterParams({ minPrice: 0, maxPrice: 0, inStock: false })).toEqual({});
    expect(filterParams({ minPrice: 50000, maxPrice: 20000, inStock: true })).toEqual({ minPrice: '50000', maxPrice: '50000', inStock: '1' });
    expect(activeFilterCount({ minPrice: 1, maxPrice: 0, inStock: true })).toBe(2);
  });
});
