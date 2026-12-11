import { applyAction } from "../core/game";
import type { PlayerColor } from "../core/types";
import { PROTOCOL_VERSION, encode, parseHostMessage } from "../net/protocol";
import type {
  HostMessage,
  KickReason,
  NetError,
  Outcome,
  WireLogEntry,
} from "../net/protocol";
import type { Cancel, Scheduler } from "../net/scheduler";
import { DEFAULT_TIMING } from "../net/timing";
import type { Timing } from "../net/timing";
import type { PeerId, Transport } from "../net/transport";
import type {
  CloseReason,
  LogEntry,
  Session,
  SessionStatus,
  SessionView,
} from "./session";
import { createStore } from "./store";
import type { Store } from "./store";

const MAX_LOG_ENTRIES = 200;

export interface GuestOptions {
  readonly transport: Transport;
  readonly scheduler: Scheduler;
  readonly roomCode: string;
  readonly identity: {
    readonly playerId: string;
    // proves it is the same person when taking the seat back after a reconnect
    readonly secret: string;
    readonly name: string;
    readonly color: PlayerColor;
  };
  readonly timing?: Partial<Timing>;
  // how long to look for the host before giving up on the room
  readonly connectTimeoutMs?: number;
  // how long to keep trying after the host was lost; defaults to a bit more
  // than the host's grace period so a seat can still be reclaimed
  readonly reconnectMs?: number;
}

const CLOSE_REASON: Record<KickReason, CloseReason> = {
  kicked: "kicked",
  banned: "banned",
  closed: "room-closed",
  left: "left",
};

