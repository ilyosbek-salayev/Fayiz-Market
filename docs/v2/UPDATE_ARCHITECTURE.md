# Update architecture — what reaches installed apps

Per-platform mechanics: [AUTOMATIC_UPDATES.md](../AUTOMATIC_UPDATES.md). This file is the decision table for V2.0
planning.

## Reaches every installed app after a Worker deploy (no native build)

- API behaviour, validation, prices, stock, delivery fees, payment options, order rules.
- Server-driven data: brand, banners, texts, About us, theme default, `feature_*` flags, maintenance notice
  (`GET /storefront`, settings). Old APKs ignore fields they do not know.
- iPhone **Customer PWA** `/app/` and **Admin PWA** `/admin-app/` interfaces (rebuilt by the deploy gate; new UI on
  the next open).

## Needs a new signed native build (Worker deploy does NOT deliver it)

| Change | Android | iOS | Desktop |
|---|---|---|---|
| Any React UI change in Customer/Admin apps | new APK (bundled WebView assets; Play forbids downloading code) | new IPA (BLOCKED: no Apple team) | new EXE/DMG |
| Native permissions, push, GPS, biometrics, deep links | new APK | new IPA | new installer |
| How users get it | Admin: in-app notice + `/downloads/…apk`; Customer: manual APK or Play auto-update (after listing) | TestFlight/App Store (BLOCKED) | manual installer (unsigned → no auto-updater) |

Rules: `versionName` stays 1.2.4, `versionCode` +1 per distributed Android build, same signing certificate.

## Phase 03 release (2026-12-13)

Customer APK **versionCode 15** (versionName 1.2.4, same certificate `93f0f845…`) carries the Customer Experience
2.0 UI. Installed customer APKs (≤ 14) keep the old interface until the user installs 15 (sideload link or, after
listing, Google Play); the iPhone Customer PWA gets it from the Worker deploy. The API additions (`/products`
filters, `items[].slug`) are additive: old apps ignore them. Admin APK stays versionCode 14 (unchanged app).

## Consequences for V2.0 planning

1. UI-heavy phases (03, 04, 05, 07) need a native release train for Android users; plan one APK per phase, not per
   change. The PWAs get the change immediately.
2. Ship new UI **dark** behind `feature_*` flags so one APK can contain work that is switched on later by the server.
3. Keep the API backward compatible: installed versionCodes 11–14 must keep working.
4. Desktop auto-update and iOS distribution remain BLOCKED until the owner decides on paid signing
   (Apple Developer Program, Windows code-signing certificate).
