'use strict';
// The real page with made-up readings and a made-up clock, so a whole evening takes seconds: what it
// says and saves when the table goes out of sight, a shuffle is missed or a card is misread.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const site = require('./site.js')(test, expect);
const { SCREENS } = require('./pretend.js');
const T = require('../tracker.js');
const R = require('../reader.js');
const P = require('../presser.js');

// Runs in the page before its own scripts: window.W holds the picture that is "seen" and the time.
function fake() {
  const W = window.W = { now: 1798400000000, at: null, reading: null, tick: null };
  const real = window.Worker;
  window.Worker = function (url) { return /tick\.js/.test(url) ? { set onmessage(f) { W.tick = () => f({}); }, postMessage() {} } : new real(url); };
  Date.now = () => W.now;
  let reader;
  Object.defineProperty(window, 'Reader', { configurable: true, get: () => reader, set(v) { reader = v; v.locate = () => W.at; v.read = () => W.reading; } });
  navigator.mediaDevices.getDisplayMedia = async () => {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = 1000; c.height = 750;
    setInterval(() => { x.fillStyle = x.fillStyle === '#111111' ? '#121212' : '#111111'; x.fillRect(0, 0, 1000, 750); }, 50);
    return c.captureStream(30);
  };
}

const LIT = { stand: true, hit: true, split: false, double: true };
const cards = (text) => text.split(' ').filter(Boolean).map((c, i) => ({ ...(c === '#' ? { state: 'back' } : { state: 'read', rank: c.slice(0, -1), suit: c.slice(-1), score: 0.95 }), box: { x: 450 + 25 * i, y: 440, w: 20, h: 60 } }));
const badge = (text, kind = 'waiting') => (text ? { kind, text: String(text), score: 0.95 } : null);
// One reading: my cards and what the game says they make, the dealer's cards, and more. No cards: an empty table before a bet.
const table = (mine, total, dealer = '', more = {}) => ({
  hands: mine ? [{ l: 450, cards: cards(mine), badge: badge(total, more.kind) }] : [], dealer: { cards: cards(dealer), badge: badge(more.house) },
  doubled: false, tray: more.tray === undefined ? 0.9 : more.tray, buttons: LIT, stage: mine ? 'play' : 'bet', pointer: null, balance: { text: String(more.chips || 50000), score: 0.95 },
});
const EMPTY = [table('', 0), 8], TURN = [table('10h 4s', 14, '9c #', { house: 9 }), 8], LOST = [table('10h 4s', 14, '9c Kd', { house: 19, kind: 'lost' }), 6];

async function open(page) {
  site.watch(page);
  await page.addInitScript(fake);
  await page.goto(site.url);
  await share(page);
}
async function share(page) {
  await page.getByRole('button', { name: 'Choose the iPad window' }).click();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(async () => { await page.evaluate(() => window.W.tick()); await expect(page.locator('#status')).not.toHaveText(/^Connected|^Not connected/, { timeout: 100 }); }).toPass();
}
// Steps of [reading, how many pictures, milliseconds between them]. null: no table in the picture, 'zoom': the game's Zoom is on.
const play = (page, ...steps) => page.evaluate((list) => {
  const { W } = window;
  for (const [r, times, gap = 160] of list) {
    W.at = r ? { x: 150, y: 20, k: 0.7, width: 700, small: false, ...(r === 'zoom' ? { zoom: true } : {}) } : null;
    W.reading = r === 'zoom' ? null : r;
    for (let i = 0; i < times; i++) { W.now += gap; W.tick(); }
  }
}, steps);
const saved = () => T.latest(site.lines('rounds.jsonl')).map((r) => [r.hands[0].cards.join(' '), r.hands[0].net]);
const logged = () => fs.readdirSync(site.file('.')).filter((f) => f.startsWith('log-')).flatMap((f) => site.lines(f));

