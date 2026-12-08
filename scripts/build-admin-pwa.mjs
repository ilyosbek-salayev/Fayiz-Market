#!/usr/bin/env node
// Builds the Admin PWA (same apps/admin code as the Android/desktop admin) for /admin-app/ on the production Worker
// (Workers Static Assets, directory build/pwa) and writes its security headers. Run by scripts/deploy/predeploy.mjs on
// every production deploy, so a push to main updates the installed iPhone app without reinstalling.
//   node scripts/build-admin-pwa.mjs
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const out = join(root, 'build/pwa'), app = join(out, 'admin-app');
rmSync(out, { recursive: true, force: true });
const env = { ...process.env, VITE_PWA: '1' }; delete env.VITE_API_URL; delete env.VITE_ANDROID_BUILD; // API = page origin
const r = spawnSync('npx', ['vite', 'build', '--outDir', app, '--emptyOutDir'], { cwd: join(root, 'apps/admin'), env, stdio: ['ignore', 'ignore', 'inherit'] });
if (r.status !== 0) { console.error('[admin-pwa] vite build failed'); process.exit(1); }

const html = readFileSync(join(app, 'index.html'), 'utf8');
if (!html.includes('/admin-app/assets/') || !existsSync(join(app, 'sw.js')) || !existsSync(join(app, 'manifest.webmanifest'))) { console.error('[admin-pwa] unexpected build output'); process.exit(1); }
if (/workers\.dev|127\.0\.0\.1:8/.test(readFileSync(join(app, 'index.html'), 'utf8'))) { console.error('[admin-pwa] bundle must use the page origin as API'); process.exit(1); }
// Inline <script> blocks (theme bootstrap) are allowed by exact hash only — no 'unsafe-inline' scripts.
const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
const csp = [
  "default-src 'self'", `script-src 'self' ${hashes.join(' ')}`.trim(), "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https:",
  "font-src 'self' data:", "connect-src 'self' https: wss:", "worker-src 'self' blob:", "manifest-src 'self'", "media-src 'self' blob:",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
writeFileSync(join(out, '_headers'), `/admin-app/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), geolocation=(self), microphone=(), payment=()
  Cross-Origin-Opener-Policy: same-origin
/admin-app/
  Cache-Control: no-cache
/admin-app/index.html
  Cache-Control: no-cache
/admin-app/sw.js
  Cache-Control: no-cache
  Service-Worker-Allowed: /admin-app/
/admin-app/manifest.webmanifest
  Cache-Control: no-cache
/admin-app/assets/*
  Cache-Control: public, max-age=31536000, immutable
`);
console.log(`[admin-pwa] built ${app.replace(root + '/', '')} (CSP script hashes: ${hashes.length})`);
