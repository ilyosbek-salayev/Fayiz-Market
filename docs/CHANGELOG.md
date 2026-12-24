# Changelog

Release target **2.0.0** (see [PRODUCTION_RULES.md §1](PRODUCTION_RULES.md)); entries are tracked by
date, commit and Worker version. Older detail: docs/v1/RELEASE_MANIFEST-*.md, docs/v1/V124_FINAL_REPORT.md.

## 2026-12-24 — Storefront effective feature state (local)

Public storefront preserves the stored-key shape and legacy values while applying known module readiness and dependency gates. Stale CRM/chat/SMS rows cannot advertise unavailable controls. Phase 05 regression no longer treats reviewed promotions as unfinished; verifies the still-blocked SMS guard plus promotion opt-in and rollback.

## 2026-12-24 — Email-only customer access (local)

Brevo HTTP transport and sealed owner-managed API key added; Resend retained. Sender verification check, daily email guard, provider-aware customer UI, and account-deletion instructions. SMS remains off until separately approved; signed build 23 candidate. No production activation yet.

## 2026-12-24 — Guest-first closed test (local)

Availability-based customer sign-in/registration controls; guest checkout and existing password login retained; public deletion instructions explain available sign-in methods. Customer versionCode 23 candidate. No provider activation or production deploy.

## 2026-12-24 — Owner authentication readiness (local)

Default-off owner recovery and MFA switches reviewed in isolated D1, with no-cache authentication, atomic one-time reset and no enrolled-account downgrade. User enters and confirms their own password; email/SMS reset not activated.

## 2026-12-24 — Unified brand icons (local)

Standard light artwork for every launcher and listing; dark artwork within the active dark theme only. Shared generator covers native apps, PWA and desktop, preserving monochrome Android notification requirements.

## 2026-12-24 — Owner production account and build 21

Production configuration, release endpoints and CI verification moved to the new owner Cloudflare account; previous production preserved with automatic builds paused. Clean D1 schema 0020, new Worker and R2, owner login and secrets configured. Android build 21 signed AAB and APKs prepared. No test orders or source customer records imported. Main is the only production branch; automatic build verification follows this checkpoint.

## 2026-12-23 — Repair V2 deployment gate

Updated the stale promotions/loyalty readiness regression to match the reviewed, default-off registry. Added direct production commerceState coverage requiring an approved owner policy. No runtime feature or data change; deploy guard remains enabled.

## 2026-12-22 — Owner-controlled rollout

Owner can stage smart_search, notification_center and courier_management individually. Defaults remain off. No additional delivery push events, tracking, chat or provider activation.

## 2026-12-22 — V2.0.0 RC1 (local only)

Aligned native, web and API versions. Preserved 1.2.4 downloads and added 2.0.0 with a regression test. No live activation.

## 2026-12-21 — INV-001 (local only)

Migration 0020 allows cancellation of an eligible reserved order after a documented full manual refund. Payment history stays intact. The existing cancellation triggers release stock once. Updated the reconciliation hint and added a local Worker regression for retries, parallel requests, incomplete evidence and physical returns.

## 2026-12-21 — Background delivery tracking (local only)

When the courier sends positions over HTTP without an open publisher socket, reopening the map now uses the same moving and stationary freshness rules as the open map. The live session checks delayed updates and reconnects against its newest observation. Added Phase 07 regressions for both cases. GPS filters and the Android app are unchanged.

## 2026-12-20 — Customer tracking regression (local only)

An open tracking sheet now follows courier status changes between polls. It shows the estimate explanation only with an ETA and the destination legend only with a destination. Added live-transition checks, enabled navigation in the local role fixture and tested OTP phone normalization and cooldown. No version or production changes.

## 2026-12-20 — Delivery handoff checks (1C, local only)

Keep the selected place name, show the assigned courier the contact number and resume the route version after a restart. Hide store-leg progress from customers, fit the first customer route and check location permission and service prerequisites before starting Android background tracking. Updated local account fixtures and delivery regressions. No release or flag change.

## 2026-12-20 — Courier navigation (local only)

Couriers can open Fayz directions to the store before accepting a delivery and switch to customer directions after pickup. Reopening navigation keeps route updates in sequence during the courier session. External maps have a separate button.

