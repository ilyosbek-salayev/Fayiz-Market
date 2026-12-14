// Fayz Map Engine V1 — compact regional address index from the same OSM extract as the tiles.
//   node scripts/maps/build-search.mjs khorezm        (after scripts/maps/build-region.sh khorezm)
// Output: $MAP_BUILD/out/<region>-<date>/<region>.search.json — places, streets (sample points), house numbers, POI.
// Coordinates are integers in 1e-5 degrees (~1 m). Only OSM data is used: no customer, courier or order data.
import { execFileSync } from 'node:child_process';
import { createReadStream, readFileSync, readdirSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { normalizeText } from '../../packages/ui/src/map-normalize.ts';

const region = process.argv[2] || 'khorezm';
const BUILD = process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild');
const dirs = readdirSync(path.join(BUILD, 'out')).filter(d => d.startsWith(region + '-')).sort();
if (!dirs.length) throw new Error(`build the tiles first: scripts/maps/build-region.sh ${region}`);
const OUT = path.join(BUILD, 'out', dirs.at(-1));
const build = JSON.parse(readFileSync(path.join(OUT, 'build.json'), 'utf8'));
const filtered = path.join(OUT, 'search.osm.pbf'), seq = path.join(OUT, 'search.geojsonseq');
execFileSync('osmium', ['tags-filter', '-O', '-o', filtered, path.join(OUT, `${region}.osm.pbf`), 'nwr/place',
  'w/highway=primary,secondary,tertiary,residential,unclassified,living_street,trunk,motorway,service,pedestrian',
  'nwr/addr:housenumber', 'nwr/amenity', 'nwr/shop', 'nwr/tourism', 'nwr/healthcare', 'nwr/office', 'nwr/historic', 'nwr/leisure']);
// `-a type,id`: every feature carries its OSM identity, so a closed way exported as both line and area counts once.
execFileSync('osmium', ['export', '-O', '-f', 'geojsonseq', '-a', 'type,id', '--geometry-types=point,linestring,polygon', '-o', seq, filtered]);

const E5 = v => Math.round(v * 1e5);
const centroid = g => {
  if (g.type === 'Point') return g.coordinates;
  const ring = g.type === 'LineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0][0];
  let x = 0, y = 0; for (const [a, b] of ring) { x += a; y += b; } return [x / ring.length, y / ring.length];
};
const metres = (a, b) => { const k = Math.PI / 180, dx = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * k) * 111320, dy = (b[1] - a[1]) * 110540; return Math.hypot(dx, dy); };
const alt = p => [...new Set([p['name:uz'], p['name:ru'], p['name:en'], p['name:uz-Cyrl'], p.old_name].filter(v => v && v !== p.name))].join('|');

const places = [], pois = [], ways = [], houses = [], seen = new Set(); let duplicates = 0;
const rl = createInterface({ input: createReadStream(seq), crlfDelay: Infinity });
for await (const raw of rl) {
  const line = raw.replace(/^\x1e/, ''); if (!line.trim()) continue;
  const f = JSON.parse(line), p = f.properties || {}, g = f.geometry; if (!g) continue;
  const osmKey = `${p['@type'] || '?'}${p['@id'] || Math.random()}`; if (seen.has(osmKey)) { duplicates++; continue; } seen.add(osmKey);
  if (p.place && p.name && g.type === 'Point') { places.push([p.name, alt(p), p.place, E5(g.coordinates[1]), E5(g.coordinates[0])]); continue; }
  if (p.highway && p.name && g.type === 'LineString') { ways.push({ name: p.name, alt: alt(p), coords: g.coordinates }); continue; }
  if (p['addr:housenumber']) { const c = centroid(g); houses.push({ street: p['addr:street'] || '', place: p['addr:city'] || p['addr:place'] || '', number: String(p['addr:housenumber']).slice(0, 16), c }); }
  const cls = p.amenity || p.shop && 'shop' || p.tourism || p.healthcare && 'health' || p.office && 'office' || p.historic && 'historic' || p.leisure;
  if (cls && p.name) { const c = centroid(g); pois.push([p.name, alt(p), String(cls), E5(c[1]), E5(c[0])]); }
}

