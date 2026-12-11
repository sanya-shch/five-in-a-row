import { describe, expect, it } from "vitest";

import { countTokens, isCellEmpty } from "./board";
import { CELL_COUNT, SUBGRID_COUNT } from "./constants";
import { applyAction, getCurrentPlayer } from "./game";
import { lobby, unwrap } from "./test-helpers";
import { PLAYER_COLORS } from "./types";

// small deterministic PRNG so failures are reproducible from the seed
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("random playthroughs", () => {
  for (let seed = 1; seed <= 150; seed++) {
    it(`keeps its invariants (seed ${seed})`, () => {
      const random = mulberry32(seed);
      const pick = (max: number) => Math.floor(random() * max);

      const playerCount = 2 + pick(3);
      let state = unwrap(
        applyAction(lobby(playerCount), "p1", { type: "start" }),
      );
      let placed = 0;

      while (state.phase === "playing") {
        const mover = getCurrentPlayer(state);
        if (!mover) throw new Error("running game without a current player");

        const empty = Array.from({ length: CELL_COUNT }, (_, i) => i).filter(
          (i) => isCellEmpty(state.board, i),
        );
        const previous = state;
        state = unwrap(
          applyAction(state, mover.id, {
            type: "commitTurn",
            cell: empty[pick(empty.length)] ?? 0,
            rotation: {
              subgrid: pick(SUBGRID_COUNT),
              direction: random() < 0.5 ? "cw" : "ccw",
            },
          }),
        );
        placed++;

        expect(state.version).toBe(previous.version + 1);
        const total = PLAYER_COLORS.reduce(
          (sum, c) => sum + countTokens(state.board, c),
          0,
        );
        expect(total).toBe(placed);
      }

      // a game always ends with an outcome, and a full board is the latest end
      expect(state.phase).toBe("finished");
      expect(state.outcome === null).toBe(false);
      expect(placed <= CELL_COUNT).toBe(true);
    });
  }
});
