# Android signing — current state and migration strategy

Rule: [PRODUCTION_RULES.md §12](../PRODUCTION_RULES.md). Nothing in this file has been executed except the backup.

## Current state (verified 2026-12-13)

| App / channel | Key | Certificate SHA-256 | Backup |
|---|---|---|---|
| Customer + Admin sideloaded APKs (`dist/Android/*.apk`) | `~/.android/debug.keystore` (Android default debug key, PKCS#12) | `93f0f845…89851` | `~/FayzMarket-Private/signing/android-sideload-debug.keystore` — byte-identical (file SHA-256 `f2c6bd6b728aaf6a…`), certificate extracted from the backup equals the certificate in both APKs; dir 700, file 600 |
| Customer Play AAB | upload key `fayz-customer-upload.jks` | see `upload_certificate.pem` | `~/FayzMarket-Private/signing/` |

`build.gradle` signing configuration was not changed. The keys are outside the repository and outside iCloud Documents.

## Why not switch keys now

Android installs an update only if it is signed with the same certificate as the installed app. Switching the
sideload APKs to a new "release" key would force every user to uninstall (losing local data: cart, saved login) —
not acceptable while installed versionCode 11–14 are in use.

## Migration path (future, owner-approved, no incompatible change)

1. **Keep** the debug key for sideloaded builds; keep two backups (this Mac + an encrypted off-machine copy, OPS-002).
2. **Customer app → Google Play with Play App Signing.** Google holds the app signing key; we hold only the upload
   key (already prepared). Play installs are a separate install channel: a Play-signed app cannot update the
   sideloaded one and vice versa. Users move once (uninstall sideload → install from Play) when the owner decides;
   server-side data (orders, account) is unaffected.
3. **Optional key rotation for sideload** only through APK Signature Scheme v3 key rotation (`apksigner rotate`
   lineage: old key signs a proof for the new key), so installed apps (Android 9+) accept the new key. Needs a test on
   the emulator and a real device with an installed old version before any distribution. Older Android versions do
   not support rotation — check the oldest supported device first.
4. **Admin app** stays sideloaded (staff only); same rules.

Never generate a replacement key, never commit keystores, never print store passwords.
