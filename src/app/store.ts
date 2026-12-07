// A minimal observable value: enough for screens to react to state changes.
export type Listener<T> = (value: T, previous: T) => void;
export type Unsubscribe = () => void;

export interface ReadonlyStore<T> {
  get(): T;
  subscribe(listener: Listener<T>): Unsubscribe;
}

export interface Store<T> extends ReadonlyStore<T> {
  set(next: T): void;
  update(change: (current: T) => T): void;
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<Listener<T>>();

  const set = (next: T): void => {
    if (Object.is(next, value)) return;
    const previous = value;
    value = next;
    // iterate over a copy so listeners may unsubscribe while being notified
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener(next, previous);
    }
  };

  return {
    get: () => value,
    set,
    update: (change) => {
      set(change(value));
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
