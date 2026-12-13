---
name: fayz-release
description: Building and publishing Fayz Market installers (APK, AAB, IPA, EXE, DMG) and release folders.
---
# Fayz release

- Folders: `dist/` installers only, technical files in `artifacts/` (docs/PRODUCTION_RULES.md §10).
- Scripts: `scripts/build-apks.sh`, `scripts/release/build-play-aab.sh`, `scripts/release/publish-apk.sh admin`,
  `scripts/build-ios.sh`, `scripts/package-desktop.sh`, `scripts/release/build-manifest.mjs`.
- versionName 1.2.4 locked; versionCode +1 per distributed Android build; same certificates.
- A failed build never removes the working installer; superseded files go to the Trash.
- Admin APK update notice: owner sets versionCode + URL + SHA-256 in Sozlamalar (docs/AUTOMATIC_UPDATES.md).
