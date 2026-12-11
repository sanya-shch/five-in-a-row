import { describe, expect, it } from "vitest";

import { createLocalSession } from "./local-session";
import type { Session } from "./session";

function open(): Session {
  const created = createLocalSession({
    hostName: "Ann",
    hostColor: "green",
    now: () => 1000,
  });
  if (!created.ok) throw new Error(created.error.message);
  return created.value;
}

function addGuests(session: Session): void {
  session.hotSeat?.addPlayer("Bo", "blue");
  session.hotSeat?.addPlayer("Cy", "red");
}

describe("createLocalSession", () => {
  it("opens a lobby with the host as viewer", () => {
    const { state, viewerId } = open().view.get();
    expect(state.phase).toBe("lobby");
    expect(viewerId).toBe(state.hostId);
  });

  it("refuses an invalid host name", () => {
    const created = createLocalSession({ hostName: " ", hostColor: "green" });
    expect(created.ok).toBe(false);
  });

  it("seats extra players on the same device", () => {
    const session = open();
    addGuests(session);
    expect(session.view.get().state.players.map((p) => p.name)).toEqual([
      "Ann",
      "Bo",
      "Cy",
    ]);
  });

  it("reports why a player could not be added", () => {
    const session = open();
    const result = session.hotSeat?.addPlayer("Bo", "green");
    expect(result?.ok).toBe(false);
    expect(session.view.get().state.players).toHaveLength(1);
  });

  it("hands the device to whoever's turn it is", () => {
    const session = open();
    addGuests(session);
    session.dispatch({ type: "start" });
    expect(session.view.get().viewerId).toBe("p1");

    session.dispatch({ type: "commitTurn", cell: 0 });
    expect(session.view.get().viewerId).toBe("p2");
    session.dispatch({ type: "commitTurn", cell: 1 });
    expect(session.view.get().viewerId).toBe("p3");
  });

  it("returns the device to the host when the game ends", () => {
    const session = open();
    session.hotSeat?.addPlayer("Bo", "blue");
    session.dispatch({ type: "start" });
    // the guest's seat is the only other one, so the host's turn comes first
    session.dispatch({ type: "kick", targetId: "p2" });
    const { state, viewerId } = session.view.get();
    expect(state.phase).toBe("finished");
    expect(viewerId).toBe(state.hostId);
  });

  it("keeps a timestamped match log that restarts with each game", () => {
    const session = open();
    addGuests(session);
    expect(session.log.get()).toHaveLength(0);

    session.dispatch({ type: "start" });
    session.dispatch({ type: "commitTurn", cell: 0 });
    expect(session.log.get().map((entry) => entry.text)).toEqual([
      "Game started",
      "Ann placed Green at Subgrid 1 (Top Left)",
    ]);
    expect(session.log.get()[0]?.at).toBe(1000);

    // p2 holds the device now; leaving hands the game to the host's side
    session.dispatch({ type: "leave" });
    session.dispatch({ type: "leave" });
    expect(session.view.get().state.phase).toBe("finished");

    session.dispatch({ type: "rematch" });
    session.hotSeat?.addPlayer("Di", "yellow");
    session.dispatch({ type: "start" });
    expect(session.log.get().map((entry) => entry.text)).toEqual([
      "Game started",
    ]);
  });

  it("gives every log entry a unique id", () => {
    const session = open();
    addGuests(session);
    session.dispatch({ type: "start" });
    session.dispatch({ type: "commitTurn", cell: 0 });
    const ids = session.log.get().map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("changes nothing when an action is rejected", () => {
    const session = open();
    const before = session.view.get();
    const result = session.dispatch({ type: "commitTurn", cell: 0 });
    expect(result.ok).toBe(false);
    expect(session.view.get()).toBe(before);
    expect(session.log.get()).toHaveLength(0);
  });
});
