import { describe, expect, it } from "vitest";

import { createRouter } from "./router";
import type { RouterHost } from "./router";

// a tiny stand-in for window: setting the hash fires hashchange like a browser
function fakeHost(hash = "") {
  const listeners = new Set<() => void>();
  const replaced: string[] = [];
  const host: RouterHost = {
    location: { hash },
    history: {
      replaceState: (_data, _unused, url) => {
        replaced.push(url);
        host.location.hash = url;
      },
    },
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  };
  const fireHashChange = (): void => {
    listeners.forEach((listener) => {
      listener();
    });
  };
  return { host, replaced, listeners, fireHashChange };
}

describe("createRouter", () => {
  it("starts from the current hash", () => {
    const { host } = fakeHost("#/join/X9F3");
    expect(createRouter(host).route.get()).toEqual({
      name: "join",
      code: "X9F3",
    });
  });

  it("navigates by setting the hash and reacts to hashchange", () => {
    const { host, fireHashChange } = fakeHost();
    const router = createRouter(host);

    router.navigate({ name: "join", code: null });
    expect(host.location.hash).toBe("#/join");
    expect(router.route.get()).toEqual({ name: "landing" });

    fireHashChange();
    expect(router.route.get()).toEqual({ name: "join", code: null });
  });

  it("follows the browser's Back and Forward buttons", () => {
    const { host, fireHashChange } = fakeHost("#/join");
    const router = createRouter(host);
    host.location.hash = "#/";
    fireHashChange();
    expect(router.route.get()).toEqual({ name: "landing" });
  });

  it("replaces without adding history and updates at once", () => {
    const { host, replaced } = fakeHost();
    const router = createRouter(host);
    router.replace({ name: "lobby" });
    expect(replaced).toEqual(["#/lobby"]);
    expect(router.route.get()).toEqual({ name: "lobby" });
  });

  it("ignores navigation to the current route", () => {
    const { host, replaced } = fakeHost("#/lobby");
    const router = createRouter(host);
    router.replace({ name: "lobby" });
    router.navigate({ name: "lobby" });
    expect(replaced).toHaveLength(0);
  });

  it("stops listening after dispose", () => {
    const { host, listeners } = fakeHost();
    createRouter(host).dispose();
    expect(listeners.size).toBe(0);
  });
});
