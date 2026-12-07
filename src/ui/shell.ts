import type { App } from "../app/app";
import { resolveRoute } from "../app/routes";
import type { Route } from "../app/routes";
import type { Session } from "../app/session";
import type { Unsubscribe } from "../app/store";
import type { Unmount } from "./dom";
import { mountGame } from "./screens/game";
import { mountJoin } from "./screens/join";
import { mountLanding } from "./screens/landing";
import { mountLobby } from "./screens/lobby";

// Mounts the screen for the current route and swaps it when the route or the
// game phase changes. Returns a function that tears everything down.
export function startShell(root: HTMLElement, app: App): Unmount {
  let mountedKey: string | null = null;
  let unmountScreen: Unmount | null = null;
  let stopWatchingSession: Unsubscribe | null = null;

  const mountFor = (route: Route, session: Session | null): Unmount | null => {
    switch (route.name) {
      case "landing":
        return mountLanding(root, app);
      case "join":
        return mountJoin(root, app, route.code);
      case "lobby":
        return session ? mountLobby(root, app, session) : null;
      case "game":
        return session ? mountGame(root, app, session) : null;
    }
  };

  const render = (): void => {
    const session = app.session.get();
    const phase = session?.view.get().state.phase ?? null;
    const wanted = app.router.route.get();
    const route = resolveRoute(wanted, phase);

    // redirects replace the entry so the Back button does not loop
    app.router.replace(route);
    const key = `${route.name}:${route.name === "join" ? (route.code ?? "") : ""}:${session ? "s" : "-"}`;
    if (key === mountedKey) return;

    unmountScreen?.();
    unmountScreen = mountFor(route, session);
    mountedKey = key;
    window.scrollTo(0, 0);
  };

  const watchSession = (session: Session | null): void => {
    stopWatchingSession?.();
    // a phase change (start, rematch, end) may require another screen
    stopWatchingSession = session
      ? session.view.subscribe((now, before) => {
          if (now.state.phase !== before.state.phase) render();
        })
      : null;
  };

  const stopRoute = app.router.route.subscribe(render);
  const stopSession = app.session.subscribe((session) => {
    watchSession(session);
    render();
  });

  render();
  return () => {
    stopRoute();
    stopSession();
    stopWatchingSession?.();
    unmountScreen?.();
  };
}
