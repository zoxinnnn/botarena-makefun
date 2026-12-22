import assert from "node:assert";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const E = require("../game/engine.js");

let passed = 0;
function check(name, fn) { fn(); passed++; console.log("ok -", name); }

check("orders: exactly 30, size 1-5, ceiling 8-28, cost=size*3", () => {
  for (const seed of ["a", "arena-1", "12345", ""]) {
    const orders = E.generateOrders(seed);
    assert.equal(orders.length, 30);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5, JSON.stringify(o));
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28, JSON.stringify(o));
      assert.equal(o.cost, o.size * 3);
    }
  }
});

check("bid validity rules", () => {
  const order = { size: 2, ceiling: 20, cost: 6 };
  assert.equal(E.validateBid(null, order, 24).valid, false);
  assert.equal(E.validateBid(6, order, 24).valid, false, "bid == cost invalid");
  assert.equal(E.validateBid(5, order, 24).valid, false, "bid < cost invalid");
  assert.equal(E.validateBid(21, order, 24).valid, false, "bid > ceiling invalid");
  assert.equal(E.validateBid(20, order, 24).valid, true, "bid == ceiling valid");
  assert.equal(E.validateBid(7, order, 24).valid, true);
  assert.equal(E.validateBid(7.5, order, 24).valid, false, "non-integer invalid");
  assert.equal(E.validateBid(7, order, 1).valid, false, "capacity < size invalid");
  assert.equal(E.validateBid(7, order, 2).valid, true, "capacity == size valid");
});

check("duel: two legs, seats swapped, same orders, capacity never negative", () => {
  const d = E.playDuel("arena-1", "taktik", "sprint");
  assert.equal(d.legs.length, 2);
  assert.deepEqual(d.legs[0].seatIds, ["taktik", "sprint"]);
  assert.deepEqual(d.legs[1].seatIds, ["sprint", "taktik"]);
  for (const leg of d.legs) {
    assert.equal(leg.rounds.length, 30);
    leg.rounds.forEach((r, i) => {
      assert.equal(r.size, d.orders[i].size);
      assert.equal(r.ceiling, d.orders[i].ceiling);
      assert.ok(r.capacityAfter[0] >= 0 && r.capacityAfter[1] >= 0);
      if (r.winnerSeat !== null) {
        assert.ok(r.valid[r.winnerSeat]);
        assert.equal(r.earned, r.bids[r.winnerSeat] - r.cost);
        assert.ok(r.earned > 0);
      } else assert.equal(r.earned, 0);
    });
  }
  assert.equal(d.totalA, d.legs[0].scores[0] + d.legs[1].scores[1]);
  assert.equal(d.totalB, d.legs[0].scores[1] + d.legs[1].scores[0]);
});

check("tie goes to seat 0; lowest valid bid wins", () => {
  const orders = E.generateOrders("tie");
  const flat = { id: "flat", name: "Flat", bid: (s) => (s.myCapacity >= s.size ? s.cost + 1 : null) };
  const leg = E.playLeg(orders, flat, flat, "tie", 0);
  for (const r of leg.rounds) {
    if (r.valid[0] && r.valid[1]) assert.equal(r.winnerSeat, 0);
  }
  const high = { id: "high", name: "High", bid: (s) => (s.myCapacity >= s.size ? s.ceiling : null) };
  const leg2 = E.playLeg(orders, high, flat, "tie", 0);
  for (const r of leg2.rounds) if (r.valid[1]) assert.equal(r.winnerId, "flat");
});

check("determinism: same seed+bots => identical log and hash", () => {
  const a = E.playDuel("seed-42", "zufall", "marge");
  const b = E.playDuel("seed-42", "zufall", "marge");
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.hash, b.hash);
  const c = E.playDuel("seed-43", "zufall", "marge");
  assert.notEqual(a.hash, c.hash);
});

check("all built-in bots deterministic and produce valid-or-pass bids", () => {
  for (const bot of E.BOTS) {
    const d1 = E.playDuel("bots", bot.id, "taktik");
    const d2 = E.playDuel("bots", bot.id, "taktik");
    assert.equal(d1.hash, d2.hash, bot.id);
  }
  assert.ok(E.BOTS.length >= 4);
});

check("leaderboard: points = 3W + D, duels counted, sorted", () => {
  const { table } = E.leaderboard("league-1");
  assert.equal(table.length, E.BOTS.length);
  for (const r of table) {
    assert.equal(r.points, r.wins * 3 + r.draws);
    assert.equal(r.wins + r.draws + r.losses, r.duels);
    assert.equal(r.duels, (E.BOTS.length - 1) * 2);
    assert.ok(r.avgScore > 0);
  }
  for (let i = 1; i < table.length; i++) assert.ok(table[i - 1].points >= table[i].points);
  const totalWins = table.reduce((s, r) => s + r.wins, 0);
  const totalLosses = table.reduce((s, r) => s + r.losses, 0);
  assert.equal(totalWins, totalLosses);
});

