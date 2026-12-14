# Map data and asset licences (Fayz Map Engine V1)

| Item | Licence | Obligation / how it is met |
|---|---|---|
| OpenStreetMap data (via Geofabrik) | ODbL 1.0 | Attribution «© OpenStreetMap» with a link to https://www.openstreetmap.org/copyright in every map view (MapLibre attribution control, uncompacted in independent mode, also offline) and in the offline panel; `maps/v1/LICENSE.txt` |
| Regional archives `*.pmtiles`, indexes `*.search.json` | Produced Works / derivative databases of OSM → ODbL 1.0 | The derivative databases are offered as is: publicly downloadable from the same `/maps/v1` paths listed in `manifest.json` (when the engine is on) and reproducible with the scripts in `scripts/maps/`. Fayz business data (orders, customers, couriers) is never mixed into them. |
| MapLibre GL JS 6.19 | BSD-3-Clause | bundled, licence in node_modules / app bundle |
| Planetiler 0.10.2 (build tool) | Apache-2.0 | build time only |
| osmium-tool, go-pmtiles (build tools) | GPLv3, BSD-3 | build time only; not distributed |
| PMTiles format | spec public domain-style (BSD-3 reference code) | own reader written from the v3 spec (`packages/shared/src/pmtiles.ts`) |
| Noto Sans glyphs | SIL OFL 1.1 | `maps/v1/fonts/OFL.txt`; glyph PBFs from protomaps/basemaps-assets |
| Styles `fayz-light`/`fayz-dark`, schema `fayz-v1`, sprite | Fayz Market project artwork | no third-party style copied |
| Previous provider (legacy, flag off) | OpenFreeMap / OpenMapTiles schema | unchanged until activation |

Not used: Google, Yandex, Mapbox, MapTiler, commercial geocoders, scraped tiles. Public OSM tile servers are not
contacted at runtime in independent mode (verified by request logging, `scripts/ui-qa/phase05-ui.mjs`).
