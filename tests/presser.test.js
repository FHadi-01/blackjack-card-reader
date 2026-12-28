'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { EventEmitter } = require('events');
const { execFileSync } = require('child_process');
const B = require('../engine.js');
const T = require('../tracker.js');
const G = require('../table.js');
const R = require('../reader.js');
const P = require('../presser.js');
const { createAutopilot } = require('../autopilot.js');
const createMouse = require('../mouse.js');
const readPng = require('../tools/png.js');

const RULES = B.DEFAULT_RULES, settle = () => new Promise((r) => setImmediate(r));
const NONE = { stand: false, hit: false, split: false, double: false };

// A table that follows the real game's screens: Repeat, then Deal, then the hand.
// slip: where a press lands when the aim is off, such as { stand: 'split' }.
function rehearsal({ change = () => {}, fail, react = true, slip = {}, seed = 5, takes = 1, wager = null, initialBet = false, repeatAvailable = false } = {}) {
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const game = G.createGame({ T, rules: RULES, mode: 'fresh', random }), pressed = [], records = [], landed = [], bets = []; // landed: wrong presses that did something
  let hand = null, placed = initialBet, amount = initialBet ? 1000 : 0, selected = 0, id = 0, time = 0, saved = true, still = 0; // still: pictures that show the finished hand
  const presser = P.createPresser({
    createAutopilot, advise: (v, i) => T.advise(B, RULES, { hand: v.hands[i].cards, up: v.up, others: v.hands.filter((_, k) => k !== i).flatMap((h) => h.cards), split: v.split }),
    press: async (b) => {
      if (fail) throw new Error(fail);
      const betting = !hand || (hand.over && !still);
      pressed.push(betting ? ({ stand: 'CLEAR', hit: 'REPEAT', split: 'DOUBLE 8K', double: 'DEAL' }[b] || b.toUpperCase()) : b);
      if (!react || (betting && b === 'double' && react === 'not Deal')) return;
      if (!betting && slip[b]) { if (hand.legal[slip[b]]) { hand = game.act(slip[b]); landed.push(slip[b]); } still = hand.over ? 10 : 0; return; }
      if (!betting) { assert.ok(hand.legal[b], `${b} was not on offer`); hand = game.act(b); still = hand.over ? 10 : 0; return; }
      if (b.startsWith('chip-')) selected = Number(b.slice(5));
      else if (b === 'wager') { amount += selected * takes; placed = amount > 0; }
      else if (b === 'stand') { placed = false; amount = 0; }
      else { assert.equal(b, 'double'); assert.ok(placed); hand = game.deal(1); id++; bets.push(amount); placed = false; amount = 0; saved = false; still = hand.over ? 10 : 0; }
    },
  });
  function now() {
    const betting = !hand || (hand.over && !still);
    if (still) still--;
    const buttons = betting ? (placed ? { stand: true, hit: true, split: true, double: true } : repeatAvailable ? { ...NONE, hit: true } : NONE) : hand.legal;
    const n = { connected: true, aimed: true, wager: typeof wager === 'function' ? wager(records.length) : wager, reading: { stage: betting ? 'bet' : 'play', buttons, alone: true, contest: false }, state: betting ? null : { over: hand.over, doubled: hand.hands.length === 1 && hand.hands[0].doubled, hands: hand.hands.map(() => ({ kind: null })) },
      view: betting ? null : { id, betting: false, turn: hand.turn, legal: hand.legal, active: hand.active, up: hand.up.rank, split: hand.split, hands: hand.hands.map((h) => ({ cards: h.cards.map((c) => c.rank), known: true, check: 'agrees' })) } };
    change(n, { pressed, records, time });
    return n;
  }
  async function tick() {
    if (hand && hand.over && !still && !saved) { saved = true; const r = { ...game.record(), bet: bets.at(-1) }; records.push(r); presser.finished(r); }
    const s = presser.step(now(), (time += 160)); await settle(); return s;
  }
  return { presser, pressed, records, landed, bets, now, tick, async run(most = 4000) { let s; for (let i = 0; i < most; i++) { s = await tick(); if (!s.on) break; } return s; } };
}

test('it places the selected bet and best moves, then stops at the hand limit', async () => {
  const r = rehearsal();
  await r.tick();
  assert.equal(r.presser.start(r.now(), { hands: 25, loss: 50 }), true);
  const s = await r.run();
  assert.equal(s.why, 'Played 25 hands, as you asked.');
  assert.equal(r.records.length, 25);
  assert.deepEqual([...new Set(r.bets)], [1000]); // no bet chosen: the least
  assert.deepEqual([r.pressed.filter((p) => p === 'CHIP-1000').length, r.pressed.filter((p) => p === 'WAGER').length, r.pressed.filter((p) => p === 'DEAL').length], [25, 25, 25]);
  assert.ok(r.pressed.includes('stand') && r.pressed.includes('hit'));
});

test('the chosen bet is placed with the fewest chips before Deal', async () => {
  for (let n = 1000; n <= 10000; n += 500) assert.equal(P.chipsFor(n).reduce((a, b) => a + b), n);
  assert.equal(P.chipsFor(500), null);
  for (const [bet, chips] of [[2500, ['chip-1500', 'wager', 'chip-1000', 'wager']], [4000, ['chip-3000', 'wager', 'chip-1000', 'wager']], [8000, ['chip-5000', 'wager', 'chip-3000', 'wager']]]) {
    const r = rehearsal();
    await r.tick();
    assert.equal(r.presser.start(r.now(), { hands: 1, loss: 50, bet }), true);
    await r.run();
    assert.deepEqual(r.bets, [bet]);
    assert.deepEqual(r.pressed.slice(0, 5), [...chips.map((p) => p.toUpperCase()), 'DEAL']);
  }
});

