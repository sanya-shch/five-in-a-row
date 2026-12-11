import { describe, expect, it } from "vitest";

import { applyAction } from "../core/game";
import {
  lobby,
  makeBoard,
  playing,
  unwrap,
  withBoard,
} from "../core/test-helpers";
import { colorLabel, describeTransition, subgridLabel } from "./match-log";

describe("labels", () => {
  it("names subgrids from 1 with their position", () => {
    expect(subgridLabel(0)).toBe("Subgrid 1 (Top Left)");
    expect(subgridLabel(4)).toBe("Subgrid 5 (Center)");
    expect(subgridLabel(8)).toBe("Subgrid 9 (Bottom Right)");
  });

  it("capitalizes colors", () => {
    expect(colorLabel("green")).toBe("Green");
  });
});

describe("describeTransition", () => {
  it("announces the start of a game", () => {
    const before = lobby(2);
    const action = { type: "start" } as const;
    const after = unwrap(applyAction(before, "p1", action));
    expect(describeTransition(before, after, "p1", action)).toEqual([
      "Game started",
    ]);
  });

  it("describes a placement and the shift", () => {
    const before = playing(2);
    const action = {
      type: "commitTurn",
      cell: 30,
      rotation: { subgrid: 4, direction: "ccw" },
    } as const;
    const after = unwrap(applyAction(before, "p1", action));
    expect(describeTransition(before, after, "p1", action)).toEqual([
      "Player 1 placed Green at Subgrid 5 (Center)",
      "Player 1 shifted Subgrid 5 (Center) 90° counter-clockwise",
    ]);
  });

  it("leaves out a shift that changed nothing", () => {
    const before = playing(2);
    const action = {
      type: "commitTurn",
      cell: 40,
      rotation: { subgrid: 0, direction: "cw" },
    } as const;
    const after = unwrap(applyAction(before, "p1", action));
    expect(describeTransition(before, after, "p1", action)).toEqual([
      "Player 1 placed Green at Subgrid 5 (Center)",
    ]);
  });

  it("leaves out a skipped shift", () => {
    const before = playing(2);
    const action = { type: "commitTurn", cell: 0 } as const;
    const after = unwrap(applyAction(before, "p1", action));
    expect(describeTransition(before, after, "p1", action)).toEqual([
      "Player 1 placed Green at Subgrid 1 (Top Left)",
    ]);
  });

  it("does not report a shift that was not applied because the game ended", () => {
    const before = withBoard(playing(2), makeBoard("gggg"));
    const action = {
      type: "commitTurn",
      cell: 4,
      rotation: { subgrid: 8, direction: "cw" },
    } as const;
    const after = unwrap(applyAction(before, "p1", action));
    expect(describeTransition(before, after, "p1", action)).toEqual([
      "Player 1 placed Green at Subgrid 2 (Top Center)",
      "Player 1 wins!",
    ]);
  });

  it("reports leavers only during a game", () => {
    const leave = { type: "leave" } as const;
    const inLobby = lobby(3);
    expect(
      describeTransition(
        inLobby,
        unwrap(applyAction(inLobby, "p2", leave)),
        "p2",
        leave,
      ),
    ).toEqual([]);

    const running = playing(3);
    expect(
      describeTransition(
        running,
        unwrap(applyAction(running, "p2", leave)),
        "p2",
        leave,
      ),
    ).toEqual(["Player 2 left the game"]);
  });

  it("reports a removed or banned player", () => {
    const state = playing(3);
    const kick = { type: "kick", targetId: "p3" } as const;
    const ban = { type: "ban", targetId: "p3" } as const;
    expect(
      describeTransition(
        state,
        unwrap(applyAction(state, "p1", kick)),
        "p1",
        kick,
      ),
    ).toEqual(["Player 3 was removed"]);
    expect(
      describeTransition(
        state,
        unwrap(applyAction(state, "p1", ban)),
        "p1",
        ban,
      ),
    ).toEqual(["Player 3 was banned"]);
  });
});
