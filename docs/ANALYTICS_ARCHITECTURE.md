# Business analytics — architecture

Privacy rules: [ANALYTICS_PRIVACY.md](ANALYTICS_PRIVACY.md). Production rules: [PRODUCTION_RULES.md](PRODUCTION_RULES.md).

## Flow

```
customer app (apps/customer/src/analytics.ts)
  track(event) → in-memory queue → POST /analytics/events (≤40 events, the first after 20 s, then every 60 s / 15 events / app hidden via sendBeacon)
                                    heartbeat: empty batch every 120 s while visible
API (apps/api/src/analytics.ts)  one D1 batch per request:
  start=true  → INSERT analytics_sessions (new_visitor = visitor never seen) + UPSERT analytics_visitors   [rate limit: 240 starts / 10 min per hashed IP]
  events      → UPSERT analytics_daily(day, metric, key) += count   (only seq > session.last_seq → retries never double count)
  always      → UPDATE analytics_sessions: last_seen, ended_at (session_end), stages |= bits, counters, last_seq
POST /orders (index.ts) → linkOrder(): analytics_orders(order_id, session_id), stages |= 32 (waitUntil, never blocks the order)
GET /admin/analytics?from&to   (owner; manager if settings.analytics_manager_access='1'; courier never)
GET /admin/analytics/live      (sessions seen in the last 3 min and not ended — an estimate)
GET/PUT /admin/analytics/settings (owner): feature_analytics (kill switch, also in /storefront features), analytics_manager_access
admin UI: apps/admin/src/analytics.tsx («Analitika» menu item)
```

## Tables (migration 0011, additive)

| Table | Row | Retention |
|---|---|---|
| `analytics_sessions` | one per app visit: random session + visitor id, platform, app version, build, OS family, source, campaign, funnel bitmask, page views, clicks, last_seq | 400 days |
| `analytics_visitors` | random install id, first/last seen (new vs returning) | 400 days after last seen |
| `analytics_daily` | per Asia/Tashkent day: event totals (`key=''`) and per item (`p:<product>`, `c:<category>`, `t:<button>`, `s:<screen>`, `q:<search term>`) | 2 years |
| `analytics_orders` | order id ↔ session id | 400 days |

Raw events are **not stored** (aggregated on arrival). Cleanup runs opportunistically (≈1 in 200 ingest calls) and
touches only these four tables.

## Definitions

- Day/hour buckets: Asia/Tashkent (UTC+5, no DST); timestamps stored in UTC (`CURRENT_TIMESTAMP`).
- Session: new after 30 min of inactivity (client). End: `session_end` when the app is hidden (best effort) or last heartbeat.
- Live users: distinct visitors with `last_seen_at` ≥ now − 3 min and no end. Approximate by design.
- Funnel cohort: sessions **started** in the range. Stage k = sessions that reached k or a later stage
  (visit → catalog → product → cart → checkout → order → confirmed → paid). Order/confirmed/paid come from
  `orders`/`payments` via `analytics_orders` (server truth). Conversion = stage / visit; drop-off = 1 − stage / previous.
- Revenue: money received in the range — staff ledger (`payments`, orders not refunded) + provider `performed`
  transactions. Pending/verifying is never revenue. Order counts by `orders.created_at`.
- Comparison: the previous period of equal length.
- Empty data: `collecting=false`, conversion/duration `null` — the UI shows «—», never invented numbers.

## Cost (per active session, typical 5 min)

≈ 1 start batch + 3–5 event batches + ~5 heartbeats ≈ 10 requests; D1 ≈ 3 queries/request; rows written ≈ 1 per
heartbeat, ≈ 1 + distinct (metric,key) per event batch (WITHOUT ROWID tables, no secondary index on daily).
See [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) for measured numbers and plan limits.

## Tests

`npx vitest run apps/api/src/analytics.test.ts` · `node scripts/v1/analytics-verify.mjs` (54 checks, local Worker) ·
`node scripts/build-pwa.mjs && node scripts/ui-qa/analytics-ui.mjs` (customer PWA → admin page, screenshots in
`docs/v1/evidence/v1.2.4/analytics/`).
