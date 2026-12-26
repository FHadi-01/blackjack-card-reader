/*
 * Odds built on engine.js: your edge before a deal, the chance of winning with every move,
 * where the dealer will finish, and what normal play looks like over many hands.
 */
(function (root) {
  'use strict';
  const FULL = [0, 24, 24, 24, 24, 24, 24, 24, 24, 24, 96];
  const size = (counts) => counts.reduce((a, b) => a + b, 0);

  // Average result of a 1 chip bet on the next hand, played perfectly. Exact, apart from the
  // engine's close estimate for splits. Takes about 50 ms.
  function preDeal(B, rules, counts) {
    const c = counts.slice(), n = size(c);
    if (n < B.MIN_CARDS + 4) return null;
    let ev = 0;
    for (let up = 1; up <= 10; up++) {
      if (!c[up]) continue;
      const pUp = c[up] / n;
      c[up]--;
      for (let a = 1; a <= 10; a++) {
        if (!c[a]) continue;
        const pA = c[a] / (n - 1);
        c[a]--;
        for (let b = a; b <= 10; b++) {
          if (!c[b]) continue;
          const p = pUp * pA * (c[b] / (n - 2)) * (a === b ? 1 : 2);
          c[b]--;
          const hole = up === 1 ? c[10] / (n - 3) : up === 10 ? c[1] / (n - 3) : 0;
          const r = B.evaluate({ counts: c, hand: [a, b], up, rules, pair: a === b && rules.splitOn !== 'none', spare: Math.max(0, rules.maxHands - 2), matching: c[a] });
          if (r.error) return null;
          const top = r.moves[r.best];
          // If the dealer checks and has blackjack, you lose one bet before you can act.
          ev += p * (r.natural || !rules.dealerPeeks ? top : (1 - hole) * top - hole);
          c[b]++;
        }
        c[a]++;
      }
      c[up]++;
    }
    return ev;
  }

  // How far the mix of cards left is from a full deck's.
  const drift = (counts) => { const n = size(counts); return FULL.reduce((a, x, v) => (v ? a + (counts[v] / n - x / 312) ** 2 / (x / 312) : a), 0); };

  /*
   * Fast stand-in for preDeal: how much each missing card moves the edge, plus a gain that grows as
   * the mix gets stranger, because perfect play then has more to work with. Usually within 0.1%.
   */
  function edgeEstimator(B, rules) {
    const base = preDeal(B, rules, FULL), slope = [0];
    for (let v = 1; v <= 10; v++) {
      const c = FULL.slice(), k = v === 10 ? 16 : 6;
      c[v] -= k;
      slope[v] = ((preDeal(B, rules, c) - base) / k) * (312 - k);
    }
    // A smaller deck of the same mix is slightly better for the player.
    const small = preDeal(B, rules, FULL.map((x) => x / 2)) - base;
    // Losing cards evenly changes nothing else, so only differences between card values may count.
    const even = slope.reduce((a, x, v) => a + x * FULL[v], 0) / 312;
    for (let v = 1; v <= 10; v++) slope[v] -= even;
    // The size of that gain is measured on 24 part-used decks, always the same ones.
    const e = { base, small, slope, gain: 0 };
    let seed = 7, top = 0, under = 0;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 24; i++) {
      const c = FULL.slice();
      for (let k = 130 + i * 4, n = 312; k > 0; k--, n--) { let x = Math.floor(rnd() * n), v = 1; while (x >= c[v]) x -= c[v++]; c[v]--; }
      const q = drift(c);
      top += q * (preDeal(B, rules, c) - estimateEdge(e, c)); under += q * q;
    }
    return { ...e, gain: top / under };
  }
  function estimateEdge({ base, small, slope, gain }, counts) {
    const n = size(counts);
    let e = base + small * (312 / n - 1) + gain * drift(counts);
    for (let v = 1; v <= 10; v++) e += (slope[v] * (FULL[v] - counts[v])) / n;
    return e;
  }

  // Chance that the next card has value v, given what the dealer's check has ruled out.
  function nextCard(rules, counts, up) {
    const n = size(counts), barred = rules.dealerPeeks ? (up === 1 ? 10 : up === 10 ? 1 : 0) : 0;
    return counts.map((c, v) => {
      if (!v) return 0;
      if (!barred) return c / n;
      return v === barred ? c / (n - 1) : (c * (n - 1 - counts[barred])) / ((n - 1) * (n - counts[barred]));
    });
  }

  /*
   * Everything worth knowing about one decision.
   *   chances[move] = { win, draw, lose } for stand, hit and double, playing on perfectly
   *   dealer        = chance of finishing on 17, 18, 19, 20, 21, or going bust
   *   bust          = chance that the next card busts you
   */
  function details(B, rules, { counts, hand, up, fromSplit = false }) {
    const plain = { ...rules, doubleOn: 'none' }, seen = new Map();
    const c = counts.slice();
    const sum = (cards) => cards.reduce((a, b) => a + b, 0);
    const mix = (parts) => parts.reduce((o, [p, s]) => ({ win: o.win + p * s.win, draw: o.draw + p * s.draw, lose: o.lose + p * s.lose }), { win: 0, draw: 0, lose: 0 });
    // `drawn` values in order; the same cards in another order give the same answer.
    function after(cards, once) {
      const parts = [], p = nextCard(rules, c, up);
      for (let v = 1; v <= 10; v++) {
        if (c[v] <= 0) continue;
        const next = [...cards, v];
        if (sum(next) > 21) { parts.push([p[v], { win: 0, draw: 0, lose: 1 }]); continue; }
        c[v]--;
        parts.push([p[v], follow(next, once)]);
        c[v]++;
      }
      return mix(parts);
    }
    function follow(cards, once) {
      const key = cards.slice().sort((a, b) => a - b).join() + once;
      if (seen.has(key)) return seen.get(key);
      const r = B.evaluate({ counts: c, hand: cards, up, rules: plain });
      const s = r.error ? { win: 0, draw: 0, lose: 1 } : once || r.best === 'stand' ? r.stand : after(cards, false);
      seen.set(key, s);
      return s;
    }
    const now = B.evaluate({ counts: c, hand, up, rules, fromSplit });
    if (now.error || now.bust) return null;
    const chances = { stand: now.stand };
    if ('hit' in now.moves) chances.hit = after(hand, false);
    if ('double' in now.moves) chances.double = after(hand, true);
    const d = B.createSolver(c, up, rules).dealer(), p = nextCard(rules, c, up);
    let bust = 0;
    for (let v = 1; v <= 10; v++) if (sum(hand) + v > 21) bust += p[v];
    return { chances, dealer: { 17: d[0], 18: d[1], 19: d[2], 20: d[3], 21: d[4], bust: d[5], blackjack: d[6] }, bust };
  }

  // Hi-Lo count: low cards gone are good for you, tens and aces gone are bad.
  function count(counts) {
    let running = 0;
    for (let v = 1; v <= 10; v++) running += (FULL[v] - counts[v]) * (v >= 2 && v <= 6 ? 1 : v === 1 || v === 10 ? -1 : 0);
    const n = size(counts);
    return { running, real: n ? running / (n / 52) : 0, left: n };
  }

  // What normal, perfect play looks like: many hands dealt from a full deck each time.
  function reference(B, T, G, rules, rounds, random) {
    const memo = new Map();
    const game = G.createGame({ T, rules, mode: 'fresh', random });
    const out = { rounds, net: 0, square: 0, hands: 0, results: { won: 0, lost: 0, draw: 0, blackjack: 0 }, dealer: {}, played: 0, up: {} };
    for (let i = 0; i < rounds; i++) {
      game.deal();
      while (game.turn()) {
        const s = game.state(), h = s.hands[s.active], cards = h.cards.map((c) => c.rank);
        const key = `${cards.map(T.value).sort((a, b) => a - b).join()}|${s.up.value}|${s.split}|${s.legal.split}|${s.legal.double}`;
        if (!memo.has(key)) memo.set(key, T.advise(B, rules, { hand: cards, up: s.up.rank, split: s.split }).best);
        const best = memo.get(key);
        game.act(s.legal[best] ? best : 'hit');
      }
      const r = game.record(), net = r.hands.reduce((a, h) => a + h.net, 0);
      out.net += net; out.square += net * net;
      for (const h of r.hands) { out.hands++; out.results[h.result]++; }
      const up = T.value(r.up), u = out.up[up] || (out.up[up] = { n: 0, net: 0, played: 0, bust: 0 });
      u.n++; u.net += net;
      if (r.dealer.total >= 17) {
        const end = r.dealer.total > 21 ? 'bust' : r.dealer.cards.length === 2 && r.dealer.total === 21 ? 'blackjack' : r.dealer.total;
        out.dealer[end] = (out.dealer[end] || 0) + 1; out.played++;
        u.played++; if (end === 'bust') u.bust++;
      }
    }
    const mean = out.net / rounds;
    return { ...out, mean, spread: Math.sqrt(out.square / rounds - mean * mean) };
  }

  const api = { FULL, preDeal, edgeEstimator, estimateEdge, details, nextCard, count, reference };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Odds = api;
})(typeof self !== 'undefined' ? self : this);
