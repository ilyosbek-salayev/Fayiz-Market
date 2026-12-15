# Courier management and dispatcher (V2.0 Phase 07)

Flag `courier_management`. UI: Admin → Kuryer → «Dispetcher» (`apps/admin/src/dispatcher.tsx`), API
`GET /admin/live/couriers` (owner/manager), courier `PUT /courier/availability`.

| Capability | How |
|---|---|
| Active couriers, availability | `courier_availability_<id>` settings row set by the courier (Boʻsh / Band / Ishda emas); no location involved |
| Assigned deliveries + stage | `deliveries` (ACTIVE statuses) with stop order |
| Latest permitted position, last signal time, freshness | live session summary (only for active deliveries, flag `live_delivery`) |
| ETA to the customer / store | the courier's own on-device ETA (`etaAt`, interval) — never computed on the Worker; absent when the courier is not navigating |
| Quick assignment | «Kuryer kutayotgan buyurtmalar»: confirmed/preparing delivery orders without an active courier → existing `POST /admin/orders/:id/assign` (closes P04-CARRY-1 for the dispatcher view) |
| Reassignment | for `assigned`/`accepted` (existing REASSIGNABLE rule) → same endpoint; the old courier's live socket is revoked |
| Rejection | existing decline flow + staff notification; the order reappears in the unassigned list |
| Filters | Hammasi · Boʻsh · Band · Signal yoʻq |
| Map | latest permitted courier positions (staff only) |

No automatic reassignment, no suggestion engine in V1 (assignment stays a staff decision); no off-duty tracking.
Polling every 20 s while the screen is visible; one DO call per active delivery (capped at 40 per request).
