# Owner account cutover checkpoint — 2026-12-24

- Owner Worker: https://fayz-market-api.marketfayz821.workers.dev; D1 `ff57fe78-dede-46eb-93b5-07d6aff1c21f`, R2 `fayz-market-images`. Clean migration 20/20, owner login verified, Android build 21 AAB/APKs. No old data was imported.
- Historical developer Worker remains live and untouched; old automatic builds paused. Staging stays on the developer account; its deploy gate refuses cross-account deployment from this checkout.
- This change moves the main production configuration and release endpoints to the owner account. GitHub Builds must select main and use only owner-scoped credentials. Rollback secret name changed; never reuse the old account token.
- Brand: standard light icon across platforms and Play listing; in-app dark variant only for active dark theme. Local QA passed; new native packages and deployment pending.
- Closed-test preparation: signed candidate 23 supports email-only customer access via Brevo/Resend and guest checkout; provider onboarding, real delivery, legal contact settings, Play review and production deployment remain pending.
- Owner security: owner password updated, TOTP enrolled and 10 recovery codes verified on 2026-12-24. Owner server 3a7a37f healthy, admin_2fa and owner_recovery active; 9/30 V2 registry entries ready for opt-in. Brevo genuine OTP arrived; email is on, SMS off. Real account registration/reset, FCM receipt, empty catalogue (zero products/categories), product/order and real device acceptance remain outstanding. Local storefront readiness projection fix pending production approval; see QA_CHECKPOINT.

---

# Project state

Update only the lines that change. Last verified: **2026-12-13** (V2.0 Phase 01 audit — [docs/v2/PHASE_01_REPORT.md](v2/PHASE_01_REPORT.md)).

## Live

| Item | State |
|---|---|
| User-facing version | Live Worker and PWA **2.0.0**. Native candidates Android 19, iOS 145. |
| Git | 2026-12-22 V2 baseline `343fedf` on main, native RC based on f24b536 plus candidate diff. |
| Production Worker | 2026-12-22 baseline Worker 58 healthy at `343fedf` before staged rollout. |
| Production D1 | 2026-12-22 GET /health required and applied `0020_manual_refund_cancel.sql`. |
| R2 | `fayz-market-images` — untouched |
| Durable Object | `OrderHub` live since Worker `4f030d8e` (2026-11-30) |
| Secrets | `BOOTSTRAP_SECRET`, `INTEGRATIONS_MASTER_KEY`, `FCM_SERVICE_ACCOUNT` (set 2026-12-07; verified with an FCM validate-only call), `WEB_PUSH_VAPID_JWK` (2026-12-08, generated straight into the secret) |
| Deploy pipeline | push `main` → Workers Builds → `predeploy.mjs` gate → deploy; GitHub Actions verify + production-verify ([DEPLOYMENT.md](DEPLOYMENT.md)) |
| Android | 1.2.4 / versionCode **14** release APKs in `dist/Android/` (customer targetSdk 36, admin 28; analytics, account deletion, update notice), not distributed; same certificate as 1.2.3 (rebuilt 2026-12-10: idempotent checkout, UI fixes, Play In-App Updates). Admin APK 14 at `/downloads/FayzMarket-Admin-v1.2.4-14.apk` (SHA-256 571e4910…e923), release notice set in production. Play AAB **signed with the upload key**: `artifacts/store/google-play/FayzMarket-Customer-v1.2.4.aab` |
| iPhone | `apps/ios/FayzMarket.xcodeproj`: FayzCustomer + FayzAdmin targets; unsigned Release archives build 62 in `artifacts/archives/ios/`; **no IPA** — no Apple team/certificate/profile/device on this Mac (docs/IOS_APP_STORE.md) |
| dist | installers only: `dist/{Android,Windows,macOS}` (iPhone/ appears when signed IPAs exist); technical files in `artifacts/`; backups + credential notes in `~/FayzMarket-Private/` |
| iPhone Customer | **Customer PWA live**: https://fayz-market-api.ilyosbeksalayev240.workers.dev/app/ («Fayz Market»); free, no Apple account; real iPhone not tested yet |
| iPhone Admin | **Admin PWA live**: https://fayz-market-api.ilyosbeksalayev240.workers.dev/admin-app/ (Safari → Add to Home Screen → «Fayz Admin»); Web Push server ready (`WEB_PUSH_VAPID_JWK`); real iPhone not tested yet |
| About us | live in production API; **no content yet** — owner fills it in Sozlamalar → Biz haqimizda (row hidden in apps until then) |
| Desktop | 1.2.4 DMG arm64 (ad-hoc, Gatekeeper-rejected) / EXE x64 (unsigned) rebuilt 2026-12-09 with «Analitika» |
| dist | new layout + BUILD_MANIFEST.json/SHA256SUMS.txt; old builds moved to ~/.Trash/fayz-dist-cleanup-20261207 (906 MB, freed when the Trash is emptied) |

