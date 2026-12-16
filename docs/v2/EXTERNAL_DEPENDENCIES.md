# External dependencies (2026-12-13)

Secrets are listed by **name only**; values live in Cloudflare secrets or encrypted `integration_secrets`.

## Services

| Service | Used for | Where | State in production | Paid? | Replaceable by own code? |
|---|---|---|---|---|---|
| Cloudflare Workers/D1/R2/DO | whole backend | `wrangler.toml` | live | Free plan | primary platform (keep) |
| Firebase Cloud Messaging (HTTP v1) | Android push when app closed | `push.ts`, secret `FCM_SERVICE_ACCOUNT` | server PASS, device NOT TESTED | free | no (OS requirement on Android) |
| Web Push (Apple/Google/Mozilla push services) | Admin PWA push | `webpush.ts`, `WEB_PUSH_VAPID_JWK` | server ready, device NOT TESTED | free | no (browser standard) |
| APNs | iOS native push | — | NOT IMPLEMENTED (BLOCKED: Apple Developer Program) | paid program | no |
| OpenFreeMap tiles | interactive maps (legacy engine) | `packages/ui/src/maps.tsx`, `tiles.openfreemap.org` | live while `map_engine` is off | free, no key | Phase 05: replaced by Fayz Map Engine V1 (own PMTiles in R2, `/maps/v1`); stays the default until the flag is activated — [FAYZ_MAP_ARCHITECTURE.md](FAYZ_MAP_ARCHITECTURE.md) |
| Geofabrik OSM extract | map data build (not runtime) | `scripts/maps/build-region.sh` | build time | free (ODbL) | — |
| OpenRouteService / Google Routes | courier route line | `routing.ts`, `ORS_API_KEY` / `GOOGLE_ROUTES_KEY` | not configured | free tier / paid | yes — Phase 06 |
| Eskiz.uz SMS | phone OTP | `otp.ts`, `ESKIZ_*` | not configured | paid per SMS | no (legally required SMS gateway) |
| Resend | email OTP | `email.ts`, `RESEND_API_KEY` | not configured | free tier | optional |
| Telegram Login | customer sign-in | `telegram.ts`, `TELEGRAM_BOT_TOKEN` | not configured | free | optional |
| Payme (Paycom) | online payment | `payments.ts`, `PAYME_KEY`/`PAYME_TEST_KEY` | code only, disabled | commission | no (licensed provider) |
| Click | online payment | `payments.ts`, `CLICK_SECRET_KEY` | code only, disabled | commission | no |
| Google Play In-App Updates | customer APK updates | `StoreUpdates.java` | only after Play listing | free | no |
| Fiscal (OFD / soliq) | receipts | — | NOT IMPLEMENTED; needs IKPU, package code, VAT per product ([PAYMENT_PROVIDERS.md](PAYMENT_PROVIDERS.md)) | — | legal requirement still to confirm (owner) |

## Runtime libraries (licences)

| Library | Licence | Notes |
|---|---|---|
| hono | MIT | API router |
| zod | MIT | validation (`packages/shared`) |
| react, react-dom 19 | MIT | both web apps |
| maplibre-gl | BSD-3-Clause | maps; keep its licence notice in the bundle |
| Fayz Map Engine data (OSM → PMTiles, search index), Noto Sans glyphs | ODbL 1.0, OFL 1.1 | see [MAP_DATA_LICENSES.md](MAP_DATA_LICENSES.md) |
| OpenStreetMap data (via OpenFreeMap / OpenMapTiles) | ODbL 1.0 + OpenMapTiles attribution | the map must show "© OpenMapTiles © OpenStreetMap" (present in UI) |
| openrouteservice | data © OSM, attribution required | attribution string in `routing.ts` |
| Electron / electron-builder | MIT | desktop |
| AndroidX, Play app-update 2.1.0 | Apache-2.0 / Play terms | Android |

`npm audit --omit=dev`: **0** runtime vulnerabilities. Dev/build tooling: 16 advisories (1 critical `cross-spawn`,
5 high incl. `wrangler`/`miniflare`, `electron-builder`, `tar`) — build machine only (backlog SEC-004).

## Personal data and Uzbekistan law

Existing analysis: [LEGAL_DATA_PROTECTION.md](../LEGAL_DATA_PROTECTION.md) (Law OʻRQ-547 "On personal data",
amendment OʻRQ-1125 / Art. 27¹ on localization). Personal data processed: customer name, phone, address and GPS pin,
order history; staff email/phone; courier location; analytics with random IDs only.
**Unresolved (flag before V2.0 production features):** (1) whether storage in Cloudflare's global network satisfies
the localization requirement for citizens' personal data — needs a lawyer; (2) registration with the personal-data
state register if required; (3) fiscal receipt obligations for online payments; (4) retention period for courier
GPS (Phase 07 must define one). Not legal advice; owner + lawyer decision.
