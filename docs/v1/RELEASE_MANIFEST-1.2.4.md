# V1.2.4 release manifest

> 2026-12-04: These original production RC files remain unchanged. Separately built Firebase-configured **STAGING** APKs and hashes are documented in [V124_FCM_STAGING.md](V124_FCM_STAGING.md). Real FCM staging tests passed; no production deploy/build replacement is implied.

2026-11-30 (Asia/Tashkent). Release candidate; production release is BLOCKED pending real FCM, physical acceptance and signing/distribution decisions.

Base and remote main: `ff42ebf53c32266a6b4a2e0e7fdea7faad2c9585`; uncommitted work preserved, no commit or push. Android versionCode 11 supersedes remote versionCode 10.

## Artifacts

- `dist/apk/v1.2.4/fayz-market-customer.apk`
  - SHA-256: `98e79cde50eb713871a7eba69625c1331acd50742daea48077b4eec2d055438b`
  - Bytes: 1043027
- `dist/apk/v1.2.4/fayz-market-admin.apk`
  - SHA-256: `8877a1f3dc06aeb2244005929eac773b5b95b1243b55884251b456e7d7668e68`
  - Bytes: 3125998
- `dist/desktop/fayz-market-admin-1.2.4-macos-arm64.dmg`
  - SHA-256: `6dd75b6534ba91829b23f5c645208f62d5816744cb275488961f4cac6eb8e0e8`
  - Bytes: 121774414
- `dist/desktop/fayz-market-admin-1.2.4-windows-x64-setup.exe`
  - SHA-256: `a2b61c50c66bf59664bb6e4ef251edc74ee5cdaf5317b363581ac999e4ac18c3`
  - Bytes: 122472710

## Integrity and limits

- Both APKs: version 1.2.4/code 11, package identities retained, apksigner verifies. Certificate matches both V1.2.3 APKs (code 10): `93f0f84579729ab0348d6910253a85281326811b66c7ad98f788e0a5c2f89851`. This is the existing debug certificate; release APKs are not debuggable. targetSdk 28; no Play Store readiness claim.
- macOS: ARM64, bundle version 1.2.4; `codesign --verify --deep --strict` passed. Ad-hoc signature, no Developer ID or notarization. See artifacts.json for Gatekeeper and DMG verification.
- Windows: NSIS installer containing x86-64 PE32+ application, app.asar package version 1.2.4. No Authenticode certificate. Compilation/packaging is not Windows installation/runtime acceptance.
- Both desktop app.asar API configurations equal `https://fayz-market-api.ilyosbeksalayev240.workers.dev`. No embedded PEM private-key marker found in APK ZIP members or desktop JS/JSON files. This limited scan is not proof of absence of every possible secret.
- Reproducible desktop build requirement on this machine: use `VITE_API_URL=https://fayz-market-api.ilyosbeksalayev240.workers.dev npm run pack:mac -w @fayz/desktop -- --config.directories.output=<non-synced-directory>` and equivalent `pack:windows`. File Provider regenerated FinderInfo in the repository build directory and broke codesign; packaging outside the synced tree succeeded without changing signing keys or project architecture.

## Backup and production

- D1 export: `dist/private-backups/v124-final-20261130/production.sql` (0600 in 0700 directory), checksum in adjacent SHA256SUMS. Kept private and never used as a test fixture. Export completed; production restore was not performed or tested.
- Orders 9 and 10 were investigated by SELECT only, with rows_written=0. Both delivered/pending with no ledger payments or performed provider transactions. No settlement or backfill performed.
- Worker dry-run passed with HUB/DB/IMAGES. Migration 0010 remains unapplied to production. Synthetic migration preservation/integrity checks passed.
- No deploy, production migration, production financial write, Git push or key rotation. Refresh backup and approve the exact rollout before deployment.

See `V124_OWNER_ACCEPTANCE.md` for Samsung/Windows steps and `RELEASE_CANDIDATE-1.2.4.md` for deployment/compatible recovery procedure. A recovery Worker preserving the OrderHub lifecycle still requires an isolated rehearsal; do not treat ordinary rollback across the first DO migration as safe.
