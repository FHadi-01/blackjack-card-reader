/* The part of the live page that connects the iPad, sets the aim and starts the presser. */
(function () {
  'use strict';
  const P = window.Presser, R = window.Reader, C = window.Cockpit;
  const { el, api, store, load, loadJson, plural, sign } = window.Shared;
  const $ = (id) => document.getElementById(id);

  const REST = [1100, 868]; // empty carpet above the buttons. A pointer left on a button would hide its word.

  // picture(): { at, frame, live }. look(): { reading, state, view }. advise: as for the autopilot.
  window.Ipad = function createIpad({ picture, look, advise }) {
    let link = { state: 'off', text: '' }, aim = loadJson('ipad-aim-1'), aiming = null, starting = null, note = '', shown = '', now = null;

    const go = (what, [x, y]) => api('/api/ipad', { do: what, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) });
    const place = (button) => P.aimAt(aim, ...R.BUTTONS[button]);
    const presser = P.createPresser({ createAutopilot: window.Autopilot.createAutopilot, advise, press: async (button) => { await go('press', place(button)); await rest(); } });
    const rest = () => go('point', P.aimAt(aim, ...REST));
    const facts = () => ({ connected: link.state === 'connected', aimed: !!aim && !aiming, ...look() });

    // ---------- connecting ----------

    async function ask(body) {
      try { link = await api('/api/ipad', body); } catch (e) { link = { state: 'error', text: `The reader window did not answer: ${e.message}` }; }
      if (picture().live) draw(); else step(Date.now()); // with a picture, every picture is a step
    }
    const joined = () => link.state !== 'off' && link.state !== 'error';

    // ---------- aiming ----------

    function startAim() {
      if (!picture().at) { note = 'Choose the iPad window first, with the table showing.'; return draw(); }
      note = ''; aiming = { pairs: [], check: false }; nextSpot();
      $('view').scrollIntoView({ block: 'center' }); // the clicks go in the picture, which may be far up the page
    }
    async function nextSpot() {
      const spot = P.TARGETS[aiming.pairs.length];
      if (spot) { draw(); return showSpot(spot); }
      const found = P.solveAim(aiming.pairs);
      if (!found) { aiming = null; note = 'Those clicks did not fit together. Press Set the aim and try again, clicking the middle of the pointer each time.'; return draw(); }
      // Visit the buttons without pressing, so you can see whether it is right.
      aiming.check = found; draw();
      for (let i = 0; aiming && aiming.check === found; i++) {
        const b = ['stand', 'hit', 'double', 'split'][i % 4];
        try { await go('point', P.aimAt(found, ...R.BUTTONS[b])); } catch (e) { if (aiming) failAim(e); return; }
        await new Promise((r) => setTimeout(r, 1100));
      }
    }
    // The iPad hides a resting pointer, so it is sent again until you have clicked.
    async function showSpot(spot) {
      const mine = aiming, n = aiming.pairs.length;
      while (aiming === mine && aiming.pairs.length === n) {
        try { await go('point', spot); } catch (e) { if (aiming) failAim(e); return; }
        await new Promise((r) => setTimeout(r, 900));
      }
    }
    function failAim(e) { aiming = null; note = `Aiming stopped: ${e.message}`; draw(); }
    $('view').addEventListener('click', (e) => {
      const { at, frame } = picture();
      if (!aiming || aiming.check || !at) return;
      const box = $('view').getBoundingClientRect(), x = ((e.clientX - box.left) / box.width) * frame.width, y = ((e.clientY - box.top) / box.height) * frame.height;
      aiming.pairs.push({ seen: [(x - at.x) / at.k, (y - at.y) / at.k], sent: P.TARGETS[aiming.pairs.length] });
      nextSpot();
    });

    // ---------- playing ----------

    async function toggle() {
      if (presser.on || starting) { starting = null; presser.stop('Stopped by you.'); step(Date.now()); return draw(); }
      const mine = starting = {};
      note = ''; draw();
      try { await rest(); } catch (e) { if (starting !== mine) return; starting = null; note = `Could not start: ${e.message}`; return draw(); }
      if (starting !== mine) return; // stopped while the pointer was still on its way
      starting = null;
      presser.start(facts(), { hands: Number($('ipad-hands').value), loss: Number($('ipad-loss').value) });
      step(Date.now()); draw();
    }
    function step(time) {
      now = presser.step(facts(), time);
      const key = JSON.stringify([now.on, now.why, now.did, now.wait, now.rules, now.tally, link]);
      if (key !== shown) { shown = key; draw(); }
    }

    // ---------- drawing ----------

    const message = () => {
      if (note) return [note, 'bad'];
      if (link.state === 'error') return [link.text, 'bad'];
      if (now && now.on) return [`${now.wait || (now.did ? `Pressed ${now.did}.` : 'Reading the table.')} ${plural(now.tally.rounds, 'hand')}, ${sign(now.tally.net, 1)} bets.`, 'good'];
      if (now && now.why) return [now.why, ''];
      return [link.text || 'Off. Nothing is pressed until you start it.', link.state === 'connected' ? 'good' : ''];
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
      $('ipad-hands').disabled = $('ipad-loss').disabled = on;
      $('ipad-checks').replaceChildren(C.checks(now ? now.rules : []));
      $('view').classList.toggle('aiming', !!aiming && !aiming.check);
      $('aim-help').hidden = !aiming;
      if (aiming) $('aim-help').replaceChildren(...(aiming.check
        ? [el('span', {}, 'The pointer on the iPad is visiting the four buttons. Is it on each one?'), el('button', { type: 'button', class: 'primary', onclick: () => { aim = aiming.check; aiming = null; store('ipad-aim-1', JSON.stringify(aim)); rest().catch(failAim); draw(); } }, 'Yes, use this'), el('button', { type: 'button', onclick: startAim }, 'No, aim again')]
        : [el('span', {}, `Click ${aiming.pairs.length + 1} of ${P.TARGETS.length}: find the pointer on the iPad, then click the same spot in this picture.`)]));
    }

    for (const k of ['hands', 'loss']) { const s = $(`ipad-${k}`), v = load(`ipad-${k}`); if (v && [...s.options].some((o) => o.value === v)) s.value = v; s.addEventListener('change', () => store(`ipad-${k}`, s.value)); }
    $('ipad-link').addEventListener('click', () => ask({ do: joined() ? 'stop' : 'start' }));
    $('ipad-aim').addEventListener('click', () => { if (aiming) { aiming = null; draw(); } else startAim(); });
    $('ipad-go').addEventListener('click', toggle);
    document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (presser.on || starting) toggle(); else if (aiming) { aiming = null; draw(); } });
    setInterval(() => { if (joined()) ask(); }, 1000);
    ask(); // it may still be connected from before this page was opened again

    return { step, finished: (r) => presser.finished(r), halt(reason) { if (presser.on || starting) presser.stop(reason); starting = aiming = null; step(Date.now()); draw(); } };
  };
})();
