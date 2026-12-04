import { describe, expect, it } from "vitest";

import { boardFromAscii, boardToAscii } from "./ascii";
import { createEmptyBoard } from "./board";
import { CELL_COUNT } from "./constants";
import { makeBoard } from "./test-helpers";

describe("ascii board format", () => {
  it("parses an empty board", () => {
    expect(boardFromAscii(".".repeat(CELL_COUNT))).toEqual(createEmptyBoard());
  });

  it("ignores whitespace and maps every color", () => {
    const board = boardFromAscii(`g b r y ${".".repeat(CELL_COUNT - 4)}`);
    expect(board.slice(0, 4)).toEqual(["green", "blue", "red", "yellow"]);
  });

  it("round-trips through text", () => {
    const board = makeBoard("gbry", "", "....y....", "........g");
    expect(boardFromAscii(boardToAscii(board))).toEqual(board);
  });

  it("rejects a wrong cell count", () => {
    expect(() => boardFromAscii("...")).toThrow(RangeError);
  });

  it("rejects unknown symbols", () => {
    expect(() => boardFromAscii("x".repeat(CELL_COUNT))).toThrow(RangeError);
  });
});
