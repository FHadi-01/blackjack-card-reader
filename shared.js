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

  /*
   * The log: small facts, kept for a few seconds and then sent together to the data folder on this
   * PC. A server from before the log existed answers 404 or 405, and then the log stays off.
   */
  function createLog() {
    let list = [], off = false, busy = false, timer = null;
    function send(leaving = false) {
      clearTimeout(timer); timer = null;
      if (off || !list.length || (busy && !leaving)) return;
      if (leaving) while (list.length > 200) post(list.splice(0, 200), true);
      post(list.splice(0, 200), leaving);
    }
    function post(part, leaving) {
      const again = () => { list = part.concat(list).slice(-5000); };
      busy = true;
      // keepalive: this still arrives when the page is being closed.
      fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(part), keepalive: leaving })
        .then((r) => { if (r.status === 404 || r.status === 405) { off = true; list = []; } else if (r.status >= 500) again(); }, again)
        .finally(() => { busy = false; if (list.length) later(); });
    }
    function later() { if (!timer && !off) timer = setTimeout(send, 4000); }
    addEventListener('visibilitychange', () => { if (document.hidden) send(true); });
    addEventListener('pagehide', () => send(true));
    return { send: () => send(), add(fact) { if (!off) { list.push(fact); later(); } } };
  }

  const sign = (x, n = 3) => { const t = Math.abs(x).toFixed(n); return (Number(t) === 0 ? '' : x < 0 ? '−' : '+') + t; };
  const pct = (x, n = 1) => (100 * x).toFixed(n) + '%';
  const count = (x) => Math.round(x).toLocaleString('en-US');
  const plural = (n, word) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;
  /*
   * How your own moves did against the best move every time, in plain words. m: Tracker.money().
   * A wrong move can win by luck, so what happened and what is normal are both told.
   */
  function versus(m, unit = 'chips', show = count) {
    const gap = Math.round((m.ideal - m.total) * 100) / 100, name = unit === 'bets' && Math.abs(gap) === 1 ? 'bet' : unit;
    if (!m.slips) return show(Math.abs(gap)) === show(0) ? 'You have made the best move every time so far, so both lines are the same.' : `Insurance is the only difference: the best answer every time would have ${gap > 0 ? 'won' : 'lost'} you ${show(Math.abs(gap))} ${name} more.`;
    if (m.guessed === m.slips) return `Your other moves lose ${show(m.cost)} ${unit} on average, in ${plural(m.slips, 'round')}. Hands you play from now on are also dealt again with the same cards.`;
    const usual = `On average such moves cost ${show(m.cost)} in ${plural(m.slips, 'round')}`;
    if (show(Math.abs(gap)) === show(0)) return `With the same cards, the best move every time would have left you with just as much. ${usual}, and only the long run counts.`;
    return gap > 0 ? `With the same cards, your other moves have cost you ${show(gap)} ${name} so far. ${usual}. The rest is luck, and only the long run counts.`
      : `With the same cards, your other moves have won you ${show(-gap)} ${name} extra so far. That was luck: one lucky move can put your line on top. ${usual}, so in the long run the best moves win.`;
  }
  const face = (c) => c.replace(/[hdcs]$/, (x) => SUITS[x]);
  const stamp = (t) => new Date(t).toISOString().replace(/[:.]/g, '-');

  function download(name, rows) {
    const q = (x) => `"${String(x === null || x === undefined ? '' : x).replace(/"/g, '""')}"`;
    const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' }));
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function spreadsheet(records) {
    return [['time', 'hand', 'my cards', 'my total', 'dealer cards', 'dealer total', 'dealer face-up', 'result', 'bets won', 'bet size', 'doubled', 'split', 'moves', 'cost of moves', 'edge before the hand', 'count before the hand', 'fresh shuffle', 'fully read', 'problems', 'bet in chips', 'profit in chips', 'chips afterwards', 'bets won with the best moves', 'how that was worked out'],
      ...records.flatMap((r) => r.hands.map((h, i) => [new Date(r.start).toISOString(), i + 1, h.cards.join(' '), h.total, r.dealer.cards.join(' '), r.dealer.total, r.up, h.result, h.net, r.source === 'live' ? 1 : r.bet || 1, h.doubled, r.split,
        i ? '' : (r.moves || []).map((m) => `${m.hand.join('-')}: ${m.move}${m.move === m.best ? '' : ` (best ${m.best})`}`).join('; '), i ? '' : (r.moves || []).reduce((a, m) => a + m.cost, 0).toFixed(4), r.edge, r.count, r.emptyTray, r.complete, (r.problems || []).join('; '),
        // Chips belong to the whole round, so they stand on its first line only.
        ...(r.source === 'live' && !i ? [r.bet, r.profit, r.balance] : ['', '', '']), ...(r.best && !i ? [r.best.net, r.best.how] : ['', ''])]))];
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
  window.Shared = { el, svg, store, load, loadJson, rules, api, sign, pct, count, plural, versus, face, stamp, download, spreadsheet, createLog, reference, ask, calm, SUITS, MOVES: { stand: 'Stand', hit: 'Hit', double: 'Double', split: 'Split' }, RESULTS: { won: 'Won', lost: 'Lost', draw: 'Draw', blackjack: 'Blackjack' } };
})();