test('it clears a leftover wager before placing the selected amount', async () => {
  const r = rehearsal({ initialBet: true });
  await r.tick();
  r.presser.start(r.now(), { hands: 1, loss: 50, bet: 8000 });
  await r.run();
  assert.equal(r.records.length, 1);
  assert.deepEqual(r.pressed.slice(0, 6), ['CLEAR', 'CHIP-5000', 'WAGER', 'CHIP-3000', 'WAGER', 'DEAL']);
});

test('a lit Repeat button from the previous hand does not count as a wager on the felt', async () => {
  const r = rehearsal({ repeatAvailable: true });
  await r.tick();
  r.presser.start(r.now(), { hands: 1, loss: 50, bet: 4000 });
  await r.run();
  assert.equal(r.records.length, 1);
  assert.deepEqual(r.pressed.slice(0, 5), ['CHIP-3000', 'WAGER', 'CHIP-1000', 'WAGER', 'DEAL']);
});

test('it finishes the previous hand before placing the next bet', async () => {
  const r = rehearsal();
  const betting = r.now();
  r.presser.start(betting, { hands: 25, loss: 50, bet: 8000 });
  const ended = { ...betting, reading: { ...betting.reading, stage: 'play' }, state: { over: true, hands: [{ kind: null }] } };
  r.presser.step(ended, 160);
  const waiting = r.presser.step({ ...betting, state: null }, 320);
  assert.equal(waiting.wait, 'Waiting for the last hand to finish.');
  assert.deepEqual(r.pressed, []);
  r.presser.finished({ hands: [{ net: 1 }] });
  for (let time = 480; time <= 1280; time += 160) { r.presser.step({ ...betting, state: null }, time); await settle(); }
  assert.equal(r.pressed[0], 'CHIP-5000');
  // A hand that went out of sight is never saved. That must not hold up the game for good.
  const q = rehearsal(); let s;
  q.presser.start(q.now(), { hands: 25, loss: 50 }); q.presser.step(ended, 160);
  for (let time = 320; time < 9000; time += 160) { s = q.presser.step({ ...betting, state: null }, time); await settle(); }
  assert.equal(q.pressed[0], 'CHIP-1000', s.why);
});

test('it can bet what is advised, waits until that is known, and stops when the chips run out', async () => {
  const r = rehearsal({ wager: (n) => [1000, 1000, 3500, 0][Math.min(n, 3)] });
  r.presser.start(r.now(), { hands: 25, loss: 50, bet: 8000, follow: true });
  assert.match((await r.run()).why, /not enough chips/);
  assert.deepEqual(r.bets, [1000, 1000, 3500]);
  let known = null;
  const q = rehearsal({ wager: () => known });
  q.presser.start(q.now(), { hands: 1, loss: 50, follow: true });
  assert.match((await q.run(40)).wait, /Working out the next bet/);
  assert.deepEqual(q.pressed, []);
  known = 2000; await q.run();
  assert.deepEqual(q.bets, [2000]);
});

test('it stops when the game took another bet than was meant', async () => {
  const r = rehearsal({ takes: 2 }); // every chip counts twice
  r.presser.start(r.now(), { hands: 25, loss: 50, bet: 4000 });
  assert.equal((await r.run()).why, 'I meant to bet 4,000 chips, but the game took 8,000. Please check the chip buttons.');
  assert.equal(r.records.length, 1);
});

test('a flicker while the picture is late never sends a move twice', async () => {
  const sent = [], hand = { cards: ['10', '2'], known: true, check: 'agrees' };
  const presser = P.createPresser({ createAutopilot, advise: () => ({ best: 'hit', moves: { hit: 0, stand: -1 } }), press: async (b) => { sent.push(b); } });
  const now = (check) => ({ connected: true, aimed: true, reading: { stage: 'play', buttons: { ...NONE, stand: true, hit: true }, alone: true, contest: false }, state: { over: false, doubled: false, hands: [{ kind: null }] },
    view: { id: 1, betting: false, turn: true, legal: { ...NONE, stand: true, hit: true }, active: 0, up: '10', split: false, hands: [{ ...hand, check }] } });
  presser.start(now('agrees'), { hands: 5, loss: 5 });
  let time = 0;
  const see = async (check, n) => { for (let i = 0; i < n; i++) { presser.step(now(check), (time += 160)); await settle(); } };
  await see('agrees', 10); assert.deepEqual(sent, ['hit']);
  await see('none', 2); await see('agrees', 12); // two seconds later the picture still shows the old cards
  assert.deepEqual(sent, ['hit']);
});

test('it stops at the loss limit, and counts an unread result as lost', async () => {
  const r = rehearsal();
  await r.tick(); r.presser.start(r.now(), { hands: 200, loss: 5 });
  assert.match((await r.run()).why, /^Down \d+(\.5)? bets, your limit\.$/);
  const q = rehearsal();
  await q.tick(); q.presser.start(q.now(), { hands: 200, loss: 5 });
  for (let i = 0; i < 5; i++) q.presser.finished({ hands: [{ net: null }] });
  assert.match((await q.run()).why, /^Down 5 bets/);
});

