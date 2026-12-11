import { applyAction, createRoom } from "../core/game";
import type { ActionResult } from "../core/game";
import type {
  GameAction,
  GameRules,
  GameState,
  Result,
} from "../core/game-types";
import type { PlayerColor } from "../core/types";
import { PROTOCOL_VERSION, encode, parseClientMessage } from "../net/protocol";
import type {
  ClientMessage,
  HostMessage,
  KickReason,
  NetError,
  WireLogEntry,
} from "../net/protocol";
import type { Cancel, Scheduler } from "../net/scheduler";
import { DEFAULT_TIMING } from "../net/timing";
import type { Timing } from "../net/timing";
import type { PeerId, Transport } from "../net/transport";
import { describeTransition } from "./match-log";
import { parsePersistedRoom } from "./room-snapshot";
import type { PersistedRoom, RoomStore } from "./room-snapshot";
import type { LogEntry, Session, SessionStatus, SessionView } from "./session";
import { createStore } from "./store";

const MAX_LOG_ENTRIES = 200;
// a closing connection can swallow messages sent just before it, so the last
// word to the guests gets a moment to leave first
const CLOSE_DELAY_MS = 300;
// what gets saved: enough to refill a log, small enough for storage
const PERSISTED_LOG_ENTRIES = 100;

export interface HostSessionOptions {
  readonly transport: Transport;
  readonly scheduler: Scheduler;
  readonly roomCode: string;
  readonly host: {
    readonly playerId: string;
    readonly name: string;
    readonly color: PlayerColor;
  };
  readonly rules?: Partial<GameRules>;
  // resume a room saved by an earlier run of this host
  readonly restore?: PersistedRoom;
  // where to save the room after every change
  readonly store?: RoomStore;
  readonly timing?: Partial<Timing>;
}

function failure(code: "invalid-id", message: string): Result<never> {
  return { ok: false, error: { code, message } };
}

