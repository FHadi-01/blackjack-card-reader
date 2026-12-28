'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const B = require('../engine.js');
const R = require('../reader.js');
const T = require('../tracker.js');
const readPng = require('../tools/png.js');
const { build, balances, DIR } = require('../tools/build-model.js');
const LABELS = require('./screens/labels.json');

const MODEL = R.prepare(require('../card-model.js'));
const shot = (n) => readPng(path.join(DIR, `${n}.png`));
const look = (n, model = MODEL) => { const img = shot(n); return R.read(img, R.locate(img), model); };
const EMPTY = { hands: [], dealer: { cards: [], badge: null }, doubled: false, tray: 0.9 };

for (const n in LABELS) {
  test(`reads screenshot ${n}`, () => {
    const t = look(n), want = LABELS[n];
    const names = (cards) => cards.map((c) => (c.state === 'read' ? c.rank + (c.suit || '?') : c.state === 'back' ? 'back' : '?'));
    if (want.dealer.some((c) => c !== '?')) assert.deepEqual(names(t.dealer.cards), want.dealer);
    assert.deepEqual(t.hands.map((h) => names(h.cards)), want.hands);
    assert.deepEqual(t.hands.map((h) => R.badgeTotal(h.badge)), want.badges);
    assert.deepEqual(t.hands.map((h) => h.badge && h.badge.kind), want.kinds);
    if (want.dealerBadge) assert.equal(R.badgeTotal(t.dealer.badge), want.dealerBadge);
    assert.equal(t.doubled, !!want.doubled);
    const letter = { stand: 's', hit: 'h', double: 'd', split: 'p' };
    assert.equal(['stand', 'hit', 'double', 'split'].filter((m) => t.buttons[m]).map((m) => letter[m]).join(''), want.offers);
    assert.equal(t.pointer, want.pointer);
    assert.equal(t.stage, want.stage || 'play');
  });
}

// Pale paint over part of a picture, in table units: what the dealer's sleeve looks like to the reader.
function sleeve(img, at, [x0, x1, y0, y1]) {
  for (let y = y0; y < y1; y += 0.4) for (let x = x0; x < x1; x += 0.4) {
    const i = (Math.round(at.y + y * at.k) * img.width + Math.round(at.x + x * at.k)) * 4;
    img.data.set([204 + (Math.floor(x) % 7), 210, 216], i);
  }
}

test('the dealer’s sleeve is not read as extra cards', () => {
  for (const place of [[430, 545, 378, 394], [430, 520, 372, 396], [500, 640, 322, 372], [430, 640, 320, 398]]) {
    const img = shot('dealer-four'), at = R.locate(img);
    sleeve(img, at, place);
    const cards = R.read(img, at, MODEL).dealer.cards;
    assert.ok(cards.length <= 4, `${cards.length} cards with a sleeve at ${place}`);
    cards.forEach((c, i) => { if (c.state === 'read') assert.equal(c.rank, ['4', 'K', '2', '5'][i]); });
  }
  const img = shot('dealer-four');
  assert.deepEqual(R.read(img, R.locate(img), MODEL).dealer.cards.map((c) => c.rank + c.suit), ['4d', 'Ks', '2c', '5s']);
});

test('notices when the game’s Zoom is on', () => {
  const img = shot('28'), at = R.locate(img);
  assert.equal(at.zoom, undefined);
  // Zoomed in, the felt runs off both sides of the screen.
  const x0 = at.x + 20, w = at.width - 40, data = new Uint8ClampedArray(w * img.height * 4);
  for (let y = 0; y < img.height; y++) data.set(img.data.subarray((y * img.width + x0) * 4, (y * img.width + x0 + w) * 4), y * w * 4);
  assert.equal(R.locate({ width: w, height: img.height, data }).zoom, true);
});

test('reads the chips under your picture', () => {
  for (const name of ['balances', 'balances-small']) for (const { text, view } of balances(name)) {
    assert.equal(R.balanceValue(R.readBalance(view, MODEL)), Number(text), `${name} ${text}`);
  }
  assert.equal(R.balanceValue(look('28').balance), null); // blacked out in the test pictures
});

