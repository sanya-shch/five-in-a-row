import { isCellIndex, isSubgridIndex } from "./board";
import { isPlayerId } from "./game-types";
import type { GameAction, Result, Rotation } from "./game-types";
import { isPlayerColor, isRotationDirection } from "./types";

function invalid(message: string): Result<never> {
  return { ok: false, error: { code: "invalid-action", message } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRotation(value: unknown): Rotation | null {
  if (!isRecord(value)) return null;
  const { subgrid, direction, turns } = value;
  if (!isSubgridIndex(subgrid) || !isRotationDirection(direction)) return null;
  if (
    turns !== undefined &&
    (typeof turns !== "number" ||
      !Number.isInteger(turns) ||
      turns < 1 ||
      turns > 4)
  )
    return null;
  return {
    subgrid,
    direction,
    ...(turns === undefined ? {} : { turns: turns as 1 | 2 | 3 | 4 }),
  };
}

// Turns an untrusted message into a clean GameAction, dropping unknown fields.
export function parseAction(value: unknown): Result<GameAction> {
  if (!isRecord(value)) return invalid("Action must be an object");

  switch (value["type"]) {
    case "join": {
      const { name, color } = value;
      if (typeof name !== "string" || !isPlayerColor(color)) {
        return invalid("Malformed join");
      }
      return { ok: true, value: { type: "join", name, color } };
    }
    case "leave":
    case "start":
    case "rematch":
      return { ok: true, value: { type: value["type"] } };
    case "kick":
    case "ban": {
      const { targetId } = value;
      if (!isPlayerId(targetId)) return invalid("Malformed target");
      return { ok: true, value: { type: value["type"], targetId } };
    }
    case "reorder": {
      const { playerIds } = value;
      if (!Array.isArray(playerIds) || !playerIds.every(isPlayerId)) {
        return invalid("Malformed order");
      }
      return {
        ok: true,
        value: { type: "reorder", playerIds: [...playerIds] },
      };
    }
    case "commitTurn": {
      const { cell, rotation } = value;
      if (!isCellIndex(cell)) return invalid("Malformed cell");
      if (rotation === undefined) {
        return { ok: true, value: { type: "commitTurn", cell } };
      }
      const parsed = parseRotation(rotation);
      if (!parsed) return invalid("Malformed rotation");
      return {
        ok: true,
        value: { type: "commitTurn", cell, rotation: parsed },
      };
    }
    default:
      return invalid("Unknown action type");
  }
}
