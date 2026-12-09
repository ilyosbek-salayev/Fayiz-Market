#!/usr/bin/env bash
# Desktop Admin installers → dist/macOS/FayzMarket-Admin-v<version>.dmg and dist/Windows/FayzMarket-Admin-v<version>.exe.
# electron-builder writes into a temporary folder OUTSIDE the repository (the iCloud-synced repo breaks codesign and
# leaves "… 2" duplicates); only a finished installer is moved into dist/, replacing the previous one.
#   scripts/package-desktop.sh [mac|windows|all]
set -euo pipefail
cd "$(dirname "$0")/.."
WHICH="${1:-all}"; VERSION=$(node -p "require('./package.json').version")
OUT=$(mktemp -d "${TMPDIR:-/tmp}/fayz-desktop.XXXXXX"); trap 'rm -rf "$OUT"' EXIT
export VITE_API_URL=https://fayz-market-api.ilyosbeksalayev240.workers.dev
(cd apps/desktop && npm run prepare:web --silent)
if [ "$WHICH" = mac ] || [ "$WHICH" = all ]; then
  (cd apps/desktop && npx electron-builder --mac dmg --arm64 -c.directories.output="$OUT")
  mkdir -p dist/macOS && mv -f "$(ls "$OUT"/*.dmg | head -1)" "dist/macOS/FayzMarket-Admin-v$VERSION.dmg"
fi
if [ "$WHICH" = windows ] || [ "$WHICH" = all ]; then
  (cd apps/desktop && npx electron-builder --win nsis --x64 -c.directories.output="$OUT")
  mkdir -p dist/Windows && mv -f "$(ls "$OUT"/*.exe | head -1)" "dist/Windows/FayzMarket-Admin-v$VERSION.exe"
fi
env -u VITE_API_URL npm run build:admin --silent >/dev/null   # restore the local admin bundle used by QA
ls -la dist/macOS dist/Windows 2>/dev/null
