// Public catalogue reads: settings, categories, products, share page, images.
// Extracted unchanged from index.ts (V2.0 Phase 02); registration order is kept by index.ts.
import { Hono } from 'hono';
import { fail, type Env } from './lib';
import { productPage, productSelect, relatedProducts, rowProduct, withVariants, availableStockSql } from './catalog';
import { limitFrom, pageFrom } from './http';
import { promotedWhere, withPromotions } from './commerce';
import { liveFlag } from './live';
import { onCacheClear } from './microcache';
import { searchProducts, similarIds } from './search';

/** Numbers of found products, kept in this isolate for a minute and dropped by any change of the shop it handles. */
const TOTAL_MS = 60_000, totals = new Map<string, { at: number; total: number }>();
onCacheClear(() => totals.clear());

export function registerPublicCatalog(app: Hono<Env>) {
  app.get('/settings', async c => {
    const rows = await c.env.DB.prepare('SELECT key,value FROM settings').all<{ key: string; value: string }>();
    // Internal staff-only keys (analytics access, admin APK release link) are never public.
    return c.json({ settings: Object.fromEntries(rows.results.filter(row => !/^(analytics_|release_)/.test(row.key)).map(row => [row.key, row.value])) });
  });
  app.get('/categories', async c => {
    const rows = await c.env.DB.prepare('SELECT id,name,slug FROM categories ORDER BY name').all();
    return c.json({ categories: rows.results });
  });
  app.get('/products', async c => {
    const page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit'));
    const search = (c.req.query('q') || '').trim().slice(0, 100);
    const category = c.req.query('category');
    const featured = c.req.query('featured');
    const sort = c.req.query('sort') || 'newest';
    const order = ({ newest: 'p.created_at DESC,p.id DESC', relevance: 'p.created_at DESC,p.id DESC', price_asc: 'p.price ASC,p.id DESC', price_desc: 'p.price DESC,p.id DESC', name: 'p.name ASC,p.id DESC' } as Record<string, string>)[sort];
    if (!order) fail(400, 'INVALID_SORT', 'Saralash notoʻgʻri');
    const where = [`p.active=1`]; const values: (string | number)[] = [];
    // Phase 12 (flag smart_search): ranked ids first, every filter below is still read from the live tables. A text without
    // letters or digits («%») and an index that is still being built use the previous plain search.
    const smart = await liveFlag(c.env, 'smart_search'), found = search && smart ? await searchProducts(c.env.DB, search) : null;
    if (search && smart) c.header('Cache-Control', 'no-store'); // not kept in the isolate (microcache.ts): a hidden product leaves a search at once
    // Found products come first in FROM, so only they are read; `key` is their place in the answer of the search.
    const from = `${found ? 'json_each(?) j CROSS JOIN products p ON p.id=j.value' : 'products p'}${category ? ' JOIN categories c ON c.id=p.category_id' : ''}`;
    if (found) values.push(JSON.stringify(found.ids));
    // D1 refuses LIKE patterns over 50 bytes; a longer text is compared the same way (ASCII case ignored) without a pattern.
    else if (search) { const like = `%${search.replace(/[\\%_]/g, ch => '\\' + ch)}%`, short = new TextEncoder().encode(like).length <= 50; where.push(short ? "(p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')" : '(instr(lower(p.name),lower(?))>0 OR instr(lower(p.description),lower(?))>0)'); values.push(...(short ? [like, like] : [search, search])); }
    if (category) { where.push('c.slug=?'); values.push(category); }
    if (featured === '1') where.push('p.featured=1');
    // V2.0 Phase 03 filters (additive; older apps never send them): price range in soʻm and «in stock only».
    const minPrice = Number(c.req.query('minPrice')), maxPrice = Number(c.req.query('maxPrice'));
    if (Number.isSafeInteger(minPrice) && minPrice > 0) { where.push('p.price>=?'); values.push(minPrice); }
    if (Number.isSafeInteger(maxPrice) && maxPrice > 0) { where.push('p.price<=?'); values.push(maxPrice); }
    if (c.req.query('inStock') === '1') where.push(`${availableStockSql}>0`);
    // «Rang:Qora» (repeatable): one and the same variant has every chosen value — and is in stock when that is asked too.
    const picked = smart ? (c.req.queries('option') || []).slice(0, 5).map(o => [o.slice(0, o.indexOf(':')), o.slice(o.indexOf(':') + 1)]).filter(([k, v]) => k && v) : [];
    if (picked.length) { where.push(`EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.active=1${c.req.query('inStock') === '1' ? ' AND v.stock>0' : ''}${picked.map(() => ' AND EXISTS(SELECT 1 FROM json_each(v.options) o WHERE o.key=? AND o.value=?)').join('')})`); values.push(...picked.flat()); }
    if (c.req.query('promo') === '1') { const promoted = await promotedWhere(c.env); where.push(promoted.sql); values.push(...promoted.values); }
    const sqlWhere = where.join(' AND ');
    // «Jami N ta» is a pass over every product on sale: the next pages of the same question use the number of the first one.
    const asked = JSON.stringify([from, sqlWhere, values]), known = totals.get(asked), fresh = known && Date.now() - known.at < TOTAL_MS;
    const [rows, counted] = await c.env.DB.batch([
      c.env.DB.prepare(productPage(from, sqlWhere, order!, found && sort === 'relevance' ? 'j.key' : '')).bind(...values, limit, (page - 1) * limit),
      ...(fresh ? [] : [c.env.DB.prepare(`SELECT COUNT(*) AS total FROM ${from} WHERE ${sqlWhere}`).bind(...values)]),
    ]), total = fresh ? known.total : (counted.results[0] as { total: number }).total;
    if (!fresh) { if (totals.size >= 200) totals.clear(); totals.set(asked, { at: Date.now(), total }); }
    return c.json({ products: await withPromotions(c.env, (rows.results as Record<string, unknown>[]).map(rowProduct)), page, limit, total, ...(found?.approx ? { approx: true } : {}) });
  });
  /** Variant values customers can filter by: only of products on sale (read once when the filter sheet opens). */
  app.get('/search/options', async c => {
    if (!await liveFlag(c.env, 'smart_search')) fail(404, 'FEATURE_DISABLED', 'Bu boʻlim hozircha yoqilmagan');
    const rows = (await c.env.DB.prepare(`SELECT o.key AS name,o.value AS value,COUNT(DISTINCT v.product_id) AS products FROM product_variants v JOIN products p ON p.id=v.product_id AND p.active=1 JOIN json_each(v.options) o WHERE v.active=1 GROUP BY 1,2 ORDER BY 1,3 DESC,2 LIMIT 200`).all<{ name: string; value: string; products: number }>()).results;
    const names = [...new Set(rows.map(r => r.name))].slice(0, 8);
    c.header('Cache-Control', 'no-store');
    return c.json({ options: names.map(name => ({ name, values: rows.filter(r => r.name === name).map(r => r.value).slice(0, 30) })) });
  });
  app.get('/products/:slug', async c => {
    const row = await c.env.DB.prepare(`${productSelect} WHERE p.slug=? AND p.active=1`).bind(c.req.param('slug')).first();
    if (!row) fail(404, 'NOT_FOUND', 'Mahsulot topilmadi');
    const [product] = await withPromotions(c.env, [await withVariants(c.env.DB, rowProduct(row!))]);
    return c.json({ product });
  });
  app.get('/products/:slug/related', async c => {
    const row = await c.env.DB.prepare(`${productSelect} WHERE p.slug=? AND p.active=1`).bind(c.req.param('slug')).first();
    if (!row) fail(404, 'NOT_FOUND', 'Mahsulot topilmadi');
    const product = rowProduct(row!), limit = Math.min(12, Math.max(1, Number(c.req.query('limit')) || 8));
    if (await liveFlag(c.env, 'smart_search')) {
      c.header('Cache-Control', 'no-store');
      const ids = await similarIds(c.env.DB, { id: Number(product.id), name: String(product.name), categoryId: Number(product.categoryId) }, availableStockSql, limit);
      const rows = (await c.env.DB.prepare(`${productSelect} WHERE +p.active=1 AND p.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all()).results.map(rowProduct);
      return c.json({ products: await withPromotions(c.env, rows.sort((a, b) => ids.indexOf(Number(a.id)) - ids.indexOf(Number(b.id)))), similar: true });
    }
    return c.json({ products: await withPromotions(c.env, await relatedProducts(c.env.DB, { id: Number(product.id), categoryId: Number(product.categoryId), attributes: product.attributes }, limit)) });
  });
  app.get('/p/:slug', async c => {
    const row = await c.env.DB.prepare(`${productSelect} WHERE p.slug=? AND p.active=1`).bind(c.req.param('slug')).first();
    if (!row) fail(404, 'NOT_FOUND', 'Mahsulot topilmadi');
    const product = rowProduct(row!);
    const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] || char);
    const title = escape(product.name), description = escape(String(product.description).slice(0, 160));
    const url = `${c.env.PUBLIC_BASE_URL}/p/${product.slug}`;
    return c.html(`<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} — Fayz Market</title><meta name="description" content="${description}"><meta property="og:title" content="${title} — Fayz Market"><meta property="og:description" content="${description}"><meta property="og:type" content="product"><meta property="og:url" content="${escape(url)}">${product.images[0] ? `<meta property="og:image" content="${escape(product.images[0])}">` : ''}</head><body style="font-family:system-ui;max-width:600px;margin:40px auto;padding:16px"><h1>${title}</h1>${product.images[0] ? `<img src="${escape(product.images[0])}" alt="${title}" style="max-width:100%;border-radius:16px">` : ''}<p>${description}</p><strong>${escape(product.price)} soʻm</strong><p><a href="fayzmarket://p/${escape(product.slug)}">Fayz Market ilovasida ochish</a></p></body></html>`);
  });
  app.get('/images/:key', async c => {
    const key = c.req.param('key');
    if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(key)) fail(400, 'INVALID_IMAGE', 'Rasm nomi notoʻgʻri');
    // A picture never changes under its name (a new upload gets a new random name), so a phone keeps it for a year and one that
    // asks again is answered without reading R2.
    const headers = { ETag: `"${key}"`, 'Cache-Control': 'public, max-age=31536000, immutable' };
    if ((c.req.header('If-None-Match') || '').split(',').some(t => t.trim().replace(/^W\//, '') === headers.ETag)) return c.body(null, 304, headers);
    const image = await c.env.IMAGES.get(key);
    if (!image) fail(404, 'NOT_FOUND', 'Rasm topilmadi');
    return new Response(image!.body, { headers: { ...headers, 'Content-Type': image!.httpMetadata?.contentType || 'image/jpeg', 'Content-Length': String(image!.size) } });
  });
}
