#!/usr/bin/env node
// Measures real Worker CPU time per request on STAGING with `wrangler tail` (docs/v2/CLOUDFLARE_RESOURCE_AUDIT.md
// CF-004). Sends a few failed sign-ins (unknown example.invalid emails: the full PBKDF2 still runs, nothing is
// created except staging login_attempts rows) and catalogue reads, then prints cpuTime per route.
//   node scripts/ops/cpu-probe.mjs [rounds=3]
// Refuses to run against production: probes cost quota and write login_attempts rows.
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const WORKER = 'fayz-market-api-staging', BASE = `https://${WORKER}.ilyosbeksalayev240.workers.dev`;
if (!WORKER.endsWith('-staging')) { console.error('staging only'); process.exit(2); }
const rounds = Math.min(10, Number(process.argv[2]) || 3);
const pause = ms => new Promise(r => setTimeout(r, ms));

const tail = spawn('npx', ['wrangler', 'tail', WORKER, '--format', 'json'], { cwd: join(root, 'apps/api'), env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
let raw = ''; tail.stdout.on('data', d => { raw += d; });
await pause(12_000); // tail session start-up
for (let i = 0; i < rounds; i++) {
  await fetch(`${BASE}/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `cpu-probe-${Date.now()}-${i}@example.invalid`, password: 'not-a-real-password-123' }) });
  await fetch(`${BASE}/products?limit=20&probe=${i}`);
  await fetch(`${BASE}/storefront?probe=${i}`);
}
await pause(15_000);
tail.kill('SIGINT');

const events = []; let rest = raw.trim();
while (rest) { // wrangler prints pretty JSON objects back to back
  let depth = 0, end = -1;
  for (let i = 0; i < rest.length; i++) { if (rest[i] === '{') depth++; else if (rest[i] === '}' && --depth === 0) { end = i; break; } }
  if (end < 0) break;
  try { events.push(JSON.parse(rest.slice(0, end + 1))); } catch { /* skip */ }
  rest = rest.slice(end + 1).trim();
}
const byRoute = {};
for (const e of events) {
  const url = new URL(e.event?.request?.url || 'http://x/');
  const route = `${e.event?.request?.method} ${url.pathname}`;
  (byRoute[route] ||= []).push(e.cpuTime);
}
console.log(`CPU per request on ${WORKER} (Free nominal limit 10 ms) — measured ${new Date().toISOString()}`);
for (const [route, times] of Object.entries(byRoute)) {
  const sorted = times.filter(t => typeof t === 'number').sort((a, b) => a - b);
  console.log(`${route.padEnd(24)} n=${sorted.length} min=${sorted[0]} median=${sorted[Math.floor(sorted.length / 2)]} max=${sorted.at(-1)} ms`);
}
process.exit(events.length ? 0 : 3);
