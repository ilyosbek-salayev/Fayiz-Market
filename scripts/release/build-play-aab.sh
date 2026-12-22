#!/usr/bin/env bash
# Signed Google Play bundle for Fayz Market CUSTOMER only (docs/GOOGLE_PLAY_RELEASE.md). The private upload key and
# its password live outside the repository (~/FayzMarket-Private/signing, mode 600); they are read into environment
# variables for this process only and never printed. The sideloaded APKs keep their own certificate.
#   scripts/release/build-play-aab.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
VERSION=$(node -p "require('./package.json').version")
KEYDIR="${FAYZ_SIGNING_DIR:-$HOME/FayzMarket-Private/signing}"
STORE="$KEYDIR/fayz-customer-upload.jks"; PASSFILE="$KEYDIR/upload-store-password.txt"; CERT="$KEYDIR/upload_certificate.pem"
for f in "$STORE" "$PASSFILE" "$CERT"; do [ -s "$f" ] || { echo "missing $f (see docs/GOOGLE_PLAY_RELEASE.md)" >&2; exit 2; }; done
source "$HOME/.fayz-toolchain/env.sh"
VITE_ANDROID_BUILD=1 npm run -s build -w @fayz/customer >/dev/null
rm -rf apps/android/customer/src/main/assets && mkdir -p apps/android/customer/src/main/assets && cp -R apps/customer/dist/. apps/android/customer/src/main/assets/
export FAYZ_UPLOAD_STORE_FILE="$STORE" FAYZ_UPLOAD_KEY_ALIAS=upload
FAYZ_UPLOAD_STORE_PASSWORD="$(head -n1 "$PASSFILE")"; export FAYZ_UPLOAD_STORE_PASSWORD FAYZ_UPLOAD_KEY_PASSWORD="$FAYZ_UPLOAD_STORE_PASSWORD"
(cd apps/android && ./gradlew :customer:bundleRelease -PfayzPlay --no-daemon -q)
unset FAYZ_UPLOAD_STORE_PASSWORD FAYZ_UPLOAD_KEY_PASSWORD
AAB=apps/android/customer/build/outputs/bundle/release/customer-release.aab
# The bundle must be signed with exactly the upload certificate (never the debug key).
want=$(openssl x509 -in "$CERT" -noout -fingerprint -sha256 | cut -d= -f2 | tr -d ':' | tr A-F a-f)
got=$(keytool -printcert -jarfile "$AAB" 2>/dev/null | awk '/SHA256:/{print $2; exit}' | tr -d ':' | tr A-F a-f)
[ -n "$got" ] && [ "$got" = "$want" ] || { echo "AAB is not signed with the upload key" >&2; exit 1; }
keytool -printcert -jarfile "$AAB" 2>/dev/null | grep -q "Android Debug" && { echo "debug certificate found — refusing" >&2; exit 1; }
mkdir -p artifacts/store/google-play
cp "$AAB" artifacts/store/google-play/.FayzMarket-Customer-v${VERSION}.aab.tmp && mv -f artifacts/store/google-play/.FayzMarket-Customer-v${VERSION}.aab.tmp artifacts/store/google-play/FayzMarket-Customer-v${VERSION}.aab
echo "signed with upload key ${want:0:16}… → artifacts/store/google-play/FayzMarket-Customer-v${VERSION}.aab ($(shasum -a 256 artifacts/store/google-play/FayzMarket-Customer-v${VERSION}.aab | cut -c1-16)…)"
