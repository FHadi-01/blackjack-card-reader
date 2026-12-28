'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../engine.js');

const FULL = [0, 24, 24, 24, 24, 24, 24, 24, 24, 24, 96];
function ask(hand, up, opts = {}) {
  const counts = (opts.counts || FULL).slice();
  for (const v of [...hand, up]) counts[v]--;
  return B.evaluate({ hand, up, pair: hand.length === 2 && hand[0] === hand[1], ...opts, counts });
}
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not close to ${b}`);

test('win, draw and lose always add up to 1', () => {
  for (const dealerPeeks of [true, false]) for (const hitSoft17 of [true, false])
    for (let up = 1; up <= 10; up++) for (const hand of [[10, 6], [1, 7], [10, 10], [2, 2]]) {
      const s = ask(hand, up, { rules: { dealerPeeks, hitSoft17 } }).stand;
      near(s.win + s.draw + s.lose, 1);
    }
});

// Plain card-by-card recursion, written without the engine's shortcuts.
function slowDealer(counts, up, hitSoft17, peeks) {
  const out = { 17: 0, 18: 0, 19: 0, 20: 0, 21: 0, bust: 0, blackjack: 0 };
  (function go(cards, p) {
    let sum = cards.reduce((a, b) => a + b, 0), soft = false;
    if (cards.includes(1) && sum + 10 <= 21) { sum += 10; soft = true; }
    if (cards.length === 2 && sum === 21) { out.blackjack += p; return; }
    if (sum > 21) { out.bust += p; return; }
    if (cards.length > 1 && sum >= 17 && !(sum === 17 && soft && hitSoft17)) { out[sum] += p; return; }
    const n = counts.reduce((a, b) => a + b, 0);
    for (let v = 1; v <= 10; v++) if (counts[v] > 0) {
      const q = counts[v] / n;
      counts[v]--; go([...cards, v], p * q); counts[v]++;
    }
  })([up], 1);
  if (peeks) { const keep = 1 - out.blackjack; for (const k in out) out[k] /= keep; out.blackjack = 0; }
  return Object.values(out);
}
test('dealer chances match a plain card-by-card calculation', () => {
  const small = [0, 3, 4, 2, 5, 3, 4, 2, 3, 4, 14];
  for (const counts of [FULL, small]) for (const up of [1, 2, 6, 10]) for (const hitSoft17 of [true, false])
    for (const dealerPeeks of [true, false]) {
      const fast = B.createSolver(counts, up, { hitSoft17, dealerPeeks }).dealer();
      slowDealer(counts.slice(), up, hitSoft17, dealerPeeks).forEach((p, i) => near(fast[i], p));
    }
});

test('well-known best moves', () => {
  const cases = [
    [[10, 6], 10, 'hit'], [[10, 6], 6, 'stand'], [[5, 6], 6, 'double'], [[8, 8], 10, 'split'],
    [[1, 1], 6, 'split'], [[10, 10], 6, 'stand'], [[1, 7], 9, 'hit'], [[1, 7], 2, 'stand'],
    [[10, 2], 3, 'hit'], [[7, 5], 4, 'stand'], [[5, 5], 6, 'double'], [[9, 9], 7, 'stand'],
  ];
  for (const [hand, up, move] of cases) assert.equal(ask(hand, up).best, move, `${hand} vs ${up}`);
});

// The usual chart says stand on every 12 against 4. Holding a ten makes a bust
// slightly less likely, so 10+2 is a hair better as a hit. Checked here without
// the engine's shortcuts.
test('10+2 against 4 is a narrow hit, confirmed by a plain calculation', () => {
  const counts = FULL.slice();
  for (const v of [10, 2, 4]) counts[v]--;
  const standEv = (total) => {
    const [a, b, c, d, e, bust] = slowDealer(counts, 4, false, true);
    return [a, b, c, d, e].reduce((ev, p, i) => ev + p * Math.sign(total - 17 - i), bust);
  };
  const best = (hard) => { // hard hands of 12 or more, no aces counted as 11
    const stand = standEv(hard);
    return hard >= 17 ? stand : Math.max(stand, hit(hard));
  };
  const hit = (hard) => {
    const n = counts.reduce((a, b) => a + b, 0);
    let ev = 0;
    for (let v = 1; v <= 10; v++) {
      const p = counts[v] / n;
      if (hard + v > 21) { ev -= p; continue; }
      counts[v]--; ev += p * best(hard + v); counts[v]++;
    }
    return ev;
  };
  const r = ask([10, 2], 4);
  near(r.moves.stand, standEv(12));
  near(r.moves.hit, hit(12));
  assert.ok(r.moves.hit > r.moves.stand && r.moves.hit - r.moves.stand < 0.005);
});

test('blackjack pays by the rule, and only on the first two cards', () => {
  near(ask([1, 10], 5).moves.stand, 1.5);
  near(ask([1, 10], 5, { rules: { blackjackPays: 1 } }).moves.stand, 1);
  assert.deepEqual(Object.keys(ask([1, 10], 5).moves), ['stand']);
  assert.ok(ask([1, 10], 5, { fromSplit: true }).moves.stand < 1);
});

test('double and split follow the rules', () => {
  assert.ok(!('double' in ask([2, 3, 5], 6).moves), 'no double on three cards');
  assert.ok(!('double' in ask([5, 3], 6, { rules: { doubleOn: '9-11' } }).moves));
  assert.ok(!('double' in ask([1, 8], 6, { rules: { doubleOn: '9-11' } }).moves), 'soft 19 is not hard 9');
  assert.ok('double' in ask([5, 4], 6, { rules: { doubleOn: '9-11' } }).moves);
  assert.ok(!('double' in ask([5, 6], 6, { fromSplit: true, rules: { doubleAfterSplit: false } }).moves));
  assert.deepEqual(Object.keys(ask([1, 5], 6, { fromSplit: true }).moves), ['stand'], 'split ace gets one card');
  // The game lets you play on. An old saved default does not hide that, your own choice does.
  assert.deepEqual([B.rulesOf(), B.rulesOf({ rules: { splitAcesOneCard: true, blackjackPays: 1 } }), B.rulesOf({ rules: { splitAcesOneCard: true }, confirmed: { splitAcesOneCard: true } })].map((r) => [r.splitAcesOneCard, r.blackjackPays]), [[false, 1.5], [false, 1], [true, 1.5]]);
  assert.equal(ask([1, 2], 9, { fromSplit: true, rules: B.rulesOf() }).best, 'hit');
  assert.ok('hit' in ask([1, 5], 6, { fromSplit: true, rules: { splitAcesOneCard: false } }).moves);
});

test('removing cards moves the odds the right way', () => {
  const noFives = FULL.slice(); noFives[5] = 0;
  assert.ok(ask([10, 6], 10, { counts: noFives }).moves.hit < ask([10, 6], 10).moves.hit);
  const noAces = FULL.slice(); noAces[1] = 1;
  near(ask([1, 10], 10, { counts: noAces }).stand.win, 1);
});

test('bust hands and near-empty decks are reported, not guessed', () => {
  assert.equal(ask([10, 6, 8], 5).bust, true);
  assert.equal(ask([10, 6], 5, { counts: [0, 2, 2, 2, 2, 3, 3, 2, 2, 2, 6] }).error, 'too-few-cards');
});
