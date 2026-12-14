# Fayz Map Engine V1 — architecture (V2.0 Phase 05)

Goal: maps that Fayz Market owns end to end — data build, hosting, styles, search, offline — with **no runtime
dependency on a map provider** and no new paid service. Rendering stays on MapLibre GL JS (BSD-3), already in the apps.

## Components

| Layer | What | Where |
|---|---|---|
| Data | OpenStreetMap, Geofabrik Uzbekistan extract (MD5-verified), clipped to a region + buffer | [MAP_DATA_PIPELINE.md](MAP_DATA_PIPELINE.md) |
| Tiles | Planetiler 0.10.2 `generate-custom` with our schema `fayz-v1` → one PMTiles v3 archive per region (z4–14, gzip MVT) | `scripts/maps/fayz-schema.yml`, `scripts/maps/build-region.sh` |
| Search | Compact OSM index per region (places, streets with sample points, house numbers, POI) | `scripts/maps/build-search.mjs`, `packages/ui/src/map-normalize.ts` |
| Fonts / sprite | Noto Sans glyph PBFs (OFL-1.1, only Latin/Cyrillic/punctuation ranges); sprite drawn from the app's own icons | `scripts/maps/build-sprite.mjs` |
| Styles | Light and dark styles for `fayz-v1` (brand yellow major roads), built in code | `packages/ui/src/map-style.ts` |
| Hosting | Existing R2 bucket `fayz-market-images`, keys under `maps/v1/` only; the Worker serves them | `apps/api/src/maps.ts`, `scripts/maps/publish.mjs` |
| Reader | Own PMTiles v3 reader (header, varint directories, Hilbert ids) — Worker and devices | `packages/shared/src/pmtiles.ts` |
| Client | `MapView` engine `fayz`: protocol `fayzmap://` → offline package (IndexedDB) first, else `/maps/v1` | `packages/ui/src/maps.tsx` |
| Offline | User-started regional download in 2 MB ranges, SHA-256 per file, resume, update, removal | `packages/ui/src/map-offline.ts`, [OFFLINE_MAP_GUIDE.md](OFFLINE_MAP_GUIDE.md) |
| UI | Address search box, offline panel, precision labels | `packages/ui/src/map-ui.tsx` |

## Request flow (independent mode)

```
App (PWA / Android WebView / Electron)
  MapView engine "fayz" ── style built in code (map-style.ts)
    fayzmap://tile/<region>/<version>/{z}/{x}/{y}  ─┐
    fayzmap://fonts/{fontstack}/{range}.pbf          ├─ IndexedDB package (offline) ──► found → render
    fayzmap://sprite/sprite[@2x].{json,png}          ┘            └─ not found ──► GET <api>/maps/v1/…
Worker (fayz-market-api)
  /maps/* ── flag map_engine (cached per isolate: on 60 s, off 10 s) ── 404 FEATURE_DISABLED when off
  /maps/v1/manifest.json                         R2 get, Cache-Control 300 s
  /maps/v1/tiles/<r>/<v>/<z>/<x>/<y>.mvt         R2 range read via the PMTiles reader, gzip as stored
                                                 (encodeBody manual), immutable 1 year, ETag/304, 204 when empty
  /maps/v1/<file>  GET|HEAD                      R2 object, Range → 206/416, ETag/304, cache by path
```

- Keys are restricted to `maps/v1/…` (regex + no `..`), so product images and anything else in the bucket stay
  unreachable through these routes; `/images/:key` is unchanged.
- `*.workers.dev` has no Cache API, so caching relies on immutable versioned URLs in the device's HTTP cache.
- D1 is never read for tiles; only the flag, at most once a minute per isolate.

## Feature flags and rollout

| Flag | Meaning | Production |
|---|---|---|
| `map_engine` | Apps use Fayz Map Engine; `/maps/*` answers | **off, not ready** |
| `map_offline` | «Oflayn xarita» panel | off, not ready |
| `map_search` | On-device address search + reverse lookup | off, not ready |

