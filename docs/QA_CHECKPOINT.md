# QA checkpoint

Short, newest first. Each entry: what was verified, how, result, what was NOT verified. Detailed logs stay in the
git-ignored `.local-qa/`.

## 2026-12-18 — Staff recovery (local only)

Local 9c6d6b4 + edits. Typecheck, 314 unit checks, staff recovery race, APK signature/update and isolated biometric component checks passed. Expansion 129/130 (phone normalization). Admin upload signing and Play verification blocked. See artifacts/reports/owner-9c6d6b4/HISOBOT.md.

## 2026-12-18 — Web checkout location (local 7203e71 + edits)

- Typecheck, PWA, 314 unit, 12 HTTPS location, 109 UI, 39 Customer v2, 11 PWA and 13 account checks passed.
- Android 14 emulator Chrome showed the site prompt on tap and reused the grant. Synthetic positions only.
- Mac Safari localhost and iOS simulator Safari HTTPS used mock permissions and GPS. Windows, physical phones,
  production and live map tiles unverified. See local `artifacts/reports/web-geo-vYORpw/HISOBOT.md`.

## 2026-12-18 — Pre-handoff repairs, local only (c540a3e plus preserved edits)

- QA-01 account switch, delayed reply, cache isolation, staff and courier sessions PASS on local Chrome and D1.
- Typecheck, 314 unit tests, 39 JVM checks, 413 API checks and 2 APK builds PASS. External map render failed offline.
- Release blocked on Customer Firebase configuration, cancellation policy and Developer ID / notarization.
  See local `artifacts/reports/qa-repair-20261218-L9A4eO/HISOBOT.md`. No live or physical device tests.

## 2026-12-17 — Android foreground location consent (isolated c540a3e snapshot; uncommitted)

- Scope: shared native `MainActivity` + `LocationConsent`, both Android dependencies, JVM regression only.
  No web/push/backend, manifest/permissions, version/signing, release or acceptance-marker changes.
- PASS: `JAVA_HOME=<installed JDK> bash scripts/codex-audit/location-consent-test.sh` — 30/30 coordinator
  regressions with fake Android boundaries + 9/9 existing origin checks. Covers enabled/off/permission denied,
  accept/decline, coarse permission, fallback, canceled/stale/overlapping requests and background/lifecycle cleanup.
- PASS (source inspection only): home «Aniqlash» → `AddressSheet` / checkout GPS → `currentPosition()` →
  `navigator.geolocation.getCurrentPosition()` → shared WebChromeClient; Admin store-location uses the same helper.
  Both Gradle modules include `../shared/java` and pin `play-services-location:21.3.0` from Google Maven.
- PASS: `./gradlew --offline --no-daemon :customer:assembleDebug :admin:assembleDebug -PfayzApiUrl=http://127.0.0.1:8791`
  in an isolated checkout after the final code change. These are debug builds, not distribution installers.
- NOT TESTED: actual «Aniqlash»/checkout UI → native Play consent → returned position,
  emulator/system fallback UI, physical devices, production. No device installation or deploy.
- Next: test the GPS action with location off + accept (one tap), decline, app permission denial, and fallback,
  manual pin, repeated request after toggling location off again, navigation/destruction while waiting.

## 2026-12-17 — Final packages `v2-rc3` (local `fd63733`; not pushed)

| Check | Result | How |
|---|---|---|
| Sign-in without a network: old / rc2 / new | 9 FAIL / 2 FAIL / 23 of 23 | scripts/ui-qa/phase15-session.mjs |
| Web regression, 22 suites | 883/883 | clean clone |
| API · integration · unit · gate | 1240 · 38 · 309 · 18 | clean clone |
| The release APKs on the EMULATOR · same commit as a dmg on this Mac | 30/30 · 10/10 | phase15-emulator.mjs, phase15-desktop.mjs |
| REAL Samsung A17, offline sign-in | 19/19, 2 fingerprint steps NOT TESTED | phase15-a17.mjs `--offline` |

## 2026-12-17 — Samsung A17 and push preparation, candidate `v2-rc2` (local `1a382bf`; not pushed)

