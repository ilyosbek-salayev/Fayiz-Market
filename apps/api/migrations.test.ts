// Database policy guards (docs/DATABASE_POLICY.md):
//  • an applied migration is never edited (checksums in migrations.lock.json);
//  • every new migration is registered in the lock deliberately;
//  • the code's REQUIRED_MIGRATION (GET /health, deploy gate) always names the newest migration.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, 'migrations');
const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
const lock = JSON.parse(readFileSync(join(here, 'migrations.lock.json'), 'utf8')).migrations as Record<string, string>;
const sha = (f: string) => createHash('sha256').update(readFileSync(join(dir, f))).digest('hex');

describe('migrations', () => {
  it('are numbered 0001… without gaps or duplicates', () => {
    files.forEach((f, i) => expect(f.slice(0, 4)).toBe(String(i + 1).padStart(4, '0')));
  });
  it('already applied files are unchanged (checksum lock)', () => {
    for (const [f, hash] of Object.entries(lock)) expect(sha(f), `${f} was edited — add a new migration instead`).toBe(hash);
  });
  it('every migration file is registered in migrations.lock.json', () => {
    expect(files).toEqual(Object.keys(lock).sort());
  });
  it('REQUIRED_MIGRATION in src/health.ts is the newest migration', () => {
    const required = readFileSync(join(here, 'src/health.ts'), 'utf8').match(/REQUIRED_MIGRATION = '([^']+)'/)?.[1];
    expect(required).toBe(files.at(-1));
  });
});
