# Fayz Navigation Engine V1 — architecture (V2.0 Phase 06)

Goal: routing, turn-by-turn guidance, GPS handling and ETA that Fayz Market owns end to end, built from the same
OpenStreetMap extract as Fayz Map Engine V1 (Phase 05), with **no paid or external routing API and no always-running
routing server**. Production state after Phase 06: code deployed, every navigation flag **off** (`ready: false`).

## Components

| Module | What | Where |
|---|---|---|
| Road graph engine | OSM ways → directed segment graph (CSR), access per profile and direction, speeds, node barriers, turn restrictions as forbidden edge sequences, snapping barrier lines; binary format `fayz-graph-1` (FZG1) | `packages/shared/src/nav/graph.ts`, `profiles.ts`, [ROAD_GRAPH_PIPELINE.md](ROAD_GRAPH_PIPELINE.md) |
| Routing engine | Edge-based A* with turn costs, forbidden sequences (via-node and via-way), no U-turn except at dead ends, closures, alternatives (penalty method), origin heading, junction tie snapping, walking last leg | `router.ts`, [ROUTING_RESTRICTIONS.md](ROUTING_RESTRICTIONS.md) |
| Legality check | Independent edge-by-edge validator used by every test | `validate.ts` |
| Maneuvers | depart / turns / roundabout exits / name changes / arrive, Uzbek and Russian texts | `maneuvers.ts` |
| GPS intelligence | validation, accuracy, future/out-of-order, jump rejection with relocation, median speed, stationary detection, staleness | `gps.ts`, [GPS_MAP_MATCHING.md](GPS_MAP_MATCHING.md) |
| Map matching | candidate scoring (distance, heading, connectivity, route bonus), confidence, unmatched below 0.35 | `matching.ts` |
| Dynamic ETA | remaining legal segments × expected speeds, bounded observed pace, intervals, hysteresis, stale labels, Asia/Tashkent clock | `eta.ts`, [DYNAMIC_ETA_ENGINE.md](DYNAMIC_ETA_ENGINE.md) |
| Navigation session | progress, deviation rule, recalculation with cooldown, arrival display (never confirms anything) | `session.ts` |
| Road intelligence | closures overlay (staff), courier reports (pending → approve/reject) | `overlay.ts`, `apps/api/src/navigation.ts`, [ROAD_INTELLIGENCE.md](ROAD_INTELLIGENCE.md) |
| Route sync | versioned route summary courier → server → customer | `routesync.ts`, [ROUTE_SYNC_CONTRACT.md](ROUTE_SYNC_CONTRACT.md) |
| Device runtime | Web Worker (graph parse, routing, session) + React screens | `packages/ui/src/nav-worker.ts`, `navigation.tsx` |
| Apps | courier in-app navigation, customer ETA/route, admin panel | `apps/admin/src/courier.tsx`, `navigation-admin.tsx`, `apps/customer/src/account.tsx` |
| Offline | graph is an optional file of the Phase 05 offline package | [OFFLINE_NAVIGATION_GUIDE.md](OFFLINE_NAVIGATION_GUIDE.md) |

## Where things run

```
OSM extract ──build-graph.mjs──▶ khorezm.graph.bin.gz (6.0 MB, sha256) ──publish.mjs──▶ R2 maps/v1/<region>/<ver>/
                                                                                         │ (manifest entry `graph`)
Courier device:  offline package (IndexedDB) ──or── GET /maps/v1/... ──▶ Web Worker: parse + index + route + session
                     GPS (watchPosition) ──▶ worker ──▶ maneuver, ETA, deviation ──▶ UI (+ optional device TTS)
                     route summary (≤ 1/min, new versions) ──▶ POST /courier/deliveries/:id/route-sync ──▶ R2 nav/routes
Customer app:    GET /orders/:id/tracking  (+ `route`: polyline, ETA interval, freshness — never the courier id)
Admin:           /admin/nav/* status, transport profiles, closures, reports (R2 nav/overlay.json, nav/reports.json)
```

The Worker never runs a graph search (Free plan: 10 ms CPU per request). It only validates and stores small JSON.
No graph data in D1; no GPS observation stored by navigation (route sync keeps only the latest route per delivery and
deletes it when the delivery ends, is reassigned, resolved or cancelled).

## Alternatives evaluated

| Option | Verdict | Why |
|---|---|---|
| Google / Mapbox / Yandex / ORS hosted APIs | rejected | paid or quota-bound external dependency; the brief forbids it; already present only as the legacy path |
| OSRM (self-hosted) | rejected for runtime | needs an always-running C++ server (RAM proportional to the graph) — not possible on Workers, adds paid hosting; strong as an offline reference engine |
| Valhalla (self-hosted or WASM) | rejected | server, or a multi-MB WASM build plus tile data; heavy for Android WebView, complex build; no clear win for one region |
| GraphHopper (Java) | used **only as an independent reference** in validation | JVM server, not deployable on device/Workers; open source (Apache-2.0), run locally on `localhost` only |
| WASM routing engines (e.g. compiled OSRM/Valhalla) | rejected for V1 | bundle size, memory on low-end Android, toolchain risk, opaque debugging |
| Custom TypeScript engine (chosen) | chosen | one region (Khorezm, ~107 k segments) fits in 12 MB raw / 6 MB gzip; A* p50 2.4 ms / p95 23 ms on the real graph; same code in tests, Worker validation and the device; no new dependency, no server, full control of restrictions and statuses |

The reference run of GraphHopper 11.1 (car with turn costs, foot) on the same extract: 86 comparable routes, 83 within
±25 % length, 69 within ±10 %; every difference explained ([NAVIGATION_QA_REPORT.md](NAVIGATION_QA_REPORT.md)).

## Statuses (router / session)

`ROUTE_READY`, `NO_ROUTE`, `OUTSIDE_COVERAGE`, `INVALID_DESTINATION`, `RESTRICTED_ACCESS`, `GRAPH_UNAVAILABLE`,
`GRAPH_VERSION_MISMATCH`, `LOW_LOCATION_CONFIDENCE`, `ROUTE_CALCULATION_FAILED`. Every status has an Uzbek/Russian text
in `navigation.tsx`; nothing is drawn unless the status is `ROUTE_READY`.

## Flags (all `ready: false` in production)

| Flag | Requires | Effect |
|---|---|---|
| `navigation` | `map_engine` | in-app navigation for couriers; independent mode never calls `/courier/deliveries/:id/route` (legacy) |
| `navigation_offline` | `navigation`, `map_offline` | graph added to the offline package |
| `navigation_matching` | `navigation` | snap GPS to roads (off → raw position used) |
| `navigation_eta` | `navigation` | observed-pace ETA (off → route estimate only) |
| `road_closures` | `navigation` | overlay, courier reports, admin closures |
| `route_sync` | `navigation`, `navigation_eta` | courier route + ETA shown to the customer (legal review required before production) |

Dependencies are enforced both when reading (a flag reads as off if a dependency is off) and when switching
(`409 FEATURE_DEPENDENCY`). `FEATURE_PREVIEW` lists them only for staging and the local QA Worker.

## Legacy path (kept)

With `navigation` off the courier screen is exactly as before: external directions link (Google Maps intent, no key)
and the "Masofa va vaqt" button (`/courier/deliveries/:id/route`, ORS/Google if configured — not configured in
production). With `navigation` on, the external link stays as a fallback button; the legacy routing API is not used.
