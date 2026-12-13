// Admin products, categories, stock adjustments and image uploads.
// Extracted unchanged from index.ts (V2.0 Phase 02); registration order is kept by index.ts.
import { Hono } from 'hono';
import { z } from 'zod';
import { categorySchema, productExtrasSchema, productSchema } from '@fayz/shared';
import { fail, idFrom, parse, type Env } from './lib';
import { productSelect, rowProduct, saveVariants, withVariants } from './catalog';
import { isOwnImageUrl } from './lib';
import { limitFrom, pageFrom, ownerOnly } from './http';

export function registerAdminCatalog(app: Hono<Env>) {
  app.get('/admin/products', async c => {
    const page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit'));
    const rows = await c.env.DB.prepare(`${productSelect} ORDER BY p.id DESC LIMIT ? OFFSET ?`).bind(limit, (page - 1) * limit).all();
    const count = await c.env.DB.prepare('SELECT COUNT(*) AS total FROM products').first<{ total: number }>();
    return c.json({ products: rows.results.map(rowProduct), page, total: count?.total || 0 });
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
    const id = idFrom(c.req.param('id'));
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
