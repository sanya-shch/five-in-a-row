import {
  createEmptyBoard,
  getCell,
  hasEmptySubgrid,
  isBoardFull,
  isCellIndex,
  isSubgridIndex,
  placeToken,
  rotateSubgrid,
} from "./board";
import {
  DEFAULT_RULES,
  MAX_PLAYERS,
  MIN_PLAYERS,
  isPlayerId,
  normalizeName,
} from "./game-types";
import type {
  GameAction,
  GameErrorCode,
  GameOutcome,
  GameRules,
  GameState,
  Player,
  Result,
  Rotation,
} from "./game-types";
import { isRotationDirection } from "./types";
import type { Board, PlayerColor } from "./types";
import { findWinningLines, winningColors } from "./win";

export type ActionResult = Result<GameState>;

type Failure = Extract<Result<never>, { ok: false }>;

// Everything an accepted action may change; the version is bumped for it.
type Changes = Partial<Omit<GameState, "version">>;

function reject(code: GameErrorCode, message: string): Failure {
  return { ok: false, error: { code, message } };
}

function accept(state: GameState, changes: Changes): ActionResult {
  const version = state.version + 1;
  return { ok: true, value: { ...state, ...changes, version } };
}

// Returns a rejection unless the actor is the host, so handlers can bail early.
function hostOnly(state: GameState, actorId: string): Failure | null {
  return actorId === state.hostId
    ? null
    : reject("not-host", "Only the host can do this");
}

export interface CreateRoomOptions {
  readonly hostId: string;
  readonly hostName: string;
  readonly hostColor: PlayerColor;
  readonly rules?: Partial<GameRules>;
}

// A new room starts in the lobby with the host already seated first.
export function createRoom(options: CreateRoomOptions): Result<GameState> {
  const name = normalizeName(options.hostName);
  if (!isPlayerId(options.hostId)) {
    return reject("invalid-id", "Invalid host id");
  }
  if (name === null) {
    return reject("invalid-name", "Invalid host name");
  }

  return {
    ok: true,
    value: {
      version: 0,
      hostId: options.hostId,
      rules: { ...DEFAULT_RULES, ...options.rules },
      phase: "lobby",
      players: [{ id: options.hostId, name, color: options.hostColor }],
      bannedIds: [],
      board: createEmptyBoard(),
      currentPlayerId: null,
      turn: 0,
      outcome: null,
    },
  };
}

export function getPlayer(state: GameState, id: string): Player | undefined {
  return state.players.find((player) => player.id === id);
}

export function getCurrentPlayer(state: GameState): Player | undefined {
  return state.currentPlayerId === null
    ? undefined
    : getPlayer(state, state.currentPlayerId);
}

// Colors from `all` that nobody in the room has picked yet.
export function getFreeColors(
  state: GameState,
  all: readonly PlayerColor[],
): PlayerColor[] {
  const taken = new Set(state.players.map((player) => player.color));
  return all.filter((color) => !taken.has(color));
}

// The single entry point for every state change. It never throws on bad input:
// the host feeds it untrusted peer actions and answers with the error code.
export function applyAction(
  state: GameState,
  actorId: string,
  action: GameAction,
): ActionResult {
  switch (action.type) {
    case "join":
      return join(state, actorId, action.name, action.color);
    case "leave":
      return leave(state, actorId);
    case "kick":
      return removeByHost(state, actorId, action.targetId, false);
    case "ban":
      return removeByHost(state, actorId, action.targetId, true);
    case "reorder":
      return reorder(state, actorId, action.playerIds);
    case "start":
      return start(state, actorId);
    case "commitTurn":
      return commitTurn(state, actorId, action.cell, action.rotation);
    case "rematch":
      return rematch(state, actorId);
  }
}

