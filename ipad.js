/* The part of the live page that connects the iPad, sets the aim, passes on your taps and starts the presser. */
(function () {
  'use strict';
  const P = window.Presser, R = window.Reader, C = window.Cockpit;
  const { el, api, store, load, loadJson, plural, sign } = window.Shared;
  const $ = (id) => document.getElementById(id);

  const REST = [1100, 868]; // empty carpet above the buttons. A pointer left on a button would hide its word.

  // picture(): { at, frame, live }. look(): { reading, state, view, wager, edge, chips, buyIn }. advise: as for the autopilot.
  window.Ipad = function createIpad({ picture, look, advise, log = () => {} }) {
    let link = { state: 'off', text: '' }, aim = loadJson('ipad-aim-1'), aiming = null, starting = null, note = '', shown = '', now = null, broke = '', hush = 0, running = false, asked = '';

    const go = (what, [x, y]) => api('/api/ipad', { do: what, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) });
    // Every press goes in the log, also one that did not arrive.
    async function press(spot, who) {
      const at = { ...who, x: Number(spot[0].toFixed(3)), y: Number(spot[1].toFixed(3)) };
      try { await go('press', spot); } catch (e) { log('press', { ...at, sent: false }); throw e; }
      log('press', { ...at, sent: true });
    }
    const place = (button) => {
      const target = button === 'rebuy' || button === 'play' ? R.BUYIN[button] : button === 'wager' ? R.BETTING.spot : button.startsWith('chip-') ? R.BETTING.chips[Number(button.slice(5))] : R.BUTTONS[button];
      return P.aimAt(aim, ...target);
    };
    const presser = P.createPresser({ createAutopilot: window.Autopilot.createAutopilot, advise, press: async (button) => { await press(place(button), { by: 'autopilot', button }); await rest(); } });
    const rest = () => go('point', P.aimAt(aim, ...REST));
    // Your own taps: a click in the picture, or a key. The pointer then leaves the buttons, or it hides their words.
    const tapper = P.createTapper({ buttons: R.BUTTONS, press: async (spot) => { await press(spot, { by: 'you' }); if (picture().at) await rest().catch(() => {}); } });
    const tick = el('input', { type: 'checkbox', id: 'tap', checked: load('ipad-tap') !== 'no' }), tickRow = el('label', { class: 'tick', hidden: true, title: 'Keys: S stand, H hit, D double, P split' }, tick, ' Click to tap the iPad');
    const said = el('p', { class: 'tap-note', id: 'tap-note', role: 'status' }), nextStep = el('div', { class: 'next-step', id: 'ipad-next', hidden: true });
    $('speak').closest('label').after(tickRow); $('view').parentElement.append(said); $('view').parentElement.nextElementSibling.after(nextStep);

    const facts = () => { const seen = look(); return { connected: link.state === 'connected', aimed: !!aim && !aiming, ...seen, hold: seen.hold && $('ipad-deck').checked }; };
    presser.net = Number(load('ipad-net')) || 0; // kept over reloads and restarts, until you reset
    const keepNet = () => store('ipad-net', String(presser.net));

    // ---------- connecting ----------

    async function ask(body) {
      const before = link.state;
      try { link = await api('/api/ipad', body); } catch { link = { state: 'error', lost: true, text: 'The black reader window is closed or not answering. Start it again with “Start live reader”; the iPad then connects by itself.' }; }
      if (link.state !== before) log('ipad', { link: link.state });
      if (link.state === 'connected' && before !== 'connected') store('ipad-on', 'yes'); // connect again by itself from now on, until you press Disconnect
      if (link.state === 'connected' && before !== 'connected' && !aim) $('ipad').open = true; // one step is still missing
      if (picture().live) draw(); else step(Date.now()); // with a picture, every picture is a step
    }
    const joined = () => link.state !== 'off' && link.state !== 'error';

    // ---------- aiming ----------

    // The first time, the usual place of the table on an iPad is tried, so one "yes" can be enough.
    function startAim(guess = false) {
      const { at } = picture();
      note = '';
      if (!at || at.zoom) { tell(next()); return draw(); } // zoomed in, the aim would be wrong
      aiming = { pairs: [], check: false };
      if (guess) visit(P.USUAL); else nextSpot();
      $('view').scrollIntoView({ block: 'center' }); // the clicks go in the picture, which may be far up the page
    }
    async function nextSpot() {
      const spot = P.TARGETS[aiming.pairs.length];
      if (spot) { draw(); return showSpot(spot); }
      const found = P.solveAim(aiming.pairs);
      if (!found) { aiming = null; note = 'Those clicks did not fit together. Press Set the aim and try again, clicking the middle of the pointer each time.'; return draw(); }
      return visit(found);
    }
    // Visit the buttons without pressing, so you can see whether it is right.
    async function visit(found) {
      const mine = aiming;
      mine.check = found; draw();
      for (let i = 0; aiming === mine; i++) {
        const b = ['stand', 'hit', 'double', 'split'][i % 4];
        try { await go('point', P.aimAt(found, ...R.BUTTONS[b])); } catch (e) { if (aiming === mine) failAim(e); return; }
        await new Promise((r) => setTimeout(r, 1100));
      }
    }
    // The iPad hides a resting pointer, so it is sent again until you have clicked.
    async function showSpot(spot) {
      const mine = aiming, n = aiming.pairs.length;
      while (aiming === mine && aiming.pairs.length === n) {
        try { await go('point', spot); } catch (e) { if (aiming === mine) failAim(e); return; }
        await new Promise((r) => setTimeout(r, 900));
      }
    }
    function failAim(e) { aiming = null; note = `Aiming stopped: ${e.message}`; draw(); }
    $('view').addEventListener('click', (e) => {
      const { at, frame, live } = picture(), box = $('view').getBoundingClientRect(), x = ((e.clientX - box.left) / box.width) * frame.width, y = ((e.clientY - box.top) / box.height) * frame.height;
      if (!aiming) { if (live) byHand((t) => t.click(aim, x, y), true); return; }
      if (aiming.check || !at || at.zoom) return;
      aiming.pairs.push({ seen: [(x - at.x) / at.k, (y - at.y) / at.k], sent: P.TARGETS[aiming.pairs.length] });
      nextSpot();
    });

    // ---------- tapping by hand ----------

    function tell(text) { said.textContent = text; clearTimeout(hush); hush = setTimeout(() => { said.textContent = ''; }, 7000); }
    // One click or key of yours is one tap. `clicked`: say what is missing; a stray key stays silent.
    async function byHand(tap, clicked) {
      if (aim && !tick.checked) return;
      const missing = link.state !== 'connected' ? (joined() ? next() : 'To tap the iPad from here, connect it first, at the bottom of this page.') : !aim ? 'One step is left before a click here reaches the iPad: press Set the aim.' : '';
      if (missing) { if (clicked) { $('ipad').open = true; tell(missing); } return; }
      if (presser.on || starting) return tell('The autopilot is pressing. Press Stop or Esc first.');
      const { at, frame } = picture(), t = tap(tapper);
      if (!t) return;
      if (t.why) return tell(at && at.zoom && /see the table/.test(t.why) ? 'Untick ZOOM in the game once, so I can find the table. After that a click works.' : t.why);
      tell('');
      const ring = el('i', { class: 'tap-ring', 'aria-hidden': 'true', style: { left: `${(100 * t.spot[0]) / frame.width}%`, top: `${(100 * t.spot[1]) / frame.height}%` } });
      $('view').parentElement.append(ring); setTimeout(() => ring.remove(), 700);
      const wrong = await t.done;
      if (wrong) tell(wrong);
    }
    const typing = (n) => n.isContentEditable || /^(SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/^(checkbox|radio|button)$/.test(n.type));
    document.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || !aim || aiming || !picture().live || typing(e.target) || !/^[shdp]$/i.test(e.key)) return;
      byHand((t) => t.key(aim, e.key, look().reading, Date.now()), false);
    });
    tick.addEventListener('change', () => { store('ipad-tap', tick.checked ? 'yes' : 'no'); tell(''); draw(); });

    // ---------- playing ----------

    const amount = (k) => Math.max(0, Math.round(Number($(`ipad-${k}`).value)) || 0); // empty: no such limit
    async function toggle() {
      if (presser.on || starting) { starting = null; broke = ''; presser.stop('Stopped by you.'); step(Date.now()); return draw(); }
      const mine = starting = {};
      note = ''; draw();
      await tapper.idle(); // a tap of yours that is still on its way goes first
      try { await rest(); } catch (e) { if (starting !== mine) return; starting = null; note = `Could not start: ${e.message}`; return draw(); }
      if (starting !== mine) return; // stopped while the pointer was still on its way
      starting = null;
      presser.start(facts(), { hands: Number($('ipad-hands').value), loss: Number($('ipad-loss').value), bet: Number($('ipad-bet').value), follow: $('ipad-follow').checked, more: $('ipad-more').checked, ahead: $('ipad-ahead').checked, win: amount('win'), lose: amount('lose') });
      step(Date.now()); draw();
    }
    function step(time) {
      const was = presser.on;
      tapper.see({ ...picture(), reading: look().reading, time });
      now = presser.step(facts(), time);
      if (now.on !== running) { running = now.on; log('pressing', running ? { on: true, hands: Number($('ipad-hands').value), loss: Number($('ipad-loss').value), win: amount('win'), lose: amount('lose') } : { on: false, why: now.why, rounds: now.tally.rounds, net: now.tally.net }); }
      if (now.on) broke = ''; else if (was) broke = (now.rules.find((r) => !r.ok && r.stop === now.why) || {}).id || '';
      const key = JSON.stringify([message(), now.on, now.ready, now.rules, link, presser.net, look().wager, look().edge]);
      if (key !== shown) { shown = key; draw(); }
    }

    // ---------- drawing ----------

    // Why pressing by itself is off and what to do next, in the order the steps are done.
    function next() {
      const { at, live } = picture(), { reading } = look(), bad = now && now.rules.find((r) => !r.ok);
      const hand = tick.checked ? 'You can still press every button yourself: click it in the picture.' : 'You can still press every button yourself: tick “Click to tap the iPad” under the picture, then click the button there.';
      if (link.state !== 'connected') return link.text || 'Off. Press Connect the iPad to begin.';
      if (aiming) return 'Setting the aim. Follow the line on the picture.';
      if (!live) return `${link.text} Now choose the iPad window at the top of this page.`;
      if (at && at.zoom) return 'Untick ZOOM in the game. Zoomed in, I can’t find the table.';
      if (look().buyIn && aim && !bad) return 'The game asks how many chips to take. Press Start pressing: I then tick Auto-rebuy, press Play and go on.';
      if (!at || !reading) return 'I can’t see the blue table right now. Show the whole table in the window.';
      if (!aim) return `${link.text} Now press Set the aim, so I know where the buttons are on it.`;
      if (!bad) return 'Ready. Press Start pressing, or click in the picture yourself.';
      if (bad.id === 'alone') return `I can’t see that both other seats are free, so pressing by itself stays off. ${hand}`;
      return `${bad.stop} ${hand}`;
    }
    const message = () => {
      if (note) return [note, 'bad'];
      if (link.state === 'error') return [link.text, 'bad'];
      if (now && now.on) return [`${now.wait || (now.did ? `Pressed ${now.did}.` : 'Reading the table.')} ${plural(now.tally.rounds, 'hand')}, ${sign(now.tally.net, 1)} bets.`, 'good'];
      const ready = !!now && now.ready;
      // After it stopped, say why first. When one of the checks stopped it, the next step already says so.
      return [now && now.why && !broke ? (ready ? now.why : `${now.why} ${next()}`) : next(), ready ? 'good' : ''];
    };
    function draw() {
      const [text, tone] = message(), on = presser.on || !!starting;
      if ($('ipad-status').textContent !== text) $('ipad-status').textContent = text;
      $('ipad-status').className = `status ${tone}`;
      $('ipad-link').textContent = joined() ? 'Disconnect' : 'Connect the iPad';
      $('ipad-link').disabled = on || !!aiming;
      $('ipad-aim').textContent = aiming ? 'Cancel' : aim ? 'Set the aim again' : 'Set the aim';
      $('ipad-aim').disabled = on || link.state !== 'connected';
      $('ipad-go').textContent = on ? 'Stop (Esc)' : 'Start pressing';
      $('ipad-go').disabled = !on && (!now || !now.ready);
      $('ipad-hands').disabled = $('ipad-loss').disabled = $('ipad-follow').disabled = $('ipad-more').disabled = $('ipad-ahead').disabled = $('ipad-win').disabled = $('ipad-lose').disabled = $('ipad-deck').disabled = on; $('ipad-bet').disabled = on || $('ipad-follow').checked;
      const down = -presser.net, chips = (n) => Math.round(n).toLocaleString('en-US'), normal = $('ipad-follow').checked ? look().wager : Number($('ipad-bet').value);
      const bet = normal && P.nextBet(normal, { net: presser.net, edge: look().edge, behind: $('ipad-more').checked, ahead: $('ipad-ahead').checked });
      $('ipad-behind').textContent = `Since your last reset you are ${down ? `${down > 0 ? 'down' : 'up'} ${chips(Math.abs(down))} chips` : 'even'}.${normal ? ` Next automatic bet: ${chips(presser.on ? presser.within(bet) : amount('lose') ? Math.min(bet, Math.max(1000, Math.floor(amount('lose') / 500) * 500)) : bet)}, or less if you have fewer chips.` : ''}${presser.on ? ` Since you pressed Start: ${sign(presser.run, 0)} chips.` : ''}`;
      $('ipad-checks').replaceChildren(C.checks(now ? now.rules : []));
      $('view').classList.toggle('aiming', !!aiming && !aiming.check);
      $('view').classList.toggle('tappable', !!aim && !aiming && !on && tick.checked && link.state === 'connected' && picture().live);
      tickRow.hidden = !aim;
      const left = link.state === 'connected' && !aim && !aiming && picture().live;
      if (nextStep.hidden === left) nextStep.replaceChildren(...(left ? [el('span', {}, 'The iPad is connected. One step is left before I can press its buttons.'), el('button', { type: 'button', class: 'primary', onclick: () => startAim(true) }, 'Set the aim')] : []));
      nextStep.hidden = !left;
      $('aim-help').hidden = !aiming;
      // Only when the question changes: a button replaced halfway through a click loses that click.
      const question = !aiming ? '' : aiming.check ? 'check' : `click ${aiming.pairs.length}`, fresh = question !== asked;
      asked = question;
      if (aiming && fresh) $('aim-help').replaceChildren(...(aiming.check
        ? [el('span', {}, 'Look at the iPad. The pointer is visiting the four buttons: Stand, Hit, Double, Split. Is it on each one?'), el('button', { type: 'button', class: 'primary', onclick: () => { aim = aiming.check; aiming = null; store('ipad-aim-1', JSON.stringify(aim)); log('aim'); rest().catch(failAim); tell('Done. A click in this picture now taps the iPad. Keys: S stand, H hit, D double, P split.'); step(Date.now()); draw(); } }, 'Yes, use this'), el('button', { type: 'button', onclick: () => startAim() }, 'No, let me show you')]
        : [el('span', {}, `Click ${aiming.pairs.length + 1} of ${P.TARGETS.length}: find the pointer on the iPad, then click the same spot in this picture.`)]));
    }

    $('ipad-bet').addEventListener('change', () => {
      const input = $('ipad-bet');
      input.value = String(Math.max(1000, Math.min(10000, Math.round(Number(input.value) / 500) * 500 || 1000)));
      store('ipad-bet', input.value); draw();
    });
    const savedBet = Number(load('ipad-bet'));
    if (savedBet >= 1000 && savedBet <= 10000) $('ipad-bet').value = String(Math.round(savedBet / 500) * 500);
    $('ipad-follow').checked = load('ipad-follow') === 'yes';
    $('ipad-follow').addEventListener('change', (e) => { store('ipad-follow', e.target.checked ? 'yes' : 'no'); draw(); });
    $('ipad-more').checked = load('ipad-more') !== 'no';
    $('ipad-more').addEventListener('change', (e) => { store('ipad-more', e.target.checked ? 'yes' : 'no'); draw(); });
    $('ipad-ahead').checked = load('ipad-ahead') !== 'no';
    $('ipad-ahead').addEventListener('change', (e) => { store('ipad-ahead', e.target.checked ? 'yes' : 'no'); draw(); });
    $('ipad-deck').checked = load('ipad-deck') !== 'no';
    $('ipad-deck').addEventListener('change', (e) => store('ipad-deck', e.target.checked ? 'yes' : 'no'));
    for (const k of ['hands', 'loss']) { const s = $(`ipad-${k}`), v = load(`ipad-${k}`); if (v && [...s.options].some((o) => o.value === v)) s.value = v; s.addEventListener('change', () => store(`ipad-${k}`, s.value)); }
    for (const k of ['win', 'lose']) {
      const input = $(`ipad-${k}`);
      input.value = Number(load(`ipad-${k}`)) > 0 ? load(`ipad-${k}`) : '';
      input.addEventListener('change', () => { input.value = amount(k) ? String(Math.max(500, amount(k))) : ''; store(`ipad-${k}`, input.value); draw(); });
    }
    $('ipad-link').addEventListener('click', () => { const on = !joined(); store('ipad-on', on ? 'yes' : 'no'); ask({ do: on ? 'start' : 'stop' }); });
    $('ipad-aim').addEventListener('click', () => { if (aiming) { aiming = null; draw(); } else startAim(!aim); });
    $('ipad-go').addEventListener('click', toggle);
    document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (presser.on || starting) toggle(); else if (aiming) { aiming = null; draw(); } });
    // When the reader window was closed and opened again, the iPad is connected again without a click.
    // An error of Bluetooth itself, such as being switched off, waits for you.
    let again = 0;
    setInterval(async () => {
      const wanted = load('ipad-on') === 'yes';
      if (!joined() && !wanted) return;
      if (joined() || link.lost) await ask();
      if (wanted && link.state === 'off' && Date.now() - again > 10000) { again = Date.now(); await ask({ do: 'start' }); }
    }, 1000);
    ask(); // it may still be connected from before this page was opened again

    return { step, finished(r) { presser.finished(r); keepNet(); }, paid(start, profit) { presser.paid(start, profit); keepNet(); },
      get rounds() { return presser.rounds; },
      get on() { return presser.on; },
      get why() { return now && !now.on ? now.why : ''; },
      // rounds: hands of this run in the deck that ended. None: you started at a fresh table, so there is nothing to stop.
      deckDone(rounds) { if (rounds && $('ipad-deck').checked) presser.stop('The deck is finished, so I stopped. All its cards are listed under “Cards played”.'); },
      reset() { if (presser.on || starting) { starting = null; presser.stop('Stopped by the reset.'); } presser.net = 0; keepNet(); step(Date.now()); draw(); },
      halt(reason) { if (presser.on || starting) { broke = ''; presser.stop(reason); } starting = aiming = null; tapper.forget(); step(Date.now()); draw(); } };
  };
})();
