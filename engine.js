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

  // What the game itself showed: after a split of aces it lights Hit and Double, and rightly leaves Split dark.
  const GAME_RULES = { splitAcesOneCard: false };
  // The rules to use. A saved rule nobody confirmed was only the old default, so what the game showed goes first.
  const rulesOf = (saved) => {
    const { rules = {}, confirmed = {} } = saved || {}, shown = Object.fromEntries(Object.entries(GAME_RULES).filter(([id]) => !confirmed[id]));
    return { ...DEFAULT_RULES, ...rules, ...shown };
  };

  const best = (hard, ace) => (ace && hard + 10 <= 21 ? hard + 10 : hard);

  // Every way the dealer's hand can finish, grouped by which cards were drawn.
  // The chance of a group depends only on its cards, so orderings are counted once.
  function dealerGroups(up, hitSoft17) {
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
        else groups.set(key, { outcome, ways: 1, n, drawn: drawn.slice() });
        return;
      }
      for (let v = 1; v <= 10; v++) {
        drawn[v]++;
        walk(hard + v, ace || v === 1, n + 1);
        drawn[v]--;
      }
    })(up, up === 1, 0);
    return [...groups.values()];
  }

  /*
   * The dealer sum is worked out one card value at a time, tens first and aces
   * last. The part done so far depends only on how many cards of those values are
   * left, so decks that differ only in low cards share it. The parts are kept in a
   * tree: one level per card value, one branch per number of cards left.
   *
   * A finished deck (a leaf) also remembers the value of standing on each total and
   * of playing on from each hand, so later cards in the same hand cost nothing.
   *
   *   node in LINKS: [where its part starts in NUMS, branch for 0 left, 1 left, ...]
   *   leaf in NUMS:  7 dealer outcomes, 6 stand results (16 or less, 17..21), 40 play results
   */
  const plans = {};
  function dealerPlan(up, hitSoft17) {
    const id = up + (hitSoft17 ? 'h' : 's');
    if (plans[id]) return plans[id];
    // Bust is left out: it is whatever the other outcomes leave over.
    const order = (v) => (a, b) => {
      for (let w = v; w >= 1; w--) if (a.drawn[w] !== b.drawn[w]) return a.drawn[w] - b.drawn[w];
      return a.outcome - b.outcome || a.n - b.n;
    };
    let cur = dealerGroups(up, hitSoft17).filter((g) => g.outcome !== BUST).sort(order(10));
    const start = Float64Array.from(cur, (g) => g.ways);
    const steps = [];
    for (let v = 10; v >= 2; v--) {
      // Entries the dealer reaches without a v card keep their place, so the
      // first `same` numbers are copied in one go.
      const name = (g) => g.drawn.slice(1, v).join() + '|' + g.outcome + '|' + g.n;
      const at = new Map(), next = [], blocks = [];
      const place = (g) => { if (!at.has(name(g))) { at.set(name(g), next.length); next.push(g); } };
      let same = 0;
      if (v > 2) { while (same < cur.length && !cur[same].drawn[v]) place(cur[same++]); cur.forEach(place); }
      else [...cur].sort(order(1)).forEach(place);
      cur.forEach((g, i) => {
        if (i < same) return;
        const b = blocks[g.drawn[v]] || (blocks[g.drawn[v]] = { from: [], to: [] });
        b.from.push(i); b.to.push(at.get(name(g)));
      });
      steps[v] = {
        size: next.length, same,
        blocks: blocks.map((b, k) => ({ k, from: Uint16Array.from(b.from), to: Uint16Array.from(b.to) })).filter(Boolean),
      };
      cur = next;
    }
    // Aces: consecutive entries that differ only in the number of cards drawn form one run.
    const runs = [];
    cur.forEach((g, i) => {
      const b = cur[i - 1];
      if (b && b.drawn[1] === g.drawn[1] && b.outcome === g.outcome && b.n + 1 === g.n) runs[runs.length - 1]++;
      else runs.push(g.outcome, g.drawn[1], g.n, 1);
    });
    return (plans[id] = { start, steps, runs: Uint8Array.from(runs) });
  }

  const falls = []; // falls[c][k]: ways to draw k of c cards in order
  function fallOf(c) {
    if (falls[c]) return falls[c];
    const f = new Float64Array(MAX_REPEAT);
    for (let k = 0, p = 1; k < MAX_REPEAT; k++) { f[k] = p; p *= Math.max(0, c - k); }
    return (falls[c] = f);
  }
  const shares = []; // shares[n][k]: 1 / ways to draw any k of n cards in order
  function shareOf(n) {
    if (shares[n]) return shares[n];
    const f = new Float64Array(MAX_REPEAT);
    for (let k = 0, p = 1; k < MAX_REPEAT; k++) { f[k] = 1 / p; p *= Math.max(1, n - k); }
    return (shares[n] = f);
  }

  const STAND = 7, PLAY = 13, LEAF = 53;
  const NUMS = new Float64Array(1 << 20), LINKS = new Int32Array(1 << 18); // 8 MB + 1 MB
  const SPARE_NUMS = 16000; // more than one new branch from root to leaf can use
  let numsUsed = 1, linksUsed = 1, roots = {}, age = 0;
  let tens = 0, others = 0; // branches per node: for tens, and for every other value
  function clearTrees() {
    LINKS.fill(0, 0, linksUsed);
    numsUsed = linksUsed = 1; roots = {}; age++;
  }

  // Works on one shoe, one dealer card and one set of rules.
  function createSolver(counts, up, rules) {
    const c = Array.from({ length: 11 }, (_, v) => (v ? counts[v] : 0));
    let n = c.reduce((a, b) => a + b, 0);
    const plan = dealerPlan(up, rules.hitSoft17);
    // Face-down card already ruled out by the dealer's check (0 = none).
    const barred = rules.dealerPeeks ? (up === 1 ? 10 : up === 10 ? 1 : 0) : 0;
    const rootId = up + (rules.hitSoft17 ? 'h' : 's') + barred;
    const most = Math.max(...c.slice(1, 10));
    if (c[10] >= tens || most >= others) {
      clearTrees();
      tens = Math.max(tens, c[10] + 1); others = Math.max(others, most + 1);
    }

    // path[v] is the node whose branches are numbers of v cards. Levels above
    // `stale` still match the deck; clearing the trees makes every level stale.
    const path = new Int32Array(11);
    let stale = 10, leaf = 0, myAge = -1;

    function newNode(part, branches) {
      const at = linksUsed;
      linksUsed += branches + 1;
      LINKS[at] = part;
      return at;
    }
    function grow(v) { // take the next card value into account
      const { size, same, blocks } = plan.steps[v], from = LINKS[path[v]], f = fallOf(c[v]), to = numsUsed;
      numsUsed += size;
      NUMS.copyWithin(to, from, from + same);
      NUMS.fill(0, to + same, to + size);
      for (let b = 0; b < blocks.length; b++) {
        const { k, from: a, to: z } = blocks[b], x = f[k];
        if (x === 0) continue;
        for (let i = 0; i < a.length; i++) NUMS[to + z[i]] += NUMS[from + a[i]] * x;
      }
      return (LINKS[path[v] + 1 + c[v]] = newNode(to, others));
    }
    function finish() { // last value: outcomes, then what standing is worth
      const { runs } = plan, f = fallOf(c[1]), share = shareOf(n), at = numsUsed;
      numsUsed += LEAF;
      NUMS.fill(0, at, at + STAND);
      NUMS.fill(NaN, at + PLAY, at + LEAF);
      for (let r = 0, i = LINKS[path[1]]; r < runs.length; r += 4) {
        const end = i + runs[r + 3];
        let sum = 0;
        for (let k = runs[r + 2]; i < end; i++, k++) sum += NUMS[i] * share[k];
        NUMS[at + runs[r]] += sum * f[runs[r + 1]];
      }
      let bust = 1;
      for (let i = 0; i < 7; i++) bust -= NUMS[at + i];
      NUMS[at + BUST] = bust;
      if (barred) {
        const keep = 1 - c[barred] / n;
        NUMS[at + BJ] = 0;
        for (let i = 0; i < 7; i++) NUMS[at + i] /= keep;
      }
      for (let t = 16; t <= 21; t++) {
        let win = NUMS[at + BUST], lose = NUMS[at + BJ];
        for (let i = 0; i < 5; i++) { if (i + 17 < t) win += NUMS[at + i]; else if (i + 17 > t) lose += NUMS[at + i]; }
        NUMS[at + STAND + t - 16] = win - lose;
      }
      return (LINKS[path[1] + 1 + c[1]] = at);
    }
    function find() { // the leaf for the deck as it is now
      if (numsUsed > NUMS.length - SPARE_NUMS || linksUsed > LINKS.length - tens - 10 * others - 20) clearTrees();
      if (myAge !== age) {
        if (!roots[rootId]) {
          NUMS.set(plan.start, numsUsed);
          roots[rootId] = newNode(numsUsed, tens);
          numsUsed += plan.start.length;
        }
        path[10] = roots[rootId]; stale = 10; myAge = age;
      }
      if (stale === 0) return leaf;
      for (let v = stale; v >= 2; v--) path[v - 1] = LINKS[path[v] + 1 + c[v]] || grow(v);
      stale = 0;
      return (leaf = LINKS[path[1] + 1 + c[1]] || finish());
    }
    function move(v, by) { c[v] += by; n += by; if (v > stale) stale = v; }

    function dealer() {
      const at = find();
      return Array.from({ length: 7 }, (_, i) => NUMS[at + i]);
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

    const standAt = (at, total) => NUMS[at + STAND + (total > 16 ? total - 16 : 0)];
    const stand = (hard, ace) => standAt(find(), best(hard, ace));
    function hit(hard, ace) {
      let ev = 0;
      for (let v = 1; v <= 10; v++) {
        if (c[v] <= 0) continue;
        const p = drawChance(v);
        if (hard + v > 21) { ev -= p; continue; }
        move(v, -1);
        ev += p * play(hard + v, ace || v === 1);
        move(v, 1);
      }
      return ev;
    }
    function double(hard, ace) {
      let ev = 0;
      for (let v = 1; v <= 10; v++) {
        if (c[v] <= 0) continue;
        const p = drawChance(v);
        if (hard + v > 21) { ev -= p; continue; }
        move(v, -1);
        ev += p * stand(hard + v, ace || v === 1);
        move(v, 1);
      }
      return 2 * ev;
    }
    // No hit can beat winning every time it does not bust.
    function mostFromHit(hard) {
      let bust = 0;
      for (let v = 22 - hard; v <= 10; v++) if (c[v] > 0) bust += drawChance(v);
      return 1 - 2 * bust;
    }
    // Best of hit or stand from here on.
    function play(hard, ace) {
      const total = best(hard, ace);
      const at = find(), was = age, slot = at + PLAY + hard - 2 + (ace ? 20 : 0);
      const seen = NUMS[slot];
      if (seen === seen) return seen;
      let r;
      if (total === 21) r = standAt(at, 21);
      else if (total <= 11) r = hit(hard, ace); // cannot bust, so hitting never hurts
      else {
        r = standAt(at, total);
        if (hard < 12 || r < mostFromHit(hard)) r = Math.max(r, hit(hard, ace));
      }
      if (was === age) NUMS[slot] = r;
      return r;
    }

    // Results for hands grown from the deck as it is now. `key` lists the cards
    // added since then, one base-22 digit per card value.
    function hands() {
      const asked = new Map();
      // Whether `play` chooses to stand on a hand.
      function stands(hard, ace, key) {
        let r = asked.get(key);
        if (r !== undefined) return r;
        const total = best(hard, ace), added = [];
        for (let v = 1, k = key; k > 0; v++) { added[v] = k % 22; k = Math.floor(k / 22); }
        added.forEach((k, v) => k && move(v, -k));
        r = total === 21 || (total > 11 && play(hard, ace) === stand(hard, ace));
        added.forEach((k, v) => k && move(v, k));
        asked.set(key, r);
        return r;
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
      if (gone) move(p, -gone);
      const h = hands();
      const oneCard = p === 1 && rules.splitAcesOneCard;
      const doubles = []; // second cards worth doubling on
      let ev = 0, pairEv = 0;
      for (let v = 1; v <= 10; v++) {
        if (c[v] <= 0) continue;
        const chance = drawChance(v);
        const hard = p + v, ace = p === 1 || v === 1;
        move(v, -1);
        let r = oneCard ? stand(hard, ace) : play(hard, ace);
        if (!oneCard && rules.doubleAfterSplit && canDouble(hard, ace)) {
          const d = double(hard, ace);
          if (d > r) { r = d; doubles[v] = true; }
        }
        move(v, 1);
        ev += chance * r;
        if (v === p) pairEv = r;
      }
      if (gone) move(p, gone);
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

  const api = { evaluate, createSolver, DEFAULT_RULES, rulesOf, MIN_CARDS, POW, handTotal: best };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Blackjack = api;
})(typeof self !== 'undefined' ? self : this);
