#!/usr/bin/env node
// Builds both installable iPhone PWAs from the same web apps as the Android/desktop apps and writes their security
// headers, for Workers Static Assets on the production Worker (directory build/pwa):
//   /app/        «Fayz Market»  — apps/customer
//   /admin-app/  «Fayz Admin»   — apps/admin (Web Push for new orders)
// Run by scripts/deploy/predeploy.mjs on every production deploy, so a push to main updates installed phones.
//   node scripts/build-pwa.mjs
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const out = join(root, 'build/pwa');
rmSync(out, { recursive: true, force: true });
let headers = '';
for (const { app, path } of [{ app: 'admin', path: 'admin-app' }, { app: 'customer', path: 'app' }]) {
  const dir = join(out, path);
  const env = { ...process.env, VITE_PWA: '1' }; delete env.VITE_API_URL; delete env.VITE_ANDROID_BUILD; // API = page origin
  const r = spawnSync('npx', ['vite', 'build', '--outDir', dir, '--emptyOutDir'], { cwd: join(root, 'apps', app), env, stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status !== 0) { console.error(`[pwa] ${app}: vite build failed`); process.exit(1); }
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  if (!html.includes(`/${path}/assets/`) || !existsSync(join(dir, 'sw.js')) || !existsSync(join(dir, 'manifest.webmanifest'))) { console.error(`[pwa] ${app}: unexpected build output`); process.exit(1); }
  if (/workers\.dev|127\.0\.0\.1:8/.test(html)) { console.error(`[pwa] ${app}: bundle must use the page origin as API`); process.exit(1); }
  // Inline <script> blocks (theme bootstrap) are allowed by exact hash only — no 'unsafe-inline' scripts.
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  const csp = [
    "default-src 'self'", `script-src 'self' ${hashes.join(' ')}`.trim(), "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https:",
    "font-src 'self' data:", "connect-src 'self' https: wss:", "worker-src 'self' blob:", "manifest-src 'self'", "media-src 'self' blob:",
    "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ');
  headers += `/${path}/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), geolocation=(self), microphone=(), payment=()
  Cross-Origin-Opener-Policy: same-origin
/${path}/
  Cache-Control: no-cache
/${path}/index.html
  Cache-Control: no-cache
/${path}/sw.js
  Cache-Control: no-cache
  Service-Worker-Allowed: /${path}/
/${path}/manifest.webmanifest
  Cache-Control: no-cache
/${path}/assets/*
  Cache-Control: public, max-age=31536000, immutable
`;
  console.log(`[pwa] built build/pwa/${path} (${app}; CSP script hashes: ${hashes.length})`);
}
writeFileSync(join(out, '_headers'), headers);
