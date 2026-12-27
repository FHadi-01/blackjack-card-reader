/* Small helpers used by the live, practice and analysis pages. */
(function () {
  'use strict';
  const SUITS = { h: '♥', d: '♦', c: '♣', s: '♠' };
  const SVG = 'http://www.w3.org/2000/svg';

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const k in props) {
      if (props[k] === null || props[k] === undefined) continue;
      if (k === 'class') n.className = props[k];
      else if (k === 'style') Object.entries(props[k]).forEach(([p, v]) => n.style.setProperty(p, v));
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), props[k]);
      else if (k in n) n[k] = props[k];
      else n.setAttribute(k, props[k]);
    }
    n.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
    return n;
  }
  function svg(tag, attrs, ...kids) {
    const n = document.createElementNS(SVG, tag);
    for (const k in attrs) if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    n.append(...kids.flat().filter((x) => x !== null && x !== undefined));
    return n;
  }

  const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
  const load = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const loadJson = (k) => { try { return JSON.parse(load(k)); } catch { return null; } };
  // The rules set on the calculator page apply everywhere.
  const rules = () => ({ ...window.Blackjack.DEFAULT_RULES, ...(loadJson('blackjack-odds-v1') || {}).rules });

  async function api(path, body) {
    const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const answer = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(answer.error || `${path} answered ${r.status}`);
    return answer;
  }

  const sign = (x, n = 3) => { const t = Math.abs(x).toFixed(n); return (Number(t) === 0 ? '' : x < 0 ? '−' : '+') + t; };
  const pct = (x, n = 1) => (100 * x).toFixed(n) + '%';
  const count = (x) => Math.round(x).toLocaleString('en-US');
  const plural = (n, word) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;
  const face = (c) => c.replace(/[hdcs]$/, (x) => SUITS[x]);
  const stamp = (t) => new Date(t).toISOString().replace(/[:.]/g, '-');

  function download(name, rows) {
    const q = (x) => `"${String(x === null || x === undefined ? '' : x).replace(/"/g, '""')}"`;
    const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' }));
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function spreadsheet(records) {
    return [['time', 'hand', 'my cards', 'my total', 'dealer cards', 'dealer total', 'dealer face-up', 'result', 'bets won', 'bet size', 'doubled', 'split', 'moves', 'cost of moves', 'edge before the hand', 'count before the hand', 'fresh shuffle', 'fully read', 'problems', 'bet in chips', 'profit in chips', 'chips afterwards'],
      ...records.flatMap((r) => r.hands.map((h, i) => [new Date(r.start).toISOString(), i + 1, h.cards.join(' '), h.total, r.dealer.cards.join(' '), r.dealer.total, r.up, h.result, h.net, r.source === 'live' ? 1 : r.bet || 1, h.doubled, r.split,
        i ? '' : (r.moves || []).map((m) => `${m.hand.join('-')}: ${m.move}${m.move === m.best ? '' : ` (best ${m.best})`}`).join('; '), i ? '' : (r.moves || []).reduce((a, m) => a + m.cost, 0).toFixed(4), r.edge, r.count, r.emptyTray, r.complete, (r.problems || []).join('; '),
        // Chips belong to the whole round, so they stand on its first line only.
        ...(r.source === 'live' && !i ? [r.bet, r.profit, r.balance] : ['', '', ''])]))];
  }

  // Normal play under these rules, worked out once in the background and then remembered.
  function reference(forRules) {
    const key = `reference-1:${JSON.stringify(forRules)}`, old = loadJson(key);
    if (old) return Promise.resolve(old);
    return ask({ type: 'reference', rules: forRules }).then((ref) => { store(key, JSON.stringify(ref)); return ref; });
  }
  let worker = null, next = 0;
  const waiting = new Map();
  function ask(message) {
    if (!worker) {
      worker = new Worker('odds-worker.js');
      worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w.bad(new Error(data.error)); else w.good(data.answer); };
      worker.onerror = (e) => { for (const w of waiting.values()) w.bad(new Error(e.message)); waiting.clear(); };
    }
    return new Promise((good, bad) => { const id = next++; waiting.set(id, { good, bad }); worker.postMessage({ ...message, id }); });
  }

  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.Shared = { el, svg, store, load, loadJson, rules, api, sign, pct, count, plural, face, stamp, download, spreadsheet, reference, ask, calm, SUITS, MOVES: { stand: 'Stand', hit: 'Hit', double: 'Double', split: 'Split' }, RESULTS: { won: 'Won', lost: 'Lost', draw: 'Draw', blackjack: 'Blackjack' } };
})();
