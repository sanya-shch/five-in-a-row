import { isPlayerId } from "../core/game-types";
import { isPlayerColor } from "../core/types";
import type { PlayerColor } from "../core/types";
import { createMemoryStore, createStorageStore } from "./storage-store";
import type { JsonStore } from "./storage-store";

// Who this browser is in the room it joined, kept so a refreshed tab can take
// the same seat back instead of showing up as a stranger.
export interface GuestIdentity {
  readonly v: 1;
  readonly roomCode: string;
  readonly playerId: string;
  readonly secret: string;
  readonly name: string;
  readonly color: PlayerColor;
}

export type GuestIdentityStore = JsonStore<GuestIdentity>;

export function parseGuestIdentity(value: unknown): GuestIdentity | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (
    v["v"] !== 1 ||
    typeof v["roomCode"] !== "string" ||
    !/^[A-Z0-9]{4,8}$/.test(v["roomCode"]) ||
    !isPlayerId(v["playerId"]) ||
    typeof v["secret"] !== "string" ||
    v["secret"].length < 8 ||
    v["secret"].length > 64 ||
    typeof v["name"] !== "string" ||
    v["name"].length > 100 ||
    !isPlayerColor(v["color"])
  ) {
    return null;
  }
  return {
    v: 1,
    roomCode: v["roomCode"],
    playerId: v["playerId"],
    secret: v["secret"],
    name: v["name"],
    color: v["color"],
  };
}

export function createMemoryGuestStore(): GuestIdentityStore {
  return createMemoryStore(parseGuestIdentity);
}

export function createStorageGuestStore(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  key: string,
): GuestIdentityStore {
  return createStorageStore(storage, key, parseGuestIdentity);
}
