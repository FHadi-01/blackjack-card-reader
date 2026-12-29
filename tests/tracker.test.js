'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../reader.js');
const T = require('../tracker.js');

// ---------- made-up pictures of the table ----------

const card = (c) => (c === '?' ? { state: 'covered' } : c === '!' ? { state: 'unsure', score: 0.5 } : { state: 'read', rank: c.slice(0, -1), suit: c.endsWith('_') ? null : c.slice(-1), score: 0.95 });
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

test('a second row of cards does not make a finished hand look like a new one', () => {
  // The arm hides the end of the first row, so its cards seem to have the suits of the cards lying on top of them.
  const over = { mine: '2s As Ac 8h 4d Ac', total: 17, kind: 'won', dealer: 'Kc 4s Qh', dealerTotal: 24 }, arm = { ...over, mine: '2d Ac A_', kind: 'lost' };
  const deal = { ...START, mine: '2s As', total: 13, dealer: 'Kc', dealerTotal: 10 };
  const { done } = play([deal, 5], [over, 8], [arm, 12], [over, 8], ['empty', 8]);
  assert.deepEqual([done.length, done[0].hands[0].cards.length, done[0].hands[0].result], [1, 6, 'won']);
  // Another suit than either row has is a new hand, and so is another rank.
  for (const mine of ['2h 9c', '3d Ac']) {
    const next = play([deal, 5], [over, 8], [{ ...deal, mine, total: 0 }, 12]);
    assert.deepEqual([next.done.length, next.last.hands[0].cards.map((c) => c.rank + c.suit).join(' ')], [1, mine]);
  }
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

test('the chips tell a double whose second stack was not seen', () => {
  const at = (...steps) => chips([32000, ''], [30000, 1], ...steps).purse.doubled(1);
  assert.equal(at([28000, 1], [28000, 'over']), true);
  assert.equal(at([30000, 'over']), false);
  assert.equal(at([29000, 1], [29000, 'over']), false); // insurance
  assert.equal(at([30000, 'over'], [34000, 'over']), false);
  // The number went out of sight for a moment while the hand was doubled.
  assert.equal(at([null, 1, 12], [28000, 1], [28000, 'over']), true);
  assert.equal(at([null, 1, 12], [30000, 1], [30000, 'over']), false);
  assert.equal(at([null, 1, 12], [29000, 1], [29000, 'over']), false);
  assert.equal(at([null, 1, 40], [28000, 1], [28000, 'over']), false); // so long that more can have happened
  const r = chips([32000, ''], [30000, 1], [28000, 1], [28000, 'over'], [28000, '', 5, rec(1, { ...hand(-2), doubled: true })], [26000, 2], [26000, 'over'], [26000, '', 5, rec(2, -1)]);
  assert.deepEqual([r.told[1], r.told[2]], [money(2000, -4000, 28000), money(2000, -2000, 26000)]); // was read as a bet of 4,000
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
  const rec = (dealer) => ({ up: 'A', split: false, dealer: { cards: dealer }, hands: [{ cards: ['4d', '9c'], doubled: false }] });
  assert.deepEqual(T.review(B, B.DEFAULT_RULES, rec(['Ah', 'Qd'])), []);
  assert.equal(T.review(B, B.DEFAULT_RULES, rec(['Ah', '7d'])).length, 1);
});

// ---------- the best move every time ----------

const B = require('../engine.js'), RULES = B.DEFAULT_RULES;
const net = (cards, dealer, result, doubled = false) => ({ start: 1, up: dealer.split(' ')[0].slice(0, -1), split: false, dealer: { cards: dealer.split(' '), total: T.total(dealer.split(' ').map((c) => c.slice(0, -1))) }, hands: [{ cards: cards.split(' '), doubled, net: result }] });
const again = (...r) => { const x = T.replay(B, RULES, net(...r)); return [x.net, x.how]; };

test('deals a round again with the best move every time', () => {
  // You hit 16 against a 6 and went bust. That king would have bust the dealer.
  assert.deepEqual(again('Kh 6d Kc', '6h 10s', -1), [1, 'same cards']);
  // You doubled 12 against a 6: the same card, and only one bet to win.
  assert.deepEqual(again('Kh 2d Kc', '6h 10s', -2, true), [1, 'same cards']);
  // You only hit 11 against a 6. The card made 21 and the dealer went bust, so a double wins two.
  assert.deepEqual(again('5h 6d Kc', '6s 10s 9d', 1), [2, 'same cards']);
  // You stood on 12 against a 7 and won, because the dealer went bust. With hits you go bust yourself: luck.
  assert.deepEqual(again('Kh 2d', '7h 5s 4d 9c', 1), [-1, 'same cards']);
  // The best move every time: what really happened.
  assert.deepEqual(again('Kh Qd', '6h 10s 5c', -1), [-1, 'played']);
  assert.deepEqual(again('Kh Qd', '6h 10s 5c', null), [null, 'played']);
  assert.deepEqual(again('Kh ?', '6h 10s Kc', 1), [1, 'played']); // cannot be judged
  assert.deepEqual(again('Ah Kd', '6h 10s', 1.5), [1.5, 'played']);
  assert.deepEqual(again('9h 4d', '10h As', -1), [-1, 'played']); // the dealer had blackjack: no choice to make
});

test('takes the average where the cards run out', () => {
  // You stood on 12 against a 7. Dealt again you draw the dealer's 5 and stand on 17. The dealer has 16
  // and needs a card nobody saw: 2 to 5 beat you, an ace is a draw and 6 to king is a bust.
  const [won, how] = again('Kh 2d', '7h 9s 5c', -1);
  assert.equal(how, 'average');
  assert.ok(Math.abs(won - (24 + 23 + 24 + 23 + 95 - (23 + 24 + 24 + 23)) / 307) < 1e-5, String(won));
  // The dealer's second card was never seen: worse than knowing it is a ten, better than losing.
  const [unseen] = again('Kh 6d Kc', '6h', -1);
  assert.ok(unseen > -0.3 && unseen < 1, String(unseen));
  assert.equal(again('Kh 6d Kc', '6h ?', -1)[0], unseen);
});

test('a split counts at its average worth', () => {
  const stood = net('8h 8d', '6h 10s 5c', -1), worth = T.advise(B, RULES, { hand: ['8', '8'], up: '6' });
  assert.equal(worth.best, 'split');
  const r = T.replay(B, RULES, stood);
  assert.deepEqual([r.how, Math.abs(r.net - worth.moves.split) < 1e-5], ['average', true]);
  // A pair of tens that was split by mistake: what happened, and what that costs on average.
  const tens = { ...net('Kh 9c', '6h 10s 9c', 1), split: true, hands: [{ cards: ['Kh', '9c'], net: 1 }, { cards: ['Qh', '8c'], net: 1 }] };
  const cost = T.review(B, RULES, tens).reduce((a, m) => a + m.cost, 0), t = T.replay(B, RULES, tens);
  assert.ok(cost > 0.1);
  assert.deepEqual([t.how, Math.abs(t.net - 2 - cost) < 1e-9], ['average', true]);
  assert.deepEqual(T.review(B, RULES, tens).map((m) => m.of), [undefined, 1, 2]);
});

test('knows about cards that were gone, and about insurance', () => {
  // 16 against a ten: hit from a fresh deck, stand once many small cards are gone.
  const gone = ['2', '3', '4', '5'].flatMap((r) => Array(14).fill(r)), r = net('Kh 6d', '10h 7s', -1);
  assert.notEqual(T.replay(B, RULES, r).how, 'played');
  assert.equal(T.replay(B, RULES, r, gone).how, 'played');
  // Insurance is right only when tens are plenty.
  const ace = { ...net('Kh 9d', 'Ah Ks', -1), insurance: true };
  assert.deepEqual(T.replay(B, RULES, ace), { net: -1, how: 'played' });
  assert.deepEqual(T.replay(B, RULES, ace, gone.concat(Array(20).fill('6'))), { net: 0, how: 'same cards' });
});

test('dealing again is right on average', () => {
  // Someone who plays half the moves at random. Played again, that must come to what the best moves are worth.
  let seed = 4321;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647, game = require('../table.js').createGame({ T, rules: RULES, random });
  let sum = 0, square = 0;
  const rounds = 6000;
  for (let i = 0; i < rounds; i++) {
    game.deal();
    while (game.turn()) {
      const s = game.state(), h = s.hands[s.active], best = T.advise(B, RULES, { hand: h.cards.map((c) => c.rank), up: s.up.rank, split: s.split }).best, some = ['stand', 'hit', 'double'].filter((m) => s.legal[m]);
      game.act(!s.split && random() < 0.5 ? some[Math.floor(random() * some.length)] : s.legal[best] ? best : 'hit');
    }
    // Compared with the usual estimate, which has the same luck in it, so the difference is small.
    const rec = game.record(), d = T.replay(B, RULES, rec).net - T.netOf(rec) - T.review(B, RULES, rec).reduce((a, m) => a + (m.unsure ? 0 : m.cost), 0);
    sum += d; square += d * d;
  }
  assert.ok(Math.abs(sum / rounds) < 4 * Math.sqrt(square) / rounds, `${sum / rounds}`);
});

test('adds up the best moves next to what happened', () => {
  const slip = [{ move: 'hit', best: 'stand', cost: 0.2, expected: 0.1 }], fine = [{ move: 'stand', best: 'stand', cost: 0 }];
  const r = (net, more) => ({ start: 1, hands: [{ net, cards: ['Kh', '6d'] }], split: false, moves: fine, edge: 0.01, ...more });
  const m = T.money([
    r(-1, { bet: 1000, profit: -1000, moves: slip, best: { net: 1, how: 'same cards' } }), r(1, { bet: 2000, profit: 2000, best: { net: 1, how: 'played' } }),
    r(-1, { bet: 1000, profit: -1000, moves: slip }), // from before rounds were dealt again
    r(1, { bet: 1000, profit: 500, insurance: true, best: { net: 1, how: 'played' } }), // insurance taken for nothing
    r(1, { split: true, bet: 1000, profit: 2000, best: { net: 1.2, how: 'average' } }), // one hand was doubled unseen
    r(1, { moves: slip }),
  ]);
  assert.deepEqual(m.path.map((p) => Math.round(p.ideal)), [1000, 2000, -800, 1000, 2200]);
  assert.deepEqual([m.total, Math.round(m.ideal), Math.round(m.fair), m.slips, m.guessed, Math.round(m.cost)], [2500, 5400, 60, 2, 1, 400]);
  const bets = T.money([r(-1, { moves: slip }), r(1), r(null)], true);
  assert.deepEqual([bets.known, bets.total, bets.ideal.toFixed(3), bets.path[0].bet], [2, 0, '0.200', 1]);
});

test('sorts chips by session, day, starting hand and dealer card', () => {
  const S = require('../analysis.js'), day = (d, h) => new Date(2026, 11, d, h).getTime();
  const r = (start, session, profit, cards, up) => ({ start, session, up, split: false, bet: 1000, profit, moves: [], hands: [{ cards: cards.split(' '), net: profit / 1000 }] });
  const by = S.chipsBy(T.money([r(day(26, 20), 'a', 1000, 'Kh 6d', '6'), r(day(26, 21), 'a', -1000, 'Kh 6d', 'K'), r(day(26, 22), 'b', 1500, 'Ah Kd', 'Q'), r(day(27, 1), 'b', -1000, '8h 8d', '6')]).path);
  assert.deepEqual(by.sessions.map((g) => [g.key, g.n, g.profit]), [['a', 2, 0], ['b', 2, 500]]);
  assert.deepEqual(by.days.map((g) => [g.n, g.profit]), [[3, 1500], [1, -1000]]);
  assert.deepEqual(by.starts.filter((g) => g.n).map((g) => [g.key, g.profit]), [['Hard 12 to 16', 0], ['Pair', -1000], ['Blackjack', 1500]]);
  assert.deepEqual(by.ups.filter((g) => g.n).map((g) => [g.key, g.n, g.profit]), [['6', 2, 0], ['10', 2, 500]]);
});

test('the arm that pays a split hand is not another card', () => {
  const side = (l, list, sum, kind) => ({ l, cards: list.split(' ').map(card), badge: badge(sum, kind) });
  const show = (left, right, kind, dealer, sum, down) => ({ ...picture({ mine: 'Ad', dealer, dealerTotal: sum, down }), hands: [side(400, left, 13, kind), side(520, right, 19, kind)] });
  const run = (...steps) => { const done = [], t = T.createTracker({ badgeTotal: R.badgeTotal, finish: (s) => done.push(T.settle(s)) }); let time = 0; for (const [r, n] of steps) for (let i = 0; i < n; i++) t.push(r, (time += 160)); return done[0]; };
  const END = { hands: [], dealer: { cards: [] }, stage: 'bet' }, open = '9s 3d 3d 7c';
  const deal = show('Ad 2s', 'Ad 8h', 'waiting', '9s', 9, true), over = show('Ad 2s', 'Ad 8h', 'won', open, 22), arm = show('Ad 2s', 'Ad 8h ?', 'won', open, 22);
  const r = run([deal, 6], [over, 6], [arm, 6], [END, 8]);
  assert.deepEqual([r.hands.map((h) => h.cards), r.complete], [[['Ad', '2s'], ['Ad', '8h']], true]);
  // A card that came before the dealer's turn is real, also when it cannot be read.
  assert.equal(run([deal, 6], [show('Ad 2s', 'Ad 8h ?', 'waiting', '9s', 9, true), 6], [arm, 6], [END, 8]).hands[1].cards.length, 3);
});

test('the dealer takes no more cards once you have blackjack or are bust', () => {
  const dealt = (mine, total, kind, dealer) => {
    const deal = { mine, total, dealer: dealer.split(' ')[0], down: true }, end = { mine, total, kind, dealer };
    return play([deal, 5], [end, 5], [{ ...end, dealer: `${dealer} ? ?` }, 6], ['empty', 8]).done[0];
  };
  // The arm that clears the table looked like two more cards, and they were counted as not seen.
  const natural = dealt('Qh Ad', 21, 'blackjack', 'As As'), bust = dealt('5h 3h 6d Kd', 24, 'lost', '2c 5d');
  assert.deepEqual([natural.dealer.cards, natural.hands[0].net, natural.complete], [['As', 'As'], 1.5, true]);
  assert.deepEqual([bust.dealer.cards, bust.hands[0].net, bust.complete], [['2c', '5d'], -1, true]);
  // Its second card may really be missing. That one is still counted.
  assert.deepEqual(dealt('3h 10h 3h Qd', 26, 'lost', 'Js').dealer.cards, ['Js', '?']);
  // While you are still in the hand, the dealer does draw. Those cards stay, also when they cannot be read.
  assert.equal(dealt('Kh 8d', 18, 'lost', '2c 5d').dealer.cards.length, 4);
  assert.equal(dealt('Kh 5d 6s', 21, 'won', '2c 5d').dealer.cards.length, 4);
});

// ---------- whose turn it is ----------

const LIT = { buttons: { stand: true, hit: true, split: false, double: true } }, DARK = { buttons: { stand: false, hit: false, split: false, double: false } };
// Steps of [picture, how many, buttons]. Gives [your turn, dealer's turn, dealer's cards] after each step.
function turns(...steps) {
  const done = [], t = T.createTracker({ badgeTotal: R.badgeTotal, finish: (s) => done.push(T.settle(s)) }), seen = [];
  let time = 0;
  for (const [r, times, more] of steps) {
    for (let i = 0; i < times; i++) t.push(r ? { ...picture(r), ...more } : { hands: [], dealer: { cards: [] }, stage: 'bet' }, (time += 160));
    const s = t.state();
    seen.push(s && [s.turn, s.dealerDone, ranks(s.dealer).join(' ')]);
  }
  return { seen, done };
}

test('the dealer’s arm over the face-down card does not end your turn', () => {
  const deal = { mine: '3s 10s', total: 13, dealer: '?', dealerTotal: 10, down: true };
  for (const arm of ['Ks ?', '? 5d', 'Ks !']) {
    const hidden = { ...deal, dealer: arm, down: false };
    // While the cards are dealt, for one picture or for a while. Then the buttons light up.
    for (const n of [1, 2, 12]) assert.deepEqual(turns([deal, 3, DARK], [hidden, n, DARK], [deal, 3, LIT]).seen.at(-1).slice(0, 2), [true, false], `${arm} in ${n} pictures`);
    // The arm stays there while you choose.
    const { seen } = turns([deal, 3, DARK], [hidden, 3, DARK], [hidden, 12, LIT]);
    assert.deepEqual(seen.at(-1).slice(0, 2), [true, false]);
    assert.ok(!seen.at(-1)[2].includes(' '), 'no second card for the dealer');
    // The buttons are cut off the picture. Only a second card that can be read may look like the dealer's turn, until the arm is gone.
    if (!arm.includes('5d')) assert.equal(turns([deal, 3], [hidden, 12]).seen.at(-1)[1], false);
    assert.equal(turns([deal, 3], [hidden, 1], [deal, 1]).seen.at(-1)[1], false);
    assert.equal(turns([deal, 3], [hidden, 6], [deal, 4]).seen.at(-1)[1], false);
  }
});

test('the dealer’s turn still starts when the card is turned over', () => {
  const deal = { mine: '3s 10s', total: 13, dealer: 'Ks', dealerTotal: 10, down: true }, open = { ...deal, dealer: 'Ks 7d', dealerTotal: 17, down: false };
  const { seen, done } = turns([deal, 5, LIT], [open, 3, DARK], [{ ...open, kind: 'lost' }, 4, DARK], [{ ...deal, kind: 'lost' }, 4, DARK], [null, 8]);
  assert.deepEqual(seen.slice(0, 3), [[true, false, 'K'], [false, true, 'K 7'], [false, true, 'K 7']]);
  // Cards that are turned over while they are cleared away do not undo it.
  assert.deepEqual([seen[3], done[0].dealer, done[0].hands[0].net, done[0].complete], [[false, true, 'K 7'], { cards: ['Ks', '7d'], total: 17 }, -1, true]);
  // A result counts for more than buttons that still look lit.
  assert.deepEqual(turns([deal, 5, LIT], [{ ...open, kind: 'lost' }, 6, LIT]).seen.at(-1), [false, true, 'K 7']);
  // The buttons for the next bet are not your turn, also when their words cannot be read.
  assert.deepEqual(turns([deal, 5, LIT], [open, 4, DARK], [open, 5, { ...LIT, stage: null }]).seen.at(-1), [false, true, 'K 7']);
});

// ---------- the log ----------

test('the journal tells each new fact once', () => {
  const said = [], j = T.createJournal((type, fields, time) => said.push([type, fields, time])), t = T.createTracker({ badgeTotal: R.badgeTotal, finish: (s) => { const r = T.settle(s); j.moves({ ...r, moves: T.review(B, RULES, r) }, time); } });
  let time = 0;
  const show = (what, times, more = {}) => { for (let i = 0; i < times; i++) { time += 200; j.view('found', { x: 5 }, time); j.look(t.push(what ? { ...picture(what), ...more } : { hands: [], dealer: { cards: [] } }, time), time); } };
  const lit = { buttons: { stand: true, hit: true, split: false, double: true } }, dark = { buttons: { stand: false, hit: false, split: false, double: false } };
  const start = { mine: '8c 3s', total: 11, dealer: '4d', dealerTotal: 4, down: true }, more = { ...start, mine: '8c 3s 5d', total: 16 };
  show(null, 4);
  show(start, 6, dark); show(start, 10, lit); show(more, 6, dark); show(more, 5, lit);
  show({ mine: '8c 3s 5d', total: 16, kind: 'won', dealer: '4d Ks 9c', dealerTotal: 23 }, 8, dark); show(null, 8);
  const of = (type) => said.filter((e) => e[0] === type).map((e) => e[1]);
  assert.deepEqual(of('table'), [{ seen: 'found', x: 5 }]);
  assert.equal(of('hand').length, 1);
  assert.deepEqual(of('card').map((c) => `${c.who} ${c.place} ${c.rank}${c.suit}`), ['me 1 8c', 'me 2 3s', 'dealer 1 4d', 'me 3 5d', 'dealer 2 Ks', 'dealer 3 9c']);
  assert.deepEqual(of('card')[0], { who: 'me', place: 1, rank: '8', suit: 'c', from: 'picture', score: 0.95 });
  assert.deepEqual(of('total').map((c) => [c.who, c.shows]), [['me', 11], ['me', 16], ['dealer', 23]]);
  assert.deepEqual(of('buttons').map((b) => b.lit.join()), ['', 'stand,hit,double', '', 'stand,hit,double', '']);
  assert.deepEqual(of('turn').map((b) => b.yours), [false, true, false, true, false]);
  assert.deepEqual(of('badge'), [{ shows: 'won' }]);
  const moves = of('move');
  assert.deepEqual(moves.map((m) => [m.cards, m.up, m.move, m.best, m.right]), [['8 3', '4', 'hit', 'double', false], ['8 3 5', '4', 'stand', 'stand', true]]);
  // From the second lit picture until the second dark one.
  assert.deepEqual(moves.map((m) => m.took), [2000, 1000]);
});

test('the journal marks cards you named, and a shuffle', () => {
  const said = [], j = T.createJournal((type, fields) => said.push([type, fields])), t = T.createTracker({ badgeTotal: R.badgeTotal, finish() {} });
  for (let i = 0; i < 12; i++) j.look(t.push({ ...picture({ ...START, mine: '! 6s', total: 14 }), tray: 0.05 }, i * 200), i * 200);
  for (let i = 0; i < 3; i++) { t.fix('M-0', '9'); j.look(t.state(), 3000 + i); }
  const mine = said.filter(([type, c]) => type === 'card' && c.who === 'me' && c.place === 1).map((e) => e[1]);
  assert.deepEqual(mine.map((c) => [c.rank, c.from, c.was]), [['8', 'total', undefined], ['9', 'you', '8']]);
  assert.equal(said.filter((e) => e[0] === 'shuffle').length, 1);
});

// ---------- hands and chips that go out of sight ----------

// Steps of [picture, how many, milliseconds between them]. null: no table to be seen, 'empty': a table without cards.
function watch(...steps) {
  const done = [], states = [], t = T.createTracker({ badgeTotal: R.badgeTotal, finish: (s) => done.push(T.settle(s)) });
  let time = 0;
  for (const [r, times, gap = 160] of steps) {
    for (let i = 0; i < times; i++) t.push(r === null ? null : typeof r === 'string' ? { hands: [], dealer: { cards: [] }, stage: r === 'bet' ? 'bet' : null } : r.hands ? r : picture(r), (time += gap));
    states.push(t.state());
  }
  return { done, states, mine: states.map((s) => s && ranks(s.hands[0].cards).join(' ')) };
}
const LOST = { mine: '2c 7d Qc', total: 19, kind: 'lost', dealer: '4d Ks 2c 5s', dealerTotal: 21 };

test('a hand that was hidden before its result is saved once', () => {
  for (const [what, hidden] of [
    ['all cards behind something', [['empty', 12]]],
    ['a menu for 20 seconds', [[null, 100, 200]]],
    ['a menu for 5 minutes', [[null, 300, 1000]]],
    ['the last card covered', [[{ ...START, mine: '2c 7d' }, 40]]],
    ['back with the last card still covered', [[null, 100, 200], [{ ...START, mine: '2c 7d' }, 10]]],
    ['back while the cards are not clear yet', [['empty', 12], [{ ...START, mine: '2c 7d !' }, 10]]],
  ]) {
    const { done, mine } = watch([START, 5], ...hidden, [START, 1], [LOST, 6], ['bet', 8]);
    assert.deepEqual([mine.at(-3), done.length, done[0].hands[0].cards.length, done[0].hands[0].net, done[0].complete], ['2 7 Q', 1, 3, -1, true], what);
  }
  // Once the result was seen, or the buttons for the next bet are there, an empty table still ends it.
  assert.equal(watch([START, 5], [LOST, 6], ['empty', 6]).done.length, 1);
  assert.equal(watch([START, 5], ['bet', 6]).done.length, 1);
  assert.equal(watch([START, 5], ['empty', 6]).done.length, 0);
});

test('a new deal closes the hand that went out of sight', () => {
  const next = (mine, more = {}) => ({ mine, dealer: '9h', down: true, ...more });
  for (const hidden of [['empty', 12], [null, 100, 200]]) {
    // It begins with the same card. The old hand must not come back for it, because its move would be wrong.
    const { done, mine } = watch([START, 5], hidden, [next('2c'), 4], [next('2c 5h'), 5], [next('2c 5h'), 6]);
    assert.deepEqual([mine.slice(2, 4), mine.at(-1), done.length, done[0].hands[0].cards, done[0].hands[0].net], [[null, null], '2 5', 1, ['2c', '7d', 'Qc'], null]);
  }
  // Its second card is not clear yet, or only the dealer's card lies there.
  for (const now of [next('2c !'), { hands: [], dealer: { cards: [card('9h')], badge: null } }]) assert.deepEqual(watch([{ ...START, mine: '2c 7d' }, 5], ['empty', 12], [now, 3]).mine.at(-1), null);
  // The same ranks in other suits, and the same first cards for good.
  assert.deepEqual(watch([{ ...START, mine: '2c 7d' }, 5], [null, 100, 200], [next('2h 7s'), 12]).done.map((r) => r.hands[0].cards), [['2c', '7d']]);
  const same = watch([START, 5], [null, 100, 200], [next('2c 7d'), 40]);
  assert.deepEqual([same.done.length, same.mine.at(-1)], [1, '2 7']);
  // One card and then nothing for a long time: whatever lies there now is another hand.
  const one = watch([{ mine: '2c', dealer: '4d' }, 5], [null, 100, 200], [next('2c 5h'), 5]);
  assert.deepEqual([one.done.length, one.mine.at(-1), one.states.at(-1).start], [0, '2 5', 5 * 160 + 100 * 200 + 160]);
});

test('chips after they were out of sight', () => {
  const three = hand(-1, { cards: ['2c', '7d', 'Qc'] }), won = [[50000, ''], [45000, 1], [55000, 'over'], [55000, '', 30, rec(1, 1)]];
  // A hand of 5,000 was lost unseen and 4,000 of the next bet lies there already. A win shows what the bet was, a loss does not.
  const dark = [[null, '', 60], [46000, '', 5]];
  assert.deepEqual(chips(...won, ...dark, [45000, 2], [45000, 'over'], [45000, '', 5, rec(2, -1)]).told[2], money(null, null, 45000));
  assert.deepEqual(chips(...won, ...dark, [45000, 2], [55000, 'over'], [55000, '', 5, rec(2, 1)]).told[2], money(5000, 5000, 55000));
  // The same when the end of the hand before it was not seen.
  assert.deepEqual(chips([50000, ''], [45000, 1], [null, 1, 60], [46000, '', 5], [45000, 2], [45000, 'over'], [45000, '', 5, rec(2, -1)]).told[2], money(null, null, 45000));
  // Insurance may have been taken unseen: this win of 5,000 only brought 2,500.
  assert.deepEqual(chips(...won, [null, '', 60], [42500, 2], [52500, 'over'], [52500, '', 5, rec(2, 1, { up: 'A' })]).told[2], money(null, null, 52500));
  // The chips do not fit the result, so something else happened too.
  assert.deepEqual(chips([50000, ''], [45000, 1], [null, 1, 60], [60000, 'over'], [60000, '', 5, rec(1, 1)]).told[1], money(null, null, 60000));
  // Out of sight for 3 seconds only: too short for a whole hand, so the last one still tells what there was.
  assert.deepEqual(chips(...won, [null, '', 20], [51000, '', 5], [50000, 2], [50000, 'over'], [50000, '', 5, rec(2, -1)]).told[2], money(5000, -5000, 50000));
  // The same while the cards are dealt. A double or a split in those seconds would make the bet look twice as big, so then it stays unknown.
  const dealing = (left, end, net) => chips(...won, [null, 2, 20], [left, 2], [end, 'over'], [end, '', 5, rec(2, net)]).told[2];
  assert.deepEqual(dealing(50000, 50000, -1), money(5000, -5000, 50000));
  assert.deepEqual(dealing(45000, 45000, hand(-2, { doubled: true })), money(null, null, 45000));
  assert.deepEqual(dealing(45000, 65000, [1, 1]), money(null, null, 65000));
  // After ten seconds the chips from before it say nothing about this bet.
  assert.deepEqual(chips(...won, [null, 2, 60], [40000, 2], [40000, 'over'], [40000, '', 5, rec(2, -1)]).told[2], money(null, null, 40000));
  // The number was seen long enough before the bet.
  assert.deepEqual(chips(...won, [null, '', 60], [48000, '', 30], [40000, 2], [40000, 'over'], [40000, '', 5, rec(2, -1)]).told[2], money(8000, -8000, 40000));
  // A menu during a hand, and as many chips as before: nothing happened, so all is known.
  const split = [[50000, ''], [45000, 1], [40000, 1]], both = [[50000, 'over'], [50000, '', 5, rec(1, [hand(1), three])]];
  assert.deepEqual(chips(...split, [null, 1, 60], [40000, 1], ...both).told[1], money(5000, 0, 50000));
  // Other chips than before: one of the hands may have been doubled.
  assert.deepEqual(chips(...split, [null, 1, 60], [35000, 1], ...both).told[1], money(5000, null, 50000));
  // The hand itself was out of sight and goes on: its chips are not those after the result.
  assert.deepEqual(chips([50000, ''], [45000, 1], [45000, '', 10], [45000, 1], [40000, 1], [40000, 'over'], [40000, '', 5, rec(1, [three, hand(-1)])]).told[1], money(5000, -10000, 40000));
});

test('free chips after a hand do not make its profit unknown', () => {
  const { told, later } = chips([50000, ''], [45000, 1], [42500, 1], [42500, 'over'], [42500, '', 40, rec(1, -1, { insurance: true })], [43730, '', 10], [38730, 2]);
  assert.deepEqual([told[1], later], [money(5000, -7500, 42500), [{ start: 1, ...money(5000, -7500, 43730) }]]);
});

test('another bet right after a hand that was paid too late to see', () => {
  const next = (net, bet) => chips([50000, ''], [45000, 1], [45000, 'over'], [45000, '', 3, rec(1, net)], [50000 + 5000 * net - bet, 2], [50000 + 5000 * net - bet, 'over'], [50000 + 5000 * net - bet, '', 5, rec(2, -1)]).told[2];
  assert.deepEqual([next(0, 10000), next(1, 15000)], [money(10000, -10000, 40000), money(15000, -15000, 40000)]);
});

test('insurance when the count cannot be right', () => {
  const hand = ['9', '7'], plain = T.insurance({ hand });
  assert.deepEqual(T.insurance({ hand, seen: Array(97).fill('K') }), plain);
  assert.ok(T.insurance({ hand, seen: Array(40).fill('K') }).chance < plain.chance);
});

test('cards can be typed in several ways', () => {
  for (const [text, cards] of [['10s 7c', ['10s', '7c']], ['10♠ 7♣', ['10s', '7c']], ['a, K', ['A', 'K']], ['10♠7♣Ah', ['10s', '7c', 'Ah']], ['T 9', ['10', '9']], ['? 9D', ['?', '9d']], ['', []]]) assert.deepEqual(T.readCards(text), cards, text);
  for (const text of ['11', 'x', '1 7', '10s 7z', '-']) assert.equal(T.readCards(text), null, text);
});

test('the cards tell the result, or that they do not', () => {
  const of = (mine, dealer, split = false) => T.outcome([mine.split(' ')], dealer.split(' '), split)[0];
  assert.deepEqual([of('10 7', 'K 9'), of('10 9', 'K 7'), of('10 7', 'K 7'), of('10 7 K', 'K 6'), of('A K', '10 9'), of('A K', 'A K'), of('A K', '10 9', true), of('5 6 K', 'A K'), of('10 7', 'K 6 9')], ['lost', 'won', 'draw', 'lost', 'blackjack', 'draw', 'won', 'lost', 'won']);
  assert.deepEqual([of('10 7', 'K 6'), of('10 7', 'K'), of('10 ?', 'K 9')], [null, null, null]); // the dealer was not done, or a card was not seen
});

test('a corrected hand is worked out again and keeps what was first read', () => {
  const B = require('../engine.js');
  const rec = { id: 'x', session: 's', start: 1, hands: [{ cards: ['10s', '7c'], total: 17, result: 'lost', doubled: false, net: -1 }], split: false, dealer: { cards: ['Ks', '9h'], total: 19 }, up: 'K', emptyTray: false, complete: false, problems: ['odd'], moves: [], best: { net: -1, how: 'played' }, bet: 8000, profit: -8000, balance: 80000 };
  const change = { hands: [{ cards: ['10s', '6c', '5d'], result: 'won', doubled: false }], dealer: ['Ks', '9h'], bet: 8000, profit: 8000 };
  const a = T.amend(B, B.DEFAULT_RULES, rec, change);
  assert.deepEqual([a.id, a.start, a.hands[0].total, a.hands[0].net, a.profit, a.complete, a.edited, a.problems], ['x', 1, 21, 1, 8000, true, true, []]);
  assert.deepEqual(a.moves.map((m) => [m.move, m.best]), [['hit', 'hit']]);
  assert.deepEqual([a.read.hands[0].cards, a.read.profit, a.read.problems], [['10s', '7c'], -8000, ['odd']]);
  assert.equal(rec.profit, -8000); // the old one is left alone
  const b = T.amend(B, B.DEFAULT_RULES, a, { ...change, hands: [{ cards: ['10s', '?'], result: '', doubled: true }], bet: null, profit: null });
  assert.deepEqual([b.hands[0].total, b.hands[0].result, b.hands[0].net, b.complete, b.bet, b.read.profit], [null, null, null, false, null, -8000]);
  assert.deepEqual([T.summary([a]).won, T.money([a]).total, T.latest([rec, a]).length], [1, 8000, 1]);
});