## Admin authentication (2026-12-07 diagnosis)

- Accounts preserved: 1 owner (active), 2 couriers (1 active); emails normalized; PBKDF2 hashes intact; no account
  was recreated or reset.
- Root cause of "admin cannot work after login": 1.2.4 code ran without migration 0010 (fixed, see CHANGELOG).
- Also seen in `login_attempts`: 4 wrong-password attempts on the owner email (2026-11-27) and sign-in attempts with
  emails that are not registered (2026-11-26, 2026-12-05). A wrong email or password correctly returns 401; after 5
  misses the email is locked for 15 minutes.
- 2026-12-07 ~12:13Z the owner signed in on the phone and opened orders: owner reported "works"; production shows a new
  owner session and the first `order_views` row (the 0010 path in real use).
- Gap: there is no self-service recovery when the **only owner** forgets the password (owners reset others via
  `/admin/users/:id/password`). Recovery = owner-approved one-off hash update prepared locally, never printed.

## Open / blocked

| Item | Status | Needs |
|---|---|---|
| INV-001 | Production verification recorded in `artifacts/inv001-owner-XNZXgL/HISOBOT.md`. [Stock contract](v2/STOCK_CONTRACT.md) | Verified at f24b536 |
| 2026-12-21 live delivery | Physical A17 QA 17 to Mac Chrome on isolated local API. Background snapshot and ordering fix is local only. | [QA checkpoint](QA_CHECKPOINT.md) for locked updates and the remaining movement check |
| 2026-12-20 handoff (1A/1B/1C) | Three local handoffs on the corrected working tree, no release | [QA checkpoint](QA_CHECKPOINT.md), physical devices, provider approvals, signed scope and separate database/release authorization |
| Staff recovery and Android 17 (versionCode) | On main, migration 0019 pending in production | Confirm upload history, Admin signing and Play policy before distribution |
| Web delivery location | Local review only, based on 7203e71 | Windows, physical browsers and live tile checks pending. See [QA checkpoint](QA_CHECKPOINT.md). |
| 2026-12-18 handoff fixes | Local review only, release blocked | Customer Firebase client, customer cancellation policy, Developer ID and separately approved notarization. See QA_CHECKPOINT.md. |
| Android foreground location consent | Local patch based on c540a3e, uncommitted; JVM 30/30 + origin 9/9 and both debug builds PASS; runtime NOT TESTED — [QA_CHECKPOINT.md](QA_CHECKPOINT.md) | Emulator and physical-device user-entry-point checks; not released |
| Owner sign-in on the real phone after the fix | PASS (owner, 2026-12-07) | — |
| Workers Builds token D1 permission | without it pending migrations stop the build (safe) | owner: add D1:Edit (optional) |
| Auto-rollback in GitHub Actions | disabled until repo secret `CLOUDFLARE_API_TOKEN` exists | owner (optional) |
| Production FCM (admin push when app closed) | server PASS (secret + validate-only); device receipt NOT TESTED — needs the new admin APK (code 12) on the owner's phone and a real order | owner installs admin APK |
| Clients reading `features` / `maintenance` / `theme` / `about` | in the code-12 APKs and the iOS build; installed 1.2.4/code-11 apps ignore them | owner installs new APKs |
| iOS IPAs for the owner's iPhone (both apps) | BLOCKED — needs an Apple ID/team + the iPhone (docs/IOS_APP_STORE.md «Signing») | owner |
| Admin iPhone push when closed (APNs) | BLOCKED — paid Apple Developer Program + APNs key + Firebase iOS app | owner decision |
| iOS signing, TestFlight, App Store | BLOCKED — Apple Developer team, privacy-policy/support URLs, in-app account deletion (docs/IOS_APP_STORE.md) | owner |
| iPhone Customer + Admin PWAs on a real iPhone (install, login, push, badge, background) | NOT TESTED | owner: docs/IPHONE_PWA_GUIDE.md checklist |
| iOS Simulator | runtime installed 2026-12-08; customer app + Admin PWA (Safari) render from production (simulator) | taps/sign-in on a real iPhone |
| Samsung A17 acceptance of 1.2.4, Windows runtime | NOT TESTED | owner, docs/v1/V124_OWNER_ACCEPTANCE.md |
| Orders 9/10 payment status | delivered/pending; no payment evidence; not changed | owner's cash/terminal evidence |
| Signing for distribution (Android debug cert, macOS, Windows) | decision pending | owner |
| Google Play: upload key + signed AAB done 2026-12-10; developer account, store graphics, closed test | BLOCKED (docs/GOOGLE_PLAY_RELEASE.md) | owner |
| Move to the client's Cloudflare account / custom domain | prepared + rehearsed (docs/CLIENT_MIGRATION.md), not executed | client access + owner go-ahead |
| Load test 2 500–10 000 users | NOT TESTED (shared daily quota); 1 000 users PASS on staging (docs/PERFORMANCE_REPORT.md) | paid plan or separate account |
| Personal data (OʻRQ-1125, new Art. 27¹) | localization not required for Fayz data categories in our reading; cross-border condition to confirm | lawyer (docs/LEGAL_DATA_PROTECTION.md) |
| Build-tool dependency advisories | runtime 0; tooling 12 (0 critical) after Phase 02 upgrades — all in electron-builder 26 | electron-builder 27 stable (DEP-001) |
| V2.0 program | Phases 01–03 done 2026-12-13; Phase 03 Customer Experience 2.0 live (`8712894`) — docs/v2/PHASE_03_REPORT.md. Phase 04 UI live (`cae2ec8`, pushed by the owner; CI APK step failed on a Maven 429). Phase 04.1 closed (`a964395`). Phase 05 Fayz Map Engine V1 live in code (`e1329d0`, deployment `7cf298cc`, verify 16/16, CI success), map files in production R2 `maps/v1/`, flags off — docs/v2/PHASE_05_REPORT.md. Phase 06 Fayz Navigation Engine V1 built and tested locally (on-device routing, graph `2026-12-13-g1`), navigation flags off — docs/v2/PHASE_06_REPORT.md. Phase 07 Fayz Live Delivery Engine V1: local commits up to `50ab3d6` + staging only, **not pushed**, flags off — docs/v2/PHASE_07_REPORT.md. Phase 08 Commerce Engine: local commits + staging (`1e8e806`, 33/33) + Android emulator (`14f4600`, 42/42), **not pushed, waits for the owner** (docs/v2/PHASE_08_PUSH_PLAN.md), flags off, migration 0012 **not applied** in production (a push would apply it) — docs/v2/PHASE_08_REPORT.md. Phase 09 CRM: local commits only, **not pushed**, flag `crm` off, migration 0013 **not applied** anywhere but local test databases; a push of the tip of `main` would carry it, the approved plan pushes exactly `14f4600` — docs/v2/PHASE_09_REPORT.md. Phase 10 inventory: local commits only, **not pushed**, flag `inventory` off, migration 0014 only in local test databases — docs/v2/PHASE_10_REPORT.md. Phase 11 money report: local commits only, **not pushed**, flag `finance` off, no migration — docs/v2/PHASE_11_REPORT.md | MAP-001 / NAV-001 activation (real devices, APK, field test), MAP-003 Android SDK, NAV-002 legal review; P04-CARRY-1…6; CF-BUILD-002 (cause found, owner switch) Phase 12 search, messages and notification centre built locally (migration 0015 not applied anywhere, flags off) — docs/v2/PHASE_12_REPORT.md. Phase 13 sign-in codes, staff 2FA, Payme/Click checks built locally (migration 0016 not applied anywhere, flags off, mock only) — docs/v2/PHASE_13_REPORT.md. Phase 14 fewer D1 rows, requests and R2 reads, cost model (local, migration 0017 not applied anywhere, flags off) — docs/v2/PHASE_14_REPORT.md. Phase 15 release candidate `v2-rc3` (local `fd63733`, Customer 16 / Admin 15, `artifacts/rc/v2-rc3/`, NOT released; full regression PASS; push BLOCKED until staging, backup and 0012–0017) — docs/v2/PUSH_READINESS.md. |
| Customer APK 15 (Phase 03 UI) | built + signed (same certificate), AAB built; **not distributed** | owner: share the APK / Play internal test |
| GitHub default branch | still `feat/v1-complete` (agent could not change repository settings) | owner: GitHub → Settings → General → Default branch → `main`; then delete `feat/v1-complete` |
| Android sideload signing key (`~/.android/debug.keystore`) | backed up 2026-12-13 to `~/FayzMarket-Private/signing/android-sideload-debug.keystore`, certificate 93f0f845…89851 verified against both APKs | off-machine copy (OPS-002) |
