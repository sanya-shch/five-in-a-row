import { placeToken, subgridOf } from "../core/board";
import type { GameAction, GameState } from "../core/game-types";
import type { PlayerColor } from "../core/types";

const SUBGRID_NAMES = [
  "Top Left",
  "Top Center",
  "Top Right",
  "Middle Left",
  "Center",
  "Middle Right",
  "Bottom Left",
  "Bottom Center",
  "Bottom Right",
] as const;

// Subgrids are shown 1-based, e.g. "Subgrid 5 (Center)".
export function subgridLabel(subgrid: number): string {
  return `Subgrid ${subgrid + 1} (${SUBGRID_NAMES[subgrid] ?? "?"})`;
}

export function colorLabel(color: PlayerColor): string {
  return color.charAt(0).toUpperCase() + color.slice(1);
}

function nameOf(state: GameState, id: string): string {
  return state.players.find((player) => player.id === id)?.name ?? "Someone";
}

// Turns one accepted action into the human-readable lines of the match log.
export function describeTransition(
  previous: GameState,
  next: GameState,
  actorId: string,
  action: GameAction,
): string[] {
  switch (action.type) {
    case "start":
      return ["Game started"];
    case "commitTurn":
      return describeTurn(previous, next, actorId, action);
    case "leave":
      return previous.phase === "playing"
        ? [`${nameOf(previous, actorId)} left the game`]
        : [];
    case "kick":
    case "ban":
      return previous.phase === "playing"
        ? [
            `${nameOf(previous, action.targetId)} was ${
              action.type === "ban" ? "banned" : "removed"
            }`,
          ]
        : [];
    default:
      return [];
  }
}

function describeTurn(
  previous: GameState,
  next: GameState,
  actorId: string,
  action: Extract<GameAction, { type: "commitTurn" }>,
): string[] {
  const mover = previous.players.find((player) => player.id === actorId);
  if (!mover) return [];

  const lines = [
    `${mover.name} placed ${colorLabel(mover.color)} at ${subgridLabel(
      subgridOf(action.cell),
    )}`,
  ];

  // a winning placement ends the turn before the rotation, so only report a
  // shift that really changed the board
  const placedOnly = placeToken(previous.board, action.cell, mover.color);
  const rotated = next.board.some((cell, index) => cell !== placedOnly[index]);
  if (action.rotation && rotated) {
    const way =
      action.rotation.direction === "cw" ? "clockwise" : "counter-clockwise";
    const degrees = (action.rotation.turns ?? 1) * 90;
    lines.push(
      `${mover.name} shifted ${subgridLabel(action.rotation.subgrid)} ${degrees}° ${way}`,
    );
  }

  const outcome = next.outcome;
  if (outcome?.kind === "win") {
    lines.push(`${nameOf(next, outcome.winnerId)} wins!`);
  } else if (outcome?.kind === "draw") {
    lines.push(
      outcome.reason === "board-full"
        ? "Draw: the board is full"
        : "Draw: several players completed a line at once",
    );
  }
  return lines;
}
