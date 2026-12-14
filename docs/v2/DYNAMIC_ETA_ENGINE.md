# Dynamic ETA engine (V2.0 Phase 06)

`packages/shared/src/nav/eta.ts` (`EtaTracker`, `ETA_RULES`, `etaText`, `formatClock`). Flag `navigation_eta`.

## Inputs

* Remaining **legal** route: expected time of the remaining edges (route edge times + maneuver and intersection
  delays, spread over the route) — computed by the navigation session from the progress along the route.
* Expected speeds are operational assumptions per class/profile, capped at 90 % of a posted limit. The maximum limit
  is never used as a target ([ROUTING_RESTRICTIONS.md](ROUTING_RESTRICTIONS.md)).
* Observed pace: only from accepted, moving fixes with good accuracy.

## Rules

| Rule | Value |
|---|---|
| Pace factor (observed / expected) | bounded 0.75 – 1.10 (driving faster than expected shortens the ETA by at most 10 %) |
| Smoothing | EWMA 0.25 — one burst moves the pace only a quarter of the way |
| Stationary courier | pace not updated; the arrival time moves later with the clock |
| Interval | spread = 10 % + 15 % × share of unknown speeds + 10 % poor GPS + 20 % stale + 5 % long trip (> 8 km) + 5 % no validated history; low = remaining × (1 − 0.6 × spread) − 30 s, high = remaining × (1 + spread) + 60 s |
| Confidence | low if stale or spread > 0.38; medium > 0.25; else high |
| Hysteresis | the shown arrival changes only when the difference is ≥ 60 s or a consistent trend of 3 updates |
| Stale | no fix for 90 s → "ETA yangilanmayapti (oxirgi: …)" / "Время прибытия не обновляется" |
| Clock | Asia/Tashkent (`Intl.DateTimeFormat`, 24 h) |
| Traffic | none is claimed: every ETA text says it is computed without traffic data |
| History | `historicalFactor` input exists (0.8–1.5) but is not fed in V1 — no fabricated history |

With `navigation_eta` off the observed pace is ignored (route estimate + interval only).

## Texts

Courier: "Taxminan 8–12 daqiqada" (or "Taxminan 9 daqiqa" when confident), "Taxminiy kelish vaqti: 14:35".
Customer (route sync): "Taxminan 8–12 daqiqada · kelish ≈ 14:35" + "Kuryer marshrutidan hisoblangan taxmin, tirbandlik
maʼlumotisiz. Yangilandi: …". Russian equivalents in `eta.ts` and `i18n-ru.ts`.

## Calibration status

The speed table is an assumption until field data exists. The field plan
([NAVIGATION_FIELD_TEST_PLAN.md](NAVIGATION_FIELD_TEST_PLAN.md)) measures actual vs predicted arrival per class;
the target is that ≥ 80 % of arrivals fall inside the shown interval. Accuracy is **NOT TESTED** in the field.
