'use strict';
const { defineConfig } = require('eslint/config');
const js = require('@eslint/js');
const globals = require('globals');

module.exports = defineConfig([
  { ignores: ['test-results/', 'playwright-report/', 'data/'] }, // made while running; can vanish mid-check
  js.configs.recommended,
  { files: ['**/*.js'], languageOptions: { sourceType: 'commonjs', globals: globals.node } },
  { files: ['app.js', 'engine.js', 'reader.js', 'tracker.js', 'card-model.js', 'live.js', 'tick.js', 'odds.js', 'table.js', 'autopilot.js', 'presser.js', 'ipad.js', 'analysis.js', 'shared.js', 'cockpit.js', 'stage.js', 'charts.js', 'practice.js', 'report.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, module: 'writable', Buffer: 'readonly' } } },
  { files: ['odds-worker.js'], languageOptions: { sourceType: 'script', globals: { ...globals.worker, Blackjack: 'readonly', Tracker: 'readonly', Table: 'readonly', Odds: 'readonly' } } },
  { files: ['tests/*.spec.js', 'tests/pretend.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
]);
