/*
 * Lets the autopilot press the real buttons, one safe press at a time. No screen or Bluetooth
 * code here: `press(button)` is given from outside and returns a promise.
 *
 * It presses only while all of this is true in the current picture:
 *   - the iPad is connected and the aim has been set
 *   - both other seats are free
 *   - the words on the buttons are the expected ones, and the button to press is lit
 * After every press it checks that the table did what the button says. If not, the aim is off
 * and it stops after that one press. Every run has a limit on hands and on losses.
 */
(function (root) {
  'use strict';
  const MOST = { hands: 200, loss: 250 };
  const GRACE = { link: 10000, seats: 1500, gone: 10000 }; // gone: no table in the picture, as while a window slides over it. How long a check may fail before it stops for good, in ms
  const ODD = 1000; // how long the table must disagree with the last press before it stops
  const BLIND = 5000; // how long the buttons may be unreadable before it says so
  const BET_WAIT = 6000; // how long a new or cleared wager may take to show, counted from the last tap: the mirrored picture is about a second late
  const REACT = 4500; // how long after a move the same cards are taken for a late picture, not for a new turn
  const SHORT = 15000; // how long to wait for the buy-in window when there are too few chips for a bet
  const STEP = 2; // with "bet more when behind": one extra bet for every so many bets you are down
  const AHEAD = 4; // with "bet more when ahead": the same for every 4 bets you are up. As steep as when behind, most runs lost their winnings again
  const TIMES = 3; // a raised bet is never more than this many normal bets
  const EVEN = -0.005; // the odds count as about even while the house keeps no more than half a percent
  const CHIPS = [5000, 3000, 2000, 1500, 1000]; // the chips the game offers

  // The fewest chips that make an amount, largest first, or null.
  function chipsFor(amount) {
    const best = [[]];
    for (let n = 500; n <= amount; n += 500) for (const c of CHIPS) { const rest = best[n / 500 - c / 500]; if (rest && (!best[n / 500] || rest.length + 1 < best[n / 500].length)) best[n / 500] = [c, ...rest]; }
    const list = amount > 0 && amount % 500 === 0 ? best[amount / 500] : null;
    return list ? list.slice().sort((a, b) => b - a) : null;
  }

  /*
   * What to bet when you want to win a loss back sooner: one bet more for every STEP bets you are down
   * since the last reset, at most TIMES normal bets and never above the table's most. Back at the normal bet as soon as the loss is smaller than that.
   * It does not change the odds: the house keeps its edge on every chip, so on average this loses more.
   */
  const raised = (base, down, most = 10000) => Math.min(Math.max(base, most), base * Math.min(TIMES, 1 + Math.max(0, Math.floor(down / (base * STEP)))));

  /*
   * The next bet. net: chips won since the last reset. behind: bet more when down. ahead: bet more when up too, in smaller
   * steps, and only while the odds are about even or better. It then risks part of what was won, and the bet shrinks as that does.
   */
  function nextBet(base, { net = 0, edge = null, behind = false, ahead = false } = {}) {
    if (net < 0) return behind ? raised(base, -net) : base;
    if (!ahead || typeof edge !== 'number' || edge < EVEN) return base;
    return Math.min(Math.max(base, 10000), base * Math.min(TIMES, 1 + Math.floor(net / (base * AHEAD))));
  }

  function createPresser({ createAutopilot, advise, press, settings = {} }) {
    const pilot = createAutopilot({ advise, settings: { think: 700, agree: 4, patience: 5000, tries: 2, ...settings } });
    let insurance = null;
    let broken = {}, blind = null, busy = false, bets = {}, made = null, why = '', did = '', last = null, wait = '', settling = null, advised = false, placed = null, tapped = false;
    let run = 0, first = null, goal = null, floor = null; // run: chips won since Start. first: the first hand of this run. goal and floor: stop after winning or losing this many chips, or null
    let raise = false, risk = false, net = 0, base = null, buy = null, broke = null; const counted = new Map(); // net: chips won since the last reset, also over several runs. counted: what each hand added to it. base: the normal bet of this hand. buy: the buy-in window that is being answered

    const rules = (now) => [
      { id: 'link', text: 'iPad connected', ok: now.connected, grace: GRACE.link, stop: 'The iPad disconnected.' },
      { id: 'aim', text: 'Aim set', ok: now.aimed, grace: 0, stop: 'The aim is missing.' },
      { id: 'alone', text: 'Nobody else at the table', ok: !!now.buyIn || (!!now.reading && now.reading.alone === true), grace: now.reading ? GRACE.seats : GRACE.gone, stop: 'I can’t see that both other seats are free.' },
    ];

    // What the autopilot gets to see. Anything unclear becomes "not your turn".
    function look({ reading, state, view }, time) {
      if (!reading) return null;
      // Bet again only once the last hand has been saved. A hand that went out of sight is never saved, so not forever.
      if (state && state.over) settling = time; else if (state || (settling !== null && time - settling > BET_WAIT)) settling = null;
      const lit = reading.buttons || {}, playing = state && !state.over;
      if (reading.stage === 'bet' && !playing) {
        if (settling !== null) {
          wait = 'Waiting for the last hand to finish.';
          return { id: 'settling', betting: false, turn: false, legal: null, active: null, up: null, split: false, hands: [] };
        }
        wait = '';
        return { id: `bet ${!!lit.stand} ${!!lit.hit} ${!!lit.split} ${!!lit.double}`, betting: true, turn: false, legal: null, active: null, up: null, split: false, hands: [] };
      }
      wait = state && state.asking ? 'Reading the insurance choice.' : '';
      return view && (reading.stage === 'play' ? view : { ...view, turn: false });
    }

    // A hand whose result was not seen, as when the picture stopped, still shows in the chips. ledger: the chips after the
    // last hand that was clear. unclear: the hands since then, with their bets. New chips from the buy-in window end the comparison.
    let stepped = null; // when the last picture was judged
    let ledger = null; const unclear = new Map();
    function forgetChips() { ledger = null; unclear.clear(); }
    function catchUp(chips) {
      if (!unclear.size || ledger === null || typeof chips !== 'number') return;
      const ids = [...unclear.keys()], last = ids.at(-1), most = 8 * [...unclear.values()].reduce((a, b) => a + b, 0), all = chips - ledger;
      if (Math.abs(all) > most || (ids.length === 1 && all % (unclear.get(last) / 2))) return; // not what these hands could win or lose: a gift, a purchase or a silent refill
      const change = all - ids.reduce((a, id) => a + (counted.get(id) || 0), 0);
      net += change; counted.set(last, (counted.get(last) || 0) + change);
      if (pilot.on && first !== null && last >= first) run += change;
    }

    // Never bet more than what is left of the chips you allow it to lose.
    const within = (amount) => (floor === null || !amount ? amount : Math.min(amount, Math.max(1000, Math.floor((floor + Math.min(0, run)) / 500) * 500)));
    function limits() {
      if (goal !== null && run >= goal) stop(`Won ${run.toLocaleString('en-US')} chips. Your limit was ${goal.toLocaleString('en-US')}.`);
      else if (floor !== null && -run >= floor) stop(`Lost ${(-run).toLocaleString('en-US')} chips. Your limit was ${floor.toLocaleString('en-US')}.`);
    }

    function stop(reason) { if (pilot.on) pilot.stop(reason); why = reason; }

    // Did the table do something other than the button I meant? Then the press landed elsewhere.
    function missed(v, state) {
      const h = made && v && !v.betting && v.id === made.id && v.hands[made.hand];
      if (!h) return false;
      const split = v.hands.length > made.hands, card = !split && h.cards.length > made.cards;
      const over = state.over || !!state.hands[made.hand].kind, doubled = !!state.doubled && !made.doubled;
      return {
        stand: split || card, split: card || doubled || (over && !split),
        hit: split || doubled || (over && !card), double: split || (over && !card) || (card && v.turn === true && v.hands.length === 1),
      }[made.move];
    }

    function send(button, word) {
      busy = true; tapped = true;
      Promise.resolve().then(() => press(button)).then(() => { did = word || button; }, (e) => stop(`Could not press ${word || button}: ${e.message}`)).then(() => { busy = false; });
    }

    function placeBet(amount, time) {
      const chips = chipsFor(amount);
      if (!chips) return stop(`I cannot make ${amount.toLocaleString()} chips from the table's chip buttons.`);
      bets = { phase: 'placing', since: time, amount }; placed = amount;
      wait = `Placing your ${amount.toLocaleString()}-chip bet.`;
      busy = true; tapped = true;
      (async () => {
        for (const chip of chips) {
          await press(`chip-${chip}`);
          await press('wager');
        }
      })().then(() => { did = `the ${amount.toLocaleString()}-chip bet`; }, (e) => stop(`Could not place the ${amount.toLocaleString()}-chip bet: ${e.message}`)).then(() => { busy = false; });
    }

    function carryOut(action, reading, v, state, time, { wager, chips, edge }) {
      const bet = action.kind === 'deal', lit = reading.buttons || {};
      if (bet) {
        const normal = advised ? wager : action.bet, known = typeof chips === 'number';
        if (normal === 0 || (known && chips < 1000 && !lit.stand)) { // the game then opens its buy-in window by itself
          if (broke === null) broke = time;
          if (time - broke > SHORT) return stop('There are not enough chips left for the smallest bet.');
          wait = 'Not enough chips for a bet. Waiting for the game to offer new ones.'; pilot.again(); return;
        }
        broke = null;
        if (!lit.stand) catchUp(chips);
        let amount = within(normal && nextBet(normal, { net, edge, behind: raise, ahead: risk }));
        if (amount && known && !lit.stand) amount = Math.min(amount, Math.max(1000, Math.floor(chips / 500) * 500)); // never more than there is
        if (!amount) { wait = 'Working out the next bet.'; pilot.again(); return; }
        // Repeat may stay enabled from the previous hand even when the felt is empty.
        // Clear is the only control that proves chips are currently on the betting spot.
        const hasWager = !!lit.stand;
        if (bets.phase === 'placing') return;
        if (bets.phase === 'clearing') return;
        if (bets.phase === 'dealing') return;
        if (bets.phase === 'placed') {
          if (!lit.double) return;
          bets.phase = 'dealing'; bets.since = time;
          send('double', 'Deal');
          return;
        }
        if (hasWager) {
          if (!lit.stand) return stop('I can see a previous wager but cannot clear it safely.');
          bets = { phase: 'clearing', since: time, amount };
          wait = 'Clearing the previous wager.';
          send('stand', 'Clear');
          return;
        }
        base = normal;
        placeBet(amount, time);
        return;
      }
      const button = action.move;
      if (reading.stage !== (bet ? 'bet' : 'play') || !lit[button]) return;
      made = bet ? null : { id: v.id, hand: action.hand, move: action.move, hands: v.hands.length, cards: v.hands[action.hand].cards.length, doubled: !!state.doubled, odd: null, at: time };
      send(button, action.move[0].toUpperCase() + action.move.slice(1));
    }

    // The window that sells you new chips for the table: tick Auto-rebuy once, then press Play once.
    function buyIn({ ticked }, time) {
      if (!buy) buy = { since: time, frames: 0, tick: null, play: null };
      buy.frames++; buy.last = time;
      if (tapped && !busy) { tapped = false; if (buy.play !== null) buy.play = time; else if (buy.tick !== null) buy.tick = time; }
      wait = buy.play !== null ? 'Taking new chips to the table.' : 'The chips are gone. Buying in again.';
      if (!pilot.on || busy || buy.frames < pilot.set.agree || time - buy.since < pilot.set.think) return;
      if (pilot.tally.rounds >= pilot.set.maxRounds) return stop(`Played ${pilot.tally.rounds} hands, as you asked.`);
      if (-pilot.tally.net >= pilot.set.stopLoss) return stop(`Down ${pilot.set.stopLoss} bets, your limit.`);
      if (buy.play !== null) { if (time - buy.play > BET_WAIT) stop('I pressed Play, but the buy-in window is still there. Please answer it yourself.'); return; }
      if (!ticked && buy.tick === null) { buy.tick = time; send('rebuy', 'Auto-rebuy'); return; }
      if (!ticked && time - buy.tick <= REACT) return; // a second tap would take the tick away again, so there is none
      buy.play = time; bets = {}; made = null; insurance = null; broke = null; pilot.again();
      send('play', 'Play (buy in)');
    }

    // now: { connected, aimed, reading, state, view, wager, edge, chips, buyIn }. Call once per picture. wager: the advised bet, or null.
    // edge: yours on the next hand, or null.
    // chips: what you have, or null. buyIn: { ticked } while the game's buy-in window covers the table.
    function step(now, time) {
      // While the table is out of sight nothing can answer, so the clocks of what was pressed stand still.
      if (!now.reading && !now.buyIn && stepped !== null) {
        const by = time - stepped;
        if (bets.phase) bets.since += by;
        if (made) { made.at += by; if (made.odd !== null) made.odd += by; }
        if (insurance) insurance.at += by;
      }
      stepped = time;
      const list = rules(now);
      // While that window is open the seats cannot be seen, and nothing but the window is pressed. When it has just closed, the table needs a moment.
      if (buy && !now.buyIn && !now.reading && time - buy.last < BET_WAIT) list.find((r) => r.id === 'alone').ok = pilot.on;
      else if (buy && !now.buyIn) buy = null;
      const bad = list.filter((r) => !r.ok);
      for (const r of list) if (r.ok) delete broken[r.id]; else if (!(r.id in broken)) broken[r.id] = time;
      if (pilot.on) {
        const over = bad.find((r) => time - broken[r.id] >= r.grace);
        if (over) stop(over.stop);
      }
      // The clock for an answer starts when the last tap has gone out, not when the first one was planned.
      if (tapped && !busy) { tapped = false; if (bets.phase) bets.since = time; if (made) made.at = time; if (insurance && insurance.sent) insurance.at = time; }
      if (now.buyIn) {
        forgetChips();
        if (!bad.length || !pilot.on) buyIn(now.buyIn, time);
        return { on: pilot.on, why, did, wait, rules: list, ready: !bad.length, blocked: '', tally: pilot.tally };
      }
      const v = look(now, time);
      const lit = now.reading && now.reading.buttons || {}, hasWager = !!lit.stand;
      if (now.reading && now.reading.stage === 'bet' && bets.phase === 'clearing') {
        if (!hasWager) { bets = {}; wait = ''; }
        else if (time - bets.since > BET_WAIT) stop('The previous wager did not clear. Check the table and restart pressing.');
      } else if (now.reading && now.reading.stage === 'bet' && bets.phase === 'placing' && !busy) {
        if (hasWager) { bets.phase = 'placed'; bets.since = time; wait = 'The selected bet is on the table.'; }
        else if (time - bets.since > BET_WAIT) stop(`I could not see the ${bets.amount.toLocaleString()}-chip bet on the table. Check the chip buttons and restart pressing.`);
      } else if (now.reading && now.reading.stage === 'bet' && bets.phase === 'placed') {
        if (lit.double) wait = 'The selected bet is on the table.';
        else if (time - bets.since > BET_WAIT) stop('The Deal button did not light up after the selected bet.');
      } else if (now.reading && now.reading.stage === 'bet' && bets.phase === 'dealing') {
        if (time - bets.since > BET_WAIT) stop('Deal did not start a hand. Check the table and restart pressing.');
      }
      if (now.reading && !now.reading.stage) { if (blind === null) blind = time; } else blind = null;
      if (blind !== null && time - blind >= BLIND) wait = 'I can’t read the buttons. Make the iPad window bigger, or answer the game if it is asking you something.';
      if (v && !v.betting) bets = {};
      if (!missed(v, now.state)) { if (made) made.odd = null; } else if (made.odd === null) made.odd = time;
      else if (pilot.on && time - made.odd >= ODD) stop(`I pressed ${did || made.move}, but the table did something else. Please set the aim again.`);
      const odd = pilot.on && made && made.odd !== null; // press nothing more until that is clear
      // Until the table has answered the last move, the same cards are an old picture. A flicker in it must not send that move twice.
      const late = pilot.on && made && v && !v.betting && v.id === made.id && v.active === made.hand && v.hands.length === made.hands && v.hands[made.hand].cards.length === made.cards && time - made.at < REACT;
      // Insurance uses the Stand/Hit positions for No/Yes. Confirm the prompt and advice,
      // then send exactly once per hand, even if the mirrored picture flickers afterwards.
      const asking = now.reading && now.reading.stage === 'insure' && now.state && now.state.asking;
      if (insurance && v && v.id !== insurance.id) insurance = null;
      if (asking) {
        made = null;
        const side = now.insurance, button = side && typeof side.take === 'boolean' ? (side.take ? 'hit' : 'stand') : null;
        const confirmed = v && v.up === 'A' && side && Number.isFinite(side.chance) && button && lit[button] && !bad.length;
        if (insurance && insurance.sent) {
          wait = 'Waiting for the insurance answer to register.';
          if (pilot.on && !busy && time - insurance.at > BET_WAIT) stop('The insurance answer did not register. Check the table and restart pressing.');
        } else if (!confirmed) {
          insurance = null;
          wait = 'Waiting for a clear insurance prompt and advice.';
        } else {
          if (!insurance || insurance.button !== button) insurance = { id: v.id, button, at: time, frames: 0, sent: false };
          insurance.frames++;
          wait = `Choosing ${button === 'hit' ? 'Yes' : 'No'} for insurance.`;
          if (pilot.on && !busy && insurance.frames >= pilot.set.agree && time - insurance.at >= pilot.set.think) {
            insurance.sent = true; insurance.at = time;
            pilot.again();
            send(button, button === 'hit' ? 'Yes (insurance)' : 'No (insurance)');
          }
        }
      } else if (insurance && !insurance.sent) insurance = null;
      const hold = !!now.hold && !!now.reading && now.reading.stage === 'bet'; // the deck may just have ended: no new bet until that is clear
      if (hold) wait = 'Checking whether the deck is finished.';
      if (!asking && !busy && !odd && !late && !hold && (!bad.length || !pilot.on)) {
        const was = pilot.on;
        last = pilot.step(v, time);
        if (last.action) carryOut(last.action, now.reading, v, now.state, time, now);
        if (was && !last.on) why = last.why;
      }
      return { on: pilot.on, why, did, wait, rules: list, ready: !bad.length, blocked: bad.length ? bad[0].stop : '', tally: last ? last.tally : { rounds: 0, net: 0, moves: 0 } };
    }

    return {
      step, stop,
      start(now, { hands, loss, bet, follow = false, more = false, ahead = false, win = 0, lose = 0 }) { // win, lose: stop after so many chips since this start, 0 for no such limit. follow: bet what is advised for each hand. more: bet more when behind. ahead: also when ahead, at about even odds
        const bad = rules(now).find((r) => !r.ok);
        if (bad) { why = bad.stop; return false; }
        pilot.set.maxRounds = Math.max(1, Math.min(MOST.hands, Math.round(hands) || 25));
        pilot.set.stopLoss = Math.max(1, Math.min(MOST.loss, Math.round(loss) || 10));
        pilot.set.betAmount = Math.max(1000, Math.min(10000, Math.round(Number(bet) / 500) * 500 || 1000)); advised = !!follow; raise = !!more; risk = !!ahead; run = 0; first = null; goal = win > 0 ? win : null; floor = lose > 0 ? lose : null; base = null; buy = null; broke = null;
        insurance = null; broken = {}; blind = null; bets = {}; made = null; why = ''; did = ''; settling = null; placed = null; tapped = false;
        pilot.start();
        return true;
      },
      // A result that could not be read counts as a loss, so the limit can only stop too early.
      finished(record) {
        bets = {}; settling = null;
        const won = record.hands.reduce((a, h) => a + (h.net === null || h.net === undefined ? (h.doubled ? -2 : -1) : h.net), 0);
        const paid = typeof record.profit === 'number' ? record.profit : pilot.on ? won * (placed || base || 1000) : 0;
        net += paid;
        if (record.start !== undefined) { counted.set(record.start, paid); if (counted.size > 20) counted.delete(counted.keys().next().value); }
        if (typeof record.profit === 'number' && typeof record.balance === 'number') {
          catchUp(record.balance - record.profit); // what there was before this hand
          unclear.clear(); ledger = record.balance;
        } else if (record.start !== undefined) unclear.set(record.start, record.bet || placed || base || 1000);
        if (!pilot.on) return;
        run += paid; if (first === null && record.start !== undefined) first = record.start;
        // The chips tell what was really bet. A tap that did not count must not be repeated all evening.
        if (placed && typeof record.bet === 'number' && record.bet !== placed) stop(`I meant to bet ${placed.toLocaleString('en-US')} chips, but the game took ${record.bet.toLocaleString('en-US')}. Please check the chip buttons.`);
        // A raised bet counts as several, so raising never stretches your loss limit.
        pilot.finished(placed && base ? (won * placed) / base : won);
        if (pilot.on) limits();
      },
      // The chips showed later what a hand really paid.
      paid(start, profit) {
        if (typeof profit !== 'number' || !counted.has(start)) return;
        const change = profit - counted.get(start);
        net += change; counted.set(start, profit);
        if (ledger !== null) ledger += unclear.has(start) ? profit : change;
        unclear.delete(start);
        if (pilot.on && first !== null && start >= first) { run += change; limits(); }
      },
      within,
      get run() { return run; },
      get net() { return net; },
      set net(chips) { net = chips; counted.clear(); forgetChips(); },
      get rounds() { return pilot.on ? pilot.tally.rounds : 0; },
      get on() { return pilot.on; },
    };
  }

  // ---------- aiming ----------

  const TARGETS = [[0.3, 0.35], [0.7, 0.35], [0.3, 0.7], [0.7, 0.7]]; // places on the iPad, as parts of its screen

  /*
   * pairs: [{ seen: [x, y] in table units, sent: [x, y] on the iPad }], at least four.
   * Returns what turns a place on the table into a place on the iPad, or null when the clicks
   * do not agree with each other. Works for a turned or mirrored screen too.
   */
  function solveAim(pairs) {
    if (pairs.length < 4) return null;
    const rows = pairs.map((p) => [p.seen[0] / 1000, p.seen[1] / 1000, 1]);
    const A = [0, 1, 2].map((i) => [0, 1, 2].map((j) => rows.reduce((s, r) => s + r[i] * r[j], 0)));
    const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(A);
    if (Math.abs(D) < 1e-4) return null;
    const fit = [0, 1].map((k) => { const b = [0, 1, 2].map((i) => rows.reduce((s, r, n) => s + r[i] * pairs[n].sent[k], 0)); return [0, 1, 2].map((c) => det(A.map((row, i) => row.map((v, j) => (j === c ? b[i] : v)))) / D); });
    const aim = { x: fit[0], y: fit[1] };
    const off = Math.max(...pairs.map((p) => { const q = aimAt(aim, ...p.seen); return Math.hypot(q[0] - p.sent[0], q[1] - p.sent[1]); }));
    return off < 0.02 ? aim : null;
  }
  const aimAt = (aim, x, y) => [aim.x, aim.y].map((f) => (f[0] * x) / 1000 + (f[1] * y) / 1000 + f[2]);

  // The aim on a 4:3 iPad, from full screenshots of the game: the table starts at 444, 27.32 of 2752 x 2064
  // and one table unit is 1.864 wide. Only a first guess: the person has to confirm it.
  const USUAL = { x: [1864 / 2752, 0, 444 / 2752], y: [0, 1864 / 2064, 27.32 / 2064] };

  // ---------- tapping by hand ----------

  const KEYS = { s: 'stand', h: 'hit', d: 'double', p: 'split' };
  const NAMES = { stand: 'Stand', hit: 'Hit', double: 'Double', split: 'Split' };

  /*
   * One click or key by the person becomes one tap on the iPad. It never chooses, queues or repeats
   * anything, so it is no way round the rules above. `press([x, y])` returns a promise.
   * click() and key() answer { why } when nothing was sent, or { spot, done }: where the tap goes in
   * the picture, and a promise with '' or what went wrong.
   */
  function createTapper({ press, buttons }) {
    let place = null, busy = null, clear = null;
    const size = (f) => `${f.width}x${f.height}`;
    function tap(aim, x, y) {
      if (!place) return { why: 'I need to see the table and its buttons first. After that a click works on every screen of the game.' };
      if (busy) return { why: 'One tap at a time: that one was not sent.' };
      const [u, v] = aimAt(aim, (x - place.x) / place.k, (y - place.y) / place.k);
      if (![u, v].every((n) => n > -0.01 && n < 1.01)) return { why: 'That is beside the iPad’s screen, so nothing was sent.' };
      const done = busy = Promise.resolve().then(() => press([u, v].map((n) => Math.min(1, Math.max(0, n))))).then(() => '', (e) => `I can’t be sure that tap arrived (${e.message.replace(/\.$/, '')}). Look at the iPad before you tap again.`);
      done.then(() => { busy = null; });
      return { spot: [x, y], done };
    }
    return {
      // Once per picture. Only a table whose buttons can be read is surely in the right place. That place
      // stays good while the game shows something else, until the picture changes size.
      see({ at, frame, reading, time = 0 }) {
        if (reading && reading.stage) clear = { reading, time };
        if (place && place.size !== size(frame)) place = null;
        if (at && !at.zoom && reading && reading.stage) place = { x: at.x, y: at.y, k: at.k, size: size(frame) };
      },
      forget() { place = clear = null; },
      idle: () => busy || Promise.resolve(),
      click: tap,
      key(aim, letter, reading, time = 0) {
        const button = KEYS[letter.toLowerCase()];
        if (!button) return null;
        // One unclear picture must not swallow a key, so the last clear one counts for a second.
        if (reading && !reading.stage && clear && time - clear.time < 1000) reading = clear.reading;
        if (!reading || reading.stage !== 'play') return { why: 'S, H, D and P work while the game shows Stand, Hit, Double and Split. Click the picture for anything else.' };
        if (!reading.buttons || !reading.buttons[button]) return { why: `${NAMES[button]} is not lit, so nothing was pressed.` };
        return place ? tap(aim, place.x + buttons[button][0] * place.k, place.y + buttons[button][1] * place.k) : tap(aim, 0, 0);
      },
    };
  }

  const api = { createPresser, raised, nextBet, EVEN, chipsFor, solveAim, aimAt, TARGETS, MOST, USUAL, createTapper };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Presser = api;
})(typeof self !== 'undefined' ? self : this);
