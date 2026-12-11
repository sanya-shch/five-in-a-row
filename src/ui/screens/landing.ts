import type { App } from "../../app/app";
import { describeNetError } from "../../app/messages";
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

  // a one-time explanation of why the last session ended
  const noticeText = el("span");
  const notice = el(
    "div",
    { class: "notice", attrs: { role: "status" } },
    noticeText,
    el("button", {
      class: "link-btn",
      text: "Dismiss",
      attrs: { type: "button" },
      on: {
        click: () => {
          app.dismissNotice();
        },
      },
    }),
  );
  const showNotice = (): void => {
    const text = app.notice.get();
    notice.hidden = text === null;
    noticeText.textContent = text ?? "";
  };
  showNotice();
  scope.add(app.notice.subscribe(showNotice));

  // a room left over from a refresh or crash can be taken back
  const saved = el("section", {
    class: "saved-room",
    attrs: { "aria-label": "Unfinished room" },
  });
  const savedError = el("p", {
    class: "field__error",
    attrs: { role: "alert" },
  });
  const renderSaved = (): void => {
    const room = app.savedRoom();
    saved.hidden = room === null;
    if (room === null) return;

    const resume = el("button", {
      class: "btn btn--dark",
      text: room.kind === "host" ? "Resume room" : "Rejoin room",
      attrs: { type: "button" },
    });
    resume.addEventListener("click", () => {
      resume.disabled = true;
      resume.textContent = "Connecting…";
      void app.resumeSavedRoom().then((outcome) => {
        if (disposed) return;
        savedError.textContent = outcome.ok
          ? ""
          : describeNetError(outcome.error);
        renderSaved();
      });
    });
    saved.replaceChildren(
      el(
        "p",
        { class: "saved-room__text" },
        room.kind === "host"
          ? "You still have an open room: "
          : "You have a seat in room ",
        el("strong", { text: room.roomCode }),
      ),
      el(
        "div",
        { class: "saved-room__actions" },
        resume,
        el("button", {
          class: "link-btn",
          text: "Forget it",
          attrs: { type: "button" },
          on: {
            click: () => {
              app.forgetSavedRoom();
              savedError.textContent = "";
              renderSaved();
            },
          },
        }),
      ),
      savedError,
    );
  };
  let disposed = false;
  scope.add(() => {
    disposed = true;
  });
  renderSaved();

  const page = el(
    "main",
    { class: "page page--center" },
    el(
      "header",
      { class: "topbar" },
      el(
        "div",
        { class: "topbar__brand" },
        icon("globe", 22),
        el("span", { text: "Multiplayer edition" }),
      ),
    ),
    el(
      "section",
      { class: "hero" },
      notice,
      saved,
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
        {
          class: "code-form",
          attrs: { novalidate: true },
          on: { submit: join },
        },
        el("label", {
          class: "field__label",
          text: "HAVE A ROOM CODE?",
          attrs: { for: "room-code" },
        }),
        el(
          "div",
          { class: "code-form__row" },
          input,
          el("button", {
            class: "btn btn--blue",
            text: "Join",
            attrs: { type: "submit" },
          }),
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
