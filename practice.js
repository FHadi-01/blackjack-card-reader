/* The practice table: you or the autopilot play real random hands, and every one is measured. */
(function () {
  'use strict';
  const B = window.Blackjack, T = window.Tracker, O = window.Odds, G = window.Table, S = window.Analysis;
  const { el, store, load, rules, api, sign, pct, count, plural, ask, stamp, MOVES } = window.Shared;
  const C = window.Cockpit, $ = (id) => document.getElementById(id);
  const session = new Date().toISOString(), RULES = rules();

  let game, id = 0, state = null, edge = null, before = null, moves = [], busy = false, saved = false;
  let estimator = null, trouble = '', unsaved = [], saving = false;
  const mine = []; // this session's hands
  let pilot, last = null, chart = 0;

  for (const k of ['speed', 'mode', 'bets', 'rounds', 'loss']) { const v = load(`practice-${k}`); if (v !== null && [...$(k).options].some((o) => o.value === v)) $(k).value = v; }
  const turbo = () => $('speed').value === '0';
  const stage = window.Stage.createStage($('stage'), {
    print: [`Blackjack pays ${RULES.blackjackPays === 1.5 ? '3 to 2' : '1 to 1'}`, `Dealer must draw to 16 and stand on ${RULES.hitSoft17 ? 'hard 17' : 'all 17s'}`],
    onMove: (m) => !pilot.on && move(m), onDeal: () => !pilot.on && deal() });

  function newGame() {
    game = G.createGame({ T, rules: RULES, mode: $('mode').value });
    state = null; moves = []; id++; saved = true;
    stage.clear().then(() => stage.show(null));
    look();
  }
  const without = (ranks) => { const c = O.FULL.slice(); for (const r of ranks) c[T.value(r)]--; return c; };

  // The edge on the next hand, from the cards still in the deck.
  function look() {
    const counts = without(game.goneNext());
    edge = game.mode === 'fresh' && look.base !== undefined ? look.base : turbo() && estimator ? O.estimateEdge(estimator, counts) : O.preDeal(B, RULES, counts);
    if (game.mode === 'fresh') look.base = edge;
    before = { counts, count: O.count(counts).real };
  }

  const view = () => ({
    id, betting: !state || state.over, turn: !!state && state.turn, legal: state && state.legal, active: state && state.active, up: state && state.up.rank,
    split: !!state && state.split, hands: state ? state.hands.map((h) => ({ cards: h.cards.map((c) => c.rank), known: true, check: 'agrees' })) : [],
  });
  const others = (v, i) => v.hands.filter((_, k) => k !== i).flatMap((h) => h.cards);
  const advise = (v, i) => T.advise(B, RULES, { hand: v.hands[i].cards, up: v.up, others: others(v, i), seen: game.gone(), split: v.split });

  pilot = window.Autopilot.createAutopilot({ advise, bet: () => window.Autopilot.betFor($('bets').value, edge) });

  function begin(bet) {
    const hand = { edge, count: before.count, bet };
    state = game.deal(bet); id++; moves = []; saved = false;
    begin.info = hand; begin.at = Date.now();
    settle();
  }
  function note(m) { // what this move is worth, measured before the card falls
    const v = view(), i = state.active, a = advise(v, i);
    if (a.error || !(m in a.moves)) return;
    const best = Object.keys(a.moves).filter((x) => state.legal[x]).sort((x, y) => a.moves[y] - a.moves[x])[0];
    moves.push({ hand: v.hands[i].cards, up: v.up, move: m, best, cost: Math.max(0, a.moves[best] - a.moves[m]), expected: a.moves[m] });
  }
  function settle() { // save the hand once it is over
    if (!state.over || saved) return;
    saved = true;
    const rec = { id: `${stamp(begin.at)}-${id}`, start: begin.at, session, source: 'practice', deck: game.mode, auto: pilot.on, ...game.record(), ...begin.info, moves };
    mine.push(rec); unsaved.push(rec);
    pilot.finished(S.net(rec) * rec.bet);
    look();
    if (unsaved.length >= 400) flush();
  }
  async function flush() {
    if (saving || !unsaved.length) return;
    const batch = unsaved.splice(0, 1500);
    saving = true;
    try { await api('/api/practice', batch); trouble = ''; } catch (e) { unsaved = batch.concat(unsaved); trouble = `Not saved yet: ${e.message}. Is the reader window still open?`; }
    saving = false;
  }

  const extra = () => ({ left: game.left(), chances: odds().chances });
  // Odds for the hand in play, worked out once for each situation.
  function odds() {
    if (!state || state.over) return {};
    const key = JSON.stringify([id, state.active, state.hands.map((h) => h.cards)]);
    if (odds.key === key) return odds.value;
    const v = view(), i = state.active, a = advise(v, i), hand = v.hands[i].cards;
    const counts = without([...game.gone(), ...hand, ...others(v, i), v.up]);
    const d = a.error ? null : O.details(B, RULES, { counts, hand: hand.map(T.value), up: T.value(v.up), fromSplit: v.split });
    const best = a.moves && Object.keys(a.moves).filter((m) => state.legal[m]).sort((x, y) => a.moves[y] - a.moves[x])[0];
    odds.key = key;
    return (odds.value = { a, d, best, chances: (d && d.chances[best]) || null }); // a split has no single chance
  }

  async function run(change) {
    if (busy) return;
    busy = true;
    try {
      change();
      const events = game.events();
      if (turbo()) stage.snap(state, extra());
      else await stage.play(events, state, extra());
    } finally { busy = false; draw(); }
  }
  const deal = async (bet = 1) => {
    if (busy) return;
    busy = true;
    if (!turbo()) await stage.clear();
    busy = false;
    await run(() => begin(bet));
  };
  const move = (m) => { if (state && state.legal[m]) return run(() => { note(m); state = game.act(m); settle(); }); };

  // The autopilot's player for this table: presses the same buttons you would.
  const player = {
    async act(a) {
      if (!turbo()) { busy = true; await stage.press(a.kind === 'deal' ? 'deal' : a.move); busy = false; }
      return a.kind === 'deal' ? deal(a.bet) : move(a.move);
    },
  };

  function tick() {
    if (busy) return;
    if (pilot.on && turbo()) return race();
    stage.speed = Number($('speed').value) || 5;
    pilot.set.think = 700 / (Number($('speed').value) || 5); pilot.set.agree = 2;
    last = pilot.step(view(), performance.now());
    if (last.action) player.act(last.action);
    const now = JSON.stringify([last.phase, last.on, last.checks]);
    if (now !== tick.now) { tick.now = now; draw(); }
  }

  // As fast as possible: no animation, as many hands as fit in a frame. The same autopilot decides.
  function race() {
    const until = performance.now() + 24;
    pilot.set.think = 0; pilot.set.agree = 1;
    let clock = performance.now();
    while (performance.now() < until && pilot.on) {
      last = pilot.step(view(), (clock += 1));
      if (!last.action) break;
      if (last.action.kind === 'deal') begin(last.action.bet);
      else { note(last.action.move); state = game.act(last.action.move); settle(); }
      game.events();
    }
    if (performance.now() - (race.drawn || 0) > 180 || !pilot.on) { race.drawn = performance.now(); stage.snap(state, extra()); draw(); }
  }

  // ---------- drawing ----------

  function status() {
    if (trouble) return [trouble, 'bad'];
    if (pilot.on) {
      const t = pilot.on && last ? last.tally : { rounds: 0, net: 0 };
      return [`Autopilot is playing. ${plural(t.rounds, 'hand')}, ${sign(t.net, 1)} bets.`, 'good'];
    }
    if (last && last.why) return [last.why, ''];
    return [!state ? 'Press Deal to play yourself, or let the autopilot play.' : state.over ? 'Press Deal for the next hand.' : 'Your move.', ''];
  }

  function panel() {
    const o = odds(), out = [];
    $('panel').dataset.move = state && !state.over && o.a && !o.a.error ? o.best : ''; // the page gives each move its own colour
    if (!state) out.push(el('p', { class: 'call' }, 'Ready'), el('p', { class: 'sub' }, 'Deal a hand to see the best move and the chances of every choice.'));
    else if (state.over) {
      const r = mine[mine.length - 1], net = r ? S.net(r) * r.bet : 0, slip = r ? r.moves.filter((m) => m.cost > 1e-9) : [];
      out.push(el('p', { class: `call ${net > 0 ? 'won' : net < 0 ? 'lost' : ''}` }, net === 0 ? 'Even' : `${sign(net, 1)} bet${Math.abs(net) === 1 ? '' : 's'}`),
        el('p', { class: 'sub' }, slip.length ? slip.map((m) => `${m.hand.join(' ')} against ${m.up}: ${MOVES[m.best].toLowerCase()} was better by ${m.cost.toFixed(3)}.`).join(' ') : r && r.moves.length ? 'Every move was the best one.' : 'Settled before anyone could move.'));
    } else if (o.a && !o.a.error) {
      const h = state.hands[state.active];
      out.push(state.split ? el('p', { class: 'name' }, `Hand ${state.active + 1} of ${state.hands.length}`) : null,
        el('p', { class: 'call', id: 'call' }, MOVES[o.best]), el('p', { class: 'sub' }, `${h.total} against ${state.up.value === 10 ? 'a ten' : state.up.rank === 'A' ? 'an ace' : `a ${state.up.rank}`}.`),
        C.moves(o.a, o.d, state.legal));
      if (o.d) out.push(el('h2', {}, 'Where the dealer will finish'), C.dealer(o.d), el('p', { class: 'fact' }, el('strong', {}, pct(o.d.bust, 0)), ' chance the next card busts you'));
    }
    if (last) out.push(el('h2', {}, 'What the autopilot needs'), C.checks(state && !state.over ? last.checks : last.checks.map((c) => ({ ...c, ok: false }))));
    $('panel').replaceChildren(...out.filter(Boolean));
  }

  function shoe() {
    const counts = without(game.goneNext()), n = counts.reduce((a, b) => a + b, 0), c = O.count(counts);
    $('shoe').replaceChildren(
      el('h2', {}, `Cards left for the next hand: ${n}`),
      el('div', { class: 'left-bars' }, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => el('div', {}, el('span', { class: 'n' }, String(counts[v])), el('span', { class: 'col' }, el('i', { style: { height: `${(100 * counts[v]) / O.FULL[v]}%` } })), el('span', { class: 't' }, v === 1 ? 'A' : v === 10 ? '10–K' : String(v))))),
      el('dl', { class: 'pair' }, el('div', {}, el('dt', {}, 'Your edge next hand'), el('dd', { id: 'edge' }, `${sign(100 * edge, 2)}%`)), el('div', {}, el('dt', {}, 'Card count'), el('dd', {}, sign(c.real, 1), el('small', {}, ' per deck')))));
  }
  function result() {
    const now = performance.now();
    if (pilot.on && turbo() && now - chart < 900) return; // the chart is the slow part
    chart = now;
    if (!mine.length) { $('session').replaceChildren(el('h2', {}, 'This session'), el('p', { class: 'sub' }, 'Your result appears here after the first hand.')); return; }
    const a = S.analyse(mine, null);
    $('session').replaceChildren(el('h2', {}, `This session: ${plural(a.rounds, 'hand')}`), window.Charts.line(S.thin(a.path, 240), { label: `Result over ${a.rounds} hands: ${sign(a.total, 1)} bets`, format: (v) => sign(v, 1), height: 230, table: false }), el('a', { href: '/analysis?source=practice' }, 'See the full analysis'));
  }
  function draw() {
    const [text, tone] = status();
    $('status').textContent = text; $('status').className = `status ${tone}`;
    $('auto').textContent = pilot.on ? 'Stop autopilot' : 'Start autopilot';
    $('mode').disabled = pilot.on;
    panel(); shoe(); result();
    if (!pilot.on || turbo()) stage.hideCursor();
  }

  // ---------- start ----------

  $('auto').addEventListener('click', () => {
    if (pilot.on) { pilot.stop(); flush(); } else { pilot.set.maxRounds = Number($('rounds').value); pilot.set.stopLoss = Number($('loss').value); pilot.start(); }
    last = pilot.step(view(), performance.now() - 1e6);
    draw(); if (!pilot.on) result();
  });
  $('controls').addEventListener('submit', (e) => e.preventDefault());
  for (const k of ['speed', 'mode', 'bets', 'rounds', 'loss']) $(k).addEventListener('change', () => {
    store(`practice-${k}`, $(k).value);
    pilot.set.maxRounds = Number($('rounds').value); pilot.set.stopLoss = Number($('loss').value);
    if (k === 'mode' && !busy) { newGame(); draw(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /SELECT|INPUT|BUTTON|A/.test(e.target.tagName)) return;
    const m = { s: 'stand', h: 'hit', d: 'double', p: 'split' }[e.key.toLowerCase()];
    if (pilot.on) return;
    if (m) move(m); else if (e.key === 'Enter' && (!state || state.over)) deal();
  });
  addEventListener('pagehide', () => { if (unsaved.length) navigator.sendBeacon('/api/practice', new Blob([JSON.stringify(unsaved)], { type: 'application/json' })); });
  setInterval(flush, 2000);
  ask({ type: 'estimator', rules: RULES }).then((e) => { estimator = e; }).catch((e) => { trouble = `Could not work out quick odds: ${e.message}`; draw(); });
  newGame(); last = pilot.step(view(), 0); draw();
  (function loop() { tick(); requestAnimationFrame(loop); })();
  window.practiceInfo = () => ({ hands: mine.length, count: count(mine.length), on: pilot.on });
})();