test('says where the table went after two seconds, and calls the move again at once', async ({ page }) => {
  await open(page);
  const call = page.locator('#odds .call'), line = page.locator('#now strong');
  await play(page, EMPTY, TURN);
  await expect(call).toHaveText('Hit');
  await play(page, [null, 6]); // one second
  await expect(call).toHaveText('Hit');
  await play(page, [null, 10]);
  await expect(call).toHaveText('Where is the table?');
  await expect(line).toHaveText('Where is the table?');
  await play(page, [TURN[0], 1]);
  await expect(call).toHaveText('Hit');
  await expect(line).toHaveText('Hit');
  // The same with Zoom, which says so at once.
  await play(page, ['zoom', 20]);
  await expect(call).toHaveText('Untick ZOOM');
  await play(page, [TURN[0], 1]);
  await expect(call).toHaveText('Hit');
});

test('a hand is saved once when the table is gone for minutes or the picture stops', async ({ page }) => {
  await open(page);
  await play(page, EMPTY, TURN, ['zoom', 200, 1000], TURN);
  await page.getByRole('button', { name: 'Stop' }).click();
  await share(page);
  await play(page, TURN);
  await expect(page.locator('#odds .call')).toHaveText('Hit');
  await play(page, LOST, EMPTY);
  await expect(page.locator('#rounds tbody tr')).toHaveCount(1);
  await expect(page.locator('#count dd').first()).toHaveText('4 of 312');
  expect(saved()).toEqual([['10h 4s', -1]]);
  // A finished hand is saved when you stop, and a kept one when a screenshot is opened. That one is only a try-out.
  await play(page, [table('8h 9s', 17, '9c #', { house: 9 }), 8], [table('8h 9s', 17, '9c Kd', { house: 19, kind: 'lost' }), 6]);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(saved).toHaveLength(2);
  await share(page);
  await play(page, EMPTY, TURN);
  await page.getByRole('button', { name: 'Stop' }).click();
  expect(saved()).toHaveLength(2);
  await page.locator('#file').setInputFiles(path.join(SCREENS, '14.png'));
  await expect.poll(saved).toEqual([['10h 4s', -1], ['8h 9s', -1], ['10h 4s', null]]);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('#count dd').first()).toHaveText('11 of 312');
});

test('says to check the cards when they do not make what the game shows', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await open(page);
  const call = page.locator('#odds .call'), wrong = (mine, total) => [table(mine, total, '9c #', { house: 9 }), 8];
  await play(page, EMPTY, wrong('8h 6s', 16)); // the 8 is really a 10
  await expect(call).toHaveText('Check the cards');
  await expect(page.locator('#odds')).toContainText('Your cards make 14, but the game shows 16. Tap the wrong one under the picture to correct it.');
  await expect(page.locator('#now')).toHaveText('Check the cards'); // and no chances beside it
  await page.getByRole('button', { name: '8, change it' }).click();
  await page.locator('#ask').getByRole('button', { name: '10', exact: true }).click();
  await expect(call).toHaveText('Hit');
  // More than 21 by a misread card is not a bust.
  await play(page, wrong('8h 6s 9d', 21));
  await expect(call).toHaveText('Check the cards');
});

test('counts again when a shuffle was missed', async ({ page }) => {
  await open(page);
  const played = page.locator('#count dd').first(), said = page.locator('#count > p');
  const round = (mine, total) => [[table(mine, total, '9c #', { house: 9 }), 4], [table(mine, total, '9c Kd', { house: 19, kind: 'lost' }), 5], EMPTY];
  // Six decks hold 24 twos. Three hands of eight are possible, a fourth is not.
  const twos = round('2h 2s 2d 2c 2h 2s 2d 2c', 16);
  await play(page, EMPTY, ...twos, ...twos, ...twos);
  await expect(played).toHaveText('30 of 312');
  await expect(said).not.toContainText('again');
  await play(page, [table('2h 7s', 9, '9c #', { house: 9 }), 8]);
  await expect(page.locator('#odds .call')).toHaveText('Hit');
  await expect(played).toHaveText('3 of 312');
  await expect(said).toContainText(/I started counting again at .*, because more cards had gone by than six decks can deal, so I missed a shuffle\.$/);
  await expect.poll(() => logged().filter((e) => e.type === 'recount').map((e) => [e.why, e.played]), { timeout: 10000 }).toEqual([['too many cards', 30]]);
});

