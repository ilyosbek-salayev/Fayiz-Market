import { describe, expect, it } from 'vitest';
import { loadOrderHistory, stillOpen } from './order-history';

describe('order history partial failures', () => {
  it('keeps valid guest and account orders when a saved order is missing', async () => {
    const result = await loadOrderHistory([async () => ({ id: 1 }), async () => { throw new Error('404'); }], async () => [{ id: 3 }]);
    expect(result.guests).toEqual([{ id: 1 }]);
    expect(result.failedGuests).toBe(1);
    expect(result.account).toEqual({ ok: true, orders: [{ id: 3 }] });
  });
  it('keeps guest orders when the account session expires', async () => {
    const result = await loadOrderHistory([async () => 1], async () => { throw new Error('401'); });
    expect(result.guests).toEqual([1]);
    expect(result.account.ok).toBe(false);
  });
  it('reports all failures instead of presenting an empty successful history', async () => {
    const result = await loadOrderHistory([async () => { throw new TypeError('offline'); }], async () => []);
    expect(result.failedGuests).toBe(1);
    expect(result.guests).toEqual([]);
  });
  it('handles an empty history', async () => {
    expect(await loadOrderHistory([], async () => [])).toEqual({ guests: [], failedGuests: 0, account: { ok: true, orders: [] } });
  });
});

describe('what is asked for while the app is simply open (Phase 14)', () => {
  it('an order the account already sent is not asked for again', async () => {
    const asked: number[] = [], saved = [1, 2, 3];
    const result = await loadOrderHistory<{ id: number }>(account => saved.filter(id => !account.some(o => o.id === id)).map(id => async () => { asked.push(id); return { id }; }), async () => [{ id: 1 }, { id: 3 }]);
    expect(asked).toEqual([2]); expect(result.guests).toEqual([{ id: 2 }]); expect(result.account).toEqual({ ok: true, orders: [{ id: 1 }, { id: 3 }] });
  });
  it('when the account does not answer, every saved order is still read with its own key', async () => {
    const result = await loadOrderHistory<{ id: number }>(account => [1, 2].filter(id => !account.some(o => o.id === id)).map(id => async () => ({ id })), async () => { throw new Error('401'); });
    expect(result.guests).toEqual([{ id: 1 }, { id: 2 }]); expect(result.account.ok).toBe(false);
  });
  it('waits for open orders and for a transfer being checked, not for finished ones', () => {
    for (const status of ['new', 'confirmed', 'preparing', 'shipped']) expect(stillOpen({ status })).toBe(true);
    expect(stillOpen({ status: 'delivered', payment: { status: 'paid' } })).toBe(false); expect(stillOpen({ status: 'cancelled' })).toBe(false);
    expect(stillOpen({ status: 'delivered', payment: { status: 'verifying' } })).toBe(true);
  });
  it('after a restart the last stage this phone saw decides; an unknown order is asked for', () => {
    expect(stillOpen(undefined, 'delivered')).toBe(false); expect(stillOpen(undefined, 'cancelled')).toBe(false);
    expect(stillOpen(undefined, 'delivered_pending_confirmation')).toBe(true); expect(stillOpen(undefined, undefined)).toBe(true);
  });
});
