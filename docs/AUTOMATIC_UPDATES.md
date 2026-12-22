# Automatic updates — per platform (audit 2026-12-09)

V2 targets 2.0.0; tracking by Git SHA, Worker version, Android versionCode, iOS build number, desktop file
SHA-256 ([PRODUCTION_RULES.md §1](PRODUCTION_RULES.md)). Server-driven data (prices, banners, texts, features,
maintenance, About, analytics switch) reaches every installed app without an update (`/storefront`, settings).

| Platform | How it updates | State |
|---|---|---|
| Backend (Worker + D1) | push `main` → Workers Builds → `predeploy.mjs` gate: typecheck, unit tests, migration safety check (destructive SQL refused), additive migrations applied when the build token has D1:Edit (otherwise the build stops safely and the migration is applied by hand per DATABASE_POLICY), PWA build → upload → GitHub Actions `verify-production.mjs` (health, schema, smoke). A failed step never uploads. | **PASS** (used today: `9901cf4` → `bdaa223b`) |
| iPhone Customer PWA `/app/` | network-first HTML + hashed assets; service worker `skipWaiting` only changes caching; the new interface appears on the next open — never a forced reload, so a cart or form in progress is not lost. Cart, profile and orders live in localStorage/server and survive updates. | **PASS** (automated, Chrome); real iPhone NOT TESTED |
| iPhone Admin PWA `/admin-app/` | same; session token kept in localStorage; Web Push key change → silent re-subscribe | **PASS** (automated); real iPhone NOT TESTED |
| Android Customer (sideloaded APK) | web UI is bundled inside the APK (Google Play forbids downloading executable code), so interface changes need a new APK; data and config update live. Installing a newer APK over the old one keeps data (same certificate). | PARTIAL — manual reinstall of new versionCodes |
| Android Customer (Google Play) | Play Store auto-update + **Play In-App Updates** (`StoreUpdates.java`, `com.google.android.play:app-update:2.1.0`): flexible flow, Google's own consent sheet, background download, installed when the app goes to the background; checked ≤ every 12 h; nothing happens for sideloaded installs | PARTIAL — built; works only for a Play-installed app (NOT TESTED until the app is on Play, internal testing track) |
| Android Admin (sideloaded) | **new:** owner publishes versionCode + https URL + SHA-256 in Sozlamalar → «Admin ilova yangilanishi»; every admin/courier APK with a lower versionCode shows «Ilovaning yangi versiyasi bor» → «Yuklab olish» opens the link; Android installs only after the user confirms and only if the signature matches the installed app. No silent install, no permission bypass. | V1 UI tested previously. V2 local API verified. Publish only after the compatible Worker is live. Download URL: `GET /downloads/FayzMarket-Admin-v2.0.0-<code>.apk` (R2 `releases/`, `X-Content-SHA256`), uploaded and checked by `scripts/release/publish-apk.sh admin`; the owner enters code + URL + SHA-256 in Sozlamalar |
| Windows Admin (EXE) | bundled admin UI; no auto-updater. The installer is **unsigned**, so an automatic updater cannot be made trustworthy (anyone controlling the download host could replace the code). | BLOCKED — needs a code-signing certificate (owner decision, paid) |
| macOS Admin (DMG) | bundled admin UI; ad-hoc signature, Gatekeeper rejects; Squirrel/electron-updater requires a Developer ID signed + notarized app | BLOCKED — needs Apple Developer ID (paid) |
| Native iOS targets | kept for App Store/TestFlight (TestFlight/App Store update automatically) | BLOCKED — Apple Developer Program |

## Compatibility rules for every update

- Never remove an endpoint or a response field a shipped APK uses; add fields (PRODUCTION_RULES §6).
- New features ship dark behind `feature_*` settings (`/storefront.features`) and are switched on in Admin.
- Admin sessions (7 days), customer sessions (30 days) and push subscriptions are in D1 — deploys never sign anyone
  out. Analytics, cart and addresses are on the device and untouched by updates.
- Old APKs ignore new `/storefront` fields; new APKs tolerate their absence (offline cache = last good config).

## When signing becomes available (desktop)

electron-builder `publish` to an HTTPS host the owner controls + `electron-updater`, with Windows Authenticode and
macOS Developer ID + notarization; update metadata (`latest.yml`, sha512) is verified by the updater and the
signature by the OS. Until then: give staff the new installer from `dist/` (SHA-256 in
`artifacts/metadata/SHA256SUMS.txt`), or use the Admin PWA in the browser, which updates itself.
