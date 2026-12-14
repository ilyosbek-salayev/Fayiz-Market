# GPS intelligence and map matching (V2.0 Phase 06)

Runs on the courier device only (`packages/shared/src/nav/gps.ts`, `matching.ts`, inside the navigation Web Worker).
Raw fixes are not uploaded by navigation; the existing location sharing (`/courier/deliveries/:id/location`, one row per
delivery, overwritten, deleted when the delivery ends) is unchanged.

## GPS filter (`GpsFilter`, `GPS_LIMITS`)

| Rule | Value |
|---|---|
| Invalid coordinates (outside ±90/±180, 0,0) | rejected |
| Accuracy worse than 500 m | rejected; worse than 60 m → quality `poor` |
| Timestamp > 30 s in the future / older than the last fix | rejected (`out-of-order`) |
| Jump faster than the profile's limit (car 35, moto 25, bike 12, foot 4 m/s, accuracy-aware) | rejected as `implausible jump`; 3 consistent fixes at the new place are accepted as a relocation |
| Speed | device speed when plausible, otherwise derived from fixes; median of the last 5 |
| Stationary | median < 0.8 m/s for ≥ 15 s within max(12 m, accuracy) |
| Stale | no accepted fix for 90 s → `gps_stale` (never shown as live) |

## Map matching (`MapMatcher`, flag `navigation_matching`)

Candidates: usable segments within clamp(2 × accuracy, 15, 70) m. Score = Gaussian distance term + heading agreement
(only when moving > 2 m/s) + connectivity to the previous match + penalty for reversing + bonus for the active route.
Confidence from the score margin and closeness; below 0.35 the fix stays **unmatched** and the raw position is used.
With the flag off the raw (filtered) position is used everywhere.

## Deviation and recalculation (`NAV_RULES`)

Off-route = matched/raw position farther than max(35 m, 1.5 × accuracy) from the route and not matched onto it, with
good GPS quality. Recalculation needs ≥ 3 off-route fixes over ≥ 8 s and ≥ 20 s since the previous recalculation
(prevents storms from multipath near tall buildings). The new route starts in the courier's travel direction
(`originHeading` from the GPS course while moving). A single noisy fix never triggers a reroute (unit test + browser
simulation).

## Tests

* Unit: invalid/future/out-of-order rejection, jump + relocation, device vs derived speed, median burst filter,
  stationary drift, staleness, parallel-road disambiguation by heading, ambiguous fix confidence, no match far from
  roads, deviation rule (single fix ignored, sustained deviation → exactly one recalculation).
* Browser (simulated GPS, `scripts/ui-qa/phase06-ui.mjs`): realistic-pace progress lowers the remaining distance;
  teleporting fixes are rejected; sustained deviation produces route version 2.
* Field: NOT TESTED — see [NAVIGATION_FIELD_TEST_PLAN.md](NAVIGATION_FIELD_TEST_PLAN.md).
