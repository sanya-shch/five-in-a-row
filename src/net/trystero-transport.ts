import type { PeerId, Transport, TransportFactory } from "./transport";

// The slice of a Trystero room (0.27+) this game uses. It is declared here,
// not imported, so the adapter can be tested against a fake room and the real
// library is bound in exactly one place (see trystero.ts).
export interface TrysteroAction {
  send(data: string, options?: { target?: string }): Promise<unknown>;
  onMessage(
    handler: (data: unknown, context: { peerId: string }) => void,
  ): () => void;
}

export interface TrysteroRoom {
  makeAction(name: string): TrysteroAction;
  onPeerJoin(handler: (peer: { peerId: string }) => void): () => void;
  onPeerLeave(handler: (peer: { peerId: string }) => void): () => void;
  onError(
    handler: (error: { code: string; message?: string }) => void,
  ): () => void;
  getPeers(): Record<string, unknown>;
  leave(): Promise<void>;
}

export interface TrysteroConfig {
  readonly appId: string;
  // throwaway identities: the game has its own player ids and needs no login
  readonly identity: "none";
  // extra TURN servers, added to Trystero's default STUN servers
  readonly turnConfig?: RTCIceServer[];
}

export type JoinRoom = (config: TrysteroConfig, roomId: string) => TrysteroRoom;

export interface TrysteroTransportOptions {
  readonly joinRoom: JoinRoom;
  readonly appId: string;
  readonly turnServers?: readonly RTCIceServer[];
  // receives connection problems for logging; the game itself never needs them
  readonly onDiagnostic?: (message: string) => void;
}

const ACTION_NAME = "msg";

const ignore = (): void => undefined;

// Adapts a Trystero room to the game's Transport. Peers are identified by
// Trystero's per-tab peerId, so two tabs of one person count as two peers.
export function createTrysteroTransportFactory(
  options: TrysteroTransportOptions,
): TransportFactory {
  // Trystero refuses to join a room that is still being left in this tab, so a
  // quick leave-then-join of the same room waits for the leave to finish.
  const leaving = new Map<string, Promise<void>>();
  const report = options.onDiagnostic ?? ignore;

  return (roomId): Transport => {
    const messageHandlers = new Set<(from: PeerId, data: string) => void>();
    const joinHandlers = new Set<(peer: PeerId) => void>();
    const leaveHandlers = new Set<(peer: PeerId) => void>();
    const known = new Set<PeerId>();
    const stops: (() => void)[] = [];
    let room: TrysteroRoom | null = null;
    let action: TrysteroAction | null = null;
    let closed = false;

    const emitJoin = (peer: PeerId): void => {
      if (closed || known.has(peer)) return;
      known.add(peer);
      for (const handler of [...joinHandlers]) handler(peer);
    };
    const emitLeave = (peer: PeerId): void => {
      if (closed || !known.delete(peer)) return;
      for (const handler of [...leaveHandlers]) handler(peer);
    };

    const open = (): void => {
      if (closed) return;
      try {
        room = options.joinRoom(
          {
            appId: options.appId,
            identity: "none",
            ...(options.turnServers?.length
              ? { turnConfig: [...options.turnServers] }
              : {}),
          },
          roomId,
        );
      } catch (error) {
        report(`Could not join room: ${String(error)}`);
        return;
      }

      action = room.makeAction(ACTION_NAME);
      stops.push(
        action.onMessage((data, { peerId }) => {
          if (closed || typeof data !== "string") return;
          for (const handler of [...messageHandlers]) handler(peerId, data);
        }),
        room.onPeerJoin(({ peerId }) => {
          emitJoin(peerId);
        }),
        room.onPeerLeave(({ peerId }) => {
          emitLeave(peerId);
        }),
        room.onError((error) => {
          report(`${error.code}: ${error.message ?? ""}`);
        }),
      );
      for (const peer of Object.keys(room.getPeers())) emitJoin(peer);
    };

    const pending = leaving.get(roomId);
    if (pending) void pending.then(open);
    else open();

    const subscribe = <T>(set: Set<T>, handler: T): (() => void) => {
      set.add(handler);
      return () => {
        set.delete(handler);
      };
    };

    // Sends can fail while a peer is dropping; the game's own heartbeats and
    // retries deal with that, so a failed send is never an error here.
    const deliver = (data: string, target?: PeerId): void => {
      if (closed || !action) return;
      try {
        const sent =
          target === undefined
            ? action.send(data)
            : action.send(data, { target });
        sent.catch(ignore);
      } catch {
        // a synchronous refusal is treated like a dropped message
      }
    };

    return {
      peers: () => [...known],
      send: (to, data) => {
        deliver(data, to);
      },
      broadcast: (data) => {
        deliver(data);
      },
      onMessage: (handler) => subscribe(messageHandlers, handler),
      onPeerJoin: (handler) => subscribe(joinHandlers, handler),
      onPeerLeave: (handler) => subscribe(leaveHandlers, handler),
      close: () => {
        if (closed) return;
        closed = true;
        for (const stop of stops.splice(0)) stop();
        messageHandlers.clear();
        joinHandlers.clear();
        leaveHandlers.clear();
        known.clear();
        if (!room) return;

        const left: Promise<void> = room
          .leave()
          .catch(ignore)
          .then(() => {
            if (leaving.get(roomId) === left) leaving.delete(roomId);
          });
        leaving.set(roomId, left);
      },
    };
  };
}
