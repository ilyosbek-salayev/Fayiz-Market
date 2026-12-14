# Phase 06 preparation — Independent routing and navigation

Builds on Fayz Map Engine V1 (Phase 05). Not started.

## Scope

Road graph from the same OSM extract and region bounds as the tiles; route calculation (car / motorbike / foot),
turn-by-turn instructions in Uzbek and Russian, recalculation when off-route, own ETA, offline routing for downloaded
regions; replace OpenRouteService (`apps/api/src/routing.ts`) and the Google directions links behind a new flag
`navigation` (already in the registry, not ready).

## Inputs ready from Phase 05

- `~/FayzMarket-MapBuild/out/<region>-<date>/<region>.osm.pbf` (clipped, MD5-traced source), `build.json`.
- Manifest/versioning, R2 `maps/v1/` hosting, offline package store (`map-offline.ts`) — a routing graph can be an
  extra file per region in the same package.
- `packages/shared/src/pmtiles.ts`-style shared code pattern (Worker + device).

## Decisions to make

| Topic | Options |
|---|---|
| Engine | client-side (graph per region on device, e.g. contraction hierarchies in WASM) vs. Worker (CPU 10 ms limit on Free — likely too low for long routes) |
| Graph size | Khorezm roads ≈ 6 k named streets; measure graph bytes and device memory |
| Profiles | car, motorbike (couriers), foot; one-way, access tags |
| ETA | speed tables per road class + historical data later (Phase 07 GPS) |

## Acceptance (draft)

Routes on real roads only (never a straight line), Uzbek/Russian instructions, recalculation, offline routing for a
downloaded region, zero third-party runtime requests, Free-plan budget documented, courier flow unchanged.

## Carried risks

Real-device QA (Android, iPhone, GPS), native build toolchain (no JDK/SDK on this Mac until installed), Workers
request quota shared with the API, Workers Builds preview build failing (CF-BUILD-002).
