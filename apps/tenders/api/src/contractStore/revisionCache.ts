import type { ContractStoreAccess } from './reader';

const MAX_ENTRIES = 128;

/** Reaproveita consultas ao mesmo conjunto publicado e descarta erros e revisões anteriores. */
export function createStoreRevisionCache<T>() {
  const stores = new WeakMap<ContractStoreAccess, { revision: string; entries: Map<string, Promise<T>> }>();
  return (store: ContractStoreAccess, key: string, load: () => Promise<T>): Promise<T> => {
    const { ready, revision } = store.status();
    if (!ready || revision === null) return load();

    let cache = stores.get(store);
    if (cache?.revision !== revision) {
      cache = { revision, entries: new Map() };
      stores.set(store, cache);
    }
    const { entries } = cache;
    const cached = entries.get(key);
    if (cached) {
      entries.delete(key);
      entries.set(key, cached);
      return cached;
    }
    const value = load();
    entries.set(key, value);
    if (entries.size > MAX_ENTRIES) {
      const oldest = entries.keys().next();
      if (!oldest.done) entries.delete(oldest.value);
    }
    void value.catch(() => {
      if (entries.get(key) === value) entries.delete(key);
    });
    return value;
  };
}
