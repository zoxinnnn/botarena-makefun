"use strict";
/* BotArena engine — pure, deterministic, no network, no DOM.
   Works in the browser (window.BotArenaEngine) and in Node (module.exports). */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BotArenaEngine = api;
})(typeof self !== "undefined" ? self : this, function () {
  const ORDERS_PER_LEG = 30;
  const START_CAPACITY = 24;
  const COST_PER_UNIT = 3;

  /* ---------- deterministic hashing / RNG ---------- */
  function hashString(str) {
    // cyrb53 — small, stable across platforms.
    let h1 = 0xdeadbeef ^ 0;
    let h2 = 0x41c6ce57 ^ 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }
  function shortHash(str) {
    const n = hashString(str);
    return n.toString(16).padStart(14, "0").slice(0, 12);
  }
  function mulberry32(seedInt) {
    let a = seedInt >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rngFor(seed, salt) {
    return mulberry32(hashString(String(seed) + "::" + salt) % 4294967296);
  }

  /* ---------- orders ---------- */
  function generateOrders(seed) {
    const rng = rngFor(seed, "orders");
    const orders = [];
    for (let i = 0; i < ORDERS_PER_LEG; i++) {
      const size = 1 + Math.floor(rng() * 5); // 1..5
      const cost = size * COST_PER_UNIT;
      // Ceiling in [8, 28], and always at least cost+2 so a profitable
      // valid bid exists; the spread above cost is what bots compete over.
      const lo = Math.max(8, cost + 2);
      const ceiling = lo + Math.floor(rng() * (28 - lo + 1));
      orders.push({ index: i, size, ceiling, cost });
    }
    return orders;
  }

  /* ---------- bid validity ---------- */
  // Returns {valid, reason}. A bid is null (pass) or an integer.
  function validateBid(bid, order, capacityLeft) {
    if (bid === null || bid === undefined) return { valid: false, pass: true, reason: "passed" };
    if (!Number.isInteger(bid)) return { valid: false, reason: "bid is not an integer" };
    if (capacityLeft < order.size) return { valid: false, reason: "not enough capacity (" + capacityLeft + " left, needs " + order.size + ")" };
    if (bid <= order.cost) return { valid: false, reason: "bid " + bid + " is not above cost " + order.cost };
    if (bid > order.ceiling) return { valid: false, reason: "bid " + bid + " is above ceiling " + order.ceiling };
    return { valid: true, reason: "valid" };
  }

  /* ---------- built-in bots ----------
     A bot is a function(state) -> integer bid | null (pass).
     state = { seed, leg, orderIndex, ordersLeft, size, ceiling, cost,
               myCapacity, myScore, seat }
     Bots only see what the brief allows: order size, ceiling, own capacity
     (plus public duel context: seed, position, own score, seat). */
  function clampBid(state, bid) {
    if (state.myCapacity < state.size) return null;
    bid = Math.round(bid);
    if (bid <= state.cost || bid > state.ceiling) return null;
    return bid;
  }
  /* Capacity is the scarce resource (24 units vs ~90 units of demand), so
     every competitive bot paces it: keep a reserve for the orders still to
     come unless this order pays exceptionally well per capacity unit.
     The four styles differ in bid fraction and selectivity, tuned so each
     wins roughly 40–55% of round-robin duels over hundreds of seeds. */
  function valuePerUnit(state) { return (state.ceiling - state.cost) / state.size; }
  function paceOk(state, reservePerOrder, exceptionalValue) {
    if (state.ordersLeft <= 4) return true;
    const reserve = (state.ordersLeft - 1) * reservePerOrder;
    return state.myCapacity - state.size >= reserve || valuePerUnit(state) >= exceptionalValue;
  }
  function sprintBid(state) {
    // Low bids to win volume — but only on orders worth the capacity.
    const spread = state.ceiling - state.cost;
    if (state.size > 3 && state.ordersLeft > 6) return null;
    if (valuePerUnit(state) < 2.2 && state.ordersLeft > 5) return null;
    if (!paceOk(state, 0.45, 6)) return null;
    return clampBid(state, state.cost + Math.max(1, Math.round(spread * 0.17)));
  }
  function margeBid(state) {
    // Holds out for margin: high fraction, passes on thin value.
    const spread = state.ceiling - state.cost;
    if (spread < 5 && state.ordersLeft > 5) return null;
    if (valuePerUnit(state) < 2.2 && state.ordersLeft > 5) return null;
    if (!paceOk(state, 0.5, 7)) return null;
    return clampBid(state, state.cost + Math.ceil(spread * 0.58));
  }
  function taktikBid(state, version) {
    if (state.myCapacity < state.size) return null;
    const spread = state.ceiling - state.cost;
    if (spread < 1) return null;
    const perOrder = state.myCapacity / Math.max(1, state.ordersLeft);
    if (version === 1) {
      // v1 (legacy): fraction by capacity pressure, no selectivity/pacing.
      const frac = perOrder >= 1.4 ? 0.3 : perOrder >= 0.9 ? 0.5 : 0.7;
      return clampBid(state, state.cost + Math.max(1, Math.round(spread * frac)));
    }
    // v2: selective, paced, fraction adapts to capacity pressure;
    // in the endgame leftover capacity is spent cheaply.
    if (valuePerUnit(state) < 1.0 && state.ordersLeft > 5) return null;
    if (!paceOk(state, 0.35, 6)) return null;
    let frac;
    if (state.ordersLeft <= 4) frac = 0.18;
    else frac = perOrder >= 1.6 ? 0.26 : perOrder >= 1.0 ? 0.4 : perOrder >= 0.6 ? 0.54 : 0.54;
    return clampBid(state, state.cost + Math.max(1, Math.round(spread * frac)));
  }
  function zufallBid(state) {
    // Seeded pseudo-random fraction, but within a sensible band and
    // usually skipping poor-value orders — random, not reckless.
    if (state.myCapacity < state.size) return null;
    const rng = rngFor(state.seed, "zufall:" + state.leg + ":" + state.orderIndex + ":" + state.seat);
    const spread = state.ceiling - state.cost;
    if (rng() < 0.05 && state.ordersLeft > 4) return null;
    if (valuePerUnit(state) < 3.2 && rng() < 0.7 && state.ordersLeft > 5) return null;
    if (!paceOk(state, 0.6, 7) && rng() < 0.8) return null;
    const frac = 0.08 + rng() * 0.47;
    return clampBid(state, state.cost + 1 + Math.floor(spread * frac));
  }
  const BOTS = [
    { id: "sprint", name: "Sprint", tagline: "Bids low to win volume", color: "#ffb454", bid: sprintBid },
    { id: "marge", name: "Marge", tagline: "Holds out for margin", color: "#7ee0a3", bid: margeBid },
    { id: "taktik", name: "Taktik", tagline: "Adapts to capacity and orders left", color: "#6ec3ff",
      bid(state) { return taktikBid(state, 2); } },
    { id: "zufall", name: "Zufall-fix", tagline: "Seeded pseudo-random", color: "#e58cff", bid: zufallBid },
  ];
  // Versioned variants for the comparison screen: v1 is the legacy
  // unpaced strategy, v2 is the current tuned one.
  const VERSIONS = {
    sprint: [
      { id: "sprint-v1", name: "Sprint v1", bid: (s) => (s.size >= 4 && s.ordersLeft > 10 ? null : clampBid(s, s.cost + 1)) },
      { id: "sprint-v2", name: "Sprint v2", bid: sprintBid },
    ],
    marge: [
      { id: "marge-v1", name: "Marge v1", bid: (s) => { const sp = s.ceiling - s.cost; return sp < 4 ? null : clampBid(s, s.cost + Math.ceil(sp * 0.72)); } },
      { id: "marge-v2", name: "Marge v2", bid: margeBid },
    ],
    taktik: [
      { id: "taktik-v1", name: "Taktik v1", bid: (s) => taktikBid(s, 1) },
      { id: "taktik-v2", name: "Taktik v2", bid: (s) => taktikBid(s, 2) },
    ],
    zufall: [
      { id: "zufall-v1", name: "Zufall-fix v1", bid: (s) => {
          if (s.myCapacity < s.size) return null;
          const rng = rngFor(s.seed, "zufall:" + s.leg + ":" + s.orderIndex + ":" + s.seat);
          const spread = s.ceiling - s.cost;
          if (rng() < 0.12) return null;
          return clampBid(s, s.cost + 1 + Math.floor(rng() * spread));
        } },
      { id: "zufall-v2", name: "Zufall-fix v2", bid: zufallBid },
    ],
  };
  /* Custom bots compiled in the Developer editor register here so replay
     and name lookup work for their duels. */
  const CUSTOM_BOTS = {};
  function registerBot(bot) { CUSTOM_BOTS[bot.id] = bot; return bot; }
  function botById(id) {
    const b = BOTS.find((x) => x.id === id);
    if (b) return b;
    if (CUSTOM_BOTS[id]) return CUSTOM_BOTS[id];
    for (const fam of Object.keys(VERSIONS)) {
      const v = VERSIONS[fam].find((x) => x.id === id);
      if (v) return Object.assign({ color: "#cccccc", tagline: "" }, v);
    }
    throw new Error("unknown bot: " + id);
  }

  /* ---------- custom bot compiler (Developer editor) ----------
     Compiles user-written JS into a bot. Accepts a function declaration
     (function myBot(state) {...}), a function/arrow expression, or an
     assignment. Globals that reach outside the page are shadowed, errors
     are captured per call (the bot passes and the error is recorded), and
     a call that takes too long disables the bot for the rest of the duel.
     Note: synchronous JS cannot be interrupted, so a true infinite loop
     in pasted code will still freeze the tab — only run code you trust. */
  const SHADOWED = ["window", "document", "globalThis", "self", "fetch", "XMLHttpRequest",
    "localStorage", "sessionStorage", "location", "navigator", "alert", "Function"];
  function compileCustomBot(source, name) {
    const src = String(source || "").trim();
    if (!src) throw new Error("Write some code first — a function that takes state and returns a bid or null.");
    let factory;
    const decl = src.match(/function\s+([A-Za-z_$][\w$]*)\s*\(/);
    try {
      if (decl) {
        factory = new Function(...SHADOWED, '"use strict";\n' + src + "\nreturn " + decl[1] + ";");
      } else {
        factory = new Function(...SHADOWED, '"use strict";\nreturn (' + src.replace(/;+\s*$/, "") + ");");
      }
    } catch (err) {
      throw new Error("Syntax error: " + err.message);
    }
    let fn;
    try {
      fn = factory(...SHADOWED.map(() => undefined));
    } catch (err) {
      throw new Error("Your code threw while loading: " + err.message);
    }
    if (typeof fn !== "function") {
      throw new Error("That code did not produce a function. Define function myBot(state) { ... } or an arrow function (state) => ...");
    }
    const bot = {
      id: "custom",
      name: String(name || "MyBot").slice(0, 24) || "MyBot",
      tagline: "Custom bot from the Developer editor",
      color: "#ffd166",
      errors: [],
      disabled: false,
      bid(state) {
        if (bot.disabled) return null;
        const t0 = Date.now();
        let out;
        try {
          out = fn(Object.freeze(Object.assign({}, state)));
        } catch (err) {
          bot.errors.push("order " + (state.orderIndex + 1) + ": " + err.message);
          return null;
        }
        if (Date.now() - t0 > 100) {
          bot.disabled = true;
          bot.errors.push("order " + (state.orderIndex + 1) + ": bid took over 100ms — bot disabled for the rest of this duel.");
          return null;
        }
        if (out === undefined) return null;
        return out; // validity (integer/range/capacity) is judged by validateBid
      },
    };
    // Smoke test so obvious mistakes surface before the duel starts.
    const sample = { seed: "test", leg: 0, orderIndex: 0, ordersLeft: 30, size: 2,
      ceiling: 20, cost: 6, myCapacity: 24, myScore: 0, seat: 0 };
    const probe = bot.bid(sample);
    if (bot.errors.length) throw new Error("Your bot threw on a test order: " + bot.errors[0]);
    if (probe !== null && !Number.isInteger(probe)) {
      throw new Error("Your bot must return an integer bid or null to pass — the test order returned " + JSON.stringify(probe) + ".");
    }
    bot.errors.length = 0;
    return registerBot(bot);
  }

  /* ---------- one leg ---------- */
  // seat0/seat1 are bot objects. Seat 0 holds the fixed tie priority.
  function playLeg(orders, seat0, seat1, seed, legIndex) {
    const bots = [seat0, seat1];
    const capacity = [START_CAPACITY, START_CAPACITY];
    const score = [0, 0];
    const rounds = [];
    for (const order of orders) {
      const bids = bots.map((bot, seat) => {
        const state = {
          seed, leg: legIndex, orderIndex: order.index,
          ordersLeft: ORDERS_PER_LEG - order.index,
          size: order.size, ceiling: order.ceiling, cost: order.cost,
          myCapacity: capacity[seat], myScore: score[seat], seat,
        };
        let raw;
        try { raw = bot.bid(state); } catch (err) { raw = null; }
        return raw === undefined ? null : raw;
      });
      const checks = bids.map((bid, seat) => validateBid(bid, order, capacity[seat]));
      let winnerSeat = null;
      let why;
      const validSeats = [0, 1].filter((s) => checks[s].valid);
      if (validSeats.length === 0) {
        why = "No valid bid — order unfilled. " + bots.map((b, s) => b.name + " " + (bids[s] === null ? "passed" : "bid " + bids[s] + " (" + checks[s].reason + ")")).join("; ") + ".";
      } else if (validSeats.length === 1) {
        winnerSeat = validSeats[0];
        const other = 1 - winnerSeat;
        why = bots[winnerSeat].name + " wins with the only valid bid (" + bids[winnerSeat] + "); " +
          bots[other].name + " " + (bids[other] === null ? "passed" : "bid " + bids[other] + " — " + checks[other].reason) + ".";
      } else if (bids[0] === bids[1]) {
        winnerSeat = 0; // fixed seat priority
        why = "Equal bids at " + bids[0] + " — seat priority gives the order to seat 0 (" + bots[0].name + ").";
      } else {
        winnerSeat = bids[0] < bids[1] ? 0 : 1;
        why = bots[winnerSeat].name + " wins: lowest valid bid " + bids[winnerSeat] +
          " beats " + bids[1 - winnerSeat] + ".";
      }
      let earned = 0;
      if (winnerSeat !== null) {
        earned = bids[winnerSeat] - order.cost;
        capacity[winnerSeat] -= order.size;
        score[winnerSeat] += earned;
      }
      rounds.push({
        index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost,
        bids: bids.slice(),
        valid: checks.map((c) => c.valid),
        winnerSeat, winnerId: winnerSeat === null ? null : bots[winnerSeat].id,
        earned, why,
        capacityAfter: capacity.slice(), scoreAfter: score.slice(),
      });
    }
    return { leg: legIndex, seatIds: bots.map((b) => b.id), rounds, scores: score.slice(), capacityLeft: capacity.slice() };
  }

  /* ---------- a full duel: same orders, seats swapped ---------- */
  function playDuel(seed, botAId, botBId) {
    const botA = botById(botAId);
    const botB = botById(botBId);
    const orders = generateOrders(seed);
    const leg1 = playLeg(orders, botA, botB, seed, 0); // A seat0, B seat1
    const leg2 = playLeg(orders, botB, botA, seed, 1); // swapped
    const totals = {
      [botAId]: leg1.scores[0] + leg2.scores[1],
      [botBId]: leg1.scores[1] + leg2.scores[0],
    };
    // Same-bot duels: totals collapse to one key; handle by seat totals.
    const totalA = leg1.scores[0] + leg2.scores[1];
    const totalB = leg1.scores[1] + leg2.scores[0];
    const winnerId = totalA === totalB ? null : totalA > totalB ? botAId : botBId;
    const log = {
      format: "botarena-duel/1",
      seed: String(seed), botA: botAId, botB: botBId,
      orders, legs: [leg1, leg2],
      totalA, totalB, totals, winnerId,
      draw: totalA === totalB,
    };
    log.hash = shortHash(JSON.stringify([log.seed, log.botA, log.botB, log.orders, log.legs, totalA, totalB]));
    return log;
  }

  /* ---------- leaderboard: round-robin, both seat orders ---------- */
  function leaderboard(seed) {
    const rows = {};
    for (const b of BOTS) rows[b.id] = { id: b.id, name: b.name, color: b.color, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0, duels: 0 };
    const duels = [];
    for (let i = 0; i < BOTS.length; i++) {
      for (let j = i + 1; j < BOTS.length; j++) {
        // One duel already plays both seat orders (two legs); to honour
        // "each pair, both seat orders" as separate duels we also run the
        // mirrored pairing on a derived seed.
        for (const [a, b, s] of [[BOTS[i].id, BOTS[j].id, seed], [BOTS[j].id, BOTS[i].id, String(seed) + "-mirror"]]) {
          const d = playDuel(s, a, b);
          duels.push(d);
          const ra = rows[a], rb = rows[b];
          ra.duels++; rb.duels++;
          ra.scoreSum += d.totalA; rb.scoreSum += d.totalB;
          if (d.draw) { ra.draws++; rb.draws++; ra.points += 1; rb.points += 1; }
          else if (d.winnerId === a) { ra.wins++; rb.losses++; ra.points += 3; }
          else { rb.wins++; ra.losses++; rb.points += 3; }
        }
      }
    }
    const table = Object.values(rows)
      .map((r) => Object.assign({}, r, { avgScore: r.duels ? Math.round((r.scoreSum / r.duels) * 10) / 10 : 0 }))
      .sort((x, y) => y.points - x.points || y.avgScore - x.avgScore || x.name.localeCompare(y.name));
    return { seed: String(seed), table, duels };
  }

  /* ---------- version comparison ---------- */
  function compareVersions(familyId, seed) {
    const versions = VERSIONS[familyId];
    if (!versions) throw new Error("unknown family: " + familyId);
    const opponents = BOTS.filter((b) => b.id !== familyId).slice(0, 3);
    const seeds = [String(seed), String(seed) + "-2", String(seed) + "-3"];
    const perOpponent = [];
    const changedOrders = [];
    let totalX = 0, totalY = 0;
    for (const opp of opponents) {
      let xScore = 0, yScore = 0, oppVsX = 0, oppVsY = 0;
      for (const s of seeds) {
        const dx = playDuel(s, versions[0].id, opp.id);
        const dy = playDuel(s, versions[1].id, opp.id);
        xScore += dx.totalA; oppVsX += dx.totalB;
        yScore += dy.totalA; oppVsY += dy.totalB;
        for (let leg = 0; leg < 2; leg++) {
          for (let r = 0; r < ORDERS_PER_LEG; r++) {
            const rx = dx.legs[leg].rounds[r];
            const ry = dy.legs[leg].rounds[r];
            const xWon = rx.winnerId === versions[0].id;
            const yWon = ry.winnerId === versions[1].id;
            if (xWon !== yWon || (xWon && yWon && rx.earned !== ry.earned)) {
              changedOrders.push({
                opponent: opp.name, seed: s, leg: leg + 1, order: r + 1,
                size: rx.size, ceiling: rx.ceiling,
                x: xWon ? "won +" + rx.earned : "lost",
                y: yWon ? "won +" + ry.earned : "lost",
              });
            }
          }
        }
      }
      totalX += xScore; totalY += yScore;
      perOpponent.push({ opponent: opp.name, opponentId: opp.id, xScore, yScore, oppVsX, oppVsY, diff: yScore - xScore });
    }
    return {
      family: familyId, seed: String(seed), seeds,
      versionX: versions[0].name, versionY: versions[1].name,
      perOpponent, totalX, totalY, diff: totalY - totalX, changedOrders,
    };
  }

  /* ---------- export / import ---------- */
  function exportLog(log) { return JSON.stringify(log, null, 2); }
  function importLog(text) {
    const log = JSON.parse(text);
    if (!log || log.format !== "botarena-duel/1") throw new Error("not a botarena-duel/1 log");
    if (!Array.isArray(log.orders) || log.orders.length !== ORDERS_PER_LEG) throw new Error("log must hold exactly 30 orders");
    if (!Array.isArray(log.legs) || log.legs.length !== 2) throw new Error("log must hold two legs");
    for (const leg of log.legs) {
      if (!Array.isArray(leg.rounds) || leg.rounds.length !== ORDERS_PER_LEG) throw new Error("each leg must hold 30 rounds");
    }
    const recomputed = shortHash(JSON.stringify([log.seed, log.botA, log.botB, log.orders, log.legs, log.totalA, log.totalB]));
    if (log.hash !== recomputed) throw new Error("hash mismatch: log was modified (expected " + log.hash + ", got " + recomputed + ")");
    return log;
  }

  return {
    ORDERS_PER_LEG, START_CAPACITY, COST_PER_UNIT,
    BOTS, VERSIONS, botById, registerBot, compileCustomBot,
    generateOrders, validateBid,
    playLeg, playDuel, leaderboard, compareVersions,
    exportLog, importLog, shortHash, hashString,
  };
});
