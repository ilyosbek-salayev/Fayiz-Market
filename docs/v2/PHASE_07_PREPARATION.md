# Phase 07 preparation — Live delivery and courier management

Builds on Fayz Navigation Engine V1 (Phase 06). Not started.

## Inputs ready from Phase 06

* On-device routing, maneuvers, GPS filter, map matching, dynamic ETA, navigation session (`packages/shared/src/nav`).
* Route sync contract v1 and the customer `tracking.route` field (flag `route_sync`, off).
* Road closures overlay and courier reports with staff approval (flag `road_closures`, off).
* Courier transport profile per courier (`courier_transport_<id>` settings rows).
* Flags with dependencies (`requires`) in `apps/api/src/features.ts`.

## Proposed scope (owner to confirm)

1. `live_delivery`: courier position + route + ETA pushed through the existing `OrderHub` Durable Object instead of
   10-second customer polling (removes the pre-existing Worker request risk, see NAVIGATION_RESOURCE_BUDGET.md).
2. `courier_management`: dispatcher view of active couriers, ETA to store/customer, reassignment suggestions using
   on-device-calculated ETAs (no server routing).
3. Multi-stop deliveries (ordered stops; no optimisation service).
4. Entrance-aware destinations (only 0.93 % of buildings have OSM entrances: customer-pinned entrance point first).
5. ETA calibration from the field test (speed table per class/time of day; `historicalFactor`).
6. Overlay caching for offline routing.

## Blockers carried from Phases 05–06

| Item | Status |
|---|---|
| Android SDK (licence acceptance by the owner) → APK builds, WebView offline/navigation tests | BLOCKED |
| iPhone (signing) and desktop offline/navigation tests | NOT TESTED |
| Real GPS / field test (20–30 routes) | NOT TESTED — plan in NAVIGATION_FIELD_TEST_PLAN.md |
| Native notifications for navigation events | NOT TESTED |
| Address validation with customers, high-zoom readability on phones | NOT TESTED |
| Legal review: courier location/route shown to customers (`route_sync`), retention of courier reports | owner decision |
| Production activation of map and navigation flags | owner decision after the above |
| Workers Builds preview check (`npx wrangler preview`) failing on every push | owner decision — CF-BUILD-002 |
