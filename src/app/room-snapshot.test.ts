import { describe, expect, it } from "vitest";

import { lobby, playing } from "../core/test-helpers";
import {
  createMemoryRoomStore,
  createStorageRoomStore,
  parsePersistedRoom,
} from "./room-snapshot";
import type { PersistedRoom } from "./room-snapshot";

const room: PersistedRoom = {
  v: 1,
  roomCode: "ABCD",
  state: playing(3),
  secrets: { p2: "secret-two-0123", p3: "secret-three-01" },
  log: [{ id: 1, at: 1000, text: "Game started" }],
  savedAt: 5000,
};

const roundTrip = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value));

describe("parsePersistedRoom", () => {
  it("accepts a room after a JSON round trip", () => {
    expect(parsePersistedRoom(roundTrip(room))).toEqual(room);
  });

  it("rejects anything that is not a current, well-formed room", () => {
    const base = roundTrip(room) as Record<string, unknown>;
    const broken: Record<string, unknown>[] = [
      { ...base, v: 2 },
      { ...base, roomCode: "no" },
      { ...base, roomCode: 5 },
      { ...base, state: lobby(1).board },
      { ...base, state: { ...lobby(2), phase: "nope" } },
      { ...base, secrets: { p2: 5 } },
      { ...base, secrets: [] },
      { ...base, log: [{ id: "1" }] },
      { ...base, log: "none" },
      { ...base, savedAt: "yesterday" },
    ];
    for (const value of broken) {
      expect(parsePersistedRoom(value)).toBeNull();
    }
    for (const value of [null, undefined, 3, "x", []]) {
      expect(parsePersistedRoom(value)).toBeNull();
    }
  });
});

describe("memory room store", () => {
  it("saves, loads and clears", () => {
    const store = createMemoryRoomStore();
    expect(store.load()).toBeNull();
    store.save(room);
    expect(store.load()).toEqual(room);
    store.clear();
    expect(store.load()).toBeNull();
  });
});

describe("storage room store", () => {
  const fakeStorage = () => {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
  };

  it("persists under its key", () => {
    const storage = fakeStorage();
    const store = createStorageRoomStore(storage, "fiar:room");
    store.save(room);
    expect(storage.data.has("fiar:room")).toBe(true);
    expect(store.load()).toEqual(room);
    store.clear();
    expect(storage.data.has("fiar:room")).toBe(false);
  });

  it("treats corrupted or foreign data as nothing saved", () => {
    const storage = fakeStorage();
    const store = createStorageRoomStore(storage, "k");
    storage.data.set("k", "{not json");
    expect(store.load()).toBeNull();
    storage.data.set("k", JSON.stringify({ v: 1, hello: "world" }));
    expect(store.load()).toBeNull();
  });

  it("never throws when storage is full or disabled", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    const store = createStorageRoomStore(broken, "k");
    expect(() => {
      store.save(room);
    }).not.toThrow();
    expect(() => {
      store.clear();
    }).not.toThrow();
    expect(store.load()).toBeNull();
  });
});
