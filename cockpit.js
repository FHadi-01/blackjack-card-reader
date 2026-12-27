/*
 * The panel beside the table: the call, what every move is worth, where the dealer is heading,
 * and what the autopilot still needs to know. Shared by the live and practice pages.
 */
(function () {
  'use strict';
  const { el, svg, sign, pct, MOVES } = window.Shared;
  const PARTS = [['win', 'Win'], ['draw', 'Draw'], ['lose', 'Lose']];

  function split(chances, label) { // win, draw and lose as one bar
    return el('div', { class: 'bar thin', role: 'img', 'aria-label': `${label}: ${PARTS.map(([k, n]) => `${n.toLowerCase()} ${pct(chances[k])}`).join(', ')}` },
      PARTS.map(([k]) => (chances[k] > 0.0005 ? el('i', { class: k, style: { 'flex-grow': chances[k] } }) : null)));
  }

  // a: engine answer, d: Odds.details(), offered: moves the game allows (or null)
  function moves(a, d, offered) {
    const list = Object.keys(a.moves).sort((x, y) => a.moves[y] - a.moves[x]);
    const best = list.find((m) => !offered || offered[m]) || a.best;
    return el('div', { class: 'moves' },
      el('div', { class: 'move head' }, el('span', {}, 'Move'), el('span', { class: 'legend' }, PARTS.map(([k, n]) => el('span', { class: `key ${k}` }, n))), el('span', {}, 'Average')),
      list.map((m) => {
        const c = d && d.chances[m], off = offered && !offered[m];
        return el('div', { class: `move${m === best ? ' best' : ''}${off ? ' off' : ''}`, 'data-move': m },
          el('span', { class: 'name' }, MOVES[m]),
          c ? el('span', { class: 'chance' }, split(c, MOVES[m]), el('span', { class: 'nums' }, PARTS.map(([k]) => el('span', {}, pct(c[k]))))) : el('span', { class: 'chance quiet' }, off ? 'Not offered now' : 'Played as two hands'),
          el('span', { class: 'ev' }, sign(a.moves[m])));
      }));
  }

  // Where the dealer will finish, as small columns.
  function dealer(d) {
    const list = [['17', d.dealer[17]], ['18', d.dealer[18]], ['19', d.dealer[19]], ['20', d.dealer[20]], ['21', d.dealer[21] + d.dealer.blackjack], ['Bust', d.dealer.bust]];
    const top = Math.max(...list.map((x) => x[1]), 0.3);
    return el('div', { class: 'ends' }, list.map(([name, p]) => el('div', { class: `end${name === 'Bust' ? ' bust' : ''}` },
      el('span', { class: 'n' }, pct(p, 0)), el('span', { class: 'col' }, el('i', { style: { height: `${(100 * p) / top}%` } })), el('span', { class: 't' }, name))));
  }

  const checks = (list) => el('ul', { class: 'checks' }, list.map((c) => el('li', { class: c.ok ? 'ok' : '' }, el('span', { 'aria-hidden': 'true' }, c.ok ? '✓' : ''), c.text, el('span', { class: 'hidden' }, c.ok ? ': known' : ': still needed'))));

  // Ring drawn round the betting circle: green for win, pale for draw, red for lose.
  function ring(size, chances) {
    const r = 46, around = 2 * Math.PI * r, gap = 3;
    let at = 0;
    const g = svg('svg', { viewBox: '0 0 100 100', class: 'ring', width: size, height: size, 'aria-hidden': 'true' });
    for (const [k] of PARTS) {
      const len = chances[k] * around;
      if (len > gap) g.append(svg('circle', { cx: 50, cy: 50, r, class: k, 'stroke-dasharray': `${len - gap} ${around}`, 'stroke-dashoffset': -at, transform: 'rotate(-90 50 50)' }));
      at += len;
    }
    return g;
  }

  window.Cockpit = { moves, dealer, checks, ring, split };
})();
