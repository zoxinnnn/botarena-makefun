# BotArena — replayable duel arena for autonomous bots

[![make.fun bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![make.fun rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/zoxinnnn/botarena-makefun/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![make.fun reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/zoxinnnn/botarena-makefun/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A complete, playable browser app in which autonomous bot strategies compete in
replayable sealed-bid duels. Watch a duel order by order, replay a loss move by
move from its seed, run a round-robin league, and compare two versions of your
own bot on identical tasks.

## How to open the app

Open `game/index.html` in desktop Chrome (double-click the file). That is all:
the app is static files (`game/index.html` + `game/engine.js`), makes no
network requests, and needs no build step or server.

Optional deep links for screenshots/sharing, e.g.
`game/index.html?screen=replay&seed=arena-1&a=taktik&b=sprint&step=12`
(screens: `arena`, `replay`, `leaderboard`, `compare`, `developer`).

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders** per leg. Each order needs **1–5
  capacity units** and has a price ceiling of **8–28 points**.
- Each bot starts a leg with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their own
  remaining capacity. Each submits one hidden integer bid, or passes.
- A bid is valid only if it is **above cost** (3 points per capacity unit),
  **not above the ceiling**, and the bot has **enough capacity** left.
- The **lowest valid bid wins**; equal bids go to the fixed seat priority
  (seat 0). The winner spends the capacity and earns `bid − cost`.
- The same order sequence is then played again with the **seats swapped**.
  The higher total score wins the duel; equal totals are a draw.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through all 60 rounds (both legs). Each step reveals both
   sealed bids with an animation, the winner's card pulses with a `+earned`
   badge and the capacity it spent, and a settlement banner shows the final
   result, seed and log hash when the duel ends.
2. **Replay** — reopen any finished duel from its seed and step through every
   order, with an explanation of why each order was won or lost. The seed and
   a short hash of the duel log are shown.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders) with wins, draws, losses, league points (3 per win, 1 per draw)
   and average score.
4. **Version comparison** — run bot version X and version Y against the same
   three opponents on the same three seeds; see the score difference and every
   order where the result changed.
5. **Developer** — the bot interface (below), a **custom bot editor** (write
   a bot in the page and immediately duel a built-in bot, then open the
   result in Replay), plus JSON export/import of a full duel log with hash
   validation on import.

## Built-in bots (deterministic)

Capacity is the scarce resource (24 units against ~90 units of demand), so
every bot paces it — reserving capacity for later orders unless an order
pays exceptionally well per unit — while keeping a distinct style:

- **Sprint** — bids low (~17% of the spread) on small, decent-value orders
  to win volume.
- **Marge** — bids high (~58% of the spread) and passes on thin value,
  holding out for margin.
- **Taktik** — adapts its bid fraction to remaining capacity per order
  left, spending leftover capacity cheaply in the endgame.
- **Zufall-fix** — seeded pseudo-random fraction within a sensible band,
  usually skipping poor-value orders. Random, not reckless.

Balance, measured over 300 round-robin league seeds (1,800 duels per bot):
Sprint wins 50.4%, Marge 46.6%, Taktik 48.3%, Zufall-fix 50.4% of duels
(a second, unseen seed set gives 46–53%). Average scores differ by style —
Sprint wins cheaply, Marge/Taktik score more per duel — but every bot has
a real chance in any pairing.

Each family also ships a v1/v2 pair for the version-comparison screen
(v1 = the legacy unpaced strategy, v2 = the current tuned one).

## Bot interface

A bot is a JavaScript function (or module) that receives the visible state and
returns an integer bid, or `null` to pass:

```js
// state = {
//   seed,          // duel seed (string)
//   leg,           // 0 = first leg, 1 = seat-swapped leg
//   orderIndex,    // 0..29
//   ordersLeft,    // including this order
//   size,          // capacity units this order needs (1..5)
//   ceiling,       // price ceiling in points (8..28)
//   cost,          // size * 3
//   myCapacity,    // your remaining capacity (starts at 24)
//   myScore,       // your running score in this leg
//   seat           // 0 or 1 (seat 0 wins ties)
// }
function myBot(state) {
  if (state.myCapacity < state.size) return null; // pass
  return state.cost + 2; // bid two points above cost
}
```

Bots must be deterministic: the same seed and the same two bots must always
produce exactly the same duel log. Do not use `Math.random()`, the clock, or
the network inside a bot.

## Write your own bot in the app

Open the **Developer** screen, edit the example function, pick an opponent
and a seed, and press **Run duel**. Your bot receives the same visible
state and obeys the same bid rules (integer above cost, not above the
ceiling, enough capacity; anything else counts as a pass). Code runs
locally in the page with page globals (`window`, `document`, `fetch`, …)
shadowed; syntax and runtime errors are caught and reported in plain
language, a bot that throws on an order passes that order, and a bid that
takes over 100 ms disables the bot for the rest of the duel. Synchronous
JavaScript cannot be interrupted, so an infinite loop in pasted code would
freeze the tab — only run code you trust. The result can be opened in
Replay and exported as a duel log like any built-in duel.

## How to add a bot permanently

Add an entry to the `BOTS` array in `game/engine.js`:

```js
{
  id: "mybot",                 // unique, lowercase
  name: "MyBot",               // shown in the UI
  tagline: "Bids cost+2",      // one line
  color: "#ffffff",            // accent colour
  bid: myBot,                  // function(state) -> integer | null
}
```

It immediately appears in the Arena/Replay selectors and the leaderboard.
To make it comparable, also add a `v1`/`v2` pair under `VERSIONS.mybot`.

## Determinism & duel logs

Orders are generated from the seed with a seeded PRNG; every bot is a pure
function of the visible state. A duel log (`botarena-duel/1`) contains the
seed, both bot ids, all 30 orders, both legs round by round, totals, winner
and a short hash of the log. Export/import it as JSON from the Developer
screen; import rejects a log whose hash does not match its contents.

## Tests

```sh
node tests/engine.test.mjs
```

Covers order generation, bid validity, seat swapping, tie priority,
determinism (identical log + hash), leaderboard arithmetic, version
comparison, JSON export/import round-trip with tamper detection, balance
(every bot's win rate over 120 league seeds), and the custom bot compiler
(valid/arrow bots, friendly syntax/runtime errors, shadowed globals,
slow-bot disabling).

Screenshots are programmatic renders from real engine data
(`python3 tools/make_screenshots.py`), 1280×800, cover first, not browser
captures; the example duel is seed `arena-1`, Taktik vs Sprint, log hash
`1cfca4d9654f`, set large on the arena and replay shots. In this repository
they ship embedded as base64 JPEG in `screenshots-data.ts` (so the repo can
be pushed through text-only tooling without corrupting binaries);
`node main.ts` decodes them byte-for-byte into `screenshots/*.jpg` in the
output directory.

## Entry build

```sh
node main.ts            # writes game/, screenshots/ and dossier.json to /output
node main.ts ./out      # …or to a directory of your choice
node tools/verify.mjs   # one-line JSON self-check over 60 league seeds
```

`dossier.json` is written by `buildDossier` from the vendored make.fun
game library (`vendor/makefun-game.ts`, unchanged) under the bounty's gate
caps. See `dossier.md` for the judge-facing summary.

## License

MIT — see `LICENSE`.
