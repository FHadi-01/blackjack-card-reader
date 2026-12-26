/*
 * Checks engine.js against random play.
 *
 *   node simulate.js           full run, writes TEST_RESULTS.md
 *   node simulate.js --quick   smaller run for automatic checks, writes nothing
 *   --part=situations | fresh | carry     run one part only, writes nothing
 *   --workers=N                           use N processor threads
 *
 * The simulator has its own shuffling, dealing and scoring. It asks the engine
 * only which move to make, never what the move is worth.
 * Exits with code 1 if the results disagree by more than chance explains.
 */
'use strict';
const { Worker, isMainThread, parentPort } = require('worker_threads');
const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('./engine.js');

const QUICK = process.argv.includes('--quick');
const option = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').split('=')[1];
const PART = option('part');
if (PART && !['situations', 'fresh', 'carry'].includes(PART)) throw new Error('Unknown part: ' + PART);
const wants = (part) => !PART || PART === part;
const ROUNDS = QUICK ? 200000 : 4000000;      // per situation and move
const SHOE_ROUNDS = QUICK ? 16000 : 200000;   // rounds in the carry-over test
const FRESH_ROUNDS = QUICK ? 1600000 : 16000000;
const LIMIT = 4.5; // standard errors; about a 1 in 1,000 false alarm over the whole run

// ---------- independent game code ----------

function rng(seed) { // sfc32
  let a = seed | 0, b = 0x9e3779b9 | 0, c = 0x243f6a88 | 0, d = 1;
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 20; i++) next();
  return next;
}

class Shoe {
  constructor(cards, rand) { this.cards = cards; this.rand = rand; this.pos = 0; }
  reset() { this.pos = 0; }
  draw() { // random card from those not yet dealt
    const a = this.cards, i = this.pos, j = i + Math.floor(this.rand() * (a.length - i));
    const x = a[j]; a[j] = a[i]; a[i] = x;
    this.pos++;
    return x;
  }
}

function score(cards) {
  let sum = 0, aces = 0;
  for (const x of cards) { if (x === 1) { aces++; sum += 11; } else sum += x; }
  while (sum > 21 && aces > 0) { sum -= 10; aces--; }
  return { sum, soft: aces > 0 };
}
const isBlackjack = (cards) => cards.length === 2 && score(cards).sum === 21;

function dealerPlays(cards, shoe, hitSoft17) {
  for (;;) {
    const s = score(cards);
    if (s.sum > 17 || (s.sum === 17 && !(s.soft && hitSoft17))) return s.sum;
    cards.push(shoe.draw());
  }
}
function settle(playerSum, dealerSum, dealerBJ) {
  if (playerSum > 21) return -1;
  if (dealerBJ) return -1;
  if (dealerSum > 21 || playerSum > dealerSum) return 1;
  return playerSum === dealerSum ? 0 : -1;
}

// ---------- engine used only for decisions ----------

const sumOf = (a) => a.reduce((x, y) => x + y, 0);
function keepHitting(cards, base, h, shoe) { // hit until the engine's plan says stand
  let hard = sumOf(cards), ace = cards.includes(1), key = 0;
  for (let i = base; i < cards.length; i++) key += B.POW[cards[i]];
  while (hard < 21 && !h.stands(hard, ace, key)) {
    const v = shoe.draw();
    cards.push(v);
    hard += v; ace = ace || v === 1; key += B.POW[v];
  }
}

function shoeFrom(counts) {
  const cards = [];
  for (let v = 1; v <= 10; v++) for (let i = 0; i < counts[v]; i++) cards.push(v);
  return cards;
}

