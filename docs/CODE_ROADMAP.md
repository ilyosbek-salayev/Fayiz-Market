# Code roadmap — where everything is

Navigation map, not a task list. Update only the rows you change. Line counts are approximate (2026-12-07).

## Repository

| Path | What |
|---|---|
| `apps/api` | Cloudflare Worker (Hono + Zod), the only backend. `src/index.ts` is the entry |
| `apps/admin` | Admin/courier web app (React 19 + Vite) → bundled into the Admin APK, the desktop app and the iPhone **Admin PWA** (`/admin-app/`) |
| `apps/customer` | Customer web app (React 19 + Vite) → bundled into the Customer APK |
| `apps/android` | Two Java WebView shells (`customer`, `admin`) + `shared` native code; Gradle |
| `apps/desktop` | Electron admin (macOS DMG / Windows EXE); loads the admin bundle |
| `apps/ios` | iPhone apps — `FayzMarket.xcodeproj`: targets **FayzCustomer** (`uz.fayzmarket.customer`) and **FayzAdmin** (`uz.fayzmarket.admin`) sharing `Shared/` (shell, scheme handler, bridge, QA overrides in `AppRuntime.swift`, DEBUG only); per-target `AppConfig.swift`, icons, privacy manifest. Formerly: iPhone customer app: SwiftUI + WKWebView shell around the customer bundle (`FayzCustomer.xcodeproj`, `scripts/build-ios.sh`; App Store checklist [IOS_APP_STORE.md](IOS_APP_STORE.md)) |
| `packages/shared` | Zod schemas, money/variant helpers shared by API and apps (`src/index.ts`) |
| `packages/ui` | Design tokens, icons, storefront components, native bridge (`native.ts`), maps, formatting |
| `scripts/deploy` | `predeploy.mjs` (deploy gate; who may run it: `gate.mjs`, proof: `gate-check.mjs`), `verify-production.mjs`, `rollback.mjs` (`--only-if-live-commit`) |
| `scripts/release/build-manifest.mjs` | writes `artifacts/metadata/BUILD_MANIFEST.json` + `SHA256SUMS.txt` |
| `scripts/build-ios.sh`, `scripts/package-desktop.sh`, `scripts/build-apks.sh` | installers → `dist/{iPhone,macOS+Windows,Android}`, technical output → `artifacts/` |
| `scripts/v1`, `scripts/ui-qa`, `scripts/android-qa`, `scripts/deploy-qa` | API, browser, emulator and production-read-only QA |
| `apps/mobile` | dead Expo folder — not a workspace, never use |

## Backend (`apps/api/src`)

