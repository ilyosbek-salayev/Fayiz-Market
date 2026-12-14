# Routing rules and restrictions (V2.0 Phase 06)

Profiles: `car`, `moto` (scooter / motorcycle delivery), `bike`, `foot`. The courier's profile is set by staff
(Admin → Sozlamalar → Navigatsiya, default `moto`); the route is always calculated for that profile.

## Access (packages/shared/src/nav/profiles.ts)

* Class defaults: motorway/trunk (and links) car + moto only (moto never on motorway); primary … track and `road`:
  all profiles; `pedestrian`, `footway`, `steps`, `bridleway`: foot only; `path`, `cycleway`: bike + foot.
* Tag hierarchy per profile: car `motorcar → motor_vehicle → vehicle → access`; moto
  `motorcycle|moped → motor_vehicle → vehicle → access`; bike `bicycle → vehicle → access`; foot `foot → access`.
  `no`, `private`, `agricultural`, `forestry`, `delivery`* … close the way (`destination` / `customers` are allowed but
  marked destination-only and counted in `restrictedUse`). `sidewalk=*`/`foot=yes` open trunk for pedestrians.
* Direction: `oneway=yes|1|-1|reversible(no entry)`, implied oneway on roundabouts / `junction=circular` / motorways
  (not for pedestrians), `oneway:bicycle=no`, `cycleway=opposite*`, `access:forward/backward` variants.
* Construction (`highway=construction`, `construction=*` except `no`/`minor`), `disused`, `impassable`, `abandoned`
  → closed for every profile.
* `*:conditional` restrictions are applied **conservatively** (treated as always active) — none exist in the current
  Khorezm extract.

## Node barriers

| Barrier values | Car | Moto | Bike | Foot |
|---|---|---|---|---|
| wall, fence, hedge, retaining_wall, ditch, debris | – | – | – | – |
| bollard, block, jersey_barrier, cycle_barrier, chain, kissing_gate, stile, turnstile, motorcycle_barrier, log, planter … | – | – | ✓ | ✓ |
| gate, lift_gate, swing/sliding gate, toll booth, entrance, kerb (not raised) … | ✓ | ✓ | ✓ | ✓ |
| unknown values | – | – | ✓ | ✓ (conservative; counted as `barriersUnknown`) |

Node access tags (`access=private`, `motor_vehicle=no` …) narrow the mask further. A barrier inside a way splits it;
the router never passes through a node whose mask excludes the profile (start/end on an adjacent segment is allowed).

## Turn restrictions

* `no_*` (via node): the from→to directed edge pair is forbidden.
* `only_*` (via node): every other exit from the from-edge at the via node is forbidden. A restriction whose from-way
  does not end at the via node (ambiguous unsplit way) is counted as malformed and not applied.
* Via way(s): the whole chain becomes a multi-edge forbidden sequence; the search state carries the progress through
  open sequences, so the sequence is blocked even across several edges.
* `except=*` and `restriction:<mode>` keys select the profiles.
* U-turns are allowed only at dead ends (degree-1 nodes).

## Costs

Cost = travel time + 0.03 s/m distance term for car and moto (a shorter road wins between routes of similar time;
GraphHopper uses a comparable distance influence) + turn costs (right-hand traffic: right 4 s, left 9 s, sharp right
8 s, sharp left 14 s, U-like 25 s; bicycle and foot cheaper) + intersection delays (signals 15 s, stop 5 s …).
A* heuristic: straight-line distance × (1 / fastest speed of the profile + distance term), minus 5 m (tie snapping
tolerance) — admissible.

## Expected speeds (operational assumptions, km/h)

| Class | car | moto | bike | foot |
|---|---|---|---|---|
| motorway / trunk | 85 / 68 | – / 55 | – | – |
| primary / secondary / tertiary | 56 / 46 / 38 | 50 / 42 / 36 | 15 | 4.5 |
| unclassified / residential | 28 / 24 | 28 / 24 | 15 / 14 | 4.5 |
| living street / service / track | 10 / 14 / 12 | 10 / 14 / 12 | 10 / 12 / 10 | 4.5 / 4.5 / 4.2 |

Unpaved surface × 0.6 (car/moto), × 0.7 (bike). A **posted limit only caps** the expected speed at 90 % of the limit;
it is never used as a target speed. Only 0.7 % of road length has `maxspeed`, so ETA intervals widen with the share of
unknown speeds ([DYNAMIC_ETA_ENGINE.md](DYNAMIC_ETA_ENGINE.md)).

## Snapping and destinations

* Nearest usable segment for the profile within 120 m (150 m in the apps); confidence high ≤ 25 m, medium ≤ 60 m,
  low beyond. Segments not usable for the profile are skipped (`RESTRICTED_ACCESS` if only those are near).
* Never across a snapping barrier line (canal, river, ditch, wall, fence, city wall) — e.g. Ichan Qal'a's wall in
  Khiva: a point inside is not snapped to the road outside.
* Junction ties: every usable segment within +3 m of the best one is a candidate start/end; the search picks the best
  legal one. A moving courier's GPS course (`originHeading`) removes start directions more than 75° off.
* Walking last leg (`walkLastM`, 400 m in the courier app): if the vehicle cannot reach the destination (pedestrian
  zone, walled yard), the route ends at the nearest reachable road and an explicit walking leg is added — only if a
  legal foot path of at most twice the allowance exists; otherwise `RESTRICTED_ACCESS`. Confidence is then `low`.
* Entrances: OSM `entrance=*` exists for only 0.93 % of buildings in Khorezm, so V1 routes to the pinned point;
  entrance-aware routing is prepared (entrance nodes are kept in the build) and listed for Phase 07.
* Nothing is ever completed from location: arriving is displayed, the courier presses the step button.
