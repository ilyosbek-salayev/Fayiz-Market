# Cloudflare resource audit — Free plan (2026-12-13)

> Limits, prices and scenarios were read and calculated again on 2026-12-17: [RESOURCE_MODEL.md](RESOURCE_MODEL.md). Where they differ, that page is right.

Limits were read from the official docs on 2026-12-13 (pages modified 2026-10-30 … 2026-12-11):
workers/platform/limits, workers/platform/pricing, d1/platform/{pricing,limits}, r2/pricing,
durable-objects/platform/{pricing,limits}, kv/platform/pricing, queues/platform/pricing. Re-check before any
infrastructure decision. No plan, service or subscription was changed.

## Configured resources (account `8c9b943e…82ca`)

| Resource | Production | Staging |
|---|---|---|
| Worker | `fayz-market-api` (+ static assets `build/pwa`) | `fayz-market-api-staging` |
| D1 | `fayz-market` 397 kB | `fayz-market-staging` |
| R2 | `fayz-market-images` | `fayz-market-images-staging` |
| Durable Object | `OrderHub` (SQLite-backed, hibernating WebSockets) | own `OrderHub` namespace |
| KV / Queues / Cron | not used | not used |

## Free-plan limits that matter (per **account**, reset 00:00 UTC)

| Resource | Free limit | Fayz exposure |
|---|---|---|
| Worker requests | 100 000 / day (static assets free) | **shared by production + staging** |
| Worker CPU | 10 ms per request / cron | PBKDF2 100k login, analytics queries — UNVERIFIED CPU per request |
| Subrequests | 50 per invocation | FCM fan-out per order (tokens × 1) |
| D1 rows read | 5 M / day | microcache 15 s protects catalogue |
| D1 rows written | 100 k / day | orders, events, rate-limit counters, analytics, sessions |
| D1 queries | 50 per invocation | batch counts as 1 |
| D1 storage | 500 MB per DB, 5 GB account, 10 DBs | 397 kB now |
| D1 Time Travel | 7 days | the only automatic restore point |
| R2 | 10 GB-month, 1 M Class A, 10 M Class B / month, free egress | 3 images + APKs |
| Durable Objects | SQLite only; 100 k requests/day; 13 000 GB-s/day; WS incoming messages billed 20:1; hibernation = no duration while idle | admin dashboards only today |
| KV | 100 k reads, 1 k writes / day | not used |
| Queues | 10 k operations / day | not used |
| Cron Triggers | 5 per account | not used |
| Workers per account | 100 | 2 |

## Current usage (evidence)

D1 last 24 h: 82 read queries, 547 rows read, 0 writes (`wrangler d1 info`). Worker request counts and CPU time per
request are **not readable** with the current CLI token scopes (no Analytics read) — UNVERIFIED; owner can see them
in the dashboard (Workers & Pages → fayz-market-api → Metrics). Earlier staging load test: 1 000 virtual users PASS
([PERFORMANCE_REPORT.md](../PERFORMANCE_REPORT.md)); estimate ≈ 3 000–4 000 shopper sessions/day before the
100 k request limit.

## Phase 02 measurements and tools (2026-12-13)

| Item | Value | How |
|---|---|---|
| CPU, failed login (PBKDF2 100 000) | 23–38 ms (median 26) | `node scripts/ops/cpu-probe.mjs` on staging (`wrangler tail` cpuTime) |
| CPU, `/products` / `/storefront` / `/health` | 1–12 ms | same |
| D1 rows read 24 h (both DBs) | 3 788 of 5 M | `node scripts/ops/cf-usage.mjs` |
| D1 rows written 24 h | 0 of 100 k | same |
| R2 storage | 7.23 MB of 10 GB (9 objects) | same |
| R2 `maps/v1/` (Phase 05, same bucket, prefix-isolated) | +15.56 MB per map version; budget in [MAP_RESOURCE_BUDGET.md](MAP_RESOURCE_BUDGET.md) | staging bucket gets its own copy |
| Workers Rate Limiting binding | accepted by deploy on this account, **enforcement not observed**: 53 attempts on one key within ~2 min on staging (limit 10/60) all passed, no binding error logged | `ratelimits` in wrangler configs; kept as a harmless second layer; effective guard = in-isolate layer (`order-abuse-verify.mjs` 15/15 locally). Re-test later (CF-008) |
| Worker requests/day, DO usage | not readable from the CLI token | dashboard (CF-007) |

Warning thresholds in `scripts/ops/free-limits.mjs`: WARN ≥ 70 %, CRITICAL ≥ 90 % (exit codes 1/2).

## Risks

| ID | Risk | Likelihood now | Mitigation (phase) |
|---|---|---|---|
| CF-001 | Staging tests and load tests consume the **production** account's daily request quota | Medium | run load tests only after 00:00 UTC on low days, or a separate free account for staging (owner decision) — Phase 02 |
| CF-002 | Live courier GPS: 1 courier × 1 update / 5 s = 17 280 writes/day if each update hits D1 | High once Phase 07 starts | keep positions in the OrderHub DO memory/SQLite, persist to D1 only on state change; ≥ 10 s interval; Phase 07 |
| CF-003 | D1-backed rate limiting turns an attack into D1 writes (100 k/day) | Low–Medium | Workers Rate Limiting binding (confirm Free-plan availability first) or DO counters — Phase 13/14 |
| CF-004 | 10 ms CPU per request with PBKDF2 login and analytics aggregates | Unknown | measure CPU in dashboard / `wrangler tail`; move heavy aggregates to precomputed `analytics_daily` — Phase 14 |
| CF-005 | Exceeding a daily limit returns errors (Error 1027 / D1 errors) for the rest of the UTC day | Low at current traffic | quota telemetry + alert in Admin — Phase 14 |
| CF-006 | Durable Object WebSocket messages count as requests (20:1) | Low | hibernation already used; batch courier updates — Phase 07 |

Do not claim unlimited free scaling: the Free plan is suitable for early-stage traffic (single shop, a few thousand
sessions/day). Moving to Workers Paid ($5/month) is an owner decision, documented but not proposed now.
