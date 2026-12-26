/* Live reader page: picture in, cards out, odds on screen, finished hands saved. */
(function () {
  'use strict';
  const B = window.Blackjack, R = window.Reader, T = window.Tracker, O = window.Odds, C = window.Cockpit;
  const { el, store, load, rules, api, sign, stamp, download, spreadsheet, SUITS, RESULTS, MOVES: NAMES } = window.Shared;
  const $ = (id) => document.getElementById(id);
  const MAX_WIDTH = 1600;   // larger pictures are shrunk first; the cards stay sharp enough
  const session = new Date().toISOString();

  const video = document.createElement('video');
  video.muted = true; video.playsInline = true;
  const frame = document.createElement('canvas'), fctx = frame.getContext('2d', { willReadFrequently: true });
  const view = $('view'), vctx = view.getContext('2d');

  let model = { ranks: [], suits: [], digits: [] }, taught = 0;
  let rounds = [], seen = [], mode = 'fresh';
  let stream = null, still = null, at = null, reading = null, state = null;
  let last = null;          // the finished hand still on show
  let choosing = null;      // card the player is naming
  let shown = '', trouble = '';
  let pics = {};

  mode = load('live-mode') === 'carry' ? 'carry' : 'fresh';
  for (const [k, usual] of [['pictures', true], ['point', true], ['speak', false]]) $(k).checked = load(`live-${k}`) ? load(`live-${k}`) === 'yes' : usual;

  // Saving problems must be visible, or hours of play could be lost quietly.
  const save = (path, body) => api(path, body).catch((e) => { trouble = `Not saved: ${e.message}. Is the reader window still open?`; showStatus(); });

  // ---------- reading ----------

  const without = (ranks) => { const c = O.FULL.slice(); for (const r of ranks) c[T.value(r)] = Math.max(0, c[T.value(r)] - 1); return c; };
  const tracker = T.createTracker({ badgeTotal: R.badgeTotal, finish: finished });

  // Cards out of the deck before this hand. An empty discard tray means it was just shuffled.
  const gone = (tray) => (mode === 'carry' && !(tray !== null && tray < T.EMPTY_TRAY) ? seen : []);

  function finished(s) {
    const rec = T.settle(s);
    if (rec.emptyTray) seen = [];
    const used = mode === 'carry' ? seen.slice() : [];
    const counts = without(used);
    const record = {
      id: stamp(rec.start), session, source: 'live', deck: mode, ...rec, moves: T.review(B, rules(), rec, used),
      edge: O.preDeal(B, rules(), counts), ...(mode === 'carry' ? { count: O.count(counts).real } : {}),
    };
    seen = seen.concat(T.allCards(rec));
    last = record; choosing = null; pics = {};
    if (still) return; // a single screenshot is only a try-out
    ipad.finished(record);
    rounds.push(record);
    save('/api/rounds', record);
    drawStats();
  }

  function picture(kind, s) {
    if (pics[kind] || still || !$('pictures').checked || !at) return;
    pics[kind] = true;
    // Only the table: names, balance and chat stay out of it.
    const k = at.k, x = Math.max(0, at.x - 8), y = Math.max(0, at.y + 100 * k), w = Math.min(frame.width - x, 1000 * k + 14), h = Math.min(frame.height - y, 520 * k + 7);
    const c = el('canvas', { width: Math.round(w), height: Math.round(h) });
    c.getContext('2d').drawImage(frame, x, y, w, h, 0, 0, c.width, c.height);
    const name = `${stamp(s.start)}-${kind}`;
    save('/api/picture', { name, image: c.toDataURL('image/webp', 0.9) });
  }

  function grab() {
    const src = still || video, w = still ? still.width : video.videoWidth, h = still ? still.height : video.videoHeight;
    if (!w || !h || (!still && video.readyState < 2)) return null;
    const k = Math.min(1, MAX_WIDTH / w), W = Math.round(w * k), H = Math.round(h * k);
    if (frame.width !== W || frame.height !== H) { frame.width = W; frame.height = H; at = null; }
    fctx.drawImage(src, 0, 0, W, H);
    return fctx.getImageData(0, 0, W, H);
  }

  function tick() {
    if (!stream && !still) return;
    const img = grab();
    if (!img) return;
    // Found anew in every picture: reading at an old place after the window moves invents cards.
    const now = R.locate(img);
    // Ignore one-pixel wobble so the readings stay steady.
    if (!now || !at || Math.abs(now.x - at.x) > 1 || Math.abs(now.y - at.y) > 2 || Math.abs(now.width - at.width) > 2) at = now;
    reading = at ? R.read(img, at, model) : null;
    state = tracker.push(reading, Date.now());
    if (state) {
      if (last && state.start !== last.start) last = null;
      if (state.up && state.hands.every((h) => h.known && h.cards.length > 1)) picture('play', state);
      if (state.hands.every((h) => h.kind)) picture('end', state);
    }
    drawView();
    showStatus();
    guide();
    ipad.step(Date.now());
    const facts = JSON.stringify([state && [state.split, state.doubled, state.up, state.dealerDone, state.faceDown, state.dealerTotal, state.tray < T.EMPTY_TRAY, state.legal, state.active,
      [state.dealer, ...state.hands.map((h) => h.cards)].map((c) => c.map((x) => [x.rank, x.suit, x.ask])), state.hands.map((h) => [h.check, h.kind]), state.asking, state.over], last && last.id, mode]);
    if (facts !== shown) { shown = facts; render(); }
  }

  // ---------- the autopilot, pointing instead of pressing ----------

  const asView = () => (!state ? null : {
    id: state.start, betting: false, turn: state.turn, legal: state.legal, active: state.active, up: state.up && state.up.rank, split: state.split,
    hands: state.hands.map((h) => ({ cards: h.cards.map((c) => c.rank), known: h.known, check: h.check })),
  });
  // Odds for one hand, worked out once for each situation.
  const memo = new Map();
  function odds(v, i) {
    const others = v.hands.filter((_, k) => k !== i).flatMap((h) => h.cards).filter(Boolean), out = gone(state.tray), hand = v.hands[i].cards;
    const key = JSON.stringify([hand, v.up, others, out.length, v.split, rules()]);
    if (!memo.has(key)) {
      if (memo.size > 60) memo.clear();
      const a = T.advise(B, rules(), { hand, up: v.up, others, seen: out, split: v.split });
      const d = a.error || a.bust ? null : O.details(B, rules(), { counts: without([...out, ...hand, ...others, v.up]), hand: hand.map(T.value), up: T.value(v.up), fromSplit: v.split });
      memo.set(key, { a, d });
    }
    return memo.get(key);
  }
  const pilot = window.Autopilot.createAutopilot({ advise: (v, i) => odds(v, i).a, settings: { think: 0, agree: 2, tries: 1, patience: Infinity } });
  const ipad = window.Ipad({ picture: () => ({ at, frame, live: !!stream }), look: () => ({ reading: stream ? reading : null, state, view: asView() }), advise: (v, i) => odds(v, i).a });
  let aim = '', needs = [], asked = null;

  // The mirrored picture only goes one way, so the "player" here shows you the button.
  const pointer = {
    act(a) {
      const line = NAMES[a.move];
      pointer.say(state.split ? `Hand ${a.hand + 1}: ${line}` : line);
    },
    say(line) { if ($('speak').checked && 'speechSynthesis' in window) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(line)); } },
  };
  function guide() {
    const want = $('point').checked || $('speak').checked;
    if (want && !pilot.on) pilot.start(); else if (!want && pilot.on) pilot.stop();
    const v = asView(), s = pilot.step(v, Date.now());
    needs = s.checks;
    if (s.action) pointer.act(s.action);
    // For insurance the same places say No and Yes.
    const side = want && at && state && state.asking ? insured() : null;
    if (side && asked !== state.start) { asked = state.start; pointer.say(side.take ? 'Take insurance' : 'No insurance'); }
    const show = side ? (side.take ? 'hit' : 'stand') : want && at && s.ready && s.plan && s.plan.move && s.phase === 'watching' || s.action ? s.plan.move : '';
    const chances = show && !side && v ? odds(v, s.plan.hand).d : null;
    const key = JSON.stringify([show, !!side, at && [at.x, at.y, at.k], view.height, v && v.id, v && v.hands]);
    if (key === aim) return;
    aim = key;
    if (!show || !$('point').checked) { $('hud').replaceChildren(); return; }
    const place = (x, y, w, h) => ({ left: `${(100 * (at.x + x * at.k)) / frame.width}%`, top: `${(100 * (at.y + y * at.k)) / frame.height}%`, width: `${(100 * w * at.k) / frame.width}%`, height: `${(100 * h * at.k) / frame.height}%` });
    const [bx, by] = R.BUTTONS[show], [bw, bh] = R.BUTTON_SIZE, S = R.SPOT, onPicture = state.legal !== null;
    // The ring belongs to one bet played one way, so none for a split.
    const c = chances && !state.split && chances.chances[show], ring = c ? C.ring('100%', c) : null, hold = place(S.x - S.r, S.y - S.r, 2 * S.r, 2 * S.r);
    // Above the whole group of buttons, so it never hides one.
    const tag = place(onPicture ? bx : S.x, onPicture ? R.BUTTONS.stand[1] - bh / 2 - 8 : S.y + S.r + 62, 0, 0);
    $('hud').replaceChildren(...[
      ring && el('div', { style: hold }, ring), onPicture ? el('div', { class: 'halo', style: place(bx - bw / 2, by - bh / 2, bw, bh) }) : null,
      el('div', { class: 'say', style: { left: tag.left, top: tag.top } }, side ? (side.take ? 'Yes' : 'No') : NAMES[show]),
    ].filter(Boolean));
  }

  function showStatus() {
    const [text, tone] = trouble ? [trouble, 'bad']
      : !stream && !still ? ['Not connected', '']
        : !still && video.readyState < 2 ? ['Connected. Waiting for the first picture.', '']
        : !at ? ['I can’t see the blue table in this picture', 'bad']
          : at.small ? ['The table is too small to read well. Make the iPad window bigger.', 'bad']
            : !state ? [last ? 'Waiting for the next hand' : 'I can see the table. Waiting for a hand.', 'good']
              : ['Reading the hand', 'good'];
    if ($('status').textContent !== text) $('status').textContent = text;
    $('status').className = `status ${tone}`;
  }

  // ---------- picture sources ----------

  async function use(getStream) {
    stop();
    try {
      stream = await getStream();
    } catch (e) {
      stream = null;
      trouble = e.name === 'NotAllowedError' ? 'No picture was chosen, or the browser blocked it. Press the button to try again.' : `Could not open the picture: ${e.message}`;
      showStatus();
      return false;
    }
    trouble = '';
    stream.getVideoTracks()[0].addEventListener('ended', () => { stop(); trouble = 'The picture stopped. Choose the iPad window again.'; showStatus(); });
    video.srcObject = stream;
    // Not awaited: a still window may not send its first picture for a while.
    video.play().catch((e) => { if (e.name !== 'AbortError') { trouble = `Could not play the picture: ${e.message}`; showStatus(); } });
    connected(true); showStatus();
    return true;
  }
  function connected(on) {
    $('setup').hidden = on; $('stop').hidden = !on;
    if (!on) $('devices').hidden = true;
  }
  function stop() {
    if (state) tracker.finish();
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null; still = null; at = null; reading = null; state = null; trouble = ''; aim = '';
    $('hud').replaceChildren();
    ipad.halt('The picture stopped.');
    video.srcObject = null;
    vctx.clearRect(0, 0, view.width, view.height);
    connected(false); showStatus(); render();
  }
  const shareWindow = () => use(() => navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'window', frameRate: 15 }, audio: false, selfBrowserSurface: 'exclude' }));
  async function useCamera(id) {
    const ok = await use(() => navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1920 }, height: { ideal: 1080 }, ...(id ? { deviceId: { exact: id } } : {}) } }));
    if (!ok) return;
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    const now = stream.getVideoTracks()[0].getSettings().deviceId;
    $('devices').replaceChildren(...list.map((d) => el('option', { value: d.deviceId, selected: d.deviceId === now }, d.label || 'Camera')));
    $('devices').hidden = list.length < 2;
  }
  async function useFile(file) {
    if (!file) return;
    stop();
    try { still = await createImageBitmap(file); } catch { trouble = 'That file is not a picture I can open.'; showStatus(); return; }
    connected(true);
    for (let i = 0; i < 10; i++) tick();
  }

  // ---------- drawing ----------

  function drawView() {
    const k = view.width / frame.width, h = Math.round(frame.height * k);
    if (view.height !== h) view.height = h;
    vctx.drawImage(frame, 0, 0, view.width, view.height);
    if (!reading) return;
    const box = (c) => {
      vctx.strokeStyle = { read: '#7fd1a0', unsure: '#f2c14e', back: '#c3d4e1' }[c.state];
      vctx.strokeRect((at.x + c.box.x * at.k) * k, (at.y + c.box.y * at.k) * k, c.box.w * at.k * k, c.box.h * at.k * k);
    };
    vctx.lineWidth = 2;
    for (const c of [reading.dealer, ...reading.hands].flatMap((g) => g.cards)) if (c.state !== 'covered') box(c);
  }

  const face = (c) => [c.rank || '?', c.suit ? el('small', {}, SUITS[c.suit]) : null];
  function cardButton(c) {
    return el('button', {
      type: 'button', class: `card${c.rank ? '' : ' unknown'}${'hd'.includes(c.suit || '-') ? ' red' : ''}`,
      'aria-label': c.rank ? `${c.rank}, change it` : 'Unknown card, name it', onclick: () => { choosing = c.key; render(); },
    }, ...face(c));
  }

  function drawCards() {
    if (!state) { $('table').replaceChildren(); return; }
    const total = (cards) => (cards.length && cards.every((c) => c.rank) ? T.total(cards.map((c) => c.rank)) : '');
    const row = (who, cards, sum, extra, tone) => el('div', { class: 'row' }, el('span', { class: 'who' }, who), el('span', { class: 'cards' }, ...cards.map(cardButton), extra), el('span', { class: `sum ${tone || ''}` }, String(sum)));
    const up = state.up, fromBadge = up && up.from === 'badge';
    // The arm hides the dealer's card, but its value is known from the badge.
    const dealer = fromBadge ? [{ ...state.dealer[0], key: 'D-0', rank: up.value === 10 ? '10' : up.rank, suit: null }, ...state.dealer.slice(1)] : state.dealer;
    const down = state.faceDown && !state.dealerDone ? el('span', { class: 'card face-down', title: 'Face down' }, '') : null;
    $('table').replaceChildren(
      row('Dealer', dealer, fromBadge ? 'from the badge' : total(state.dealer), down),
      ...state.hands.map((h, i) => row(state.split ? `My hand ${i + 1}` : 'My hand', h.cards,
        h.check === 'differs' ? `${h.total}, but the game shows ${h.badge}` : h.check === 'agrees' ? `${h.total} ✓` : h.total === null ? '' : h.total, null, h.check)),
    );
  }

  function drawAsk() {
    const all = state ? [...state.dealer, ...state.hands.flatMap((h) => h.cards)] : [];
    const c = all.find((x) => x.key === choosing) || all.find((x) => x.ask);
    $('ask').hidden = !c;
    if (!c) return;
    const pic = el('canvas', { width: 1, height: 1 });
    if (c.sample && c.sample.box && at) {
      const b = c.sample.box, k = at.k, scale = 3;
      pic.width = Math.max(1, Math.round(b.w * k * scale)); pic.height = Math.max(1, Math.round(b.h * k * scale));
      pic.getContext('2d').drawImage(frame, at.x + b.x * k, at.y + b.y * k, b.w * k, b.h * k, 0, 0, pic.width, pic.height);
    }
    $('ask').replaceChildren(pic, el('div', {}, el('strong', {}, c.rank ? `This says ${c.rank}. What is it?` : 'Which card is this?'),
      el('p', { class: 'note' }, c.rank ? 'Your answer replaces it for this hand.' : 'I’ll recognise it from now on.'),
      el('div', { class: 'picks' }, ...T.RANKS.map((r) => el('button', { type: 'button', onclick: () => name(c, r) }, r)),
        choosing ? el('button', { type: 'button', class: 'cancel', onclick: () => { choosing = null; render(); } }, 'Cancel') : null)));
  }
  function name(c, rank) {
    state = tracker.fix(c.key, rank);
    choosing = null;
    const s = c.sample;
    // Learn only from a clear look at this very card, never from one hidden by the arm.
    if (s && s.px && (s.state === 'unsure' || s.rank !== rank)) {
      const sample = { label: rank, px: s.px, suitPx: s.suitPx, at: new Date().toISOString() };
      model.ranks.push(...R.prepare({ ranks: [sample] }).ranks);
      taught++;
      save('/api/samples', [sample]);
      drawForget();
    }
    render();
  }

  const pct = (x) => (100 * x).toFixed(1) + '%';
  const chips = sign;
  const block = (name, title, sub, tone, ...rest) => el('div', { class: 'hand' }, name ? el('p', { class: 'name' }, name) : null, el('p', { class: `call ${tone || ''}` }, title), el('p', { class: 'sub' }, sub), ...rest);

  function advice(h, i) {
    const name = state.split ? `My hand ${i + 1}` : '';
    if (h.cards.some((c) => c.ask)) return block(name, 'Which card?', 'I can’t read one of your cards. Name it on the left.');
    if (h.cards.length < 2) return block(name, 'Dealing', 'Waiting for your cards.');
    if (!h.known) return block(name, 'Reading', 'Waiting for a clear view of your cards.');
    if (h.total > 21) return block(name, 'Bust', `You have ${h.total}.`, 'lost');
    if (h.kind) { const r = T.settle(state).hands[i].result; return block(name, RESULTS[r] || 'Hand over', `You have ${h.total}.`, r); }
    if (state.dealerDone) return block(name, 'Dealer’s turn', `You have ${h.total}.`);
    if (!state.up) return block(name, 'Dealer’s card?', 'Waiting to see the dealer’s face-up card or its badge.');
    const { a, d } = odds(asView(), i);
    if (a.error) return block(name, 'Check the cards', a.error === 'too-few-cards' ? 'Too few cards are left in the deck to work out odds.' : 'These cards cannot all be right.');
    if (state.doubled && h.cards.length === 2) return block(name, 'Doubled', 'Waiting for your last card.');
    const over = state.doubled || a.locked || a.natural, legal = state.active === i && state.turn ? state.legal : null;
    const best = Object.keys(a.moves).filter((m) => !legal || legal[m]).sort((x, y) => a.moves[y] - a.moves[x])[0] || a.best;
    const title = a.natural ? 'Blackjack' : over ? 'No more moves' : NAMES[best];
    const sub = `${h.total} against ${state.up.value === 10 ? 'a ten-value card' : state.up.rank === 'A' ? 'an ace' : `a ${state.up.rank}`}.${h.check === 'differs' ? ` Careful: the game shows ${h.badge}. Tap a card to correct it.` : ''}`;
    return block(name, title, sub, '',
      over ? el('div', {}, C.split(a.stand, 'Your chances'), el('dl', { class: 'chances' }, ...['win', 'draw', 'lose'].map((k) => el('div', {}, el('dt', { class: `key ${k}` }, k[0].toUpperCase() + k.slice(1)), el('dd', {}, pct(a.stand[k])))))) : C.moves(a, d, legal),
      d && (!state.split || i === (state.active || 0)) ? el('div', {}, el('h2', {}, 'Where the dealer will finish'), C.dealer(d), over ? null : el('p', { class: 'fact' }, el('strong', {}, pct(d.bust)), ' chance the next card busts you')) : null);
  }

  // A side bet that the dealer's hidden card is worth ten.
  const insured = () => { const h = state.hands[0]; return h.known ? T.insurance({ hand: h.cards.map((c) => c.rank), seen: gone(state.tray) }) : null; };
  function insuranceAdvice() {
    const a = insured();
    if (!a) return block('', 'Insurance?', 'Waiting for a clear view of your cards.');
    return block('', a.take ? 'Take insurance' : 'No insurance',
      `The dealer has blackjack ${pct(a.chance)} of the time. Insurance only pays off above 33.3%, so taking it ${a.value < 0 ? 'costs' : 'wins'} ${Math.abs(a.value).toFixed(3)} of a bet on average.`);
  }

  function lastHand() {
    const r = last, nets = r.hands.map((h) => h.net), net = nets.includes(null) ? null : nets.reduce((a, b) => a + b, 0);
    const slip = r.moves.filter((m) => m.move !== m.best && m.cost > 1e-9 && !m.unsure);
    const title = r.hands.length === 1 ? RESULTS[r.hands[0].result] || 'Hand over' : net === null ? 'Hand over' : `${chips(net, 1)} bets`;
    const text = slip.length ? slip.map((m) => `With ${m.hand.join(' ')} against ${m.up}, ${NAMES[m.best].toLowerCase()} was better than ${m.move} by ${m.cost.toFixed(3)} of a bet.`).join(' ')
      : r.moves.length ? 'You made the best move every time.' : '';
    return block('Last hand', title, [r.problems.length ? `Check this one: ${r.problems.join('; ')}.` : '', text].join(' ').trim(), r.hands.length === 1 ? r.hands[0].result : '');
  }

  function render() {
    drawCards(); drawAsk();
    const playing = state && !state.over && !state.asking;
    $('odds').replaceChildren(...(state ? [...(state.asking ? [insuranceAdvice()] : state.hands.map(advice)), ...(playing ? [el('h2', {}, 'What I need before I call a move'), C.checks(needs)] : [])] : last ? [lastHand()] : [block('', 'Ready', 'The best move and your chances appear here as soon as your cards are dealt.')]));
    const out = state ? gone(state.tray) : seen;
    $('left').hidden = mode !== 'carry';
    $('left').replaceChildren(el('strong', {}, String(Math.max(0, 312 - out.length))), ' of 312 cards left');
    for (const i of document.querySelectorAll('input[name=mode]')) i.checked = i.value === mode;
  }

  // ---------- statistics ----------

  const hands = (n) => `${n} hand${n === 1 ? '' : 's'}`;
  function drawStats() {
    const s = T.summary(rounds), known = s.hands - s.unknown;
    const item = (dt, dd, small) => el('div', {}, el('dt', {}, dt), el('dd', {}, dd, small ? el('small', {}, ` ${small}`) : null));
    const share = (n) => (known ? `${Math.round((100 * n) / known)}%` : '–');
    $('stats').replaceChildren(
      item('Hands', String(s.hands)), item('Won', share(s.won + s.blackjack)), item('Draw', share(s.draw)), item('Lost', share(s.lost)),
      item('Result', known ? chips(s.net, 1) : '–', 'bets'), item('Best move played', s.moves ? `${Math.round((100 * s.right) / s.moves)}%` : '–', s.moves ? `of ${s.moves}` : ''),
      item('Cost of other moves', s.moves ? s.cost.toFixed(2) : '–', 'bets'));

    const d = T.deckTest(rounds), odds = Math.exp(Math.abs(d.score));
    $('deck').replaceChildren(el('strong', {}, 'Does the deck carry over? '),
      d.verdict === 'carries' ? `Very likely yes, after ${hands(d.hands)}. Use “Deck carries over”.`
        : d.verdict === 'fresh' ? `Very likely no, after ${hands(d.hands)}. Use “Reshuffled every hand”.`
          : d.hands ? `Not clear yet after ${hands(d.hands)}${odds > 1.5 ? `; leaning ${d.score > 0 ? 'yes' : 'no'}, ${odds.toFixed(1)} to 1` : ''}. This can take well over 100 hands.`
            : 'Not tested yet. It starts when I see the discard tray empty, for example when you sit down at a new table.');

    const recent = rounds.slice(-15).reverse();
    const cards = (list) => list.map((c) => c.replace(/[hdcs]$/, (x) => SUITS[x])).join(' ');
    $('rounds').replaceChildren(...(recent.length ? [
      el('thead', {}, el('tr', {}, ...['Time', 'Your cards', 'Dealer', 'Result', 'Notes'].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, ...recent.map((r) => el('tr', {},
        el('td', {}, new Date(r.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
        el('td', {}, r.hands.map((h) => `${cards(h.cards)}${h.total ? ` (${h.total})` : ''}`).join(' / ')),
        el('td', {}, `${cards(r.dealer.cards)}${r.dealer.total ? ` (${r.dealer.total})` : ''}`),
        el('td', {}, r.hands.map((h) => `${RESULTS[h.result] || 'Unknown'}${h.doubled ? ', doubled' : ''}`).join(' / ')),
        el('td', { class: 'wrap' }, [...r.problems, ...(r.moves || []).filter((m) => m.move !== m.best && m.cost > 1e-9 && !m.unsure).map((m) => `${m.hand.join(' ')} against ${m.up}: ${m.best} was better`)].join('; '))))),
    ] : []));
    $('csv').disabled = !rounds.length;
  }
  function drawForget() {
    $('forget').hidden = !taught;
    $('forget').textContent = `Forget the ${taught} card${taught === 1 ? '' : 's'} I taught it`;
  }

  const csv = () => download('blackjack-hands.csv', spreadsheet(rounds));

  // ---------- start ----------

  $('share').addEventListener('click', shareWindow);
  $('camera').addEventListener('click', () => useCamera());
  $('devices').addEventListener('change', (e) => useCamera(e.target.value));
  $('file').addEventListener('change', (e) => { useFile(e.target.files[0]); e.target.value = ''; });
  $('stop').addEventListener('click', stop);
  $('csv').addEventListener('click', csv);
  for (const k of ['pictures', 'point', 'speak']) $(k).addEventListener('change', (e) => { store(`live-${k}`, e.target.checked ? 'yes' : 'no'); aim = ''; if (at) guide(); });
  $('forget').addEventListener('click', async () => { await save('/api/forget', {}); taught = 0; model = R.prepare(window.CardModel); drawForget(); });
  for (const i of document.querySelectorAll('input[name=mode]')) i.addEventListener('change', () => { mode = i.value; store('live-mode', mode); render(); });

  model = R.prepare(window.CardModel);
  render(); drawStats(); drawForget();
  Promise.all([api('/api/rounds'), api('/api/samples'), api('/api/where')]).then(([r, s, w]) => {
    rounds = r.concat(rounds);
    model.ranks.push(...R.prepare({ ranks: s.filter((x) => T.RANKS.includes(x.label)) }).ranks);
    taught += s.length;
    $('where').textContent = `Everything is saved on this PC in ${w.folder}`;
    drawStats(); drawForget();
  }).catch((e) => { trouble = `Could not load earlier hands: ${e.message}. Start the page with “Start live reader”.`; showStatus(); });
  new Worker('tick.js').onmessage = () => { if (stream) tick(); };
})();