test('it will not start where others sit or before it is ready', async () => {
  for (const [change, why] of [
    [(n) => { n.reading.alone = false; }, /both other seats are free/], [(n) => { n.connected = false; }, /disconnected/], [(n) => { n.aimed = false; }, /aim is missing/], [(n) => { n.reading = null; }, /seats/]]) {
    const r = rehearsal({ change });
    assert.equal(r.presser.start(r.now(), { hands: 10, loss: 5 }), false);
    const s = await r.tick();
    assert.match(s.why, why);
    assert.deepEqual([s.on, s.ready, r.pressed], [false, false, []]);
  }
});

test('it stops soon after someone sits down, and presses nothing meanwhile', async () => {
  for (const spoil of [(n) => { n.reading.alone = false; }]) {
    let from = null, count = 0;
    const r = rehearsal({ change: (n, { pressed, records, time }) => { if (records.length >= 3) { if (from === null) { from = time; count = pressed.length; } spoil(n); } } });
    r.presser.start({ ...r.now() }, { hands: 100, loss: 50 });
    const s = await r.run();
    assert.equal(s.on, false);
    assert.equal(r.pressed.length, count);
    assert.equal(r.records.length, 3);
  }
});

test('it presses nothing while the words on the buttons are unknown, such as an insurance question', async () => {
  const r = rehearsal({ change: (n) => { if (n.reading.stage === 'play') n.reading.stage = null; } });
  r.presser.start(r.now(), { hands: 10, loss: 5 });
  assert.match((await r.run(300)).wait, /can’t read the buttons/); // and says so
  assert.deepEqual(r.pressed, ['CHIP-1000', 'WAGER', 'DEAL']);
  assert.equal(r.presser.on, true); // waiting for you to answer it
});

test('it does not repeat an unconfirmed chip placement and reports failed presses', async () => {
  const r = rehearsal({ react: false });
  r.presser.start(r.now(), { hands: 10, loss: 5 });
  assert.match((await r.run(200)).why, /could not see the 1,000-chip bet/);
  assert.deepEqual(r.pressed, ['CHIP-1000', 'WAGER']);
  const d = rehearsal({ react: 'not Deal' });
  d.presser.start(d.now(), { hands: 10, loss: 5 });
  assert.match((await d.run(200)).why, /Deal did not start a hand/);
  assert.deepEqual(d.pressed, ['CHIP-1000', 'WAGER', 'DEAL']);
  const f = rehearsal({ fail: 'The iPad did not take it.' });
  f.presser.start(f.now(), { hands: 10, loss: 5 });
  assert.equal((await f.run(50)).why, 'Could not place the 1,000-chip bet: The iPad did not take it.');
  const first = rehearsal({ change: (n) => { if (n.reading.stage === 'bet') n.reading.buttons = NONE; } });
  first.presser.start(first.now(), { hands: 10, loss: 5 });
  let status;
  for (let i = 0; i < 20 && !first.pressed.length; i++) status = await first.tick();
  assert.match(status.wait, /Placing your 1,000-chip bet/);
});

test('a press that lands on the wrong button stops it at once', async () => {
  const moves = ['stand', 'hit', 'double', 'split'];
  for (const meant of moves) for (const got of moves.filter((m) => m !== meant)) {
    let found = 0;
    for (let go = 0; go < 400 && found < 3; go++) {
      const r = rehearsal({ slip: { [meant]: got }, seed: 5 + 7 * go });
      r.presser.start(r.now(), { hands: 200, loss: 50 });
      const { why } = await r.run();
      if (!r.landed.length) continue; // a dimmed button does nothing, or the move never came up
      found++;
      // A hit that makes 21 ends the hand just as a double would, so that one shows only the next time.
      if (meant === 'double' && got === 'hit') assert.ok(r.landed.length <= 3); else assert.equal(r.landed.length, 1, `${meant} landed on ${got} ${r.landed.length} times: ${why}`);
      assert.match(why, /the table did something else/, `${meant} landing on ${got}`);
      assert.equal(r.pressed.at(-1), meant); // and nothing was pressed after it
    }
    assert.ok(found, `${meant} never landed on ${got}`);
  }
});

test('a refused start says why, also after an earlier run', async () => {
  let busy = false;
  const r = rehearsal({ change: (n) => { if (busy) n.reading.alone = false; } });
  r.presser.start(r.now(), { hands: 1, loss: 5 });
  assert.match((await r.run()).why, /Played 1 hand,|Down/);
  busy = true;
  assert.equal(r.presser.start(r.now(), { hands: 1, loss: 5 }), false);
  assert.match((await r.tick()).why, /both other seats are free/);
});

test('limits cannot be switched off', async () => {
  const r = rehearsal();
  r.presser.start(r.now(), { hands: 0, loss: 1e9 });
  assert.match((await r.run()).why, /Played 25 hands|Down/);
});

