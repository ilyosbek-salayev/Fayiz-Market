// Only a server-confirmed identity can open an account cache. Guest order capabilities never
// become credentials for a signed-in account. Retired renders cannot persist delayed effects.
export type SessionStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function sessionStore(storage: SessionStore, id: number | undefined, signal: AbortSignal): SessionStore {
  const prefix = id ? 'customer:' + id + ':' : storage.getItem('fayz_scoped_v1') === 'separate' ? 'guest:' : '';
  const key = (name: string) => prefix + name;
  return {
    getItem: name => signal.aborted ? null : storage.getItem(key(name)),
    setItem(name, value) { if (!signal.aborted) storage.setItem(key(name), value); },
    removeItem(name) { if (!signal.aborted) storage.removeItem(key(name)); },
  };
}