check("version comparison: same opponents/seeds, diff consistent", () => {
  const c = E.compareVersions("taktik", "compare-1");
  assert.equal(c.perOpponent.length, 3);
  assert.equal(c.seeds.length, 3);
  assert.equal(c.diff, c.totalY - c.totalX);
  assert.equal(c.totalX, c.perOpponent.reduce((s, p) => s + p.xScore, 0));
  assert.equal(c.totalY, c.perOpponent.reduce((s, p) => s + p.yScore, 0));
  for (const o of c.changedOrders) assert.notEqual(o.x, o.y);
});

check("JSON export/import round-trip + tamper detection", () => {
  const d = E.playDuel("roundtrip", "sprint", "marge");
  const text = E.exportLog(d);
  const back = E.importLog(text);
  assert.equal(back.hash, d.hash);
  assert.deepEqual(back.orders, d.orders);
  const tampered = JSON.parse(text);
  tampered.totalA += 1;
  assert.throws(() => E.importLog(JSON.stringify(tampered)), /hash mismatch/);
  assert.throws(() => E.importLog('{"format":"nope"}'), /not a botarena/);
});

check("balance: every bot wins a fair share over 120 league seeds", () => {
  const agg = {};
  for (const b of E.BOTS) agg[b.id] = { w: 0, duels: 0 };
  for (let i = 0; i < 120; i++) {
    for (const r of E.leaderboard("bal-" + i).table) {
      agg[r.id].w += r.wins;
      agg[r.id].duels += r.duels;
    }
  }
  for (const b of E.BOTS) {
    const rate = agg[b.id].w / agg[b.id].duels;
    assert.ok(rate > 0.32 && rate < 0.68, b.id + " win rate " + rate.toFixed(3));
  }
});

check("custom bot: compile function declaration and arrow, duel a built-in", () => {
  const bot = E.compileCustomBot(
    "function myBot(state){ if(state.myCapacity<state.size) return null; return state.cost+2; }",
    "Tester");
  assert.equal(bot.name, "Tester");
  assert.equal(E.botById("custom").name, "Tester");
  const d = E.playDuel("custom-test", "custom", "taktik");
  assert.equal(d.legs.length, 2);
  assert.ok(d.hash);
  const arrow = E.compileCustomBot("(state) => state.myCapacity >= state.size ? state.cost + 1 : null", "Arrow");
  assert.equal(arrow.bid({ seed: "t", leg: 0, orderIndex: 0, ordersLeft: 30, size: 2,
    ceiling: 20, cost: 6, myCapacity: 24, myScore: 0, seat: 0 }), 7);
});

check("custom bot: syntax error, bad return and runtime error are friendly", () => {
  assert.throws(() => E.compileCustomBot("function myBot(state){ return ;;", "X"), /Syntax error/);
  assert.throws(() => E.compileCustomBot("42", "X"), /did not produce a function/);
  assert.throws(() => E.compileCustomBot("function myBot(state){ return 1.5; }", "X"), /integer bid or null/);
  assert.throws(() => E.compileCustomBot("", "X"), /Write some code first/);
  // Throws only on later orders: duel still completes, bot passes those.
  const flaky = E.compileCustomBot(
    "function myBot(state){ if(state.orderIndex===3) throw new Error('boom'); " +
    "return state.myCapacity>=state.size ? state.cost+2 : null; }", "Flaky");
  const d = E.playDuel("flaky", "custom", "sprint");
  assert.ok(d.hash);
  assert.ok(flaky.errors.some((e) => e.includes("boom")), flaky.errors.join(";"));
});

check("custom bot: page globals are shadowed, slow bot gets disabled", () => {
  const sneaky = E.compileCustomBot(
    "function myBot(state){ return typeof window === 'undefined' && typeof fetch === 'undefined' " +
    "? state.cost + 1 : null; }", "Sneaky");
  assert.equal(sneaky.bid({ seed: "t", leg: 0, orderIndex: 0, ordersLeft: 30, size: 1,
    ceiling: 20, cost: 3, myCapacity: 24, myScore: 0, seat: 0 }), 4);
  const slow = E.compileCustomBot(
    "function myBot(state){ if(state.orderIndex>0){ const t=Date.now(); while(Date.now()-t<150){} } " +
    "return state.cost+1; }", "Slow");
  const st = { seed: "t", leg: 0, orderIndex: 1, ordersLeft: 29, size: 1,
    ceiling: 20, cost: 3, myCapacity: 24, myScore: 0, seat: 0 };
  slow.bid(st);
  assert.equal(slow.disabled, true);
  assert.equal(slow.bid(st), null, "disabled bot passes");
});

console.log(`\n${passed} tests passed`);
