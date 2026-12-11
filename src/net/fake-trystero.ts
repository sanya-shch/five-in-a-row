import type { MemoryNetwork } from "./memory-transport";
import type {
  JoinRoom,
  TrysteroAction,
  TrysteroRoom,
} from "./trystero-transport";

// A stand-in for the Trystero library, backed by the in-memory network, for
// testing the adapter. One instance models one browser tab: like the real
// library it refuses to join a room that is already active in the same tab.
export function createFakeTrystero(
  net: MemoryNetwork,
  peerIds: string[],
  options: { slowLeave?: Promise<void> } = {},
): { joinRoom: JoinRoom; readonly active: ReadonlySet<string> } {
  const active = new Set<string>();

  const joinRoom: JoinRoom = (config, roomId) => {
    const key = `${config.appId}/${roomId}`;
    if (active.has(key)) throw new Error(`Already joined ${key}`);

    const peerId = peerIds.shift();
    if (peerId === undefined) throw new Error("No peer id prepared");
    active.add(key);
    const transport = net.connect(roomId, peerId);

    const handlers = new Map<
      string,
      Set<(data: unknown, context: { peerId: string }) => void>
    >();
    transport.onMessage((from, raw) => {
      const envelope = JSON.parse(raw) as { a: string; d: unknown };
      for (const handler of handlers.get(envelope.a) ?? []) {
        handler(envelope.d, { peerId: from });
      }
    });

    const room: TrysteroRoom = {
      makeAction: (name): TrysteroAction => ({
        send: (data, sendOptions) => {
          const raw = JSON.stringify({ a: name, d: data });
          if (sendOptions?.target === undefined) {
            transport.broadcast(raw);
            return Promise.resolve();
          }
          // like the real library, a targeted send to a stranger is rejected
          if (!transport.peers().includes(sendOptions.target)) {
            return Promise.reject(new Error("target not connected"));
          }
          transport.send(sendOptions.target, raw);
          return Promise.resolve();
        },
        onMessage: (handler) => {
          const set = handlers.get(name) ?? new Set();
          handlers.set(name, set);
          set.add(handler);
          return () => {
            set.delete(handler);
          };
        },
      }),
      onPeerJoin: (handler) =>
        transport.onPeerJoin((peer) => {
          handler({ peerId: peer });
        }),
      onPeerLeave: (handler) =>
        transport.onPeerLeave((peer) => {
          handler({ peerId: peer });
        }),
      onError: () => () => undefined,
      getPeers: () =>
        Object.fromEntries(transport.peers().map((peer) => [peer, {}])),
      leave: async () => {
        if (options.slowLeave) await options.slowLeave;
        transport.close();
        active.delete(key);
      },
    };
    return room;
  };

  return { joinRoom, active };
}
