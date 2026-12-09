import { describe, expect, it } from "vitest";

import { describeCloseReason, describeNetError } from "./messages";

describe("describeNetError", () => {
  it("has friendly text for the errors a player can run into", () => {
    for (const code of [
      "room-not-found",
      "version-mismatch",
      "color-taken",
      "room-full",
      "wrong-phase",
      "banned",
      "invalid-name",
      "bad-secret",
      "no-free-code",
    ] as const) {
      const text = describeNetError({ code, message: "raw" });
      expect(text === "raw").toBe(false);
      expect(text.length > 10).toBe(true);
    }
  });

  it("falls back to the technical message for unknown codes", () => {
    expect(
      describeNetError({ code: "cell-occupied", message: "Cell is occupied" }),
    ).toBe("Cell is occupied");
  });
});

describe("describeCloseReason", () => {
  it("stays silent when the player left on purpose", () => {
    expect(describeCloseReason("left")).toBeNull();
  });

  it("explains every other way a session can end", () => {
    for (const reason of [
      "kicked",
      "banned",
      "room-closed",
      "host-lost",
    ] as const) {
      expect(typeof describeCloseReason(reason)).toBe("string");
    }
  });
});
