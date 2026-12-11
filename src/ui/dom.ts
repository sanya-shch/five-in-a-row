// Tiny DOM helpers. Text always goes through text nodes, never innerHTML, so
// player names can never inject markup.

export type Child = Node | string | false | null | undefined;
export type Unmount = () => void;

type Handlers = {
  [E in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[E]) => void;
};

export interface ElProps<K extends keyof HTMLElementTagNameMap> {
  class?: string;
  text?: string;
  // HTML attributes; `true` sets a boolean attribute, `false` leaves it out
  attrs?: Record<string, string | number | boolean>;
  // DOM properties such as `disabled` or `value`
  props?: Partial<HTMLElementTagNameMap[K]>;
  on?: Handlers;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElProps<K> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.class) node.className = options.class;
  if (options.text !== undefined) node.textContent = options.text;

  for (const [name, value] of Object.entries(options.attrs ?? {})) {
    if (value === false) continue;
    node.setAttribute(name, value === true ? "" : String(value));
  }
  if (options.props) Object.assign(node, options.props);

  // listeners die with the element, so only global subscriptions need cleanup
  for (const [type, handler] of Object.entries(options.on ?? {})) {
    node.addEventListener(type, handler as EventListener);
  }

  append(node, children);
  return node;
}

export function append(parent: ParentNode, children: readonly Child[]): void {
  for (const child of children) {
    if (child === false || child === null || child === undefined) continue;
    parent.append(child);
  }
}

// Collects cleanup work (store subscriptions, timers) so a screen can undo it
// all in one call when it is unmounted.
export interface Scope {
  add(dispose: () => void): void;
  dispose(): void;
}

export function createScope(): Scope {
  let disposers: (() => void)[] = [];
  return {
    add: (dispose) => {
      disposers.push(dispose);
    },
    dispose: () => {
      const pending = disposers.reverse();
      disposers = [];
      for (const dispose of pending) dispose();
    },
  };
}

export function setText(node: Node, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Implements the expected arrow-key and roving-tabindex behavior for ARIA radio groups. */
export function setupRadioGroup(
  group: HTMLElement,
  radios: HTMLButtonElement[],
  getSelected: () => string,
): void {
  const syncTabStops = (): void => {
    const selected = radios.find(
      (radio) => radio.dataset["value"] === getSelected() && !radio.disabled,
    );
    const fallback = radios.find((radio) => !radio.disabled);
    for (const radio of radios) {
      radio.tabIndex = radio === (selected ?? fallback) ? 0 : -1;
    }
  };

  group.addEventListener("keydown", (event: KeyboardEvent) => {
    const keys = [
      "ArrowRight",
      "ArrowDown",
      "ArrowLeft",
      "ArrowUp",
      "Home",
      "End",
    ];
    if (!keys.includes(event.key)) return;

    const available = radios.filter((radio) => !radio.disabled);
    if (available.length === 0) return;

    const current = available.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    let next = current < 0 ? 0 : current;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = available.length - 1;
    else if (event.key === "ArrowRight" || event.key === "ArrowDown")
      next = (next + 1) % available.length;
    else next = (next - 1 + available.length) % available.length;

    event.preventDefault();
    const radio = available[next];
    if (!radio) return;
    radio.click();
    radio.focus();
    syncTabStops();
  });

  syncTabStops();
}
