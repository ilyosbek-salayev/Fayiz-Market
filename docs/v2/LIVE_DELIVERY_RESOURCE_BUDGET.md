# Live delivery resource budget (V2.0 Phase 07)

> Measured on 2026-12-17 over 29 real minutes (local): 281 messages, 23 calls and upgrades ≈ 38 billed requests, 10 rows written in the object, 48 Worker
> requests (28 of them the customer app's slow check). The phone's background service no longer posts beside the socket. [PHASE_14_REPORT.md](PHASE_14_REPORT.md)

Sources (official, fetched 2026-12-15): Durable Objects pricing (page dated 2026-12-11) and limits (2026-11-13),
Workers limits (2026-11-25), DO WebSockets best practices (2026-11-18). Free plan, daily limits reset 00:00 UTC:
**Workers 100,000 requests/day** (10 ms CPU, 50 subrequests per request); **Durable Objects 100,000 requests/day**
(HTTP, RPC, alarms; incoming WebSocket messages billed **20:1**, outgoing messages and protocol pings free),
**13,000 GB-s/day duration** (128 MB per object; hibernation-eligible idle time not billed), SQLite **5 M rows read /
100,000 rows written per day** (deletes and `setAlarm` count as writes), 5 GB storage; R2 1 M Class A / 10 M Class B
per month; D1 5 M rows read / 100 k rows written per day. Staging and production share the account quotas.

## Assumptions per delivery (estimates, not production measurements)

| Item | Value |
|---|---|
| Tracked time (accepted → handover) | 25 min (customer-visible ≈ 15 min) |
| Courier messages | ≈ 10/min (60 % moving at 4 s, 40 % stationary at 25 s) → ≈ 250 incoming WS messages |
| Courier (re)connects | 3 · customer (re)connects 2 · route versions 2 · status transitions 5 |
| Customer fallback poll while the socket is healthy | 60 s (was 10 s) → 25 polls |
| Dispatcher open | 8 h/day, poll 20 s (≤ 10 active deliveries) or 60 s (> 10) |
| Concurrent active deliveries | deliveries/day × 25 min / 720 min (12 h day) |

## Per delivery

| Resource | Live mode (Phase 07) | Phase 04/06 mode (live off) |
|---|---|---|
| DO requests | ≈ 13 (250/20 WS) + 5 upgrades + 4 tickets/RPC + 8 lifecycle/route ≈ **30** | ≈ 1 (dashboard pings) |
| Worker requests | 3 courier + 2 ticket + 2 watch upgrades + 25 polls + 2 route-sync ≈ **34** | ≈ 150 customer polls + ≈ 100 location posts ≈ **250** |
| D1 rows written | ≈ 2 (route-sync rate counter) — **no location rows** | ≈ 100 location upserts + rate counters |
| DO SQLite rows written | ≈ 16 (meta, alarm, status, route, disconnect copy, deleteAll) | 0 |
| DO duration | ≈ 300 events × ~30 ms × 0.128 GB ≈ 1.2 GB-s (estimate) | ≈ 0 |
| R2 | 2 Class A (route-sync), ≈ 3 Class B | 2 A, ≈ 150 B (tracking route reads) |

## Daily scenarios (live mode, estimates)

| Deliveries/day | Concurrent | DO requests (deliveries + dispatcher) | Worker requests (live part) | DO rows written | DO GB-s |
|---|---|---|---|---|---|
| 10 | 0.3 | 300 + ≈ 400 | ≈ 340 + 1,440 dispatcher | 160 | 12 |
| 50 | 1.7 | 1,500 + ≈ 2,500 | ≈ 1,700 + 1,440 | 800 | 60 |
| 100 | 3.5 | 3,000 + ≈ 5,000 | ≈ 3,400 + 1,440 | 1,600 | 120 |
| 500 | 17 | 15,000 + ≈ 8,200 (60 s polls) | ≈ 17,000 + 480 | 8,000 | 600 |
| 1,000 | 35 | 30,000 + ≈ 16,800 | ≈ 34,000 + 480 | 16,000 | 1,200 |

**First bottleneck:** the shared **Workers 100 k requests/day** — at 1,000 deliveries/day live mode needs ≈ 35 k of
it on top of all existing shop traffic (catalogue browsing, staging, CI checks). The DO request quota is second
(≈ 47 k of 100 k at 1,000/day). Live mode lowers the per-delivery Worker cost about 7× compared with the existing
polling + D1 location path, which already exceeded the Free Worker quota at ≈ 400 deliveries/day.

## Safe degradation and limits in code

Per-object: 12 subscribers, 60 courier messages/minute, 2 KB per courier message, 60 s tickets, 6 h session expiry;
dispatcher capped at 40 DO calls per request and 60 s polling above 10 active deliveries; customer reconnect backoff
0.5–30 s with jitter; no polling while the socket is healthy. When quotas run out Cloudflare refuses requests: the
apps then show stale/offline states, and the existing order flows keep working. No paid plan was enabled.

## Client cost (measured where possible)

Courier: one WS + ≈ 250 small messages per delivery (≈ 100 KB upstream); graph 6 MB once per version. Customer: ≈ 15
min socket, ≈ 1–25 KB route once + < 700 bytes per update. Battery: NOT TESTED (no device).
