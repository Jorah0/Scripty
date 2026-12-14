/* Optional programs and AI models that run on this PC. Each is downloaded only when the user presses Install, from one fixed address, and is
   only ever used when its SHA-256 is the one written here. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const HF = 'https://huggingface.co/', SA3 = 'https://github.com/betweentwomidnights/sa3.cpp/releases/download/v0.2.7/sa3-v0.2.7-windows-x64-';
const ASR = HF + 'csukuangfj2/sherpa-onnx-nemotron-speech-streaming-en-0.6b-160ms-int8-2026-04-25/resolve/237e551abd7a411ef92d3595454d9f6ab5fe7d6c/';
const T5 = HF + 'thepatch/t5gemma-b-b-ul2-GGUF/resolve/26caadf5cb1b6523370caff61f6a32337f46625e/';
const SFX = HF + 'thepatch/stable-audio-3-small-sfx-GGUF/resolve/fcbd756cde8f9cc4d0213433d868063593d6ca22/', MUSIC = HF + 'thepatch/stable-audio-3-small-music-GGUF/resolve/e06bd8e9a23de11207334cb57c0599c9c3e5bc42/';
const f = (dir, base, name, size, sha, unzip) => ({ dir, name, url: base + name, size, sha, ...(unzip ? { unzip } : {}) });
const zip = (kind, size, sha, unzip) => ({ dir: 'sound', name: 'sa3-' + kind + '.zip', url: SA3 + kind + '.zip', size, sha, unzip });
// What the sound and the music model share. From the program's archives only the generator is taken out, not its server or training tools.
const TOOL = [
  zip('core', 6692151, '7a3836038cbc8715ce02800e48f1321741a19426b7d4dd424e771df74cd2575f', ['sa3-generate.exe', 'sa3.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu-alderlake.dll', 'ggml-cpu-cannonlake.dll', 'ggml-cpu-cascadelake.dll', 'ggml-cpu-haswell.dll',
    'ggml-cpu-icelake.dll', 'ggml-cpu-sandybridge.dll', 'ggml-cpu-skylakex.dll', 'ggml-cpu-sse42.dll', 'ggml-cpu-x64.dll', 'msvcp140.dll', 'vcomp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'LICENSE', 'THIRD_PARTY_NOTICES.md']),
  zip('vulkan', 12477404, 'ddce24d132e0c1093b260ce31d0dc59827aa7ec860d4471507beddb648e856fc', ['ggml-vulkan.dll']),
  f('sound/models', T5, 't5gemma-b-b-ul2-encoder-0.3B-v1.0-F16.gguf', 563243808, '26d7da5bdbe78b1bd11ac5e4b9b7a20ed43295bdd9eb3c1159b2cee004d9de43'),
  f('sound/models', T5, 't5gemma-b-b-ul2-v1.0-vocab.gguf', 13838496, 'd58ef75568789d5d394a67231c853803bd24778d136aa0d1990210bcdd485d32'),
];
const STABILITY = { name: 'Stability AI Community License', url: 'https://stability.ai/license' };
const PACKS = {
  speech: { label: 'Voice following', about: 'Hears where you are in the script. English. Runs on this PC: nothing you say is stored or leaves it.', licence: { name: 'NVIDIA Open Model License', url: 'https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/' }, files: [
    f('speech', ASR, 'encoder.int8.onnx', 652916849, '71111f61b18e1e65e01e369434a5c0434868d2f44892742ae54240600c681209'),
    f('speech', ASR, 'decoder.int8.onnx', 7257753, '0be9702c2f427a2b6bb241d298e0d3836a558de1f5b9fd3018f1cce6e2b3fa98'),
    f('speech', ASR, 'joiner.int8.onnx', 1735862, 'a35eac38a22ebceb04d230ed7afe0d68f446ba6914a036b97f14fece95967e23'),
    f('speech', ASR, 'tokens.txt', 8952, 'dc0b4584ab2e4ddbf888425c076c61b736e7356a015250db7d307e6f1a8188ff')] },
  sounds: { label: 'Sound maker', about: 'Makes sound effects from a description, on this PC and free of charge (Stable Audio 3 Small SFX). Best with a graphics card.', licence: STABILITY, files: [...TOOL,
    f('sound/models', SFX, 'stable-audio-3-small-sfx-conditioner-v1.0-F32.gguf', 793184, 'c4f253c47d8feadb236619b2fe72a5df9c6a99751382738ed4b96be7ad1bc517'),
    f('sound/models', SFX, 'stable-audio-3-small-sfx-dit-0.5B-v1.0-F16.gguf', 919265984, '5927385381d7d675839f27923705bb536638d45c95e344309136d88a93b30436'),
    f('sound/models', SFX, 'stable-audio-3-small-sfx-same-s-v1.0-F16.gguf', 216721696, 'e1854b7045a059f355639e0b92dd52a5f8701becb4a8a599035adb43124f4c89')] },
  music: { label: 'Music maker', about: 'Makes background music from a description, on this PC and free of charge (Stable Audio 3 Small Music). Best with a graphics card.', licence: STABILITY, files: [...TOOL,
    f('sound/models', MUSIC, 'stable-audio-3-small-music-conditioner-v1.0-F32.gguf', 793184, 'b9c24f2617a9b9a6ef28970b6d70cd6d97f39440c7c8f85720a6ecf8f0703862'),
    f('sound/models', MUSIC, 'stable-audio-3-small-music-dit-0.5B-v1.0-F16.gguf', 919265984, 'd00baebc5ed850701ff19904d750dd98c03fdadc7c24a8ab0abcad8efba36cb4'),
    f('sound/models', MUSIC, 'stable-audio-3-small-music-same-s-v1.0-F16.gguf', 216721728, 'ae34819e33cb188e54c4102125e0926d6739978772923b05e00ce9e74684e736')] },
};

const hashOf = file => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('error', rej).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))); });
/** dir: where they live. unzip(zip, into, names): takes these files out of an archive. onChange: something to show. packs: another list, for tests. */
function createPacks({ dir, fetchFn, unzip, onChange = () => {}, packs = PACKS, idleMs = 60000 }) {
  const at = x => path.join(dir, ...x.dir.split('/'), x.name), busy = new Map(), errors = {};
  const sizeOf = p => { try { return fs.statSync(p).size; } catch { return -1; } };
  /** A file has its own name only after its hash was right, so being there in full size is enough. */
  const have = x => sizeOf(at(x)) === x.size && (!x.unzip || (sizeOf(at(x) + '.ok') >= 0 && x.unzip.every(n => sizeOf(path.join(path.dirname(at(x)), n)) > 0))); // .ok: unpacking came to its end
  const ready = id => Object.hasOwn(packs, id) && packs[id].files.every(have);
  async function get(x, ctrl, got) {
    const to = at(x), part = to + '.part';
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (sizeOf(to) !== x.size) {
      let from = Math.max(0, sizeOf(part));
      if (from > x.size) { fs.rmSync(part); from = 0; }
      if (from < x.size) {
        let timer; const alive = () => { clearTimeout(timer); timer = setTimeout(() => ctrl.abort(new Error('The download stopped. Press Install to go on from where it was.')), idleMs); };
        try {
          alive();
          const r = await fetchFn(x.url, { signal: ctrl.signal, ...(from ? { headers: { Range: 'bytes=' + from + '-' } } : {}) });
          if (!r.ok || !r.body) throw new Error('The download server answered ' + r.status + '.');
          if (r.status !== 206) from = 0; // it sends all of it
          let n = from;
          await pipeline(Readable.fromWeb(r.body), async function* (src) { for await (const d of src) { alive(); n += d.length; if (n > x.size) throw new Error('The download is larger than it should be.'); got(n); yield d; } }, fs.createWriteStream(part, { flags: from ? 'a' : 'w' }), { signal: ctrl.signal });
        } finally { clearTimeout(timer); }
      }
      ctrl.signal.throwIfAborted();
      if (sizeOf(part) !== x.size) throw new Error('The download stopped. Press Install to go on from where it was.');
      if (await hashOf(part) !== x.sha) { fs.rmSync(part, { force: true }); throw new Error('A downloaded file is not the one Scripty expects, so it was deleted.'); }
      ctrl.signal.throwIfAborted();
      fs.renameSync(part, to);
    }
    got(x.size);
    if (x.unzip && !have(x)) { fs.rmSync(to + '.ok', { force: true }); await unzip(to, path.dirname(to), x.unzip); fs.writeFileSync(to + '.ok', ''); }
    if (!have(x)) throw new Error('A downloaded program could not be unpacked.');
  }
  return {
    ready,
    path: (id, ...more) => path.join(dir, ...packs[id].files[0].dir.split('/'), ...more),
    status: () => Object.fromEntries(Object.entries(packs).map(([id, p]) => {
      const size = p.files.reduce((s, x) => s + x.size, 0), left = p.files.filter(x => !have(x)).reduce((s, x) => s + x.size - Math.max(0, Math.min(x.size, sizeOf(at(x) + '.part'))), 0);
      return [id, { label: p.label, about: p.about, licence: p.licence, size, left, ready: ready(id), busy: busy.has(id), done: busy.has(id) ? busy.get(id).done : size - left, error: errors[id] || '' }];
    })),
    /** Resolves to true when it is ready, false when the user stopped it. What was downloaded is kept, and the next press goes on from there. */
    async install(id) {
      if (!Object.hasOwn(packs, id)) throw new Error('Unknown download.');
      if (ready(id)) return true;
      if (busy.size) throw new Error('Another download is running.'); // two packs share files
      const ctrl = new AbortController(), job = { ctrl, done: 0 }; let told = 0;
      busy.set(id, job); delete errors[id]; onChange();
      try {
        let before = 0;
        for (const x of packs[id].files) { await get(x, ctrl, n => { job.done = before + n; if (Date.now() - told > 300) { told = Date.now(); onChange(); } }); before += x.size; }
        return true;
      } catch (e) {
        if (job.stopped) return false;
        const why = e.code === 'ENOSPC' ? 'There is not enough free space on the disk.' : ctrl.signal.aborted && ctrl.signal.reason instanceof Error ? ctrl.signal.reason.message : e.cause || /fetch failed|terminated/.test(e.message) ? 'No connection to the download server. Press Install to try again.' : e.message;
        errors[id] = why; throw new Error(why);
      } finally { busy.delete(id); onChange(); }
    },
    stop(id) { const j = busy.get(id); if (j) { j.stopped = true; j.ctrl.abort(); } return !!j; },
    /** Only when the user asks. A file that another installed pack needs stays. */
    remove(id) {
      if (!Object.hasOwn(packs, id) || busy.size) throw new Error('A download is running.');
      const keep = new Set(Object.keys(packs).filter(k => k !== id && ready(k)).flatMap(k => packs[k].files.map(at)));
      for (const x of packs[id].files) if (!keep.has(at(x))) for (const p of [at(x), at(x) + '.part', at(x) + '.ok', ...(x.unzip || []).map(n => path.join(path.dirname(at(x)), n))]) fs.rmSync(p, { force: true });
      delete errors[id]; onChange();
    },
  };
}
module.exports = { createPacks, PACKS, hashOf };
