# Performance and capacity report (1.2.4, 2026-12-09)

Measured on the **isolated staging Worker** (`fayz-market-api-staging`, own D1 `fayz-market-staging`, own R2) with
`scripts/load/loadtest.mjs` (Node fetch/WebSocket, no paid tool; k6 is not installed). Production received no load.
Raw results: `docs/v1/evidence/v1.2.4/load/*.json`. Client: one Mac, one IP, Tashkent → Cloudflare.

## Scenario

Per virtual user: open app (`/storefront` + analytics start), then every **3–7 s** one action: browse catalogue/
product 55 %, search 20 %, categories + settings 10 %, analytics heartbeat 10 %, cart → `POST /orders` ≈ 1.7 % of
actions; analytics batch every 3rd action (as the app does). Plus 2 admin dashboards (orders, sync, reports,
analytics every 5 s) and 20 realtime WebSockets on OrderHub. Ramp-up 10 s, stage 30–40 s. Pass = p95 < 500 ms and
errors < 0.1 %; the next stage runs only after a passed stage.

## Results

| VUs | RPS | p50 | p95 | p99 | Errors | Notes |
|---:|---:|---:|---:|---:|---:|---|
| 50 | 15.7 | 121 | 181 | 200 | 0 % | |
| 100 | 30.2 | 128 | 181 | 215 | 0 % | |
| 250 | 70.9 | 191 | 282 | 404 | 0 % | analytics session starts above 240/10 min from the single test IP → 429 (by design, not counted) |
| 500 | 140.1 | 186 | 295 | 413 | 0 % | |
| 1000 (before fix) | 282.2 | 130 | 258 | 381 | **29.4 %** | HTTP 500 `D1 DB is overloaded. Too many resources consumed within a 10 second window` |
| **1000 (after fix)** | **269.1** | **101** | **167** | **240** | **0 %** | micro cache on catalogue reads; 1 620 realtime messages delivered to 20 sockets |
| 2500 – 10 000 | — | — | — | — | NOT TESTED | daily request budget of the shared Cloudflare account kept for production (see below) |

Integrity under load (every run): 150 simultaneous single-unit orders against stock 100 → exactly **100 accepted**,
stock **0**, never negative; duplicates 0; data corruption 0. In the last run 17 of the 150 burst writes got HTTP 500
(D1 overload during a 150-write burst in < 1 s) instead of 409 — nothing was written for them, the app shows
«Buyurtma yuborilmadi» and the customer can retry.

## Order burst errors (17 × HTTP 500) — diagnosis and fix (2026-12-10)

- Cause: the 150-order burst ran right after the 1 000-VU stage while D1's 10-second resource window was still
  saturated → `D1 DB is overloaded`; batches are transactions, so nothing was written for those 17 requests.
- Now: such errors answer **503 BUSY + Retry-After: 2** (`isDbBusy`, unit-tested); every app checkout carries a
  256-bit `orderToken` (becomes the order's access token, UNIQUE in D1) and retries network errors / 5xx after
  1 s, 2 s, 4 s (+ jitter) with the same token → a retry returns the order already created (200, `duplicate`).
- Verified: local 6 simultaneous retries of one checkout → exactly 1 order, stock decremented once; staging
  `scripts/load/stock-race.mjs` 150 and 400 simultaneous checkouts vs stock 100 → 100 accepted, rest 409, 0 errors,
  0 duplicate ids, stock 0. The overload itself was not reproduced in isolation (no saturated window), so the retry
  path under real overload is covered by tests of its parts, not by an end-to-end overload run.
- Payments: staff ledger refuses overpayment and duplicate references; Payme/Click transactions are UNIQUE per
  provider id — no double payment path found. Stock: SQL triggers refuse negative stock (verified every run).

## Bottleneck and fix

- One D1 database is the limit: ≈ 250 req/s of catalogue traffic exhausted its 10-second resource window.
- Fix (`apps/api/src/microcache.ts`): `GET /storefront`, `/categories`, `/settings`, `/products` (lists) kept 15 s
  per Worker isolate; any successful write in that isolate clears it. Product page (`/products/:slug`), orders,
  admin and personal data are never cached; `POST /orders` re-checks price and stock. Result: errors 29 % → 0 %,
  p95 258 → 167 ms at 1000 VUs.
- Analytics switch read cached 30 s per isolate (one D1 read less per batch).
- Next steps if traffic grows: custom domain → Cloudflare Cache API/CDN for catalogue JSON and images; D1 read
  replication (Sessions API); queue analytics writes (Queues, paid) — none needed at the current size.

## Analytics overhead (measured)

At 1000 VUs analytics was 4 133 of 13 060 requests (≈ 32 %) with p95 247 ms and no checkout impact. Per active
session (≈ 5 min): ≈ 10 requests, ≈ 13 D1 rows written. Staging D1 for the whole test day: 22 120 rows written,
1.14 M rows read (wrangler d1 info). The kill switch (Analitika → Statistika yigʻish) removes it completely.

## Capacity estimate (theory, separate from the measurement)

- Measured stable: **1000 concurrent shoppers ≈ 270 req/s**, p95 167 ms. Recommended safe production load: 500
  concurrent active shoppers (≈ 50 % headroom).
- Daily users: a shopper session ≈ 5 min, ≈ 25 requests incl. analytics. Workers **Free**: 100 000 requests/day →
  ≈ **3 000–4 000 sessions/day**; D1 Free 100 000 rows written/day → ≈ 7 000 sessions/day; 5 M rows read/day →
  ≈ 6 000 sessions/day (catalogue reads ≈ 27 rows each, fewer with the cache). The first limit reached is Workers
  requests (shared with staging and QA on the same account).
- Workers **Paid** ($5/month base): 10 M requests and 30 M CPU-ms/month included, then $0.30 per million requests;
  D1 25 B rows read and 50 M rows written/month included ($0.001/M read, $1.00/M written after);
  Durable Objects 1 M requests + 400 000 GB-s included; R2 10 GB + 1 M Class A / 10 M Class B ops free.
  Example 20 000 sessions/day ≈ 15 M requests/month → ≈ $5 + $1.50 ≈ **$7/month**; analytics adds ≈ 30 % of requests
  (≈ $0.50) and ≈ 8 M rows written/month (inside the included 50 M).
- Prices and limits: developers.cloudflare.com/workers/platform/pricing, /d1/platform/pricing,
  /durable-objects/platform/pricing (checked 2026-12-09). No plan was changed.

## Not measured

Worker CPU time per request and DO throughput beyond 20 sockets (no dashboard access from the CLI token: NOT
AVAILABLE); bandwidth; image loading (the test catalogue has no images); 2 500+ users; traffic from many IPs.
