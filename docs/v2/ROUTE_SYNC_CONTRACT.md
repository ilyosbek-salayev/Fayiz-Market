# Route sync contract v1 (V2.0 Phase 06)

The courier device calculates the route; the server stores a validated summary so the customer sees the **same route
version** the courier follows. Flag `route_sync` (requires `navigation`, `navigation_eta`). Shared code:
`packages/shared/src/nav/routesync.ts`. Production: off; legal review required before enabling (location data shown
to customers).

## Courier → server

`POST /courier/deliveries/:id/route-sync` (courier of this active delivery only; 60 per 10 min per courier)

```json
{ "v": 1, "routeId": "o42-lx3k", "version": 3, "profile": "moto", "leg": "to_customer",
  "mapVersion": "2026-12-13", "graphVersion": "2026-12-13-g1", "overlayVersion": "2",
  "polyline": "<Google polyline, precision 5>", "distanceM": 2190, "durationS": 410,
  "etaAt": "2026-12-14T09:41:00.000Z", "etaLowS": 330, "etaHighS": 560, "confidence": "medium",
  "createdAt": "…", "observedAt": "…", "status": "ROUTE_READY" }
```

When sent: a new route version (start, recalculation), a status change (`RECALCULATING`, `UNAVAILABLE`, `ARRIVED`),
or at most once a minute when the ETA moved by more than 60 s. Status-only updates carry no geometry.

## Server validation (never trusted as is)

| Check | Error |
|---|---|
| contract version 1 | `ROUTE_CONTRACT_VERSION` |
| ids, profile, leg, status, version strings | `INVALID_ROUTE` |
| version must increase (per courier) | `ROUTE_VERSION_OUTDATED` (409) |
| graph version = the published graph of the region | `GRAPH_VERSION_MISMATCH` |
| polyline decodes, 2–3000 points, ≤ 24,000 chars | `INVALID_ROUTE` |
| every point inside the region (+0.01°) | `OUTSIDE_COVERAGE` |
| geometry length within 12 % of `distanceM`; distance ≤ 200 km; duration ≤ 6 h | `INVALID_ROUTE` |
| plausible average speed for the profile; `etaAt` within 8 h | `INVALID_ROUTE` |
| route ends within 400 m of the order destination (or the store for `to_store`) | `ROUTE_DESTINATION_MISMATCH` |
| delivery active and assigned to this courier, order not cancelled | 404 / 409 |

Stored as R2 `nav/routes/<orderId>.json` with `courierId` and `receivedAt` (one object per delivery, overwritten).

## Server → customer

`GET /orders/:id/tracking` gains `route` (additive; `null` unless the flag is on and the delivery is picked up / on the
way / arrived and the leg is `to_customer`):
`{ v, version, status, polyline, distanceM, durationS, etaAt, etaLowS, etaHighS, confidence, profile, graphVersion,
updatedAt, ageSeconds, stale }` — `stale` after 180 s. Never contains the courier id, raw GPS or the order of other
customers; the existing ownership check (customer session or order token) applies.

## Lifetime

Deleted on handover, decline, reassignment, admin resolution, customer confirmation and order cancellation. Nothing
is written to D1 except the existing rate-limit counter. Navigation never changes a delivery status.
