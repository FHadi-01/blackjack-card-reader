'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createServer } = require('../serve.js');

test('the local server saves data and refuses other websites', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-'));
  const server = createServer(dir);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true }); });
  const { port } = server.address(), url = `http://127.0.0.1:${port}`;
  const post = (where, body, headers = {}) => fetch(url + where, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });

  assert.deepEqual(await (await fetch(`${url}/api/rounds`)).json(), []);
  assert.equal((await post('/api/rounds', { hands: [] })).status, 200);
  assert.equal((await post('/api/rounds', 'nonsense')).status, 400);
  fs.appendFileSync(path.join(dir, 'rounds.jsonl'), '{"cut sho\n');
  assert.deepEqual(await (await fetch(`${url}/api/rounds`)).json(), [{ hands: [] }]);

  assert.equal((await post('/api/samples', [{ label: '8', px: 'AAAA' }])).status, 200);
  assert.equal((await (await fetch(`${url}/api/samples`)).json()).length, 1);
  await post('/api/forget', {});
  assert.deepEqual(await (await fetch(`${url}/api/samples`)).json(), []);

  assert.equal((await post('/api/practice', [{ hands: [] }, { hands: [] }])).status, 200);
  assert.equal((await post('/api/practice', [{ hands: 'no' }])).status, 400);
  assert.equal((await post('/api/practice', { hands: [] })).status, 400);
  assert.equal((await (await fetch(`${url}/api/practice`)).json()).length, 2);
  await post('/api/clear-practice', {});
  assert.deepEqual(await (await fetch(`${url}/api/practice`)).json(), []);
  assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith('practice-before-')).length, 1); // set aside, not lost

  for (const page of ['practice', 'analysis', 'calculator']) {
    const html = await (await fetch(`${url}/${page}`)).text();
    for (const [, file] of html.matchAll(/(?:src|href)="([a-z-]+\.(?:js|css))"/g)) assert.equal((await fetch(`${url}/${file}`)).status, 200, `${file} on ${page}`);
  }

  const image = 'data:image/webp;base64,AAAA';
  assert.equal((await post('/api/picture', { name: '2026-12-25T20-00-00Z-end', image })).status, 200);
  assert.equal((await post('/api/picture', { name: '../../escape-end', image })).status, 400);

  assert.equal((await post('/api/rounds', { hands: [] }, { Origin: 'https://example.com' })).status, 403);
  assert.equal((await post('/api/rounds', { hands: [] }, { 'Content-Type': 'text/plain' })).status, 415);
  const status = await new Promise((done) => http.get({ port, host: '127.0.0.1', path: '/api/rounds', headers: { Host: 'evil.example' } }, (r) => { r.resume(); done(r.statusCode); }));
  assert.equal(status, 403);
  assert.equal((await fetch(`${url}/data/rounds.jsonl`)).status, 404);
  assert.equal((await fetch(`${url}/../serve.js`)).status, 404);
});
