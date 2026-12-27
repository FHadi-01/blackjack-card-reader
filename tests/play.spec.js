'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const site = require('./site.js')(test, expect);

test('you can play a hand yourself and it is measured', async ({ page }) => {
  site.watch(page);
  await page.goto(`${site.url}practice`);
  const deal = page.getByRole('button', { name: 'Deal' });
  // Some hands are settled by a blackjack before anyone can move, so play until one is not.
  await expect(async () => {
    if (await deal.isVisible()) await deal.click();
    await expect(page.locator('#call')).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 30000 });
  await expect(page.locator('.move').nth(1)).toHaveClass(/best/);
  await expect(page.locator('.checks .ok')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Stand' })).toBeEnabled();
  await page.locator('h1').click();
  await page.keyboard.press('s');
  await expect(page.locator('.result').first()).toBeVisible();
  await expect.poll(() => { const all = site.lines('practice.jsonl'), r = all[all.length - 1]; return r && [r.source, r.auto, r.moves.map((m) => m.move), typeof r.edge, r.hands[0].net !== null]; }).toEqual(['practice', false, ['stand'], 'number', true]);
});

test('the autopilot plays the table by itself and stops when asked', async ({ page }) => {
  test.setTimeout(60000);
  site.watch(page);
  await page.goto(`${site.url}practice`);
  await page.locator('#speed').selectOption({ label: 'Fast' });
  await page.getByRole('button', { name: 'Start autopilot' }).click();
  await expect(page.locator('.cursor')).toBeVisible(); // the hand that presses the buttons
  await expect(page.locator('#status')).toContainText(/playing\. [2-9] hands/, { timeout: 20000 });
  await page.getByRole('button', { name: 'Stop autopilot' }).click();
  await expect(page.locator('#status')).toHaveText('Stopped by you.');

  await page.locator('#speed').selectOption({ label: 'As fast as possible' });
  await page.locator('#rounds').selectOption('1000');
  const before = await page.evaluate(() => window.practiceInfo().hands);
  await page.getByRole('button', { name: 'Start autopilot' }).click();
  await expect(page.locator('#status')).toHaveText('Played 1000 hands, as you asked.', { timeout: 30000 });
  const played = await page.evaluate(() => window.practiceInfo().hands);
  expect(played - before).toBeGreaterThanOrEqual(1000);
  await expect.poll(() => site.lines('practice.jsonl').length).toBe(played);
  const auto = site.lines('practice.jsonl').filter((r) => r.auto);
  expect(Math.max(...auto.flatMap((r) => r.moves.map((m) => m.cost)))).toBe(0); // only best moves
});

test('the analysis page measures saved hands', async ({ page }) => {
  test.setTimeout(60000);
  site.watch(page);
  await page.goto(`${site.url}analysis`);
  await expect(page.getByText('No hands here yet')).toBeVisible({ timeout: 30000 });

  const hand = (i, cards, net, move, cost, auto) => ({ id: `t${i}`, start: Date.now() - 60000 + i, session: 's', source: 'practice', deck: 'fresh', auto, bet: 1, up: '6', edge: -0.005, split: false, complete: true, emptyTray: true,
    dealer: { cards: ['6h', 'Kd', 'Ts'.replace('T', '10')], total: 26 }, hands: [{ cards, total: 20, net, result: net > 0 ? 'won' : 'lost', doubled: false }], moves: [{ hand: cards.slice(0, 2).map((c) => c.slice(0, -1)), up: '6', move, best: 'stand', cost, expected: 0.7 - cost }] });
  fs.writeFileSync(site.file('practice.jsonl'), [hand(1, ['Kh', 'Qs'], 1, 'stand', 0, true), hand(2, ['Kh', 'Qs'], 1, 'stand', 0, true), hand(3, ['9h', '4s', 'Kc'], -1, 'hit', 0.21, false)].map((r) => JSON.stringify(r) + '\n').join(''));
  await page.goto(`${site.url}analysis?source=practice`);
  await expect(page.locator('#total')).toHaveText('+1.0 bets');
  await expect(page.locator('#report')).toContainText('Most costly mistakes');
  await expect(page.locator('#report')).toContainText('9 4');
  await expect(page.locator('.chart')).toHaveCount(1);
  await expect(page.locator('.chart .end').filter({ hasText: 'Best moves' })).toHaveText('Best moves +1.2'); // one mistake of 0.21
  await page.getByRole('group', { name: 'Share of dealer results' }).getByText('Bust').hover();
  await expect(page.locator('.tip')).toContainText('100.0%');
  await page.locator('#who').selectOption('me');
  await expect(page.locator('#total')).toHaveText('−1.0 bets');
  await page.locator('#who').selectOption('all');
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#csv').click()]);
  expect(fs.readFileSync(await file.path(), 'utf8').trim().split('\n')).toHaveLength(4);
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(() => site.sideways(page)).toBeLessThanOrEqual(0);
  page.once('dialog', (d) => d.accept());
  await page.locator('#clear').click();
  await expect(page.getByText('No hands here yet')).toBeVisible();
  expect(site.lines('practice.jsonl')).toEqual([]);
});

test('practice fits a narrow window and works without motion', async ({ page }) => {
  site.watch(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`${site.url}practice`);
  await page.getByRole('button', { name: 'Deal' }).click();
  await expect(page.locator('.play-card')).toHaveCount(4);
  expect(await site.sideways(page)).toBeLessThanOrEqual(0);
});