test('gives no chips when the first digit cannot be found', () => {
  const { text, view } = balances('balances').find((b) => b.text.length >= 5);
  // Paint over the first digit, as when it runs into the chip sign in front of it.
  const cells = R.readBalance(view, MODEL).cells.length, first = 500 + 9 - (cells * 12.5) / 2 - 1, under = view.pixel(first - 26, 884).slice();
  const hidden = { ...view, grid(x, y, w, h, unit) { const g = view.grid(x, y, w, h, unit); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (Math.abs(x + i * unit - first - 6) < 6) g.set(under, (j * w + i) * 3); return g; } };
  assert.equal(R.balanceValue(R.readBalance(view, MODEL)), Number(text));
  assert.equal(R.balanceValue(R.readBalance(hidden, MODEL)), null);
});

test('a tall discard pile is not an empty tray', () => {
  assert.ok(look('14').tray < T.EMPTY_TRAY && look('bet').tray < T.EMPTY_TRAY);
  // The real pile of screenshot 46, made taller: its top moves up and its side is stretched below it.
  const base = shot('46'), at = R.locate(base), X = (u) => Math.round(at.x + u * at.k), Y = (u) => Math.round(at.y + u * at.k);
  for (const up of [0, 12, 20, 28]) {
    const img = { ...base, data: Uint8ClampedArray.from(base.data) }, d = Math.round(up * at.k), edge = Y(243);
    for (let y = Y(180) - d; y < edge; y++) img.data.set(base.data.subarray((Math.min(edge - 1, y + d) * base.width + X(130)) * 4, (Math.min(edge - 1, y + d) * base.width + X(222)) * 4), (y * base.width + X(130)) * 4);
    assert.ok(R.read(img, at, MODEL).tray > 0.8, `pile ${up} units taller`);
  }
});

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

test('follows a hand of five cards, with the fifth on a second row', () => {
  const now = play(['33', 5]).last.hands[0];
  assert.deepEqual([now.cards.map((c) => c.rank), now.total, now.check], [['3', 'A', '4', 'A', 'J'], 19, 'agrees']);
  const r = play(['41', 5], [EMPTY, 8]).done[0];
  assert.deepEqual([r.hands[0].cards, r.hands[0].total, r.hands[0].result, r.dealer.total, r.complete], [['2?', '8?', '4?', 'Ac', '6s'].map((c) => c.replace('?', '')), 21, 'won', 20, true]);
});

test('one split hand can go bust while the other plays on', () => {
  const { last, done } = play(['42', 5], ['43', 5], [EMPTY, 8]);
  assert.equal(last, null);
  assert.deepEqual(done[0].hands.map((h) => [h.total, h.result, h.net]), [[25, 'lost', -1], [19, 'won', 1]]);
  assert.deepEqual([done[0].dealer.total, done[0].complete], [23, true]);
  const both = play(['37', 5], ['38', 5], [EMPTY, 8]).done[0];
  assert.deepEqual(both.hands.map((h) => h.net), [1, -1]);
  // The right hand is bust, the dealer points at the left one, and it is still your turn.
  const r = look('37'), s = play([{ ...r, hands: [r.hands[0], { ...r.hands[1], badge: { ...r.hands[1].badge, kind: 'lost' } }] }, 5]).last;
  assert.deepEqual([s.over, s.active, s.turn], [false, 0, true]);
  const other = play([{ ...r, pointer: 'R', hands: [r.hands[0], { ...r.hands[1], badge: { ...r.hands[1].badge, kind: 'lost' } }] }, 5]).last;
  assert.equal(other.turn, false);
});

test('a draw is not a loss, though its badge has the same colour', () => {
  const r = play(['46', 5], [EMPTY, 8]).done[0];
  assert.deepEqual([r.hands[0].total, r.dealer.total, r.hands[0].result, r.hands[0].net, r.hands[0].doubled, r.problems], [21, 21, 'draw', 0, false, []]);
  // With the dealer's cards unseen it could be either, so it is not counted as a loss.
  const hidden = play([{ ...look('46'), dealer: { cards: [], badge: null } }, 5], [EMPTY, 8]).done[0];
  assert.deepEqual([hidden.hands[0].result, hidden.complete], [null, false]);
});