| Check | Result | How |
|---|---|---|
| REAL Samsung A17: update 12 → 16/15, offline, code + points, accept, cancel | 41/41 | scripts/android-qa/phase15-a17.mjs |
| REAL Samsung A17: installed version 12 on the new server | 9/9 | the same with `--installed-version` |
| Sign-in kept without a network | 7/7 (old code 5 FAIL) | scripts/ui-qa/phase15-session.mjs |
| Live code after each of 0012–0017 | 8/8 | scripts/v1/phase15-steps.mjs |
| Unit · gate · connected order · restore · rollback 38e61ce | 309 · 18 · 31 · 10 · 13 | — |
| NOT repeated on this commit | — | the 22 browser suites (last on `20c4832`) |

## 2026-12-17 — V2.0 Phase 15 release candidate `v2-rc1` (local `20c4832`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit · gate | PASS · 307/307 · 18/18 | vitest, scripts/deploy/gate-check.mjs |
| One connected order, refunds, last piece, flags off | 31/31 ×3 | scripts/v1/phase15-verify.mjs |
| Backup → restore; 0012–0017 on the private snapshot | 10/10 | scripts/v1/phase15-restore.mjs |
| New apps on the old server and the other way round | 12/12 | scripts/ui-qa/phase15-compat.mjs |
| Android 16 EMULATOR · macOS package | 30/30 + 42/42 · 10/10 | scripts/android-qa/phase15-emulator.mjs, phase08-emulator.mjs, scripts/ui-qa/phase15-desktop.mjs |
| Phases 02–14: API · integration · UI | 1240/1240 · 38/38 · 883/883 | clean clone outside iCloud |
| NOT verified | — | real phones, Windows, push, locked-screen GPS, field routes, staging, real SMS and payments |

