import { describe, expect, it } from "vitest";

import { createEmptyBoard, getCell, placeToken } from "./board";
import { applyAction } from "./game";
import type { Rotation } from "./game-types";
import {
  EMPTY_DRAFT,
  canConfirm,
  canSkipShift,
  draftTokenIndex,
  pickCell,
  pickRotation,
  previewBoard,
  syncDraft,
  toCommitAction,
  undoDraft,
} from "./turn-draft";
import type { TurnDraft } from "./turn-draft";
import { lobby, makeBoard, playing, unwrap, withBoard } from "./test-helpers";

const cw4: Rotation = { subgrid: 4, direction: "cw" };
const ccw4: Rotation = { subgrid: 4, direction: "ccw" };

// every subgrid holds a token, so a rotation is mandatory
const allFilled = makeBoard("g..g..g", "", "", "g..g..g", "", "", "g..g..g");

describe("pickCell", () => {
  it("selects an empty cell and replaces an earlier choice", () => {
    const state = playing(2);
    const first = pickCell(state, EMPTY_DRAFT, 10);
    expect(first.cell).toBe(10);
    expect(pickCell(state, first, 11).cell).toBe(11);
  });

  it("takes the token back when the same cell is picked again", () => {
    const state = playing(2);
    const picked = pickCell(state, EMPTY_DRAFT, 10);
    expect(pickCell(state, picked, 10).cell).toBeNull();
  });

  it("ignores occupied and invalid cells", () => {
    const state = withBoard(
      playing(2),
      placeToken(createEmptyBoard(), 5, "red"),
    );
    expect(pickCell(state, EMPTY_DRAFT, 5)).toBe(EMPTY_DRAFT);
    expect(pickCell(state, EMPTY_DRAFT, 81)).toBe(EMPTY_DRAFT);
    expect(pickCell(state, EMPTY_DRAFT, -1)).toBe(EMPTY_DRAFT);
  });

  it("does nothing outside a running game", () => {
    expect(pickCell(lobby(2), EMPTY_DRAFT, 10)).toBe(EMPTY_DRAFT);
  });
});

describe("pickRotation and undoDraft", () => {
  it("accumulates repeated clicks and combines opposite directions", () => {
    const once = pickRotation(EMPTY_DRAFT, cw4);
    expect(once.rotation).toEqual({ ...cw4, turns: 1 });

    const twice = pickRotation(once, cw4);
    expect(twice.rotation).toEqual({ ...cw4, turns: 2 });

    const threeTimes = pickRotation(twice, cw4);
    expect(threeTimes.rotation).toEqual({ ...ccw4, turns: 1 });

    const fullTurn = pickRotation(threeTimes, cw4);
    expect(fullTurn.rotation).toEqual({ ...cw4, turns: 4 });

    const reversed = pickRotation(once, ccw4);
    expect(reversed.rotation).toEqual({ ...cw4, turns: 4 });
  });

  it("undoes the rotation first, then the token", () => {
    const draft: TurnDraft = { cell: 10, rotation: cw4 };
    const step1 = undoDraft(draft);
    expect(step1).toEqual({ cell: 10, rotation: null });
    expect(undoDraft(step1)).toEqual(EMPTY_DRAFT);
    expect(undoDraft(EMPTY_DRAFT)).toEqual(EMPTY_DRAFT);
  });
});

describe("previewBoard", () => {
  it("returns the real board for an empty draft", () => {
    const state = playing(2);
    expect(previewBoard(state, EMPTY_DRAFT)).toBe(state.board);
  });

  it("shows the token, then the rotated result, without touching the state", () => {
    const state = playing(2);
    // cell 30 is the top-left corner of the center subgrid
    const placed = previewBoard(state, { cell: 30, rotation: null });
    expect(getCell(placed, 30)).toBe("green");

    const turned = previewBoard(state, { cell: 30, rotation: cw4 });
    expect(getCell(turned, 30)).toBeNull();
    expect(getCell(turned, 32)).toBe("green");
    expect(getCell(state.board, 30)).toBeNull();
  });

  it("ignores a cell that was taken in the meantime", () => {
    const state = withBoard(
      playing(2),
      placeToken(createEmptyBoard(), 30, "red"),
    );
    expect(previewBoard(state, { cell: 30, rotation: null })).toBe(state.board);
  });
});

