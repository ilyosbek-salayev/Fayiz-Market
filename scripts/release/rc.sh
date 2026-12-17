#!/usr/bin/env bash
# One release candidate from one commit: everything is built in a fresh copy of HEAD outside the repository (and outside iCloud),
# so neither old build folders nor uncommitted files can get in. dist/ — the installers in use — is NOT touched: the result goes to
# artifacts/rc/<name>/ (git-ignored) and moves to dist/ only after the owner accepted it (PRODUCTION_RULES §10).
#   scripts/release/rc.sh <name> [android aab web worker desktop]      Nothing is uploaded or published.
set -euo pipefail
cd "$(dirname "$0")/../.."; ROOT=$PWD; NAME="${1:?name, e.g. v2-rc1}"; shift; PARTS="${*:-android aab web worker desktop}"
[ -z "$(git status --porcelain --untracked-files=no -- apps packages scripts package.json package-lock.json wrangler.toml)" ] || { echo "commit first: the candidate is built from HEAD" >&2; exit 1; }
COMMIT=$(git rev-parse HEAD); OUT="$ROOT/artifacts/rc/$NAME"; W=$(mktemp -d "${TMPDIR:-/tmp}/fayz-rc.XXXXXX")/src; mkdir -p "$W" "$OUT"; trap 'rm -rf "$(dirname "$W")"' EXIT
git archive HEAD | tar -x -C "$W"; cp -cR node_modules "$W/node_modules" 2>/dev/null || cp -R node_modules "$W/node_modules"
for a in apps/*/node_modules; do [ -d "$a" ] && { cp -cR "$a" "$W/$a" 2>/dev/null || cp -R "$a" "$W/$a"; }; done
[ -f google-services.json ] && cp google-services.json "$W/"   # public Firebase ids of the app, git-ignored
[ -f "$HOME/.fayz-toolchain/env.sh" ] && source "$HOME/.fayz-toolchain/env.sh"
export GITHUB_SHA="$COMMIT"; cd "$W"; echo "candidate $NAME from ${COMMIT:0:7} in $W"
has() { [[ " $PARTS " == *" $1 "* ]]; }
if has web; then node scripts/build-pwa.mjs >/dev/null; (cd build/pwa && rm -f "$OUT/pwa.zip" && zip -qrX "$OUT/pwa.zip" .); echo "web ok"; fi
if has worker; then rm -rf "$OUT/worker"; [ -d build/pwa ] || node scripts/build-pwa.mjs >/dev/null; (cd apps/api && npx wrangler deploy --dry-run --config wrangler.toml --outdir "$OUT/worker" >/dev/null); echo "worker bundle ok (local config, dry run, nothing uploaded)"; fi
if has android; then bash scripts/build-apks.sh -q >/dev/null; cp dist/Android/*.apk "$OUT/"; echo "android ok"; fi
if has aab; then bash scripts/release/build-play-aab.sh; cp artifacts/store/google-play/*.aab "$OUT/"; fi
if has desktop; then bash scripts/package-desktop.sh all >/dev/null; cp dist/macOS/*.dmg dist/Windows/*.exe "$OUT/"; echo "desktop ok"; fi
cd "$ROOT"; node scripts/release/rc-manifest.mjs "$OUT" "$COMMIT"
