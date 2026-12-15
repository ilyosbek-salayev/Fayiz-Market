# Delivery privacy and retention — proposal for owner and legal review (V2.0 Phase 07)

Status: **proposal**. Not legal advice and not approved. Production activation of live tracking, background location
and route sync stays prohibited until the owner approves this policy and the applicable Uzbekistan personal-data
requirements (the Law «On personal data» and its amendments as tracked in docs/LEGAL_DATA_PROTECTION.md) are confirmed by a lawyer.

## What is processed

| Data | Who | Where | Kept |
|---|---|---|---|
| Courier position (lat, lng, accuracy, time, speed, heading) | assigned courier → order's customer (after pickup, current stop only) and staff | DO memory/attachment; DO storage copy only on courier disconnect | until handover/decline/cancel/resolve/confirm, reassignment (revoked) or 6 h; then `deleteAll` |
| Planned route (polyline, distance, duration, ETA) | courier → customer, staff | R2 `nav/routes/<order>.json` (Phase 06) + DO storage | deleted on the same terminal events |
| Road reports (position, kind, note, courier id) | courier → staff | R2 `nav/reports.json` | proposal: delete reviewed reports after 90 days (not automated yet) |
| Calibration summaries (profile, road class, time bucket, durations, distance) | courier device → server | R2 `nav/calibration.json` | aggregated sums only; no coordinates, order or courier id |
| Legacy location (`delivery_locations`, one row per order) | when `live_delivery` is off (Phase 04) | D1 | deleted on handover/decline/cancel (existing) |

Not collected: customer location (watching needs no permission), off-duty courier location («Ishda emas», paused, no
active delivery), GPS history/trails, positions in logs, analytics, push payloads or Git.

## Controls in code

Short-lived scoped access (session at connect; single-use 60 s tickets; tokens only as WebSocket subprotocol),
order isolation (per-order DO, cross-order tickets rejected), role checks (customer: own order; staff: owner/manager;
courier: own active assignment), revocation on reassignment (4409), sign-out (4401, per session), end (4410), visible
courier indicator with pause, Android visible notification with stop, no silent restart, audit events for staff
actions without coordinates (`courier.stops`, `nav.*`).

## Verified cleanup (local, `phase07-verify.mjs`)

After handover: every socket closed, no new ticket (409), courier cannot reconnect (404), dispatcher no longer lists
the delivery, `liveSummary` null (storage deleted), R2 route deleted (Phase 06 test). Cancellation and reassignment
paths tested likewise.

## Open items for the owner / lawyer

1. Legal basis and courier consent wording (employment / contract), notice shown at first tracking start.
2. Customer-facing notice that the courier's position is shown only during their delivery.
3. Retention of road reports (90-day proposal) and of `order_events` (existing).
4. Cross-border processing (Cloudflare) — already listed in LEGAL_DATA_PROTECTION.md.
