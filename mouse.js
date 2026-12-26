'use strict';
// Runs ipad-mouse.ps1, which makes this PC a Bluetooth mouse for the iPad, and passes it commands.
const path = require('path');
const { spawn } = require('child_process');

const start = () => spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'ipad-mouse.ps1')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });

module.exports = function createMouse(open = start) {
  const OFF = { state: 'off', text: '' };
  let child = null, now = OFF, next = 1;
  const waiting = new Map();
  const settle = (id, error) => { const w = waiting.get(id); if (!w) return; waiting.delete(id); clearTimeout(w.timer); if (error) w.bad(new Error(error)); else w.good(); };

  function gone(me, text) {
    if (child !== me) return;
    child = null;
    now = now.state === 'error' ? now : { state: 'error', text };
    for (const id of [...waiting.keys()]) settle(id, now.text);
  }
  return {
    state: () => now,
    start() {
      if (child) return now;
      if (open === start && process.platform !== 'win32') return (now = { state: 'error', text: 'This part only works on Windows.' });
      now = { state: 'starting', text: 'Starting Bluetooth.' };
      const me = (child = open());
      let rest = '';
      me.stdout.setEncoding('utf8');
      me.stdout.on('data', (d) => {
        const parts = (rest + d).split('\n');
        rest = parts.pop();
        for (const line of parts) {
          let o;
          try { o = JSON.parse(line); } catch { continue; }
          if (child !== me) return;
          if (o.state) now = { state: o.state, text: String(o.text || '') };
          else settle(o.id, o.ok ? '' : o.error || 'It did not work.');
        }
      });
      me.stdin.on('error', () => {}); // it ended; 'exit' reports it
      me.on('error', (e) => gone(me, `Could not start Bluetooth: ${e.message}`));
      me.on('exit', () => gone(me, 'The Bluetooth helper stopped.'));
      return now;
    },
    stop() { const me = child; child = null; now = OFF; for (const id of [...waiting.keys()]) settle(id, 'Stopped.'); if (me) me.stdin.end(); return now; },
    send(what, x, y) {
      if (!child || now.state !== 'connected') return Promise.reject(new Error('The iPad is not connected.'));
      return new Promise((good, bad) => {
        const id = next++;
        waiting.set(id, { good, bad, timer: setTimeout(() => settle(id, 'The iPad did not answer in time.'), 9000) });
        child.stdin.write(`${id} ${what} ${x.toFixed(5)} ${y.toFixed(5)}\n`);
      });
    },
  };
};
