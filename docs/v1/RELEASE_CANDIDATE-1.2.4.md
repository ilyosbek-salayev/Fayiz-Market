# Fayz Market 1.2.4 release candidate

> 2026-12-04: See [V124_FCM_STAGING.md](V124_FCM_STAGING.md) for completed staging FCM integration and current remaining gates. Earlier missing-credential statements below are historical.

> November 30 continuation: see `RELEASE_MANIFEST-1.2.4.md` and `V124_OWNER_ACCEPTANCE.md` for current artifacts, backup and outstanding gates. The November 28 narrative below is historical; current verification is in `evidence/v1.2.4/final/`.

2026-11-28 (Asia/Tashkent). Base: `main`, `ff42ebf53c32266a6b4a2e0e7fdea7faad2c9585`, plus the working-tree changes inventoried in the release manifest. No push or production deployment was performed.

## Recovery and implementation

Claude's 26 changed/new files were preserved before editing in the private local snapshot `dist/private-backups/v124-resume-20261128T071419Z` (patches, working-files archive, HEAD and status; files mode 0600). Its archive was verified to contain all 26 paths. Claude's checkpoint was compared with the actual tree: migration 0010, OrderHub, sync/badges, session-bound push, payment confirmation, admin and desktop changes were present. The checkpoint's “admin UI remaining” entry lagged the actual source.

Codex connected Android source sets and the pinned official Firebase messaging SDK/service; completed local logout suppression, permission checks, pending notification intent acknowledgment, registration retries, customer network-return refresh, and Android versionCode 11. WebSocket replacement now ignores callbacks from superseded sockets; in-flight sync results cannot repopulate a signed-out account. Unread changes refresh rows across devices. Notification feed retries transient failures. Android API-level guards and the Android 9 fingerprint permission were corrected following lint. Desktop background mode remains user controlled; window close and explicit Quit are distinct.

Customer status synchronization uses the existing visible-app 30-second refresh plus immediate foreground/focus/network-return reconciliation. It is not a customer WebSocket or remote customer FCM service.

## Verification

The final result and artifact inventory are in `evidence/v1.2.4/` and `RELEASE_MANIFEST-1.2.4.md`. Tests use fresh local Workers/D1/R2 and synthetic accounts/orders. Native browser bridge mocks, Android emulator tests, actual macOS Electron runtime and physical-device tests are separate evidence categories.

The first browser runs failed because CDP-fulfilled HTML had no network address and Chrome blocked loopback WebSockets with `ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`. A per-context permission alone did not resolve it. The harness now serves HTML/assets through an actual local HTTP server and forwards WebSockets to the local Worker. Assertions were retained. Earlier attempts are kept privately in `.local-qa/v124/ui-desktop-attempt*.log`. A later customer test also corrected a label assertion from `Kutilmoqda` to the UI's actual `Toʻlov kutilmoqda`.

## FCM and signing blockers

**Real FCM: BLOCKED.** No Firebase application configuration was found in this repository/toolchain configuration. The owner was asked once for the admin Firebase app configuration, a secure local service-account path and permission for isolated staging delivery. No credentials are embedded in source or artifacts. Server delivery tests use a generated key and local mock OAuth/FCM, and prove routing, session revocation, deduplication and ledger behavior only.

Configure the Firebase Android app for the existing package `uz.fayzmarket.admin`, then supply all four Gradle properties together: `fayzFcmAppId`, `fayzFcmApiKey`, `fayzFcmProjectId`, `fayzFcmSenderId`. These are client configuration values. The service-account private key belongs only in the authorized Worker's `FCM_SERVICE_ACCOUNT` secret, never the APK, Git, chat or a public evidence file. Rebuild and repeat release-APK acceptance after configuring it. The current RC truthfully reports that closed-app remote delivery is not configured.

The Firebase callback persists rotated tokens; the signed-in page registers them and retries after connectivity returns. If Firebase rotates a token while the page/process is absent, backend registration is reconciled on the next signed-in app opening. Background rotation and OEM delivery are outstanding physical/provider acceptance cases. Explicit offline logout also closes a native local delivery gate, suppressing already-queued messages; server revocation requires connectivity. Locking the UI does not sign out.

Android package identities and the existing certificate are preserved for in-place updates. **The certificate is the existing debug certificate**, even though release APKs are not debuggable. Do not call this a commercially secure signed release or rotate the key silently. targetSdk remains 28 for compatibility; this is not a Play Store readiness claim. Android 13+ permission is requested by the OS when foreground channel creation occurs for this legacy target; users can open notification settings from the app.

macOS uses ad-hoc signing, without Developer ID/notarization. Windows installer signing and Windows installation/runtime/update acceptance remain blockers. No Windows VM was installed.

