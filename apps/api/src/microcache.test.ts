import { describe, expect, it } from 'vitest';
import { cacheKey } from './microcache';

const at = (p: string) => cacheKey('http://shop.test' + p);
describe('keys of the 15-second copy (Phase 14)', () => {
  it('an invented parameter cannot force a new read of the database', () => {
    expect(at('/products?limit=24&zz=1')).toBe(at('/products?limit=24'));
    expect(at('/storefront?x=1')).toBe(at('/storefront')); expect(at('/settings?q=1')).toBe(at('/settings'));
  });
  it('the order of parameters does not matter, the values do', () => {
    expect(at('/products?page=2&limit=24')).toBe(at('/products?limit=24&page=2'));
    const asked = ['/products', '/products?page=2', '/products?q=soat', '/products?category=a', '/products?featured=1', '/products?sort=name', '/products?minPrice=1', '/products?maxPrice=1', '/products?inStock=1', '/products?promo=1', '/products?option=Rang%3AQora', '/categories'];
    expect(new Set(asked.map(at)).size).toBe(asked.length);
  });
  it('two values of one filter stay two, and an address cannot imitate another one', () => {
    expect(at('/products?option=Rang%3AQora&option=Xotira%3A128')).not.toBe(at('/products?option=Rang%3AQora'));
    expect(at('/products?q=a%26page%3D2')).not.toBe(at('/products?q=a&page=2'));
    expect(cacheKey('http://a.test/storefront')).not.toBe(cacheKey('http://b.test/storefront'));
  });
});
