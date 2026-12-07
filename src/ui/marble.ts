import type { PlayerColor } from "../core/types";
import { el } from "./dom";

// A glossy token; the color comes from CSS through the data attribute.
export function marble(color: PlayerColor, className = ""): HTMLSpanElement {
  return el("span", {
    class: `marble ${className}`.trim(),
    attrs: { "data-color": color, "aria-hidden": true },
  });
}
