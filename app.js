/* Page logic: card entry, deck tracking and display. All maths is in engine.js. */
(function () {
  'use strict';
  const B = window.Blackjack;
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const PER_RANK = 24, FULL = 312;
  const STORE = 'blackjack-odds-v1';
  const value = (r) => (r === 'A' ? 1 : Math.min(10, Number(r) || 10));
  const $ = (id) => document.getElementById(id);

  // `unsure` rules were not confirmed by the game or the player.
  const RULES = [
    { id: 'blackjackPays', label: 'Blackjack pays', options: [[1.5, '3:2'], [1, '1:1']] },
    { id: 'hitSoft17', label: 'Dealer on soft 17 (ace + 6)', options: [[false, 'Stands'], [true, 'Hits']] },
    { id: 'doubleOn', label: 'Double your first two cards on', options: [['any', 'Any total'], ['9-11', 'Hard 9, 10 or 11'], ['10-11', 'Hard 10 or 11'], ['none', 'Never']] },
    { id: 'doubleAfterSplit', label: 'Double after a split', options: [[true, 'Allowed'], [false, 'Not allowed']] },
    { id: 'splitOn', label: 'Split', options: [['value', 'Any two cards of equal value (K + Q)'], ['rank', 'Matching cards only (K + K)'], ['none', 'Never']] },
    { id: 'maxHands', label: 'Hands you can split into (aces split once)', options: [[2, '2 (split once)'], [3, '3'], [4, '4']] },
    { id: 'splitAcesOneCard', label: 'Cards dealt to each split ace', options: [[true, 'One card, then your turn ends'], [false, 'As many as you want']], unsure: true },
    { id: 'dealerPeeks', label: 'Dealer checks for blackjack before you play', options: [[true, 'Yes'], [false, 'No: a dealer blackjack also takes doubles and splits']] },
  ];

  const newHand = () => ({ hands: [[]], active: 0, dealer: [], others: [], target: 'me' });
  let state = { mode: 'fresh', seen: [], ...newHand() };
  let rules = { ...B.DEFAULT_RULES };
  let confirmed = {};
  let history = [];

  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved) {
      state = { ...state, ...saved.state };
      rules = { ...rules, ...saved.rules };
      confirmed = saved.confirmed || {};
    }
  } catch { /* no saved session */ }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify({ state, rules, confirmed })); } catch { /* storage blocked */ }
  }
  function change(fn) {
    history.push(JSON.stringify(state));
    if (history.length > 300) history.shift();
    fn();
    save();
    render();
  }
  function undo() {
    if (!history.length) return;
    state = JSON.parse(history.pop());
    save();
    render();
  }

  // ---------- deck ----------

  const onTable = () => [...state.hands.flat(), ...state.dealer, ...state.others];
  function unseen() { // by rank
    const left = Object.fromEntries(RANKS.map((r) => [r, PER_RANK]));
    for (const r of [...state.seen, ...onTable()]) left[r]--;
    return left;
  }

  // ---------- actions ----------

  function addCard(r) {
    if (unseen()[r] <= 0) return;
    change(() => {
      const hand = state.hands[state.active];
      if (state.target === 'me') hand.push(r);
      else if (state.target === 'dealer') state.dealer.push(r);
      else state.others.push(r);
      // Follow the deal: two cards for you, then the dealer's face-up card, then you again.
      if (state.target === 'me' && hand.length === 2 && !state.dealer.length) state.target = 'dealer';
      else if (state.target === 'dealer' && state.dealer.length === 1) state.target = 'me';
    });
  }
  function nextHand() {
    change(() => {
      const seen = state.mode === 'carry' ? [...state.seen, ...onTable()] : [];
      state = { mode: state.mode, seen, ...newHand() };
    });
  }
  function shuffle() {
    change(() => { state = { mode: state.mode, seen: [], ...newHand() }; });
  }
  function setMode(mode) {
    if (mode === state.mode) return;
    change(() => { state.mode = mode; state.seen = []; });
  }
  function canSplit() {
    const h = state.hands[state.active];
    if (h.length !== 2 || rules.splitOn === 'none') return false;
    if (state.hands.length >= rules.maxHands) return false;
    if (h[0] === 'A' && state.hands.length > 1) return false;
    return rules.splitOn === 'rank' ? h[0] === h[1] : value(h[0]) === value(h[1]);
  }
  function split() {
    if (!canSplit()) return;
    change(() => {
      const [a, b] = state.hands[state.active];
      state.hands.splice(state.active, 1, [a], [b]);
      state.target = 'me';
    });
  }

  // ---------- drawing ----------

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const k in props) {
      if (k === 'class') n.className = props[k];
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), props[k]);
      else if (k in n) n[k] = props[k];
      else n.setAttribute(k, props[k]);
    }
    n.append(...kids.filter((x) => x !== null && x !== undefined));
    return n;
  }
  const total = (cards) => {
    const v = cards.map(value), hard = v.reduce((a, b) => a + b, 0);
    const t = B.handTotal(hard, v.includes(1));
    return { t, soft: t !== hard };
  };
  const describe = (cards) => {
    if (!cards.length) return '';
    const { t, soft } = total(cards);
    return (soft && t < 21 ? 'soft ' : '') + t;
  };

  function zone(name, sub, cards, target, handIndex, empty) {
    const on = state.target === target && (handIndex === undefined || handIndex === state.active);
    return el('button', {
      type: 'button', class: 'zone' + (target === 'others' ? ' others' : ''), 'aria-pressed': String(on),
      onclick: () => change(() => { state.target = target; if (handIndex !== undefined) state.active = handIndex; }),
    },
    el('span', { class: 'who' }, name, el('small', {}, sub)),
    el('span', { class: 'cards' }, ...(cards.length
      ? cards.map((r) => el('span', { class: 'card' }, r))
      : [el('span', { class: 'empty' }, on ? 'Tap a card below' : empty)])));
  }

  function renderTable() {
    const several = state.hands.length > 1;
    $('zones').replaceChildren(
      zone('Dealer', state.dealer.length > 1 ? describe(state.dealer) : 'face-up card first', state.dealer, 'dealer', undefined, 'Select to add'),
      ...state.hands.map((h, i) => zone(several ? `My hand ${i + 1}` : 'My hand', describe(h) || 'your cards', h, 'me', i, 'Select to add')),
      zone('Other seen', 'any other cards', state.others, 'others', undefined, 'Select to add'),
    );
    const left = unseen(), carry = state.mode === 'carry';
    $('keys').replaceChildren(...RANKS.map((r) => el('button', {
      type: 'button', disabled: left[r] <= 0, onclick: () => addCard(r), 'aria-label': `Add ${r}, ${left[r]} left`,
    }, r, carry ? el('small', {}, `${left[r]} left`) : null)));

    const n = Object.values(left).reduce((a, b) => a + b, 0);
    $('left').hidden = !carry;
    $('left').replaceChildren(el('strong', {}, String(n)), ` of ${FULL} cards left`);
    $('shuffle').hidden = !carry;
    $('undo').disabled = !history.length;
    $('splitBtn').hidden = !canSplit();
    for (const i of document.querySelectorAll('input[name=mode]')) i.checked = i.value === state.mode;
  }

  const pct = (x) => (100 * x).toFixed(1) + '%';
  const chips = (x) => (x < 0 ? '−' : '+') + Math.abs(x).toFixed(3);
  const NAMES = { stand: 'Stand', hit: 'Hit', double: 'Double', split: 'Split' };

  function message(title, text) {
    $('odds').dataset.move = '';
    $('odds').replaceChildren(el('p', { class: 'call' }, title), el('p', { class: 'sub' }, text));
  }

  function renderOdds() {
    const hand = state.hands[state.active], fromSplit = state.hands.length > 1;
    const afterHand = state.mode === 'carry'
      ? 'Enter the dealer’s other cards too, so they come out of the deck. Then press Next hand.'
      : 'Press Next hand to start again.';
    if (hand.length && total(hand).t > 21) return message('Bust', `You have ${total(hand).t}. ${afterHand}`);
    if (state.dealer.length > 1) return message('Hand over', `The dealer has ${total(state.dealer).t}. ${afterHand}`);
    if (hand.length < 2) return message(fromSplit ? 'Add the next card' : 'Enter your cards', fromSplit ? 'Tap the card dealt to this split hand.' : 'Tap your two cards, then the dealer’s face-up card.');
    if (!state.dealer.length) return message('Dealer’s card?', 'Tap the dealer’s face-up card to see your odds.');

    const left = unseen(), counts = new Array(11).fill(0);
    for (const r of RANKS) counts[value(r)] += left[r];
    const same = rules.splitOn === 'rank' ? left[hand[0]] : counts[value(hand[0])];
    const r = B.evaluate({
      counts, hand: hand.map(value), up: value(state.dealer[0]), rules, fromSplit, pair: canSplit(),
      spare: rules.maxHands - state.hands.length - 1, matching: same,
    });
    if (r.error === 'too-few-cards') return message('Too few cards left', `The odds need at least ${B.MIN_CARDS} unseen cards. Press New shuffle when the game shuffles.`);
    if (r.error) return message('Check the cards', 'The cards entered cannot all be right. Use Undo, or press New shuffle.');

    const only = Object.keys(r.moves).length === 1;
    const title = r.natural ? 'Blackjack' : NAMES[r.best];
    const up = value(state.dealer[0]);
    let sub;
    if (r.natural) sub = r.stand.draw > 0 ? 'You win unless the dealer also has blackjack, which is a draw.' : 'You win: the dealer cannot have blackjack.';
    else {
      sub = `Best move with ${describe(hand)} against ${state.dealer[0]}.`;
      if (r.locked) sub = 'Split aces get one card each, so this hand is finished.';
      if (rules.dealerPeeks && (up === 1 || up === 10)) sub += ' Assumes the dealer has checked and has no blackjack.';
    }

    const reason = {
      hit: r.natural || r.locked ? 'hand finished' : 'already 21',
      double: r.natural || r.locked ? 'hand finished' : hand.length > 2 ? 'first two cards only' : 'not allowed',
      split: r.natural || r.locked ? 'hand finished' : hand.length !== 2 || value(hand[0]) !== value(hand[1]) ? 'needs a pair' : 'not allowed',
    };
    const s = r.stand;
    $('odds').dataset.move = only ? '' : r.best; // the page gives each move its own colour
    $('odds').replaceChildren(
      el('p', { class: 'call', id: 'best' }, title),
      el('p', { class: 'sub' }, sub),
      el('h2', {}, 'If you stand'),
      bar(s),
      el('dl', { class: 'chances' }, ...['win', 'draw', 'lose'].map((k) => el('div', {},
        el('dt', { class: `key ${k}` }, k[0].toUpperCase() + k.slice(1)), el('dd', { id: `p-${k}` }, pct(s[k]))))),
      el('h2', {}, 'Average result for a 1 chip bet'),
      el('table', {}, el('tbody', {}, ...['stand', 'hit', 'double', 'split'].map((m) => {
        const has = m in r.moves;
        return el('tr', { 'data-move': m, class: has ? (m === r.best && !only ? 'best' : '') : 'off', id: `m-${m}` },
          el('th', { scope: 'row' }, NAMES[m] + (m === r.best && has && !only ? ' (best)' : '')),
          el('td', {}, has ? chips(r.moves[m]) : reason[m]));
      }))),
      el('p', { class: 'note' }, 'Hit, double and split assume you play the best move afterwards. +0.100 means you gain a tenth of your bet on average.'
        + ('split' in r.moves ? ' Split is a close estimate.' : '')),
    );
  }
  function bar(s) {
    const b = el('div', { class: 'bar', 'aria-hidden': 'true' });
    for (const k of ['win', 'draw', 'lose']) {
      if (s[k] <= 0) continue;
      const i = el('i', { class: k });
      i.style.flexGrow = s[k];
      b.append(i);
    }
    return b;
  }

  function renderRules() {
    $('rules').replaceChildren(...RULES.map((r) => {
      const box = el('div', { class: 'rule' },
        el('label', { htmlFor: `r-${r.id}` }, r.label),
        el('select', {
          id: `r-${r.id}`,
          onchange: (e) => { rules[r.id] = r.options[e.target.selectedIndex][0]; confirmed[r.id] = true; save(); render(); },
        }, ...r.options.map(([v, text]) => el('option', { selected: rules[r.id] === v }, text))));
      if (r.unsure && !confirmed[r.id]) {
        box.append(el('p', { class: 'unsure' }, 'Unconfirmed: a common default, not checked in your game.',
          el('button', { type: 'button', onclick: () => { confirmed[r.id] = true; save(); render(); } }, 'It’s right')));
      }
      return box;
    }));
  }

  // Redrawing replaces the buttons, so keyboard users get their place back.
  function render() {
    const at = document.activeElement;
    const box = at && at.matches(':focus-visible') && at.closest('#zones, #keys, #rules');
    const spot = box ? [...box.querySelectorAll('button, select')].indexOf(at) : -1;
    renderTable(); renderOdds(); renderRules();
    const again = box && box.querySelectorAll('button, select')[spot];
    if (again) again.focus();
  }

  $('undo').addEventListener('click', undo);
  $('next').addEventListener('click', nextHand);
  $('shuffle').addEventListener('click', shuffle);
  $('splitBtn').addEventListener('click', split);
  for (const i of document.querySelectorAll('input[name=mode]')) i.addEventListener('change', () => setMode(i.value));
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'SELECT') return;
    const k = e.key.toUpperCase();
    const r = k === '0' || k === 'T' ? '10' : RANKS.includes(k) ? k : null;
    if (r) addCard(r);
    else if (e.key === 'Backspace') undo();
    else if (e.key === 'Enter' && !/^(BUTTON|A)$/.test(e.target.tagName)) nextHand();
    else return;
    e.preventDefault();
  });
  $('pages').hidden = !location.protocol.startsWith('http'); // opened from disk there are no other pages
  render();
})();
