'use strict';
/*
 * Rebuilds card-model.js, the symbols the reader starts out knowing, from labelled
 * screenshots in tests/screens. Run: npm run build:model
 */
const fs = require('fs');
const path = require('path');
const R = require('../reader.js');
const readPng = require('./png.js');

const DIR = path.join(__dirname, '..', 'tests', 'screens');
const BLANK = R.prepare({ ranks: [], suits: [], digits: [] });
const VALUE = (r) => (r === 'A' ? 1 : Math.min(10, Number(r) || 10));

// The words on the buttons: a bright, a dim and a large picture of each.
const WORDS = [...['14', '19', '17'].flatMap((n) => [[n, 'stand', 'STAND'], [n, 'hit', 'HIT']]), ['bet', 'stand', 'CLEAR'], ['bet', 'hit', 'REPEAT'], ['bet', 'split', 'DOUBLE'], ['bet', 'double', 'DEAL'], ...['36', '40'].flatMap((n) => [[n, 'stand', 'NO'], [n, 'split', 'UNDO']])];

// Every labelled symbol in one screenshot. "5?" is a five whose suit is hidden, "?" a hidden card.
function samples(name, label) {
  const img = readPng(path.join(DIR, `${name}.png`)), t = R.read(img, R.locate(img), BLANK);
  const out = { ranks: [], suits: [], digits: [] };
  const card = (c, text, where) => {
    if (text === '?' || text === 'back') return;
    if (!c || !c.px) throw new Error(`${name}: no card found at ${where}`);
    out.ranks.push({ label: text.slice(0, -1), px: c.px, from: name });
    if (text.slice(-1) !== '?') out.suits.push({ label: text.slice(-1), px: c.suitPx, from: name });
  };
  const digits = (b, text, where) => {
    if (b && b.kind === 'blackjack') return; // told by its gold colour, not read
    if (!b || b.cells.length !== text.length) throw new Error(`${name}: expected ${text} on the badge at ${where}`);
    b.cells.forEach((c, i) => out.digits.push({ label: text[i], px: c.px, from: name }));
  };
  label.dealer.forEach((text, i) => card(t.dealer.cards[i], text, `dealer ${i + 1}`));
  if (label.dealerBadge) digits(t.dealer.badge, String(label.dealerBadge), 'dealer');
  label.hands.forEach((hand, h) => {
    hand.forEach((text, i) => card(t.hands[h] && t.hands[h].cards[i], text, `hand ${h + 1}, card ${i + 1}`));
    if (label.badges[h] === null) return; // behind the insurance sign
    const ranks = hand.map((x) => VALUE(x.slice(0, -1))), hard = ranks.reduce((a, b) => a + b, 0);
    const waiting = label.kinds[h] === 'waiting', soft = ranks.includes(1) && hard + 10 <= 21;
    digits(t.hands[h].badge, soft && waiting ? `${hard}/${hard + 10}` : String(label.badges[h]), `hand ${h + 1}`);
  });
  return out;
}

// The digits of the player's chips. The amounts are made up from real digits, so nobody's balance is in here.
function balances(name = 'balances') {
  const about = JSON.parse(fs.readFileSync(path.join(DIR, 'balances.json'), 'utf8')), img = readPng(path.join(DIR, `${name}.png`)), part = name === 'balances' ? 1 : about.small, k = about.k * part;
  return about.rows.map((text, i) => ({ text, view: R.view(img, { x: -390 * k, y: i * about.height * part - 880 * k, k }) }));
}

// Where the table lies behind the buy-in window in buy-in.png. The amount of chips owned is painted over there.
const BUYIN_AT = { x: 222, y: 13.66, k: 0.932 };

// Cut out once per run: the test builds a model without each screenshot in turn.
const cut = {}, words = [], chips = [];
function build(skip) {
  const labels = JSON.parse(fs.readFileSync(path.join(DIR, 'labels.json'), 'utf8'));
  const extra = JSON.parse(fs.readFileSync(path.join(DIR, 'extra.json'), 'utf8'));
  const model = { ranks: [...extra.ranks], suits: [...extra.suits], digits: [] };
  for (const name in labels) {
    if (name === skip) continue;
    const s = cut[name] || (cut[name] = samples(name, labels[name]));
    for (const k in s) model[k].push(...s[k]);
  }
  if (!words.length) words.push(...WORDS.map(([name, button, label]) => {
    const img = readPng(path.join(DIR, `${name}.png`)), v = R.view(img, R.locate(img));
    return { label, px: R.encode(Uint8Array.from(R.wordPatch(v, R.wordAt(v, ...R.BUTTONS[button])))), from: name };
  }));
  if (!chips.length) chips.push(...balances().flatMap(({ text, view }) => {
    const b = R.readBalance(view, BLANK);
    if (!b || b.cells.length !== text.length) throw new Error(`balances: expected ${text}`);
    return b.cells.map((c, i) => ({ label: text[i], px: c.px, from: 'balances' }));
  }));
  model.words = words; model.chips = chips;
  const buyIn = R.view(readPng(path.join(DIR, 'buy-in.png')), BUYIN_AT);
  model.buyIn = Object.keys(R.BUYIN.words).map((label) => ({ label, px: R.encode(Uint8Array.from(R.buyInPatch(buyIn, label))), from: 'buy-in' }));
  return model;
}
module.exports = { build, balances, DIR, BUYIN_AT };

if (require.main === module) {
  const m = build();
  const text = Object.keys(m).map((k) => `  ${k}: [\n${m[k].map((s) => `    { label: '${s.label}', px: '${s.px}' },`).join('\n')}\n  ],`).join('\n');
  fs.writeFileSync(path.join(__dirname, '..', 'card-model.js'), `/* Made by tools/build-model.js. Symbols cut from real screenshots; do not edit by hand. */
(function (root) {
  'use strict';
  const model = {
${text.replace(/^/gm, '  ')}
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = model;
  else root.CardModel = model;
})(typeof self !== 'undefined' ? self : this);
`);
  const known = [...new Set(m.ranks.map((s) => s.label))];
  console.log(`${m.ranks.length} rank samples (${known.join(' ')}), ${m.suits.length} suits, ${m.digits.length} digits, ${m.chips.length} chip digits`);
}
