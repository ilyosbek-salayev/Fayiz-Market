// Bundles packages/shared/src/nav (TypeScript, extensionless imports) for Node build/validation scripts.
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const ROOT = new URL('../..', import.meta.url).pathname;
export async function loadNav() {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'fayz-nav-')), 'nav.mjs');
  buildSync({ entryPoints: [path.join(ROOT, 'packages/shared/src/nav/index.ts')], bundle: true, format: 'esm', platform: 'node', target: 'node20', outfile: out, logLevel: 'error' });
  return import(out);
}
