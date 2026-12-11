import type { App } from "../../app/app";
import { colorLabel } from "../../app/match-log";
import type { LogEntry, Session } from "../../app/session";
import { countTokens } from "../../core/board";
import { getCurrentPlayer } from "../../core/game";
import type { GameOutcome, GameState, Player } from "../../core/game-types";
import {
  EMPTY_DRAFT,
  canConfirm,
  canSkipShift,
  draftTokenIndex,
  pickCell,
  pickRotation,
  previewBoard,
  syncDraft,
  toCommitAction,
  undoDraft,
} from "../../core/turn-draft";
import type { TurnDraft } from "../../core/turn-draft";
import { createBoardView } from "../board-view";
import { confirmDialog, rulesDialog } from "../dialog";
import { createScope, el, setText } from "../dom";
import type { Unmount } from "../dom";
import { icon } from "../icons";
import { marble } from "../marble";
import { createStatusBanner } from "../status-banner";

const timeFormat = new Intl.DateTimeFormat([], {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function mountGame(
  root: HTMLElement,
  app: App,
  session: Session,
): Unmount {
  const scope = createScope();
  let draft: TurnDraft = EMPTY_DRAFT;
  let rotationAnimation: "cw" | "ccw" | null = null;
  let message = "";

  const board = createBoardView({
    onCell: (index) => {
      draft = pickCell(session.view.get().state, draft, index);
      message = "";
      render();
    },
    onRotate: (rotation) => {
      rotationAnimation = rotation.direction;
      draft = pickRotation(draft, rotation);
      message = "";
      render();
    },
  });

  // --- static pieces, filled in by render() ---------------------------------
  const stepNumber = el("div", { class: "step__num" });
  const stepTitle = el("p", { class: "step__title" });
  const stepText = el("p", { class: "step__text" });
  const stepBadges = el("div", { class: "step__badges" });
  const stepResultAction = el("div", { class: "step__action" });
  const step = el(
    "section",
    { class: "step", attrs: { "aria-live": "polite" } },
    stepNumber,
    el("div", { class: "step__body" }, stepTitle, stepText),
    stepBadges,
    stepResultAction,
  );

  const activeCard = el("div", { class: "card-body" });
  const playersTitleCount = el("span", { class: "panel__count" });
  const playerList = el("ul", { class: "match-players" });

  const checkPlace = el("li", { class: "check" });
  const checkShift = el("li", { class: "check" });
  const confirmButton = el(
    "button",
    {
      class: "btn btn--primary btn--lg",
      attrs: { type: "button" },
      on: { click: confirm },
    },
    icon("check", 20),
    "Confirm Turn",
  );
  const undoButton = el("button", {
    class: "btn btn--soft",
    text: "Undo Move",
    attrs: { type: "button" },
    on: {
      click: () => {
        draft = undoDraft(draft);
        message = "";
        render();
      },
    },
  });
  const status = el("p", { class: "field__error", attrs: { role: "alert" } });
  const logList = el("ol", {
    class: "log",
    attrs: { "aria-label": "Match log" },
  });

  function panel(title: string, ...content: HTMLElement[]): HTMLElement {
    return el(
      "section",
      { class: "panel" },
      el("h2", { class: "panel__title", text: title }),
      ...content,
    );
  }

  const page = el(
    "main",
    { class: "game" },
    createStatusBanner(session, scope),
    el(
      "header",
      { class: "game__header" },
      el(
        "div",
        { class: "game__brand" },
        el("div", { class: "game__logo" }, marble("green", "marble--sm")),
        el(
          "div",
          {},
          el("h1", { class: "game__title" }, "Five in a Row"),
          el("p", {
            class: "game__subtitle",
            text: "Pentago Variant • 9×9 Rotating Grid",
          }),
        ),
      ),
      el(
        "div",
        { class: "chip" },
        el("span", {
          class: "chip__label",
          text: session.roomCode ? `ROOM: #${session.roomCode}` : "LOCAL GAME",
        }),
        el(
          "button",
          {
            class: "chip__leave",
            attrs: { type: "button" },
            on: {
              click: () => {
                const { state, viewerId } = session.view.get();
                const message =
                  session.kind === "local"
                    ? "The game will be lost."
                    : viewerId === state.hostId
                      ? "The game ends for everyone in this room."
                      : "You leave the match and your seat is given up.";
                void confirmDialog({
                  title: "Leave the match?",
                  message,
                  confirmLabel: "Leave Match",
                }).then((confirmed) => {
                  if (confirmed) app.leave();
                });
              },
            },
          },
          icon("log-out", 16),
          "Leave Match",
        ),
      ),
    ),
    el(
      "div",
      { class: "game__grid" },
      el(
        "aside",
        { class: "game__side game__side--info" },
        panel("Active player", activeCard),
        panel("Players in match", playersTitleCount, playerList),
        panel(
          "How to play",
          el(
            "ul",
            { class: "howto" },
            el("li", { text: "Place 1 marble on any empty slot." }),
            el("li", { text: "Turn any of the 9 subgrids by 90°." }),
            el("li", { text: "Align 5 of your marbles in a row to win!" }),
          ),
          el("button", {
            class: "link-btn",
            text: "Full rules",
            attrs: { type: "button" },
            on: { click: rulesDialog },
          }),
        ),
      ),
      el(
        "section",
        { class: "game__center" },
        step,
        el("div", { class: "board-wrap" }, board.element),
      ),
      el(
        "aside",
        { class: "game__side game__side--controls" },
        panel(
          "Gameplay controls",
          el("ul", { class: "checks" }, checkPlace, checkShift),
          confirmButton,
          undoButton,
          status,
        ),
        el(
          "section",
          { class: "panel" },
          el(
            "h2",
            { class: "panel__title panel__title--icon" },
            icon("activity", 16),
            "Live match log",
          ),
          logList,
        ),
      ),
    ),
  );

  function confirm(): void {
    const action = toCommitAction(draft);
    if (!action) return;
    const result = session.dispatch(action);
    if (result.ok) {
      draft = EMPTY_DRAFT;
      message = "";
    } else {
      message = result.error.message;
    }
    render();
  }

  function statusFor(state: GameState, isMine: boolean): string {
    if (state.phase === "finished")
      return state.outcome?.kind === "draw" ? "Draw" : "Game over";
    if (!isMine) return "Waiting…";
    if (draft.cell === null) return "Placing…";
    return draft.rotation === null ? "Shifting…" : "Ready to confirm";
  }

  function render(): void {
    const { state, viewerId } = session.view.get();
    draft = syncDraft(state, viewerId, draft);

    const mover = getCurrentPlayer(state);
    const isMine = state.phase === "playing" && mover?.id === viewerId;
    const winning = winningCells(state.outcome);

    board.update({
      board: state.board,
      preview: isMine ? previewBoard(state, draft) : state.board,
      pendingIndex: isMine ? draftTokenIndex(draft) : null,
      rotation: isMine ? draft.rotation : null,
      rotationAnimation: isMine ? rotationAnimation : null,
      winning,
      canPlace: isMine,
      canRotate: isMine && draft.cell !== null,
    });
    rotationAnimation = null;

    const { offlineIds } = session.view.get();
    renderStep(state, mover, isMine, offlineIds);
    renderActive(state, mover, isMine);
    renderPlayers(state, mover, offlineIds);

    const skippable = isMine && canSkipShift(state, draft);
    const placed = draft.cell !== null;
    setCheck(
      checkPlace,
      "1. Token Placed",
      placed ? "Done" : isMine ? "Active" : "Waiting",
      placed,
      !placed && isMine,
    );
    const shiftState =
      draft.rotation !== null
        ? "Done"
        : placed
          ? skippable
            ? "Optional"
            : "Active"
          : "Waiting";
    setCheck(
      checkShift,
      "2. Shift Subgrid",
      shiftState,
      draft.rotation !== null,
      placed && draft.rotation === null,
    );

    confirmButton.disabled = !(isMine && canConfirm(state, viewerId, draft));
    undoButton.disabled = !(
      isMine &&
      (draft.cell !== null || draft.rotation !== null)
    );
    setText(status, message);
  }

  function renderStep(
    state: GameState,
    mover: Player | undefined,
    isMine: boolean,
    offlineIds: readonly string[],
  ): void {
    stepBadges.replaceChildren();
    stepResultAction.replaceChildren();
    step.classList.toggle("step--result", state.phase === "finished");
    step.dataset["color"] = mover?.color ?? "none";

    if (state.phase === "finished") {
      setText(stepNumber, "★");
      setText(stepTitle, resultTitle(state));
      setText(stepText, "Back to the lobby to play again or change players.");
      const isHost = session.view.get().viewerId === state.hostId;
      stepResultAction.append(
        el("button", {
          class: "btn btn--dark",
          text: "Back to Lobby",
          attrs: { type: "button" },
          props: { disabled: !isHost },
          on: { click: () => void session.dispatch({ type: "rematch" }) },
        }),
      );
      return;
    }

    const who = session.kind === "local" ? `${mover?.name ?? ""}, ` : "";
    const color = mover ? colorLabel(mover.color) : "";
    if (!isMine) {
      setText(stepNumber, "…");
      setText(stepTitle, `Waiting for ${mover?.name ?? "the next player"}`);
      const gone = mover !== undefined && offlineIds.includes(mover.id);
      setText(
        stepText,
        gone
          ? "They lost their connection. The host can remove them if they do not come back."
          : "Their turn is in progress.",
      );
      return;
    }

    stepBadges.append(
      el("span", {
        class: "badge badge--turn",
        text:
          session.kind === "local"
            ? `${mover?.name ?? ""}'s TURN`
            : "YOUR TURN",
      }),
    );
    if (draft.cell === null) {
      setText(stepNumber, "1");
      setText(stepTitle, `STEP 1: ${who}place your ${color} marble`);
      setText(stepText, "Click any empty slot on the board below");
    } else {
      setText(stepNumber, "2");
      setText(stepTitle, `STEP 2: ${who}shift a subgrid`);
      const skippable = canSkipShift(state, draft);
      setText(
        stepText,
        skippable
          ? "Turn a subgrid with its arrows, or confirm to skip the shift."
          : "Turn any subgrid by 90° to finish your turn.",
      );
      if (skippable && draft.rotation === null) {
        stepBadges.append(
          el("span", {
            class: "badge badge--hint",
            text: "You can skip the shift",
          }),
        );
      }
    }
  }

  function renderActive(
    state: GameState,
    mover: Player | undefined,
    isMine: boolean,
  ): void {
    const shown =
      mover ?? state.players.find((p) => p.id === winnerId(state.outcome));
    if (!shown) {
      activeCard.replaceChildren(
        el("p", { class: "muted", text: "No one is on turn." }),
      );
      return;
    }
    activeCard.replaceChildren(
      marble(shown.color, "marble--lg"),
      el(
        "div",
        {},
        el("p", { class: "active__name", text: shown.name }),
        el("p", { class: "active__status", text: statusFor(state, isMine) }),
      ),
    );
  }

  function renderPlayers(
    state: GameState,
    mover: Player | undefined,
    offlineIds: readonly string[],
  ): void {
    setText(playersTitleCount, `${state.players.length} in the match`);
    const winner = winnerId(state.outcome);
    playerList.replaceChildren(
      ...state.players.map((player) => {
        const active = player.id === mover?.id;
        const gone = offlineIds.includes(player.id);
        const { viewerId } = session.view.get();
        const canRemove =
          gone &&
          session.kind === "online" &&
          viewerId === state.hostId &&
          state.phase === "playing";
        const label = gone
          ? "Reconnecting…"
          : player.id === winner
            ? "Winner"
            : active
              ? "Active turn"
              : "Waiting…";
        return el(
          "li",
          {
            class: `match-player${active ? " match-player--active" : ""}`,
            attrs: { "data-color": player.color },
          },
          marble(player.color, "marble--sm"),
          el(
            "div",
            { class: "match-player__info" },
            el("span", { class: "match-player__name", text: player.name }),
            el("span", { class: "match-player__status", text: label }),
          ),
          canRemove
            ? el("button", {
                class: "pill-btn pill-btn--small",
                text: "Remove",
                attrs: { type: "button" },
                on: {
                  click: () => {
                    void session.dispatch({
                      type: "kick",
                      targetId: player.id,
                    });
                  },
                },
              })
            : el("span", {
                class: "match-player__count",
                text: `${countTokens(state.board, player.color)} placed`,
              }),
        );
      }),
    );
  }

  function renderLog(entries: readonly LogEntry[]): void {
    logList.replaceChildren(
      ...[...entries].reverse().map((entry) =>
        el(
          "li",
          { class: "log__entry" },
          el("span", {
            class: "log__time",
            text: `[${timeFormat.format(entry.at)}]`,
          }),
          ` ${entry.text}`,
        ),
      ),
    );
  }

  root.replaceChildren(page);
  render();
  renderLog(session.log.get());
  scope.add(session.view.subscribe(render));
  scope.add(session.log.subscribe(renderLog));
  return () => {
    scope.dispose();
    root.replaceChildren();
  };
}

function setCheck(
  item: HTMLElement,
  label: string,
  status: string,
  done: boolean,
  active: boolean,
): void {
  item.className = `check${done ? " check--done" : ""}${active ? " check--active" : ""}`;
  item.replaceChildren(
    el("span", { class: "check__icon" }, done ? icon("check", 16) : ""),
    el("span", { class: "check__label", text: label }),
    el("span", { class: "check__status", text: status }),
  );
}

function winnerId(outcome: GameOutcome | null): string | null {
  return outcome && outcome.kind !== "draw" ? outcome.winnerId : null;
}

function winningCells(outcome: GameOutcome | null): ReadonlySet<number> {
  return outcome?.kind === "win"
    ? new Set(outcome.lines.flatMap((line) => line.cells))
    : new Set();
}

function resultTitle(state: GameState): string {
  const outcome = state.outcome;
  if (outcome?.kind === "draw") {
    return outcome.reason === "board-full"
      ? "Draw: the board is full"
      : "Draw: a shared win";
  }
  const winner = state.players.find((p) => p.id === winnerId(outcome));
  const suffix =
    outcome?.kind === "last-standing" ? " (last one standing)" : "";
  return `${winner?.name ?? "Someone"} wins!${suffix}`;
}
