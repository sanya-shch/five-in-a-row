import {
  BOARD_SIZE,
  CELL_COUNT,
  SUBGRID_COUNT,
  SUBGRID_SIZE,
} from "../core/constants";
import { subgridLabel } from "../app/match-log";
import type { Rotation } from "../core/game-types";
import { toCoords } from "../core/board";
import type { Board, RotationDirection } from "../core/types";
import { el, prefersReducedMotion } from "./dom";
import { icon } from "./icons";

export interface BoardProps {
  // what is really on the board
  readonly board: Board;
  // the board as the pending draft would leave it
  readonly preview: Board;
  // where the pending token ends up in `preview`
  readonly pendingIndex: number | null;
  readonly rotation: Rotation | null;
  readonly rotationAnimation: RotationDirection | null;
  readonly winning: ReadonlySet<number>;
  // step 1: empty cells can be picked
  readonly canPlace: boolean;
  // step 2: subgrids show their rotate buttons
  readonly canRotate: boolean;
}

export interface BoardCallbacks {
  onCell(index: number): void;
  onRotate(rotation: Rotation): void;
}

export interface BoardView {
  readonly element: HTMLElement;
  update(props: BoardProps): void;
}

interface SubgridParts {
  readonly element: HTMLElement;
  readonly buttons: Record<RotationDirection, HTMLButtonElement>;
}

const DIRECTION_LABEL: Record<RotationDirection, string> = {
  cw: "clockwise",
  ccw: "counter-clockwise",
};