| File | Responsibility | Routes |
|---|---|---|
| `index.ts` (~90) | app setup only: body limit, realtime publish hook, CORS, managed secrets, micro cache, error handler, then route groups in a **fixed order** (admin auth before every other `/admin` route) | — |
| `errors.ts` | JSON error contract (Zod, HTTPException, D1 busy, SQL trigger codes) | — |
| `catalog-public.ts` | public catalogue reads; search with literal `%`/`_` | `/settings`, `/categories`, `/products*`, `/p/:slug`, `/images/:key` |
| `commerce.ts` (Phase 08) | Commerce Engine: policy, live promotions, quote + signature, order snapshot, points account, product labels. Arithmetic: `packages/shared/src/pricing.ts`; lines: `cart-lines.ts` | `POST /pricing/quote`, `/promotions`, `/customer/loyalty` (flags `promotions`, `loyalty`) |
| `commerce-admin.ts` (Phase 08) | promotions CRUD + state + preview, policy, customer points, partial returns, figures | `/admin/promotions*`, `/admin/commerce/*`, `/admin/loyalty/customers/:id*`, `POST /admin/orders/:id/returns` |
| `crm.ts` (Phase 09) | CRM: rights (`needCap`, `crmGate`), list/card/history, segments policy, notes, cases, consent text and journal, campaign candidates (no sender). Segment rules: `packages/shared/src/segments.ts` | `/admin/crm/*`, `/customer/marketing` (flag `crm`) |
| `inventory.ts` (Phase 10) | Warehouse: rights, units, journal, codes, receipts, counts, damage, goods returned, import plan, reservation expiry, reconciliation. Stock changes in D1 triggers (0009, 0014). Manual refund cancellation guard 0020, test `node scripts/v1/inv-001-verify.mjs` | `/admin/inventory/*` (flag `inventory`); used by `orders.ts`, `admin-catalog.ts` |
| `finance.ts` (Phase 11) | Money report, read only: events of `payments`, `payment_transactions`, `order_returns`, refunds. Rules: docs/v2/MONEY_REPORT_RULES.md | `/admin/finance/*` (flag `finance`, owner) |
| `search.ts` (Phase 12) | Word folding, synonyms, typos, ranking, index refresh, similar products. docs/v2/SEARCH.md | `/products?q=`, `/search/options`, `/products/:slug/related` (flag `smart_search`) |
| `case-messages.ts` (Phase 12) | Customer ↔ shop messages in a CRM case. docs/v2/MESSAGES_AND_NOTICES.md | `/customer/cases*`, `/admin/crm/cases/:id/messages` (flag `chat`, needs `crm`) |
| `notices.ts` (Phase 12) | Notification centre lists and read state; rows and event keys are written in `push.ts` | `/customer/notices*`, `/admin/notifications/feed`, `/read` (flag `notification_center`) |
| `security.ts` (Phase 13) | Staff two-step sign-in, recovery codes, sessions, `requireFresh`. docs/v2/ACCOUNT_SECURITY.md | `/admin/security*`, `/admin/login/mfa` (flag `admin_2fa`), `/admin/recover` (flag `owner_recovery`) |
| `payments-overview.ts` (Phase 13) | States of payment methods and the cases a person must check. docs/v2/PAYMENT_PROVIDERS.md | `/admin/payments/overview`, `/reviews*` (flag `online_payments`, owner) |
| `scripts/ops/measure/` (Phase 14) | Local Worker that counts rows, R2 and Durable Object calls; `operations.mjs` (cost per operation), `compare.mjs` (old and new code, same answers). `scripts/ops/resource-model.mjs` → docs/v2/RESOURCE_MODEL.md | — |
| `orders.ts` | idempotent checkout + abuse guard, customer order view | `POST /orders`, `/orders/:id` |
| `abuse.ts` | order rate limits without D1 writes: in-isolate window + Workers Rate Limiting bindings `ORDER_PHONE_LIMITER`/`ORDER_IP_LIMITER` | — |
| `admin-auth.ts` | staff login/bootstrap, employee recovery completion, `requireAdmin`, `confineCourier`, `courierOnly`, staff accounts | `/admin/login`, `/admin/bootstrap`, `/admin/realtime`, `/admin/logout`, `/admin/me`, `/admin/users` |
| `admin-catalog.ts` | products, categories, stock, image upload; Phase 04.1 list `q`/`filter`/`sort`, bulk show/hide/featured, quick price (`LOW_STOCK = 5`) | `/admin/products*` (incl. `/admin/products/bulk`, `/admin/products/:id/price`), `/admin/categories*`, `/admin/images` |
| `maps.ts` (Phase 05) | Fayz Map Engine delivery from R2 `maps/v1/` (manifest, tiles via `packages/shared/src/pmtiles.ts`, files with Range), `/storefront.maps` | `/maps/v1/*` (flag `map_engine`) |
| `navigation.ts` (Phase 06) | Navigation server side: courier nav config, transport profiles, closures + reports (R2 `nav/overlay.json`, `nav/reports.json`), route sync (R2 `nav/routes/<id>.json`, validated by `packages/shared/src/nav/routesync.ts`), customer `tracking.route`; routing itself runs on the device (`packages/shared/src/nav/*`, `packages/ui/src/nav-worker.ts`, `navigation.tsx`) | `/courier/nav/*`, `/courier/deliveries/:id/route-sync`, `/admin/nav/*` (flags `navigation`, `road_closures`, `route_sync`) |
| `live.ts` + `live-hub.ts` (Phase 07) | Live delivery: per-delivery session in the OrderHub class (`live:<orderId>`), courier WebSocket publisher, single-use subscriber tickets, dispatcher summary, availability, multi-stop order, Android `live-fix`; lifecycle hooks end/revoke sessions | `/live/courier/:id`, `/live/watch/:id`, `/orders/:id/live-ticket`, `/admin/orders/:id/live-ticket`, `/admin/live/couriers`, `/courier/availability`, `/courier/stops`, `/admin/couriers/:id/stops`, `/courier/deliveries/:id/live-fix` (flags `live_delivery`, `courier_management`, `multi_stop_delivery`, `background_location`) |
| `admin-orders.ts` | orders (Phase 04.1: `q`, `sort=oldest`), status, delivery fee, manual payments, reports (`today`, `inventory.low/out`), shop settings | `/admin/orders*`, `/admin/reports/summary`, `/admin/settings` |
| `features.ts` | feature flag registry (`FEATURES`), `requireFeature()`, unfinished modules cannot be enabled | `/admin/features`, `/admin/features/:key` |
| `totp.ts` | 2FA/recovery-code library (not wired; Phase 13) | — |
| `http.ts` | `ctxOf`, pagination, owner guard of moved routes | — |
| `health.ts` | `GET /health`: version, commit, deployment id/time, DB + schema (`REQUIRED_MIGRATION`), config revision | `/health` |
| `build-info.ts` | build identity (stamped in CI by predeploy) | — |
| `lib.ts` | `Bindings`, `fail`, `parse`, `sha256`, settings helpers, audit, rate limits, store location | — |
| `password.ts` | PBKDF2 password hashing/verification, tokens | — |
| `customers.ts` | customer auth (password, phone/email OTP, Telegram), customer orders, customer push token | `/auth/*`, `/customer/*` |
| `staff.ts` | own password, owner-confirmed reset codes, user management, notifications, admin push token, audit, integrations, reviews | `/admin/password`, `/admin/users/:id*`, `/admin/notifications`, `/admin/push-token`, `/admin/audit`, `/admin/integrations*`, `/admin/reviews*` |
| `payments.ts` | checkout options, delivery fee, payment ledger, Payme/Click, payment confirmation | `/admin/orders/:id/payment*`, `/admin/payment-settings`, `/payments/payme`, Click |
| `delivery.ts` | couriers, delivery state machine, active courier's saved route version from `navigation.ts` | `/admin/couriers`, `/courier/deliveries*` |
| `storefront.ts` | server-driven storefront config (brand, store, banners, checkout, `features` filtered through known module readiness/dependencies, `maintenance`, `theme.default`, `texts`, `about`, `revision` + ETag), branding/banner admin, store route |
| `about.ts` | «Biz haqimizda»: settings `about_*` + `about_links` (JSON), https/platform-host validation, public view (no empty/inactive items) | `/admin/about` (GET staff, PUT owner) | `/storefront`, `/store/route`, `/admin/branding*`, `/admin/banners*`, `/admin/store` |
| `analytics.ts` | business analytics: ingest (whitelist, dedupe by seq, daily aggregates), order link, dashboard queries, live, settings, retention — [ANALYTICS_ARCHITECTURE.md](ANALYTICS_ARCHITECTURE.md) | `POST /analytics/events`, `/admin/analytics`, `/admin/analytics/live`, `/admin/analytics/settings` |
| `microcache.ts` | 15 s per-isolate cache of public catalogue GETs (`/storefront`, `/categories`, `/settings`, `/products`), cleared by any write — D1 overload fix ([PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md)) | — |
| `releases.ts` | Android Admin update notice (versionCode, https URL, SHA-256), owner-only write; signed APK downloads from R2 `releases/` | `/admin/app-release`, `/downloads/:file` |
| `legal.ts` | public privacy policy and account-deletion page (store requirement), contacts from settings | `/privacy`, `/account-deletion` |
| `webpush.ts` | Admin PWA Web Push: VAPID (secret `WEB_PUSH_VAPID_JWK`), aes128gcm, push-service allowlist, subscriptions in `push_tokens` (`platform='webpush'`), per-admin badge, self test | `/admin/web-push` (POST/DELETE), `/admin/web-push/key`, `/admin/web-push/test` |
| `sync.ts` | dashboard sync counters (pending / unread / awaiting payment), mark order viewed | `/admin/sync`, `/admin/orders/:id/view` |
| `realtime.ts` | `OrderHub` Durable Object (hibernating WebSockets), `publishSync` | `/admin/realtime` |
| `push.ts` | notifications + FCM HTTP v1 sending, per-device delivery records | — |
| `catalog.ts` | product queries, variants, stock SQL | — |
| `otp.ts`, `email.ts`, `telegram.ts`, `routing.ts`, `secrets.ts`, `lifecycle.ts` | OTP, Resend, Telegram login, ORS routes, encrypted integration secrets, order lifecycle | — |