## 2026-12-20 — Delivery pin (local only)

Zooming, opening or resizing the address map leaves the selected delivery point unchanged. Dragging the map or using the arrow keys still selects a point.

## 2026-12-18 — Staff recovery (local only)

Owner-confirmed staff recovery codes replace direct staff password assignment. Employees choose their own passwords. Both Android variants target API 36, versionCode 17.

## 2026-12-18 — Web delivery address (local review only, unreleased)

- Web checkout reuses the selected pin or previews a location once with an existing grant. Otherwise the buyer
  can request location, move the pin or enter an address. Switching to pickup or typing discards late fixes.

## 2026-12-18 — Handoff fixes (local review only, unreleased)

- Isolated customer caches and staff views across sessions, retired stale requests and bound device push to live sign-ins.
- Included Customer Android FCM receiver, pending a matching Firebase client. Preserved Admin and browser channels.
- Cleared stale courier positions on reassignment, separated typed addresses from saved pins and localized map recovery.
- Paged order CSV exports and separated order value, receipts and refunds on the daily dashboard.

## 2026-12-17 — Android location settings consent (local patch; uncommitted, NOT released)

- Both Android shells hold the foreground WebView location request while requesting native Play services device
  settings consent. Acceptance resumes the same callback once, only with app permission and device location enabled.
- Unsupported/nonresolvable devices offer Android location settings with a manual-pin explanation. Decline, stale
  results, navigation and destruction terminate safely; no startup prompt, new permission or web/backend change.
- JVM regression: 30/30 + origin policy 9/9 PASS. Both Android debug builds passed;
  native dialogs and checkout UI runtime remain NOT TESTED (see [QA checkpoint](QA_CHECKPOINT.md)).

## 2026-12-17 — Fingerprint lock and final packages v2-rc3 (local commits only; NOT pushed)

- Customer app: two quick touches of the fingerprint button without a network no longer open the lock (a fault of the previous candidate, never released).
- Release manifest names the path of every file.

## 2026-12-17 — Customer sign-in survives a missing network; candidate v2-rc2 (local commits only; NOT pushed)

- Customer app: opened without a network it no longer signs the customer out; only a 401 from the server does. The bug is in the live version too.
- New checks: the candidate and the installed version on a real Samsung A17, the live code after every migration step.

## 2026-12-17 — V2.0 Phase 15: release candidate v2-rc1 (local commits only; NOT pushed, flags off)

- Deploy: the production gate runs only in Workers Builds of `main` or when a person names the Worker; a local command, a dry run or another
  branch is refused before it does anything (OPS-003). The automatic deploy of `main` is unchanged.
- Desktop admin: `/storefront` is allowed, so the shop's map settings reach Windows and macOS.
- Android version codes: Customer 16, Admin 15. One command builds a candidate from a clean copy (`scripts/release/rc.sh`).
- New checks: one connected order, restore rehearsal, old and new versions side by side, emulator and macOS acceptance.

## 2026-12-17 — V2.0 Phase 14: Cloudflare resources, speed, cost (local commits only; NOT pushed, flags off)

- D1 reads: a catalogue page 59 226 → 691 rows, a search 6 203 → 579, the dashboard's check 9 367 → 394 (500 goods, 3 000 orders).
  «Buyurtmalarim» with 50 orders: 202 statements → 7 (D1 Free allows 50 per request). Migration 0017: eight indexes.
- Requests: the customer app waits only for open orders; a change of the shop wakes only the courier concerned; signals are merged in a
  busy shop; a hidden dashboard only keeps its badge; the phone's background service is silent while the app's socket sends.
- Pictures: ETag, a year in the phone, 304 without reading R2.
- Scripts: `scripts/ops/measure/` (rows, requests, old/new comparison), `resource-model.mjs` (five scenarios, Free and Paid).

## 2026-12-16 — V2.0 Phase 13: sign-in codes, staff security, Payme and Click (local commits only; NOT pushed, flags off)

- One-time codes: the earlier code really ends when a new one is issued (it could be used again before), keyed hash, one SMS for
  simultaneous requests, no hint who is registered. Staff: two-step sign-in, recovery codes, own sessions, password before sensitive
  actions. Migration 0016.
