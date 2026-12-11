import { createStore } from "./store";
import type { ReadonlyStore } from "./store";
import { formatRoute, parseRoute, sameRoute } from "./routes";
import type { Route } from "./routes";

// The slice of `window` the router needs, so tests can pass a small fake.
export interface RouterHost {
  readonly location: { hash: string };
  readonly history: {
    replaceState(data: null, unused: string, url: string): void;
  };
  addEventListener(type: "hashchange", listener: () => void): void;
  removeEventListener(type: "hashchange", listener: () => void): void;
}

export interface Router {
  readonly route: ReadonlyStore<Route>;
  // adds a history entry
  navigate(route: Route): void;
  // swaps the current entry, used for redirects so Back does not loop
  replace(route: Route): void;
  dispose(): void;
}

export function createRouter(host: RouterHost): Router {
  const store = createStore<Route>(parseRoute(host.location.hash));

  const sync = (): void => {
    const next = parseRoute(host.location.hash);
    if (!sameRoute(next, store.get())) store.set(next);
  };
  host.addEventListener("hashchange", sync);

  return {
    route: store,
    navigate: (route) => {
      if (sameRoute(route, store.get())) return;
      // the hashchange event then updates the store
      host.location.hash = formatRoute(route);
    },
    replace: (route) => {
      if (sameRoute(route, store.get())) return;
      host.history.replaceState(null, "", formatRoute(route));
      store.set(route);
    },
    dispose: () => {
      host.removeEventListener("hashchange", sync);
    },
  };
}
