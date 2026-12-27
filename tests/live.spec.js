'use strict';
const { test, expect, chromium } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const site = require('./site.js')(test, expect);
const pretend = require('./pretend.js');
const R = require('../reader.js');
const readPng = require('../tools/png.js');
const { SCREENS } = pretend;

test('reads a screenshot and gives advice', async ({ page }) => {
  site.watch(page);
  await page.goto(site.url);
  await page.locator('#file').setInputFiles(path.join(SCREENS, '25.png'));
  await expect(page.locator('.call')).toHaveText('Hit'); // soft 16 against a hidden ten, known from its badge
  await expect(page.locator('#table')).toContainText('from the badge');
  await expect(page.locator('#table')).toContainText('16 ✓');
  await page.getByRole('button', { name: 'Stop' }).click();
  await page.locator('#file').setInputFiles(path.join(SCREENS, '17.png'));
  await expect(page.locator('.hand')).toHaveCount(2);
  await expect(page.locator('.hand .call')).toHaveText(['Stand', 'Hit']); // 13 and 7 against 5
  expect(site.lines('rounds.jsonl')).toEqual([]);
});

test('a card can be corrected, and the lesson can be forgotten', async ({ page }) => {
  site.watch(page);
  await page.goto(site.url);
  await page.locator('#file').setInputFiles(path.join(SCREENS, '14.png'));
  await page.getByRole('button', { name: '6, change it' }).click();
  await page.locator('#ask').getByRole('button', { name: '9', exact: true }).click();
  await expect(page.locator('#table')).toContainText('11, but the game shows 8');
  await expect.poll(() => site.lines('samples.jsonl').map((s) => s.label)).toEqual(['9']);
  await page.getByRole('button', { name: 'Forget the 1 card I taught it' }).click();
  await expect(page.locator('#forget')).toBeHidden();
});

test('points at the best button on the iPad picture, and can say it', async ({ page }) => {
  site.watch(page);
  await page.addInitScript(() => { window.said = []; speechSynthesis.speak = (u) => window.said.push(u.text); });
  await page.goto(site.url);
  await page.getByLabel('Say it out loud').check();
  const middle = async () => { const [h, v] = [await page.locator('.halo').boundingBox(), await page.locator('#view').boundingBox()]; return [(h.x + h.width / 2 - v.x) / v.width, (h.y + h.height / 2 - v.y) / v.height]; };
  for (const [n, call, right, low] of [['20', 'Split', false, true], ['25', 'Hit', true, false]]) {
    await page.locator('#file').setInputFiles(path.join(SCREENS, `${n}.png`));
    await expect(page.locator('#hud .say')).toHaveText(call);
    // Stand and Split are the left pair of buttons, Split and Double the lower pair.
    const [x, y] = await middle();
    expect([x > 0.86, y > 0.92]).toEqual([right, low]);
    await expect(page.locator('.checks .ok')).toHaveCount(4);
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(page.locator('#hud .say')).toHaveCount(0);
  }
  expect(await page.evaluate(() => window.said)).toEqual(['Split', 'Hit']);
  await page.locator('#file').setInputFiles(path.join(SCREENS, '19.png')); // a finished hand
  await expect(page.locator('.call')).toHaveText('Won');
  await expect(page.locator('#hud .say')).toHaveCount(0);
});

test('answers the insurance question', async ({ page }) => {
  site.watch(page);
  await page.addInitScript(() => { window.said = []; speechSynthesis.speak = (u) => window.said.push(u.text); });
  await page.goto(site.url);
  await page.getByLabel('Say it out loud').check();
  await page.locator('#file').setInputFiles(path.join(SCREENS, '36.png'));
  await expect(page.locator('.call')).toHaveText('No insurance');
  await expect(page.locator('#odds')).toContainText('Insurance only pays off above 33.3%');
  await expect(page.locator('#hud .say')).toHaveText('No');
  // "No" is where Stand usually is: the left button of the upper pair.
  const [h, v] = [await page.locator('.halo').boundingBox(), await page.locator('#view').boundingBox()];
  expect([(h.x + h.width / 2 - v.x) / v.width > 0.86, (h.y + h.height / 2 - v.y) / v.height > 0.92]).toEqual([false, false]);
  expect(await page.evaluate(() => window.said)).toEqual(['No insurance']);
});

