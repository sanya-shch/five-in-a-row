import { describe, expect, it } from "vitest";

import { boardToAscii } from "./ascii";
import {
  countTokens,
  createEmptyBoard,
  getCell,
  hasEmptySubgrid,
  isBoard,
  isBoardFull,
  isCellEmpty,
  isCellIndex,
  placeToken,
  rotateCellIndex,
  rotateSubgrid,
  subgridOf,
  toCoords,
  toIndex,
} from "./board";
import {
  BOARD_SIZE,
  CELL_COUNT,
  SUBGRID_COUNT,
  SUBGRID_SIZE,
} from "./constants";
import type { Board, RotationDirection } from "./types";
import { PLAYER_COLORS } from "./types";

describe("createEmptyBoard", () => {
  it("has 81 empty cells", () => {
    const board = createEmptyBoard();
    expect(board).toHaveLength(CELL_COUNT);
    expect(board.every((cell) => cell === null)).toBe(true);
  });

  it("is frozen", () => {
    expect(Object.isFrozen(createEmptyBoard())).toBe(true);
  });
});

describe("coordinates", () => {
  it("round-trips every cell", () => {
    for (let index = 0; index < CELL_COUNT; index++) {
      const { row, col } = toCoords(index);
      expect(toIndex(row, col)).toBe(index);
    }
  });

  it("rejects out-of-range values", () => {
    expect(() => toIndex(-1, 0)).toThrow(RangeError);
    expect(() => toIndex(0, BOARD_SIZE)).toThrow(RangeError);
    expect(() => toIndex(1.5, 0)).toThrow(RangeError);
    expect(() => toCoords(CELL_COUNT)).toThrow(RangeError);
    expect(() => toCoords(Number.NaN)).toThrow(RangeError);
  });

  it("validates cell indices from untrusted input", () => {
    expect(isCellIndex(0)).toBe(true);
    expect(isCellIndex(80)).toBe(true);
    expect(isCellIndex(81)).toBe(false);
    expect(isCellIndex(-1)).toBe(false);
    expect(isCellIndex(2.5)).toBe(false);
    expect(isCellIndex("3")).toBe(false);
    expect(isCellIndex(null)).toBe(false);
  });
});

describe("subgridOf", () => {
  const cases: [number, number, number][] = [
    [0, 0, 0],
    [2, 2, 0],
    [0, 3, 1],
    [0, 8, 2],
    [3, 2, 3],
    [4, 4, 4],
    [5, 5, 4],
    [8, 0, 6],
    [8, 8, 8],
  ];

  for (const [row, col, expected] of cases) {
    it(`maps (${row}, ${col}) to subgrid ${expected}`, () => {
      expect(subgridOf(toIndex(row, col))).toBe(expected);
    });
  }
});

describe("placeToken", () => {
  it("returns a new board and leaves the original untouched", () => {
    const board = createEmptyBoard();
    const next = placeToken(board, 10, "red");

    expect(getCell(next, 10)).toBe("red");
    expect(getCell(board, 10)).toBeNull();
    expect(next).not.toBe(board);
  });

  it("refuses an occupied cell", () => {
    const board = placeToken(createEmptyBoard(), 10, "red");
    expect(() => placeToken(board, 10, "blue")).toThrow("already occupied");
  });

  it("refuses an out-of-range cell", () => {
    expect(() => placeToken(createEmptyBoard(), 81, "red")).toThrow(RangeError);
  });

  it("reports emptiness", () => {
    const board = placeToken(createEmptyBoard(), 5, "green");
    expect(isCellEmpty(board, 5)).toBe(false);
    expect(isCellEmpty(board, 6)).toBe(true);
  });
});

describe("board queries", () => {
  it("counts tokens per color", () => {
    let board = createEmptyBoard();
    board = placeToken(board, 0, "green");
    board = placeToken(board, 1, "green");
    board = placeToken(board, 2, "blue");

    expect(countTokens(board, "green")).toBe(2);
    expect(countTokens(board, "blue")).toBe(1);
    expect(countTokens(board, "red")).toBe(0);
  });

  it("detects a full board", () => {
    let board = createEmptyBoard();
    expect(isBoardFull(board)).toBe(false);

    for (let index = 0; index < CELL_COUNT; index++) {
      board = placeToken(board, index, PLAYER_COLORS[index % 4] ?? "green");
    }
    expect(isBoardFull(board)).toBe(true);
  });
});

describe("isBoard", () => {
  it("accepts a valid board", () => {
    expect(isBoard(createEmptyBoard())).toBe(true);
  });

  it("rejects malformed input", () => {
    expect(isBoard(null)).toBe(false);
    expect(isBoard([])).toBe(false);
    expect(isBoard(new Array<unknown>(CELL_COUNT).fill("purple"))).toBe(false);
    expect(isBoard(new Array<unknown>(CELL_COUNT).fill(undefined))).toBe(false);
  });
});

