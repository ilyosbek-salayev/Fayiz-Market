// Fayz Navigation Engine V1 — road graph from the ORIGINAL regional OSM extract (not from map tiles).
//   node scripts/maps/build-graph.mjs khorezm        (after scripts/maps/build-region.sh khorezm)
// Output (outside Git, $MAP_BUILD/out/<region>-<date>/): <region>.graph.bin.gz, graph.json (meta, counts, quality,
// checksums), data-quality.json (address / road attribute coverage). Docs: docs/v2/ROAD_GRAPH_PIPELINE.md
import { execFileSync } from 'node:child_process';
import { createReadStream, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { loadNav } from './navlib.mjs';
const { buildGraph, serializeGraph, components } = await loadNav();

const region = process.argv[2] || 'khorezm';
const BUILD = process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild');
const dir = readdirSync(path.join(BUILD, 'out')).filter(d => d.startsWith(region + '-')).sort().at(-1);
if (!dir) throw new Error(`build the region first: scripts/maps/build-region.sh ${region}`);
const OUT = path.join(BUILD, 'out', dir);
const build = JSON.parse(readFileSync(path.join(OUT, 'build.json'), 'utf8'));
const filtered = path.join(OUT, 'graph-src.osm.pbf'), opl = path.join(OUT, 'graph-src.opl');
const t0 = Date.now();
execFileSync('osmium', ['tags-filter', '-O', '-o', filtered, path.join(OUT, `${region}.osm.pbf`), 'w/highway', 'r/type=restriction',
  'n/barrier', 'n/highway=traffic_signals,stop,give_way,crossing,mini_roundabout', 'n/entrance', 'nwr/addr:housenumber', 'w/building',
  'w/waterway=river,canal,ditch,drain,stream', 'w/barrier=wall,fence,retaining_wall,city_wall,hedge']);
execFileSync('osmium', ['cat', '-O', '-f', 'opl', '-o', opl, filtered]);

const unesc = s => s.replace(/%([0-9a-fA-F]+)%/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
const tagsOf = field => { const t = {}; if (!field) return t; for (const kv of field.split(',')) { const i = kv.indexOf('='); if (i > 0) t[unesc(kv.slice(0, i))] = unesc(kv.slice(i + 1)); } return t; };
const nodes = new Map(), ways = [], relations = [], barrierWays = [], buildingWays = [];
let addrNodes = 0, entrances = 0;
const rl = createInterface({ input: createReadStream(opl), crlfDelay: Infinity });
for await (const line of rl) {
  const parts = line.split(' '), kind = line[0], id = Number(parts[0].slice(1)), f = {};
  for (const p of parts.slice(1)) f[p[0]] = p.slice(1);
  if (kind === 'n') {
    const tags = tagsOf(f.T);
    nodes.set(id, { id, lat: Number(f.y), lng: Number(f.x), tags: Object.keys(tags).length ? tags : undefined });
    if (tags['addr:housenumber']) addrNodes++; if (tags.entrance) entrances++;
  } else if (kind === 'w') {
    const tags = tagsOf(f.T), refs = (f.N || '').split(',').filter(Boolean).map(r => Number(r.slice(1)));
    if (tags.highway) ways.push({ id, tags, refs });
    else if (tags.waterway || tags.barrier) barrierWays.push({ tags, refs });
    if (tags.building) buildingWays.push({ id, tags });
  } else if (kind === 'r') {
    const tags = tagsOf(f.T), members = (f.M || '').split(',').filter(Boolean).map(m => { const at = m.indexOf('@'); return { type: m[0], ref: Number(m.slice(1, at)), role: unesc(m.slice(at + 1)) }; });
    relations.push({ id, tags, members });
  }
}
const snapBarriers = barrierWays.map(w => w.refs.map(r => nodes.get(r)).filter(Boolean).map(n => [n.lat, n.lng]));
const version = `${build.source.osmTimestamp.slice(0, 10)}-g1`;
const { graph, warnings } = buildGraph({ nodes, ways, relations, snapBarriers }, { region, version, source: { osm: build.source, pbfMd5: build.source.md5 }, bounds: build.bounds, builtAt: build.source.osmTimestamp });
for (const p of ['moto', 'bike', 'foot']) { const c = components(graph, p); graph.meta.counts[`${p}Components`] = c.count; graph.meta.counts[`${p}LargestComponentShare`] = c.largestShare; }
const bin = serializeGraph(graph), gz = gzipSync(bin, { level: 9 });
const file = path.join(OUT, `${region}.graph.bin.gz`);
writeFileSync(file, gz);
const sha256 = createHash('sha256').update(gz).digest('hex');

// ---- data quality (addresses, entrances, road attributes) ----
const hw = ways.filter(w => /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|track|road)(_link)?$/.test(w.tags.highway));
const lenOf = w => { let d = 0; for (let i = 1; i < w.refs.length; i++) { const a = nodes.get(w.refs[i - 1]), b = nodes.get(w.refs[i]); if (a && b) { const k = Math.PI / 180, x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * k) * 111320, y = (b.lat - a.lat) * 110540; d += Math.hypot(x, y); } } return d; };
const total = hw.reduce((s, w) => s + lenOf(w), 0), share = pred => Math.round(hw.filter(pred).reduce((s, w) => s + lenOf(w), 0) / total * 1000) / 10;
const search = JSON.parse(readFileSync(path.join(OUT, `${region}.search.json`), 'utf8'));
const houseValid = search.houses.filter(h => /^[0-9]{1,4}[0-9A-Za-zА-Яа-яЁё/ -]{0,8}$/.test(h[1]));
const uniq = new Set(search.houses.map(h => `${h[0]}|${String(h[1]).toLowerCase().replace(/\s+/g, '')}|${Math.round(h[2] / 20)}|${Math.round(h[3] / 20)}`));
const withStreet = search.houses.filter(h => h[0] >= 0), withStreetGeom = search.houses.filter(h => h[0] >= 0 && search.streets[h[0]][3].length > 0);
const quality = {
  dataset: { osmTimestamp: build.source.osmTimestamp, md5: build.source.md5, bounds: build.bounds },
  addresses: { indexRecords: search.houses.length, osmAddressObjects: addrNodes + buildingWays.filter(w => w.tags['addr:housenumber']).length, validNumberFormat: houseValid.length, uniqueRecords: uniq.size,
    withAddrStreet: withStreet.length, withAddrStreetPct: Math.round(withStreet.length / search.houses.length * 1000) / 10, withStreetGeometry: withStreetGeom.length, withStreetGeometryPct: Math.round(withStreetGeom.length / search.houses.length * 1000) / 10,
    note: 'index records = OSM objects with addr:housenumber; not verified physical addresses' },
  buildings: { count: buildingWays.length, entranceNodes: entrances, entrancePct: buildingWays.length ? Math.round(entrances / buildingWays.length * 10000) / 100 : 0 },
  roads: { ways: hw.length, km: Math.round(total / 100) / 10, maxspeedPct: share(w => !!(w.tags.maxspeed || w.tags['maxspeed:forward'])), onewayTaggedPct: share(w => !!w.tags.oneway), onewayYesPct: share(w => ['yes', '1', '-1'].includes(w.tags.oneway)),
    accessTaggedPct: share(w => !!(w.tags.access || w.tags.motor_vehicle || w.tags.vehicle || w.tags.motorcar)), surfaceTaggedPct: share(w => !!w.tags.surface), unpavedPct: share(w => /^(unpaved|gravel|dirt|ground|earth|compacted|sand)$/.test(w.tags.surface || '')),
    namedPct: share(w => !!w.tags.name), bridgeWays: hw.filter(w => w.tags.bridge && w.tags.bridge !== 'no').length, tunnelWays: hw.filter(w => w.tags.tunnel && w.tags.tunnel !== 'no').length, conditionalTags: hw.filter(w => Object.keys(w.tags).some(k => k.endsWith(':conditional'))).length },
  restrictions: { relations: graph.meta.counts.restrictions, applied: graph.meta.counts.restrictionsApplied, malformed: graph.meta.counts.restrictionsMalformed, notApplicable: graph.meta.counts.restrictionsNotApplicable, conditional: graph.meta.counts.restrictionsConditional },
  barriers: { nodes: graph.meta.counts.barriers, unknownValues: graph.meta.counts.barriersUnknown, snapBarrierLines: barrierWays.length },
  connectivity: { carComponents: graph.meta.counts.carComponents, carLargestComponentSharePct: graph.meta.counts.carLargestComponentShare },
  warnings: warnings.slice(0, 50),
};
writeFileSync(path.join(OUT, 'data-quality.json'), JSON.stringify(quality, null, 2));
// Restriction list (public OSM relation ids and members) for the regional validation.
writeFileSync(path.join(OUT, 'restrictions.json'), JSON.stringify(relations.filter(r => r.tags.type === 'restriction').map(r => ({ id: r.id, restriction: r.tags.restriction || Object.entries(r.tags).find(([k]) => k.startsWith('restriction:'))?.[1], from: r.members.find(m => m.role === 'from')?.ref, to: r.members.find(m => m.role === 'to')?.ref, via: (m => m && { type: m.type, ref: m.ref })(r.members.find(m => m.role === 'via')) }))));
const meta = { ...graph.meta, file: `${region}.graph.bin.gz`, bytes: gz.length, rawBytes: bin.length, sha256, buildMs: Date.now() - t0 };
writeFileSync(path.join(OUT, 'graph.json'), JSON.stringify(meta, null, 2));
build.graph = { file: meta.file, bytes: meta.bytes, rawBytes: meta.rawBytes, sha256, version, format: graph.meta.format };
writeFileSync(path.join(OUT, 'build.json'), JSON.stringify(build, null, 2));
rmSync(filtered, { force: true }); rmSync(opl, { force: true });
console.log(JSON.stringify({ version, bytes: gz.length, rawBytes: bin.length, sha256, counts: graph.meta.counts, ms: meta.buildMs }));
