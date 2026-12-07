# V1.2.4 FCM staging acceptance — 2026-12-04

## Decision

**Real FCM integration works in isolated staging on the Android 16 Google APIs emulator. Samsung Galaxy A17 acceptance is NOT TESTED. Production deployment remains unauthorized and blocked pending owner acceptance and IAM review.** The runtime test used the inspectable stagingDebug variant; the owner APKs below are non-debuggable staging builds from the same application source, with the same package/signing identity. They still need physical acceptance.

## Configuration and isolation

Actual local paths were resolved as `google-services.json` and `FayzMarket secrets/service-account.json` under this repository. They are ignored by Git; the server file is mode 0600, directory 0700. Private keys, access tokens and token values were not included in public evidence. Android configuration selects the client matching `uz.fayzmarket.admin`; Android and server Firebase project identities match. Only public Android client configuration enters APK resources; no service-account JSON or PEM private key enters the frontend/APK.

- Worker: `fayz-market-api-staging`, API `https://fayz-market-api-staging.ilyosbeksalayev240.workers.dev`.
- D1: `fayz-market-staging`, ID `fabbf03f-a391-44da-a77c-76b18657238c`; fresh migrations 0001–0010, no production import.
- R2: `fayz-market-images-staging`; no production objects copied.
- Durable Object: namespace `604194dec38343df9b64ea54374480ae`, owned by script `fayz-market-api-staging`, class `OrderHub`. Actual remote bindings verified in evidence/v1.2.4/fcm/staging-bindings.json.
- `ENVIRONMENT=production` deliberately enables production security rules on staging: no dev OTP echo or provider mocks. This value does not select production resources.
- `FCM_SERVICE_ACCOUNT` exists only as a staging Worker secret. Temporary bootstrap secret was removed after creating the synthetic owner. Real sends targeted only the authorized QA emulator token; final logout left zero registered tokens.
- Latest staging Worker version: `d6c28602-c730-4040-aff4-abbc7837e816`. No production deployment, production data access/mutation, Git push, paid-plan activation or signing-key change occurred in this FCM continuation. Small synthetic tests used existing free allocations; no account billing settings were changed.

## Verification

- PASS: OAuth/FCM HTTP v1 availability, followed by actual provider acceptance and Android FCM callbacks (not merely a validation request).
- PASS: 24/24 final real-staging checks: authenticated registration, isolated token count, live WebSocket and accurate server-derived badge, foreground and Home/background delivery, simulated background process death, one notification per event, operations/private channel, tap-to-order after authentication, logout revocation and no post-logout send/display.
- PASS: real Firebase SDK deleteToken/getToken rotation through a separate QA instrumentation APK. The real token changed and onNewToken persisted both replacement and previous token. The next signed-in page registered the replacement and retired the old token. The instrumentation class is absent from the owner APK.
- PASS: typecheck and 79 unit tests including isolation and native registration acknowledgment. Local mock-provider API regression passed 31/31 and Chrome/Electron regression passed 22/22; these are separate from remote-delivery evidence.
- PASS: staging builds and Android lint; both owner APKs are not debuggable, labelled STAGING, target the staging API and retain versionCode 11. Production release resource generation stays production-locked even with a staging URL override.
- PASS: original production RC artifact SHA-256 values are unchanged. Existing production Wrangler configurations are unchanged.
- NOT TESTED: Samsung One UI, physical-device Doze/battery restrictions, ordinary Recents swipe-away, explicit force-stop/reopen behavior on Samsung, and runtime acceptance of the exact non-debuggable owner APK.
- BLOCKED: full least-privilege role inventory. The service account can send FCM, but getIamPolicy returned 403. Worker OAuth uses only the firebase.messaging scope. An owner with IAM access must confirm a dedicated minimal sending role (for example roles/firebasecloudmessaging.admin or an appropriate custom role) and no unrelated broad grants. Successful sends alone do not prove least privilege. No IAM grants were changed.

The first process-death attempt used am kill, which Android refused for a recently active service; that precondition failed and was not counted as terminated-state evidence. The final test terminated only the debug app's own UID process and verified it was absent before sending; it did not set Android's force-stopped flag. This is simulated process death, not proof of OEM memory reclamation behavior. Initial browser regression used Android-base assets and failed to load its web test shell; it was rerun with ordinary web bundles. Historical logs remain private in .local-qa/v124-fcm.

