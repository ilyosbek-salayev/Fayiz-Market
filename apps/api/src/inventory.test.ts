import { describe, expect, it } from 'vitest';
import { cellNumber, inventoryPolicySchema, normalizeSku, reserveApplies, reservePolicy } from './inventory';
import { FEATURES, isFeatureEnabled } from './features';
import type { Bindings } from './lib';

describe('activation guards', () => {
  it('requires an explicit switch, supports rollback and stays off for unknown values', () => {
    expect(FEATURES.inventory).toMatchObject({ ready: true, default: false });
    for (const value of ['', '0', 'false', 'unknown']) expect(isFeatureEnabled({ feature_inventory: value }, 'inventory', {})).toBe(false);
    expect(isFeatureEnabled({ feature_inventory: '1' }, 'inventory', {})).toBe(true);
  });
  const env = (row: unknown, ENVIRONMENT: string) => ({ ENVIRONMENT, DB: { prepare: () => ({ first: async () => row }) } }) as unknown as Bindings, on = { feature_inventory: '1' };
  const row = (source: string) => ({ version: 1, source, created_at: '2026-12-16 10:00:00', config: JSON.stringify({ reserve: { minutes: 30, scope: 'online_unpaid' }, lowStock: null }) });
  it('no reservation time without the flag, without a policy, or in production without the owner’s approval', async () => {
    expect(await reservePolicy({ FEATURE_PREVIEW: 'inventory' } as Bindings, {})).toBe(null); // and no database read: DB is absent
    expect(await reservePolicy(env(null, 'development'), on)).toBe(null); expect(await reservePolicy(env(row('test'), 'production'), on)).toBe(null);
    expect(await reservePolicy(env(row('owner'), 'production'), on)).toEqual({ minutes: 30, scope: 'online_unpaid' });
  });
  it('nothing is assumed: every field must be given, and a time is at least five minutes', () => {
    expect(inventoryPolicySchema.safeParse({ reserve: null, lowStock: null }).success).toBe(true);
    for (const bad of [{ reserve: null }, { lowStock: null }, { reserve: { minutes: 1, scope: 'all_new' }, lowStock: null }, { reserve: { minutes: 30 }, lowStock: null }]) expect(inventoryPolicySchema.safeParse(bad).success).toBe(false);
  });
  it('the narrow scope touches only online payments', () => { const r = { minutes: 30, scope: 'online_unpaid' as const }; expect(['cash', 'bank_transfer', 'payme', 'click'].map(m => reserveApplies(r, m))).toEqual([false, false, true, true]); expect(reserveApplies({ ...r, scope: 'all_new' }, 'cash')).toBe(true); });
});
describe('values from a file', () => {
  it('accepts whole numbers as people write them', () => { expect(['32000', '32 000', '32 000', "'15", '0'].map(cellNumber)).toEqual([32000, 32000, 32000, 15, 0].map(ok => ({ ok }))); });
  it('refuses formulas, negative, fractional and other values', () => {
    for (const v of ['=1+1', '@SUM(A1)', '+5', 'HYPERLINK(1)', '-HYPERLINK(1)']) expect(cellNumber(v), v).toEqual({ error: expect.stringContaining('Formula') });
    expect(cellNumber('-4')).toEqual({ error: expect.stringContaining('Manfiy') }); for (const v of ['1.5', '1,5', '12345678901', '5 dona']) expect(cellNumber(v), v).toEqual({ error: expect.stringContaining('Butun son') });
  });
  it('one SKU, however it is typed', () => { expect(normalizeSku(' cup-01 ')).toBe('CUP-01'); });
});
