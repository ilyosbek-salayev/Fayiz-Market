# Navigation QA report (V2.0 Phase 06, 2026-12-14)

Labels: PASS = executed and passed; EMULATION = headless browser / simulated GPS; NOT TESTED = not executed.
No assertion was removed or weakened to obtain a PASS; corrected test assumptions are listed below.

## 1. Unit tests — `packages/shared/src/nav/*.test.ts` (56) + flags (5): PASS

| Group | Tests | Covers |
|---|---|---|
| Routing basics, topology | 9 | shortest legal route, bridges/tunnels/flags, disconnected components, same-segment routes, alternatives |
| One-way, turns, restrictions | 8 | oneway both ways for foot, `no_*`/`only_*` via node, via-way sequences, ambiguous `only_*` on an unsplit way counted as malformed, U-turn only at dead ends, roundabouts |
| Access, barriers, path types | 6 | `motor_vehicle=no`, bollard (car/moto blocked, bike/foot pass), private gate, footway/cycleway/motorway rules, closures |
| Statuses, snapping | 7 | invalid/outside/far/low-confidence, RESTRICTED_ACCESS, never across a canal, confidence classes, walking last leg (legal foot path required, length limit) |
| Graph format, maneuvers | 5 | FZG1 round trip, wrong format refused, uz/ru texts, roundabout exits |
| Speeds/access rules | 3 | posted limits (direction, mph, walk), 90 % cap, class defaults labelled, access hierarchy |
| GPS | 5 | invalid/future/out-of-order, jump + relocation, device vs derived speed + median, stationary drift, staleness |
| ETA | 7 | route estimate + interval, pace cap 1.10, smoothing, stationary, hysteresis, uncertainty/stale, uz/ru texts, Tashkent clock |
| Matching | 3 | parallel roads by heading, no match far away, ambiguous fix low confidence |
| Session | 3 | single noisy fix ignored; sustained deviation → exactly one recalculation and the expected new route; progress and arrival; no route → unavailable |
| Route sync | 2 | valid route; outdated version, graph mismatch, wrong distance, implausible speed, wrong end, outside region, bad polyline |
| Overlay | 4 | closure → segments per profile, avoided legally, time window, validation |
| Feature flags | 1 (+4 existing) | dependencies in preview, all navigation flags off in production |

Corrected **test assumptions** (the engine was right): barrier tests checked route end nodes instead of nodes passed
through; the "invalid destination" point was outside the fixture bounds (→ OUTSIDE_COVERAGE is correct); the canal test
expected no snap although a road 83 m away is not behind the canal; a 55 m snap is `medium`, not `low`; the
`only_straight_on` fixture used an unsplit way (now tested both ways: split = applied, unsplit = malformed); the
deviation test depended on a tie between two equal routes (made unambiguous and strengthened — it previously asserted
almost nothing).

## 2. Regional routes on the real Khorezm graph — `scripts/maps/validate-routes.mjs`: PASS

116 cases (Urgench streets 30, Khiva streets 10, Urgench → Khiva/villages 8, main roads 6, dead ends 6, narrow/service 6,
hospitals/markets 4, scooter 15, bicycle 10, walking 10, all 9 real turn restrictions, 2 boundary cases).
Points: public OSM places/POI and seeded points on named streets — no customer data.

