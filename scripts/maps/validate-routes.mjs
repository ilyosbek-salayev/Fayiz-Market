// Fayz Navigation Engine V1 — regional route validation (≥ 100 cases) on the real Khorezm graph.
//   node scripts/maps/validate-routes.mjs [--gh http://localhost:8989]
// Points: public OSM places/POI and synthetic points on named streets (seeded, reproducible) — never customer data.
// Every route is checked edge by edge (routeViolations); car and foot are compared with a locally run GraphHopper
// 11.1 (independent implementation, same OSM extract) when --gh is given. Length agreement alone is not proof of
// legality, so legality is checked separately.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { loadNav } from './navlib.mjs';

const nav = await loadNav();
const ROOT = new URL('../..', import.meta.url).pathname;
const BUILD = process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild');
const dir = path.join(BUILD, 'out', readdirSync(path.join(BUILD, 'out')).filter(d => d.startsWith('khorezm-')).sort().at(-1));
const GH = process.argv.includes('--gh') ? process.argv[process.argv.indexOf('--gh') + 1] : null;
const OUT = path.join(ROOT, 'artifacts/reports/phase06'); mkdirSync(OUT, { recursive: true });

const m0 = process.memoryUsage().heapUsed, t0 = performance.now();
const gz = readFileSync(path.join(dir, 'khorezm.graph.bin.gz')), raw = gunzipSync(gz);
const tDecomp = performance.now();
const g = nav.deserializeGraph(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const tLoad = performance.now();
const router = new nav.Router(g); router.index();
const tIndex = performance.now();
const init = { decompressMs: Math.round(tDecomp - t0), deserializeMs: Math.round(tLoad - tDecomp), spatialIndexMs: Math.round(tIndex - tLoad), heapMB: Math.round((process.memoryUsage().heapUsed - m0) / 1048576) };

// Seeded PRNG for reproducible synthetic points.
let seed = 20261214; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const search = JSON.parse(readFileSync(path.join(dir, 'khorezm.search.json'), 'utf8'));
const place = name => { const p = search.places.find(x => x[0] === name); return p && { lat: p[3] / 1e5, lng: p[4] / 1e5, name }; };
const URG = place('Urganch'), KHIVA = place('Xiva') || place('Хива');
const inBox = (p, c, d) => Math.abs(p.lat - c.lat) < d && Math.abs(p.lng - c.lng) < d * 1.3;
// Named-street sample points in Urgench and Khiva; POIs; villages; segments by class for dead ends / narrow roads.
const streetPts = c => search.streets.filter(s => s[3].length && inBox({ lat: s[3][0] / 1e5, lng: s[3][1] / 1e5 }, c, 0.05)).map(s => { const k = Math.floor(rnd() * (s[3].length / 2)) * 2; return { lat: s[3][k] / 1e5, lng: s[3][k + 1] / 1e5, name: s[0] }; });
const pois = cls => search.pois.filter(p => p[2] === cls).map(p => ({ lat: p[3] / 1e5, lng: p[4] / 1e5, name: p[0] }));
const villages = search.places.filter(p => ['village', 'town'].includes(p[2])).map(p => ({ lat: p[3] / 1e5, lng: p[4] / 1e5, name: p[0] }));
const segPts = pred => { const out = []; for (let s = 0; s < g.segFrom.length; s++) if (pred(s)) { const a = g.segGeomStart[s] + Math.floor(g.segGeomCount[s] / 2); out.push({ lat: g.geom[a * 2] / 1e6, lng: g.geom[a * 2 + 1] / 1e6, name: `seg ${s}` }); } return out; };
const CLS = name => nav.CLASSES.indexOf(name);
const deadEnds = segPts(s => { const a = g.segFrom[s], b = g.segTo[s]; return (g.outStart[a + 1] - g.outStart[a] === 1 || g.outStart[b + 1] - g.outStart[b] === 1) && g.segClass[s] === CLS('residential') && inBox({ lat: g.nodeLat[a], lng: g.nodeLng[a] }, URG, 0.04); });
const narrow = segPts(s => [CLS('living_street'), CLS('service')].includes(g.segClass[s]) && inBox({ lat: g.nodeLat[g.segFrom[s]], lng: g.nodeLng[g.segFrom[s]] }, URG, 0.04));
const mains = segPts(s => [CLS('primary'), CLS('secondary'), CLS('trunk')].includes(g.segClass[s]) && inBox({ lat: g.nodeLat[g.segFrom[s]], lng: g.nodeLng[g.segFrom[s]] }, URG, 0.05));
const pick = (arr, n) => Array.from({ length: n }, () => arr[Math.floor(rnd() * arr.length)]).filter(Boolean);
const uS = streetPts(URG), kS = KHIVA ? streetPts(KHIVA) : [];
const cases = [];
const add = (profile, group, a, b) => a && b && cases.push({ profile, group, a, b });
for (let i = 0; i < 30; i++) add('car', 'Urganch streets', pick(uS, 1)[0], pick(uS, 1)[0]);
for (let i = 0; i < 10; i++) add('car', 'Xiva streets', pick(kS, 1)[0], pick(kS, 1)[0]);
for (let i = 0; i < 8; i++) add('car', 'Urganch → Xiva / villages', pick(uS, 1)[0], i < 4 ? pick(kS, 1)[0] : pick(villages, 1)[0]);
for (let i = 0; i < 6; i++) add('car', 'main roads', pick(mains, 1)[0], pick(mains, 1)[0]);
for (let i = 0; i < 6; i++) add('car', 'dead ends', pick(uS, 1)[0], pick(deadEnds, 1)[0]);
for (let i = 0; i < 6; i++) add('car', 'narrow / service', pick(narrow, 1)[0], pick(uS, 1)[0]);
for (let i = 0; i < 4; i++) add('car', 'to hospitals / markets', pick(uS, 1)[0], pick([...pois('hospital'), ...pois('marketplace'), ...pois('clinic')].filter(p => inBox(p, URG, 0.05)), 1)[0]);
for (let i = 0; i < 15; i++) add('moto', 'Urganch scooter', pick(uS, 1)[0], pick(uS, 1)[0]);
for (let i = 0; i < 10; i++) add('bike', 'Urganch bicycle', pick(uS, 1)[0], pick(uS, 1)[0]);
for (let i = 0; i < 10; i++) add('foot', 'Urganch walking', (a => a)(pick(uS, 1)[0]), (p => p)(pick(uS, 1)[0]));
// Every real turn restriction in the extract: from the from-way next to the via node to the to-way next to it.
// routeViolations() checks every route against all forbidden sequences, so a forbidden turn would be a violation.
const restr = JSON.parse(readFileSync(path.join(dir, 'restrictions.json'), 'utf8'));
const segNextTo = (way, viaOsm) => { for (let s = 0; s < g.segFrom.length; s++) if (g.segWay[s] === way && (g.nodeOsm[g.segFrom[s]] === viaOsm || g.nodeOsm[g.segTo[s]] === viaOsm)) { let geo = nav.segmentGeometry(g, s); if (g.nodeOsm[g.segTo[s]] === viaOsm) geo = geo.reverse(); const f = Math.min(0.75, 25 / Math.max(1, g.segLen[s])) ; let need = Math.max(f, 0.25) * g.segLen[s]; for (let k = 1; k < geo.length; k++) { const d = nav.haversine(geo[k - 1][0], geo[k - 1][1], geo[k][0], geo[k][1]); if (d >= need) { const t = need / d; return { lat: geo[k - 1][0] + (geo[k][0] - geo[k - 1][0]) * t, lng: geo[k - 1][1] + (geo[k][1] - geo[k - 1][1]) * t, name: `way ${way}` }; } need -= d; } return { lat: geo.at(-1)[0], lng: geo.at(-1)[1], name: `way ${way}` }; } return null; };
for (const r of restr) if (r.via?.type === 'n') { const a = segNextTo(r.from, r.via.ref), b = segNextTo(r.to, r.via.ref), v = [...g.nodeOsm].indexOf(r.via.ref);
  // The driver is on the from-way heading to the via node (a moving courier's GPS course).
  if (a && b && v >= 0) cases.push({ profile: 'car', group: `turn restriction ${r.restriction}`, a, b, heading: nav.bearing(a.lat, a.lng, g.nodeLat[v], g.nodeLng[v]) }); }
add('car', 'boundary: outside coverage', URG, { lat: 39.65, lng: 66.96, name: 'Samarqand' });
add('car', 'boundary: desert far from roads', URG, { lat: 42.15, lng: 61.85, name: 'synthetic desert point' });

const ghRoute = async (c) => {
  if (!GH || !['car', 'foot'].includes(c.profile)) return null;
  try { const j = await (await fetch(`${GH}/route?point=${c.a.lat},${c.a.lng}&point=${c.b.lat},${c.b.lng}&profile=${c.profile}&points_encoded=false&instructions=false`)).json(); return j.paths ? { d: j.paths[0].distance, t: j.paths[0].time / 1000 } : { error: j.message }; } catch (e) { return { error: String(e) }; }
};
const rows = [], times = [];
for (const c of cases) {
  const t = performance.now();
  const r = router.route(c.a, c.b, { profile: c.profile, maxSnapM: 150, walkLastM: c.profile === 'foot' ? 0 : 500, originHeading: c.heading ?? null });
  const ms = performance.now() - t; times.push(ms);
  const v = r.route ? nav.routeViolations(g, r.route, c.profile) : [];
  const gh = await ghRoute(c);
  rows.push({ profile: c.profile, group: c.group, from: c.a.name, to: c.b.name, a: [+c.a.lat.toFixed(5), +c.a.lng.toFixed(5)], b: [+c.b.lat.toFixed(5), +c.b.lng.toFixed(5)], status: r.status, violationList: v.slice(0, 3), distanceM: r.route?.distanceM ?? null, durationS: r.route?.durationS ?? null,
    violations: v.length, walkM: r.route?.finalWalk?.distanceM ?? 0, snap: r.route ? `${r.route.from.confidence}/${r.route.to.confidence}` : '', ms: Math.round(ms * 10) / 10,
    gh: gh?.d ? Math.round(gh.d) : gh?.error ? 'no route' : null, ratio: gh?.d && r.route ? Math.round(r.route.distanceM / gh.d * 100) / 100 : null });
}
const q = p => { const s = [...times].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 10) / 10; };
const ready = rows.filter(r => r.status === 'ROUTE_READY'), compared = rows.filter(r => typeof r.ratio === 'number');
const summary = { cases: rows.length, ready: ready.length, statuses: rows.reduce((m, r) => (m[r.status] = (m[r.status] || 0) + 1, m), {}), violations: rows.reduce((s, r) => s + r.violations, 0),
  timingMs: { p50: q(0.5), p95: q(0.95), max: Math.round(Math.max(...times)) }, init,
  graphhopper: GH ? { compared: compared.length, within10pct: compared.filter(r => Math.abs(r.ratio - 1) <= 0.1).length, within25pct: compared.filter(r => Math.abs(r.ratio - 1) <= 0.25).length, outliers: compared.filter(r => Math.abs(r.ratio - 1) > 0.25).map(r => `${r.group}: ${r.from} → ${r.to} ours ${r.distanceM} m / GH ${r.gh} m`), bothNoRoute: rows.filter(r => r.status !== 'ROUTE_READY' && r.gh === 'no route').length, onlyOursNoRoute: rows.filter(r => r.status !== 'ROUTE_READY' && typeof r.gh === 'number').map(r => `${r.group}: ${r.from} → ${r.to} (${r.status})`) } : 'not run',
  runtime: { node: process.version, platform: `${process.platform} ${process.arch}` } };
writeFileSync(path.join(OUT, 'regional-routes.json'), JSON.stringify({ summary, rows }, null, 1));
writeFileSync(path.join(OUT, 'regional-routes.csv'), ['profile,group,from,to,status,distanceM,durationS,violations,snap,ms,ghM,ratio', ...rows.map(r => [r.profile, r.group, r.from, r.to, r.status, r.distanceM, r.durationS, r.violations, r.snap, r.ms, r.gh, r.ratio].map(x => `"${String(x ?? '').replace(/"/g, '""')}"`).join(','))].join('\n'));
console.log(JSON.stringify(summary, null, 1));
