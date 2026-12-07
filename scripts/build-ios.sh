#!/usr/bin/env bash
# iPhone customer app (apps/ios). Builds the same customer web app the Android APK ships (base /__app/, API = page
# origin → proxied to production by AppSchemeHandler), then the Xcode target.
#   scripts/build-ios.sh simulator   Debug build for the iOS Simulator (no signing)          → build/ios/sim
#   scripts/build-ios.sh device      Release arm64 build for iPhone, UNSIGNED (compile proof) → build/ios/device
#   scripts/build-ios.sh archive     Release .xcarchive (signed if a team is configured: DEVELOPMENT_TEAM=XXXX)
#   scripts/build-ios.sh ipa         export .ipa from the archive — needs a team, certificate and provisioning profile
set -euo pipefail
cd "$(dirname "$0")/.."
MODE="${1:-simulator}"
OUT="build/ios"
mkdir -p "$OUT"
env -u VITE_API_URL VITE_ANDROID_BUILD=1 npm run build -w @fayz/customer >/dev/null
PROJECT=apps/ios/FayzCustomer.xcodeproj
TEAM_ARGS=()
if [ -n "${DEVELOPMENT_TEAM:-}" ]; then TEAM_ARGS=(DEVELOPMENT_TEAM="$DEVELOPMENT_TEAM" -allowProvisioningUpdates); fi
BUILD_NUMBER="${IOS_BUILD_NUMBER:-$(git rev-list --count HEAD)}"
case "$MODE" in
  simulator)
    xcodebuild -project "$PROJECT" -scheme FayzCustomer -configuration Debug -sdk iphonesimulator \
      -destination 'generic/platform=iOS Simulator' -derivedDataPath "$OUT/dd-sim" CURRENT_PROJECT_VERSION="$BUILD_NUMBER" build -quiet
    rm -rf "$OUT/sim" && mkdir -p "$OUT/sim" && cp -R "$OUT/dd-sim/Build/Products/Debug-iphonesimulator/FayzCustomer.app" "$OUT/sim/" ;;
  device)
    xcodebuild -project "$PROJECT" -scheme FayzCustomer -configuration Release -sdk iphoneos \
      -destination 'generic/platform=iOS' -derivedDataPath "$OUT/dd-device" CURRENT_PROJECT_VERSION="$BUILD_NUMBER" \
      CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build -quiet
    rm -rf "$OUT/device" && mkdir -p "$OUT/device" && cp -R "$OUT/dd-device/Build/Products/Release-iphoneos/FayzCustomer.app" "$OUT/device/" ;;
  archive)
    SIGN=(CODE_SIGNING_ALLOWED=NO)
    if [ -n "${DEVELOPMENT_TEAM:-}" ]; then SIGN=("${TEAM_ARGS[@]}"); fi
    xcodebuild -project "$PROJECT" -scheme FayzCustomer -configuration Release -destination 'generic/platform=iOS' \
      -archivePath "$OUT/FayzCustomer.xcarchive" CURRENT_PROJECT_VERSION="$BUILD_NUMBER" "${SIGN[@]}" archive -quiet ;;
  ipa)
    [ -n "${DEVELOPMENT_TEAM:-}" ] || { echo "IPA export needs DEVELOPMENT_TEAM, an Apple Distribution certificate and a provisioning profile"; exit 2; }
    cat > "$OUT/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>method</key><string>app-store-connect</string><key>teamID</key><string>${DEVELOPMENT_TEAM}</string><key>signingStyle</key><string>automatic</string></dict></plist>
PLIST
    xcodebuild -exportArchive -archivePath "$OUT/FayzCustomer.xcarchive" -exportOptionsPlist "$OUT/ExportOptions.plist" -exportPath "$OUT/ipa" -allowProvisioningUpdates ;;
  *) echo "usage: $0 simulator|device|archive|ipa"; exit 2 ;;
esac
echo "iOS $MODE OK (version 1.2.4, build $BUILD_NUMBER)"
