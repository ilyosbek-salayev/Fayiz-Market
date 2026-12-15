# Live GPS engine (V2.0 Phase 07)

Courier side: `packages/ui/src/live-courier.ts` (`useLiveCourier`), built on Phase 06 `GpsFilter` and the navigation
worker's progress (`setLiveProgress`). Rules: `LIVE_RULES` in `packages/shared/src/nav/live.ts`.

## Sampling vs publishing

* Sampling: one `watchPosition` (high accuracy, maximumAge 2 s) for the whole app while at least one delivery is
  active; the Phase 06 filter rejects malformed, inaccurate, future, out-of-order and implausible fixes and detects
  stationary drift.
* Publishing (`shouldPublish`): immediately on the first fix, a new route version, a route-status change or a stop
  change; otherwise after the adaptive interval AND a meaningful change (≥ 5 m, ≥ 45° heading, ETA moved ≥ 30 s,
  moving↔stationary); an unchanged position is resent only as a slow keep-alive (3 × interval).

| Movement | Interval (staging default) |
|---|---|
| Moving (> 3 m/s) | ≈ 4 s |
| Slow (0.8–3 m/s) | ≈ 8 s |
| Stationary | ≈ 25 s |
| Route recalculated / status change | immediate |
| Delivery finished / cancelled / reassigned / signed out / paused | none |

Android background service: ≈ 5 s moving, 10 s slow, 25 s stationary ([BACKGROUND_LOCATION.md](BACKGROUND_LOCATION.md)).

## Raw vs matched

Each fix carries the raw position, accuracy and, when the navigation matcher is confident (≥ 0.5), the matched
position separately. Subscribers see the matched point only when confident; otherwise the raw point with its accuracy
(«aniqlik ±N m» when > 60 m). Low confidence is shown, never forced onto a road.

## Offline and reconnect

Only the latest fix exists: nothing is queued while offline, so no GPS history is uploaded later. Reconnect: jittered
exponential backoff (0.5–30 s), on `online` and on returning to the foreground; the server's ACK restores the last
accepted seq and route version. The courier keeps navigating offline with the stored graph (Phase 06).

## Visible state and stop

The courier tracking strip shows «Jonli kuzatuv yoqilgan / Aloqa tiklanmoqda / Kuzatuv toʻxtatilgan», the last send
time and GPS quality, with **Toʻxtatish / Davom ettirish**. Pause sends `signal:paused` (customer sees no new
position) and stops the Android service. Publishing exists only for the courier's active deliveries; availability
«Ishda emas» never shares a position.

## Measured (local, `wrangler dev`, same machine)

25/25 fixes delivered to the customer, latency p50 2 ms / p95 2–3 ms; event < 700 bytes; no D1 location write.
Staging and real-network latency: see [LIVE_DELIVERY_QA_REPORT.md](LIVE_DELIVERY_QA_REPORT.md).
