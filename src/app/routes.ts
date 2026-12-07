import type { GamePhase } from "../core/game-types";

export type Route =
  | { readonly name: "landing" }
  // a null code means creating a new room instead of joining one
  | { readonly name: "join"; readonly code: string | null }
  | { readonly name: "lobby" }
  | { readonly name: "game" };

export const LANDING: Route = { name: "landing" };

// Room codes are short and case-insensitive; users may type a leading "#".
export function normalizeRoomCode(raw: string): string | null {
  const code = raw.trim().replace(/^#/, "").toUpperCase();
  return /^[A-Z0-9]{4,8}$/.test(code) ? code : null;
}

// Unknown or malformed hashes fall back to the landing screen.
export function parseRoute(hash: string): Route {
  const [head, code, ...rest] = hash
    .replace(/^#/, "")
    .split("/")
    .filter((part) => part !== "");

  if (rest.length > 0) return LANDING;
  switch (head) {
    case "join": {
      if (code === undefined) return { name: "join", code: null };
      const normalized = normalizeRoomCode(code);
      return normalized === null ? LANDING : { name: "join", code: normalized };
    }
    case "lobby":
    case "game":
      return code === undefined ? { name: head } : LANDING;
    default:
      return LANDING;
  }
}

export function formatRoute(route: Route): string {
  switch (route.name) {
    case "landing":
      return "#/";
    case "join":
      return route.code === null ? "#/join" : `#/join/${route.code}`;
    case "lobby":
      return "#/lobby";
    case "game":
      return "#/game";
  }
}

export function routeForPhase(phase: GamePhase): Route {
  return { name: phase === "lobby" ? "lobby" : "game" };
}

// Without a session only the entry screens make sense; with one, the phase of
// the game decides which screen is shown, whatever the address bar says.
export function resolveRoute(route: Route, phase: GamePhase | null): Route {
  if (phase !== null) return routeForPhase(phase);
  return route.name === "lobby" || route.name === "game" ? LANDING : route;
}

export function sameRoute(a: Route, b: Route): boolean {
  return formatRoute(a) === formatRoute(b);
}