test('counts again when the tray is emptied between two hands', async ({ page }) => {
  await open(page);
  const played = page.locator('#count dd').first(), said = page.locator('#count > p'), bare = (n, more) => [{ ...table('', 0, '', { tray: 0 }), ...more }, n];
  await play(page, EMPTY, TURN, LOST, EMPTY, bare(6));
  await expect(played).toHaveText('4 of 312');
  await play(page, bare(4));
  await expect(played).toHaveText('0 of 312');
  await expect(said).toContainText('Counting since the shuffle at');
  // The first cards of a new deck are not in the tray yet when the next bet is placed.
  await play(page, [table('10h 4s', 14, '9c #', { house: 9, tray: 0 }), 8], [table('10h 4s', 14, '9c Kd', { house: 19, kind: 'lost', tray: 0 }), 6], bare(30));
  await expect(played).toHaveText('4 of 312');
  // Something in front of the table can look like an empty tray, but then the buttons are gone too.
  await play(page, EMPTY, bare(30, { buttons: null, stage: null }));
  await expect(played).toHaveText('4 of 312');
});

test('says why a round has no profit', async ({ page }) => {
  const round = (i, more) => ({ id: `r${i}`, session: 'before', source: 'live', deck: 'carry', start: 1798300000000 + i, hands: [{ cards: ['10h', '6d'], total: 16, result: 'lost', doubled: false, net: -1 }], split: false, dealer: { cards: ['4s', '10c', '6h'], total: 20 }, up: '4', emptyTray: false, complete: true, problems: [], moves: [], profit: null, balance: null, ...more });
  const known = round(1, { bet: 5000, profit: -5000, balance: 45000 }), noBet = round(2, { bet: null }), noPay = round(3, { bet: 5000 });
  const says = async (...rounds) => { fs.writeFileSync(site.file('rounds.jsonl'), rounds.map((r) => JSON.stringify(r)).join('\n') + '\n'); await page.goto(site.url); return expect(page.locator('#money')); };
  site.watch(page);
  await (await says(known, noBet)).toContainText('1 round is not in these totals, because I could not see the bet in chips. In bets it comes to −1.0 bet.');
  await (await says(known, noPay)).toContainText('1 round is not in these totals, because the chips did not show what it paid. In bets it comes to −1.0 bet.');
  await (await says(known, noBet, noPay)).toContainText('2 rounds are not in these totals, because I could not see the bet in chips, or the chips did not show what they paid. In bets they come to −2.0 bets.');
});

test('a computer too slow for every picture skips some, and the page never freezes', async ({ page }) => {
  site.watch(page);
  // The real timer, with a reader that needs 400 ms for each picture until W.slow is 0.
  await page.addInitScript(() => {
    const W = window.W = { slow: 400, looks: 0 };
    let reader;
    Object.defineProperty(window, 'Reader', { configurable: true, get: () => reader, set(v) { reader = v; v.locate = () => { W.looks++; const end = performance.now() + W.slow; while (performance.now() < end); return null; }; } });
    navigator.mediaDevices.getDisplayMedia = async () => {
      const c = document.createElement('canvas'), x = c.getContext('2d');
      c.width = 400; c.height = 300;
      setInterval(() => { x.fillStyle = x.fillStyle === '#111111' ? '#121212' : '#111111'; x.fillRect(0, 0, 400, 300); }, 50);
      return c.captureStream(30);
    };
  });
  await page.goto(site.url);
  await page.getByRole('button', { name: 'Choose the iPad window' }).click();
  await page.waitForFunction(() => window.W.looks > 8);
  // With the slowness gone, only the usual six pictures a second follow: nothing was waiting in line.
  const burst = await page.evaluate(async () => {
    const { W } = window; W.slow = 0;
    const before = W.looks; await new Promise((r) => { setTimeout(r, 500); });
    return W.looks - before;
  });
  expect(burst).toBeLessThanOrEqual(4);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('#status')).toContainText('Not connected');
});

