import { parseAction } from "../core/actions";
import { isPlayerId } from "../core/game-types";
import type {
  GameAction,
  GameErrorCode,
  GameState,
  Result,
} from "../core/game-types";
import { isGameState } from "../core/state-guard";
import { isPlayerColor } from "../core/types";
import type { PlayerColor } from "../core/types";

// Bump when the wire format changes in a way old clients cannot understand.
export const PROTOCOL_VERSION = 1;

// Anything larger is not a message from this game.
const MAX_MESSAGE_BYTES = 256 * 1024;
const MAX_LOG_ENTRIES = 300;

export type NetErrorCode =
  | "version-mismatch"
  | "bad-secret"
  | "room-not-found"
  | "no-free-code"
  | "connection-lost";

export type ErrorCode = GameErrorCode | NetErrorCode;

export interface NetError {
  readonly code: ErrorCode;
  readonly message: string;
}

export type Outcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: NetError };

export interface WireLogEntry {
  readonly id: number;
  readonly at: number;
  readonly text: string;
}

export type KickReason = "kicked" | "banned" | "closed" | "left";

// guest -> host
export type ClientMessage =
  // "is there a host here?"; answered with an announce
  | { readonly t: "hello"; readonly v: number }
  // asks for a seat, or takes the old one back after a reconnect
  | {
      readonly t: "join";
      readonly v: number;
      readonly playerId: string;
      readonly secret: string;
      readonly name: string;
      readonly color: PlayerColor;
    }
  | { readonly t: "action"; readonly action: GameAction }
  | { readonly t: "hb" };

// host -> guest
export type HostMessage =
  | { readonly t: "announce"; readonly v: number }
  | {
      readonly t: "welcome";
      readonly v: number;
      readonly playerId: string;
      readonly seq: number;
      readonly state: GameState;
      readonly offline: readonly string[];
      readonly log: readonly WireLogEntry[];
    }
  // the full picture after every change; seq orders them
  | {
      readonly t: "sync";
      readonly seq: number;
      readonly state: GameState;
      readonly offline: readonly string[];
      readonly entries: readonly WireLogEntry[];
      // true: entries replace the log (a new game began) instead of extending it
      readonly replace: boolean;
    }
  | { readonly t: "error"; readonly code: string; readonly message: string }
  | { readonly t: "kicked"; readonly reason: KickReason }
  | { readonly t: "hb" };

export function encode(message: ClientMessage | HostMessage): string {
  return JSON.stringify(message);
}

function malformed(message: string): Result<never> {
  return { ok: false, error: { code: "invalid-action", message } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

// Timestamps may be fractional (performance.now() is), but never negative or
// infinite.
function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 8 && value.every(isPlayerId);
}

function isLogEntries(value: unknown): value is WireLogEntry[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_LOG_ENTRIES &&
    value.every(
      (entry: unknown) =>
        isRecord(entry) &&
        isCount(entry["id"]) &&
        isTime(entry["at"]) &&
        typeof entry["text"] === "string" &&
        entry["text"].length <= 300,
    )
  );
}

function parseJson(raw: string): Result<Record<string, unknown>> {
  if (raw.length > MAX_MESSAGE_BYTES) return malformed("Message too large");
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value)
      ? { ok: true, value }
      : malformed("Message must be an object");
  } catch {
    return malformed("Message is not valid JSON");
  }
}

export function parseClientMessage(raw: string): Result<ClientMessage> {
  const parsed = parseJson(raw);
  if (!parsed.ok) return parsed;
  const msg = parsed.value;

  switch (msg["t"]) {
    case "hb":
      return { ok: true, value: { t: "hb" } };
    case "hello":
      return isCount(msg["v"])
        ? { ok: true, value: { t: "hello", v: msg["v"] } }
        : malformed("Malformed hello");
    case "join": {
      const { v, playerId, secret, name, color } = msg;
      if (
        !isCount(v) ||
        !isPlayerId(playerId) ||
        typeof secret !== "string" ||
        secret.length < 8 ||
        secret.length > 64 ||
        typeof name !== "string" ||
        name.length > 100 ||
        !isPlayerColor(color)
      ) {
        return malformed("Malformed join");
      }
      return {
        ok: true,
        value: { t: "join", v, playerId, secret, name, color },
      };
    }
    case "action": {
      const action = parseAction(msg["action"]);
      return action.ok
        ? { ok: true, value: { t: "action", action: action.value } }
        : action;
    }
    default:
      return malformed("Unknown message type");
  }
}

export function parseHostMessage(raw: string): Result<HostMessage> {
  const parsed = parseJson(raw);
  if (!parsed.ok) return parsed;
  const msg = parsed.value;

  switch (msg["t"]) {
    case "hb":
      return { ok: true, value: { t: "hb" } };
    case "announce":
      return isCount(msg["v"])
        ? { ok: true, value: { t: "announce", v: msg["v"] } }
        : malformed("Malformed announce");
    case "welcome": {
      const { v, playerId, seq, state, offline, log } = msg;
      if (
        !isCount(v) ||
        !isPlayerId(playerId) ||
        !isCount(seq) ||
        !isGameState(state) ||
        !isIdList(offline) ||
        !isLogEntries(log)
      ) {
        return malformed("Malformed welcome");
      }
      return {
        ok: true,
        value: { t: "welcome", v, playerId, seq, state, offline, log },
      };
    }
    case "sync": {
      const { seq, state, offline, entries, replace } = msg;
      if (
        !isCount(seq) ||
        !isGameState(state) ||
        !isIdList(offline) ||
        !isLogEntries(entries) ||
        typeof replace !== "boolean"
      ) {
        return malformed("Malformed sync");
      }
      return {
        ok: true,
        value: { t: "sync", seq, state, offline, entries, replace },
      };
    }
    case "error": {
      const { code, message } = msg;
      if (typeof code !== "string" || typeof message !== "string") {
        return malformed("Malformed error");
      }
      return {
        ok: true,
        value: {
          t: "error",
          code: code.slice(0, 40),
          message: message.slice(0, 200),
        },
      };
    }
    case "kicked": {
      const reason = msg["reason"];
      return reason === "kicked" ||
        reason === "banned" ||
        reason === "closed" ||
        reason === "left"
        ? { ok: true, value: { t: "kicked", reason } }
        : malformed("Malformed kicked");
    }
    default:
      return malformed("Unknown message type");
  }
}
