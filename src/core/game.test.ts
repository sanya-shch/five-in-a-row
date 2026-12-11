import { describe, expect, it } from "vitest";

import { createEmptyBoard, getCell, placeToken } from "./board";
import { CELL_COUNT } from "./constants";
import {
  applyAction,
  createRoom,
  getCurrentPlayer,
  getFreeColors,
  isRotationOptional,
} from "./game";
import { DEFAULT_RULES } from "./game-types";
import { PLAYER_COLORS } from "./types";
import {
  errorCode,
  lobby,
  makeBoard,
  playing,
  unwrap,
  withBoard,
} from "./test-helpers";

const turn = (cell: number, subgrid = 0) =>
  ({
    type: "commitTurn",
    cell,
    rotation: { subgrid, direction: "cw" },
  }) as const;

describe("createRoom", () => {
  it("seats the host first in the lobby", () => {
    const state = unwrap(
      createRoom({ hostId: "h", hostName: "  Ann  ", hostColor: "blue" }),
    );
    expect(state.phase).toBe("lobby");
    expect(state.players).toEqual([{ id: "h", name: "Ann", color: "blue" }]);
    expect(state.version).toBe(0);
    expect(state.rules).toEqual(DEFAULT_RULES);
    expect(DEFAULT_RULES).toEqual({
      checkWinAfterPlacement: true,
      rotationPolicy: "when-empty-subgrid",
      simultaneousWin: "draw",
    });
  });

  it("merges custom rules over the defaults", () => {
    const state = lobby(1, { rotationPolicy: "always-required" });
    expect(state.rules.rotationPolicy).toBe("always-required");
    expect(state.rules.checkWinAfterPlacement).toBe(true);
  });

  it("validates host id and name", () => {
    const base = { hostId: "h", hostName: "Ann", hostColor: "red" } as const;
    expect(errorCode(createRoom({ ...base, hostId: "" }))).toBe("invalid-id");
    expect(errorCode(createRoom({ ...base, hostName: "   " }))).toBe(
      "invalid-name",
    );
  });
});

