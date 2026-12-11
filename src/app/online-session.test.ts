import { describe, expect, it } from "vitest";

import { applyAction, createRoom, getCurrentPlayer } from "../core/game";
import { playing, unwrap } from "../core/test-helpers";
import { encode, PROTOCOL_VERSION } from "../net/protocol";
import { createMemoryRoomStore } from "./room-snapshot";
import type { Session } from "./session";
import { CODE, ROOM, createWorld } from "./test-world";
import type { TransportMode } from "./test-world";

const TIMING = { heartbeatMs: 1000, timeoutMs: 4000, graceMs: 10_000 };

const ids = (session: Session): string[] =>
  session.view.get().state.players.map((player) => player.id);

const MODES: TransportMode[] = ["memory", "trystero"];

for (const mode of MODES) {
  describe(`${mode}: joining a room`, () => {
    it("seats the guest and gives them the host's view", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const guest = await w.join("bo", "blue");

      expect(ids(host)).toEqual(["host", "id-bo"]);
      expect(guest.view.get().state).toEqual(host.view.get().state);
      expect(guest.view.get().viewerId).toBe("id-bo");
      expect(host.view.get().viewerId).toBe("host");
      expect(guest.kind).toBe("online");
      expect(guest.roomCode).toBe(CODE);
      expect(guest.status.get()).toEqual({ kind: "connected" });
    });

    it("keeps every guest in step with the host", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");
      const cy = await w.join("cy", "red");
      w.run();

      expect(ids(bo)).toEqual(["host", "id-bo", "id-cy"]);
      expect(cy.view.get().state).toEqual(host.view.get().state);
      expect(bo.view.get().state).toEqual(host.view.get().state);
    });

    it("explains why a join was refused", async () => {
      const w = createWorld(TIMING, mode);
      w.startHost();
      await w.join("bo", "blue");

      const taken = await w.tryJoin("cy", "blue");
      expect(taken).toMatchObject({
        ok: false,
        error: { code: "color-taken" },
      });
    });

    it("refuses a join when the room is full", async () => {
      const w = createWorld(TIMING, mode);
      w.startHost();
      await w.join("a", "blue");
      await w.join("b", "red");
      await w.join("c", "yellow");

      const late = await w.tryJoin("d", "blue");
      expect(late).toMatchObject({
        ok: false,
        error: { code: "room-full" },
      });
    });

    it("refuses a join once the game started", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      await w.join("bo", "blue");
      host.dispatch({ type: "start" });
      w.run();

      const late = await w.tryJoin("cy", "red");
      expect(late).toMatchObject({
        ok: false,
        error: { code: "wrong-phase" },
      });
    });

    it("gives up when nobody hosts the room", async () => {
      const w = createWorld(TIMING, mode);
      const pending = w.tryJoin("bo", "blue");
      w.run(21_000);
      const outcome = await pending;
      expect(outcome).toMatchObject({
        ok: false,
        error: { code: "room-not-found" },
      });
    });

    it("refuses a host running another protocol version", async () => {
      const w = createWorld(TIMING, mode);
      const fake = w.rawPeer("fake-host");
      fake.transport.onPeerJoin((peer) => {
        fake.transport.send(
          peer,
          encode({ t: "announce", v: PROTOCOL_VERSION + 1 }),
        );
      });
      const outcome = await w.tryJoin("bo", "blue");
      expect(outcome).toMatchObject({
        ok: false,
        error: { code: "version-mismatch" },
      });
    });

    it("tells a guest with another protocol version, from the host side", () => {
      const w = createWorld(TIMING, mode);
      w.startHost();
      const raw = w.rawPeer("old-client");
      w.net.flush();
      raw.transport.send(
        "host-peer",
        JSON.stringify({
          t: "join",
          v: PROTOCOL_VERSION + 1,
          playerId: "old",
          secret: "0123456789",
          name: "Old",
          color: "red",
        }),
      );
      w.run();
      expect(
        raw.received.some(
          (m) => m.t === "error" && m.code === "version-mismatch",
        ),
      ).toBe(true);
    });
  });

  describe(`${mode}: playing online`, () => {
    it("runs a turn from a guest through the host to everyone", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");
      host.dispatch({ type: "start" });
      w.run();
      expect(bo.view.get().state.phase).toBe("playing");

      expect(host.dispatch({ type: "commitTurn", cell: 0 }).ok).toBe(true);
      w.run();
      expect(getCurrentPlayer(bo.view.get().state)?.id).toBe("id-bo");

      expect(bo.dispatch({ type: "commitTurn", cell: 40 }).ok).toBe(true);
      w.run();
      expect(host.view.get().state.board[40]).toBe("blue");
      expect(host.view.get().state).toEqual(bo.view.get().state);
      expect(getCurrentPlayer(host.view.get().state)?.id).toBe("host");
    });

    it("rejects an illegal move on the guest without bothering the host", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");
      host.dispatch({ type: "start" });
      w.run();

      const result = bo.dispatch({ type: "commitTurn", cell: 4 });
      expect(result.ok).toBe(false);
      expect(!result.ok && result.error.code).toBe("not-your-turn");
      expect(w.net.pending).toBe(0);
    });

    it("lets the host's rules win when a guest bypasses its own checks", () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const raw = w.rawPeer("cheater");
      w.net.flush();
      raw.transport.send(
        "host-peer",
        JSON.stringify({
          t: "join",
          v: PROTOCOL_VERSION,
          playerId: "cheat",
          secret: "0123456789",
          name: "Cheat",
          color: "red",
        }),
      );
      w.run();
      const before = host.view.get().state;

      raw.transport.send(
        "host-peer",
        JSON.stringify({ t: "action", action: { type: "start" } }),
      );
      raw.transport.send(
        "host-peer",
        JSON.stringify({
          t: "action",
          action: { type: "kick", targetId: "host" },
        }),
      );
      w.run();

      expect(
        raw.received.filter((m) => m.t === "error").map((m) => m.code),
      ).toEqual(["not-host", "not-host"]);
      expect(host.view.get().state.phase).toBe(before.phase);
    });

    it("ignores actions from a connection that never joined", () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const raw = w.rawPeer("stranger");
      w.net.flush();
      const before = host.view.get().state;

      raw.transport.send(
        "host-peer",
        JSON.stringify({ t: "action", action: { type: "start" } }),
      );
      w.run();
      expect(
        raw.received.some((m) => m.t === "error" && m.code === "not-in-game"),
      ).toBe(true);
      expect(host.view.get().state).toBe(before);
    });

    it("survives garbage on the wire", () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const raw = w.rawPeer("noise");
      w.net.flush();
      for (const junk of ["", "{", "null", '{"t":1}', "x".repeat(300_000)]) {
        raw.transport.send("host-peer", junk);
      }
      w.run();
      expect(host.status.get()).toEqual({ kind: "connected" });
      expect(ids(host)).toEqual(["host"]);
    });

    it("shares the match log and starts it afresh for a new game", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");
      host.dispatch({ type: "start" });
      host.dispatch({ type: "commitTurn", cell: 0 });
      w.run();

      const texts = bo.log.get().map((entry) => entry.text);
      expect(texts).toEqual([
        "Game started",
        "Hana placed Green at Subgrid 1 (Top Left)",
      ]);
      expect(bo.log.get()).toEqual(host.log.get());

      bo.dispatch({ type: "leave" });
      w.run(500);
      host.dispatch({ type: "rematch" });
      w.run();
      expect(host.view.get().state.phase).toBe("lobby");
    });

    it("does not leak the guest's secret to peers that never announced as host", async () => {
      const w = createWorld(TIMING, mode);
      w.startHost();
      const bystander = w.rawPeer("bystander");
      await w.join("bo", "blue");
      w.run(3000);
      const joins = bystander.receivedAsHost.filter((m) => m.t === "join");
      expect(joins).toEqual([]);
    });

    it("ignores snapshots that do not come from the host", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");
      const fake = w.rawPeer("fake");
      w.net.flush();
      const before = bo.view.get();

      fake.transport.send(
        "peer-bo",
        encode({
          t: "sync",
          seq: 999,
          state: playing(2),
          offline: [],
          entries: [],
          replace: false,
        }),
      );
      w.run();
      expect(bo.view.get()).toBe(before);
      expect(bo.view.get().state).toEqual(host.view.get().state);
    });
  });

  // a hand-made host so a test controls exactly what the guest receives
  function fakeHost(w: ReturnType<typeof createWorld>) {
    const lobbyState = unwrap(
      applyAction(
        unwrap(
          createRoom({ hostId: "host", hostName: "Hana", hostColor: "green" }),
        ),
        "id-bo",
        { type: "join", name: "bo", color: "blue" },
      ),
    );
    const startedState = unwrap(
      applyAction(lobbyState, "host", { type: "start" }),
    );
    const raw = w.rawPeer("fake-host-peer");
    const send = (message: Parameters<typeof encode>[0]) => {
      raw.transport.send("peer-bo", encode(message));
    };
    const welcome = (seq: number): void => {
      send({
        t: "welcome",
        v: PROTOCOL_VERSION,
        playerId: "id-bo",
        seq,
        state: lobbyState,
        offline: [],
        log: [],
      });
    };
    const sync = (seq: number, state: typeof lobbyState): void => {
      send({ t: "sync", seq, state, offline: [], entries: [], replace: false });
    };
    return { raw, lobbyState, startedState, send, welcome, sync };
  }

  describe(`${mode}: message ordering and trust`, () => {
    it("ignores snapshots that arrive late or twice", async () => {
      const w = createWorld(TIMING, mode);
      const fake = fakeHost(w);
      fake.raw.transport.onPeerJoin((peer) => {
        fake.raw.transport.send(
          peer,
          encode({ t: "announce", v: PROTOCOL_VERSION }),
        );
      });
      fake.raw.transport.onMessage((_from, data) => {
        if (data.includes('"t":"join"')) fake.welcome(5);
      });

      const outcome = await w.tryJoin("bo", "blue");
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) return;
      const guest = outcome.value;

      fake.sync(6, fake.startedState);
      w.run();
      expect(guest.view.get().state.phase).toBe("playing");

      // an older snapshot overtaken on the way, and a repeat of the latest one
      fake.sync(4, fake.lobbyState);
      fake.sync(6, fake.lobbyState);
      w.run();
      expect(guest.view.get().state.phase).toBe("playing");

      fake.sync(7, fake.lobbyState);
      w.run();
      expect(guest.view.get().state.phase).toBe("lobby");
    });

    it("does not accept a welcome from a peer it never asked", async () => {
      const w = createWorld(TIMING, mode);
      const fake = fakeHost(w);
      // never announces, just pushes a welcome at whoever shows up
      fake.raw.transport.onPeerJoin(() => {
        fake.welcome(1);
      });

      const pending = w.tryJoin("bo", "blue");
      w.run(21_000);
      const outcome = await pending;
      expect(outcome).toMatchObject({
        ok: false,
        error: { code: "room-not-found" },
      });
    });
  });

  describe(`${mode}: leaving and removal`, () => {
    it("frees the seat at once when a guest leaves", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");

      bo.close();
      w.run(500);
      expect(ids(host)).toEqual(["host"]);
      expect(bo.status.get()).toEqual({ kind: "closed", reason: "left" });
    });

    it("removes a kicked guest, who can rejoin", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");

      host.dispatch({ type: "kick", targetId: "id-bo" });
      w.run();
      expect(bo.status.get()).toEqual({ kind: "closed", reason: "kicked" });
      expect(ids(host)).toEqual(["host"]);

      const again = await w.tryJoin("bo2", "blue");
      expect(again.ok).toBe(true);
    });

    it("bans a guest for good", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");

      host.dispatch({ type: "ban", targetId: "id-bo" });
      w.run();
      expect(bo.status.get()).toEqual({ kind: "closed", reason: "banned" });

      const retry = await w.tryJoin("bo", "blue", "peer-bo-again");
      expect(retry).toMatchObject({
        ok: false,
        error: { code: "banned" },
      });
    });

    it("tells guests when the host closes the room", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");

      host.close();
      w.run(500);
      expect(bo.status.get()).toEqual({
        kind: "closed",
        reason: "room-closed",
      });
      expect(host.status.get()).toEqual({ kind: "closed", reason: "left" });
      expect(host.dispatch({ type: "start" }).ok).toBe(false);
    });
  });

  describe(`${mode}: connection drops`, () => {
    it("keeps the seat and welcomes the guest back within the grace period", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");
      const cy = await w.join("cy", "red");
      w.run();
      const versionBefore = host.view.get().state.version;

      w.net.disconnect("peer-bo");
      w.run(1000);
      expect(host.view.get().offlineIds).toEqual(["id-bo"]);
      expect(cy.view.get().offlineIds).toEqual(["id-bo"]);
      expect(bo.status.get().kind).toBe("reconnecting");
      expect(ids(host)).toContain("id-bo");

      w.run(5000);
      w.net.reconnect("peer-bo");
      w.run(1000);

      expect(bo.status.get()).toEqual({ kind: "connected" });
      expect(host.view.get().offlineIds).toEqual([]);
      expect(cy.view.get().offlineIds).toEqual([]);
      expect(host.view.get().state.version).toBe(versionBefore);
      expect(bo.view.get().state).toEqual(host.view.get().state);
    });

    it("gives the seat up after the grace period, passing the turn on", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");
      await w.join("cy", "red");
      host.dispatch({ type: "start" });
      host.dispatch({ type: "commitTurn", cell: 0 });
      w.run();
      expect(getCurrentPlayer(host.view.get().state)?.id).toBe("id-bo");

      w.net.disconnect("peer-bo");
      w.run(9000);
      expect(ids(host)).toContain("id-bo");
      w.run(2000);

      expect(ids(host)).toEqual(["host", "id-cy"]);
      expect(getCurrentPlayer(host.view.get().state)?.id).toBe("id-cy");
      expect(host.view.get().offlineIds).toEqual([]);
      expect(bo.status.get().kind).toBe("reconnecting");
    });

    it("closes a late guest's session when the game already moved on", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");
      await w.join("cy", "red");
      host.dispatch({ type: "start" });
      w.run();

      w.net.disconnect("peer-bo");
      w.run(12_000);
      w.net.reconnect("peer-bo");
      w.run(1000);
      expect(bo.status.get()).toEqual({ kind: "closed", reason: "kicked" });
    });

    it("notices a silent connection loss through missing heartbeats", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");
      w.run();

      w.net.mute("peer-bo", true);
      w.run(3000);
      expect(host.view.get().offlineIds).toEqual([]);
      w.run(3000);
      expect(host.view.get().offlineIds).toEqual(["id-bo"]);
      expect(bo.status.get().kind).toBe("reconnecting");

      w.net.mute("peer-bo", false);
      w.run(3000);
      expect(bo.status.get()).toEqual({ kind: "connected" });
      expect(host.view.get().offlineIds).toEqual([]);
    });

    it("does not drop anybody while heartbeats keep flowing", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      const bo = await w.join("bo", "blue");
      w.run(120_000);
      expect(host.view.get().offlineIds).toEqual([]);
      expect(bo.status.get()).toEqual({ kind: "connected" });
    });

    it("gives up on a host that never comes back", async () => {
      const w = createWorld(TIMING, mode);
      w.startHost();
      const bo = await w.join("bo", "blue");

      w.net.disconnect("host-peer");
      w.run(14_000);
      expect(bo.status.get().kind).toBe("reconnecting");
      w.run(2000);
      expect(bo.status.get()).toEqual({ kind: "closed", reason: "host-lost" });
    });

    it("refuses to give a seat to somebody who does not know the secret", async () => {
      const w = createWorld(TIMING, mode);
      const host = w.startHost();
      await w.join("bo", "blue");
      const thief = w.rawPeer("thief");
      w.net.flush();

      thief.transport.send(
        "host-peer",
        JSON.stringify({
          t: "join",
          v: PROTOCOL_VERSION,
          playerId: "id-bo",
          secret: "not-the-secret",
          name: "Bo",
          color: "blue",
        }),
      );
      w.run();
      expect(
        thief.received.some((m) => m.t === "error" && m.code === "bad-secret"),
      ).toBe(true);
      expect(host.view.get().offlineIds).toEqual([]);
    });
  });

  describe(`${mode}: resuming a room after the host's tab died`, () => {
    it("restores the game and lets guests take their seats back", async () => {
      const w = createWorld(TIMING, mode);
      const store = createMemoryRoomStore();
      const host = w.startHost({ store });
      const bo = await w.join("bo", "blue");
      const cy = await w.join("cy", "red");
      host.dispatch({ type: "start" });
      host.dispatch({ type: "commitTurn", cell: 0 });
      w.run();
      const stateBefore = host.view.get().state;

      // the tab dies without a goodbye; only what was saved survives
      const saved = store.load();
      w.net.disconnect("host-peer");
      w.run(1000);
      expect(bo.status.get().kind).toBe("reconnecting");

      const revived = w.startHost(
        saved ? { restore: saved, store: createMemoryRoomStore() } : {},
        "host-peer-2",
      );
      w.run(2000);

      expect(bo.status.get()).toEqual({ kind: "connected" });
      expect(cy.status.get()).toEqual({ kind: "connected" });
      expect(revived.view.get().state.board).toEqual(stateBefore.board);
      expect(revived.view.get().state.players).toEqual(stateBefore.players);
      expect(revived.view.get().offlineIds).toEqual([]);
      expect(bo.log.get().map((entry) => entry.text)).toEqual(
        host.log.get().map((entry) => entry.text),
      );

      // and play carries on
      expect(revived.dispatch({ type: "commitTurn", cell: 0 }).ok).toBe(false);
      expect(bo.dispatch({ type: "commitTurn", cell: 40 }).ok).toBe(true);
      w.run();
      expect(revived.view.get().state.board[40]).toBe("blue");
    });

    it("removes guests who never come back", async () => {
      const w = createWorld(TIMING, mode);
      const store = createMemoryRoomStore();
      const host = w.startHost({ store });
      await w.join("bo", "blue");
      w.run();

      // both tabs die: the host's and the guest's
      const saved = store.load();
      w.net.disconnect("host-peer");
      w.net.disconnect("peer-bo");
      w.run(500);
      expect(host.view.get().state.players).toHaveLength(2);

      const revived = w.startHost(
        saved ? { restore: saved } : {},
        "host-peer-2",
      );
      expect(revived.view.get().offlineIds).toEqual(["id-bo"]);

      w.run(11_000);
      expect(ids(revived)).toEqual(["host"]);
    });

    it("refuses a snapshot that belongs to another room or host", () => {
      const w = createWorld(TIMING, mode);
      const store = createMemoryRoomStore();
      w.startHost({ store });
      const saved = store.load();
      expect(saved).not.toBeNull();
      if (!saved) return;

      const other = createWorld(TIMING, mode);
      const wrongRoom = { ...saved, roomCode: "ZZZZ" };
      expect(other.startHostResult({ restore: wrongRoom }).ok).toBe(false);

      const wrongHost = {
        ...saved,
        state: { ...saved.state, hostId: "someone" },
      };
      expect(
        createWorld(TIMING, mode).startHostResult({ restore: wrongHost }).ok,
      ).toBe(false);
    });

    it("saves after every change and forgets the room when it is closed", async () => {
      const w = createWorld(TIMING, mode);
      const store = createMemoryRoomStore();
      const host = w.startHost({ store });
      expect(store.load()?.roomCode).toBe(CODE);

      await w.join("bo", "blue");
      expect(store.load()?.state.players).toHaveLength(2);
      expect(Object.keys(store.load()?.secrets ?? {})).toEqual(["id-bo"]);

      host.close();
      expect(store.load()).toBeNull();
    });
  });

  describe(`${mode}: room identity`, () => {
    it("uses a namespaced room id", () => {
      expect(ROOM).toBe("five-in-a-row/v1/ABCD");
    });
  });
}
