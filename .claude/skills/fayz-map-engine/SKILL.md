---
name: fayz-map-engine
description: Maps for Fayz Market — Fayz Map Engine V1 (own PMTiles in R2, styles, fonts, offline packages, address search) and the legacy OpenFreeMap/Google engine.
---
# Fayz map engine

- Docs first: `docs/v2/FAYZ_MAP_ARCHITECTURE.md`, `MAP_DATA_PIPELINE.md`, `OFFLINE_MAP_GUIDE.md`, `MAP_RESOURCE_BUDGET.md`,
  `MAP_DATA_LICENSES.md`.
- One component: `packages/ui/src/maps.tsx` `MapView`. Engine `fayz` when `/storefront.maps.engine === 'fayz'`
  (flag `map_engine`); otherwise legacy OpenFreeMap / Google key. Independent mode never falls back to a third party.
- Files: `fayzmap://` protocol → IndexedDB package (`map-offline.ts`) → `/maps/v1` (Worker `apps/api/src/maps.ts`, R2 keys
  `maps/v1/` only). Styles in code (`map-style.ts`, schema `fayz-v1`), search `map-search.ts` + `map-normalize.ts`.
- Data: `scripts/maps/build-region.sh <region>` → `build-search.mjs` → `build-sprite.mjs` → `publish.mjs --dry-run|--local|--staging|--production`.
  Big files stay in `~/FayzMarket-MapBuild`, never in Git. Only OSM data; never customer/courier/order data.
- Flags `map_engine`, `map_offline`, `map_search` are `ready: false` (production dark); staging/QA enable them via
  `FEATURE_PREVIEW`. Keep «© OpenStreetMap» attribution visible. No straight line as a road (routes = Phase 06).
- Tests: `packages/shared/src/pmtiles.test.ts`, `scripts/v1/phase05-verify.mjs`, `scripts/ui-qa/phase05-ui.mjs`
  (records every request: independent mode must stay on the own origin).
