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
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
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

// A shoe of cards with its own random numbers (sfc32). Typed arrays keep the
// inner loop free of memory allocation.
class Shoe {
  constructor(counts, seed) {
    const cards = [];
    for (let v = 1; v <= 10; v++) for (let i = 0; i < counts[v]; i++) cards.push(v);
    this.cards = Uint8Array.from(cards);
    this.pos = 0;
    this.state = Int32Array.of(seed, 0x9e3779b9, 0x243f6a88, 1);
    for (let i = 0; i < 20; i++) this.random();
  }
  reset() { this.pos = 0; }
  left() { return this.cards.length - this.pos; }
  random() { // 0 to 2^32 - 1
    const s = this.state, b = s[1], c = s[2], d = s[3];
    const t = (((s[0] + b) | 0) + d) | 0;
    s[3] = d + 1;
    s[0] = b ^ (b >>> 9);
    s[1] = c + (c << 3);
    s[2] = ((c << 21) | (c >>> 11)) + t;
    return t >>> 0;
  }
  draw() { // random card from those not yet dealt
    const a = this.cards, i = this.pos, j = i + ((this.random() * (a.length - i) * 2 ** -32) | 0);
    const x = a[j]; a[j] = a[i]; a[i] = x;
    this.pos = i + 1;
    return x;
  }
}

const totalOf = (hard, ace) => (ace && hard + 10 <= 21 ? hard + 10 : hard);
const handTotal = (cards) => totalOf(cards.reduce((x, y) => x + y, 0), cards.includes(1));
const isBlackjack = (x, y) => x + y === 11 && (x === 1 || y === 1); // ace and ten

function dealerPlays(up, hole, shoe, hitSoft17) {
  let hard = up + hole, ace = up === 1 || hole === 1;
  for (;;) {
    const sum = totalOf(hard, ace);
    if (sum > 17 || (sum === 17 && !(hitSoft17 && sum !== hard))) return sum;
    const v = shoe.draw();
    hard += v; ace = ace || v === 1;
  }
}
function settle(playerSum, dealerSum, dealerBJ) {
  if (playerSum > 21) return -1;
  if (dealerBJ) return -1;
  if (dealerSum > 21 || playerSum > dealerSum) return 1;
  return playerSum === dealerSum ? 0 : -1;
}

// ---------- engine used only for decisions ----------

// The engine's plan for a hand as a tree: one branch per card drawn. Each
// decision is looked up once, however many rounds reach it.
function planFrom(h) {
  const known = new Map();
  const make = (hard, ace, key) => {
    let at = known.get(key);
    if (!at) known.set(key, (at = { hard, ace, key, total: totalOf(hard, ace), stop: hard >= 21 || h.stands(hard, ace, key), next: new Array(11).fill(null) }));
    return at;
  };
  const after = (at, v) => at.next[v] || (at.next[v] = make(at.hard + v, at.ace || v === 1, at.key + B.POW[v]));
  const start = (hard, ace) => ({ hard, ace, key: 0, total: totalOf(hard, ace), stop: false, next: new Array(11).fill(null) });
  return { start, after };
}

// One situation, one move, many rounds.
function runSituation({ q, move, rounds, seed }) {
  const rules = { ...B.DEFAULT_RULES, ...q.rules };
  const shoe = new Shoe(q.counts, seed);
  const solver = B.createSolver(q.counts, q.up, rules);
  const { up } = q, p = q.hand[0], h17 = rules.hitSoft17;
  const hard = q.hand.reduce((x, y) => x + y, 0), ace = q.hand.includes(1), held = totalOf(hard, ace);
  let plan, root, sp;
  if (move === 'hit') { const h = solver.hands(); h.hit(hard, ace, 0); plan = planFrom(h); root = plan.start(hard, ace); }
  if (move === 'split') { sp = solver.splitHand(p, 0); plan = planFrom(sp.h); root = plan.start(p, p === 1); }
  const natural = q.hand.length === 2 && held === 21 && !q.fromSplit;
  const redeal = rules.dealerPeeks && !natural;
  const sums = [0, 0, 0, 0, 0, 0, 0, 0], stakes = [0, 0, 0, 0, 0, 0, 0, 0];
  let win = 0, draw = 0, lose = 0, total = 0, squares = 0;

  for (let r = 0; r < rounds; r++) {
    let hole;
    do { shoe.reset(); hole = shoe.draw(); } while (redeal && isBlackjack(up, hole));
    const dealerBJ = isBlackjack(up, hole);
    let result;
    if (move === 'stand') {
      const d = dealerPlays(up, hole, shoe, h17);
      if (natural) result = dealerBJ ? 0 : rules.blackjackPays;
      else result = settle(held, d, dealerBJ);
      if (result > 0) win++; else if (result < 0) lose++; else draw++;
    } else if (move === 'double') {
      const v = shoe.draw(), mine = totalOf(hard + v, ace || v === 1);
      result = 2 * settle(mine, dealerPlays(up, hole, shoe, h17), dealerBJ);
    } else if (move === 'hit') {
      let at = root;
      do { const v = shoe.draw(); at = at.next[v] || plan.after(at, v); } while (!at.stop);
      result = settle(at.total, dealerPlays(up, hole, shoe, h17), dealerBJ);
    } else {
      let open = 2, spare = p === 1 ? 0 : q.spare || 0, done = 0;
      while (open > 0) {
        const v = shoe.draw();
        if (v === p && spare > 0) { spare--; open++; continue; }
        open--;
        let at = root.next[v] || plan.after(root, v), stake = 1, sum = at.total;
        if (!sp.oneCard) {
          if (sp.doubles[v]) { stake = 2; const w = shoe.draw(); sum = totalOf(at.hard + w, at.ace || w === 1); }
          else { while (!at.stop) { const w = shoe.draw(); at = at.next[w] || plan.after(at, w); } sum = at.total; }
        }
        sums[done] = sum; stakes[done++] = stake;
      }
      const d = dealerPlays(up, hole, shoe, h17);
      result = 0;
      for (let i = 0; i < done; i++) result += stakes[i] * settle(sums[i], d, dealerBJ);
    }
    total += result; squares += result * result;
  }
  return { win, draw, lose, total, squares, rounds };
}

