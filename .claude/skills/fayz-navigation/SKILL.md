---
name: fayz-navigation
description: Routing and navigation for Fayz Market couriers — Fayz Navigation Engine V1 (Phase 06): road graph, on-device routing, restrictions, GPS, map matching, ETA, closures, route sync.
---
# Fayz navigation

- Architecture: docs/v2/FAYZ_NAVIGATION_ARCHITECTURE.md (start there); rules: ROUTING_RESTRICTIONS.md; contract:
  ROUTE_SYNC_CONTRACT.md; QA: NAVIGATION_QA_REPORT.md.
- Engine: `packages/shared/src/nav/*` (TypeScript, same code on device, in tests and in the Worker validation).
  Routing runs on the device in `packages/ui/src/nav-worker.ts`; never in the Worker (10 ms CPU on Free).
- Graph: `node scripts/maps/build-graph.mjs khorezm` (from the raw OSM extract, reproducible checksum) →
  `publish.mjs` (manifest `regions[].graph`, manifest last). Never store graph data in D1.
- Server: `apps/api/src/navigation.ts` — small JSON in R2 `nav/` (private). `registerRouteSync` must stay registered
  before `/courier/deliveries/:id/:action`. No GPS trail stored; route sync deleted when the delivery ends.
- Flags: `navigation` (→ `map_engine`), `navigation_offline`, `navigation_matching`, `navigation_eta`,
  `road_closures`, `route_sync` — `requires` enforced; `ready: false` in production; preview only via `FEATURE_PREVIEW`.
- Legacy kept: `apps/api/src/routing.ts` (ORS/Google, not configured) and external directions intents. Independent
  mode must never call the legacy `/route` endpoint.
- Tests: `npx vitest run packages/shared/src/nav`, `scripts/maps/validate-routes.mjs` (116 regional routes,
  optional local GraphHopper reference on localhost), `scripts/v1/phase06-verify.mjs`, `scripts/ui-qa/phase06-ui.mjs`.
  Never weaken a legality assertion; simulated GPS is not a field test (NAVIGATION_FIELD_TEST_PLAN.md).
