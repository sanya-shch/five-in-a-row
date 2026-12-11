import {
  BOARD_SIZE,
  CELL_COUNT,
  SUBGRID_COUNT,
  SUBGRID_SIZE,
} from "./constants";
import { isPlayerColor } from "./types";
import type { Board, Cell, PlayerColor, RotationDirection } from "./types";

export interface Coords {
  readonly row: number;
  readonly col: number;
}

// Index guards accept unknown so they can validate untrusted network input.
function isIntegerBelow(value: unknown, limit: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < limit
  );
}

export function isCellIndex(value: unknown): value is number {
  return isIntegerBelow(value, CELL_COUNT);
}

export function isSubgridIndex(value: unknown): value is number {
  return isIntegerBelow(value, SUBGRID_COUNT);
}

// Structural check for snapshots received from peers.
export function isBoard(value: unknown): value is Board {
  return (
    Array.isArray(value) &&
    value.length === CELL_COUNT &&
    value.every((cell) => cell === null || isPlayerColor(cell))
  );
}

function assertCellIndex(index: number): void {
  if (!isCellIndex(index)) {
    throw new RangeError(`Cell index out of range: ${String(index)}`);
  }
}

function assertSubgridIndex(index: number): void {
  if (!isSubgridIndex(index)) {
    throw new RangeError(`Subgrid index out of range: ${String(index)}`);
  }
}

// Freezing makes accidental mutation fail loudly instead of corrupting state.
function freezeBoard(cells: Cell[]): Board {
  return Object.freeze(cells);
}

export function createEmptyBoard(): Board {
  return freezeBoard(new Array<Cell>(CELL_COUNT).fill(null));
}

export function toIndex(row: number, col: number): number {
  if (!isIntegerBelow(row, BOARD_SIZE) || !isIntegerBelow(col, BOARD_SIZE)) {
    throw new RangeError(`Coordinates out of range: ${row}, ${col}`);
  }
  return row * BOARD_SIZE + col;
}

export function toCoords(index: number): Coords {
  assertCellIndex(index);
  return { row: Math.floor(index / BOARD_SIZE), col: index % BOARD_SIZE };
}

// Subgrids are numbered row-major: 0 top-left, 4 center, 8 bottom-right.
export function subgridOf(index: number): number {
  const { row, col } = toCoords(index);
  const subgridRow = Math.floor(row / SUBGRID_SIZE);
  return subgridRow * SUBGRID_SIZE + Math.floor(col / SUBGRID_SIZE);
}

export function getCell(board: Board, index: number): Cell {
  assertCellIndex(index);
  return board[index] ?? null;
}

export function isCellEmpty(board: Board, index: number): boolean {
  return getCell(board, index) === null;
}

export function placeToken(
  board: Board,
  index: number,
  color: PlayerColor,
): Board {
  if (!isCellEmpty(board, index)) {
    throw new Error(`Cell ${index} is already occupied`);
  }
  const next = [...board];
  next[index] = color;
  return freezeBoard(next);
}

// Returns a new board with one subgrid turned 90 degrees; others stay as is.
export function rotateSubgrid(
  board: Board,
  subgrid: number,
  direction: RotationDirection,
): Board {
  assertSubgridIndex(subgrid);

  const originRow = Math.floor(subgrid / SUBGRID_SIZE) * SUBGRID_SIZE;
  const originCol = (subgrid % SUBGRID_SIZE) * SUBGRID_SIZE;
  const last = SUBGRID_SIZE - 1;
  const next = [...board];

  for (let row = 0; row < SUBGRID_SIZE; row++) {
    for (let col = 0; col < SUBGRID_SIZE; col++) {
      // where the token landing on (row, col) came from, in local coordinates
      const fromRow = direction === "cw" ? last - col : col;
      const fromCol = direction === "cw" ? row : last - row;

      next[toIndex(originRow + row, originCol + col)] = getCell(
        board,
        toIndex(originRow + fromRow, originCol + fromCol),
      );
    }
  }

  return freezeBoard(next);
}

// Where the token at `index` lands when `subgrid` is turned; cells outside the
// subgrid stay where they are. Lets the UI follow a token through a rotation.
export function rotateCellIndex(
  index: number,
  subgrid: number,
  direction: RotationDirection,
): number {
  assertSubgridIndex(subgrid);
  if (subgridOf(index) !== subgrid) return index;

  const originRow = Math.floor(subgrid / SUBGRID_SIZE) * SUBGRID_SIZE;
  const originCol = (subgrid % SUBGRID_SIZE) * SUBGRID_SIZE;
  const last = SUBGRID_SIZE - 1;
  const { row, col } = toCoords(index);
  const localRow = row - originRow;
  const localCol = col - originCol;

  return direction === "cw"
    ? toIndex(originRow + localCol, originCol + last - localRow)
    : toIndex(originRow + last - localCol, originCol + localRow);
}

// True while at least one of the nine subgrids holds no token at all.
export function hasEmptySubgrid(board: Board): boolean {
  const filled = new Set<number>();
  board.forEach((cell, index) => {
    if (cell !== null) filled.add(subgridOf(index));
  });
  return filled.size < SUBGRID_COUNT;
}

export function countTokens(board: Board, color: PlayerColor): number {
  return board.filter((cell) => cell === color).length;
}

export function isBoardFull(board: Board): boolean {
  return board.every((cell) => cell !== null);
}
