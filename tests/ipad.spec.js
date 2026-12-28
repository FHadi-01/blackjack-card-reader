'use strict';
const { test, expect: usual, chromium } = require('@playwright/test');
const expect = usual.configure({ timeout: 15000 }); // two pages and screen capture at once are slow on a busy computer
const fs = require('fs');
const path = require('path');
const R = require('../reader.js');
const P = require('../presser.js');
const readPng = require('../tools/png.js');
const pretend = require('./pretend.js');

// Stands in for the Bluetooth helper. What it is told to do happens on the pretend iPad.
const mouse = { now: { state: 'off', text: '' }, log: [], act: null, state: () => mouse.now, start: () => (mouse.now = { state: 'connected', text: 'The iPad is connected.' }), stop: () => (mouse.now = { state: 'off', text: '' }), async send(what, x, y) { mouse.log.push(what); await mouse.act(what, x, y); } };
const site = require('./site.js')(test, expect, () => mouse);

// Every screenshot is drawn with the table in the same place, as on a real iPad.
const W = 900, H = 660, AT = { x: 150, y: 20, k: 0.55 };
const where = (n) => { const a = R.locate(readPng(path.join(pretend.SCREENS, `${n}.png`))); return { src: pretend.picture(n), x: a.x, y: a.y, k: a.k }; };

// Where the pretend pointer is in the picture on the page, as parts of its width and height.
const spot = (page) => page.evaluate(() => {
  const v = document.getElementById('view'), d = v.getContext('2d').getImageData(0, 0, v.width, v.height).data, xs = [], ys = [];
  for (let i = 0; i < d.length; i += 4) if (d[i] > 210 && d[i + 1] < 60 && d[i + 2] > 210) { xs.push((i / 4) % v.width); ys.push(Math.floor(i / 4 / v.width)); }
  const mid = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  return xs.length < 8 ? null : [mid(xs) / v.width, mid(ys) / v.height];
});

test.beforeEach(() => { mouse.now = { state: 'off', text: '' }; mouse.log.length = 0; });

