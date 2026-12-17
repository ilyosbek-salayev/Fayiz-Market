import { describe, expect, it } from 'vitest';
import { gateMode, mayMigrate } from './gate.mjs';

describe('who may run the production gate (OPS-003)', () => {
  it('nobody by accident', () => { for (const env of [{}, { CI: 'true' }, { GITHUB_ACTIONS: 'true', CI: 'true' }, { WORKERS_CI: 'true' }, { FAYZ_PRODUCTION_DEPLOY: '1' }, { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'feat/x' }]) expect(gateMode(env).mode, JSON.stringify(env)).toBe('refuse'); });
  it('the automatic deploy of main works as before', () => { for (const env of [{ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' }, { WORKERS_CI: '1' }]) { expect(gateMode(env).mode).toBe('ci'); expect(mayMigrate('ci', env)).toBe(true); } expect(mayMigrate('ci', { FAYZ_AUTO_MIGRATE: '0' })).toBe(false); });
  it('a person who names the Worker may deploy, but never migrates on the way', () => { expect(gateMode({ FAYZ_PRODUCTION_DEPLOY: 'fayz-market-api' }).mode).toBe('manual'); expect(mayMigrate('manual', {})).toBe(false); });
});
