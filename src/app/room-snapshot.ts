import { isGameState } from "../core/state-guard";
import type { GameState } from "../core/game-types";
import type { WireLogEntry } from "../net/protocol";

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

export interface RoomStore {
  load(): PersistedRoom | null;
  save(room: PersistedRoom): void;
  clear(): void;
}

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
  if (!isRecord(secrets) || !Object.values(secrets).every((s) => typeof s === "string")) {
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
  let saved: string | null = null;
  return {
    load: () => (saved === null ? null : parsePersistedRoom(JSON.parse(saved))),
    save: (room) => {
      saved = JSON.stringify(room);
    },
    clear: () => {
      saved = null;
    },
  };
}

// Backs a RoomStore with localStorage or sessionStorage. Storage may be full or
// disabled (private mode), so every failure is swallowed: persistence is a
// convenience and must never break a running game.
export function createStorageRoomStore(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  key: string,
): RoomStore {
  return {
    load: () => {
      try {
        const raw = storage.getItem(key);
        return raw === null ? null : parsePersistedRoom(JSON.parse(raw));
      } catch {
        return null;
      }
    },
    save: (room) => {
      try {
        storage.setItem(key, JSON.stringify(room));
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
