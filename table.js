/*
 * A practice blackjack table: six decks, your rules, real random cards. No drawing here.
 * It reports its state in the same shape as tracker.js, so the autopilot and the statistics
 * treat practice hands and real ones alike.
 */
(function (root) {
  'use strict';
  const SUITS = ['h', 'd', 'c', 's'];

  // Even random numbers from the browser's secure generator.
  function secureRandom() {
    const box = new Uint32Array(1024);
    let at = box.length;
    return () => {
      if (at >= box.length) { globalThis.crypto.getRandomValues(box); at = 0; }
      return box[at++] / 4294967296;
    };
  }

  /*
   * createGame({ T, rules, mode, random, cut })
   *   mode  'fresh' shuffles before every hand, 'carry' plays on until the cut card
   *   cut   share of the deck left when it is shuffled
   */
  function createGame({ T, rules, mode = 'fresh', random = secureRandom(), cut = 0.25 }) {
    let deck = [], seen = [], shuffled = true, round = null, log = [];

    function shuffle() {
      deck = [];
      for (let d = 0; d < 6; d++) for (const r of T.RANKS) for (const s of SUITS) deck.push(r + s);
      seen = []; shuffled = true;
    }
    // Taking a random card each time is the same as dealing from a shuffled deck.
    function draw() {
      const i = Math.floor(random() * deck.length), c = deck[i];
      deck[i] = deck[deck.length - 1]; deck.pop();
      return c;
    }
    const rank = (c) => c.slice(0, -1);
    const total = (cards) => T.total(cards.map(rank));
    const natural = (cards) => cards.length === 2 && total(cards) === 21;
    const say = (type, more) => log.push({ type, ...more });

    function deal(bet = 1) {
      if (round && !round.over) throw new Error('A hand is still being played');
      if (round) seen.push(...round.hands.flatMap((h) => h.cards), ...round.dealer);
      if (mode === 'fresh' || deck.length < 312 * cut || !deck.length) shuffle();
      const before = seen.slice(), fresh = shuffled;
      shuffled = false; log = [];
      const a = draw(), up = draw(), b = draw(), hole = draw();
      round = { bet, hands: [{ cards: [a, b], doubled: false, done: false }], dealer: [up, hole], active: 0, split: false, shown: false, over: false, before, fresh };
      if (fresh) say('shuffle');
      say('card', { to: 0, card: a }); say('card', { to: 'dealer', card: up });
      say('card', { to: 0, card: b }); say('card', { to: 'dealer', card: hole, down: true });
      const upValue = T.value(rank(up)), dealerHas = natural(round.dealer);
      if (natural(round.hands[0].cards) || (rules.dealerPeeks && dealerHas && (upValue === 1 || upValue === 10))) finish();
      return state();
    }

    function legal() {
      const none = { stand: false, hit: false, double: false, split: false };
      if (!round || round.over) return none;
      const h = round.hands[round.active], r = h.cards.map(rank), t = total(h.cards), hard = r.reduce((a, x) => a + T.value(x), 0);
      const two = r.length === 2, aces = round.split && r[0] === 'A';
      const range = { any: [2, 21], '9-11': [9, 11], '10-11': [10, 11], none: [99, 0] }[rules.doubleOn];
      const inRange = rules.doubleOn === 'any' || (t === hard && hard >= range[0] && hard <= range[1]);
      const same = rules.splitOn === 'rank' ? r[0] === r[1] : T.value(r[0]) === T.value(r[1]);
      return {
        stand: true, hit: true, double: two && inRange && rules.doubleOn !== 'none' && (!round.split || rules.doubleAfterSplit),
        split: two && same && rules.splitOn !== 'none' && round.hands.length < rules.maxHands && !aces,
      };
    }

    function next() { // move to the next hand that still needs a decision
      while (round.active < round.hands.length) {
        const h = round.hands[round.active];
        if (h.cards.length === 1) { const c = draw(); h.cards.push(c); say('card', { to: round.active, card: c }); }
        const oneCard = round.split && rank(h.cards[0]) === 'A' && rules.splitAcesOneCard;
        if (!h.done && !oneCard && total(h.cards) < 21) return;
        h.done = true; round.active++;
      }
      finish();
    }

    function act(move) {
      if (!legal()[move]) throw new Error(`${move} is not allowed now`);
      const h = round.hands[round.active];
      say('move', { move, hand: round.active });
      if (move === 'split') {
        const other = { cards: [h.cards.pop()], doubled: false, done: false };
        round.hands.splice(round.active + 1, 0, other);
        round.split = true;
        say('split', { hand: round.active });
      } else if (move === 'stand') h.done = true;
      else {
        const c = draw();
        h.cards.push(c);
        if (move === 'double') { h.doubled = true; h.done = true; }
        say('card', { to: round.active, card: c });
      }
      next();
      return state();
    }

    function finish() {
      const d = round.dealer;
      round.shown = true; round.active = -1;
      say('reveal', { card: d[1] });
      const live = round.hands.some((h) => total(h.cards) <= 21 && (round.split || !natural(h.cards)));
      if (live) {
        for (;;) {
          const t = total(d), hard = d.map(rank).reduce((a, r) => a + T.value(r), 0);
          if (t > 17 || (t === 17 && !(rules.hitSoft17 && hard !== t))) break;
          const c = draw();
          d.push(c); say('card', { to: 'dealer', card: c });
        }
      }
      const dt = total(d), dealerHas = natural(d);
      round.hands.forEach((h, i) => {
        const t = total(h.cards), own = !round.split && natural(h.cards);
        h.result = t > 21 ? 'lost' : own ? (dealerHas ? 'draw' : 'blackjack') : dealerHas ? 'lost' : dt > 21 || t > dt ? 'won' : t < dt ? 'lost' : 'draw';
        h.net = { won: 1, lost: -1, draw: 0, blackjack: rules.blackjackPays }[h.result] * (h.doubled ? 2 : 1);
        say('result', { hand: i, result: h.result, net: h.net });
      });
      round.over = true;
    }

    // Same shape as tracker.state(), plus whose turn it is and what is allowed.
    function state() {
      if (!round) return null;
      const show = (c) => ({ rank: rank(c), suit: c.slice(-1) });
      const up = rank(round.dealer[0]);
      return {
        split: round.split, active: round.active, turn: !round.over, legal: legal(), over: round.over, bet: round.bet,
        hands: round.hands.map((h) => ({ cards: h.cards.map(show), known: true, total: total(h.cards), check: 'agrees', doubled: h.doubled, result: h.result || null, net: h.net === undefined ? null : h.net })),
        dealer: round.dealer.slice(0, round.shown ? undefined : 1).map(show), faceDown: !round.shown, dealerTotal: round.shown ? total(round.dealer) : null,
        up: { rank: up, value: T.value(up) }, fresh: round.fresh,
      };
    }

    function record() { // for the statistics; same fields as Tracker.settle()
      return {
        hands: round.hands.map((h) => ({ cards: h.cards.slice(), total: total(h.cards), result: h.result, doubled: h.doubled, net: h.net })),
        split: round.split, dealer: { cards: round.dealer.slice(), total: total(round.dealer) }, up: rank(round.dealer[0]),
        bet: round.bet, emptyTray: round.fresh, complete: true, problems: [],
      };
    }

    return {
      deal, act, state, record, legal,
      turn: () => !!round && !round.over,
      events: () => log.splice(0),
      // Ranks gone before this hand, which a careful counter would know.
      gone: () => (round ? round.before : []).map(rank),
      // Ranks gone once this hand is cleared away: what matters for the next bet.
      goneNext: () => {
        const all = round ? [...seen, ...round.hands.flatMap((h) => h.cards), ...round.dealer] : [];
        return mode === 'fresh' || deck.length < 312 * cut || !deck.length ? [] : all.map(rank);
      },
      left: () => deck.length, mode,
    };
  }

  const api = { createGame, secureRandom };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Table = api;
})(typeof self !== 'undefined' ? self : this);