// Built once; update() only flips attributes, so 81 cells stay cheap to redraw.
export function createBoardView(callbacks: BoardCallbacks): BoardView {
  const cells: HTMLButtonElement[] = [];
  const subgrids: SubgridParts[] = [];
  const root = el("div", {
    class: "board",
    attrs: {
      role: "group",
      "aria-label":
        "Game board. Use arrow keys to move between available cells.",
    },
  });

  for (let subgrid = 0; subgrid < SUBGRID_COUNT; subgrid++) {
    const grid = el("div", { class: "subgrid" });
    const buttons = {
      ccw: rotateButton(subgrid, "ccw", callbacks),
      cw: rotateButton(subgrid, "cw", callbacks),
    };
    const frame = el("div", { class: "subgrid__frame" }, grid);
    const element = el(
      "div",
      { class: "subgrid__wrap" },
      frame,
      buttons.ccw,
      buttons.cw,
    );
    subgrids.push({ element: frame, buttons });
    root.append(element);

    for (let local = 0; local < SUBGRID_SIZE * SUBGRID_SIZE; local++) {
      const row =
        Math.floor(subgrid / SUBGRID_SIZE) * SUBGRID_SIZE +
        Math.floor(local / SUBGRID_SIZE);
      const col =
        (subgrid % SUBGRID_SIZE) * SUBGRID_SIZE + (local % SUBGRID_SIZE);
      const index = row * BOARD_SIZE + col;
      const cell = el("button", {
        class: "cell",
        attrs: { type: "button", "data-index": index },
        on: {
          click: () => {
            callbacks.onCell(index);
          },
        },
      });
      cells[index] = cell;
      grid.append(cell);
    }
  }

  let lastRotation: Rotation | null = null;
  let activeCellIndex = 0;

  // Treat the board as one keyboard stop; arrow keys move between cells.
  root.addEventListener("keydown", (event: KeyboardEvent) => {
    const target = event.target;
    if (
      !(target instanceof HTMLButtonElement) ||
      !target.classList.contains("cell")
    )
      return;
    const offsets: Record<string, readonly [number, number]> = {
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
    };
    const offset = offsets[event.key];
    if (!offset) return;

    const current = Number(target.dataset["index"]);
    let row = Math.floor(current / BOARD_SIZE) + offset[0];
    let col = (current % BOARD_SIZE) + offset[1];
    while (row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE) {
      const nextIndex = row * BOARD_SIZE + col;
      const nextCell = cells[nextIndex];
      if (nextCell && !nextCell.disabled) {
        event.preventDefault();
        activeCellIndex = nextIndex;
        cells.forEach((cell, index) => {
          cell.tabIndex = index === activeCellIndex ? 0 : -1;
        });
        nextCell.focus();
        return;
      }
      row += offset[0];
      col += offset[1];
    }
  });

  const animateTurn = (
    next: Rotation | null,
    direction: RotationDirection | null,
  ): void => {
    // Animate each button click by exactly 90 degrees. Clearing the draft on
    // confirm/undo never animates the board back.
    if (next && direction && !prefersReducedMotion()) {
      const sign = direction === "cw" ? -1 : 1;
      subgrids[next.subgrid]?.element.animate(
        [
          { transform: `rotate(${90 * sign}deg)` },
          { transform: "rotate(0deg)" },
        ],
        { duration: 260, easing: "cubic-bezier(0.3, 0.7, 0.3, 1)" },
      );
    }
    lastRotation = next;
  };

  return {
    element: root,
    update: (props) => {
      for (let index = 0; index < CELL_COUNT; index++) {
        const cell = cells[index];
        if (!cell) continue;
        const color = props.preview[index] ?? null;
        const isEmpty = props.board[index] === null;
        const isPending = index === props.pendingIndex;

        cell.dataset["color"] = color ?? "empty";
        cell.classList.toggle("cell--pending", isPending);
        cell.classList.toggle("cell--win", props.winning.has(index));
        // a pending token can be picked again to take it back
        cell.disabled = !(props.canPlace && isEmpty);
        cell.setAttribute("aria-label", describeCell(index, color, isPending));
      }

      if (cells[activeCellIndex]?.disabled) {
        activeCellIndex = cells.findIndex((cell) => !cell.disabled);
      }
      cells.forEach((cell, index) => {
        cell.tabIndex = index === activeCellIndex && !cell.disabled ? 0 : -1;
      });

      subgrids.forEach((parts, subgrid) => {
        const chosen = props.rotation?.subgrid === subgrid;
        parts.element.parentElement?.classList.toggle(
          "subgrid__wrap--chosen",
          chosen,
        );
        for (const direction of ["ccw", "cw"] as const) {
          const button = parts.buttons[direction];
          button.hidden = !props.canRotate;
          button.classList.toggle(
            "rotate-btn--on",
            chosen && props.rotation.direction === direction,
          );
          button.setAttribute(
            "aria-pressed",
            String(chosen && props.rotation.direction === direction),
          );
        }
      });

      if (
        props.rotationAnimation !== null ||
        !sameRotation(lastRotation, props.rotation)
      ) {
        animateTurn(props.rotation, props.rotationAnimation);
      }
    },
  };
}

function rotateButton(
  subgrid: number,
  direction: RotationDirection,
  callbacks: BoardCallbacks,
): HTMLButtonElement {
  const button = el(
    "button",
    {
      class: `rotate-btn rotate-btn--${direction}`,
      attrs: {
        type: "button",
        "aria-label": `Turn ${subgridLabel(subgrid)} ${DIRECTION_LABEL[direction]}`,
        "aria-pressed": false,
      },
      on: {
        click: () => {
          callbacks.onRotate({ subgrid, direction });
        },
      },
    },
    icon(direction === "cw" ? "rotate-cw" : "rotate-ccw", 16),
  );
  button.hidden = true;
  return button;
}

function sameRotation(a: Rotation | null, b: Rotation | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.subgrid === b.subgrid &&
      a.direction === b.direction &&
      (a.turns ?? 1) === (b.turns ?? 1))
  );
}

function describeCell(
  index: number,
  color: string | null,
  pending: boolean,
): string {
  const { row, col } = toCoords(index);
  const where = `Row ${row + 1}, column ${col + 1}`;
  if (color === null) return `${where}, empty`;
  return pending
    ? `${where}, your pending ${color} marble`
    : `${where}, ${color}`;
}
