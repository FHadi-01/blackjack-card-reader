'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { EventEmitter } = require('events');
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
function rehearsal({ change = () => {}, fail, react = true } = {}) {
  let seed = 5; const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const game = G.createGame({ T, rules: RULES, mode: 'fresh', random }), pressed = [], records = [];
  let hand = null, placed = false, id = 0, time = 0, saved = true;
  const presser = P.createPresser({
    createAutopilot, advise: (v, i) => T.advise(B, RULES, { hand: v.hands[i].cards, up: v.up, others: v.hands.filter((_, k) => k !== i).flatMap((h) => h.cards), split: v.split }),
    press: async (b) => {
      if (fail) throw new Error(fail);
      const betting = !hand || hand.over;
      pressed.push(betting ? { hit: 'REPEAT', double: 'DEAL' }[b] || `WRONG ${b}` : b);
      if (!react) return;
      if (!betting) { assert.ok(hand.legal[b], `${b} was not on offer`); hand = game.act(b); return; }
      if (b === 'hit') placed = true; else { assert.ok(placed); hand = game.deal(1); id++; placed = false; saved = false; }
    },
  });
  function now() {
    const betting = !hand || hand.over;
    const buttons = betting ? { ...NONE, hit: !placed, double: placed } : hand.legal;
    const n = { connected: true, aimed: true, reading: { stage: betting ? 'bet' : 'play', buttons, alone: true, contest: false }, state: betting ? null : { dealerDone: false, hands: hand.hands.map(() => ({ kind: null })) },
      view: betting ? null : { id, betting: false, turn: hand.turn, legal: hand.legal, active: hand.active, up: hand.up.rank, split: hand.split, hands: hand.hands.map((h) => ({ cards: h.cards.map((c) => c.rank), known: true, check: 'agrees' })) } };
    change(n, { pressed, records, time });
    return n;
  }
  async function tick() {
    if (hand && hand.over && !saved) { saved = true; const r = game.record(); records.push(r); presser.finished(r); }
    const s = presser.step(now(), (time += 160)); await settle(); return s;
  }
  return { presser, pressed, records, now, tick, async run(most = 4000) { let s; for (let i = 0; i < most; i++) { s = await tick(); if (!s.on) break; } return s; } };
}

test('it plays whole hands with Repeat, Deal and the best moves, and stops at the hand limit', async () => {
  const r = rehearsal();
  await r.tick();
  assert.equal(r.presser.start(r.now(), { hands: 25, loss: 50 }), true);
  const s = await r.run();
  assert.equal(s.why, 'Played 25 hands, as you asked.');
  assert.equal(r.records.length, 25);
  assert.deepEqual([r.pressed.filter((p) => p === 'REPEAT').length, r.pressed.filter((p) => p === 'DEAL').length, r.pressed.filter((p) => /WRONG/.test(p)).length], [25, 25, 0]);
  assert.ok(r.pressed.includes('stand') && r.pressed.includes('hit'));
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

test('it will not start where others play, in a tournament, or before it is ready', async () => {
  for (const [change, why] of [
    [(n) => { n.reading.contest = true; }, /tournament is showing/], [(n) => { n.reading.contest = null; }, /can’t see whether this is a tournament/],
    [(n) => { n.reading.alone = false; }, /both other seats are free/], [(n) => { n.connected = false; }, /disconnected/], [(n) => { n.aimed = false; }, /aim is missing/], [(n) => { n.reading = null; }, /seats/]]) {
    const r = rehearsal({ change });
    assert.equal(r.presser.start(r.now(), { hands: 10, loss: 5 }), false);
    const s = await r.tick();
    assert.match(s.why, why);
    assert.deepEqual([s.on, s.ready, r.pressed], [false, false, []]);
  }
});

test('it stops soon after someone sits down or a tournament starts, and presses nothing meanwhile', async () => {
  for (const spoil of [(n) => { n.reading.alone = false; }, (n) => { n.reading.contest = true; }]) {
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
  assert.deepEqual(r.pressed, ['REPEAT', 'DEAL']);
  assert.equal(r.presser.on, true); // waiting for you to answer it
});

test('it presses Repeat only once, never waits forever, and reports a failed press', async () => {
  const r = rehearsal({ react: false });
  r.presser.start(r.now(), { hands: 10, loss: 5 });
  assert.match((await r.run(200)).why, /Deal did not light up/);
  assert.deepEqual(r.pressed, ['REPEAT']);
  const f = rehearsal({ fail: 'The iPad did not take it.' });
  f.presser.start(f.now(), { hands: 10, loss: 5 });
  assert.equal((await f.run(50)).why, 'Could not press Repeat: The iPad did not take it.');
  const first = rehearsal({ change: (n) => { if (n.reading.stage === 'bet') n.reading.buttons = NONE; } });
  first.presser.start(first.now(), { hands: 10, loss: 5 });
  assert.match((await first.tick()).wait, /first bet by hand/);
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
