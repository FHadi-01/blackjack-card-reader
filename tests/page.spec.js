'use strict';
const { test, expect } = require('@playwright/test');
const path = require('path');
const { pathToFileURL } = require('url');
const PAGE = pathToFileURL(path.join(__dirname, '..', 'index.html')).href; // opened by double-click, no server

let problems;
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('request', (r) => { if (!/^(file|data):/.test(r.url())) problems.push('network: ' + r.url()); });
  await page.goto(PAGE);
});
test.afterEach(() => expect(problems, 'errors or network requests').toEqual([]));

const tap = async (page, ...cards) => {
  for (const c of cards) await page.getByRole('button', { name: new RegExp(`^Add ${c},`) }).click();
};

test('starts on reshuffled every hand with the confirmed rules', async ({ page }) => {
  await expect(page.getByRole('radio', { name: 'Reshuffled every hand' })).toBeChecked();
  await expect(page.locator('#r-blackjackPays')).toHaveValue('3:2');
  await expect(page.locator('#r-hitSoft17')).toHaveValue('Stands');
  await expect(page.locator('.unsure')).toHaveCount(0);
  await expect(page.locator('#r-splitAcesOneCard option:checked')).toHaveText('As many as you want'); // what the game showed
  await expect(page.locator('#left')).toBeHidden();
});

test('tapping cards shows chances and highlights the best move', async ({ page }) => {
  await tap(page, '6', '5', '6'); // my 6 and 5, dealer 6
  await expect(page.locator('#best')).toHaveText('Double');
  await expect(page.locator('tr.best')).toHaveAttribute('id', 'm-double');
  await expect(page.locator('#p-win')).toHaveText('42.5%');
  await expect(page.locator('#m-split td')).toHaveText('needs a pair');
});

test('carry-over deck keeps cards out until a new shuffle', async ({ page }) => {
  await page.getByText('Deck carries over').click();
  await expect(page.locator('#left')).toHaveText('312 of 312 cards left');
  await tap(page, 'K', '6', '9', '5');
  await page.getByRole('button', { name: 'Next hand' }).click();
  await expect(page.locator('#left')).toHaveText('308 of 312 cards left');
  await page.reload();
  await expect(page.locator('#left')).toHaveText('308 of 312 cards left');
  await page.getByRole('button', { name: 'New shuffle' }).click();
  await expect(page.locator('#left')).toHaveText('312 of 312 cards left');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#left')).toHaveText('308 of 312 cards left');
});

test('reshuffled mode forgets cards at the next hand', async ({ page }) => {
  await tap(page, '10', '6', '10');
  const before = await page.locator('#m-hit td').textContent();
  await page.getByRole('button', { name: 'Next hand' }).click();
  await tap(page, '10', '6', '10');
  await expect(page.locator('#m-hit td')).toHaveText(before);
});

test('splitting makes two hands and follows the split rules', async ({ page }) => {
  await tap(page, 'K', 'Q', '6');
  await expect(page.locator('#m-split td')).toHaveText(/^[+−]\d/);
  await page.locator('#r-splitOn').selectOption('Matching cards only (K + K)');
  await expect(page.locator('#m-split td')).toHaveText('not allowed');
  await page.getByRole('button', { name: 'Next hand' }).click();
  await tap(page, '8', '8', '10');
  await page.getByRole('button', { name: 'I split this pair' }).click();
  await expect(page.getByRole('button', { name: /My hand 2/ })).toBeVisible();
  await tap(page, '3');
  await expect(page.locator('#best')).toHaveText('Double');
});

test('keyboard entry, bust and blackjack', async ({ page }) => {
  for (const k of ['a', 'k', '5']) await page.keyboard.press(k);
  await expect(page.locator('#best')).toHaveText('Blackjack');
  await expect(page.locator('#m-stand td')).toHaveText('+1.500');
  await page.keyboard.press('Enter');
  for (const k of ['0', '6', '9', 'q']) await page.keyboard.press(k);
  await expect(page.locator('.call')).toHaveText('Bust');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#best')).toHaveText('Hit');
});

test('card keys work right after switching the deck mode', async ({ page }) => {
  await page.getByText('Deck carries over').click();
  await page.keyboard.press('9');
  await expect(page.locator('#left')).toHaveText('311 of 312 cards left');
});

test('fits a phone-width window', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await tap(page, '8', '8', '10');
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
});