test('a black jack is not the back of a card', () => {
  // Its red hat was taken for the back, so the dealer's second card and the result went missing.
  const img = readPng(path.join(DIR, 'jack-of-clubs.png')), t = R.read(img, R.locate(img), MODEL);
  assert.deepEqual(t.dealer.cards.map((c) => [c.state, c.rank, c.suit]), [['read', '9', 'h'], ['read', 'J', 'c']]);
  const r = play([{ ...t, hands: t.hands.map((h) => ({ ...h, badge: null })), dealer: { ...t.dealer, cards: [t.dealer.cards[0], { state: 'back' }] } }, 5], [t, 5], [EMPTY, 8]).done[0];
  assert.deepEqual([r.dealer, r.hands[0].result, r.complete], [{ cards: ['9h', 'Jc'], total: 19 }, 'lost', true]);
});

test('knows the insurance question, and that its buttons are not moves', () => {
  const s = play(['39', 5]).last;
  assert.deepEqual([s.asking, s.turn, s.up.rank, s.hands[0].cards.map((c) => c.rank)], [true, false, 'A', ['4', '9']]);
  assert.deepEqual(s.legal, { stand: false, hit: false, split: false, double: false });
  const { done, last } = play(['39', 5], ['40', 5], [EMPTY, 8]);
  assert.equal(last, null);
  assert.deepEqual([done[0].hands[0].result, done[0].dealer.cards, done[0].insurance, done[0].complete], ['lost', ['Ah', 'Qd'], true, true]);
  const a = T.insurance({ hand: ['4', '9'] });
  assert.ok(!a.take && Math.abs(a.chance - 96 / 309) < 1e-12 && a.value < 0);
  assert.equal(T.insurance({ hand: ['4', '9'], seen: Array(30).fill('5').map((_, i) => '2356'[i % 4]) }).take, true); // many small cards gone
});