test('aiming works from four clicks, also on a turned screen, and refuses clicks that do not fit', () => {
  for (const real of [(x, y) => [0.16 + x * 0.0006, 0.03 + y * 0.0009], (x, y) => [0.9 - y * 0.0007, 0.1 + x * 0.0006]]) {
    const back = (sx, sy) => { for (let x = -400; x <= 1400; x += 4) for (let y = -200; y <= 1300; y += 4) { const p = real(x, y); if (Math.hypot(p[0] - sx, p[1] - sy) < 0.0025) return [x, y]; } throw new Error('outside'); };
    const pairs = P.TARGETS.map((sent) => ({ sent, seen: back(...sent) })), aim = P.solveAim(pairs);
    for (const b in R.BUTTONS) { const got = P.aimAt(aim, ...R.BUTTONS[b]), want = real(...R.BUTTONS[b]); assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1]) < 0.006, b); }
    pairs[2].seen = [pairs[2].seen[0] + 150, pairs[2].seen[1]];
    assert.equal(P.solveAim(pairs), null);
  }
  assert.equal(P.solveAim([]), null);
});

test('reads the betting screen, free seats and the tournament panel', () => {
  const model = R.prepare(require('../card-model.js')), open = (n) => readPng(path.join(__dirname, 'screens', `${n}.png`));
  const look = (img) => { const r = R.read(img, R.locate(img), model); return [r.stage, Object.keys(r.buttons).filter((b) => r.buttons[b]).join(' '), r.alone, r.contest]; };
  assert.deepEqual(look(open('bet')), ['bet', '', true, true]);
  assert.deepEqual(look(open('turn')), ['play', 'stand hit split double', true, true]);
  assert.deepEqual(look(open('14')), ['play', 'stand hit double', false, null]); // seats and sides blacked out: not proven, so no
  // Without the panel the right side looks like the left one.
  const img = open('turn'), at = R.locate(img), px = (x, y) => 4 * (Math.round(at.y + y * at.k) * img.width + Math.round(at.x + x * at.k));
  for (let y = 215; y < 441; y++) for (let x = 0; x < 172; x++) { const from = px(-30 - x, y), to = px(1030 + x, y); for (let c = 0; c < 3; c++) img.data[to + c] = img.data[from + c]; }
  assert.deepEqual(look(img), ['play', 'stand hit split double', true, false]);
});

test('the Bluetooth runner passes commands on and survives a helper that stops', async () => {
  const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {};
  const sent = []; child.stdin = new EventEmitter(); child.stdin.write = (t) => sent.push(t); child.stdin.end = () => child.emit('exit');
  const m = createMouse(() => child);
  await assert.rejects(m.send('press', 0.5, 0.5), /not connected/);
  m.start(); child.stdout.emit('data', '{"state":"conn'); child.stdout.emit('data', 'ected","text":"ok"}\n');
  assert.equal(m.state().state, 'connected');
  const good = m.send('press', 0.5, 0.25), bad = m.send('point', 1, 0);
  assert.deepEqual(sent, ['1 press 0.50000 0.25000\n', '2 point 1.00000 0.00000\n']);
  child.stdout.emit('data', '{"id":1,"ok":true}\nnoise\n{"id":2,"ok":false,"error":"No."}\n');
  await good; await assert.rejects(bad, /No\./);
  const late = m.send('press', 0, 0); child.emit('exit');
  await assert.rejects(late, /helper stopped/);
  assert.equal(m.state().state, 'error');
});

// ---------- tapping by hand ----------

function tapping(aim = P.USUAL) {
  const sent = [], free = [];
  const t = P.createTapper({ buttons: R.BUTTONS, press: (spot) => { sent.push(spot.map((n) => Math.round(n * 1000) / 1000)); return new Promise((good, bad) => free.push({ good, bad })); } });
  const frame = { width: 1376, height: 1032 }, at = { x: 222, y: 13.66, k: 0.932 }; // the iPad at half size
  return { t, sent, free, frame, at, aim, reading: { stage: 'play', buttons: { stand: true, hit: true, double: false, split: false } } };
}

test('one click is one tap at the same place on the iPad, also while the game shows another screen', async () => {
  const q = tapping();
  assert.match(q.t.click(q.aim, 700, 500).why, /see the table/); // no table seen yet
  q.t.see(q);
  const a = q.t.click(q.aim, 688, 516);
  assert.deepEqual(a.spot, [688, 516]);
  await settle();
  assert.deepEqual(q.sent, [[0.5, 0.5]]);
  assert.match(q.t.click(q.aim, 688, 516).why, /One tap at a time/); // not kept for later either
  q.free[0].good(); assert.equal(await a.done, ''); await settle();
  assert.equal(q.sent.length, 1);
  q.t.see({ ...q, at: null, reading: null }); // a menu: the last sure place still counts
  q.t.see({ ...q, at: { x: 0, y: 0, k: 1.3, zoom: true }, reading: null });
  q.t.see({ ...q, at: { x: 50, y: 50, k: 0.5 }, reading: { stage: null } }); // something blue that is no table
  const b = q.t.click(q.aim, 1376, 0); await settle();
  assert.deepEqual(q.sent[1], [1, 0]);
  q.free[1].bad(new Error('The iPad did not answer in time.'));
  assert.match(await b.done, /can’t be sure that tap arrived \(The iPad did not answer in time\)\. Look at the iPad/);
  await settle();
  assert.match(q.t.click(q.aim, 1390, 500).why, /beside the iPad/); // the black bar beside the picture
  q.t.see({ ...q, frame: { width: 900, height: 675 }, at: null, reading: null });
  assert.match(q.t.click(q.aim, 688, 516).why, /see the table/); // the window changed size
});

