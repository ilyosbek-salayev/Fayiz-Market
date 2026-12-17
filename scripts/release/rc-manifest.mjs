#!/usr/bin/env node
// RC_MANIFEST.json and SHA256SUMS.txt of a release candidate: what is read from the files themselves, never what is hoped for.
//   node scripts/release/rc-manifest.mjs <folder> <commit> [qa.json]     qa.json: { "<file>": "QA state in words" }
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const [dir, commit, qaFile] = process.argv.slice(2), root = new URL('../..', import.meta.url).pathname, qa = qaFile ? JSON.parse(readFileSync(qaFile, 'utf8')) : existsSync(path.join(dir, 'RC_MANIFEST.json')) ? Object.fromEntries(JSON.parse(readFileSync(path.join(dir, 'RC_MANIFEST.json'), 'utf8')).artifacts.map(a => [a.file, a.qa])) : {};
const sh = (c, a) => { try { return execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 }); } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); } }, sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');
const tools = path.join(process.env.HOME, '.fayz-toolchain/android-sdk/build-tools'), bt = existsSync(tools) ? path.join(tools, readdirSync(tools).sort().at(-1)) : '', OLD_CERT = '93f0f84579729ab0348d6910253a85281326811b66c7ad98f788e0a5c2f89851', version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const API = /https:\/\/fayz-market-api(-staging)?\.ilyosbeksalayev240\.workers\.dev/g, apis = text => [...new Set(text.match(API) || [])];
function describe(file) {
  const f = path.join(dir, file), a = { file, path: path.relative(root, path.resolve(f)), platform: '', packageId: null, version, versionCode: null, commit, bytes: statSync(f).size, sha256: sha(f), signing: '', api: [], qa: qa[file] || 'NOT TESTED' };
  if (/\.apk$/.test(file)) {
    const badge = sh(path.join(bt, 'aapt2'), ['dump', 'badging', f]), cert = (sh(path.join(bt, 'apksigner'), ['verify', '--print-certs', f]).match(/SHA-256 digest: ([0-9a-f]{64})/) || [])[1], strings = sh(path.join(bt, 'aapt2'), ['dump', 'resources', f]);
    Object.assign(a, { platform: 'Android', packageId: (badge.match(/package: name='([^']+)'/) || [])[1], version: (badge.match(/versionName='([^']+)'/) || [])[1], versionCode: Number((badge.match(/versionCode='(\d+)'/) || [])[1]), targetSdk: Number((badge.match(/targetSdkVersion:'(\d+)'/) || [])[1]), debuggable: /application-debuggable/.test(badge), signing: cert === OLD_CERT ? `signed with the certificate of every earlier APK (${cert.slice(0, 8)}…${cert.slice(-5)}): installs over them` : `UNEXPECTED certificate ${cert}`, api: apis(strings) });
  } else if (/\.aab$/.test(file)) {
    const t = mkdtempSync(path.join(tmpdir(), 'aab-')); sh('unzip', ['-qo', f, 'base/manifest/*', 'base/resources.pb', '-d', t]); const m = readFileSync(path.join(t, 'base/manifest/AndroidManifest.xml'), 'latin1');
    Object.assign(a, { platform: 'Android (Google Play)', packageId: (m.match(/uz\.fayzmarket\.\w+/) || [])[0], versionCode: Number((m.match(/versionCode\x1a.{1,3}?(\d+)/s) || [])[1]) || null, signing: `upload key ${(sh('keytool', ['-printcert', '-jarfile', f]).match(/SHA256: ([0-9A-F:]+)/) || [])[1]?.slice(0, 11)}… (not published)`, api: apis(readFileSync(path.join(t, 'base/resources.pb'), 'latin1')) }); rmSync(t, { recursive: true, force: true });
  } else if (/\.dmg$/.test(file)) Object.assign(a, { platform: 'macOS arm64', packageId: 'uz.fayzmarket.admin', signing: 'ad-hoc, not notarized (no Developer ID): Gatekeeper refuses the first start' });
  else if (/\.exe$/.test(file)) Object.assign(a, { platform: 'Windows x64', packageId: 'uz.fayzmarket.admin', signing: 'not signed (no Authenticode certificate): SmartScreen warns' });
  else if (file === 'pwa.zip') Object.assign(a, { platform: 'PWA (/app/ and /admin-app/)', signing: 'not applicable (served by the Worker)', api: ['the page’s own origin'] });
  return a;
}
const files = readdirSync(dir).filter(f => /\.(apk|aab|dmg|exe|zip)$/.test(f)).sort(), artifacts = files.map(describe), worker = path.join(dir, 'worker/index.js');
if (existsSync(worker)) artifacts.push({ file: 'worker/index.js', path: path.relative(root, path.resolve(worker)), platform: 'Cloudflare Worker bundle', packageId: 'fayz-market-api', version, versionCode: null, commit, bytes: statSync(worker).size, sha256: sha(worker), signing: 'not applicable', api: [], qa: qa['worker/index.js'] || 'NOT TESTED' });
writeFileSync(path.join(dir, 'RC_MANIFEST.json'), JSON.stringify({ product: 'Fayz Market', candidate: path.basename(dir), commit, schema: readdirSync(path.join(root, 'apps/api/migrations')).filter(f => f.endsWith('.sql')).sort().at(-1), generatedAt: new Date().toISOString(), published: false, artifacts }, null, 1)); writeFileSync(path.join(dir, 'SHA256SUMS.txt'), artifacts.map(a => `${a.sha256}  ${a.file}`).join('\n') + '\n');
for (const a of artifacts) console.log(`${a.file.padEnd(34)} ${String(a.packageId).padEnd(28)} ${a.version} (${a.versionCode ?? '-'})  ${(a.bytes / 1e6).toFixed(1)} MB  ${a.sha256.slice(0, 12)}…  ${a.signing.slice(0, 60)}  ${a.api.join(',')}`);
