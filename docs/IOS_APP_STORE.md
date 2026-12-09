# iPhone apps — build, signing, installation and App Store readiness

Project: `apps/ios/FayzMarket.xcodeproj` with two targets — **FayzCustomer** (`uz.fayzmarket.customer`, «Fayz Market»,
App Store later) and **FayzAdmin** (`uz.fayzmarket.admin`, «Fayz Admin», never on the public App Store). Both are
SwiftUI + WKWebView shells around the same web apps as the Android APKs. Build:
`scripts/build-ios.sh customer|admin|all simulator|device|archive|ipa`. Checked 2026-12-07 with Xcode 27.2 / iOS SDK 27.2.

## Technical checklist

| Item | State |
|---|---|
| Bundle identifier | `uz.fayzmarket.customer` (same reverse-DNS id as Android; no earlier iOS id existed) |
| Version / build | `MARKETING_VERSION 1.2.4`; `CURRENT_PROJECT_VERSION` = `git rev-list --count HEAD` (57 for the first archive) |
| SDK / minimum OS | iOS 27.2 SDK (Apple requires iOS 26 SDK+ since 2026-04-28); deployment target iOS 16.0 (≥ iOS 13 rule) |
| App icon | 1024 px opaque PNG in `Assets.xcassets/AppIcon` (from assets/brand/source) |
| Launch screen | `LaunchScreen.storyboard`, logo + light/dark background colour |
| Lifecycle | SwiftUI `App`/`WindowGroup` (UIScene-based, required by current SDKs) |
| Privacy manifest | `PrivacyInfo.xcprivacy`: no tracking, no required-reason APIs; collected: name, phone, address, precise location, purchase history (app functionality, linked) |
| Permission texts | `NSLocationWhenInUseUsageDescription` only (location on request); no camera/photos/contacts |
| ATS | default (HTTPS only), no exceptions; API = production Worker over HTTPS |
| Encryption export | `ITSAppUsesNonExemptEncryption = NO` (HTTPS only) |
| Backend | the one production API (same D1/R2 as Android) through `fayzapp://app` same-origin forwarding |
| Signing | **BLOCKED** — no Apple Developer team, certificate or provisioning profile on this Mac (`security find-identity`: 0) |
| `.xcarchive` | built **unsigned** (`artifacts/archives/ios/FayzMarket-{Customer,Admin}-v1.2.4.xcarchive`, build 62) — proves the Release arm64 build; not installable or uploadable |
| `.ipa` | **not produced** — export needs the team (`DEVELOPMENT_TEAM=… scripts/build-ios.sh archive && … ipa`) |

## Signing and installing on the owner's iPhone (both apps)

State on this Mac (2026-12-09): no Apple account in Xcode, 0 signing certificates, 0 provisioning profiles, no
iPhone connected → **no installable .ipa can be produced yet**. Unsigned archives exist only as build proof
(`artifacts/archives/ios/`). Pick one path:

| Path | Cost | Validity | What the owner does |
|---|---|---|---|
| A. Free Apple ID (Personal Team) | free | **7 days**, then reinstall from Xcode; max 3 apps per device; no push | Xcode → Settings → Accounts → «+» → Apple ID. Connect the iPhone by cable, «Trust», enable Developer Mode (Settings → Privacy & Security → Developer Mode). Then tell me the team; I run `DEVELOPMENT_TEAM=<id> IOS_EXPORT_METHOD=debugging scripts/build-ios.sh all ipa` |
| B. Apple Developer Program (company/owner) | paid yearly — needs your explicit OK | profile **1 year** (certificate 1 year); APNs push possible | Enroll at developer.apple.com; register the iPhone UDID (Finder → select iPhone → click the line under its name until «UDID» shows → right-click → Copy); add the Apple ID to Xcode; I run `DEVELOPMENT_TEAM=<id> IOS_EXPORT_METHOD=release-testing scripts/build-ios.sh all ipa` (Ad Hoc) |

The team ID is shown at developer.apple.com → Account → Membership details (10 characters). Install an Ad Hoc IPA by
dragging it onto the iPhone in Finder (or Apple Configurator). The signed IPAs land in `dist/iPhone/`.

**Admin push when the app is closed** needs path B: an APNs key (developer.apple.com → Keys → «Apple Push
Notifications service»), the Firebase iOS app `uz.fayzmarket.admin` with that key uploaded, and the Firebase iOS SDK
in the FayzAdmin target. Until then the Admin iPhone app shows new-order notifications while it is open or just in
the background (local notifications + badge), and the Admin PWA's Web Push remains available as a fallback.

## Owner actions before TestFlight / App Store

1. Apple Developer Program membership of the company or owner (no new purchase was made). Give the team ID and sign
   in to Xcode with an account that has the App Manager or Admin role in App Store Connect.
2. App Store Connect: create the app record with bundle id `uz.fayzmarket.customer`, primary language, category
   Shopping, age rating questionnaire, App Privacy answers (match `PrivacyInfo.xcprivacy`).
3. URLs: **Privacy Policy URL** (required) and **Support URL** (required) — none exist yet; the «Biz haqimizda»
   website field can point to the same site.
4. **Account deletion (App Review guideline 5.1.1(v))**: the customer app lets people create an account, so it must
   also let them start account deletion inside the app. Not implemented yet — needs the owner's data-retention
   decision (orders kept for accounting with personal fields anonymised is the usual approach). Blocker for review.
5. Guideline 4.2 risk (minimum functionality / web wrapper): the app uses native location, sharing, system links and
   an offline cache, but reviewers may still question a WebView app. Keep this in mind for the review notes.
6. Screenshots (6.9" and 6.5" iPhone), description, keywords, demo login for review (a reviewer test account —
   create it on purpose, never reuse real customer data).
7. TestFlight: upload the signed archive from Xcode Organizer, add internal testers, run the physical-iPhone checklist
   below. Public release only after the owner's explicit approval.

## Physical iPhone checklist (NOT TESTED yet)

Launch/splash · icon · catalog/search/product · cart/checkout (delivery + pickup) · orders sync with Android · login ·
Profil → Biz haqimizda (Telegram/Instagram open the app or Safari, phone opens the dialer) · light/dark theme · map
and «Joylashuvimni aniqlash» permission prompt · swipe-back closes sheets · offline start with cached storefront ·
notch/Dynamic Island and home-indicator safe areas · keyboard does not cover checkout fields.

