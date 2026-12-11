import { describe, expect, it } from "vitest";

import { parseAction } from "./actions";
import { errorCode, unwrap } from "./test-helpers";

describe("parseAction", () => {
  it("accepts every well-formed action", () => {
    const valid: unknown[] = [
      { type: "join", name: "Ann", color: "red" },
      { type: "leave" },
      { type: "kick", targetId: "p2" },
      { type: "ban", targetId: "p2" },
      { type: "reorder", playerIds: ["p2", "p1"] },
      { type: "start" },
      { type: "commitTurn", cell: 12 },
      {
        type: "commitTurn",
        cell: 0,
        rotation: { subgrid: 8, direction: "ccw" },
      },
      { type: "rematch" },
    ];
    for (const action of valid) {
      expect(unwrap(parseAction(action))).toEqual(action);
    }
  });

  it("drops unknown fields instead of passing them through", () => {
    const parsed = unwrap(parseAction({ type: "start", isHost: true, x: 1 }));
    expect(parsed).toEqual({ type: "start" });
  });

  it("rejects values that are not objects", () => {
    for (const value of [
      null,
      undefined,
      3,
      "start",
      [],
      [{ type: "start" }],
    ]) {
      expect(errorCode(parseAction(value))).toBe("invalid-action");
    }
  });

  it("rejects unknown types", () => {
    expect(errorCode(parseAction({ type: "cheat" }))).toBe("invalid-action");
    expect(errorCode(parseAction({}))).toBe("invalid-action");
  });

  it("rejects malformed fields", () => {
    const bad: unknown[] = [
      { type: "join", name: 5, color: "red" },
      { type: "join", name: "Ann", color: "purple" },
      { type: "kick" },
      { type: "ban", targetId: "" },
      { type: "reorder", playerIds: "p1" },
      { type: "reorder", playerIds: [1, 2] },
      { type: "commitTurn", cell: 81 },
      { type: "commitTurn", cell: "3" },
      {
        type: "commitTurn",
        cell: 3,
        rotation: { subgrid: 9, direction: "cw" },
      },
      {
        type: "commitTurn",
        cell: 3,
        rotation: { subgrid: 1, direction: "left" },
      },
      { type: "commitTurn", cell: 3, rotation: null },
    ];
    for (const action of bad) {
      expect(errorCode(parseAction(action))).toBe("invalid-action");
    }
  });
});
