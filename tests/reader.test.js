'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const B = require('../engine.js');
const R = require('../reader.js');
const T = require('../tracker.js');
const readPng = require('../tools/png.js');
const { build, DIR } = require('../tools/build-model.js');
const LABELS = require('./screens/labels.json');

const MODEL = R.prepare(require('../card-model.js'));
const shot = (n) => readPng(path.join(DIR, `${n}.png`));
const look = (n, model = MODEL) => { const img = shot(n); return R.read(img, R.locate(img), model); };
const EMPTY = { hands: [], dealer: { cards: [], badge: null }, doubled: false, tray: 0.9 };

for (const n in LABELS) {
  test(`reads screenshot ${n}`, () => {
    const t = look(n), want = LABELS[n];
    const names = (cards) => cards.map((c) => (c.state === 'read' ? c.rank + c.suit : c.state === 'back' ? 'back' : '?'));
    if (want.dealer.some((c) => c !== '?')) assert.deepEqual(names(t.dealer.cards), want.dealer);
    assert.deepEqual(t.hands.map((h) => names(h.cards)), want.hands);
    assert.deepEqual(t.hands.map((h) => R.badgeTotal(h.badge)), want.badges);
    assert.deepEqual(t.hands.map((h) => h.badge.kind), want.kinds);
    if (want.dealerBadge) assert.equal(R.badgeTotal(t.dealer.badge), want.dealerBadge);
    assert.equal(t.doubled, !!want.doubled);
    const letter = { stand: 's', hit: 'h', double: 'd', split: 'p' };
    assert.equal(['stand', 'hit', 'double', 'split'].filter((m) => t.buttons[m]).map((m) => letter[m]).join(''), want.offers);
    assert.equal(t.pointer, want.pointer);
  });
}

test('is never confidently wrong about a screenshot it has not seen before', () => {
  let right = 0, unsure = 0;
  for (const n in LABELS) {
    const t = look(n, R.prepare(build(n))), want = LABELS[n];
    const check = (c, text) => {
      if (!c || !c.rank || text === '?') return;
      if (c.state !== 'read') unsure++;
      else { assert.equal(c.rank, text.slice(0, -1), `screenshot ${n}`); right++; }
    };
    want.dealer.forEach((x, i) => check(t.dealer.cards[i], x));
    want.hands.forEach((h, j) => h.forEach((x, i) => check(t.hands[j].cards[i], x)));
  }
  assert.ok(right >= 50 && unsure <= 5, `${right} right, ${unsure} unsure`);
});

test('says there is no table when there is none', () => {
  const img = { width: 400, height: 300, data: new Uint8ClampedArray(400 * 300 * 4).fill(40) };
  assert.equal(R.locate(img), null);
});

function play(...steps) {
  const done = [];
  const t = T.createTracker({ badgeTotal: R.badgeTotal, finish: (s) => done.push(T.settle(s)) });
  let time = 0, last = null;
  for (const [what, times] of steps) {
    const r = what === null || typeof what === 'object' ? what : look(what);
    for (let i = 0; i < times; i++) last = t.push(r, (time += 160));
  }
  return { done, last, t };
}

test('follows a doubled hand to its loss, with the dealer card hidden by the arm', () => {
  const mid = play(['14', 4]).last;
  assert.deepEqual([mid.up.value, mid.up.from, mid.hands[0].total, mid.hands[0].check], [10, 'badge', 8, 'agrees']);
  const { done } = play(['14', 5], ['15', 5], ['16', 5], [EMPTY, 8]);
  assert.equal(done.length, 1);
  const r = done[0];
  assert.deepEqual(r.hands[0], { cards: ['2h', '6c', '6d'], total: 14, result: 'lost', doubled: true, net: -2 });
  assert.deepEqual([r.dealer.cards, r.dealer.total, r.up, r.complete, r.emptyTray, r.problems], [['Qs', 'Qc'], 20, 'Q', true, true, []]);
  const moves = T.review(B, B.DEFAULT_RULES, r);
  assert.deepEqual(moves.map((m) => [m.move, m.best]), [['double', 'hit']]);
  assert.ok(moves[0].cost > 0.1);
});

test('uses cards seen earlier when the dealer sweeps them away', () => {
  const { done } = play(['21', 5], ['19', 5], [EMPTY, 8]);
  assert.deepEqual([done[0].hands[0].result, done[0].hands[0].total, done[0].dealer.total, done[0].complete], ['won', 18, 23, true]);
  const b = play(['23', 5], ['22', 5], [EMPTY, 8]).done[0];
  assert.deepEqual([b.dealer.cards, b.dealer.total, b.hands[0].net], [['7c', '2h', '6s', 'Qc'], 25, 1]);
});

test('follows a split', () => {
  const s = play(['20', 5], ['18', 5], ['17', 5]).last;
  assert.equal(s.split, true);
  assert.deepEqual(s.hands.map((h) => h.total), [13, 7]);
  assert.equal(s.up.rank, '5');
  assert.equal(s.doubled, false);
  assert.deepEqual([s.turn, s.active, s.legal.split], [true, 0, false]); // the dealer points at the left hand
  const right = play(['20', 5], ['18', 5]).last;
  assert.deepEqual([right.turn, right.active], [true, 1]);
  assert.equal(play(['20', 5]).last.legal.split, true);
  assert.equal(play(['14', 5], ['15', 5]).last.turn, false);
});

test('a menu over the table does not end or repeat a hand', () => {
  const { done } = play(['14', 5], [null, 50], ['15', 5], ['16', 5], [EMPTY, 8]);
  assert.equal(done.length, 1);
});

test('a new deal without an empty table in between starts a new hand', () => {
  const { done, last } = play(['15', 5], ['16', 5], ['25', 12]);
  assert.equal(done.length, 1);
  assert.deepEqual(last.hands[0].cards.map((c) => c.rank), ['5', 'A']);
  assert.equal(last.hands[0].total, 16);
});

test('one bad picture changes nothing', () => {
  const { last } = play(['14', 5], ['25', 2], ['14', 3]);
  assert.deepEqual(last.hands[0].cards.map((c) => c.rank), ['2', '6']);
});

test('asks about a card it cannot read, and takes the answer', () => {
  const none = R.prepare({ ...require('../card-model.js'), ranks: require('../card-model.js').ranks.filter((s) => s.label !== '6') });
  const r = look('14', none);
  assert.equal(r.hands[0].cards[1].state, 'unsure');
  const t = play([r, 10]);
  assert.deepEqual(t.last.hands[0].cards.map((c) => [c.rank, c.ask]), [['2', false], [null, true]]);
  assert.equal(t.t.fix('M-1', '6').hands[0].total, 8);
});

test('the deck test tells the two kinds of deck apart', () => {
  const deal = (carry, seed) => {
    let s = seed;
    const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    const full = () => T.RANKS.flatMap((r) => Array(24).fill(r));
    const out = [];
    let deck = full();
    for (let i = 0; i < 1500; i++) {
      const empty = i % 45 === 0;
      if (empty || !carry) deck = full();
      const take = () => deck.splice(Math.floor(rnd() * deck.length), 1)[0] + 's';
      out.push({ session: 1, emptyTray: empty, complete: true, problems: [], hands: [{ cards: [take(), take(), take()] }], dealer: { cards: [take(), take(), take()] } });
    }
    return out;
  };
  assert.equal(T.deckTest(deal(true, 7)).verdict, 'carries');
  assert.equal(T.deckTest(deal(false, 7)).verdict, 'fresh');
  assert.equal(T.deckTest([]).verdict, null);
});
