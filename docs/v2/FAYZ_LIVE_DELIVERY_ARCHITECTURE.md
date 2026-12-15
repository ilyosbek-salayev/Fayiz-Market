# Fayz Live Delivery Engine V1 — architecture (V2.0 Phase 07)

Goal: an authorized customer follows their own active delivery inside Fayz Market; the courier navigates with the
Phase 06 on-device engine; staff dispatch couriers — with no external routing/maps API and no always-running server.
State after Phase 07: implemented and tested **locally and on isolated staging only**; production unchanged, every
Phase 07 flag `ready: false`.

## Data flow

```
Courier device                                  Cloudflare (existing Worker + OrderHub DO class)          Customer / staff
GPS (watchPosition / Android LocationManager)
 └ GpsFilter (Phase 06) ─ shouldPublish()                                                                  
    ├─ WS  /live/courier/:id  ──▶ Worker: session (D1, once) + assignment ──▶ OrderHub instance live:<id>
    │      fayz.live.v1 + session token          validate (epoch, seq, jump, bounds, size, rate)         ─▶ WS /live/watch/:id
    ├─ POST /courier/deliveries/:id/live-fix (Android background service, latest fix only)  ──▶ same DO     (ticket, 60 s)
    └─ POST /courier/deliveries/:id/route-sync (Phase 06, new geometry only) ──▶ R2 nav/routes + DO ROUTE_UPDATE
Navigation worker (Phase 06): route, maneuvers, ETA ──▶ progress (routeVersion, remaining, ETA interval) in each fix
```

* One DO instance per delivery (`live:<orderId>`) of the **existing** `OrderHub` class — no new DO migration; the
  dashboards keep instance `store`. WebSocket Hibernation API, no timers (they block hibernation), one alarm per
  session (6 h safety expiry).
* Courier publisher authenticates once at connect (session token as subprotocol, never in a URL); subscribers get a
  single-use HMAC ticket (60 s) from `POST /orders/:id/live-ticket` (existing order ownership: customer session or
  guest order token) or `POST /admin/orders/:id/live-ticket` (owner/manager).
* The DO never routes. It validates and fans out small JSON events (< 700 bytes); full geometry only on a new route.
* State: `meta` (session, epoch, status, profile, region bounds, ticket key) and `route` in DO storage; the latest
  position in the courier socket **attachment** (survives hibernation, no storage write); copied to storage only when
  the courier disconnects (and at most once a minute for background fixes). No GPS history anywhere.

## Lifecycle mapping (existing statuses, unchanged)

| Concept | `deliveries.status` (order status) | Live behaviour |
|---|---|---|
| Courier assigned | `assigned` | session opened on first courier connect; customer sees status only |
| Courier accepted, to the store | `accepted` | staff see the position; customer: no position |
| Pickup | `picked_up` (order → `shipped`) | customer sees position + route |
| Courier starts customer delivery | `on_the_way` | push «Buyurtmangiz yoʻlda» (existing) → tap opens tracking |
| Arrived | `arrived` | shown, never auto-confirmed |
| Handed over | `handed_over` | **session ended**: DELIVERY_ENDED, sockets closed, storage deleted |
| Customer confirmation | `confirmed` → `delivered` | existing flow; nothing tracked |
| Decline / reassignment / cancellation / admin resolution | `declined` / new epoch / `cancelled` / `resolved` | ended, or revoked (SESSION_REVOKED) |

Navigation and GPS proximity never change a status: every transition stays the existing server-authorized,
version-checked courier/admin action.

## Flags (all `ready: false` in production)

| Flag | Requires | Effect |
|---|---|---|
| `live_delivery` | `navigation`, `route_sync` | live sockets, customer live card, courier publisher (replaces D1 location posts) |
| `background_location` | `live_delivery` | Android foreground location service + `live-fix` endpoint |
| `courier_management` | — | dispatcher panel, availability |
| `multi_stop_delivery` | `courier_management` | stop order, other-stop privacy |
| `delivery_notifications` | — | de-duplicated customer pushes, «kuryer tayinlandi», staff «kuryer qabul qildi» |
| `entrance_intelligence` | `navigation` | reserved; V1 rules documented in MULTI_STOP_DELIVERY / ROUTING_RESTRICTIONS |
| `eta_calibration` | `navigation_eta` | trip summaries + factors |
| `offline_overlay_cache` | `navigation_offline`, `road_closures` | last approved closures cached 24 h |

With `live_delivery` off: previous behaviour (Phase 04 D1 location every ≥15 s/30 m, 10 s customer poll).

## Independence

Runtime map, routing, ETA, tracking, route-to-store (Phase 07: on-device in the customer app when `navigation` is on)
need no Google/ORS/Mapbox/Yandex call. Remaining external dependencies are listed in
[LIVE_DELIVERY_QA_REPORT.md](LIVE_DELIVERY_QA_REPORT.md) §Independence.
