/*
 * Draws the practice table and moves the cards on it. It only shows what it is told:
 * play(events, state) animates what table.js reports. Places are in table units, 1000 x 620.
 */
(function () {
  'use strict';
  const { el, svg, calm, SUITS, MOVES, RESULTS, sign } = window.Shared;
  const CARD = { w: 66, h: 92, fan: 27 }, SHOE = [846, 74], TRAY = [96, 78], DEALER = [500, 66], ROW = 292, SPOT = 446;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function felt([gold, ink]) {
    const arc = (id, r, y) => svg('path', { id, d: `M ${500 - r} ${y} A ${r} ${r * 0.52} 0 0 0 ${500 + r} ${y}`, fill: 'none' });
    const text = (id, cls, words) => svg('text', { class: cls }, svg('textPath', { href: `#${id}`, startOffset: '50%', 'text-anchor': 'middle' }, words));
    return svg('svg', { viewBox: '0 0 1000 620', class: 'felt', 'aria-hidden': 'true' },
      svg('defs', {},
        svg('radialGradient', { id: 'cloth', cx: '50%', cy: '30%', r: '75%' }, svg('stop', { offset: 0, 'stop-color': '#166c4b' }), svg('stop', { offset: 0.55, 'stop-color': '#0f553c' }), svg('stop', { offset: 1, 'stop-color': '#07352a' })),
        svg('linearGradient', { id: 'wood', x1: 0, y1: 0, x2: 0, y2: 1 }, svg('stop', { offset: 0, 'stop-color': '#7b3423' }), svg('stop', { offset: 0.5, 'stop-color': '#4e1a14' }), svg('stop', { offset: 1, 'stop-color': '#240a0a' })),
        svg('linearGradient', { id: 'gilding', x1: 0, y1: 0, x2: 1, y2: 1 }, svg('stop', { offset: 0, 'stop-color': '#f3dc9c' }), svg('stop', { offset: 0.45, 'stop-color': '#8f6a22' }), svg('stop', { offset: 0.7, 'stop-color': '#e8c877' }), svg('stop', { offset: 1, 'stop-color': '#8f6a22' })),
        svg('pattern', { id: 'meander', width: 23, height: 16, patternUnits: 'userSpaceOnUse', y: 17 }, svg('path', { class: 'meander', d: 'M 0 13 H 3.5 V 3.5 H 17 V 9.5 H 9.5 V 7 M 17 3.5 H 20 V 13 H 23' })),
        arc('arc1', 350, 24), arc('arc2', 372, 44)),
      svg('path', { d: 'M 14 14 H 986 V 190 C 986 430 760 606 500 606 C 240 606 14 430 14 190 Z', fill: 'url(#wood)' }),
      svg('path', { d: 'M 40 14 H 960 V 188 C 960 412 746 578 500 578 C 254 578 40 412 40 188 Z', fill: 'url(#cloth)' }),
      svg('path', { d: 'M 40 14 H 960 V 36 H 40 Z', fill: 'url(#wood)' }), svg('path', { d: 'M 40 17 H 960 V 33 H 40 Z', fill: 'url(#meander)' }), // the dealer's edge
      svg('path', { d: 'M 40 36 H 960 M 40 14 V 188 C 40 412 254 578 500 578 C 746 578 960 412 960 188 V 14', class: 'inlay' }),
      svg('path', { d: 'M 62 54 H 938 V 188 C 938 398 734 556 500 556 C 266 556 62 398 62 188 Z', class: 'stitch' }),
      text('arc1', 'print gold', gold), text('arc2', 'print ink', ink));
  }

  function createStage(root, { onMove, onDeal, print }) {
    const layer = el('div', { class: 'layer' }), rings = el('div', { class: 'layer' }), notes = el('div', { class: 'layer' });
    const tray = el('div', { class: 'tray' }), shoe = el('div', { class: 'shoe' }), cursor = el('div', { class: 'cursor', hidden: true });
    const buttons = {}, bar = el('div', { class: 'table-buttons' });
    for (const m of ['stand', 'hit', 'double', 'split']) bar.append(buttons[m] = el('button', { type: 'button', disabled: true, onclick: () => onMove(m) }, MOVES[m]));
    bar.append(buttons.deal = el('button', { type: 'button', class: 'deal', onclick: () => onDeal() }, 'Deal'));
    root.replaceChildren(felt(print), tray, shoe, rings, layer, notes, bar, cursor);

    let hands = [], dealer = [], speed = 1, printed = '';
    const ms = (n) => (calm() ? 0 : n / speed);
    const put = (n, x, y) => { n.style.setProperty('--x', x); n.style.setProperty('--y', y); };

    const centre = (i, n) => 500 + (i - (n - 1) / 2) * (n > 2 ? 196 : 232);
    function arrange() {
      const lay = (cards, cx, y) => cards.forEach((c, i) => put(c, cx - (CARD.w + (cards.length - 1) * CARD.fan) / 2 + i * CARD.fan, y));
      lay(dealer, DEALER[0], DEALER[1]);
      hands.forEach((h, i) => lay(h, centre(i, hands.length), ROW));
    }
    function card(text, down) {
      const suit = SUITS[text.slice(-1)], rank = text.slice(0, -1);
      return el('div', { class: `play-card${down ? ' down' : ''}${'hd'.includes(text.slice(-1)) ? ' red' : ''}` },
        el('div', { class: 'faces' }, el('div', { class: 'front' }, el('b', {}, rank), el('span', { class: 'small' }, suit), el('span', { class: 'pip' }, suit)), el('div', { class: 'back' })));
    }

    function chips(state) { // one stack for each hand, two when doubled
      const n = state.hands.length;
      return state.hands.flatMap((h, i) => Array.from({ length: h.doubled ? 2 : 1 }, (_, k) => {
        const c = el('div', { class: 'chip', title: '' }, String(state.bet));
        put(c, centre(i, n) + (h.doubled ? (k ? 20 : -20) : 0) - 19, SPOT - 19);
        return c;
      }));
    }
    function badges(state) {
      const out = [], n = state.hands.length;
      state.hands.forEach((h, i) => {
        const b = el('div', { class: `badge${i === state.active ? ' on-turn' : ''}` }, String(h.total));
        put(b, centre(i, n) + (CARD.w + (h.cards.length - 1) * CARD.fan) / 2 + 4, ROW + CARD.h - 20); out.push(b);
      });
      const shown = state.dealer.map((c) => c.rank), b = el('div', { class: 'badge' }, String(state.dealerTotal || (shown.length ? window.Tracker.total(shown) : '')));
      put(b, DEALER[0] + (CARD.w + (dealer.length - 1) * CARD.fan) / 2 + 4, DEALER[1] + CARD.h - 20); out.push(b);
      return out;
    }

    function show(state, { chances = null, left = 312 } = {}) {
      for (const m of ['stand', 'hit', 'double', 'split']) { buttons[m].hidden = !!state && state.over; buttons[m].disabled = !state || !state.legal[m]; }
      if (!state) for (const m of ['stand', 'hit', 'double', 'split']) buttons[m].hidden = true;
      buttons.deal.hidden = !!state && !state.over;
      tray.style.setProperty('--full', (312 - left) / 312); shoe.style.setProperty('--full', left / 312);
      rings.replaceChildren();
      if (!state) { notes.replaceChildren(); return; }
      const n = state.hands.length;
      state.hands.forEach((h, i) => {
        const at = el('div', { class: `spot${i === state.active ? ' on-turn' : ''}` });
        put(at, centre(i, n) - 50, SPOT - 50);
        if (i === state.active && chances) at.append(window.Cockpit.ring('100%', chances));
        rings.append(at);
      });
      rings.append(...chips(state));
      notes.replaceChildren(...badges(state));
      if (state.over) state.hands.forEach((h, i) => {
        const r = el('div', { class: `result ${h.result}` }, RESULTS[h.result], el('small', {}, `${sign(h.net * state.bet, 1)}`));
        put(r, centre(i, n) - 60, ROW - 48); notes.append(r);
      });
    }

    function sparks(i, n) {
      if (calm()) return;
      for (let k = 0; k < 26; k++) {
        const s = el('i', { class: 'spark', style: { '--turn': `${(360 / 26) * k + Math.random() * 12}deg`, '--far': 70 + Math.random() * 90 } });
        put(s, centre(i, n), ROW + 40); notes.append(s);
        setTimeout(() => s.remove(), 1100);
      }
    }

    async function clear() {
      const old = [...dealer, ...hands.flat()];
      if (!old.length) return;
      notes.replaceChildren(); rings.replaceChildren();
      for (const c of old) { c.classList.add('down', 'gone'); put(c, TRAY[0], TRAY[1]); }
      hands = []; dealer = [];
      await wait(ms(320));
      old.forEach((c) => c.remove());
    }

    // Animates what just happened, one thing at a time.
    async function play(events, state, extra) {
      for (const m of ['stand', 'hit', 'double', 'split', 'deal']) buttons[m].disabled = true;
      for (const e of events) {
        if (e.type === 'shuffle' && printed) { shoe.classList.add('shuffling'); await wait(ms(500)); shoe.classList.remove('shuffling'); }
        if (e.type === 'card') {
          const c = card(e.card, true), mine = e.to !== 'dealer';
          if (mine && !hands[e.to]) hands[e.to] = [];
          c.style.setProperty('--time', `${ms(340)}ms`);
          put(c, SHOE[0], SHOE[1]); layer.append(c);
          c.getBoundingClientRect(); // start the journey at the shoe
          (mine ? hands[e.to] : dealer).push(c);
          arrange();
          if (!e.down) c.classList.remove('down');
          await wait(ms(260));
        }
        if (e.type === 'reveal' && dealer[1]) { dealer[1].classList.remove('down'); await wait(ms(380)); }
        if (e.type === 'split') { hands.splice(e.hand + 1, 0, [hands[e.hand].pop()]); rings.replaceChildren(); notes.replaceChildren(); arrange(); await wait(ms(340)); }
      }
      printed = 'yes';
      buttons.deal.disabled = false;
      show(state, extra);
      if (state.over) state.hands.forEach((h, i) => { if (h.result === 'blackjack') sparks(i, state.hands.length); });
    }

    // Everything at once, for fast play.
    function snap(state, extra) {
      layer.replaceChildren();
      hands = state.hands.map((h) => h.cards.map((c) => card(c.rank + c.suit)));
      dealer = state.dealer.map((c) => card(c.rank + c.suit));
      if (dealer.length === 1) dealer.push(card('2s', true)); // face down, so what it says never shows
      layer.append(...dealer, ...hands.flat());
      arrange(); buttons.deal.disabled = false; show(state, extra); printed = 'yes';
    }

    // The autopilot's hand: glides to a button and presses it.
    async function press(name) {
      const b = buttons[name], box = b.getBoundingClientRect(), base = root.getBoundingClientRect(), unit = base.width / 1000;
      cursor.hidden = false;
      cursor.style.setProperty('--time', `${ms(360)}ms`);
      put(cursor, (box.left + box.width / 2 - base.left) / unit - 26, (box.top + box.height / 2 - base.top) / unit - 26);
      await wait(ms(400));
      cursor.classList.add('press'); b.classList.add('pressed');
      await wait(ms(170));
      cursor.classList.remove('press'); b.classList.remove('pressed');
    }
    put(cursor, 860, 520);
    return { play, snap, show, clear, press, set speed(x) { speed = x; }, hideCursor() { cursor.hidden = true; } };
  }
  window.Stage = { createStage };
})();
