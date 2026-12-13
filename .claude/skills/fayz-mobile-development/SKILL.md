---
name: fayz-mobile-development
description: Android (Java WebView shells), iOS (Swift WKWebView targets) and Electron desktop work for Fayz Market — builds, versionCode, signing, native bridge.
---
# Fayz mobile development

- Android: `apps/android/{customer,admin,shared}`; build `npm run build:apks` → `dist/Android/`. Raise `versionCode`
  for every distributed build; `versionName` stays 1.2.4; never change the signing certificate or application IDs.
  Release APKs use the original key `~/.android/debug.keystore` (backup + plan: docs/v2/SIGNING_STRATEGY.md; never rotate); Play AAB uses the upload key
  (`scripts/release/build-play-aab.sh`, key in `~/FayzMarket-Private/signing`, never in Git).
- iOS: `apps/ios/FayzMarket.xcodeproj` (FayzCustomer, FayzAdmin); `scripts/build-ios.sh`; IPA BLOCKED without an
  Apple team (docs/IOS_APP_STORE.md).
- Desktop: `apps/desktop` (Electron), build outside the iCloud repo (docs/CODE_ROADMAP.md "Build and deploy").
- Native bridge: `packages/ui/src/native.ts` ↔ `MainActivity.java` / `WebViewController.swift`.
- UI changes in bundles need a new native build; only PWAs update from the server (docs/v2/UPDATE_ARCHITECTURE.md).
- QA: emulator `scripts/android-qa/qa.sh` (one heavy runtime at a time; stop it afterwards). Emulator ≠ real device.
