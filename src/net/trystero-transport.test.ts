import { describe, expect, it } from "vitest";

import { createFakeTrystero } from "./fake-trystero";
import { createMemoryNetwork } from "./memory-transport";
import { createTrysteroTransportFactory } from "./trystero-transport";
import type { Transport } from "./transport";

const ROOM = "five-in-a-row/v1/ABCD";

// lets every pending promise callback run
const drain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// one "tab" per call, each with its own fake library instance
function tab(net: ReturnType<typeof createMemoryNetwork>, peerId: string) {
  const fake = createFakeTrystero(net, [peerId]);
  const make = createTrysteroTransportFactory({
    joinRoom: fake.joinRoom,
    appId: "test-app",
  });
  return { fake, make, transport: make(ROOM) };
}

function listen(transport: Transport) {
  const log: string[] = [];
  transport.onMessage((from, data) => log.push(`msg ${from}:${data}`));
  transport.onPeerJoin((peer) => log.push(`join ${peer}`));
  transport.onPeerLeave((peer) => log.push(`leave ${peer}`));
  return log;
}

describe("Trystero transport adapter", () => {
  it("reports peers joining and leaving", () => {
    const net = createMemoryNetwork();
    const a = tab(net, "a");
    const aLog = listen(a.transport);
    const b = tab(net, "b");
    net.flush();

    expect(aLog).toEqual(["join b"]);
    expect(a.transport.peers()).toEqual(["b"]);
    expect(b.transport.peers()).toEqual(["a"]);

    b.transport.close();
    net.flush();
    expect(aLog).toEqual(["join b", "leave b"]);
    expect(a.transport.peers()).toEqual([]);
  });

  it("sends direct and broadcast messages", () => {
    const net = createMemoryNetwork();
    const a = tab(net, "a");
    const b = tab(net, "b");
    const c = tab(net, "c");
    net.flush();
    const bLog = listen(b.transport);
    const cLog = listen(c.transport);

    a.transport.send("b", "to b");
    a.transport.broadcast("to all");
    net.flush();
    expect(bLog).toEqual(["msg a:to b", "msg a:to all"]);
    expect(cLog).toEqual(["msg a:to all"]);
  });

  it("treats a send to an unknown peer as a dropped message", async () => {
    const net = createMemoryNetwork();
    const a = tab(net, "a");
    net.flush();
    expect(() => {
      a.transport.send("ghost", "hello");
    }).not.toThrow();
    // the fake rejects such a send; the adapter must not leak the rejection
    await Promise.resolve();
    net.flush();
  });

  it("ignores messages that are not strings", () => {
    const net = createMemoryNetwork();
    const a = tab(net, "a");
    net.flush();
    const aLog = listen(a.transport);

    const raw = net.connect(ROOM, "raw");
    raw.send("a", JSON.stringify({ a: "msg", d: { not: "a string" } }));
    net.flush();
    expect(aLog.filter((line) => line.startsWith("msg"))).toEqual([]);
  });

  it("reports each peer join once", () => {
    const net = createMemoryNetwork();
    const a = tab(net, "a");
    const aLog = listen(a.transport);
    tab(net, "b");
    net.flush();
    net.disconnect("b");
    net.reconnect("b");
    net.flush();
    expect(aLog).toEqual(["join b", "leave b", "join b"]);
  });

  it("stops everything after close", () => {
    const net = createMemoryNetwork();
    const a = tab(net, "a");
    const b = tab(net, "b");
    net.flush();
    const aLog = listen(a.transport);

    a.transport.close();
    b.transport.send("a", "late");
    net.flush();
    expect(aLog).toEqual([]);
    expect(() => {
      a.transport.broadcast("nope");
    }).not.toThrow();
    expect(() => {
      a.transport.close();
    }).not.toThrow();
  });

  it("passes TURN servers and the app id to the library, with throwaway identity", () => {
    const seen: unknown[] = [];
    const net = createMemoryNetwork();
    const fake = createFakeTrystero(net, ["a"]);
    const make = createTrysteroTransportFactory({
      appId: "my-app",
      turnServers: [{ urls: "turn:t.example", username: "u", credential: "c" }],
      joinRoom: (config, roomId) => {
        seen.push(config, roomId);
        return fake.joinRoom(config, roomId);
      },
    });
    make(ROOM);
    expect(seen).toEqual([
      {
        appId: "my-app",
        identity: "none",
        turnConfig: [
          { urls: "turn:t.example", username: "u", credential: "c" },
        ],
      },
      ROOM,
    ]);
  });

  it("omits turnConfig when there are no TURN servers", () => {
    const seen: Record<string, unknown>[] = [];
    const net = createMemoryNetwork();
    const fake = createFakeTrystero(net, ["a"]);
    createTrysteroTransportFactory({
      appId: "my-app",
      joinRoom: (config, roomId) => {
        seen.push({ ...config });
        return fake.joinRoom(config, roomId);
      },
    })(ROOM);
    expect("turnConfig" in (seen[0] ?? {})).toBe(false);
  });

  it("reports a failed join instead of throwing", () => {
    const problems: string[] = [];
    const make = createTrysteroTransportFactory({
      appId: "x",
      joinRoom: () => {
        throw new Error("boom");
      },
      onDiagnostic: (message) => problems.push(message),
    });
    const transport = make(ROOM);
    expect(problems).toHaveLength(1);
    expect(transport.peers()).toEqual([]);
    expect(() => {
      transport.broadcast("x");
    }).not.toThrow();
  });

  it("waits for a slow leave before joining the same room again", async () => {
    const net = createMemoryNetwork();
    let finishLeaving: () => void = () => undefined;
    const slowLeave = new Promise<void>((resolve) => {
      finishLeaving = resolve;
    });
    const fake = createFakeTrystero(net, ["first", "second"], { slowLeave });
    const make = createTrysteroTransportFactory({
      joinRoom: fake.joinRoom,
      appId: "test-app",
    });

    const first = make(ROOM);
    first.close();
    // the library would throw here: the first join is still being left
    const second = make(ROOM);
    expect(fake.active.size).toBe(1);

    finishLeaving();
    await drain();
    expect(fake.active.size).toBe(1);
    expect(second.peers()).toEqual([]);

    const other = tab(net, "other");
    net.flush();
    expect(other.transport.peers()).toEqual(["second"]);
  });

  it("does not join at all when closed before the leave finished", async () => {
    const net = createMemoryNetwork();
    let finishLeaving: () => void = () => undefined;
    const slowLeave = new Promise<void>((resolve) => {
      finishLeaving = resolve;
    });
    const fake = createFakeTrystero(net, ["first", "second"], { slowLeave });
    const make = createTrysteroTransportFactory({
      joinRoom: fake.joinRoom,
      appId: "t",
    });

    make(ROOM).close();
    make(ROOM).close();
    finishLeaving();
    await drain();
    expect(fake.active.size).toBe(0);
  });
});
