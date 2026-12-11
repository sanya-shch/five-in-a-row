import { describe, expect, it } from "vitest";

import { createHostSession } from "../app/host-session";
import { unwrap } from "../core/test-helpers";
import { claimRoom } from "./claim-room";
import { createManualScheduler } from "./manual-scheduler";
import { createMemoryNetwork } from "./memory-transport";
import { roomIdFor } from "./room-code";

// claimRoom awaits between attempts, so time and delivery must be driven in
// rounds that give each await a chance to run
async function drive(
  net: { flush(): void },
  clock: { advance(ms: number): void },
  rounds = 8,
): Promise<void> {
  for (let round = 0; round < rounds; round++) {
    await Promise.resolve();
    await Promise.resolve();
    net.flush();
    clock.advance(3000);
    net.flush();
  }
}

function setup() {
  const net = createMemoryNetwork();
  const clock = createManualScheduler();
  let counter = 0;
  const createTransport = (roomId: string) =>
    net.connect(roomId, `claimer-${counter++}`);

  const occupy = (code: string) =>
    unwrap(
      createHostSession({
        transport: net.connect(roomIdFor(code), `host-of-${code}`),
        scheduler: clock,
        roomCode: code,
        host: { playerId: `host-${code}`, name: "Host", color: "green" },
      }),
    );

  const codes = (...list: string[]) => {
    let next = 0;
    return () => list[Math.min(next++, list.length - 1)] ?? "ZZZZ";
  };

  return { net, clock, createTransport, occupy, codes };
}

describe("claimRoom", () => {
  it("claims a free code once the probe window passes", async () => {
    const { net, clock, createTransport, codes } = setup();
    const pending = claimRoom({
      createTransport,
      scheduler: clock,
      generateCode: codes("AAAA"),
      probeMs: 3000,
    });
    net.flush();
    clock.advance(2999);
    net.flush();
    clock.advance(1);
    net.flush();

    const outcome = await pending;
    expect(outcome.ok && outcome.value.code).toBe("AAAA");
  });

  it("moves on when an existing host announces itself", async () => {
    const { net, clock, createTransport, occupy, codes } = setup();
    occupy("AAAA");
    net.flush();

    const pending = claimRoom({
      createTransport,
      scheduler: clock,
      generateCode: codes("AAAA", "BBBB"),
      probeMs: 3000,
    });
    await drive(net, clock);

    const outcome = await pending;
    expect(outcome.ok && outcome.value.code).toBe("BBBB");
  });

  it("leaves the clashing room again", async () => {
    const { net, clock, createTransport, occupy, codes } = setup();
    const owner = occupy("AAAA");
    net.flush();
    const pending = claimRoom({
      createTransport,
      scheduler: clock,
      generateCode: codes("AAAA", "BBBB"),
      probeMs: 3000,
    });
    await drive(net, clock);
    await pending;

    // the owner's room holds nobody but itself after the failed probe
    expect(owner.view.get().state.players).toHaveLength(1);
    expect(owner.view.get().offlineIds).toEqual([]);
  });

  it("gives up after too many clashes", async () => {
    const { net, clock, createTransport, occupy, codes } = setup();
    occupy("AAAA");
    net.flush();
    const pending = claimRoom({
      createTransport,
      scheduler: clock,
      generateCode: codes("AAAA"),
      maxAttempts: 3,
    });
    await drive(net, clock);

    const outcome = await pending;
    expect(outcome).toMatchObject({
      ok: false,
      error: { code: "no-free-code" },
    });
  });

  it("is not fooled by unrelated chatter in the room", async () => {
    const { net, clock, createTransport, codes } = setup();
    const noisy = net.connect(roomIdFor("AAAA"), "noisy");
    noisy.onPeerJoin((peer) => {
      noisy.send(peer, "garbage");
      noisy.send(peer, JSON.stringify({ t: "hb" }));
    });

    const pending = claimRoom({
      createTransport,
      scheduler: clock,
      generateCode: codes("AAAA"),
      probeMs: 3000,
    });
    await drive(net, clock);

    const outcome = await pending;
    expect(outcome.ok && outcome.value.code).toBe("AAAA");
  });
});