const caches = {}; // decisions from a full shoe, shared by batches in one worker

// The same decisions shared by all workers, so each is worked out about once
// rather than once per worker. Slots go from empty to being written to ready.
const SLOTS = 1 << 18, EMPTY = 0, WRITING = 1, READY = 2;
const newShared = () => new SharedArrayBuffer(SLOTS * 36);
const MOVES = ['stand', 'hit', 'double', 'split'];
const pool = isMainThread || !workerData ? null
  : { flag: new Int32Array(workerData, SLOTS * 32, SLOTS), num: new Float64Array(workerData, 0, SLOTS * 4) };
function shared(k1, k2, make) {
  if (!pool) return make();
  const { flag, num } = pool;
  let at = ((k1 % 4294967291) * 31 + (k2 % 4294967291) * 17) % SLOTS;
  for (let tries = 0; tries < 64; tries++, at = (at + 1) % SLOTS) {
    const state = Atomics.load(flag, at), n = at * 4;
    if (state === READY && num[n] === k1 && num[n + 1] === k2) return { best: MOVES[num[n + 3]], value: num[n + 2] };
    if (state !== EMPTY) continue;
    const r = make();
    if (Atomics.compareExchange(flag, at, EMPTY, WRITING) === EMPTY) {
      num[n] = k1; num[n + 1] = k2; num[n + 2] = r.value; num[n + 3] = MOVES.indexOf(r.best);
      Atomics.store(flag, at, READY);
    }
    return r;
  }
  return make();
}
const cardsKey = (cards) => cards.reduce((k, v) => k + B.POW[v], 0);

