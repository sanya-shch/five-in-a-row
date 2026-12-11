import {
  isCellEmpty,
  isCellIndex,
  placeToken,
  rotateCellIndex,
  rotateSubgrid,
} from "./board";
import { applyAction, getCurrentPlayer, isRotationOptional } from "./game";
import type { GameAction, GameState, Rotation } from "./game-types";
import type { Board } from "./types";

// The turn a player is composing locally. Nothing leaves the device until the
// draft is confirmed, and then it goes out as one atomic commitTurn action.
export interface TurnDraft {
  readonly cell: number | null;
  readonly rotation: Rotation | null;
}

export const EMPTY_DRAFT: TurnDraft = { cell: null, rotation: null };

// Picking the chosen cell again takes the token back; occupied cells are
// ignored.
export function pickCell(
  state: GameState,
  draft: TurnDraft,
  cell: number,
): TurnDraft {
  if (state.phase !== "playing" || !isCellIndex(cell)) return draft;
  if (!isCellEmpty(state.board, cell)) return draft;
  return { ...draft, cell: draft.cell === cell ? null : cell };
}

// Every click adds another quarter-turn; opposite clicks cancel each other.
export function pickRotation(draft: TurnDraft, rotation: Rotation): TurnDraft {
  const current = draft.rotation;
  if (current?.subgrid !== rotation.subgrid) {
    return { ...draft, rotation: { ...rotation, turns: 1 } };
  }

  const currentSigned =
    (current.direction === "cw" ? 1 : -1) * (current.turns ?? 1);
  const nextSigned = currentSigned + (rotation.direction === "cw" ? 1 : -1);
  const normalized = ((nextSigned % 4) + 4) % 4;
  // Keep four turns as an explicit full revolution so each click remains
  // represented and can be animated, even though the final board is unchanged.
  const signed =
    normalized === 0
      ? nextSigned < 0
        ? -4
        : 4
      : normalized === 3
        ? -1
        : normalized;
  const direction = signed < 0 ? "ccw" : "cw";
  const turns = Math.abs(signed);
  return {
    ...draft,
    rotation: {
      subgrid: rotation.subgrid,
      direction,
      turns: turns as 1 | 2 | 3 | 4,
    },
  };
}

// Steps back one decision: the rotation first, then the placed token.
export function undoDraft(draft: TurnDraft): TurnDraft {
  if (draft.rotation !== null) return { ...draft, rotation: null };
  return { ...draft, cell: null };
}

// The board as it would look if the draft were confirmed right now.
export function previewBoard(state: GameState, draft: TurnDraft): Board {
  const mover = getCurrentPlayer(state);
  if (!mover || draft.cell === null) return state.board;
  if (!isCellEmpty(state.board, draft.cell)) return state.board;

  const placed = placeToken(state.board, draft.cell, mover.color);
  if (draft.rotation === null) return placed;
  let rotated = placed;
  for (let turn = 0; turn < (draft.rotation.turns ?? 1); turn++) {
    rotated = rotateSubgrid(
      rotated,
      draft.rotation.subgrid,
      draft.rotation.direction,
    );
  }
  return rotated;
}

// Where the picked token ends up once the chosen rotation is applied.
export function draftTokenIndex(draft: TurnDraft): number | null {
  if (draft.cell === null || draft.rotation === null) return draft.cell;
  let index = draft.cell;
  for (let turn = 0; turn < (draft.rotation.turns ?? 1); turn++) {
    index = rotateCellIndex(
      index,
      draft.rotation.subgrid,
      draft.rotation.direction,
    );
  }
  return index;
}

// Whether the rotation step may be skipped, for the "you can skip" hint. Before
// a token is picked this answers for the current board.
export function canSkipShift(state: GameState, draft: TurnDraft): boolean {
  const mover = getCurrentPlayer(state);
  const board =
    mover && draft.cell !== null && isCellEmpty(state.board, draft.cell)
      ? placeToken(state.board, draft.cell, mover.color)
      : state.board;
  return isRotationOptional(state.rules, board);
}

export function toCommitAction(draft: TurnDraft): GameAction | null {
  if (draft.cell === null) return null;
  return draft.rotation === null
    ? { type: "commitTurn", cell: draft.cell }
    : { type: "commitTurn", cell: draft.cell, rotation: draft.rotation };
}

// Asks the rules engine itself, so the UI never duplicates a rule.
export function canConfirm(
  state: GameState,
  actorId: string,
  draft: TurnDraft,
): boolean {
  const action = toCommitAction(draft);
  return action !== null && applyAction(state, actorId, action).ok;
}

// Drops a draft that no longer fits after a new snapshot arrived: it is not
// this player's turn anymore, or the chosen cell was taken in the meantime.
// Returns the same object when nothing changed.
export function syncDraft(
  state: GameState,
  actorId: string,
  draft: TurnDraft,
): TurnDraft {
  if (draft === EMPTY_DRAFT) return draft;
  if (state.phase !== "playing" || state.currentPlayerId !== actorId) {
    return EMPTY_DRAFT;
  }
  if (draft.cell !== null && !isCellEmpty(state.board, draft.cell)) {
    return EMPTY_DRAFT;
  }
  return draft;
}