function join(
  state: GameState,
  actorId: string,
  rawName: string,
  color: PlayerColor,
): ActionResult {
  if (!isPlayerId(actorId)) {
    return reject("invalid-id", "Invalid player id");
  }
  if (state.phase !== "lobby") {
    return reject("wrong-phase", "The game already started");
  }
  if (state.bannedIds.includes(actorId)) {
    return reject("banned", "Player is banned");
  }
  if (getPlayer(state, actorId)) {
    return reject("already-joined", "Already in the room");
  }
  if (state.players.length >= MAX_PLAYERS) {
    return reject("room-full", "Room is full");
  }

  const name = normalizeName(rawName);
  if (name === null) {
    return reject("invalid-name", "Invalid player name");
  }
  if (state.players.some((player) => player.color === color)) {
    return reject("color-taken", `Color ${color} is taken`);
  }

  const players = [...state.players, { id: actorId, name, color }];
  return accept(state, { players });
}

function leave(state: GameState, actorId: string): ActionResult {
  if (!getPlayer(state, actorId)) {
    return reject("not-in-game", "Not in the room");
  }
  if (actorId === state.hostId) {
    return reject("cannot-target-host", "The host closes the room instead");
  }
  return accept(state, removePlayer(state, actorId));
}

function removeByHost(
  state: GameState,
  actorId: string,
  targetId: string,
  ban: boolean,
): ActionResult {
  const denied = hostOnly(state, actorId);
  if (denied) return denied;
  if (targetId === state.hostId) {
    return reject("cannot-target-host", "Cannot remove the host");
  }
  if (!getPlayer(state, targetId)) {
    return reject("unknown-target", "No such player");
  }

  const changes = removePlayer(state, targetId);
  const bannedIds = [...state.bannedIds, targetId];
  return accept(state, ban ? { ...changes, bannedIds } : changes);
}

// Removing a seat mid-game keeps its tokens on the board but hands the turn on.
function removePlayer(state: GameState, id: string): Changes {
  const players = state.players.filter((player) => player.id !== id);
  if (state.phase !== "playing") return { players };

  const [lastPlayer] = players;
  if (players.length < MIN_PLAYERS && lastPlayer) {
    return {
      players,
      phase: "finished",
      currentPlayerId: null,
      outcome: { kind: "last-standing", winnerId: lastPlayer.id },
    };
  }
  if (id !== state.currentPlayerId) return { players };

  // the next seat slides into the removed one's index
  const index = state.players.findIndex((player) => player.id === id);
  const next = players[index % players.length];
  return { players, currentPlayerId: next?.id ?? null };
}

function reorder(
  state: GameState,
  actorId: string,
  playerIds: readonly string[],
): ActionResult {
  const denied = hostOnly(state, actorId);
  if (denied) return denied;
  if (state.phase !== "lobby") {
    return reject("wrong-phase", "Seats are locked");
  }

  const known = new Set(state.players.map((player) => player.id));
  const isPermutation =
    playerIds.length === known.size &&
    new Set(playerIds).size === playerIds.length &&
    playerIds.every((id) => known.has(id));
  if (!isPermutation) {
    return reject("invalid-order", "Not a permutation of the players");
  }

  const players = playerIds.flatMap((id) => getPlayer(state, id) ?? []);
  return accept(state, { players });
}

function start(state: GameState, actorId: string): ActionResult {
  const denied = hostOnly(state, actorId);
  if (denied) return denied;
  if (state.phase !== "lobby") {
    return reject("wrong-phase", "Already started");
  }
  const [first] = state.players;
  if (state.players.length < MIN_PLAYERS || !first) {
    return reject("not-enough-players", `Need at least ${MIN_PLAYERS} players`);
  }

  return accept(state, {
    phase: "playing",
    board: createEmptyBoard(),
    currentPlayerId: first.id,
    turn: 1,
    outcome: null,
  });
}

function rematch(state: GameState, actorId: string): ActionResult {
  const denied = hostOnly(state, actorId);
  if (denied) return denied;
  if (state.phase !== "finished") {
    return reject("wrong-phase", "The game is not finished");
  }

  return accept(state, {
    phase: "lobby",
    board: createEmptyBoard(),
    currentPlayerId: null,
    turn: 0,
    outcome: null,
  });
}

