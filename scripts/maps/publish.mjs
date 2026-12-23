// Fayz Map Engine V1 — assemble the map file set (manifest, styles, fonts, sprite, regional archive, search index,
// licence notice) and upload it under `maps/v1/` of the target R2 bucket. Docs: docs/v2/MAP_DATA_PIPELINE.md.
//
//   node scripts/maps/publish.mjs --dry-run                  assemble only (~/FayzMarket-MapBuild/publish)
//   node scripts/maps/publish.mjs --local <persist-dir>      isolated QA Worker (scripts/deploy-qa/local-worker.sh)
//   node scripts/maps/publish.mjs --staging                  bucket fayz-market-images-staging
//   node scripts/maps/publish.mjs --production               bucket fayz-market-images (existing; only maps/v1/ keys)
// Remote targets check the logged-in Cloudflare account first. Existing objects outside maps/v1/ are never touched.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { buildMapStyle } from '../../packages/ui/src/map-style.ts';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const BUILD = process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild');
const STAGING_ACCOUNT = '8c9b943ebbbb7bcff4386e624c4482ca', PRODUCTION_ACCOUNT = 'c5feddd1ca5f488f0ccff820f837ecae';
const args = process.argv.slice(2), has = f => args.includes(f), after = f => args[args.indexOf(f) + 1];
const target = has('--production') ? 'production' : has('--staging') ? 'staging' : has('--local') ? 'local' : 'dry-run';
const REGIONS = [{ id: 'khorezm', name: { uz: 'Xorazm viloyati', ru: 'Хорезмская область' }, center: [60.6335, 41.5506], cities: ['Urganch', 'Xiva'] }];

const OUT = path.join(BUILD, 'publish'); rmSync(OUT, { recursive: true, force: true });
const V1 = path.join(OUT, 'maps/v1'); mkdirSync(V1, { recursive: true });
const files = [];
const add = (rel, src, type) => { const dest = path.join(V1, rel); mkdirSync(path.dirname(dest), { recursive: true }); if (src) copyFileSync(src, dest); const buf = readFileSync(dest); const entry = { path: rel, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), type }; files.push(entry); return entry; };
const write = (rel, text, type) => { const dest = path.join(V1, rel); mkdirSync(path.dirname(dest), { recursive: true }); writeFileSync(dest, text); return add(rel, null, type); };

// Fonts (Noto Sans glyph ranges, OFL-1.1) and sprite (project icons).
const fontDir = path.join(BUILD, 'assets/fonts'), stacks = readdirSync(fontDir).filter(d => statSync(path.join(fontDir, d)).isDirectory());
const fontFiles = [];
for (const stack of stacks) for (const f of readdirSync(path.join(fontDir, stack))) fontFiles.push(add(`fonts/${stack}/${f}`, path.join(fontDir, stack, f), 'application/x-protobuf'));
add('fonts/OFL.txt', path.join(fontDir, 'OFL.txt'), 'text/plain; charset=utf-8');
const spriteFiles = ['sprite.json', 'sprite.png', 'sprite@2x.json', 'sprite@2x.png'].map(f => add(`sprite/${f}`, path.join(BUILD, 'assets/sprite', f), f.endsWith('.json') ? 'application/json' : 'image/png'));

