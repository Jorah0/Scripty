/* Denwright's Hushfang tether: Denwright leaves the hash of a key in a small file, and Hushfang, which has the key, plays Scripty's cue sounds.
   Scripty answers with the port it listens on. No file: nothing happens. Only this PC's own user can write there. Runs in the main process. */
'use strict';
const fs = require('fs');
const path = require('path');

function createTether({ dir, routing }) {
  const file = path.join(dir, 'scripty.json'), here = path.join(dir, 'scripty.here.json');
  let said = '', busy = false, timer = null;
  function offered() {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return e.code === 'ENOENT' ? '' : null; }
    try { const m = JSON.parse(text); return m && m.v === 1 && /^[0-9a-f]{64}$/.test(m.hash) ? m.hash : null; } catch { return null; }
  }
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const hash = offered();
      if (hash === null) return; // not something to go by: looked at again
      const port = await routing.tether(hash);
      if (!hash) { if (said) fs.rmSync(here, { force: true }); said = ''; return; }
      const text = JSON.stringify({ v: 1, port });
      if (text === said) return;
      fs.writeFileSync(here + '.new', text); fs.renameSync(here + '.new', here); said = text;
    } catch { /* the folder cannot be written now: tried again */ } finally { busy = false; }
  }
  return { tick, start() { tick(); timer = setInterval(tick, 3000); timer.unref(); }, stop() { clearInterval(timer); } };
}

module.exports = { createTether };
