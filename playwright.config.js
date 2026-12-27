'use strict';
const { defineConfig, devices } = require('@playwright/test');

// Uses the Edge already on Windows; the GitHub check installs Chromium instead.
module.exports = defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.js',
  fullyParallel: true,
  workers: 3,
  forbidOnly: !!process.env.CI,
  expect: { timeout: process.env.CI ? 15000 : 5000 }, // GitHub's computers are slow
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { ...devices['Desktop Chrome'], channel: process.env.CI ? undefined : 'msedge', screenshot: 'only-on-failure' },
});
