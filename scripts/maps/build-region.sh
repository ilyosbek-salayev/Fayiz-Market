#!/usr/bin/env bash
# Fayz Map Engine V1 — reproducible regional basemap build (docs/v2/MAP_DATA_PIPELINE.md).
#
#   scripts/maps/build-region.sh khorezm
#
# Input : Geofabrik Uzbekistan extract (verified by its published MD5) in $MAP_BUILD/src.
# Output: $MAP_BUILD/out/<region>-<osm date>/  <region>.osm.pbf (clipped), <region>.pmtiles, build.json.
# Large files never enter Git; they live in ~/FayzMarket-MapBuild (outside iCloud and the repository).
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT=$PWD
REGION="${1:?region name, e.g. khorezm}"
MAP_BUILD="${MAP_BUILD:-$HOME/FayzMarket-MapBuild}"
JAVA="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21}/bin/java"
PLANETILER="${PLANETILER:-$MAP_BUILD/tools/planetiler-0.10.2.jar}"
SRC="$MAP_BUILD/src/uzbekistan-latest.osm.pbf"

# Region bounds (minLon,minLat,maxLon,maxLat) — the administrative region plus a ~20 km buffer so the map does not
# end abruptly at the region border. Add a region here to build it.
case "$REGION" in
  khorezm) BBOX="59.85,40.80,61.95,42.25" ;;   # Xorazm viloyati: Urganch, Xiva + buffer (Qoraqalpogʻiston chekkasi)
  *) echo "unknown region $REGION" >&2; exit 2 ;;
esac

test -s "$SRC" || { echo "missing $SRC — download https://download.geofabrik.de/asia/uzbekistan-latest.osm.pbf" >&2; exit 1; }
EXPECTED=$(cut -d' ' -f1 "$SRC.md5")
ACTUAL=$(md5 -q "$SRC" 2>/dev/null || md5sum "$SRC" | cut -d' ' -f1)
[ "$EXPECTED" = "$ACTUAL" ] || { echo "MD5 mismatch: $ACTUAL != $EXPECTED" >&2; exit 1; }
OSM_TS=$(grep '^timestamp=' "$MAP_BUILD/src/uzbekistan-updates-state.txt" | cut -d= -f2 | tr -d '\\')
DATE=$(echo "$OSM_TS" | cut -c1-10)
OUT="$MAP_BUILD/out/$REGION-$DATE"; mkdir -p "$OUT"

echo "[1/3] clip $REGION ($BBOX) from $(basename "$SRC") ($OSM_TS)"
osmium extract --overwrite --strategy=smart -b "$BBOX" "$SRC" -o "$OUT/$REGION.osm.pbf"

echo "[2/3] tiles: planetiler generate-custom (schema scripts/maps/fayz-schema.yml), z0–14"
"$JAVA" -Xmx3g -jar "$PLANETILER" generate-custom --schema="$ROOT/scripts/maps/fayz-schema.yml" \
  --osm_path="$OUT/$REGION.osm.pbf" --bounds="$BBOX" --minzoom=4 --maxzoom=14 \
  --output="$OUT/$REGION.pmtiles" --force --tmpdir="$OUT/tmp" > "$OUT/planetiler.log" 2>&1 \
  || { tail -30 "$OUT/planetiler.log" >&2; exit 1; }
rm -rf "$OUT/tmp"

echo "[3/3] verify + record"
pmtiles verify "$OUT/$REGION.pmtiles" > "$OUT/verify.txt" 2>&1 || { cat "$OUT/verify.txt" >&2; exit 1; }
pmtiles show "$OUT/$REGION.pmtiles" > "$OUT/show.txt"
node -e '
const fs = require("fs"), crypto = require("crypto");
const [out, region, bbox, osmTs, srcMd5, planetiler] = process.argv.slice(1);
const file = `${out}/${region}.pmtiles`, sha256 = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const tools = { planetiler: planetiler.split("/").pop(), osmium: require("child_process").execSync("osmium --version").toString().split("\n")[0], pmtiles: require("child_process").execSync("pmtiles version 2>&1 || true").toString().trim(), java: process.env.JAVA_VERSION || "" };
fs.writeFileSync(`${out}/build.json`, JSON.stringify({ region, schema: "fayz-v1", bounds: bbox.split(",").map(Number), minzoom: 4, maxzoom: 14,
  source: { url: "https://download.geofabrik.de/asia/uzbekistan-latest.osm.pbf", md5: srcMd5, osmTimestamp: osmTs, license: "ODbL-1.0", attribution: "© OpenStreetMap contributors" },
  output: { file: `${region}.pmtiles`, bytes: fs.statSync(file).size, sha256 }, tools, builtAt: new Date().toISOString() }, null, 2));
console.log(JSON.stringify({ bytes: fs.statSync(file).size, sha256 }));
' "$OUT" "$REGION" "$BBOX" "$OSM_TS" "$ACTUAL" "$PLANETILER"
echo "done: $OUT"
