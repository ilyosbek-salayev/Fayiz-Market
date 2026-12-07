# V1.2.4 final completion report

## FCM continuation — 2026-12-04

**Staging FCM integration is verified; production release still requires owner acceptance/approval.** See [V124_FCM_STAGING.md](V124_FCM_STAGING.md) for the authoritative current FCM status, isolation proof, test APK hashes and exact Samsung A17 instructions. The November 30 report below describes the earlier RC and its original evidence; its missing-Firebase blocker has now been resolved for staging only.

- Firebase Android/server project consistency PASS. Configuration files were found under the repository's actual directory names and excluded from Git; server credentials are only in the staging Worker secret. Bootstrap secret removed.
- Actual staging D1/R2/DO bindings verified. Worker version d6c28602-c730-4040-aff4-abbc7837e816. No production resources or original production RC artifacts were changed; no Git push.
- Real FCM staging/emulator checks: 24 PASS / 0 FAIL, including foreground, Home/background, simulated process death, provider acceptance plus native callback, one visible notification, private channel, cold tap routing, exact badge/realtime sync, and logout invalidation. These are Android 16 Google APIs emulator results, not Samsung A17 results.
- Real Firebase token rotation instrumentation PASS: replacement/previous tokens persisted by onNewToken; next signed-in opening registers the new token and retires the old token. No immediate background server re-registration without a signed-in page is implemented; that gap remains a production requirements decision.
- Current regression: typecheck PASS; unit 79/79 PASS; local API 31/31 PASS; Chrome/Electron 22/22 PASS; staging compilation/lint PASS. Production release URL remains locked even when a staging URL Gradle property is supplied.
- Test APKs are non-debuggable version 1.2.4-staging/code11. Automated FCM runtime evidence used stagingDebug; exact owner APK and Samsung/One UI acceptance remain NOT TESTED. Same package IDs mean the staging apps do not install alongside production apps.
- IAM policy enumeration was denied (403). Actual sending privilege and narrow OAuth scope were verified; absence of broader IAM grants could not be proven. Owner IAM review remains BLOCKED. Signing/distribution and explicit production approval remain open.


Current commit: `main`, `ed839ca` (`update`). This FCM continuation is uncommitted; no commit or push was performed. Actual current modified paths: [FCM modified files](evidence/v1.2.4/fcm/modified-files.txt).

## Historical RC report — 2026-11-30

The following sections preserve the earlier checkpoint; current FCM and Git status above supersede its corresponding blockers and commit statements.

2026-11-30, Asia/Tashkent. **Release readiness: BLOCKED**, not a production release approval.

## Completed and preserved

Recovered November 28 work on main/ff42ebf without branch changes, reset, clean, commit or push. Existing Android MainActivity/bridge/Notifier/FCM source sets, authenticated session-bound push registration/logout, order intents, per-account unread state, live synchronization and separate payment confirmation were preserved and verified with the available local suites. Customer synchronization remains foreground/focus/network reconciliation plus 30-second polling; customer remote FCM was not added.

This continuation fixed the two undersized controls in packages/ui/src/storefront.css and apps/admin/src/style.css; added a production-bundle rejection guard to scripts/ui-qa/v124-ui.mjs; and corrected scripts/android-qa/native-qa.mjs to reset only notification dedupe state on its stopped debug emulator for each fresh synthetic DB, with a fail-fast notification precondition. Legacy scripts/ui-qa/expansion-ui.mjs now waits for the current notification title plus matching order number; scripts/ui-qa/regress.mjs opens the partial-payment form through its actual control. scripts/android-qa/biometric-invalidation.mjs reports the detected Android version instead of a hardcoded Android 14 label. No production business data was changed.

Built customer/admin APKs (1.2.4/code 11), macOS ARM64 DMG and Windows x64 EXE. APK signing certificates match 1.2.3/code 10. Desktop and APK production API URLs were checked. Full hashes, paths, sizes, signatures and platform limitations are in RELEASE_MANIFEST-1.2.4.md and evidence/v1.2.4/final/artifacts.json.

Investigated production orders 9/10 using read-only SQL: both delivered/pending, no payment ledger rows or performed provider transactions. No evidence supports marking either paid. Saved a private D1 export with SHA-256; production restore was not executed. Migration 0010 is additive and passed synthetic preservation/integrity checks; Worker dry-run passed. Rollout and compatible rollback procedure are documented, not deployed.

## Executed verification

