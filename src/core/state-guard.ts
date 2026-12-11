import { isBoard, isCellIndex } from "./board";
import { MAX_NAME_LENGTH, MAX_PLAYERS, isPlayerId } from "./game-types";
import type { GameOutcome, GameRules, GameState, Player } from "./game-types";
import { isPlayerColor } from "./types";

// Runtime validation for state that crossed a trust boundary: a snapshot from
// the host, or a room restored from storage. It checks shape and the
// invariants the rest of the code relies on, not whether the game is "fair".

const MAX_BANNED = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isRules(value: unknown): value is GameRules {
  return (
    isRecord(value) &&
    typeof value["checkWinAfterPlacement"] === "boolean" &&
    (value["rotationPolicy"] === "when-empty-subgrid" ||
      value["rotationPolicy"] === "always-required" ||
      value["rotationPolicy"] === "always-optional") &&
    (value["simultaneousWin"] === "draw" ||
      value["simultaneousWin"] === "mover-first")
  );
}

function isPlayer(value: unknown): value is Player {
  return (
    isRecord(value) &&
    isPlayerId(value["id"]) &&
    typeof value["name"] === "string" &&
    // names are normalized to MAX_NAME_LENGTH code points on join
    Array.from(value["name"]).length <= MAX_NAME_LENGTH &&
    isPlayerColor(value["color"])
  );
}

function isOutcome(value: unknown): value is GameOutcome {
  if (!isRecord(value)) return false;
  switch (value["kind"]) {
    case "win":
      return (
        isPlayerId(value["winnerId"]) &&
        Array.isArray(value["lines"]) &&
        value["lines"].every(
          (line: unknown) =>
            isRecord(line) &&
            isPlayerColor(line["color"]) &&
            Array.isArray(line["cells"]) &&
            line["cells"].every(isCellIndex),
        )
      );
    case "last-standing":
      return isPlayerId(value["winnerId"]);
    case "draw":
      return (
        value["reason"] === "board-full" ||
        value["reason"] === "simultaneous-win"
      );
    default:
      return false;
  }
}

export function isGameState(value: unknown): value is GameState {
  if (!isRecord(value)) return false;
  const { players, bannedIds, currentPlayerId } = value;

  if (!isCount(value["version"]) || !isCount(value["turn"])) return false;
  if (!isPlayerId(value["hostId"]) || !isRules(value["rules"])) return false;
  if (
    value["phase"] !== "lobby" &&
    value["phase"] !== "playing" &&
    value["phase"] !== "finished"
  ) {
    return false;
  }
  if (!isBoard(value["board"])) return false;
  if (value["outcome"] !== null && !isOutcome(value["outcome"])) return false;

  if (
    !Array.isArray(players) ||
    players.length === 0 ||
    players.length > MAX_PLAYERS ||
    !players.every(isPlayer)
  ) {
    return false;
  }
  const ids = new Set(players.map((player: Player) => player.id));
  const colors = new Set(players.map((player: Player) => player.color));
  if (ids.size !== players.length || colors.size !== players.length) {
    return false;
  }
  // the host always keeps a seat: when it leaves the whole room closes
  if (!ids.has(value["hostId"])) return false;

  if (
    !Array.isArray(bannedIds) ||
    bannedIds.length > MAX_BANNED ||
    !bannedIds.every(isPlayerId)
  ) {
    return false;
  }

  if (currentPlayerId !== null) {
    if (!isPlayerId(currentPlayerId) || !ids.has(currentPlayerId)) return false;
  }
  // somebody is on turn exactly while the game runs
  return (currentPlayerId !== null) === (value["phase"] === "playing");
}
