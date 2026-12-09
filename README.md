# Five in a Row

A multiplayer rotating-grid game (a Pentago variant on a 9x9 board made of nine
3x3 subgrids). Place a token, turn one subgrid by 90 degrees, and line up five
of your color.

The project is being rewritten as a framework-free TypeScript app that runs
entirely in the browser and is hosted on GitHub Pages. There is no backend:
players will be connected peer to peer over WebRTC.

## Development

Requires Node 22 or newer.

```sh
npm install
npm run dev          # local dev server
npm run check        # typecheck + lint + format check + tests
npm run format       # apply Prettier
npm run build        # production build into dist/
```

## Layout

```
src/
  core/    pure game rules (no DOM, no network)
  net/     transport interface, wire protocol, scheduler, room codes
  app/     state and sessions: store, router, match log, local, host and guest
           sessions, saved rooms
  ui/      DOM code: el() helper, components, screens, shell
  styles/  plain CSS: tokens, base, components, screens
  main.ts  composition root
```

## Rules engine

`src/core/game.ts` exposes one pure function, `applyAction(state, actorId,
action)`, which returns the next state or a typed error code. It is meant to run
on the host: peers send actions, the host validates them with `parseAction` and
`applyAction`, then broadcasts the new state. A turn is one atomic
`commitTurn` action (place a token, then optionally rotate a subgrid).

Room rules live in `GameRules` (`src/core/game-types.ts`). The defaults are the
game as currently designed, and every rule is a one-line switch. Search the code
for the tag `RULE-SWITCH` to find each place where a rule is applied.

- Win timing (`checkWinAfterPlacement`, default `true`): five in a row counts
  right after placing a token, before any rotation. To count a win only after
  the rotation, set it to `false` and set `rotationPolicy` to
  `"always-required"`.
- Rotation (`rotationPolicy`, default `"when-empty-subgrid"`): the rotation may
  be skipped while at least one of the nine subgrids holds no token, since
  turning an empty subgrid changes nothing. Once every subgrid has a token, the
  turn must end with a rotation. Other values: `"always-required"` and
  `"always-optional"`.
- Several winners on one turn (`simultaneousWin`, default `"draw"`): a draw.
  With `"mover-first"` the first of the winners in turn order, starting from the
  player who moved, wins instead. The decision is made in `evaluate()` in
  `src/core/game.ts`.

## UI architecture

There is no UI framework. A screen is a function `mount(root, ...) => unmount`
that builds its DOM once, subscribes to a store and returns a cleanup function.
`el()` (`src/ui/dom.ts`) is a thin typed wrapper over `createElement`; text
always goes through text nodes, never `innerHTML`, so player names cannot inject
markup. Subscriptions that outlive an element are collected in a `Scope` and
disposed when the screen unmounts.

The UI talks to the game only through the `Session` interface
(`src/app/session.ts`): a store with the current room state, a store with the
match log, and `dispatch(action)`. The local hot-seat game implements it in
memory; the online game will implement the same interface over WebRTC, so
screens will not change.
