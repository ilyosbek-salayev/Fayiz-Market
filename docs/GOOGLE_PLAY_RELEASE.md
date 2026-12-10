# Google Play release — Fayz Market Customer only

The Admin app is **never** published on Google Play (sideloaded APK, PWA, desktop). Public release needs the
owner's explicit permission (PRODUCTION_RULES §2). Requirements checked 2026-12-09 against
support.google.com/googleplay/android-developer/answer/11926878 (target API) — re-check before submitting.

## Status

| Item | State |
|---|---|
| Application ID | `uz.fayzmarket.customer` (unchanged) |
| versionName / versionCode | 1.2.4 / **14** (13 = internal QA build, 12 = last sideloaded) |
| Target SDK | **36** (Play: new apps and updates must target API 36 since 2026-08-31). compileSdk 35 (android-36 platform not installed; no API-36 symbols used) |
| API-36 behaviour | edge-to-edge insets + keyboard (IME) padding, predictive-back opt-out (`enableOnBackInvokedCallback=false`), POST_NOTIFICATIONS asked once after the first order — EMULATOR PASS 12/12 (`scripts/android-qa/target36-check.mjs`, Android 16) |
| Upload key | created 2026-12-10 in `~/FayzMarket-Private/signing/` (mode 600; README there: roles, backup, handover). App signing key = Google (Play App Signing) |
| Signed AAB | **PASS** — `artifacts/store/google-play/FayzMarket-Customer-v1.2.4.aab`, signed with the upload key (SHA-256 `77:E9:B4:7C…27:2C`), verified by `scripts/release/build-play-aab.sh` (jarsigner + certificate match, no debug cert) |
| Account deletion | in app (Profil → Hisobni oʻchirish) + web page `/account-deletion` |
| Privacy policy | `/privacy` (contacts from Sozlamalar; set `support_email`) |
| Data safety / analytics disclosure | below + [ANALYTICS_PRIVACY.md](ANALYTICS_PRIVACY.md) |

## Signing (decision for the owner)

- Today every APK is signed with the **debug certificate** (`~/.android/debug.keystore`, SHA-256 `93f0f845…89851`).
  Google Play **rejects debug-signed bundles**.
- Play App Signing: Google keeps the *app signing key*; the owner keeps an *upload key* (lost upload key can be reset
  through Play support; the app signing key cannot be lost).
- Consequence: the Play build has a different signature than the sideloaded APK. Phones with the sideloaded
  Customer APK must **uninstall once and install from Play** (orders stay on the server; the customer signs in again).
  Sideloaded Admin APK is unaffected.
- Create the upload key only with the owner's OK (stored outside Git, never in iCloud Documents):
  ```
  keytool -genkeypair -v -keystore ~/FayzMarket-Private/signing/fayz-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
  ```
  then in `~/.gradle/gradle.properties`: `fayzUploadStoreFile=…/fayz-upload.jks`, `fayzUploadStorePassword=…`,
  `fayzUploadKeyAlias=upload`, `fayzUploadKeyPassword=…` and build:
  `cd apps/android && ./gradlew :customer:bundleRelease -PfayzPlay` → copy to the final AAB path.

## Developer account

- Personal account (created after 2023-11-13): **closed test with ≥ 12 testers for 14 consecutive days** before
  production access is granted; identity verification; a D-U-N-S number is not needed.
- Organization account: D-U-N-S number + organisation verification; no 12-tester rule.
- Only the account holder (the owner or the client) accepts terms and presses «Publish».

## Store listing (Uzbek)

- **Name:** Fayz Market
- **Short (≤80):** Aksessuarlar doʻkoni: tez buyurtma, yetkazib berish va doʻkondan olib ketish.
- **Full:** Fayz Market — sevimli aksessuarlaringizni bir necha bosishda buyurtma qiling. Katalog va qidiruv,
  mahsulot variantlari (rang, oʻlcham), savat, yetkazib berish yoki doʻkondan olib ketish, naqd, terminal, bank
  oʻtkazmasi yoki Payme/Click orqali toʻlov, buyurtma holatini kuzatish va bildirishnomalar. Hisobsiz ham buyurtma
  berish mumkin; hisob ochsangiz buyurtmalaringiz barcha qurilmalarda saqlanadi.
- **Release notes:** Yangi koʻrinish, tezroq katalog, maxfiylik sozlamalari va hisobni oʻchirish imkoniyati.
- **Graphics needed (owner/design):** icon 512×512 (exists: `apps/android/shared/res` mipmaps → export 512 px),
  feature graphic 1024×500, ≥ 2 phone screenshots from the real app (emulator screenshots in
  `docs/v1/screenshots/emulator-android16/target36/` can be used after review; no personal data in them).

## Declarations (Play Console)

- **Data safety:** Collected — Personal info (name, phone, address; email optional) for App functionality; Location
  (approximate + precise, optional, only when the user picks a delivery point) for App functionality; App activity
  (app interactions, in-app search) for Analytics, optional; Device IDs: none; Financial info: none (Payme/Click
  pages are external). Encrypted in transit: yes. Deletion request: yes (in app + `/account-deletion`). Shared with
  third parties: no (service providers are processors).
- **Content rating:** questionnaire → shopping, no user-generated public content except product reviews.
- **Target audience:** 18+ (purchases). **Ads:** none.
- **App access:** most features work without login; for review give a test phone account only if SMS login is
  required — create it with the owner, never reuse a real customer.
- **Permissions:** location (delivery point), camera (none in customer — only admin), notifications (order status),
  biometrics (optional fast login). No background location, no SMS/contacts.

## Legal (Uzbekistan)

Article 27¹ was rewritten by OʻRQ-1125 (26.03.2026): only biometric, genetic and telecom-user data must stay in
Uzbekistan; other data may be abroad under one of three conditions. Analysis and open lawyer items:
[LEGAL_DATA_PROTECTION.md](LEGAL_DATA_PROTECTION.md).
