// Concurrency check on the ISOLATED staging Worker (never production): N checkouts fired at the same moment against a
// product with stock S, each behaving like the app — its own orderToken, retries on network error / 5xx with
// exponential backoff (1 s, 2 s, 4 s + jitter). Expect exactly S orders, N−S «out of stock», 0 duplicates, stock 0.
//   LT_BASE=https://fayz-market-api-staging.<acct>.workers.dev node scripts/load/stock-race.mjs [N] [productSlug]
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
const BASE = (process.env.LT_BASE || '').replace(/\/$/, ''), host = (() => { try { return new URL(BASE).hostname; } catch { return ''; } })();
if (!/staging|^127\.0\.0\.1$|^localhost$/.test(host)) { console.error('REFUSED: staging or local Worker only'); process.exit(2); }
const N = Number(process.argv[2] || 150), SLUG = process.argv[3] || 'lt-stock-100';
const token = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
const product = (await (await fetch(`${BASE}/products/${SLUG}`)).json()).product;
const before = product.stock, firstTry = {}, retries = { count: 0 };
async function checkout() {
  const orderToken = token(), body = JSON.stringify({ customerName: 'Qoldiq Test', phone: '+998900000001', address: 'Staging qoldiq testi manzili', note: 'stock race', items: [{ productId: product.id, quantity: 1 }], orderToken });
  for (let attempt = 0; ; attempt++) {
    let status = 0, data = null;
    try { const r = await fetch(`${BASE}/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }); status = r.status; data = await r.json().catch(() => null); } catch { status = 0; }
    if (attempt === 0) firstTry[status] = (firstTry[status] || 0) + 1;
    if ((status === 0 || status >= 500) && attempt < 3) { retries.count++; await new Promise(r => setTimeout(r, 1000 * 2 ** attempt + Math.random() * 400)); continue; }
    return { status, id: data?.order?.id ?? null };
  }
}
const results = await Promise.all(Array.from({ length: N }, checkout));
const after = (await (await fetch(`${BASE}/products/${SLUG}`)).json()).product.stock;
const ids = results.filter(r => r.id).map(r => r.id);
const out = { at: new Date().toISOString(), target: host, attempts: N, stockBefore: before, firstAttemptStatus: firstTry, retries: retries.count,
  accepted: results.filter(r => r.status === 201 || r.status === 200).length, outOfStock409: results.filter(r => r.status === 409).length,
  failedAfterRetries: results.filter(r => ![200, 201, 409].includes(r.status)).length, duplicateOrderIds: ids.length - new Set(ids).size, stockAfter: after };
out.pass = out.accepted === Math.min(N, before) && out.stockAfter === Math.max(0, before - N) && out.duplicateOrderIds === 0 && out.failedAfterRetries === 0;
const dir = path.join(new URL('../..', import.meta.url).pathname, 'docs/v1/evidence/v1.2.4/load'); mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, `stock-race-${out.at.slice(0, 16).replace(/[:T]/g, '')}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out));
