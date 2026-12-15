# Live ETA and calibration (V2.0 Phase 07)

## Live ETA

The courier device computes ETA with the Phase 06 engine ([DYNAMIC_ETA_ENGINE.md](DYNAMIC_ETA_ENGINE.md)) — remaining
legal route, class speeds (posted limits only cap; 0.7 % of roads have one), turn/intersection delays, bounded
observed pace (0.75–1.10, no reward for speeding), stationary periods, deviation → recalculation, approved closures.
It is published with each meaningful fix (`etaAt`, `etaLowS`, `etaHighS`, `confidence`). The customer sees an
interval, remaining distance and the arrival clock (Asia/Tashkent) labelled «tirbandlik maʼlumotisiz»; when the
signal is stale or offline the minutes are **not** counted down («ETA yangilanmayapti»). The Android background
service does not recompute ETA, so its fixes clear the minutes and keep only the last arrival clock.

## Calibration foundation (flag `eta_calibration`) — FIELD CALIBRATION NOT TESTED

* `packages/shared/src/nav/calibration.ts`: trip summaries `{profile, roadClass, period (Asia/Tashkent bucket),
  expectedS, actualS, stationaryS, distanceM, graphVersion}` — no coordinates, order or courier id.
* Filters: trips < 2 min or > 3 h, < 500 m, ratio outside 1/3–3, another graph version; waiting at the door is
  excluded up to half of the trip.
* Aggregation: per bucket `n, Σratio, Σratio²` in R2 `nav/calibration.json` (`POST /courier/nav/trip-summary`,
  30/h per courier). A new graph version starts a new table.
* Factor (`GET /courier/nav/calibration`): only with ≥ 30 samples and coefficient of variation ≤ 0.5; bounded
  0.8–1.5; otherwise 1 (no change). Fed into the existing `historicalFactor` of `EtaTracker`.
* V1 sends road class `mixed` (per-class split needs the worker to report the dominant class — Phase 08).
* Tests: synthetic deterministic data only (`calibration.test.ts`). No real-world accuracy is claimed; production
  calibration stays inactive until field data exists ([NAVIGATION_FIELD_TEST_PLAN.md](NAVIGATION_FIELD_TEST_PLAN.md)).
