# Improvement backlog

Add small findings here instead of fixing them out of scope. Priority P1 (next phase that touches the area) … P3.
Complexity S/M/L. Status: OPEN, IN PROGRESS, DONE (with commit), WONTFIX (with reason).

| ID | Category | Description | Subsystem | Pri | Cx | Phase | Acceptance criteria | Status |
|---|---|---|---|---|---|---|---|---|
| SEC-002 | Security | Per-IP + per-phone rate limit on `POST /orders` | api/index.ts | P1 | S | 02 | 11th order/hour from one IP → 429; idempotent retry still returns the same order; old APKs unaffected | DONE (Phase 02) |
| SEC-004 | Security | Upgrade wrangler, electron-builder, tar chain | tooling | P1 | M | 02 | `npm audit` no critical/high; full regression + Workers Builds green | PARTIAL (critical fixed; 12 left in electron-builder 26 chain) |
| SEC-001 | Security | Back up the Android debug keystore used for release APKs; plan Play App Signing | android | P1 | S | 02 (backup) / 13 | copy in `~/FayzMarket-Private/signing` with SHA-256 noted; certificate unchanged | DONE (backup 2026-12-13; Play App Signing later) |
| SEC-005 | Security | Owner recovery + 2FA design; second owner account | admin auth | P2 | M | 13 | documented flow; no owner lockout possible | OPEN |
| SEC-003 | Security | Rate limiting without D1 writes | lib.ts | P2 | M | 14 | attack simulation on staging does not raise D1 writes | PARTIAL (checkout done; login/OTP left) |
| SEC-006 | Security | Review PWA token storage/CSP | admin pwa | P3 | S | 13 | CSP blocks inline/3rd-party script; decision recorded | OPEN |
| SEC-007 | Security | Escape LIKE wildcards in search | api | P3 | S | 12 | `%` searches literally | DONE (Phase 02) |
| SEC-008 | Code quality | Remove dead `apps/mobile` (incl. debug.keystore) | repo | P2 | S | 02 | folder gone, builds/tests green | OPEN |
| CF-001 | Cloudflare | Separate quota for staging/load tests (owner: second free account?) | infra | P1 | S | 02 | decision recorded; load tests never touch production quota | OPEN (owner) |
| CF-002 | Cloudflare | GPS write budget design (DO-first, D1 on state change) | delivery | P1 | M | 07 | ≤ 2 000 D1 writes/day for 5 couriers × 8 h | OPEN |
| CF-004 | Performance | Measure CPU per route (login, analytics) | api | P2 | S | 14 | table of p50/p99 CPU ms from `wrangler tail`/dashboard | DONE (staging measurement; repeat with cpu-probe) |
| CF-005 | Reliability | Quota telemetry + Admin warning at 70 % of daily limits | api/admin | P2 | M | 14 | warning visible in Admin, tested on staging | PARTIAL (`scripts/ops/cf-usage.mjs` warns at 70/90 %; Admin UI in Phase 14) |
| CICD-001 | CI/CD | GitHub default branch is `feat/v1-complete`; switch to `main` (owner setting) | GitHub | P2 | S | 02 | default branch `main`; obsolete branches archived as `archive/*` tags | IN PROGRESS (owner: switch default branch, then delete `feat/v1-complete`) |
| CICD-002 | CI/CD | Scripted staging deploy + smoke (`scripts/deploy/staging.mjs`) | scripts | P1 | S | 02 | one command deploys staging and prints `/health` commit = HEAD | DONE (Phase 02, `scripts/deploy/staging.mjs`) |
| CICD-003 | CI/CD | Evidence files rewritten on every QA run → write to `artifacts/reports` unless `--evidence` | scripts | P3 | S | 02 | clean `git status` after test runs | OPEN |
| OPS-001 | Reliability | Regular D1 backups (weekly routine) | ops | P1 | S | 02 | documented routine + last backup date in PROJECT_STATE | DONE (Phase 02, `scripts/ops/backup.sh`; run weekly) |
| OPS-002 | Reliability | Off-machine encrypted copy of `~/FayzMarket-Private` | ops | P2 | S | 02 | owner confirms location | OPEN (owner) |
| DB-001 | Database | Query-plan check of hot queries on restored copy | api | P2 | S | 02 | no full scans on orders/products lists | OPEN |
| ARCH-001 | Code quality | Split `index.ts` routes into modules (catalog, orders, admin-auth) without behaviour change | api | P2 | M | 02 | identical test results; routes and shapes unchanged | DONE (Phase 02, 7 modules, route order verified) |
| UX-C01 | UX | 44 px sort control | customer | P1 | S | 03 | audit: no sort tap target < 40 px | DONE (Phase 03: 48 px sort button + sheet) |
| UX-C02 | Accessibility | 44 px cart −/+/remove hit areas | customer | P1 | S | 03 | audit clean for cart | DONE (Phase 03: 48 px stepper) |
| UX-C03 | UI polishing | Ellipsis for clipped labels on 360 px | customer | P1 | S | 03 | 0 "clipped without ellipsis" | DONE (Phase 03; remaining audit hits are screen-reader-only labels) |
| UX-C04 | UI polishing | Banner dot hit areas | customer | P2 | S | 03 | audit clean | DONE (Phase 03: 48 px dot hit areas) |
| UX-C05 | UX | Price/stock/variant filters | customer+api | P1 | M | 03 | filters combine with search and sort; API backward compatible | DONE (Phase 03: price range + in stock, API params minPrice/maxPrice/inStock) |
| UX-C06 | Localization | Russian language | customer+admin | P1 | L | 03/04 | every screen translated; language persisted; server texts uz/ru | DONE for the customer app (Phase 03, 500+ keys); admin app → Phase 04 |
| UX-C07 | UX | Order status timeline + ETA | customer | P2 | M | 07 | timeline from `order_events`, ETA from route | PARTIAL (Phase 03: status timeline from real timestamps; ETA/live GPS → Phase 07) |
| UX-C08 | UX | Checkout steps, saved addresses | customer | P2 | M | 03 | fewer fields per step; addresses reused | PARTIAL (Phase 03: saved-address chips, keyboard hints, offline guard; multi-step layout not needed after review) |
| UX-C09 | UX | Unified empty/error/offline states with retry | ui | P2 | S | 03 | one component used everywhere | DONE (Phase 03: offline bar, cached catalogue, unified empty/no-result states) |
| UX-C11 | Accessibility | aria-labels + contrast check (axe) | ui | P2 | S | 03 | axe: 0 serious issues | PARTIAL (Phase 03: aria-labels on new controls, 48 px, ≥ 11 px text; axe run → Phase 15) |
| UX-A01 | UI polishing | Product table actions at 1024–1280 px | admin | P1 | S | 04 | audit clean | DONE (Phase 04.1: 40 × 40 icon actions, order table fits at 1024, rail scrolls on short windows) |
| UX-A02 | Accessibility | Minimum 12 px text | admin | P1 | S | 04 | 0 "text < 11 px" | DONE (Phase 04: 0 «text < 11 px» in the admin audit; 12 px floor everywhere not yet audited) |
| UX-A03 | UX | Quick actions in order list | admin | P1 | M | 04 | accept/assign/mark paid without opening detail | PARTIAL (Phase 04.1: accept, start preparing, pickup ready from the list; assign courier and mark paid still in the detail) |
| UX-A04 | UX | Bulk product actions | admin+api | P2 | M | 04 | multi-select price/stock/active | PARTIAL (Phase 04.1: multi-select show/hide/featured with undo, audited `POST /admin/products/bulk`; price/stock in bulk through CSV import) |
| UX-A05 | Navigation | Two-pane desktop layout | admin/desktop | P2 | M | 04 | list+detail ≥ 1024 px | OPEN |
| UX-A06 | UX | Grouped, searchable settings | admin | P2 | M | 04 | settings search finds every option | PARTIAL (Phase 04: grouped settings index; universal search finds sections, not single options) |
| ANIM-001 | Animations | Respect `prefers-reduced-motion`; ≤ 200 ms transitions | ui | P3 | S | 03 | CSS audit | DONE (Phase 03: reduced-motion disables press transforms; global token rule kept) |
| OFF-001 | Offline | Admin offline read-only cache of last orders | admin | P3 | M | 04 | orders visible offline, clearly marked stale | OPEN |
| SRCH-001 | Business logic | FTS5 search with ranking | api | P2 | M | 12 | additive migration; results ranked | OPEN |
| TEST-001 | Automated testing | Run `scripts/ui-qa/full-audit.mjs` in CI (headless) | CI | P3 | M | 15 | audit report artifact per push | OPEN |
| LEGAL-001 | Business logic | Lawyer confirmation: data localization, register, fiscal receipts, GPS retention | legal | P1 | — | before 07/13 go-live | written answer recorded in LEGAL_DATA_PROTECTION.md | OPEN (owner) |
| DEP-001 | Tooling | electron-builder 27 (stable) when released → clears the last 12 build-tool advisories | desktop | P2 | M | 14 | `npm audit` 0 high; DMG/EXE build + smoke | OPEN |
| DEP-002 | Tooling | npm 11 `allowScripts`: workerd/esbuild/electron-winstaller install scripts are skipped locally (things still work); decide an allow-list | repo | P3 | S | 14 | documented allow-list; `npm ci` clean | OPEN |
| SEC-013 | Security | Login/OTP limiters without D1 writes (same pattern as abuse.ts) | api | P2 | S | 13 | no D1 write for rejected logins | OPEN |
| CF-007 | Cloudflare | Worker requests/day and DO usage are dashboard-only (no Analytics scope in the CLI token) | ops | P3 | S | 14 | owner adds a read-only Analytics token or keeps manual check | OPEN |
| CF-008 | Cloudflare | Rate Limiting binding did not reject on staging (53 calls/key/2 min, limit 10/60); find out why (plan, location spread, warm-up) or replace with a Durable Object counter for a global limit | api | P2 | S | 14 | staging test shows 429 from the binding layer | OPEN |
| CX-001 | UX | Subcategories need a `parent_id` on categories (schema) — not in Phase 03 | catalog/api | P2 | M | 10 | nested categories in catalogue and admin | OPEN |
| CX-002 | UX | «Popular products» needs a sales ranking from orders (read model) — not faked in Phase 03 | api | P3 | M | 12 | popular rail from real order counts | OPEN |
| CX-003 | Localization | Server texts (store notice, about, banners) are single-language; add optional `_ru` fields | api/admin | P3 | M | 04 | owner can enter ru texts; app shows them in ru | OPEN |
| CX-004 | Automated testing | Remaining strict-audit hits are false positives (off-screen carousel slide, screen-reader-only label, required map attribution); teach the audit to skip them | scripts | P3 | S | 15 | 0 false positives | OPEN |
| TEST-002 | Automated testing | Older UI suites expect texts removed before Phase 03 (real-device-fixes-ui «Taxminiy narx…», v1-storefront-ui dark header symbol + admin order step) — update them to the current UI | scripts/ui-qa | P2 | S | 04 | both suites green on main | DONE (Phase 04.1 `fb707c2`: real-device-fixes 100/100, v1-storefront 78/78; causes in PHASE_04_1_REPORT §5) |
| BUILD-001 | Reliability | iCloud sync creates «file 2.xml» copies inside Gradle `build/` (duplicate resources) — build outside iCloud or exclude build dirs | android | P2 | S | 04 | clean build without `gradle clean` | OPEN |
| P04-CARRY-1 | UX | Quick courier assignment from the order list (Phase 04 req. 3) | admin | P1 | M | 07 | assign/reassign from the list with the existing delivery rules | OPEN (carried from Phase 04.1) |
| P04-CARRY-2 | UX | Quick payment registration from the order list (Phase 04 req. 3) | admin+payments | P2 | M | 11/13 | record/confirm payment from the list with the ledger rules | OPEN (carried from Phase 04.1) |
| P04-CARRY-3 | Inventory | Advanced bulk price/stock/category editing, configurable low-stock threshold (req. 5, 10) | admin+api | P2 | M | 10 | multi-select price % / stock / category with audit and undo | OPEN (carried from Phase 04.1) |
| P04-CARRY-4 | Import/export | True XLSX and native file export on Android/iPhone (req. 9) | admin+native | P2 | M | 10/11 | .xlsx round-trip; APK saves a file (versionCode + 1) | OPEN (carried from Phase 04.1) |
| P04-CARRY-5 | Staff | Server-synchronized employee workspace preferences (req. 14) | admin+api | P3 | M | 13 | same section/filters on every device of the person | OPEN (carried from Phase 04.1) |
| P04-CARRY-6 | Notifications | Cross-device notification read state, archive, search (req. 17) | api+admin | P2 | M | 12/13 | read on one device = read on all; archive beyond 30 | OPEN (carried from Phase 04.1) |
| CF-BUILD-002 | CI/CD | Workers Builds «Previews Base»: *Builds for Preview branches* is on with command `npx wrangler preview` (open beta); on every push it fails with «Your Wrangler configuration needs a `previews` block» (Durable Object not supported in previews). Production build (`npx wrangler deploy`) is separate and succeeds. Fix (owner, dashboard): Settings → Builds → Previews Base → switch off *Builds for Preview branches*; or add a reviewed `previews` config (creates preview resources) | cloudflare | P2 | S | 05 | GitHub check green on `main` | OPEN — inspected 2026-12-14 (build 318b2302 log), owner decision |
| MAP-001 | Maps | Activate Fayz Map Engine in production: real-device check (Android Chrome/WebView, iPhone Safari PWA), map files in production R2, `ready: true`, switch on | maps | P1 | S | 05→06 | flags on in production, no third-party map request, attribution visible | OPEN (owner) |
| MAP-002 | Maps | Remaining Uzbekistan regions (13) through the same pipeline; per-region offline packages | maps | P2 | M | 06 | manifest lists all regions; budget re-measured | OPEN |
| MAP-003 | Native | Android APKs with the Phase 05 bundle (offline maps in WebView, storage eviction check); install JDK 17+/Android SDK on the build Mac | android | P1 | M | 05→06 | APK versionCode + 1, offline map works after app restart | OPEN — the SDK was on this Mac all along (`~/.fayz-toolchain`, 2026-12-16) |
| MAP-004 | Maps | Remove the legacy OpenFreeMap/Google engine and the desktop CSP allowance after activation | maps | P3 | S | 06 | no legacy code paths | OPEN |
| MAP-005 | Maps | Production map CPU/requests observation after activation (Workers analytics) | ops | P2 | S | 06 | measured CPU < 10 ms per tile | OPEN |
| NAV-001 | Navigation | Activate navigation in production: Android APK + real devices, field test (NAVIGATION_FIELD_TEST_PLAN.md), speed calibration, `ready: true` per flag | nav | P1 | M | 06→07 | 20–30 field routes PASS; flags switched on one by one | BLOCKED (SDK, field test) |
| NAV-002 | Legal | Legal review before `route_sync` in production (courier route/ETA shown to the customer) and retention of courier road reports | owner | P1 | S | 07 | written decision | OPEN |
| NAV-003 | Navigation | Entrance-aware destinations (OSM entrances only 0.93 % of buildings; customer-pinned entrance) | nav+customer | P2 | M | 07 | courier routed to the pinned entrance | OPEN |
| NAV-004 | Navigation | Cache the closures overlay for offline routing; graph for the other 13 regions (with MAP-002) | nav | P3 | S | 07+ | offline route honours last known closures | OPEN |
| NAV-005 | Performance | Customer tracking polls every 10 s (≈ 120 Worker requests per delivery) exceed the Free daily limit at ~800 deliveries/day — push through OrderHub instead (pre-existing) | api | P1 | M | 07 | requests per delivery < 20 | OPEN |
| NAV-006 | Data | OSM data quality for routing: maxspeed 0.7 %, oneway tags 2.6 %, names 7.1 % of road length; contribute fixes to OSM (local mappers) — never patch data privately | data | P3 | L | ongoing | coverage report improves per build | OPEN |
| LIVE-001 | Release | Activate Phase 07 per PHASE_07_ACTIVATION_CHECKLIST (APK, two-device test, field routes, legal, quotas) | live | P1 | M | 07→08 | checklist complete, flags switched one by one | BLOCKED (SDK, legal, field) |
| LIVE-002 | Data | Entrance pin field at checkout (additive D1 column) | customer+api | P2 | M | 08 | courier routed to the confirmed entrance | OPEN |
| LIVE-003 | Privacy | Automated deletion of reviewed road reports (90-day proposal) | api | P3 | S | 08 | reports older than the policy are removed | OPEN (owner/legal) |
| LIVE-004 | ETA | Per-road-class calibration (worker reports dominant class) | nav | P3 | S | 08 | buckets per class | OPEN |
| LIVE-005 | QA | Close codes 4408/4409/4410 observed on a real client on staging; real-network latency | qa | P2 | S | 07 | evidence recorded | PARTIAL — codes arrive by the CLOSE message; TCP close event and mobile network open |
| LIVE-006 | QA | Run all headless UI suites (incl. corrected `phase07-ui`) on the final Phase 07 commit | qa | P1 | S | 07 | all PASS before any push | DONE 2026-12-16 — 583/583 on `97c1af2` in visible windows |
| MOB-001 | Native | Android: an app killed in the same second after an order reopens with the old cart (WebView writes `localStorage` late; also affects a guest's order token). Existing behaviour, reproduced on the emulator with flags on and off | android+customer | P2 | S | 15 | after an order and an immediate kill the cart is empty and the guest order is still listed | OPEN |
| OPS-003 | CI/CD | `wrangler deploy --dry-run` with the root config applies pending migrations to production from a machine that can write D1; the gate should refuse outside Workers Builds | ci | P1 | S | 14 | dry run never writes D1 | OPEN |
| OPS-004 | Build | Gradle builds inside the iCloud folder fail on duplicate files (`Push 3.class`); build from `git archive` outside iCloud (toolchain: `~/.fayz-toolchain/env.sh`) | android | P2 | S | 15 | `build:apks` works from a clean export | OPEN |
| QA-001 | QA | `phase05-ui`/`phase06-ui`: the offline package download sometimes did not start | maps | P2 | S | 09 | cause known | DONE 2026-12-16 — Chrome rated the connection «3g», the app asked first (by design) and the script did not answer; reproduced on purpose, script fixed |
| COM-001 | Commerce | Activate promotions and points: owner policy, staging run, apps, `ready: true` ([checklist](PHASE_08_ACTIVATION_CHECKLIST.md)) | all | P1 | M | 08→ | flags on in production with an approved policy | OPEN (owner) |
| COM-002 | Commerce | Partial return of orders paid by Payme/Click (provider cabinet decides the amount) | api | P2 | M | 13 | partial provider refund reaches the ledger once | OPEN |
| COM-003 | Commerce | Returned goods back to stock as an explicit staff choice | api+admin | P2 | S | 10 | return offers «omborga qaytarish» with audit | OPEN (inventory policy) |
| COM-004 | Performance | Promo use count sums all uses of one promotion per order; add a counter if one code passes ~10 000 uses | api | P3 | S | 14 | rows read per order stay < 1 000 | OPEN |
| LIVE-007 | QA | `check(true, …)` lines in older UI suites (about, customer-pwa, real-device-fixes, phase04 fast skip) report PASS without a measurement | qa | P3 | S | 08 | each line measures something or is reported as skipped | OPEN |
| CRM-001 | CRM | Activate the CRM: owner's decisions, staging run, privacy text, `ready: true` ([checklist](PHASE_09_ACTIVATION_CHECKLIST.md)) | all | P1 | M | 09→ | flag on in production with approved values | OPEN (owner, lawyer) |
| CRM-002 | Performance | Segment and «by purchases» lists add up all orders on every request; keep a per-customer summary once the shop passes ~5 000 customers | api | P3 | M | 14 | rows read per list < 1 000 | OPEN |
| CRM-003 | Privacy | Automatic deletion of old notes, closed cases and consent evidence after the approved retention period | api | P2 | S | after the policy | older rows are erased by a job | BLOCKED (policy) |
| CRM-004 | UX | Order history in the admin shows the raw event `payment_confirmed` (existing text table misses it) | admin | P3 | S | 10 | Uzbek label | OPEN |
| QA-002 | QA | `phase09-verify` stopped once in 14 runs with «fetch failed» at an ordinary checkout request; not reproduced in 8 more runs and 122 direct attempts | qa/api | P2 | S | 14 | cause known (the script now prints it and the Worker log) | OPEN |
