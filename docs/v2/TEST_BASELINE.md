# Test baseline — Phase 01 (2026-12-13, commit `425a186`)

All data-changing tests ran against **isolated local Workers with fresh D1 databases**; production was only read.
Logs: `artifacts/reports/phase01/` (git-ignored). Commands: [CODE_ROADMAP.md "Tests"](../CODE_ROADMAP.md#tests).

| Suite | Command | Result |
|---|---|---|
| Typecheck (api, admin, customer) | `npm run typecheck` | PASS |
| Unit (16 files) | `npx vitest run` | **101/101 PASS** |
| API 1.2.4 (realtime, badge, push mock, payments) | `node scripts/v1/v124-verify.mjs` | 31/31 PASS |
| Storefront / providers | `node scripts/v1/storefront-verify.mjs` | 154/154 PASS |
| Real-device fixes API | `node scripts/v1/real-device-fixes-verify.mjs` | 85/85 PASS |
| About us | `node scripts/v1/about-verify.mjs` | 26/26 PASS |
| Analytics + account deletion + legal | `node scripts/v1/analytics-verify.mjs` | 82/82 PASS |
| Web Push (mock push service) | `node scripts/v1/webpush-verify.mjs` | 22/22 PASS |
| Integration (CI suite, local `wrangler dev`) | `node scripts/integration.mjs` | 38/38 PASS |
| Production read-only | `node scripts/deploy/verify-production.mjs` | 16/16 PASS (owner-login checks SKIPPED: no QA credentials) |
| Backup restore rehearsal | `node scripts/migrate/rehearse-import.mjs` | 6/6 PASS |
| Build admin / customer / PWA | `npm run build:admin`, `build:customer`, `node scripts/build-pwa.mjs` | PASS |
| Android APK build | CI `npm run build:apks` on `425a186` | PASS (GitHub Actions, not re-run locally) |

**Totals (checks executed this phase):** 561 run · 561 passed · 0 failed · 1 skipped group (owner-login checks in
verify-production).

## Not run / blocked

| Test | Status | Why |
|---|---|---|
| Browser UI suites (`scripts/ui-qa/*`) and the 176-screen audit | NOT RUN this phase | UI unchanged since the 2026-12-10 run; re-run in Phase 03/04 |
| Android emulator regression (`scripts/android-qa/qa.sh`) | NOT RUN | no native change; heavy runtime |
| Real Android device (Samsung A17), FCM receipt | BLOCKED | needs the owner's phone |
| iPhone PWAs on a real iPhone | BLOCKED | needs the owner's iPhone |
| iOS IPA / TestFlight | BLOCKED | no Apple Developer team |
| Windows / macOS runtime | NOT RUN | owner machines |
| Load test (staging) | NOT RUN | shares the production account's daily quota (CF-001) |
| Payme / Click against provider sandbox | BLOCKED | merchant credentials not configured |
| SMS / email OTP with real providers | BLOCKED | providers not configured |

No test was modified to make it pass. Side effect: the API suites refresh timestamps in
`docs/v1/evidence/**/*verify.txt` (committed as fresh evidence).

## Phase 02 regression (2026-12-13, before the Phase 02 push)

All local suites ran on isolated local Workers with fresh D1s; logs in `artifacts/reports/phase02/final/`.

| Suite | Result |
|---|---|
| Typecheck (api, admin, customer) | PASS |
| Unit (19 files, incl. abuse, features, totp, staging isolation) | **118/118 PASS** |
| v124 31 · storefront 154 · real-device-fixes 85 · about 26 · analytics 82 · webpush 22 | 400/400 PASS (unchanged after the `index.ts` split) |
| Order abuse protection, production rules (`order-abuse-verify.mjs`) | 15/15 PASS |
| Phase 02: feature flags, literal search, moved-route contracts (`phase02-verify.mjs`) | 19/19 PASS |
| Integration (CI suite) | 38/38 PASS |
| Route registration order, old vs new `index.ts` (136 routes, temporary vitest check) | PASS |
| Builds: admin, customer, PWA; desktop `electron-builder --mac dir` with 26.18.1 | PASS |
| Production gate dry-run (`wrangler deploy --dry-run`, root config) | PASS (bindings unchanged + 2 rate limiters) |
| Staging deploy + smoke (`scripts/deploy/staging.mjs`, commit `4d622cd`) | PASS 5/5 |
| Staging rate-limit binding (out-of-stock attempts, no orders created) | NOT CONFIRMED — 53 attempts passed the binding layer (CF-008) |
| `npm audit --omit=dev` | 0 vulnerabilities |

**Totals:** 590 checks run · 590 passed · 0 failed. NOT RUN: browser UI suites and the 176-screen audit (no UI
change), Android emulator (no native change), load test (quota). BLOCKED: real devices, Payme/Click, SMS.

## Phase 15 (2026-12-17, candidate `v2-rc1`, commit `20c4832`; logs `artifacts/reports/phase15/`)

307 unit · gate 18 · `phase15-verify` 31 ×3 · `phase15-restore` 10 · `phase15-compat` 12 · emulator 30 + 42 · macOS 10 · phases 02–14: API 1240 in
28 runs, integration 38, UI 883 in 22 suites. No failure. Run long suites in a clone outside `~/Documents`: iCloud takes `node_modules` off the
disk and a copy or a build then waits for downloads.

## Phase 14 (2026-12-17, local commit `ead0528`; logs `artifacts/reports/phase14/`)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 302/302 (microcache 3, live 3, resource model 6, order history 8) |
| `phase14-verify` · `phase14-rollback` (956dca3, 38e61ce) | 39/39 ×3 · 13/13, 13/13 |
| `compare.mjs` · `phase14-delivery` (29 real minutes) | 13/13 · 14/14 |
| 25 other API runs · integration | 1175/1175 · 38/38 |
| `phase14-ui` · 21 other UI suites | 29/29 ×3 · 854/854 |

Do not edit sources while a long local run is on: `wrangler dev` reloads the Worker and drops its sockets. More than ~128 connections at once
can be refused by macOS («fetch failed», ECONNRESET at 400; QA-002 stays open).

## Phase 13 (2026-12-17, local commit `83d05bc`; logs `artifacts/reports/phase13/final/`)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 286/286 (security 5) |
| `phase13-verify` · `phase13-rollback` (a65c990, 38e61ce) | 75/75 ×3 · 15/15, 14/14 |
| 22 other API runs · integration | 1071/1071 · 38/38 |
| `phase13-ui` · 20 other UI suites | 42/42 ×3 · 812/812 |

Eskiz, FCM, Payme and Click were a local mock: not a sandbox result. Width checks must compare with the size that was asked for: a phone
browser widens the page when something sticks out (older suites still use `innerWidth`, QA-004).

## Phase 12 (2026-12-16, local commits `90b1e25`, `ce8a05b`; logs `artifacts/reports/phase12/{final,final-ui}/`)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 281/281 (search 7) |
| `phase12-verify` · `phase12-rollback` (8fb29b7, 38e61ce) | 63/63 ×3 · 11/11, 10/10 |
| 19 other API runs · integration | 987/987 · 38/38 |
| `phase12-ui` | 47/47, 15 full runs in a row; one earlier failure unexplained (QA-003) |
| 19 other UI suites | 765/765 on `ce8a05b` |

The browser suite emulates page focus: another window in front closes the search suggestions. Keep one log per run.

## Phase 11 (2026-12-16, local commits `9fce1de`, `e5bc1e9`, isolated Workers; logs `artifacts/reports/phase11/final/`)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 274/274 (money report 5) |
| `phase11-verify` | 44/44 ×3 |
| `phase10-verify` · `phase10-rollback` · `phase09-*` · `phase08-*` · `phase07-verify` · 11 other API suites · integration | 75/75 · 12/12 · 93/93 + 11/11 · 92/92 + 10/10 · 71/71 · 579/579 · 38/38 |
| `phase11-ui` (320–1440, light/dark, contrast, taps) | 29/29, again after the fix |
| `phase10-ui` (two customers proven by their tokens) | 51/51, six full runs |
| 17 other UI suites | 685/685 — `phase09-ui` 17/18 first: scroll position after a tab change, fixed in the app (`e5bc1e9`), then 54/54 twice |

After `e5bc1e9` phase09, phase10, phase11, phase041, phase04 and admin-pwa were run again; the customer suites were not (admin code only).
Keep the Mac awake during the suites (`caffeinate -is`, no setting changed) and do not close the test windows.

## Phase 10 (2026-12-16, local commit `df77af1`, isolated Workers; logs `artifacts/reports/phase10/final/`)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 269/269 (inventory 7, xlsx 6) |
| `phase10-verify` · `phase10-rollback` (`93d145e`, live `38e61ce`) | 75/75 ×3 · 12/12 ×2 |
| `phase09-verify` · `phase09-rollback` · `phase08-verify` · `phase08-rollback` · `phase07-verify` · 11 other API suites · integration | 93/93 ×3 · 11/11 · 92/92 · 10/10 · 71/71 · 579/579 · 38/38 |
| `phase10-ui` (admin 320–1440, customer 320–1280, uz/ru, light/dark) | 47/48, then 50/50 twice after the test was corrected |
| 17 earlier UI suites | 684/684 on the first run |

`phase10-ui` first run: the script pressed «Buyurtma berish» while the price was still loading (button disabled by design), so the second
customer never ordered. It now checks both checkouts and holds both requests until they reach the server together. Set-up that earlier runs
missed is fixed in the runner: `CHROME_PATH` and an own Worker on 8788 for `expansion`, `QA_DENY_GEO=1` for `real-device-fixes`.
NOT TESTED: staging, Android, phones, scanners, Excel, Electron.

## Phase 09 (2026-12-16, local commit `eb7c91e`, isolated Workers; logs `artifacts/reports/phase09/final/`)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 256/256 (segments 6, CRM guards 5) |
| `phase09-verify` · `phase09-rollback` (`99c6961`, live `38e61ce`) | 93/93 · 11/11 + 11/11 |
| `phase08-verify` · `phase08-rollback` · `phase07-verify` · 11 other API suites · integration | 92/92 · 10/10 · 71/71 · 579/579 · 38/38 |
| `phase09-ui` (customer 320–1280, admin 320–1440, uz/ru, light/dark) | 53/53 |
| 16 earlier UI suites | 631/631, three after a rerun |

First-run failures: `expansion`, `real-device-fixes` = set-up (CHROME_PATH + own Worker on 8788; `QA_DENY_GEO`); `phase06` = QA-001, cause found and the
script fixed (checked with a «3g» and a «4g» estimate, twice each, also `phase05`). `phase09-verify` stopped once with a dropped connection (QA-002, open).
Changed older scripts: `phase08-verify`/`-rollback` accept schema 0012 or newer. NOT TESTED: staging, Android, phones, real FCM/SMS.

## Phase 08 (2026-12-16, local commit `33aa276`, isolated Workers; logs `artifacts/reports/phase08/final/`)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 245/245 (pricing 18, activation guards 5) |
| `phase08-verify` (three fresh Workers) · `phase08-rollback` | 92/92 ×3 · 10/10 |
| `phase07-verify` · 11 other API suites · integration | 71/71 · 579/579 · 38/38 |
| `phase08-ui` (customer 320/360/390/412/768/1280, admin 360/412/768/1280, uz/ru, light/dark) | 48/48 |
| 15 earlier UI suites | 583/583 — 11 on the first run, 4 after a rerun without code or test changes |

First-run failures: `expansion` (no CHROME_PATH / own Worker) and `real-device-fixes` (location not set to «denied») were set-up
errors; `v1-storefront` 77/78 missed the external OpenFreeMap map once; `phase05` 24/28 because the offline download did not start
once, then 42/42 three times — cause unknown (QA-001). 

Staging (`1e8e806`, real D1, production rules): `phase08-staging` 33/33 after one run stopped by a duplicate code name in the
script; `phase07-staging` 23/23. Production read-only 16/16. Android EMULATOR (`14f4600`, Customer 15 + Admin 14 debug APKs, Android 16, local Worker only): `phase08-emulator` 42/42.
Rollback with the live production commit `38e61ce`: 10/10. NOT TESTED: phones, interface and Payme/Click on staging.

## Phase 07 acceptance (2026-12-15, local commits, isolated Workers and staging)

| Suite | `64c2944` | `50ab3d6` (final) |
|---|---|---|
| Typecheck · unit | PASS · 218/218 | PASS · 222/222 |
| `phase07-verify` (three fresh Workers) | 71/71 ×3 | 71/71 ×3 |
| Other API suites (phase06 62, phase05 41, phase041 42, phase02 19, v124 31, storefront 154, real-device-fixes 85, order-abuse 15, about 26, analytics 82, webpush 22) | 579/579 | 579/579 |
| Integration | 38/38 | 38/38 |
| Staging `phase07-staging` | — | 23/23 |
| `phase07-ui` | 26/26 (2 checks could not fail; replaced later) | 31/31 (`97c1af2`) |
| UI: phase06 31, phase05 42, phase041 78, phase04 51 (1 line skipped), customer-v2 39, customer-pwa 11, admin-pwa 15, v124 22, real-device-fixes 100, pickup 4, analytics 14, v1-storefront 78, about 13, expansion 54 | all PASS | all PASS, 552/552 (`97c1af2`; phase04 without the skip) |

UI suites ran on 2026-12-16 in visible Chrome windows; `97c1af2` has the same app code as `50ab3d6`. Details and the two
repeated suites: [LIVE_DELIVERY_QA_REPORT.md](LIVE_DELIVERY_QA_REPORT.md) §6.

## Phase 06 regression (2026-12-14, fresh bundles, logs `artifacts/reports/phase06/regression/`)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 198/198 (navigation 56, overlay, flags) |
| API suites (11): phase06 62, phase05 41, phase041 42, phase02 19, v124 31, storefront 154, real-device-fixes 85, order-abuse 15, about 26, analytics 82, webpush 22 · integration | 579/579 · 38/38 |
| phase06-ui (EMULATION, simulated GPS) · phase05-ui · phase041-ui · phase04-ui | 31/31 · 42/42 · 78/78 · 51/51 |
| customer-v2 39, customer-pwa 11, admin-pwa 15, pickup 4, analytics 14, real-device-fixes 100, v124 22, about 13, v1-storefront 78, expansion 54 | all PASS |
| Regional routes (real graph, 116) · GraphHopper reference | 0 legality violations · 83/86 within ±25 % (explained) |

Counting note: earlier baselines counted the final «PASS N · FAIL 0» summary line as a check for some UI suites
(customer-v2 40, customer-pwa 12, admin-pwa 16, pickup 5, analytics 15, about 14); the scripts are unchanged, the real
check counts are the ones above. phase05-ui: one check hard-coded the old package size (15 MB); it now derives the
exact size from the manifest (the de-duplicated index made the package 14 MB). NOT RUN: 176-screen audit, Android
emulator, load test.

## Phase 05 regression (2026-12-14, fresh bundles)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 141/141 |
| API suites (10, incl. phase05 41) · integration | 517/517 · 38/38 |
| phase05-ui · phase041-ui · phase04-ui | 42/42 · 78/78 · 51/51 |
| customer-v2 40, customer-pwa 12, admin-pwa 16, pickup 5, analytics 15, real-device-fixes 100, v124 22, about 14, v1-storefront 78, regress 43, expansion 54 | all PASS |

## Phase 04.1 regression (2026-12-14, local commit on `cae2ec8`)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 134/134 |
| API suites (about 26, analytics 82, order-abuse 15, phase02 19, phase041 42, real-device-fixes 85, storefront 154, v124 31, webpush 22) | 476/476 |
| Integration | 38/38 |
| phase041-ui · phase04-ui | 78/78 · 51/51 |
| customer-v2 40, customer-pwa 12, admin-pwa 16, pickup 5, analytics 15, v124 22, about 14, regress 43, expansion 54 | all PASS |
| real-device-fixes-ui · v1-storefront-ui | 100/100 · 78/78 (inherited failures resolved — causes in PHASE_04_1_REPORT §5) |

## Phase 04 regression (2026-12-14, local working tree on `b9bec0e`)

| Suite | Result |
|---|---|
| Typecheck · unit | PASS · 129/129 |
| `phase04-ui` (incl. 2-min stale-signal wait) | 51/51 |
| customer-v2 40, customer-pwa 11, admin-pwa 16, pickup 5, analytics 14, v124 22, about 14, regress 43 | all PASS |
| real-device-fixes-ui 99/100 · v1-storefront-ui 72/75 | same pre-existing FAILs as Phase 03 |
| expansion-ui (Android bundles) | 54/54 |
| API suites, integration, android-qa | not run (API unchanged; label-only test edits) |

## Phase 03 regression (2026-12-13, commit `8712894`)

Logs: `artifacts/reports/phase03/final/`; evidence: [evidence/phase03/](evidence/phase03/).

| Suite | Result |
|---|---|
| Typecheck · unit (21 files, incl. i18n + prefs) | PASS · 128/128 |
| API suites (v124, storefront, real-device-fixes, about, analytics, webpush, order-abuse, phase02) | 434/434 |
| Integration | 38/38 |
| `customer-v2-ui` (functional + 152-screen matrix 320–820 px, light/dark, uz/ru) | 39/39 |
| customer-pwa 11, admin-pwa 15, pickup 4, analytics 14, v124 22, about 13, regress 43 | all PASS |
| real-device-fixes-ui | 99/100 — the 1 FAIL is identical on `7365eac` (expects a text removed before Phase 03) |
| v1-storefront-ui | 72/75 — the 3 FAIL are identical on `7365eac` (pre-existing) |
| Emulator: customer update 14 → 15 | 8/8 EMULATOR |
| Emulator: release APK check | 11/11 EMULATOR |
| Production read-only / staging smoke | 16/16 · 5/5 |

**Totals:** 976 run · 972 passed · 4 failed (pre-existing, reproduced on the previous commit). NOT TESTED: real
devices, Google Play internal track, FCM receipt.
