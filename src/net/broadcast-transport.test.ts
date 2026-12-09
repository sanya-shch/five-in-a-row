import { describe, expect, it } from "vitest";

import { createBroadcastTransportFactory } from "./broadcast-transport";
import type { Transport } from "./transport";

// BroadcastChannel delivers asynchronously, so tests wait a beat
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 30));

function listen(transport: Transport) {
  const log: string[] = [];
  transport.onPeerJoin(() => log.push("join"));
  transport.onPeerLeave(() => log.push("leave"));
  transport.onMessage((_from, data) => log.push(`msg ${data}`));
  return log;
}

let counter = 0;
const uniquePrefix = () => `test-${Date.now()}-${counter++}`;

describe("BroadcastChannel transport", () => {
  it("lets two transports find each other", async () => {
    const make = createBroadcastTransportFactory(uniquePrefix());
    const a = make("room");
    const aLog = listen(a);
    const b = make("room");
    const bLog = listen(b);
    await settle();

    expect(a.peers()).toHaveLength(1);
    expect(b.peers()).toHaveLength(1);
    expect(aLog).toEqual(["join"]);
    expect(bLog).toEqual(["join"]);
    a.close();
    b.close();
  });

  it("delivers broadcasts to everyone and direct messages to one peer", async () => {
    const make = createBroadcastTransportFactory(uniquePrefix());
    const a = make("room");
    const b = make("room");
    const c = make("room");
    await settle();
    const bLog = listen(b);
    const cLog = listen(c);
    expect(a.peers()).toHaveLength(2);

    a.broadcast("all");
    await settle();
    expect(bLog).toEqual(["msg all"]);
    expect(cLog).toEqual(["msg all"]);

    const [first] = a.peers();
    a.send(first ?? "", "direct");
    await settle();
    // exactly one of the two received it
    const direct = [...bLog, ...cLog].filter((line) => line === "msg direct");
    expect(direct).toHaveLength(1);
    a.close();
    b.close();
    c.close();
  });

  it("says goodbye when closed", async () => {
    const make = createBroadcastTransportFactory(uniquePrefix());
    const a = make("room");
    const b = make("room");
    await settle();
    const aLog = listen(a);

    b.close();
    await settle();
    expect(aLog).toEqual(["leave"]);
    expect(a.peers()).toEqual([]);
    a.close();
  });

  it("keeps rooms apart", async () => {
    const make = createBroadcastTransportFactory(uniquePrefix());
    const a = make("room-1");
    const b = make("room-2");
    await settle();
    expect(a.peers()).toEqual([]);
    expect(b.peers()).toEqual([]);
    a.close();
    b.close();
  });

  it("ignores sends to unknown peers and after close", async () => {
    const make = createBroadcastTransportFactory(uniquePrefix());
    const a = make("room");
    const b = make("room");
    await settle();
    const bLog = listen(b);

    a.send("nobody", "x");
    a.close();
    a.broadcast("late");
    await settle();
    expect(bLog.filter((line) => line.startsWith("msg"))).toEqual([]);
    b.close();
  });
});
