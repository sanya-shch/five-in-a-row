import { el } from "./dom";

// Native <dialog> gives focus trapping, Escape and a backdrop for free.
function openDialog(dialog: HTMLDialogElement): void {
  document.body.append(dialog);
  dialog.addEventListener("close", () => {
    dialog.remove();
  });
  dialog.showModal();
}

export function confirmDialog(options: {
  title: string;
  message: string;
  confirmLabel: string;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = el(
      "dialog",
      { class: "dialog", attrs: { "aria-labelledby": "dialog-title" } },
      el("h2", {
        class: "dialog__title",
        text: options.title,
        attrs: { id: "dialog-title" },
      }),
      el("p", { class: "dialog__text", text: options.message }),
      el(
        "div",
        { class: "dialog__actions" },
        el("button", {
          class: "btn btn--outline",
          text: "Cancel",
          attrs: { type: "button" },
          on: {
            click: () => {
              dialog.close("cancel");
            },
          },
        }),
        el("button", {
          class: "btn btn--danger",
          text: options.confirmLabel,
          attrs: { type: "button" },
          on: {
            click: () => {
              dialog.close("confirm");
            },
          },
        }),
      ),
    );
    dialog.addEventListener("close", () => {
      resolve(dialog.returnValue === "confirm");
    });
    openDialog(dialog);
  });
}

const RULES: readonly [heading: string, text: string][] = [
  [
    "Your turn",
    "Place one marble on any empty slot, then turn one of the nine 3×3 subgrids by 90° in either direction.",
  ],
  [
    "Skipping the shift",
    "While at least one subgrid is still empty, turning it would change nothing, so you may skip the shift. Once every subgrid holds a marble, a shift is required.",
  ],
  [
    "Winning",
    "Line up five of your marbles in a row, in a column or on a diagonal. The win counts right after you place a marble, and again after the shift.",
  ],
  [
    "Shared wins",
    "If one shift completes lines for several players at once, the game is a draw.",
  ],
];

export function rulesDialog(): void {
  const dialog = el(
    "dialog",
    {
      class: "dialog dialog--wide",
      attrs: { "aria-labelledby": "rules-title" },
    },
    el("h2", {
      class: "dialog__title",
      text: "How to play",
      attrs: { id: "rules-title" },
    }),
    ...RULES.map(([heading, text]) =>
      el(
        "section",
        { class: "dialog__section" },
        el("h3", { text: heading }),
        el("p", { text }),
      ),
    ),
    el(
      "div",
      { class: "dialog__actions" },
      el("button", {
        class: "btn btn--dark",
        text: "Got it",
        attrs: { type: "button" },
        on: {
          click: () => {
            dialog.close();
          },
        },
      }),
    ),
  );
  openDialog(dialog);
}