test('reads a hand of five cards on two rows', async ({ page }) => {
  site.watch(page);
  await page.goto(site.url);
  await page.locator('#file').setInputFiles(path.join(SCREENS, '33.png'));
  await expect(page.locator('#table')).toContainText('19 ✓');
  await expect(page.locator('#table').getByRole('button', { name: /, change it$/ })).toHaveCount(6);
  await expect(page.locator('.call')).toHaveText('Stand');
});

// A round as the live reader saves it.
const round = (i, net, more = {}) => ({
  id: `r${i}`, session: 'before', source: 'live', deck: 'carry', start: Date.UTC(2026, 11, 26, 20, i), split: false, up: '4', emptyTray: false, complete: true, problems: [], moves: [], edge: -0.005, count: 0,
  hands: [{ cards: ['Js', 'Qc'], total: 20, result: net > 0 ? 'won' : net < 0 ? 'lost' : 'draw', doubled: Math.abs(net) === 2, net }], dealer: { cards: ['4d', 'Ks', '5s'], total: 19 }, ...more,
});
const chips = (net, bet, balance) => ({ bet, profit: net * bet, balance });
const logged = () => fs.readdirSync(site.file('.')).filter((f) => /^log-\d{4}-\d\d-\d\d\.jsonl$/.test(f)).flatMap((f) => site.lines(f));
const saved = (...rounds) => fs.writeFileSync(site.file('rounds.jsonl'), rounds.map((r) => `${JSON.stringify(r)}\n`).join(''));

test('says how to fix it when the game is zoomed in', async ({ page }) => {
  site.watch(page);
  await page.goto(site.url);
  // Zoomed in, the felt runs off both sides of the iPad's screen.
  const src = pretend.picture('28');
  const cut = await page.evaluate(async (from) => {
    const img = new Image(); img.src = from; await img.decode();
    const c = document.createElement('canvas'); c.width = 1100; c.height = 825;
    // The table of this picture is 542 pixels wide, from 129. Shown so big that both ends fall off.
    c.getContext('2d').drawImage(img, 150, 0, 500, 375, 0, 0, 1100, 825);
    return c.toDataURL('image/png').split(',')[1];
  }, src);
  await page.locator('#file').setInputFiles({ name: 'zoomed.png', mimeType: 'image/png', buffer: Buffer.from(cut, 'base64') });
  await expect(page.locator('#status')).toContainText('Untick ZOOM at the bottom left of the game');
  await expect(page.locator('.call')).toHaveText('Untick ZOOM');
  await expect(page.locator('#odds .sub')).toHaveText('The game’s Zoom is on. Untick ZOOM at the bottom left of the game, so I can read the cards.');
  await expect(page.locator('#hud .say')).toHaveCount(0);
  await expect(page.locator('#table .row')).toHaveCount(0);
});

test('the advice stays in view while you scroll', async ({ page }) => {
  site.watch(page);
  saved(...Array.from({ length: 15 }, (_, i) => round(i, i % 2 ? 1 : -1)));
  await page.setViewportSize({ width: 1500, height: 800 });
  await page.goto(site.url);
  await expect(page.locator('#rounds tbody tr')).toHaveCount(15);
  await page.locator('#file').setInputFiles(path.join(SCREENS, '25.png'));
  await expect(page.locator('.call')).toHaveText('Hit');
  await expect(page.locator('#now')).toBeHidden();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.locator('#rounds tbody tr').last()).toBeInViewport();
  await expect(page.locator('.call')).toBeInViewport();
  await expect(page.locator('.move.best')).toBeInViewport();
  // A narrow window has no room for that, so one line stays at the top.
  await page.setViewportSize({ width: 400, height: 800 });
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.locator('#now')).toBeInViewport();
  await expect(page.locator('#now')).toHaveText(/^HitWin \d+\.\d%Draw \d+\.\d%Lose \d+\.\d%$/);
  expect(await site.sideways(page)).toBeLessThanOrEqual(0);
});

