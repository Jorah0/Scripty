/* Makes sounds and music on this PC with sa3-generate (sa3.cpp, Stable Audio 3). One short run per sound: nothing stays in the graphics card's
   memory and no port is opened. Its flags were checked against tools/sa3-generate.cpp at v0.2.7. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LIMITS = { sounds: [0.5, 30], music: [10, 120] }; // seconds
const MODEL = { sounds: 'small-sfx', music: 'small-music' };
const clean = t => String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 600);
const clampTo = ([lo, hi], v) => Math.max(lo, Math.min(hi, Number(v) || lo));
/** Everything is relative to the program's folder, so a user name with any letters in it cannot break a path. */
function argsFor({ pack, prompt, seconds, seed, out }) {
  return ['--model', MODEL[pack], '--encoding', 'f16', '--models-dir', 'models', '--prompt', prompt, '--duration', String(clampTo(LIMITS[pack], seconds)), '--seed', String(seed), '--out', out];
}
/** run(exe, args, { cwd, timeout }) -> resolves when the program ended well, rejects with { stderr } otherwise. */
function createSoundMaker({ packs, run }) {
  let queue = Promise.resolve();
  async function make(pack, prompt, seconds) {
    if (!Object.hasOwn(MODEL, pack)) throw new Error('Unknown kind of sound.');
    prompt = clean(prompt);
    if (!prompt) throw new Error('Describe the sound first.');
    if (!packs.ready(pack)) throw new Error('Install it first.');
    const cwd = packs.path(pack), out = 'out-' + crypto.randomUUID() + '.wav', seed = crypto.randomInt(1, 2 ** 31);
    try {
      await run(path.join(cwd, 'sa3-generate.exe'), argsFor({ pack, prompt, seconds, seed, out }), { cwd, timeout: 600000 })
        .catch(e => { throw new Error('The sound could not be made on this PC. ' + (/memory/i.test(e.stderr || '') ? 'There is not enough free graphics memory: close a game or another AI program and try again.' : clean(String(e.stderr || e.message).split('\n').filter(l => /error|fail/i.test(l)).pop()).slice(0, 200))); });
      return { data: await fs.promises.readFile(path.join(cwd, out)), seed };
    } finally { await fs.promises.rm(path.join(cwd, out), { force: true, maxRetries: 5 }).catch(() => {}); } // a virus scanner holding the file must not cost the finished sound
  }
  return { make: (...a) => (queue = queue.catch(() => {}).then(() => make(...a))) }; // one at a time: two would not fit on most cards
}
module.exports = { createSoundMaker, argsFor, LIMITS, clampTo };
