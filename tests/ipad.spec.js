'use strict';
const { test, expect, chromium } = require('@playwright/test');
const path = require('path');
const R = require('../reader.js');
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

test('aims, presses Repeat, Deal and the best move on a pretend iPad, and stops for a tournament', async () => {
  test.setTimeout(120000);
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
    const screen = { name: 'bet', lit: ['hit'], contest: false };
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
    const button = (x, y) => Object.keys(R.BUTTONS).find((b) => { const [ux, uy] = [(x * W - AT.x) / AT.k, (y * H - AT.y) / AT.k]; return Math.abs(ux - R.BUTTONS[b][0]) < 90 && Math.abs(uy - R.BUTTONS[b][1]) < 26; }) || 'missed';

    const pressed = [];
    let hands = 0;
    const later = (ms, change) => timers.push(setTimeout(() => show(change()).catch((e) => { if (!over) throw e; }), ms));
    let slow = 0;
    mouse.act = async (what, x, y) => {
      if (slow) await new Promise((r) => setTimeout(r, slow));
      await ipad.evaluate(([l, t]) => { const d = document.getElementById('dot').style; d.left = l; d.top = t; }, [`${x * 100}%`, `${y * 100}%`]);
      if (what !== 'press') return;
      const b = button(x, y);
      pressed.push(`${screen.name} ${b}`);
      if (screen.name === 'bet' && !screen.lit.includes(b)) return; // a dimmed button does nothing
      if (screen.name === 'bet' && b === 'hit') await show({ lit: ['double'] });
      else if (screen.name === 'bet' && b === 'double') await show({ name: '21' }); // 7 and ace against 2
      else if (screen.name === '21') { hands++; later(300, () => ({ name: '19' })); later(1900, () => ({ name: 'bet', lit: ['hit'], contest: hands === 2 })); }
    };
    await show();

    const page = await context.newPage();
    site.watch(page);
    await page.goto(site.url);
    await pretend.choose(expect, page, ipad);
    const go = page.getByRole('button', { name: 'Start pressing' });
    await page.getByText('Let the autopilot press the buttons').click();
    await expect(go).toBeDisabled();
    await page.getByRole('button', { name: 'Connect the iPad' }).click();
    await page.getByRole('button', { name: 'Set the aim' }).click();
    const spots = [[-1, -1]];
    for (let i = 1; i <= 4; i++) {
      await expect(page.locator('#aim-help')).toContainText(`Click ${i} of 4`);
      // Find the pointer in the picture and click it, as a person would. It must have moved and come to rest.
      let seen = null;
      await expect.poll(async () => { const p = await spot(page), still = p && seen && Math.hypot(p[0] - seen[0], p[1] - seen[1]) < 0.003; seen = p; return !!still && Math.hypot(p[0] - spots.at(-1)[0], p[1] - spots.at(-1)[1]) > 0.05; }, { intervals: [200], timeout: 15000 }).toBe(true);
      spots.push(seen);
      const view = await page.locator('#view').boundingBox();
      await page.mouse.click(view.x + seen[0] * view.width, view.y + seen[1] * view.height);
    }
    await expect(page.locator('#aim-help')).toContainText('visiting the four buttons');
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-aim.png`, fullPage: true });
    await page.getByRole('button', { name: 'Yes, use this' }).click();
    expect(pressed).toEqual([]); // aiming never presses
    console.log('pointer seen at', JSON.stringify(spots.slice(1).map((p) => p.map((n) => Number(n.toFixed(3))))), 'picture', await page.evaluate(() => { const v = document.getElementById('view'); return `${v.width}x${v.height}`; }));

    await expect(go).toBeEnabled();
    await go.click();
    await expect.poll(() => pressed.length, { timeout: 40000 }).toBeGreaterThanOrEqual(4);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-play.png`, fullPage: true });
    await expect(page.locator('#ipad-status')).toContainText('A tournament is showing', { timeout: 40000 });
    const round = ['bet hit', 'bet double', '21 stand'];
    expect(pressed).toEqual([...round, ...round]);
    await expect(go).toBeDisabled();
    await expect.poll(() => site.lines('rounds.jsonl').map((r) => r.hands[0].net)).toEqual([1, 1]);

    // Esc stops at once, and nothing is pressed afterwards: while it is still starting, and while it runs.
    await show({ contest: false });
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
