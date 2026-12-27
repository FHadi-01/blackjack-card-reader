/*
 * Turns saved hands into numbers. No drawing here. Every figure that could be luck comes with
 * the range luck alone would explain.
 *
 * `ref` is Odds.reference(): how normal, perfect play turns out under the same rules.
 */
(function (root) {
  'use strict';
  const sumBy = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const net = (r) => sumBy(r.hands, (h) => h.net || 0);
  const settled = (r) => r.hands.every((h) => h.net !== null && h.net !== undefined);
  const rankOf = (c) => c.replace(/[hdcs]$/, '');
  // The same round with the best move every time. Rounds that do not hold it: add what the other moves cost on average.
  const ideal = (r) => (r.best && typeof r.best.net === 'number' ? r.best.net : net(r) + sumBy(r.moves || [], (m) => (m.unsure ? 0 : m.cost)));
  const suitOf = (c) => (/[hdcs]$/.test(c) ? c.slice(-1) : null);
  const value = (r) => (r === 'A' ? 1 : Math.min(10, Number(r) || 10));

  // Upper tail of the chi-square distribution: how often chance alone looks this uneven.
  function chiTail(x, df) {
    if (x <= 0) return 1;
    const a = df / 2, z = x / 2;
    let y = a, t = 1;
    while (y < 7) { t *= y; y++; }
    const g = (y - 0.5) * Math.log(y) - y + 0.918938533204673 + 1 / (12 * y) - 1 / (360 * y ** 3) - Math.log(t); // log gamma
    const front = Math.exp(-z + a * Math.log(z) - g);
    if (z < a + 1) {
      let s = 1 / a, u = s;
      for (let n = 1; n < 1000 && u > s * 1e-14; n++) { u *= z / (a + n); s += u; }
      return Math.max(0, 1 - s * front);
    }
    let b = z + 1 - a, c = 1e300, d = 1 / b, h = d;
    for (let i = 1; i < 1000; i++) {
      const an = -i * (i - a); b += 2;
      d = 1 / (an * d + b || 1e-300); c = b + an / c || 1e-300;
      const k = d * c; h *= k;
      if (Math.abs(k - 1) < 1e-13) break;
    }
    return front * h;
  }
  function fairness(seen, share) { // counts against expected shares
    const n = seen.reduce((a, b) => a + b, 0);
    const x = seen.reduce((s, o, i) => s + (o - n * share[i]) ** 2 / (n * share[i] || 1), 0);
    return { n, chi: x, p: n ? chiTail(x, seen.length - 1) : null };
  }

  // Range that holds a true percentage 95% of the time (Wilson).
  function range(k, n) {
    if (!n) return [0, 1];
    const z = 1.96, p = k / n, d = 1 + z * z / n, m = p + z * z / (2 * n), w = z * Math.sqrt((p * (1 - p)) / n + z * z / (4 * n * n));
    return [(m - w) / d, (m + w) / d];
  }

  const HANDS = [
    ['Hard 5 to 8', (t, s, p) => !s && !p && t <= 8], ['Hard 9 to 11', (t, s, p) => !s && !p && t >= 9 && t <= 11],
    ['Hard 12 to 16', (t, s, p) => !s && !p && t >= 12 && t <= 16], ['Hard 17 to 20', (t, s, p) => !s && !p && t >= 17],
    ['Ace and 2 to 6', (t, s, p) => s && !p && t <= 17], ['Ace and 7 to 9', (t, s, p) => s && !p && t > 17 && t < 21],
    ['Pair', (t, s, p) => p], ['Blackjack', (t, s) => s && t === 21],
  ];
  function startOf(r) {
    const first = r.split ? [r.hands[0].cards[0], r.hands[r.hands.length - 1].cards[0]] : r.hands[0].cards.slice(0, 2);
    if (first.length < 2 || first.some((c) => rankOf(c) === '?')) return null;
    const v = first.map((c) => value(rankOf(c))), hard = v[0] + v[1], soft = v.includes(1), t = soft ? hard + 10 : hard;
    const found = HANDS.find(([, is]) => is(t, soft, v[0] === v[1]));
    return found ? found[0] : null;
  }

  function analyse(records, ref) {
    const all = records.filter((r) => r && Array.isArray(r.hands) && r.hands.length);
    const done = all.filter(settled), moves = all.flatMap((r) => (r.moves || []).filter((m) => !m.unsure));
    // Practice bets are counted in bets. A live record's bet is in chips, so there every round counts as one.
    const bet = (r) => (r.source === 'live' ? 1 : r.bet || 1);
    const edgeOf = (r) => (typeof r.edge === 'number' ? r.edge : ref ? ref.mean : 0);
    const spread = ref ? ref.spread : 1.15;

    // Results in bets, with bigger bets counted as several.
    let total = 0, expected = 0, variance = 0, peak = 0, drop = 0, wagered = 0, run = 0, bestRun = 0, worstRun = 0, best = 0;
    const path = [{ i: 0, net: 0, best: 0, expected: 0, luck: 0 }];
    for (const r of done) {
      const n = net(r) * bet(r);
      total += n; wagered += bet(r); best += ideal(r) * bet(r);
      expected += edgeOf(r) * bet(r) - sumBy(r.moves || [], (m) => (m.unsure ? 0 : m.cost)) * bet(r);
      variance += (spread * bet(r)) ** 2;
      peak = Math.max(peak, total); drop = Math.max(drop, peak - total);
      if (n !== 0) { run = Math.sign(n) === Math.sign(run) ? run + Math.sign(n) : Math.sign(n); bestRun = Math.max(bestRun, run); worstRun = Math.min(worstRun, run); }
      path.push({ i: path.length, net: total, best, expected, luck: 1.96 * Math.sqrt(variance) });
    }
    const luck = variance ? (total - expected) / Math.sqrt(variance) : 0;

    const hands = done.flatMap((r) => r.hands), results = ['blackjack', 'won', 'draw', 'lost'].map((k) => {
      const n = hands.filter((h) => h.result === k).length;
      return { id: k, n, share: hands.length ? n / hands.length : 0, range: range(n, hands.length), expected: ref ? ref.results[k] / ref.hands : null };
    });

    // Where the dealer finished, when the dealer had to play.
    const ends = ['17', '18', '19', '20', '21', 'blackjack', 'bust'];
    const endOf = (r) => { const t = r.dealer.total; if (!t || t < 17) return null; return t > 21 ? 'bust' : t === 21 && r.dealer.cards.length === 2 ? 'blackjack' : String(t); };
    const finished = all.map(endOf).filter(Boolean);
    const dealer = ends.map((k) => {
      const n = finished.filter((e) => e === k).length;
      return { id: k, n, share: finished.length ? n / finished.length : 0, range: range(n, finished.length), expected: ref ? (ref.dealer[k] || 0) / ref.played : null };
    });

    const byUp = [2, 3, 4, 5, 6, 7, 8, 9, 10, 1].map((up) => {
      const mine = done.filter((r) => r.up && value(r.up) === up), over = mine.map(endOf).filter(Boolean), u = ref && ref.up[up];
      const bust = over.filter((e) => e === 'bust').length;
      return {
        up: up === 1 ? 'A' : String(up), n: mine.length, average: mine.length ? sumBy(mine, net) / mine.length : null, expected: u ? u.net / u.n : null,
        finished: over.length, bust: over.length ? bust / over.length : null, bustRange: range(bust, over.length), bustExpected: u ? u.bust / u.played : null,
      };
    });

    const starts = HANDS.map(([name]) => {
      const mine = done.filter((r) => startOf(r) === name), known = mine.filter((r) => r.moves && r.moves.length);
      return {
        name, n: mine.length, average: mine.length ? sumBy(mine, net) / mine.length : null, won: mine.length ? mine.filter((r) => net(r) > 0).length / mine.length : null,
        expected: known.length ? sumBy(known, (r) => r.moves[0].expected + r.moves[0].cost) / known.length : null,
      };
    });

    const byMove = ['stand', 'hit', 'double', 'split'].map((id) => {
      const mine = moves.filter((m) => m.move === id), should = moves.filter((m) => m.best === id);
      return { id, n: mine.length, right: mine.filter((m) => m.cost < 1e-9).length, should: should.length, missed: should.filter((m) => m.cost >= 1e-9).length, cost: sumBy(mine, (m) => m.cost), expected: mine.length ? sumBy(mine, (m) => m.expected) / mine.length : null };
    });
    const slips = new Map();
    for (const [m, r] of all.flatMap((x) => (x.moves || []).map((y) => [y, x]))) {
      if (m.unsure || m.cost < 1e-9) continue;
      const key = `${m.hand.map((c) => (value(c) === 10 ? '10' : c)).sort().join(' ')}|${value(m.up)}|${m.move}|${m.best}`;
      const s = slips.get(key) || { hand: m.hand, up: m.up, move: m.move, best: m.best, n: 0, cost: 0, chips: null };
      s.n++; s.cost += m.cost; slips.set(key, s);
      if (r.source === 'live' && r.bet > 0) s.chips += m.cost * r.bet; // on average, in real chips
    }

    const cards = all.flatMap((r) => [...r.hands.flatMap((h) => h.cards), ...r.dealer.cards]).filter((c) => rankOf(c) !== '?');
    const names = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const ranks = names.map((k) => cards.filter((c) => rankOf(c) === k).length), suits = ['h', 'd', 'c', 's'].map((k) => cards.filter((c) => suitOf(c) === k).length);

    // Did a better count before the hand really bring better results?
    const buckets = [['−2 or lower', -99, -1.5], ['−1', -1.5, -0.5], ['0', -0.5, 0.5], ['+1', 0.5, 1.5], ['+2', 1.5, 2.5], ['+3 or higher', 2.5, 99]];
    const counted = done.filter((r) => typeof r.count === 'number');
    const byCount = buckets.map(([name, lo, hi]) => {
      const mine = counted.filter((r) => r.count >= lo && r.count < hi);
      return { name, n: mine.length, average: mine.length ? sumBy(mine, net) / mine.length : null, margin: mine.length ? (1.96 * spread) / Math.sqrt(mine.length) : null, expected: mine.length ? sumBy(mine, edgeOf) / mine.length : null };
    });

    const doubled = hands.filter((h) => h.doubled), split = done.filter((r) => r.split);
    return {
      rounds: all.length, settled: done.length, hands: hands.length, total, best, wagered, expected, luck,
      margin: 1.96 * Math.sqrt(variance), average: wagered ? total / wagered : null, averageMargin: wagered ? (1.96 * Math.sqrt(variance)) / wagered : null,
      averageExpected: wagered ? expected / wagered : null, edge: done.length ? sumBy(done, (r) => edgeOf(r) * bet(r)) / wagered : ref ? ref.mean : null,
      path, results, dealer, dealerPlayed: finished.length, byUp, starts, byMove, byCount, counted: counted.length,
      moves: moves.length, right: moves.filter((m) => m.cost < 1e-9).length, cost: sumBy(moves, (m) => m.cost),
      slips: [...slips.values()].sort((a, b) => b.cost - a.cost),
      ranks: names.map((k, i) => ({ id: k, n: ranks[i], share: cards.length ? ranks[i] / cards.length : 0, range: range(ranks[i], cards.length) })), rankTest: fairness(ranks, ranks.map(() => 1 / 13)),
      suitTest: fairness(suits, [0.25, 0.25, 0.25, 0.25]), suits: ['h', 'd', 'c', 's'].map((k, i) => ({ id: k, n: suits[i] })), cards: cards.length,
      bestRun, worstRun: Math.abs(worstRun), drop,
      doubled: { n: doubled.length, won: doubled.filter((h) => h.net > 0).length, net: sumBy(doubled, (h) => h.net) }, split: { n: split.length, net: sumBy(split, net) },
      clean: all.filter((r) => r.complete).length, problems: all.filter((r) => r.problems && r.problems.length).length,
    };
  }

  /*
   * Where the chips went. `path` comes from Tracker.money(). Every group has n rounds, their profit and
   * what the best move every time would have made of them. Sessions and days are in order of time.
   */
  function chipsBy(path) {
    const group = (key) => {
      const all = new Map();
      for (const p of path) {
        const k = key(p.rec);
        if (k === null || k === undefined) continue;
        const g = all.get(k) || { key: k, start: p.start, n: 0, profit: 0, ideal: 0 };
        g.n++; g.profit += p.profit; g.ideal += p.ideal; all.set(k, g);
      }
      return all;
    };
    const none = (key) => ({ key, start: null, n: 0, profit: null, ideal: null });
    const hands = group(startOf), ups = group((r) => (r.up ? value(r.up) : null));
    return {
      sessions: [...group((r) => r.session).values()], days: [...group((r) => new Date(r.start).toDateString()).values()],
      starts: HANDS.map(([name]) => hands.get(name) || none(name)), ups: [2, 3, 4, 5, 6, 7, 8, 9, 10, 1].map((v) => ({ ...(ups.get(v) || none(v)), key: v === 1 ? 'A' : String(v) })),
    };
  }

  // Fewer points for drawing, always keeping the last one.
  function thin(path, most) {
    if (path.length <= most) return path;
    const step = (path.length - 1) / (most - 1);
    return Array.from({ length: most }, (_, i) => path[Math.round(i * step)]);
  }

  // How many hands until skill would show through luck, for a given average result.
  const handsToTell = (edge, spread = 1.15) => (edge ? Math.ceil((1.96 * spread / edge) ** 2) : Infinity);

  const api = { analyse, chipsBy, chiTail, range, thin, handsToTell, net };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Analysis = api;
})(typeof self !== 'undefined' ? self : this);
