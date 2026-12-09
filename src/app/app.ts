import type { Result } from "../core/game-types";
import type { PlayerColor } from "../core/types";
import { claimRoom } from "../net/claim-room";
import { connectToRoom } from "./guest-session";
import { createHostSession } from "./host-session";
import { createLocalSession } from "./local-session";
import { createRouter } from "./router";
import type { Router, RouterHost } from "./router";
import { LANDING, normalizeRoomCode } from "./routes";
import { describeCloseReason } from "./messages";
import type { GuestIdentityStore } from "./guest-identity";
import type { RoomStore } from "./room-snapshot";
import type { Session } from "./session";
import { createStore } from "./store";
import type { ReadonlyStore } from "./store";
import type { Outcome } from "../net/protocol";
import { randomToken, roomIdFor } from "../net/room-code";
import type { Scheduler } from "../net/scheduler";
import type { TransportFactory } from "../net/transport";

export interface AppDeps {
  readonly createTransport: TransportFactory;
  readonly scheduler: Scheduler;
  // the room this browser hosts, kept so a refreshed tab can resume it
  readonly hostStore: RoomStore;
  // the seat this browser holds in somebody else's room
  readonly guestStore: GuestIdentityStore;
  readonly randomId?: () => string;
}

// A room this browser can go back to after a refresh or a crash.
export interface SavedRoom {
  readonly kind: "host" | "guest";
  readonly roomCode: string;
}

// Everything the UI may do to the application as a whole.
export interface App {
  readonly router: Router;
  readonly session: ReadonlyStore<Session | null>;
  // why the last session ended, shown once on the landing screen
  readonly notice: ReadonlyStore<string | null>;
  savedRoom(): SavedRoom | null;
  startLocalRoom(name: string, color: PlayerColor): Result<Session>;
  createOnlineRoom(name: string, color: PlayerColor): Promise<Outcome<Session>>;
  joinOnlineRoom(
    code: string,
    name: string,
    color: PlayerColor,
  ): Promise<Outcome<Session>>;
  resumeSavedRoom(): Promise<Outcome<Session>>;
  forgetSavedRoom(): void;
  dismissNotice(): void;
  leave(): void;
}

type Role = "local" | "host" | "guest";

export function createApp(host: RouterHost, deps: AppDeps): App {
  const router = createRouter(host);
  const session = createStore<Session | null>(null);
  const notice = createStore<string | null>(null);
  const randomId = deps.randomId ?? randomToken;
  let role: Role = "local";

  // Makes a session the current one and watches it: when it ends by itself
  // (kicked, host gone, room closed) the user lands home with an explanation.
  const adopt = (next: Session, nextRole: Role): void => {
    session.get()?.close();
    role = nextRole;
    notice.set(null);
    session.set(next);

    const stop = next.status.subscribe((status) => {
      if (status.kind !== "closed") return;
      stop();
      if (session.get() !== next) return;
      if (role === "guest") deps.guestStore.clear();
      notice.set(describeCloseReason(status.reason));
      session.set(null);
      router.replace(LANDING);
    });
  };

  const joinOnlineRoom: App["joinOnlineRoom"] = async (code, name, color) => {
    const roomCode = normalizeRoomCode(code);
    if (roomCode === null) {
      return {
        ok: false,
        error: { code: "room-not-found", message: "That is not a room code" },
      };
    }

    // reuse the seat from an earlier visit to this room, if there is one
    const saved = deps.guestStore.load();
    const identity =
      saved?.roomCode === roomCode
        ? { playerId: saved.playerId, secret: saved.secret }
        : { playerId: randomId(), secret: randomId() };

    const outcome = await connectToRoom({
      transport: deps.createTransport(roomIdFor(roomCode)),
      scheduler: deps.scheduler,
      roomCode,
      identity: { ...identity, name, color },
    });

    if (!outcome.ok) {
      if (outcome.error.code === "room-not-found") deps.guestStore.clear();
      return outcome;
    }
    deps.guestStore.save({ v: 1, roomCode, ...identity, name, color });
    adopt(outcome.value, "guest");
    return outcome;
  };

  const createOnlineRoom: App["createOnlineRoom"] = async (name, color) => {
    const claimed = await claimRoom({
      createTransport: deps.createTransport,
      scheduler: deps.scheduler,
    });
    if (!claimed.ok) return claimed;

    const { code, transport } = claimed.value;
    const created = createHostSession({
      transport,
      scheduler: deps.scheduler,
      roomCode: code,
      host: { playerId: randomId(), name, color },
      store: deps.hostStore,
    });
    if (!created.ok) {
      transport.close();
      return { ok: false, error: created.error };
    }
    adopt(created.value, "host");
    return { ok: true, value: created.value };
  };

  const resumeHost = (): Promise<Outcome<Session>> => {
    const saved = deps.hostStore.load();
    const me = saved?.state.players.find(
      (player) => player.id === saved.state.hostId,
    );
    if (!saved || !me) {
      deps.hostStore.clear();
      return Promise.resolve({
        ok: false,
        error: { code: "room-not-found", message: "Nothing to resume" },
      });
    }

    const transport = deps.createTransport(roomIdFor(saved.roomCode));
    const created = createHostSession({
      transport,
      scheduler: deps.scheduler,
      roomCode: saved.roomCode,
      host: { playerId: saved.state.hostId, name: me.name, color: me.color },
      restore: saved,
      store: deps.hostStore,
    });
    if (!created.ok) {
      transport.close();
      deps.hostStore.clear();
      return Promise.resolve({ ok: false, error: created.error });
    }
    adopt(created.value, "host");
    return Promise.resolve({ ok: true, value: created.value });
  };

  return {
    router,
    session,
    notice,
    savedRoom: () => {
      const hosted = deps.hostStore.load();
      if (hosted) return { kind: "host", roomCode: hosted.roomCode };
      const seat = deps.guestStore.load();
      return seat ? { kind: "guest", roomCode: seat.roomCode } : null;
    },
    startLocalRoom: (name, color) => {
      const created = createLocalSession({ hostName: name, hostColor: color });
      if (created.ok) adopt(created.value, "local");
      return created;
    },
    createOnlineRoom,
    joinOnlineRoom,
    resumeSavedRoom: () => {
      if (deps.hostStore.load()) return resumeHost();
      const seat = deps.guestStore.load();
      if (seat) return joinOnlineRoom(seat.roomCode, seat.name, seat.color);
      return Promise.resolve({
        ok: false,
        error: { code: "room-not-found", message: "Nothing to resume" },
      });
    },
    forgetSavedRoom: () => {
      deps.hostStore.clear();
      deps.guestStore.clear();
    },
    dismissNotice: () => {
      notice.set(null);
    },
    leave: () => {
      const current = session.get();
      session.set(null);
      // a host closing its room also deletes the saved copy
      current?.close();
      if (role === "guest") deps.guestStore.clear();
      role = "local";
      router.replace(LANDING);
    },
  };
}