- Payme and Click compared with the official documents and corrected; sandbox payments are never money (FIN-002); unclear payments go
  to «Tekshirish kerak»; a manual refund and its day are written together (FIN-003). Only a local mock was used.
- Fixed for every version: two simultaneous provider confirmations wrote two events and notices; the own check of Payme / Click failed
  until the method was switched on.

## 2026-12-16 — V2.0 Phase 12: search, similar products, messages, notification centre (local commits only; NOT pushed, flags off)

- Search: Uzbek Latin / Cyrillic / Russian, any apostrophe, word starts, typos, synonyms, SKU and barcode, variant filter, best match
  first. Index = plain table `search_docs` (migration 0015), not FTS5: that breaks the D1 backup export.
- «Oʻxshash mahsulotlar» from category, name and characteristics; in stock only.
- Customers write to the shop inside a Phase 09 case; staff with the right answer. Notices: one row per business event, read state on
  the server for customers, staff and couriers.
- Fixed for every version: a search text over 50 bytes (about 24 Cyrillic letters) answered with a server error. In a browser or PWA
  the phone's Back now returns from a product to the same place in the list.

## 2026-12-16 — V2.0 Phase 11: «Savdo va tushum» (local commits only; NOT pushed, flag off)

- Owner's money report: received, given back, not received yet; day / 7 / 30 days / chosen dates; the orders behind every sum; one
  button for an XLSX file equal to the screen (CSV under «Batafsil»). No profit: the purchase price method is not chosen.
- API (additive, owner only): `GET /admin/finance/summary`, `/orders`, `/orders/:id`, `/export`. No migration.
- The Phase 10 last-unit test now proves two customers and checks what the refused one still owns.

## 2026-12-16 — V2.0 Phase 10: Fayz Inventory Engine (local commits only; NOT pushed, flag off)

- Append-only stock journal written by database triggers; `stock` keeps its meaning for every app. Reservations, suppliers, receipts
  with purchase prices, returns to suppliers, stock counts, damaged goods, SKU and barcodes, reconciliation.
