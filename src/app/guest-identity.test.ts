import { describe, expect, it } from "vitest";

import {
  createMemoryGuestStore,
  createStorageGuestStore,
  parseGuestIdentity,
} from "./guest-identity";
import type { GuestIdentity } from "./guest-identity";

const identity: GuestIdentity = {
  v: 1,
  roomCode: "ABCD",
  playerId: "abc123",
  secret: "0123456789abcdef",
  name: "Bo",
  color: "blue",
};

describe("parseGuestIdentity", () => {
  it("accepts a valid identity after a JSON round trip", () => {
    expect(parseGuestIdentity(JSON.parse(JSON.stringify(identity)))).toEqual(
      identity,
    );
  });

  it("rejects malformed or foreign data", () => {
    const bad: unknown[] = [
      null,
      "x",
      [],
      { ...identity, v: 2 },
      { ...identity, roomCode: "no" },
      { ...identity, playerId: "" },
      { ...identity, secret: "short" },
      { ...identity, name: 5 },
      { ...identity, color: "pink" },
    ];
    for (const value of bad) expect(parseGuestIdentity(value)).toBeNull();
  });

  it("drops fields it does not know", () => {
    expect(parseGuestIdentity({ ...identity, extra: true })).toEqual(identity);
  });
});

describe("guest identity stores", () => {
  it("remembers and forgets in memory", () => {
    const store = createMemoryGuestStore();
    expect(store.load()).toBeNull();
    store.save(identity);
    expect(store.load()).toEqual(identity);
    store.clear();
    expect(store.load()).toBeNull();
  });

  it("persists through a storage object", () => {
    const data = new Map<string, string>();
    const store = createStorageGuestStore(
      {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => void data.set(key, value),
        removeItem: (key) => void data.delete(key),
      },
      "seat",
    );
    store.save(identity);
    expect(data.has("seat")).toBe(true);
    expect(store.load()).toEqual(identity);
    data.set("seat", "garbage");
    expect(store.load()).toBeNull();
  });
});
