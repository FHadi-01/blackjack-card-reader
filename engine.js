/*
 * Blackjack odds engine. No dependencies; used by index.html and simulate.js.
 *
 * Cards are values 1..10 (ace = 1; 10, J, Q, K = 10).
 * `counts[v]` is how many cards of value v are still unseen. The dealer's
 * face-down card is unseen, so it is included.
 *
 * Stand, hit and double are exact: every possible draw is enumerated without
 * replacement. Split is exact for a player who plays each split hand without
 * using the other hand's cards; splitting more than once is an estimate.
 */
(function (root) {
  'use strict';

  const MIN_CARDS = 30; // below this a round might run out of cards
  const BUST = 5, BJ = 6; // dealer outcomes: 0..4 = 17..21, 5 = bust, 6 = blackjack
  const MAX_REPEAT = 22;
  const POW = Array.from({ length: 11 }, (_, v) => Math.pow(22, v - 1)); // hand keys, all < 2^53

  const DEFAULT_RULES = {
    blackjackPays: 1.5,     // 1.5 or 1
    hitSoft17: false,
    dealerPeeks: true,      // dealer checks for blackjack before you play
    doubleOn: 'any',        // 'any' | '9-11' | '10-11' | 'none'
    doubleAfterSplit: true,
    splitOn: 'value',       // 'value' (K+Q ok) | 'rank' (K+K only) | 'none'
    maxHands: 2,            // 2 = split once
    splitAcesOneCard: true,
  };

  const best = (hard, ace) => (ace && hard + 10 <= 21 ? hard + 10 : hard);

  // Every way the dealer's hand can finish, grouped by which cards were drawn.
  // The chance of a group depends only on its cards, so orderings are counted once.
  const tables = {};
  function dealerTable(up, hitSoft17) {
    const id = up + (hitSoft17 ? 'h' : 's');
    if (tables[id]) return tables[id];
    const groups = new Map();
    const drawn = new Array(11).fill(0);
    (function walk(hard, ace, n) {
      const total = best(hard, ace);
      const soft = total !== hard;
      let outcome = -1;
      if (hard > 21) outcome = BUST;
      else if (n === 1 && total === 21) outcome = BJ;
      else if (total >= 17 && !(hitSoft17 && soft && total === 17)) outcome = total - 17;
      if (n > 0 && outcome >= 0) {
        const key = outcome + ':' + drawn.join();
        const g = groups.get(key);
        if (g) g.ways++;
        else {
          const cards = [];
          for (let v = 1; v <= 10; v++) if (drawn[v]) cards.push(v * MAX_REPEAT + drawn[v]);
          groups.set(key, { outcome, ways: 1, n, cards });
        }
        return;
      }
      for (let v = 1; v <= 10; v++) {
        drawn[v]++;
        walk(hard + v, ace || v === 1, n + 1);
        drawn[v]--;
      }
    })(up, up === 1, 0);
    return (tables[id] = [...groups.values()]);
  }

  // Works on one shoe, one dealer card and one set of rules.
  function createSolver(counts, up, rules) {
    const c = Array.from({ length: 11 }, (_, v) => (v ? counts[v] : 0));
    let n = c.reduce((a, b) => a + b, 0);
    const table = dealerTable(up, rules.hitSoft17);
    // Face-down card already ruled out by the dealer's check (0 = none).
    const barred = rules.dealerPeeks ? (up === 1 ? 10 : up === 10 ? 1 : 0) : 0;
    const fall = new Float64Array(11 * MAX_REPEAT);
    const fallN = new Float64Array(MAX_REPEAT);

    function dealer() {
      for (let v = 1; v <= 10; v++) {
        let p = 1;
        for (let k = 0; k < MAX_REPEAT; k++) {
          fall[v * MAX_REPEAT + k] = p;
          p *= Math.max(0, c[v] - k);
        }
      }
      let q = 1;
      for (let k = 0; k < MAX_REPEAT; k++) {
        fallN[k] = q;
        q *= Math.max(1, n - k);
      }
      const out = [0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < table.length; i++) {
        const g = table[i];
        if (barred && g.outcome === BJ) continue;
        let p = g.ways / fallN[g.n];
        const cards = g.cards;
        for (let j = 0; j < cards.length; j++) p *= fall[cards[j]];
        out[g.outcome] += p;
      }
      if (barred) {
        const keep = 1 - c[barred] / n;
        for (let i = 0; i < 7; i++) out[i] /= keep;
      }
      return out;
    }

    // Chance that the player's next card is v. If the face-down card is known
    // not to be `barred`, the barred cards are slightly more likely to be drawn.
    function drawChance(v) {
      if (!barred) return c[v] / n;
      if (v === barred) return c[v] / (n - 1);
      return (c[v] * (n - 1 - c[barred])) / ((n - 1) * (n - c[barred]));
    }

    function standOdds(total) {
      const d = dealer();
      let win = d[BUST], draw = 0, lose = d[BJ];
      for (let i = 0; i < 5; i++) {
        if (i + 17 < total) win += d[i];
        else if (i + 17 === total) draw += d[i];
        else lose += d[i];
      }
      return { win, draw, lose, ev: win - lose };
    }

    function take(v, fn) {
      c[v]--; n--;
      const r = fn();
      c[v]++; n++;
      return r;
    }

    // Results for hands grown from one starting point, remembered by cards added.
    function hands() {
      const standMemo = new Map(), playMemo = new Map();

      function stand(hard, ace, key) {
        let r = standMemo.get(key);
        if (r === undefined) standMemo.set(key, (r = standOdds(best(hard, ace)).ev));
        return r;
      }
      function overDraws(hard, ace, key, next) {
        let ev = 0;
        for (let v = 1; v <= 10; v++) {
          if (c[v] <= 0) continue;
          const p = drawChance(v);
          ev += p * (hard + v > 21 ? -1 : take(v, () => next(hard + v, ace || v === 1, key + POW[v])));
        }
        return ev;
      }
      const hit = (hard, ace, key) => overDraws(hard, ace, key, play);
      const double = (hard, ace, key) => 2 * overDraws(hard, ace, key, stand);

      // Best of hit or stand from here on.
      function play(hard, ace, key) {
        const seen = playMemo.get(key);
        if (seen !== undefined) return seen;
        const total = best(hard, ace);
        let r;
        if (total === 21) r = stand(hard, ace, key);
        else if (total <= 11) r = hit(hard, ace, key); // cannot bust, so hitting never hurts
        else r = Math.max(stand(hard, ace, key), hit(hard, ace, key));
        playMemo.set(key, r);
        return r;
      }
      // Which choice `play` made for a hand it has already worked out.
      function stands(hard, ace, key) {
        const total = best(hard, ace);
        if (total === 21) return true;
        return total > 11 && standMemo.get(key) === playMemo.get(key);
      }
      return { stand, hit, double, play, stands };
    }

    function canDouble(hard, ace) {
      if (rules.doubleOn === 'any') return true;
      if (rules.doubleOn === 'none' || best(hard, ace) !== hard) return false;
      return hard <= 11 && hard >= (rules.doubleOn === '9-11' ? 9 : 10);
    }

    // One split hand that starts with card p, once `gone` more p cards have left.
    function splitHand(p, gone) {
      c[p] -= gone; n -= gone;
      const h = hands();
      const oneCard = p === 1 && rules.splitAcesOneCard;
      const doubles = []; // second cards worth doubling on
      let ev = 0, pairEv = 0;
      for (let v = 1; v <= 10; v++) {
        if (c[v] <= 0) continue;
        const chance = drawChance(v);
        const hard = p + v, ace = p === 1 || v === 1;
        const r = take(v, () => {
          if (oneCard) return h.stand(hard, ace, POW[v]);
          let x = h.play(hard, ace, POW[v]);
          if (rules.doubleAfterSplit && canDouble(hard, ace)) {
            const d = h.double(hard, ace, POW[v]);
            if (d > x) { x = d; doubles[v] = true; }
          }
          return x;
        });
        ev += chance * r;
        if (v === p) pairEv = r;
      }
      c[p] += gone; n += gone;
      return { ev, pairEv, doubles, h, oneCard };
    }

    // `spare` = further splits allowed; `matching` = unseen cards that would make
    // another splittable pair. Aces are never split again.
    function split(p, spare, matching) {
      if (p === 1) spare = 0;
      const memo = [];
      const at = (gone) => memo[gone] || (memo[gone] = splitHand(p, gone));
      return (function value(open, left, gone) {
        if (open === 0) return 0;
        const h = at(gone);
        const rest = value(open - 1, left, gone);
        if (left <= 0 || matching - gone <= 0) return h.ev + rest;
        const q = drawChanceAfter(p, gone) * ((matching - gone) / (c[p] - gone));
        const again = value(open + 1, left - 1, gone + 1) - h.pairEv;
        return h.ev + (1 - q) * rest + q * Math.max(rest, again);
      })(2, spare, 0);
    }
    function drawChanceAfter(p, gone) {
      c[p] -= gone; n -= gone;
      const r = drawChance(p);
      c[p] += gone; n += gone;
      return r;
    }

    return { c, size: () => n, barred, dealer, standOdds, hands, split, splitHand, canDouble };
  }

  /*
   * evaluate({ counts, hand, up, rules, fromSplit, pair, spare, matching })
   *   counts    unseen cards by value, after removing every visible card
   *   hand      your card values
   *   fromSplit this hand came from a split (so 21 is not a blackjack)
   *   pair      this hand may be split under the rules
   *   spare     further splits allowed after this one
   *   matching  unseen cards that would make another splittable pair
   */
  function evaluate(q) {
    const rules = Object.assign({}, DEFAULT_RULES, q.rules);
    const { hand, up } = q;
    const hard = hand.reduce((a, b) => a + b, 0);
    const ace = hand.includes(1);
    const total = best(hard, ace);
    const size = q.counts.reduce((a, b, i) => a + (i ? b : 0), 0);
    if (size < MIN_CARDS) return { error: 'too-few-cards' };
    if (hard > 21) return { bust: true, total };

    const natural = hand.length === 2 && total === 21 && !q.fromSplit;
    if (natural) {
      // Settled at once, so the dealer's check has not ruled anything out yet.
      const s = createSolver(q.counts, up, Object.assign({}, rules, { dealerPeeks: false }));
      const draw = s.dealer()[BJ];
      const win = 1 - draw;
      const stand = { win, draw, lose: 0 };
      const ev = win * rules.blackjackPays;
      return { natural, total, soft: true, stand, moves: { stand: ev }, best: 'stand' };
    }

    const s = createSolver(q.counts, up, rules);
    if (s.barred && s.c[s.barred] >= size) return { error: 'impossible' };
    const h = s.hands();
    const stand = s.standOdds(total);
    const moves = { stand: stand.ev };
    const locked = q.fromSplit && hand[0] === 1 && rules.splitAcesOneCard && hand.length >= 2;
    if (!locked) {
      if (total < 21 || total !== hard) moves.hit = h.hit(hard, ace, 0);
      if (hand.length === 2 && s.canDouble(hard, ace) && (!q.fromSplit || rules.doubleAfterSplit)) {
        moves.double = h.double(hard, ace, 0);
      }
      if (q.pair && hand.length === 2) moves.split = s.split(hand[0], q.spare || 0, q.matching || 0);
    }
    let top = 'stand';
    for (const m in moves) if (moves[m] > moves[top] + 1e-12) top = m;
    return { total, soft: total !== hard, stand, moves, best: top, locked };
  }

  const api = { evaluate, createSolver, DEFAULT_RULES, MIN_CARDS, POW, handTotal: best };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Blackjack = api;
})(typeof self !== 'undefined' ? self : this);