test('the keys press only a button that is lit, and only while playing', async () => {
  const q = tapping(); q.t.see(q);
  for (const [letter, reading, why] of [
    ['d', q.reading, /Double is not lit/], ['p', q.reading, /Split is not lit/], ['h', { ...q.reading, buttons: null }, /Hit is not lit/],
    ['s', { ...q.reading, stage: 'bet' }, /work while the game shows/], ['s', { ...q.reading, stage: 'insure' }, /work while the game shows/], ['s', null, /work while the game shows/]]) assert.match(q.t.key(q.aim, letter, reading).why, why);
  assert.equal(q.t.key(q.aim, 'x', q.reading), null);
  await settle();
  assert.deepEqual(q.sent, []);
  const a = q.t.key(q.aim, 'H', q.reading); await settle();
  assert.deepEqual(q.sent, [P.aimAt(P.USUAL, ...R.BUTTONS.hit).map((n) => Math.round(n * 1000) / 1000)]);
  q.free[0].good(); await a.done;
});

test('the first guess for the aim fits a full screenshot of a 4:3 iPad', () => {
  assert.deepEqual(P.aimAt(P.USUAL, 0, 0).map((n) => Number(n.toFixed(4))), [0.1613, 0.0132]);
  for (const b of Object.values(R.BUTTONS)) for (const n of P.aimAt(P.USUAL, ...b)) assert.ok(n > 0.7 && n < 1);
});