test('adds up profit and loss in chips', async ({ page }) => {
  site.watch(page);
  // The third round was saved again once its chips were known; the last one's bet was never seen.
  saved(round(0, -1, chips(-1, 5000, 45000)), round(1, 2, chips(2, 5000, 55000)), round(2, 1), round(2, 1, chips(1, 8000, 63000)), round(3, -1));
  await page.goto(site.url);
  await expect(page.locator('#profit')).toHaveText('0'); // nothing played in this session yet
  const money = page.locator('#money');
  await expect(money).toContainText('All time+13,000 chips');
  await expect(money).toContainText('Average per round+4,333');
  await expect(money).toContainText('Best round+10,000');
  await expect(money).toContainText('Worst round−5,000');
  await expect(money).toContainText('Chips now63,000');
  await expect(money).toContainText('1 round is not in these totals, because I could not see the bet in chips. In bets it comes to −1.0 bet.');
  await expect(page.locator('#versus')).toHaveText('You have made the best move every time so far, so both lines are the same.');
  const each = money.getByRole('img', { name: 'Profit of the last 3 rounds' });
  await expect(money.locator('.chart .up')).toHaveCount(2);
  await expect(money.locator('.chart .down')).toHaveCount(1);
  await each.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.tip')).toContainText('+10,000');
  await expect(page.locator('.tip')).toContainText('+5,000running total');
  const list = money.locator('figure').last();
  await list.getByText('Show the numbers').click();
  await expect(list.locator('tbody tr').first()).toContainText('8,000+8,000+13,000');
  await expect(page.locator('#rounds tbody tr')).toHaveCount(4);
  await expect(page.locator('#rounds tbody tr').first().locator('td').nth(6)).toHaveText('−1.0 bet');
  await expect(page.locator('#rounds tbody tr').nth(1).locator('td').nth(5)).toHaveText('8,000');
  await page.goto(`${site.url}analysis?source=live`);
  await expect(page.locator('#report')).toContainText('+13,000 chips over 3 rounds. 1 round is left out', { timeout: 60000 }); // the first visit works out normal play
  await expect(page.locator('#total')).toHaveText('+1.0 bets'); // every round counts as one bet here
});

test('a saved hand can be corrected', async ({ page }) => {
  site.watch(page);
  saved(round(0, -1, chips(-1, 5000, 45000)), round(1, -1, chips(-1, 8000, 37000)));
  await page.goto(site.url);
  const rows = page.locator('#rounds tbody tr'), money = page.locator('#money');
  await expect(money).toContainText('All time−13,000 chips');
  await rows.first().getByRole('button', { name: /^Edit/ }).click();
  const field = (name) => page.getByLabel(name, { exact: true });
  await field('Your cards').fill('10s 6c 5d');
  await field('Dealer’s cards').fill('K♠ 9♥');
  await expect(field('Result')).toHaveValue('won'); // follows the cards
  await expect(field('Profit in chips')).toHaveValue('8000');
  await field('Doubled').check();
  await expect(field('Profit in chips')).toHaveValue('16000');
  await field('Doubled').uncheck();
  await field('Result').selectOption('draw'); // your own choice wins
  await expect(field('Profit in chips')).toHaveValue('0');
  await field('Your cards').fill('10s 6x');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.edit-hand [role=alert]')).toContainText('can’t read those cards');
  await field('Your cards').fill('10♠ 6♣ 5♦');
  await expect(page.locator('.edit-hand [role=alert]')).toBeHidden();
  const [list, form] = await Promise.all(['.scroll', '.edit-hand'].map((s) => page.locator(s).filter({ has: page.locator('input') }).first().boundingBox()));
  expect(form.x + form.width).toBeLessThanOrEqual(list.x + list.width + 1); // nothing is cut off
  if (process.env.SHOT3) await page.screenshot({ path: process.env.SHOT3, fullPage: true });
  await field('Your cards').press('Enter');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('10♠ 6♣ 5♦ (21)K♠ 9♥ (19)Won8,000+8,000Corrected by you');
  await expect(money).toContainText('All time+3,000 chips');
  await rows.nth(1).getByRole('button', { name: /^Edit/ }).click();
  await field('Bet in chips').press('Escape'); // leaves it as it was
  await expect(rows).toHaveCount(2);
  await page.reload();
  await expect(rows.first()).toContainText('Won8,000+8,000Corrected by you');
  await expect(rows.nth(1)).toContainText('−5,000');
  expect(await site.sideways(page)).toBeLessThanOrEqual(0);
});

