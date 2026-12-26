'use strict';
const { test, expect, chromium } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const site = require('./site.js')(test, expect);
const pretend = require('./pretend.js');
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
    await ipad.setContent('<title>Pretend iPad</title><body style="margin:0;background:#111;overflow:hidden"><img style="width:1150px;margin:40px 20px"></body>');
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

    const saved = site.lines('rounds.jsonl');
    expect(saved.map((r) => [r.hands[0].cards.join(' '), r.hands[0].net, r.dealer.total, r.complete])).toEqual([['2h 6c 6d', -2, 20, true], ['7c As', 1, 23, true]]);
    expect(saved.every((r) => r.source === 'live' && Math.abs(r.edge) < 0.02)).toBe(true);
    expect(fs.readdirSync(site.file('pictures')).length).toBe(4);
    await page.reload();
    await expect(page.locator('#rounds tbody tr')).toHaveCount(2);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
  } finally { await browser.close(); }
});
