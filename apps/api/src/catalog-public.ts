// Public catalogue reads: settings, categories, products, share page, images.
// Extracted unchanged from index.ts (V2.0 Phase 02); registration order is kept by index.ts.
import { Hono } from 'hono';
import { fail, type Env } from './lib';
import { productSelect, relatedProducts, rowProduct, withVariants, availableStockSql } from './catalog';
import { limitFrom, pageFrom } from './http';
import { promotedWhere, withPromotions } from './commerce';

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
    const order = ({ newest: 'p.created_at DESC,p.id DESC', price_asc: 'p.price ASC,p.id DESC', price_desc: 'p.price DESC,p.id DESC', name: 'p.name ASC,p.id DESC' } as Record<string, string>)[sort];
    if (!order) fail(400, 'INVALID_SORT', 'Saralash notoʻgʻri');
    const where = [`p.active=1`]; const values: (string | number)[] = [];
    if (search) { const like = `%${search.replace(/[\\%_]/g, ch => '\\' + ch)}%`; where.push("(p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')"); values.push(like, like); }
    if (category) { where.push('c.slug=?'); values.push(category); }
    if (featured === '1') where.push('p.featured=1');
    // V2.0 Phase 03 filters (additive; older apps never send them): price range in soʻm and «in stock only».
    const minPrice = Number(c.req.query('minPrice')), maxPrice = Number(c.req.query('maxPrice'));
    if (Number.isSafeInteger(minPrice) && minPrice > 0) { where.push('p.price>=?'); values.push(minPrice); }
    if (Number.isSafeInteger(maxPrice) && maxPrice > 0) { where.push('p.price<=?'); values.push(maxPrice); }
    if (c.req.query('inStock') === '1') where.push(`${availableStockSql}>0`);
    if (c.req.query('promo') === '1') { const promoted = await promotedWhere(c.env); where.push(promoted.sql); values.push(...promoted.values); }
    const sqlWhere = where.join(' AND ');
    const count = await c.env.DB.prepare(`SELECT COUNT(*) AS total FROM products p JOIN categories c ON c.id=p.category_id WHERE ${sqlWhere}`).bind(...values).first<{ total: number }>();
    const rows = await c.env.DB.prepare(`${productSelect} WHERE ${sqlWhere} ORDER BY ${order} LIMIT ? OFFSET ?`).bind(...values, limit, (page - 1) * limit).all();
    return c.json({ products: await withPromotions(c.env, rows.results.map(rowProduct)), page, limit, total: count?.total || 0 });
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
    const product = rowProduct(row!);
    return c.json({ products: await withPromotions(c.env, await relatedProducts(c.env.DB, { id: Number(product.id), categoryId: Number(product.categoryId), attributes: product.attributes }, Math.min(12, Math.max(1, Number(c.req.query('limit')) || 8)))) });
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
    const image = await c.env.IMAGES.get(key);
    if (!image) fail(404, 'NOT_FOUND', 'Rasm topilmadi');
    return new Response(image!.body, { headers: { 'Content-Type': image!.httpMetadata?.contentType || 'image/jpeg', 'Cache-Control': 'public,max-age=86400' } });
  });
}
