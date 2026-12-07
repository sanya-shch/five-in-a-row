import type { Result } from "../core/game-types";
import type { PlayerColor } from "../core/types";
import { createLocalSession } from "./local-session";
import { createRouter } from "./router";
import type { Router, RouterHost } from "./router";
import { LANDING } from "./routes";
import type { Session } from "./session";
import { createStore } from "./store";
import type { ReadonlyStore } from "./store";

// Everything the UI may do to the application as a whole.
export interface App {
  readonly router: Router;
  readonly session: ReadonlyStore<Session | null>;
  startLocalRoom(name: string, color: PlayerColor): Result<Session>;
  leave(): void;
}

export function createApp(host: RouterHost): App {
  const router = createRouter(host);
  const session = createStore<Session | null>(null);

  return {
    router,
    session,
    startLocalRoom: (name, color) => {
      const created = createLocalSession({ hostName: name, hostColor: color });
      if (created.ok) {
        session.get()?.close();
        session.set(created.value);
      }
      return created;
    },
    leave: () => {
      const current = session.get();
      session.set(null);
      current?.close();
      router.replace(LANDING);
    },
  };
}
