# BotArena — dossier

A complete, playable browser app where two autonomous bot strategies duel
over sealed-bid delivery orders. Static files only (`game/index.html` +
`game/engine.js`), no network requests, no build step: open
`game/index.html` in desktop Chrome, or serve the folder with any static
server.

## The discipline, exactly as briefed

- A duel is **30 delivery orders** per leg. Each order needs **1–5 capacity
  units** and has a price ceiling of **8–28 points**.
- Each bot starts each leg with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their
  own remaining capacity. Each submits one hidden integer bid, or passes.
- A bid is valid only **above cost** (3 points per capacity unit), **not
  above the ceiling**, and with **enough capacity** left. An order with no
  valid bid goes to nobody.
- The **lowest valid bid wins**; equal bids go to the fixed seat priority
  (seat 0, shown in the app). The winner spends the capacity and earns
  `bid − cost`.
- The same order sequence is played again with the **seats swapped**, each
  bot starting again at 24 capacity. Higher total wins; equal totals draw.

## Screens (all driven by the real engine)

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause and
   step forward/back through all 60 rounds. Sealed bids flip-reveal each
   step, the winner's card pulses with a `+earned` badge and the capacity
   spent, and a settlement banner closes the duel with score, seed and
   log hash.
2. **Replay** — reopen any finished duel from its seed and step order by
   order, with a plain-language explanation of why each order was won or
   lost. Seed and duel-log hash are shown large.
3. **Leaderboard** — round-robin of all built-in bots, each pair in both
   seat orders: wins, draws, losses, league points (3/1/0), average score.
4. **Version comparison** — bot v1 vs v2 against the same three opponents
   on the same three seeds, score difference plus every order whose result
   changed.
5. **Developer** — the bot interface (a JavaScript function receiving the
   visible state, returning a bid or `null` to pass), an in-page custom
   bot editor (write a bot, duel a built-in immediately, open the result
   in Replay; friendly syntax/runtime errors, page globals shadowed), and
   JSON export/import of a full duel log with hash validation on import.

## Bots and balance

Capacity is the scarce resource (24 units against ~90 units of demand), so
every bot paces it — reserving capacity for later orders unless an order
pays exceptionally well per unit — while keeping a distinct style:
**Sprint** bids low to win volume, **Marge** holds out for margin,
**Taktik** adapts to remaining capacity per order left, **Zufall-fix** is
seeded pseudo-random within a sensible band. Each family ships a v1
(legacy unpaced) / v2 (tuned) pair for version comparison.

Measured over 300 round-robin league seeds (1,800 duels per bot): Sprint
50.4%, Marge 46.6%, Taktik 48.3%, Zufall-fix 50.4% of duels won; a second,
unseen seed set gives 46–53%. `node tools/verify.mjs` recomputes a
60-seed league and prints one line of JSON (`ok`, `botName`, `arena`,
`seeds`, `replays`, `winRate`, `avgMargin`, `judge`) from the shipped
engine — nothing is hard-coded.

## Determinism

Orders come from the seed via a seeded PRNG; every bot is a pure function
of the visible state (no `Math.random()`, no clock, no network). The same
seed and the same two bots always produce the identical duel log and hash
(example: seed `arena-1`, Taktik vs Sprint, hash `1cfca4d9654f`). Duel
logs (`botarena-duel/1`) export/import as JSON; import rejects a log whose
hash does not match its contents.

## Run and test

```sh
# open the app
open game/index.html        # or serve statically

node tests/engine.test.mjs  # 13 tests: rules, determinism, balance, custom bots
node tools/verify.mjs       # one-line JSON self-check
node main.ts ./out          # writes game/, screenshots/, dossier.json to ./out
```

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to `/output` and writes `dossier.json` with `buildDossier`
from the vendored make.fun game library (`vendor/makefun-game.ts`,
unchanged), under the bounty's gate caps.

Screenshots in `screenshots/` are programmatic renders from real engine
data (`tools/make_screenshots.py`), 1280×800, cover first; the seed and
log hash are set large on the arena and replay shots.
