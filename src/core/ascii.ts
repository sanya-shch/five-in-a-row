import { BOARD_SIZE, CELL_COUNT } from "./constants";
import { PLAYER_COLORS } from "./types";
import type { Board, Cell, PlayerColor } from "./types";

// Compact text form of a board, handy for tests, logs and debugging.
const EMPTY_SYMBOL = ".";

const SYMBOL_BY_COLOR: Record<PlayerColor, string> = {
  green: "g",
  blue: "b",
  red: "r",
  yellow: "y",
};

const CELL_BY_SYMBOL = new Map<string, Cell>([
  [EMPTY_SYMBOL, null],
  ...PLAYER_COLORS.map((color): [string, Cell] => [
    SYMBOL_BY_COLOR[color],
    color,
  ]),
]);

// Whitespace is ignored, so rows can be laid out freely.
export function boardFromAscii(text: string): Board {
  const symbols = Array.from(text.replace(/\s+/g, ""));
  if (symbols.length !== CELL_COUNT) {
    throw new RangeError(`Expected ${CELL_COUNT} cells, got ${symbols.length}`);
  }

  return Object.freeze(
    symbols.map((symbol): Cell => {
      const cell = CELL_BY_SYMBOL.get(symbol);
      if (cell === undefined) {
        throw new RangeError(`Unknown board symbol: ${symbol}`);
      }
      return cell;
    }),
  );
}

export function boardToAscii(board: Board): string {
  const rows: string[] = [];
  for (let row = 0; row < BOARD_SIZE; row++) {
    const cells = board.slice(row * BOARD_SIZE, (row + 1) * BOARD_SIZE);
    rows.push(
      cells
        .map((cell) => (cell === null ? EMPTY_SYMBOL : SYMBOL_BY_COLOR[cell]))
        .join(""),
    );
  }
  return rows.join("\n");
}
