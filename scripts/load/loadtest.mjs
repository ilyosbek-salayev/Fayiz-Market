// Staged load test for the ISOLATED staging Worker (never production). No extra tools: Node fetch + WebSocket.
//   LT_BASE=https://fayz-market-api-staging.<acct>.workers.dev LT_TOKEN_FILE=<file with a staging admin token> \
//   node scripts/load/loadtest.mjs [50,100,250,...]
// Realistic shopper: think time 3–7 s between actions, browse 55 % · search 20 % · lists 10 % · heartbeat 10 % ·
// order ~1 in 60 actions; analytics batches like the app (every 3rd action). 2 admin dashboards poll every 5 s; 20
// realtime WebSockets listen to OrderHub. A stage is passed only if p95 < 500 ms and errors < 0.1 %; the next stage
// runs only after a passed stage. Budgets keep the shared Cloudflare account's daily quota for production.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const BASE = (process.env.LT_BASE || '').replace(/\/$/, '');
const host = (() => { try { return new URL(BASE).hostname; } catch { return ''; } })();
if (!/staging|^127\.0\.0\.1$|^localhost$/.test(host)) { console.error('REFUSED: LT_BASE must be the staging Worker or a local Worker, never production'); process.exit(2); }
const TOKEN = readFileSync(process.env.LT_TOKEN_FILE, 'utf8').trim();
const STAGES = (process.argv[2] || '50,100,250,500,1000,2500,5000,10000').split(',').map(Number);
const STAGE_S = Number(process.env.LT_STAGE_SECONDS || 40), MAX_REQUESTS = Number(process.env.LT_MAX_REQUESTS || 50000), MAX_WRITES = Number(process.env.LT_MAX_WRITES || 40000);
const ROOT = new URL('../..', import.meta.url).pathname;
const OUT = path.join(ROOT, 'docs/v1/evidence/v1.2.4/load'); mkdirSync(OUT, { recursive: true });
const pause = ms => new Promise(r => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), b => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'[b & 63]).join('');
const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);

let totalRequests = 0, estWrites = 0, stopAll = '';
function newStats() { return { lat: [], groups: {}, errors: 0, timeouts: 0, expected409: 0, rateLimited: 0, codes: {}, requests: 0, orders: 0, ws: 0 }; }
let S = newStats();
async function req(group, p, init = {}, okCodes = [200, 201, 204, 304]) {
  if (totalRequests >= MAX_REQUESTS) { stopAll ||= `request budget ${MAX_REQUESTS} reached`; return null; }
  totalRequests++; S.requests++;
  const t0 = performance.now(), ac = new AbortController(), timer = setTimeout(() => ac.abort(), 10_000);
  try {
    const r = await fetch(BASE + p, { ...init, signal: ac.signal, headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } });
    await r.arrayBuffer();
    const ms = performance.now() - t0; S.lat.push(ms); (S.groups[group] ||= []).push(ms); S.codes[r.status] = (S.codes[r.status] || 0) + 1;
    // 429 on analytics = the per-IP session-start limit (all virtual users share this Mac's IP): expected, not an error.
    if (!okCodes.includes(r.status)) { if (r.status === 409) S.expected409++; else if (r.status === 429 && group === 'analytics') S.rateLimited++; else S.errors++; }
    return r.status;
  } catch { S.timeouts++; S.errors++; return 0; } finally { clearTimeout(timer); }
}
const q = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]); };

