'use strict';
const { defineConfig } = require('eslint/config');
const js = require('@eslint/js');
const globals = require('globals');

module.exports = defineConfig([
  js.configs.recommended,
  { files: ['**/*.js'], languageOptions: { sourceType: 'commonjs', globals: globals.node } },
  { files: ['app.js', 'engine.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, module: 'writable' } } },
  { files: ['tests/page.spec.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
]);