test('only the iPad gets the pointer when another device joins too', { skip: process.platform !== 'win32' && 'needs Windows PowerShell' }, () => {
  const cases = [
    [[['a', 'iPad']], ['iPad', 'Phone'], 'a'], [[['b', 'Phone'], ['a', 'My iPad']], ['iPad', 'Phone'], 'a'],
    [[['b', 'Phone']], ['iPad', 'Phone'], ''], [[['b', 'Tablet']], ['Tablet'], 'b'], [[['b', 'Tablet'], ['c', 'Phone']], ['Tablet', 'Phone'], ''], [[['b', '']], [], 'b'], [[], ['iPad'], '']];
  const text = (s) => `'${s}'`, list = (a) => `@(${a.join(',')})`;
  const run = cases.map(([joined, known]) => `(Select-One ${list(joined.map(([id, name]) => `@{id=${text(id)};name=${text(name)}}`))} ${list(known.map(text))}).id + '|'`).join(';');
  const file = path.join(__dirname, '..', 'ipad-mouse.ps1').replace(/'/g, "''");
  const script = `$f=[System.Management.Automation.Language.Parser]::ParseFile('${file}',[ref]$null,[ref]$null).Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Select-One'},$true); Invoke-Expression $f.Extent.Text; ${run}`;
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
  assert.deepEqual(out.split('|').map((s) => s.trim()).slice(0, -1), cases.map((c) => c[2]));
});

test('one unclear picture does not swallow a key, but an old one does not count', async () => {
  const q = tapping(), unclear = { stage: null, buttons: null };
  q.t.see({ ...q, time: 5000 }); q.t.see({ ...q, reading: unclear, time: 5160 });
  assert.match(q.t.key(q.aim, 'h', unclear, 6100).why, /work while the game shows/);
  assert.match(q.t.key(q.aim, 'd', unclear, 5200).why, /Double is not lit/);
  const a = q.t.key(q.aim, 'h', unclear, 5200); await settle();
  assert.equal(q.sent.length, 1);
  q.free[0].good(); await a.done;
});

test('the helper sends the pointer to the place it was given, not to the nearest corner', { skip: process.platform !== 'win32' && 'needs Windows PowerShell' }, () => {
  const file = path.join(__dirname, '..', 'ipad-mouse.ps1').replace(/'/g, "''"), places = [0, 0.1, 0.3, 0.499, 0.7, 0.929, 1, -0.2, 1.3];
  const script = `$f=[System.Management.Automation.Language.Parser]::ParseFile('${file}',[ref]$null,[ref]$null).Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Get-Place'},$true); Invoke-Expression $f.Extent.Text; ${places.map((p) => `Get-Place (${p})`).join(';')}`;
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim().split(/\s+/).map(Number);
  assert.deepEqual(out, places.map((p) => Math.round(Math.min(1, Math.max(0, p)) * 32767)));
});


test('the tournament sidebar never blocks starting or completing five hands', async () => {
  for (const contest of [true, null, undefined, false]) {
    const r = rehearsal({ change: (n, { records }) => { n.reading.contest = records.length < 2 ? contest : true; } });
    assert.equal(r.presser.start(r.now(), { hands: 5, loss: 50 }), true);
    const s = await r.run();
    assert.equal(s.why, 'Played 5 hands, as you asked.');
    assert.equal(r.records.length, 5);
    assert.equal(r.pressed.filter((p) => p === 'DEAL').length, 5);
  }
});


test('insurance follows Yes and No advice once, survives late frames, then resumes play', async () => {
  for (const take of [false, true]) {
    const sent = [], p = P.createPresser({ createAutopilot, advise: () => ({ moves: { stand: 0, hit: -1 } }), press: async (b) => sent.push(b) });
    const n = { connected: true, aimed: true, reading: { alone: true, stage: 'insure', buttons: { stand: true, hit: true } },
      state: { asking: true, over: false, hands: [{}] }, insurance: { take, chance: take ? 0.4 : 0.31 },
      view: { id: 1, betting: false, turn: false, up: 'A', active: 0, hands: [{ cards: ['K', '7'], known: true, check: 'agrees' }], legal: NONE } };
    p.start(n, { hands: 5, loss: 10 });
    for (let t = 0; t <= 3000; t += 200) { p.step(n, t); await settle(); }
    assert.deepEqual(sent, [take ? 'hit' : 'stand']);
    n.reading.stage = null; p.step(n, 3200); // unreadable animation
    n.reading.stage = 'insure'; p.step(n, 3400); await settle();
    assert.equal(sent.length, 1);
    n.reading.stage = 'play'; n.state.asking = false; n.view.turn = true; n.view.legal = { stand: true, hit: true };
    for (let t = 3600; t <= 5000; t += 200) { p.step(n, t); await settle(); }
    assert.deepEqual(sent, [take ? 'hit' : 'stand', 'stand']);
  }
});

test('insurance waits for evidence and stops without retrying an unanswered prompt', async () => {
  const sent = [], p = P.createPresser({ createAutopilot, advise: () => null, press: async (b) => sent.push(b) });
  const n = { connected: true, aimed: true, reading: { alone: true, stage: 'insure', buttons: { stand: true, hit: true } },
    state: { asking: true }, insurance: null,
    view: { id: 1, betting: false, turn: false, up: 'A', active: 0, hands: [{ cards: ['K', 'A'], known: true, check: 'agrees' }], legal: NONE } };
  p.start(n, { hands: 5, loss: 10 });
  for (let t = 0; t <= 2000; t += 200) { p.step(n, t); await settle(); }
  assert.deepEqual(sent, []);
  n.insurance = { take: false, chance: 0.31 };
  n.reading.buttons.stand = false;
  for (let t = 2200; t <= 4000; t += 200) { p.step(n, t); await settle(); }
  assert.deepEqual(sent, []);
  n.reading.buttons.stand = true;
  let result;
  for (let t = 4200; t <= 13000; t += 200) { result = p.step(n, t); await settle(); }
  assert.deepEqual(sent, ['stand']);
  assert.equal(result.on, false);
  assert.match(result.why, /insurance answer did not register/);
});

test('autoplay splits pairs and finishes both hands, and doubles when offered', async () => {
  const r = rehearsal({ seed: 8 });
  r.presser.start(r.now(), { hands: 100, loss: 50 });
  const s = await r.run(30000);
  assert.equal(s.why, 'Played 100 hands, as you asked.');
  assert.ok(r.pressed.includes('split'));
  assert.ok(r.pressed.includes('double'));
  assert.ok(r.records.some((r) => r.hands.length === 2 && r.hands.every((h) => Number.isFinite(h.net))));
});

// The betting screen, then the buy-in window until Play is pressed.
function broke({ takesTick = true, takesPlay = true } = {}) {
  const pressed = []; let time = 0, open = false, ticked = false, chips = 0;
  const presser = P.createPresser({ createAutopilot, advise: () => null, press: async (b) => { pressed.push(b); if (b === 'rebuy' && takesTick) ticked = !ticked; if (b === 'play' && takesPlay) { open = false; chips = 50000; } } });
  const now = () => ({ connected: true, aimed: true, wager: chips ? 1000 : 0, chips, buyIn: open ? { ticked } : null, reading: open ? null : { stage: 'bet', buttons: NONE, alone: true }, state: null, view: open ? null : {} });
  const run = async (n) => { let s; for (let i = 0; i < n; i++) { s = presser.step(now(), (time += 160)); await settle(); } return s; };
  return { presser, pressed, now, run, show(t = false) { open = true; ticked = t; } };
}

test('when the chips are gone it ticks Auto-rebuy once, presses Play once and goes on', async () => {
  const r = broke();
  await r.run(1); r.presser.start(r.now(), { hands: 25, loss: 50, bet: 1000 });
  await r.run(20); // too few chips: it waits for the window instead of stopping or betting
  assert.deepEqual(r.pressed, []);
  r.show();
  await r.run(30);
  assert.deepEqual(r.pressed, ['rebuy', 'play', 'chip-1000', 'wager']);
  assert.equal(r.presser.on, true);
});

test('it can be started while the buy-in window covers a new table, and then buys in', async () => {
  const r = broke(); r.show();
  const s = await r.run(1);
  assert.equal(s.ready, true);
  assert.equal(r.presser.start(r.now(), { hands: 25, loss: 50, bet: 1000 }), true);
  await r.run(30);
  assert.deepEqual(r.pressed, ['rebuy', 'play', 'chip-1000', 'wager']);
});

test('a ticked box stays ticked, and a window that does not answer is left to you', async () => {
  const a = broke(); await a.run(1); a.presser.start(a.now(), { hands: 25, loss: 50 }); a.show(true); await a.run(15);
  assert.equal(a.pressed[0], 'play');
  const b = broke({ takesTick: false, takesPlay: false }); await b.run(1); b.presser.start(b.now(), { hands: 25, loss: 50 }); b.show();
  const s = await b.run(120);
  assert.deepEqual(b.pressed, ['rebuy', 'play']); // each once, although nothing happened
  assert.match(s.why, /buy-in window is still there/);
  const c = broke(); await c.run(1); c.show(); await c.run(30); // the autopilot is off
  assert.deepEqual(c.pressed, []);
  const d = broke(); await d.run(1); d.presser.start(d.now(), { hands: 25, loss: 1 }); d.presser.finished({ hands: [{ net: -1 }] }); d.show(); await d.run(30);
  assert.deepEqual(d.pressed, []); // the loss limit also holds back new chips
  assert.equal(d.presser.on, false);
  const e = broke(); await e.run(1); e.presser.start(e.now(), { hands: 25, loss: 50 });
  assert.match((await e.run(120)).why, /not enough chips/); // and no window ever comes
});

test('bets more when behind, within every limit', async () => {
  assert.deepEqual([0, 1999, 2000, 4000, 80000, -9000].map((d) => P.raised(1000, d)), [1000, 1000, 2000, 3000, 3000, 1000]); // at most 3 normal bets
  assert.deepEqual([P.raised(7000, 14000), P.raised(7000, 13000)], [10000, 7000]);
  const plain = rehearsal({ seed: 9 }); await plain.tick(); plain.presser.start(plain.now(), { hands: 200, loss: 20, bet: 1000 }); await plain.run(40000);
  assert.deepEqual([...new Set(plain.bets)], [1000]);
  let most = 0;
  for (let seed = 1; seed < 7; seed++) {
    const r = rehearsal({ seed }); await r.tick(); r.presser.start(r.now(), { hands: 200, loss: 20, bet: 1000, more: true }); await r.run(40000);
    let net = 0, units = 0;
    r.records.forEach((x, i) => {
      assert.equal(r.bets[i], P.raised(1000, -net));
      assert.ok(units > -20, 'no hand after the limit');
      const won = x.hands.reduce((a, h) => a + h.net, 0); net += won * r.bets[i]; units += (won * r.bets[i]) / 1000; // a raised bet counts as several
    });
    most = Math.max(most, ...r.bets);
  }
  assert.ok(most > 1000);
});

test('bets more when ahead, only at about even odds and within its limits', async () => {
  const at = (net, edge, more = {}) => P.nextBet(1000, { net, edge, behind: true, ahead: true, ...more });
  assert.deepEqual([0, 3999, 4000, 8000, 90000].map((n) => at(n, -0.0046)), [1000, 1000, 2000, 3000, 3000]);
  assert.deepEqual([-0.0051, -0.005, 0.01, null, undefined].map((e) => at(8000, e)), [1000, 3000, 3000, 1000, 1000]);
  assert.deepEqual([at(8000, 0, { ahead: false }), at(-4000, null), at(-4000, 0, { behind: false })], [1000, 3000, 1000]); // each has its own tick
  assert.equal(P.nextBet(4000, { net: 40000, edge: 0, ahead: true }), 10000); // the table's most
  // The bet that is really placed.
  for (const [edge, ahead, bet] of [[-0.004, true, 2000], [-0.02, true, 1000], [-0.004, false, 1000]]) {
    const r = rehearsal({ change: (n) => { n.edge = edge; } }); await r.tick(); r.presser.net = 5000;
    r.presser.start(r.now(), { hands: 1, loss: 50, bet: 1000, more: true, ahead }); await r.run();
    assert.equal(r.bets[0], bet);
  }
});

test('waits up to 10 seconds for a table that is out of sight, then goes on without a wrong press', async () => {
  const play = async (from, long) => {
    let sent = 0;
    const r = rehearsal({ change: (n, { time }) => { if (time >= from && time < from + long) { n.reading = null; n.view = null; n.state = null; assert.ok(sent === 0 || r.pressed.length <= sent + 2, 'nothing new while it is gone'); sent = sent || r.pressed.length; } } });
    await r.tick(); r.presser.start(r.now(), { hands: 6, loss: 50, bet: 1000 });
    return { r, s: await r.run() };
  };
  const plain = (await play(1e9, 0)).r.pressed;
  // At every moment of a hand: while betting, dealing, choosing and after a move.
  for (let from = 200; from < 16000; from += 480) {
    const { r, s } = await play(from, 9000);
    assert.equal(s.why, 'Played 6 hands, as you asked.', `gone from ${from}`);
    assert.deepEqual(r.pressed, plain, `gone from ${from}`);
  }
  assert.match((await play(3000, 11000)).s.why, /both other seats are free/);
  // The picture is late: right after the gap it still shows the table from before the last press.
  for (const last of ['WAGER', 'DEAL', 'stand', 'hit']) {
    let from = null, before = null;
    const r = rehearsal({ change: (n, { pressed, time }) => {
      if (from === null && pressed.at(-1) === last) from = time;
      if (from === null) before = { reading: n.reading, view: n.view, state: n.state };
      else if (time < from + 9000) Object.assign(n, { reading: null, view: null, state: null });
      else if (time < from + 9800) Object.assign(n, before);
    } });
    await r.tick(); r.presser.start(r.now(), { hands: 6, loss: 50, bet: 1000 });
    assert.equal((await r.run()).why, 'Played 6 hands, as you asked.', last);
    assert.deepEqual(r.pressed, plain, last);
  }
});

test('the chips tell what a hand that went out of sight paid', async () => {
  const start = async () => { const r = rehearsal({ change: (n) => { n.chips = r.chips; } }); r.chips = 66500; await r.tick(); r.presser.finished({ start: 1, hands: [{ net: -1 }], bet: 1000, profit: -1000, balance: 66500 }); r.presser.net = 4000; r.presser.finished({ start: 2, hands: [{ net: 0 }], bet: 1000, profit: 0, balance: 66500 }); return r; };
  const lost = { start: 3, hands: [{ net: null }], bet: 2000, profit: null, balance: null }, next = { start: 4, hands: [{ net: -1 }], bet: 1000, profit: -1000, balance: 69500 };
  // The real case: a doubled hand won 4,000 while the picture was gone. The next bet knows it.
  let r = await start(); r.presser.finished(lost); assert.equal(r.presser.net, 4000);
  r.chips = 70500; r.presser.start(r.now(), { hands: 1, loss: 50, bet: 1000 }); await r.run(20); assert.equal(r.presser.net, 8000);
  // Without a bet in between, the next clear hand tells, and only once.
  r = await start(); r.presser.finished(lost); r.presser.finished(next); assert.equal(r.presser.net, 7000);
  r.presser.finished({ ...next, start: 5, balance: 68500 }); assert.equal(r.presser.net, 6000);
  // The payment showed after all: it is not counted twice.
  r = await start(); r.presser.finished(lost); r.presser.paid(3, 4000); r.presser.finished(next); assert.equal(r.presser.net, 7000);
  // Far more than that hand could pay is a purchase, not a win.
  r = await start(); r.presser.finished(lost); r.presser.finished({ ...next, balance: 169500 }); assert.equal(r.presser.net, 3000);
  // The game filled the chips up to 50,000 by itself. No hand of 2,000 pays 44,500 or 9,500.
  for (const more of [44500, 9500]) { r = await start(); r.presser.finished(lost); r.presser.finished({ ...next, balance: 65500 + more }); assert.equal(r.presser.net, 3000); }
  // So are chips from the buy-in window.
  r = await start(); r.presser.finished(lost); r.presser.step({ ...r.now(), buyIn: { ticked: true } }, 1e6); r.presser.finished(next); assert.equal(r.presser.net, 3000);
});

test('stops after winning or losing the chips you chose, counted from Start', async () => {
  const start = async (more, net = 0) => { const r = rehearsal(); await r.tick(); r.presser.net = net; r.presser.start(r.now(), { hands: 50, loss: 50, bet: 1000, ...more }); return r; };
  const pay = (r, n, profit) => r.presser.finished({ start: n, hands: [{ net: Math.sign(profit) }], profit });
  let r = await start({ win: 3000, lose: 2000 }, 40000); // what was won before Start does not count
  pay(r, 1, 1000); pay(r, 2, 1500); assert.equal(r.presser.on, true);
  pay(r, 3, 1000); assert.equal(r.presser.on, false); assert.equal(r.presser.run, 3500);
  assert.equal((await r.tick()).why, 'Won 3,500 chips. Your limit was 3,000.');
  r = await start({ win: 3000, lose: 2000 });
  pay(r, 1, -1000); assert.equal(r.presser.on, true); pay(r, 2, -1000);
  assert.equal((await r.tick()).why, 'Lost 2,000 chips. Your limit was 2,000.');
  // The chips showed later that a hand cost more. A hand from before Start changes nothing.
  r = await start({ lose: 2000 }); pay(r, 5, -1000); r.presser.paid(5, -2000); assert.equal(r.presser.on, false);
  r = await start({ lose: 2000 }); r.presser.stop('x'); pay(r, 4, -1000); r.presser.start(r.now(), { hands: 50, loss: 50, lose: 2000 }); r.presser.paid(4, -9000); assert.deepEqual([r.presser.on, r.presser.run], [true, 0]);
  // Empty means no limit.
  r = await start({}); for (let n = 1; n < 9; n++) pay(r, n, 5000); assert.equal(r.presser.on, true);
  // A raised bet never risks more than what is left of the limit.
  r = await start({ more: true, lose: 3000 }, -20000); assert.equal(r.presser.within(10000), 3000);
  pay(r, 1, -1500); assert.deepEqual([r.presser.within(10000), r.presser.within(1000)], [1500, 1000]);
  r = await start({ more: true, lose: 3000 }, -20000); await r.run(); assert.equal(r.bets[0], 3000);
});

test('stopping and starting again does not forget how far you are behind', async () => {
  const r = rehearsal(); await r.tick(); r.presser.net = -6000;
  const go = async () => { r.presser.start(r.now(), { hands: 1, loss: 50, bet: 1000, more: true }); await r.run(); };
  await go(); assert.equal(r.bets[0], 3000);
  const down = -r.presser.net; assert.notEqual(down, 6000);
  await go(); assert.equal(r.bets[1], P.raised(1000, down));
  // A hand you played yourself counts too, and a payment that showed later is put right once.
  r.presser.net = 0;
  r.presser.finished({ start: 7, hands: [{ net: -1 }], profit: -7000 }); assert.equal(r.presser.net, -7000);
  r.presser.paid(7, -14000); r.presser.paid(7, -14000); r.presser.paid(8, 500); assert.equal(r.presser.net, -14000);
  r.presser.net = 0; assert.equal(r.presser.net, 0);
});

test('places no bet while the deck may just have ended', async () => {
  let hold = true;
  const r = rehearsal({ change: (n) => { n.hold = hold; } }); await r.tick();
  r.presser.start(r.now(), { hands: 1, loss: 50, bet: 1000 });
  assert.match((await r.run(60)).wait, /deck is finished/);
  assert.deepEqual(r.pressed, []);
  hold = false; await r.run();
  assert.deepEqual(r.bets, [1000]);
});

test('never bets more chips than there are', async () => {
  const r = rehearsal({ change: (n) => { n.chips = 3400; } }); await r.tick();
  r.presser.start(r.now(), { hands: 2, loss: 50, bet: 7000, more: true }); await r.run();
  assert.deepEqual([...new Set(r.bets)], [3000]);
});
