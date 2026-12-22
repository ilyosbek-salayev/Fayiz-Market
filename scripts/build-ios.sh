#!/usr/bin/env bash
# iPhone apps (apps/ios/FayzMarket.xcodeproj): FayzCustomer (uz.fayzmarket.customer) and FayzAdmin (uz.fayzmarket.admin).
# Both bundle the same web apps the Android APKs ship (base /__app/, API = page origin → forwarded to production).
#   scripts/build-ios.sh <customer|admin|all> simulator   Debug build for the Simulator (no signing)   → build/ios/sim
#   scripts/build-ios.sh <customer|admin|all> device      Release arm64, UNSIGNED compile check        → build/ios/device
#   scripts/build-ios.sh <customer|admin|all> archive     Release .xcarchive → artifacts/archives/ios/ (signed only with DEVELOPMENT_TEAM)
#   scripts/build-ios.sh <customer|admin|all> ipa         signed export → dist/iPhone/FayzMarket-<App>-v<version>.ipa
#       needs DEVELOPMENT_TEAM=<team id>; IOS_EXPORT_METHOD=debugging (development, devices registered in the team)
#       | release-testing (Ad Hoc, registered UDIDs) | app-store-connect (TestFlight/App Store). Default release-testing.
# dist/ only ever receives a finished, signed .ipa (docs/PRODUCTION_RULES.md §10); everything else stays outside dist.
set -euo pipefail
cd "$(dirname "$0")/.."
WHICH="${1:-all}"; MODE="${2:-simulator}"
case "$WHICH" in customer) APPS=(customer);; admin) APPS=(admin);; all) APPS=(customer admin);; *) echo "usage: $0 customer|admin|all simulator|device|archive|ipa"; exit 2;; esac
VERSION=$(node -p "require('./package.json').version")
BUILD_NUMBER="${IOS_BUILD_NUMBER:-$(git rev-list --count HEAD)}"
MIN_BUILD=$(awk '/CURRENT_PROJECT_VERSION =/ { sub(/;/, "", $3); print $3; exit }' apps/ios/FayzMarket.xcodeproj/project.pbxproj)
if [ "$BUILD_NUMBER" -lt "$MIN_BUILD" ]; then BUILD_NUMBER="$MIN_BUILD"; fi
PROJECT=apps/ios/FayzMarket.xcodeproj
OUT=build/ios; ARCH=artifacts/archives/ios
mkdir -p "$OUT" "$ARCH"
TEAM=(); [ -n "${DEVELOPMENT_TEAM:-}" ] && TEAM=(DEVELOPMENT_TEAM="$DEVELOPMENT_TEAM" -allowProvisioningUpdates)

web() { # $1 = customer|admin → build/ios/web-$1 (same code as the Android APK bundle)
  rm -rf "$OUT/web-$1"
  (cd "apps/$1" && env -u VITE_API_URL -u VITE_PWA VITE_ANDROID_BUILD=1 npx vite build --outDir "../../$OUT/web-$1" --emptyOutDir >/dev/null 2>&1)
  test -f "$OUT/web-$1/index.html"
}
for app in "${APPS[@]}"; do
  if [ "$app" = customer ]; then T=FayzCustomer; NAME=Customer; else T=FayzAdmin; NAME=Admin; fi
  web "$app"
  case "$MODE" in
    simulator)
      xcodebuild -project "$PROJECT" -scheme "$T" -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
        -derivedDataPath "$OUT/dd-sim" CURRENT_PROJECT_VERSION="$BUILD_NUMBER" build -quiet
      mkdir -p "$OUT/sim" && rm -rf "$OUT/sim/$T.app" && cp -R "$OUT/dd-sim/Build/Products/Debug-iphonesimulator/$T.app" "$OUT/sim/" ;;
    device)
      xcodebuild -project "$PROJECT" -scheme "$T" -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
        -derivedDataPath "$OUT/dd-device" CURRENT_PROJECT_VERSION="$BUILD_NUMBER" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build -quiet
      mkdir -p "$OUT/device" && rm -rf "$OUT/device/$T.app" && cp -R "$OUT/dd-device/Build/Products/Release-iphoneos/$T.app" "$OUT/device/" ;;
    archive|ipa)
      A="$ARCH/FayzMarket-$NAME-v$VERSION.xcarchive"; NEW="$ARCH/.tmp-FayzMarket-$NAME.xcarchive"
      SIGN=(CODE_SIGNING_ALLOWED=NO); [ ${#TEAM[@]} -gt 0 ] && SIGN=("${TEAM[@]}")
      if [ "$MODE" = ipa ] && [ ${#TEAM[@]} -eq 0 ]; then echo "IPA needs DEVELOPMENT_TEAM (see docs/IOS_APP_STORE.md)"; exit 2; fi
      rm -rf "$NEW"
      xcodebuild -project "$PROJECT" -scheme "$T" -configuration Release -destination 'generic/platform=iOS' \
        -archivePath "$NEW" CURRENT_PROJECT_VERSION="$BUILD_NUMBER" "${SIGN[@]}" archive -quiet
      rm -rf "$A" && mv "$NEW" "$A"   # replace the previous archive only after the new one succeeded
      if [ "$MODE" = ipa ]; then
        EXP="$OUT/export-$app"; rm -rf "$EXP"; mkdir -p "$EXP"
        cat > "$EXP/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>method</key><string>${IOS_EXPORT_METHOD:-release-testing}</string><key>teamID</key><string>${DEVELOPMENT_TEAM}</string><key>signingStyle</key><string>automatic</string></dict></plist>
PLIST
        xcodebuild -exportArchive -archivePath "$A" -exportOptionsPlist "$EXP/ExportOptions.plist" -exportPath "$EXP" -allowProvisioningUpdates
        IPA=$(ls "$EXP"/*.ipa | head -1); codesign -dv --verbose=2 "$A/Products/Applications/$T.app" 2>&1 | grep -q "TeamIdentifier=$DEVELOPMENT_TEAM"
        mkdir -p dist/iPhone && mv -f "$IPA" "dist/iPhone/FayzMarket-$NAME-v$VERSION.ipa"   # newest signed IPA replaces the old one
      fi ;;
    *) echo "unknown mode $MODE"; exit 2 ;;
  esac
  echo "iOS $T $MODE OK (version $VERSION, build $BUILD_NUMBER)"
done
