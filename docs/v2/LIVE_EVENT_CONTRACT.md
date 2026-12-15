# Live delivery event contract v1 (V2.0 Phase 07)

Code: `packages/shared/src/nav/live.ts` (types, `validateCourierMessage`, `freshness`, `shouldPublish`,
`acceptEvent`, `backoffMs`). Subprotocol `fayz.live.v1`. Extends — does not replace — the Phase 06 route sync contract
([ROUTE_SYNC_CONTRACT.md](ROUTE_SYNC_CONTRACT.md)): geometry still travels only through the validated route-sync
endpoint; live events carry progress and position.

## Courier → server (WebSocket `/live/courier/:id`, max 2 048 bytes, max 60 accepted messages/minute)

`{ v:1, t:'fix', seq, epoch, at, lat, lng, acc, speed|null, heading|null, moving, matched:{lat,lng,conf}|null,
routeVersion, remainingM|null, etaAt|null, etaLowS|null, etaHighS|null, confidence|null,
routeStatus:'ROUTE_READY'|'RECALCULATING'|'UNAVAILABLE'|'ARRIVED'|'NO_ROUTE', activeStop }`

`{ v:1, t:'signal', seq, epoch, at, state:'gps_lost'|'paused'|'resumed' }`

Rejected (`{type:'REJECT', code}`, the socket stays open): `VERSION`, `EPOCH` (other assignment), `REPLAY` (same
seq), `OUT_OF_ORDER`, `FUTURE` (> 30 s ahead), `TOO_OLD` (> 120 s), `ACCURACY` (> 500 m), `JUMP` (faster than the
profile limit × 1.5, accuracy-aware), `OUTSIDE_COVERAGE` (region + 0.05°), `INVALID` (types, ranges, matched point
> 100 m from raw, ETA interval order), `RATE_LIMITED`. `seq` is time-based monotonic (`max(prev+1, Date.now())`), so
the WebSocket publisher and the Android background service order correctly against each other.

Android background: `POST /courier/deliveries/:id/live-fix` `{at, lat, lng, acc, speed|null, heading|null}` (strict
schema — no batches, no history); the DO builds a fix with the last route version, clears remaining distance / ETA
minutes (not recomputed natively) and runs the same validator.

## Server → subscribers

`{ v:1, type, orderId, session, epoch, seq, serverAt, status?, position?, progress?, route?, freshness?,
waitingOtherStop?, reason? }`

| type | when | carries |
|---|---|---|
| `SNAPSHOT` | first message after connect / reconnect | status, latest permitted position, progress, current route, freshness |
| `LOCATION_UPDATE` | accepted fix | position (map-matched when confidence ≥ 0.5, else raw), progress |
| `ETA_UPDATE` | fix with a new route version / route status | position, progress |
| `ROUTE_UPDATE` | validated new route geometry (route-sync) | route {version, polyline, distanceM, durationS, graphVersion, profile} |
| `DELIVERY_STATUS_UPDATE` | courier/admin transition | status |
| `SIGNAL_STALE` / `SIGNAL_RECOVERED` | courier socket closed / back; courier GPS lost / paused / resumed | freshness, reason |
| `SESSION_REVOKED` | reassignment | — (position, progress, route cleared) |
| `DELIVERY_ENDED` | handover, decline, cancellation, resolution, confirmation, 6 h expiry | reason; sockets then closed (4410) |

Visibility: the customer gets **no position** before pickup and while `waitingOtherStop` (courier serving another
stop: no position, no ETA, no route); never the courier id; staff get everything for the order. `seq` is monotonic
per session; subscribers apply an event only if newer and of the current epoch (`acceptEvent`). Unsupported `v` is
ignored by clients and rejected by the server.

Sizes measured locally: `LOCATION_UPDATE` < 700 bytes; `ROUTE_UPDATE` ≈ 1–25 KB (polyline, once per route version).

## Freshness (computed on the subscriber; no server timer)

`LIVE` · `LOW_ACCURACY` (> 60 m) · `DELAYED` (> 15 s moving / > 45 s stationary) · `STALE` (> 30 s / > 75 s) ·
`OFFLINE` (courier socket closed) · `WAITING_FOR_LOCATION` · `DELIVERY_ENDED`. A connected socket is not a fresh GPS
signal: freshness uses the observation time. No marker interpolation or extrapolation.

## Close codes

4408 replaced by a newer courier connection · 4409 reassigned/revoked · 4410 delivery ended · 4401 courier signed
out. Locally (`wrangler dev`) the client sees the server-initiated close as CLOSING; codes are verified on staging.
