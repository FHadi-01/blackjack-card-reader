/*
 * Lets the autopilot press the real buttons, one safe press at a time. No screen or Bluetooth
 * code here: `press(button)` is given from outside and returns a promise.
 *
 * It presses only while all of this is true in the current picture:
 *   - the iPad is connected and the aim has been set
 *   - both other seats are free
 *   - no tournament panel is showing, because those hands count against other people
 *   - the words on the buttons are the expected ones, and the button to press is lit
 * Every run has a limit on hands and on losses.
 */
(function (root) {
  'use strict';
  const MOST = { hands: 200, loss: 50 };
  const GRACE = { link: 10000, seats: 1500 }; // how long a check may fail before it stops for good, in ms
  const BLIND = 5000; // how long the buttons may be unreadable before it says so

  function createPresser({ createAutopilot, advise, press, settings = {} }) {
    const pilot = createAutopilot({ advise, settings: { think: 700, agree: 4, patience: 5000, tries: 2, ...settings } });
    let broken = {}, blind = null, busy = false, repeated = false, why = '', did = '', last = null, wait = '';

    const rules = (now) => [
      { id: 'link', text: 'iPad connected', ok: now.connected, grace: GRACE.link, stop: 'The iPad disconnected.' },
      { id: 'aim', text: 'Aim set', ok: now.aimed, grace: 0, stop: 'The aim is missing.' },
      { id: 'alone', text: 'Nobody else at the table', ok: !!now.reading && now.reading.alone === true, grace: GRACE.seats, stop: 'I can’t see that both other seats are free.' },
      { id: 'contest', text: 'No tournament', ok: !!now.reading && now.reading.contest === false, grace: GRACE.seats, stop: now.reading && now.reading.contest ? 'A tournament is showing. Those hands count against other people, so I don’t press.' : 'I can’t see whether this is a tournament.' },
    ];

    // What the autopilot gets to see. Anything unclear becomes "not your turn".
    function look({ reading, state, view }) {
      if (!reading) return null;
      const lit = reading.buttons || {}, playing = state && !state.dealerDone && !state.hands.some((h) => h.kind);
      if (reading.stage === 'bet' && !playing) {
        wait = lit.double || lit.hit ? '' : 'Place your first bet by hand. After that I repeat it.';
        return { id: `bet ${!!lit.hit} ${!!lit.double}`, betting: !!(lit.double || lit.hit), turn: false, legal: null, active: null, up: null, split: false, hands: [] };
      }
      wait = '';
      return view && (reading.stage === 'play' ? view : { ...view, turn: false });
    }

    function stop(reason) { if (pilot.on) pilot.stop(reason); why = reason; }

    function carryOut(action, reading) {
      const bet = action.kind === 'deal', lit = reading.buttons || {};
      // Before a hand the same places say Clear, Repeat, Double and Deal.
      const button = bet ? (lit.double ? 'double' : 'hit') : action.move;
      if (reading.stage !== (bet ? 'bet' : 'play') || !lit[button]) return;
      if (bet && button === 'hit') {
        if (repeated) return stop('I pressed Repeat, but Deal did not light up. Please place the bet yourself.');
        repeated = true;
      } else repeated = false;
      const word = bet ? (button === 'hit' ? 'Repeat' : 'Deal') : action.move[0].toUpperCase() + action.move.slice(1);
      busy = true;
      Promise.resolve().then(() => press(button)).then(() => { did = word; }, (e) => stop(`Could not press ${word}: ${e.message}`)).then(() => { busy = false; });
    }

    // now: { connected, aimed, reading, state, view }. Call once per picture.
    function step(now, time) {
      const list = rules(now), bad = list.filter((r) => !r.ok);
      for (const r of list) if (r.ok) delete broken[r.id]; else if (!(r.id in broken)) broken[r.id] = time;
      if (pilot.on) {
        const over = bad.find((r) => time - broken[r.id] >= r.grace);
        if (over) stop(over.stop);
      }
      const v = look(now);
      if (now.reading && !now.reading.stage) { if (blind === null) blind = time; } else blind = null;
      if (blind !== null && time - blind >= BLIND) wait = 'I can’t read the buttons. If the game is asking you something, answer it yourself.';
      if (!busy && (!bad.length || !pilot.on)) {
        const was = pilot.on;
        last = pilot.step(v, time);
        if (last.action) carryOut(last.action, now.reading);
        if (was && !last.on) why = last.why;
      }
      return { on: pilot.on, why, did, wait, rules: list, ready: !bad.length, blocked: bad.length ? bad[0].stop : '', tally: last ? last.tally : { rounds: 0, net: 0, moves: 0 } };
    }

    return {
      step, stop,
      start(now, { hands, loss }) {
        const bad = rules(now).find((r) => !r.ok);
        if (bad) { why = bad.stop; return false; }
        pilot.set.maxRounds = Math.max(1, Math.min(MOST.hands, Math.round(hands) || 25));
        pilot.set.stopLoss = Math.max(1, Math.min(MOST.loss, Math.round(loss) || 10));
        broken = {}; blind = null; repeated = false; why = ''; did = '';
        pilot.start();
        return true;
      },
      // A result that could not be read counts as a loss, so the limit can only stop too early.
      finished(record) { if (pilot.on) pilot.finished(record.hands.reduce((a, h) => a + (h.net === null || h.net === undefined ? (h.doubled ? -2 : -1) : h.net), 0)); },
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

  const api = { createPresser, solveAim, aimAt, TARGETS, MOST };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Presser = api;
})(typeof self !== 'undefined' ? self : this);