## Physical acceptance — owner to run on the final configured builds

Record device model, OS/One UI build, app version/code, SHA-256, permission state and actual receipt time. Use synthetic orders on authorized isolated staging, not real financial records.

- Upgrade existing customer/admin installs without uninstalling; retain sessions, saved orders, addresses, biometric access and notification settings.
- Customer creates an order; owner/manager dashboards and red badges update. A second device of the same admin sees read-state changes; another admin keeps their own unread state. Assigned courier sees only their deliveries.
- Confirm the order independently, then confirm cash/terminal/bank payment. Customer and both admin devices update. Repeat confirmation from two devices: exactly one remaining-balance ledger entry; check duplicate receipt rejection and partial balance.
- With real Firebase configured, verify provider send **and device receipt** in foreground, Home/background, ordinary task swipe-away, OS process reclamation and locked screen. Confirm sound/channel, private lock-screen text, no duplicate push+live notification, cold/warm tap routing after password/biometric unlock.
- Test notification permission denied, granted later, channel disabled, battery saver/Doze and Samsung restrictions. Force-stop is a distinct scenario; do not promise delivery before reopening. Test token rotation and offline/reconnect.
- Logout one device; verify that device receives/displays no further messages while another signed-in device still does. Test account/role changes and expired sessions.
- Reopen after process death and network loss; order/payment history and badge reconcile. Recheck V1.2.3 Back, maps/address selection, variants, images, courier tariff and fingerprint invalidation.
- macOS: consent yes/no on first close, tray toggle, actual Notification Center receipt/click, lock/sleep/resume, persistent login and explicit Quit. Login-at-startup remains opt-in and requires user-run OS acceptance.
- Windows: install/upgrade EXE, SmartScreen/signature, tray, close vs Quit, notifications/tap, retained session, reconnect and payment flow on a real Windows runtime. **BLOCKED on this Mac.**

## Production plan — prepared, not executed

Deployment remains blocked until physical acceptance, real FCM configuration/delivery and signing/distribution decisions are approved. Existing root and API production Wrangler configurations must continue to target the same Worker, D1 and R2.

1. Save the current Worker deployment/version ID, Wrangler configuration, migration list and secret **names** privately. Record D1 Time Travel bookmark and retention for the account plan. Export D1 with `npx wrangler d1 export fayz-market --remote --output <private-backup.sql>` from the root production config; protect the directory (0700), file (0600) and hash it. This command has **not** been run. Keep R2 objects/bindings intact; inventory required object keys and retention before any media mutation. This release has no planned destructive R2 migration.
2. Validate a synthetic V1.2.3 database before/after migration 0010 and the old API contract. Migration 0010 is additive: `order_views`, nullable `push_tokens.session_hash`, `push_deliveries`, indexes. Existing financial rows are not backfilled to “paid”. Old push rows with no session binding deliberately stop being eligible until an authenticated client re-registers. Apply through Wrangler migration tracking exactly once (the `ALTER TABLE` is not individually re-runnable).
3. After approval, apply D1 migration **before** deploying the V1.2.4 Worker. Preserve the `OrderHub` class/binding and legacy migration tag `v1-order-hub`. Local dry-run already reports HUB, DB and IMAGES. Review the exact final source/artifact hashes before deployment; no automatic Git push.
4. Before first OrderHub production deployment, prepare and test a compatibility recovery Worker retaining that class/export/binding while disabling/reverting affected business behavior. **Do not assume `wrangler rollback` can return across the first Durable Object class migration**: Cloudflare restricts this. Later rollback targets must share compatible resource lifecycle state. Keep 0010 tables/column on code rollback; do not DROP them. Prefer a forward fix or the tested compatible recovery version. A database restore needs separate incident approval, stopped writes and reconciliation of legitimate orders/payments after the bookmark; code rollback does not reverse financial writes.
5. After authorized deployment: read `/health`, `/settings`, `/categories`, `/products`; verify package download hashes and sanitized server error logs. Use a dedicated synthetic staging order for write/payment/push smoke. Production smoke is read-only: authenticated `/admin/me`, `/admin/sync`, existing order access checks only with approved identities, no financial mutation. Record actual deployment ID and timestamps, then monitor auth errors, sync failures, provider errors and payment integrity.

Official references consulted: [Firebase Android setup/permissions](https://firebase.google.com/docs/cloud-messaging/android/get-started), [data-message callbacks](https://firebase.google.com/docs/cloud-messaging/android/receive-messages), [SDK release notes](https://firebase.google.com/support/release-notes/android), [Firebase SDK Apache-2.0 license](https://github.com/firebase/firebase-android-sdk/blob/main/LICENSE), [Cloudflare rollback constraints](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/), [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/).