async function shopper(until) {
  const session = { id: rid(), visitor: rid(), platform: 'android', appVersion: '1.2.4', build: 'lt', os: 'android', source: 'direct', campaign: '' };
  let seq = 0, step = 0, pending = [];
  const flush = async (start = false) => { const events = pending.splice(0); estWrites += 1 + Math.min(4, events.length) + (start ? 3 : 0); await req('analytics', '/analytics/events', { method: 'POST', body: JSON.stringify({ session: { ...session, start }, events }) }); };
  await req('storefront', '/storefront'); pending.push({ seq: ++seq, name: 'app_open' }, { seq: ++seq, name: 'session_start' }); await flush(true);
  while (Date.now() < until && !stopAll) {
    await pause(rnd(3000, 7000)); if (Date.now() >= until || stopAll) break;
    const r = Math.random(); step++;
    if (r < 0.55) { await req('catalog', '/products?page=1&limit=20&sort=newest'); if (Math.random() < 0.6) { await req('product', '/products/lt-a'); pending.push({ seq: ++seq, name: 'product_view', productId: 2 }); } pending.push({ seq: ++seq, name: 'screen_view', screen: 'catalog' }); }
    else if (r < 0.75) { await req('search', `/products?q=${encodeURIComponent(['soat', 'lt', 'sumka', 'telefon'][step % 4])}`); pending.push({ seq: ++seq, name: 'search' }); }
    else if (r < 0.85) { await req('lists', '/categories'); await req('lists', '/settings'); }
    else if (r < 0.95) { await flush(); continue; }
    else if (Math.random() < 0.33) { // ~1 order per 60 actions: realistic checkout share
      pending.push({ seq: ++seq, name: 'add_to_cart', productId: 2 }, { seq: ++seq, name: 'checkout_start' });
      estWrites += 14; S.orders++;
      await req('order', '/orders', { method: 'POST', body: JSON.stringify({ customerName: 'Yuklama Test', phone: '+998900000000', address: 'Staging yuklama testi manzili', note: 'load test', items: [{ productId: 2, quantity: 1 }], analyticsSession: session.id }) });
    }
    if (step % 3 === 0 && pending.length) await flush();
  }
  pending.push({ seq: ++seq, name: 'session_end' }); await flush();
}
async function adminDash(until) {
  const auth = { Authorization: `Bearer ${TOKEN}` };
  while (Date.now() < until && !stopAll) {
    await Promise.all([req('admin', '/admin/orders?page=1', { headers: auth }), req('admin', '/admin/sync', { headers: auth })]);
    await req('admin-analytics', `/admin/analytics?from=${today}&to=${today}`, { headers: auth });
    await req('admin', '/admin/reports/summary', { headers: auth });
    await pause(5000);
  }
}
function realtime(n) {
  const sockets = [];
  for (let i = 0; i < n; i++) {
    try { const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/admin/realtime', ['fayz.v1', TOKEN]); ws.addEventListener('message', () => { S.ws++; }); sockets.push(ws); } catch { /* counted as missing */ }
  }
  return sockets;
}

const report = [];
console.log(`target ${host} · stages ${STAGES.join(',')} · ${STAGE_S}s each · budgets ${MAX_REQUESTS} requests / ~${MAX_WRITES} D1 rows written`);
const sockets = realtime(20); await pause(3000);
const openSockets = sockets.filter(s => s.readyState === 1).length;
for (const vus of STAGES) {
  if (stopAll) break;
  if (estWrites > MAX_WRITES * 0.9 || totalRequests > MAX_REQUESTS * 0.9) { stopAll = 'budget would be exceeded by the next stage'; break; }
  S = newStats(); const started = Date.now(), until = started + STAGE_S * 1000;
  // Ramp up over 10 s so the stage is not one synchronized burst.
  const jobs = [adminDash(until), adminDash(until)];
  for (let i = 0; i < vus; i++) { jobs.push(pause((i / vus) * 10_000).then(() => shopper(until))); }
  await Promise.all(jobs);
  const secs = (Date.now() - started) / 1000, errRate = S.requests ? S.errors / S.requests : 0;
  const row = { vus, seconds: Math.round(secs), requests: S.requests, rps: Math.round((S.requests / secs) * 10) / 10, p50: q(S.lat, 0.5), p95: q(S.lat, 0.95), p99: q(S.lat, 0.99), errorRate: Math.round(errRate * 10000) / 100, timeouts: S.timeouts, analyticsRateLimited: S.rateLimited, orders: S.orders, realtimeMessages: S.ws, codes: S.codes,
    groups: Object.fromEntries(Object.entries(S.groups).map(([g, a]) => [g, { n: a.length, p50: q(a, 0.5), p95: q(a, 0.95) }])) };
  row.pass = row.p95 != null && row.p95 < 500 && errRate < 0.001;
  report.push(row);
  console.log(JSON.stringify({ vus: row.vus, rps: row.rps, p50: row.p50, p95: row.p95, p99: row.p99, err: row.errorRate, timeouts: row.timeouts, pass: row.pass, totalRequests, estWrites }));
  if (!row.pass) { stopAll = `stage ${vus} not stable (p95 ${row.p95} ms, errors ${row.errorRate} %)`; break; }
}
sockets.forEach(s => { try { s.close(); } catch { /* closed */ } });

// Concurrency: 150 simultaneous single-unit orders against stock 100 → exactly 100 accepted, no negative stock.
const before = await (await fetch(BASE + '/products/lt-stock-100')).json();
const stock0 = before.product?.stock ?? null;
S = newStats();
const results = await Promise.all(Array.from({ length: 150 }, () => req('stock', '/orders', { method: 'POST', body: JSON.stringify({ customerName: 'Qoldiq Test', phone: '+998900000001', address: 'Staging qoldiq testi manzili', note: 'stock race', items: [{ productId: 3, quantity: 1 }] }) }, [201])));
const after = await (await fetch(BASE + '/products/lt-stock-100')).json();
const stock = { stockBefore: stock0, attempts: 150, accepted: results.filter(c => c === 201).length, outOfStock409: results.filter(c => c === 409).length, other: results.filter(c => c !== 201 && c !== 409).length, stockAfter: after.product?.stock ?? null };
stock.pass = stock0 != null && stock.accepted === Math.min(150, stock0) && stock.stockAfter === Math.max(0, stock0 - 150) && stock.stockAfter >= 0;
console.log('stock race', JSON.stringify(stock));

const result = { at: new Date().toISOString(), target: host, stageSeconds: STAGE_S, thinkTime: '3–7 s', mix: 'browse 55% · search 20% · lists 10% · heartbeat 10% · order ≈1.7% of actions', admins: 2, realtimeSockets: { requested: 20, open: openSockets }, stoppedBecause: stopAll || 'all requested stages ran', totalRequests, estimatedRowsWritten: estWrites, stages: report, stockRace: stock };
writeFileSync(path.join(OUT, `loadtest-${result.at.slice(0, 16).replace(/[:T]/g, '')}.json`), JSON.stringify(result, null, 2));
console.log(`\nstopped: ${result.stoppedBecause}\nrequests ${totalRequests}, est. D1 rows written ${estWrites}, realtime sockets open ${openSockets}/20`);