// The room owner's side of an online game. It holds the one true GameState:
// guests send intents, every intent goes through the same pure rules engine,
// and the outcome is pushed back to everybody as a full snapshot.
export function createHostSession(
  options: HostSessionOptions,
): Result<Session> {
  const { transport, scheduler, roomCode, host } = options;
  const timing: Timing = { ...DEFAULT_TIMING, ...options.timing };

  let initial: GameState;
  const secrets = new Map<string, string>();
  let entries: LogEntry[] = [];

  if (options.restore) {
    const saved = parsePersistedRoom(options.restore);
    if (
      !saved ||
      saved.roomCode !== roomCode ||
      saved.state.hostId !== host.playerId
    ) {
      return failure("invalid-id", "The saved room does not match this host");
    }
    initial = saved.state;
    for (const [id, secret] of Object.entries(saved.secrets)) {
      secrets.set(id, secret);
    }
    entries = [...saved.log];
  } else {
    const created = createRoom({
      hostId: host.playerId,
      hostName: host.name,
      hostColor: host.color,
      ...(options.rules ? { rules: options.rules } : {}),
    });
    if (!created.ok) return created;
    initial = created.value;
  }

  // --- connection bookkeeping ----------------------------------------------
  const peerOf = new Map<PeerId, string>(); // transport peer -> player id
  const peerFor = new Map<string, PeerId>(); // player id -> transport peer
  const lastHeard = new Map<PeerId, number>();
  const offline = new Set<string>();
  const graceTimers = new Map<string, Cancel>();
  let seq = 0;
  let closed = false;

  const view = createStore<SessionView>({
    state: initial,
    viewerId: host.playerId,
    offlineIds: [],
  });
  const log = createStore<readonly LogEntry[]>(entries);
  const status = createStore<SessionStatus>({ kind: "connected" });
  const notice = createStore<NetError | null>(null);

  const publish = (state: GameState = view.get().state): void => {
    view.set({ state, viewerId: host.playerId, offlineIds: [...offline] });
  };

  const sendTo = (peer: PeerId, message: HostMessage): void => {
    transport.send(peer, encode(message));
  };

  const toWire = (items: readonly LogEntry[]): WireLogEntry[] =>
    items.map(({ id, at, text }) => ({ id, at, text }));

  // Every guest gets the whole picture each time; it is a few hundred bytes.
  const broadcastSync = (
    fresh: readonly LogEntry[],
    replace: boolean,
  ): void => {
    const message: HostMessage = {
      t: "sync",
      seq: ++seq,
      state: view.get().state,
      offline: [...offline],
      entries: toWire(fresh),
      replace,
    };
    for (const peer of peerOf.keys()) sendTo(peer, message);
  };

  const persist = (): void => {
    options.store?.save({
      v: 1,
      roomCode,
      state: view.get().state,
      secrets: Object.fromEntries(secrets),
      log: toWire(entries.slice(-PERSISTED_LOG_ENTRIES)),
      savedAt: scheduler.now(),
    });
  };

  const cancelGrace = (playerId: string): void => {
    graceTimers.get(playerId)?.();
    graceTimers.delete(playerId);
  };

  // A seat that is gone for good: tell the player, forget their connection.
  const release = (playerId: string, reason: KickReason): void => {
    const peer = peerFor.get(playerId);
    if (peer !== undefined) {
      sendTo(peer, { t: "kicked", reason });
      peerOf.delete(peer);
      peerFor.delete(playerId);
      lastHeard.delete(peer);
    }
    secrets.delete(playerId);
    offline.delete(playerId);
    cancelGrace(playerId);
  };

  const reasonFor = (action: GameAction): KickReason => {
    switch (action.type) {
      case "ban":
        return "banned";
      case "leave":
        return "left";
      default:
        return "kicked";
    }
  };

  let nextEntryId = Math.max(0, ...entries.map((entry) => entry.id)) + 1;

  // The only place state changes: validate, log, release removed seats,
  // publish locally, push to guests, save.
  const commit = (actorId: string, action: GameAction): ActionResult => {
    const previous = view.get().state;
    const result = applyAction(previous, actorId, action);
    if (!result.ok) return result;
    const next = result.value;

    const fresh = describeTransition(previous, next, actorId, action).map(
      (text): LogEntry => ({ id: nextEntryId++, at: scheduler.now(), text }),
    );
    const replace = action.type === "start";
    entries = replace ? fresh : [...entries, ...fresh].slice(-MAX_LOG_ENTRIES);

    for (const player of previous.players) {
      if (!next.players.some((other) => other.id === player.id)) {
        release(player.id, reasonFor(action));
      }
    }

    log.set(entries);
    publish(next);
    broadcastSync(fresh, replace);
    persist();
    return result;
  };

  // --- presence --------------------------------------------------------------
  const forfeit = (playerId: string): void => {
    graceTimers.delete(playerId);
    // still gone after the grace period: treat it as if they left
    if (offline.has(playerId)) commit(playerId, { type: "leave" });
  };

  const markOffline = (playerId: string): void => {
    if (playerId === host.playerId || offline.has(playerId)) return;
    offline.add(playerId);
    cancelGrace(playerId);
    graceTimers.set(
      playerId,
      scheduler.after(timing.graceMs, () => {
        forfeit(playerId);
      }),
    );
    publish();
    broadcastSync([], false);
    persist();
  };

  const handleDisconnect = (peer: PeerId): void => {
    const playerId = peerOf.get(peer);
    if (playerId === undefined) return;
    peerOf.delete(peer);
    lastHeard.delete(peer);
    // the player may already be back on a newer connection
    if (peerFor.get(playerId) !== peer) return;
    peerFor.delete(playerId);
    markOffline(playerId);
  };

  const bind = (peer: PeerId, playerId: string): void => {
    const previous = peerFor.get(playerId);
    if (previous !== undefined && previous !== peer) {
      peerOf.delete(previous);
      lastHeard.delete(previous);
    }
    peerOf.set(peer, playerId);
    peerFor.set(playerId, peer);
    lastHeard.set(peer, scheduler.now());
  };

  const welcome = (peer: PeerId, playerId: string): void => {
    sendTo(peer, {
      t: "welcome",
      v: PROTOCOL_VERSION,
      playerId,
      seq: ++seq,
      state: view.get().state,
      offline: [...offline],
      log: toWire(entries),
    });
  };

  // --- incoming messages -----------------------------------------------------
  const reject = (peer: PeerId, code: string, message: string): void => {
    sendTo(peer, { t: "error", code, message });
  };

  const handleJoin = (
    peer: PeerId,
    msg: Extract<ClientMessage, { t: "join" }>,
  ): void => {
    if (msg.v !== PROTOCOL_VERSION) {
      reject(
        peer,
        "version-mismatch",
        "This room runs a different game version",
      );
      return;
    }
    const boundTo = peerOf.get(peer);
    if (boundTo !== undefined && boundTo !== msg.playerId) {
      reject(peer, "already-joined", "This connection already has a seat");
      return;
    }

    const state = view.get().state;
    if (state.players.some((player) => player.id === msg.playerId)) {
      // an existing player coming back, possibly from a new connection
      if (secrets.get(msg.playerId) !== msg.secret) {
        reject(peer, "bad-secret", "That seat belongs to somebody else");
        return;
      }
      bind(peer, msg.playerId);
      const wasOffline = offline.delete(msg.playerId);
      cancelGrace(msg.playerId);
      welcome(peer, msg.playerId);
      if (wasOffline) {
        publish();
        // everyone else learns the player is back; the joiner just heard it
        const message: HostMessage = {
          t: "sync",
          seq: ++seq,
          state: view.get().state,
          offline: [...offline],
          entries: [],
          replace: false,
        };
        for (const other of peerOf.keys()) {
          if (other !== peer) sendTo(other, message);
        }
        persist();
      }
      return;
    }

    // a new player asks for a seat; the rules engine decides
    secrets.set(msg.playerId, msg.secret);
    const result = commit(msg.playerId, {
      type: "join",
      name: msg.name,
      color: msg.color,
    });
    if (!result.ok) {
      secrets.delete(msg.playerId);
      reject(peer, result.error.code, result.error.message);
      return;
    }
    bind(peer, msg.playerId);
    welcome(peer, msg.playerId);
    persist();
  };

  const handleAction = (peer: PeerId, action: GameAction): void => {
    const playerId = peerOf.get(peer);
    if (playerId === undefined) {
      reject(peer, "not-in-game", "Join the room first");
      return;
    }
    const result = commit(playerId, action);
    if (!result.ok) reject(peer, result.error.code, result.error.message);
  };

  const stopMessages = transport.onMessage((from, raw) => {
    if (closed) return;
    const parsed = parseClientMessage(raw);
    if (!parsed.ok) return;

    const msg = parsed.value;
    if (peerOf.has(from)) lastHeard.set(from, scheduler.now());

    switch (msg.t) {
      case "hello":
        sendTo(from, { t: "announce", v: PROTOCOL_VERSION });
        return;
      case "join":
        handleJoin(from, msg);
        return;
      case "action":
        handleAction(from, msg.action);
        return;
      case "hb":
        return;
    }
  });
  const stopJoins = transport.onPeerJoin((peer) => {
    if (!closed) sendTo(peer, { t: "announce", v: PROTOCOL_VERSION });
  });
  const stopLeaves = transport.onPeerLeave((peer) => {
    if (!closed) handleDisconnect(peer);
  });

  const stopHeartbeat = scheduler.every(timing.heartbeatMs, () => {
    const now = scheduler.now();
    for (const peer of [...peerOf.keys()]) {
      if (now - (lastHeard.get(peer) ?? now) > timing.timeoutMs) {
        handleDisconnect(peer);
      } else {
        sendTo(peer, { t: "hb" });
      }
    }
  });

  // A resumed room starts with every guest missing; each one gets the grace
  // period to reconnect before the seat is given up.
  for (const player of initial.players) markOffline(player.id);
  persist();

  const close = (): void => {
    if (closed) return;
    for (const peer of peerOf.keys())
      sendTo(peer, { t: "kicked", reason: "closed" });
    closed = true;
    stopMessages();
    stopJoins();
    stopLeaves();
    stopHeartbeat();
    for (const cancel of graceTimers.values()) cancel();
    graceTimers.clear();
    scheduler.after(CLOSE_DELAY_MS, () => {
      transport.close();
    });
    options.store?.clear();
    status.set({ kind: "closed", reason: "left" });
  };

  return {
    ok: true,
    value: {
      kind: "online",
      roomCode,
      view,
      log,
      status,
      notice,
      hotSeat: null,
      dispatch: (action) =>
        closed
          ? {
              ok: false,
              error: { code: "offline", message: "The room is closed" },
            }
          : commit(host.playerId, action),
      close,
    },
  };
}
