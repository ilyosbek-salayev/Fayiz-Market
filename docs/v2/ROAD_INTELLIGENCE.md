# Road intelligence: closures and courier reports (V2.0 Phase 06)

Flag `road_closures` (requires `navigation`). Server: `apps/api/src/navigation.ts`; shared rules:
`packages/shared/src/nav/overlay.ts`; admin UI: `apps/admin/src/navigation-admin.tsx`.

## Storage (no D1 migration, no graph change)

| R2 key (private prefix `nav/`, never served by `/maps` or `/images`) | Content |
|---|---|
| `nav/overlay.json` | `{ format: 'fayz-overlay-1', version, updatedAt, closures[] }` — max 200 closures, expired > 7 days dropped |
| `nav/reports.json` | courier reports; all pending kept (max 300), reviewed trimmed to the last 200 |

Writes use R2 conditional puts (`etagMatches`), retried up to 4 times, so two staff members cannot overwrite each
other. Every staff action is written to `audit_log` (`nav.closure.create|delete`, `nav.report.approve|reject`,
`nav.transport`).

## Closure model

`{ id, kind (closed|construction|flood|accident|event|other), points[1–20], radiusM 5–60 (default 15),
profiles (default all), note ≤ 200, from?, until?, createdAt, source (admin|report) }`. On the device every segment
within `radiusM` of a point is closed for the listed profiles while the closure is active (`closedSegments()`), and the
router avoids it. Place the point mid-block: a point at an intersection also closes the crossing streets.

## Flow

1. Courier, during navigation: "Yoʻl muammosi" → kind → sent with the current position
   (`POST /courier/nav/reports`, 10 per hour, inside the region only). It does **not** affect routing.
2. Staff (owner/manager): Admin → Sozlamalar → Navigatsiya → approve (creates a closure, optional radius/profiles/until)
   or reject. A report can be reviewed once (409 afterwards).
3. Staff can also add a closure by tapping the map, and delete closures.
4. Couriers fetch the overlay when navigation starts (`GET /courier/nav/overlay`); the overlay version is part of the
   route sync record.

## Limits and privacy

* Reports keep courier id, position and time; visible to staff only. Customers never see reports or closures.
* No automatic approval, no crowd-sourced traffic, no inferred closures.
* Production: the flag is off; no overlay exists in production R2.
