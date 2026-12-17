// Proof for OPS-003: no local Wrangler command can reach the production gate's work. Everything happens in a temporary folder with a
// TEST config (invented Worker name and ids, no account), an empty HOME (no Cloudflare login) and, on macOS, the network closed by
// `sandbox-exec`. The real config is only read as text. `npx`/`npm` inside the gate are stand-ins that write down what was asked.
//   node scripts/deploy/gate-check.mjs
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), dir = mkdtempSync(path.join(tmpdir(), 'fayz-gate-')), at = p => path.join(dir, p), calls = at('calls.txt');
const results = []; const check = (ok, name, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === '' ? '' : ' — ' + String(detail).slice(0, 700)}`); };
const closed = process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec') ? ['/usr/bin/sandbox-exec', '-p', '(version 1)(allow default)(deny network-outbound (remote ip))(allow network-outbound (remote ip "localhost:*"))'] : [];
try {
  for (const d of ['scripts/deploy', 'apps/api/src', 'stubs', 'home', 'build/pwa']) mkdirSync(at(d), { recursive: true });
  for (const f of ['predeploy.mjs', 'gate.mjs']) cpSync(path.join(ROOT, 'scripts/deploy', f), at('scripts/deploy/' + f)); cpSync(path.join(ROOT, 'apps/api/migrations'), at('apps/api/migrations'), { recursive: true });
  writeFileSync(at('package.json'), '{"version":"0.0.0"}'); writeFileSync(at('apps/api/src/build-info.ts'), 'original'); writeFileSync(at('apps/api/src/index.ts'), 'export default { fetch: () => new Response("test") };\n'); writeFileSync(at('scripts/build-pwa.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(calls)}, 'build-pwa\\n');`);
  symlinkSync(path.join(ROOT, 'node_modules'), at('node_modules'));
  const config = (build, main) => `name = "fayz-gate-test"\nmain = "${main}"\ncompatibility_date = "2025-06-01"\nbuild = { command = "${build}" }\nassets = { directory = "build/pwa" }\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "gate-test"\ndatabase_id = "00000000-0000-4000-8000-000000000000"\n`;
  writeFileSync(at('wrangler.toml'), config('node scripts/deploy/predeploy.mjs', 'apps/api/src/index.ts'));
  // The database stand-in: APPLIED lists the migrations that are "in production"; an apply adds the rest.
  writeFileSync(at('stubs/npx'), `#!/usr/bin/env node
const { appendFileSync, readFileSync, readdirSync, writeFileSync } = require('node:fs'), a = process.argv.slice(2).join(' '), f = ${JSON.stringify(at('applied.json'))};
appendFileSync(${JSON.stringify(calls)}, 'npx ' + a + '\\n');
if (a.includes('d1 execute')) { console.log(JSON.stringify([{ results: JSON.parse(readFileSync(f, 'utf8')).map(name => ({ name })) }])); }
if (a.includes('migrations apply')) writeFileSync(f, JSON.stringify(readdirSync(${JSON.stringify(at('apps/api/migrations'))}).filter(x => x.endsWith('.sql'))));
if (a.includes('time-travel')) console.log("The current bookmark is 'test-bookmark'");`); writeFileSync(at('stubs/npm'), `#!/bin/sh\necho "npm $*" >> '${calls}'\n`); for (const s of ['npx', 'npm']) chmodSync(at('stubs/' + s), 0o755);
  const files = spawnSync('ls', [at('apps/api/migrations')], { encoding: 'utf8' }).stdout.trim().split('\n').filter(f => f.endsWith('.sql'));
  const clean = { PATH: process.env.PATH, HOME: at('home'), TMPDIR: process.env.TMPDIR || '/tmp', WRANGLER_SEND_METRICS: 'false', CI: '1', NO_COLOR: '1' };
  const asked = () => (existsSync(calls) ? readFileSync(calls, 'utf8') : ''), start = applied => { rmSync(calls, { force: true }); writeFileSync(at('applied.json'), JSON.stringify(applied)); writeFileSync(at('apps/api/src/build-info.ts'), 'original'); };
  const run = (cmd, args, env = {}, cwd = dir) => { const [c, ...rest] = [...closed, cmd, ...args]; const r = spawnSync(c, rest, { cwd, encoding: 'utf8', env: { ...clean, ...env }, timeout: 90_000 }); return { code: r.status, out: r.stdout + r.stderr }; };
  const gate = env => run('node', ['scripts/deploy/predeploy.mjs'], { ...env, PATH: `${at('stubs')}:${process.env.PATH}` }), untouched = () => asked() === '' && readFileSync(at('apps/api/src/build-info.ts'), 'utf8') === 'original';

  if (closed.length) check(run('node', ['-e', "fetch('https://example.com').then(()=>process.exit(0),()=>process.exit(7))"]).code === 7, 'the network is closed for everything below');
  // 1. The gate by itself
  start(files.slice(0, 11)); let r = gate({}); check(r.code === 1 && /REFUSED/.test(r.out) && untouched(), 'a local call is refused at once: no test, no command, no file', r.out + asked());
  start(files.slice(0, 11)); r = gate({ GITHUB_ACTIONS: 'true', CI: 'true' }); check(r.code === 1 && untouched(), 'GitHub Actions: refused', r.out); start(files.slice(0, 11)); r = gate({ FAYZ_PRODUCTION_DEPLOY: '1' }); check(r.code === 1 && untouched(), 'a careless FAYZ_PRODUCTION_DEPLOY=1 is not enough', r.out);
  start(files.slice(0, 11)); r = gate({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'feature-x' }); check(r.code === 1 && untouched(), 'Workers Builds of another branch: refused, production schema safe', r.out);
  // 2. The real deploy path still works
  start(files); r = gate({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main', WORKERS_CI_COMMIT_SHA: 'a'.repeat(40) }); check(r.code === 0 && /typecheck/.test(asked()) && /vitest run/.test(asked()) && /build-pwa/.test(asked()) && !/migrations apply/.test(asked()) && readFileSync(at('apps/api/src/build-info.ts'), 'utf8').includes('a'.repeat(40)), 'Workers Builds of main: tests, PWA build, schema check, build stamp — as before', r.out);
  start(files.slice(0, 11)); r = gate({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' }); check(r.code === 1 && /pending migrations: 0012/.test(r.out) && /owner's approval/.test(r.out) && !/migrations apply/.test(asked()), 'V2 on production as it is (0011): the gate stops before the first write — 0012–0017 are applied by hand first', r.out.slice(-500) + asked());
  start(files); r = gate({ WORKERS_CI: '1' }); check(r.code === 0, 'Workers Builds without a branch name (older setting): still works', r.out);
  const extra = '9999_gate_test.sql'; writeFileSync(at('apps/api/migrations/' + extra), 'CREATE INDEX IF NOT EXISTS idx_gate ON orders(id);\n'); start(files); r = gate({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' }); check(r.code === 0 && /time-travel info/.test(asked()) && /migrations apply .*--remote/.test(asked()), 'Workers Builds of main with one new additive migration: restore point, then applied — as before', r.out);
  start(files); r = gate({ FAYZ_PRODUCTION_DEPLOY: 'fayz-market-api' }); check(r.code === 1 && !/migrations apply/.test(asked()) && /never applies migrations/.test(r.out), 'a manual deploy or its dry run with a pending migration: stops, writes nothing', r.out + asked());
  rmSync(at('apps/api/migrations/' + extra)); start(files); r = gate({ FAYZ_PRODUCTION_DEPLOY: 'fayz-market-api' }); check(r.code === 0 && !/migrations apply/.test(asked()) && readFileSync(at('apps/api/src/build-info.ts'), 'utf8') === 'original', 'a manual deploy with nothing pending passes the gate', r.out);
  // 3. The commands that woke the gate, with the real Wrangler and the test config
  const wrangler = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), stubPath = { PATH: `${at('stubs')}:${process.env.PATH}` };
  for (const [name, args] of [['wrangler deploy --dry-run', ['deploy', '--dry-run', '--outdir', at('out')]], ['wrangler deploy', ['deploy']], ['wrangler dev <entry file>', ['dev', 'apps/api/src/index.ts', '--local', '--port', '8793', '--ip', '127.0.0.1']]]) {
    start(files.slice(0, 11)); r = run('node', [wrangler, ...args], stubPath); check(r.code !== 0 && /REFUSED/.test(r.out) && untouched() && !existsSync(at('out')), `«${name}» with a production-like config: the gate refuses, nothing is run or uploaded`, r.out.slice(-600) + asked());
  }
  // control: the refusal comes from the gate, not from a broken set-up — the same command without it succeeds offline
  writeFileSync(at('wrangler.toml'), config('true', 'apps/api/src/index.ts')); r = run('node', [wrangler, 'deploy', '--dry-run', '--outdir', at('out')], stubPath); check(r.code === 0 && existsSync(at('out')), 'control: without the gate the same dry run works offline', r.out.slice(-500));
  // 4. The real files, read as text
  const root = readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8'), api = readFileSync(path.join(ROOT, 'apps/api/wrangler.toml'), 'utf8'), local = api.slice(0, api.indexOf('[env.production]'));
  check((root.match(/^build = \{ command = "node scripts\/deploy\/predeploy\.mjs" \}$/gm) || []).length === 2 && /^build = \{ command = "node \.\.\/\.\.\/scripts\/deploy\/predeploy\.mjs" \}$/m.test(api), 'the automatic deploy of main still goes through the gate (both configs)'); check(!/^build/m.test(local) && /REPLACE_WITH_D1_DATABASE_ID/.test(local) && !local.includes('89f6ea76') && !/^account_id/m.test(local), 'the local config has no gate, no production database and no account');
  check(/--config "\$PWD\/wrangler\.toml"/.test(readFileSync(path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), 'utf8')) && !/wrangler deploy"/.test(readFileSync(path.join(ROOT, 'apps/api/package.json'), 'utf8')), 'local test servers name the local config; `npm run deploy` cannot deploy');
} catch (e) { check(false, 'script completed', e?.stack || e); } finally { rmSync(dir, { recursive: true, force: true }); }
const failed = results.filter(x => !x).length; console.log(`PASS ${results.length - failed} · FAIL ${failed}`); process.exit(failed ? 1 : 0);
