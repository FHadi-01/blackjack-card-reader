'use strict';
// Starts the local server with an empty data folder for each page test, and fails on page errors.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createServer } = require('../serve.js');

module.exports = function site(test, expect, mouse = () => undefined) {
  let server, dir, problems;
  const it = {
    url: '',
    watch(page) {
      page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
      page.on('pageerror', (e) => problems.push(String(e)));
    },
    file: (name) => path.join(dir, name),
    lines: (name) => (fs.existsSync(it.file(name)) ? fs.readFileSync(it.file(name), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []),
    sideways: (page) => page.evaluate('document.documentElement.scrollWidth - innerWidth'),
  };
  test.beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'));
    server = createServer(dir, mouse());
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    it.url = `http://127.0.0.1:${server.address().port}/`;
    problems = [];
  });
  test.afterEach(async () => {
    server.closeAllConnections(); server.close();
    fs.rmSync(dir, { recursive: true });
    expect(problems, 'errors on the page').toEqual([]);
  });
  return it;
};
