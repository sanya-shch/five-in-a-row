import { describe, expect, it } from "vitest";

import { createManualScheduler } from "../net/manual-scheduler";
import { createMemoryNetwork } from "../net/memory-transport";
import type { PeerId } from "../net/transport";
import { createApp } from "./app";
import type { App, AppDeps } from "./app";
import { createMemoryGuestStore } from "./guest-identity";
import { createMemoryRoomStore } from "./room-snapshot";
import type { RouterHost } from "./router";
import type { Session } from "./session";

const noopHost = (): RouterHost => ({
  location: { hash: "" },
  history: { replaceState: () => undefined },
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
});

// Several "browsers" share one internet and one clock.
function setup() {
  const net = createMemoryNetwork();
  const clock = createManualScheduler();
  let peerCounter = 0;
  let browserCount = 0;
  const created: PeerId[] = [];

  const browser = (stores?: Pick<AppDeps, "hostStore" | "guestStore">) => {
    const deps: AppDeps = {
      createTransport: (roomId) => {
        const id = `peer-${peerCounter++}`;
        created.push(id);
        return net.connect(roomId, id);
      },
      scheduler: clock,
      hostStore: stores?.hostStore ?? createMemoryRoomStore(),
      guestStore: stores?.guestStore ?? createMemoryGuestStore(),
      randomId: (() => {
        const browserNumber = browserCount++;
        let n = 0;
        return () => `id-b${browserNumber}-${n++}-padding-0123`;
      })(),
    };
    return { app: createApp(noopHost(), deps), deps };
  };

  // lets awaits, deliveries and timers run in turns until things settle
  const drive = async (ms = 0, rounds = 6): Promise<void> => {
    for (let round = 0; round < rounds; round++) {
      await Promise.resolve();
      await Promise.resolve();
      net.flush();
      if (ms > 0) clock.advance(ms / rounds);
      net.flush();
    }
  };

  const mustHaveSession = (app: App): Session => {
    const current = app.session.get();
    if (!current) throw new Error("no session");
    return current;
  };

  return { net, clock, browser, drive, created, mustHaveSession };
}

async function hostRoom(
  w: ReturnType<typeof setup>,
  app: App,
): Promise<Session> {
  const pending = app.createOnlineRoom("Hana", "green");
  await w.drive(4000);
  const outcome = await pending;
  if (!outcome.ok) throw new Error(outcome.error.code);
  return outcome.value;
}

async function joinRoom(
  w: ReturnType<typeof setup>,
  app: App,
  code: string,
  name = "Bo",
  color: "blue" | "red" | "yellow" = "blue",
): Promise<Session> {
  const pending = app.joinOnlineRoom(code, name, color);
  await w.drive(0);
  const outcome = await pending;
  if (!outcome.ok) throw new Error(outcome.error.code);
  return outcome.value;
}

describe("creating and joining online rooms", () => {
  it("hosts a room under a fresh code and saves it", async () => {
    const w = setup();
    const { app, deps } = w.browser();
    const session = await hostRoom(w, app);

    expect(session.kind).toBe("online");
    expect(session.roomCode).toMatch(/^[A-Z2-9]{4}$/);
    expect(app.session.get()).toBe(session);
    expect(deps.hostStore.load()?.roomCode).toBe(session.roomCode);
    expect(app.savedRoom()).toEqual({
      kind: "host",
      roomCode: session.roomCode,
    });
  });

  it("lets a second browser join with the code, in any letter case", async () => {
    const w = setup();
    const host = w.browser();
    const guest = w.browser();
    const hosted = await hostRoom(w, host.app);

    const joined = await joinRoom(
      w,
      guest.app,
      (hosted.roomCode ?? "").toLowerCase(),
    );
    expect(joined.view.get().state.players.map((p) => p.name)).toEqual([
      "Hana",
      "Bo",
    ]);
    expect(hosted.view.get().state.players).toHaveLength(2);
    expect(guest.deps.guestStore.load()?.roomCode).toBe(hosted.roomCode);
    expect(guest.app.savedRoom()?.kind).toBe("guest");
  });

  it("reports an unknown code as not found and keeps nothing saved", async () => {
    const w = setup();
    const { app, deps } = w.browser();
    const pending = app.joinOnlineRoom("ZZZZ", "Bo", "blue");
    await w.drive(25_000, 25);
    const outcome = await pending;
    expect(outcome).toMatchObject({
      ok: false,
      error: { code: "room-not-found" },
    });
    expect(app.session.get()).toBeNull();
    expect(deps.guestStore.load()).toBeNull();
  });

  it("rejects something that is not a room code at once", async () => {
    const w = setup();
    const outcome = await w.browser().app.joinOnlineRoom("!!", "Bo", "blue");
    expect(outcome).toMatchObject({
      ok: false,
      error: { code: "room-not-found" },
    });
  });

  it("shows why a join was refused and saves no seat", async () => {
    const w = setup();
    const host = w.browser();
    const guest = w.browser();
    const hosted = await hostRoom(w, host.app);

    const pending = guest.app.joinOnlineRoom(
      hosted.roomCode ?? "",
      "Bo",
      "green",
    );
    await w.drive(0);
    const outcome = await pending;
    expect(outcome).toMatchObject({
      ok: false,
      error: { code: "color-taken" },
    });
    expect(guest.deps.guestStore.load()).toBeNull();
  });

  it("still starts a local hot-seat game", () => {
    const w = setup();
    const { app } = w.browser();
    const result = app.startLocalRoom("Ann", "green");
    expect(result.ok).toBe(true);
    expect(app.session.get()?.kind).toBe("local");
    expect(app.savedRoom()).toBeNull();
  });
});

