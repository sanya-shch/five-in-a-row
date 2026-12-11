import type { App } from "../../app/app";
import { colorLabel } from "../../app/match-log";
import type { Session } from "../../app/session";
import { getFreeColors } from "../../core/game";
import {
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MIN_PLAYERS,
  normalizeName,
} from "../../core/game-types";
import type { GameState, Player } from "../../core/game-types";
import { PLAYER_COLORS } from "../../core/types";
import type { PlayerColor } from "../../core/types";
import { confirmDialog } from "../dialog";
import { createScope, el, setText, setupRadioGroup } from "../dom";
import type { Unmount } from "../dom";
import { icon } from "../icons";
import { marble } from "../marble";
import { createStatusBanner } from "../status-banner";

export function mountLobby(
  root: HTMLElement,
  app: App,
  session: Session,
): Unmount {
  const scope = createScope();
  const list = el("ul", {
    class: "player-list",
    attrs: { "aria-label": "Players in the room" },
  });
  const footerNote = el("span");
  const modeLabel = el("span");
  const addForm = session.hotSeat ? createAddForm(session) : null;
  const invite = session.roomCode ? createInvite(session.roomCode) : null;

  const startButton = el("button", {
    class: "btn btn--dark btn--lg",
    text: "Start Game",
    attrs: { type: "button" },
    on: {
      click: () => {
        void session.dispatch({ type: "start" });
      },
    },
  });

  const leaveButton = el("button", {
    class: "btn btn--outline btn--lg",
    attrs: { type: "button" },
    on: {
      click: () => {
        const isHost =
          session.view.get().viewerId === session.view.get().state.hostId;
        void confirmDialog({
          title: isHost ? "Delete this room?" : "Leave this room?",
          message: isHost
            ? "Everyone is removed and the room is gone."
            : "Your seat will be given up.",
          confirmLabel: isHost ? "Delete Room" : "Leave Room",
        }).then((confirmed) => {
          if (confirmed) app.leave();
        });
      },
    },
  });

  const playerPill = (
    player: Player,
    state: GameState,
    isHost: boolean,
    offline: boolean,
  ): HTMLLIElement => {
    const controls: (HTMLElement | false)[] = [];
    if (player.id === state.hostId) {
      controls.push(el("span", { class: "badge badge--host", text: "HOST" }));
    } else if (isHost) {
      if (session.kind === "online") {
        controls.push(
          pillButton("Ban", () => {
            void session.dispatch({ type: "ban", targetId: player.id });
          }),
        );
      }
      controls.push(
        pillButton("Out", () => {
          void session.dispatch({ type: "kick", targetId: player.id });
        }),
      );
    }
    return el(
      "li",
      { class: "player-pill", attrs: { "data-color": player.color } },
      marble(player.color, "marble--sm"),
      el("span", { class: "player-pill__name", text: player.name }),
      offline &&
        el("span", { class: "player-pill__offline", text: "Reconnecting…" }),
      el("span", { class: "sr-only", text: ` (${colorLabel(player.color)})` }),
      el("span", { class: "player-pill__controls" }, ...controls),
    );
  };

  const render = (): void => {
    const { state, viewerId, offlineIds } = session.view.get();
    const isHost = viewerId === state.hostId;
    const offline = new Set(offlineIds);

    list.replaceChildren(
      ...state.players.map((player) =>
        playerPill(player, state, isHost, offline.has(player.id)),
      ),
    );

    const enough = state.players.length >= MIN_PLAYERS;
    startButton.hidden = !isHost;
    startButton.disabled = !enough;
    leaveButton.textContent = isHost ? "Delete Room" : "Leave Room";
    setText(
      footerNote,
      isHost
        ? enough
          ? "Ready when you are."
          : `Add at least ${MIN_PLAYERS} players to start.`
        : "Waiting for the host to start…",
    );
    setText(
      modeLabel,
      `Game Mode: ${state.players.length}-Player Free-for-All`,
    );
    addForm?.update(state);
  };

  const page = el(
    "main",
    { class: "page" },
    createStatusBanner(session, scope),
    el(
      "header",
      { class: "topbar" },
      el(
        "div",
        { class: "topbar__brand" },
        icon("shield", 22),
        el("span", { text: "Room Host Panel" }),
      ),
      roomChip(session.roomCode),
    ),
    el(
      "section",
      { class: "lobby" },
      el("h1", { class: "title", text: "Five in a Row" }),
      list,
      invite,
      addForm?.element,
      el("div", { class: "lobby__actions" }, leaveButton, startButton),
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
  return el("button", {
    class: "pill-btn",
    text: label,
    attrs: { type: "button" },
    on: { click: onClick },
  });
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function roomChip(code: string | null): HTMLElement {
  if (code === null) {
    return el(
      "div",
      { class: "chip" },
      el("span", { class: "chip__label", text: "LOCAL GAME" }),
    );
  }
  return el(
    "div",
    { class: "chip" },
    el("span", { class: "chip__label", text: "ROOM CODE:" }),
    el("strong", { text: code }),
    el(
      "button",
      {
        class: "chip__copy",
        attrs: { type: "button", "aria-label": "Copy room code" },
        on: {
          click: () => {
            void copyText(code);
          },
        },
      },
      icon("copy", 18),
    ),
  );
}

// The link keeps the current address (including any ?net=... switch), so it
// works wherever the game is hosted.
function inviteLink(code: string): string {
  const url = new URL(window.location.href);
  url.hash = `#/join/${code}`;
  return url.toString();
}

function createInvite(code: string): HTMLElement {
  const feedback = el("p", {
    class: "invite__feedback",
    attrs: { role: "status" },
  });
  const copy = (label: string, text: string): HTMLButtonElement =>
    el("button", {
      class: "btn btn--soft",
      text: label,
      attrs: { type: "button" },
      on: {
        click: () => {
          void copyText(text).then((copied) => {
            feedback.textContent = copied
              ? "Copied!"
              : `Could not copy. Share this instead: ${text}`;
          });
        },
      },
    });

  return el(
    "section",
    { class: "invite" },
    el("p", { class: "field__label", text: "INVITE FRIENDS" }),
    el("p", { class: "invite__code", text: code }),
    el(
      "div",
      { class: "invite__actions" },
      copy("Copy code", code),
      copy("Copy invite link", inviteLink(code)),
    ),
    feedback,
  );
}

// Hot-seat only: seat another player on this device.
function createAddForm(session: Session): {
  element: HTMLElement;
  update(state: GameState): void;
} {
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
    el(
      "button",
      {
        class: "color-chip color-chip--small",
        attrs: {
          type: "button",
          role: "radio",
          "data-color": value,
          "data-value": value,
          "aria-label": colorLabel(value),
        },
        on: {
          click: () => {
            color = value;
            paint();
          },
        },
      },
      el("span", { class: "color-chip__disc" }, icon("check", 18)),
    ),
  );
  const colorGroup = el(
    "div",
    {
      class: "color-chips color-chips--inline",
      attrs: { role: "radiogroup", "aria-label": "Color" },
    },
    ...chips,
  );
  setupRadioGroup(colorGroup, chips, () => color ?? "");

  const paint = (): void => {
    const fallback = chips.find((chip) => !chip.disabled);
    for (const chip of chips) {
      const selected = chip.dataset["color"] === color;
      chip.classList.toggle("color-chip--selected", selected);
      chip.setAttribute("aria-checked", String(selected));
      chip.tabIndex =
        selected || (color === null && chip === fallback) ? 0 : -1;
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
    el("div", { class: "add-form__row" }, name, colorGroup),
    el("button", {
      class: "btn btn--primary",
      text: "Add Player",
      attrs: { type: "submit" },
    }),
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