describe("join", () => {
  it("adds players in order and bumps the version", () => {
    const state = lobby(3);
    expect(state.players.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(state.version).toBe(2);
  });

  it("rejects duplicates, taken colors and a full room", () => {
    const state = lobby(2);
    const join = (id: string, color: (typeof PLAYER_COLORS)[number]) =>
      errorCode(applyAction(state, id, { type: "join", name: "X", color }));

    expect(join("p2", "red")).toBe("already-joined");
    expect(join("p9", "green")).toBe("color-taken");

    const full = lobby(4);
    expect(
      errorCode(
        applyAction(full, "p9", { type: "join", name: "X", color: "green" }),
      ),
    ).toBe("room-full");
  });

  for (const name of ["", "   ", "x".repeat(13), "bad\u0000name", "a\u202Eb"]) {
    it(`rejects the name ${JSON.stringify(name)}`, () => {
      const result = applyAction(lobby(1), "p2", {
        type: "join",
        name,
        color: "blue",
      });
      expect(errorCode(result)).toBe("invalid-name");
    });
  }

  it("normalizes whitespace in names", () => {
    const state = unwrap(
      applyAction(lobby(1), "p2", {
        type: "join",
        name: " Bo   Bo ",
        color: "blue",
      }),
    );
    expect(state.players[1]?.name).toBe("Bo Bo");
  });

  it("is closed once the game started", () => {
    const result = applyAction(playing(2), "p3", {
      type: "join",
      name: "Late",
      color: "red",
    });
    expect(errorCode(result)).toBe("wrong-phase");
  });

  it("lists the colors that are still free", () => {
    expect(getFreeColors(lobby(2), PLAYER_COLORS)).toEqual(["red", "yellow"]);
  });
});

describe("host controls", () => {
  it("lets only the host kick, ban, reorder, start and rematch", () => {
    const state = lobby(3);
    const actions = [
      { type: "kick", targetId: "p3" },
      { type: "ban", targetId: "p3" },
      { type: "reorder", playerIds: ["p3", "p2", "p1"] },
      { type: "start" },
      { type: "rematch" },
    ] as const;
    for (const action of actions) {
      expect(errorCode(applyAction(state, "p2", action))).toBe("not-host");
    }
  });

  it("kicked players may rejoin, banned players may not", () => {
    const kicked = unwrap(
      applyAction(lobby(3), "p1", { type: "kick", targetId: "p3" }),
    );
    expect(kicked.players).toHaveLength(2);
    expect(
      errorCode(
        applyAction(kicked, "p3", { type: "join", name: "Cy", color: "red" }),
      ),
    ).toBeNull();

    const banned = unwrap(
      applyAction(lobby(3), "p1", { type: "ban", targetId: "p3" }),
    );
    expect(banned.bannedIds).toEqual(["p3"]);
    expect(
      errorCode(
        applyAction(banned, "p3", { type: "join", name: "Cy", color: "red" }),
      ),
    ).toBe("banned");
  });

  it("protects the host and rejects unknown targets", () => {
    const state = lobby(2);
    expect(
      errorCode(applyAction(state, "p1", { type: "kick", targetId: "p1" })),
    ).toBe("cannot-target-host");
    expect(
      errorCode(applyAction(state, "p1", { type: "ban", targetId: "zz" })),
    ).toBe("unknown-target");
    expect(errorCode(applyAction(state, "p1", { type: "leave" }))).toBe(
      "cannot-target-host",
    );
  });

  it("reorders seats only with a true permutation", () => {
    const state = lobby(3);
    const order = (playerIds: string[]) =>
      applyAction(state, "p1", { type: "reorder", playerIds });

    expect(unwrap(order(["p3", "p1", "p2"])).players.map((p) => p.id)).toEqual([
      "p3",
      "p1",
      "p2",
    ]);
    expect(errorCode(order(["p1", "p2"]))).toBe("invalid-order");
    expect(errorCode(order(["p1", "p1", "p2"]))).toBe("invalid-order");
    expect(errorCode(order(["p1", "p2", "zz"]))).toBe("invalid-order");
  });

  it("starts only with two players and gives the first seat the turn", () => {
    expect(errorCode(applyAction(lobby(1), "p1", { type: "start" }))).toBe(
      "not-enough-players",
    );

    const state = unwrap(
      applyAction(
        unwrap(
          applyAction(lobby(3), "p1", {
            type: "reorder",
            playerIds: ["p2", "p1", "p3"],
          }),
        ),
        "p1",
        { type: "start" },
      ),
    );
    expect(state.phase).toBe("playing");
    expect(getCurrentPlayer(state)?.id).toBe("p2");
    expect(state.turn).toBe(1);
  });
});

describe("commitTurn", () => {
  it("places, rotates and passes the turn around the table", () => {
    let state = playing(3);
    state = unwrap(applyAction(state, "p1", turn(0, 8)));
    expect(getCell(state.board, 0)).toBe("green");
    expect(getCurrentPlayer(state)?.id).toBe("p2");

    state = unwrap(applyAction(state, "p2", turn(40, 4)));
    state = unwrap(applyAction(state, "p3", turn(80, 8)));
    expect(getCurrentPlayer(state)?.id).toBe("p1");
    expect(state.turn).toBe(4);
  });

  it("actually rotates the chosen subgrid", () => {
    const state = unwrap(
      applyAction(playing(2), "p1", {
        type: "commitTurn",
        cell: 0,
        rotation: { subgrid: 0, direction: "cw" },
      }),
    );
    // top-left token of subgrid 0 moves to its top-right corner
    expect(getCell(state.board, 2)).toBe("green");
    expect(getCell(state.board, 0)).toBeNull();
  });

  it("refuses out-of-turn, occupied and invalid input without changing state", () => {
    const state = unwrap(applyAction(playing(2), "p1", turn(0, 8)));
    const attempt = (
      actor: string,
      action: Parameters<typeof applyAction>[2],
    ) => errorCode(applyAction(state, actor, action));

    expect(attempt("p1", turn(5))).toBe("not-your-turn");
    expect(attempt("stranger", turn(5))).toBe("not-your-turn");
    expect(attempt("p2", turn(0))).toBe("cell-occupied");
    expect(attempt("p2", turn(CELL_COUNT))).toBe("invalid-cell");
    expect(attempt("p2", turn(5, 9))).toBe("invalid-rotation");
  });

  it("only works while a game is running", () => {
    expect(errorCode(applyAction(lobby(2), "p1", turn(0)))).toBe("wrong-phase");
  });
});

describe("rotation policy", () => {
  const skip = (cell: number) => ({ type: "commitTurn", cell }) as const;

  // one token in each of the nine subgrids except the last one (cell 80)
  const eightFilled = makeBoard("g..g..g", "", "", "g..g..g", "", "", "g..g");
  const allFilled = makeBoard("g..g..g", "", "", "g..g..g", "", "", "g..g..g");

  it("lets the first turns skip the rotation while a subgrid is empty", () => {
    const next = unwrap(applyAction(playing(2), "p1", skip(7)));
    expect(getCell(next.board, 7)).toBe("green");
    expect(getCurrentPlayer(next)?.id).toBe("p2");
  });

  it("still allows a rotation while skipping is possible", () => {
    const next = unwrap(applyAction(playing(2), "p1", turn(7, 4)));
    expect(getCurrentPlayer(next)?.id).toBe("p2");
  });

  it("allows skipping when the placed token is not the last empty subgrid", () => {
    const state = withBoard(playing(2), eightFilled);
    // cell 8 sits in an already filled subgrid, so subgrid 8 stays empty
    expect(errorCode(applyAction(state, "p1", skip(8)))).toBeNull();
  });

  it("requires a rotation once every subgrid holds a token", () => {
    const state = withBoard(playing(2), allFilled);
    expect(errorCode(applyAction(state, "p1", skip(1)))).toBe(
      "rotation-required",
    );
    expect(errorCode(applyAction(state, "p1", turn(1, 4)))).toBeNull();
  });

  it("counts the placed token itself as filling the last empty subgrid", () => {
    const state = withBoard(playing(2), eightFilled);
    // cell 80 is the only token of subgrid 8, so after placing nothing is empty
    expect(errorCode(applyAction(state, "p1", skip(80)))).toBe(
      "rotation-required",
    );
  });

  it("can always require or always allow the rotation", () => {
    const strict = playing(2, { rotationPolicy: "always-required" });
    expect(errorCode(applyAction(strict, "p1", skip(7)))).toBe(
      "rotation-required",
    );

    const relaxed = withBoard(
      playing(2, { rotationPolicy: "always-optional" }),
      allFilled,
    );
    expect(errorCode(applyAction(relaxed, "p1", skip(1)))).toBeNull();
  });

  it("exposes the decision for the UI", () => {
    expect(isRotationOptional(DEFAULT_RULES, createEmptyBoard())).toBe(true);
    expect(isRotationOptional(DEFAULT_RULES, allFilled)).toBe(false);
  });
});

describe("winning", () => {
  const fourGreen = makeBoard("gggg");

  it("ends the game on a winning placement and ignores the rotation", () => {
    const state = withBoard(playing(2), fourGreen);
    const done = unwrap(applyAction(state, "p1", turn(4, 8)));

    expect(done.phase).toBe("finished");
    expect(done.currentPlayerId).toBeNull();
    expect(done.outcome).toEqual({
      kind: "win",
      winnerId: "p1",
      lines: [{ color: "green", cells: [0, 1, 2, 3, 4] }],
    });
    // the rotation of subgrid 8 was not applied, so nothing moved there
    expect(getCell(done.board, 80)).toBeNull();
  });

  it("waits for the rotation when win-after-placement is off", () => {
    const state = withBoard(
      playing(2, {
        checkWinAfterPlacement: false,
        rotationPolicy: "always-required",
      }),
      fourGreen,
    );

    const missing = applyAction(state, "p1", { type: "commitTurn", cell: 4 });
    expect(errorCode(missing)).toBe("rotation-required");

    const done = unwrap(applyAction(state, "p1", turn(4, 8)));
    expect(done.outcome?.kind).toBe("win");
  });

  it("detects a win created by the rotation itself", () => {
    // the placed token completes the center subgrid's left column, and turning
    // the subgrid clockwise moves that column into row 3 next to two more
    const state = withBoard(
      playing(2, { checkWinAfterPlacement: false }),
      makeBoard("", "", "", ".ggg", "...g"),
    );
    const done = unwrap(
      applyAction(state, "p1", {
        type: "commitTurn",
        cell: 48,
        rotation: { subgrid: 4, direction: "cw" },
      }),
    );
    expect(done.outcome).toEqual({
      kind: "win",
      winnerId: "p1",
      lines: [{ color: "green", cells: [28, 29, 30, 31, 32] }],
    });
  });

  // green and red both already hold a line; blue moves and triggers the check
  const doubleLine = makeBoard("ggggg", "rrrrr");

  it("gives a shared win to the first winner in turn order from the mover", () => {
    // seats: p1 green, p2 blue, p3 red; p2 moves, so order is p2, p3, p1
    let state = withBoard(
      playing(3, { simultaneousWin: "mover-first" }),
      doubleLine,
    );
    state = { ...state, currentPlayerId: "p2" };
    const done = unwrap(applyAction(state, "p2", turn(80, 4)));
    expect(done.outcome?.kind).toBe("win");
    expect(done.outcome?.kind === "win" && done.outcome.winnerId).toBe("p3");
  });

  it("calls a shared win a draw by default", () => {
    let state = withBoard(
      playing(3, { checkWinAfterPlacement: false }),
      doubleLine,
    );
    state = { ...state, currentPlayerId: "p2" };
    const done = unwrap(applyAction(state, "p2", turn(80, 4)));
    expect(done.outcome).toEqual({ kind: "draw", reason: "simultaneous-win" });
  });

  it("calls a full board without a line a draw", () => {
    // each cell differs from all its neighbours in every direction, so no line
    let board = createEmptyBoard();
    for (let index = 0; index < CELL_COUNT - 1; index++) {
      const row = Math.floor(index / 9);
      const color = PLAYER_COLORS[(row * 2 + (index % 9)) % 4] ?? "green";
      board = placeToken(board, index, color);
    }
    const state = withBoard(playing(2), board);
    const done = unwrap(applyAction(state, "p1", turn(CELL_COUNT - 1, 0)));
    expect(done.outcome).toEqual({ kind: "draw", reason: "board-full" });
  });

  it("can start over with a rematch", () => {
    const state = withBoard(playing(2), fourGreen);
    const done = unwrap(applyAction(state, "p1", turn(4)));
    const again = unwrap(applyAction(done, "p1", { type: "rematch" }));

    expect(again.phase).toBe("lobby");
    expect(again.outcome).toBeNull();
    expect(again.board).toEqual(createEmptyBoard());
    expect(again.players).toHaveLength(2);
    expect(errorCode(applyAction(lobby(2), "p1", { type: "rematch" }))).toBe(
      "wrong-phase",
    );
  });
});

describe("players leaving mid-game", () => {
  it("passes the turn on when the current player leaves", () => {
    const moved = unwrap(applyAction(playing(3), "p1", turn(0)));
    expect(getCurrentPlayer(moved)?.id).toBe("p2");

    const afterLeave = unwrap(applyAction(moved, "p2", { type: "leave" }));
    expect(getCurrentPlayer(afterLeave)?.id).toBe("p3");
  });

  it("wraps the turn to the first seat when the last seat leaves", () => {
    let state = playing(3);
    state = unwrap(applyAction(state, "p1", turn(0)));
    state = unwrap(applyAction(state, "p2", turn(1)));
    state = unwrap(applyAction(state, "p3", { type: "leave" }));
    expect(getCurrentPlayer(state)?.id).toBe("p1");
  });

  it("ends the game when a single player remains", () => {
    const state = unwrap(applyAction(playing(2), "p2", { type: "leave" }));
    expect(state.phase).toBe("finished");
    expect(state.outcome).toEqual({ kind: "last-standing", winnerId: "p1" });
  });

  it("ignores lines of players who left", () => {
    // red (p3) leaves behind a finished line; the remaining players play on
    let state = withBoard(playing(3), makeBoard("rrrrr"));
    state = unwrap(applyAction(state, "p1", { type: "ban", targetId: "p3" }));
    state = { ...state, currentPlayerId: "p2" };
    const next = unwrap(applyAction(state, "p2", turn(80, 4)));
    expect(next.phase).toBe("playing");
  });
});

describe("leftover tokens", () => {
  it("do not turn a real win into a shared-win draw", () => {
    // red (p3) left a line behind; green forms its own, and the draw rule is on
    let state = withBoard(playing(3), makeBoard("ggggg", "rrrrr"));
    state = unwrap(applyAction(state, "p1", { type: "kick", targetId: "p3" }));
    state = { ...state, currentPlayerId: "p2" };

    const done = unwrap(applyAction(state, "p2", turn(80, 4)));
    expect(done.outcome?.kind === "win" && done.outcome.winnerId).toBe("p1");
  });
});

describe("state integrity", () => {
  it("never mutates the previous state", () => {
    const before = playing(2);
    const snapshot = JSON.stringify(before);
    unwrap(applyAction(before, "p1", turn(0)));
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it("leaves the state untouched when an action is rejected", () => {
    const state = playing(2);
    const snapshot = JSON.stringify(state);
    expect(applyAction(state, "p2", turn(0)).ok).toBe(false);
    expect(JSON.stringify(state)).toBe(snapshot);
  });
});
