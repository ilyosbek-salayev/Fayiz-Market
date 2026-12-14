# Navigation resource budget (V2.0 Phase 06)

Cloudflare Free plan figures as checked for Phase 05 (official pages, 2026-12-08): Workers 100,000 requests/day and
10 ms CPU per invocation; R2 10 GB-month storage, 1 M Class A and 10 M Class B operations per month, free egress;
D1 5 M rows read and 100 k rows written per day. Measurements below are from this phase; per-delivery counts are
estimates from the implemented rules, not production observations.

## Measured

| Item | Value | How |
|---|---|---|
| Graph file (Khorezm) | 6.0 MB gzip / 12.4 MB raw | build |
| Graph load on device | decompress 22 ms, deserialize 1 ms, spatial index 44 ms, heap +35 MB | Node 26, Apple M-series (`validate-routes.mjs`) |
| Route calculation | p50 2.4 ms, p95 22.9 ms, max 74 ms (116 regional routes, all profiles, incl. 45 km trips) | same |
| Navigation start in the browser | 0.2–0.23 s incl. graph download from localhost, parse, index, first route | headless Chrome (`phase06-ui.mjs`) |
| 6× CPU throttling | 0.27 s — throttling applies to the page thread, **not** to the Web Worker: not representative of a low-end phone | headless Chrome, EMULATION |
| Route sync validation in the Worker | 0.015 ms for a 37.6 km / 336-point route (far below 10 ms CPU) | Node benchmark of `validateRouteSync` |
| Offline package | ≈ 19 MiB (map 14.4 MB + graph 6.0 MB) | browser test |
| Low-end Android (CPU, memory, battery) | **NOT TESTED** — no Android SDK / device in this phase | — |

## Per delivery (when every navigation flag is on)

| Operation | Count per delivery | Cloud cost |
|---|---|---|
| Route sync POST | typical ≈ 8 (start, 1–2 recalculations, ETA changes ≤ 1/min); worst ≈ 25 | Worker request; D1 ≈ 4 reads + 1 write (rate-limit counter); R2 1 Class B (previous) + 1 Class A (put) |
| Courier overlay + config | ≈ 2 + 2 | Worker request; R2 1 Class B; D1 settings read |
| Graph | once per courier per graph version (HTTP immutable cache, or offline package: 3 Range requests) | R2 Class B |
| Customer tracking poll (existing, every 10 s while trackable) | ≈ 120 for a 20-min trip | existing Worker request + **1 extra R2 Class B** when `route_sync` is on |

## Daily / monthly estimate

| Deliveries/day | Extra Worker requests/day (typical / worst) | R2 Class A/month | R2 Class B/month (incl. tracking) | D1 writes/day |
|---|---|---|---|---|
| 100 | ≈ 1.2 k / 2.9 k | ≈ 24 k | ≈ 0.4 M | ≈ 0.8 k |
| 500 | ≈ 6 k / 15 k | ≈ 120 k | ≈ 2.0 M | ≈ 4 k |
| 1000 | ≈ 12 k / 29 k | ≈ 240 k (worst 750 k) | ≈ 3.9 M | ≈ 8 k |

R2 storage: graph ≈ 6 MB per published version (old versions kept for rollback), overlay/reports < 0.3 MB, route
objects ≈ 1–25 KB each and deleted when the delivery ends.

## Risks

* **Pre-existing:** customer tracking polls every 10 s already cost ≈ 120 Worker requests per delivery, i.e. ≈ 120 k/day
  at 1000 deliveries — above the Free daily request limit before Phase 06. Navigation adds ≈ 10 %. Mitigation for
  Phase 07 (live delivery): adaptive polling or the existing realtime Durable Object push.
* Worst-case route sync at 1000 deliveries/day approaches 75 % of the R2 Class A free quota; the client limit
  (≥ 60 s between ETA-only updates) and the server rate limit (60 / 10 min) bound it.
* No new paid service, subscription or always-running server. GraphHopper was run only on the developer machine.
