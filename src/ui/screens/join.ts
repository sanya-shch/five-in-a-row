import type { App } from "../../app/app";
import { MAX_NAME_LENGTH, normalizeName } from "../../core/game-types";
import { PLAYER_COLORS } from "../../core/types";
import type { PlayerColor } from "../../core/types";
import { colorLabel } from "../../app/match-log";
import { createScope, el } from "../dom";
import type { Unmount } from "../dom";
import { icon } from "../icons";

// Shown for both creating a room (no code) and joining one (with a code).
export function mountJoin(
  root: HTMLElement,
  app: App,
  code: string | null,
): Unmount {
  const scope = createScope();
  let color: PlayerColor = "green";

  const error = el("p", { class: "field__error", attrs: { role: "alert" } });
  const nameInput = el("input", {
    class: "input",
    attrs: {
      id: "player-name",
      type: "text",
      maxlength: MAX_NAME_LENGTH,
      autocomplete: "nickname",
      spellcheck: false,
      placeholder: "Your name",
    },
    props: { value: "" },
  });

  const chips = PLAYER_COLORS.map((value) =>
    el(
      "button",
      {
        class: "color-chip",
        attrs: {
          type: "button",
          role: "radio",
          "data-color": value,
          "aria-label": colorLabel(value),
        },
        on: {
          click: () => {
            color = value;
            paintChips();
          },
        },
      },
      el("span", { class: "color-chip__disc" }, icon("check", 26)),
      el("span", { class: "color-chip__name", text: colorLabel(value) }),
    ),
  );
  const paintChips = (): void => {
    for (const chip of chips) {
      const selected = chip.dataset["color"] === color;
      chip.setAttribute("aria-checked", String(selected));
      chip.classList.toggle("color-chip--selected", selected);
    }
  };
  paintChips();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const name = normalizeName(nameInput.value);
    if (name === null) {
      error.textContent = `Pick a name of 1 to ${MAX_NAME_LENGTH} characters.`;
      nameInput.focus();
      return;
    }
    if (code !== null) {
      // joining someone else's room needs the network layer, which comes next
      error.textContent = "Online rooms are not available in this build yet.";
      return;
    }
    const created = app.startLocalRoom(name, color);
    error.textContent = created.ok ? "" : created.error.message;
  };

  const page = el(
    "main",
    { class: "page page--center" },
    el(
      "header",
      { class: "topbar" },
      el(
        "button",
        {
          class: "link-btn link-btn--icon",
          attrs: { type: "button" },
          on: {
            click: () => {
              app.router.navigate({ name: "landing" });
            },
          },
        },
        icon("arrow-left", 20),
        "Back to Home",
      ),
      code !== null &&
        el("p", { class: "topbar__code" }, "ROOM CODE: ", el("strong", { text: code })),
    ),
    el(
      "form",
      { class: "card card--form", attrs: { novalidate: true }, on: { submit } },
      el("h1", { class: "card__title", text: code === null ? "Start the Battle" : "Join the Battle" }),
      el("p", { class: "card__subtitle", text: "Set up your profile to enter the game lobby" }),
      el("label", { class: "field__label", text: "WHAT'S YOUR NAME?", attrs: { for: "player-name" } }),
      nameInput,
      el("p", { class: "field__label", text: "CHOOSE YOUR COLOR TOKEN", attrs: { id: "color-label" } }),
      el("div", { class: "color-chips", attrs: { role: "radiogroup", "aria-labelledby": "color-label" } }, ...chips),
      el(
        "button",
        { class: "btn btn--primary btn--xl", attrs: { type: "submit" } },
        icon("check", 22),
        code === null ? "Create Game Room" : "Join Game Room",
      ),
      error,
    ),
  );

  root.replaceChildren(page);
  nameInput.focus();
  return () => {
    scope.dispose();
    root.replaceChildren();
  };
}
