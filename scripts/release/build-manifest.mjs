#!/usr/bin/env node
// Writes artifacts/metadata/BUILD_MANIFEST.json and artifacts/metadata/SHA256SUMS.txt (never into dist/) for
//   dist/Android/*.apk · dist/iPhone/*.ipa · dist/Windows/*.exe · dist/macOS/*.dmg  (installers)
//   artifacts/archives/ios/*.xcarchive · artifacts/store/*.aab                          (technical)
// Only files that exist are listed (never placeholders). Test status per artifact comes from a JSON map
// (artifact path → text), e.g. node scripts/release/build-manifest.mjs .local-qa/release-tests.json
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), meta = join(root, 'artifacts/metadata');
const tests = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : {};
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const sh = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); } };
const bt = (() => { const d = join(process.env.HOME, '.fayz-toolchain/android-sdk/build-tools'); return existsSync(d) ? join(d, readdirSync(d).sort().at(-1)) : ''; })();

function hashOf(path) {
  const h = createHash('sha256');
  if (statSync(path).isDirectory()) { // .xcarchive: hash of every file's relative path + content, in order
    const walk = p => statSync(p).isDirectory() ? readdirSync(p).sort().flatMap(n => walk(join(p, n))) : [p];
    for (const f of walk(path)) { h.update(relative(path, f)); h.update(readFileSync(f)); }
  } else h.update(readFileSync(path));
  return h.digest('hex');
}
const sizeOf = p => statSync(p).isDirectory() ? Number(sh('du', ['-sk', p]).split('\t')[0]) * 1024 : statSync(p).size;

function describe(path) {
  const rel = relative(root, path), name = path.split('/').at(-1), app = /Admin/.test(name) ? 'admin' : 'customer';
  const e = { path: rel, platform: '', application: app, version, buildNumber: null, gitCommit: commit, builtAt: statSync(path).mtime.toISOString(), sizeBytes: sizeOf(path), sha256: hashOf(path), signing: '', test: tests[rel] || 'not recorded' };
  if (name.endsWith('.apk') || name.endsWith('.aab')) {
    e.platform = 'android';
    const badge = bt ? sh(join(bt, 'aapt2'), ['dump', 'badging', path]) : '';
    e.buildNumber = Number((badge.match(/versionCode='(\d+)'/) || [])[1]) || null;
    const cert = bt ? sh(join(bt, 'apksigner'), ['verify', '--print-certs', path]) : '';
    const digest = (cert.match(/certificate SHA-256 digest: ([0-9a-f]+)/) || [])[1] || '';
    e.signing = digest ? `signed (v2+), certificate SHA-256 ${digest.slice(0, 16)}… = the historical debug certificate (not a Google Play upload key)` : 'unverified';
  } else if (name.endsWith('.xcarchive') || name.endsWith('.ipa')) {
    e.platform = 'ios';
    const info = join(path, 'Info.plist');
    if (existsSync(info)) e.buildNumber = Number(sh('plutil', ['-extract', 'ApplicationProperties.CFBundleVersion', 'raw', info]).trim()) || null;
    const appDir = join(path, 'Products/Applications', readdirSync(join(path, 'Products/Applications'))[0] || '');
    e.signing = existsSync(appDir) && /not signed/.test(sh('codesign', ['-dv', appDir])) ? 'UNSIGNED archive — not installable on an iPhone; needs an Apple Developer team to sign/export an .ipa' : 'see codesign';
  } else if (name.endsWith('.dmg')) {
    e.platform = 'macos'; e.signing = 'ad-hoc signed, not notarized — Gatekeeper rejects it (no Developer ID)';
  } else if (name.endsWith('.exe')) {
    e.platform = 'windows'; e.signing = 'unsigned NSIS installer (no Authenticode certificate) — SmartScreen warning expected';
  }
  return e;
}

const dirs = ['dist/Android', 'dist/iPhone', 'dist/Windows', 'dist/macOS', 'artifacts/archives/ios', 'artifacts/store'].map(d => join(root, d)).filter(existsSync);
const artifacts = dirs.flatMap(d => readdirSync(d).filter(n => /\.(apk|aab|ipa|xcarchive|exe|dmg)$/.test(n)).map(n => describe(join(d, n))));
mkdirSync(meta, { recursive: true });
writeFileSync(join(meta, 'BUILD_MANIFEST.json'), JSON.stringify({ product: 'Fayz Market', version, generatedAt: new Date().toISOString(), gitCommit: commit, productionApi: 'https://fayz-market-api.ilyosbeksalayev240.workers.dev', artifacts }, null, 2) + '\n');
writeFileSync(join(meta, 'SHA256SUMS.txt'), artifacts.map(a => `${a.sha256}  ${a.path}${a.path.endsWith('.xcarchive') ? '  (directory: sha256 over relative paths + contents)' : ''}`).join('\n') + '\n');
for (const a of artifacts) console.log(`${a.platform.padEnd(8)} ${a.application.padEnd(9)} build ${String(a.buildNumber).padEnd(4)} ${(a.sizeBytes / 1e6).toFixed(1).padStart(6)} MB  ${a.sha256.slice(0, 12)}  ${a.path}`);
