#!/usr/bin/env bash
# Puts a finished, signed APK from dist/ on the production download URL (R2 fayz-market-images/releases/, served by
# GET /downloads/<file>) with its SHA-256, then prints what the owner enters in Sozlamalar → «Admin ilova yangilanishi».
# Additive: only a new object under releases/ is written; images and data are not touched.
#   scripts/release/publish-apk.sh admin
set -euo pipefail
cd "$(dirname "$0")/../.."
VERSION=$(node -p "require('./package.json').version")
APP="${1:-admin}"; NAME=$([ "$APP" = customer ] && echo Customer || echo Admin)
SRC="dist/Android/FayzMarket-$NAME-v${VERSION}.apk"; [ -s "$SRC" ] || { echo "missing $SRC" >&2; exit 2; }
source "$HOME/.fayz-toolchain/env.sh"
CODE=$("$ANDROID_HOME/build-tools/35.0.0/aapt2" dump badging "$SRC" | sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p")
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify "$SRC" >/dev/null
SHA=$(shasum -a 256 "$SRC" | cut -d' ' -f1); FILE="FayzMarket-$NAME-v${VERSION}-$CODE.apk"
(cd apps/api && npx wrangler r2 object put "fayz-market-images/releases/$FILE" --remote --env production --file "../../$SRC" \
  --content-type application/vnd.android.package-archive >/dev/null && printf '%s' "$SHA" > "$TMPDIR/fayz-apk.sha256" \
  && npx wrangler r2 object put "fayz-market-images/releases/$FILE.sha256" --remote --env production --file "$TMPDIR/fayz-apk.sha256" --content-type text/plain >/dev/null)
URL="https://fayz-market-api.ilyosbeksalayev240.workers.dev/downloads/$FILE"
got=$(curl -fsS "$URL" | shasum -a 256 | cut -d' ' -f1); hdr=$(curl -fsSI "$URL" | tr -d '\r' | awk -F': ' 'tolower($1)=="x-content-sha256"{print $2}')
[ "$got" = "$SHA" ] && [ "$hdr" = "$SHA" ] || { echo "download checksum mismatch" >&2; exit 1; }
echo "versionCode $CODE"; echo "URL         $URL"; echo "SHA-256     $SHA"
