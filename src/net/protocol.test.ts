import { describe, expect, it } from "vitest";

import { lobby, playing } from "../core/test-helpers";
import {
  PROTOCOL_VERSION,
  encode,
  parseClientMessage,
  parseHostMessage,
} from "./protocol";
import type { ClientMessage, HostMessage } from "./protocol";

const state = playing(3);
const entry = { id: 1, at: 1000, text: "Game started" };

const clientMessages: ClientMessage[] = [
  { t: "hello", v: PROTOCOL_VERSION },
  {
    t: "join",
    v: PROTOCOL_VERSION,
    playerId: "abc123",
    secret: "0123456789abcdef",
    name: "Ann",
    color: "red",
  },
  { t: "action", action: { type: "commitTurn", cell: 4 } },
  {
    t: "action",
    action: {
      type: "commitTurn",
      cell: 4,
      rotation: { subgrid: 1, direction: "cw" },
    },
  },
  { t: "hb" },
];

const hostMessages: HostMessage[] = [
  { t: "announce", v: PROTOCOL_VERSION },
  {
    t: "welcome",
    v: PROTOCOL_VERSION,
    playerId: "p2",
    seq: 3,
    state,
    offline: ["p3"],
    log: [entry],
  },
  {
    t: "sync",
    seq: 4,
    state: lobby(2),
    offline: [],
    entries: [entry],
    replace: false,
  },
  { t: "error", code: "color-taken", message: "Color red is taken" },
  { t: "kicked", reason: "banned" },
  { t: "hb" },
];

describe("client messages", () => {
  it("round-trip through the wire format", () => {
    for (const message of clientMessages) {
      const parsed = parseClientMessage(encode(message));
      expect(parsed).toEqual({ ok: true, value: message });
    }
  });

  it("reject garbage", () => {
    const bad = [
      "",
      "not json",
      "null",
      "[]",
      "3",
      '{"t":"cheat"}',
      '{"t":"hello"}',
      '{"t":"hello","v":"1"}',
      '{"t":"join","v":1,"playerId":"a","secret":"short","name":"A","color":"red"}',
      '{"t":"join","v":1,"playerId":"abc","secret":"0123456789","name":"A","color":"pink"}',
      '{"t":"join","v":1,"playerId":"abc","secret":"0123456789","name":5,"color":"red"}',
      '{"t":"action"}',
      '{"t":"action","action":{"type":"commitTurn","cell":99}}',
    ];
    for (const raw of bad) {
      expect([raw, parseClientMessage(raw).ok]).toEqual([raw, false]);
    }
  });

  it("drops extra fields from actions", () => {
    const parsed = parseClientMessage(
      '{"t":"action","action":{"type":"start","god":true},"x":1}',
    );
    expect(parsed).toEqual({
      ok: true,
      value: { t: "action", action: { type: "start" } },
    });
  });

  it("refuse oversized input", () => {
    expect(
      parseClientMessage(`{"t":"hb","pad":"${"x".repeat(300_000)}"}`).ok,
    ).toBe(false);
  });
});

describe("host messages", () => {
  it("round-trip through the wire format", () => {
    for (const message of hostMessages) {
      const parsed = parseHostMessage(encode(message));
      expect(parsed).toEqual({ ok: true, value: message });
    }
  });

  it("reject a snapshot that is not a valid game state", () => {
    const broken = { ...hostMessages[2], state: { ...lobby(2), board: [] } };
    expect(parseHostMessage(JSON.stringify(broken)).ok).toBe(false);
  });

  it("reject malformed fields", () => {
    const bad = [
      '{"t":"announce"}',
      '{"t":"error","code":1,"message":"x"}',
      '{"t":"kicked","reason":"because"}',
      '{"t":"sync","seq":-1}',
      '{"t":"welcome","v":1}',
      '{"t":"nope"}',
    ];
    for (const raw of bad) {
      expect([raw, parseHostMessage(raw).ok]).toEqual([raw, false]);
    }
  });

  it("accept fractional timestamps in the log but not negative ones", () => {
    const entries = (at: number) => ({
      ...hostMessages[2],
      entries: [{ id: 1, at, text: "x" }],
    });
    expect(parseHostMessage(JSON.stringify(entries(1234.5))).ok).toBe(true);
    expect(parseHostMessage(JSON.stringify(entries(-1))).ok).toBe(false);
  });

  it("reject log entries with bad shapes", () => {
    const message = {
      ...hostMessages[2],
      entries: [{ id: 1, at: 1, text: 5 }],
    };
    expect(parseHostMessage(JSON.stringify(message)).ok).toBe(false);
  });

  it("clip very long error strings instead of passing them on", () => {
    const parsed = parseHostMessage(
      JSON.stringify({
        t: "error",
        code: "x".repeat(100),
        message: "y".repeat(1000),
      }),
    );
    expect(
      parsed.ok && parsed.value.t === "error" && parsed.value.message.length,
    ).toBe(200);
  });
});