## Database

- Migrations: `apps/api/migrations/0001…0014` (0011 = analytics_sessions/visitors/daily/orders; 0012 = Phase 08 commerce: `commerce_policy`, `promotions`, `promotion_history`, `promotion_redemptions`, `order_pricing`, `loyalty_ledger`, `order_returns`, `order_return_items`; 0013 = Phase 09 CRM: `crm_policy`, `crm_access`, `consent_texts`, `marketing_consents`, `marketing_queue`, `crm_notes`, `crm_cases`, `crm_case_events` ; 0014 = Phase 10 inventory: `stock_movements`, `stock_reservations`, `stock_items`, `stock_barcodes`, `suppliers`, `stock_receipts(_items)`, `stock_counts`, `stock_count_items`, `inventory_policy`, `inventory_access` — **0012–0014 not applied in production**) (lock: `apps/api/migrations.lock.json`). Policy:
  [DATABASE_POLICY.md](DATABASE_POLICY.md).
- Tables (production, 2026-12-07): `admins`, `sessions`, `login_attempts`, `customers`, `customer_sessions`,
  `otp_codes`, `email_codes`, `telegram_auth_replays`, `categories`, `products`, `product_images`, `product_variants`,
  `product_reviews`, `inventory_adjustments`, `orders`, `order_items`, `order_events`, `order_views` (0010),
  `payments`, `payment_transactions`, `deliveries`, `delivery_locations`, `courier_ratings`, `notifications`,
  `push_tokens` (+`session_hash` 0010), `push_deliveries` (0010), `settings`, `banners`, `brand_logo_history`,
  `integration_secrets`, `audit_log`, `rate_limits`, `d1_migrations`.

