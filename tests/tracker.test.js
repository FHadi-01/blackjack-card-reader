'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../reader.js');
const T = require('../tracker.js');

// ---------- made-up pictures of the table ----------

const card = (c) => (c === '?' ? { state: 'covered' } : c === '!' ? { state: 'unsure', score: 0.5 } : { state: 'read', rank: c.slice(0, -1), suit: c.slice(-1), score: 0.95 });
const badge = (total, kind = 'waiting') => (total ? { kind, text: String(total), score: 0.95 } : null);
function picture({ mine, total, kind, dealer, dealerTotal, down = false, l = 450.5 }) {
  return {
    hands: [{ l, cards: mine.split(' ').map(card), badge: badge(total, kind) }], doubled: false, tray: 0.9, buttons: null, stage: 'play', pointer: null,
    dealer: { cards: [...dealer.split(' ').map(card), ...(down ? [{ state: 'back' }] : [])], badge: badge(dealerTotal) },
  };
}
function play(...steps) {
  const done = [], t = T.createTracker({ badgeTotal: R.badgeTotal, finish: (s) => done.push(T.settle(s)) });
  let time = 0, last = null;
  for (const [r, times] of steps) for (let i = 0; i < times; i++) last = t.push(typeof r === 'string' ? { hands: [], dealer: { cards: [] } } : picture(r), (time += 160));
  return { last, done, t };
}
const ranks = (list) => list.map((c) => c.rank);
const START = { mine: '2c 7d Qc', total: 19, dealer: '4d', dealerTotal: 4, down: true };

test('leaves out cards the dealer cannot have', () => {
  const end = { mine: '2c 7d Qc', total: 19, kind: 'lost', dealer: '4d Ks 2c 5s', dealerTotal: 21 };
  // The dealer's sleeve crosses the table and looks like two more cards.
  const { last, done } = play([START, 5], [end, 5], [{ ...end, dealer: '4d Ks 2c 5s ? ?', dealerTotal: 0 }, 5], ['empty', 8]);
  assert.deepEqual(ranks(last ? last.dealer : []), []);
  assert.deepEqual([done.length, done[0].dealer, done[0].complete, done[0].hands[0].net], [1, { cards: ['4d', 'Ks', '2c', '5s'], total: 21 }, true, -1]);
  // The same without ever seeing the dealer's total.
  assert.deepEqual(ranks(play([START, 5], [{ ...end, dealer: '4d Ks 2c 5s ! ?', dealerTotal: 0 }, 9]).last.dealer), ['4', 'K', '2', '5']);
  // Leading cards that do not match the total are left as they are.
  assert.equal(play([START, 5], [{ ...end, dealer: '4d Ks 5s ? ?', dealerTotal: 21 }, 5]).last.dealer.length, 5);
  assert.equal(play([START, 5], [{ ...end, dealer: '4d Ks ? ?', dealerTotal: 0 }, 5]).last.dealer.length, 4); // 14 so far
});

test('leaves out cards you cannot have', () => {
  const at = (mine, total) => play([{ ...START, mine, total }, 6]).last.hands[0];
  assert.deepEqual(ranks(at('8c 6s 7d ?', 0).cards), ['8', '6', '7']); // 21
  assert.deepEqual(ranks(at('8c 6s Kd ? ?', 24).cards), ['8', '6', 'K']); // bust
  assert.deepEqual(ranks(at('8c 6s ? ?', 14).cards), ['8', '6']);
  assert.deepEqual(ranks(at('8c 6s ?', 0).cards), ['8', '6', null]); // a new card, not read yet
  assert.deepEqual(ranks(at('Ac 6s ?', 17).cards), ['A', '6', null]); // still 17 with a ten on top
  assert.deepEqual(ranks(at('9c 9s 3d 2h', 23).cards), ['9', '9', '3', '2']); // the total proves the fourth card
  // An invented card does not make the next picture look like a new hand.
  const { t, done } = play([{ ...START, mine: '8c 6s 7d', total: 21 }, 5], [{ ...START, mine: '8c 6s 7d ?', total: 0 }, 5], [{ ...START, mine: '8c 6s 7d', total: 21 }, 12]);
  assert.deepEqual([done.length, t.state().hands[0].total], [0, 21]);
});

