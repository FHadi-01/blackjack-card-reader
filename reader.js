/*
 * Reads a Blackjackist table from one picture. No dependencies; used by live.html and the tests.
 *
 * The table art never moves, so the reader finds the blue felt, then looks at fixed places
 * on it. Positions are in "table units": the felt is 1000 units wide and its bottom edge is
 * at y = 620. Pictures are { width, height, data } with RGBA bytes, like ImageData.
 */
(function (root) {
  'use strict';

  // rise: how much higher each card sits than the one before it.
  const DEALER = { top: 320.5, height: 55.5, width: 57.5, pitch: 23.6, scale: 0.9, rise: 0.5, left: 438 };
  const PLAYER = { top: 438, height: 62.5, width: 63, pitch: 23.4, scale: 1, rise: 1.25, starts: [383, 450.5, 526.5] };
  const PER_ROW = 4;          // your fifth card starts a second row, on top of the first. The dealer's cards all stay in one row.
  const SECOND = { x: -3, y: 18.5 }; // where that row starts, compared with the first
  // The game's buttons and the player's betting circle.
  const BUTTONS = { stand: [934, 959], hit: [1134, 959], split: [934, 1028], double: [1134, 1028] };
  // Chip buttons on the rail and the center of the betting circle, in the same table units.
  // The game offers 1K, 1.5K, 2K, 3K and 5K chips; the autopilot combines them.
  const BETTING = { spot: [499, 527], chips: { 1000: [373, 584], 1500: [437, 592], 2000: [504, 596], 3000: [571, 592], 5000: [638, 584] } };
  // The window "Take into game" that opens when the chips are gone: where to tap, and the words that prove it is that window.
  const BUYIN = {
    rebuy: [269, 671.5], play: [500, 838], wide: 351, // how wide the green button is
    words: { 'TAKE INTO GAME': { x: 500, y: 192.5, w: 80, h: 12, unit: 3 }, 'Auto-rebuy at table': { x: 500, y: 673, w: 88, h: 10, unit: 3 }, PLAY: { x: 500, y: 838, w: 40, h: 16, unit: 2 } },
  };
  const BUTTON_SIZE = [188, 60];
  const MAY_SAY = { stand: ['STAND', 'CLEAR', 'NO'], hit: ['HIT', 'REPEAT'], split: ['DOUBLE', 'UNDO'], double: ['DOUBLE', 'DEAL'] };
  const SPOT = { x: 499, y: 527, r: 52 };
  // Patches inside a card, measured on a player card from its top-left corner.
  const RANK = { x: 1, y: 2, w: 22, h: 19 };
  const SUIT = { x: 1, y: 20, w: 19, h: 15 };
  const DIGIT = { w: 10, h: 14 };
  const WORD = { w: 48, h: 12, unit: 1.5 }; // the words on the buttons
  const SEATS = [[-15, 655], [1015, 655]];
  const SLACK = 3;            // how far a symbol may sit from its expected place
  const PRINT = 60;           // least contrast between a card's print and its paper
  const GOOD = 0.88, GAP = 0.06; // match needed to trust a card, and its lead over the next best
  const MIN_TABLE = 420;      // felt width in pixels below which too many cards stay unsure

  // ---------- finding the table ----------

  function isFelt(r, g, b) { return b > 120 && r < b * 0.5 && g > b * 0.5 && g < b * 1.02 && b - r > 80; }

  function locate(img) {
    const { width: W, height: H, data } = img;
    const step = Math.max(1, Math.floor(W / 400));
    const w = Math.floor(W / step), h = Math.floor(H / step);
    const felt = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * step * W + x * step) * 4;
      if (isFelt(data[i], data[i + 1], data[i + 2])) felt[y * w + x] = 1;
    }
    // Largest connected patch of felt colour.
    const stack = new Int32Array(w * h);
    let best = null;
    for (let s = 0; s < felt.length; s++) {
      if (felt[s] !== 1) continue;
      let n = 0, top = 1, x0 = w, x1 = 0, y0 = h, y1 = 0;
      stack[0] = s; felt[s] = 2;
      while (top) {
        const p = stack[--top], x = p % w, y = (p - x) / w;
        n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && felt[p - 1] === 1) { felt[p - 1] = 2; stack[top++] = p - 1; }
        if (x < w - 1 && felt[p + 1] === 1) { felt[p + 1] = 2; stack[top++] = p + 1; }
        if (y > 0 && felt[p - w] === 1) { felt[p - w] = 2; stack[top++] = p - w; }
        if (y < h - 1 && felt[p + w] === 1) { felt[p + w] = 2; stack[top++] = p + w; }
      }
      if (!best || n > best.n) best = { n, x0, x1, y0, y1 };
    }
    if (!best) return null;
    // Sharpen the edges to a pixel.
    const pad = 2 * step;
    const bx0 = Math.max(0, best.x0 * step - pad), bx1 = Math.min(W, (best.x1 + 1) * step + pad);
    const by0 = best.y0 * step, by1 = Math.min(H, (best.y1 + 1) * step + pad);
    const cols = new Int32Array(W), rows = new Int32Array(H);
    for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) {
      const i = (y * W + x) * 4;
      if (isFelt(data[i], data[i + 1], data[i + 2])) { cols[x]++; rows[y]++; }
    }
    let x0 = bx0, x1 = bx1 - 1, y1 = by1 - 1;
    const need = Math.max(3, (bx1 - bx0) * 0.008);
    while (x0 < x1 && cols[x0] < need) x0++;
    while (x1 > x0 && cols[x1] < need) x1--;
    while (y1 > by0 && rows[y1] < (x1 - x0) * 0.03) y1--;
    const width = x1 - x0 + 1, shape = (y1 + 1 - by0) / width;
    // The felt is always about 0.44 as tall as it is wide.
    if (width < W * 0.2 || width < 120 || shape < 0.36 || shape > 0.52) return null;
    const k = width / 1000, at = { x: x0, y: hang(img, x0, y1 + 1 - 620 * k, k), k, width, small: width < MIN_TABLE };
    return zoomed(img, at) ? { ...at, zoom: true } : at;
  }

  // Where the felt ends at 50, 70, ... 290 and 710, 730, ... 950 units from its left side.
  const EDGE = [438, 462, 482.5, 499, 513.5, 526.5, 538.5, 549.5, 559, 568, 576.5, 582.5, 588, 588.5, 582, 575, 567.5, 558.5, 548.5, 537.5, 525.5, 512, 497, 480.5, 460, 435.5];
  /*
   * The height of the table from its curved lower edge, left and right. Its lowest point alone will not do:
   * blue chips in your tray touch the felt there, and once pushed the whole table 9 units down.
   */
  function hang({ width: W, height: H, data }, x0, rough, k) {
    const tops = [], blue = (x, y) => { const i = (y * W + x) * 4; return y >= 0 && y < H && isFelt(data[i], data[i + 1], data[i + 2]); };
    EDGE.forEach((edge, n) => {
      const x = Math.min(W - 1, Math.round(x0 + (n < 13 ? 50 + 20 * n : 710 + 20 * (n - 13)) * k)), from = Math.round(rough + (edge + 25) * k), to = rough + (edge - 60) * k;
      for (let y = from; y > to; y--) if (blue(x, y) && blue(x, y - 1) && blue(x, y - 2) && blue(x, y - 3)) { tops.push(y + 0.5 - (edge + 1) * k); break; }
    });
    tops.sort((a, b) => a - b);
    const half = tops.slice(Math.floor(tops.length / 4), Math.ceil(tops.length * 3 / 4));
    // Too few places, or no agreement: zoomed in, or something lies over the edge.
    if (tops.length < 16 || half[half.length - 1] - half[0] > Math.max(2, 5 * k)) return rough;
    return half.reduce((a, b) => a + b, 0) / half.length;
  }

  // With the game's ZOOM on, the table is wider than the screen: no wooden rail beside the felt.
  function zoomed(img, at) {
    let wood = 0, n = 0;
    for (let y = 240; y <= 340; y += 5) for (let x = -8; x <= -3; x++) {
      const i = (Math.round(at.y + y * at.k) * img.width + Math.max(0, Math.round(at.x + x * at.k))) * 4;
      n++; if (img.data[i] > img.data[i + 2] + 12 && img.data[i] > 45) wood++;
    }
    return wood / n < 0.4;
  }

  // ---------- looking at places on the table ----------

  function view(img, at) {
    const { width: W, height: H, data } = img;
    const out = [0, 0, 0];
    function pixel(tx, ty) { // colour at a place in table units
      let x = at.x + tx * at.k - 0.5, y = at.y + ty * at.k - 0.5;
      x = Math.min(W - 1.001, Math.max(0, x)); y = Math.min(H - 1.001, Math.max(0, y));
      const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = (yi * W + xi) * 4, j = i + W * 4;
      const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
      for (let n = 0; n < 3; n++) out[n] = data[i + n] * a + data[i + 4 + n] * b + data[j + n] * c + data[j + 4 + n] * d;
      return out;
    }
    // Grid of colours, one cell per unit*scale, averaged so large pictures do not alias.
    function grid(tx, ty, w, h, unit) {
      const g = new Float32Array(w * h * 3), n = at.k * unit > 1.3 ? 3 : 2;
      for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 3) {
        for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) {
          const p = pixel(tx + (x + (u + 0.5) / n) * unit, ty + (y + (v + 0.5) / n) * unit);
          g[o] += p[0]; g[o + 1] += p[1]; g[o + 2] += p[2];
        }
        g[o] /= n * n; g[o + 1] /= n * n; g[o + 2] /= n * n;
      }
      return g;
    }
    return { pixel, grid, sharp: at.k > 0.7 };
  }

  const isPaper = (p) => { const lo = Math.min(p[0], p[1], p[2]); return lo > 120 && Math.max(p[0], p[1], p[2]) - lo < 55; };
  const isSkin = (r, g, b) => r > 120 && r - g > 22 && g - b > 8 && r - b < 130 && b > 60;
  const isBack = (r, g, b) => r > 65 && r - g > 48 && r > g * 2 && Math.abs(g - b) < 45 && g < 110;

  // ---------- matching symbols ----------

  // Similarity of two pictures from -1 to 1, whatever their brightness.
  function flatten(ink) {
    let m = 0, s = 0;
    for (const v of ink) m += v;
    m /= ink.length;
    const o = new Float32Array(ink.length);
    for (let i = 0; i < ink.length; i++) { o[i] = ink[i] - m; s += o[i] * o[i]; }
    s = Math.sqrt(s) || 1;
    for (let i = 0; i < o.length; i++) o[i] /= s;
    return o;
  }
  function like(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

  // Best label for a patch that may be off by up to SLACK units each way.
  function match(ink, W, spec, samples) {
    const { w, h } = spec, tries = [], cut = new Float32Array(w * h);
    for (let dy = 0; dy <= ink.length / W - h; dy++) for (let dx = 0; dx <= W - w; dx++) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cut[y * w + x] = ink[(y + dy) * W + x + dx];
      tries.push(flatten(cut));
    }
    const top = {};
    for (const s of samples) {
      let m = top[s.label] === undefined ? -1 : top[s.label];
      for (const t of tries) { const v = like(t, s.flat); if (v > m) m = v; }
      top[s.label] = m;
    }
    const order = Object.entries(top).sort((a, b) => b[1] - a[1]);
    if (!order.length) return { label: null, score: 0, lead: 0 };
    return { label: order[0][0], score: order[0][1], lead: order[0][1] - (order[1] ? order[1][1] : 0), all: top };
  }

  // Sample pictures are stored as base64 bytes. prepare() makes them ready to compare.
  function decode(text) {
    if (typeof Buffer !== 'undefined') return Uint8Array.from(Buffer.from(text, 'base64'));
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  }
  function encode(bytes) {
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    return btoa(String.fromCharCode(...bytes));
  }
  function prepare(model) {
    const ready = (list) => (list || []).map((s) => ({ label: s.label, flat: flatten(decode(s.px)) }));
    return { ranks: ready(model.ranks), suits: ready(model.suits), digits: ready(model.digits), chips: ready(model.chips), words: ready(model.words), buyIn: ready(model.buyIn) };
  }

  // ---------- cards ----------

  function cardPatch(v, row, x, spec) {
    const s = row.scale, w = spec.w + 2 * SLACK, h = spec.h + 2 * SLACK;
    const g = v.grid(x + (spec.x - SLACK) * s, row.top + (spec.y - SLACK) * s, w, h, s);
    const ink = new Float32Array(w * h);
    const print = [];
    let skin = 0, back = 0, paper = 0;
    for (let y = 0, i = 0; y < h; y++) for (let c = 0; c < w; c++, i++) {
      const r = g[i * 3], gr = g[i * 3 + 1], b = g[i * 3 + 2];
      ink[i] = b - r > 40 ? 0 : 255 - Math.min(r, gr, b); // blue is felt beside the card, not print
      if (y < SLACK || y >= h - SLACK || c < SLACK || c >= w - SLACK) continue;
      if (isSkin(r, gr, b)) skin++;
      if (isBack(r, gr, b)) back++;
      if (ink[i]) print.push([ink[i], r - gr]);
      if (isPaper([r, gr, b])) paper++;
    }
    const n = spec.w * spec.h;
    // Red or black: how warm the darkest part of the print is.
    print.sort((a, b) => b[0] - a[0]);
    const core = print.slice(0, Math.ceil(n * 0.12));
    const warm = core.reduce((a, c) => a + c[1], 0) / (core.length || 1);
    // How much darker the print is than the paper around it.
    const depth = core.length ? core[core.length >> 1][0] - print[Math.floor(print.length * 0.85)][0] : 0;
    return { ink: v.sharp ? soften(ink, w, h) : ink, w, depth, skin: skin / n, back: back / n, paper: paper / n, red: warm > 45 };
  }
  // Most samples come from small pictures. Softening a sharp one makes the two comparable.
  function soften(ink, w, h) {
    const o = new Float32Array(ink.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
        const X = x + u, Y = y + v, k = (2 - Math.abs(u)) * (2 - Math.abs(v));
        if (X >= 0 && X < w && Y >= 0 && Y < h) { s += ink[Y * w + X] * k; n += k; }
      }
      o[y * w + x] = s / n;
    }
    return o;
  }
  // The middle of the patch as bytes, for saving as a sample.
  function sampleOf(patch, spec) {
    const o = new Uint8Array(spec.w * spec.h);
    for (let y = 0; y < spec.h; y++) for (let x = 0; x < spec.w; x++) o[y * spec.w + x] = patch.ink[(y + SLACK) * patch.w + x + SLACK];
    return encode(o);
  }

  function readCard(v, row, x, model, last) {
    const p = cardPatch(v, row, x, RANK);
    const box = { x, y: row.top, w: last ? row.width : row.pitch, h: row.height };
    if (p.paper < 0.2) return { state: 'covered', box };
    if (p.depth < PRINT) return { state: 'covered', box }; // pale but blank: a sleeve, not a card
    const m = match(p.ink, p.w, RANK, model.ranks);
    if (p.skin > 0.12 && m.score < GOOD && model.ranks.length) return { state: 'covered', box }; // without samples, as when they are being made, nothing can match
    const s = cardPatch(v, row, x, SUIT);
    const allowed = s.red ? 'hd' : 'cs';
    const su = match(s.ink, s.w, SUIT, model.suits.filter((t) => allowed.includes(t.label)));
    const sure = m.score >= GOOD && m.lead >= GAP;
    return {
      state: sure ? 'read' : 'unsure', rank: m.label, suit: su.score > 0.7 ? su.label : null,
      score: m.score, lead: m.lead, suitScore: su.score, red: s.red, box, px: sampleOf(p, RANK), suitPx: sampleOf(s, SUIT),
    };
  }

  // Is the dealer's second card face down? Looks where most face-up cards are blank. The black jacks have so
  // much red there that they look like a back, but only a face-up card has a corner that can be read.
  function faceDown(v, model) {
    const x = DEALER.left + DEALER.pitch, w = DEALER.width, h = DEALER.height;
    let back = 0, n = 0;
    for (let y = 0.1; y < 0.27; y += 0.04) for (let u = 0.36; u < 0.94; u += 0.03) {
      const p = v.pixel(x + u * w, DEALER.top + y * h);
      n++; if (isBack(p[0], p[1], p[2])) back++;
    }
    return back / n > 0.25 && readCard(v, DEALER, x, model, true).state !== 'read';
  }

  // Which columns hold card paper, judged on the thin blank borders above and below the print.
  function paperColumns(v, row, from, to, rows = [2.5, 3.5, row.height - 3, row.height - 2]) {
    const n = Math.round(to - from), on = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      for (const y of rows) if (isPaper(v.pixel(from + i + 0.5, row.top + y))) { on[i] = 1; break; }
    }
    return on;
  }
  function runs(on, from, gap, least) {
    const out = [];
    let start = -1, end = -1;
    for (let i = 0; i <= on.length; i++) {
      if (i < on.length && on[i]) { if (start < 0) start = i; end = i; }
      else if (start >= 0 && (i === on.length || i - end > gap)) {
        if (end - start + 1 >= least) out.push({ l: from + start, r: from + end + 1 });
        start = -1;
      }
    }
    return out;
  }

  // Rounds up a little: blur can hide a card's edge but not add one.
  const cardsIn = (row, l, r) => Math.max(1, Math.floor((r - l - row.width) / row.pitch + 0.65) + 1);
  function readRow(v, row, l, count, model) {
    const cards = [];
    for (let i = 0; i < count; i++) cards.push(readCard(v, { ...row, top: row.top - i * row.rise }, l + i * row.pitch, model, i === count - 1));
    return cards;
  }
  function readHand(v, row, l, r, model, covered) {
    // The dealer's pale sleeve can look like more cards, but it has nothing printed on it.
    const printed = (c) => c.state === 'read' || (c.state === 'unsure' && (c.score > 0.7 || !model.ranks.length));
    if (row === DEALER) {
      let n = cardsIn(row, l, r), cards = readRow(v, row, l, n, model);
      while (n > PER_ROW && !printed(cards[n - 1])) cards = readRow(v, row, l, --n, model);
      return { l, r: l + (n - 1) * row.pitch + row.width, cards };
    }
    const count = Math.min(PER_ROW, cardsIn(row, l, r)), cards = readRow(v, row, l, count, model);
    const hand = { l, r: l + (count - 1) * row.pitch + row.width, cards };
    if (count < PER_ROW || covered) return hand;
    // A second row would cover these suits, so if they show there is none.
    if (Math.min(cards[0].suitScore || 0, cards[1].suitScore || 0) > 0.8) return hand;
    // A second row can only be told from the first by its lower part, which sticks out below.
    const s = row.scale, low = { ...row, top: row.top + SECOND.y * s }, l2 = l + SECOND.x * s, from = l2 - 6;
    const run = runs(paperColumns(v, low, from, from + 6 * row.pitch + row.width, [12, 8, 4, 2, 0.5, -0.5, -1.5].map((d) => row.height - d * s)), from, 6, row.width - 14)[0];
    if (!run || run.l > l2 + 12) return hand;
    const more = readRow(v, low, l2, cardsIn(row, l2, run.r), model);
    while (more.length && !printed(more[more.length - 1])) more.pop();
    if (!more.length || !printed(more[0])) return hand;
    // It hides the suits of the cards behind it.
    const end = l2 + (more.length - 1) * row.pitch + row.width;
    for (const c of cards) if (c.suit && c.box.x < end) c.suit = null;
    return { ...hand, cards: [...cards, ...more] };
  }

  // The purple "INSURE BET?" sign hangs over the lower half of the cards and the total.
  function signUp(v) {
    let n = 0, seen = 0;
    for (const x of [417, 421, 425, 574, 578, 581]) for (let y = 488; y <= 520; y += 4) { const p = v.pixel(x, y); seen++; if (p[0] > 80 && p[2] > 90 && p[1] < p[0] * 0.6 && p[1] < p[2] * 0.6) n++; }
    return n / seen > 0.7;
  }

  // ---------- total badges ----------

  const BADGE_COLOURS = { // what each badge colour means
    waiting: [120, 190, 230], won: [5, 185, 10], lost: [5, 90, 170], bust: [235, 5, 5], blackjack: [255, 190, 5],
  };
  // Your 10/20 is the widest total and starts closer to the cards. The dealer never shows it, and
  // looking that far there picks up marks beside the total.
  const WIDEST = 30;
  function readBadge(v, cx, cy, side, model, room = 22) {
    // Soft totals such as 8/18 make a wider badge, growing away from the cards.
    // `room` is how far to look on the side of the cards.
    const W = 62 + room, H = 34, x0 = side < 0 ? cx + room - W : cx - room;
    const g = v.grid(x0, cy - H / 2, W, H, 1);
    const white = new Uint8Array(W * H);
    // Fill colour of the middle of the badge, leaving the white digits out.
    const mid = side < 0 ? W - room : room;
    const fills = [];
    for (let y = 0; y < H; y++) for (let x = mid - 14; x < mid + 14; x++) {
      const i = (y * W + x) * 3, lo = Math.min(g[i], g[i + 1], g[i + 2]), hi = Math.max(g[i], g[i + 1], g[i + 2]);
      if (hi - lo > 60) fills.push([g[i], g[i + 1], g[i + 2]]);
    }
    if (fills.length < 120) return null;
    const med = [0, 1, 2].map((c) => fills.map((f) => f[c]).sort((a, b) => a - b)[fills.length >> 1]);
    let kind = null, near = 75;
    for (const name in BADGE_COLOURS) {
      const d = Math.hypot(...BADGE_COLOURS[name].map((c, i) => c - med[i]));
      if (d < near) { near = d; kind = name; }
    }
    if (!kind) return null;
    if (kind === 'blackjack') return { kind, text: '21', score: 1, cells: [] };
    const lows = [];
    for (let i = 0; i < g.length; i += 3) lows.push(Math.min(g[i], g[i + 1], g[i + 2]));
    const floor = Math.min(...med), peak = lows.slice().sort((a, b) => b - a)[Math.floor(lows.length * 0.02)];
    if (peak - floor < 50) return null;
    const cut = floor + (peak - floor) * 0.5;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (lows[y * W + x] > cut) white[y * W + x] = 1;
    }
    // Groups of touching white pixels are digits.
    const parts = [], stack = [];
    for (let s = 0; s < white.length; s++) {
      if (white[s] !== 1) continue;
      let xa = W, xb = 0, ya = H, yb = 0, n = 0;
      stack.push(s); white[s] = 2;
      while (stack.length) {
        const p = stack.pop(), x = p % W, y = (p - x) / W;
        n++; xa = Math.min(xa, x); xb = Math.max(xb, x); ya = Math.min(ya, y); yb = Math.max(yb, y);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const X = x + dx, Y = y + dy, q = Y * W + X;
          if (X >= 0 && X < W && Y >= 0 && Y < H && white[q] === 1) { white[q] = 2; stack.push(q); }
        }
      }
      if (n >= 18 && yb - ya >= 9 && yb - ya < 22 && ya > 0 && yb < H - 1 && xa > 0 && xb < W - 1) parts.push({ xa, xb, ya, yb });
    }
    // Plain felt has nearly the same colour as a "lost" badge, so no digits means no badge.
    if (!parts.length) return null;
    parts.sort((a, b) => a.xa - b.xa);
    let text = '', score = 1;
    const cells = [];
    for (const p of parts) {
      const wide = p.xb - p.xa + 1;
      const pieces = wide > 15 ? 2 : 1; // two digits that touch
      for (let k = 0; k < pieces; k++) {
        const a = p.xa + (wide * k) / pieces, b = p.xa + (wide * (k + 1)) / pieces;
        const px = digitCell(v, x0 + a, cy - H / 2 + p.ya, b - a, p.yb - p.ya + 1, floor, peak);
        const m = bestDigit(px, (b - a) / (p.yb - p.ya + 1), parts.length > 2 ? model.digits : model.digits.filter((s) => s.label !== '/'));
        cells.push({ px: encode(px), wide: b - a, tall: p.yb - p.ya + 1 });
        text += m.label === null ? '?' : m.label; score = Math.min(score, m.score);
      }
    }
    return { kind, text, score, cells };
  }
  // A digit stretched to a fixed size.
  function digitCell(v, x, y, w, h, floor, peak) {
    const o = new Uint8Array(DIGIT.w * DIGIT.h);
    for (let j = 0; j < DIGIT.h; j++) for (let i = 0; i < DIGIT.w; i++) {
      const p = v.pixel(x + ((i + 0.5) / DIGIT.w) * w, y + ((j + 0.5) / DIGIT.h) * h);
      o[j * DIGIT.w + i] = Math.max(0, Math.min(255, ((Math.min(p[0], p[1], p[2]) - floor) / (peak - floor)) * 255));
    }
    return o;
  }
  function bestDigit(px, ratio, samples) {
    const f = flatten(px);
    let label = null, score = -1;
    for (const s of samples) {
      if (s.label === '1' ? ratio > 0.72 : s.label === '/' ? ratio > 0.6 : ratio < 0.36) continue;
      const m = like(f, s.flat);
      if (m > score) { score = m; label = s.label; }
    }
    return { label, score };
  }
  // The chips as a number, or null when any digit is unclear.
  const balanceValue = (b) => (b && b.score >= 0.55 && /^[1-9]\d{0,11}$|^0$/.test(b.text) ? Number(b.text) : null);
  // '8/18' -> 18, '20' -> 20, anything unclear -> null
  function badgeTotal(b) {
    if (!b || b.score < 0.75) return null;
    const m = /^(?:(\d{1,2})\/)?(\d{1,2})$/.exec(b.text);
    if (!m || (m[1] && Number(m[1]) + 10 !== Number(m[2]))) return null;
    const t = Number(m[2]);
    return t >= 1 && t <= 31 ? t : null;
  }

  // ---------- the player's chips ----------

  // The number under the player's picture. It is centred, with a chip sign in front that is not part of it.
  const PURSE = { x: 390, y: 880, w: 220, h: 27, middle: 1000, sign: 18, digit: 11.5, least: 0.52 }; // least: below this size digits look alike
  // The number can lie a little higher or lower than expected, depending on the size of the window.
  function readBalance(v, model) {
    let best = null;
    for (const dy of [0, -3, 3, -6]) {
      const b = balanceAt(v, model, PURSE.y + dy);
      if (b && (!best || b.text.length > best.text.length || (b.text.length === best.text.length && b.score > best.score))) best = b;
      if (best && best.score > 0.85) break;
    }
    return best;
  }
  function balanceAt(v, model, Y) {
    const { x: X, w: W, h: H } = PURSE, g = v.grid(X, Y, W, H, 1), lows = new Float32Array(W * H);
    for (let i = 0; i < lows.length; i++) lows[i] = Math.min(g[i * 3], g[i * 3 + 1], g[i * 3 + 2]);
    const order = Float32Array.from(lows).sort(), floor = order[order.length >> 1], peak = order[Math.floor(order.length * 0.985)];
    if (peak < 150 || peak - floor < 70) return null;
    const white = new Uint8Array(W * H), stack = [];
    let parts = [];
    const cut = []; // cut off by the top or bottom of the area
    for (let i = 0; i < lows.length; i++) white[i] = lows[i] > floor + (peak - floor) * 0.56 ? 1 : 0;
    for (let s = 0; s < white.length; s++) {
      if (white[s] !== 1) continue;
      let xa = W, xb = 0, ya = H, yb = 0;
      stack.push(s); white[s] = 2;
      while (stack.length) {
        const p = stack.pop(), x = p % W, y = (p - x) / W;
        xa = Math.min(xa, x); xb = Math.max(xb, x); ya = Math.min(ya, y); yb = Math.max(yb, y);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const c = x + dx, q = y + dy, i = q * W + c;
          if (c >= 0 && c < W && q >= 0 && q < H && white[i] === 1) { white[i] = 2; stack.push(i); }
        }
      }
      if (yb - ya >= 11 && yb - ya <= 18 && ya > 0 && yb < H - 1 && xa > 0 && xb < W - 1) parts.push({ xa, xb, ya, yb });
      else if ((ya === 0) !== (yb === H - 1) && xb - xa >= 4) cut.push({ ya, yb });
    }
    if (!parts.length) return null;
    // A digit that is cut off would be left out: 30 000 was once read as 0.
    if (cut.some((c) => Math.min(c.yb, parts[0].yb) - Math.max(c.ya, parts[0].ya) > 6)) return null;
    const right = Math.max(...parts.map((p) => p.xb)), first = PURSE.middle - 2 * X - right + PURSE.sign;
    parts = parts.filter((p) => (p.xa + p.xb) / 2 > first).sort((a, b) => a.xa - b.xa);
    if (!parts.length || parts[0].xa - first > 13) return null; // the first digit is missing
    let text = '', score = 1, end = null;
    const cells = [];
    for (const p of parts) {
      // Digits that touch, or that a bright seam in the chair joins, are cut apart.
      const tall = p.yb - p.ya + 1, all = p.xb - p.xa + 1, n = Math.max(1, Math.round(all / (PURSE.digit + 1))), wide = Math.min(all / n, n > 1 ? PURSE.digit : all);
      if (end !== null && p.xa - end > 12) return null; // a digit is missing in between
      end = p.xb;
      for (let k = 0; k < n; k++) {
        const px = digitCell(v, X + p.xa + (n > 1 ? (k * (all - wide)) / (n - 1) : 0), Y + p.ya, wide, tall, floor, peak), m = bestDigit(px, wide / tall, model.chips);
        text += m.label === null ? '?' : m.label; score = Math.min(score, m.score); cells.push({ px: encode(px), wide, tall });
      }
    }
    return { text, score, cells };
  }

  // ---------- whose turn it is ----------

  // The four buttons: which of them can be pressed, and what the screen is asking. The same places
  // say Stand and Hit during a hand, and Clear and Repeat before one.
  const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1];
  function readButtons(img, at, v, words) {
    const out = {}, said = {};
    for (const name in BUTTONS) {
      const [x, y] = BUTTONS[name];
      if (at.x + (x + 81) * at.k > img.width || at.y + (y + 25) * at.k > img.height) return { lit: null, stage: null };
      const r = [], g = [], b = [];
      for (let i = -80; i <= 80; i += 5) for (const j of [-20, 20]) { const p = v.pixel(x + i, y + j); r.push(p[0]); g.push(p[1]); b.push(p[2]); }
      const c = [middle(r), middle(g), middle(b)];
      if (c[2] < 40 || c[2] < c[1] * 1.2 || c[1] < c[0] * 2) return { lit: null, stage: null }; // not a blue button
      // White letters mean it can be pressed. Compared with the button itself, so a brighter picture changes nothing.
      const text = wordAt(v, x, y);
      out[name] = text.white / c[2] > 1.13;
      if (words && words.length) said[name] = nameOfWord(v, text, words, MAY_SAY[name]);
    }
    const stage = said.stand === 'STAND' && said.hit === 'HIT' ? 'play' : said.stand === 'CLEAR' && said.hit === 'REPEAT' && said.double === 'DEAL' ? 'bet' : said.stand === 'NO' && said.split === 'UNDO' ? 'insure' : null;
    return { lit: out, stage };
  }
  // Where the letters on a button are, and how white the whitest of them get.
  function wordAt(v, x, y) {
    const w = 104, h = 18, unit = 1.5, x0 = x - (w * unit) / 2, y0 = y - (h * unit) / 2, g = v.grid(x0, y0, w, h, unit), ink = new Float32Array(w * h);
    for (let i = 0; i < ink.length; i++) ink[i] = Math.min(g[i * 3], g[i * 3 + 1], g[i * 3 + 2]);
    const order = Float32Array.from(ink).sort(), base = order[ink.length >> 1], white = order[ink.length - 12];
    let l = w, r = -1, t = h, b = -1;
    for (let i = 0; i < ink.length; i++) if (ink[i] > base + (white - base) * 0.5) { const c = i % w, q = (i / w) | 0; l = Math.min(l, c); r = Math.max(r, c); t = Math.min(t, q); b = Math.max(b, q); }
    return { white, x: x0 + ((l + r + 1) / 2) * unit, y: y0 + ((t + b + 1) / 2) * unit };
  }
  function wordPatch(v, text, spare = 0, aside = spare) { // aside: the spare room left and right
    const w = WORD.w + 2 * aside, h = WORD.h + 2 * spare, g = v.grid(text.x - (w * WORD.unit) / 2, text.y - (h * WORD.unit) / 2, w, h, WORD.unit), ink = new Float32Array(w * h);
    for (let i = 0; i < ink.length; i++) ink[i] = Math.min(g[i * 3], g[i * 3 + 1], g[i * 3 + 2]);
    return ink;
  }
  // The best match of all words counts, but it only has to beat the others that this button can show.
  function nameOfWord(v, text, words, may) {
    // Betting buttons append a chip icon and amount (for example "REPEAT [chip] 4K"), which pushes the word
    // aside. Only then look further left and right: that takes six times as long, and this runs on every picture.
    for (const aside of [SLACK, SLACK + 18]) {
      const m = match(wordPatch(v, text, SLACK, aside), WORD.w + 2 * aside, WORD, words);
      const next = Math.max(...may.filter((l) => l !== m.label).map((l) => m.all[l] || 0));
      if (may.includes(m.label) && m.score > 0.8 && m.score - next > 0.12) return m.label;
    }
    return null;
  }

  function buyInPatch(v, name, spare = 0, dx = 0, dy = 0) {
    const s = BUYIN.words[name], w = s.w + 2 * spare, h = s.h + 2 * spare, g = v.grid(s.x + dx - (w * s.unit) / 2, s.y + dy - (h * s.unit) / 2, w, h, s.unit), ink = new Float32Array(w * h);
    for (let i = 0; i < ink.length; i++) ink[i] = Math.min(g[i * 3], g[i * 3 + 1], g[i * 3 + 2]);
    return ink;
  }
  // The wide green button: its middle and width in pixels, or null.
  function greenButton({ width: W, height: H, data }) {
    const step = Math.max(1, Math.round(W / 700)), rows = [];
    for (let y = 0; y < H; y += step) {
      let l = -1, r = -1, best = null; // the longest green stretch; the word in the middle is only a gap
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, g = data[i + 1];
        if (!(g > 55 && g > data[i] * 1.35 && g > data[i + 2] * 1.5)) continue;
        if (l < 0 || x - r > W * 0.06) l = x;
        r = x;
        if (!best || r - l > best.r - best.l) best = { l, r };
      }
      if (best && best.r - best.l > W * 0.12) rows.push({ y, ...best });
    }
    if (rows.length < 4) return null;
    const l = median(rows.map((q) => q.l)), r = median(rows.map((q) => q.r)), mine = rows.filter((q) => Math.abs(q.l - l) < W * 0.01 && Math.abs(q.r - r) < W * 0.01);
    if (mine.length < 4) return null;
    const top = mine[0].y, low = mine[mine.length - 1].y, wide = r - l + 1, tall = low - top + step;
    return mine.length * step > tall * 0.8 && tall / wide > 0.17 && tall / wide < 0.31 ? { x: (l + r + 1) / 2, y: (top + low + step) / 2, wide } : null;
  }
  const median = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1];
  /*
   * Is the "Take into game" window open? It covers the table, so it is found by its green button. The game's
   * store has windows with a button too, so all three texts must be there: null when any is not.
   * ticked: whether "Auto-rebuy at table" is ticked already.
   */
  function readBuyIn(img, model) {
    const b = model.buyIn && model.buyIn.length ? greenButton(img) : null;
    if (!b) return null;
    const k = b.wide / BUYIN.wide, v = view(img, { x: b.x - BUYIN.play[0] * k, y: b.y - BUYIN.play[1] * k, k });
    for (const name in BUYIN.words) {
      const { w, h, unit } = BUYIN.words[name], samples = model.buyIn.filter((s) => s.label === name);
      // Half steps too: thin letters between two cells would look too faint.
      if (![0, 0.5].some((dx) => [0, 0.5].some((dy) => match(buyInPatch(v, name, 3, dx * unit, dy * unit), w + 6, { w, h }, samples).score > 0.8))) return null;
    }
    const [bx, by] = BUYIN.rebuy, plain = v.pixel(bx + 40, by).slice();
    let marked = 0, n = 0;
    for (let y = -8; y <= 8; y += 2) for (let x = -8; x <= 8; x += 2) { const p = v.pixel(bx + x, by + y); n++; if (Math.hypot(p[0] - plain[0], p[1] - plain[1], p[2] - plain[2]) > 60) marked++; }
    return { ticked: marked / n > 0.1 };
  }

  // Is anyone else playing? Both other seats show a plus sign when they are free.
  function seatFree(v, x, y) {
    let most = 0;
    for (let dy = -12; dy <= 12; dy += 3) for (let dx = -12; dx <= 12; dx += 3) {
      let on = 0, off = 0;
      for (const s of [-1, 1]) for (const t of [6, 12, 18]) {
        on += v.pixel(x + dx + s * t, y + dy)[2] + v.pixel(x + dx, y + dy + s * t)[2];
        off += v.pixel(x + dx + s * t * 0.8, y + dy + t * 0.8)[2] + v.pixel(x + dx + s * t * 0.8, y + dy - t * 0.8)[2];
      }
      most = Math.max(most, (on - off) / 12);
    }
    return most > 90;
  }
  // The tournament panel covers the carpet on the right. The left side shows what should be there.
  // true: something covers it. false: nothing does. null: cannot tell.
  function readContest(img, at, v) {
    if (at.x - 200 * at.k < 0 || at.x + 1200 * at.k > img.width) return null;
    const brown = [0, 0];
    let n = 0;
    for (let y = 217; y < 440; y += 5) for (let x = 0; x < 170; x += 5) {
      n++;
      [-30 - x, 1030 + x].forEach((tx, side) => { const p = v.pixel(tx, y); if (p[0] > p[2] + 15) brown[side]++; });
    }
    if (brown[0] / n < 0.1) return null;
    return brown[1] < brown[0] * 0.5 ? true : brown[1] > brown[0] * 0.7 ? false : null;
  }

  // The dealer points at the hand being played: 'L', 'M' or 'R'.
  function readPointer(v) {
    let best = null, most = 20;
    for (const [name, x] of [['L', 426], ['M', 493], ['R', 569]]) {
      let n = 0;
      for (let j = 404; j <= 428; j += 2) for (let i = -14; i <= 14; i += 2) { const p = v.pixel(x + i, j); if (p[0] > 150 && p[2] > 90 && isSkin(p[0], p[1], p[2])) n++; }
      if (n > most) { most = n; best = name; }
    }
    return best;
  }

  // ---------- the whole table ----------

  function read(img, at, model) {
    const v = view(img, at), b = readButtons(img, at, v, model.words);
    const out = { hands: [], dealer: { cards: [], badge: null }, doubled: false, tray: null, buttons: b.lit, stage: b.stage, pointer: readPointer(v) };

    // Gold there is the dealer's blackjack, or your own BLACKJACK sign, which hangs over the dealer's total. The cards tell.
    const tens = ['10', 'J', 'Q', 'K'], natural = (cards) => { const r = cards.filter((c) => c.state === 'read').map((c) => (tens.includes(c.rank) ? '10' : c.rank)); return cards.length === 2 && r.every((x) => x === 'A' || x === '10') && new Set(r).size === r.length; };
    const dealerBadge = (b, cards) => (b && b.kind === 'blackjack' && !natural(cards) ? null : b);
    // Dealer: the first card is always in the same place, even under the dealer's arm.
    const from = DEALER.left - 3, dCols = paperColumns(v, DEALER, from, 620); // the chip rack's white edge starts at 629
    let right = 0;
    for (const r of runs(dCols, from, 4, 8)) if (!right || r.l - right < 75) right = r.r;
    if (faceDown(v, model)) {
      const x = DEALER.left + DEALER.pitch, r = x + DEALER.width;
      out.dealer = {
        l: DEALER.left, r, badge: readBadge(v, r + 26.5, 391, 1, model),
        cards: [readCard(v, DEALER, DEALER.left, model, false), { state: 'back', box: { x, y: DEALER.top, w: DEALER.width, h: DEALER.height } }],
      };
    } else if (right > DEALER.left + DEALER.width - 8) {
      const h = readHand(v, DEALER, DEALER.left, right, model);
      // Require a readable card, so the dealer's hand or printed text cannot count as one.
      if (h.cards.some((c) => c.state !== 'covered')) out.dealer = { ...h, badge: dealerBadge(readBadge(v, h.r + 26.5, 391, 1, model), h.cards) };
    }
    // Player hands: one in the middle, or two after a split.
    const pFrom = 300, sign = signUp(v);
    if (sign) out.stage = 'insure'; // easier to see than the small words on the buttons
    const found = runs(paperColumns(v, PLAYER, pFrom, 760, sign ? [2.5, 3.5] : undefined), pFrom, 8, PLAYER.width - 14);
    for (const r of found) {
      // Hands start at one of three places. Use it, in case the first card's edge was blurred.
      const start = PLAYER.starts.find((s) => r.l > s - 6 && r.l < s + 30);
      if (start) r.l = start;
      const h = readHand(v, PLAYER, r.l, r.r, model, sign);
      if (h.cards.every((c) => c.state === 'covered')) continue;
      h.badge = sign ? null : readBadge(v, h.r + 28, 522, 1, model, WIDEST);
      if (!h.badge && !sign) h.badge = readBadge(v, h.l - 27, 522, -1, model, WIDEST);
      out.hands.push(h);
    }
    // A second chip stack beside the first means the bet was doubled. After a split the other hand's
    // chips lie there, and when a hand ends your own hand reaches over it to take the chips.
    if (out.hands.length === 1 && out.hands[0].l > 420 && out.hands[0].l < 490) {
      let felt = 0, skin = 0;
      for (let y = -5; y <= 5; y += 2) for (let x = -7; x <= 7; x += 2) { const p = v.pixel(539 + x, 556 + y); if (isFelt(p[0], p[1], p[2])) felt++; else if (isSkin(p[0], p[1], p[2])) skin++; }
      out.doubled = felt < 12 && skin < 12;
    }
    // Discard tray: empty (yellow) right after a shuffle, a card back on top afterwards. The top card
    // moves up as the pile grows, so look for it higher up too.
    const backs = [];
    for (let y = 152; y <= 248; y += 3) { let n = 0; for (let x = 155; x <= 192; x += 3) { const p = v.pixel(x, y); if (isBack(p[0], p[1], p[2])) n++; } backs.push(n / 13); }
    out.tray = Math.max(...backs.slice(12).map((_, i) => backs.slice(i, i + 13).reduce((m, n) => m + n, 0) / 13));
    out.alone = SEATS.every(([x, y]) => seatFree(v, x, y));
    out.contest = readContest(img, at, v);
    out.balance = at.k < PURSE.least ? null : readBalance(v, model);
    return out;
  }

  const api = { locate, read, prepare, badgeTotal, balanceValue, decode, encode, view, RANK, SUIT, DIGIT, DEALER, PLAYER, MIN_TABLE, BUTTONS, BETTING, BUTTON_SIZE, SPOT, wordAt, wordPatch, readBalance, BUYIN, buyInPatch, greenButton, readBuyIn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Reader = api;
})(typeof self !== 'undefined' ? self : this);
