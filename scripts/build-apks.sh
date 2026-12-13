#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# FAYZ_APPS="customer" (or "admin") builds and replaces only that installer — an app whose versionCode did not
# change must not get a different binary under the same versionCode. Default: both.
APPS="${FAYZ_APPS:-customer admin}"
TASKS=()
for app in $APPS; do
  VITE_ANDROID_BUILD=1 npm run build -w "@fayz/$app"
  # Fresh asset folder: stale hashed chunks from earlier builds must not ship inside the APK.
  rm -rf "apps/android/$app/src/main/assets" && mkdir -p "apps/android/$app/src/main/assets"
  cp -R "apps/$app/dist/." "apps/android/$app/src/main/assets/"
  TASKS+=(":$app:assembleDebug" ":$app:assembleRelease")
done
(
  cd apps/android
  ./gradlew "${TASKS[@]}" --no-daemon "$@"
)
# Shop / customer distribution = release (production API only, no developer settings).
# Debug builds stay in apps/android/*/build/outputs/apk/debug/ for developers and emulator QA (WebView inspectable).
# dist/ holds only finished installers (docs/PRODUCTION_RULES.md §10): the newest release APK replaces the old one,
# and only after Gradle succeeded (set -e above).
VERSION=$(node -p "require('./package.json').version")
mkdir -p dist/Android
for app in $APPS; do
  NAME=$([ "$app" = customer ] && echo Customer || echo Admin)
  test -s "apps/android/$app/build/outputs/apk/release/$app-release.apk"
  cp "apps/android/$app/build/outputs/apk/release/$app-release.apk" "dist/Android/.FayzMarket-$NAME-v$VERSION.apk.tmp"
  mv -f "dist/Android/.FayzMarket-$NAME-v$VERSION.apk.tmp" "dist/Android/FayzMarket-$NAME-v$VERSION.apk"
done
shasum -a 256 dist/Android/*.apk