test('works out one unreadable card from the total', () => {
  const at = (mine, total) => { const c = play([{ ...START, mine, total }, 12]).last.hands[0]; return c.cards.map((x) => [x.rank, !!x.worked, x.ask]); };
  assert.deepEqual(at('! 6s', 14), [['8', true, false], ['6', false, false]]);
  assert.deepEqual(at('! 6s', 16)[0], ['10', true, false]);
  assert.deepEqual(at('! 6s', 17)[0], ['A', true, false]);
  assert.deepEqual(at('Ac !', 17)[1], ['6', true, false]);
  assert.deepEqual(at('Ac 6d !', 18)[2], ['A', true, false]);
  assert.deepEqual(at('! 6s', 0)[0], [null, false, true]);   // no total to go by
  assert.deepEqual(at('! 6s', 25)[0], [null, false, true]);  // no card fits
  assert.deepEqual(at('! !', 14).map((c) => c[0]), [null, null]);
  assert.deepEqual(at('Ac 6d !', 17)[2], [null, false, true]); // a ten, or no card at all

  // What the player says wins.
  const { t } = play([{ ...START, mine: '! 6s', total: 14 }, 12]);
  assert.deepEqual(t.fix('M-0', '9').hands[0].cards.map((c) => [c.rank, !!c.worked]), [['9', false], ['6', false]]);

  // The dealer's card too, once the dealer is done. A ten could be a jack, so that record is not complete.
  const end = (dealer, dealerTotal) => play([START, 5], [{ mine: '2c 7d Qc', total: 19, kind: 'won', dealer, dealerTotal }, 6], ['empty', 8]).done[0];
  assert.deepEqual([end('4d ? 9s', 18).dealer.cards, end('4d ? 9s', 18).complete], [['4d', '5', '9s'], true]);
  assert.deepEqual([end('4d ? 4s', 18).dealer.cards, end('4d ? 4s', 18).complete], [['4d', '10', '4s'], false]);
});

// ---------- made-up chips ----------

/*
 * Each step is [chips, what is on the table, pictures]. On the table: a number is a hand being played,
 * 'over' the same hand with its result showing, and '' nothing. A record as the last item of a step is
 * a hand that the tracker finishes at the start of that step.
 */
function chips(...steps) {
  const purse = T.createPurse(), told = {}, later = [];
  let time = 0, id = null;
  for (const [amount, what, times = 5, rec] of steps) {
    if (rec) told[rec.start] = purse.money(rec);
    if (typeof what === 'number') id = what;
    for (let i = 0; i < times; i++) {
      purse.push(amount, what === '' ? null : { start: id, over: what === 'over' }, (time += 160));
      later.push(...purse.updates());
    }
  }
  return { told, later, purse };
}
const hand = (net, more = {}) => ({ cards: ['8c', '9s'], result: net === null ? null : net > 0 ? 'won' : net < 0 ? 'lost' : 'draw', doubled: false, net, ...more });
const rec = (start, nets, more = {}) => ({ start, hands: [].concat(nets).map((n) => (n !== null && typeof n === 'object' ? n : hand(n))), split: Array.isArray(nets), dealer: { cards: ['5d', 'Ks', '4h'], total: 19 }, ...more });
const money = (bet, profit, balance) => ({ bet, profit, balance });

test('follows the chips through a win, a loss, a draw and a blackjack', () => {
  const end = (net, after) => chips([50000, ''], [45000, 1], [45000, 'over'], [after, 'over'], [after, '', 5, rec(1, net)]).told[1];
  assert.deepEqual(end(1, 55000), money(5000, 5000, 55000));
  assert.deepEqual(end(-1, 45000), money(5000, -5000, 45000));
  assert.deepEqual(end(0, 50000), money(5000, 0, 50000));
  assert.deepEqual(end(1.5, 57500), money(5000, 7500, 57500));
});

