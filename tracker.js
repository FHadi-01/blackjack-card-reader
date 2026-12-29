/*
 * Turns a stream of table readings into finished hands. No dependencies and no clock:
 * push(reading, time) once per picture. Used by live.html and the tests.
 *
 * A card counts only after several pictures agree on it, because cards slide in and the
 * dealer's arm passes over them.
 */
(function (root) {
  'use strict';

  const AGREE = 3;        // pictures that must agree on a card
  const ASK_AFTER = 8;    // pictures a card may stay unclear before the page asks
  const CLEAR_AFTER = 6;  // empty pictures in a row that end a hand
  const LOST_AFTER = 120000; // milliseconds without a table before giving up on a hand
  const AWAY = 2000;      // milliseconds out of sight after which another hand may have been dealt
  const WHOLE = 5000;     // milliseconds in which a whole hand can go by unseen
  const SHORT = 30;       // pictures in a row with fewer cards before a hand kept in memory gives way to a new one
  const PER_ROW = 4;      // your fifth card starts a second row, on top of the first
  const EMPTY_TRAY = 0.15;
  const STEADY = 3;       // pictures in a row that must show the same chips
  const SETTLED = 4000;   // milliseconds without a change before the chips after a hand count as final
  const FORGET = 1500;    // milliseconds without a readable number before the chips are forgotten
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const value = (r) => (r === 'A' ? 1 : Math.min(10, Number(r) || 10));

  function total(ranks) {
    const hard = ranks.reduce((a, r) => a + value(r), 0);
    return ranks.includes('A') && hard + 10 <= 21 ? hard + 10 : hard;
  }
  const soft = (ranks) => total(ranks) > ranks.reduce((a, r) => a + value(r), 0); // an ace counts as 11

  function createVote() {
    const n = {};
    return {
      add(x) { n[x] = (n[x] || 0) + 1; },
      top() {
        const o = Object.entries(n).sort((a, b) => b[1] - a[1]);
        return o.length && o[0][1] >= AGREE && (!o[1] || o[0][1] > o[1][1] * 1.5) ? o[0][0] : null;
      },
    };
  }

  // finish(state) is called when a hand leaves the table; badgeTotal is Reader.badgeTotal.
  function createTracker({ finish: onFinish, badgeTotal }) {
    let round = null, empty = 0, fresh = 0, splitSeen = 0, fit = '';
    let away = false; // the hand went out of sight before its result was seen, so it is kept until it is back or another is dealt
    const onShow = () => (away ? null : state());

    const newRound = (time) => ({
      start: time, end: time, split: false, doubled: 0, slots: {}, sizes: {}, up: createVote(), tray: [],
      kinds: {}, badges: {}, final: {}, dealerTotal: createVote(), fixed: {}, faceDown: false, dealerDone: false, turned: 0, backs: 0,
      legal: null, offered: '', pointer: null, asked: 0, asking: false,
    });
    const slot = (key) => round.slots[key] || (round.slots[key] = { ranks: createVote(), suits: createVote(), unclear: 0, last: null });

    // How many cards a hand holds: the largest count that several pictures agreed on.
    function size(who, n) {
      const s = round.sizes[who] || (round.sizes[who] = {});
      if (n !== undefined) s[n] = (s[n] || 0) + 1;
      let best = 0;
      for (const k in s) if (s[k] >= AGREE && Number(k) > best) best = Number(k);
      return best;
    }

    function note(key, c) {
      const s = slot(key);
      if (c.state === 'read') {
        s.ranks.add(c.rank); s.unclear = 0;
        if (c.suit) s.suits.add(c.suit);
        if (!s.last || c.score > s.last.score) s.last = c;
      } else if (c.state === 'unsure') {
        s.unclear++;
        if (!s.last || s.last.state === 'unsure') s.last = c;
      }
    }

    function cards(who) {
      const n = size(who), out = [];
      for (let i = 0; i < n; i++) {
        const key = `${who}-${i}`, s = round.slots[key];
        const rank = round.fixed[key] || (s && s.ranks.top());
        out.push({ key, rank: rank || null, suit: (s && s.suits.top()) || null, ask: !rank && !!s && s.unclear >= ASK_AFTER, sample: s && s.last, ...(round.fixed[key] ? { named: true } : {}) });
      }
      return out;
    }

    // Cards that cannot be there: a sleeve can look like card paper. The dealer stops at 17 and nobody
    // plays on from 21. `shown` is the total the game shows for this many cards.
    function real(list, shown, dealer) {
      for (let n = 2; n < list.length && list.slice(0, n).every((c) => c.rank); n++) {
        const ranks = list.slice(0, n).map((c) => c.rank), t = total(ranks), rest = list.slice(n);
        if (rest.some((c) => round.fixed[c.key])) continue;
        // A ten on top of a soft hand changes nothing in its total, so there it could still be a card.
        const nothing = shown === t && rest.every((c) => !c.rank) && !soft(ranks);
        if (t >= (dealer ? 17 : 21) ? !shown || shown === t : !dealer && nothing) return list.slice(0, n);
      }
      return list;
    }
    // One card that cannot be read follows from the total.
    function workOut(list, shown) {
      const blank = list.filter((c) => !c.rank), others = list.filter((c) => c.rank).map((c) => c.rank);
      if (!shown || blank.length !== 1 || !others.length || total(others) === shown) return;
      const fits = RANKS.slice(0, 10).filter((x) => total([...others, x]) === shown);
      if (fits.length === 1) Object.assign(blank[0], { rank: fits[0], ask: false, worked: true });
    }
    const badgeOf = (w, n) => { const v = round.badges[w] && round.badges[w][n] ? round.badges[w][n].top() : null; return v ? Number(v) : null; };
    // Once the dealer has turned the second card over, your hands are complete. What then lies there with the right
    // total is all of it: a card that shows up later and cannot be read is the arm that pays you.
    function handOf(w) {
      const c = cards(w), seen = Object.entries(round.final[w] || {}).filter(([, n]) => n >= AGREE).map(([n]) => Number(n)), n = Math.max(0, ...seen);
      const list = n && c.slice(n).every((x) => !x.rank) ? c.slice(0, n) : c;
      return real(list, badgeOf(w, list.length), false);
    }

    function upCard(dealer) {
      if (dealer[0] && dealer[0].rank && !(dealer[0].worked && round.up.top())) return { rank: dealer[0].rank, value: value(dealer[0].rank), from: 'card' };
      const v = round.up.top();
      return v ? { rank: v === '1' ? 'A' : v, value: Number(v), from: 'badge' } : null;
    }

    function state() {
      if (!round) return null;
      const who = round.split ? ['L', 'R'] : ['M'];
      const hands = who.map((w) => {
        const c = handOf(w), b = badgeOf(w, c.length);
        workOut(c, b);
        const known = c.length > 0 && c.every((x) => x.rank), t = known ? total(c.map((x) => x.rank)) : null;
        return {
          cards: c, known, total: t, badge: b,
          check: b && known ? (b === t ? 'agrees' : 'differs') : 'none',
          kind: round.kinds[w] ? round.kinds[w].top() : null,
        };
      });
      const dt = Number(round.dealerTotal.top()) || null;
      let dealer = real(cards('D'), dt, true);
      // Once you are bust or have blackjack, the dealer only turns the second card over and takes no more.
      // Whatever looks like more cards, but cannot be read, is the arm that clears the table.
      const decided = hands.every((h) => h.check !== 'differs' && (h.total > 21 || (!round.split && h.cards.length === 2 && h.total === 21)));
      const blank = dealer.findIndex((c, i) => i > 1 && !c.rank);
      if (decided && blank > 0) dealer = dealer.slice(0, blank);
      if (round.dealerDone) workOut(dealer, dt);
      // Whose turn: null when the buttons are not in the picture.
      const legal = round.legal, active = !round.split ? 0 : round.pointer === 'L' ? 0 : round.pointer === 'R' ? 1 : null;
      // One split hand can go bust while the other is still being played.
      const over = round.dealerDone || hands.every((h) => h.kind), done = over || (active !== null && !!hands[active].kind);
      const turn = done ? false : legal ? legal.stand || legal.hit : null;
      return {
        start: round.start, split: round.split, doubled: round.doubled >= AGREE, insurance: round.asked >= 2, asking: round.asking, hands, dealer, up: upCard(dealer),
        dealerTotal: dt, faceDown: round.faceDown, dealerDone: round.dealerDone, tray: median(round.tray), legal, turn, active, over,
      };
    }

    function finish() {
      const s = state();
      round = null; empty = 0; fresh = 0; splitSeen = 0; fit = ''; away = false;
      if (s && s.hands.some((h) => h.cards.length >= 2)) onFinish(s);
    }

    // The dealer's second card is still face down, so whatever looked like more cards was the arm.
    function onlyOneUp() {
      for (const key in round.slots) if (/^D-[1-9]/.test(key)) delete round.slots[key];
      const one = (round.sizes.D || {})[1];
      round.sizes.D = one ? { 1: one } : {};
      round.dealerTotal = createVote(); round.dealerDone = false; round.turned = 0;
    }

    // What the dealer's badge says while one card is face down: the value of the other.
    function upFromBadge(b) {
      if (!b || !b.text) return null;
      if (/^1\/?11$|^11$/.test(b.text)) return 1;
      if (/^.0$/.test(b.text)) return 10; // no other single card has two digits
      if (b.score < 0.75) return null;
      return /^[2-9]$/.test(b.text) ? Number(b.text) : null;
    }

    // Where a hand lies tells which it is: one in the middle, or left and right after a split.
    const nameOf = (hand) => (hand.l < 420 ? 'L' : hand.l > 490 ? 'R' : 'M');

    // A hand that is over is done with. One without a result may only be hidden, so it is not saved yet:
    // saving it now and again when it is back would count it twice.
    function leave() { if (state().over) finish(); else away = true; }

    // Does this picture show the deal being followed? 'part': its cards fit, but some are missing or not
    // clear. They may be hidden, or a new deal began with the same card.
    function compare(names, hands) {
      if (round.split) return names.includes('M') ? 'other' : 'same';
      const i = names.indexOf('M');
      if (i < 0) return 'same';
      const strict = away || state().over;
      let clear = true;
      // With the end of the first row hidden, its cards seem to have the suits of the second row on top of them.
      const onTop = (n) => { const s = round.slots[`M-${n + PER_ROW}`]; return s ? s.suits.top() : null; };
      const other = hands[i].cards.some((c, n) => {
        const s = round.slots[`M-${n}`], rank = s && s.ranks.top(), suit = s && s.suits.top();
        if (!rank) return false;
        if (c.state !== 'read') clear = false;
        return c.state === 'read' && (c.rank !== rank || (strict && !!suit && !!c.suit && c.suit !== suit && c.suit !== onTop(n)));
      });
      return other ? 'other' : hands[i].cards.length < handOf('M').length || (away && !clear) ? 'part' : 'same';
    }

    // r is null while the table cannot be seen, for example behind a menu.
    function push(r, time) {
      if (!r) {
        if (round && time - round.end > LOST_AFTER) leave();
        return onShow();
      }
      if (round && time - round.end > AWAY) away = true;
      if (!r.hands.length && !r.dealer.cards.length) {
        // The buttons for the next bet are only there once a hand is over.
        if (round && ++empty >= CLEAR_AFTER) { if (r.stage === 'bet') finish(); else leave(); }
        return onShow();
      }
      empty = 0;
      if (!round) {
        if (!r.hands.length) return null; // joined between hands
        round = newRound(time);
      } else if (time - round.end > WHOLE && !round.split && handOf('M').length < 2) { finish(); round = newRound(time); } // too little was seen to tell whether this is the same deal
      if (away && !r.hands.length) return null;
      const names = r.hands.map(nameOf), was = fit;
      fit = compare(names, r.hands);
      fresh = fit === was ? fresh + 1 : 1;
      // A hand being played can have a card hidden for long, but never becomes shorter for good.
      if (fit === 'other' ? fresh >= CLEAR_AFTER : fit === 'part' && fresh >= SHORT && (away || state().over)) { finish(); round = newRound(time); }
      else if (fit === 'other' || (fit === 'part' && away)) return onShow();
      else if (fit === 'same') away = false;

      round.end = time; round.tray.push(r.tray);
      if (!round.split && names.includes('L') && names.includes('R') && ++splitSeen >= AGREE) { round.split = true; round.doubled = 0; }
      r.hands.forEach((hand, h) => {
        const w = names[h];
        size(w, hand.cards.length);
        hand.cards.forEach((c, i) => note(`${w}-${i}`, c));
        const b = hand.badge, t = badgeTotal(b);
        if (t) {
          const at = round.badges[w] || (round.badges[w] = {});
          (at[hand.cards.length] || (at[hand.cards.length] = createVote())).add(t);
        }
        if (round.dealerDone && t && hand.cards.every((c) => c.state === 'read') && total(hand.cards.map((c) => c.rank)) === t) {
          const f = round.final[w] || (round.final[w] = {}), n = hand.cards.length;
          f[n] = (f[n] || 0) + 1;
        }
        if (b && b.kind !== 'waiting') (round.kinds[w] || (round.kinds[w] = createVote())).add(b.kind);
      });
      // Two pictures in a row must agree, so a button caught while fading does not count.
      // Before a hand the same buttons say Clear, Repeat, Double and Deal, and for insurance No and
      // Yes, so none of them is a move then.
      const legal = r.buttons && (r.stage === 'bet' || r.stage === 'insure') ? { stand: false, hit: false, split: false, double: false } : r.buttons || null;
      const offered = JSON.stringify(legal);
      if (offered === round.offered) round.legal = legal;
      round.offered = offered;
      // The purple sign is enough when the buttons are cut off the picture.
      const asking = r.stage === 'insure' && (!r.buttons || r.buttons.hit);
      round.asking = asking && ++round.asked >= 2;
      if (r.pointer) round.pointer = r.pointer;
      if (r.doubled && r.hands.length === 1 && !round.split) round.doubled++;

      const d = r.dealer.cards;
      if (d.length) {
        const down = d.some((c) => c.state === 'back');
        const ended = state().hands.every((h) => h.kind);
        // Until every hand has a result, lit Stand and Hit buttons prove that it is your turn. The dealer's
        // arm can hide the card that is face down.
        const lit = (b) => !!b && (b.stand || b.hit), mine = !ended && r.stage === 'play' && lit(r.buttons) && lit(round.legal);
        round.backs = down ? round.backs + 1 : 0;
        if (down || (mine && round.faceDown)) {
          // After the result the cards can be turned over while they are cleared away.
          if (mine || !round.dealerDone || (round.backs >= AGREE && !ended && !round.dealerTotal.top())) onlyOneUp();
          if (down) round.faceDown = true;
          const v = down && upFromBadge(r.dealer.badge);
          if (v) round.up.add(v);
          size('D', 1);
          note('D-0', d[0]);
        } else {
          size('D', d.length);
          d.forEach((c, i) => note(`D-${i}`, c));
          const t = badgeTotal(r.dealer.badge);
          // Turned over means that a second card or a final total can be read, in several pictures. A
          // covered place says nothing: that is the arm.
          if (d.length > 1 && round.faceDown && (t >= 17 || d.slice(1).some((c) => c.state === 'read')) && ++round.turned >= AGREE) round.dealerDone = true;
          // The result banner can hide half of the badge, so only believable totals count.
          if (d.length > 1 && t >= 17) round.dealerTotal.add(t);
        }
      }
      return state();
    }

    return {
      push, state: onShow, finish,
      fix(key, rank) { if (round && RANKS.includes(rank)) round.fixed[key] = rank; return onShow(); },
    };
  }

  function median(a) { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; }

  // ---------- finished hands ----------

  /*
   * settle(state) -> the record that is saved.
   * Results come from the cards; the badge colour is used when a card was hidden, and
   * `problems` lists anything that does not add up.
   */
  function settle(s) {
    const problems = [];
    const text = (c) => (c.rank || '?') + (c.suit || '');
    const dealerKnown = s.dealer.length > 1 && s.dealer.every((c) => c.rank);
    const cardTotal = dealerKnown ? total(s.dealer.map((c) => c.rank)) : null;
    if (dealerKnown && s.dealerTotal && cardTotal !== s.dealerTotal) problems.push(`dealer cards make ${cardTotal} but the game showed ${s.dealerTotal}`);
    // A dealer total below 17 means the last cards were missed.
    const dealerTotal = cardTotal >= 17 ? cardTotal : s.dealerTotal;
    const dealerNatural = dealerKnown && s.dealer.length === 2 && cardTotal === 21;
    const hands = s.hands.map((h, i) => {
      const natural = !s.split && h.cards.length === 2 && h.total === 21;
      if (h.check === 'differs') problems.push(`hand ${i + 1} cards make ${h.total} but the game showed ${h.badge}`);
      const t = h.known ? h.total : h.badge;
      let byCards = null;
      if (t > 21) byCards = 'lost';
      else if (natural && dealerTotal) byCards = dealerNatural ? 'draw' : 'blackjack';
      else if (t && dealerNatural) byCards = 'lost';
      else if (t && dealerTotal) byCards = dealerTotal > 21 || t > dealerTotal ? 'won' : t < dealerTotal ? 'lost' : 'draw';
      // A draw has the same dark blue badge as a loss, so only the cards can tell them apart. A gold
      // badge shows your blackjack before the dealer's cards are known.
      const either = h.kind === 'lost' && byCards === null;
      const byColour = byCards === 'draw' && ['lost', 'blackjack'].includes(h.kind) || either ? null
        : { won: natural ? 'blackjack' : 'won', lost: 'lost', bust: 'lost', blackjack: 'blackjack' }[h.kind] || null;
      if (either) problems.push(`hand ${i + 1} was lost or a draw; the dealer's cards were not seen`);
      if (byCards && byColour && byCards !== byColour) problems.push(`hand ${i + 1} looks ${byCards} from the cards but ${byColour} from its badge`);
      const result = byColour || byCards;
      const doubled = !s.split && s.doubled; // the chips of split hands are not read
      const net = result === null ? null : { won: 1, lost: -1, draw: 0, blackjack: 1.5 }[result] * (doubled ? 2 : 1);
      return { cards: h.cards.map(text), total: t, result, doubled, net };
    });
    // The dealer may stop short of 17 when you bust or have blackjack.
    const early = hands.every((h) => h.total > 21 || h.result === 'blackjack');
    // A ten worked out from the total could also be a jack, queen or king.
    const guessed = [...s.dealer, ...s.hands.flatMap((h) => h.cards)].some((c) => c.worked && c.rank === '10');
    const complete = dealerKnown && (cardTotal >= 17 || early) && s.hands.every((h) => h.known) && !problems.length && !guessed;
    return {
      start: s.start, hands, split: s.split,
      dealer: { cards: s.dealer.map(text), total: dealerTotal }, up: s.up && s.up.rank, ...(s.insurance ? { insurance: true } : {}),
      emptyTray: s.tray !== null && s.tray < EMPTY_TRAY, complete, problems,
    };
  }

  const rankOf = (c) => c.replace(/[hdcs]$/, '');
  const known = (list) => list.map(rankOf).filter((r) => r !== '?');
  const allCards = (rec) => known([...rec.hands.flatMap((h) => h.cards), ...rec.dealer.cards]);

  // Unseen cards by value, from six decks.
  function countsWithout(ranks) {
    const c = [0, 24, 24, 24, 24, 24, 24, 24, 24, 24, 96];
    for (const r of ranks) c[value(r)]--;
    return c;
  }

  // Odds for one of your hands. `seen` are cards already gone from the deck.
  function advise(B, rules, { hand, up, others = [], seen = [], split = false }) {
    const counts = countsWithout([...hand, up, ...others, ...seen]);
    if (counts.some((c) => c < 0)) return { error: 'impossible' };
    const same = rules.splitOn === 'rank' ? hand[0] === hand[1] : value(hand[0]) === value(hand[1]);
    const pair = hand.length === 2 && rules.splitOn !== 'none' && same && !split;
    return B.evaluate({
      counts, hand: hand.map(value), up: value(up), rules, fromSplit: split, pair,
      spare: Math.max(0, rules.maxHands - 2), matching: counts[value(hand[0])],
    });
  }

  // The insurance side bet: half your bet, paid 2 to 1 when the dealer's hidden card is worth ten.
  // `chance` is how likely that is. It must beat one in three.
  function insurance({ hand, others = [], seen = [] }) {
    let counts = countsWithout([...hand, 'A', ...others, ...seen]);
    if (counts.some((c) => c < 0)) counts = countsWithout([...hand, 'A', ...others]); // more cards than the deck holds, so the count is wrong
    const chance = counts[10] / counts.reduce((a, b) => a + b, 0);
    return { chance, take: chance > 1 / 3, value: (3 * chance - 1) / 2 }; // value: average result, in bets
  }

  // Works out what you did at each step of a finished hand and what it cost on average.
  function review(B, rules, rec, seen = []) {
    const out = [], up = rec.up;
    if (!up || rec.hands.some((h) => h.cards.some((c) => rankOf(c) === '?'))) return out;
    // The dealer looks for blackjack first, so then the hand is over before you can choose.
    if (!rec.split && rec.hands[0].cards.length === 2 && rec.dealer && rec.dealer.cards.length === 2 && total(rec.dealer.cards.map(rankOf)) === 21) return out;
    // `of` says which of two split hands a move belongs to: 1 or 2.
    const step = (hand, move, others, split, unsure, of) => {
      const a = advise(B, rules, { hand, up, others, seen, split });
      if (a.error || a.bust || a.natural || a.locked || !(move in a.moves)) return;
      out.push({ hand, up, move, best: a.best, cost: Math.max(0, a.moves[a.best] - a.moves[move]), expected: a.moves[move], ...(unsure ? { unsure: true } : {}), ...(of ? { of } : {}) });
    };
    if (rec.split) step([rankOf(rec.hands[0].cards[0]), rankOf(rec.hands[1].cards[0])], 'split', [], false);
    rec.hands.forEach((h, i) => {
      const r = h.cards.map(rankOf), others = rec.split ? rec.hands[1 - i].cards.map(rankOf) : [], of = rec.split ? i + 1 : 0;
      for (let n = 2; n <= r.length; n++) {
        const part = r.slice(0, n);
        if (n < r.length) step(part, h.doubled && n === 2 ? 'double' : 'hit', others, rec.split, rec.split && n === 2 && r.length === 3, of);
        else if (!h.doubled && total(part) < 21) step(part, 'stand', others, rec.split, false, of);
      }
    });
    return out;
  }

  // ---------- the best move every time ----------

  const isSlip = (m) => m.cost > 1e-9 && !m.unsure; // a move that was not the best one
  const lost = (rec) => (rec.moves || []).filter(isSlip).reduce((a, m) => a + m.cost, 0);
  const netOf = (rec) => rec.hands.reduce((a, h) => (a === null || typeof h.net !== 'number' ? null : a + h.net), 0);

  /*
   * What a finished round would have won with the best move every time and the same cards, in bets:
   *   net   the result; null when it cannot be told
   *   how   'played'      you made the best move every time, so this is what really happened
   *         'same cards'  dealt again with the cards that really came, in the same order
   *         'average'     some cards never came up, so it is the average over what they could have been
   *
   * The cards after the first two of each side came in this order: yours, then the dealer's. The choices
   * never use a card you could not see yet. Averages do take account of every card that is known by now,
   * the dealer's face-down card too: leaving those out would make the best moves look better or worse
   * than they are, because the cards run out more often after some hands than after others.
   */
  function replay(B, rules, rec, seen = []) {
    const net = netOf(rec), slips = review(B, rules, rec, seen).filter(isSlip), side = insured(rec, seen);
    if (!slips.length) return { net: net === null ? null : net + side, how: side ? 'same cards' : 'played' };
    // Two hands share the cards that follow, so a split that was played is not dealt again.
    if (rec.split) return { net: net === null ? null : net + slips.reduce((a, m) => a + m.cost, 0) + side, how: 'average' };

    const read = (c) => { const r = c === undefined ? '?' : rankOf(c); return r === '?' ? null : r; };
    const mine = rec.hands[0].cards.map(rankOf), house = rec.dealer.cards, next = [...mine.slice(2), ...house.slice(2).map(read)];
    const left = countsWithout([...mine, rec.up, ...house.slice(1).map(read).filter(Boolean), ...seen]).map((n) => Math.max(0, n)), memo = new Map();
    let sure = true;

    // The average of then(card) over every card it could be.
    function average(then, never) {
      let sum = 0, n = 0;
      sure = false;
      for (let v = 1; v <= 10; v++) {
        const w = v === never ? 0 : left[v];
        if (!w) continue;
        left[v]--;
        sum += w * then(v === 1 ? 'A' : String(v)); n += w;
        left[v]++;
      }
      return n ? sum / n : 0;
    }
    const card = (k, then) => (next[k] ? then(next[k]) : average(then));

    function dealer(cards, k, mineTotal, stake) {
      const t = total(cards);
      if (t > 21) return stake;
      if (cards.length === 2 && t === 21) return -stake;
      if (t > 17 || (t === 17 && !(rules.hitSoft17 && soft(cards)))) return stake * Math.sign(mineTotal - t);
      return card(k, (c) => dealer([...cards, c], k + 1, mineTotal, stake));
    }
    function play(hand, k, hole) {
      const key = k < next.length ? '' : `${hole} ${hand.slice().sort()}`; // from here on only the cards matter, not their order
      if (key && memo.has(key)) return memo.get(key);
      const a = advise(B, rules, { hand, up: rec.up, seen }), move = a.error ? 'stand' : a.best, stake = move === 'double' ? 2 : 1;
      let r;
      if (move === 'stand') r = dealer([rec.up, hole], k, total(hand), 1);
      else if (move === 'split') { sure = false; r = a.moves.split; }
      else {
        r = card(k, (c) => {
          const now = [...hand, c], t = total(now);
          return t > 21 ? -stake : stake === 2 ? dealer([rec.up, hole], k + 1, t, 2) : play(now, k + 1, hole);
        });
      }
      if (key) memo.set(key, r);
      return r;
    }
    // The dealer has looked for blackjack, so with an ace or a ten up that card is not under it.
    const first = mine.slice(0, 2), hole = read(house[1]), never = rules.dealerPeeks ? { 1: 10, 10: 1 }[value(rec.up)] : 0;
    const result = hole ? play(first, 0, hole) : average((c) => play(first, 0, c), never);
    return { net: Math.round((result + side) * 1e6) / 1e6, how: sure ? 'same cards' : 'average' };
  }
  // What insurance would have brought, for the rare hand where taking it is best.
  function insured(rec, seen) {
    const hand = rec.hands[0].cards.slice(0, 2).map(rankOf);
    if (!rec.insurance || hand.includes('?') || !insurance({ hand, seen }).take) return 0;
    return rec.dealer.cards.length === 2 && rec.dealer.total === 21 ? 1 : -0.5;
  }
  // The same for any saved round. Older ones do not hold it, so there the average cost of the other
  // moves is added to what happened.
  function ideal(rec) {
    if (rec.best && typeof rec.best.net === 'number') return rec.best.net;
    const net = netOf(rec);
    return net === null ? null : net + lost(rec);
  }

  /*
   * Do used cards stay out between hands? Compares how likely each dealt card was if the deck
   * carries over with how likely it was if it is reshuffled every hand. Only counts hands
   * after a shuffle was seen (the discard tray empties), and stops at any hand it missed.
   * `score` is the natural log of how many times better "carries over" explains the cards.
   */
  function deckTest(records) {
    let score = 0, hands = 0, seen = null, session = null;
    for (const r of records) {
      if (r.session !== session) { session = r.session; seen = null; }
      if (r.emptyTray) seen = [];
      if (seen && seen.length > 300) seen = null;
      if (seen) {
        const now = [];
        const cards = allCards(r);
        if (seen.length) hands++;
        for (const c of cards) {
          const inHand = now.filter((x) => x === c).length, before = seen.filter((x) => x === c).length;
          const carry = (24 - inHand - before) / (312 - now.length - seen.length), fresh = (24 - inHand) / (312 - now.length);
          score += Math.log(Math.max(carry, 1e-6) / fresh);
          now.push(c);
        }
        seen = r.complete ? seen.concat(cards) : null;
      }
    }
    // 20 to 1 either way before calling it.
    return { score, hands, verdict: hands < 5 ? null : score > 3 ? 'carries' : score < -3 ? 'fresh' : null };
  }

  /*
   * The data file can hold a round twice, because its chips may only be known a little later: the
   * last line with the same id counts. Also takes out cards an older version invented for the dealer.
   */
  function latest(records) {
    const place = new Map(), out = [];
    for (const r of records) {
      if (r.id !== undefined && place.has(r.id)) out[place.get(r.id)] = r;
      else { if (r.id !== undefined) place.set(r.id, out.length); out.push(r); }
    }
    return out.map((r) => {
      // The sign over your blackjack was once read as a dealer's 21.
      if (r.dealer && !r.edited && r.hands && r.hands[0] && r.hands[0].result === 'blackjack' && r.dealer.total === 21 && r.dealer.cards.length > 1 && total(known(r.dealer.cards)) !== 21) {
        const cards = r.dealer.cards.filter((x) => rankOf(x) !== '?'), problems = (r.problems || []).filter((x) => !/^dealer cards make/.test(x));
        return { ...r, dealer: { cards, total: total(known(cards)) }, problems, complete: !problems.length };
      }
      const c = r.dealer ? r.dealer.cards : [], n = c.findIndex((x) => rankOf(x) === '?');
      if (n < 2 || c.slice(n).some((x) => rankOf(x) !== '?')) return r;
      const cards = c.slice(0, n), t = total(cards.map(rankOf));
      if (t < 17 || t !== r.dealer.total) return r;
      return { ...r, dealer: { ...r.dealer, cards }, complete: !(r.problems || []).length && r.hands.every((h) => h.cards.every((x) => rankOf(x) !== '?')) };
    });
  }

  // ---------- chips ----------

  /*
   * Follows the number of chips the game shows and works out the bet and the profit of every hand.
   *
   *   chips before the bet   the most seen since the last hand was over
   *   the bet                how far that drops when the cards come; doubling, splitting and
   *                          insurance take more later
   *   chips after the hand   the most seen from the result until the next hand starts
   *
   * Call push() once per picture after tracker.push(). money() gives the figures for a finished hand,
   * and updates() those that changed later, because the chips are often paid after the cards are gone.
   */
  function createPurse() {
    let raw = null, same = 0, steady = null, changed = 0, seenAt = null;
    let base = null, rest = null; // most chips since the last hand was over, and the last number that stayed the same for a while
    let now = null, before = null; // the hand on the table or the last one, and the one before that
    // The number was out of sight since the last hand was over: 0 no, 1 for a moment, 2 so long that a whole hand may have gone by.
    let gap = 0, dark = null; // dark: what was known just before that
    let news = [];

    function figure(p) {
      const rec = p.rec, nets = rec.hands.map((h) => h.net), known = nets.every((n) => n !== null && n !== undefined), net = nets.reduce((a, b) => a + b, 0);
      // The chips of split hands are not read, so any with three cards may have been doubled.
      const perhaps = (h) => rec.split && h.cards.length === 3;
      // Behind a menu an insurance question can come and go unseen.
      const sure = known && !rec.insurance && !(p.gap && rec.up === 'A') && !rec.hands.some(perhaps) && !(rec.moves || []).some((m) => m.unsure);
      const units = rec.hands[0].doubled ? 2 : 1, end = p.missed ? null : p.end !== null ? p.end : p.after;
      let { bet, start } = p;
      if (bet === null && sure && !rec.split && end !== null && p.low !== null && end > p.low && units + net > 0) {
        const b = (end - p.low) / (units + net); // what came back: the stake and what it won
        if (Number.isInteger(b)) { bet = b; start = p.low + units * b; }
      }
      if (bet === null) return { bet, profit: null, balance: end, sum: null };
      // After a gap the chips must confirm the result, and what the cards leave open stays unknown.
      if (p.gap && sure && end !== start + net * bet && (p.gap > 1 || ((units === 2 || rec.split) && end !== null))) return { bet: null, profit: null, balance: end, sum: null };
      if (p.gap && !sure) return { bet, profit: null, balance: end, sum: null };
      if (sure) { const sum = start + net * bet; return { bet, profit: net * bet, balance: p.end !== null ? p.end : Math.max(end === null ? sum : end, sum), sum }; }
      const diff = end === null ? NaN : (end - start) / bet;
      let could = [0];
      for (const h of rec.hands) could = could.flatMap((x) => (perhaps(h) ? [x + h.net, x + 2 * h.net] : [x + h.net]));
      // Insurance costs half a bet, and wins a whole one when the dealer has blackjack.
      if (rec.insurance) could = could.flatMap((x) => [x, rec.dealer.total === 21 && rec.dealer.cards.length === 2 ? x + 1 : x - 0.5]);
      const fits = known ? could.includes(diff) : Number.isInteger(diff * 2) && Math.abs(diff) <= 8;
      // Chips given to you before the next bet do not change what this hand paid.
      if (!fits && known && !p.missed && p.paid !== null && could.includes((p.paid - start) / bet)) return { bet, profit: p.paid - start, balance: end, sum: null };
      return { bet, profit: fits ? end - start : null, balance: end, sum: null };
    }
    const plain = ({ bet, profit, balance }) => ({ bet, profit, balance });
    function check(p) {
      if (!p || !p.rec) return;
      const f = plain(figure(p)), text = JSON.stringify(f);
      if (text === p.told) return;
      p.told = text;
      news = news.filter((n) => n.start !== p.id).concat({ start: p.id, ...f });
    }

    function open(id) {
      check(now);
      // Two ideas of the chips before this bet: what was seen, and what the last hand must have left.
      const left = now && now.rec ? figure(now).sum : null, sum = gap > 1 ? null : left;
      // After a gap the first can lack chips that were bet already, so then a number that stayed the same for a while counts.
      const from = [!gap || sum !== null || base === left ? base : rest, sum];
      if (rest !== null) gap = 0;
      before = now;
      now = { id, from, start: null, bet: null, low: null, after: null, end: null, paid: null, over: false, shut: false, missed: false, gap, rec: null, told: '' };
      base = null; rest = null; raw = null; same = 0; steady = null; // the chips must be read again with the cards on the table
    }
    function findBet() {
      const able = now.from.filter((x) => x !== null && x > steady);
      if (!able.length) return;
      // Chips do not vanish between hands, so the lower of the two missed something.
      const pick = Math.max(...able);
      now.start = pick; now.bet = pick - steady;
      if (before && !before.shut) { before.end = pick; check(before); }
    }
    function end(state) {
      // The chips never dropped below what was seen after the last hand, so its payout was missed.
      if (now.bet === null && now.from[0] !== null && now.low !== null && now.low >= now.from[0] && before && !before.shut) { before.missed = true; check(before); }
      now.over = true; base = null; rest = null; gap = state ? 0 : now.gap;
    }
    // Nothing is known about the chips while they cannot be read: a bet or a whole hand may go by.
    function forget(state, long) {
      if (!dark) dark = { steady, gap, now, was: now && [now.from, now.gap] };
      base = null; rest = null; raw = null; same = 0; steady = null; gap = Math.max(gap, long ? 2 : 1);
      if (!now) return;
      if (now.paid === null) now.gap = Math.max(now.gap, gap);
      if (now.bet === null && long) now.from = [null, null];
      if (now.over || !state) now.shut = true;
    }

    function push(balance, state, time) {
      if (state && (!now || state.start !== now.id)) open(state.start);
      // The hand was only out of sight and is still being played.
      else if (state && !state.over && now.over) { now.over = false; now.shut = false; now.after = null; base = null; rest = null; }
      if (seenAt !== null && time - seenAt > FORGET) forget(state, time - seenAt > WHOLE);
      if (balance !== null && balance !== undefined) {
        seenAt = time; same = balance === raw ? same + 1 : 1; raw = balance;
        if (same >= STEADY && steady !== balance) { steady = balance; changed = time; }
      }
      const back = dark && state && balance !== null && balance === dark.steady;
      if (back || (dark && state && steady !== null)) {
        // The same hand with as many chips as before: nothing happened meanwhile.
        if (back && now === dark.now && !state.over) { gap = dark.gap; [now.from, now.gap] = dark.was; }
        dark = null;
      }
      if (now && !now.over && (!state || state.over)) end(state);
      if (steady !== null) {
        if (now && state && now.bet === null) findBet();
        if (now && !now.over) now.low = now.low === null ? steady : Math.min(now.low, steady);
        else {
          base = base === null ? steady : Math.max(base, steady);
          if (time - changed >= SETTLED) rest = steady;
          if (now && !now.shut) now.after = base;
        }
      }
      if (!state && now && time - changed >= SETTLED) {
        if (now.rec && now.paid === null && !now.missed) now.paid = now.after;
        check(now);
      }
    }

    function money(record) {
      const p = [now, before].find((x) => x && x.id === record.start);
      if (!p) return { bet: null, profit: null, balance: null };
      p.rec = record;
      const f = plain(figure(p));
      p.told = JSON.stringify(f);
      return f;
    }
    // The chips fell by a second bet while the hand was played: it was doubled, also when the second stack of chips was not seen
    // or the number was out of sight for a moment.
    function doubled(id) {
      const p = [now, before].find((x) => x && x.id === id);
      return !!p && p.gap < 2 && p.bet !== null && p.low !== null && p.start - p.low === 2 * p.bet;
    }
    return { push, money, doubled, updates() { const n = news; news = []; return n; } };
  }

  /*
   * Profit and loss in chips, or with `inBets` as if every bet were 1. `path` has every round whose
   * profit is known, numbered from 1, with three running totals:
   *   total        what you won
   *   idealTotal   with the best move every time and the same cards
   *   fairTotal    what the best moves were worth before the cards came: your edge times the bet
   */
  function money(records, inBets = false) {
    const path = [];
    let sum = 0, staked = 0, ideals = 0, fair = 0, slips = 0, guessed = 0, cost = 0;
    for (const r of records) {
      const net = netOf(r), profit = inBets ? net : r.profit, bet = inBets ? 1 : typeof r.bet === 'number' ? r.bet : null;
      if (typeof profit !== 'number') continue;
      const would = ideal(r), wrong = (r.moves || []).some(isSlip);
      // A round that was dealt again stands on its own. Otherwise the difference is added to the real
      // profit, which also holds what cannot be seen in the cards, like a doubled split hand.
      const best = bet === null || would === null ? profit : r.best && !r.split ? would * bet : net === null ? profit : profit + (would - net) * bet;
      sum += profit; ideals += best; fair += (r.edge || 0) * (bet || 0);
      staked += (bet || 0) * r.hands.reduce((a, h) => a + (h.doubled ? 2 : 1), 0);
      if (wrong) { slips++; cost += lost(r) * (bet || 0); if (!r.best) guessed++; }
      path.push({ i: path.length + 1, start: r.start, profit, total: sum, bet, ideal: best, idealTotal: ideals, fairTotal: fair, balance: typeof r.balance === 'number' ? r.balance : null, rec: r });
    }
    const pick = (better) => path.reduce((a, p) => (a === null || better(p.profit, a.profit) ? p : a), null);
    return {
      rounds: records.length, known: path.length, unknown: records.length - path.length, total: sum, staked, best: pick((a, b) => a > b), worst: pick((a, b) => a < b), path,
      ideal: ideals, fair, slips, cost, guessed, // slips: rounds with another move than the best one; cost: what those lose on average; guessed: slips never dealt again
    };
  }

  // ---------- the log ----------

  /*
   * Says what is new on the table, once for each fact and never again in every picture:
   * say(type, fields, time). It only watches, so it cannot change what is read.
   *   view(name, place, time)   what the picture shows: 'found', 'zoomed', 'small' or 'lost'
   *   look(state, time)         after every push()
   *   moves(record, time)       the moves of a hand that just finished, and how long each took
   */
  function createJournal(say) {
    let id = null, pictures = 0, told = new Set(), now = {}, turns = new Map();
    let shown = null, next = null, same = 0;
    const once = (key, type, fields, time) => { if (!told.has(key)) { told.add(key); say(type, fields, time); } };
    const change = (key, fact, type, fields, time) => { const text = JSON.stringify(fact); if (now[key] !== text) { now[key] = text; say(type, fields, time); } };
    const short = (x, n = 4) => Number(x.toFixed(n));

    function view(name, place, time) {
      same = name === next ? same + 1 : 1; next = name;
      if (same < AGREE || name === shown) return;
      shown = name;
      say('table', { seen: name, ...place }, time);
    }

    function card(key, fields, time) {
      const face = `${fields.rank}${fields.suit || ''}`, before = now[key];
      if (told.has(`${key} ${face}`)) return;
      now[key] = face;
      once(`${key} ${face}`, 'card', { ...fields, ...(before ? { was: before } : {}) }, time);
    }

    function look(s, time) {
      if (!s) { id = null; return; }
      if (s.start !== id) { id = s.start; pictures = 0; told = new Set(); now = {}; turns = new Map(); say('hand', {}, time); }
      if (++pictures >= 5 && s.tray !== null && s.tray < EMPTY_TRAY) once('shuffle', 'shuffle', {}, time);
      if (s.split) once('split', 'split', {}, time);
      if (s.doubled) once('doubled', 'doubled', {}, time);
      const which = (i) => (s.split ? { which: i + 1 } : {});
      const from = (c) => (c.named ? 'you' : c.worked ? 'total' : 'picture');
      const cards = (list, who) => list.forEach((c, n) => {
        if (c.rank) card(c.key, { ...who, place: n + 1, rank: c.rank, suit: c.suit, from: from(c), ...(from(c) === 'picture' && c.sample && c.sample.score ? { score: short(c.sample.score, 3) } : {}) }, time);
      });
      s.hands.forEach((h, i) => {
        cards(h.cards, { who: 'me', ...which(i) });
        if (h.badge) once(`total ${i} ${s.split} ${h.cards.length} ${h.badge}`, 'total', { who: 'me', ...which(i), shows: h.badge, cards: h.cards.length, ...(h.known ? { agrees: h.badge === h.total } : {}) }, time);
        if (h.kind) once(`badge ${i} ${s.split} ${h.kind}`, 'badge', { ...which(i), shows: h.kind }, time);
      });
      cards(s.dealer, { who: 'dealer' });
      // The arm can hide the dealer's card while its badge already tells what it is worth.
      if (s.up && s.up.from === 'badge') card('D-0', { who: 'dealer', place: 1, rank: s.up.value === 10 ? '10' : s.up.rank, suit: null, from: 'badge' }, time);
      if (s.dealerTotal) once(`total D ${s.dealerTotal}`, 'total', { who: 'dealer', shows: s.dealerTotal, cards: s.dealer.length }, time);

      if (s.legal || now.buttons) change('buttons', s.legal, 'buttons', { lit: s.legal && Object.keys(s.legal).filter((m) => s.legal[m]) }, time);
      if (s.asking || now.insurance) change('insurance', s.asking, 'insurance', { asked: s.asking }, time);
      if (s.turn !== null || now.turn) change('turn', [s.turn, s.active], 'turn', { yours: s.turn, ...(s.active === null ? {} : which(s.active)) }, time);

      // Since when could you choose, and when did you?
      const h = s.active === null ? null : s.hands[s.active];
      const open = h && h.known && h.cards.length > 1 && s.up && !s.over && !h.kind && !s.asking && s.turn !== false ? `${s.split ? s.active + 1 : 0}-${h.cards.length}` : null;
      if (open && !turns.has(open)) turns.set(open, { from: time, to: null });
      else if (open) turns.get(open).to = null; // the buttons were only hidden for a moment
      for (const [key, t] of turns) if (key !== open && t.to === null) t.to = time;
    }

    function moves(rec, time) {
      for (const m of rec.moves || []) {
        const t = turns.get(m.move === 'split' ? '0-2' : `${m.of || 0}-${m.hand.length}`), done = !!t && t.to !== null;
        say('move', {
          ...(m.of ? { which: m.of } : {}), cards: m.hand.join(' '), up: m.up, move: m.move, best: m.best, right: !isSlip(m), cost: short(m.cost), value: short(m.expected),
          took: done ? t.to - t.from : null, ...(m.unsure ? { unsure: true } : {}),
        }, done ? t.to : time);
      }
    }
    return { view, look, moves };
  }

  // ---------- correcting a saved hand ----------

  // "10s 7♣" or "A,K" becomes ['10s', '7c'] or ['A', 'K']. A ? stands for a card nobody saw. Null: something else was typed.
  function readCards(text) {
    const parts = String(text).replace(/([hdcs♥♦♣♠?])(?=[^\s,])/gi, '$1 ').split(/[\s,]+/).filter(Boolean), out = [];
    for (const p of parts) {
      const m = /^(10|[2-9AJQKT]|\?)([hdcs♥♦♣♠]?)$/i.exec(p);
      if (!m) return null;
      const suit = { '♥': 'h', '♦': 'd', '♣': 'c', '♠': 's' }[m[2]] || m[2].toLowerCase();
      out.push((m[1] === 't' || m[1] === 'T' ? '10' : m[1].toUpperCase()) + suit);
    }
    return out;
  }
  const NET = { won: 1, lost: -1, draw: 0, blackjack: 1.5 };
  // What the cards say about each hand, or null when they do not tell.
  function outcome(hands, dealer, split) {
    const ranks = (list) => list.map(rankOf), sum = (list) => (list.length && !ranks(list).includes('?') ? total(ranks(list)) : null);
    const d = sum(dealer), natural = (list, t) => list.length === 2 && t === 21;
    return hands.map((cards) => {
      const t = sum(cards);
      if (t === null) return null;
      if (t > 21) return 'lost';
      if (d === null || dealer.length < 2) return null;
      if (!split && natural(cards, t)) return natural(dealer, d) ? 'draw' : 'blackjack';
      if (natural(dealer, d)) return 'lost';
      return d < 17 ? null : d > 21 || t > d ? 'won' : t < d ? 'lost' : 'draw';
    });
  }
  /*
   * A saved round after you corrected it. change: { hands: [{ cards, result, doubled }], dealer, bet, profit },
   * with cards as in readCards. The totals, the best moves and what they were worth are worked out again.
   * What the reader first saw stays in `read`.
   */
  function amend(B, rules, rec, change, seen = []) {
    const plain = (cards) => (!cards.length || cards.some((c) => rankOf(c) === '?') ? null : total(cards.map(rankOf)));
    const hands = change.hands.map((h, i) => ({ ...rec.hands[i], cards: h.cards, total: plain(h.cards), result: h.result || null, doubled: !!h.doubled, net: h.result ? NET[h.result] * (h.doubled ? 2 : 1) : null }));
    const first = change.dealer[0] && rankOf(change.dealer[0]), full = [...change.hands.flatMap((h) => h.cards), ...change.dealer].every((c) => rankOf(c) !== '?') && change.dealer.length > 1;
    const out = {
      ...rec, hands, dealer: { cards: change.dealer, total: plain(change.dealer) }, up: first && first !== '?' ? first : rec.up,
      bet: change.bet, profit: change.profit, problems: [], complete: full && hands.every((h) => h.result), edited: true,
      read: rec.read || { hands: rec.hands, dealer: rec.dealer, up: rec.up, bet: rec.bet, profit: rec.profit, problems: rec.problems },
    };
    const same = JSON.stringify([rec.hands.map((h) => [h.cards.map(rankOf), !!h.doubled]), rec.dealer.cards.map(rankOf)]) === JSON.stringify([hands.map((h) => [h.cards.map(rankOf), h.doubled]), change.dealer.map(rankOf)]);
    // The moves only change with the cards; what the best moves would have won also follows the result.
    if (!same) out.moves = review(B, rules, out, seen);
    out.best = replay(B, rules, out, seen);
    return out;
  }

  function summary(records) {
    const s = { rounds: records.length, hands: 0, won: 0, lost: 0, draw: 0, blackjack: 0, unknown: 0, net: 0, moves: 0, right: 0, cost: 0, problems: 0 };
    for (const r of records) {
      if (r.problems.length) s.problems++;
      for (const h of r.hands) { s.hands++; s[h.result || 'unknown']++; s.net += h.net || 0; }
      for (const m of r.moves || []) { if (m.unsure) continue; s.moves++; if (m.move === m.best || m.cost < 1e-9) s.right++; s.cost += m.cost; }
    }
    return s;
  }

  const api = { createTracker, createPurse, settle, review, replay, ideal, advise, insurance, deckTest, readCards, outcome, amend, NET, summary, latest, money, createJournal, isSlip, netOf, allCards, total, value, RANKS, EMPTY_TRAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tracker = api;
})(typeof self !== 'undefined' ? self : this);
