import { describe, expect, it } from 'vitest';
import type { Bindings } from './lib';
import { approvedFor, crmCaps, crmPolicySchema, customerSearch, maskEmail, maskPhone } from './crm';
import { FEATURES, isFeatureEnabled } from './features';

const production = { ENVIRONMENT: 'production' } as Bindings, local = { ENVIRONMENT: 'development' } as Bindings;
const staff = (role: string, caps: string | null) => ({ env: { DB: { prepare: () => ({ bind: () => ({ first: async () => (caps === null ? null : { caps }) }) }) } } as unknown as Bindings, get: () => ({ id: 1, role }) });

describe('activation guards', () => {
  it('the module stays off without the preview list, even with a stored «on»', () => {
    expect(FEATURES.crm.ready).toBe(false);
    expect(isFeatureEnabled({ feature_crm: '1' }, 'crm', {})).toBe(false);
  });
  it('production uses only what the owner approved', () => {
    expect([approvedFor(production, null), approvedFor(production, { source: 'test' }), approvedFor(production, { source: 'owner' }), approvedFor(local, { source: 'test' })]).toEqual([false, false, true, true]);
  });
  it('segments have no silent defaults: every field must be given', () => {
    const empty = { newDays: null, repeatOrders: null, frequent: null, dormantDays: null, orderBands: [], spendBands: [] };
    expect(crmPolicySchema.safeParse(empty).success).toBe(true);
    expect(crmPolicySchema.safeParse({ ...empty, newDays: undefined }).success).toBe(false);
    expect(crmPolicySchema.safeParse({ ...empty, repeatOrders: 1 }).success).toBe(false);
    expect(crmPolicySchema.safeParse({ ...empty, spendBands: [{ name: 'A', min: 5 }, { name: 'B', min: 5 }] }).success).toBe(false);
  });
});
describe('rights', () => {
  it('owner everything, manager only what is granted, courier never', async () => {
    expect([...await crmCaps(staff('owner', null))]).toEqual(['view', 'contact', 'notes', 'cases', 'offers']);
    expect([...await crmCaps(staff('manager', null))]).toEqual([]);
    expect([...await crmCaps(staff('manager', '["view","unknown"]'))]).toEqual(['view']);
    expect([...await crmCaps(staff('courier', '["view","contact"]'))]).toEqual([]);
  });
  it('contacts are masked, and without the right a number must be typed in full', () => {
    expect(maskPhone('+998901234567')).toBe('+998 •• ••• 45 67'); expect(maskPhone(null)).toBe(null); expect(maskEmail('ali@example.com')).toBe('a•••@example.com');
    expect(customerSearch('9012', true)!.values).toEqual(['%9012%', '%9012%']);
    expect(customerSearch('9012', false)!.values).toEqual(['%9012%']);
    expect(customerSearch('90 123 45 67', false)!.values).toEqual(['%90 123 45 67%', '+998901234567']);
    expect(customerSearch('a', true)).toBe(null);
  });
});
