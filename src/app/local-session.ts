import { applyAction, createRoom } from "../core/game";
import type { ActionResult } from "../core/game";
import type {
  GameAction,
  GameRules,
  GameState,
  Result,
} from "../core/game-types";
import type { PlayerColor } from "../core/types";
import { describeTransition } from "./match-log";
import type { NetError } from "../net/protocol";
import type { LogEntry, Session, SessionStatus, SessionView } from "./session";
import { createStore } from "./store";

const HOST_ID = "p1";

export interface LocalSessionOptions {
  readonly hostName: string;
  readonly hostColor: PlayerColor;
  readonly rules?: Partial<GameRules>;
  readonly now?: () => number;
}

// While a game runs the device belongs to whoever's turn it is; otherwise the
// host (who runs the lobby) holds it.
function viewerFor(state: GameState): string {
  return state.phase === "playing" && state.currentPlayerId !== null
    ? state.currentPlayerId
    : state.hostId;
}

const NOBODY_OFFLINE: readonly string[] = [];

function toView(state: GameState): SessionView {
  return { state, viewerId: viewerFor(state), offlineIds: NOBODY_OFFLINE };
}

// Hot-seat game: everything lives in memory and one device plays every seat.
export function createLocalSession(
  options: LocalSessionOptions,
): Result<Session> {
  const created = createRoom({
    hostId: HOST_ID,
    hostName: options.hostName,
    hostColor: options.hostColor,
    ...(options.rules ? { rules: options.rules } : {}),
  });
  if (!created.ok) return created;

  const now = options.now ?? Date.now;
  const view = createStore<SessionView>(toView(created.value));
  const log = createStore<readonly LogEntry[]>([]);
  const status = createStore<SessionStatus>({ kind: "connected" });
  const notice = createStore<NetError | null>(null);
  let nextEntryId = 1;
  let nextSeat = 2;

  const perform = (actorId: string, action: GameAction): ActionResult => {
    const previous = view.get().state;
    const result = applyAction(previous, actorId, action);
    if (!result.ok) return result;

    const lines = describeTransition(previous, result.value, actorId, action);
    const entries = lines.map((text) => ({
      id: nextEntryId++,
      at: now(),
      text,
    }));
    // every new game starts with a clean log
    log.update((old) =>
      action.type === "start" ? entries : [...old, ...entries],
    );
    view.set(toView(result.value));
    return result;
  };

  return {
    ok: true,
    value: {
      kind: "local",
      roomCode: null,
      view,
      log,
      status,
      notice,
      hotSeat: {
        addPlayer: (name, color) => {
          const result = perform(`p${nextSeat}`, { type: "join", name, color });
          if (result.ok) nextSeat++;
          return result;
        },
      },
      dispatch: (action) => perform(view.get().viewerId, action),
      close: () => undefined,
    },
  };
}
