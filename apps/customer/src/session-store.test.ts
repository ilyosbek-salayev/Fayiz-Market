import { expect, it } from 'vitest';
import { sessionStore } from './session-store';

it('keeps guest and account capabilities apart and ignores retired effects', () => {
  const rows = new Map<string, string>();
  const store = { getItem: (k: string) => rows.get(k) ?? null, setItem: (k: string,v: string) => rows.set(k,v), removeItem: (k: string) => rows.delete(k) };
  const old = new AbortController(), next = new AbortController();
  const a = sessionStore(store, 1, old.signal), b = sessionStore(store, 2, next.signal);
  const guest = sessionStore(store, undefined, next.signal);
  const keys = ['profile','orders','addresses_v1','user_location_v1','stage_seen','notice_log','favorites','cart','cart_products','search_history'];
  for (const key of keys) {
    a.setItem(key, 'A');
    expect(b.getItem(key)).toBeNull();
    expect(guest.getItem(key)).toBeNull();
    b.setItem(key, 'B');
  }
  old.abort();
  const reopened = sessionStore(store, 1, next.signal);
  for (const key of keys) {
    a.setItem(key, 'late');
    a.removeItem(key);
    expect(a.getItem(key)).toBeNull();
    expect(b.getItem(key)).toBe('B');
    expect(reopened.getItem(key)).toBe('A');
  }
  store.setItem('fayz_scoped_v1','separate');
  store.setItem('fayz_orders','unknown owner');
  expect(sessionStore(store, undefined, next.signal).getItem('fayz_orders')).toBeNull();
});