test('knows the profit even when the chips are paid after the cards are gone', () => {
  const r = chips([50000, ''], [45000, 1], [45000, 'over'], [45000, '', 5, rec(1, 1)], [55000, '', 40]);
  assert.deepEqual([r.told[1], r.later], [money(5000, 5000, 55000), []]);
});

test('bets placed chip by chip, doubles and splits', () => {
  // 5K and 3K go down, then the hand is doubled.
  const twice = chips([50000, ''], [45000, ''], [42000, ''], [42000, 1], [34000, 1], [34000, 'over'], [66000, 'over'], [66000, '', 5, rec(1, hand(2, { doubled: true }))]);
  assert.deepEqual(twice.told[1], money(8000, 16000, 66000));
  // A split where neither hand could have been doubled: the cards are enough.
  const split = chips([50000, ''], [49000, 1], [48000, 1], [48000, 'over'], [50000, 'over'], [50000, '', 5, rec(1, [1, -1])]);
  assert.deepEqual(split.told[1], money(1000, 0, 50000));
  // Three cards after a split may mean a double, so the measured chips decide.
  const three = { cards: ['8c', '3s', 'Kd'] };
  const maybe = (after, low) => chips([50000, ''], [49000, 1], [48000, 1], [low, 1], [low, 'over'], [after, 'over'], [after, '', 5, rec(1, [hand(1, three), -1])]).told[1];
  assert.deepEqual(maybe(51000, 47000), money(1000, 1000, 51000));
  assert.deepEqual(maybe(50000, 48000), money(1000, 0, 50000));
});

test('insurance', () => {
  const natural = { insurance: true, dealer: { cards: ['Ah', 'Qd'], total: 21 } }, plain = { insurance: true };
  const end = (low, after, net, more) => chips([50000, ''], [48000, 1], [low, 1], [low, 'over'], [after, 'over'], [after, '', 5, rec(1, net, more)]).told[1];
  assert.deepEqual(end(47000, 50000, -1, natural), money(2000, 0, 50000));      // taken, and the dealer had blackjack
  assert.deepEqual(end(48000, 48000, -1, natural), money(2000, -2000, 48000));  // not taken
  assert.deepEqual(end(47000, 51000, 1, plain), money(2000, 1000, 51000));      // taken for nothing, but the hand won
  assert.deepEqual(end(47000, 47000, -1, plain), money(2000, -3000, 47000));
  // Paid late: unknown at first, then corrected.
  const r = chips([50000, ''], [48000, 1], [47000, 1], [47000, 'over'], [47000, '', 5, rec(1, 1, plain)], [51000, '', 40]);
  assert.deepEqual([r.told[1], r.later], [money(2000, null, 47000), [{ start: 1, ...money(2000, 1000, 51000) }]]);
});

test('a result that could not be read comes from the chips', () => {
  const end = (after) => chips([50000, ''], [45000, 1], [45000, 'over'], [after, 'over'], [after, '', 5, rec(1, null)]).told[1];
  assert.deepEqual(end(55000), money(5000, 5000, 55000));
  assert.deepEqual(end(57500), money(5000, 7500, 57500));
  assert.deepEqual(end(56234), money(5000, null, 56234)); // not a whole number of half bets
  assert.deepEqual(end(99000), money(5000, null, 99000));
  // The next hand started before the chips were paid, so the drop is not the result.
  const fast = chips([50000, ''], [45000, 1], [45000, 'over'], [45000, '', 5, rec(1, null)], [50000, 2, 12], [50000, 'over', 5], [50000, '', 5, rec(2, -1)]);
  assert.deepEqual(fast.later.filter((n) => n.start === 1).pop(), { start: 1, ...money(5000, null, null) });
});

