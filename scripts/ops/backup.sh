#!/usr/bin/env bash
# Production backup routine (docs/v2/BACKUP_AND_RECOVERY.md). READ-ONLY on Cloudflare; writes only to
# ~/FayzMarket-Private/migration/ (outside the repository and iCloud Documents).
#   scripts/ops/backup.sh            snapshot → permissions → checksum verify → local restore rehearsal → retention
#   KEEP=8 scripts/ops/backup.sh     number of snapshots to keep (older ones are moved to the Trash, never deleted)
# There is deliberately no restore-to-production step here: restoring over production needs the owner's explicit
# approval and the manual procedure in docs/DATABASE_POLICY.md ("Recovery").
set -euo pipefail
export WRANGLER_HIDE_BANNER=true
cd "$(dirname "$0")/../.."
BASE="$HOME/FayzMarket-Private/migration"
KEEP="${KEEP:-8}"
TS="$(date -u +%Y%m%d-%H%M%S)"
OUT="$BASE/$TS"
case "$OUT" in "$PWD"*) echo "refusing to write a backup inside the repository" >&2; exit 2;; esac
mkdir -p "$BASE"; chmod 700 "$HOME/FayzMarket-Private" "$BASE"

echo "[backup] snapshot → $OUT"
bash scripts/migrate/export-source.sh "$OUT" | tail -1
find "$OUT" -type d -exec chmod 700 {} + ; find "$OUT" -type f -exec chmod 600 {} +

echo "[backup] verify checksums"
(cd "$OUT" && shasum -a 256 -c SHA256SUMS.txt >/dev/null) || { echo "[backup] FAIL: d1.sql checksum mismatch" >&2; exit 1; }
if [ -s "$OUT/r2-SHA256SUMS.txt" ]; then (cd "$OUT/r2" && shasum -a 256 -c ../r2-SHA256SUMS.txt >/dev/null) || { echo "[backup] FAIL: R2 checksum mismatch" >&2; exit 1; }; fi
[ "$(wc -l < "$OUT/r2-keys.txt" | tr -d ' ')" = "$(find "$OUT/r2" -type f | wc -l | tr -d ' ')" ] || { echo "[backup] FAIL: not every referenced image was saved" >&2; exit 1; }

echo "[backup] restore rehearsal (fresh local SQLite, no Cloudflare resource touched)"
node scripts/migrate/rehearse-import.mjs "$OUT" > "$OUT/rehearsal.txt" 2>&1 || { cat "$OUT/rehearsal.txt" >&2; echo "[backup] FAIL: rehearsal" >&2; exit 1; }
chmod 600 "$OUT/rehearsal.txt"
grep -c '^PASS' "$OUT/rehearsal.txt" | xargs -I{} echo "[backup] rehearsal PASS checks: {}"

# Retention: newest $KEEP snapshot folders stay; older ones go to the Trash (PRODUCTION_RULES §10: nothing deleted outright).
mapfile_list=$(ls -1d "$BASE"/2*/ 2>/dev/null | sort -r | tail -n +"$((KEEP + 1))" || true)
for old in $mapfile_list; do mv "$old" "$HOME/.Trash/fayz-backup-$(basename "$old")" && echo "[backup] moved to Trash: $(basename "$old")"; done

printf 'last_backup=%s\npath=%s\nd1_sha256=%s\n' "$TS" "$OUT" "$(cut -c1-64 "$OUT/SHA256SUMS.txt")" > "$BASE/LATEST.txt"; chmod 600 "$BASE/LATEST.txt"
echo "[backup] OK $TS"