// One situation, one move, many rounds.
function runSituation({ q, move, rounds, seed }) {
  const rand = rng(seed);
  const rules = { ...B.DEFAULT_RULES, ...q.rules };
  const shoe = new Shoe(shoeFrom(q.counts), rand);
  const solver = B.createSolver(q.counts, q.up, rules);
  const hard = sumOf(q.hand), ace = q.hand.includes(1);
  let h, sp;
  if (move === 'hit') { h = solver.hands(); h.hit(hard, ace, 0); }
  if (move === 'split') sp = solver.splitHand(q.hand[0], 0);
  const p = q.hand[0];
  const natural = isBlackjack(q.hand) && !q.fromSplit;
  let win = 0, draw = 0, lose = 0, total = 0, squares = 0;

  for (let r = 0; r < rounds; r++) {
    let hole;
    do { shoe.reset(); hole = shoe.draw(); }
    while (rules.dealerPeeks && !natural && isBlackjack([q.up, hole]));
    const dealer = [q.up, hole];
    const dealerBJ = isBlackjack(dealer);
    let result;
    if (move === 'stand') {
      const d = dealerPlays(dealer, shoe, rules.hitSoft17);
      if (natural) result = dealerBJ ? 0 : rules.blackjackPays;
      else result = settle(score(q.hand).sum, d, dealerBJ);
      if (result > 0) win++; else if (result < 0) lose++; else draw++;
    } else if (move === 'hit' || move === 'double') {
      const cards = q.hand.concat(shoe.draw());
      if (move === 'hit') keepHitting(cards, q.hand.length, h, shoe);
      const mine = score(cards).sum;
      const d = dealerPlays(dealer, shoe, rules.hitSoft17);
      result = settle(mine, d, dealerBJ) * (move === 'double' ? 2 : 1);
    } else {
      const done = [];
      let open = 2, spare = p === 1 ? 0 : q.spare || 0;
      while (open > 0) {
        const cards = [p, shoe.draw()];
        if (cards[1] === p && spare > 0) { spare--; open++; continue; }
        open--;
        let stake = 1;
        if (!sp.oneCard) {
          if (sp.doubles[cards[1]]) { stake = 2; cards.push(shoe.draw()); }
          else keepHitting(cards, 1, sp.h, shoe);
        }
        done.push([score(cards).sum, stake]);
      }
      const d = dealerPlays(dealer, shoe, rules.hitSoft17);
      result = 0;
      for (const [mine, stake] of done) result += stake * settle(mine, d, dealerBJ);
    }
    total += result; squares += result * result;
  }
  return { win, draw, lose, total, squares, rounds };
}

const caches = {}; // decisions from a full shoe, shared by batches in one worker

// Whole rounds, playing the engine's best move. The engine is asked again after
// every card, as a person using the page would do.
function runRounds({ rounds, seed, carry, rules: given }) {
  const rand = rng(seed);
  const rules = { ...B.DEFAULT_RULES, ...given };
  const full = [0, 24, 24, 24, 24, 24, 24, 24, 24, 24, 96];
  const shoe = new Shoe(shoeFrom(full), rand);
  const counts = full.slice();
  const id = JSON.stringify(rules);
  const cache = caches[id] || (caches[id] = new Map());
  const ask = (hand, up, extra) => {
    const q = { counts, hand, up, rules, pair: hand.length === 2 && hand[0] === hand[1], spare: 0, ...extra };
    if (carry) return B.evaluate(q);
    const key = up + '|' + (extra.fromSplit ? 's' + extra.other : '') + '|' + hand.slice().sort().join();
    let r = cache.get(key);
    if (!r) cache.set(key, (r = B.evaluate(q)));
    return r;
  };
  let expected = 0, total = 0, squares = 0, gap = 0, gapSquares = 0;

  for (let r = 0; r < rounds; r++) {
    if (!carry || shoe.cards.length - shoe.pos < 80) {
      shoe.reset();
      for (let v = 1; v <= 10; v++) counts[v] = full[v];
    }
    const see = (v) => { counts[v]--; return v; };
    const hand = [see(shoe.draw()), see(shoe.draw())];
    const up = see(shoe.draw());
    const dealer = [up, shoe.draw()];
    const dealerBJ = isBlackjack(dealer);
    let result, guess;

    if (isBlackjack(hand)) {
      guess = ask(hand, up, {}).moves.stand;
      result = dealerBJ ? 0 : rules.blackjackPays;
    } else if (dealerBJ && rules.dealerPeeks) {
      guess = null; // round ends before there is a choice to predict
      result = -1;
    } else {
      const first = ask(hand, up, {});
      guess = first.moves[first.best];
      const done = [];
      const playOn = (cards, extra) => {
        for (;;) {
          const s = score(cards).sum;
          if (s >= 21) return [s, 1];
          const m = ask(cards, up, { ...extra, pair: extra.fromSplit ? false : cards.length === 2 && cards[0] === cards[1] }).best;
          if (m === 'stand') return [s, 1];
          cards.push(see(shoe.draw()));
          if (m === 'double') return [score(cards).sum, 2];
        }
      };
      if (first.best === 'split') {
        const p = hand[0], other = [];
        for (let k = 0; k < 2; k++) {
          const cards = [p, see(shoe.draw())];
          done.push(playOn(cards, { fromSplit: true, other: other.join() }));
          other.push(...cards.slice().sort(), 0);
        }
      } else done.push(playOn(hand, {}));
      const d = dealerPlays(dealer, shoe, rules.hitSoft17);
      result = 0;
      for (const [mine, stake] of done) result += stake * settle(mine, d, dealerBJ);
    }
    if (carry) for (let i = 1; i < dealer.length; i++) counts[dealer[i]]--;
    else for (let v = 1; v <= 10; v++) counts[v] = full[v];
    total += result; squares += result * result;
    if (guess !== null) {
      expected += guess;
      const g = result - guess;
      gap += g; gapSquares += g * g;
    }
  }
  return { rounds, expected, total, squares, gap, gapSquares };
}

