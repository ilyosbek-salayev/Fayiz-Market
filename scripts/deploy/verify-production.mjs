#!/usr/bin/env node
// Post-deploy verification of production. Read-only: no orders, customers, notifications or settings are written.
//   node scripts/deploy/verify-production.mjs                      check what is live now
//   EXPECT_COMMIT=<sha> node scripts/deploy/verify-production.mjs  first wait (≤ WAIT_MINUTES, default 15) for that commit
// Exit codes: 0 healthy · 1 the expected build is live but unhealthy (rollback candidate)
//             2 the expected commit never went live (deploy gate stopped it — production unchanged, do NOT roll back)
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API = (process.env.QA_API || 'https://fayz-market-api.ilyosbeksalayev240.workers.dev').replace(/\/+$/, '');
const expect = (process.env.EXPECT_COMMIT || '').trim();
const deadline = Date.now() + Number(process.env.WAIT_MINUTES || 15) * 60_000;
const health = async () => { try { const r = await fetch(`${API}/health`, { cache: 'no-store' }); return { status: r.status, body: await r.json() }; } catch (e) { return { status: 0, body: { error: String(e) } }; } };

let h = await health();
if (expect) {
  while (h.body.commit !== expect && Date.now() < deadline) { await new Promise(r => setTimeout(r, 20_000)); h = await health(); }
  if (h.body.commit !== expect) { console.log(`NOT DEPLOYED: live commit ${h.body.commit ?? '(none)'} ≠ ${expect}. The deploy gate or build stopped it; production is unchanged.`); process.exit(2); }
}
const b = h.body;
console.log(`live: version ${b.version} commit ${b.commit} deployment ${b.deployment?.id} (${b.deployment?.timestamp}) schema ${b.schema?.applied} config ${b.configRevision}`);
const checks = [
  ['health 200 + database ok', h.status === 200 && b.ok === true && b.database === 'ok'],
  ['schema at the migration this code requires', b.schema?.ok === true],
  ['status healthy', b.status === 'healthy'],
];
const sf = await fetch(`${API}/storefront`);
const etag = sf.headers.get('etag'); const sfBody = await sf.json().catch(() => ({}));
checks.push(['storefront 200 with revision + ETag', sf.status === 200 && !!sfBody.revision && !!etag]);
if (etag) checks.push(['storefront If-None-Match → 304', (await fetch(`${API}/storefront`, { headers: { 'If-None-Match': etag } })).status === 304]);
// Admin PWA (iPhone «Fayz Admin»): installable shell with security headers; staff API still needs a session.
const pwa = await fetch(`${API}/admin-app/`);
checks.push(['admin PWA /admin-app/ 200 with CSP + frame denial', pwa.status === 200 && /frame-ancestors 'none'/.test(pwa.headers.get('content-security-policy') || '') && pwa.headers.get('x-frame-options') === 'DENY']);
const man = await fetch(`${API}/admin-app/manifest.webmanifest`).then(r => r.json()).catch(() => ({}));
checks.push(['admin PWA manifest «Fayz Admin» standalone', man.name === 'Fayz Admin' && man.display === 'standalone']);
checks.push(['admin PWA service worker served', (await fetch(`${API}/admin-app/sw.js`)).status === 200]);
const shop = await fetch(`${API}/app/`);
checks.push(['customer PWA /app/ 200 with CSP + frame denial', shop.status === 200 && /frame-ancestors 'none'/.test(shop.headers.get('content-security-policy') || '')]);
const shopMan = await fetch(`${API}/app/manifest.webmanifest`).then(r => r.json()).catch(() => ({}));
checks.push(['customer PWA manifest «Fayz Market» standalone', shopMan.name === 'Fayz Market' && shopMan.display === 'standalone']);
const wk = await fetch(`${API}/admin/web-push/key`);
checks.push(['web push key needs a session (401) and is never cached', wk.status === 401 && /no-store/.test(wk.headers.get('cache-control') || '')]);
let failed = 0;
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failed++; }

// The long-standing read-only contract smoke (auth guards, test-mode isolation, CORS, public reads).
const smoke = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), '../deploy-qa/production-readonly.mjs')], { stdio: 'inherit', env: { ...process.env, QA_API: API, QA_OWNER_EMAIL: '', QA_OWNER_PASSWORD: '' } });
if (smoke.status !== 0) failed++;
console.log(failed ? `UNHEALTHY (${failed} failing group(s))` : 'HEALTHY');
process.exit(failed ? 1 : 0);
