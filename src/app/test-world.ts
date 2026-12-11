import type { Result } from "../core/game-types";
import { unwrap } from "../core/test-helpers";
import type { PlayerColor } from "../core/types";
import { createFakeTrystero } from "../net/fake-trystero";
import { createManualScheduler } from "../net/manual-scheduler";
import { createMemoryNetwork } from "../net/memory-transport";
import { parseClientMessage, parseHostMessage } from "../net/protocol";
import type { ClientMessage, HostMessage, Outcome } from "../net/protocol";
import { roomIdFor } from "../net/room-code";
import type { Timing } from "../net/timing";
import type { Transport } from "../net/transport";
import { createTrysteroTransportFactory } from "../net/trystero-transport";
import { connectToRoom } from "./guest-session";
import { createHostSession } from "./host-session";
import type { HostSessionOptions } from "./host-session";
import type { Session } from "./session";

export const CODE = "ABCD";
export const ROOM = roomIdFor(CODE);

// Everything a networking test needs: a fake internet, a fake clock and short
// helpers to seat a host and guests in one room.
// "trystero" sends everything through the Trystero adapter and a fake library,
// so the same scenarios prove the adapter is a faithful transport.
export type TransportMode = "memory" | "trystero";

export function createWorld(
  timing: Partial<Timing> = {},
  mode: TransportMode = "memory",
) {
  const net = createMemoryNetwork();
  const clock = createManualScheduler();

  // each connection is its own "browser tab"
  const connect = (peerId: string): Transport => {
    if (mode === "memory") return net.connect(ROOM, peerId);
    const fake = createFakeTrystero(net, [peerId]);
    return createTrysteroTransportFactory({
      joinRoom: fake.joinRoom,
      appId: "test-app",
    })(ROOM);
  };

  // moves time forward in small steps, delivering messages after each one
  const run = (ms = 0, step = 500): void => {
    net.flush();
    for (let done = 0; done < ms; done += step) {
      clock.advance(Math.min(step, ms - done));
      net.flush();
    }
  };

  const startHostResult = (
    overrides: Partial<HostSessionOptions> = {},
    peerId = "host-peer",
  ): Result<Session> => {
    const result = createHostSession({
      transport: connect(peerId),
      scheduler: clock,
      roomCode: CODE,
      host: { playerId: "host", name: "Hana", color: "green" },
      timing,
      ...overrides,
    });
    net.flush();
    return result;
  };

  const startHost = (
    overrides: Partial<HostSessionOptions> = {},
    peerId = "host-peer",
  ): Session => unwrap(startHostResult(overrides, peerId));

  const tryJoin = async (
    label: string,
    color: PlayerColor,
    peerId = `peer-${label}`,
  ): Promise<Outcome<Session>> => {
    const pending = connectToRoom({
      transport: connect(peerId),
      scheduler: clock,
      roomCode: CODE,
      identity: {
        playerId: `id-${label}`,
        secret: `secret-${label}-0123456789`,
        name: label,
        color,
      },
      timing,
    });
    net.flush();
    return pending;
  };

  const join = async (label: string, color: PlayerColor): Promise<Session> => {
    const outcome = await tryJoin(label, color);
    if (!outcome.ok)
      throw new Error(`${outcome.error.code}: ${outcome.error.message}`);
    return outcome.value;
  };

  // a bare connection that can say anything, for probing the protocol
  const rawPeer = (peerId: string) => {
    const transport = connect(peerId);
    const toClient: HostMessage[] = [];
    const toHost: ClientMessage[] = [];
    transport.onMessage((_from, data) => {
      const host = parseHostMessage(data);
      if (host.ok) toClient.push(host.value);
      const client = parseClientMessage(data);
      if (client.ok) toHost.push(client.value);
    });
    return { transport, received: toClient, receivedAsHost: toHost };
  };

  return {
    net,
    clock,
    run,
    startHost,
    startHostResult,
    tryJoin,
    join,
    rawPeer,
  };
}

export type World = ReturnType<typeof createWorld>;