describe("rotateSubgrid", () => {
  // asymmetric pattern so every rotation is distinguishable
  const before = ["gbr", "y..", "..."];
  const clockwise = [".yg", "..b", "..r"];
  const counterClockwise = ["r..", "b..", "gy."];

  const origin = (subgrid: number) => ({
    row: Math.floor(subgrid / SUBGRID_SIZE) * SUBGRID_SIZE,
    col: (subgrid % SUBGRID_SIZE) * SUBGRID_SIZE,
  });

  const withPattern = (subgrid: number, rows: string[]): Board => {
    const symbols: Record<string, (typeof PLAYER_COLORS)[number]> = {
      g: "green",
      b: "blue",
      r: "red",
      y: "yellow",
    };
    const { row: baseRow, col: baseCol } = origin(subgrid);
    let board = createEmptyBoard();

    rows.forEach((line, row) => {
      Array.from(line).forEach((symbol, col) => {
        const color = symbols[symbol];
        if (color) {
          const index = toIndex(baseRow + row, baseCol + col);
          board = placeToken(board, index, color);
        }
      });
    });
    return board;
  };

  const turn = (board: Board, subgrid: number, direction: RotationDirection) =>
    rotateSubgrid(board, subgrid, direction);

  for (let subgrid = 0; subgrid < SUBGRID_COUNT; subgrid++) {
    it(`rotates subgrid ${subgrid} clockwise in place`, () => {
      expect(turn(withPattern(subgrid, before), subgrid, "cw")).toEqual(
        withPattern(subgrid, clockwise),
      );
    });

    it(`rotates subgrid ${subgrid} counter-clockwise in place`, () => {
      expect(turn(withPattern(subgrid, before), subgrid, "ccw")).toEqual(
        withPattern(subgrid, counterClockwise),
      );
    });
  }

  it("is undone by the opposite direction", () => {
    const board = withPattern(4, before);
    expect(turn(turn(board, 4, "cw"), 4, "ccw")).toEqual(board);
    expect(turn(turn(board, 4, "ccw"), 4, "cw")).toEqual(board);
  });

  it("returns to the start after four turns", () => {
    const board = withPattern(2, before);
    let cw = board;
    let ccw = board;
    for (let i = 0; i < 4; i++) {
      cw = turn(cw, 2, "cw");
      ccw = turn(ccw, 2, "ccw");
    }
    expect(cw).toEqual(board);
    expect(ccw).toEqual(board);
  });

  it("treats two turns in either direction as the same half-turn", () => {
    const board = withPattern(0, before);
    expect(turn(turn(board, 0, "cw"), 0, "cw")).toEqual(
      turn(turn(board, 0, "ccw"), 0, "ccw"),
    );
  });

  it("keeps the center of the subgrid fixed", () => {
    const board = placeToken(createEmptyBoard(), toIndex(4, 4), "red");
    expect(turn(board, 4, "cw")).toEqual(board);
  });

  it("does not touch other subgrids or mutate its input", () => {
    let board = createEmptyBoard();
    for (let index = 0; index < CELL_COUNT; index += 3) {
      board = placeToken(board, index, PLAYER_COLORS[index % 4] ?? "green");
    }
    const snapshot = boardToAscii(board);
    const rotated = turn(board, 4, "cw");

    expect(boardToAscii(board)).toBe(snapshot);
    for (let index = 0; index < CELL_COUNT; index++) {
      if (subgridOf(index) !== 4) {
        expect(getCell(rotated, index)).toBe(getCell(board, index));
      }
    }
  });

  it("preserves the number of tokens", () => {
    const board = withPattern(8, before);
    const rotated = turn(board, 8, "cw");
    for (const color of PLAYER_COLORS) {
      expect(countTokens(rotated, color)).toBe(countTokens(board, color));
    }
  });

  it("rejects an invalid subgrid", () => {
    const board = createEmptyBoard();
    expect(() => rotateSubgrid(board, 9, "cw")).toThrow(RangeError);
    expect(() => rotateSubgrid(board, -1, "cw")).toThrow(RangeError);
  });
});

describe("hasEmptySubgrid", () => {
  it("is true for an empty board", () => {
    expect(hasEmptySubgrid(createEmptyBoard())).toBe(true);
  });

  it("is true until every subgrid holds a token", () => {
    // one token in the middle cell of each subgrid, one subgrid short
    const centers = [10, 13, 16, 37, 40, 43, 64, 67, 70];
    let board = createEmptyBoard();
    for (const [i, center] of centers.entries()) {
      expect(hasEmptySubgrid(board)).toBe(true);
      board = placeToken(board, center, "red");
      expect(subgridOf(center)).toBe(i);
    }
    expect(hasEmptySubgrid(board)).toBe(false);
  });
});

describe("rotateCellIndex", () => {
  it("agrees with rotateSubgrid for every cell, subgrid and direction", () => {
    for (const direction of ["cw", "ccw"] as const) {
      for (let subgrid = 0; subgrid < SUBGRID_COUNT; subgrid++) {
        for (let index = 0; index < CELL_COUNT; index++) {
          const board = placeToken(createEmptyBoard(), index, "red");
          const landed = rotateCellIndex(index, subgrid, direction);
          const rotated = rotateSubgrid(board, subgrid, direction);
          expect(getCell(rotated, landed)).toBe("red");
        }
      }
    }
  });

  it("leaves cells outside the subgrid alone", () => {
    expect(rotateCellIndex(0, 4, "cw")).toBe(0);
  });

  it("rejects an invalid subgrid", () => {
    expect(() => rotateCellIndex(0, 9, "cw")).toThrow(RangeError);
  });
});
