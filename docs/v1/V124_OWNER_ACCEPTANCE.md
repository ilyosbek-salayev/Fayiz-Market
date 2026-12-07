# V1.2.4 owner acceptance — 2026-11-30 (Asia/Tashkent)

> Updated 2026-12-04: Firebase files and isolated staging are now configured. Use [V124_FCM_STAGING.md](V124_FCM_STAGING.md) for current APKs and exact A17 FCM steps. The configuration request below is historical; the physical acceptance gates remain open.

These are pending manual gates, not executed PASS claims. Use synthetic accounts/orders only on isolated staging. Production deployment and financial writes remain unauthorized.

## Configuration needed

Supply the secure local path to the Android Firebase configuration for `uz.fayzmarket.admin`, the server service account, and the isolated staging Worker identity. Staging testing permission was received on November 30. Neither production Worker secrets nor its encrypted integration table contained FCM_SERVICE_ACCOUNT when checked. Do not paste private keys into chat or commit configuration. Current APKs are unconfigured for remote FCM.

Existing build accepts all four Gradle properties together: fayzFcmAppId, fayzFcmApiKey, fayzFcmProjectId, fayzFcmSenderId. Transfer client values from google-services.json through a private Gradle properties file; the service-account JSON must only enter the staging Worker secret or encrypted integration store. Never put the server key in Gradle resources or APK assets. Rebuild and repeat acceptance after configuration. The final production APK must keep the production API URL; use a separately built staging test APK for remote delivery tests.

## Samsung Galaxy A17

1. Record model, Android/One UI version, APK hash, app version 1.2.4/code 11, notification permission/channel and battery restrictions. Preserve the existing V1.2.3 app; install the matching APK over it, without uninstalling or clearing storage. Confirm retained account, addresses, orders and biometric login. On a shell use `adb -s <A17_SERIAL> install -r <APK>` only after selecting the physical serial explicitly.
2. Sign in with separate staging owner, manager and courier accounts. Create a synthetic customer order. Confirm exactly one new-order notification and the correct pending/unread badge. Open the order on one owner device; the other owner device clears unread, while a different account keeps its own unread state. Confirming an order must not confirm its payment.
3. Repeat a new synthetic order for each state: foreground, Home/background, locked screen, ordinary swipe from Recents, and OS-reclaimed process. Record provider send outcome and actual device receipt/timestamp separately. Check channel/sound, private lock-screen text and absence of duplicate push/live notices. Force-stop is a separate case; reopen before expecting delivery again.
4. Tap notifications with the app open, closed and biometrically locked. Authenticate when required; the exact referenced order must open. Test denied notification permission, permission enabled later, disabled channel, Doze/battery saver and Samsung sleeping-app restrictions separately.
5. Trigger token refresh on a disposable staging installation (do not clear the owner's production install). Verify new token registration, offline/reconnect reconciliation, then logout. The logged-out phone must display no new notices while a second signed-in device still receives them. Background token rotation while the web UI is absent remains an explicit acceptance gate.
6. Toggle connectivity off/on and interrupt WebSockets. Confirm polling recovery, badge reconciliation and updated order/payment state after reconnect.
7. Open/close drawer, checkout, product, order and map layers using Android Back. Type long product names/addresses with Samsung Keyboard; focus and text must remain. Upload one image via Samsung Camera and one via Gallery; test cancellation and denied permission. Confirm GPS denied/granted, accurate map pin and saved address; no invented location on typed-only addresses.
8. Lock/unlock using fingerprint and password fallback, restart app, then change enrolled biometrics on a disposable test profile and verify invalidation. Courier must see only assigned orders and must not access staff payment confirmation or another courier's private delivery details.
9. With synthetic payment evidence, confirm cash/terminal/bank receipt explicitly. Two devices confirming simultaneously must create one remaining-balance ledger entry. Reuse of a terminal reference must be rejected. Partial payment should settle only the remainder; pending delivery fee must prevent final confirmation. Payme/Click can only settle from verified provider callbacks.
10. Record actual outcomes and screenshots with personal data redacted. A Samsung result cannot be inferred from the Android emulator.

## Production orders 9 and 10

Read-only D1 inspection found delivered orders with pending payment, no ledger entries and no performed provider transaction. Order 9 uses card_terminal; order 10 uses cash. Delivery alone is not payment evidence. Owner must independently verify the terminal receipt/settlement or cash receipt. No automatic backfill or payment mutation was performed. Any later correction requires explicit authorization, evidence/reference and an attributable ledger/audit record.

## Windows x64

1. On Windows 10/11 x64 record OS build and run `Get-FileHash .\fayz-market-admin-1.2.4-windows-x64-setup.exe -Algorithm SHA256`; compare with the release manifest. Inspect `Get-AuthenticodeSignature` and record unsigned status; do not describe it as a trusted signed installer.
2. Install over the existing V1.2.3 installation without removing its user data. Confirm version 1.2.4, retained login and correct production API URL; run write scenarios only on a separately configured staging build/profile.
3. Verify tray menu, explicit close-to-tray consent yes/no, window restore, explicit Quit, opt-in startup, restart and lock/sleep/resume. Check real Windows Notification Center delivery and clicking the correct order, independently of JavaScript Notification API invocation.
4. Test two-device badge/read sync, network reconnect, login/logout, role changes and synthetic payment confirmation. Record SmartScreen behavior, upgrade persistence, installer uninstall behavior on a disposable test account, and logs free of credentials.

## macOS ARM64

Verify DMG mount and upgrade, retained profile, close/tray/Quit, Notification Center delivery/click and sleep/resume on the shipped app. Current signing is ad-hoc, without Developer ID/notarization; Gatekeeper acceptance remains an owner gate.

## Deployment and rollback

Follow RELEASE_CANDIDATE-1.2.4.md only after owner approval and acceptance. Refresh the private D1 backup immediately before deployment; review additive migration 0010 and apply it before the Worker. No financial backfill is part of this migration. Preserve OrderHub class/binding/migration tag on a recovery Worker; do not assume a rollback across its first lifecycle migration is allowed. Keep added SQL structures on code rollback. A database restore is a separate approved incident operation and must reconcile legitimate subsequent writes. Verify public health/catalog plus authorized read-only admin sync after deployment; record deployment ID and exact source/artifact hashes.
