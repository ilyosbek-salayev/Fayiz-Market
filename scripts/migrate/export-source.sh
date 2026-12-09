#!/usr/bin/env bash
# Step 1 of docs/CLIENT_MIGRATION.md — READ-ONLY snapshot of the current production: D1 SQL export, table counts,
# every R2 image the database references (downloaded through the public /images/ route) and SHA-256 manifests.
# Output goes OUTSIDE the repository (private data):  scripts/migrate/export-source.sh [~/FayzMarket-Private/migration/<ts>]
set -euo pipefail
cd "$(dirname "$0")/../.."
SRC_URL="${SRC_URL:-https://fayz-market-api.ilyosbeksalayev240.workers.dev}"
OUT="${1:-$HOME/FayzMarket-Private/migration/$(date -u +%Y%m%d-%H%M%S)}"
case "$OUT" in "$PWD"*) echo "refusing to write private data inside the repository" >&2; exit 2;; esac
mkdir -p "$OUT/r2"; chmod 700 "$OUT"
cd apps/api
npx wrangler d1 time-travel info fayz-market --env production | grep -o "bookmark is '[^']*'" > "$OUT/d1-bookmark.txt"
npx wrangler d1 export fayz-market --remote --env production --output "$OUT/d1.sql" >/dev/null
npx wrangler d1 execute fayz-market --remote --env production --json --command \
  "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s)[0].results.map(r=>r.name).join("\n")))' > "$OUT/tables.txt"
Q=$(awk '{printf "%s(SELECT COUNT(*) FROM \"%s\") AS \"%s\"", (NR>1?",":"SELECT "), $1, $1}' "$OUT/tables.txt")
npx wrangler d1 execute fayz-market --remote --env production --json --command "$Q" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s)[0].results[0],null,1)))' > "$OUT/counts.json"
cd ../..
grep -oE '/images/[a-f0-9]{32}\.(png|jpg|webp)' "$OUT/d1.sql" | sort -u | sed 's#/images/##' > "$OUT/r2-keys.txt" || true
while read -r key; do [ -n "$key" ] && curl -fsS "$SRC_URL/images/$key" -o "$OUT/r2/$key"; done < "$OUT/r2-keys.txt"
(cd "$OUT" && shasum -a 256 d1.sql > SHA256SUMS.txt && (cd r2 && shasum -a 256 * 2>/dev/null || true) > r2-SHA256SUMS.txt)
echo "snapshot: $OUT  ($(wc -l < "$OUT/tables.txt" | tr -d ' ') tables, $(wc -l < "$OUT/r2-keys.txt" | tr -d ' ') images)"