// Streets: ways with the same normalised name are one street when they are within 1.5 km of each other.
const byName = new Map();
for (const w of ways) { const key = normalizeText(w.name); if (!key) continue; (byName.get(key) || byName.set(key, []).get(key)).push(w); }
const streets = [];
const nearestPlace = c => { let best = -1, d = Infinity; places.forEach((pl, i) => { if (!['city', 'town', 'village', 'suburb'].includes(pl[2])) return; const m = metres(c, [pl[4] / 1e5, pl[3] / 1e5]); if (m < d) { d = m; best = i; } }); return best; };
for (const [, list] of byName) {
  const clusters = [];
  for (const w of list) {
    const mid = w.coords[Math.floor(w.coords.length / 2)];
    const hit = clusters.find(cl => cl.ways.some(o => metres(o.coords[Math.floor(o.coords.length / 2)], mid) < 1500));
    (hit ? hit.ways : clusters[clusters.push({ ways: [] }) - 1].ways).push(w);
  }
  for (const cl of clusters) {
    // Sample points every ~70 m along the ways (reverse geocoding uses them), at most 80 per street.
    const pts = [];
    for (const w of cl.ways) { let last = null; for (const c of w.coords) { if (!last || metres(last, c) >= 70) { pts.push(c); last = c; } } const end = w.coords.at(-1); if (last !== end) pts.push(end); }
    const step = Math.max(1, Math.ceil(pts.length / 80)), sample = pts.filter((_, i) => i % step === 0);
    const mid = sample[Math.floor(sample.length / 2)];
    streets.push([cl.ways[0].name, cl.ways.map(w => w.alt).find(Boolean) || '', nearestPlace(mid), sample.flatMap(([lng, lat]) => [E5(lat), E5(lng)])]);
  }
}
// House numbers point at their street (same normalised addr:street, nearest cluster); otherwise a name-only street.
const streetIndex = new Map(); streets.forEach((s, i) => { const k = normalizeText(s[0]); (streetIndex.get(k) || streetIndex.set(k, []).get(k)).push(i); });
const houseRows = [];
for (const h of houses) {
  let idx = -1;
  if (h.street) {
    const k = normalizeText(h.street); const cand = streetIndex.get(k) || [];
    let d = Infinity; for (const i of cand) { const pts = streets[i][3]; for (let j = 0; j < pts.length; j += 2) { const m = metres(h.c, [pts[j + 1] / 1e5, pts[j] / 1e5]); if (m < d) { d = m; idx = i; } } }
    if (idx < 0 || d > 3000) { streets.push([h.street, '', nearestPlace(h.c), []]); idx = streets.length - 1; streetIndex.set(k, [...cand, idx]); }
  }
  houseRows.push([idx, h.number, E5(h.c[1]), E5(h.c[0])]);
}
const index = {
  v: 1, region, schema: 'fayz-search-v1', osmTimestamp: build.source.osmTimestamp, attribution: '© OpenStreetMap contributors', license: 'ODbL-1.0',
  bounds: build.bounds, counts: { places: places.length, streets: streets.length, houses: houseRows.length, housesWithStreet: houseRows.filter(h => h[0] >= 0).length, pois: pois.length, duplicateExportsSkipped: duplicates },
  places, streets, houses: houseRows, pois,
};
const file = path.join(OUT, `${region}.search.json`);
writeFileSync(file, JSON.stringify(index));
rmSync(filtered, { force: true }); rmSync(seq, { force: true });
const bytes = statSync(file).size, sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
build.search = { file: `${region}.search.json`, bytes, sha256, counts: index.counts };
writeFileSync(path.join(OUT, 'build.json'), JSON.stringify(build, null, 2));
console.log(JSON.stringify(build.search));
