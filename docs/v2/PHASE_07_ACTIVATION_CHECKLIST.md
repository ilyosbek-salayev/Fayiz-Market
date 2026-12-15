# Phase 07 activation checklist (owner decision — production unchanged until every line is done)

Implementation readiness ≠ release readiness. Production activation requires a separate, explicit owner authorization
after reviewing the evidence below.

| # | Prerequisite | Status |
|---|---|---|
| 0 | Headless UI suites pass on the final commit (LIVE-006) | BLOCKED (macOS background permission for Chrome) |
| 1 | Owner reviews the local commit(s) and authorizes a push of `main` | pending |
| 2 | Phase 06 graph published to production R2 (`publish.mjs --production`), separately authorized | not done |
| 3 | Map/navigation flags activated in order: `map_engine` → `navigation` → `navigation_eta` → `route_sync` (each needs `ready: true` in code + owner switch) | not done |
| 4 | Privacy & retention policy approved; lawyer confirms the personal-data basis; courier and customer notices published ([DELIVERY_PRIVACY_RETENTION.md](DELIVERY_PRIVACY_RETENTION.md)) | open |
| 5 | Android admin APK with the live service built (SDK licence acceptance by the owner), same signing key, versionCode + 1, installed on test courier phones | BLOCKED (SDK) |
| 6 | Two-device test on staging: courier phone + customer phone, screen off, network loss, notification tap, handover cleanup | NOT TESTED |
| 7 | 20–30 field routes ([NAVIGATION_FIELD_TEST_PLAN.md](NAVIGATION_FIELD_TEST_PLAN.md)) incl. multi-stop and reassignment | NOT TESTED |
| 8 | Staging latency p50/p95 over a real mobile network, close codes 4408/4409/4410 observed on a client | partly (staging) |
| 9 | Quota check on the shared account (Workers/DO daily usage) with expected deliveries/day | pending |
| 10 | CF-BUILD-002: Preview builds switched off or fixed (GitHub check green) | owner |
| 11 | Flags for Phase 07 switched one by one with monitoring: `courier_management` → `live_delivery` → `delivery_notifications` → `multi_stop_delivery` → `background_location` → `offline_overlay_cache` → `eta_calibration` (only with field data) | not done |
| 12 | Rollback: switch the flag off (apps fall back at once to Phase 04 behaviour); code rollback via `scripts/deploy/rollback.mjs` | documented |
