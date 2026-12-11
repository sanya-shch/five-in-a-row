import { isGameState } from "../core/state-guard";
import type { GameState } from "../core/game-types";
import type { WireLogEntry } from "../net/protocol";
import { createMemoryStore, createStorageStore } from "./storage-store";
import type { JsonStore } from "./storage-store";

// A room saved by its host so a refreshed tab can pick the game back up.
export interface PersistedRoom {
  readonly v: 1;
  readonly roomCode: string;
  readonly state: GameState;
  // per-player secrets that let guests take their seats back after a reconnect
  readonly secrets: Readonly<Record<string, string>>;
  readonly log: readonly WireLogEntry[];
  readonly savedAt: number;
}

export type RoomStore = JsonStore<PersistedRoom>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Storage can hold anything (old versions, edits, corruption): check it all.
export function parsePersistedRoom(value: unknown): PersistedRoom | null {
  if (!isRecord(value) || value["v"] !== 1) return null;
  const { roomCode, state, secrets, log, savedAt } = value;

  if (typeof roomCode !== "string" || !/^[A-Z0-9]{4,8}$/.test(roomCode)) {
    return null;
  }
  if (!isGameState(state)) return null;
  if (typeof savedAt !== "number" || !Number.isFinite(savedAt)) return null;
  if (
    !isRecord(secrets) ||
    !Object.values(secrets).every((s) => typeof s === "string")
  ) {
    return null;
  }
  if (
    !Array.isArray(log) ||
    !log.every(
      (entry: unknown) =>
        isRecord(entry) &&
        typeof entry["id"] === "number" &&
        typeof entry["at"] === "number" &&
        typeof entry["text"] === "string",
    )
  ) {
    return null;
  }
  return {
    v: 1,
    roomCode,
    state,
    secrets: secrets as Record<string, string>,
    log: log as WireLogEntry[],
    savedAt,
  };
}

export function createMemoryRoomStore(): RoomStore {
  return createMemoryStore(parsePersistedRoom);
}

export function createStorageRoomStore(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  key: string,
): RoomStore {
  return createStorageStore(storage, key, parsePersistedRoom);
}
