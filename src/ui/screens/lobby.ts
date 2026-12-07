import type { App } from "../../app/app";
import { colorLabel } from "../../app/match-log";
import type { Session } from "../../app/session";
import { getFreeColors } from "../../core/game";
import { MAX_NAME_LENGTH, MAX_PLAYERS, MIN_PLAYERS, normalizeName } from "../../core/game-types";
import type { GameState, Player } from "../../core/game-types";
import { PLAYER_COLORS } from "../../core/types";
import type { PlayerColor } from "../../core/types";
import { confirmDialog } from "../dialog";
import { createScope, el, setText } from "../dom";
import type { Unmount } from "../dom";
import { icon } from "../icons";
import { marble } from "../marble";

export function mountLobby(root: HTMLElement, app: App, session: Session): Unmount {
  const scope = createScope();
  const list = el("ul", { class: "player-list", attrs: { "aria-label": "Players in the room" } });
  const footerNote = el("span");
  const startButton = el("button", {
    class: "btn btn--dark btn--lg",
    text: "Start Game",
    attrs: { type: "button" },
    on: { click: () => void session.dispatch({ type: "start" }) },
  });
  const modeLabel = el("span");
  const addForm = session.hotSeat ? createAddForm(session) : null;

  const playerPill = (player: Player, state: GameState, isHost: boolean): HTMLLIElement => {
    const controls: (HTMLElement | false)[] = [];
    if (player.id === state.hostId) {
      controls.push(el("span", { class: "badge badge--host", text: "HOST" }));
    } else if (isHost) {
      if (session.kind === "online") {
        controls.push(pillButton("Ban", () => void session.dispatch({ type: "ban", targetId: player.id })));
      }
      controls.push(pillButton("Out", () => void session.dispatch({ type: "kick", targetId: player.id })));
    }
    return el(
      "li",
      { class: "player-pill", attrs: { "data-color": player.color } },
      marble(player.color, "marble--sm"),
      el("span", { class: "player-pill__name", text: player.name }),
      el("span", { class: "sr-only", text: ` (${colorLabel(player.color)})` }),
      el("span", { class: "player-pill__controls" }, ...controls),
    );
  };

  const render = (): void => {
    const { state, viewerId } = session.view.get();
    const isHost = viewerId === state.hostId;

    list.replaceChildren(...state.players.map((player) => playerPill(player, state, isHost)));

    const enough = state.players.length >= MIN_PLAYERS;
    startButton.disabled = !isHost || !enough;
    setText(
      footerNote,
      enough
        ? isHost ? "Ready when you are." : "Waiting for the host to start…"
        : `Add at least ${MIN_PLAYERS} players to start.`,
    );
    setText(modeLabel, `Game Mode: ${state.players.length}-Player Free-for-All`);
    addForm?.update(state);
  };

  const page = el(
    "main",
    { class: "page" },
    el(
      "header",
      { class: "topbar" },
      el("div", { class: "topbar__brand" }, icon("shield", 22), el("span", { text: "Room Host Panel" })),
      roomChip(session.roomCode),
    ),
    el(
      "section",
      { class: "lobby" },
      el("h1", { class: "title", text: "Five in a Row" }),
      list,
      addForm?.element,
      el(
        "div",
        { class: "lobby__actions" },
        el("button", {
          class: "btn btn--outline btn--lg",
          text: "Delete Room",
          attrs: { type: "button" },
          on: {
            click: () => {
              void confirmDialog({
                title: "Delete this room?",
                message: "Everyone is removed and the room is gone.",
                confirmLabel: "Delete Room",
              }).then((confirmed) => {
                if (confirmed) app.leave();
              });
            },
          },
        }),
        startButton,
      ),
    ),
    el(
      "footer",
      { class: "footer footer--between" },
      el("span", { class: "footer__note" }, icon("info", 16), footerNote),
      modeLabel,
    ),
  );

  root.replaceChildren(page);
  render();
  scope.add(session.view.subscribe(render));
  return () => {
    scope.dispose();
    root.replaceChildren();
  };
}

function pillButton(label: string, onClick: () => void): HTMLButtonElement {
  return el("button", { class: "pill-btn", text: label, attrs: { type: "button" }, on: { click: onClick } });
}

function roomChip(code: string | null): HTMLElement {
  if (code === null) {
    return el("div", { class: "chip" }, el("span", { class: "chip__label", text: "LOCAL GAME" }));
  }
  return el(
    "div",
    { class: "chip" },
    el("span", { class: "chip__label", text: "ROOM CODE:" }),
    el("strong", { text: code }),
    el("button", {
      class: "chip__copy",
      attrs: { type: "button", "aria-label": "Copy room code" },
      on: { click: () => void navigator.clipboard.writeText(code) },
    }, icon("copy", 18)),
  );
}

// Hot-seat only: seat another player on this device.
function createAddForm(session: Session): { element: HTMLElement; update(state: GameState): void } {
  let color: PlayerColor | null = null;
  const error = el("p", { class: "field__error", attrs: { role: "alert" } });
  const name = el("input", {
    class: "input",
    attrs: {
      type: "text",
      maxlength: MAX_NAME_LENGTH,
      placeholder: "Name of the next player",
      "aria-label": "Name of the next player",
      spellcheck: false,
    },
  });
  const chips = PLAYER_COLORS.map((value) =>
    el("button", {
      class: "color-chip color-chip--small",
      attrs: { type: "button", role: "radio", "data-color": value, "aria-label": colorLabel(value) },
      on: {
        click: () => {
          color = value;
          paint();
        },
      },
    }, el("span", { class: "color-chip__disc" }, icon("check", 18))),
  );
  const paint = (): void => {
    for (const chip of chips) {
      const selected = chip.dataset["color"] === color;
      chip.classList.toggle("color-chip--selected", selected);
      chip.setAttribute("aria-checked", String(selected));
    }
  };

  const form = el(
    "form",
    {
      class: "add-form",
      attrs: { novalidate: true },
      on: {
        submit: (event) => {
          event.preventDefault();
          const clean = normalizeName(name.value);
          if (clean === null) {
            error.textContent = `Pick a name of 1 to ${MAX_NAME_LENGTH} characters.`;
            return;
          }
          if (color === null) {
            error.textContent = "Pick a color for the new player.";
            return;
          }
          const result = session.hotSeat?.addPlayer(clean, color);
          if (result && !result.ok) {
            error.textContent = result.error.message;
            return;
          }
          error.textContent = "";
          name.value = "";
          color = null;
          name.focus();
        },
      },
    },
    el("p", { class: "field__label", text: "ADD A PLAYER ON THIS DEVICE" }),
    el("div", { class: "add-form__row" }, name, el("div", { class: "color-chips color-chips--inline", attrs: { role: "radiogroup", "aria-label": "Color" } }, ...chips)),
    el("button", { class: "btn btn--primary", text: "Add Player", attrs: { type: "submit" } }),
    error,
  );

  return {
    element: form,
    update: (state) => {
      const free = getFreeColors(state, PLAYER_COLORS);
      form.hidden = state.players.length >= MAX_PLAYERS;
      for (const chip of chips) {
        const value = chip.dataset["color"];
        chip.disabled = !free.some((c) => c === value);
      }
      if (color !== null && !free.includes(color)) color = null;
      paint();
    },
  };
}