// Regions: newest build of each.
const regions = [];
for (const r of REGIONS) {
  const dir = readdirSync(path.join(BUILD, 'out')).filter(d => d.startsWith(r.id + '-')).sort().at(-1);
  if (!dir) throw new Error(`no build for ${r.id}`);
  const b = JSON.parse(readFileSync(path.join(BUILD, 'out', dir, 'build.json'), 'utf8'));
  const version = b.source.osmTimestamp.slice(0, 10);
  const archive = add(`${r.id}/${version}/${r.id}.pmtiles`, path.join(BUILD, 'out', dir, b.output.file), 'application/vnd.pmtiles');
  if (archive.sha256 !== b.output.sha256) throw new Error('archive checksum differs from build.json');
  const search = add(`${r.id}/${version}/${r.id}.search.json`, path.join(BUILD, 'out', dir, b.search.file), 'application/json');
  // Road graph (Phase 06): a separate entry — the Phase 05 offline package (offline.files) is unchanged; apps add the
  // graph to the package only while navigation_offline is on. Missing graph = navigation reports GRAPH_UNAVAILABLE.
  let graph = null;
  if (b.graph) {
    const gmeta = JSON.parse(readFileSync(path.join(BUILD, 'out', dir, 'graph.json'), 'utf8'));
    const gfile = add(`${r.id}/${version}/${b.graph.file}`, path.join(BUILD, 'out', dir, b.graph.file), 'application/gzip');
    if (gfile.sha256 !== b.graph.sha256) throw new Error('graph checksum differs from build.json');
    graph = { path: gfile.path, bytes: gfile.bytes, sha256: gfile.sha256, rawBytes: b.graph.rawBytes, version: b.graph.version, format: b.graph.format, compression: 'gzip',
      builtAt: gmeta.builtAt, counts: { nodes: gmeta.counts.nodes, segments: gmeta.counts.segments, restrictions: gmeta.counts.restrictions, barriers: gmeta.counts.barriers },
      profiles: ['car', 'moto', 'bike', 'foot'], minClient: 'nav-1' };
  }
  const buildInfo = write(`${r.id}/${version}/build.json`, JSON.stringify(b, null, 2), 'application/json');
  const offline = [archive, search, ...fontFiles, ...spriteFiles];
  regions.push({ ...r, version, bounds: b.bounds, minzoom: b.minzoom, maxzoom: b.maxzoom, osmTimestamp: b.source.osmTimestamp,
    source: { name: 'Geofabrik uzbekistan-latest.osm.pbf', md5: b.source.md5, license: 'ODbL-1.0' },
    tiles: { template: `tiles/${r.id}/${version}/{z}/{x}/{y}.mvt`, archive: archive.path, bytes: archive.bytes, sha256: archive.sha256 },
    search: { path: search.path, bytes: search.bytes, sha256: search.sha256, counts: b.search.counts }, build: buildInfo.path, ...(graph ? { graph } : {}),
    offline: { totalBytes: offline.reduce((s, f) => s + f.bytes, 0), files: offline.map(({ path: p, bytes, sha256 }) => ({ path: p, bytes, sha256 })) } });
}
for (const theme of ['light', 'dark']) write(`styles/${theme}.json`, JSON.stringify(buildMapStyle(theme, { tiles: `/maps/v1/tiles/${regions[0].id}/${regions[0].version}/{z}/{x}/{y}.mvt`, glyphs: '/maps/v1/fonts/{fontstack}/{range}.pbf', sprite: '/maps/v1/sprite/sprite', bounds: regions[0].bounds }), null, 1), 'application/json');
write('LICENSE.txt', [
  'Fayz Map Engine V1 — map data and assets',
  'Map data © OpenStreetMap contributors, available under the Open Database License (ODbL 1.0): https://www.openstreetmap.org/copyright',
  'The regional archives (*.pmtiles) and address indexes (*.search.json) are Produced Works / derivative databases of OpenStreetMap data,',
  'extracted from the Geofabrik Uzbekistan extract (https://download.geofabrik.de/asia/uzbekistan.html). The derivative database is offered',
  'under ODbL 1.0: the files themselves are the machine-readable derivative and are downloadable from the same paths (see manifest.json).',
  'Fonts: Noto Sans © The Noto Project Authors, SIL Open Font License 1.1 (fonts/OFL.txt). Glyph PBFs from protomaps/basemaps-assets.',
  'Styles, sprite and schema: Fayz Market project artwork.', ''].join('\n'), 'text/plain; charset=utf-8');
const manifest = { v: 1, schema: 'fayz-v1', generatedAt: new Date().toISOString(), attribution: '© OpenStreetMap contributors', license: { data: 'ODbL-1.0', fonts: 'OFL-1.1', notice: 'LICENSE.txt' },
  fonts: { template: 'fonts/{fontstack}/{range}.pbf', stacks }, sprite: 'sprite/sprite', styles: { light: 'styles/light.json', dark: 'styles/dark.json' }, regions };
write('manifest.json', JSON.stringify(manifest, null, 1), 'application/json');
console.log(`assembled ${files.length} files, ${(files.reduce((s, f) => s + f.bytes, 0) / 1e6).toFixed(2)} MB → ${V1}`);
console.log(JSON.stringify(regions.map(r => ({ id: r.id, version: r.version, archive: r.tiles.bytes, search: r.search.bytes, offline: r.offline.totalBytes, sha256: r.tiles.sha256, graph: r.graph ? { bytes: r.graph.bytes, version: r.graph.version, sha256: r.graph.sha256 } : null }))));
if (target === 'dry-run') process.exit(0);

// Upload: wrangler r2 object put, one object per file, under maps/v1/ only.
const bucket = target === 'staging' ? 'fayz-market-images-staging' : 'fayz-market-images';
const cwd = path.join(ROOT, 'apps/api'), config = target === 'staging' ? ['--config', 'wrangler.staging.toml'] : target === 'production' ? ['--env', 'production'] : [];
const ACCOUNT = target === 'staging' ? STAGING_ACCOUNT : PRODUCTION_ACCOUNT;
if (target !== 'local') {
  const who = execFileSync('npx', ['wrangler', 'whoami'], { cwd, encoding: 'utf8' });
  if (!who.includes(ACCOUNT)) throw new Error('wrong Cloudflare account — refusing to upload');
}
const where = target === 'local' ? ['--local', '--persist-to', after('--local')] : ['--remote'];
// Manifest last: clients only see a new version after every file it lists exists.
for (const f of [...files.filter(f => f.path !== 'manifest.json'), files.find(f => f.path === 'manifest.json')]) {
  execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `${bucket}/maps/v1/${f.path}`, '--file', path.join(V1, f.path), '--content-type', f.type, ...where, ...config], { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
  process.stdout.write('.');
}
console.log(`\nuploaded ${files.length} objects to ${bucket}/maps/v1 (${target})`);
