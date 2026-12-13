---
name: fayz-map-engine
description: Maps for Fayz Market (MapLibre, OpenFreeMap/OSM tiles, store map, checkout pin, offline tiles) — Phase 05 work.
---
# Fayz map engine

- Current: `packages/ui/src/maps.tsx`, MapLibre GL (BSD-3) + OpenFreeMap style (OSM data, ODbL). Attribution
  "© OpenMapTiles © OpenStreetMap" must stay visible.
- Direction: self-distributed tiles (PMTiles in R2, served by the Worker) for the Uzbekistan region; check R2 Free
  limits (10 GB-month, 10 M Class B reads/month) and tile cache headers.
- No paid map APIs without the owner. Record licences in `docs/v2/EXTERNAL_DEPENDENCIES.md`.