test('lists all hands when asked', async ({ page }) => {
  site.watch(page);
  saved(...Array.from({ length: 17 }, (_, i) => round(i, 1)));
  await page.goto(site.url);
  await expect(page.locator('#rounds tbody tr')).toHaveCount(15);
  await page.getByRole('button', { name: 'Show all 17 hands' }).click();
  await expect(page.locator('#rounds tbody tr')).toHaveCount(17);
});

test('draws your profit beside the best move every time', async ({ page }) => {
  site.watch(page);
  const slip = (move, best, cost) => ({ moves: [{ hand: ['K', '6'], up: '6', move, best, cost, expected: 0 }] });
  // Three rounds: a costly mistake, a lucky one, and a good hand.
  saved(round(0, -1, { ...chips(-1, 10000, 90000), ...slip('hit', 'stand', 0.3), best: { net: 1, how: 'same cards' } }),
    round(1, 1, { ...chips(1, 5000, 95000), ...slip('stand', 'hit', 0.1), best: { net: -1, how: 'same cards' } }), round(2, 1, { ...chips(1, 5000, 100000), best: { net: 1, how: 'played' } }));
  await page.goto(site.url);
  const money = page.locator('#money'), chart = money.getByRole('img', { name: 'Total profit over 3 rounds, in chips. You 0, with the best move every time +10,000.' });
  await expect(chart.locator('path.mine')).toHaveCount(1);
  await expect(chart.locator('path.best')).toHaveCount(1);
  await expect(chart.locator('.end')).toHaveText(['Best moves +10,000', 'You 0']);
  await expect(money.locator('.keys-row').first()).toHaveText('Your profitBest move every time');
  await expect(page.locator('#versus')).toHaveText('With the same cards, your other moves have cost you 10,000 chips so far. On average such moves cost 3,500 in 2 rounds. The rest is luck, and only the long run counts.');
  await chart.focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.tip')).toContainText('Round 1');
  await expect(page.locator('.tip')).toContainText('−10,000your profit');
  await expect(page.locator('.tip')).toContainText('+10,000best move every time');
  await chart.hover();
  await expect(chart.locator('.cross')).toHaveAttribute('visibility', 'visible');
  const list = money.locator('figure').first();
  await list.getByText('Show the numbers').click();
  await expect(list.locator('tbody tr').last()).toContainText('0+10,000');

  await page.goto(`${site.url}analysis?source=live`);
  const report = page.locator('#report');
  await expect(report).toContainText('Total profit over time', { timeout: 60000 });
  await expect(report.getByRole('img', { name: /^Total profit over 3 rounds in chips/ }).locator('path.expected')).toHaveCount(1);
  await expect(report.getByRole('group', { name: 'Chips won by starting hand' }).getByText('Hard 17 to 20')).toBeVisible();
  await expect(report.getByRole('group', { name: 'Chips won by dealer card' }).locator('.bar-line').nth(2)).toHaveAttribute('aria-label', '4: 0, best moves +10,000, 3 rounds');
  await expect(report.getByRole('img', { name: 'Bet of 3 rounds in chips' })).toBeVisible();
  await expect(report.getByRole('img', { name: 'Chips after 3 rounds, finishing at 100,000' })).toBeVisible();
  await expect(report).toContainText('This fills up after a second session of play.');
  await expect(report.locator('table').filter({ hasText: 'Cost in chips' }).locator('tbody tr').first()).toContainText('3,000');
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(() => site.sideways(page)).toBeLessThanOrEqual(0);
});

test('draws the profit in bets while no chips were read', async ({ page }) => {
  site.watch(page);
  saved(round(0, 1), round(1, -1, { moves: [{ hand: ['K', '6'], up: '6', move: 'hit', best: 'stand', cost: 0.25, expected: 0 }] }), round(2, 1));
  await page.goto(site.url);
  await expect(page.locator('#money')).toContainText('Nothing counted in chips yet');
  await expect(page.locator('#money').getByRole('img', { name: 'Total profit over 3 rounds, in bets. You +1.0' })).toBeVisible();
  await expect(page.locator('#versus')).toHaveText('Your other moves lose 0.25 bets on average, in 1 round. Hands you play from now on are also dealt again with the same cards.');
});

test('the log starts with the session, also when the page is closed at once', async ({ page }) => {
  site.watch(page);
  await page.goto(site.url);
  await page.getByText('Reshuffled every hand', { exact: true }).click();
  await page.goto('about:blank'); // sooner than the log is normally sent
  await expect.poll(() => logged().map((e) => e.type)).toEqual(['session', 'setting']);
  const [first, second] = logged();
  expect([first.deck, first.rules.blackjackPays, first.window.length, first.session === second.session, second.name, second.value]).toEqual(['carry', 1.5, 2, true, 'deck', 'fresh']);
});

