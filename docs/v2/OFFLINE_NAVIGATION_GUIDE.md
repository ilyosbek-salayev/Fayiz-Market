# Offline navigation guide (V2.0 Phase 06)

Extends the Phase 05 offline map package ([OFFLINE_MAP_GUIDE.md](OFFLINE_MAP_GUIDE.md)). Flag `navigation_offline`
(requires `navigation` and `map_offline`).

## What is stored

| Item | Size (Khorezm 2026-12-13) |
|---|---|
| Map package (tiles archive, address index, fonts, sprite) | 14.4 MB |
| Road graph `khorezm.graph.bin.gz` (manifest `regions[].graph`) | 6.0 MB |
| Total shown in the app | ≈ 19 MiB ("19 MB") |

The graph is added to the package only while `navigation_offline` is on; a map-only package then shows
"Davom ettirish" and downloads just the graph. Download = same resumable 2 MB ranges, SHA-256 verified before use,
IndexedDB `fayz-maps`. Updating to a new graph version replaces the old files after the new ones are verified.

## How a route is calculated offline

`loadGraph()` (packages/ui/src/navigation.tsx): the graph comes from the ready offline package if its version and
checksum match the manifest (the last good manifest is kept in localStorage), otherwise from `/maps/v1` (checksum
checked again). The worker parses it (≈ 25 ms decompress + 45 ms index on a laptop) and routes on the device.

The delivery details (destination) come from the API. The courier app keeps details opened during the current app
session **in memory only**; when the network drops, the last loaded details are shown with an "Internet yoʻq" banner
and navigation still starts from the stored graph. Step buttons (accept, pickup, …) need the network as before.

## What does not work offline

Route sync to the customer, closures refresh (the last fetched overlay is not cached — the route is calculated
without closures and the screen says so), road reports, delivery status changes.

## Verified

Browser (headless Chrome, network cut at the proxy): package with graph downloaded and verified; navigation started
offline from the stored graph in ≈ 0.2 s with "Yoʻl maʼlumoti qurilmadan (oflayn)". Android WebView, iPhone and
desktop offline: **NOT TESTED** (no Android SDK / devices in this phase).
