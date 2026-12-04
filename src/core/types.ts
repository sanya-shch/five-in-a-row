// Domain vocabulary shared by every layer; keep it free of I/O concerns.

export const PLAYER_COLORS = ["green", "blue", "red", "yellow"] as const;
export type PlayerColor = (typeof PLAYER_COLORS)[number];

export const ROTATION_DIRECTIONS = ["cw", "ccw"] as const;
export type RotationDirection = (typeof ROTATION_DIRECTIONS)[number];

// A cell holds at most one token; null means the slot is empty.
export type Cell = PlayerColor | null;

// Immutable row-major snapshot of the 9x9 grid: index = row * 9 + col.
export type Board = readonly Cell[];

export function isPlayerColor(value: unknown): value is PlayerColor {
  return PLAYER_COLORS.some((color) => color === value);
}

export function isRotationDirection(
  value: unknown,
): value is RotationDirection {
  return ROTATION_DIRECTIONS.some((direction) => direction === value);
}
