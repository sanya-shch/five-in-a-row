import { describe, expect, it } from "vitest";

import {
  ROOM_CODE_LENGTH,
  generateRoomCode,
  randomToken,
  roomIdFor,
  secureRandomInt,
} from "./room-code";

describe("generateRoomCode", () => {
  it("builds a short code from unambiguous characters", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      expect(/^[A-HJKMNP-Z2-9]+$/.test(code)).toBe(true);
    }
  });

  it("is driven by the injected random source", () => {
    expect(generateRoomCode(() => 0)).toBe("AAAA");
    expect(generateRoomCode(() => 30)).toBe("9999");
    let next = 0;
    expect(generateRoomCode(() => next++)).toBe("ABCD");
  });

  it("produces different codes", () => {
    const codes = new Set(Array.from({ length: 50 }, () => generateRoomCode()));
    expect(codes.size > 45).toBe(true);
  });
});

describe("secureRandomInt", () => {
  it("stays inside the range and uses every value", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) {
      const value = secureRandomInt(5);
      expect(Number.isInteger(value) && value >= 0 && value < 5).toBe(true);
      seen.add(value);
    }
    expect(seen.size).toBe(5);
  });
});

describe("roomIdFor", () => {
  it("namespaces the code with the game and protocol generation", () => {
    expect(roomIdFor("X9F3")).toBe("five-in-a-row/v1/X9F3");
  });
});

describe("randomToken", () => {
  it("returns lowercase hex of the requested size", () => {
    expect(/^[0-9a-f]{32}$/.test(randomToken())).toBe(true);
    expect(randomToken(4)).toHaveLength(8);
  });

  it("does not repeat", () => {
    const tokens = new Set(Array.from({ length: 100 }, () => randomToken()));
    expect(tokens.size).toBe(100);
  });
});
