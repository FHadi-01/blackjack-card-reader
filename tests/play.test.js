'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../engine.js');
const T = require('../tracker.js');
const O = require('../odds.js');
const G = require('../table.js');
const A = require('../autopilot.js');
const S = require('../analysis.js');
const RULES = B.DEFAULT_RULES;

function seeded(s) {
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Deals these cards first, in order: you, dealer, you, dealer, then draws.
function rigged(cards, rules = RULES) {
  const order = cards.slice(), deck = [];
  let left = [];
  const random = () => {
    if (left.length !== 312 - (cards.length - order.length)) { left = []; for (let d = 0; d < 6; d++) for (const r of T.RANKS) for (const s of ['h', 'd', 'c', 's']) left.push(r + s); deck.length = 0; }
    const want = order.shift(), i = want ? left.indexOf(want) : 0, n = left.length;
    left[i] = left[n - 1]; left.pop();
    return (i + 0.5) / n;
  };
  return G.createGame({ T, rules, random });
}
const results = (g) => g.record().hands.map((h) => [h.cards.join(' '), h.result, h.net]);

test('the edge before a deal matches many dealt hands', () => {
  const r = O.reference(B, T, G, RULES, 150000, seeded(5));
  const exact = O.preDeal(B, RULES, O.FULL), error = r.spread / Math.sqrt(r.rounds);
  assert.ok(Math.abs(exact - -0.00457) < 0.00005, `edge ${exact}`);
  assert.ok(Math.abs(r.mean - exact) < 3.5 * error, `${r.mean} against ${exact}, error ${error}`);
  assert.ok(Math.abs(r.dealer.bust / r.played - 0.24) < 0.02);
});

test('chances of each move agree with the engine, aces included', () => {
  for (const [hand, up] of [[[10, 6], 10], [[2, 3], 10], [[1, 6], 3], [[5, 6], 1], [[8, 8], 7], [[1, 7], 9], [[1, 1], 6], [[4, 5, 3], 2]]) {
    const counts = O.FULL.slice();
    for (const v of [...hand, up]) counts[v]--;
    const d = O.details(B, RULES, { counts, hand, up }), e = B.evaluate({ counts, hand, up, rules: RULES });
    for (const m in d.chances) {
      const c = d.chances[m];
      assert.ok(Math.abs(c.win + c.draw + c.lose - 1) < 1e-9);
      assert.ok(Math.abs((c.win - c.lose) * (m === 'double' ? 2 : 1) - e.moves[m]) < 1e-9, `${hand} against ${up}, ${m}`);
    }
    assert.ok(Math.abs(Object.values(d.dealer).reduce((a, b) => a + b, 0) - 1) < 1e-9);
  }
});

test('the quick edge estimate stays close to the exact edge, early and late in the deck', () => {
  const e0 = O.edgeEstimator(B, RULES), guess = (c) => O.estimateEdge(e0, c), rnd = seeded(9);
  let sum = 0, bias = 0;
  for (let i = 0; i < 40; i++) {
    const c = O.FULL.slice();
    for (let k = 40 + Math.floor(rnd() * 180); k > 0; k--) { let x = Math.floor(rnd() * c.reduce((a, b) => a + b, 0)), v = 1; while (x >= c[v]) x -= c[v++]; c[v]--; }
    const e = guess(c) - O.preDeal(B, RULES, c);
    sum += Math.abs(e); bias += e;
  }
  assert.ok(sum / 40 < 0.0015 && Math.abs(bias / 40) < 0.0006, `average error ${sum / 40}, bias ${bias / 40}`);
});

test('the practice table follows the rules', () => {
  let g = rigged(['Ah', '9c', 'Kd', '7s']); g.deal();
  assert.equal(g.turn(), false);
  assert.deepEqual(results(g), [['Ah Kd', 'blackjack', 1.5]]);
  g = rigged(['Ah', 'Kc', 'Kd', 'As']); g.deal();
  assert.deepEqual(results(g), [['Ah Kd', 'draw', 0]]);
  g = rigged(['10h', 'Ac', '9d', 'Ks']); g.deal(); // dealer checks and has blackjack
  assert.deepEqual([g.turn(), results(g)], [false, [['10h 9d', 'lost', -1]]]);

  g = rigged(['5h', '6c', '6d', '10s', '10d', 'Kh']); g.deal();
  assert.deepEqual(g.legal(), { stand: true, hit: true, double: true, split: false });
  g.act('double'); // 21; the dealer draws a king on 16 and busts
  assert.deepEqual(results(g), [['5h 6d 10d', 'won', 2]]);

  g = rigged(['8h', '6c', '8d', '10s', '3c', '10h', '10d', 'Kd']); g.deal();
  g.act('split');
  assert.deepEqual([g.legal().double, g.legal().split, g.state().active], [true, false, 0]);
  g.act('double'); // 8 3 10
  assert.equal(g.state().active, 1);
  g.act('stand'); // 8 10
  assert.deepEqual(results(g), [['8h 3c 10h', 'won', 2], ['8d 10d', 'won', 1]]);

  g = rigged(['Ah', '6c', 'Ad', '10s', 'Kc', '5h', '10d']); g.deal();
  g.act('split'); // one card each, and ace-king here is 21, not blackjack
  assert.deepEqual([g.turn(), results(g)], [false, [['Ah Kc', 'won', 1], ['Ad 5h', 'won', 1]]]);

  g = rigged(['10h', '6c', '6d', '10s', 'Kc']); g.deal(); g.act('hit');
  assert.deepEqual([results(g), g.record().dealer.cards.length], [[['10h 6d Kc', 'lost', -1]], 2]);
  assert.throws(() => g.act('hit'), /not allowed/);
});

test('a carried deck keeps its cards out and is shuffled at the cut', () => {
  const g = G.createGame({ T, rules: RULES, mode: 'carry', random: seeded(3) });
  let shuffles = 0, low = 312;
  for (let i = 0; i < 400; i++) {
    g.deal();
    if (g.record().emptyTray) { shuffles++; assert.equal(g.gone().length, 0); }
    while (g.turn()) g.act('stand');
    const r = g.record();
    assert.equal(g.left() + g.gone().length + T.allCards(r).length, 312);
    low = Math.min(low, g.left());
  }
  assert.ok(shuffles > 5 && low > 50, `${shuffles} shuffles, ${low} left`);
});

const advise = (v, i) => T.advise(B, RULES, { hand: v.hands[i].cards, up: v.up, split: v.hands.length > 1 });
const seat = (over = {}) => ({ id: 1, turn: true, betting: false, legal: { stand: true, hit: true, double: true, split: false }, active: 0, hands: [{ cards: ['5', '6'], known: true, check: 'agrees' }], up: '6', ...over });
function drive(ap, view, times, from = 0) {
  const acts = [];
  let s;
  for (let i = 0; i < times; i++) { s = ap.step(view, from + i * 200); if (s.action) acts.push(s.action); }
  return { acts, s };
}

test('the autopilot plays the best move once everything is known', () => {
  const ap = A.createAutopilot({ advise });
  assert.deepEqual(drive(ap, seat(), 10).acts, []); // off until started
  ap.start();
  const { acts, s } = drive(ap, seat(), 10, 5000);
  assert.deepEqual(acts, [{ kind: 'move', move: 'double', hand: 0 }]);
  assert.equal(s.phase, 'watching');
});

test('the autopilot waits when something is missing or does not add up', () => {
  for (const over of [{ up: null }, { turn: false }, { turn: null }, { hands: [{ cards: ['5', '6'], known: true, check: 'differs' }] }, { hands: [{ cards: ['5'], known: true, check: 'agrees' }] },
    { hands: [{ cards: ['5', null], known: false, check: 'none' }] }, { active: null, hands: [seat().hands[0], seat().hands[0]] }]) {
    const ap = A.createAutopilot({ advise }); ap.start();
    const { acts, s } = drive(ap, seat(over), 30);
    assert.deepEqual([acts, s.ready, s.phase], [[], false, 'reading'], JSON.stringify(over));
  }
});

test('the autopilot never picks a move that is not offered', () => {
  const ap = A.createAutopilot({ advise }); ap.start();
  assert.equal(drive(ap, seat({ legal: { stand: true, hit: true, double: false, split: false } }), 8).acts[0].move, 'hit');
});

test('the autopilot stops instead of pressing forever', () => {
  const ap = A.createAutopilot({ advise }); ap.start();
  const { acts, s } = drive(ap, seat(), 100);
  assert.equal(acts.length, 2);
  assert.deepEqual([s.on, s.phase], [false, 'stopped']);
  assert.match(s.why, /did not react/);
});

test('the autopilot respects its limits', () => {
  for (const [settings, nets, why] of [[{ maxRounds: 2 }, [1, 1], /Played 2/], [{ stopLoss: 3 }, [-1, -2], /Down 3/], [{ stopWin: 2 }, [2], /Up 2/]]) {
    const ap = A.createAutopilot({ advise, settings }); ap.start();
    nets.forEach((n) => ap.finished(n));
    const { acts, s } = drive(ap, seat({ betting: true, turn: false, hands: [] }), 10);
    assert.deepEqual([acts, s.on], [[], false]);
    assert.match(s.why, why);
  }
  assert.deepEqual([A.betFor('flat', 0.05), A.betFor('edge', -0.01), A.betFor('edge', 0.01), A.betFor('edge', 0.5)], [1, 1, 4, 8]);
});

test('the autopilot plays whole hands on the practice table without a mistake', () => {
  const g = G.createGame({ T, rules: RULES, mode: 'carry', random: seeded(11) });
  const ap = A.createAutopilot({ advise: (v, i) => T.advise(B, RULES, { hand: v.hands[i].cards, up: v.up, seen: g.gone(), others: v.hands.filter((_, k) => k !== i).flatMap((h) => h.cards), split: v.split }), settings: { maxRounds: 200, think: 0, agree: 1 } });
  ap.start();
  let id = 0, counted = 0, s = { on: true };
  for (let time = 0; s.on && time < 1e6; time += 100) {
    const st = g.state();
    if (st && st.over && counted < id) { ap.finished(g.record().hands.reduce((a, h) => a + h.net, 0)); counted = id; }
    s = ap.step({ id, split: !!st && st.split, betting: !st || st.over, turn: !!st && st.turn, legal: st && st.legal, active: st && st.active, up: st && st.up.rank, hands: st ? st.hands.map((h) => ({ cards: h.cards.map((c) => c.rank), known: true, check: 'agrees' })) : [] }, time);
    if (!s.action) continue;
    if (s.action.kind === 'deal') { g.deal(s.action.bet); id++; } else g.act(s.action.move);
  }
  assert.equal(counted, 200);
  assert.match(s.why, /Played 200/);
});

test('the analysis adds up', () => {
  const rnd = seeded(21), g = G.createGame({ T, rules: RULES, random: rnd }), ref = O.reference(B, T, G, RULES, 20000, seeded(2)), rec = [];
  for (let i = 0; i < 3000; i++) {
    g.deal();
    const moves = [];
    while (g.turn()) {
      const s = g.state(), a = T.advise(B, RULES, { hand: s.hands[s.active].cards.map((c) => c.rank), up: s.up.rank, split: s.split });
      const move = rnd() < 0.1 ? 'stand' : s.legal[a.best] ? a.best : 'hit';
      moves.push({ hand: s.hands[s.active].cards.map((c) => c.rank), up: s.up.rank, move, best: a.best, cost: Math.max(0, a.moves[a.best] - a.moves[move]), expected: a.moves[move] });
      g.act(move);
    }
    rec.push({ ...g.record(), moves, edge: -0.00457, count: 0 });
  }
  const a = S.analyse(rec, ref), sum = (l, k) => l.reduce((x, y) => x + (y[k] || 0), 0);
  assert.equal(a.rounds, 3000);
  assert.equal(sum(a.results, 'n'), a.hands);
  assert.equal(sum(a.byUp, 'n'), 3000);
  assert.equal(sum(a.starts, 'n'), 3000);
  assert.equal(sum(a.dealer, 'n'), a.dealerPlayed);
  assert.equal(sum(a.byMove, 'n'), a.moves);
  assert.ok(Math.abs(sum(a.slips, 'cost') - a.cost) < 1e-9 && a.cost > 5);
  assert.ok(Math.abs(a.path.at(-1).net - a.total) < 1e-9);
  assert.ok(Math.abs(a.luck) < 4, `luck ${a.luck}`);
  assert.ok(a.rankTest.p > 0.001);
  assert.equal(S.thin(a.path, 100).length, 100);
  assert.equal(S.analyse([], ref).rounds, 0);
});

test('the fairness test knows fair from rigged', () => {
  assert.ok(Math.abs(S.chiTail(21.026, 12) - 0.05) < 1e-4);
  assert.ok(Math.abs(S.chiTail(7.815, 3) - 0.05) < 1e-4);
  assert.ok(S.chiTail(80, 12) < 1e-9);
});

test('the advised bet is the least while the house has the edge, and never more than the chips allow', () => {
  const bet = (edge, chips) => { const w = A.wager({ edge, chips }); return w && [w.bet, w.why]; };
  assert.deepEqual([bet(-0.005, 72000), bet(0, 72000), bet(0.01, 72000), bet(0.02, 1e6), bet(0.05, 1e7)], [[1000, 'house'], [1000, 'house'], [1000, 'small'], [7500, 'yours'], [10000, 'yours']]);
  assert.deepEqual([bet(0.02, null), bet(-0.01, 900), bet(null, 72000)], [[1000, 'unread'], [0, 'short'], null]);
  for (let chips = 1000; chips < 2e6; chips *= 1.7) for (const e of [0.001, 0.01, 0.03, 0.2]) { const [b] = bet(e, chips); assert.ok(b % 500 === 0 && b >= 1000 && b <= Math.min(10000, chips)); }
});
