/* Live reader page: picture in, cards out, odds on screen, finished hands saved. */
(function () {
  'use strict';
  const B = window.Blackjack, R = window.Reader, T = window.Tracker, O = window.Odds, C = window.Cockpit;
  const { el, store, load, loadJson, rules, api, sign, count: whole, plural, versus, stamp, download, spreadsheet, createLog, SUITS, RESULTS, MOVES: NAMES } = window.Shared;
  const { line, columns, chips } = window.Charts;
  const $ = (id) => document.getElementById(id);
  const MAX_WIDTH = 1600;   // larger pictures are shrunk first; the cards stay sharp enough
  const session = new Date().toISOString();
  const ZOOM = 'The game’s Zoom is on. Untick ZOOM at the bottom left of the game, so I can read the cards.';

  const video = document.createElement('video');
  video.muted = true; video.playsInline = true;
  const frame = document.createElement('canvas'), fctx = frame.getContext('2d', { willReadFrequently: true });
  const view = $('view'), vctx = view.getContext('2d');

  let model = { ranks: [], suits: [], digits: [] }, taught = 0;
  let rounds = [], mode = 'carry';
  // The card count: ranks seen since it started, how many cards went by unseen, and whether the
  // discard tray was empty then (null: not known yet, 'missed': it started again after a missed shuffle).
  let seen = [], unseen = 0, fromShuffle = null, since = Date.now();
  let lastDeck = null;          // the cards of the deck that ended last, to count them yourself: { cards, missed, whole, start, end }
  let filled = false, bare = 0; // were there cards in the tray, and for how many pictures is it empty with no hand on the table
  let inView = 0;               // when the table was last in the picture; 0: not yet
  const purse = T.createPurse();
  let balance = null, calm = 0, chipsNow = null;
  let buyIn = null;         // the game's buy-in window, while it covers the table
  let stream = null, still = null, at = null, reading = null, state = null;
  let last = null;          // the finished hand still on show
  let choosing = null;      // card the player is naming
  let offer = null, betSaid = ''; // the advised bet while the game waits for one: { bet, why, edge }
  let editing = null, every = false; // the saved hand you are correcting, and whether all hands are listed
  let shown = '', trouble = '';
  let pics = {};

  mode = load('live-mode') === 'fresh' ? 'fresh' : 'carry';
  for (const [k, usual] of [['pictures', true], ['point', true], ['speak', false]]) $(k).checked = load(`live-${k}`) ? load(`live-${k}`) === 'yes' : usual;

  /*
   * Everything this page notices is also written to a log on this PC, one line for each new fact: when,
   * in which session and hand, and what. Never a name or a picture. A screenshot is only a try-out.
   */
  const log = createLog();
  function note(type, fields = {}, time = Date.now(), start = state && state.start) {
    if (!still) log.add({ time: new Date(time).toISOString(), session, ...(start ? { hand: stamp(start) } : {}), type, ...fields });
  }
  const journalNote = (type, fields, time) => {
    const c = type === 'hand' || type === 'shuffle' ? tally() : null;
    note(type, { ...fields, ...(c ? { deck: mode, played: c.before.length, missed: c.fresh ? 0 : unseen, ...counted(c.before) } : {}) }, time);
  };
  let journal = T.createJournal(journalNote), said = '', told = '';
  const short = (x) => Number(x.toFixed(4));
  const counted = (ranks) => { const c = O.count(without(ranks)); return { running: c.running, count: short(c.real) }; };

  // Saving problems must be visible, or hours of play could be lost quietly.
  const save = (path, body) => api(path, body).catch((e) => { trouble = `Not saved: ${e.message}. Is the reader window still open?`; showStatus(); });

  // ---------- reading ----------

  const without = (ranks) => { const c = O.FULL.slice(); for (const r of ranks) c[T.value(r)] = Math.max(0, c[T.value(r)] - 1); return c; };
  const tracker = T.createTracker({ badgeTotal: R.badgeTotal, finish: finished });

  // Cards out of the deck before this hand. An empty discard tray means it was just shuffled.
  const shuffled = (tray) => tray !== null && tray < T.EMPTY_TRAY;
  const gone = (tray) => (mode === 'carry' && !shuffled(tray) ? seen : []);
  function restart(clean, time, why) {
    note('recount', { why, played: seen.length, missed: unseen, ...counted(seen) });
    if (why === 'shuffle') deckOver(time);
    seen = []; unseen = 0; fromShuffle = clean; since = time; memo.clear(); keepCount();
    render();
  }
  function deckOver(time) { lastDeck = { cards: seen, missed: unseen, whole: fromShuffle === true, start: since, end: time }; }
  // The count outlives a reload of the page: the deck on the iPad goes on as well. The next shuffle still starts it again.
  const COUNT = 'live-count', STALE = 6 * 3600e3;
  function keepCount() { store(COUNT, JSON.stringify({ seen, unseen, fromShuffle, since, lastDeck, at: Date.now() })); }
  function loadCount() {
    const c = loadJson(COUNT);
    if (!c || !Array.isArray(c.seen)) return;
    lastDeck = c.lastDeck || null;
    if (Date.now() - c.at < STALE && (c.seen.length || c.unseen)) { ({ seen, unseen, fromShuffle, since } = c); filled = true; }
  }
  // Starts the count again as soon as it can be seen that the deck was shuffled.
  function recount(time) {
    const tray = reading ? reading.tray : null, { ranks, missed } = tally(), left = O.FULL.slice();
    // Between hands: the tray had cards in it and now stays empty.
    if (tray !== null && !shuffled(tray)) filled = true;
    bare = !state && tray !== null && shuffled(tray) && reading.stage === 'bet' && !reading.hands.length && !reading.dealer.cards.length ? bare + 1 : 0;
    if (filled && bare >= 10) { filled = false; if (seen.length || unseen) { restart(true, time, 'shuffle'); ipad.deckDone(ipad.rounds); } }
    // More cards went by than there are, or so many that the dealer would have shuffled long ago.
    for (const r of ranks) left[T.value(r)]--;
    if ((seen.length || unseen) && (left.some((n) => n < 0) || left.reduce((a, b) => a + b, 0) - missed < B.MIN_CARDS)) restart('missed', time, 'too many cards');
  }

  // Your edge before a hand. Slow to work out, so once for each deck.
  const edges = new Map();
  const deckKey = (ranks) => JSON.stringify([without(ranks), rules()]);
  function edgeWith(ranks) {
    const key = deckKey(ranks);
    if (!edges.has(key)) { if (edges.size > 60) edges.clear(); edges.set(key, O.preDeal(B, rules(), without(ranks))); }
    return edges.get(key);
  }

  // What to bet, while the game waits for a bet. The cards of a finished hand still on the table are gone already.
  function nextBet() {
    if (still || !at || at.zoom || !reading || reading.stage !== 'bet' || (state && !state.over)) return null;
    const edge = edgeWith(mode === 'carry' ? tally().ranks : []), w = window.Autopilot.wager({ edge, chips: balance });
    return w && { ...w, edge };
  }

  // Cards a finished hand took out of the deck: the ranks that were seen, and how many were not.
  function dealt(rec) {
    const ranks = T.allCards(rec), all = rec.hands.reduce((n, h) => n + h.cards.length, 0) + Math.max(2, rec.dealer.cards.length);
    if (rec.up && !/^[^?]/.test(rec.dealer.cards[0] || '?')) ranks.push(rec.up); // known from its badge only
    return { ranks, unseen: Math.max(0, all - ranks.length) };
  }

  function finished(s) {
    // The second stack of chips can be missed; the chips you have left tell it too.
    const twice = !still && !s.split && !s.doubled && s.hands.length === 1 && s.hands[0].cards.length === 3 && purse.doubled(s.start);
    const rec = T.settle(twice ? { ...s, doubled: true } : s);
    const ended = !still && rec.emptyTray && seen.length + unseen > 20, before = ipad.rounds; // a shuffle that was not seen between the hands
    if (ended) deckOver(rec.start);
    if (!still && rec.emptyTray) { seen = []; unseen = 0; fromShuffle = true; since = rec.start; memo.clear(); } else if (!still && fromShuffle === null) fromShuffle = false;
    const used = mode === 'carry' && !rec.emptyTray ? seen.slice() : [], out = dealt(rec);
    const record = {
      id: stamp(rec.start), session, source: 'live', deck: mode, ...rec, moves: T.review(B, rules(), rec, used),
      best: T.replay(B, rules(), rec, used), edge: edgeWith(used), ...(mode === 'carry' ? { count: O.count(without(used)).real } : {}),
    };
    if (!still) { seen = seen.concat(out.ranks); unseen += out.unseen; keepCount(); Object.assign(record, purse.money(record)); }
    last = record; choosing = null; pics = {};
    if (still) return; // a single screenshot is only a try-out
    ipad.finished(record);
    if (ended) ipad.deckDone(before);
    rounds.push(record);
    save('/api/rounds', record);
    const time = Date.now();
    journal.moves(record, time);
    note('result', {
      hands: record.hands.map((h) => ({ cards: h.cards.join(' '), total: h.total, result: h.result, net: h.net, ...(h.doubled ? { doubled: true } : {}) })), dealer: { cards: record.dealer.cards.join(' '), total: record.dealer.total },
      bet: record.bet, profit: record.profit, chips: record.balance, best: record.best, edge: record.edge === null ? null : short(record.edge), complete: record.complete, problems: record.problems,
    }, time, record.start);
    log.send();
    drawStats(); drawMoney();
  }

  // What a round paid is sometimes only clear once the next bet is placed. Then the round is saved
  // again under the same id, and the last line counts.
  function follow(now) {
    if (still) return;
    let b = reading ? R.balanceValue(reading.balance) : null;
    // The game lights Repeat only when you can pay that bet again, so "no chips" is then a misreading.
    if (b !== null && b < 1000 && reading.stage === 'bet' && reading.buttons && reading.buttons.hit) b = null;
    if (b !== null) { calm = b === balance ? calm + 1 : 1; balance = b; }
    purse.push(b, state, now);
    let changed = false;
    if (calm >= 3 && balance !== chipsNow) { note('chips', { chips: balance, was: chipsNow }, now); chipsNow = balance; changed = true; }
    for (const u of purse.updates()) {
      const i = rounds.findIndex((x) => x.session === session && x.start === u.start);
      if (i < 0 || rounds[i].edited) continue; // what you corrected stays
      rounds[i] = { ...rounds[i], ...u };
      if (last && last.start === u.start) last = rounds[i];
      save('/api/rounds', rounds[i]);
      ipad.paid(u.start, u.profit);
      note('paid', { bet: u.bet, profit: u.profit, chips: u.balance }, now, u.start);
      changed = true;
    }
    if (changed) { drawStats(); drawMoney(); }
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
    if (!now || !at || !now.zoom !== !at.zoom || Math.abs(now.x - at.x) > 1 || Math.abs(now.y - at.y) > 2 || Math.abs(now.width - at.width) > 2) at = now;
    const time = Date.now();
    if (at) inView = time;
    reading = at && !at.zoom ? R.read(img, at, model) : null; // zoomed in, every card lies somewhere else
    buyIn = still || (reading && reading.stage) ? null : R.readBuyIn(img, model);
    if (buyIn) reading = at = null; // that blue window can look like a zoomed-in table
    state = tracker.push(reading, time);
    if (!still) {
      recount(time);
      journal.view(!at ? 'lost' : at.zoom ? 'zoomed' : at.small ? 'small' : 'found', at ? { x: Math.round(at.x), y: Math.round(at.y), width: Math.round(at.width) } : {}, time);
      journal.look(state, time);
    }
    follow(time);
    offer = nextBet();
    if (state && last && state.start !== last.start) last = null;
    if (state && reading) {
      if (state.up && state.hands.every((h) => h.known && h.cards.length > 1)) picture('play', state);
      if (state.hands.every((h) => h.kind)) picture('end', state);
    }
    drawView();
    showStatus();
    guide();
    ipad.step(Date.now());
    const facts = JSON.stringify([state && [state.split, state.doubled, state.up, state.dealerDone, state.faceDown, state.dealerTotal, state.tray < T.EMPTY_TRAY, state.legal, state.active,
      [state.dealer, ...state.hands.map((h) => h.cards)].map((c) => c.map((x) => [x.rank, x.suit, x.ask])), state.hands.map((h) => [h.check, h.kind]), state.asking, state.over, state.turn], last && [last.id, last.profit], offer, mode, blocked(), !at]);
    if (facts !== shown) { shown = facts; render(); noteAdvice(time); }
  }

  // What the page advised, with everything it knew at that moment.
  function noteAdvice(time) {
    if (offer) { const text = `bet ${offer.bet} ${last && last.id}`; if (text !== told) { told = text; note('wager', { bet: offer.bet, why: offer.why, edge: short(offer.edge), chips: balance }, time); } }
    if (still || !state || !reading || state.over || state.doubled || state.active === null) return;
    const tell = (fields) => { const text = JSON.stringify([state.start, fields]); if (text !== told) { told = text; note('advice', fields, time); } };
    if (state.asking) {
      const side = insured();
      if (side) tell({ best: side.take ? 'insurance' : 'no insurance', cards: state.hands[0].cards.map((x) => x.rank).join(' '), up: 'A', chance: short(side.chance), value: short(side.value) });
      return;
    }
    const h = state.hands[state.active];
    if (!h.known || h.check === 'differs' || h.cards.length < 2 || h.kind || !state.up) return;
    const { a, d } = odds(asView(), state.active);
    if (a.error || a.bust || a.natural || a.locked || h.total > 20) return;
    const c = tally();
    tell({
      ...(state.split ? { which: state.active + 1 } : {}), cards: h.cards.map((x) => x.rank).join(' '), up: state.up.rank, best: a.best,
      moves: Object.fromEntries(Object.entries(a.moves).map(([m, v]) => { const p = d && d.chances[m]; return [m, { value: short(v), ...(p ? { win: short(p.win), draw: short(p.draw), lose: short(p.lose) } : {}) }]; })),
      ...(d ? { bust: short(d.bust) } : {}), ...counted(c.ranks), left: Math.max(0, 312 - c.ranks.length - c.missed),
    });
  }

  // ---------- the autopilot, pointing instead of pressing ----------

  const asView = () => (!state || (at && at.zoom) ? null : {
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
  const ipad = window.Ipad({ picture: () => ({ at, frame, live: !!stream }), look: () => ({ reading: stream ? reading : null, state, view: asView(), wager: offer && offer.bet, edge: offer && offer.edge, chips: balance, buyIn, hold: filled && bare > 0, insurance: state && state.asking && !blocked() ? insured() : null }), advise: (v, i) => odds(v, i).a, log: note });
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
    const side = want && v && at && state.asking ? insured() : null;
    if (side && asked !== state.start) { asked = state.start; pointer.say(side.take ? 'Take insurance' : 'No insurance'); }
    const show = side ? (side.take ? 'hit' : 'stand') : want && at && s.ready && s.plan && s.plan.move && s.phase === 'watching' || s.action ? s.plan.move : '';
    const chances = show && !side && v ? odds(v, s.plan.hand).d : null;
    const stake = want && !show && offer && offer.bet ? offer : null, betKey = stake && `${stake.bet} ${last && last.id}`;
    if (stake && betSaid !== betKey) { betSaid = betKey; pointer.say(`Bet ${stake.bet}`); }
    const key = JSON.stringify([show, stake && stake.bet, !!side, at && [at.x, at.y, at.k], view.height, v && v.id, v && v.hands]);
    if (key === aim) return;
    aim = key;
    if ((!show && !stake) || !$('point').checked) { $('hud').replaceChildren(); return; }
    const place = (x, y, w, h) => ({ left: `${(100 * (at.x + x * at.k)) / frame.width}%`, top: `${(100 * (at.y + y * at.k)) / frame.height}%`, width: `${(100 * w * at.k) / frame.width}%`, height: `${(100 * h * at.k) / frame.height}%` });
    if (stake) {
      const { left, top } = place(R.SPOT.x, R.SPOT.y - R.SPOT.r - 6, 0, 0);
      $('hud').replaceChildren(el('div', { class: 'say', style: { left, top } }, `Bet ${whole(stake.bet)}`));
      return;
    }
    const [bx, by] = R.BUTTONS[show], [bw, bh] = R.BUTTON_SIZE, S = R.SPOT, onPicture = state.legal !== null;
    // The ring belongs to one bet played one way, so none for a split.
    const c = chances && !state.split && chances.chances[show], ring = c ? C.ring('100%', c) : null, hold = place(S.x - S.r, S.y - S.r, 2 * S.r, 2 * S.r);
    // Above the whole group of buttons, so it never hides one.
    const tag = place(onPicture ? bx : S.x, onPicture ? R.BUTTONS.stand[1] - bh / 2 - 8 : S.y + S.r + 62, 0, 0);
    $('hud').replaceChildren(...[
      ring && el('div', { style: hold }, ring), onPicture ? el('div', { class: 'halo', 'data-move': side ? '' : show, style: place(bx - bw / 2, by - bh / 2, bw, bh) }) : null,
      el('div', { class: 'say', 'data-move': side ? '' : show, style: { left: tag.left, top: tag.top } }, side ? (side.take ? 'Yes' : 'No') : NAMES[show]),
    ].filter(Boolean));
  }

  function showStatus() {
    const [text, tone] = trouble ? [trouble, 'bad']
      : !stream && !still ? ['Not connected', '']
        : !still && video.readyState < 2 ? ['Connected. Waiting for the first picture.', '']
        : buyIn ? ['The game asks how many chips to take', 'good']
        : !at ? ['I can’t see the blue table in this picture', 'bad']
          : at.zoom ? [ZOOM, 'bad']
          : at.small ? ['The table is too small to read well. Make the iPad window bigger.', 'bad']
            : !state ? [last ? 'Waiting for the next hand' : 'I can see the table. Waiting for a hand.', 'good']
              : ['Reading the hand', 'good'];
    if (trouble !== said) { said = trouble; if (trouble) note('trouble', { text: trouble.slice(0, 500) }); }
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
    note('connected');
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
    // A hand without a result is kept: with the same window chosen again it goes on, and saving it now would count it twice.
    if (still || (state && state.over)) tracker.finish();
    if (stream) { stream.getTracks().forEach((t) => t.stop()); state = null; note('disconnected'); journal = T.createJournal(journalNote); }
    stream = null; still = null; at = null; reading = null; state = null; offer = null; trouble = ''; aim = ''; shown = ''; inView = 0;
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
    tracker.finish(); // a screenshot is another table, so the hand that was kept is closed first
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
    const [side, place] = c.key.split('-');
    note('correction', { who: side === 'D' ? 'dealer' : 'me', ...(state && state.split && side !== 'D' ? { which: side === 'L' ? 1 : 2 } : {}), place: Number(place) + 1, was: c.rank || null, now: rank });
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
  const has = (x) => typeof x === 'number';
  const bets = (x) => `${sign(x, 1)} bet${Math.abs(x) === 1 ? '' : 's'}`;
  const netOf = (r) => r.hands.reduce((a, h) => (a === null || !has(h.net) ? null : a + h.net), 0);
  const moveOf = (title) => Object.keys(NAMES).find((m) => NAMES[m] === title) || ''; // the page gives each move its own colour
  const block = (name, title, sub, tone, ...rest) => el('div', { class: 'hand', 'data-move': moveOf(title) }, name ? el('p', { class: 'name' }, name) : null, el('p', { class: `call ${tone || ''}` }, title), el('p', { class: 'sub' }, sub), ...rest);

  // What stops the reader from seeing the cards, and what to do about it.
  function blocked() {
    if (!stream && !still) return null;
    if (at && at.zoom) return ['Untick ZOOM', ZOOM];
    if (buyIn) return ipad.on ? ['Buying in', 'The autopilot is taking new chips to the table.'] : ['New chips needed', `${ipad.why ? `The autopilot has stopped: ${ipad.why} ` : 'The autopilot is off. '}Press Start pressing at the bottom of this page to buy in and go on, or answer the game yourself.`];
    // The first picture without a table says nothing yet, but a hand in memory must not hide that it is gone.
    return at || Date.now() - inView < 2000 ? null : ['Where is the table?', 'I can’t see the blue table. Show the whole table in the window, and don’t minimize that window.'];
  }

  // What to say about one hand. `best` and `chances` are there once a move can be called.
  function judge(h, i) {
    if (h.cards.some((c) => c.ask)) return { title: 'Which card?', sub: 'I can’t read one of your cards. Name it under the picture, then I can call the move.' };
    if (h.cards.length < 2) return { title: 'Dealing', sub: 'Waiting for your cards.' };
    if (!h.known) return { title: 'Reading', sub: 'One of your cards is still covered. If this stays, tap its ? under the picture and name it.' };
    if (h.check === 'differs' && !h.kind && !state.dealerDone) return { title: 'Check the cards', sub: `Your cards make ${h.total}, but the game shows ${h.badge}. Tap the wrong one under the picture to correct it.` };
    if (h.total > 21) return { title: 'Bust', sub: `You have ${h.total}.`, tone: 'lost' };
    if (h.kind) { const r = T.settle(state).hands[i].result; return { title: RESULTS[r] || 'Hand over', sub: `You have ${h.total}.${r ? '' : ' I could not see how it ended.'}`, tone: r }; }
    if (state.dealerDone) return { title: 'Dealer’s turn', sub: `You have ${h.total}. Nothing to press now.` };
    if (!state.up) return { title: 'Dealer’s card?', sub: state.dealer.length ? 'I can’t see the dealer’s first card yet. If this stays, tap the ? beside Dealer and name it.' : 'I can’t see the dealer’s cards yet. Keep the whole table in view.' };
    const { a, d } = odds(asView(), i);
    if (a.error) return { title: 'Check the cards', sub: a.error === 'too-few-cards' ? 'Too few cards are left in the deck to work out odds.' : 'These cards cannot all be right. Tap the wrong one under the picture to correct it.' };
    if (state.doubled && h.cards.length === 2) return { title: 'Doubled', sub: 'Waiting for your last card.' };
    const over = state.doubled || a.locked || a.natural, legal = state.active === i && state.turn ? state.legal : null;
    const best = Object.keys(a.moves).filter((m) => !legal || legal[m]).sort((x, y) => a.moves[y] - a.moves[x])[0] || a.best;
    const later = state.split && state.active !== null && state.active !== i;
    const wait = over ? '' : later ? ' Play the other hand first.' : state.turn === false ? ' Not your turn yet: wait until the game’s buttons light up.' : '';
    return {
      title: a.natural ? 'Blackjack' : over ? 'No more moves' : NAMES[best], a, d, legal, over, chances: over ? a.stand : d && d.chances[best],
      sub: `${h.total} against ${state.up.value === 10 ? 'a ten-value card' : state.up.rank === 'A' ? 'an ace' : `a ${state.up.rank}`}.${wait}`,
    };
  }
  function advice(h, i) {
    const j = judge(h, i), name = state.split ? `My hand ${i + 1}` : '';
    if (!j.a) return block(name, j.title, j.sub, j.tone);
    return block(name, j.title, j.sub, '',
      j.over ? el('div', {}, C.split(j.a.stand, 'Your chances'), el('dl', { class: 'chances' }, ...['win', 'draw', 'lose'].map((k) => el('div', {}, el('dt', { class: `key ${k}` }, k[0].toUpperCase() + k.slice(1)), el('dd', {}, pct(j.a.stand[k])))))) : C.moves(j.a, j.d, j.legal),
      j.d && (!state.split || i === (state.active || 0)) ? el('div', {}, el('h2', {}, 'Where the dealer will finish'), C.dealer(j.d), j.over ? null : el('p', { class: 'fact' }, el('strong', {}, pct(j.d.bust)), ' chance the next card busts you')) : null);
  }

  // The same call in one line, for windows too narrow to keep the whole panel in view.
  function drawNow() {
    const no = blocked(), side = !no && state && state.asking ? insured() : null, h = state && state.hands[state.active || 0];
    const j = no ? { title: no[0] } : side ? { title: side.take ? 'Take insurance' : 'No insurance' } : h ? judge(h, state.active || 0) : { title: offer ? betTitle() : 'Waiting for the next hand' };
    $('now').hidden = !stream && !still;
    $('now').dataset.move = moveOf(j.title);
    $('now').replaceChildren(el('strong', {}, j.title), ...(j.chances ? [['win', 'Win'], ['draw', 'Draw'], ['lose', 'Lose']].map(([k, n]) => el('span', { class: `key ${k}` }, `${n} ${pct(j.chances[k])}`)) : j.a ? [el('span', {}, `Average ${sign(Math.max(...Object.values(j.a.moves)))} bets`)] : []));
  }

  // A side bet that the dealer's hidden card is worth ten.
  const insured = () => { const h = state.hands[0]; return h.known ? T.insurance({ hand: h.cards.map((c) => c.rank), seen: gone(state.tray) }) : null; };
  function insuranceAdvice() {
    const a = insured();
    if (!a) return block('', 'Insurance?', 'Waiting for a clear view of your cards.');
    return block('', a.take ? 'Take insurance' : 'No insurance',
      `The dealer has blackjack ${pct(a.chance)} of the time. Insurance only pays off above 33.3%, so taking it ${a.value < 0 ? 'costs' : 'wins'} ${Math.abs(a.value).toFixed(3)} of a bet on average.`);
  }

  const betTitle = () => (offer.bet ? `Bet ${whole(offer.bet)}` : 'Not enough chips');
  function betAdvice() {
    const edge = `${sign(100 * offer.edge, 2)}%`, mine = has(balance) ? `${whole(balance)} chips` : 'your chips', least = whole(window.Autopilot.TABLE.least);
    return block('Next bet', betTitle(), {
      house: `The house has the edge on the next hand (${edge}). The smallest bet loses the least.`,
      small: `You have a small edge on the next hand (${edge}), but with ${mine} it is not enough to bet more than ${least}.`,
      yours: `You have the edge on the next hand (${edge}). A bigger bet than this would risk too much of ${has(balance) ? `your ${mine}` : mine}.`,
      unread: `You have the edge (${edge}), but I can’t read how many chips you have. Until then ${least} is safe.`,
      short: `The smallest bet at this table is ${least} chips.`,
    }[offer.why]);
  }

  function lastHand() {
    const r = last, net = netOf(r);
    const slip = r.moves.filter((m) => m.move !== m.best && m.cost > 1e-9 && !m.unsure);
    const title = r.hands.length === 1 ? RESULTS[r.hands[0].result] || 'Hand over' : net === null ? 'Hand over' : bets(net);
    const text = slip.length ? slip.map((m) => `With ${m.hand.join(' ')} against ${m.up}, ${NAMES[m.best].toLowerCase()} was better than ${m.move} by ${m.cost.toFixed(3)} of a bet.`).join(' ')
      : r.moves.length ? 'You made the best move every time.' : '';
    return block('Last hand', title, [has(r.profit) ? (r.profit ? `You ${r.profit > 0 ? 'won' : 'lost'} ${whole(Math.abs(r.profit))} chips.` : 'No chips won or lost.') : '', r.problems.length ? `Check this one: ${r.problems.join('; ')}.` : '', text].join(' ').trim(), r.hands.length === 1 ? r.hands[0].result : '');
  }

  function render() {
    drawCards(); drawAsk(); drawNow(); drawCount();
    const no = blocked(), playing = state && !state.over && !state.asking;
    const order = state ? state.hands.map((_, i) => i).sort((x, y) => (y === state.active) - (x === state.active)) : []; // the hand being played first
    const idle = stream || still ? 'Place your bet and press Deal. The best move and your chances to win, draw or lose appear here as soon as your cards are dealt.'
      : 'Press “Choose the iPad window” first. Then the best move and your chances to win, draw or lose appear here.';
    $('odds').replaceChildren(...(no ? [block('', ...no)] : state ? [...(state.asking ? [insuranceAdvice()] : order.map((i) => advice(state.hands[i], i))), ...(playing ? [el('h2', {}, 'What I need before I call a move'), C.checks(needs)] : []), ...(offer ? [betAdvice()] : [])] : offer || last ? [...(offer ? [betAdvice()] : []), ...(last ? [lastHand()] : [])] : [block('', 'Ready', idle)]));
    for (const i of document.querySelectorAll('input[name=mode]')) i.checked = i.value === mode;
  }

  // ---------- the card count ----------

  // Cards of the hand on the table: ranks that can be read, and how many cannot (one lies face down).
  function onTable() {
    if (!state) return { ranks: [], unseen: 0 };
    const mine = state.hands.flatMap((h) => h.cards), d = state.dealer, ranks = [...mine, ...d].filter((c) => c.rank).map((c) => c.rank);
    if (state.up && !(d[0] && d[0].rank)) ranks.push(state.up.rank);
    return { ranks, unseen: Math.max(0, mine.length + (mine.length ? Math.max(2, d.length) : d.length) - ranks.length) };
  }
  // The cards gone before this hand, and those gone by now. A shuffle starts it again.
  function tally() {
    const fresh = !!state && shuffled(state.tray), before = fresh ? [] : seen, now = onTable();
    return { fresh, before, ranks: [...before, ...now.ranks], missed: (fresh ? 0 : unseen) + now.unseen };
  }
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  function drawCount() {
    const { fresh, before, ranks, missed } = tally();
    const counts = without(ranks), c = O.count(counts), start = fresh ? state.start : since, clean = fresh || fromShuffle;
    // The edge belongs to the deck before the deal, so during a hand it stays as it was.
    const used = mode === 'carry' ? before : [], edge = at && (!state || edges.has(deckKey(used))) ? edgeWith(used) : null;
    const item = (dt, dd, small) => el('div', {}, el('dt', {}, dt), el('dd', {}, dd, small ? el('small', {}, ` ${small}`) : null));
    const lean = c.real >= 1 ? 'More tens and aces than usual are left. That is good for you.' : c.real <= -1 ? 'More low cards than usual are left. That is bad for you.' : 'High and low cards are about even, so nobody has an advantage from the count.';
    $('count').replaceChildren(
      el('div', { class: 'count' },
        el('dl', { class: 'stats' }, item('Played', String(ranks.length), 'of 312'), item('Not played', String(Math.max(0, 312 - ranks.length - missed)), 'about 75 are never dealt'), item('Not seen', String(missed), missed ? 'face down or missed' : ''),
          item('Running count', sign(c.running, 0) || '0'), item('True count', sign(c.real, 1), 'per deck left'), item(state ? 'Edge, this hand' : 'Edge, next hand', edge === null ? '–' : `${sign(100 * edge, 2)}%`)),
        el('div', {}, el('h3', {}, 'Left of each card'),
          el('div', { class: 'left-bars' }, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => el('div', {}, el('span', { class: 'n' }, String(Math.max(0, counts[v]))), el('span', { class: 'col' }, el('i', { style: { height: `${(100 * Math.max(0, counts[v])) / O.FULL[v]}%` } })), el('span', { class: 't' }, v === 1 ? 'A' : v === 10 ? '10–K' : String(v))))))),
      el('p', { class: 'sub' }, [mode === 'fresh' ? '“Reshuffled every hand” is on, so the count does not change the advice.' : lean, clean === true ? `Counting since the shuffle at ${clock(start)}` : clean === 'missed' ? `I started counting again at ${clock(start)}, because more cards had gone by than six decks can deal, so I missed a shuffle` : clean === false ? `Cards dealt before ${clock(start)} are not included, because the discard tray was not empty when I started counting` : `Counting since ${clock(start)}`].join(' ').replace(/\.?$/, '.')), ...endedDeck());
  }
  // Every card of the deck before this one, to compare with your own count.
  function endedDeck() {
    if (!lastDeck) return [];
    const { cards, missed, whole: all, start, end } = lastDeck, n = (r) => cards.filter((c) => c === r).length;
    return [el('div', { id: 'last-deck' }, el('h3', {}, 'The deck that just ended'),
      el('p', { class: 'sub' }, `${plural(cards.length, 'card')} seen${missed ? `, ${missed} not seen` : ''}, ${Math.max(0, 312 - cards.length - missed)} never dealt, counted between ${clock(start)} and ${clock(end)}`.replace(/\.?$/, '.') + `${all ? '' : ' I did not see this deck from its first card, so some are missing here.'} Of each card, this many came out of 24:`),
      el('div', { class: 'left-bars' }, T.RANKS.map((r) => el('div', {}, el('span', { class: 'n' }, String(n(r))), el('span', { class: 'col' }, el('i', { style: { height: `${Math.min(100, (100 * n(r)) / 24)}%` } })), el('span', { class: 't' }, r)))))];
  }

  // ---------- profit and loss ----------

  function drawMoney() {
    const open = [...document.querySelectorAll('#money details')].map((d) => d.open), reopen = () => document.querySelectorAll('#money details').forEach((d, i) => { d.open = !!open[i]; }), all = T.money(rounds), mine = T.money(rounds.filter((r) => r.session === session));
    const saved = rounds.filter((r) => has(r.balance)).pop(), wallet = chipsNow === null ? saved && saved.balance : chipsNow;
    const item = (dt, dd, small) => el('div', {}, el('dt', {}, dt), el('dd', {}, dd, small ? el('small', {}, ` ${small}`) : null));
    const left = rounds.filter((r) => !has(r.profit)), nets = left.map(netOf), sum = nets.reduce((a, b) => a + (b || 0), 0), blank = nets.filter((n) => n === null).length;
    // Why a round has no profit: no bet was seen, or the number after it did not fit.
    const noBet = left.filter((r) => !has(r.bet)).length, why = noBet === left.length ? 'I could not see the bet in chips' : `${noBet ? 'I could not see the bet in chips, or ' : ''}the chips did not show what ${left.length === 1 ? 'it' : 'they'} paid`;
    const missing = left.length ? el('p', { class: 'sub' }, `${plural(left.length, 'round')} ${left.length === 1 ? 'is' : 'are'} not in these totals, because ${why}.${blank < left.length ? ` In bets ${left.length - blank === 1 ? 'it comes' : 'they come'} to ${bets(sum)}.` : ''}${blank ? ` ${plural(blank, 'round')} ended unseen.` : ''}`) : null;
    if (!all.known) {
      const inBets = T.money(rounds, true);
      $('money').replaceChildren(el('p', { class: 'sub' }, 'Nothing counted in chips yet. I read your bet from the number under your picture in the game, so keep that number in view, also before you place the bet.'), ...(missing ? [missing] : []), ...(inBets.known ? overTime(inBets, 'bets') : []));
      reopen();
      return;
    }
    const recent = all.path.slice(-40), when = (p) => clock(p.start), size = (p) => (has(p.bet) ? whole(p.bet) : '–');
    $('money').replaceChildren(
      el('div', { class: 'money' },
        el('div', {}, el('p', { class: `hero ${mine.total > 0 ? 'won' : mine.total < 0 ? 'lost' : ''}`, id: 'profit' }, chips(mine.total)), el('p', { class: 'sub' }, mine.known ? `chips this session, after ${plural(mine.known, 'round')}` : 'chips this session. No rounds yet.')),
        el('dl', { class: 'stats' }, item('All time', chips(all.total), 'chips'), item('Average per round', chips(Math.round(all.total / all.known))), item('Best round', chips(all.best.profit)), item('Worst round', chips(all.worst.profit)), item('Chips now', has(wallet) ? whole(wallet) : '–'))),
      ...overTime(all, 'chips'),
      el('h3', {}, 'Profit of each round'),
      columns(recent.map((p) => ({ name: when(p), value: p.profit, rows: [['k-none', size(p), 'bet'], ['k-none', chips(p.total), 'running total']] })), {
        label: `Profit of the last ${plural(recent.length, 'round')} in chips. Running total ${chips(all.total)}.`, format: chips,
        head: ['Round at', 'Bet', 'Profit', 'Running total'], table: recent.slice().reverse().map((p) => [when(p), size(p), chips(p.profit), chips(p.total)]),
      }), ...(missing ? [missing] : []));
    reopen();
  }

  // Your real profit beside the best move every time with the same cards.
  function overTime(m, unit) {
    const inChips = unit === 'chips', show = inChips ? (v) => chips(Math.round(v)) : (v) => sign(v, 1), at = (p) => new Date(p.start).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return [
      el('h3', {}, inChips ? 'Total profit over time' : 'Total profit over time, in bets'),
      line([{ i: 0, total: 0, idealTotal: 0 }, ...m.path], {
        label: `Total profit over ${plural(m.known, 'round')}, in ${unit}. You ${show(m.total)}, with the best move every time ${show(m.ideal)}.`, format: show, height: 260, head: 'Round', when: (p) => (p.i ? `Round ${whole(p.i)}, ${at(p)}` : 'Start'),
        series: [{ key: 'total', name: 'You', long: 'Your profit', look: 'mine' }, { key: 'idealTotal', name: 'Best moves', long: 'Best move every time', look: 'best' }],
      }),
      el('p', { class: 'sub', id: 'versus' }, inChips ? versus(m) : versus(m, 'bets', (x) => x.toFixed(2))),
    ];
  }

  // ---------- statistics ----------

  const hands = (n) => `${n} hand${n === 1 ? '' : 's'}`;
  function drawStats() {
    const s = T.summary(rounds), known = s.hands - s.unknown;
    const item = (dt, dd, small) => el('div', {}, el('dt', {}, dt), el('dd', {}, dd, small ? el('small', {}, ` ${small}`) : null));
    const share = (n) => (known ? `${Math.round((100 * n) / known)}%` : '–');
    $('stats').replaceChildren(
      item('Hands', String(s.hands)), item('Won', share(s.won + s.blackjack)), item('Draw', share(s.draw)), item('Lost', share(s.lost)),
      item('Result', known ? sign(s.net, 1) : '–', 'bets'), item('Best move played', s.moves ? `${Math.round((100 * s.right) / s.moves)}%` : '–', s.moves ? `of ${s.moves}` : ''),
      item('Cost of other moves', s.moves ? s.cost.toFixed(2) : '–', 'bets'));

    const d = T.deckTest(rounds), odds = Math.exp(Math.abs(d.score));
    $('deck').replaceChildren(el('strong', {}, 'Does the deck carry over? '),
      d.verdict === 'carries' ? `Very likely yes, after ${hands(d.hands)}. Use “Deck carries over”.`
        : d.verdict === 'fresh' ? `Very likely no, after ${hands(d.hands)}. Use “Reshuffled every hand”.`
          : d.hands ? `Not clear yet after ${hands(d.hands)}${odds > 1.5 ? `; leaning ${d.score > 0 ? 'yes' : 'no'}, ${odds.toFixed(1)} to 1` : ''}. This can take well over 100 hands.`
            : 'Not tested yet. It starts when I see the discard tray empty, for example when you sit down at a new table.');

    $('csv').disabled = !rounds.length;
    if (!editing) drawRounds(); // a hand you are correcting must not be wiped by the next one
  }

  // ---------- the list of hands, and correcting them ----------

  const LISTED = 15, sameHand = (a, b) => a.start === b.start && a.session === b.session; // the profit can still arrive while you edit, in a new copy
  function drawRounds() {
    const recent = (every ? rounds : rounds.slice(-LISTED)).slice().reverse();
    const cards = (list) => list.map((c) => c.replace(/[hdcs]$/, (x) => SUITS[x])).join(' ');
    $('rounds').replaceChildren(...(recent.length ? [
      el('thead', {}, el('tr', {}, ...['Edit', 'Time', 'Your cards', 'Dealer', 'Result', 'Bet', 'Profit', 'Notes'].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, ...recent.flatMap((r) => [el('tr', {},
        el('td', {}, el('button', { type: 'button', class: 'edit', 'aria-label': `Edit the hand of ${clock(r.start)}`, disabled: !!editing, onclick: () => { editing = r; drawRounds(); } }, 'Edit')),
        el('td', {}, clock(r.start)),
        el('td', {}, r.hands.map((h) => `${cards(h.cards)}${h.total ? ` (${h.total})` : ''}`).join(' / ')),
        el('td', {}, `${cards(r.dealer.cards)}${r.dealer.total ? ` (${r.dealer.total})` : ''}`),
        el('td', {}, r.hands.map((h) => `${RESULTS[h.result] || 'Unknown'}${h.doubled ? ', doubled' : ''}`).join(' / ')),
        el('td', {}, has(r.bet) ? whole(r.bet) : '–'), el('td', {}, has(r.profit) ? chips(r.profit) : netOf(r) === null ? '–' : bets(netOf(r))),
        el('td', { class: 'wrap' }, [...(r.edited ? ['Corrected by you'] : []), ...r.problems, ...(r.moves || []).filter((m) => m.move !== m.best && m.cost > 1e-9 && !m.unsure).map((m) => `${m.hand.join(' ')} against ${m.up}: ${m.best} was better`)].join('; '))), ...(editing && sameHand(editing, r) ? [el('tr', {}, el('td', { colSpan: 8 }, editor(r)))] : [])])),
    ] : []));
    $('all-hands').hidden = rounds.length <= LISTED;
    $('all-hands').textContent = every ? `Show the last ${LISTED}` : `Show all ${rounds.length} hands`;
    $('all-hands').disabled = !!editing;
  }

  // The cards that were gone before a saved hand, as far as this page saw them.
  function goneBefore(r) {
    if (r.deck !== 'carry' || r.emptyTray) return [];
    const earlier = rounds.filter((x) => x.session === r.session && x.start < r.start), fresh = earlier.map((x) => x.emptyTray).lastIndexOf(true);
    return earlier.slice(Math.max(0, fresh)).flatMap((x) => dealt(x).ranks);
  }
  // One field for each thing you can change. The result and the profit follow the cards until you choose them yourself.
  function editor(r) {
    const id = (n) => `edit-${n}`, typed = (list) => list.join(' ').replace(/([\dAJQK])([hdcs])/g, (_, a, b) => a + SUITS[b]);
    const cards = (n, list) => el('input', { id: id(n), type: 'text', value: typed(list), autocomplete: 'off', spellcheck: false });
    const mine = r.hands.map((h, i) => ({
      cards: cards(`mine-${i}`, h.cards), doubled: el('input', { type: 'checkbox', checked: !!h.doubled }),
      result: el('select', { id: id(`result-${i}`) }, ...[...Object.entries(RESULTS), ['', 'Unknown']].map(([v, t]) => el('option', { value: v, selected: (h.result || '') === v }, t))),
    }));
    const house = cards('dealer', r.dealer.cards), number = (n, v, min) => el('input', { id: id(n), type: 'number', step: 'any', ...(min === undefined ? {} : { min }), value: has(v) ? String(v) : '' });
    const bet = number('bet', r.bet, 0), profit = number('profit', r.profit), wrong = el('p', { class: 'status bad', role: 'alert', hidden: true });
    let own = false; // did you type the profit yourself
    const count = () => {
      if (own || bet.value === '' || mine.some((m) => !m.result.value)) return;
      profit.value = String(mine.reduce((a, m) => a + T.NET[m.result.value] * (m.doubled.checked ? 2 : 1), 0) * Number(bet.value));
    };
    const reread = () => {
      wrong.hidden = true;
      const hands = mine.map((m) => T.readCards(m.cards.value)), d = T.readCards(house.value);
      if (d && hands.every(Boolean)) T.outcome(hands, d, r.split).forEach((o, i) => { if (o) mine[i].result.value = o; });
      count();
    };
    for (const n of [house, ...mine.map((m) => m.cards)]) n.addEventListener('input', reread);
    for (const n of [bet, ...mine.flatMap((m) => [m.result, m.doubled])]) n.addEventListener('input', count);
    profit.addEventListener('input', () => { own = profit.value !== ''; });
    const close = () => { editing = null; drawStats(); };
    const fail = (text) => { wrong.textContent = text; wrong.hidden = false; };
    async function keep(e) {
      e.preventDefault();
      const hands = mine.map((m) => ({ cards: T.readCards(m.cards.value), result: m.result.value, doubled: m.doubled.checked })), dealer = T.readCards(house.value);
      if (!dealer || hands.some((h) => !h.cards)) return fail('I can’t read those cards. Write them like 10♠ 7♣ or 10s 7c. The suit may be left out, and ? is a card nobody saw.');
      if (!dealer.length || hands.some((h) => h.cards.length < 2)) return fail('Every hand needs at least two cards, and the dealer at least one.');
      const i = rounds.findIndex((x) => sameHand(x, r));
      const next = T.amend(B, rules(), rounds[i], { hands, dealer, bet: bet.value === '' ? null : Number(bet.value), profit: profit.value === '' ? null : Number(profit.value) }, goneBefore(r));
      try { await api('/api/rounds', next); } catch (x) { return fail(`Not saved: ${x.message}. Is the reader window still open?`); }
      rounds[i] = next;
      if (last && last.start === r.start) last = next;
      recountWith(r, next);
      note('edited', { id: next.id, result: next.hands.map((h) => h.result), bet: next.bet, profit: next.profit });
      close(); drawMoney(); render();
    }
    const field = (label, input) => el('div', { class: 'field' }, el('label', { htmlFor: input.id }, label), input), split = mine.length > 1;
    return el('form', { class: 'edit-hand', onsubmit: keep, onkeydown: (e) => { if (e.key === 'Escape') close(); } },
      ...mine.flatMap((m, i) => [field(split ? `Your cards, hand ${i + 1}` : 'Your cards', m.cards), field(split ? `Result, hand ${i + 1}` : 'Result', m.result), el('label', { class: 'tick' }, m.doubled, ' Doubled')]),
      field('Dealer’s cards', house), field('Bet in chips', bet), field('Profit in chips', profit),
      el('div', { class: 'actions' }, el('button', { type: 'submit', class: 'primary' }, 'Save'), el('button', { type: 'button', onclick: close }, 'Cancel')), wrong);
  }
  // A corrected hand of this session also corrects the card count, unless the count started again after it.
  function recountWith(was, now) {
    if (was.start < since) return;
    const a = dealt(was), b = dealt(now);
    for (const x of a.ranks) { const i = seen.lastIndexOf(x); if (i >= 0) seen.splice(i, 1); }
    seen = seen.concat(b.ranks); unseen = Math.max(0, unseen - a.unseen + b.unseen); memo.clear(); keepCount();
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
  $('all-hands').addEventListener('click', () => { every = !every; drawRounds(); });
  $('reset-data').addEventListener('click', async () => {
    if (!window.confirm('Reset every statistic: hands, profit and loss, the card count, practice, the log and the table pictures? This cannot be undone.')) return;
    try {
      ipad.reset(); // stops the autopilot first, so nothing is added meanwhile
      await api('/api/reset-data', {});
      rounds = []; editing = null; taught = 0; model = R.prepare(window.CardModel); chipsNow = null; last = null; lastDeck = null;
      restart(null, Date.now(), 'reset');
      $('reset-status').textContent = 'Everything is back to zero.';
      drawStats(); drawMoney(); drawForget();
    } catch (e) { $('reset-status').textContent = `Could not reset: ${e.message}. Is the reader window still open?`; }
  });
  for (const k of ['pictures', 'point', 'speak']) $(k).addEventListener('change', (e) => { store(`live-${k}`, e.target.checked ? 'yes' : 'no'); aim = ''; note('setting', { name: k, on: e.target.checked }); if (at) guide(); });
  $('forget').addEventListener('click', async () => { await save('/api/forget', {}); taught = 0; model = R.prepare(window.CardModel); drawForget(); });
  for (const i of document.querySelectorAll('input[name=mode]')) i.addEventListener('change', () => { mode = i.value; store('live-mode', mode); note('setting', { name: 'deck', value: mode }); render(); });
  $('recount').addEventListener('click', () => restart(null, Date.now(), 'you'));

  loadCount();
  model = R.prepare(window.CardModel);
  note('session', { rules: rules(), deck: mode, window: [innerWidth, innerHeight], pictures: $('pictures').checked, point: $('point').checked, speak: $('speak').checked });
  render(); drawStats(); drawMoney(); drawForget();
  Promise.all([api('/api/rounds'), api('/api/samples'), api('/api/where')]).then(([r, s, w]) => {
    rounds = T.latest(r.concat(rounds));
    model.ranks.push(...R.prepare({ ranks: s.filter((x) => T.RANKS.includes(x.label)) }).ranks);
    taught += s.length;
    $('where').textContent = `Everything is saved on this PC in ${w.folder}`;
    drawStats(); drawMoney(); drawForget();
  }).catch((e) => { trouble = `Could not load earlier hands: ${e.message}. Start the page with “Start live reader”.`; showStatus(); });
  setTimeout(() => { edgeWith([]); drawCount(); }, 400); // slow, so after the page is on screen

  // An open page keeps running the code it was loaded with. Compare it with the files now and then, and say when they
  // changed. The same new files must be there twice, so a file that is just being written does not count.
  const own = ['/', ...[...document.querySelectorAll('script[src], link[rel=stylesheet]')].map((x) => x.getAttribute('src') || x.getAttribute('href'))];
  const readOwn = async () => (await Promise.all(own.map(async (f) => { const r = await fetch(f, { cache: 'no-store' }); if (!r.ok) throw new Error(f); return r.text(); }))).join('\n');
  let loaded = null, newer = null;
  async function checkOwn() {
    if (!$('newer').hidden) return;
    const text = await readOwn().catch(() => null); // the reader window may be closed
    if (text === null) return;
    if (loaded === null) loaded = text;
    else if (text !== loaded && text === newer) { $('newer').hidden = false; note('newer'); }
    newer = text;
  }
  $('newer-go').addEventListener('click', () => location.reload());
  checkOwn();
  setInterval(checkOwn, 60000);
  window.addEventListener('focus', checkOwn);

  const timer = new Worker('tick.js');
  timer.onmessage = () => { try { if (stream) tick(); } finally { timer.postMessage(0); } };
})();
