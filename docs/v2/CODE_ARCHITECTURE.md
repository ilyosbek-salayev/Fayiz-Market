# Code architecture and subsystem status (Phase 01 audit, 2026-12-13)

File-level navigation lives in [CODE_ROADMAP.md](../CODE_ROADMAP.md); this file records **real status**.
Status words: IMPLEMENTED (code + passing tests + production evidence), PARTIAL, NOT IMPLEMENTED, BROKEN,
DEPRECATED, BLOCKED (external dependency), UNVERIFIED (code exists, no evidence it works for real users).

## Shape

```
Customer: Android APK (Java WebView, apps/android/customer) ─┐
          iPhone PWA /app/ · iOS target (unsigned)            ├─ React 19 + Vite bundle (apps/customer, packages/ui)
Admin:    Android APK (apps/android/admin) · Electron         │
          (apps/desktop) · iPhone PWA /admin-app/             ├─ React 19 + Vite bundle (apps/admin, packages/ui)
                                                              ▼
                 Cloudflare Worker fayz-market-api (Hono + Zod, apps/api/src)
                   ├─ D1 fayz-market (SQLite, 11 migrations)      ├─ R2 fayz-market-images (private, via /images/:key)
                   ├─ Durable Object OrderHub (WebSocket hub)     └─ Static assets build/pwa (/app/, /admin-app/)
                 External: FCM HTTP v1, Web Push, OpenFreeMap tiles, ORS/Google routes (optional),
                           Eskiz SMS / Resend email / Telegram login (optional), Payme / Click (optional)
```

Shared code: `packages/shared` (Zod schemas, money/variants), `packages/ui` (tokens, storefront components, maps,
native bridge `native.ts`). `apps/mobile` is a dead Expo folder — **DEPRECATED**, not a workspace.

## Subsystem status

| Subsystem | Paths | Status | Evidence / note |
|---|---|---|---|
| Backend API | `apps/api/src/index.ts` (app setup + ordered route groups) + modules; Phase 02 split `index.ts` into `errors`, `catalog-public`, `orders`, `admin-auth`, `admin-catalog`, `admin-orders`, `http` (136 routes, order unchanged) | IMPLEMENTED | Phase 02 regression in TEST_BASELINE.md |
| Admin auth & sessions | `index.ts` login, `password.ts`, `sessions` | IMPLEMENTED | PBKDF2 100k, SHA-256 tokens, 5 tries/15 min; owner login in production 2026-12-07 |
| Authorization (RBAC) | `requireAdmin`, `confineCourier`, `courierOnly`, `ownerOnly` | IMPLEMENTED | all `/admin/*` routes registered after the middleware (checked 2026-12-13) |
| Customer accounts | `customers.ts`, `account.tsx` | PARTIAL / UNVERIFIED | password, phone OTP, email OTP, Telegram in code; **0 customers in production**, SMS/email providers not configured |
| Products, categories, variants | `index.ts`, `catalog.ts`, `variants.tsx` | IMPLEMENTED | 3 products, 4 categories in production |
| Cart | `apps/customer/src/main.tsx` (localStorage) | IMPLEMENTED | client-side; prices re-checked by server |
| Checkout (idempotent) | `POST /orders`, `existingOrderFor` | IMPLEMENTED | stock-race test on staging (150 parallel) |
| Order management | `/admin/orders*`, `lifecycle.ts`, `order_events` | IMPLEMENTED | 8 orders in production |
| Delivery & pickup | `delivery.ts`, `courier.tsx` | IMPLEMENTED (delivery), UNVERIFIED (courier GPS at scale) | 1 delivery row; courier location is last-position polling, not streaming |
| Map | `packages/ui/src/maps.tsx`, MapLibre + OpenFreeMap | IMPLEMENTED | store map, checkout pin, admin/courier maps |
| Routing | `routing.ts` (ORS or Google Routes) | PARTIAL | optional; no key in production (integration_secrets = 0) |
| GPS permissions | Android `MainActivity.java`, iOS `WebViewController.swift` | IMPLEMENTED (Android), UNVERIFIED (iOS device) | |
| Push (Android FCM) | `push.ts`, `FcmService.java` | PARTIAL | server PASS (validate-only); device receipt NOT TESTED |
| Web Push (Admin PWA) | `webpush.ts`, `apps/admin/public/sw.js` | PARTIAL | mock-service PASS; real iPhone NOT TESTED |
| Realtime dashboard | `realtime.ts` OrderHub (hibernating WS) | IMPLEMENTED | v124-verify PASS |
| Remote config / feature flags | `storefront.ts` (`features`, `maintenance`, `theme`, `texts`, `about`); registry + guard `features.ts` (Phase 02) | IMPLEMENTED | ETag/304; `/storefront.features` shape unchanged; unfinished V2.0 modules cannot be enabled |
| Abuse protection | `abuse.ts` (checkout), D1 `rate_limits` (login/OTP) | IMPLEMENTED (checkout), PARTIAL (others still D1) | `order-abuse-verify.mjs` 15/15 |
| Theme (light/dark) | `packages/ui/tokens.css`, `data-theme` | IMPLEMENTED | admin light/dark, customer yellow/black |
| Localization | `packages/ui/src/i18n.ts`, `i18n-ru.ts` | IMPLEMENTED (customer), PARTIAL (admin still Uzbek) | Phase 03: uz/ru, plural forms, Tashkent time; `apps/customer/i18n.test.ts` |
| Reviews & ratings | `staff.ts` reviews, `product_reviews`, `courier_ratings` | IMPLEMENTED | 4 reviews, 1 courier rating |
| Payments | `payments.ts` | PARTIAL | cash/terminal/bank transfer ledger live; Payme/Click code present, not enabled, never run against real provider |
| Analytics | `analytics.ts`, `apps/admin/src/analytics.tsx` | IMPLEMENTED | 83 checks PASS |
| Account deletion / legal pages | `legal.ts`, customer Profil | IMPLEMENTED | `/privacy`, `/account-deletion` |
| App update notices | `releases.ts`, `app-update.tsx`, `StoreUpdates.java` | IMPLEMENTED (admin sideload), BLOCKED (Play until listed) | |
| Android build | `apps/android`, `scripts/build-apks.sh` | IMPLEMENTED | CI builds APKs on every push; release signed with the **debug certificate** (customer Play AAB uses upload key) |
| iOS | `apps/ios/FayzMarket.xcodeproj` | BLOCKED | no Apple team/certificate; unsigned archives only |
| Desktop | `apps/desktop` (Electron) | PARTIAL | unsigned EXE / ad-hoc DMG, no auto-update |
| CI/CD | `.github/workflows/ci.yml`, Workers Builds, `scripts/deploy/*` | IMPLEMENTED | auto-rollback BLOCKED until `CLOUDFLARE_API_TOKEN` repo secret exists |
| Staging | `apps/api/wrangler.staging.toml` | IMPLEMENTED (manual deploy) | separate D1/R2/DO; same Cloudflare account (shares daily quota) |