// One turn is one atomic action: place a token, then optionally turn a subgrid.
function commitTurn(
  state: GameState,
  actorId: string,
  cell: number,
  rotation: Rotation | undefined,
): ActionResult {
  if (state.phase !== "playing") {
    return reject("wrong-phase", "No game in progress");
  }
  const mover = getCurrentPlayer(state);
  if (mover?.id !== actorId) {
    return reject("not-your-turn", "Not your turn");
  }
  if (!isCellIndex(cell)) {
    return reject("invalid-cell", "Cell index out of range");
  }
  if (getCell(state.board, cell) !== null) {
    return reject("cell-occupied", "Cell is occupied");
  }
  if (rotation !== undefined && !isValidRotation(rotation)) {
    return reject("invalid-rotation", "Invalid rotation");
  }

  let board = placeToken(state.board, cell, mover.color);

  // RULE-SWITCH (win timing): with checkWinAfterPlacement a winning placement
  // ends the turn at once and any rotation is not applied. Set the flag to
  // false in DEFAULT_RULES to count wins only after the rotation.
  if (state.rules.checkWinAfterPlacement) {
    const outcome = evaluate(state, board, mover.id);
    if (outcome) return finish(state, board, outcome);
  }

  if (rotation !== undefined) {
    for (let turn = 0; turn < (rotation.turns ?? 1); turn++) {
      board = rotateSubgrid(board, rotation.subgrid, rotation.direction);
    }
  } else if (!isRotationOptional(state.rules, board)) {
    return reject("rotation-required", "A subgrid must be rotated");
  }

  const outcome = evaluate(state, board, mover.id) ?? drawIfFull(board);
  if (outcome) return finish(state, board, outcome);

  return accept(state, {
    board,
    currentPlayerId: nextPlayerId(state.players, mover.id),
    turn: state.turn + 1,
  });
}

// RULE-SWITCH (rotation): decides whether a turn may end without a rotation.
// `board` is the board right after the token was placed, so the placed token
// itself can be the one that fills the last empty subgrid.
export function isRotationOptional(rules: GameRules, board: Board): boolean {
  switch (rules.rotationPolicy) {
    case "always-required":
      return false;
    case "always-optional":
      return true;
    case "when-empty-subgrid":
      return hasEmptySubgrid(board);
  }
}

// Runtime check: a rotation may come from the network despite its static type.
function isValidRotation(rotation: Rotation): boolean {
  return (
    isSubgridIndex(rotation.subgrid) &&
    isRotationDirection(rotation.direction) &&
    (rotation.turns === undefined ||
      (Number.isInteger(rotation.turns) &&
        rotation.turns >= 1 &&
        rotation.turns <= 4))
  );
}

function drawIfFull(board: Board): GameOutcome | null {
  return isBoardFull(board) ? { kind: "draw", reason: "board-full" } : null;
}

function finish(
  state: GameState,
  board: Board,
  outcome: GameOutcome,
): ActionResult {
  return accept(state, {
    board,
    phase: "finished",
    currentPlayerId: null,
    outcome,
  });
}

function nextPlayerId(
  players: readonly Player[],
  currentId: string,
): string | null {
  const index = players.findIndex((player) => player.id === currentId);
  return players[(index + 1) % players.length]?.id ?? null;
}

// Looks for winners among players still seated; tokens of players who left
// stay on the board but can no longer win.
function evaluate(
  state: GameState,
  board: Board,
  moverId: string,
): GameOutcome | null {
  const seated = new Set(state.players.map((player) => player.color));
  const lines = findWinningLines(board).filter((line) =>
    seated.has(line.color),
  );
  const winners = new Set(winningColors(lines));
  if (winners.size === 0) return null;

  // RULE-SWITCH (shared win): several players completing lines on the same
  // turn is a draw by default. To let the player who moved (or the next one in
  // turn order) take the win instead, set simultaneousWin to "mover-first" in
  // DEFAULT_RULES; the fallthrough below then picks that winner.
  if (winners.size > 1 && state.rules.simultaneousWin === "draw") {
    return { kind: "draw", reason: "simultaneous-win" };
  }

  // turn order starting with the mover decides who takes a shared win
  const moverIndex = state.players.findIndex((p) => p.id === moverId);
  const ordered = [
    ...state.players.slice(moverIndex),
    ...state.players.slice(0, moverIndex),
  ];
  const winner = ordered.find((player) => winners.has(player.color));
  if (!winner) return null;

  return {
    kind: "win",
    winnerId: winner.id,
    lines: lines.filter((line) => line.color === winner.color),
  };
}
