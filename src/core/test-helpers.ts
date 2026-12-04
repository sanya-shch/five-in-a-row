import { boardFromAscii } from "./ascii";
import { BOARD_SIZE } from "./constants";
import type { Board } from "./types";

// Builds a board from just the rows you care about; the rest stays empty.
export function makeBoard(...rows: string[]): Board {
  const full = Array.from({ length: BOARD_SIZE }, (_, row) =>
    (rows[row] ?? "").padEnd(BOARD_SIZE, "."),
  );
  return boardFromAscii(full.join("\n"));
}