## Flows

| Flow | Path through the code |
|---|---|
| Admin auth | admin `main.tsx` login → `POST /admin/login` (index.ts; lower-cased email, 5 tries/15 min per email, 30/15 min per IP) → random token, SHA-256 in `sessions` (7 days) → `requireAdmin` + `confineCourier` middleware on `/admin/*`; biometric unlock stores the token in Android keystore (`Biometrics.java`) |
| Customer auth | `apps/customer/src/account.tsx` → `/auth/*` (customers.ts) → `customer_sessions` |
| Orders | customer checkout → `POST /orders` (index.ts, stock + price checks in SQL triggers) → `order_events` → `publishSync` (realtime.ts) + `notify` (push.ts) → admin `live.ts` refresh, `/admin/sync` badges |
| Payments | `payments.ts` ledger; delivery status is not payment; confirmation by staff or provider callback |
| Push | Android shared `FcmService.java`/`Push.java` → `packages/ui/src/push-register.ts` → `POST /admin/push-token` or `POST /customer/push-token` (bound to session, `previousToken` retired) → `push.ts` `pushTo` (`FCM_SERVICE_ACCOUNT` production secret since 2026-12-07; per-device dedupe in `push_deliveries`, dead tokens deleted). Web Push: `notify()` also calls `webpush.ts` `webPushTo` for PWA subscriptions (FCM never selects `platform='webpush'`) → `sw.js` shows the notification, sets the badge, tap → `/admin-app/index.html?order=ID` |
| Images | `POST /admin/images` → R2 `IMAGES` → `GET /images/:key` |
| Remote config | `GET /storefront` (customer `storefront.tsx`: localStorage cache = offline fallback, refresh on start + every foreground, ETag/304 via WebView HTTP cache) + `/settings`; settings keys: `feature_*`, `maintenance_mode`/`maintenance_message` (blocks ordering, banner), `theme_default` (until the customer picks a theme), `text_home_notice`; owner edits via `/admin/branding`, `/admin/banners`, `/admin/about`, `/admin/settings`, `/admin/payment-settings` |
| About us | admin `about-admin.tsx` (Sozlamalar) → `PUT /admin/about` → settings → `/storefront.about` → customer `about.tsx` (Profil → Biz haqimizda); links open via `FayzNative.openExternal` (Android intent / iOS `UIApplication.open` → Telegram/Instagram app or browser); icons `packages/ui/src/social.tsx` |
| Realtime | admin `live.ts` WebSocket `/admin/realtime` (token as subprotocol) → `OrderHub` |