test('keeps the count over a reload, lists the deck that ended, and one button resets everything', async ({ page }) => {
  await open(page);
  const played = page.locator('#count dd').first(), empty = (n) => [{ ...table('', 0, '', { tray: 0 }) }, n];
  await play(page, EMPTY, TURN, LOST, EMPTY);
  await expect(played).toHaveText('4 of 312');
  await page.reload(); await share(page);
  await expect(played).toHaveText('4 of 312');
  await play(page, EMPTY, TURN, LOST, EMPTY);
  await expect(played).toHaveText('8 of 312');
  await play(page, empty(14));
  await expect(played).toHaveText('0 of 312');
  const ended = page.locator('#last-deck');
  await expect(ended).toContainText('8 cards seen, 304 never dealt');
  await expect(ended).toContainText('I did not see this deck from its first card');
  await expect(ended.locator('.n')).toHaveText(['0', '0', '0', '2', '0', '0', '0', '0', '2', '2', '0', '0', '2']);
  await play(page, EMPTY, TURN, LOST, EMPTY);
  await expect(page.locator('#rounds tbody tr')).toHaveCount(3);

  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset every statistic' }).click();
  await expect(page.locator('#reset-status')).toHaveText('Everything is back to zero.');
  await expect(played).toHaveText('0 of 312');
  await expect(ended).toHaveCount(0);
  await expect(page.locator('#rounds tbody tr')).toHaveCount(0);
  await expect(page.locator('#ipad-behind')).toContainText('you are even');
  await page.reload();
  await expect(played).toHaveText('0 of 312');
  expect(site.lines('rounds.jsonl')).toEqual([]);
});

test('a lit Repeat button proves there are chips, whatever the number seems to say', async ({ page }) => {
  await open(page);
  const zero = (lit) => [{ ...table('', 0, '', { chips: '0' }), buttons: { stand: false, hit: lit, split: false, double: false } }, 8];
  await play(page, zero(false));
  await expect(page.locator('#odds')).toContainText('Not enough chips');
  await page.reload(); await share(page);
  await play(page, zero(true));
  await expect(page.locator('#odds')).toContainText('Bet 1,000');
});

test('the buy-in window is not taken for a zoomed-in table', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { window.Reader.readBuyIn = () => ({ ticked: false }); });
  await play(page, ['zoom', 8]);
  await expect(page.locator('#odds')).toContainText('New chips needed');
  await expect(page.locator('#status')).toHaveText('The game asks how many chips to take');
});

test('says so when the reset did not work', async ({ page }) => {
  await page.route('**/api/reset-data', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"disk full"}' }));
  page.on('dialog', (d) => d.accept());
  await page.goto(site.url);
  await page.getByRole('button', { name: 'Reset every statistic' }).click();
  await expect(page.locator('#reset-status')).toContainText('Could not reset: disk full');
});

test('says when the page runs old code, and reloads on request', async ({ page }) => {
  let extra = '', asked = 0;
  await page.route('**/charts.js', async (route) => { asked++; const r = await route.fetch(); await route.fulfill({ response: r, body: `${await r.text()}${extra}` }); });
  await open(page);
  const look = async () => { const n = asked; await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await expect.poll(() => asked).toBeGreaterThan(n); await page.waitForTimeout(300); };
  await expect.poll(() => asked).toBeGreaterThan(1); // once as a script, once to compare
  await look(); await look();
  await expect(page.locator('#newer')).toBeHidden();
  extra = '\n// changed';
  await look(); await expect(page.locator('#newer')).toBeHidden(); // perhaps still being written
  await look(); await expect(page.locator('#newer')).toContainText('There is a newer version of this page');
  await page.getByRole('button', { name: 'Reload now' }).click();
  await expect(page.getByRole('button', { name: 'Choose the iPad window' })).toBeVisible();
  await look(); await look();
  await expect(page.locator('#newer')).toBeHidden();
});

