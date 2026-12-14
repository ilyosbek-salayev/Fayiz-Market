# Navigation field test plan (V2.0 Phase 06)

Status: **NOT TESTED** — nothing in this document has been executed. Browser simulations and the regional route
validation are not field validation.

## Preconditions

* Staging Worker (`apps/api/wrangler.staging.toml`) with the Khorezm map set and graph in staging R2, flags
  `map_engine, map_offline, navigation, navigation_offline, navigation_matching, navigation_eta, road_closures,
  route_sync` switched on in staging only. Production stays off.
* A signed Android build of the Admin app (courier role) and the Customer app pointed at staging (needs the Android
  SDK — currently BLOCKED), or the Admin PWA in Chrome on an Android phone as an interim test.
* Test orders only (staging data), test courier accounts; no real customers.
* Legal: courier location is already shared during deliveries; showing the route/ETA to customers (`route_sync`)
  needs the owner's legal review before production — the field test uses staff phones only.

## Routes (20–30, Urganch and Khiva)

| # | Type | Example |
|---|---|---|
| 1–6 | Urgench centre, main roads (primary/secondary), signals | Store → Al-Xorazmiy / Tinchlik / Al-Beruniy |
| 7–10 | One-way streets and the 9 mapped turn restrictions (D213/D215 junctions) | approach from the restricted side |
| 11–13 | Roundabouts (exit counting, `junction=circular`) | Urgench centre roundabouts |
| 14–16 | Residential lanes, dead ends, unpaved tracks | mahalla streets |
| 17–19 | Khiva: Ichan Qal'a (pedestrian zone + city wall), outer ring | destination inside the walls → walking last leg |
| 20–22 | Urgench → Khiva / villages (30–45 km) | ETA over long distance |
| 23–25 | Scooter profile, bicycle, walking | same origins |
| 26–28 | Deliberate deviation, GPS loss (tunnel/underpass), offline (flight mode after download) | |
| 29–30 | Closure created by staff mid-route; courier report → approval | |

## Record per route

Planned vs driven path (screenshot + GPX exported by the tester's own phone), legality issues (wrong one-way, forbidden
turn, inaccessible road), instruction timing and correctness (uz and ru), voice (if a device voice exists),
recalculation count and time, ETA at start / halfway / 5 min before vs actual arrival, GPS quality, battery drain per
hour, data used, offline behaviour.

## Pass criteria

* 0 illegal maneuvers instructed; any wrong OSM data → fixed in OSM or recorded as a closure.
* Recalculation ≤ 5 s after a confirmed deviation; no recalculation from a single bad fix.
* ≥ 80 % of arrivals inside the shown ETA interval; median absolute error ≤ 3 min for trips ≤ 20 min.
* Speed table re-calibrated from the measured class speeds before enabling `navigation_eta` in production.
* Battery ≤ 8 %/h with screen on (target), no crash or memory error on the oldest supported Android phone.