// Joins somebody else's room. Resolves once the host has seated this player,
// or with the reason the room could not be entered. After that the returned
// session survives short connection drops by re-claiming its seat.
export function connectToRoom(
  options: GuestOptions,
): Promise<Outcome<Session>> {
  const { transport, scheduler, identity } = options;
  const timing: Timing = { ...DEFAULT_TIMING, ...options.timing };
  const reconnectMs = options.reconnectMs ?? timing.graceMs + 5_000;

  return new Promise((resolve) => {
    let settled = false;
    let closed = false;
    let joined = false;
    let hostPeer: PeerId | null = null;
    let lastHeard = 0;
    let lastSeq = -1;
    let nextAttempt: Cancel | null = null;
    // peers we already sent our join to, so one announce means one join
    const asked = new Set<PeerId>();

    let view: Store<SessionView> | null = null;
    const log = createStore<readonly LogEntry[]>([]);
    const status = createStore<SessionStatus>({ kind: "connected" });
    const notice = createStore<NetError | null>(null);

    const hello = encode({ t: "hello", v: PROTOCOL_VERSION });
    const cleanups: (() => void)[] = [];

    const shutdown = (): void => {
      closed = true;
      for (const cleanup of cleanups.splice(0)) cleanup();
      nextAttempt?.();
      transport.close();
    };

    const fail = (error: NetError): void => {
      if (settled) return;
      settled = true;
      shutdown();
      resolve({ ok: false, error });
    };

    const closeWith = (reason: CloseReason): void => {
      if (closed) return;
      shutdown();
      status.set({ kind: "closed", reason });
    };

    const applyLog = (
      incoming: readonly WireLogEntry[],
      replace: boolean,
    ): void => {
      const known = replace ? [] : log.get();
      const lastId = known.at(-1)?.id ?? 0;
      const fresh = incoming.filter((entry) => entry.id > lastId || replace);
      log.set([...known, ...fresh].slice(-MAX_LOG_ENTRIES));
    };

    const takeSnapshot = (
      msg: Extract<HostMessage, { t: "welcome" | "sync" }>,
    ): void => {
      const next: SessionView = {
        state: msg.state,
        viewerId: identity.playerId,
        offlineIds: msg.offline,
      };
      if (view) view.set(next);
      else view = createStore(next);
    };

    const enterReconnecting = (): void => {
      if (hostPeer === null || closed) return;
      hostPeer = null;
      asked.clear();
      status.set({ kind: "reconnecting", since: scheduler.now() });
      nextAttempt?.();
      nextAttempt = scheduler.after(reconnectMs, () => {
        closeWith("host-lost");
      });
      transport.broadcast(hello);
    };

    const handleWelcome = (
      from: PeerId,
      msg: Extract<HostMessage, { t: "welcome" }>,
    ): void => {
      if (!asked.has(from) || msg.playerId !== identity.playerId) return;

      hostPeer = from;
      lastHeard = scheduler.now();
      lastSeq = msg.seq;
      takeSnapshot(msg);
      applyLog(msg.log, true);
      notice.set(null);

      if (!joined) {
        joined = true;
        settled = true;
        resolve({ ok: true, value: session });
      } else {
        // back after a drop: stop the countdown to giving up
        nextAttempt?.();
        nextAttempt = null;
        status.set({ kind: "connected" });
      }
    };

    const handleError = (
      from: PeerId,
      msg: Extract<HostMessage, { t: "error" }>,
    ): void => {
      if (!asked.has(from) && from !== hostPeer) return;
      const error: NetError = {
        code: msg.code as NetError["code"],
        message: msg.message,
      };
      if (!joined) {
        fail(error);
      } else if (from === hostPeer) {
        notice.set(error);
      } else {
        // the host refused to give the seat back
        closeWith(msg.code === "banned" ? "banned" : "kicked");
      }
    };

    cleanups.push(
      transport.onMessage((from, raw) => {
        if (closed) return;
        const parsed = parseHostMessage(raw);
        if (!parsed.ok) return;
        const msg = parsed.value;
        if (from === hostPeer) lastHeard = scheduler.now();

        switch (msg.t) {
          case "announce":
            if (hostPeer !== null && from !== hostPeer) return;
            if (msg.v !== PROTOCOL_VERSION) {
              fail({
                code: "version-mismatch",
                message: "This room runs a different game version",
              });
              return;
            }
            // only an announced host ever gets our secret
            if (asked.has(from)) return;
            asked.add(from);
            transport.send(
              from,
              encode({
                t: "join",
                v: PROTOCOL_VERSION,
                playerId: identity.playerId,
                secret: identity.secret,
                name: identity.name,
                color: identity.color,
              }),
            );
            return;
          case "welcome":
            handleWelcome(from, msg);
            return;
          case "sync":
            if (from !== hostPeer || msg.seq <= lastSeq) return;
            lastSeq = msg.seq;
            takeSnapshot(msg);
            applyLog(msg.entries, msg.replace);
            return;
          case "error":
            handleError(from, msg);
            return;
          case "kicked":
            if (from === hostPeer || asked.has(from)) {
              closeWith(CLOSE_REASON[msg.reason]);
            }
            return;
          case "hb":
            return;
        }
      }),
      transport.onPeerJoin((peer) => {
        if (!closed) transport.send(peer, hello);
      }),
      transport.onPeerLeave((peer) => {
        if (closed) return;
        asked.delete(peer);
        if (peer === hostPeer) enterReconnecting();
      }),
      scheduler.every(timing.heartbeatMs, () => {
        if (closed) return;
        if (hostPeer === null) {
          // still looking for a host: ask everyone again
          transport.broadcast(hello);
        } else if (scheduler.now() - lastHeard > timing.timeoutMs) {
          enterReconnecting();
        } else {
          transport.send(hostPeer, encode({ t: "hb" }));
        }
      }),
    );

    const connectTimer = scheduler.after(
      options.connectTimeoutMs ?? 20_000,
      () => {
        if (joined) return;
        fail({
          code: "room-not-found",
          message: "No host answered for this room code",
        });
      },
    );
    cleanups.push(connectTimer);

    const session: Session = {
      kind: "online",
      roomCode: options.roomCode,
      get view() {
        // handed out only after the first welcome, so the store exists by then
        if (!view) throw new Error("Session used before the host welcomed it");
        return view;
      },
      log,
      status,
      notice,
      hotSeat: null,
      dispatch: (action) => {
        const current = view?.get().state;
        if (closed || hostPeer === null || !current) {
          return {
            ok: false,
            error: { code: "offline", message: "Not connected to the host" },
          };
        }
        // the same rules the host runs, so obvious mistakes fail on the spot
        const result = applyAction(current, identity.playerId, action);
        if (!result.ok) return result;

        transport.send(hostPeer, encode({ t: "action", action }));
        if (action.type === "leave") {
          // give the message a moment to leave before closing the connection
          scheduler.after(200, () => {
            closeWith("left");
          });
        }
        return result;
      },
      close: () => {
        // tell the host first so the seat frees up at once, not after the grace
        if (!session.dispatch({ type: "leave" }).ok) closeWith("left");
      },
    };

    // knock on every door that is already open; hosts answer with an announce
    transport.broadcast(hello);
  });
}
