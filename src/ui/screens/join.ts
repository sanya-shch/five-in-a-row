import type { App } from "../../app/app";
import { colorLabel } from "../../app/match-log";
import { describeNetError } from "../../app/messages";
import { MAX_NAME_LENGTH, normalizeName } from "../../core/game-types";
import { PLAYER_COLORS } from "../../core/types";
import type { PlayerColor } from "../../core/types";
import { createScope, el, setupRadioGroup } from "../dom";
import type { Unmount } from "../dom";
import { icon } from "../icons";

type Mode = "online" | "local";

// Shown for both creating a room (no code) and joining one (with a code).
export function mountJoin(
  root: HTMLElement,
  app: App,
  code: string | null,
): Unmount {
  const scope = createScope();
  let color: PlayerColor = "green";
  let mode: Mode = "online";
  let busy = false;
  let disposed = false;
  scope.add(() => {
    disposed = true;
  });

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
      el("span", { class: "color-chip__disc" }, icon("check", 26)),
      el("span", { class: "color-chip__name", text: colorLabel(value) }),
    ),
  );

  const modeHint = el("p", { class: "mode-hint" });
  const submitLabel = el("span");
  const submit = el(
    "button",
    { class: "btn btn--primary btn--xl", attrs: { type: "submit" } },
    icon("check", 22),
    submitLabel,
  );
  const modeButtons = (["online", "local"] as const).map((value) =>
    el("button", {
      class: "segmented__option",
      text: value === "online" ? "Online with friends" : "On this device",
      attrs: {
        type: "button",
        role: "radio",
        "data-mode": value,
        "data-value": value,
      },
      on: {
        click: () => {
          mode = value;
          paint();
        },
      },
    }),
  );

  const colorGroup = el(
    "div",
    {
      class: "color-chips",
      attrs: { role: "radiogroup", "aria-labelledby": "color-label" },
    },
    ...chips,
  );
  const modeGroup = el(
    "div",
    {
      class: "segmented",
      attrs: { role: "radiogroup", "aria-label": "Where to play" },
    },
    ...modeButtons,
  );
  setupRadioGroup(colorGroup, chips, () => color);
  setupRadioGroup(modeGroup, modeButtons, () => mode);

  const paint = (): void => {
    for (const chip of chips) {
      const selected = chip.dataset["color"] === color;
      chip.setAttribute("aria-checked", String(selected));
      chip.tabIndex = selected ? 0 : -1;
      chip.classList.toggle("color-chip--selected", selected);
    }
    for (const button of modeButtons) {
      const selected = button.dataset["mode"] === mode;
      button.setAttribute("aria-checked", String(selected));
      button.tabIndex = selected ? 0 : -1;
      button.classList.toggle("segmented__option--selected", selected);
    }
    modeHint.textContent =
      mode === "online"
        ? "Friends join with a short code or a link. No accounts, it runs in the browser."
        : "Everybody plays on this device and passes it around.";
    submit.disabled = busy;
    submitLabel.textContent = busy
      ? code === null && mode === "online"
        ? "Creating room…"
        : "Connecting…"
      : code !== null
        ? "Join Game Room"
        : mode === "online"
          ? "Create Online Room"
          : "Create Local Game";
  };
  paint();

  const onSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (busy) return;

    const name = normalizeName(nameInput.value);
    if (name === null) {
      error.textContent = `Pick a name of 1 to ${MAX_NAME_LENGTH} characters.`;
      nameInput.focus();
      return;
    }
    error.textContent = "";

    if (code === null && mode === "local") {
      const created = app.startLocalRoom(name, color);
      error.textContent = created.ok ? "" : created.error.message;
      return;
    }

    busy = true;
    paint();
    const attempt =
      code === null
        ? app.createOnlineRoom(name, color)
        : app.joinOnlineRoom(code, name, color);
    void attempt.then((outcome) => {
      // on success the session starts and this screen is replaced
      if (disposed) return;
      busy = false;
      error.textContent = outcome.ok ? "" : describeNetError(outcome.error);
      paint();
    });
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
        el(
          "p",
          { class: "topbar__code" },
          "ROOM CODE: ",
          el("strong", { text: code }),
        ),
    ),
    el(
      "form",
      {
        class: "card card--form",
        attrs: { novalidate: true },
        on: { submit: onSubmit },
      },
      el("h1", {
        class: "card__title",
        text: code === null ? "Start the Battle" : "Join the Battle",
      }),
      el("p", {
        class: "card__subtitle",
        text: "Set up your profile to enter the game lobby",
      }),
      code === null && modeGroup,
      code === null && modeHint,
      el("label", {
        class: "field__label",
        text: "WHAT'S YOUR NAME?",
        attrs: { for: "player-name" },
      }),
      nameInput,
      el("p", {
        class: "field__label",
        text: "CHOOSE YOUR COLOR TOKEN",
        attrs: { id: "color-label" },
      }),
      colorGroup,
      submit,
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