// Exact value of a whole round from a full shoe.
function wholeGame({ up, rules: given }) {
  const rules = { ...B.DEFAULT_RULES, ...given };
  const c = [0, 24, 24, 24, 24, 24, 24, 24, 24, 24, 96];
  let ev = 0;
  const pUp = c[up] / 312; c[up]--;
  for (let a = 1; a <= 10; a++) for (let b = a; b <= 10; b++) {
    const p = pUp * (a === b ? (c[a] * (c[a] - 1)) : 2 * c[a] * c[b]) / (311 * 310);
    c[a]--; c[b]--;
    const r = B.evaluate({ counts: c, hand: [a, b], up, rules, pair: a === b });
    const m = r.moves[r.best];
    const hole = up === 1 ? 10 : up === 10 ? 1 : 0;
    const pBJ = !r.natural && rules.dealerPeeks && hole ? c[hole] / 309 : 0;
    ev += p * (pBJ * -1 + (1 - pBJ) * m);
    c[a]++; c[b]++;
  }
  return ev;
}

if (!isMainThread) {
  const jobs = { situation: runSituation, rounds: runRounds, whole: wholeGame };
  parentPort.on('message', (j) => parentPort.postMessage({ id: j.id, r: jobs[j.kind](j.arg) }));
} else {
  main().catch((e) => { console.error(e); process.exit(1); });
}

// ---------- test plan and report ----------

function situations() {
  const FULL = [0, 24, 24, 24, 24, 24, 24, 24, 24, 24, 96];
  const LOW_GONE = [0, 20, 6, 5, 5, 4, 6, 15, 18, 17, 70];   // rich in tens and aces
  const TENS_GONE = [0, 5, 18, 17, 19, 18, 16, 14, 13, 12, 24]; // few tens and aces
  const SMALL = [0, 4, 5, 3, 6, 5, 4, 5, 3, 6, 19];           // 60 cards left
  const list = [];
  const add = (name, hand, up, o = {}) => {
    const counts = (o.shoe || FULL).slice();
    hand.concat(up).forEach((v) => counts[v]--);
    const q = { counts, hand, up, rules: o.rules || {}, fromSplit: !!o.fromSplit,
      pair: hand.length === 2 && hand[0] === hand[1] && !o.fromSplit, spare: o.spare || 0,
      matching: o.matching === undefined ? counts[hand[0]] : o.matching };
    list.push({ name, q });
  };
  const n = (v) => (v === 1 ? 'A' : String(v));
  const d = (hand, up, o, tag) => add(`${hand.map(n).join('+')} vs ${n(up)}${tag ? ', ' + tag : ''}`, hand, up, o);
  d([10, 6], 10); d([10, 2], 3); d([5, 6], 6); d([5, 4], 2); d([1, 7], 9); d([1, 6], 4);
  d([10, 10], 5); d([8, 8], 10); d([1, 1], 6); d([9, 9], 7); d([2, 2], 1); d([1, 10], 1);
  d([4, 3, 5], 2); d([1, 2, 3], 1);
  d([10, 6], 10, { shoe: LOW_GONE }, 'low cards gone'); d([1, 1], 1, { shoe: LOW_GONE }, 'low cards gone');
  d([6, 4], 10, { shoe: LOW_GONE }, 'low cards gone');
  d([10, 3], 2, { shoe: TENS_GONE }, 'tens gone'); d([7, 7], 8, { shoe: TENS_GONE }, 'tens gone');
  d([5, 6], 1, { shoe: SMALL }, '60 cards left'); d([8, 8], 6, { shoe: SMALL }, '60 cards left');
  d([1, 7], 1, { rules: { hitSoft17: true } }, 'dealer hits soft 17');
  d([1, 1], 6, { rules: { hitSoft17: true, splitAcesOneCard: false } }, 'soft 17 hit, split aces play on');
  d([8, 8], 10, { rules: { dealerPeeks: false } }, 'no blackjack check');
  d([5, 6], 1, { rules: { dealerPeeks: false } }, 'no blackjack check');
  d([4, 4], 5, { rules: { doubleAfterSplit: false } }, 'no double after split');
  d([5, 5], 6, { rules: { doubleOn: '10-11' } }, 'double 10-11 only');
  d([1, 10], 10, { rules: { blackjackPays: 1 } }, 'blackjack pays 1:1');
  d([1, 10], 9, { fromSplit: true, rules: { splitAcesOneCard: false } }, 'after a split');
  d([8, 8], 6, { spare: 2, rules: { maxHands: 4 } }, 'up to 4 hands');
  return list;
}