- Goods returned by a customer are recorded apart from the money: a refund never puts anything on sale.
- Import and bulk edit with a server preview; real XLSX besides CSV. Optional reservation time (owner's policy; none by default).
- API (additive): `/admin/inventory/*`, `reservedUntil` on an order. Migration **0014** (additive, not applied in production), with the
  missing index on `order_items(order_id)`. A variant with warehouse history is switched off instead of deleted.

## 2026-12-16 — V2.0 Phase 09: Fayz CRM Engine (local commits only; NOT pushed, flag off)

- Customer list and card from existing data (orders, points, promotions, reviews); owner-defined segments; staff notes; cases
  linked to a customer or an order; personal offers through the Phase 08 engine.
- Rights per manager, given by the owner (none by default); contacts masked without the right; couriers have no access.
- Marketing consent per channel with evidence and withdrawal; campaign candidates are re-checked before release. No sender exists.
- API (additive): `/admin/crm/*`, `/customer/marketing`. Migration **0013** (additive, not applied in production).
- Account deletion also erases staff texts about the person and withdraws consents (database trigger).

## 2026-12-16 — V2.0 Phase 08: Fayz Commerce Engine (local commits + isolated staging; NOT pushed, flags off)

- Server pricing engine in whole soʻm: promotions (percent, fixed, X+Y, gift, bundle, free delivery), promo codes with
  limits and audiences, points ledger, immutable price snapshot, partial returns, sales figures foundation.
- API (additive): `POST /pricing/quote`, optional `pricing` in `POST /orders` (409 `QUOTE_CHANGED` instead of an unseen sum),
  `/promotions`, `/customer/loyalty`, `/admin/promotions*`, `/admin/commerce/*`, `/admin/loyalty/*`, `/admin/orders/:id/returns`.
  Apps without `pricing` are charged as before.
- Migration **0012** (additive, not applied in production). Received money in the summary now subtracts partial returns.
- Apps: customer cart/checkout breakdown, promo code, points, promoted goods; admin «Aksiyalar». Hidden while the flags are off.
- The checkout button shows the sum on screens narrower than 390 px too.

## 2026-12-15 — V2.0 Phase 07: Fayz Live Delivery Engine V1 (local commits + isolated staging; NOT pushed)

- Realtime tracking in the existing `OrderHub` class (instance `live:<orderId>`, no new DO migration): courier WebSocket
  with the session, customers and staff with single-use 60 s tickets, versioned events, freshness states, adaptive
  publishing (4/8/25 s), no GPS history and no location rows in D1; data deleted at handover.
- Apps: customer live card and map, courier publisher and availability, dispatcher, multi-stop order, notification
  de-duplication, ETA calibration (aggregates only), Android foreground location service (source only, APK not built).
- API (additive): `/live/*`, live tickets, `live-fix`, `/courier/stops`, `/courier/availability`,
  `/admin/live/couriers`, `/admin/couriers/:id/stops`, trip summary/calibration. No D1 migration.
- Acceptance fixes: explicit CLOSE message before server closes, OFFLINE at once when the publisher is gone, tracking
  map keeps the courier in view.
- Eight new flags, all not ready in production; preview only in staging/local QA.

## 2026-12-14 (night) — V2.0 Phase 06: Fayz Navigation Engine V1 (built, tested locally; dark in production)

- Own routing engine on the device (`packages/shared/src/nav`): road graph from the raw OSM extract (`fayz-graph-1`,
  Xorazm 107 k segments, 6.0 MB gzip, reproducible SHA-256), edge-based A* with turn costs, one-way/access/barriers,
  via-node and via-way restrictions, closures, profiles car/moto/bike/foot, junction tie snapping, GPS course, walking
  last leg, no snapping across canals/walls; GPS filter, map matching, dynamic ETA (bounded pace, intervals,
  Asia/Tashkent, no traffic claims), deviation + recalculation, uz/ru maneuvers. No external routing API.
- Apps: courier in-app navigation (Web Worker, offline graph, optional device voice, road issue report), customer ETA
  and route from the courier's route (route sync), admin navigation panel (graph status, transport, closures, reports).
- API (additive): `/courier/nav/*`, `/courier/deliveries/:id/route-sync`, `/admin/nav/*`, `tracking.route`,
  `storefront.maps.navigation`, flag dependencies (`requires`). Small JSON in private R2 `nav/`; no D1 migration.
- Flags `navigation`, `navigation_offline`, `navigation_matching`, `navigation_eta`, `road_closures`, `route_sync`
  not ready in production; preview only in staging/local QA.
- Map search index de-duplicated (Phase 05 counted closed ways twice: 73 049 → 36 642 address records).

## 2026-12-14 (evening) — V2.0 Phase 05: Fayz Map Engine V1 (built, staging-tested; dark in production)

- Own map: OSM → Planetiler `fayz-v1` → PMTiles in R2 `maps/v1/` → Worker `/maps/v1` (tiles, Range/206, ETag, checksums);
  own light/dark styles, Noto Sans glyphs, sprite from app icons; own PMTiles v3 reader. Region: Xorazm (OSM 2026-12-13).
- Apps: `MapView` engine `fayz` (no third-party fallback), on-device address search and reverse lookup with precision
  labels, offline regional packages (IndexedDB, resumable, SHA-256), delivery-area foundation (owner radius, server check).
- Flags `map_engine`, `map_offline`, `map_search` not ready in production; `FEATURE_PREVIEW` for staging/QA only.
- Phase 04.1 closed: report count corrected (12 + 5), remaining requirements in the backlog.

## 2026-12-14 (later) — V2.0 Phase 04.1: Admin daily-work tools (local, not deployed)

- Admin: dashboard «Bugungi savdo» and «Diqqat talab qiladi»; product search/filters (low/out of stock)/sort,
  multi-select show/hide/featured with undo, quick price with undo, stock undo, duplicate as hidden draft, CSV
  export/import (price, stock) with preview; order search/status/sort, quick next step from the list, cancel
  confirmation; universal search (Ctrl/⌘ K), keyboard shortcuts, notification history (last 30, filters), per-person
  workspace; confirmations for staff disable and key deletion; 40 px row actions, 1024 px order table, scrolling rail.
- API (additive): `/admin/products?q&filter&sort`, `POST /admin/products/bulk`, `PATCH /admin/products/:id/price`,
  `/admin/orders?q&sort=oldest`, summary `today` and `inventory.low/out`. No migration.
- Customer: checkout pickup/courier segments show their explanations again (hidden by Phase 04 CSS).
- CI: Gradle cache; `.DS_Store` untracked.

## 2026-12-14 — V2.0 Phase 04: Admin, customer and courier UI from the 62 mockups (local, not deployed)

- Admin: glass top card, phone bottom bar Panel/Buyurtmalar/Kuryer/Xodimlar by role, «Barcha boʻlimlar» menu, desktop
  icon rail, dashboard stats from the existing analytics source with no-access/no-data states, quick «Qabul qilish»,
  Kuryer and Xodimlar sections, settings index, notifications sheet.
- Courier: mockup button order per state, «Mahsulotni oldim», navigation never changes state, text-address screen.
- Customer: glass header, profile list with sheets, tracking states live/stale/waiting, polling stops when finished.
- Shared `HintButton`: 2 s hover hint, long-press hint without a click, keyboard focus. No API, auth, payment, role
  or migration change.

## 2026-12-13 (evening) — V2.0 Phase 03: Customer Experience 2.0 (customer APK 15)

- Customer app in Uzbek and Russian; 48 px controls; sort/filter sheets, active filters, search history and
  suggestions, favourites, photo zoom, quantity picker, cart undo, offline catalogue and offline order guard, order
  detail with timeline, repeat order, notice history, support entry. Fewer API calls (search/sort/category 4 → 1).
- API (additive): `/products` `minPrice`/`maxPrice`/`inStock`; order items `slug`.
- Customer APK versionCode 15 + signed AAB; admin APK unchanged (14).

## 2026-12-13 (later) — V2.0 Phase 02: core architecture (backend only, 1.2.4)

- Checkout abuse protection (`apps/api/src/abuse.ts`): 5 new orders/min per phone, 30/min per IP, Workers Rate
  Limiting bindings as a second layer; retries of one checkout counted once; rejected requests write nothing to D1;
  `429 RATE_LIMITED` + `Retry-After` (apps already show the message and do not retry 429).
- `index.ts` split into route modules without changing routes, order or responses; feature flag registry
  `/admin/features` (owner switches, unfinished modules cannot be enabled; `/storefront.features` unchanged).
- Search treats `%` and `_` literally. TOTP/recovery-code library for Phase 13 (not wired).
- Tooling: wrangler 4.173.1, electron-builder 26.18.1 (critical `cross-spawn` advisory gone; runtime 0 advisories).
- Ops: `scripts/deploy/staging.mjs`, `scripts/ops/{cf-usage,cpu-probe}.mjs`, `scripts/ops/backup.sh`.
- Single `main` branch policy; old branches archived as `archive/*` tags. No schema change.

## 2026-12-13 — V2.0 program, Phase 01 audit (docs only)

- New `docs/v2/` (baseline, architecture status, feature inventory, database, Cloudflare Free audit, security, UX,
  tests, backlog, Phase 02 preparation) and project-local skills `.claude/skills/fayz-*`. No code, schema or
  production change; production D1 snapshot + restore rehearsal kept outside the repository.

## 2026-12-10 (later) — release fixes (1.2.4)

- Android Customer and Admin **versionCode 14** (versionName 1.2.4); Customer AAB re-signed with the existing upload key.
- Admin APK 14 on `/downloads/FayzMarket-Admin-v1.2.4-14.apk`; production release notice updated (code 14, SHA-256).
- Pickup check: hidden only when the owner turned it off or no store address; production has it on — verified.

## 2026-12-10 — final remaining tasks (1.2.4)

- Google Play **upload key** (outside Git/iCloud) + signed Customer AAB (`scripts/release/build-play-aab.sh`).
- Idempotent checkout (`orderToken`), D1 overload → 503 BUSY, app retries with backoff — no duplicate orders.
- Analytics: app opens, ended sessions, page views per screen on the dashboard.
- Full UI/UX audit (176 screenshots, `scripts/ui-qa/full-audit.mjs`): fixed tablet product-page overflow, hidden
  unavailable pickup option, toast over checkout, duplicated delivery notes, price/strike spacing, empty profile card,
  duplicated variant row, 40 px add buttons, admin analytics overflow at 360 px, category rows, long e-mails.
- Play In-App Updates (customer), APK download route `/downloads/…` + publish script (admin).
- Privacy page + LEGAL_DATA_PROTECTION.md per OʻRQ-1125 (new Article 27¹).

## 2026-12-09 (night) — performance, Android API 36, updates, maintenance, migration plan (1.2.4)

- Load test on staging: 1 000 concurrent shoppers failed with «D1 DB is overloaded» (29 % errors) → 15 s per-isolate
  cache for public catalogue reads (`microcache.ts`) → 1 000 users p95 167 ms, 0 % errors. Stock race: 150 orders vs
  stock 100 → exactly 100 accepted, stock 0.
- Android **versionCode 13**: customer targets **API 36** (Play requirement): edge-to-edge + keyboard insets,
  predictive-back opt-out, notification permission asked once after the first order; `appVersionCode()` bridge.
- Admin update notice (`/admin/app-release`, Sozlamalar → «Admin ilova yangilanishi»); maintenance switch for the
  owner (Sozlamalar → «Texnik xizmat rejimi») now also enforced by `POST /orders` (503 MAINTENANCE).
- Analytics: unknown session → `{restart:true}` (no silently dropped events); switch cached 30 s.
- Public `/settings` hides internal keys. Desktop DMG/EXE rebuilt with «Analitika».
- Docs: PERFORMANCE_REPORT, GOOGLE_PLAY_RELEASE, AUTOMATIC_UPDATES, CLIENT_MIGRATION (+ scripts/migrate, scripts/load).

## 2026-12-09 (evening) — Business Analytics, account deletion, legal pages (1.2.4)

- Migration **0011** (additive, 4 analytics tables) applied to production 16:57Z; restore point
  `~/FayzMarket-Private/backups/fayz-market-before-0011-20261209-165643.sql`; row counts unchanged.
- Admin «Analitika»: live users (approximate), visitors (new/returning), sessions and average duration, orders,
  confirmed revenue (pending excluded), conversion, page views, business clicks, logins, 8-step funnel with
  server-confirmed order/payment stages, platforms and versions, traffic sources + UTM campaigns, top viewed / added /
  sold products, view→sale rate, categories, no-result searches, period filters (Asia/Tashkent) with comparison.
  Owner can switch statistics off and grant managers access. Docs: ANALYTICS_ARCHITECTURE.md, ANALYTICS_PRIVACY.md.
- Customer app: whitelisted events in batches, heartbeat, best-effort session end, opt-out in Profil → Maxfiylik,
  order linked to its visit; analytics failures never affect shopping.
- Customer account deletion in the app (`DELETE /auth/me`): identity erased, orders kept as business records.
- Public pages `GET /privacy` and `GET /account-deletion` (contacts from settings; new optional setting `support_email`).

## 2026-12-09 (later) — iPhone Customer PWA (1.2.4)

- Free, permanent iPhone install for both apps without an Apple Developer account: «Fayz Market» at `/app/` (new)
  and «Fayz Admin» at `/admin-app/` (Web Push, badge). `scripts/build-pwa.mjs` builds both in the deploy gate.
- Customer PWA: manifest (id `/app/`), own icon, iOS Home Screen tags, service worker (network-first HTML, interface
  cache only), offline page; same customer code and design as Android. Native iOS targets kept for App Store later.

## 2026-12-09 — native iPhone Admin app, strict dist (1.2.4)

- `apps/ios/FayzMarket.xcodeproj`: second target **FayzAdmin** (`uz.fayzmarket.admin`, «Fayz Admin», own icon) next to
  FayzCustomer; shared Swift shell (`Shared/`): request-body streaming for image uploads, local notifications +
  tap → order, app badge, keep-screen-on, realtime WebSocket to the production API, camera/photo usage texts.
- Admin web: persistent session and native badge inside the iPhone shell; Android/desktop unchanged.
- `scripts/build-ios.sh customer|admin|all …`; unsigned archives build 62 → `artifacts/archives/ios/`.
- `dist/` = installers only (`Android/`, `Windows/`, `macOS/`, `iPhone/` when signed); `artifacts/` for technical
  files; backups/credential notes → `~/FayzMarket-Private/`; rule in PRODUCTION_RULES §10.

## 2026-12-08 — iPhone Admin PWA «Fayz Admin» (1.2.4)

- Same admin code built for `/admin-app/` and served by the production Worker (Workers Static Assets, CSP with
  script hash, frame denial); manifest, separate Fayz Admin icon, iOS Home Screen tags, offline page.
- Service worker: network-first HTML (deploys reach the phone on next open, no forced reload), cached hashed
  assets only — never API data; Admin API responses are `Cache-Control: no-store`.
- Web Push (VAPID + aes128gcm, secret `WEB_PUSH_VAPID_JWK`) for new orders, per-admin badge, tap opens the order,
  one notification per order, dead subscriptions removed, sign-out ends pushes; Android FCM unchanged.
- Installed PWA keeps the session across restarts; sign-out clears it.

## 2026-12-07 (later) — About us, iPhone target, multiplatform builds (1.2.4)

- «Biz haqimizda»: owner-managed company card + social links (`/admin/about`, `/storefront.about`), customer Profil
  page, admin Sozlamalar panel; strict https/platform-host URL rules; audited.
- Remote config: `theme.default`, `texts`, maintenance banner + order block in the customer app.
- Production FCM secret configured (validate-only check, no message sent).
- iPhone customer app target (`apps/ios`), `scripts/build-ios.sh`; unsigned archive build 57.
- Android versionCode 12 (admin with Firebase); DMG/EXE rebuilt with the About panel; dist reorganised with manifest.
- Rollback `--only-if-live-commit` stale-job guard.

## 2026-12-07 — production recovery (1.2.4)

- **Incident fixed:** the 2026-11-30 push (`ed839ca`) auto-deployed 1.2.4 code (Worker `4f030d8e`) while D1
  migration 0010 was still pending. Admin sign-in itself worked, but everything after it that touches `order_views`
  or `push_tokens.session_hash` (`/admin/sync`, `/admin/orders`, push-token, logout) failed with HTTP 500.
  0010 applied 2026-12-07 11:45Z after a D1 export + Time Travel bookmark; row counts unchanged.
- Deploy gate `scripts/deploy/predeploy.mjs` as Wrangler custom build of the production config: typecheck, unit
  tests, pending-migration check/apply (destructive SQL refused), build stamp. Code can no longer go live ahead of its
  schema.
- `GET /health`: version, commit, build time, Worker deployment id/time, DB status, schema (required vs applied),
  config revision. `CF_VERSION_METADATA` binding.
- `GET /storefront`: `revision`, strong ETag + `Cache-Control: no-cache` (304 when unchanged), `features`
  (`feature_*` settings) and `maintenance` (`maintenance_mode`, `maintenance_message`) — additive fields.
- `scripts/deploy/verify-production.mjs` (read-only) and `scripts/deploy/rollback.mjs` (code-only, DO-aware);
  CI job `production-verify`.
- Migration checksum lock (`apps/api/migrations.lock.json`) + tests.
- FCM continuation from 2026-12-04 committed (token rotation `previousToken`, push `source`, staging build types,
  staging Worker config, instrumentation test). Production FCM still not configured.
- Permanent agent rules: AGENTS.md, CLAUDE.md, docs/PRODUCTION_RULES.md, DEPLOYMENT.md, DATABASE_POLICY.md,
  CODE_ROADMAP.md, PROJECT_STATE.md, QA_CHECKPOINT.md.

## 2026-11-30 — 1.2.4 RC (`ed839ca`, pushed by the owner)

Realtime order hub (Durable Object), per-admin unread badge, session-bound push tokens, payment confirmation,
Android notifier, desktop notifications. Migration 0010 (not applied until 2026-12-07).

## 2026-11-27 — 1.2.3 (`ff42ebf`, Worker `439d9497`)

Android Back for in-app layers, map picker fix, instant order refresh; Android 16 emulator QA.

## 2026-11-26 — 1.2.2 (`94ac876`, Worker `ae2ae8d6`, migration 0009)

Product variants and characteristics, checkout totals and courier tariff, admin lock/sign-out.

## 2026-11-25 — 1.2.0 / 1.2.1 (migrations 0007, 0008)

V1 storefront, branding, banners, payments, phone-code login, delivery fee.
