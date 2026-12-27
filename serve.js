'use strict';
/*
 * Small local server for the live reader. It only listens on this computer, serves the
 * files listed below, and saves what the reader collects in the data folder.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const createMouse = require('./mouse.js');

const FILES = {
  '/': 'live.html', '/live.html': 'live.html', '/live.js': 'live.js', '/live.css': 'live.css', '/tick.js': 'tick.js',
  '/reader.js': 'reader.js', '/tracker.js': 'tracker.js', '/card-model.js': 'card-model.js', '/engine.js': 'engine.js',
  '/practice': 'practice.html', '/practice.js': 'practice.js', '/analysis': 'analysis.html', '/report.js': 'report.js', '/play.css': 'play.css',
  '/shared.js': 'shared.js', '/cockpit.js': 'cockpit.js', '/stage.js': 'stage.js', '/charts.js': 'charts.js', '/odds.js': 'odds.js', '/table.js': 'table.js',
  '/presser.js': 'presser.js', '/ipad.js': 'ipad.js', '/autopilot.js': 'autopilot.js', '/analysis.js': 'analysis.js', '/odds-worker.js': 'odds-worker.js',
  '/calculator': 'index.html', '/index.html': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css',
  '/art/libre-franklin.woff2': 'art/libre-franklin.woff2',
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2' };
const LIMIT = 8e6;
const NAME = /^[0-9TZ-]{10,40}-(play|end)$/;

function createServer(dataDir, mouse = createMouse()) {
  const at = (...p) => path.join(dataDir, ...p);
  const lines = (file) => {
    let text = '';
    try { text = fs.readFileSync(at(file), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    // A line cut short by a crash is skipped rather than losing the rest.
    return text.split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  };
  const append = (file, ...list) => { fs.mkdirSync(dataDir, { recursive: true }); fs.appendFileSync(at(file), list.map((o) => JSON.stringify(o) + '\n').join('')); };
  // Clearing keeps the old file beside the new one.
  const setAside = (name) => { if (fs.existsSync(at(`${name}.jsonl`))) fs.renameSync(at(`${name}.jsonl`), at(`${name}-before-${Date.now()}.jsonl`)); };
  // One log file for each day, by this computer's clock.
  const today = () => { const d = new Date(), two = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
  const isRound = (o) => isObject(o) && Array.isArray(o.hands);
  const isObject = (o) => o && typeof o === 'object' && !Array.isArray(o);

  const GET = {
    '/api/rounds': () => lines('rounds.jsonl'),
    '/api/practice': () => lines('practice.jsonl'),
    '/api/samples': () => lines('samples.jsonl'),
    '/api/ipad': () => mouse.state(),
    '/api/where': () => ({ folder: path.resolve(dataDir) }),
  };
  const POST = {
    '/api/rounds': (o) => { if (!isRound(o)) return false; append('rounds.jsonl', o); },
    '/api/practice': (o) => { if (!Array.isArray(o) || !o.length || !o.every(isRound)) return false; append('practice.jsonl', ...o); },
    '/api/clear-practice': () => setAside('practice'),
    '/api/reset-data': () => { // the lists are set aside; only the pictures are really deleted
      for (const name of ['rounds', 'practice', 'samples']) setAside(name);
      for (const name of fs.readdirSync(dataDir, { withFileTypes: true })) {
        if (name.isFile() && (/^log-.*\.jsonl$/.test(name.name))) setAside(name.name.slice(0, -6));
      }
      const pictures = at('pictures');
      if (fs.existsSync(pictures)) fs.rmSync(pictures, { recursive: true, force: true });
    },
    // The Bluetooth mouse: start, stop, or go to a place on the iPad and maybe press there.
    '/api/ipad': (o) => {
      if (!isObject(o)) return false;
      if (o.do === 'start' || o.do === 'stop') return mouse[o.do]();
      const inside = (n) => typeof n === 'number' && n >= 0 && n <= 1;
      if (!['point', 'press'].includes(o.do) || !inside(o.x) || !inside(o.y)) return false;
      return mouse.send(o.do, o.x, o.y);
    },
    '/api/samples': (o) => { if (!Array.isArray(o) || !o.every((s) => isObject(s) && typeof s.px === 'string')) return false; append('samples.jsonl', ...o); },
    // Everything the live page noticed, as small facts with a time.
    '/api/log': (o) => {
      if (!Array.isArray(o) || !o.length || o.length > 200 || !o.every((e) => isObject(e) && JSON.stringify(e).length < 4096)) return false;
      append(`log-${today()}.jsonl`, ...o);
    },
    '/api/forget': () => setAside('samples'), // what the player taught it
    '/api/picture': (o) => {
      const m = isObject(o) && NAME.test(o.name) && /^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/.exec(o.image);
      if (!m) return false;
      fs.mkdirSync(at('pictures'), { recursive: true });
      fs.writeFileSync(at('pictures', `${o.name}.webp`), Buffer.from(m[1], 'base64'));
    },
  };

  const server = http.createServer((req, res) => {
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' });
      res.end(body);
    };
    const own = [`127.0.0.1:${req.socket.localPort}`, `localhost:${req.socket.localPort}`];
    // Other websites open in the browser must not be able to read or add to the data.
    if (!own.includes(req.headers.host) || (req.headers.origin && !own.some((h) => req.headers.origin === `http://${h}`))) return send(403, '{}');
    const url = req.url.split('?')[0];
    const run = async (fn, arg) => {
      try {
        const r = await fn(arg);
        return r === false ? send(400, '{"error":"bad data"}') : send(200, JSON.stringify(r === undefined ? { ok: true } : r));
      } catch (e) { console.error(e.message); return send(500, JSON.stringify({ error: e.message })); }
    };
    if (req.method === 'GET') {
      if (GET[url]) return run(GET[url]);
      if (!Object.hasOwn(FILES, url)) return send(404, 'Not found', 'text/plain');
      return send(200, fs.readFileSync(path.join(__dirname, FILES[url])), TYPES[path.extname(FILES[url])]);
    }
    if (req.method !== 'POST' || !Object.hasOwn(POST, url)) return send(405, '{}');
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, '{}');
    const parts = [];
    let size = 0;
    req.on('data', (d) => { size += d.length; if (size > LIMIT) { send(413, '{}'); req.destroy(); } else parts.push(d); });
    req.on('end', () => {
      if (size > LIMIT) return;
      let o;
      try { o = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return send(400, '{"error":"not JSON"}'); }
      run(POST[url], o);
    });
  });
  server.on('close', () => mouse.stop());
  return server;
}
module.exports = { createServer };

if (require.main === module) {
  const port = Number(process.env.PORT) || 4174, url = `http://127.0.0.1:${port}/`;
  const open = () => { if (process.argv.includes('--open')) require('child_process').exec(`start "" msedge "${url}"`); };
  createServer(process.env.DATA_DIR || path.join(__dirname, 'data'))
    .on('error', (e) => {
      if (e.code !== 'EADDRINUSE') throw e;
      console.log(`The live reader is already running at ${url}`);
      open();
    })
    .listen(port, '127.0.0.1', () => { console.log(`Live reader: ${url}\nKeep this window open while you play. Close it to stop.`); open(); });
}