Token refresh while no page is active is persisted natively; server reconciliation currently happens at the next signed-in app opening. Immediate background re-registration without the page is not implemented. After rotation, delivery during that reconciliation gap is not guaranteed. Physical/provider acceptance must include this limitation. No claim is made that Android force-stop permits delivery.

## Owner APKs

- `dist/apk/v1.2.4-staging/fayz-market-admin-staging.apk`
  - SHA-256: `35b80f04f3a68e97fdc38660c5a6d844f585a6293a74d6d7fe9a9a0450418cd8`
- `dist/apk/v1.2.4-staging/fayz-market-customer-staging.apk`
  - SHA-256: `80210501b0dfd386f4938a5fe10749ef9f89083681aadf1e11adadb0a0fe78e7`

Both use versionName 1.2.4-staging, versionCode 11, and the historical compatible debug certificate. They are test distributives, not a production release. Package IDs remain uz.fayzmarket.admin and uz.fayzmarket.customer. **They cannot coexist with the production apps under the same package IDs. Do not install them over a daily production installation merely to test; use a dedicated test phone or deliberately arrange an owner-controlled replacement/backup. A different Android profile does not create a separate APK package identity.**

## Exact Samsung A17 acceptance

1. Use the designated test A17. Record model, Android/One UI version and the two APK hashes. No physical A17 was connected during automated testing. Retrieve the staging owner credentials privately from `.local-qa/v124-fcm/owner.json`; do not paste them into reports or screenshots.
2. Confirm the intended serial using `adb devices`. On the dedicated test phone install `adb -s <A17_SERIAL> install -r dist/apk/v1.2.4-staging/fayz-market-admin-staging.apk` and the corresponding customer APK. Do not uninstall/clear a production installation or assume side-by-side installation is possible.
3. Open **Fayz Market Admin STAGING**, sign in with the staging owner and allow Android notifications. In Sozlamalar → Bildirishnomalar, wait for **Bildirishnomalar yoqilgan**. If pending persists, check connectivity and Google Play services; if denied, use **Telefon sozlamalarini ochish**. Record channel state and Samsung battery restrictions.
4. Keep Admin in the foreground. From the repository on the Mac run `node scripts/v1/staging-order.mjs` once. This creates one synthetic order only on staging. Record its order number and time. Expect exactly one notification, an accurate new-order badge and a live order row without manual reload. Tap it and verify that exact order.
5. Repeat one new order per state: Home/background, locked screen, and ordinary swipe from Recents. Record actual receipt/time for each separately. Test password/biometric lock before tapping: authenticate, then verify the exact order opens. Do not treat a provider send record as proof of device receipt.
6. Test offline→online reconciliation, denied permission then granted, disabled operations channel then enabled, and Samsung battery saver/sleeping-app restrictions. Change one condition at a time and record the result. Force-stop is a distinct test: reopen before expecting normal delivery again; do not mark lack of delivery while force-stopped as a supported-state success.
7. Sign out using **Hisobdan chiqish**. Create one more synthetic order from the Mac. This phone must not receive/display it. Sign back in and verify badge/order reconciliation. Only authorized test-device registrations should exist in staging.
8. Verify no duplicate notification from FCM plus live sync. On two authorized staging admin devices check per-account read state, pending counts and notification tap routing. Do not register production customers or copy production tokens into staging.
9. Token rotation was automated only on the emulator using the separate instrumentation APK. For A17 rotation, coordinate an explicit disposable-install/provider test; do not clear the owner's real app data. Record that the replacement reaches the server after the next signed-in opening, and test the known background reconciliation gap.
10. Check Camera/Gallery upload, Back behavior, keyboard focus, GPS and biometric unlock on Samsung. These remain physical acceptance gates even though prior emulator regressions passed. Do not confirm or mutate real payments as part of any test.
11. Save a redacted result table with case, APK hash, OS/One UI version, app state, permission/battery state, order number, provider acceptance (if independently checked), actual receipt and tap result. Return it before any production release decision.

## Remaining production decisions

Samsung acceptance, IAM role review, immediate background token-registration requirements, signing/distribution decisions and explicit owner approval remain open. Production requires its own separately authorized secret configuration, compatible migration/Worker rollout and configured production build. This staging approval does not authorize any of those production operations. Original RC APKs remain unchanged and must not be described as the newly Firebase-configured staging APKs.

References: [Firebase FCM sending roles](https://firebase.google.com/docs/projects/iam/roles-predefined-product), [Android message reception](https://firebase.google.com/docs/cloud-messaging/android/receive-messages).
