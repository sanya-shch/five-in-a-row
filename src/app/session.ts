import type { ActionResult } from "../core/game";
import type { GameAction, GameState } from "../core/game-types";
import type { PlayerColor } from "../core/types";
import type { NetError } from "../net/protocol";
import type { ReadonlyStore } from "./store";

// What a screen needs to draw: the room plus who is looking at it. In a local
// hot-seat game the viewer is whoever has the device; online it is the player.
export interface SessionView {
  readonly state: GameState;
  readonly viewerId: string;
  // players whose connection dropped and who may still come back
  readonly offlineIds: readonly string[];
}

export type CloseReason =
  | "left"
  | "kicked"
  | "banned"
  | "room-closed"
  | "host-lost";

export type SessionStatus =
  | { readonly kind: "connected" }
  | { readonly kind: "reconnecting"; readonly since: number }
  | { readonly kind: "closed"; readonly reason: CloseReason };

export interface LogEntry {
  readonly id: number;
  readonly at: number;
  readonly text: string;
}

// Only local games can seat several players on one device.
export interface HotSeat {
  addPlayer(name: string, color: PlayerColor): ActionResult;
}

// The one seam between the UI and wherever the game actually runs. A local
// game implements it in memory; the online game will implement it over WebRTC.
export interface Session {
  readonly kind: "local" | "online";
  // shown in the UI so friends can join; null for local games
  readonly roomCode: string | null;
  readonly view: ReadonlyStore<SessionView>;
  readonly log: ReadonlyStore<readonly LogEntry[]>;
  readonly status: ReadonlyStore<SessionStatus>;
  // the latest problem reported by the host, e.g. a rejected action
  readonly notice: ReadonlyStore<NetError | null>;
  readonly hotSeat: HotSeat | null;
  // performs the action as the viewer
  dispatch(action: GameAction): ActionResult;
  close(): void;
}
