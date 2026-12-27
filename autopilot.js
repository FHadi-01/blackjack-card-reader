/*
 * Decides when enough is known to play, picks the best move, and hands it to a player.
 * It never touches a screen itself. A player is anything with:
 *
 *   act({ kind: 'move', move, hand } | { kind: 'deal', bet })   carries the action out
 *
 * practice.js has a player that presses the practice table's buttons. live.js has one that
 * points at the button for you to press.
 *
 * Call step(view, time) again and again. `view` is what is known right now:
 *   id       changes with every new hand
 *   turn     true, false, or null when the screen does not show whose turn it is
 *   betting  true when the next hand can be dealt
 *   legal    { stand, hit, double, split } or null when unknown
 *   active   index of the hand being played, or null when unknown
 *   hands    [{ cards: ['8', 'K'], known, check: 'agrees' | 'differs' | 'none' }]
 *   up       the dealer's face-up rank, or null
 */
(function (root) {
  'use strict';
  const DEFAULTS = {
    agree: 3,          // looks in a row that must give the same answer
    think: 500,        // least time between knowing the move and playing it, in ms
    patience: 4000,    // how long the table may take to react
    tries: 2,          // times to try one action before stopping
    needTurn: true,    // wait for proof that it is your turn
    maxRounds: 0, stopLoss: 0, stopWin: 0, // 0 means no limit; losses and wins are in bets
  };

  function createAutopilot({ advise, bet = () => 1, settings = {} }) {
    const set = { ...DEFAULTS, ...settings };
    let on = false, why = '', phase = 'off';
    let sign = '', same = 0, since = 0, plan = null, sent = null;
    const tally = { rounds: 0, net: 0, moves: 0 };

    const active = (v) => (v.active !== null && v.active !== undefined && v.active >= 0 ? v.active : v.hands.length === 1 ? 0 : null);

    // What must be true before a move may be played, in the order a person would check it.
    function needs(v) {
      const i = v ? active(v) : null, h = v && i !== null ? v.hands[i] : null;
      return [
        { id: 'cards', text: 'Your cards', ok: !!h && h.known && h.cards.length >= 2 },
        { id: 'dealer', text: 'Dealer’s card', ok: !!(v && v.up) },
        { id: 'check', text: 'Total matches the game', ok: !!h && h.check === 'agrees' },
        { id: 'turn', text: 'Your turn', ok: !!v && (v.turn === true || (v.turn === null && !set.needTurn)) },
      ];
    }

    function stop(reason) { on = false; phase = 'stopped'; why = reason; sent = null; plan = null; }

    function limit() {
      if (set.maxRounds && tally.rounds >= set.maxRounds) return `Played ${set.maxRounds} hand${set.maxRounds === 1 ? '' : 's'}, as you asked.`;
      if (set.stopLoss && tally.net <= -set.stopLoss) return `Down ${Math.abs(tally.net)} bets, your limit.`;
      if (set.stopWin && tally.net >= set.stopWin) return `Up ${tally.net} bets, your target.`;
      return '';
    }

    function step(v, time) {
      const checks = needs(v), ready = checks.every((c) => c.ok);
      const now = JSON.stringify(v ? [v.id, v.betting, v.active, v.up, v.turn, v.hands.map((h) => [h.cards, h.check])] : null);
      if (now !== sign) { sign = now; same = 1; since = time; plan = null; if (sent && sent.sign !== now) sent = null; } else same++;

      if (!plan && v && !v.betting && checks[0].ok && checks[1].ok) {
        const i = active(v), a = advise(v, i);
        if (a && !a.error && !a.bust) {
          // Take the best of the moves on offer. A missing button must never lead to a wrong press.
          const offered = Object.keys(a.moves).filter((m) => !v.legal || v.legal[m]).sort((x, y) => a.moves[y] - a.moves[x]);
          plan = { kind: 'move', move: offered[0] || null, hand: i, advice: a };
        }
      }
      let action = null;
      if (on) {
        if (sent) {
          phase = 'watching';
          if (time - sent.time > set.patience) {
            if (sent.times >= set.tries) stop('The table did not react, so I stopped instead of pressing again.');
            else { sent.time = time; sent.times++; action = sent.action; }
          }
        } else if (v && v.betting) {
          const end = limit();
          if (end) stop(end);
          else if (same >= set.agree && time - since >= set.think) action = { kind: 'deal', bet: set.betAmount || bet() };
          else phase = 'deciding';
        } else if (!ready || !plan || !plan.move) phase = v && v.hands.length ? 'reading' : 'waiting';
        else if (same < set.agree || time - since < set.think) phase = 'deciding';
        else action = { kind: 'move', move: plan.move, hand: plan.hand };
        if (action && !sent) { sent = { sign: now, time, times: 1, action }; if (action.kind === 'move') tally.moves++; }
        if (action) phase = 'acting';
      }
      return { on, phase, why, checks, ready, plan, action, tally: { ...tally } };
    }

    return {
      step, set,
      start() { on = true; why = ''; phase = 'waiting'; sent = null; since = 0; same = 0; sign = ''; tally.rounds = 0; tally.net = 0; tally.moves = 0; },
      again() { sent = null; }, // the last action was not carried out, so offer it again
      stop(reason = 'Stopped by you.') { if (on) stop(reason); },
      finished(net) { tally.rounds++; tally.net += net || 0; }, // call once per finished hand
      get on() { return on; },
      get tally() { return { ...tally }; },
    };
  }

  // Bet sizes. 'edge' bets more only when the cards left favour you, and one chip otherwise.
  function betFor(plan, edge, max = 8) {
    if (plan !== 'edge' || edge === null || edge <= 0.002) return 1;
    return Math.max(1, Math.min(max, Math.round(edge / 0.0025)));
  }

  /*
   * What to bet on the next hand, in chips. While the house has the edge, every extra chip only loses
   * more, so the least the table takes is best. With an edge for you: half of what the Kelly rule says,
   * which is the edge as a part of your chips, divided by how much one hand swings (1.32 in blackjack).
   * chips: what you have, or null when it cannot be read. Answers null while the edge is not known.
   */
  const TABLE = { least: 1000, most: 10000, step: 500 };
  function wager({ edge, chips, least = TABLE.least, most = TABLE.most, step = TABLE.step }) {
    if (typeof edge !== 'number') return null;
    const known = typeof chips === 'number';
    if (known && chips < least) return { bet: 0, why: 'short' };
    if (edge <= 0 || !known) return { bet: least, why: edge <= 0 ? 'house' : 'unread' };
    const want = Math.floor((chips * edge) / 1.32 / 2 / step) * step, top = Math.min(most, Math.floor(chips / step) * step);
    return { bet: Math.max(least, Math.min(top, want)), why: want > least ? 'yours' : 'small' };
  }

  const api = { createAutopilot, betFor, wager, TABLE, DEFAULTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Autopilot = api;
})(typeof self !== 'undefined' ? self : this);
