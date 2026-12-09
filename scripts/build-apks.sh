#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
VITE_ANDROID_BUILD=1 npm run build -w @fayz/customer
VITE_ANDROID_BUILD=1 npm run build -w @fayz/admin
# Fresh asset folders: stale hashed chunks from earlier builds must not ship inside the APK.
rm -rf apps/android/customer/src/main/assets apps/android/admin/src/main/assets
mkdir -p apps/android/customer/src/main/assets apps/android/admin/src/main/assets
cp -R apps/customer/dist/. apps/android/customer/src/main/assets/
cp -R apps/admin/dist/. apps/android/admin/src/main/assets/
(
  cd apps/android
  ./gradlew :customer:assembleDebug :admin:assembleDebug :customer:assembleRelease :admin:assembleRelease --no-daemon "$@"
)
# Shop / customer distribution = release (production API only, no developer settings).
# Debug builds stay in apps/android/*/build/outputs/apk/debug/ for developers and emulator QA (WebView inspectable).
# dist/ holds only finished installers (docs/PRODUCTION_RULES.md §10): the newest release APK replaces the old one,
# and only after Gradle succeeded (set -e above).
VERSION=$(node -p "require('./package.json').version")
mkdir -p dist/Android
for app in customer admin; do
  NAME=$([ "$app" = customer ] && echo Customer || echo Admin)
  test -s "apps/android/$app/build/outputs/apk/release/$app-release.apk"
  cp "apps/android/$app/build/outputs/apk/release/$app-release.apk" "dist/Android/.FayzMarket-$NAME-v$VERSION.apk.tmp"
  mv -f "dist/Android/.FayzMarket-$NAME-v$VERSION.apk.tmp" "dist/Android/FayzMarket-$NAME-v$VERSION.apk"
done
shasum -a 256 dist/Android/*.apk
