# Map resource budget (Cloudflare Free)

Prices and allowances from the official pages (read 2026-12-14, pages dated 2026-12-08):
R2 Free — 10 GB-month storage, 1 M Class A and 10 M Class B operations per month, egress free.
Workers Free — 100 000 requests/day, 10 ms CPU per invocation; static assets free and unlimited.
These quotas are shared by production and staging.

## Storage

| Item | Size |
|---|---|
| Existing R2 (`fayz-market-images`, 9 objects, 2026-12-14) | 7.23 MB |
| `maps/v1` set (Khorezm + fonts + sprite + styles + manifest) | 15.56 MB |
| All 14 Uzbekistan regions (estimate: whole-country archive ≈ 10× Khorezm) | ≈ 0.15–0.25 GB |
| Staging copy (separate bucket) | same as production |

## Operations per use (measured in `phase05-ui.mjs`, fresh browser context = no HTTP cache)

| Action | Worker requests = R2 Class B | Notes |
|---|---|---|
| Open a map (one screen, z12–16) | ≈ 7 tiles + 4–5 glyph ranges + 2 sprite + 1 manifest ≈ 15 | 103 tiles / 66 glyph / 24 sprite requests over ~15 map openings in the suite |
| Same device again | ≈ 0–3 | versioned URLs are `immutable` for a year in the device cache |
| Offline package download | 30 (6 archive ranges + index + 18 glyphs + 4 sprite + manifest) | 15.5 MB egress, free |
| Publish a map version | 30 Class A | once per release |
| D1 | 1 settings read per isolate per minute while on | tiles never touch D1 |

Worker CPU per tile: one R2 range read plus (once per isolate) a small gzip directory decode; tiles are returned
compressed as stored, never re-encoded. Below the 10 ms limit (local measurements; production CPU not yet observed
because the flag is off).

## Monthly estimate

| Scenario | Worker requests/day | Class B/month | Share of free |
|---|---|---|---|
| 300 map openings/day (shop of today's size) | ≈ 4 500 | ≈ 135 000 | 4.5 % of requests, 1.4 % of Class B |
| 2 000 map openings/day + 50 offline downloads/day | ≈ 31 500 | ≈ 0.95 M | 31.5 % of requests, 9.5 % of Class B |

Estimated additional monthly cost: **0 USD** within these scenarios. Above ≈ 6 000 map openings/day the Workers
100 k/day request limit becomes the constraint (shared with the API); then options are a custom domain with the
Cache API, serving tiles as static assets in regional builds, or Workers Paid — owner decision, nothing enabled.
