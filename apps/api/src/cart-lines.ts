// Cart lines priced from D1: one line per product + variant, with the stock and variant checks every checkout needs.
// Moved unchanged from orders.ts (V2.0 Phase 08) so POST /orders and POST /pricing/quote share one implementation.
import { variantLabel, type ProductOption } from '@fayz/shared';
import { fail } from './lib';

export type CartItemInput = { productId: number; variantId?: number; quantity: number };
export type CartLine = { productId: number; variantId: number | null; quantity: number; name: string; label: string; price: number; compare: number; categoryId: number };

export async function priceLines(db: D1Database, items: CartItemInput[]): Promise<CartLine[]> {
  // One line per product + variant. Prices, stock and the variant↔product pairing come from D1 only.
  const merged = new Map<string, { productId: number; variantId: number | null; quantity: number }>();
  for (const item of items) {
    const key = `${item.productId}:${item.variantId ?? 0}`, line = merged.get(key);
    merged.set(key, { productId: item.productId, variantId: item.variantId ?? null, quantity: (line?.quantity || 0) + item.quantity });
  }
  const lines = [...merged.values()];
  if (lines.some(l => l.quantity > 99)) fail(400, 'INVALID_QUANTITY', 'Miqdor juda koʻp');
  const ids = [...new Set(lines.map(l => l.productId))], variantIds = lines.flatMap(l => l.variantId ? [l.variantId] : []);
  const products = new Map((await db.prepare(`SELECT id,name,price,compare_price,stock,active,options,category_id,(SELECT COUNT(*) FROM product_variants v WHERE v.product_id=products.id AND v.active=1) AS variant_count FROM products WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<{ id: number; name: string; price: number; compare_price: number; stock: number; active: number; options: string; category_id: number; variant_count: number }>()).results.map(r => [r.id, r]));
  const variants = new Map(variantIds.length ? (await db.prepare(`SELECT id,product_id,options,price,compare_price,stock,active FROM product_variants WHERE id IN (${variantIds.map(() => '?').join(',')})`).bind(...variantIds).all<{ id: number; product_id: number; options: string; price: number; compare_price: number; stock: number; active: number }>()).results.map(r => [r.id, r]) : []);
  const simpleUnits = new Map<number, number>();
  return lines.map(line => {
    const product = products.get(line.productId);
    if (!product || !product.active) fail(409, 'OUT_OF_STOCK', 'Mahsulot sotuvda yoʻq');
    const categoryId = product!.category_id;
    if (line.variantId == null) {
      if (product!.variant_count > 0) fail(409, 'VARIANT_REQUIRED', `«${product!.name}»: variantni (rang, oʻlcham va h.k.) tanlang`);
      simpleUnits.set(product!.id, (simpleUnits.get(product!.id) || 0) + line.quantity);
      if (product!.stock < simpleUnits.get(product!.id)!) fail(409, 'OUT_OF_STOCK', `«${product!.name}» qoldigʻi yetarli emas`);
      return { ...line, categoryId, name: product!.name, label: '', price: product!.price, compare: product!.compare_price };
    }
    const variant = variants.get(line.variantId);
    if (!variant || variant.product_id !== product!.id) fail(409, 'VARIANT_INVALID', 'Tanlangan variant bu mahsulotga tegishli emas');
    if (!variant!.active || variant!.stock < line.quantity) fail(409, 'OUT_OF_STOCK', `«${product!.name}» — tanlangan variant qoldigʻi yetarli emas`);
    let axes: ProductOption[] = []; try { axes = JSON.parse(product!.options); } catch { /* none */ }
    let options: Record<string, string> = {}; try { options = JSON.parse(variant!.options); } catch { /* none */ }
    const label = variantLabel(options, axes);
    return { ...line, categoryId, name: label ? `${product!.name} (${label})` : product!.name, label, price: variant!.price, compare: variant!.compare_price };
  });
}
