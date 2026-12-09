// One saved value that survives a page reload. Storage can be full, disabled
// or hold anything, so reads are validated and failures never escape: saving
// is a convenience and must never break a running game.
export interface JsonStore<T> {
  load(): T | null;
  save(value: T): void;
  clear(): void;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function createMemoryStore<T>(
  parse: (value: unknown) => T | null,
): JsonStore<T> {
  let saved: string | null = null;
  return {
    load: () => (saved === null ? null : parse(JSON.parse(saved))),
    save: (value) => {
      saved = JSON.stringify(value);
    },
    clear: () => {
      saved = null;
    },
  };
}

export function createStorageStore<T>(
  storage: StorageLike,
  key: string,
  parse: (value: unknown) => T | null,
): JsonStore<T> {
  return {
    load: () => {
      try {
        const raw = storage.getItem(key);
        return raw === null ? null : parse(JSON.parse(raw));
      } catch {
        return null;
      }
    },
    save: (value) => {
      try {
        storage.setItem(key, JSON.stringify(value));
      } catch {
        // ignored on purpose, see above
      }
    },
    clear: () => {
      try {
        storage.removeItem(key);
      } catch {
        // ignored on purpose, see above
      }
    },
  };
}