| Result | Value |
|---|---|
| ROUTE_READY | 113 |
| Expected non-ready | OUTSIDE_COVERAGE (Samarqand), INVALID_DESTINATION (desert point), RESTRICTED_ACCESS (car origin inside Ichan Qal'a pedestrian zone) |
| Legality violations (edge-by-edge validator, incl. forbidden sequences, barriers, U-turns, geometry continuity) | **0** |
| Timing (Node, Apple M-series) | p50 2.4 ms, p95 22.9 ms, max 74 ms; graph load 22 + 1 + 44 ms, +35 MB heap |

Independent reference: GraphHopper 11.1 (Apache-2.0, `car` with turn costs, `foot`), imported from the same extract,
run only on `localhost`. 86 comparable routes: 69 within ±10 % length, 83 within ±25 %. Explained differences:

| Case | Ours / GH | Explanation |
|---|---|---|
| Jayhun 6 → 5 yulak | 814 / 644 m | equal time under our class speeds (living streets 10 km/h); GH prefers shorter. Not a legality issue |
| Avesto → Palvon Mahmud (Khiva) | 2613 / 3794 m | destination inside Ichan Qal'a: GH parks 58 m away **across the city wall**; ours does not snap across the wall and adds a 501 m legal walking leg through a gate |
| restriction 23068663 (`no_left_turn`) | 17 / 379 m | the start point lies on two overlapping ways; ours legally takes the `junction=circular` way that begins at the same node; the restricted turn is not used |
| Palvon Mahmud → R. Nazari | RESTRICTED_ACCESS / route | origin inside the pedestrian zone: a car cannot start there (GH snaps to a road outside the wall) |

Found and fixed during validation: (1) class speed ratios made long detours on fast roads look better than D215
(primary) — speeds adjusted and a 0.03 s/m distance term added (outliers 3 → 1 in that group); (2) arbitrary choice
between roads meeting at a junction — tie snapping; (3) start direction ignored the courier's course —
`originHeading`; (4) a 5.2 km straight OSM segment was reported as a "geometry gap" — the check now verifies continuity
at edge boundaries; (5) the address index counted closed ways twice (see §5).

## 3. API — `scripts/v1/phase06-verify.mjs` (isolated local Worker): PASS 62/62

Flag dependencies (409 FEATURE_DEPENDENCY, owner only), storefront `maps.navigation` (all false while off, Phase 05
fields kept), graph publication (manifest entry, gzip, immutable, Range 206, SHA-256, deserializes, routes legally),
corrupt graph refused, courier config/roles, transport profiles (validation, non-courier 404), closures (flag gate,
region, radius, roles, overlay versions, delete), reports (pending does not affect routing, approve once, audit log),
route sync (ownership, outdated version, graph mismatch, wrong distance, wrong end, contract version, customer view
without courier identity, other order token 404, flag off → null/404, status-only update), legacy `/route` unchanged,
navigation never changed the delivery status, route deleted after handover, no route object left in R2.

## 4. Browser — `scripts/ui-qa/phase06-ui.mjs` (real PWA bundles, headless Chrome, simulated GPS): PASS 31/31 (EMULATION)

In-app navigation ready in 0.22 s (graph download + parse + route), graph from `/maps/v1`, no legacy `/route` call, no
external routing service, remaining distance + ETA interval + Tashkent clock, route synced at start, progress at a
realistic pace lowers the remaining distance, Russian instructions, voice toggle with an honest "no device voice"
notice, sustained deviation → route version 2, road report → pending → approved by staff → closure visible to
couriers, delivery status unchanged, offline package with graph (≈ 19 MiB) downloaded and verified, **offline route
from the stored graph** after the network was cut, customer ETA labelled without traffic data, admin panel (graph
version, transport, pending report), flags off → previous courier screen and no graph download, zero requests outside
the test origin, zero page errors.

## 5. Data quality (Khorezm, OSM 2026-12-13)

**Address count resolved.** Phase 05 reported 73,049 "house rows". The index export (`osmium export`) emitted closed
ways both as a line and as an area, so 38,483 rows were duplicates. De-duplicated by OSM identity: **36,642** address
records (36,440 OSM objects with `addr:housenumber`; 36,581 unique by street+number+position; 36,599 with a valid
number format). With `addr:street`: 26,201 (71.5 %); with a street that has geometry: 23,933 (65.3 %). These are OSM
records, not verified physical addresses. A separate figure of "73" house numbers does not appear in the repository or the build outputs; the only produced count was the double-counted 73,049. Streets (6,123 → 3,952) and POI (5,265 → 4,202) had the same double count.

| Coverage (share of 24,061 km of road) | Value |
|---|---|
| `maxspeed` | 0.7 % |
| oneway tagged / oneway | 2.6 % / 2.0 % |
| access tags | 0.1 % |
| surface / unpaved | 13.3 % / 7.7 % |
| named | 7.1 % |
| valid turn restrictions | 9 of 9 applied |
| buildings with an OSM entrance | 764 entrances / 82,564 buildings (0.93 %) |
| car network in the largest component | 97.2 % |

Consequences: speeds are mostly class assumptions (wide ETA intervals); one-way errors in OSM can produce wrong routes
until fixed in OSM (field test + NAV-006); entrance routing deferred (NAV-003).

## 6. Regression and NOT TESTED

Full regression: see [TEST_BASELINE.md](TEST_BASELINE.md) «Phase 06 regression».
NOT TESTED: real devices (Android WebView APK — SDK missing; iPhone; desktop), real GPS and field routes, device TTS
voices, battery/thermal, Android low-end CPU (the 6× throttle does not throttle the Web Worker), production
activation (flags stay off).
