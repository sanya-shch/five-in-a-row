import type { PeerId, Transport, TransportFactory } from "./transport";
import { randomToken } from "./room-code";

// Connects tabs of one browser through BroadcastChannel: no network, no
// relays. Handy for trying the game alone with two tabs and for end-to-end
// tests of the UI; it cannot reach other devices.
type Wire =
  | { readonly k: "hi"; readonly from: string }
  | { readonly k: "hey"; readonly from: string; readonly to: string }
  | { readonly k: "bye"; readonly from: string }
  | {
      readonly k: "msg";
      readonly from: string;
      readonly to: string | null;
      readonly data: string;
    };

function parseWire(value: unknown): Wire | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v["from"] !== "string") return null;
  const from = v["from"];

  switch (v["k"]) {
    case "hi":
    case "bye":
      return { k: v["k"], from };
    case "hey":
      return typeof v["to"] === "string"
        ? { k: "hey", from, to: v["to"] }
        : null;
    case "msg":
      return typeof v["data"] === "string" &&
        (typeof v["to"] === "string" || v["to"] === null)
        ? { k: "msg", from, to: v["to"], data: v["data"] }
        : null;
    default:
      return null;
  }
}

// Outside a browser (unit tests in Node) there is no window to listen on.
const pageEvents: Partial<
  Pick<Window, "addEventListener" | "removeEventListener">
> = globalThis;

export function createBroadcastTransportFactory(
  prefix = "five-in-a-row",
): TransportFactory {
  return (roomId): Transport => {
    const id = randomToken(8);
    const channel = new BroadcastChannel(`${prefix}:${roomId}`);
    const peers = new Set<PeerId>();
    const messageHandlers = new Set<(from: PeerId, data: string) => void>();
    const joinHandlers = new Set<(peer: PeerId) => void>();
    const leaveHandlers = new Set<(peer: PeerId) => void>();
    let closed = false;

    const post = (wire: Wire): void => {
      if (!closed) channel.postMessage(wire);
    };
    const addPeer = (peer: PeerId): void => {
      if (peers.has(peer)) return;
      peers.add(peer);
      for (const handler of [...joinHandlers]) handler(peer);
    };

    channel.onmessage = (event: MessageEvent<unknown>) => {
      const wire = parseWire(event.data);
      if (!wire || wire.from === id || closed) return;

      switch (wire.k) {
        case "hi":
          addPeer(wire.from);
          post({ k: "hey", from: id, to: wire.from });
          return;
        case "hey":
          if (wire.to === id) addPeer(wire.from);
          return;
        case "bye":
          if (peers.delete(wire.from)) {
            for (const handler of [...leaveHandlers]) handler(wire.from);
          }
          return;
        case "msg":
          if (!peers.has(wire.from)) return;
          if (wire.to !== null && wire.to !== id) return;
          for (const handler of [...messageHandlers])
            handler(wire.from, wire.data);
          return;
      }
    };

    // closing a tab says goodbye so others do not wait for a heartbeat timeout
    const sayBye = (): void => {
      post({ k: "bye", from: id });
    };
    pageEvents.addEventListener?.("pagehide", sayBye);
    post({ k: "hi", from: id });

    const subscribe = <T>(set: Set<T>, handler: T): (() => void) => {
      set.add(handler);
      return () => {
        set.delete(handler);
      };
    };

    return {
      peers: () => [...peers],
      send: (to, data) => {
        if (peers.has(to)) post({ k: "msg", from: id, to, data });
      },
      broadcast: (data) => {
        post({ k: "msg", from: id, to: null, data });
      },
      onMessage: (handler) => subscribe(messageHandlers, handler),
      onPeerJoin: (handler) => subscribe(joinHandlers, handler),
      onPeerLeave: (handler) => subscribe(leaveHandlers, handler),
      close: () => {
        if (closed) return;
        sayBye();
        closed = true;
        pageEvents.removeEventListener?.("pagehide", sayBye);
        channel.close();
        messageHandlers.clear();
        joinHandlers.clear();
        leaveHandlers.clear();
      },
    };
  };
}