`ready: false` keeps them impossible to enable in production (`PUT /admin/features` → 409). `FEATURE_PREVIEW`
(comma list) lets **staging** (`apps/api/wrangler.staging.toml`) and the isolated QA Worker enable them; it is never
set in `/wrangler.toml`. `/storefront.maps` (additive) tells the apps which engine to use; with the flag off they keep
the existing map (OpenFreeMap, or Google when the owner entered a key). With the flag on there is **no fallback** to
a third-party map: a failure shows an honest message and the written address keeps working.

Activation checklist (owner): real-device check of the PWA on Android Chrome and iPhone Safari, Android APK build
with the new bundle (versionCode + 1), map files in production R2 verified, then `ready: true` in code + switch on.

## Map dependency inventory (audit 2026-12-14)

| Dependency | Source file | Purpose | Platform | Runtime? | Licence | Replacement | Status |
|---|---|---|---|---|---|---|---|
| MapLibre GL JS 6.19 | `packages/ui/src/maps.tsx` | renderer | all apps (web bundle) | yes, bundled | BSD-3 | kept (open source) | used by both engines |
| OpenFreeMap style/tiles/fonts/sprite (`tiles.openfreemap.org/styles/liberty`) | `maps.tsx` | legacy base map | all apps | yes (legacy) | OSM ODbL + OpenMapTiles | Fayz tiles/fonts/sprite/styles in `/maps/v1` | replaced when `map_engine` on |
| Google Maps JS + Geocoder | `maps.tsx` (`loadGoogleMaps`), `apps/api/src/staff.ts` key check | optional base map + reverse geocoding | all apps when owner key set | optional | Google ToS (paid beyond free) | Fayz engine + on-device reverse lookup | ignored in independent mode |
| Google Maps links | `maps.tsx` `mapsLink`, `directionsLink` (courier, store screen, fallback list) | open external navigation app | all | user tap only | — | Phase 06 own navigation | retained |
| `maps.googleapis.com` CSP allowance | `apps/desktop/main.cjs` | desktop Google map option | Electron | config | — | remove after activation | retained |
| OpenRouteService | `apps/api/src/routing.ts`, `delivery.ts` `/route`, `storefront /store/route` | road route geometry + distance/time | Worker | optional (key) | ORS terms, OSM attribution | Phase 06 route engine | retained, separate from base map |
| Device geolocation | `maps.tsx` `currentPosition`, courier tracker | GPS fix | WebView/PWA/Electron | yes | platform | kept | unchanged (foreground only) |
| Location storage | customer `address.tsx` (device localStorage), orders `delivery_lat/lng` (D1), courier `delivery_locations` | addresses, delivery point, courier last point | — | — | — | unchanged | unchanged; never in map archives |
| Delivery zone | none before Phase 05 | — | — | — | — | `delivery_area_km` setting + server check | new, off by default |
| Admin store location | `storefront-admin.tsx` StorePanel → `PUT /admin/store` | pickup/store point | admin | — | — | + map search, coordinate validation, area field | updated |

## Retained dependencies (documented, not hidden)

| Dependency | Where | Why kept |
|---|---|---|
| OpenFreeMap tiles/style | legacy engine (flag off) | current production map until activation |
| Google Maps JS + geocoder | legacy engine when the owner set `google_maps_key` | owner option |
| Google Maps links (`mapsLink`, `directionsLink`) | buttons that open the phone's navigation app | user-initiated hand-off; Phase 06 replaces with own routing |
| OpenRouteService | server-side road route for «Doʻkonga yoʻl» / «Masofa va vaqt» | route engine is Phase 06; independent base map is separate |
| Geofabrik download | build time only | data source, not runtime |

## Boundaries

Phase 05 does **not** include routing, turn-by-turn, ETA (Phase 06) or real-time GPS transport / background location
(Phase 07). Straight-line distance is used only for the delivery-area boundary, never as a road distance.
