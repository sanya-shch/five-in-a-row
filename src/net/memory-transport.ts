import type { PeerId, Transport, Unsubscribe } from "./transport";

// An in-memory "internet" for tests and demos. Delivery is queued and only
// happens on flush(), so every run is deterministic and a test can look at the
// world between two messages.
export interface MemoryNetwork {
  connect(roomId: string, selfId: PeerId): Transport;
  // delivers queued events, including everything they trigger, until quiet
  flush(): void;
  // cuts a peer off from the room; the others see it leave
  disconnect(selfId: PeerId): void;
  // lets a cut-off peer back into its room; everybody sees a fresh join
  reconnect(selfId: PeerId): void;
  // a silent failure: messages to and from the peer vanish, but nobody is
  // told it left, just like a connection that died without a goodbye
  mute(selfId: PeerId, muted: boolean): void;
  readonly pending: number;
}

interface Member {
  readonly roomId: string;
  readonly id: PeerId;
  online: boolean;
  muted: boolean;
  closed: boolean;
  messageHandlers: Set<(from: PeerId, data: string) => void>;
  joinHandlers: Set<(peer: PeerId) => void>;
  leaveHandlers: Set<(peer: PeerId) => void>;
}

export function createMemoryNetwork(): MemoryNetwork {
  const members = new Map<PeerId, Member>();
  const queue: (() => void)[] = [];

  const others = (member: Member): Member[] =>
    [...members.values()].filter(
      (m) => m.roomId === member.roomId && m.id !== member.id && m.online,
    );

  const enter = (member: Member): void => {
    member.online = true;
    for (const other of others(member)) {
      queue.push(() => {
        if (member.online && other.online) {
          for (const handler of [...other.joinHandlers]) handler(member.id);
        }
      });
      queue.push(() => {
        if (member.online && other.online) {
          for (const handler of [...member.joinHandlers]) handler(other.id);
        }
      });
    }
  };

  const leave = (member: Member): void => {
    const stayed = others(member);
    member.online = false;
    for (const other of stayed) {
      queue.push(() => {
        for (const handler of [...other.leaveHandlers]) handler(member.id);
      });
      queue.push(() => {
        for (const handler of [...member.leaveHandlers]) handler(other.id);
      });
    }
  };

  const subscribe = <T>(set: Set<T>, handler: T): Unsubscribe => {
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  };

  const deliver = (from: Member, to: Member, data: string): void => {
    queue.push(() => {
      // a message in flight is lost if either side dropped off meanwhile
      if (!from.online || !to.online || to.closed) return;
      if (from.muted || to.muted) return;
      for (const handler of [...to.messageHandlers]) handler(from.id, data);
    });
  };

  return {
    connect: (roomId, selfId) => {
      if (members.has(selfId)) throw new Error(`Duplicate peer id ${selfId}`);
      const member: Member = {
        roomId,
        id: selfId,
        online: false,
        muted: false,
        closed: false,
        messageHandlers: new Set(),
        joinHandlers: new Set(),
        leaveHandlers: new Set(),
      };
      members.set(selfId, member);
      enter(member);

      return {
        selfId,
        peers: () => others(member).map((m) => m.id),
        send: (to, data) => {
          const target = members.get(to);
          if (member.online && target?.roomId === roomId) {
            deliver(member, target, data);
          }
        },
        broadcast: (data) => {
          if (!member.online) return;
          for (const other of others(member)) deliver(member, other, data);
        },
        onMessage: (handler) => subscribe(member.messageHandlers, handler),
        onPeerJoin: (handler) => subscribe(member.joinHandlers, handler),
        onPeerLeave: (handler) => subscribe(member.leaveHandlers, handler),
        close: () => {
          if (member.closed) return;
          if (member.online) leave(member);
          member.closed = true;
          member.messageHandlers.clear();
          member.joinHandlers.clear();
          member.leaveHandlers.clear();
        },
      };
    },
    flush: () => {
      for (let step = 0; queue.length > 0; step++) {
        if (step > 100_000) throw new Error("Message storm: flush never settled");
        queue.shift()?.();
      }
    },
    disconnect: (selfId) => {
      const member = members.get(selfId);
      if (member?.online) leave(member);
    },
    reconnect: (selfId) => {
      const member = members.get(selfId);
      if (member && !member.online && !member.closed) enter(member);
    },
    mute: (selfId, muted) => {
      const member = members.get(selfId);
      if (member) member.muted = muted;
    },
    get pending() {
      return queue.length;
    },
  };
}
