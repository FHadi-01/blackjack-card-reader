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

test('the log goes to one file for each day, and only sound lists are taken', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-')), server = createServer(dir);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true }); });
  const url = `http://127.0.0.1:${server.address().port}`, d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const post = (body, headers = {}) => fetch(`${url}/api/log`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });
  assert.equal((await post([{ type: 'session' }, { type: 'hand' }])).status, 200);
  assert.equal((await post(Array(200).fill({ type: 'card' }))).status, 200);
  for (const bad of [[], {}, 'text', null, ['text'], [[]], [null], [{ type: 'card' }, 5], Array(201).fill({}), [{ text: 'x'.repeat(4096) }]]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad).slice(0, 40));
  assert.equal((await post([{ type: 'card' }], { Origin: 'https://example.com' })).status, 403);
  const lines = fs.readFileSync(path.join(dir, `log-${day}.jsonl`), 'utf8').trim().split('\n');
  assert.deepEqual([lines.length, lines[0], lines[1]], [202, '{"type":"session"}', '{"type":"hand"}']);
  assert.deepEqual(fs.readdirSync(dir), [`log-${day}.jsonl`]);
  assert.equal((await fetch(`${url}/api/log`)).status, 404); // it can be written to, not read
});

test('the typeface of the pages is served', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-')), server = createServer(dir);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true }); });
  const kinds = { woff2: 'font/woff2' };
  // Everything the style sheets ask for must be on the list of files.
  const used = ['style.css', 'live.css', 'play.css'].flatMap((f) => [...fs.readFileSync(path.join(__dirname, '..', f), 'utf8').matchAll(/url\(["']?(art\/[\w.-]+)/g)].map((m) => m[1]));
  for (const file of new Set([...used, 'art/libre-franklin.woff2'])) {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/${file}`);
    assert.deepEqual([r.status, r.headers.get('content-type')], [200, kinds[file.split('.').pop()]], file);
    assert.ok((await r.arrayBuffer()).byteLength > 100, file);
  }
});

test('the server passes only sound commands to the iPad, and only from its own pages', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-')), log = [];
  let now = { state: 'off', text: '' };
  const mouse = {
    state: () => now, start: () => { log.push('start'); return (now = { state: 'connected', text: '' }); }, stop: () => { log.push('stop'); return (now = { state: 'off', text: '' }); },
    send: async (what, x, y) => { if (now.state !== 'connected') throw new Error('The iPad is not connected.'); log.push([what, x, y]); },
  };
  const server = createServer(dir, mouse);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const url = `http://127.0.0.1:${server.address().port}/api/ipad`;
  const post = (body, headers = {}) => fetch(url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });

  const early = await post({ do: 'press', x: 0.5, y: 0.5 });
  assert.deepEqual([early.status, (await early.json()).error], [500, 'The iPad is not connected.']);
  assert.equal((await (await post({ do: 'start' })).json()).state, 'connected');
  assert.equal((await (await fetch(url)).json()).state, 'connected');
  assert.equal((await post({ do: 'press', x: 0, y: 1 })).status, 200);
  for (const bad of [{ do: 'press', x: 1.01, y: 0.5 }, { do: 'press', x: -0.1, y: 0.5 }, { do: 'press', x: '0.5', y: 0.5 }, { do: 'press', x: 0.5 }, { do: 'press', x: null, y: 0 }, { do: 'send', x: 0, y: 0 }, { do: 'state' }, [], 'press', null]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await post({ do: 'press', x: 0, y: 0 }, { Origin: 'https://example.com' })).status, 403);
  assert.deepEqual(log, ['start', ['press', 0, 1]]);
  await new Promise((r) => { server.close(r); server.closeAllConnections(); });
  assert.deepEqual(log.at(-1), 'stop'); // closing the reader lets go of the iPad
});