test('aims, plays five hands by itself with an 8,000 bet, with the tournament sidebar visible', async () => {
  test.setTimeout(170000);
  const browser = await pretend.open(chromium), timers = [];
  let over = false;
  try {
    const context = await browser.newContext({ viewport: { width: 1240, height: 940 } });
    const ipad = await context.newPage();
    await ipad.setContent(`<title>Pretend iPad</title><body style="margin:0;background:#111;overflow:hidden"><div style="position:absolute;left:20px;top:20px;width:1200px"><canvas id="c" width="${W}" height="${H}" style="width:100%;display:block"></canvas><i id="dot" style="position:absolute;width:14px;height:14px;margin:-7px;border-radius:50%;background:#f0f"></i></div><b id="clock" style="position:absolute;left:0;top:0;color:#444"></b>`);
    // The real game always moves. A tab that stands still may never send its last picture.
    await ipad.evaluate(() => { let n = 0; setInterval(() => { document.getElementById('clock').textContent = ++n % 10; }, 250); });
    const shots = Object.fromEntries(['bet', 'turn', '21', '19'].map((n) => [n, where(n)]));
    // lit: which betting buttons are bright. contest: whether the tournament panel is showing.
    const screen = { name: 'bet', lit: [], contest: true };
    const show = (change = {}) => ipad.evaluate(async ([shots, s, AT, buttons, H, W]) => {
      // Drawn out of sight first: a real screen never shows a half-finished picture.
      const hidden = document.createElement('canvas'); hidden.width = W; hidden.height = H;
      const x = hidden.getContext('2d', { willReadFrequently: true });
      const image = async (n) => { const i = new Image(); i.src = shots[n].src; await i.decode(); return i; };
      const unit = (ux, uy) => [AT.x + ux * AT.k, AT.y + uy * AT.k];
      const draw = async (n, box) => { const a = shots[n], f = AT.k / a.k, i = await image(n); x.save(); if (box) { x.beginPath(); x.rect(...unit(box[0], box[1]), (box[2] - box[0]) * AT.k, (box[3] - box[1]) * AT.k); x.clip(); } x.setTransform(f, 0, 0, f, AT.x - a.x * f, AT.y - a.y * f); x.drawImage(i, 0, 0); x.restore(); };
      x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
      await draw(s.name);
      for (const box of [[-105, 565, 75, 745], [925, 565, 1105, 745], [-200, 216, -31, 440], [1029, 216, 1204, 346]]) await draw('turn', box);
      if (!s.contest) { // carpet instead of the tournament panel
        const [l, t] = unit(-200, 216), w = Math.round(170 * AT.k), h = Math.round(224 * AT.k), c = document.createElement('canvas'); c.width = w; c.height = h;
        const q = c.getContext('2d'); q.translate(w, 0); q.scale(-1, 1); q.drawImage(x.canvas, l, t, w, h, 0, 0, w, h);
        x.fillStyle = '#23384a'; x.fillRect(...unit(1028, 215), 180 * AT.k, 135 * AT.k); x.drawImage(c, ...unit(1030, 216));
      }
      if (s.name === 'bet') for (const [name, [bx, by]] of Object.entries(buttons)) {
        const [l, t] = unit(bx - 90, by - 26), d = x.getImageData(l, t, 180 * AT.k, 52 * AT.k), on = s.lit.includes(name);
        for (let i = 0; i < d.data.length; i += 4) { const ink = Math.max(0, Math.min(1, (Math.min(d.data[i], d.data[i + 1]) - 60) / 90)), to = on ? [[0, 85, 130], [255, 255, 255]] : [[0, 50, 78], [90, 120, 140]]; for (let k = 0; k < 3; k++) d.data[i + k] = to[0][k] * (1 - ink) + to[1][k] * ink; }
        x.putImageData(d, l, t);
      }
      document.getElementById('c').getContext('2d').drawImage(hidden, 0, 0);
    }, [shots, Object.assign(screen, change), AT, R.BUTTONS, H, W]);
    const button = (x, y) => {
      const [ux, uy] = [(x * W - AT.x) / AT.k, (y * H - AT.y) / AT.k];
      const targets = [...Object.entries(R.BUTTONS), ...Object.entries(R.BETTING.chips).map(([n, p]) => [`chip-${n}`, p]), ['wager', R.BETTING.spot]];
      return targets.find(([, [tx, ty]]) => Math.abs(ux - tx) < 28 && Math.abs(uy - ty) < 28)?.[0] || 'missed';
    };

    const pressed = [], LAG = 900; // the mirrored picture of a real iPad is this late, in ms
    const later = (ms, change) => timers.push(setTimeout(() => show(change()).catch((e) => { if (!over) throw e; }), ms));
    let slow = 0;
    mouse.act = async (what, x, y) => {
      if (slow) await new Promise((r) => setTimeout(r, slow));
      await ipad.evaluate(([l, t]) => { const d = document.getElementById('dot').style; d.left = l; d.top = t; }, [`${x * 100}%`, `${y * 100}%`]);
      if (what !== 'press') return;
      const b = button(x, y);
      pressed.push(`${screen.name} ${b}`);
      if (screen.name === 'bet' && b.startsWith('chip-')) return;
      if (screen.name === 'bet' && b === 'wager') later(LAG, () => ({ lit: ['stand', 'hit', 'split', 'double'] }));
      else if (screen.name === 'bet' && b === 'stand') later(LAG, () => ({ lit: [] }));
      else if (screen.name === 'bet' && b === 'double' && screen.lit.includes('double')) later(LAG, () => ({ name: '21' })); // 7 and ace against 2
      else if (screen.name === '21') { later(LAG + 300, () => ({ name: '19' })); later(LAG + 3300, () => ({ name: 'bet', lit: [] })); /* the real game shows a result for 3 to 6 seconds */ }
    };
    await show();

    const page = await context.newPage();
    site.watch(page);
    await page.goto(site.url);
    await pretend.choose(expect, page, ipad);
    const go = page.getByRole('button', { name: 'Start pressing' });
    await page.getByText('Press the iPad’s buttons from here').click();
    await expect(go).toBeDisabled();
    await expect(page.locator('#ipad-status')).toHaveText('Off. Press Connect the iPad to begin.');
    await page.getByRole('button', { name: 'Connect the iPad' }).click();
    await expect(page.locator('#ipad-status')).toHaveText('The iPad is connected. Now press Set the aim, so I know where the buttons are on it.');
    await page.locator('#ipad-aim').click();
    // The usual place is tried first. This table is somewhere else on its screen, so the answer is no.
    await expect(page.locator('#aim-help')).toContainText('Is it on each one?');
    await page.getByRole('button', { name: 'No, let me show you' }).click();
    const spots = [];
    for (let i = 1; i <= 4; i++) {
      await expect(page.locator('#aim-help')).toContainText(`Click ${i} of 4`);
      // Find the pointer in the picture and click it, as a person would. It must have come to rest in the place meant by this step.
      let seen = null;
      await expect.poll(async () => { const p = await spot(page), still = p && seen && Math.hypot(p[0] - seen[0], p[1] - seen[1]) < 0.003; seen = p; return !!still && Math.hypot(p[0] - P.TARGETS[i - 1][0], p[1] - P.TARGETS[i - 1][1]) < 0.06; }, { intervals: [200], timeout: 15000 }).toBe(true);
      spots.push(seen);
      const view = await page.locator('#view').boundingBox();
      await page.mouse.click(view.x + seen[0] * view.width, view.y + seen[1] * view.height);
    }
    await expect(page.locator('#aim-help')).toContainText('visiting the four buttons');
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-aim.png`, fullPage: true });
    await page.getByRole('button', { name: 'Yes, use this' }).click();
    expect(pressed).toEqual([]); // aiming never presses
    console.log('pointer seen at', JSON.stringify(spots.map((p) => p.map((n) => Number(n.toFixed(3))))), 'picture', await page.evaluate(() => { const v = document.getElementById('view'); return `${v.width}x${v.height}`; }));

    await expect(go).toBeEnabled();
    await expect(page.locator('#odds')).toContainText('Bet 1,000'); // the advice while the game waits for a bet
    await expect(page.locator('#hud')).toHaveText('Bet 1,000');
    await page.locator('#ipad-bet').fill('8000');
    await page.locator('#ipad-deck').uncheck(); // the tray in the picture of the betting screen is empty, so every round looks like the end of a deck
    await page.locator('#ipad-hands').selectOption('5');
    await go.click();
    await expect.poll(() => pressed.length, { timeout: 40000 }).toBeGreaterThanOrEqual(5);
    // Your own clicks and keys send nothing while it presses by itself.
    await page.locator('#view').click({ position: { x: 200, y: 200 } });
    await expect(page.locator('#tap-note')).toHaveText('The autopilot is pressing. Press Stop or Esc first.');
    await page.keyboard.press('h');
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-play.png`, fullPage: true });
    await expect(page.locator('#ipad-status')).toContainText('Played 5 hands, as you asked.', { timeout: 110000 });
    expect(pressed).toEqual(Array(5).fill(['bet chip-5000', 'bet wager', 'bet chip-3000', 'bet wager', 'bet double', '21 stand']).flat());
    expect(new Map(site.lines('rounds.jsonl').map((r) => [r.id, r.hands[0].net]))).toEqual(new Map(site.lines('rounds.jsonl').map((r) => [r.id, 1])));
    await expect(page.locator('#rounds tbody tr')).toHaveCount(5);
    await expect(page.locator('#rounds tbody tr').first()).toContainText('Won');
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-five.png`, fullPage: true });

    // The sidebar stays visible, including when restarting after the hand limit.
    await expect(go).toBeEnabled();

    // Esc stops at once, and nothing is pressed afterwards.
    for (const running of [false, true]) {
      await expect(go).toBeEnabled();
      slow = running ? 0 : 400;
      await go.click();
      if (running) await expect(page.locator('#ipad-status')).toContainText('Reading the table');
      await page.keyboard.press('Escape');
      await expect(page.locator('#ipad-status')).toHaveText('Stopped by you.');
      const n = pressed.length;
      await page.waitForTimeout(2000);
      expect(pressed.length).toBe(n);
      await expect(page.locator('#ipad-status')).toHaveText('Stopped by you.');
    }
  } finally { over = true; timers.forEach(clearTimeout); await browser.close(); }
});

test('a click in the picture or a key is one tap on the iPad, with the tournament sidebar visible', async () => {
  test.setTimeout(90000);
  const browser = await pretend.open(chromium);
  try {
    // The same shape and the same place of the table as on a real 4:3 iPad.
    const context = await browser.newContext({ viewport: { width: 1240, height: 940 } }), ipad = await context.newPage();
    await ipad.setContent('<title>Pretend iPad</title><body style="margin:0;background:#111;overflow:hidden"><div style="position:absolute;left:60px;top:20px;width:1100px"><canvas id="c" width="1376" height="1032" style="width:100%;display:block"></canvas></div><b id="clock" style="position:absolute;left:0;top:0;color:#444"></b>');
    await ipad.evaluate(() => { let n = 0; setInterval(() => { document.getElementById('clock').textContent = ++n % 10; }, 250); });
    const show = (n) => ipad.evaluate(async ([shot, k]) => {
      const x = document.getElementById('c').getContext('2d'); x.fillStyle = '#223'; x.fillRect(0, 0, 1376, 1032);
      if (!shot) return;
      const i = new Image(), f = k / shot.k; i.src = shot.src; await i.decode();
      x.setTransform(f, 0, 0, f, 222 - shot.x * f, 13.66 - shot.y * f); x.drawImage(i, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0);
    }, [n && where(n), 0.932]);
    await show('bet');
    const taps = [];
    mouse.act = async (what, x, y) => { if (what === 'press') taps.push([x, y]); };

    const page = await context.newPage();
    // One failure below is made on purpose, so that one line in the console is expected.
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(site.url);
    await pretend.choose(expect, page, ipad);
    await show('37'); // your turn, with the tournament panel up; Stand and Hit are lit
    await expect(page.locator('#status')).toHaveText('Reading the hand');
    const view = page.locator('#view'), note = page.locator('#tap-note'), status = page.locator('#ipad-status'), go = page.locator('#ipad-go');
    // A place on the iPad, as a place in the picture on the page.
    const at = async (u, v) => { const b = await view.boundingBox(), s = await page.evaluate(() => { const c = document.getElementById('view'); return [c.width, c.height]; }); const sent = await ipad.evaluate(() => [innerWidth, innerHeight]); return { x: ((60 + u * 1100) / sent[0]) * b.width, y: ((20 + v * 825) / (sent[0] * s[1] / s[0])) * b.height }; };
    const near = (p, u, v) => Math.hypot(p[0] - u, p[1] - v) < 0.02;

    // Before it is set up, a click says which step is missing.
    await view.click({ position: await at(0.5, 0.5) });
    await expect(note).toContainText('connect it first');
    await page.getByRole('button', { name: 'Connect the iPad' }).click();
    await page.locator('#ipad-next').getByRole('button', { name: 'Set the aim' }).click();
    await expect(page.locator('#aim-help')).toContainText('Is it on each one?');
    await expect.poll(() => mouse.log.length, { timeout: 20000 }).toBeGreaterThan(3);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-guess.png` });
    await page.getByRole('button', { name: 'Yes, use this' }).click(); // one answer is enough here
    await expect(note).toContainText('Done. A click in this picture now taps the iPad.');
    expect(taps).toEqual([]);

    await expect(status).toContainText('Ready.');
    await expect(go).toBeEnabled();
    await view.click({ position: await at(0.75, 0.88) }); // Stand
    await expect.poll(() => taps.length, { timeout: 15000 }).toBe(1);
    expect(near(taps[0], 0.75, 0.88), `landed at ${taps[0]}`).toBe(true);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-tap.png` });

    // Keys: only a lit button, one tap for each press, and never while a list has the focus.
    // A slow computer may need longer: first the tap itself, then the pointer going back to its rest.
    const settled = async (n, rests = true) => {
      await expect.poll(() => taps.length, { timeout: 15000 }).toBe(n);
      if (rests) await expect.poll(() => mouse.log.at(-1), { timeout: 15000 }).toBe('point');
      await page.waitForTimeout(700);
      expect(taps.length).toBe(n);
    };
    await settled(1);
    await page.keyboard.down('h'); await page.keyboard.down('h'); await page.keyboard.down('h'); await page.keyboard.up('h');
    await settled(2);
    const [hx, hy] = P.aimAt(P.USUAL, ...R.BUTTONS.hit);
    expect(near(taps[1], hx, hy), `landed at ${taps[1]}`).toBe(true);
    await page.keyboard.press('p');
    await expect(note).toHaveText('Split is not lit, so nothing was pressed.');
    await page.locator('#ipad-hands').focus(); await page.keyboard.press('h'); await page.locator('#ipad-hands').blur();
    await page.keyboard.press('Control+h');
    await settled(2);

    // Another screen of the game: a click still works, and lands where it should.
    await show(null);
    await expect(page.locator('#status')).toContainText('I can’t see the blue table');
    await view.click({ position: await at(0.05, 0.06) });
    await expect.poll(() => taps.length, { timeout: 15000 }).toBe(3);
    expect(near(taps[2], 0.05, 0.06), `landed at ${taps[2]}`).toBe(true);

    // When the iPad does not take it, you are told.
    mouse.act = async () => { throw new Error('The iPad did not answer in time.'); };
    await page.waitForTimeout(400);
    await view.click({ position: await at(0.5, 0.5) });
    await expect(note).toContainText('can’t be sure that tap arrived');

    expect(errors).toEqual([expect.stringContaining('500')]);

    // Switched off, a click does nothing, and that is remembered.
    mouse.act = async (what, x, y) => { if (what === 'press') taps.push([x, y]); };
    await page.getByLabel('Click to tap the iPad').uncheck();
    await view.click({ position: await at(0.5, 0.5) }); await page.keyboard.press('s');
    await settled(3, false);
    await page.reload();
    await expect(page.getByLabel('Click to tap the iPad')).not.toBeChecked();
    expect(errors.length).toBe(1);

    // Every tap is in the log, also the one that did not arrive.
    const file = fs.readdirSync(site.file('.')).find((f) => f.startsWith('log-')), log = site.lines(file);
    expect(log.filter((e) => e.type === 'press').map((e) => [e.by, e.sent])).toEqual([['you', true], ['you', true], ['you', true], ['you', false]]);
    expect(log.map((e) => e.type)).toContain('aim');
  } finally { await browser.close(); }
});


for (const answer of ['No', 'Yes']) test(`answers ${answer} to insurance from the displayed advice and saves the finished hand`, async () => {
  test.setTimeout(90000);
  const browser = await pretend.open(chromium);
  try {
    const context = await browser.newContext({ viewport: { width: 1240, height: 940 } }), ipad = await context.newPage();
    // Room is left below: the browser's own bar about sharing can take some height, and a button that is cut off is never pressed.
    await ipad.setContent('<title>Pretend iPad</title><body style="margin:0;background:#111;overflow:hidden"><canvas id="c" width="1376" height="1032" style="position:absolute;left:60px;top:20px;width:1100px"></canvas><b id="clock" style="position:absolute;left:0;top:0;color:#444"></b>');
    await ipad.evaluate(() => { let n = 0; setInterval(() => { document.getElementById('clock').textContent = ++n; }, 250); });
    const show = (name) => ipad.evaluate(async (shot) => {
      const x = document.getElementById('c').getContext('2d'), i = new Image(), f = 0.932 / shot.k;
      x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#111'; x.fillRect(0, 0, 1376, 1032);
      i.src = shot.src; await i.decode(); x.setTransform(f, 0, 0, f, 222 - shot.x * f, 13.66 - shot.y * f); x.drawImage(i, 0, 0);
    }, where(name));
    await show('bet');
    const taps = [];
    mouse.act = async (what, x, y) => { if (what === 'press') taps.push([x, y]); };
    const page = await context.newPage(); site.watch(page);
    // Yes is only right when many small cards are gone. So pretend that 30 of them were seen before; the page still decides by itself.
    if (answer === 'Yes') await page.route('**/tracker.js', async (route) => {
      const real = await route.fetch();
      await route.fulfill({ response: real, body: `${await real.text()};{ const real = Tracker.insurance; Tracker.insurance = (o) => real({ ...o, seen: [...(o.seen || []), ...'23456'.repeat(6)] }); }` });
    });
    await page.goto(site.url); await pretend.choose(expect, page, ipad);
    await page.locator('#ipad summary').click();
    await page.getByRole('button', { name: 'Connect the iPad' }).click();
    await page.locator('#ipad-aim').click();
    await expect(page.locator('#aim-help')).toContainText('Is it on each one?');
    await page.getByRole('button', { name: 'Yes, use this' }).click();
    await show('39');
    await expect(page.locator('#odds')).toContainText(answer === 'Yes' ? 'Take insurance' : 'No insurance');
    await page.locator('#ipad-deck').uncheck(); // the tray in the picture of the betting screen is empty, so every round looks like the end of a deck
    await page.locator('#ipad-hands').selectOption('1');
    await page.getByRole('button', { name: 'Start pressing' }).click();
    await expect.poll(() => taps.length).toBe(1);
    const target = P.aimAt(P.USUAL, ...R.BUTTONS[answer === 'Yes' ? 'hit' : 'stand']);
    expect(Math.hypot(taps[0][0] - target[0], taps[0][1] - target[1])).toBeLessThan(0.001);
    await page.waitForTimeout(1600); // delayed picture must not repeat the answer
    expect(taps.length).toBe(1);
    await show('40');
    await expect(page.locator('#odds')).toContainText('Lost');
    await show('bet');
    await expect(page.locator('#rounds tbody tr')).toHaveCount(1);
    await expect(page.locator('#rounds tbody tr')).toContainText('Lost');
    await show('bet');
    await expect(page.locator('#ipad-status')).toContainText('Played 1 hand, as you asked.');
    expect(taps.length).toBe(1);
  } finally { await browser.close(); }
});

test('buys in again when the chips are gone, and never while the autopilot is off', async () => {
  test.setTimeout(90000);
  const browser = await pretend.open(chromium);
  try {
    const context = await browser.newContext({ viewport: { width: 1240, height: 940 } }), ipad = await context.newPage();
    await ipad.setContent('<title>Pretend iPad</title><body style="margin:0;background:#111;overflow:hidden"><canvas id="c" width="1376" height="1032" style="position:absolute;left:60px;top:20px;width:1100px"></canvas><b id="clock" style="position:absolute;left:0;top:0;color:#444"></b>');
    await ipad.evaluate(() => { let n = 0; setInterval(() => { document.getElementById('clock').textContent = ++n; }, 250); });
    const AT = { x: 222, y: 13.66, k: 0.932 }, draw = (shot, seats, tick) => ipad.evaluate(async ([list, AT, tick]) => {
      const x = document.getElementById('c').getContext('2d');
      x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#111'; x.fillRect(0, 0, 1376, 1032);
      for (const [shot, boxes] of list) {
        const i = new Image(), f = AT.k / shot.k; i.src = shot.src; await i.decode();
        for (const b of boxes || [null]) { x.save(); if (b) { x.beginPath(); x.rect(AT.x + b[0] * AT.k, AT.y + b[1] * AT.k, (b[2] - b[0]) * AT.k, (b[3] - b[1]) * AT.k); x.clip(); } x.setTransform(f, 0, 0, f, AT.x - shot.x * f, AT.y - shot.y * f); x.drawImage(i, 0, 0); x.restore(); }
      }
      if (tick) { x.fillStyle = '#fff'; x.fillRect(466, 632, 14, 14); }
    }, [seats ? [[shot], [seats, [[-105, 565, 75, 745], [925, 565, 1105, 745]]]] : [[shot]], AT, tick]);
    const table = () => draw(where('bet'), where('turn')), windowOpen = (tick) => draw({ src: pretend.picture('buy-in'), ...AT }, null, tick);
    await table();
    const taps = [], spot = (p) => P.aimAt(P.USUAL, ...p), near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01;
    mouse.act = async (what, x, y) => {
      if (what !== 'press') return;
      const name = near([x, y], spot(R.BUYIN.rebuy)) ? 'rebuy' : near([x, y], spot(R.BUYIN.play)) ? 'play' : 'other';
      taps.push(name);
      if (name === 'rebuy') await windowOpen(true); else if (name === 'play') await table();
    };
    const page = await context.newPage(); site.watch(page);
    await page.goto(site.url); await pretend.choose(expect, page, ipad);
    await page.locator('#ipad summary').click();
    await page.getByRole('button', { name: 'Connect the iPad' }).click();
    await page.locator('#ipad-aim').click();
    await page.getByRole('button', { name: 'Yes, use this' }).click();
    const go = page.locator('#ipad-go');
    await expect(go).toBeEnabled();
    await expect(page.locator('#ipad-more')).toBeChecked();
    await expect(page.locator('#ipad-ahead')).toBeChecked();
    await windowOpen();
    await page.waitForTimeout(3000);
    expect(taps).toEqual([]);
    await expect(page.locator('#odds')).toContainText('New chips needed');
    // At a new table the window is there first, so it can be started from there.
    await expect(go).toBeEnabled();
    await go.click();
    await expect.poll(() => taps.filter((t) => t !== 'other'), { timeout: 30000 }).toEqual(['rebuy', 'play']);
    await expect.poll(() => taps.at(-1), { timeout: 15000 }).toBe('other');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1500); // a tap may still be on its way
    taps.length = 0;
    await table();
    await expect(go).toBeEnabled();
    await go.click();
    await expect(page.locator('#ipad-status')).toContainText('0 hands'); // it really runs; until then it needs to see the table
    await ipad.setViewportSize({ width: 1240, height: 886 }); // the shared picture may change size at any moment
    await windowOpen();
    await expect.poll(() => taps.filter((t) => t !== 'other'), { timeout: 30000, message: 'taps on the buy-in window' }).toEqual(['rebuy', 'play']).catch(async (e) => { throw new Error(`${e.message}\nThe page said: ${await page.locator('#ipad-status').textContent()}`); });
    await expect.poll(() => taps.at(-1), { timeout: 15000 }).toBe('other'); // the next bet goes down
    await expect(go).toHaveText('Stop (Esc)');
    await page.keyboard.press('Escape');
  } finally { await browser.close(); }
});