// Whole rounds, playing the engine's best move. The engine is asked again after
// every card, as a person using the page would do.
function runRounds({ rounds, seed, carry, rules: given }) {
  const rules = { ...B.DEFAULT_RULES, ...given };
  const full = [0, 24, 24, 24, 24, 24, 24, 24, 24, 24, 96];
  const shoe = new Shoe(full, seed);
  const counts = full.slice();
  const id = JSON.stringify(rules);
  const cache = caches[id] || (caches[id] = { known: new Map(), first: [] });

  // A decision: the engine's answer for these cards, and a branch per next card.
  // From a full shoe the answers repeat, so they are kept; after a split, `split`
  // says which card was split and which cards the hand before this one took.
  const decide = (cards, up, split) => {
    const made = () => {
      const sum = handTotal(cards), starting = !split && cards.length === 2;
      let move = 'stand', value = 0;
      if (sum < 21 || starting) {
        const ask = () => {
          const r = B.evaluate({ counts, hand: cards, up, rules, pair: starting && cards[0] === cards[1], spare: 0, fromSplit: !!split });
          return { best: r.best, value: r.moves[r.best] };
        };
        const r = carry || given ? ask() : shared(cardsKey(cards) * 121 + up * 11 + (split ? cards[0] : 0), split ? split.other : 0, ask);
        move = r.best; value = r.value;
      }
      return { sum, move, value, next: new Array(11).fill(null) };
    };
    if (carry) return made();
    const key = up + '|' + (split ? split.id : '') + '|' + cards.slice().sort().join();
    let at = cache.known.get(key);
    if (!at) cache.known.set(key, (at = made()));
    return at;
  };
  let expected = 0, total = 0, squares = 0, gap = 0, gapSquares = 0;
  const see = (v) => { counts[v]--; return v; };

  // Plays one hand to its end. Returns its total; `stake` is 2 after a double.
  let stake = 1;
  const playOn = (at, cards, up, split) => {
    stake = 1;
    for (;;) {
      if (at.move === 'stand') return at.sum;
      const v = see(shoe.draw());
      cards.push(v);
      if (at.move === 'double') { stake = 2; return handTotal(cards); }
      const kid = at.next[v];
      at = kid || (at.next[v] = decide(cards, up, split));
    }
  };

  for (let r = 0; r < rounds; r++) {
    if (!carry || shoe.left() < 80) {
      shoe.reset();
      for (let v = 1; v <= 10; v++) counts[v] = full[v];
    }
    const a = see(shoe.draw()), b = see(shoe.draw()), up = see(shoe.draw());
    const hole = shoe.draw(), dealerBJ = isBlackjack(up, hole);
    let result, guess, dealerFrom = shoe.pos;

    if (dealerBJ && rules.dealerPeeks && !isBlackjack(a, b)) {
      guess = null; // round ends before there is a choice to predict
      result = -1;
    } else {
      const spot = up * 121 + a * 11 + b;
      const first = carry ? decide([a, b], up, '') : cache.first[spot] || (cache.first[spot] = decide([a, b], up, ''));
      guess = first.value;
      if (isBlackjack(a, b)) result = dealerBJ ? 0 : rules.blackjackPays;
      else {
        let sum1, stake1, sum2 = 0, stake2 = 0;
        if (first.move === 'split') {
          const one = [a, see(shoe.draw())], tag = { id: 's' + a, other: 0 };
          sum1 = playOn(first.next[one[1]] || (first.next[one[1]] = decide(one, up, tag)), one, up, tag); stake1 = stake;
          const two = [a, see(shoe.draw())], after = { id: tag.id + ':' + one.sort().join(), other: cardsKey(one) };
          sum2 = playOn(decide(two, up, after), two, up, after); stake2 = stake;
        } else { sum1 = playOn(first, [a, b], up, ''); stake1 = stake; }
        dealerFrom = shoe.pos;
        const d = dealerPlays(up, hole, shoe, rules.hitSoft17);
        result = stake1 * settle(sum1, d, dealerBJ) + stake2 * settle(sum2, d, dealerBJ);
      }
    }
    if (carry) {
      counts[hole]--;
      for (let i = dealerFrom; i < shoe.pos; i++) counts[shoe.cards[i]]--;
    } else for (let v = 1; v <= 10; v++) counts[v] = full[v];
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
  const answers = newShared();
  const workers = Array.from({ length: Number(option('workers')) || Math.max(1, os.cpus().length - 1) }, () => new Worker(__filename, { workerData: answers }));
  const pending = new Map(), queue = [], idle = [...workers];
  let nextId = 0;
  const pump = () => {
    while (idle.length && queue.length) {
      // Longest jobs first, so none is left running alone at the end.
      const long = queue.findIndex((x) => x.arg.carry), w = idle.pop(), j = queue.splice(Math.max(0, long), 1)[0];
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
  // All three tests share the workers, so none waits for another to finish.
  const tests = [];
  if (wants('situations')) tests.push(testSituations());
  const extra = [];
  let dealt = 0;

  // 2. Whole game, reshuffled every hand
  if (wants('fresh')) tests.push((async () => {
    const [parts, t] = await Promise.all([
      Promise.all([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((up) => run('whole', { up, rules: {} }))),
      many('rounds', { carry: false }, FRESH_ROUNDS, 16),
    ]);
    const sim = t.total / t.rounds;
    extra.push({ name: 'Reshuffled every hand', calc: parts.reduce((a, b) => a + b, 0), sim,
      se: Math.sqrt((t.squares / t.rounds - sim * sim) / t.rounds) });
    dealt += FRESH_ROUNDS;
  })());

  // 3. Whole game, deck carries over: prediction before each hand's first move vs what happened
  if (wants('carry')) tests.push((async () => {
    const t = await many('rounds', { carry: true }, SHOE_ROUNDS, 64);
    const gap = t.gap / t.rounds;
    extra.push({ name: 'Deck carries over', calc: (t.total - t.gap) / t.rounds, sim: t.total / t.rounds,
      se: Math.sqrt((t.gapSquares / t.rounds - gap * gap) / t.rounds) });
    dealt += SHOE_ROUNDS;
  })());
  await Promise.all(tests);
  rows.sort((a, b) => a.order - b.order);
  chances.sort((a, b) => a.order - b.order);
  extra.sort((a, b) => b.name.localeCompare(a.name)); // reshuffled first
  dealt += rows.length * ROUNDS;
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
