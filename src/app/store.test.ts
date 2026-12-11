import { describe, expect, it } from "vitest";

import { createStore } from "./store";

describe("createStore", () => {
  it("holds and updates a value", () => {
    const store = createStore(1);
    store.set(2);
    store.update((n) => n + 1);
    expect(store.get()).toBe(3);
  });

  it("notifies with the new and previous value", () => {
    const store = createStore("a");
    const seen: string[] = [];
    store.subscribe((value, previous) => seen.push(`${previous}>${value}`));
    store.set("b");
    store.set("c");
    expect(seen).toEqual(["a>b", "b>c"]);
  });

  it("stays quiet when the value did not change", () => {
    const store = createStore(5);
    let calls = 0;
    store.subscribe(() => calls++);
    store.set(5);
    expect(calls).toBe(0);
  });

  it("stops notifying after unsubscribe", () => {
    const store = createStore(0);
    let calls = 0;
    const stop = store.subscribe(() => calls++);
    store.set(1);
    stop();
    store.set(2);
    expect(calls).toBe(1);
  });

  it("lets a listener unsubscribe another while being notified", () => {
    const store = createStore(0);
    const calls: string[] = [];
    let stopSecond: () => void = () => undefined;
    store.subscribe(() => {
      calls.push("first");
      stopSecond();
    });
    stopSecond = store.subscribe(() => calls.push("second"));
    store.set(1);
    expect(calls).toEqual(["first"]);
  });
});
