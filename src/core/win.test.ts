import { describe, expect, it } from "vitest";

import {
  createEmptyBoard,
  placeToken,
  rotateSubgrid,
  toIndex,
} from "./board";
import { BOARD_SIZE, WIN_LENGTH } from "./constants";
import { makeBoard } from "./test-helpers";
import { findWinningLines, winningColors } from "./win";

describe("findWinningLines", () => {
  it("finds nothing on an empty board", () => {
    expect(findWinningLines(createEmptyBoard())).toEqual([]);
  });

  it("finds a horizontal line across subgrid borders", () => {
    // regression: the legacy checkHorizontally reported transposed cells
    const lines = findWinningLines(makeBoard("", "", "..ggggg"));
    expect(lines).toEqual([{ color: "green", cells: [20, 21, 22, 23, 24] }]);
  });

  it("finds a vertical line", () => {
    const lines = findWinningLines(
      makeBoard("", "....r", "....r", "....r", "....r", "....r"),
    );
    expect(lines).toEqual([{ color: "red", cells: [13, 22, 31, 40, 49] }]);
  });

  it("finds a down-right diagonal", () => {
    const lines = findWinningLines(
      makeBoard("b", ".b", "..b", "...b", "....b"),
    );
    expect(lines).toEqual([{ color: "blue", cells: [0, 10, 20, 30, 40] }]);
  });

  it("finds a down-left diagonal", () => {
    const lines = findWinningLines(
      makeBoard("........y", ".......y", "......y", ".....y", "....y"),
    );
    expect(lines).toEqual([{ color: "yellow", cells: [8, 16, 24, 32, 40] }]);
  });

  it("finds a line in the bottom-right corner", () => {
    const rows = ["", "", "", "", "....g", ".....g", "......g", ".......g"];
    const lines = findWinningLines(makeBoard(...rows, "........g"));
    expect(lines).toEqual([{ color: "green", cells: [40, 50, 60, 70, 80] }]);
  });

  it("ignores four in a row", () => {
    expect(findWinningLines(makeBoard("gggg"))).toEqual([]);
  });

  it("reports a longer run as one maximal line", () => {
    const lines = findWinningLines(makeBoard("", "", "", "", ".gggggg"));
    expect(lines).toEqual([
      { color: "green", cells: [37, 38, 39, 40, 41, 42] },
    ]);
  });

  it("is broken by a gap or another color", () => {
    expect(findWinningLines(makeBoard("ggg.gg"))).toEqual([]);
    expect(findWinningLines(makeBoard("gggbgg"))).toEqual([]);
  });

  it("does not wrap around the end of a row", () => {
    const board = makeBoard("......ggg", "gg");
    expect(findWinningLines(board)).toEqual([]);
  });

  it("reports every color that has a line", () => {
    const lines = findWinningLines(makeBoard("ggggg", "rrrrr"));
    expect(winningColors(lines)).toEqual(["green", "red"]);
  });

  it("reports crossing lines of one color separately", () => {
    const lines = findWinningLines(
      makeBoard("", "", "....g", "....g", "..ggggg", "....g", "....g"),
    );
    expect(lines).toHaveLength(2);
    expect(winningColors(lines)).toEqual(["green"]);
  });

  describe("exhaustive placement", () => {
    const directions: [number, number][] = [
      [0, 1],
      [1, 0],
      [1, 1],
      [1, -1],
    ];

    // every placement of a straight run of the given length on the board
    const runs = (length: number): number[][] => {
      const result: number[][] = [];
      for (let row = 0; row < BOARD_SIZE; row++) {
        for (let col = 0; col < BOARD_SIZE; col++) {
          for (const [dRow, dCol] of directions) {
            const endRow = row + dRow * (length - 1);
            const endCol = col + dCol * (length - 1);
            if (endRow >= BOARD_SIZE || endCol < 0 || endCol >= BOARD_SIZE) {
              continue;
            }
            result.push(
              Array.from({ length }, (_, step) =>
                toIndex(row + dRow * step, col + dCol * step),
              ),
            );
          }
        }
      }
      return result;
    };

    const boardWith = (cells: number[]) =>
      cells.reduce(
        (board, cell) => placeToken(board, cell, "blue"),
        createEmptyBoard(),
      );

    it("detects each of the 140 possible five-token lines", () => {
      const all = runs(WIN_LENGTH);
      expect(all).toHaveLength(140);

      for (const cells of all) {
        expect(findWinningLines(boardWith(cells))).toEqual([
          { color: "blue", cells },
        ]);
      }
    });

    it("never reports a four-token line", () => {
      for (const cells of runs(WIN_LENGTH - 1)) {
        expect(findWinningLines(boardWith(cells))).toEqual([]);
      }
    });
  });

  it("sees a win created by rotating a subgrid", () => {
    // turning the center clockwise moves its left column to its top row
    const board = makeBoard("", "", "", ".ggg", "...g", "...g");
    expect(findWinningLines(board)).toEqual([]);

    const turned = rotateSubgrid(board, 4, "cw");
    expect(findWinningLines(turned)).toEqual([
      { color: "green", cells: [28, 29, 30, 31, 32] },
    ]);
    expect(findWinningLines(rotateSubgrid(board, 4, "ccw"))).toEqual([]);
  });
});