test('your blackjack counts one and a half, and a draw against the dealer’s', () => {
  const deal = look('45'), end = { ...deal, dealer: look('35').dealer };
  const r = play([deal, 5], [end, 5], [EMPTY, 8]).done[0];
  assert.deepEqual([r.hands[0].result, r.hands[0].net, r.problems], ['blackjack', 1.5, []]);
  const tie = play([deal, 5], [{ ...deal, dealer: look('40').dealer }, 5], [EMPTY, 8]).done[0];
  assert.deepEqual([tie.hands[0].result, tie.hands[0].net, tie.problems], ['draw', 0, []]);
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
  assert.equal(play([r, 10]).last.hands[0].cards[1].rank, '6'); // the 8 on the badge says so
  r.hands[0].badge = null;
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

test('sees the insurance question when the buttons are cut off the picture', () => {
  const r = look('39');
  const t = play([{ ...r, buttons: null }, 6]);
  assert.equal(t.last.asking, true);
});

test('reads all the dealer’s cards, also the fifth and sixth', () => {
  const t = look('dealer-six');
  assert.deepEqual(t.dealer.cards.map((c) => c.rank + c.suit), ['2h', '2s', '4h', '3d', '5c', '2c']);
  assert.deepEqual(t.hands.map((h) => h.cards.map((c) => c.rank + c.suit)), [['4c', '5h', '6h']]);
});

test('finds the chips a little higher or lower too, and never takes a cut-off number for a smaller one', () => {
  for (const name of ['balances', 'balances-small']) for (const { text, view } of balances(name)) for (const dy of [-7, -5, -3, -1.5, 1.5, 3, 5, 9, 13]) {
    const moved = { grid: (x, y, w, h, s) => view.grid(x, y + dy, w, h, s), pixel: (x, y) => view.pixel(x, y + dy) }, got = R.balanceValue(R.readBalance(moved, MODEL));
    if (Math.abs(dy) > 7) assert.ok(got === null || got === Number(text), `${name} ${text} moved by ${dy}: ${got}`);
    else assert.equal(got, Number(text), `${name} ${text} moved by ${dy}`);
  }
});

test('no suit sample looks more like another suit, as a wrong label would', () => {
  const raw = build().suits, all = R.prepare({ ranks: [], suits: raw, digits: [] }).suits, like = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  all.forEach((x, i) => {
    const near = (same) => Math.max(...all.filter((y, j) => (y.label === x.label) === same && raw[j].from !== raw[i].from).map((y) => like(x.flat, y.flat)));
    assert.ok(near(false) < near(true) + 0.02, `${x.label} from ${raw[i].from}`);
  });
});

test('blue chips in the tray do not push the table down', () => {
  for (const name of ['21', '27', 'ten-twenty']) {
    const img = shot(name), at = R.locate(img), want = look(name).hands.map((h) => [h.cards.map((c) => c.rank + c.suit), h.badge.text]);
    for (let u = 330; u < 480; u += 0.5) for (let t = 585; t < 632; t += 0.5) { // as blue as the felt, and touching it
      const i = (Math.round(at.y + t * at.k) * img.width + Math.round(at.x + u * at.k)) * 4;
      img.data[i] = 25; img.data[i + 1] = 118; img.data[i + 2] = 190;
    }
    const now = R.locate(img);
    assert.ok(Math.abs(now.y - at.y) < 0.5 * at.k, `${name}: moved ${(now.y - at.y) / at.k} units`);
    assert.deepEqual(R.read(img, now, MODEL).hands.map((h) => [h.cards.map((c) => c.rank + c.suit), h.badge.text]), want);
  }
});

test('reads all of 10/20, the widest total', () => {
  const img = shot('ten-twenty'), at = R.locate(img);
  for (const off of [-2, -1, 0, 1, 2]) {
    const t = R.read(img, { ...at, x: at.x + off * at.k }, MODEL);
    assert.deepEqual([t.hands[0].badge.text, R.badgeTotal(t.hands[0].badge), t.dealer.badge.text], ['10/20', 20, '2'], `moved by ${off}`);
  }
});

test('the sign over your blackjack is not the dealer’s total', () => {
  const t = look('blackjack-sign');
  assert.deepEqual(t.dealer.cards.map((c) => c.rank + c.suit), ['Qh', '8c']);
  assert.equal(t.dealer.badge, null);
  assert.equal(R.badgeTotal(look('40').dealer.badge), 21); // the dealer's own blackjack is gold too
  const old = { id: 'a', hands: [{ cards: ['Qd', 'Ac'], total: 21, result: 'blackjack', net: 1.5 }], dealer: { cards: ['7s', '4d'], total: 21 }, complete: false, problems: ['dealer cards make 11 but the game showed 21'] };
  const [fixed] = T.latest([old]);
  assert.deepEqual([fixed.dealer.total, fixed.complete, fixed.problems], [11, true, []]);
});

test('knows the buy-in window by its words, and nothing else', () => {
  const img = shot('buy-in');
  assert.deepEqual(R.readBuyIn(img, MODEL), { ticked: false });
  // Smaller, and somewhere else in the picture: it is found without knowing where the table was.
  for (const part of [0.95, 0.8, 0.727, 0.64, 0.55]) for (const off of [0, 0.4, 7.7]) {
    const w = Math.round(img.width * part) + 20, h = Math.round(img.height * part) + 20, v = R.view(img, { x: -off / part, y: -off / part, k: 1 / part }), data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...v.pixel(x + 0.5, y + 0.5), 255], (y * w + x) * 4);
    assert.deepEqual(R.readBuyIn({ width: w, height: h, data }, MODEL), { ticked: false }, `at ${part}, moved ${off}`);
  }
  for (const n of [...Object.keys(LABELS), 'bet', 'turn']) { assert.equal(R.readBuyIn(shot(n), MODEL), null, n); }
  const paint = (x0, y0, x1, y1, c) => { const data = img.data.slice(); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([...c, 255], (y * img.width + x) * 4); return { ...img, data }; };
  assert.deepEqual(R.readBuyIn(paint(466, 632, 480, 646, [240, 240, 240]), MODEL), { ticked: true });
  // Without any one of the three texts it could be a window of the store.
  for (const box of [[580, 170, 800, 215], [560, 620, 815, 660], [640, 770, 740, 820]]) assert.equal(R.readBuyIn(paint(...box, [30, 70, 130]), MODEL), null);
});