describe("leaving and being removed", () => {
  it("clears the saved room when the host leaves", async () => {
    const w = setup();
    const { app, deps } = w.browser();
    await hostRoom(w, app);

    app.leave();
    expect(app.session.get()).toBeNull();
    expect(deps.hostStore.load()).toBeNull();
    expect(app.savedRoom()).toBeNull();
  });

  it("tells guests the room was closed and forgets their seat", async () => {
    const w = setup();
    const host = w.browser();
    const guest = w.browser();
    const hosted = await hostRoom(w, host.app);
    await joinRoom(w, guest.app, hosted.roomCode ?? "");

    host.app.leave();
    await w.drive(500);
    expect(guest.app.session.get()).toBeNull();
    expect(guest.app.notice.get()).toBe("The host closed the room.");
    expect(guest.deps.guestStore.load()).toBeNull();
  });

  it("tells a kicked guest why, and the notice can be dismissed", async () => {
    const w = setup();
    const host = w.browser();
    const guest = w.browser();
    const hosted = await hostRoom(w, host.app);
    const seat = await joinRoom(w, guest.app, hosted.roomCode ?? "");

    hosted.dispatch({ type: "kick", targetId: seat.view.get().viewerId });
    await w.drive(0);
    expect(guest.app.session.get()).toBeNull();
    expect(guest.app.notice.get()).toBe("The host removed you from the room.");
    guest.app.dismissNotice();
    expect(guest.app.notice.get()).toBeNull();
  });

  it("frees the seat quietly when a guest leaves", async () => {
    const w = setup();
    const host = w.browser();
    const guest = w.browser();
    const hosted = await hostRoom(w, host.app);
    await joinRoom(w, guest.app, hosted.roomCode ?? "");

    guest.app.leave();
    await w.drive(500);
    expect(hosted.view.get().state.players).toHaveLength(1);
    expect(guest.app.notice.get()).toBeNull();
    expect(guest.deps.guestStore.load()).toBeNull();
  });

  it("closes the previous session when another one starts", async () => {
    const w = setup();
    const { app } = w.browser();
    const first = await hostRoom(w, app);
    await hostRoom(w, app);
    expect(first.status.get()).toEqual({ kind: "closed", reason: "left" });
  });
});

describe("resuming after a refresh", () => {
  it("brings a guest back to the same seat", async () => {
    const w = setup();
    const host = w.browser();
    const guest = w.browser();
    const hosted = await hostRoom(w, host.app);
    const seat = await joinRoom(w, guest.app, hosted.roomCode ?? "");
    const seatId = seat.view.get().viewerId;

    // the tab is gone, the stored seat remains
    w.net.disconnect(w.created[w.created.length - 1] ?? "");
    await w.drive(1000);
    expect(hosted.view.get().offlineIds).toEqual([seatId]);

    const reloaded = w.browser({
      hostStore: guest.deps.hostStore,
      guestStore: guest.deps.guestStore,
    });
    expect(reloaded.app.savedRoom()).toEqual({
      kind: "guest",
      roomCode: hosted.roomCode,
    });
    const pending = reloaded.app.resumeSavedRoom();
    await w.drive(0);
    const outcome = await pending;

    expect(outcome.ok).toBe(true);
    expect(hosted.view.get().state.players).toHaveLength(2);
    expect(hosted.view.get().offlineIds).toEqual([]);
    expect(reloaded.app.session.get()?.view.get().viewerId).toBe(seatId);
  });

  it("brings a host back to a running game", async () => {
    const w = setup();
    const host = w.browser();
    const guest = w.browser();
    const hosted = await hostRoom(w, host.app);
    const seat = await joinRoom(w, guest.app, hosted.roomCode ?? "");
    hosted.dispatch({ type: "start" });
    hosted.dispatch({ type: "commitTurn", cell: 0 });
    await w.drive(0);
    const boardBefore = hosted.view.get().state.board;

    // the host's tab dies; its saved room and the guest survive
    // peer-0 is the host's connection, peer-1 the guest's
    w.net.disconnect("peer-0");
    await w.drive(1000);
    expect(seat.status.get().kind).toBe("reconnecting");

    const reloaded = w.browser({
      hostStore: host.deps.hostStore,
      guestStore: createMemoryGuestStore(),
    });
    expect(reloaded.app.savedRoom()).toEqual({
      kind: "host",
      roomCode: hosted.roomCode,
    });
    const pending = reloaded.app.resumeSavedRoom();
    await w.drive(2000);
    const outcome = await pending;

    expect(outcome.ok).toBe(true);
    expect(seat.status.get()).toEqual({ kind: "connected" });
    const revived = reloaded.app.session.get();
    expect(revived?.view.get().state.board).toEqual(boardBefore);
    expect(revived?.view.get().state.phase).toBe("playing");
  });

  it("forgets a room that cannot be resumed", async () => {
    const w = setup();
    const { app, deps } = w.browser();
    const outcome = await app.resumeSavedRoom();
    expect(outcome.ok).toBe(false);
    expect(deps.hostStore.load()).toBeNull();
  });

  it("can drop a saved room on request", async () => {
    const w = setup();
    const { app, deps } = w.browser();
    await hostRoom(w, app);
    expect(app.savedRoom()).not.toBeNull();
    deps.hostStore.save(deps.hostStore.load() ?? (undefined as never));
    app.forgetSavedRoom();
    expect(app.savedRoom()).toBeNull();
  });
});