## 2026-12-17 — V2.0 Phase 14 Cloudflare resources, speed, cost (local `ead0528`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 302/302 | vitest |
| Row limits, caches, private answers, signals, used-up D1 | 39/39 ×3 | scripts/v1/phase14-verify.mjs |
| Old and new code give the same answers | 13/13 | scripts/ops/measure/compare.mjs |
| One delivery, 29 real minutes | 14/14 | scripts/v1/phase14-delivery.mjs |
| Migration 0017, back and forward, without its indexes | 13/13 ×2 | scripts/v1/phase14-rollback.mjs |
| Customer, dashboard, courier screens | 29/29 ×3 | scripts/ui-qa/phase14-ui.mjs |
| Other API + integration · other UI | 1175/1175 + 38/38 · 854/854 | scripts/v1/*, scripts/ui-qa/* |
| NOT verified | — | billed D1 rows, Worker CPU, DO duration, staging, phones |

## 2026-12-17 — V2.0 Phase 13 sign-in codes, staff security, Payme, Click (local `83d05bc`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 286/286 | vitest |
| Codes, 2FA, sessions, provider callbacks, races, sandbox money, log without secrets | 75/75 ×3 (local mock) | scripts/v1/phase13-verify.mjs |
| Migration 0016 and the previous Worker on it | 15/15 · 14/14 | scripts/v1/phase13-rollback.mjs |
| Owner and customer screens, QR read back | 42/42 ×3 | scripts/ui-qa/phase13-ui.mjs |
| Other API + integration · other UI | 1071/1071 + 38/38 · 812/812 | scripts/v1/*, scripts/ui-qa/* |
| NOT verified | — | real SMS, provider sandbox, real payment, staging, phones, CPU |

## 2026-12-16 — V2.0 Phase 12 search, messages, notices (local; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 281/281 | vitest |
| Spelling, typos, hidden goods, rights, repeats, read state, consent, 08–12 chain | 63/63 ×3; fails when a rule is broken | scripts/v1/phase12-verify.mjs |
| Migration 0015 and the previous Worker on it | 11/11 · 10/10 | scripts/v1/phase12-rollback.mjs |
| Customer, operator, courier screens | 47/47 ×15 | scripts/ui-qa/phase12-ui.mjs |
| Other API + integration · other UI | 987/987 + 38/38 · 765/765 | scripts/v1/*, scripts/ui-qa/* |
| NOT verified | — | staging, phones, real push, D1 rows read |

## 2026-12-16 — V2.0 Phase 11 money report (local `e5bc1e9`; not pushed)

| Check | Result | How |
|---|---|---|
| Phase 10 last unit, two real requests | 51/51, six full runs | scripts/ui-qa/phase10-ui.mjs |
| Typecheck · unit | PASS · 274/274 | vitest |
| Money events, days, refunds, rights, export, 08–11 chain | 44/44 ×3; fails when a rule is broken | scripts/v1/phase11-verify.mjs |
| Other API suites + integration | 943/943 + 38/38 | scripts/v1/*, integration.mjs |
| `phase11-ui` + 18 earlier UI suites | 29/29 + 736/736 (one after an app fix) | visible Chrome, temporary profiles |
| NOT verified | — | staging, phones, native downloads, Electron, Excel, Click |

## 2026-12-16 — V2.0 Phase 10 inventory (local `df77af1`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 269/269 | vitest |
| TEST A–H, receipts, counts, rights, flag off/on | 75/75 ×3; fails when a protection is removed | scripts/v1/phase10-verify.mjs |
| Migration of a working shop and rollback: `93d145e`, live `38e61ce` | 12/12 each | scripts/v1/phase10-rollback.mjs |
| Other API suites + integration | 856/856 + 38/38 | scripts/v1/*, integration.mjs |
| `phase10-ui` + 17 earlier UI suites | 50/50 (after a test fix) + 684/684 | visible Chrome, temporary profiles |
| NOT verified | — | staging, Android, phones, scanners, Excel, Electron |

## 2026-12-16 — V2.0 Phase 09 CRM (local `eb7c91e`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 256/256 | vitest |
| TEST A–F, segments, promo order, cancel/refund, deletion, flag off/on | 93/93 (one of 14 runs stopped by a dropped connection, QA-002) | scripts/v1/phase09-verify.mjs |
| Rollback: `99c6961` and live `38e61ce` on schema 0013 | 11/11 each | scripts/v1/phase09-rollback.mjs |
| Other API suites + integration | 752/752 + 38/38 | scripts/v1/*, integration.mjs |
| `phase09-ui` + 16 earlier UI suites | 53/53 + 631/631 (three repeated, see TEST_BASELINE) | visible Chrome, temporary profiles |
| NOT verified | — | staging, Android, phones, real FCM/SMS |

## 2026-12-16 — V2.0 Phase 08 Commerce Engine (local `33aa276`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 245/245 | vitest |
| TEST A–G, limits, races, returns, flags off/on | 92/92 ×3 fresh Workers | scripts/v1/phase08-verify.mjs |
| Rollback: previous Worker on schema 0012 | 10/10 | scripts/v1/phase08-rollback.mjs |
| Other API suites (12) + integration | 650/650 + 38/38 | scripts/v1/*, integration.mjs |
| `phase08-ui` + 15 earlier UI suites | 48/48 + 583/583 (four repeated, see TEST_BASELINE) | visible Chrome, temporary profiles |
| Isolated staging `1e8e806`, real D1 | 33/33; `phase07-staging` 23/23 | scripts/v1/phase08-staging.mjs |
| Customer + Admin APK on the Android 16 EMULATOR, local Worker, `14f4600` | 42/42 (first run 40/42: MOB-001, not Phase 08) | scripts/android-qa/phase08-emulator.mjs, docs/v2/PHASE_08_PUSH_PLAN.md |
| NOT verified | — | phones, interface and Payme/Click on staging |

## 2026-12-15 — V2.0 Phase 07 acceptance (local `50ab3d6` + staging `d7be954a`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 222/222 | vitest |
| `phase07-verify` ×3 on fresh isolated Workers | 71/71 ×3 | scripts/v1/phase07-verify.mjs |
| Other API suites (11) + integration | 579/579 + 38/38 | scripts/v1/*, integration.mjs |
| Isolated staging, module checks | 23/23 (entrance intelligence not covered) | scripts/v1/phase07-staging.mjs |
| Tracking map on the final commit | PASS by hand (simulated courier) | desktop browser pane, 375 px |
| All 15 UI suites on `97c1af2` (2026-12-16) | 583/583 (two suites repeated after a set-up error) | visible Chrome windows, temporary profiles, simulated GPS |
| NOT verified | — | phones, real GPS, background location on a device, FCM receipt, field ETA, battery |

## 2026-12-14 (night) — V2.0 Phase 06 Fayz Navigation Engine V1 (flags off in production)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 198/198 | vitest (navigation 56) |
| API suites (11) + integration | 579/579 + 38/38 | scripts/v1/* (phase06 62), integration.mjs |
| Regional routes on the Khorezm graph | 113/116 ROUTE_READY (3 expected statuses), 0 legality violations, p50 2.4 ms / p95 22.9 ms | `scripts/maps/validate-routes.mjs` |
| Independent reference (GraphHopper 11.1, localhost) | 83/86 within ±25 %, differences explained | `--gh` |
| Navigation UI (courier nav, offline route, deviation, reports, customer ETA, admin panel, flags off, own origin only) | PASS 31/31 (EMULATION) | `scripts/ui-qa/phase06-ui.mjs` |
| All other UI suites | all PASS | ui-qa suites |
| Workers Builds preview check | cause found (Previews Base `npx wrangler preview`, needs `previews` block); dashboard not changed | dashboard read-only, build 318b2302 log |
| NOT verified | — | real devices/GPS/field routes, Android APK (SDK), device voices, battery |

## 2026-12-14 (evening) — V2.0 Phase 05 Fayz Map Engine V1 (flags off in production)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 141/141 | vitest (+ PMTiles reader 7) |
| API suites (10) + integration | 517/517 + 38/38 | scripts/v1/* (phase05 41), integration.mjs |
| Phase 05 map UI (own tiles, search, GPS, area, offline download/cut/resume/offline render/corruption, courier, tracking, admin, 320–1280, uz/ru, light/dark, network = own origin only) | PASS 42/42 | `scripts/ui-qa/phase05-ui.mjs` |
| All other UI suites + audit (176 screens) | all PASS; audit unchanged | ui-qa suites |
| Staging (real R2) | manifest, tile 200/204, Range 206/416, traversal 404, sha256; PWA map 1.6 s, 0 external requests | curl + puppeteer through a local proxy |
| NOT verified | — | real Android/iPhone, real GPS, Android APK with the new bundle (SDK missing), Electron offline |

## 2026-12-14 (later) — V2.0 Phase 04.1 admin completion (live: `fb707c2`, deployment b12f40c5, verify 16/16, CI success)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 134/134 | npm run typecheck, vitest (csv tests added) |
| API suites (9) + integration | 476/476 + 38/38 | scripts/v1/*-verify.mjs (phase041 42), integration.mjs |
| Phase 04.1 admin tools UI | PASS 78/78 | `scripts/ui-qa/phase041-ui.mjs` |
| All other UI suites | all PASS (real-device-fixes 100/100, v1-storefront 78/78, phase04 51/51) | ui-qa suites |
| CI on `cae2ec8` | FAIL — Maven Central 429 during Gradle resolution (external) | GitHub job log; `cache: gradle` added |
| NOT verified | — | native builds (no JDK/SDK on this Mac), real devices, desktop CSV save dialog |

## 2026-12-14 — V2.0 Phase 04 UI (local only, not committed, not deployed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit · builds | PASS · 129/129 · PASS | npm run typecheck, vitest, build-pwa |
| Phase 04 UI (admin roles, hints, courier 02–06, tracking live/stale/waiting, customer uz/ru light/dark 360/390) | PASS 51/51 | `scripts/ui-qa/phase04-ui.mjs` |
| Other UI suites | 340/344 — 4 FAIL pre-existing (same as Phase 03) | customer-v2, customer-pwa, admin-pwa, pickup, analytics, v124, about, regress, expansion 54/54, real-device-fixes, v1-storefront |
| Admin full-audit before → after | text < 11 px 48 → 0, cut right 40 → 18, tap < 40 px 9 → 6 | `full-audit.mjs` on `b9bec0e` vs working tree |
| NOT run | — | API suites/integration (API unchanged), android-qa (emulator; label-only change) |
| NOT verified | — | Android notifications open/background/closed, iPhone PWA push, real GPS, real devices |

## 2026-12-13 (evening) — V2.0 Phase 03 Customer Experience 2.0

| Check | Result | How |
|---|---|---|
| Unit + API + integration | PASS 128 + 434 + 38 | vitest, scripts/v1/*, integration.mjs |
| Customer v2 UI (152 screens, uz/ru, light/dark, 320–820 px) | PASS 39/39 | `scripts/ui-qa/customer-v2-ui.mjs` |
| Other UI suites | 332/336 — 4 FAIL pre-existing (same on 7365eac) | ui-qa suites |
| Customer APK 14 → 15 update, release check | PASS 8/8, 11/11 EMULATOR | upgrade15-check, release-apk-check |
| Production | PASS 16/16, CI success | `8712894`, deployment 4f0cc114 |
| NOT verified | — | real Samsung/iPhone, Play internal test, FCM on device |

## 2026-12-13 (later) — V2.0 Phase 02 core architecture

| Check | Result | How |
|---|---|---|
| Unit | PASS 118/118 | `npx vitest run` (abuse, features, totp, staging isolation added) |
| API suites after the `index.ts` split | PASS 400/400 | v124, storefront, real-device-fixes, about, analytics, webpush |
| Order abuse (production rules) | PASS 15/15 | `scripts/v1/order-abuse-verify.mjs` |
| Feature flags / search / contracts | PASS 19/19 | `scripts/v1/phase02-verify.mjs` |
| Integration | PASS 38/38 | `scripts/integration.mjs` |
| Route order (136 routes) | PASS | temporary vitest comparison old vs new index.ts |
| Production gate dry-run | PASS | `wrangler deploy --dry-run` (no upload) |
| Staging deploy + smoke | PASS 5/5 | `scripts/deploy/staging.mjs` |
| Worker CPU (staging) | MEASURED | login 23–38 ms, catalogue 1–12 ms (`scripts/ops/cpu-probe.mjs`) |
| Backup routine | PASS | `scripts/ops/backup.sh`: checksums + rehearsal 6/6 |
| NOT verified | — | UI suites (no UI change), emulator, real devices, load test, Workers rate-limit binding behaviour under real abuse |

## 2026-12-13 — V2.0 Phase 01 audit (no code change, no deploy)

| Check | Result | How |
|---|---|---|
| Typecheck + unit | PASS 101/101 | `npm run typecheck`, `npx vitest run` |
| API suites (isolated local Workers) | PASS 400/400 | v124 31, storefront 154, real-device-fixes 85, about 26, analytics 82, webpush 22 |
| Integration | PASS 38/38 | `scripts/integration.mjs` on local `wrangler dev` |
| Production read-only | PASS 16/16 | `verify-production.mjs` (owner-login group skipped) |
| D1 backup + restore rehearsal | PASS 6/6 | `export-source.sh` → `~/FayzMarket-Private/migration/20261213-090824`, `rehearse-import.mjs` |
| NOT verified | — | UI/emulator suites (UI unchanged), real devices, load test, Payme/SMS — docs/v2/TEST_BASELINE.md |

## 2026-12-10 (later) — versionCode 14 release

| Check | Result | How |
|---|---|---|
| APKs | PASS | code 14, versionName 1.2.4, customer targetSdk 36, same certificate 93f0f845… |
| Play AAB | PASS | re-signed with the existing upload key (77:E9:B4:7C…), jarsigner verified, versionCode 14 |
| Update 13 → 14 (both apps) | PASS 10/10 EMULATOR (debug twins) | `upgrade14-check.mjs`: in place, first install time kept; customer token, cart, orders, profile, theme kept; admin server session valid |
| Pickup in checkout | PASS 4/4 | `pickup-ui.mjs`: shown when on, order created as pickup without courier fee; production `/storefront` offers pickup |
| Admin APK download + notice | PASS | `publish-apk.sh admin`: downloaded SHA-256 = header = 571e4910…e923; notice row code 14 (bookmark 000000fb…ee2c3) |

## 2026-12-10 — upload key, idempotency, UI audit, updates, legal

| Check | Result | How |
|---|---|---|
| Signed Play AAB | PASS | `build-play-aab.sh`: jarsigner verified, cert = upload key, no debug cert |
| Idempotent checkout | PASS | local: same token ×6 parallel → 1 order, stock −1; staging `stock-race.mjs` 150 / 400 vs stock 100 → 100 accepted, 0 errors, 0 duplicates |
| API extension suite | PASS 82/82 | `scripts/v1/analytics-verify.mjs` (+ idempotency, metrics, download route) |
| UI/UX audit | PASS after fixes | 176 screens × (360/390/430/820 customer; 1280/1024/390/360 admin; light+dark): 0 horizontal scroll; screenshots `docs/v1/evidence/v1.2.4/ui-audit/` |
| Regression | PASS | unit 101; API 31 + 154 + 85 + 26 + 22; UI 11 + 15 + 14 + 13 + 22 |
| Android API 36 (final APK) | PASS 12/12 EMULATOR | `target36-check.mjs`, no crash in logcat |
| Production deploy | PASS | `675cb47` → `27e7ae25`, smoke 16/16 |
| Admin APK download | PASS | `publish-apk.sh admin`: downloaded file and `X-Content-SHA256` = b9dc1045…7275; unknown names → 404 |

NOT TESTED: overload retry end-to-end (overload not reproducible on demand), Play In-App Updates (needs Play install),
real iPhone Safari/PWA, Windows runtime, physical phones.

## 2026-12-09 (night) — performance, Android API 36, updates, migration rehearsal

| Check | Result | How |
|---|---|---|
| Load test (staging, 3–7 s think time) | PASS up to 1 000 VUs after fix | `scripts/load/loadtest.mjs`: 50/100/250/500 p95 ≤ 295 ms 0 %; 1 000: 29 % D1 overload → micro cache → p95 167 ms 0 %; 2 500+ NOT TESTED (quota) |
| Stock consistency under concurrency | PASS (every run) | 150 parallel orders vs stock 100 → 100 accepted, stock 0, never negative |
| Android customer API 36 | PASS 12/12 EMULATOR (Android 16) | `scripts/android-qa/target36-check.mjs`: edge-to-edge, IME, Back, notification permission once, analytics platform android |
| API (analytics + deletion + legal + cache + release + maintenance) | PASS 70/70 | `scripts/v1/analytics-verify.mjs` |
| Regression | PASS | unit 100; API 31 + 154 + 85 + 26 + 22; UI 11 + 15 + 14 + 13 + 22 |
| Restore rehearsal from a production snapshot | PASS 6/6 | `export-source.sh` (read-only) + `rehearse-import.mjs`: 37 tables same counts, integrity, FK, hashes |
| APK signing | PASS | code 13, cert SHA-256 93f0f845… = 1.2.3/12 |

NOT TESTED: real phones, signed AAB, Windows runtime, desktop auto-update (blocked by signing).

## 2026-12-09 (evening) — Business Analytics, account deletion, legal pages

| Check | Result | How |
|---|---|---|
| Unit | PASS 100/100 | incl. 7 analytics (privacy filters, whitelist, Tashkent days) |
| Analytics + deletion + legal API (local Worker) | PASS 54/54 | `scripts/v1/analytics-verify.mjs`: access by role, server-only events rejected, retry dedupe, funnel, revenue = received only, sources/UTM, no PII in response, kill switch, order never blocked, account deletion keeps orders |
| Analytics UI (Chrome, local) | PASS 12/12 | `scripts/ui-qa/analytics-ui.mjs`: real customer PWA events (campaign, product, cart, search, end beacon), opt-out stops sending, admin page desktop/phone light/dark, no overflow |
| Regression | PASS | API 31 + 154 + 85 + 26 + 22; UI 11 + 15 + 13 + 22 |
| Migration 0011 production | PASS | backup + bookmark, counts before = after, health ok |

NOT TESTED: analytics from the Android APK / real iPhone (needs the next build / device).

## 2026-12-09 (later) — iPhone Customer PWA

| Check | Result | How |
|---|---|---|
| Customer PWA UI (local, Chrome 390×844) | PASS 11/11 | `scripts/ui-qa/customer-pwa-ui.mjs`: CSP/frame denial, manifest «Fayz Market» id /app/, iOS tags + icon, SW scope, catalog, Biz haqimizda, no overflow, data kept on reopen, offline shell, SW cache = interface only, 0 CSP violations |
| Regression | PASS | typecheck, unit 93, browser+Electron 22, Admin PWA 15, About UI 13 |
| Production deploy | PASS | `16d6bdb` → `28c6e342`; verify incl. `/app/` + `/admin-app/` (CSP, manifests), smoke 16/16 |
| iOS Simulator Safari (production /app/) | PASS (simulator) | real store, categories, tab bar render in WebKit (`ios-sim/customer-pwa-safari.png`); Add to Home Screen needs a real tap |

NOT TESTED: real iPhone (Add to Home Screen, ordering, push) for either PWA.

## 2026-12-09 — native iPhone apps (Customer + Admin), dist cleanup

| Check | Result | How |
|---|---|---|
| Build: simulator, device arm64 (unsigned), Release archive — both apps | PASS (build) | `scripts/build-ios.sh all …`, build 62, bundle ids `uz.fayzmarket.customer` / `uz.fayzmarket.admin`, version 1.2.4 |
| Simulator smoke (iPhone 18 Pro, iOS 27.2, DEBUG, local Worker) | PASS 4/4 SIMULATOR | `scripts/ios-qa/simulator-smoke.mjs`: Admin dashboard with real data, order opened via notification-style deep link (server marked it seen), Customer catalog |
| Code signing / provisioning / IPA | BLOCKED | no Apple account, certificate, profile or device on this Mac |
| Typecheck + unit | PASS 93/93 | after admin web changes |
| dist checksums after the move | PASS 4/4 | identical to the previous manifest |

NOT TESTED: physical iPhone (install, login, uploads, keyboard, notifications), APNs push (blocked), IPA validity.

## 2026-12-08 — iPhone Admin PWA + Web Push

| Check | Result | How |
|---|---|---|
| Typecheck + unit | PASS 93/93 | incl. RFC 8291 encryption decrypted by an independent node:crypto decoder |
| Web Push E2E (local Worker + mock push service) | PASS 22/22 | `scripts/v1/webpush-verify.mjs`: VAPID ES256 verified, payload decrypted, one push per order per device, badge per admin, courier excluded, FCM gets only Android tokens, 410 cleanup, sign-out stops pushes, self-only test push, auth guards, no-store |
| Admin PWA UI (local, Chrome 390×844) | PASS 15/15 | `scripts/ui-qa/admin-pwa-ui.mjs`: headers, manifest, iOS tags, SW scope, login, persisted session, `?order=` deep link, Biz haqimizda, no overflow, offline shell, 0 CSP violations, sign-out clears token, SW cache = interface only |
| Regression | PASS | API 31 + 154 + 85 + 26; browser+Electron 22; About UI 13 |
| Production deploy | PASS | `2dfb153` → `5ab10ebb`; verify: `/admin-app/` 200 + CSP, manifest, sw.js, web-push key 401 no-store; smoke 16/16 |
| iOS Simulator (iPhone 18 Pro, iOS 27.2) | PASS (simulator) | customer app build 61 launched: production store, categories, products via `fayzapp://` proxy, safe areas OK (`ios-sim/customer-home.png`); production Admin PWA opened in iOS Safari → login screen (`ios-sim/admin-pwa-safari.png`). Not done in the simulator: Add to Home Screen, sign-in, push (needs taps / production credentials) |
| Production PWA (read-only, Chrome 390 px) | PASS | loads, SW registered at /admin-app/, login screen, no CSP errors (only /favicon.ico 404 → icon link added) |

NOT TESTED: real iPhone (install, iOS Web Push delivery, badge, background/closed). Apple's push service was replaced by a local mock that follows the same protocol.

## 2026-12-07 (later) — About us, FCM, multiplatform builds

| Check | Result | How |
|---|---|---|
| Typecheck + unit | PASS 90/90 | incl. 7 About URL/validation tests |
| About API (isolated local Worker) | PASS 26/26 | `scripts/v1/about-verify.mjs`: add/edit/enable/disable/reorder/delete, owner-only (manager/courier 403, anonymous 401), bad URLs rejected, revision/ETag change, inactive hidden, audit |
| About UI (headless Chrome, local) | PASS 13/13 | `scripts/ui-qa/about-ui.mjs`: admin editor, clear URL error, customer page light/dark, Telegram/Instagram via openExternal, tel:, no overflow at 384 px, new link after foreground sync, offline notice with cache |
| Regression API | PASS 31 + 154 + 85 | v124, storefront/providers, real-device fixes |
| Regression browser + Electron | PASS 22/22 | `scripts/ui-qa/v124-ui.mjs` |
| Production deploy | PASS | `8a9461f` → `07339871` (Workers Builds), health/schema/ETag + smoke 16/16; About endpoints 401 without session |
| FCM credential | PASS (server) | OAuth 200 + `validate_only` send (no delivery); secret set → deploy `263e04fc`, smoke 16/16 |
| Secret scan | PASS | tracked tree + all 57 commits: no private keys, Google/GitHub/Slack/Stripe/Resend/Telegram tokens |
| Android APKs code 12 | PASS (build) | badging, same certificate as 1.2.3, not debuggable, production API, admin Firebase config without private key |
| Android upgrade 11→12 | PASS 12/12 EMULATOR | `upgrade.mjs` (debug twins): in place, data and first-install time kept |
| macOS DMG / Windows EXE | PASS (build) / NOT TESTED (Windows runtime) | arm64 1.2.4, production API and About panel inside; Gatekeeper rejects (ad-hoc) |
| iOS simulator + device + archive builds | PASS (build) | arm64 Release, bundle web app, privacy manifest; unsigned |
| iOS Simulator smoke | BLOCKED | simulator runtime download not finished |

NOT verified: physical iPhone, Samsung phone with the new APKs, FCM delivery to a real device, Windows runtime,
App Store/TestFlight, AAB (no Google Play upload key — only the debug certificate exists).

## 2026-12-07 — production recovery (commit `aa33858`)

| Check | Result | How |
|---|---|---|
| Root cause | FOUND | prod Worker `4f030d8e` (1.2.4) vs D1 without 0010 (`wrangler d1 migrations list --remote`) |
| Backup before migration | PASS | `~/FayzMarket-Private/backups/fayz-market-before-0010-20261207-114435.sql` (50 KB, sha256 09e4c950…e2be63) + Time Travel bookmark `00000098-00000000-0000513a-5e4a79751d7f0e34d012f3c3debf0fee` |
| Migration 0010 on production | PASS | applied 11:45Z; counts before = after (admins 3, products 3, categories 4, orders 6, order_items 9, notifications 9, sessions 6, settings 29, stock 22) |
| Failing admin queries now run | PASS | sync counters, order list with `seen`, live push join executed read-only on prod D1 |
| Admin accounts | PRESERVED | 3 rows, hashes untouched, nothing reset |
| Typecheck + unit tests | PASS 83/83 | `npm run typecheck`, `npx vitest run` |
| API 1.2.4 suite (local isolated Worker) | PASS 31/31 | `scripts/v1/v124-verify.mjs` |
| Storefront/provider suite (local) | PASS 154/154 | `scripts/v1/storefront-verify.mjs` |
| Deploy gate | PASS | dry-run; refused-token test fails closed; real Workers Builds run passed |
| Manual gated deploy | PASS | Worker version `f2c21419` (11:56:04Z) |
| Workers Builds auto-deploy from push | PASS | `aa33858` → version `7155697e-ebc5-48ba-909f-aa5f7d2aa83e` (11:57:30Z), `/health` commit = aa33858… |
| GitHub Actions | PASS | run 47815041668: `verify` success, `production-verify` success |
| Owner sign-in + orders on the real phone | PASS (owner-reported) | new owner session 12:13Z, first `order_views` row in production D1 |
| Production read-only verify | PASS | health/schema/status/storefront ETag 304 (5/5) + contract smoke 16/16 |

NOT verified: Android/desktop UI and emulator suites (no native change in this task; last runs 2026-11-30 / 2026-12-04);
production FCM (not configured); automatic rollback (needs optional GitHub secret).

## 2026-12-17 — Saved delivery pin at checkout (local)
- The checkout previously accepted the saved pin on screen but separately required a written street address. A confirmed saved pin now supplies the order's location and a readable coordinate label if no street label exists. No API change.
- Local mobile-sized Chrome + isolated Worker: 4/4 PASS (save through Profile, one address display, successful order, exact pin in the admin order). Customer and Admin web builds and working-tree Customer type-check passed. Physical APK retest and production release were not performed.
