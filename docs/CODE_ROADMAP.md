# Code roadmap — where everything is

Navigation map, not a task list. Update only the rows you change. Line counts are approximate (2026-12-07).

## Repository

| Path | What |
|---|---|
| `apps/api` | Cloudflare Worker (Hono + Zod), the only backend. `src/index.ts` is the entry |
| `apps/admin` | Admin/courier web app (React 19 + Vite) → bundled into the Admin APK and the desktop app |
| `apps/customer` | Customer web app (React 19 + Vite) → bundled into the Customer APK |
| `apps/android` | Two Java WebView shells (`customer`, `admin`) + `shared` native code; Gradle |
| `apps/desktop` | Electron admin (macOS DMG / Windows EXE); loads the admin bundle |
| `packages/shared` | Zod schemas, money/variant helpers shared by API and apps (`src/index.ts`) |
| `packages/ui` | Design tokens, icons, storefront components, native bridge (`native.ts`), maps, formatting |
| `scripts/deploy` | `predeploy.mjs` (deploy gate), `verify-production.mjs`, `rollback.mjs` |
| `scripts/v1`, `scripts/ui-qa`, `scripts/android-qa`, `scripts/deploy-qa` | API, browser, emulator and production-read-only QA |
| `apps/mobile` | dead Expo folder — not a workspace, never use |

## Backend (`apps/api/src`)

| File | Responsibility | Routes |
|---|---|---|
| `index.ts` (446) | app setup, CORS, error mapping, realtime publish hook, admin login/session middleware, catalog/admin CRUD, orders, checkout, reports, images | `/admin/login`, `/admin/me`, `/admin/logout`, `/admin/products*`, `/admin/categories*`, `/admin/orders*`, `/admin/settings`, `/admin/users`, `/admin/reports*`, `/admin/images`, `/categories`, `/products*`, `/orders*`, `/images/:key`, `/settings` |
| `health.ts` | `GET /health`: version, commit, deployment id/time, DB + schema (`REQUIRED_MIGRATION`), config revision | `/health` |
| `build-info.ts` | build identity (stamped in CI by predeploy) | — |
| `lib.ts` | `Bindings`, `fail`, `parse`, `sha256`, settings helpers, audit, rate limits, store location | — |
| `password.ts` | PBKDF2 password hashing/verification, tokens | — |
| `customers.ts` | customer auth (password, phone/email OTP, Telegram), customer orders, customer push token | `/auth/*`, `/customer/*` |
| `staff.ts` | own password, user management, notifications, admin push token, audit, integrations, reviews | `/admin/password`, `/admin/users/:id*`, `/admin/notifications`, `/admin/push-token`, `/admin/audit`, `/admin/integrations*`, `/admin/reviews*` |
| `payments.ts` | checkout options, delivery fee, payment ledger, Payme/Click, payment confirmation | `/admin/orders/:id/payment*`, `/admin/payment-settings`, `/payments/payme`, Click |
| `delivery.ts` | couriers, delivery state machine | `/admin/couriers`, `/courier/deliveries*` |
| `storefront.ts` | server-driven storefront config (brand, store, banners, checkout, `features`, `maintenance`, `revision` + ETag), branding/banner admin, store route | `/storefront`, `/store/route`, `/admin/branding*`, `/admin/banners*`, `/admin/store` |
| `sync.ts` | dashboard sync counters (pending / unread / awaiting payment), mark order viewed | `/admin/sync`, `/admin/orders/:id/view` |
| `realtime.ts` | `OrderHub` Durable Object (hibernating WebSockets), `publishSync` | `/admin/realtime` |
| `push.ts` | notifications + FCM HTTP v1 sending, per-device delivery records | — |
| `catalog.ts` | product queries, variants, stock SQL | — |
| `otp.ts`, `email.ts`, `telegram.ts`, `routing.ts`, `secrets.ts`, `lifecycle.ts` | OTP, Resend, Telegram login, ORS routes, encrypted integration secrets, order lifecycle | — |

## Database

- Migrations: `apps/api/migrations/0001…0010` (lock: `apps/api/migrations.lock.json`). Policy:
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
| Push | Android `FcmService.java`/`Push.java` → admin `push-register.ts` → `POST /admin/push-token` (bound to session) → `push.ts` `pushTo` (needs `FCM_SERVICE_ACCOUNT`; not configured in production) |
| Images | `POST /admin/images` → R2 `IMAGES` → `GET /images/:key` |
| Remote config | `GET /storefront` (customer `storefront.tsx` caches it for offline start; ETag/304) + `/settings`; owner edits via `/admin/branding`, `/admin/banners`, `/admin/settings`, `/admin/payment-settings` |
| Realtime | admin `live.ts` WebSocket `/admin/realtime` (token as subprotocol) → `OrderHub` |

## Bindings (production)

`DB` (D1 fayz-market), `IMAGES` (R2 fayz-market-images), `HUB` (OrderHub DO), `CF_VERSION_METADATA`, vars
`ENVIRONMENT`, `APP_ORIGIN`, `PUBLIC_BASE_URL`; secrets `BOOTSTRAP_SECRET`, `INTEGRATIONS_MASTER_KEY`. Configs:
`/wrangler.toml` (Workers Builds), `apps/api/wrangler.toml` (local + `[env.production]`), `apps/api/wrangler.staging.toml`.

## Clients

| App | Entry | Notes |
|---|---|---|
| Customer | `apps/customer/src/main.tsx` | `storefront.tsx`, `product.tsx`, `address.tsx` (map picker), `order-history.ts` |
| Admin | `apps/admin/src/main.tsx` | `live.ts` (realtime + sync), `courier.tsx`, `expansion.tsx`, `storefront-admin.tsx`, `variants.tsx`, `notification-settings.tsx`, `push-register.ts` |
| Android | `apps/android/shared/java/uz/fayzmarket/app/MainActivity.java` | WebView, `OriginPolicy`, `Notifier`, `Biometrics`, `CaptureProvider`; flavors push/nopush in `admin`/`customer` |
| Desktop | `apps/desktop/main.cjs`, `preload.cjs`, `bridge-policy.cjs` | `api-url.json` |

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
| Production (read-only) | `node scripts/deploy/verify-production.mjs` |

## Build and deploy

`scripts/build-apks.sh` (`npm run build:apks`), `apps/desktop` electron-builder, deploy: [DEPLOYMENT.md](DEPLOYMENT.md).
