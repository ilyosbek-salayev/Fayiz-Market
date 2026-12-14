# Road graph pipeline (V2.0 Phase 06)

Reproducible graph build from the **raw regional OSM extract** (never from map tiles). Generated files stay outside
Git in `~/FayzMarket-MapBuild/out/<region>-<date>/`.

## Commands

```
scripts/maps/build-region.sh khorezm          # Phase 05: extract + tiles (+ build.json with source MD5, bounds)
node scripts/maps/build-search.mjs khorezm    # address index (now de-duplicated by OSM identity)
node scripts/maps/build-graph.mjs khorezm     # graph + data-quality.json + restrictions.json; updates build.json
node scripts/maps/validate-routes.mjs [--gh http://localhost:8989]   # 116 regional routes, optional reference
node scripts/maps/publish.mjs --dry-run | --staging | --production    # manifest entry `graph`, manifest uploaded last
```

`scripts/maps/navlib.mjs` bundles `packages/shared/src/nav` with esbuild for these Node scripts.

## Steps of build-graph.mjs

1. `osmium tags-filter`: `w/highway`, `r/type=restriction`, node barriers / signals / crossings / entrances, address
   objects, buildings, and line barriers for snapping (`waterway=river|canal|ditch|drain|stream`,
   `barrier=wall|fence|retaining_wall|city_wall|hedge`).
2. OPL streaming parse (tags unescaped) → `buildGraph()`:
   routable highway classes only; ways split at shared nodes, ends, barrier/access nodes and restriction via nodes;
   per segment: length, class, name (uz/ru), flags (bridge, tunnel, roundabout, unpaved, unknown access, link),
   access bits per profile × direction, destination-only bits, expected speed per profile × direction (0.5 km/h units),
   posted limit per direction, intersection delays (signals 15 s, stop 5, give way 3, crossing 2, mini roundabout 4).
3. Restrictions → forbidden directed-edge sequences (see [ROUTING_RESTRICTIONS.md](ROUTING_RESTRICTIONS.md)).
4. Connectivity per profile (component count, largest share).
5. `serializeGraph()` → FZG1 binary (magic, JSON header with meta/names/layout, 8-byte aligned typed arrays) → gzip -9.
6. `data-quality.json` (addresses, buildings, entrances, road attribute coverage, restrictions, barriers, connectivity).

## Reproducibility and versions

* `builtAt` = OSM data timestamp, so the same extract gives **byte-identical** output: two consecutive builds gave the
  same SHA-256 `6b3d05a9…ac3` (checked 2026-12-14).
* Graph version `<osm date>-g1` (`2026-12-13-g1`), format `fayz-graph-1`; a client refuses another format
  (`GRAPH_VERSION_MISMATCH`) and a corrupt file (deserialize throws → `GRAPH_UNAVAILABLE`).
* Manifest entry per region: `graph { path, bytes, sha256, rawBytes, version, format, compression, builtAt, counts,
  profiles, minClient }`. The Phase 05 `offline.files` list is unchanged (old clients are not affected).

## Publishing, atomicity, rollback

Files live under `maps/v1/<region>/<map version>/` (immutable cache). `publish.mjs` uploads every file first and
`manifest.json` last, so a client only sees a new graph after it exists. Rollback = re-publish the previous build
directory (the older folder is still in R2) — the manifest switches back atomically. Clients verify SHA-256 of the
downloaded graph before use.

## Khorezm build (OSM 2026-12-13T21:20:59Z, MD5 `1a9716ad…3c89c`)

| | |
|---|---|
| Nodes / segments / directed edges | 83,706 / 107,025 / 214,050 |
| Street names | 1,711 |
| Turn restrictions | 9 relations, 9 applied, 0 malformed, 0 conditional → 10 forbidden sequences |
| Node barriers | 184 (8 with unknown values → treated as passable only for bicycle/foot) |
| Snapping barrier lines | 8,596 |
| Car components | 83, largest 97.2 % (moto same; bike 281 / 95.5 %; foot 304 / 95.4 %) |
| File | 6,003,493 bytes gzip (12.4 MB raw), build 2.2 s on Apple M-series |

The earlier note of "14 restriction relations" came from a temporary file during the Phase 06 prototype; the
region extract contains 9 (listed in `restrictions.json`), and all 9 are applied.