test('ahead at about even odds, the next bet is higher until you untick it', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('ipad-bet', '1000'); localStorage.setItem('ipad-net', '5000'); });
  await open(page);
  await page.evaluate(([r, times]) => {
    const { W } = window; W.at = { x: 150, y: 20, k: 0.7, width: 700, small: false }; W.reading = r;
    for (let i = 0; i < times; i++) { W.now += 160; W.tick(); }
  }, [{ alone: true, ...table('', 0, '', { tray: 0.9 }), stage: 'bet', buttons: { stand: false, hit: false, split: false, double: false } }, 16]);
  await page.locator('#ipad summary').click();
  await expect(page.locator('#ipad-behind')).toContainText('you are up 5,000 chips. Next automatic bet: 2,000');
  // A bet stays within what it may lose. Both amounts are kept.
  await page.locator('#ipad-lose').fill('1500'); await page.locator('#ipad-lose').blur();
  await expect(page.locator('#ipad-behind')).toContainText('Next automatic bet: 1,500');
  await page.locator('#ipad-win').fill('-5'); await page.locator('#ipad-win').blur();
  await expect(page.locator('#ipad-win')).toHaveValue('');
  expect(await page.evaluate(() => localStorage.getItem('ipad-lose'))).toBe('1500');
  await page.locator('#ipad-ahead').uncheck();
  await expect(page.locator('#ipad-behind')).toContainText('Next automatic bet: 1,000');
});

test('the autopilot raises the bet when behind, and stops when the deck is finished', async ({ page }) => {
  const pressed = [], spots = { ...R.BUTTONS, wager: R.BETTING.spot, ...Object.fromEntries(Object.entries(R.BETTING.chips).map(([n, p]) => [`chip-${n}`, p])) };
  await page.route('**/api/ipad', async (route) => {
    const o = route.request().postDataJSON();
    if (o && o.do === 'press') pressed.push(Object.keys(spots).find((n) => { const [x, y] = P.aimAt(P.USUAL, ...spots[n]); return Math.hypot(x - o.x, y - o.y) < 0.001; }));
    await route.fulfill({ contentType: 'application/json', body: '{"state":"connected","text":"The iPad is connected."}' });
  });
  await page.addInitScript((aim) => { localStorage.setItem('ipad-aim-1', aim); localStorage.setItem('ipad-bet', '1000'); localStorage.setItem('ipad-net', '-4000'); }, JSON.stringify(P.USUAL));
  await open(page);
  // Slowly enough for the presses, which go through the server.
  const slowly = (reading, n) => page.evaluate(async ([r, times]) => {
    const { W } = window; W.at = { x: 150, y: 20, k: 0.7, width: 700, small: false }; W.reading = r;
    for (let i = 0; i < times; i++) { W.now += 160; W.tick(); await new Promise((f) => setTimeout(f, 15)); }
  }, [{ alone: true, ...reading }, n]);
  const OFF = { stand: false, hit: false, split: false, double: false }, ALL = { stand: true, hit: true, split: true, double: true };
  const bet = (buttons, tray = 0.9) => ({ ...table('', 0, '', { tray }), buttons }), hand = table('10h Ks', 20, '9c #', { house: 9 }), lost = table('10h Ks', 20, '9c 5d 7h', { house: 21, kind: 'lost' });
  await slowly(hand, 8); await slowly(lost, 6); // a hand from before the run
  await slowly(bet(OFF), 16);
  await page.locator('#ipad summary').click();
  await expect(page.locator('#ipad-behind')).toHaveText('Since your last reset you are down 4,000 chips. Next automatic bet: 3,000, or less if you have fewer chips.');
  await expect(page.locator('#ipad-deck')).toBeChecked();
  await expect(page.locator('#ipad-ahead')).toBeChecked();
  await expect(page.locator('#ipad-go')).toBeEnabled();
  await page.locator('#ipad-go').click();
  await expect(page.locator('#ipad-go')).toHaveText('Stop (Esc)');
  await expect(async () => { await slowly(bet(OFF), 2); expect(pressed).toEqual(['chip-3000', 'wager']); }).toPass();
  await expect(async () => { await slowly(bet(ALL), 2); expect(pressed.at(-1)).toBe('double'); }).toPass();
  await expect(async () => { await slowly(hand, 2); expect(pressed.at(-1)).toBe('stand'); }).toPass();
  await slowly({ ...lost, buttons: OFF }, 8);
  const n = pressed.length;
  await slowly(bet(OFF, 0), 40); // the tray is empty: the dealer shuffled
  await expect(page.locator('#ipad-status')).toContainText('The deck is finished, so I stopped.');
  await expect(page.locator('#last-deck')).toContainText('10 cards seen');
  expect(pressed.length).toBe(n);
});
