import { PLAYER_COLORS } from "./types";
import type { Board, PlayerColor, RotationDirection } from "./types";
import type { WinningLine } from "./win";

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = PLAYER_COLORS.length;
export const MAX_NAME_LENGTH = 12;
export const MAX_ID_LENGTH = 64;

// "when-empty-subgrid": the rotation may be skipped while at least one of the
//   nine subgrids holds no token, because turning an empty subgrid changes
//   nothing anyway, so skipping is not really a special rule.
// "always-required": every turn must end with a rotation.
// "always-optional": every turn may skip the rotation.
export type RotationPolicy =
  "when-empty-subgrid" | "always-required" | "always-optional";

// "draw": several players completing lines on the same turn is a draw.
// "mover-first": the first of them in turn order, starting from the player who
//   moved, wins.
export type SharedWinPolicy = "draw" | "mover-first";

// Room-level switches chosen by the host.
//
// RULE-SWITCH: grep for this tag to find every place the rules are applied.
// The defaults below are the game as currently designed; to change how the
// game plays, edit DEFAULT_RULES (or pass overrides to createRoom):
// - win only after the rotation, with the rotation always required:
//   { checkWinAfterPlacement: false, rotationPolicy: "always-required" }
// - the player who moved wins a shared win: { simultaneousWin: "mover-first" }
export interface GameRules {
  // true: five in a row wins right after placing, before any rotation
  readonly checkWinAfterPlacement: boolean;
  readonly rotationPolicy: RotationPolicy;
  readonly simultaneousWin: SharedWinPolicy;
}

export const DEFAULT_RULES: GameRules = {
  checkWinAfterPlacement: true,
  rotationPolicy: "when-empty-subgrid",
  simultaneousWin: "draw",
};

export interface Player {
  readonly id: string;
  readonly name: string;
  readonly color: PlayerColor;
}

export interface Rotation {
  readonly subgrid: number;
  // Number of quarter-turns (1-3), clockwise from the original orientation.
  readonly turns?: 1 | 2 | 3 | 4;
  readonly direction: RotationDirection;
}

export type GamePhase = "lobby" | "playing" | "finished";

export type DrawReason = "board-full" | "simultaneous-win";

export type GameOutcome =
  | {
      readonly kind: "win";
      readonly winnerId: string;
      readonly lines: readonly WinningLine[];
    }
  | { readonly kind: "last-standing"; readonly winnerId: string }
  | { readonly kind: "draw"; readonly reason: DrawReason };

// The whole room as one serializable value; the host owns the truth.
export interface GameState {
  // grows by one with every accepted action, so peers can drop stale snapshots
  readonly version: number;
  readonly hostId: string;
  readonly rules: GameRules;
  readonly phase: GamePhase;
  // seat order is turn order
  readonly players: readonly Player[];
  readonly bannedIds: readonly string[];
  readonly board: Board;
  readonly currentPlayerId: string | null;
  // 1-based number of the turn in progress; 0 outside a running game
  readonly turn: number;
  readonly outcome: GameOutcome | null;
}

export type GameAction =
  | {
      readonly type: "join";
      readonly name: string;
      readonly color: PlayerColor;
    }
  | { readonly type: "leave" }
  | { readonly type: "kick"; readonly targetId: string }
  | { readonly type: "ban"; readonly targetId: string }
  | { readonly type: "reorder"; readonly playerIds: readonly string[] }
  | { readonly type: "start" }
  | {
      readonly type: "commitTurn";
      readonly cell: number;
      readonly rotation?: Rotation;
    }
  | { readonly type: "rematch" };

// Machine-readable so the UI can localize; the message is for logs.
export type GameErrorCode =
  | "invalid-action"
  | "offline"
  | "invalid-id"
  | "invalid-name"
  | "wrong-phase"
  | "not-host"
  | "not-in-game"
  | "not-your-turn"
  | "already-joined"
  | "banned"
  | "room-full"
  | "color-taken"
  | "unknown-target"
  | "cannot-target-host"
  | "invalid-order"
  | "not-enough-players"
  | "invalid-cell"
  | "cell-occupied"
  | "invalid-rotation"
  | "rotation-required";

export interface GameError {
  readonly code: GameErrorCode;
  readonly message: string;
}

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: GameError };

export function isPlayerId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ID_LENGTH
  );
}

// Trims, collapses spaces and rejects control or invisible characters.
export function normalizeName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ");
  const length = Array.from(name).length;
  if (length === 0 || length > MAX_NAME_LENGTH) return null;
  return /\p{C}/u.test(name) ? null : name;
}
