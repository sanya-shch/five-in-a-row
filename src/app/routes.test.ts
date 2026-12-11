import { describe, expect, it } from "vitest";

import {
  formatRoute,
  normalizeRoomCode,
  parseRoute,
  resolveRoute,
  routeForPhase,
} from "./routes";
import type { Route } from "./routes";

describe("normalizeRoomCode", () => {
  it("uppercases and strips a leading hash and spaces", () => {
    expect(normalizeRoomCode(" #x9f3 ")).toBe("X9F3");
  });

  it("rejects bad lengths and characters", () => {
    for (const raw of ["", "abc", "abcdefghi", "ab-12", "ab 12", "ünïc"]) {
      expect(normalizeRoomCode(raw)).toBeNull();
    }
  });
});

describe("routes", () => {
  const routes: Route[] = [
    { name: "landing" },
    { name: "join", code: null },
    { name: "join", code: "X9F3" },
    { name: "lobby" },
    { name: "game" },
  ];

  it("round-trips through the hash", () => {
    for (const route of routes) {
      expect(parseRoute(formatRoute(route))).toEqual(route);
    }
  });

  it("falls back to the landing screen for anything unknown", () => {
    for (const hash of [
      "",
      "#",
      "#/",
      "#/nope",
      "#/join/x",
      "#/lobby/x",
      "#/a/b/c",
    ]) {
      expect(parseRoute(hash)).toEqual({ name: "landing" });
    }
  });

  it("accepts a lowercase code in the address", () => {
    expect(parseRoute("#/join/x9f3")).toEqual({ name: "join", code: "X9F3" });
  });
});

describe("resolveRoute", () => {
  it("keeps entry screens without a session", () => {
    expect(resolveRoute({ name: "join", code: null }, null)).toEqual({
      name: "join",
      code: null,
    });
    expect(resolveRoute({ name: "landing" }, null)).toEqual({
      name: "landing",
    });
  });

  it("sends session-only screens home without a session", () => {
    expect(resolveRoute({ name: "lobby" }, null)).toEqual({ name: "landing" });
    expect(resolveRoute({ name: "game" }, null)).toEqual({ name: "landing" });
  });

  it("lets the game phase pick the screen once a session exists", () => {
    expect(resolveRoute({ name: "landing" }, "lobby")).toEqual({
      name: "lobby",
    });
    expect(resolveRoute({ name: "lobby" }, "playing")).toEqual({
      name: "game",
    });
    expect(resolveRoute({ name: "join", code: null }, "finished")).toEqual({
      name: "game",
    });
  });

  it("maps phases to screens", () => {
    expect(routeForPhase("lobby")).toEqual({ name: "lobby" });
    expect(routeForPhase("playing")).toEqual({ name: "game" });
    expect(routeForPhase("finished")).toEqual({ name: "game" });
  });
});
