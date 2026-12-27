/* The analysis page: everything measured so far, next to what normal, perfect play gives. */
(function () {
  'use strict';
  const S = window.Analysis, T = window.Tracker;
  const { el, store, load, rules, api, sign, pct, count, plural, face, reference, download, spreadsheet, MOVES, RESULTS } = window.Shared;
  const { line, bars, columns, chips } = window.Charts, $ = (id) => document.getElementById(id);
  const data = { live: [], practice: [] };
  let ref = null, shown = [];
  const bets = (x) => sign(x, 1), avg = (x) => sign(x, 3);

  const ask = new URLSearchParams(location.search).get('source');
  for (const k of ['period', 'source', 'who']) { const v = k === 'source' && ask ? ask : load(`analysis-${k}`); if (v && [...$(k).options].some((o) => o.value === v)) $(k).value = v; }

  function chosen() {
    const all = data[$('source').value], p = $('period').value, now = Date.now();
    const newest = all.length ? all[all.length - 1].session : null;
    return all.filter((r) => (p === 'day' ? now - r.start < 864e5 : p === 'week' ? now - r.start < 7 * 864e5 : p === 'session' ? r.session === newest : true))
      .filter((r) => $('source').value === 'live' || $('who').value === 'all' || ($('who').value === 'auto') === !!r.auto);
  }

  const section = (title, text, ...body) => el('section', { class: 'part' }, el('h2', {}, title), text ? el('p', { class: 'sub' }, text) : null, ...body);
  const fact = (dt, dd, small) => el('div', {}, el('dt', {}, dt), el('dd', {}, dd, small ? el('small', {}, ` ${small}`) : null));
  const table = (head, rows, cls = '') => el('div', { class: 'scroll' }, el('table', { class: `rounds ${cls}` }, el('thead', {}, el('tr', {}, head.map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, c)))))));

  // Share of players who would do worse with the same hands and the same play.
  function luckier(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp((-z * z) / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }

  function lead(a) {
    const usual = Math.abs(a.luck) < 1.96;
    const words = `Perfect play with ordinary luck would leave you between ${bets(a.expected - a.margin)} and ${bets(a.expected + a.margin)}.`;
    return el('section', { class: 'lead' },
      el('div', {}, el('p', { class: `hero ${a.total > 0 ? 'won' : a.total < 0 ? 'lost' : ''}`, id: 'total' }, `${bets(a.total)} bets`), el('p', { class: 'sub' }, `After ${plural(a.settled, 'hand')}. ${words.replace('Perfect play', a.cost > 0.005 ? 'Your play' : 'Perfect play')} ${usual ? 'So this result is normal.' : a.luck > 0 ? 'You have been unusually lucky.' : 'You have been unusually unlucky.'}`)),
      el('dl', { class: 'stats' },
        fact('Average per bet', pct(a.average, 2).replace('-', '−'), `give or take ${pct(a.averageMargin, 2)}`), fact('Edge before the deal', `${sign(100 * a.edge, 2)}%`, 'with perfect play'),
        fact('Best move played', a.moves ? pct(a.right / a.moves, 1) : '–', a.moves ? `of ${count(a.moves)}` : ''), fact('Cost of other moves', a.moves ? a.cost.toFixed(2) : '–', 'bets'),
        fact('Luckier than', pct(luckier(a.luck), 0), 'of players'), fact('Largest drop', a.drop.toFixed(1), 'bets'),
        fact('Longest winning run', count(a.bestRun)), fact('Longest losing run', count(a.worstRun)),
        fact('Doubled', a.doubled.n ? pct(a.doubled.won / a.doubled.n, 0) : '–', a.doubled.n ? `won, of ${count(a.doubled.n)}` : 'no hands yet'), fact('Splits', a.split.n ? bets(a.split.net) : '–', a.split.n ? `bets, ${count(a.split.n)} times` : 'none yet')));
  }

  function deck(list) {
    const d = T.deckTest(list), odds = Math.exp(Math.min(700, Math.abs(d.score)));
    const text = d.verdict === 'carries' ? `Very likely yes, after ${plural(d.hands, 'hand')}. Counting cards can help here.` : d.verdict === 'fresh' ? `Very likely no, after ${plural(d.hands, 'hand')}. Counting cards cannot help.`
      : d.hands ? `Not clear yet after ${plural(d.hands, 'hand')}${odds > 1.5 ? `. Leaning ${d.score > 0 ? 'yes' : 'no'}, ${odds.toFixed(1)} to 1` : ''}. This can take well over 100 hands.` : 'Not tested yet. The test starts when the discard tray is seen empty.';
    return section('Does the deck carry over?', text);
  }

  // Real chips, for the rounds whose bet could be read. Bets above count every round the same.
  function money(list) {
    const m = T.money(list), size = (p) => (p.bet === null ? '–' : count(p.bet)), when = (p) => new Date(p.start).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    if (!m.known) return section('Profit and loss in chips', 'Nothing counted in chips yet. The live reader works out each bet from the number under your picture in the game.');
    const recent = m.path.slice(-60);
    return section('Profit and loss in chips', `${chips(m.total)} chips over ${plural(m.known, 'round')}.${m.unknown ? ` ${plural(m.unknown, 'round')} ${m.unknown === 1 ? 'is' : 'are'} left out, because the bet could not be read.` : ''}${m.known > recent.length ? ` The chart shows the last ${recent.length}.` : ''}`,
      el('dl', { class: 'stats' }, fact('Average per round', chips(Math.round(m.total / m.known))), fact('Best round', chips(m.best.profit)), fact('Worst round', chips(m.worst.profit)), fact('Bet in total', count(m.staked))),
      columns(recent.map((p) => ({ name: when(p), value: p.profit, rows: [['k-none', size(p), 'bet'], ['k-none', chips(p.total), 'running total']] })), {
        label: `Profit of the last ${plural(recent.length, 'round')} in chips`, format: chips, head: ['Round at', 'Bet', 'Profit', 'Running total'], table: recent.slice().reverse().map((p) => [when(p), size(p), chips(p.profit), chips(p.total)]),
      }));
  }

  function draw() {
    shown = chosen();
    const live = $('source').value === 'live';
    $('who-label').hidden = live; $('clear').hidden = live || !data.practice.length; $('csv').disabled = !shown.length;
    if (!ref) return;
    $('status').textContent = shown.length ? `${plural(shown.length, 'hand')} measured, compared with ${count(ref.rounds)} hands of perfect play under your rules` : '';
    $('status').hidden = !shown.length;
    if (!shown.length) {
      $('report').replaceChildren(el('section', { class: 'empty-state' }, el('p', { class: 'call' }, 'No hands here yet'), el('p', { class: 'sub' }, live ? 'Play with the live reader open and every hand is measured here. To see this page full now, let the autopilot play the practice table.' : 'Open the practice table and press Start autopilot. A thousand hands take a few seconds at full speed.'), el('a', { href: '/practice', class: 'button' }, 'Open the practice table')));
      return;
    }
    const a = S.analyse(shown, ref), p = a.rankTest.p;
    const share = (r, name) => ({ name, value: r.share, expected: r.expected, n: r.n, range: r.range });
    const need = S.handsToTell(a.edge, ref.spread);
    $('report').replaceChildren(...[
      lead(a),
      section('Result over time', 'In bets. The shaded area is where luck alone keeps 95 of 100 players.', line(S.thin(a.path, 500), { label: `Result over ${a.settled} hands, finishing at ${bets(a.total)} bets`, format: bets, height: 320 })),
      live ? money(shown) : null,
      el('div', { class: 'two' },
        section('How your hands ended', null, bars(a.results.map((r) => share(r, RESULTS[r.id])), { label: 'Share of hands by result', format: (v) => pct(v) })),
        section('Where the dealer finished', 'Only hands the dealer had to finish.', bars(a.dealer.map((r) => share(r, { bust: 'Bust', blackjack: 'Blackjack' }[r.id] || r.id)), { label: 'Share of dealer results', format: (v) => pct(v) }))),
      el('div', { class: 'two' },
        section('Your result by dealer card', 'Average bets won for each hand.', bars(a.byUp.map((u) => ({ name: u.up, value: u.average, expected: u.expected, n: u.n })), { label: 'Average result by dealer card', format: avg, tight: true })),
        section('How often the dealer busts', 'By the dealer’s face-up card.', bars(a.byUp.map((u) => ({ name: u.up, value: u.bust, expected: u.bustExpected, n: u.finished, range: u.bustRange })), { label: 'Dealer bust rate by face-up card', format: (v) => pct(v), tight: true }))),
      section('Your result by starting hand', 'Average bets won. Expected is what the best move was worth at the time.', bars(a.starts.map((s) => ({ name: s.name, value: s.average, expected: s.expected, n: s.n })), { label: 'Average result by starting hand', format: avg })),
      section('Your moves', a.moves ? null : 'No moves measured yet.', a.moves ? table(['Move', 'Played', 'Was the best move', 'Times it was best', 'Missed', 'Cost in bets', 'Average it was worth'], a.byMove.map((m) => [MOVES[m.id], count(m.n), m.n ? pct(m.right / m.n) : '–', count(m.should), count(m.missed), m.cost.toFixed(2), m.expected === null ? '–' : avg(m.expected)])) : null,
        a.slips.length ? [el('h3', {}, 'Most costly mistakes'), table(['Your hand', 'Dealer', 'You played', 'Better', 'Times', 'Cost in bets'], a.slips.slice(0, 12).map((s) => [s.hand.join(' '), s.up, MOVES[s.move], MOVES[s.best], count(s.n), s.cost.toFixed(3)]))] : a.moves ? el('p', { class: 'sub' }, 'No mistakes so far.') : null),
      el('div', { class: 'two' },
        section('Are the cards fair?', p === null ? 'No cards read yet.' : p > 0.01 ? `Yes, as far as ${count(a.cards)} cards can show. Fair cards look at least this uneven ${pct(p, 0)} of the time.${p > 0.8 ? ' A deck that carries over evens the counts out, so a high figure is normal.' : ''}` : `Unusual. Fair cards look this uneven only ${p < 0.0001 ? 'less than 1 time in 10,000' : `${pct(p, 2)} of the time`}. Check for misread cards first.`,
          bars(a.ranks.map((r) => ({ name: r.id, value: r.share, expected: 1 / 13, n: r.n, range: r.range })), { label: 'Share of each card', format: (v) => pct(v), unit: 'cards', tight: true })),
        el('div', {}, deck(shown),
          a.counted ? section('Does the count pay?', 'Average result by card count before the hand.', bars(a.byCount.map((c) => ({ name: c.name, value: c.average, expected: c.expected, n: c.n, range: c.average === null ? null : [c.average - c.margin, c.average + c.margin] })), { label: 'Average result by card count', format: avg })) : null,
          section('How far to trust this', `Luck moves one hand by about ${ref.spread.toFixed(2)} bets, while the average edge is only ${sign(100 * a.edge, 2)}%. It takes about ${count(need)} hands before an edge that small shows through luck.${live ? ` ${count(a.clean)} of ${plural(a.rounds, 'hand')} here were read completely.` : ''}`))),
      section('Latest hands', null, table(['Time', 'Your cards', 'Dealer', 'Result', 'Bets', 'Edge before', 'Notes'], shown.slice(-60).reverse().map((r) => [
        new Date(r.start).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), r.hands.map((h) => `${h.cards.map(face).join(' ')} (${h.total || '?'})`).join(' / '), `${r.dealer.cards.map(face).join(' ')} (${r.dealer.total || '?'})`,
        r.hands.map((h) => `${RESULTS[h.result] || 'Unknown'}${h.doubled ? ', doubled' : ''}`).join(' / '), bets(S.net(r) * (r.source === 'live' ? 1 : r.bet || 1)), typeof r.edge === 'number' ? `${sign(100 * r.edge, 2)}%` : '–',
        [...(r.problems || []), ...(r.moves || []).filter((m) => m.cost > 1e-9 && !m.unsure).map((m) => `${m.hand.join(' ')} against ${m.up}: ${m.best} was better`)].join('; ')]))),
    ].filter(Boolean));
  }

  for (const k of ['period', 'source', 'who']) $(k).addEventListener('change', () => { store(`analysis-${k}`, $(k).value); draw(); });
  $('filters').addEventListener('submit', (e) => e.preventDefault());
  $('csv').addEventListener('click', () => download(`blackjack-${$('source').value}.csv`, spreadsheet(shown)));
  $('clear').addEventListener('click', async () => {
    if (!confirm(`Clear all ${count(data.practice.length)} practice hands? A copy stays in the data folder.`)) return;
    await api('/api/clear-practice', {}); data.practice = []; draw();
  });
  Promise.all([api('/api/rounds'), api('/api/practice'), reference(rules())]).then(([a, b, r]) => {
    data.live = T.latest(a); data.practice = b; ref = r;
    if (!ask && !load('analysis-source') && !a.length && b.length) $('source').value = 'practice';
    draw();
  }).catch((e) => { $('status').textContent = `Could not load your hands: ${e.message}. Start the page with “Start live reader”.`; $('status').className = 'status bad'; });
})();