test('an older server without a log is left alone', async ({ page }) => {
  let asked = 0;
  await page.route('**/api/log', (r) => { asked++; return r.fulfill({ status: 405, contentType: 'application/json', body: '{}' }); });
  await page.goto(site.url);
  await expect.poll(() => asked, { timeout: 15000 }).toBe(1);
  await page.getByText('Reshuffled every hand', { exact: true }).click();
  await page.evaluate(() => dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(500);
  expect(asked).toBe(1);
  await expect(page.locator('#status')).toHaveText('Not connected');
});

test('fits a narrow window', async ({ page }) => {
  site.watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(site.url);
  await page.locator('#file').setInputFiles(path.join(SCREENS, '17.png'));
  await expect(page.locator('.hand')).toHaveCount(2);
  expect(await site.sideways(page)).toBeLessThanOrEqual(0);
});

test('follows whole hands through live screen capture and saves them', async () => {
  test.setTimeout(90000);
  const browser = await pretend.open(chromium);
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 820 } });
    const ipad = await context.newPage();
    await ipad.setContent('<title>Pretend iPad</title><body style="margin:0;background:#111;overflow:hidden"><img style="width:1150px;margin:40px 20px"><b style="position:absolute;left:0;top:0;color:#444"></b></body>');
    // The real game always moves. A tab that stands still may never send its last picture.
    await ipad.evaluate(() => { let n = 0; setInterval(() => { document.querySelector('b').textContent = ++n % 10; }, 250); });
    const show = (n, hideCards) => ipad.evaluate(async ([src, hide]) => {
      const img = document.querySelector('img');
      img.src = src; await img.decode();
      if (!hide) return;
      // An empty table: paint felt over the cards and badges.
      const c = document.createElement('canvas'), x = c.getContext('2d');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      x.drawImage(img, 0, 0); x.fillStyle = 'rgb(25,118,170)'; x.fillRect(c.width * 0.4, c.height * 0.285, c.width * 0.26, c.height * 0.275);
      img.src = c.toDataURL(); await img.decode();
    }, [pretend.picture(n), hideCards]);
    await show('14', true);

    const page = await context.newPage();
    site.watch(page);
    await page.goto(site.url);
    await pretend.choose(expect, page, ipad);

    await show('14');
    await expect(page.locator('.call')).toHaveText('Hit');
    await show('15'); await page.waitForTimeout(1200);
    await show('16');
    await expect(page.locator('.call')).toHaveText('Lost');
    await show('16', true);
    await expect(page.locator('#odds')).toContainText('hit was better than double');

    await show('21');
    await expect(page.locator('.call')).toHaveText('Stand'); // soft 18 against 2, dealer stands on all 17s
    await show('19');
    await expect(page.locator('.call')).toHaveText('Won');
    await show('19', true);
    await expect(page.locator('#rounds tbody tr')).toHaveCount(2);
    // Every card of both hands is counted: 2 6 6 + dealer, and 7 A + dealer.
    const cards = site.lines('rounds.jsonl').flatMap((r) => [...r.hands[0].cards, ...r.dealer.cards]).length;
    await expect(page.locator('#count dd').first()).toHaveText(`${cards} of 312`);
    await expect(page.locator('#count dd').nth(1)).toHaveText(`${312 - cards} about 75 are never dealt`);
    await page.getByRole('button', { name: 'Start counting again' }).click();
    await expect(page.locator('#count dd').first()).toHaveText('0 of 312');
    await page.getByText('Reshuffled every hand', { exact: true }).click();
    await expect(page.locator('#count')).toContainText('so the count does not change the advice');

    const lines = site.lines('rounds.jsonl');
    expect(lines.map((r) => [r.hands[0].cards.join(' '), r.hands[0].net, r.dealer.total, r.complete])).toEqual([['2h 6c 6d', -2, 20, true], ['7c As', 1, 23, true]]);
    expect(lines.every((r) => r.source === 'live' && Math.abs(r.edge) < 0.02)).toBe(true);
    expect(fs.readdirSync(site.file('pictures')).length).toBe(4);
    expect(lines.map((r) => r.best.how)).toEqual([lines[0].best.how, 'played']);
    expect(lines[0].best.how).not.toBe('played');

    // The log tells the whole first hand: every card once, the advice, the moves and the result.
    await expect.poll(() => logged().filter((e) => e.type === 'result').length).toBe(2);
    const all = logged(), hand = all.filter((e) => e.hand === lines[0].id), of = (type) => hand.filter((e) => e.type === type);
    expect(all.filter((e) => ['session', 'connected', 'table'].includes(e.type)).map((e) => e.seen || e.type)).toEqual(['session', 'connected', 'found']);
    expect(of('hand')).toHaveLength(1);
    expect(of('card').filter((e) => e.who === 'me').map((e) => [e.place, `${e.rank}${e.suit}`, e.from])).toEqual([[1, '2h', 'picture'], [2, '6c', 'picture'], [3, '6d', 'picture']]);
    expect(of('card').filter((e) => e.who === 'dealer').length).toBeGreaterThanOrEqual(lines[0].dealer.cards.length);
    expect(of('advice')[0]).toMatchObject({ cards: '2 6', best: 'hit' });
    expect(Object.keys(of('advice')[0].moves.hit)).toEqual(['value', 'win', 'draw', 'lose']);
    expect(of('move').map((e) => [e.cards, e.move, e.best, e.right])).toEqual([['2 6', 'double', 'hit', false]]);
    expect(of('move')[0].took).toBeGreaterThan(0);
    expect(of('result')).toHaveLength(1);
    expect(of('result')[0]).toMatchObject({ hands: [{ cards: '2h 6c 6d', result: 'lost', net: -2 }], dealer: { total: 20 }, complete: true });
    expect(new Set(hand.map((e) => JSON.stringify({ ...e, time: 0 }))).size).toBe(hand.length - of('turn').length - of('buttons').length + new Set([...of('turn'), ...of('buttons')].map((e) => JSON.stringify({ ...e, time: 0 }))).size); // nothing twice
    await page.reload();
    await expect(page.locator('#rounds tbody tr')).toHaveCount(2);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
  } finally { await browser.close(); }
});