test('joining in the middle of a hand', () => {
  const end = (after, net, more) => chips([45000, 1], [45000, 'over'], [after, 'over'], [after, '', 5, rec(1, hand(net, more))]).told[1];
  assert.deepEqual(end(55000, 1), money(5000, 5000, 55000));
  assert.deepEqual(end(57500, 1.5), money(5000, 7500, 57500));
  assert.deepEqual(end(65000, 2, { doubled: true }), money(5000, 10000, 65000));
  assert.deepEqual(end(45000, -1), money(null, null, 45000)); // nothing shows how much that was
  // From the next hand on everything is known.
  const next = chips([45000, 1], [45000, 'over'], [45000, '', 5, rec(1, -1)], [40000, 2], [40000, 'over'], [50000, 'over'], [50000, '', 5, rec(2, 1)]);
  assert.deepEqual(next.told[2], money(5000, 5000, 50000));
});

test('extra chips between hands are not profit', () => {
  const r = chips([50000, ''], [45000, 1], [45000, 'over'], [55000, 'over'], [55000, '', 5, rec(1, 1)], [56000, '', 5], [51000, 2], [51000, 'over'], [51000, '', 5, rec(2, -1)]);
  assert.deepEqual([r.told[1], r.told[2]], [money(5000, 5000, 55000), money(5000, -5000, 51000)]);
  assert.deepEqual(r.later, [{ start: 1, ...money(5000, 5000, 56000) }]); // only the chips you have changed
});

test('betting again before the chips are paid', () => {
  // Won, and the next bet goes down at once: 45 -> (55) -> 50. The 55 is never seen.
  const won = chips([50000, ''], [45000, 1], [45000, 'over'], [45000, '', 4, rec(1, 1)], [50000, 2], [50000, 'over'], [50000, '', 5, rec(2, -1)]);
  assert.deepEqual([won.told[1], won.told[2]], [money(5000, 5000, 55000), money(5000, -5000, 50000)]);
  // Seen for too short a time to count.
  const blink = chips([50000, ''], [45000, 1], [45000, 'over'], [45000, '', 4, rec(1, 1)], [55000, '', 2], [50000, 2], [50000, 'over'], [50000, '', 5, rec(2, -1)]);
  assert.deepEqual(blink.told[2], money(5000, -5000, 50000));
  // After a draw the chips look the same as before, and the bet is bigger.
  const more = chips([50000, ''], [45000, 1], [45000, 'over'], [45000, '', 4, rec(1, 0)], [42000, 2], [42000, 'over'], [42000, '', 5, rec(2, -1)]);
  assert.deepEqual([more.told[1], more.told[2]], [money(5000, 0, 50000), money(8000, -8000, 42000)]);
});

test('hands and chips together, picture by picture', () => {
  const purse = T.createPurse(), out = [], t = T.createTracker({ badgeTotal: R.badgeTotal, finish: (s) => { const r = T.settle(s); out.push([r.hands[0].net, r.dealer.cards.length, purse.money(r)]); } });
  let time = 0;
  const show = (chips, what, times) => { for (let i = 0; i < times; i++) { time += 160; purse.push(chips, t.push(what ? picture(what) : { hands: [], dealer: { cards: [] } }, time), time); } };
  const win = { mine: '9c Ks', total: 19, dealer: '6d', dealerTotal: 6, down: true }, wins = { mine: '9c Ks', total: 19, kind: 'won', dealer: '6d Kh 8s ? ?', dealerTotal: 24 };
  show(50000, null, 5); show(45000, null, 5);
  show(45000, START, 8); show(45000, { mine: '2c 7d Qc', total: 19, kind: 'lost', dealer: '4d Ks 2c 5s', dealerTotal: 21 }, 8); show(45000, null, 10);
  show(40000, win, 8); show(40000, wins, 6); show(50000, wins, 6); show(50000, null, 10);
  assert.deepEqual(out, [[-1, 4, money(5000, -5000, 45000)], [1, 3, money(5000, 5000, 50000)]]);
  assert.deepEqual(purse.updates(), []);
});

