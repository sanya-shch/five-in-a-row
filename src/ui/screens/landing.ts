import type { App } from "../../app/app";
import { normalizeRoomCode } from "../../app/routes";
import { createScope, el } from "../dom";
import type { Unmount } from "../dom";
import { rulesDialog } from "../dialog";
import { icon } from "../icons";

export function mountLanding(root: HTMLElement, app: App): Unmount {
  const scope = createScope();

  const error = el("p", {
    class: "field__error",
    attrs: { role: "alert" },
  });
  const input = el("input", {
    class: "input input--code",
    attrs: {
      type: "text",
      name: "room-code",
      placeholder: "ENTER ROOM CODE (E.G. X9F3)",
      autocomplete: "off",
      autocapitalize: "characters",
      spellcheck: false,
      maxlength: 9,
      "aria-label": "Room code",
    },
  });

  const join = (event: SubmitEvent): void => {
    event.preventDefault();
    const code = normalizeRoomCode(input.value);
    if (code === null) {
      error.textContent = "Enter a room code of 4 to 8 letters or digits.";
      input.focus();
      return;
    }
    error.textContent = "";
    app.router.navigate({ name: "join", code });
  };

  const page = el(
    "main",
    { class: "page page--center" },
    el(
      "header",
      { class: "topbar" },
      el("div", { class: "topbar__brand" }, icon("globe", 22), el("span", { text: "Local play" })),
    ),
    el(
      "section",
      { class: "hero" },
      el("h1", { class: "sticker", text: "Five in a Row" }),
      el("p", {
        class: "hero__tagline",
        text: "The tactical game of alignment and rotation. Place your token, shift a subgrid, and claim victory.",
      }),
      el(
        "button",
        {
          class: "btn btn--primary btn--xl",
          attrs: { type: "button" },
          on: {
            click: () => {
              app.router.navigate({ name: "join", code: null });
            },
          },
        },
        icon("plus", 22),
        "Create Game",
      ),
      el("div", { class: "divider" }, el("span", { text: "OR" })),
      el(
        "form",
        { class: "code-form", attrs: { novalidate: true }, on: { submit: join } },
        el("label", { class: "field__label", text: "HAVE A ROOM CODE?", attrs: { for: "room-code" } }),
        el(
          "div",
          { class: "code-form__row" },
          input,
          el("button", { class: "btn btn--blue", text: "Join", attrs: { type: "submit" } }),
        ),
        error,
      ),
    ),
    el(
      "footer",
      { class: "footer" },
      el("button", {
        class: "link-btn",
        text: "How to Play",
        attrs: { type: "button" },
        on: { click: rulesDialog },
      }),
    ),
  );
  input.id = "room-code";

  root.replaceChildren(page);
  return () => {
    scope.dispose();
    root.replaceChildren();
  };
}
