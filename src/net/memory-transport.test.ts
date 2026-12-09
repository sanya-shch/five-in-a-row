import { describe, expect, it } from "vitest";

import { createMemoryNetwork } from "./memory-transport";
import type { Transport } from "./transport";

function listen(transport: Transport) {
  const log: string[] = [];
  transport.onMessage((from, data) => log.push(`msg ${from}:${data}`));
  transport.onPeerJoin((peer) => log.push(`join ${peer}`));
  transport.onPeerLeave((peer) => log.push(`leave ${peer}`));
  return log;
}

describe("memory network", () => {
  it("announces peers to each other when they connect", () => {
    const net = createMemoryNetwork();
    const a = net.connect("room", "a");
    const aLog = listen(a);
    const b = net.connect("room", "b");
    const bLog = listen(b);
    net.flush();

    expect(aLog).toEqual(["join b"]);
    expect(bLog).toEqual(["join a"]);
    expect(a.peers()).toEqual(["b"]);
  });

  it("delivers messages only when flushed", () => {
    const net = createMemoryNetwork();
    const a = net.connect("room", "a");
    const b = net.connect("room", "b");
    const bLog = listen(b);
    net.flush();
    bLog.length = 0;

    a.send("b", "hi");
    expect(bLog).toEqual([]);
    expect(net.pending).toBe(1);
    net.flush();
    expect(bLog).toEqual(["msg a:hi"]);
  });

  it("broadcasts to everyone else in the room, and nobody outside it", () => {
    const net = createMemoryNetwork();
    const a = net.connect("room", "a");
    const aLog = listen(a);
    const b = net.connect("room", "b");
    const bLog = listen(b);
    const c = net.connect("other-room", "c");
    const cLog = listen(c);
    net.flush();
    aLog.length = bLog.length = cLog.length = 0;

    a.broadcast("all");
    net.flush();
    expect(bLog).toEqual(["msg a:all"]);
    expect(aLog).toEqual([]);
    expect(cLog).toEqual([]);
  });

  it("ignores a send addressed to a peer in another room", () => {
    const net = createMemoryNetwork();
    const a = net.connect("room", "a");
    net.connect("other-room", "c");
    a.send("c", "psst");
    expect(net.pending).toBe(0);
  });

  it("lets everyone see a peer leave and come back", () => {
    const net = createMemoryNetwork();
    const a = net.connect("room", "a");
    const aLog = listen(a);
    const b = net.connect("room", "b");
    const bLog = listen(b);
    net.flush();
    aLog.length = bLog.length = 0;

    net.disconnect("b");
    net.flush();
    expect(aLog).toEqual(["leave b"]);
    expect(bLog).toEqual(["leave a"]);
    expect(a.peers()).toEqual([]);

    net.reconnect("b");
    net.flush();
    expect(aLog).toEqual(["leave b", "join b"]);
    expect(bLog).toEqual(["leave a", "join a"]);
  });

  it("loses messages that are in flight when a peer drops", () => {
    const net = createMemoryNetwork();
    const a = net.connect("room", "a");
    const b = net.connect("room", "b");
    const bLog = listen(b);
    net.flush();

    a.send("b", "lost");
    net.disconnect("b");
    net.flush();
    expect(bLog.some((line) => line.startsWith("msg"))).toBe(false);
  });

  it("does not let an offline peer send", () => {
    const net = createMemoryNetwork();
    const a = net.connect("room", "a");
    const b = net.connect("room", "b");
    const bLog = listen(b);
    net.flush();
    net.disconnect("a");
    net.flush();
    bLog.length = 0;

    a.send("b", "ghost");
    a.broadcast("ghost");
    net.flush();
    expect(bLog).toEqual([]);
  });

  it("goes silent after close and tells the others", () => {
    const net = createMemoryNetwork();
    const a = net.connect("room", "a");
    const aLog = listen(a);
    const b = net.connect("room", "b");
    net.flush();
    aLog.length = 0;

    b.close();
    net.flush();
    expect(aLog).toEqual(["leave b"]);
    net.reconnect("b");
    net.flush();
    expect(aLog).toEqual(["leave b"]);
  });

  it("rejects a duplicate peer id", () => {
    const net = createMemoryNetwork();
    net.connect("room", "a");
    expect(() => net.connect("room", "a")).toThrow("Duplicate");
  });

  it("stops calling a handler once it is unsubscribed", () => {
    const net = createMemoryNetwork();
    const a = net.connect("room", "a");
    const b = net.connect("room", "b");
    const seen: string[] = [];
    const stop = b.onMessage((_from, data) => seen.push(data));
    net.flush();

    a.send("b", "one");
    net.flush();
    stop();
    a.send("b", "two");
    net.flush();
    expect(seen).toEqual(["one"]);
  });
});

describe("memory network, silent failures", () => {
  it("drops messages both ways without telling anyone", () => {
    const net = createMemoryNetwork();
    const a = net.connect("room", "a");
    const aLog = listen(a);
    const b = net.connect("room", "b");
    const bLog = listen(b);
    net.flush();
    aLog.length = bLog.length = 0;

    net.mute("b", true);
    a.send("b", "to b");
    b.send("a", "to a");
    net.flush();
    expect(aLog).toEqual([]);
    expect(bLog).toEqual([]);

    net.mute("b", false);
    a.send("b", "again");
    net.flush();
    expect(bLog).toEqual(["msg a:again"]);
  });
});
