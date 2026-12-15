# Multi-stop delivery and entrance intelligence (V2.0 Phase 07)

## Multi-stop (flag `multi_stop_delivery`, requires `courier_management`) — PARTIAL (compatible foundation)

The existing model already allows several active deliveries per courier, each with its own lifecycle; Phase 07 adds
an explicit, staff-approved order:

* `PUT /admin/couriers/:id/stops {orderIds}` (only this courier's active deliveries, max 20, audited) → settings row
  `courier_stops_<id>`; dispatcher ↑/↓ buttons; `GET /courier/stops` for the courier app, which sorts its list.
* Current stop = first in the order among picked-up / on-the-way / arrived deliveries (or the first on the way).
  The courier publishes `activeStop: true` only to that order's live session; every other customer receives
  `waitingOtherStop` — **no position, no ETA, no route, no other order id or address** («Kuryer avval boshqa
  buyurtmani yetkazmoqda»). Staff see everything.
* Per-stop route and ETA come from the courier navigating that stop (Phase 06); each order keeps its own lifecycle,
  cancellation and reassignment.

Not in V1: route optimisation (no external service), ETA for queued stops (would be a promise the data cannot
keep), automatic re-sequencing. Field validation: NOT TESTED.

## Entrance intelligence (flag `entrance_intelligence`, requires `navigation`) — PARTIAL

Priority used in V1: (1) the customer's confirmed pin from checkout (existing — customers are told to place it at the
entrance), (2) delivery instructions / address text shown to the courier (existing), (3) barrier-aware snapping and the
walking last leg when the vehicle cannot reach the pin (Phase 06), (4) courier report kind «Kirish taqiqlangan» through
the road-intelligence approval flow. OSM entrances cover 0.93 % of buildings and are not used yet; nothing is ever
fabricated, and reaching a nearby road never completes a delivery. A separate entrance pin field needs a D1 column
(additive migration) — proposed for Phase 08 (NAV-003).
