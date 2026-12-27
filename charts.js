/* Chart kinds for the statistics: a line through time, bars against what is expected, and a column for each round. */
(function () {
  'use strict';
  const { el, svg } = window.Shared;
  const tip = el('div', { class: 'tip', role: 'status', hidden: true });

  function showTip(x, y, title, rows) {
    if (!tip.isConnected) document.body.append(tip);
    tip.replaceChildren(el('div', { class: 'tip-title' }, title), ...rows.map(([key, value, name]) => el('div', { class: 'tip-row' }, el('i', { class: key }), el('strong', {}, value), el('span', {}, name))));
    tip.hidden = false;
    const b = tip.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(innerWidth - b.width - 8, x + 14))}px`;
    tip.style.top = `${y - b.height - 12 < 8 ? y + 18 : y - b.height - 12}px`;
  }
  const hideTip = () => { tip.hidden = true; };

  function ticks(lo, hi, want) {
    const raw = (hi - lo) / want || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw);
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    return out;
  }
  const short = (v) => (Number.isInteger(v) ? v.toLocaleString('en-US') : String(Number(v.toFixed(2)))).replace('-', '−');

  const numbers = (head, rows) => el('details', { class: 'numbers' }, el('summary', {}, 'Show the numbers'),
    el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, head.map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c, i) => el(i ? 'td' : 'th', i ? {} : { scope: 'row' }, c))))))));

  // points: [{ i, net, expected, luck }]. The pale band is where luck alone keeps 95 in 100 players.
  function line(points, { label, format, height = 280, table = true }) {
    const hold = el('div', {}, plot(points, { label, format, height }, 720));
    // Redrawn at its real width, so the text keeps its size on any screen.
    let wide = 0;
    new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== wide) { wide = w; hold.replaceChildren(plot(points, { label, format, height }, w)); } }).observe(hold);
    const few = points.filter((_, k) => k === points.length - 1 || k % Math.ceil(points.length / 20) === 0);
    return el('figure', {},
      el('div', { class: 'keys-row' }, el('span', { class: 'k-mine line' }, 'Your result'), el('span', { class: 'k-exp line' }, 'Expected'), el('span', { class: 'k-band box' }, 'Normal luck, 95 in 100')),
      hold, table ? numbers(['After hand', 'Your result', 'Expected', 'Normal luck'], few.map((p) => [short(p.i), format(p.net), format(p.expected), `${format(p.expected - p.luck)} to ${format(p.expected + p.luck)}`])) : null);
  }
  function plot(points, { label, format, height }, W) {
    const H = height, L = 48, roomy = W > 560, R = roomy ? 124 : 82, T = 12, B = 28;
    const top = Math.max(...points.map((p) => Math.max(p.net, p.expected + p.luck)), 1), low = Math.min(...points.map((p) => Math.min(p.net, p.expected - p.luck)), -1);
    const last = points[points.length - 1], n = Math.max(1, last.i);
    const x = (i) => L + ((W - L - R) * i) / n, y = (v) => T + ((H - T - B) * (top - v)) / (top - low);
    const d = (f) => points.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)} ${y(f(p)).toFixed(1)}`).join('');
    const back = points.slice().reverse().map((p) => `L${x(p.i).toFixed(1)} ${y(p.expected - p.luck).toFixed(1)}`).join('');
    const cross = svg('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' }), dot = svg('circle', { class: 'dot', r: 4.5, visibility: 'hidden' });
    // End labels are nudged apart when the lines finish close together.
    let a = y(last.net), b = y(last.expected);
    if (Math.abs(a - b) < 15) { const m = (a + b) / 2, up = a <= b ? -1 : 1; a = m + up * 8; b = m - up * 8; }
    const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': label, tabindex: 0 },
      ticks(low, top, 5).map((v) => [svg('line', { class: v ? 'grid' : 'zero', x1: L, x2: W - R, y1: y(v), y2: y(v) }), svg('text', { class: 'axis', x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, short(v))]).flat(),
      ticks(0, n, roomy ? 6 : 3).filter(Number.isInteger).map((v) => svg('text', { class: 'axis', x: x(v), y: H - 8, 'text-anchor': 'middle' }, short(v))),
      svg('path', { class: 'band', d: `${d((p) => p.expected + p.luck)}${back}Z` }),
      svg('path', { class: 'expected', d: d((p) => p.expected) }), svg('path', { class: 'mine', d: d((p) => p.net) }),
      svg('text', { class: 'end', x: W - R + 8, y: a + 4 }, `You ${format(last.net)}`), svg('text', { class: 'end quiet', x: W - R + 8, y: b + 4 }, roomy ? `Expected ${format(last.expected)}` : 'Expected'), cross, dot);
    const at = (px, py, k) => {
      const p = points[k], box = g.getBoundingClientRect();
      for (const [q, v] of [['x1', x(p.i)], ['x2', x(p.i)]]) cross.setAttribute(q, v);
      dot.setAttribute('cx', x(p.i)); dot.setAttribute('cy', y(p.net));
      cross.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
      showTip(px === null ? box.left + (x(p.i) * box.width) / W : px, py === null ? box.top + (y(p.net) * box.height) / H : py, `After hand ${short(p.i)}`,
        [['k-mine', format(p.net), 'your result'], ['k-exp', format(p.expected), 'expected'], ['k-band', `${format(p.expected - p.luck)} to ${format(p.expected + p.luck)}`, 'normal luck']]);
    };
    const leave = () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); hideTip(); };
    let here = points.length - 1;
    g.addEventListener('pointermove', (e) => {
      const box = g.getBoundingClientRect(), i = (((e.clientX - box.left) * W) / box.width - L) / (W - L - R) * n;
      here = points.reduce((q, p, k) => (Math.abs(p.i - i) < Math.abs(points[q].i - i) ? k : q), 0);
      at(e.clientX, e.clientY, here);
    });
    g.addEventListener('pointerleave', leave); g.addEventListener('blur', leave);
    g.addEventListener('focus', () => { if (g.matches(':focus-visible')) at(null, null, here); });
    g.addEventListener('keydown', (e) => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!s) return; here = Math.max(0, Math.min(points.length - 1, here + s)); at(null, null, here); e.preventDefault(); });
    return g;
  }

  /*
   * rows: [{ name, value, expected, n, range, note }]. `value` null means no data yet.
   * One colour for you; a pale line marks what is expected.
   */
  function bars(rows, { label, format, least = 0, unit = 'hands', short: tight = false }) {
    const have = rows.filter((r) => r.value !== null && r.n > 0);
    const all = [...have.map((r) => r.value), ...rows.map((r) => r.expected).filter((v) => v !== null && v !== undefined)];
    const hi = Math.max(least, ...all, 0) * 1.02 || 1, lo = Math.min(0, ...all) * 1.02, span = hi - lo, at = (v) => (100 * (Math.max(lo, Math.min(hi, v)) - lo)) / span;
    const list = el('div', { class: `bars${tight ? ' tight' : ''}`, role: 'group', 'aria-label': label }, rows.map((r) => {
      const empty = r.value === null || !r.n, neg = !empty && r.value < 0;
      const tell = (x, y) => showTip(x, y, r.name, [
        ['k-mine', empty ? 'no data yet' : format(r.value), empty ? '' : 'you'], ...(r.expected === null || r.expected === undefined ? [] : [['k-exp', format(r.expected), 'expected']]),
        ...(!empty && r.range ? [['k-none', `${format(r.range[0])} to ${format(r.range[1])}`, 'could still be the true figure']] : []), ['k-none', short(r.n), unit]]);
      const row = el('div', { class: 'bar-line', tabindex: 0, 'aria-label': `${r.name}: ${empty ? 'no data yet' : format(r.value)}${r.expected === null || r.expected === undefined ? '' : `, expected ${format(r.expected)}`}, ${short(r.n)} ${unit}` },
        el('span', { class: 'name' }, r.name),
        el('span', { class: 'track' }, el('i', { class: 'base', style: { left: `${at(0)}%` } }),
          empty ? null : el('i', { class: `fill${neg ? ' neg' : ''}`, style: { left: `${neg ? at(r.value) : at(0)}%`, width: `${Math.abs(at(r.value) - at(0))}%` } }),
          r.expected === null || r.expected === undefined ? null : el('i', { class: 'mark', style: { left: `${at(r.expected)}%` } })),
        el('span', { class: 'value' }, empty ? '–' : format(r.value)));
      row.addEventListener('pointermove', (e) => tell(e.clientX, e.clientY));
      row.addEventListener('pointerleave', hideTip); row.addEventListener('blur', hideTip);
      row.addEventListener('focus', () => { if (row.matches(':focus-visible')) { const b = row.getBoundingClientRect(); tell(b.left + b.width / 2, b.top); } });
      return row;
    }));
    const marked = rows.some((r) => r.expected !== null && r.expected !== undefined), ranged = rows.some((r) => r.range);
    return el('figure', {}, el('div', { class: 'keys-row' }, el('span', { class: 'k-mine box' }, 'You'), marked ? el('span', { class: 'k-exp pin' }, 'Expected') : null), list,
      numbers(['', 'You', ...(marked ? ['Expected'] : []), ...(ranged ? ['Could be'] : []), unit[0].toUpperCase() + unit.slice(1)],
        rows.map((r) => [r.name, r.value === null || !r.n ? '–' : format(r.value), ...(marked ? [r.expected === null || r.expected === undefined ? '–' : format(r.expected)] : []), ...(ranged ? [r.range && r.n ? `${format(r.range[0])} to ${format(r.range[1])}` : '–'] : []), short(r.n)])));
  }

  // Chips with a plus or minus sign: +5,000 or −2,500.
  const chips = (x) => (x < 0 ? '−' : x > 0 ? '+' : '') + Math.abs(x).toLocaleString('en-US');

  /*
   * points: [{ name, value, rows }], oldest first; `rows` are the lines of the tooltip. A column goes up
   * from the zero line for a win and down for a loss. `head` and `table` fill "Show the numbers".
   */
  function columns(points, { label, format, head, table, height = 210 }) {
    const hold = el('div', {}, posts(points, { label, format, height }, 720));
    let wide = 0;
    new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== wide) { wide = w; hold.replaceChildren(posts(points, { label, format, height }, w)); } }).observe(hold);
    return el('figure', {}, el('div', { class: 'keys-row' }, el('span', { class: 'k-won box' }, 'Up: won'), el('span', { class: 'k-lost box' }, 'Down: lost')), hold, numbers(head, table));
  }
  function posts(points, { label, format, height }, W) {
    const H = height, L = 58, R = 6, T = 10, B = 24, n = points.length;
    const top = Math.max(0, ...points.map((p) => p.value)), low = Math.min(0, ...points.map((p) => p.value)), span = top - low || 1;
    const y = (v) => T + ((H - T - B) * (top + (top === low ? 1 : 0) - v)) / span;
    const slot = Math.min(28, (W - L - R) / n), wide = Math.max(1, Math.min(22, slot - 2)), x = (k) => L + slot * k + (slot - wide) / 2;
    const shade = svg('rect', { class: 'shade', y: T, height: H - T - B, width: slot, visibility: 'hidden' });
    const column = (p, k) => {
      if (!p.value) return svg('rect', { class: 'even', x: x(k), y: y(0) - 1.5, width: wide, height: 3 });
      const a = y(0), b = y(p.value), up = b < a, r = Math.min(4, wide / 2, Math.abs(a - b)), s = up ? 1 : -1; // rounded at the far end only
      return svg('path', { class: up ? 'up' : 'down', d: `M${x(k)} ${a}V${b + s * r}Q${x(k)} ${b} ${x(k) + r} ${b}H${x(k) + wide - r}Q${x(k) + wide} ${b} ${x(k) + wide} ${b + s * r}V${a}Z` });
    };
    const ends = n > 1 && slot * n > 130 ? [[0, 'start'], [n - 1, 'end']] : [[0, 'start']];
    const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': label, tabindex: 0 }, shade,
      ticks(low, top === low ? 1 : top, 4).map((v) => [svg('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), svg('text', { class: 'axis', x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, short(v))]).flat(),
      points.map(column), svg('line', { class: 'zero', x1: L, x2: W - R, y1: y(0), y2: y(0) }),
      ends.map(([k, anchor]) => svg('text', { class: 'axis', x: k ? L + slot * n : L, y: H - 6, 'text-anchor': anchor }, points[k].name)));
    let here = n - 1;
    const tell = (px, py) => {
      const p = points[here], box = g.getBoundingClientRect();
      shade.setAttribute('x', L + slot * here); shade.setAttribute('visibility', 'visible');
      showTip(px === null ? box.left + ((x(here) + wide / 2) * box.width) / W : px, py === null ? box.top + (y(Math.max(0, p.value)) * box.height) / H : py, p.name, [[p.value < 0 ? 'k-lost' : p.value > 0 ? 'k-won' : 'k-none', format(p.value), 'this round'], ...p.rows]);
    };
    const leave = () => { shade.setAttribute('visibility', 'hidden'); hideTip(); };
    g.addEventListener('pointermove', (e) => { const box = g.getBoundingClientRect(); here = Math.max(0, Math.min(n - 1, Math.floor((((e.clientX - box.left) * W) / box.width - L) / slot))); tell(e.clientX, e.clientY); });
    g.addEventListener('pointerleave', leave); g.addEventListener('blur', leave);
    g.addEventListener('focus', () => { if (g.matches(':focus-visible')) tell(null, null); });
    g.addEventListener('keydown', (e) => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!s) return; here = Math.max(0, Math.min(n - 1, here + s)); tell(null, null); e.preventDefault(); });
    return g;
  }
  window.Charts = { line, bars, columns, chips };
})();
