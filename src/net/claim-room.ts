import { PROTOCOL_VERSION, encode, parseHostMessage } from "./protocol";
import type { Outcome } from "./protocol";
import { generateRoomCode, roomIdFor } from "./room-code";
import type { Scheduler } from "./scheduler";
import type { Transport, TransportFactory } from "./transport";

export interface ClaimOptions {
  readonly createTransport: TransportFactory;
  readonly scheduler: Scheduler;
  readonly generateCode?: () => string;
  // how long to listen for an existing host before the code counts as free
  readonly probeMs?: number;
  readonly maxAttempts?: number;
}

export interface ClaimedRoom {
  readonly code: string;
  readonly transport: Transport;
}

// With no central server nobody can hand out room codes, so a new host joins
// the room for a candidate code and listens briefly: an existing host there
// announces itself, and then the code is taken and another one is tried.
export async function claimRoom(
  options: ClaimOptions,
): Promise<Outcome<ClaimedRoom>> {
  const generate = options.generateCode ?? generateRoomCode;
  const attempts = options.maxAttempts ?? 5;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const code = generate();
    const transport = options.createTransport(roomIdFor(code));
    const taken = await probe(
      transport,
      options.scheduler,
      options.probeMs ?? 3000,
    );
    if (!taken) return { ok: true, value: { code, transport } };
    transport.close();
  }
  return {
    ok: false,
    error: { code: "no-free-code", message: "Could not find a free room code" },
  };
}

function probe(
  transport: Transport,
  scheduler: Scheduler,
  probeMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const hello = encode({ t: "hello", v: PROTOCOL_VERSION });
    const cleanups: (() => void)[] = [];
    const finish = (taken: boolean): void => {
      for (const cleanup of cleanups.splice(0)) cleanup();
      resolve(taken);
    };

    cleanups.push(
      transport.onMessage((_from, data) => {
        const message = parseHostMessage(data);
        if (message.ok && message.value.t === "announce") finish(true);
      }),
      // ask everyone already there, and everyone who shows up while we wait
      transport.onPeerJoin((peer) => {
        transport.send(peer, hello);
      }),
      scheduler.after(probeMs, () => {
        finish(false);
      }),
    );
    transport.broadcast(hello);
  });
}
