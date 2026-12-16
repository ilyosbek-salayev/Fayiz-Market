// Admin products, categories, stock adjustments and image uploads.
// Extracted unchanged from index.ts (V2.0 Phase 02); registration order is kept by index.ts.
import { Hono } from 'hono';
import { z } from 'zod';
import { categorySchema, productExtrasSchema, productSchema } from '@fayz/shared';
import { audit, fail, idFrom, parse, type Env } from './lib';
import { availableStockSql, productPage, productSelect, rowProduct, saveVariants, withVariants } from './catalog';
import { isOwnImageUrl } from './lib';
import { limitFrom, pageFrom, ownerOnly } from './http';
import { adjustGate } from './inventory';

/** Active products with 1…LOW_STOCK units a customer can buy are «kam qolgan» (low-stock warning in Admin). */
export const LOW_STOCK = 5;

export function registerAdminCatalog(app: Hono<Env>) {
  // V2.0 Phase 04.1 (additive): optional q / filter / sort. Without them the list is exactly as before (newest first).
  app.get('/admin/products', async c => {
    const page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit'));
    const q = (c.req.query('q') || '').trim().slice(0, 100), filter = c.req.query('filter') || '', sort = c.req.query('sort') || 'newest';
    const filters: Record<string, string> = { '': '', active: 'p.active=1', hidden: 'p.active=0', low: `p.active=1 AND ${availableStockSql} BETWEEN 1 AND ${LOW_STOCK}`, out: `p.active=1 AND ${availableStockSql}<=0` };
    const orders: Record<string, string> = { newest: 'p.id DESC', name: 'p.name COLLATE NOCASE ASC, p.id DESC', price: 'p.price ASC, p.id DESC', stock: `${availableStockSql} ASC, p.id DESC` };
    if (!(filter in filters)) fail(400, 'INVALID_FILTER', 'Filtr notoʻgʻri');
    if (!(sort in orders)) fail(400, 'INVALID_SORT', 'Saralash notoʻgʻri');
    const where: string[] = filters[filter] ? [filters[filter]] : [], binds: (string | number)[] = [];
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, ch => '\\' + ch)}%`;
      where.push("(p.name LIKE ? ESCAPE '\\' OR p.slug LIKE ? ESCAPE '\\'" + (/^\d{1,9}$/.test(q) ? ' OR p.id=?' : '') + ')');
      binds.push(like, like, ...(/^\d{1,9}$/.test(q) ? [Number(q)] : []));
    }
    const sqlWhere = where.length ? ` WHERE ${where.join(' AND ')}` : '';
    const rows = await c.env.DB.prepare(productPage('products p', where.join(' AND '), orders[sort])).bind(...binds, limit, (page - 1) * limit).all();
    const count = await c.env.DB.prepare(`SELECT COUNT(*) AS total FROM products p${sqlWhere}`).bind(...binds).first<{ total: number }>();
    return c.json({ products: rows.results.map(rowProduct), page, total: count?.total || 0 });
  });
  // Bulk show/hide and featured flag (max 50 ids); the same columns the product form and DELETE change. Audited.
  app.post('/admin/products/bulk', async c => {
    const input = await parse(c, z.object({ ids: z.array(z.number().int().positive()).min(1).max(50), action: z.enum(['activate', 'hide', 'feature', 'unfeature']) }));
    const ids = [...new Set(input.ids)];
    const [column, value] = ({ activate: ['active', 1], hide: ['active', 0], feature: ['featured', 1], unfeature: ['featured', 0] } as const)[input.action];
    const result = await c.env.DB.prepare(`UPDATE products SET ${column}=?,updated_at=CURRENT_TIMESTAMP WHERE id IN (${ids.map(() => '?').join(',')})`).bind(value, ...ids).run();
    await audit(c.env.DB, c.get('admin').id, 'product.bulk', `products:${ids.length}`, { action: input.action, ids });
    return c.json({ ok: true, changed: result.meta.changes });
  });
  // Quick price edit of a product without variants (variant prices stay in the product form). Audited.
  app.patch('/admin/products/:id/price', async c => {
    const id = idFrom(c.req.param('id'));
    const input = await parse(c, z.object({ price: productSchema.shape.price, comparePrice: z.number().int().nonnegative().optional() }));
    const row = await c.env.DB.prepare('SELECT price,compare_price,(SELECT COUNT(*) FROM product_variants WHERE product_id=products.id) AS variants FROM products WHERE id=?').bind(id).first<{ price: number; compare_price: number | null; variants: number }>();
    if (!row) fail(404, 'NOT_FOUND', 'Mahsulot topilmadi');
    if (row!.variants > 0) fail(409, 'VARIANT_PRICE', 'Variantli mahsulot narxi mahsulot formasida, har bir variant uchun oʻzgaradi');
    const compare = input.comparePrice ?? Number(row!.compare_price || 0);
    if (compare && compare <= input.price) fail(400, 'COMPARE_PRICE', 'Chegirmagacha narx joriy narxdan katta boʻlishi kerak');
    await c.env.DB.prepare('UPDATE products SET price=?,compare_price=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(input.price, compare, id).run();
    await audit(c.env.DB, c.get('admin').id, 'product.price', `product:${id}`, { from: row!.price, to: input.price, compareFrom: Number(row!.compare_price || 0), compareTo: compare });
    return c.json({ ok: true });
  });
  app.get('/admin/products/:id', async c => {
    const row = await c.env.DB.prepare(`${productSelect} WHERE p.id=?`).bind(idFrom(c.req.param('id'))).first();
    if (!row) fail(404, 'NOT_FOUND', 'Mahsulot topilmadi');
    return c.json({ product: await withVariants(c.env.DB, rowProduct(row!), true) });
  });
  const productInput = productSchema.extend(productExtrasSchema.shape);
  type ProductBody = z.infer<typeof productInput>;
  /** Variant images must be this shop's own uploads (or one of the product's photos). */
  function checkProductExtras(c: { env: Env['Bindings'] }, input: ProductBody) {
    if (input.comparePrice && input.comparePrice <= input.price && !input.variants?.length) fail(400, 'COMPARE_PRICE', 'Chegirmagacha narx joriy narxdan katta boʻlishi kerak');
    for (const v of input.variants || []) if (v.image && !input.images.includes(v.image) && !isOwnImageUrl(c.env, v.image)) fail(400, 'INVALID_IMAGE', 'Variant rasmi shu doʻkonga yuklangan rasm boʻlishi kerak');
    if (input.variants && !input.options) fail(400, 'VARIANT_OPTIONS', 'Variantlar bilan birga variant turlari (options) ham yuborilishi kerak');
  }
  const extrasUpdate = (db: D1Database, id: number, input: ProductBody) => db.prepare('UPDATE products SET compare_price=COALESCE(?,compare_price),options=COALESCE(?,options),attributes=COALESCE(?,attributes) WHERE id=?')
    .bind(input.comparePrice ?? null, input.options ? JSON.stringify(input.options) : null, input.attributes ? JSON.stringify(input.attributes) : null, id);
  app.post('/admin/products', async c => {
    const input = await parse(c, productInput);
    checkProductExtras(c, input);
    const category = await c.env.DB.prepare('SELECT id FROM categories WHERE id=?').bind(input.categoryId).first();
    if (!category) fail(400, 'INVALID_CATEGORY', 'Kategoriya topilmadi');
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO products(name,slug,description,category_id,price,stock,active,featured) VALUES(?,?,?,?,?,?,?,?)').bind(input.name, input.slug, input.description, input.categoryId, input.price, input.variants?.length ? 0 : input.stock, Number(input.active), Number(input.featured)),
      ...input.images.map((url, position) => c.env.DB.prepare('INSERT INTO product_images(product_id,url,position) VALUES((SELECT id FROM products WHERE slug=?),?,?)').bind(input.slug, url, position))
    ]);
    const row = await c.env.DB.prepare('SELECT id FROM products WHERE slug=?').bind(input.slug).first<{ id: number }>();
    if (!row) fail(500, 'CREATE_FAILED', 'Mahsulot yaratilmadi');
    try {
      await c.env.DB.batch([extrasUpdate(c.env.DB, row!.id, input), ...(input.variants ? await saveVariants(c.env.DB, row!.id, input.options || [], input.variants) : [])]);
    } catch (error) {
      // Invalid variants must not leave a half-created product behind.
      await c.env.DB.batch([c.env.DB.prepare('DELETE FROM product_images WHERE product_id=?').bind(row!.id), c.env.DB.prepare('DELETE FROM products WHERE id=?').bind(row!.id)]);
      throw error;
    }
    return c.json({ id: row!.id }, 201);
  });
  app.put('/admin/products/:id', async c => {
    const id = idFrom(c.req.param('id')), input = await parse(c, productInput);
    checkProductExtras(c, input);
    const exists = await c.env.DB.prepare('SELECT id FROM products WHERE id=?').bind(id).first();
    if (!exists) fail(404, 'NOT_FOUND', 'Mahsulot topilmadi');
    // Validate variants before anything is written; an older admin app (no `variants` field) leaves them as they are.
    const variantStatements = input.variants ? await saveVariants(c.env.DB, id, input.options || [], input.variants) : [];
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE products SET name=?,slug=?,description=?,category_id=?,price=?,active=?,featured=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(input.name, input.slug, input.description, input.categoryId, input.price, Number(input.active), Number(input.featured), id),
      c.env.DB.prepare('DELETE FROM product_images WHERE product_id=?').bind(id),
      ...input.images.map((url, position) => c.env.DB.prepare('INSERT INTO product_images(product_id,url,position) VALUES(?,?,?)').bind(id, url, position)),
      extrasUpdate(c.env.DB, id, input),
      ...variantStatements,
    ]);
    return c.json({ ok: true });
  });
  app.delete('/admin/products/:id', async c => { const id = idFrom(c.req.param('id')); const row = await c.env.DB.prepare('UPDATE products SET active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(id).run(); if (!row.meta.changes) fail(404, 'NOT_FOUND', 'Mahsulot topilmadi'); return c.json({ ok: true }); });
  app.post('/admin/categories', async c => { const input = await parse(c, categorySchema); const row = await c.env.DB.prepare('INSERT INTO categories(name,slug) VALUES(?,?) RETURNING id').bind(input.name, input.slug).first<{ id: number }>(); return c.json({ id: row?.id }, 201); });
  app.put('/admin/categories/:id', async c => { const input = await parse(c, categorySchema); const row = await c.env.DB.prepare('UPDATE categories SET name=?,slug=? WHERE id=?').bind(input.name, input.slug, idFrom(c.req.param('id'))).run(); if (!row.meta.changes) fail(404, 'NOT_FOUND', 'Kategoriya topilmadi'); return c.json({ ok: true }); });
  app.delete('/admin/categories/:id', async c => { ownerOnly(c); const row = await c.env.DB.prepare('DELETE FROM categories WHERE id=?').bind(idFrom(c.req.param('id'))).run(); if (!row.meta.changes) fail(404, 'NOT_FOUND', 'Kategoriya topilmadi'); return c.json({ ok: true }); });
  app.post('/admin/products/:id/adjust-stock', async c => {
    const id = idFrom(c.req.param('id')); await adjustGate(c);
    const input = await parse(c, z.object({ delta: z.number().int().refine(n => n !== 0), reason: z.string().trim().min(3).max(250), variantId: z.number().int().positive().optional() }));
    const product = await c.env.DB.prepare('SELECT id,(SELECT COUNT(*) FROM product_variants WHERE product_id=products.id) AS variants FROM products WHERE id=?').bind(id).first<{ id: number; variants: number }>();
    if (!product) fail(404, 'NOT_FOUND', 'Mahsulot topilmadi');
    if (product!.variants > 0 && !input.variantId) fail(400, 'VARIANT_REQUIRED', 'Bu mahsulot variantli — qoldiq qaysi variant uchunligini tanlang');
    if (!product!.variants && input.variantId) fail(400, 'VARIANT_INVALID', 'Bu mahsulotda variant yoʻq');
    await c.env.DB.prepare('INSERT INTO inventory_adjustments(product_id,admin_id,delta,reason,variant_id) VALUES(?,?,?,?,?)').bind(id, c.get('admin').id, input.delta, input.reason, input.variantId ?? null).run();
    return c.json({ ok: true });
  });
  app.post('/admin/images', async c => {
    const type = c.req.header('Content-Type') || '';
    const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[type];
    if (!ext) fail(415, 'INVALID_IMAGE_TYPE', 'JPEG, PNG yoki WebP kerak');
    const bytes = await c.req.arrayBuffer();
    if (bytes.byteLength < 10 || bytes.byteLength > 5_000_000) fail(413, 'INVALID_IMAGE_SIZE', 'Rasm 5 MB dan kichik boʻlishi kerak');
    const header = new Uint8Array(bytes.slice(0, 12));
    const valid = ext === 'jpg' ? header[0] === 0xff && header[1] === 0xd8 : ext === 'png' ? header.slice(0, 4).every((v, i) => v === [137, 80, 78, 71][i]) : String.fromCharCode(...header.slice(0, 4)) === 'RIFF' && String.fromCharCode(...header.slice(8, 12)) === 'WEBP';
    if (!valid) fail(415, 'INVALID_IMAGE', 'Rasm fayli notoʻgʻri');
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const key = `${Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 32)}.${ext}`;
    await c.env.IMAGES.put(key, bytes, { httpMetadata: { contentType: type } });
    return c.json({ url: `${c.env.PUBLIC_BASE_URL}/images/${key}` }, 201);
  });
}