for (const [what, height] of [['', 960], [', also when the buttons are cut off', 820]]) test(`the dealer’s arm over the face-down card does not end your turn${what}`, async () => {
  test.setTimeout(60000);
  const browser = await pretend.open(chromium);
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height } }), ipad = await context.newPage();
    await ipad.setContent('<title>Pretend iPad</title><body style="margin:0;background:#111;overflow:hidden"><img style="width:1150px;margin:40px 20px"><b style="position:absolute;left:0;top:0;color:#444"></b></body>');
    await ipad.evaluate(() => { let n = 0; setInterval(() => { document.querySelector('b').textContent = ++n % 10; }, 250); });
    // Screenshot 14 has the dealer's card under the arm. 15 is the same deal with that card, a queen, in clear view.
    const [at, open] = ['14', '15'].map((n) => R.locate(readPng(path.join(SCREENS, `${n}.png`))));
    const show = (what) => ipad.evaluate(async ([a, b, at, open, hide]) => {
      const load = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };
      const pic = document.querySelector('img'), one = await load(a), c = document.createElement('canvas'), x = c.getContext('2d');
      c.width = one.naturalWidth; c.height = one.naturalHeight; x.drawImage(one, 0, 0);
      const spot = (t, l, r, top, end) => [t.x + l * t.k, t.y + top * t.k, (r - l) * t.k, (end - top) * t.k];
      const paint = (colour, ...p) => { x.fillStyle = colour; x.fillRect(...spot(at, ...p)); };
      if (hide === 'cards') paint('rgb(25,118,170)', 380, 640, 316, 545);
      if (hide === 'arm') { x.drawImage(await load(b), ...spot(open, 436, 464, 318, 380), ...spot(at, 436, 464, 318, 380)); paint('rgb(204,210,216)', 462, 530, 318, 380); }
      pic.src = c.toDataURL(); await pic.decode();
    }, [pretend.picture('14'), pretend.picture('15'), at, open, what]);
    await show('cards');
    const page = await context.newPage(), call = page.locator('#odds .call');
    site.watch(page);
    await page.goto(site.url);
    await pretend.choose(expect, page, ipad);
    await show('nothing');
    await expect(call).toHaveText('Hit');
    await show('arm');
    await page.waitForTimeout(1500);
    await expect(call).toHaveText('Hit');
    await show('nothing');
    await page.waitForTimeout(1000);
    await expect(call).toHaveText('Hit');
    await expect.poll(() => logged().filter((e) => e.type === 'turn').map((e) => e.yours)).toEqual(what ? [] : [true]);
  } finally { await browser.close(); }
});

