import { BOARD_SIZE, WIN_LENGTH } from "./constants";
import { getCell, toIndex } from "./board";
import type { Board, Cell, PlayerColor } from "./types";

export interface WinningLine {
  readonly color: PlayerColor;
  // cell indices from the start of the run to its end
  readonly cells: readonly number[];
}

type Step = readonly [rowStep: number, colStep: number];

// Four orientations are enough: scanning only from the first cell of a run
// covers the opposite directions too.
const DIRECTIONS: readonly Step[] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

// Off-board lookups return null, so runs can never wrap around a row edge.
function colorAt(board: Board, row: number, col: number): Cell {
  const onBoard = (n: number) => n >= 0 && n < BOARD_SIZE;
  if (!onBoard(row) || !onBoard(col)) return null;
  return getCell(board, toIndex(row, col));
}

function collectRun(
  board: Board,
  color: PlayerColor,
  row: number,
  col: number,
  [rowStep, colStep]: Step,
): number[] {
  const cells: number[] = [];
  while (colorAt(board, row, col) === color) {
    cells.push(toIndex(row, col));
    row += rowStep;
    col += colStep;
  }
  return cells;
}

// Reports every maximal run of WIN_LENGTH or more tokens, for all colors.
// Callers decide what to do when several colors win at once.
export function findWinningLines(board: Board): WinningLine[] {
  const lines: WinningLine[] = [];

  for (let row = 0; row < BOARD_SIZE; row++) {
    for (let col = 0; col < BOARD_SIZE; col++) {
      const color = colorAt(board, row, col);
      if (color === null) continue;

      for (const step of DIRECTIONS) {
        // only the first cell of a run starts a line, so none is reported twice
        if (colorAt(board, row - step[0], col - step[1]) === color) continue;

        const cells = collectRun(board, color, row, col, step);
        if (cells.length >= WIN_LENGTH) lines.push({ color, cells });
      }
    }
  }

  return lines;
}

export function winningColors(lines: readonly WinningLine[]): PlayerColor[] {
  return [...new Set(lines.map((line) => line.color))];
}