## Bindings (production)

`DB` (D1 fayz-market), `IMAGES` (R2 fayz-market-images), `HUB` (OrderHub DO), `ORDER_PHONE_LIMITER`/`ORDER_IP_LIMITER` (Rate Limiting, namespaces 1001/1002; staging 2001/2002), `CF_VERSION_METADATA`, vars
`ENVIRONMENT`, `APP_ORIGIN`, `PUBLIC_BASE_URL`; secrets `BOOTSTRAP_SECRET`, `INTEGRATIONS_MASTER_KEY`, `FCM_SERVICE_ACCOUNT`. Configs:
`/wrangler.toml` (Workers Builds), `apps/api/wrangler.toml` (local + `[env.production]`), `apps/api/wrangler.staging.toml`.

## Clients

| App | Entry | Notes |
|---|---|---|
| Customer | `apps/customer/src/main.tsx` | `session-store.ts` (per-account storage), `storefront.tsx`, `product.tsx`, `address.tsx` (map picker), `order-history.ts`, `analytics.ts` (events, opt-out); account deletion + Maxfiylik in Profil. Phase 03: `ux.tsx` (sort/filter sheets, active filters, search panel, favourites, photo viewer, quantity picker, order sheet + timeline, notices, offline bar, language picker, promo slot), `commerce.tsx` (Phase 08: quote, promo code, points, breakdown), `marketing.tsx` (Phase 09: own marketing consent), `prefs.ts` (favourites, search history, catalogue cache, notice log, filter params) |
| Localisation | `packages/ui/src/i18n.ts` (`t()`, uz source keys, ru plurals, Tashkent time, `formatMoney`), `packages/ui/src/i18n-ru.ts` | customer app fully uz/ru (`fayz_lang`, reload on switch); admin still Uzbek; server messages translated by text |
| Icon hints | `packages/ui/src/hint.tsx` (`HintButton`, `useHint`; 2 s hover, long-press without click, focus/Escape), `.hint-bubble` + `.glass` in `tokens.css` | Phase 04 |
| Admin | `apps/admin/src/main.tsx` + `admin-ops.tsx` (Phase 04.1 tools) + `csv.ts` (Phase 04: glass top card, phone bottom bar Panel/Buyurtmalar/Kuryer/Xodimlar by role, «Barcha boʻlimlar» sheet = former sidebar, desktop icon rail; views `couriers`, `staff`), `commerce-admin.tsx` (Phase 08 «Aksiyalar», order breakdown, returns), `crm-admin.tsx` (Phase 09 «Mijozlar»), `inventory-admin.tsx` + `xlsx.ts` (Phase 10 «Ombor»), `finance-admin.tsx` (Phase 11 «Savdo va tushum»), `admin-v2.tsx` (DashboardOverview, CouriersView, SettingsIndex, NotificationsModal) | `analytics.tsx` («Analitika»), `app-update.tsx` (update banner, release + maintenance panels), `live.ts` (realtime + sync), `courier.tsx`, `expansion.tsx`, `storefront-admin.tsx`, `variants.tsx`, `notification-settings.tsx`, `push-register.ts` |
| Android | `apps/android/shared/java/uz/fayzmarket/app/MainActivity.java` | WebView, `LocationConsent` (foreground app permission + device settings consent for both shells), `OriginPolicy`, `Notifier`, `Biometrics`, `CaptureProvider`; flavors push/nopush in `admin`/`customer` |
| Customer PWA (iPhone) | `apps/customer/public/{sw.js,manifest.webmanifest,offline.html,pwa/*}`; `main.tsx` (`/app/` → API = origin, SW registration) | built by `scripts/build-pwa.mjs` → `build/pwa/app` → `/app/`; guide [IPHONE_PWA_GUIDE.md](IPHONE_PWA_GUIDE.md) |
| Admin PWA (iPhone) | `apps/admin/src/pwa.ts` (token persistence, SW registration, Web Push, badge, `?order=` deep link), `apps/admin/public/{sw.js,manifest.webmanifest,offline.html,pwa/*}` | built by `scripts/build-pwa.mjs` → `build/pwa` (+ `_headers` CSP) → Workers Static Assets `/admin-app/`; guide [IPHONE_PWA_GUIDE.md](IPHONE_PWA_GUIDE.md) |
| Desktop | `apps/desktop/main.cjs`, `preload.cjs`, `bridge-policy.cjs` | `api-url.json`; same admin bundle (About panel included) |
| iPhone (customer) | `apps/ios/FayzCustomer/FayzCustomerApp.swift` | `WebViewController.swift` (bridge, links, location), `AppSchemeHandler.swift` (fayzapp://app: bundle + API proxy), `AppConfig.swift` (production URL); bundle id `uz.fayzmarket.customer`; no iOS admin target |

## Tests

| Scope | Command |
|---|---|
| Typecheck | `npm run typecheck` |
| Unit (API, shared, UI, config drift, migration lock) | `npx vitest run` |
| API 1.2.4 (realtime, badge, push, payments) | `node scripts/v1/v124-verify.mjs` (isolated local Worker) |
| Storefront / providers | `node scripts/v1/storefront-verify.mjs` |
| Real-device fixes API | `node scripts/v1/real-device-fixes-verify.mjs` |
| Integration (CI) | `node scripts/integration.mjs` against `wrangler dev` |
| Browser UI | `node scripts/ui-qa/v124-ui.mjs`, `scripts/ui-qa/real-device-fixes-ui.mjs` |
| Android emulator | `scripts/android-qa/qa.sh regression` (docs/v1/QA_ANDROID.md) |
| Android foreground location consent (JVM, fake Android boundaries) | `JAVA_HOME=<JDK> bash scripts/codex-audit/location-consent-test.sh` (includes origin regression; runtime limitations in QA_CHECKPOINT) |
| About us API (local) | `node scripts/v1/about-verify.mjs` |
| Analytics + account deletion + legal pages (local) | `node scripts/v1/analytics-verify.mjs` |
| Analytics UI (customer PWA → admin, local) | `node scripts/build-pwa.mjs && node scripts/ui-qa/analytics-ui.mjs` |
| Web Push (local, mock push service) | `node scripts/v1/webpush-verify.mjs` |
| Customer PWA UI (local, Chrome 390 px) | `node scripts/build-pwa.mjs && node scripts/ui-qa/customer-pwa-ui.mjs` |
| Admin PWA UI (local, Chrome 390 px) | `node scripts/build-pwa.mjs && node scripts/ui-qa/admin-pwa-ui.mjs` |
| Admin PWA production (read-only) | `node scripts/ui-qa/admin-pwa-production.mjs <png>` |
| About us UI (local, Chrome) | `npm run build:admin && npm run build:customer && node scripts/ui-qa/about-ui.mjs` |
| Android upgrade (emulator) | `scripts/android-qa/qa.sh emulator start` then `node scripts/android-qa/upgrade.mjs <dir with *-debug.apk>` |
| Production (read-only) | `node scripts/deploy/verify-production.mjs` |
| Android API 36 behaviour (emulator) | `scripts/android-qa/qa.sh emulator start && node scripts/android-qa/target36-check.mjs` |
| Full UI/UX audit (local) | `node scripts/build-pwa.mjs && node scripts/ui-qa/full-audit.mjs && node scripts/ui-qa/audit-sheets.mjs` |
| Order burst / idempotency (staging) | `LT_BASE=<staging> node scripts/load/stock-race.mjs 150` |
| Load test (staging only) | `LT_BASE=<staging> LT_TOKEN_FILE=<file> node scripts/load/loadtest.mjs 50,100,250,500,1000` |
| Web delivery address (local HTTPS, browser permission, pin and text fallback) | `node scripts/build-pwa.mjs && node scripts/ui-qa/checkout-location.mjs` |
| Courier navigation (local Khorezm map package, simulated GPS, both legs, tracking and fallbacks) | `node scripts/build-pwa.mjs && node scripts/ui-qa/courier-navigation.mjs` |
| Customer v2 UI (filters, search, favourites, cart, offline checkout, orders, ru, 320–820 px) | `node scripts/build-pwa.mjs && node scripts/ui-qa/customer-v2-ui.mjs` |
| Customer performance before/after | `node scripts/ui-qa/customer-perf.mjs <build/pwa> <label>` |
| Android customer update 14 → 15 (emulator) | `node scripts/android-qa/upgrade15-check.mjs <dir with build-14 customer-debug.apk>` |
| Customer-only APK build | `FAYZ_APPS=customer npm run build:apks` |
| Phase 04 admin/courier/customer UI (roles, hints, courier states, tracking states) | `node scripts/build-pwa.mjs && node scripts/ui-qa/phase04-ui.mjs` (`PHASE04_FAST=1` skips the 2-min stale-signal wait) |
| Phase 04.1 admin tools (search, filters, bulk + undo, quick price, duplicate, CSV, shortcuts, notification history, workspace) | `node scripts/v1/phase041-verify.mjs` (API) · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase041-ui.mjs` · `npx vitest run apps/admin/src/csv.test.ts` |
| Phase 05 Fayz Map Engine (flags, /maps/v1, PMTiles reader, delivery area) | `npx vitest run packages/shared/src/pmtiles.test.ts` · `node scripts/maps/publish.mjs --dry-run && node scripts/v1/phase05-verify.mjs` · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase05-ui.mjs` |
| Phase 06 Navigation Engine (graph, routing, restrictions, GPS, matching, ETA, overlay, route sync, flags) | `npx vitest run packages/shared/src/nav apps/api/src/features.test.ts` · `node scripts/maps/build-graph.mjs khorezm && node scripts/maps/validate-routes.mjs [--gh http://localhost:8989]` · `node scripts/maps/publish.mjs --dry-run && node scripts/v1/phase06-verify.mjs` · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase06-ui.mjs` |
| Phase 07 Live delivery (contract, WebSocket auth/isolation, open tracking sheet transitions and ETA visibility, lifecycle cleanup, dispatcher, multi-stop, background fix freshness and ordering on reconnect, calibration, notifications dedupe) | `npx vitest run packages/shared/src/nav apps/api/src/push-dedupe.test.ts` · `node scripts/maps/publish.mjs --dry-run && node scripts/v1/phase07-verify.mjs` · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase07-ui.mjs` |
| Phase 08 Commerce Engine (price, codes, points, returns, rollback) | `npx vitest run packages/shared/src/pricing.test.ts` · `node scripts/v1/phase08-verify.mjs` · `node scripts/v1/phase08-rollback.mjs` (previous Worker on the new schema) · staging only: `node scripts/v1/phase08-staging.mjs` · APKs on the emulator: `scripts/android-qa/phase08-emulator.mjs` (set-up in its header) · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase08-ui.mjs` |
| Phase 09 CRM (rights, net purchases, segments, consent, deletion, rollback) | `npx vitest run packages/shared/src/segments.test.ts apps/api/src/crm.test.ts` · `node scripts/v1/phase09-verify.mjs` · `ROLLBACK_COMMIT=<sha> node scripts/v1/phase09-rollback.mjs` · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase09-ui.mjs` |
| Phase 10 inventory (last unit, expiry, payment race, returns, import, journal, migration, rollback) | `npx vitest run apps/api/src/inventory.test.ts apps/admin/xlsx.test.ts` · `node scripts/v1/phase10-verify.mjs` · `ROLLBACK_COMMIT=<sha> node scripts/v1/phase10-rollback.mjs` · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase10-ui.mjs` |
| Phase 11 money report (events, days, refunds, export, rights, 08–11 chain) | `npx vitest run apps/api/src/finance.test.ts` · `node scripts/v1/phase11-verify.mjs` · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase11-ui.mjs` |
| Phase 12 search, messages, notices | `npx vitest run apps/api/src/search.test.ts` · `node scripts/v1/phase12-verify.mjs` · `node scripts/v1/phase12-rollback.mjs` · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase12-ui.mjs` |
| Phase 13 codes, staff security, Payme, Click | `npx vitest run apps/api/src/security.test.ts` · `node scripts/v1/phase13-verify.mjs` · `node scripts/v1/phase13-rollback.mjs` · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase13-ui.mjs` |
| Phase 14 reads, caches, signals, delivery | `node scripts/v1/phase14-verify.mjs` · `phase14-rollback.mjs` · `phase14-delivery.mjs` (30 real minutes; do not edit sources while it runs) · `phase14-android-rule.sh` · `node scripts/build-pwa.mjs && node scripts/ui-qa/phase14-ui.mjs` |
| Phase 15 release candidate | `node scripts/deploy/gate-check.mjs` · `node scripts/v1/phase15-verify.mjs` · `phase15-restore.mjs` · `COMPAT_OLD=<built live checkout> node scripts/ui-qa/phase15-compat.mjs` · `LIVE=<live checkout> node scripts/v1/phase15-steps.mjs` · `node scripts/ui-qa/phase15-session.mjs` · phone: `scripts/android-qa/phase15-a17.mjs` · `scripts/release/rc.sh <name>` |
| Order abuse protection (production rules, local) | `node scripts/v1/order-abuse-verify.mjs` |
| Phase 02: feature flags, literal search, contracts (local) | `node scripts/v1/phase02-verify.mjs` |
| Staging deploy + smoke (staging only) | `node scripts/deploy/staging.mjs` (`--dry-run`) |
| Cloudflare Free usage (read-only) | `node scripts/ops/cf-usage.mjs` · CPU on staging: `node scripts/ops/cpu-probe.mjs` |
| Backup + checksum + restore rehearsal | `bash scripts/ops/backup.sh` |
| Account move: snapshot + restore rehearsal | `scripts/migrate/export-source.sh` → `node scripts/migrate/rehearse-import.mjs <dir>` ([CLIENT_MIGRATION.md](CLIENT_MIGRATION.md)) |

## Build and deploy

`scripts/build-apks.sh` (`npm run build:apks`), Play bundle `scripts/release/build-play-aab.sh` (upload key in ~/FayzMarket-Private/signing), APK download `scripts/release/publish-apk.sh admin` ([GOOGLE_PLAY_RELEASE.md](GOOGLE_PLAY_RELEASE.md)), `scripts/build-ios.sh simulator|device|archive|ipa`, desktop:
`cd apps/desktop && VITE_API_URL=<prod> npm run prepare:web && npx electron-builder --mac dmg --arm64 -c.directories.output=<tmp outside the repo>`
(and `--win nsis --x64`; building inside the iCloud-synced repo breaks codesign), then `env -u VITE_API_URL npm run build:admin`
to restore the local bundle. Deploy: [DEPLOYMENT.md](DEPLOYMENT.md).

## Feature rollout

`node scripts/v1/activation-verify.mjs` uses a fresh local D1 to test independent search, internal notifications and dispatcher without feature preview.

## Release artifacts

V2 candidate evidence is under `artifacts/rc/2.0.0-rc1-f24b536/`. Check both download generations with `npx vitest run apps/api/src/releases.test.ts`.

`dist/` = installers only (rule: [PRODUCTION_RULES.md §10](PRODUCTION_RULES.md)): `dist/Android/FayzMarket-{Customer,Admin}-v2.0.0.apk`,
`dist/iPhone/FayzMarket-{Customer,Admin}-v2.0.0.ipa` (only when signed), `dist/Windows/FayzMarket-Admin-v2.0.0.exe`,
`dist/macOS/FayzMarket-Admin-v2.0.0.dmg`. Technical files (git-ignored `artifacts/`): `archives/ios/*.xcarchive`,
`archives/worker/`, `store/*.aab`, `metadata/BUILD_MANIFEST.json` + `SHA256SUMS.txt`, `reports/`. Private (outside the
repo): `~/FayzMarket-Private/{backups,credentials}`.
