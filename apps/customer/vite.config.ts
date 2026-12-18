import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { version } from '../../package.json';
// Build revision for statistics and support (short Git SHA; CI provides it, a local build asks Git).
const rev = (process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA || (() => { try { return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return ''; } })()).trim().slice(0, 7);
export default defineConfig({ define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version), 'import.meta.env.VITE_BUILD_REV': JSON.stringify(rev), 'import.meta.env.VITE_SITE': JSON.stringify(!!process.env.VITE_PWA) }, base: process.env.VITE_PWA ? '/app/' : process.env.VITE_ANDROID_BUILD ? '/__app/' : './', plugins: [react()], server: { port: 5174 } });
