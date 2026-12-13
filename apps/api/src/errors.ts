// Maps thrown errors (Zod, HTTPException, D1 busy, SQL trigger codes) to the JSON error contract the apps rely on.
// Extracted unchanged from index.ts (V2.0 Phase 02); registration order is kept by index.ts.
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ZodError } from 'zod';
import { type Env } from './lib';
import { isDbBusy } from './lib';

export function registerErrorHandler(app: Hono<Env>) {
  app.onError((error, c) => {
    if (error instanceof ZodError) return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Kiritilgan maʼlumot notoʻgʻri', details: error.flatten() } }, 400);
    if (error instanceof HTTPException) {
      let details: { code: string; message: string };
      try { details = JSON.parse(error.message); } catch { details = { code: 'HTTP_ERROR', message: error.message }; }
      return c.json({ error: details }, error.status);
    }
    console.error(JSON.stringify({ event: 'api_error', path: c.req.path, error: String(error) }));
    // D1 temporarily overloaded / unreachable: nothing was committed (batches are transactions). Tell the app to retry.
    if (isDbBusy(error)) { c.header('Retry-After', '2'); return c.json({ error: { code: 'BUSY', message: 'Server band. Bir necha soniyadan keyin qayta urinib koʻring' } }, 503); }
    if (String(error).includes('UNIQUE constraint failed')) return c.json({ error: { code: 'CONFLICT', message: 'Bu qiymat allaqachon mavjud' } }, 409);
    if (String(error).includes('VARIANT_REQUIRED')) return c.json({ error: { code: 'VARIANT_REQUIRED', message: 'Mahsulot variantini (rang, oʻlcham va h.k.) tanlang' } }, 409);
    if (String(error).includes('OUT_OF_STOCK')) return c.json({ error: { code: 'OUT_OF_STOCK', message: 'Mahsulot qoldigʻi yetarli emas' } }, 409);
    if (String(error).includes('PRICE_CHANGED')) return c.json({ error: { code: 'PRICE_CHANGED', message: 'Narx oʻzgardi, qayta urinib koʻring' } }, 409);
    if (String(error).includes('INVALID_TRANSITION')) return c.json({ error: { code: 'INVALID_TRANSITION', message: 'Buyurtma holati oʻzgardi' } }, 409);
    if (String(error).includes('STOCK_CONFLICT')) return c.json({ error: { code: 'STOCK_CONFLICT', message: 'Qoldiq yetarli emas' } }, 409);
    if (String(error).includes('OVERPAYMENT')) return c.json({ error: { code: 'OVERPAYMENT', message: 'Toʻlov buyurtma summasidan oshadi' } }, 409);
    if (String(error).includes('CANCELLED_ORDER')) return c.json({ error: { code: 'CANCELLED_ORDER', message: 'Bekor qilingan buyurtmaga toʻlov yozilmaydi' } }, 409);
    if (String(error).includes('PAID_ORDER')) return c.json({ error: { code: 'PAID_ORDER', message: 'Toʻlov qayd etilgan buyurtmani bekor qilib boʻlmaydi' } }, 409);
    if (String(error).includes('ALREADY_PAID')) return c.json({ error: { code: 'ALREADY_PAID', message: 'Buyurtma allaqachon toʻlangan' } }, 409);
    if (String(error).includes('DUPLICATE_PAYMENT')) return c.json({ error: { code: 'DUPLICATE_PAYMENT', message: 'Bu tranzaksiya raqami allaqachon qayd etilgan' } }, 409);
    if (String(error).includes('INVALID_PAYMENT_TRANSITION')) return c.json({ error: { code: 'INVALID_PAYMENT_TRANSITION', message: 'Toʻlov holatini bunday oʻzgartirib boʻlmaydi' } }, 409);
    if (String(error).includes('PAYMENT_NOT_RECEIVED')) return c.json({ error: { code: 'PAYMENT_NOT_RECEIVED', message: 'Toʻlov summasi toʻliq qabul qilinmagan' } }, 409);
    return c.json({ error: { code: 'INTERNAL_ERROR', message: 'Server xatosi' } }, 500);
  });
}