test('unreadable pictures', () => {
  // A few in between change nothing, and one odd reading does not count.
  const purse = T.createPurse();
  let time = 0;
  const show = (list, state) => { for (const b of list) purse.push(b, state, (time += 160)); };
  show([50000, null, 50000, null, 50000, 5000], null);
  show([45000, null, 95000, 45000, 45000, null, 45000], { start: 1, over: false });
  show([null, 45000, 55000, null, 55000, 55000], { start: 1, over: true });
  assert.deepEqual(purse.money(rec(1, 1)), money(5000, 5000, 55000));
  // After a long gap the chips from before it are forgotten.
  const gap = chips([50000, ''], [null, '', 140], [30000, 1], [30000, 'over'], [30000, '', 5, rec(1, -1)]);
  assert.deepEqual(gap.told[1], money(null, null, 30000));
  const later = chips([50000, ''], [45000, 1], [45000, 'over'], [45000, '', 5, rec(1, -1)], [null, '', 140], [90000, '', 40], [85000, 2], [85000, 'over'], [85000, '', 5, rec(2, -1)]);
  assert.deepEqual([later.told[2], later.later], [money(5000, -5000, 85000), []]);
  assert.deepEqual(T.createPurse().money(rec(9, 1)), money(null, null, null));
});

// ---------- saved hands ----------

test('the last line of a round counts, and invented dealer cards go', () => {
  const old = { id: 'a', start: 1, hands: [{ cards: ['2c', '7d', 'Qc'], net: -1 }], dealer: { cards: ['4d', 'Ks', '2c', '5s', '?', '?'], total: 21 }, complete: false, problems: [] };
  const list = T.latest([old, { ...old, id: 'b', dealer: { cards: ['4d', '?'], total: 21 } }, { ...old, id: 'c', dealer: { cards: ['4d', 'Ks', '?'], total: 21 } }, { ...old, profit: -5000 }, { start: 5, hands: [], dealer: { cards: [], total: null }, problems: [] }]);
  assert.deepEqual(list.map((r) => [r.id, r.profit, r.dealer.cards.length, r.complete]), [['a', -5000, 4, true], ['b', undefined, 2, false], ['c', undefined, 3, false], [undefined, undefined, 0, undefined]]);
  assert.equal(old.dealer.cards.length, 6); // the original is left alone
  assert.equal(T.latest([{ ...old, problems: ['odd'] }])[0].complete, false);
});

test('adds up profit and loss', () => {
  const r = (start, profit, bet, hands = [{}]) => ({ start, profit, bet, hands });
  const m = T.money([r(1, 5000, 5000), r(2, null, null), r(3, -10000, 5000, [{ doubled: true }]), { start: 4, hands: [{}] }, r(5, 0, 1000, [{}, {}])]);
  assert.deepEqual([m.rounds, m.known, m.unknown, m.total, m.staked], [5, 3, 2, -5000, 17000]);
  assert.deepEqual(m.path.map((p) => [p.i, p.start, p.profit, p.total, p.bet]), [[1, 1, 5000, 5000, 5000], [2, 3, -10000, -5000, 5000], [3, 5, 0, -5000, 1000]]);
  assert.deepEqual([m.best.start, m.worst.start], [1, 3]);
  assert.deepEqual([T.money([]).total, T.money([]).best, T.money([]).path], [0, null, []]);
});

test('a dealer blackjack is never counted as your move', () => {
  const B = require('../engine.js');
  const rec = (dealer) => ({ up: 'A', split: false, dealer: { cards: dealer }, hands: [{ cards: ['4d', '9c'], doubled: false }] });
  assert.deepEqual(T.review(B, B.DEFAULT_RULES, rec(['Ah', 'Qd'])), []);
  assert.equal(T.review(B, B.DEFAULT_RULES, rec(['Ah', '7d'])).length, 1);
});
