import { describe, expect, it } from "vitest";

import { createEmptyBoard, placeToken } from "./board";
import { applyAction } from "./game";
import { isGameState } from "./state-guard";
import { lobby, makeBoard, playing, unwrap, withBoard } from "./test-helpers";

const clone = (value: unknown): Record<string, unknown> =>
  JSON.parse(JSON.stringify(value)) as Record<string, unknown>;

describe("isGameState", () => {
  it("accepts real states from every phase, even after a JSON round trip", () => {
    const won = unwrap(
      applyAction(withBoard(playing(2), makeBoard("gggg")), "p1", {
        type: "commitTurn",
        cell: 4,
      }),
    );
    const abandoned = unwrap(applyAction(playing(2), "p2", { type: "leave" }));
    const drawn = unwrap(
      applyAction(
        {
          ...withBoard(playing(3), makeBoard("ggggg", "rrrrr")),
          currentPlayerId: "p2",
        },
        "p2",
        {
          type: "commitTurn",
          cell: 80,
          rotation: { subgrid: 4, direction: "cw" },
        },
      ),
    );

    for (const state of [
      lobby(1),
      lobby(4),
      playing(3),
      won,
      abandoned,
      drawn,
    ]) {
      expect(isGameState(state)).toBe(true);
      expect(isGameState(clone(state))).toBe(true);
    }
  });

  it("rejects values that are not objects", () => {
    for (const value of [null, undefined, 1, "state", [], [playing(2)]]) {
      expect(isGameState(value)).toBe(false);
    }
  });

  it("rejects each kind of malformed field", () => {
    const base = clone(playing(3));
    const mutations: [string, (s: Record<string, unknown>) => void][] = [
      ["negative version", (s) => (s["version"] = -1)],
      ["fractional turn", (s) => (s["turn"] = 1.5)],
      ["unknown phase", (s) => (s["phase"] = "paused")],
      ["bad rules", (s) => (s["rules"] = { rotationPolicy: "sometimes" })],
      ["short board", (s) => (s["board"] = [null])],
      [
        "foreign color on board",
        (s) => {
          s["board"] = new Array<unknown>(81).fill("pink");
        },
      ],
      ["no players", (s) => (s["players"] = [])],
      [
        "five players",
        (s) =>
          (s["players"] = new Array(5)
            .fill(0)
            .map((_, i) => ({ id: `x${i}`, name: "A", color: "green" }))),
      ],
      ["players not an array", (s) => (s["players"] = "p1")],
      [
        "bad player color",
        (s) => (s["players"] = [{ id: "p1", name: "A", color: "pink" }]),
      ],
      [
        "overlong name",
        (s) =>
          (s["players"] = [{ id: "p1", name: "x".repeat(40), color: "green" }]),
      ],
      ["host not seated", (s) => (s["hostId"] = "ghost")],
      ["bad banned list", (s) => (s["bannedIds"] = [1])],
      ["unknown current player", (s) => (s["currentPlayerId"] = "ghost")],
      ["bad outcome", (s) => (s["outcome"] = { kind: "win" })],
    ];
    for (const [label, mutate] of mutations) {
      const state = structuredClone(base);
      mutate(state);
      expect([label, isGameState(state)]).toEqual([label, false]);
    }
  });

  it("rejects duplicate ids and duplicate colors", () => {
    const base = clone(playing(2));
    const players = base["players"] as { id: string; color: string }[];

    const sameId = structuredClone(base);
    const sameIdPlayers = sameId["players"] as { id: string }[];
    const sameIdFirst = sameIdPlayers[0];
    const sameIdSecond = sameIdPlayers[1];
    if (!sameIdFirst || !sameIdSecond || !players[0]) {
      throw new Error("Expected two players in the fixture");
    }
    sameIdSecond.id = players[0].id;
    expect(isGameState(sameId)).toBe(false);

    const sameColor = structuredClone(base);
    const sameColorPlayers = sameColor["players"] as { color: string }[];
    const sameColorFirst = sameColorPlayers[0];
    const sameColorSecond = sameColorPlayers[1];
    if (!sameColorFirst || !sameColorSecond) {
      throw new Error("Expected two players in the fixture");
    }
    sameColorSecond.color = players[0].color;
    expect(isGameState(sameColor)).toBe(false);
  });

  it("requires somebody on turn exactly while the game runs", () => {
    const running = clone(playing(2));
    running["currentPlayerId"] = null;
    expect(isGameState(running)).toBe(false);

    const waiting = clone(lobby(2));
    waiting["currentPlayerId"] = "p1";
    expect(isGameState(waiting)).toBe(false);
  });

  it("validates cell indices inside winning lines", () => {
    const won = clone(
      unwrap(
        applyAction(withBoard(playing(2), makeBoard("gggg")), "p1", {
          type: "commitTurn",
          cell: 4,
        }),
      ),
    );
    const outcome = won["outcome"] as { lines: { cells: number[] }[] };
    const firstLine = outcome.lines[0];
    if (!firstLine) throw new Error("Expected a winning line in the fixture");
    firstLine.cells = [0, 99];
    expect(isGameState(won)).toBe(false);
  });

  it("keeps a placed token valid", () => {
    const state = withBoard(
      playing(2),
      placeToken(createEmptyBoard(), 7, "blue"),
    );
    expect(isGameState(state)).toBe(true);
  });
});
