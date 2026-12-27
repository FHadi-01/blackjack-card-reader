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
  const EMPTY_TRAY = 0.15;
  const STEADY = 3;       // pictures in a row that must show the same chips
  const SETTLED = 4000;   // milliseconds without a change before the chips after a hand count as final
  const FORGET = 20000;   // milliseconds without a readable number before the chips are forgotten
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
    let round = null, empty = 0, fresh = 0, splitSeen = 0;

    const newRound = (time) => ({
      start: time, end: time, split: false, doubled: 0, slots: {}, sizes: {}, up: createVote(), tray: [],
      kinds: {}, badges: {}, dealerTotal: createVote(), fixed: {}, faceDown: false, dealerDone: false,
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
        out.push({ key, rank: rank || null, suit: (s && s.suits.top()) || null, ask: !rank && !!s && s.unclear >= ASK_AFTER, sample: s && s.last });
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
    const handOf = (w) => { const c = cards(w); return real(c, badgeOf(w, c.length), false); };

    function upCard(dealer) {
      if (dealer[0] && dealer[0].rank && !(dealer[0].worked && round.up.top())) return { rank: dealer[0].rank, value: value(dealer[0].rank), from: 'card' };
      const v = round.up.top();
      return v ? { rank: v === '1' ? 'A' : v, value: Number(v), from: 'badge' } : null;
    }

    function state() {
      if (!round) return null;
      const who = round.split ? ['L', 'R'] : ['M'];
      const dt = Number(round.dealerTotal.top()) || null, dealer = real(cards('D'), dt, true);
      if (round.dealerDone) workOut(dealer, dt);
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
      round = null; empty = 0; fresh = 0; splitSeen = 0;
      if (s && s.hands.some((h) => h.cards.length >= 2)) onFinish(s);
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

    // Does this picture show a different deal from the one being followed?
    function differs(names, hands) {
      if (round.split) return names.includes('M');
      const i = names.indexOf('M');
      if (i < 0) return false;
      if (hands[i].cards.length < handOf('M').length) return true;
      return hands[i].cards.some((c, n) => {
        const was = round.slots[`M-${n}`] && round.slots[`M-${n}`].ranks.top();
        return c.state === 'read' && was && c.rank !== was;
      });
    }

    // r is null while the table cannot be seen, for example behind a menu.
    function push(r, time) {
      if (!r) {
        if (round && time - round.end > LOST_AFTER) finish();
        return state();
      }
      if (!r.hands.length && !r.dealer.cards.length) {
        if (round && ++empty >= CLEAR_AFTER) finish();
        return state();
      }
      empty = 0;
      if (!round) {
        if (!r.hands.length) return null; // joined between hands
        round = newRound(time);
      }
      const names = r.hands.map(nameOf);
      if (differs(names, r.hands)) {
        if (++fresh < CLEAR_AFTER) return state();
        finish();
        round = newRound(time);
      } else fresh = 0;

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
        if (down) {
          round.faceDown = true;
          const v = upFromBadge(r.dealer.badge);
          if (v) round.up.add(v);
          size('D', 1);
          note('D-0', d[0]);
        } else {
          size('D', d.length);
          d.forEach((c, i) => note(`D-${i}`, c));
          if (d.length > 1 && round.faceDown) round.dealerDone = true;
          const t = badgeTotal(r.dealer.badge);
          // The result banner can hide half of the badge, so only believable totals count.
          if (d.length > 1 && t >= 17) round.dealerTotal.add(t);
        }
      }
      return state();
    }

    return {
      push, state, finish,
      fix(key, rank) { if (round && RANKS.includes(rank)) round.fixed[key] = rank; return state(); },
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
    const counts = countsWithout([...hand, 'A', ...others, ...seen]), chance = counts[10] / counts.reduce((a, b) => a + b, 0);
    return { chance, take: chance > 1 / 3, value: (3 * chance - 1) / 2 }; // value: average result, in bets
  }

  // Works out what you did at each step of a finished hand and what it cost on average.
  function review(B, rules, rec, seen = []) {
    const out = [], up = rec.up;
    if (!up || rec.hands.some((h) => h.cards.some((c) => rankOf(c) === '?'))) return out;
    // The dealer looks for blackjack first, so then the hand is over before you can choose.
    if (!rec.split && rec.hands[0].cards.length === 2 && rec.dealer && rec.dealer.cards.length === 2 && total(rec.dealer.cards.map(rankOf)) === 21) return out;
    const step = (hand, move, others, split, unsure) => {
      const a = advise(B, rules, { hand, up, others, seen, split });
      if (a.error || a.bust || a.natural || a.locked || !(move in a.moves)) return;
      out.push({ hand, up, move, best: a.best, cost: Math.max(0, a.moves[a.best] - a.moves[move]), expected: a.moves[move], ...(unsure ? { unsure: true } : {}) });
    };
    if (rec.split) step([rankOf(rec.hands[0].cards[0]), rankOf(rec.hands[1].cards[0])], 'split', [], false);
    rec.hands.forEach((h, i) => {
      const r = h.cards.map(rankOf), others = rec.split ? rec.hands[1 - i].cards.map(rankOf) : [];
      for (let n = 2; n <= r.length; n++) {
        const part = r.slice(0, n);
        if (n < r.length) step(part, h.doubled && n === 2 ? 'double' : 'hit', others, rec.split, rec.split && n === 2 && r.length === 3);
        else if (!h.doubled && total(part) < 21) step(part, 'stand', others, rec.split);
      }
    });
    return out;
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
    let base = null, usual = null; // most chips since the last hand was over; the last bet
    let now = null, before = null; // the hand on the table or the last one, and the one before that
    let news = [];

    function figure(p) {
      const rec = p.rec, nets = rec.hands.map((h) => h.net), known = nets.every((n) => n !== null && n !== undefined), net = nets.reduce((a, b) => a + b, 0);
      // The chips of split hands are not read, so any with three cards may have been doubled.
      const perhaps = (h) => rec.split && h.cards.length === 3;
      const sure = known && !rec.insurance && !rec.hands.some(perhaps) && !(rec.moves || []).some((m) => m.unsure);
      const units = rec.hands[0].doubled ? 2 : 1, end = p.missed ? null : p.end !== null ? p.end : p.after;
      let { bet, start } = p;
      if (bet === null && sure && !rec.split && end !== null && p.low !== null && end > p.low && units + net > 0) {
        const b = (end - p.low) / (units + net); // what came back: the stake and what it won
        if (Number.isInteger(b)) { bet = b; start = p.low + units * b; }
      }
      if (bet === null) return { bet, profit: null, balance: end, sum: null };
      if (sure) { const sum = start + net * bet; return { bet, profit: net * bet, balance: p.end !== null ? p.end : Math.max(end === null ? sum : end, sum), sum }; }
      const diff = end === null ? NaN : (end - start) / bet;
      let could = [0];
      for (const h of rec.hands) could = could.flatMap((x) => (perhaps(h) ? [x + h.net, x + 2 * h.net] : [x + h.net]));
      // Insurance costs half a bet, and wins a whole one when the dealer has blackjack.
      if (rec.insurance) could = could.flatMap((x) => [x, rec.dealer.total === 21 && rec.dealer.cards.length === 2 ? x + 1 : x - 0.5]);
      const fits = known ? could.includes(diff) : Number.isInteger(diff * 2) && Math.abs(diff) <= 8;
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
      const f = now && now.rec ? figure(now) : null;
      if (f && f.bet !== null) usual = f.bet;
      before = now;
      // Two ideas of the chips before this bet: what was seen, and what the last hand must have left.
      now = { id, from: [base, f && !now.shut ? f.sum : null], start: null, bet: null, low: null, after: null, end: null, over: false, shut: false, missed: false, rec: null, told: '' };
      base = null; raw = null; same = 0; steady = null; // the chips must be read again with the cards on the table
    }
    function findBet() {
      const able = now.from.filter((x) => x !== null && x > steady);
      if (!able.length) return;
      // Chips do not vanish between hands, so if neither gives the usual bet, the lower one missed something.
      const had = able.find((x) => x - steady === usual), pick = had === undefined ? Math.max(...able) : had;
      now.start = pick; now.bet = usual = pick - steady;
      if (before && !before.shut) { before.end = pick; check(before); }
    }
    function end() {
      // The chips never dropped below what was seen after the last hand, so its payout was missed.
      if (now.bet === null && now.from[0] !== null && now.low !== null && now.low >= now.from[0] && before && !before.shut) { before.missed = true; check(before); }
      now.over = true; base = null;
    }

    function push(balance, state, time) {
      if (state && (!now || state.start !== now.id)) open(state.start);
      if (balance === null || balance === undefined) {
        if (seenAt !== null && time - seenAt > FORGET) {
          base = null; raw = null; same = 0; steady = null; seenAt = null;
          if (now) { if (now.bet === null) now.from = [null, null]; if (now.over || !state) now.shut = true; }
        }
      } else {
        seenAt = time; same = balance === raw ? same + 1 : 1; raw = balance;
        if (same >= STEADY && steady !== balance) { steady = balance; changed = time; }
      }
      if (now && !now.over && (!state || state.over)) end();
      if (steady !== null) {
        if (now && state && now.bet === null) findBet();
        if (now && !now.over) now.low = now.low === null ? steady : Math.min(now.low, steady);
        else {
          base = base === null ? steady : Math.max(base, steady);
          if (now && !now.shut) now.after = base;
        }
      }
      if (!state && now && time - changed >= SETTLED) check(now);
    }

    function money(record) {
      const p = [now, before].find((x) => x && x.id === record.start);
      if (!p) return { bet: null, profit: null, balance: null };
      p.rec = record;
      const f = plain(figure(p));
      p.told = JSON.stringify(f);
      return f;
    }
    return { push, money, updates() { const n = news; news = []; return n; } };
  }

  // Profit and loss in chips. `path` has every round whose profit is known, numbered from 1.
  function money(records) {
    const path = [];
    let sum = 0, staked = 0;
    for (const r of records) {
      if (typeof r.profit !== 'number') continue;
      sum += r.profit;
      staked += (r.bet || 0) * r.hands.reduce((a, h) => a + (h.doubled ? 2 : 1), 0);
      path.push({ i: path.length + 1, start: r.start, profit: r.profit, total: sum, bet: typeof r.bet === 'number' ? r.bet : null });
    }
    const pick = (better) => path.reduce((a, p) => (a === null || better(p.profit, a.profit) ? p : a), null);
    return { rounds: records.length, known: path.length, unknown: records.length - path.length, total: sum, staked, best: pick((a, b) => a > b), worst: pick((a, b) => a < b), path };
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

  const api = { createTracker, createPurse, settle, review, advise, insurance, deckTest, summary, latest, money, allCards, total, value, RANKS, EMPTY_TRAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tracker = api;
})(typeof self !== 'undefined' ? self : this);