test('reads the chips on screen and works out the bet, the profit and the card count', async () => {
  test.setTimeout(90000);
  const browser = await pretend.open(chromium), strip = JSON.parse(fs.readFileSync(path.join(SCREENS, 'balances.json'), 'utf8'));
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
    const ipad = await context.newPage();
    await ipad.setContent('<title>Pretend iPad</title><body style="margin:0;background:#111;overflow:hidden"><img style="width:1150px;margin:20px"><b style="position:absolute;left:0;top:0;color:#444"></b></body>');
    // The real game always moves. A tab that stands still may never send its last picture.
    await ipad.evaluate(() => { let n = 0; setInterval(() => { document.querySelector('b').textContent = ++n % 10; }, 250); });
    // Shows a screenshot with this many chips under the player's picture, with or without the cards.
    const show = (n, chipsShown, hideCards = false) => ipad.evaluate(async ([src, numbers, row, hide, high, k0]) => {
      const load = async (s) => { const i = new Image(); i.src = s; await i.decode(); return i; };
      const pic = await load(src), strips = await load(numbers), c = document.createElement('canvas'), x = c.getContext('2d');
      c.width = 1600; c.height = 1200; x.drawImage(pic, 0, 0, 1600, 1200);
      const k = 1.084, at = [258, 15.9]; // where the table lies in these screenshots
      if (hide) { x.fillStyle = 'rgb(25,118,170)'; x.fillRect(640, 342, 420, 330); }
      x.drawImage(strips, 0, row * high, strips.width, high, at[0] + 390 * k, at[1] + 880 * k, (strips.width * k) / k0, (high * k) / k0);
      const img = document.querySelector('img'); img.src = c.toDataURL(); await img.decode();
    }, [pretend.picture(n), pretend.picture('balances'), strip.rows.indexOf(String(chipsShown)), hideCards, strip.height, strip.k]);
    await show('39', 27500, true);
    const page = await context.newPage();
    site.watch(page);
    await page.goto(site.url);
    await pretend.choose(expect, page, ipad);
    await page.waitForTimeout(1200);
    await show('39', 19500); // the bet is taken: 8,000
    await expect(page.locator('.call')).toHaveText('No insurance');
    await page.waitForTimeout(1000);
    await show('40', 19500);
    await expect(page.locator('.call')).toHaveText('Lost');
    await page.waitForTimeout(800);
    await show('40', 19500, true);
    await expect(page.locator('#rounds tbody tr')).toHaveCount(1);
    await expect(page.locator('#profit')).toHaveText('−8,000');
    await expect(page.locator('#rounds tbody td').nth(5)).toHaveText('8,000');
    await expect(page.locator('#rounds tbody td').nth(6)).toHaveText('−8,000');
    await expect(page.locator('#odds')).toContainText('You lost 8,000 chips.');
    await expect(page.locator('#money')).toContainText('Chips now19,500');
    await expect(page.locator('#count dd').first()).toHaveText('4 of 312');
    expect(site.lines('rounds.jsonl').map((r) => [r.bet, r.profit, r.balance]).pop()).toEqual([8000, -8000, 19500]);
    await expect.poll(() => logged().filter((e) => e.type === 'result').map((e) => [e.bet, e.profit, e.chips])).toEqual([[8000, -8000, 19500]]);
    expect(logged().filter((e) => e.type === 'chips').map((e) => [e.was, e.chips])).toEqual([[null, 27500], [27500, 19500]]);
    expect(logged().filter((e) => e.type === 'insurance').map((e) => e.asked)).toEqual([true, false]);
    expect(logged().filter((e) => e.type === 'advice').map((e) => [e.best, e.chance < 1 / 3, e.value < 0])).toContainEqual(['no insurance', true, true]);
    if (process.env.SHOT2) await page.screenshot({ path: process.env.SHOT2, fullPage: true });
  } finally { await browser.close(); }
});
