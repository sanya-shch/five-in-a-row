# Five in a Row

A multiplayer rotating-grid game (a Pentago variant on a 9x9 board made of nine
3x3 subgrids). Place a token, turn one subgrid by 90 degrees, and line up five
of your color.

The project is being rewritten as a framework-free TypeScript app that runs
entirely in the browser and is hosted on GitHub Pages. There is no backend:
players will be connected peer to peer over WebRTC.

![main](assets/main.png)
![game-setup](assets/game-setup.png)
![room-host-panel](assets/room-host-panel.png)
![game](assets/game.png)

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

## Composing a turn

A player builds a turn locally with the pure helpers in
`src/core/turn-draft.ts`: pick a cell, optionally pick a rotation, undo step by
step, preview the board, then confirm. Confirming sends one atomic `commitTurn`
action. `canConfirm` asks the rules engine itself, so the UI never duplicates a
rule.

## Online play

There is no server. The host's browser owns the one true game state, and guests
send it intents.

- `Transport` (`src/net/transport.ts`) is the only thing the game needs from a
  peer-to-peer library: send, broadcast, and peer join and leave events. A
  WebRTC adapter implements it; tests use an in-memory network
  (`src/net/memory-transport.ts`) with a manual clock, so every networking test
  is deterministic.
- The host (`src/app/host-session.ts`) runs every guest action through the same
  pure `applyAction` that guests use for quick local checks, then pushes the
  full state (a few hundred bytes) to everybody. Messages are versioned,
  validated and size-limited (`src/net/protocol.ts`); snapshots are checked with
  `isGameState` before they are used.
- Room codes have 4 characters. With no central registry, a new host listens in
  the room for a moment and picks another code if an existing host answers
  (`claimRoom`).
- Each guest picks a random player id and secret for the room. The secret goes
  only to a peer that announced itself as host, and it is what lets a guest take
  the seat back after a reconnect. It is never part of the shared state.
- Heartbeats run every 3 s; 10 s of silence counts as a dropped connection. The
  host keeps a dropped player's seat for 40 s, then removes them as if they had
  left (the turn passes on). Guests keep looking for the host for 45 s. All of
  this is configurable through `Timing`.
- The host saves its room (state, secrets, log) after every change through a
  `RoomStore`. After a refresh, a new host session built with `restore` marks
  every guest as offline, and guests that were still retrying walk back in.

### Connecting for real

`src/net/trystero.ts` is the only file that imports the Trystero library
(0.27+, default Nostr signaling, throwaway identities). The adapter itself
(`src/net/trystero-transport.ts`) is tested against a fake library, and the whole
online test suite runs a second time through it.

Players behind strict NATs may need a TURN relay; set `VITE_TURN_*` (see
`.env.example`). Public Nostr relays only see that somebody joined a room
topic, not the game itself, which flows directly between browsers.

Open the game with `?net=tabs` to link tabs of one browser through
`BroadcastChannel`, with no network at all. It is the quickest way to try online
play alone and what the end-to-end checks use.

What survives a refresh: a host's room (state, seats and log) and a guest's seat
are saved in `localStorage`. The landing screen offers "Resume room" or "Rejoin
room"; guests of a resumed room reconnect on their own.

This is a game between friends, not a hardened service: whoever joins a room
code is trusted to play fair, and the host is trusted completely.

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
