# Map data pipeline (Fayz Map Engine V1)

Reproducible on the owner's Mac. Large inputs/outputs live in `~/FayzMarket-MapBuild/` (outside Git and iCloud);
only scripts, the schema and a 60 KB test fixture are in the repository.

## Tools (2026-12-14 build)

| Tool | Version | Licence | Install |
|---|---|---|---|
| Planetiler | 0.10.2 (`planetiler.jar`, sha256 `f310bd04…7e4d`) — 0.11.x needs Java 25 | Apache-2.0 | GitHub release |
| Java | OpenJDK 21.0.13 | GPLv2+CE | `brew install openjdk@21` |
| osmium-tool | 1.19 | GPLv3 | `brew install osmium-tool` |
| go-pmtiles | 1.31.2 | BSD-3 | `brew install pmtiles` |
| Node | 26 (type stripping) + sharp | — | existing |

## Input

| Item | Value |
|---|---|
| Source | https://download.geofabrik.de/asia/uzbekistan-latest.osm.pbf (OpenStreetMap, ODbL 1.0) |
| Size / MD5 | 126 487 876 bytes · `1a9716adcde3b83c3a6b9b9558c3f89c` (matches Geofabrik's `.md5`) |
| OSM timestamp | 2026-12-13T21:20:59Z (replication state 4994) |
| Region | Xorazm: bbox `59.85,40.80,61.95,42.25` (Urganch, Xiva + ~20 km buffer; reaches into Qoraqalpogʻiston). The extract covers Uzbekistan only, so Turkmen territory south of the border is empty by design. |

## Steps

```bash
scripts/maps/build-region.sh khorezm          # verify MD5 → osmium extract → planetiler (fayz-schema.yml) → pmtiles verify → build.json
node scripts/maps/build-search.mjs khorezm    # osmium tags-filter/export → <region>.search.json
node scripts/maps/build-sprite.mjs            # sprite.png/json + @2x from packages/ui/src/Icon.tsx
node scripts/maps/publish.mjs --dry-run       # assemble maps/v1/ (manifest, styles, fonts, sprite, region, LICENSE)
node scripts/maps/publish.mjs --staging       # or --production / --local <persist-dir>; manifest uploaded last
```

Fonts: `~/FayzMarket-MapBuild/assets/fonts/` — Noto Sans Regular/Medium glyph ranges 0-255, 256-511, 512-767,
768-1023, 1024-1279, 1280-1535, 7680-7935, 8192-8447, 8448-8703 (Latin, Uzbek «ʻ», Cyrillic, punctuation, «№») from
protomaps/basemaps-assets (OFL-1.1, `OFL.txt` copied alongside).

## Schema `fayz-v1` (z4–14, overzoomed to 19 in the apps)

| Layer | Content | Min zoom |
|---|---|---|
| water / waterway | water areas, rivers, canals (`name`, `name_uz`) / streams, ditches | 6 / 8, 12 |
| landuse | `class`: park, wood, sport, farmland, sand, cemetery, residential, commercial, institution | 9 |
| building | footprints | 13 |
| road | `class` = OSM highway, `name`, `name_uz`, `name_ru`, `ref`, `bridge`, `oneway` | 5 (trunk) … 14 (paths) |
| rail | rail, light rail, tram | 9 |
| boundary | admin_level 2/4 (z4), 6 (z8) | 4 / 8 |
| place | city, town, village, suburb, hamlet, neighbourhood… (`name`, `name_uz`, `name_ru`, `name_en`) | 4 … 12 |
| poi | named amenity/shop/tourism/health/office/historic/leisure (`class`, names) | 14 |
| housenumber | `housenumber` from nodes and building points | 14 |

## Output (Khorezm, OSM 2026-12-13)

| File | Bytes | SHA-256 |
|---|---|---|
| `khorezm.pmtiles` (10 252 addressed tiles, 6 579 unique) | 10 891 197 | `b0bf7a9c481226591204a63fd92e51fc402c74eb559bec30bc042621acda1788` |
| `khorezm.search.json` (533 places, 3 952 streets, 36 642 houses, 4 202 POI; 0.49 MB gzip) — Phase 06 rebuild, de-duplicated by OSM identity (the Phase 05 file `579d5492…` counted closed ways twice: 6 123 / 73 049 / 5 265) | 1 722 856 | `526ffc28bad87113d89a2955c0fe1d7fb51ca48e5ddb376fcd474d27b69bc474` |
| Full `maps/v1` set (30 files: + fonts 1.7 MB, sprite 17 KB, styles, manifest, LICENSE) | 15.56 MB | per file in `manifest.json` |
| Offline package (archive + index + fonts + sprite) | 15 514 030 | — |

Build time on the M-series Mac: extract + tiles ≈ 7 s, index ≈ 1 s. `pmtiles verify` passes; the shared reader
(`packages/shared/src/pmtiles.ts`) returns byte-identical tiles to `pmtiles tile` (unit test + 5 spot checks).

## Adding a region

Add a `case` with its bbox to `build-region.sh` and an entry in `REGIONS` of `publish.mjs`; run the steps; the
manifest lists every region with its own version folder. No personal data enters any build: only OSM.
