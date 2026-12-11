import type { Session } from "../app/session";
import { el } from "./dom";
import type { Scope } from "./dom";

// A bar that appears while the connection to the room is being re-established.
export function createStatusBanner(
  session: Session,
  scope: Scope,
): HTMLElement {
  const banner = el("div", {
    class: "status-banner",
    text: "Connection lost. Trying to reconnect…",
    attrs: { role: "status" },
  });

  const update = (): void => {
    banner.hidden = session.status.get().kind !== "reconnecting";
  };
  update();
  scope.add(session.status.subscribe(update));
  return banner;
}