describe("confirming", () => {
  it("builds no action before a token is picked", () => {
    expect(toCommitAction(EMPTY_DRAFT)).toBeNull();
    expect(canConfirm(playing(2), "p1", EMPTY_DRAFT)).toBe(false);
  });

  it("omits the rotation key when the shift is skipped", () => {
    expect(toCommitAction({ cell: 4, rotation: null })).toEqual({
      type: "commitTurn",
      cell: 4,
    });
    expect(toCommitAction({ cell: 4, rotation: cw4 })).toEqual({
      type: "commitTurn",
      cell: 4,
      rotation: cw4,
    });
  });

  it("can confirm without a rotation while a subgrid is empty", () => {
    expect(canConfirm(playing(2), "p1", { cell: 4, rotation: null })).toBe(
      true,
    );
  });

  it("needs a rotation once every subgrid holds a token", () => {
    const state = withBoard(playing(2), allFilled);
    expect(canConfirm(state, "p1", { cell: 1, rotation: null })).toBe(false);
    expect(canConfirm(state, "p1", { cell: 1, rotation: cw4 })).toBe(true);
  });

  it("cannot confirm for a player whose turn it is not", () => {
    expect(canConfirm(playing(2), "p2", { cell: 4, rotation: null })).toBe(
      false,
    );
  });

  it("matches what the engine produces when the game goes on", () => {
    const drafts: TurnDraft[] = [
      { cell: 4, rotation: null },
      { cell: 30, rotation: cw4 },
      { cell: 80, rotation: { subgrid: 8, direction: "ccw" } },
    ];
    for (const draft of drafts) {
      const state = playing(2);
      const action = toCommitAction(draft);
      if (!action) throw new Error("expected an action");

      const next = unwrap(applyAction(state, "p1", action));
      expect(next.board).toEqual(previewBoard(state, draft));
    }
  });
});

describe("canSkipShift", () => {
  it("answers for the board after the picked token", () => {
    const eightFilled = makeBoard("g..g..g", "", "", "g..g..g", "", "", "g..g");
    const state = withBoard(playing(2), eightFilled);

    expect(canSkipShift(state, EMPTY_DRAFT)).toBe(true);
    expect(canSkipShift(state, { cell: 8, rotation: null })).toBe(true);
    // the token in cell 80 fills the last empty subgrid
    expect(canSkipShift(state, { cell: 80, rotation: null })).toBe(false);
  });

  it("follows the room policy", () => {
    const strict = playing(2, { rotationPolicy: "always-required" });
    expect(canSkipShift(strict, EMPTY_DRAFT)).toBe(false);
  });
});

describe("syncDraft", () => {
  it("keeps a draft that still fits", () => {
    const state = playing(2);
    const draft: TurnDraft = { cell: 4, rotation: null };
    expect(syncDraft(state, "p1", draft)).toBe(draft);
  });

  it("drops the draft when the turn moved on", () => {
    const state = playing(2);
    expect(syncDraft(state, "p2", { cell: 4, rotation: null })).toBe(
      EMPTY_DRAFT,
    );
  });

  it("drops the draft when the cell got taken", () => {
    const state = withBoard(
      playing(2),
      placeToken(createEmptyBoard(), 4, "red"),
    );
    expect(syncDraft(state, "p1", { cell: 4, rotation: null })).toBe(
      EMPTY_DRAFT,
    );
  });

  it("drops the draft when the game is over", () => {
    const finished = unwrap(applyAction(playing(2), "p2", { type: "leave" }));
    expect(syncDraft(finished, "p1", { cell: 4, rotation: null })).toBe(
      EMPTY_DRAFT,
    );
  });
});

describe("draftTokenIndex", () => {
  it("follows the token through the chosen rotation", () => {
    expect(draftTokenIndex(EMPTY_DRAFT)).toBeNull();
    expect(draftTokenIndex({ cell: 30, rotation: null })).toBe(30);
    // the top-left corner of the center subgrid turns into its top-right one
    expect(draftTokenIndex({ cell: 30, rotation: cw4 })).toBe(32);
    expect(draftTokenIndex({ cell: 0, rotation: cw4 })).toBe(0);
  });
});
