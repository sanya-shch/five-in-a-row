import { boardFromAscii } from "./ascii";
import { BOARD_SIZE } from "./constants";
import { applyAction, createRoom } from "./game";
import type { GameRules, GameState, Result } from "./game-types";
import { PLAYER_COLORS } from "./types";
import type { Board, PlayerColor } from "./types";

// Builds a board from just the rows you care about; the rest stays empty.
export function makeBoard(...rows: string[]): Board {
  const full = Array.from({ length: BOARD_SIZE }, (_, row) =>
    (rows[row] ?? "").padEnd(BOARD_SIZE, "."),
  );
  return boardFromAscii(full.join("\n"));
}

export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(`${result.error.code}: ${result.error.message}`);
  }
  return result.value;
}

export function errorCode<T>(result: Result<T>): string | null {
  return result.ok ? null : result.error.code;
}

const colorAt = (seat: number): PlayerColor => PLAYER_COLORS[seat] ?? "green";

// Seats p1..pN in the lobby; p1 is the host.
export function lobby(
  count: number,
  rules: Partial<GameRules> = {},
): GameState {
  let state = unwrap(
    createRoom({
      hostId: "p1",
      hostName: "Player 1",
      hostColor: colorAt(0),
      rules,
    }),
  );
  for (let seat = 1; seat < count; seat++) {
    state = unwrap(
      applyAction(state, `p${seat + 1}`, {
        type: "join",
        name: `Player ${seat + 1}`,
        color: colorAt(seat),
      }),
    );
  }
  return state;
}

export function playing(
  count: number,
  rules: Partial<GameRules> = {},
): GameState {
  return unwrap(applyAction(lobby(count, rules), "p1", { type: "start" }));
}

// Test-only shortcut for setting up a position without playing it out.
export function withBoard(state: GameState, board: Board): GameState {
  return { ...state, board };
}