async function main() {
  const started = Date.now();
  const workers = Array.from({ length: Number(option('workers')) || Math.max(1, os.cpus().length - 1) }, () => new Worker(__filename));
  const pending = new Map(), queue = [], idle = [...workers];
  let nextId = 0;
  const pump = () => {
    while (idle.length && queue.length) {
      const w = idle.pop(), j = queue.shift();
      w.current = j.id;
      w.postMessage(j);
    }
  };
  const fail = (e) => { console.error(e); process.exit(1); };
  for (const w of workers) {
    w.on('message', ({ id, r }) => { pending.get(id)(r); pending.delete(id); idle.push(w); pump(); });
    w.on('error', fail);
  }
  const run = (kind, arg) => new Promise((ok) => {
    const id = nextId++;
    pending.set(id, ok); queue.push({ id, kind, arg }); pump();
  });
  let seed = 20261225;
  const many = async (kind, arg, rounds, parts) => {
    const rs = await Promise.all(Array.from({ length: parts }, () => run(kind, { ...arg, rounds: rounds / parts, seed: seed++ })));
    const sum = {};
    for (const r of rs) for (const k in r) sum[k] = (sum[k] || 0) + r[k];
    return sum;
  };

  // 1. Fixed situations
  const rows = [], chances = [];
  const testSituations = () => Promise.all(situations().map(async ({ name, q }, order) => {
    const calc = B.evaluate(q);
    await Promise.all(Object.keys(calc.moves).map(async (move, k) => {
      const r = await many('situation', { q, move }, ROUNDS, QUICK ? 1 : 4);
      const mean = r.total / r.rounds;
      const se = Math.sqrt(Math.max(r.squares / r.rounds - mean * mean, 1e-12) / r.rounds);
      rows.push({ order: order * 10 + k, name, move, calc: calc.moves[move], sim: mean, se,
        estimate: move === 'split' && q.spare > 0 });
      if (move === 'stand') for (const o of ['win', 'draw', 'lose']) {
        const p = calc.stand[o];
        chances.push({ order: order * 10 + chances.length / 1e6, name, move: o, calc: p, sim: r[o] / r.rounds,
          se: Math.sqrt(Math.max(p * (1 - p), 1e-12) / r.rounds) });
      }
    }));
  }));
  if (wants('situations')) await testSituations();
  rows.sort((a, b) => a.order - b.order);
  chances.sort((a, b) => a.order - b.order);

  const extra = [];
  let dealt = rows.length * ROUNDS;

  // 2. Whole game, reshuffled every hand
  if (wants('fresh')) {
    const [parts, t] = await Promise.all([
      Promise.all([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((up) => run('whole', { up, rules: {} }))),
      many('rounds', { carry: false }, FRESH_ROUNDS, 16),
    ]);
    const sim = t.total / t.rounds;
    extra.push({ name: 'Reshuffled every hand', calc: parts.reduce((a, b) => a + b, 0), sim,
      se: Math.sqrt((t.squares / t.rounds - sim * sim) / t.rounds) });
    dealt += FRESH_ROUNDS;
  }

  // 3. Whole game, deck carries over: prediction before each hand's first move vs what happened
  if (wants('carry')) {
    const t = await many('rounds', { carry: true }, SHOE_ROUNDS, 64);
    const gap = t.gap / t.rounds;
    extra.push({ name: 'Deck carries over', calc: (t.total - t.gap) / t.rounds, sim: t.total / t.rounds,
      se: Math.sqrt((t.gapSquares / t.rounds - gap * gap) / t.rounds) });
    dealt += SHOE_ROUNDS;
  }
  workers.forEach((w) => w.terminate());

  const off = (r) => Math.abs(r.sim - r.calc) / r.se;
  // Splitting more than once is an estimate, so it may also miss by up to 0.01.
  const bad = (r) => (r.estimate ? Math.abs(r.sim - r.calc) > 0.01 + LIMIT * r.se : off(r) > LIMIT);
  const all = [...rows, ...chances, ...extra];
  const failed = all.filter(bad);
  const exact = [...rows.filter((r) => !r.estimate), ...chances];
  const within2 = exact.filter((r) => off(r) <= 1.96).length;
  const biggest = (a) => Math.max(...a.map((r) => Math.abs(r.sim - r.calc)));
  const f = (x) => (x < 0 ? '' : '+') + x.toFixed(4);
  const pc = (x) => (100 * x).toFixed(2) + '%';

  const md = [];
  md.push('# Calculated odds vs simulation', '');
  md.push(`${(dealt / 1e6).toFixed(1)} million random rounds, ${ROUNDS.toLocaleString('en-US')} for each situation and move. Made by \`node simulate.js\`.`, '');
  md.push(`- **Result: ${failed.length ? failed.length + ' mismatch(es)' : 'no mismatches'}** in ${all.length} comparisons.`);
  if (rows.length) md.push(`- Largest gap in an average result: ${biggest(rows).toFixed(4)} chips per 1 chip bet.`);
  if (rows.length) md.push(`- Largest gap in a win, draw or lose chance: ${(100 * biggest(chances)).toFixed(3)} percentage points.`);
  if (rows.length) md.push(`- ${within2} of ${exact.length} exact comparisons (${pc(within2 / exact.length)}) fall inside the 95% random-error range. About 95% should.`, '');
  md.push('"Random error" is the 95% range that luck alone would explain. A mismatch is a gap of more than ' + LIMIT + ' standard errors.', '');
  md.push('## Whole game, always playing the best move', '');
  md.push('| Mode | Calculated | Simulated | Gap | Random error |', '|---|---|---|---|---|');
  for (const r of extra) md.push(`| ${r.name} | ${pc(r.calc)} | ${pc(r.sim)} | ${pc(r.sim - r.calc)} | ±${pc(1.96 * r.se)} |`);
  md.push('', 'Average result per round as a share of the starting bet, with the default rules. The carry-over row shuffles when fewer than 80 cards are left.', '');
  md.push('## Average result of each move', '');
  md.push('| Situation | Move | Calculated | Simulated | Gap | Random error | |', '|---|---|---|---|---|---|---|');
  for (const r of rows) md.push(`| ${r.name} | ${r.move} | ${f(r.calc)} | ${f(r.sim)} | ${f(r.sim - r.calc)} | ±${(1.96 * r.se).toFixed(4)} | ${bad(r) ? 'MISMATCH' : r.estimate ? 'estimate' : 'ok'} |`);
  md.push('', '## Chances if you stand', '');
  md.push('| Situation | Outcome | Calculated | Simulated | Random error | |', '|---|---|---|---|---|---|');
  for (const r of chances) md.push(`| ${r.name} | ${r.move} | ${pc(r.calc)} | ${pc(r.sim)} | ±${pc(1.96 * r.se)} | ${bad(r) ? 'MISMATCH' : 'ok'} |`);
  md.push('');
  const text = md.join('\n');
  if (!QUICK && !PART) fs.writeFileSync(path.join(__dirname, 'TEST_RESULTS.md'), text);
  console.log(md.slice(0, 20).join('\n'));
  if (failed.length) console.log('MISMATCHES\n' + failed.map((r) => JSON.stringify(r)).join('\n'));
  console.log(`\n${((Date.now() - started) / 1000).toFixed(0)} s`);
  process.exit(failed.length ? 1 : 0);
}