| Check | Result | Evidence/meaning |
|---|---|---|
| TypeScript typecheck | PASS | final/typecheck.txt |
| Unit tests | PASS 77/77 | final/unit.txt |
| New realtime/push/payment API | PASS 29/29 | ../api-verify.txt; OAuth/FCM are mocked |
| Previous real-device-fix API | PASS 85/85 | local final/prior-api.log |
| Storefront/provider API | PASS 154/154 | local final/storefront-api.log; provider mocks |
| Expansion API | PASS 129/129 | local final/legacy/expansion-api.log |
| Integration | PASS 38/38 | local final/legacy/integration.log |
| Security regression | PASS 11/11 | local final/legacy/security-regression.log |
| Migration compatibility | PASS 7/7 | final/migration.txt, synthetic SQLite only |
| Public production GET smoke | PASS 11/11 | final/production-get.txt, no writes |
| Chrome + macOS Electron | PASS 22/22 | ../ui-desktop.txt; browser native bridge mocked; Electron Notification API invocation is not proof of Notification Center receipt |
| Android compilation and release lint | PASS | local android-build.log and lint.log |
| Android full regression | PASS 8/8 stages after native retest | final/android-regression.txt; prior failures retained |
| Android native behavior | PASS 25/25 | native-qa.txt; actual emulator system notification/camera/GPS/biometrics, not FCM |
| Fingerprint enrollment invalidation | PASS 7/7 | final/biometric-invalidation.txt; virtual sensor, Android 16 |
| Chrome V1.2.x regression | PASS 100/100 | emulator-android16/regression/ui-verify.txt |
| Legacy expansion UI retest | PASS 54/54 | final/legacy-expansion-ui.txt |
| Legacy functional UI retest | PASS 43/43 | final/legacy-regression-ui.txt |
| UIAutomator | PASS 16, WARN 0, FAIL 0 | emulator-android16/uiautomator-qa.txt; both prior touch warnings resolved |
| macOS package codesign and DMG integrity | PASS | ad-hoc; not trusted distribution signing |
| macOS Gatekeeper | FAIL | app rejected; no Developer ID/notarization |
| Real Firebase delivery | BLOCKED | final/fcm-blocker.txt |
| Samsung A17 / Windows runtime | NOT TESTED / BLOCKED | no physical device or Windows runtime available |

## Failed attempts and retests

Desktop packaging first stopped because VITE_API_URL was not set. Subsequent macOS signing failed because File Provider regenerated Finder metadata within the synced repository. An attempted afterPack cleanup did not solve it and was removed. Building into /private/tmp/fayz-v124-desktop-y1hhyS with the explicit production API URL succeeded; no key changes were made.

An initial browser run consumed production-targeted bundles left by desktop packaging and received CORS failures. It was stopped; the new preflight prevents this, and rebuilding local bundles produced 22/22 PASS. Synthetic authorization was used; no production business mutations occurred.

The first native regression failed four notification/tap assertions because fresh test DB IDs collided with persistent native notification dedupe IDs n1/n2 from an earlier local run. The test subsequently stalled in a background WebView; only its task-owned node process was terminated. The original failure remains in .local-qa/v124-final/regression.log. Later recovery attempts also failed when the emulator disappeared and after restart its test APK was absent; those logs remain in regression-retest.log and regression-retest2.log. Debug APKs were reinstalled and the existing virtual PIN/fingerprint setup verified before the final retest. A scoped test-state reset and fail-fast precondition were added; final native retest passed 25/25 and all 8 regression stages passed. Fingerprint enrollment invalidation separately passed 7/7. Product deduplication was not disabled.

Legacy expansion UI initially passed 53/54 because it expected the old concatenated notification title. Legacy UI regression stopped at the now-collapsed partial-payment form. Assertions were updated to the actual V1.2.4 user flow and rerun; they were not removed. Retests passed 54/54 and 43/43 respectively. These CDP-intercepted legacy pages encounter Chrome local-network WebSocket restrictions; transport behavior is covered separately by the 22-check real-local-HTTP suite.

## Remaining gates and owner actions

- Supply the secure local google-services.json/service-account paths and existing isolated staging Worker identity. Staging test permission was granted, but files/identity were not supplied; production Worker secret and encrypted integration record for FCM_SERVICE_ACCOUNT were absent. Current RC APKs are unconfigured for remote Firebase; rebuild after configuring it.
- Verify real provider send and actual device receipt in foreground, background, supported process-death/swipe states, cold/warm tap routing, offline logout, token rotation, permission changes and Samsung restrictions. Background token rotation is currently persisted natively and reconciled with the backend on the next signed-in page opening; immediate registration while that page is absent is not proven.
- Run the Samsung A17 and Windows step-by-step checklist in V124_OWNER_ACCEPTANCE.md. The previous Samsung Back/Camera/Gallery failures cannot be closed by emulator PASS alone. Real V1.2.3→V1.2.4 upgrade/session retention remains a physical acceptance gate; same-certificate verification and release-over-debug emulator checks are distinct.
- Make explicit distribution decisions: Android retains the historical debug certificate, macOS is ad-hoc and Gatekeeper-rejected, Windows is unsigned. No signing-key rotation was attempted.
- Independently verify terminal/cash evidence for orders 9/10 before authorizing any payment correction. Delivery status is not payment proof.
- Rehearse the OrderHub-compatible recovery Worker in isolation, refresh the D1 backup and approve exact migration/deployment inputs before production changes. First DO lifecycle migration blocks an ordinary cross-migration rollback; retain additive SQL structures on a code recovery. See the linked Cloudflare reference in RELEASE_CANDIDATE-1.2.4.md.

## Actual file and commit status

Full modified/new source/config/script paths are in evidence/v1.2.4/final/modified-source-files.txt; source hashes are in source-hashes.json and all working-tree paths in working-tree-paths.txt. These include preserved pre-existing work, not only edits from this continuation. Existing .DS_Store changes and pre-existing tracked evidence deletions were left untouched. The repository Maestro runner replaced its output directory during this run, so the untracked November 28 Maestro artifact directory was not retained; its prior text regression logs remain in .local-qa/v124/. The runner now keeps timestamped artifacts on future runs. Current QA evidence supersedes earlier same-path summaries/screenshots. main and remote remain ff42ebf; changes are uncommitted. No commit, push or production deployment was performed.
