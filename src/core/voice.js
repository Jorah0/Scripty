/* AI voices (ElevenLabs): the only code that talks to the service, and the store of finished lines. Design: docs/superpowers/specs/2026-11-30-ai-voice-design.md
   Nothing here starts by itself: make() is called when the user has seen the cost and pressed the button. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const W = require('./wav.js');
const K = require('./scriptkit.js');

const HOST = 'https://api.elevenlabs.io'; // the only place the key, a line or a request ever goes
const VOICE_ID = /^[A-Za-z0-9]{8,64}$/, MODEL_ID = /^[a-z0-9_]{3,60}$/, FILE_ID = /^voice-[0-9a-f]{40}$/;
const FORMATS = ['pcm_48000', 'mp3_44100_192', 'mp3_44100_128']; // best first; what a plan refuses is skipped
const MAX_BYTES = 120 * 1024 * 1024, MAX_JSON = 8 * 1024 * 1024, MAX_WAV = 200 * 1024 * 1024, DEFAULT_MODEL = 'eleven_multilingual_v2';
const SOUND_MODEL = 'eleven_text_to_sound_v3', SOUND_FORMATS = ['wav_48000', 'mp3_44100_192', 'mp3_44100_128'], SOUND_RATE = 40, SOUND_MAX = 200; // credits per second when the length is given (documentation, 2026-12)
const MAX_CHARS = 12000, MAX_LINES = 5000; // about 13 minutes of speech: anything longer than 20 could be paid for and then not stored
// From the documentation (2026-11-30): what each model does not take. Anything else is learned from the service's own list.
const KNOWN = {
  eleven_multilingual_v2: { name: 'Multilingual v2', max: 10000, rate: 1, no: ['lang'] },
  eleven_v3: { name: 'Eleven v3 (expressive)', max: 5000, rate: 1, tags: true, no: ['speed', 'similarity', 'boost'] },
  eleven_v4: { name: 'Eleven v4', max: 100000, rate: 1, tags: true, no: ['style', 'speed'] },
  eleven_flash_v2_5: { name: 'Flash v2.5 (half price)', max: 40000, rate: 0.5, no: [] },
};
const inRange = (lo, hi) => v => (v != null && v !== '' && Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : null);
const FIELDS = [ // key, setting, name on screen, name in the request, is it inside voice_settings, value or null
  ['stability', 'voiceStability', 'Stability', 'stability', true, inRange(0, 1)],
  ['similarity', 'voiceSimilarity', 'Similarity', 'similarity_boost', true, inRange(0, 1)],
  ['style', 'voiceStyle', 'Style', 'style', true, inRange(0, 1)],
  ['speed', 'voiceSpeed', 'Speed', 'speed', true, inRange(0.7, 1.2)],
  ['boost', 'voiceBoost', 'Speaker boost', 'use_speaker_boost', true, v => (v === 'on' ? true : v === 'off' ? false : null)],
  ['seed', 'voiceSeed', 'Seed', 'seed', false, v => (Number.isSafeInteger(v) && v >= 0 && v <= 4294967295 ? v : null)],
  ['lang', 'voiceLang', 'Language code', 'language_code', false, v => (typeof v === 'string' && /^[a-z]{2,3}$/.test(v.trim().toLowerCase()) ? v.trim().toLowerCase() : null)],
  ['normalize', 'voiceNormalize', 'Text normalization', 'apply_text_normalization', false, v => (v === 'on' || v === 'off' ? v : null)],
];
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);

/** What a model takes. info: that model in the service's list ({ style, boost, max, rate }), if known. */
function capsOf(id, info) {
  const k = Object.hasOwn(KNOWN, id) ? KNOWN[id] : {}, i = info || {};
  return { id, no: new Set([...(k.no || []), ...(i.style === false ? ['style'] : []), ...(i.boost === false ? ['boost'] : [])]), tags: !!k.tags || /^eleven_v[34]/.test(id), max: Math.min(MAX_CHARS, i.max || k.max || 5000), rate: i.rate != null ? i.rate : k.rate != null ? k.rate : 1 };
}
const modelOf = o => (typeof o.voiceModel === 'string' && MODEL_ID.test(o.voiceModel) ? o.voiceModel : DEFAULT_MODEL);
/** Settings the user changed that this model does not take, by the names on screen. */
const unused = (o, caps) => FIELDS.filter(([k, s, , , , value]) => (value(o[s]) != null ? caps.no.has(k) : k === 'lang' && typeof o[s] === 'string' && o[s].trim() !== '')).map(f => f[2]); // a language code that is none is not sent either, and said
/** The text that is sent: plain words, or for a model that reads them with (directions) as [tags]. */
function lineText(line, caps, o) {
  if (!caps.tags || o.voiceTags === false) return line.text;
  // what the reader skips, by the reader's own rule: a direction with a pair of its own is one tag
  return line.say.replace(K.PARENS, m => { const d = m.slice(1, -1).replace(/[()（）]/g, '').trim(); return d && d.length <= 80 ? '[' + d + ']' : ' '; }).replace(/[*_#>`~]/g, '').replace(/\s+/g, ' ').trim();
}
function request(line, o, caps) {
  const body = { text: lineText(line, caps, o), model_id: caps.id };
  for (const [k, s, , name, inside, value] of FIELDS) {
    const v = value(o[s]);
    if (v == null || caps.no.has(k)) continue;
    if (inside) (body.voice_settings = body.voice_settings || {})[name] = v; else body[name] = v;
  }
  return body;
}
const idOf = (voice, body) => 'voice-' + crypto.createHash('sha256').update(JSON.stringify([1, voice, body])).digest('hex').slice(0, 40);

/** fetchFn, key() and enabled() come from main; dir is where finished lines are kept; load/save keep the list of voices and models. */
function createVoice({ dir, key, enabled, options, load, save, fetchFn, wait = ms => new Promise(r => setTimeout(r, ms)), idleMs = 60000, headMs = 300000 }) {
  let format = 0, left = null, tier = '', approved = new Set(); // lines whose cost the user was shown
  let quote = null, soundFormat = 0; // the sounds whose cost the user was shown last
  const refused = []; // { model, voice, key, value }: what the service turned down, so it is not tried with every line
  const isRefused = (model, voice, key, value) => refused.some(x => x.model === model && (voice === null || x.voice === voice) && x.key === key && x.value === value);
  const pending = new Map(), busy = new Map(); // answers not stored yet; requests under way
  const raw = load(), kept = raw && typeof raw === 'object' ? raw : {}, list = a => (Array.isArray(a) ? a : []).filter(x => x && typeof x === 'object');
  const cleanVoices = a => [...new Map(list(a).filter(v => typeof v.id === 'string' && VOICE_ID.test(v.id)).map(v => [v.id, { id: v.id, name: clean(v.name, 80) || v.id, about: clean(v.about, 120) }])).values()].slice(0, 1000);
  const num = (v, hi) => (Number.isFinite(v) && v > 0 && v <= hi ? v : null);
  const cleanModels = a => list(a).filter(m => typeof m.id === 'string' && MODEL_ID.test(m.id)).slice(0, 100).map(m => ({ id: m.id, name: clean(m.name, 60) || m.id, style: m.style !== false, boost: m.boost !== false, max: num(m.max, 1e6), rate: num(m.rate, 100) }));
  let voices = cleanVoices(kept.voices), models = cleanModels(kept.models);
  const caps = o => { const id = modelOf(o); return capsOf(id, models.find(m => m.id === id)); };
  const opts = () => { const o = options(); return o && typeof o === 'object' ? o : {}; };
  const fileOf = id => path.join(dir, id + '.wav');

  // ---------- the service ----------
  function explain(status, text) {
    let d = null;
    try { d = JSON.parse(text).detail; } catch { /* not its own answer */ }
    const items = list(d), one = d && typeof d === 'object' && !items.length && !Array.isArray(d) ? d : {}, k = key();
    const code = clean(one.code || one.status, 60), said = items.length ? items.map(x => (Array.isArray(x.loc) ? x.loc.join('.') : '') + ' ' + x.msg).join('; ') : one.message || (typeof d === 'string' ? d : '');
    const words = clean(k ? String(said).split(k).join('[key]') : said, 200);
    const named = [one.param, code, items.length ? words : '', /invalid_(voice_settings|parameters|output_format)|output_format|subscription|feature/.test(code) ? words : ''].map(x => clean(x, 400)).join(' ');
    const what = /quota|credits/.test(code) || status === 402 ? 'ElevenLabs: you are out of credits (or over this key’s limit).'
      : status === 401 ? 'ElevenLabs does not accept this API key.'
      : status === 429 ? 'ElevenLabs is busy or the plan’s limit of requests is reached. Try again in a minute.'
      : /voice_not_found|voice_access|invalid_voice_id/.test(code) ? 'ElevenLabs: this voice is not available to your account.'
      : status === 403 ? 'ElevenLabs: your plan or key does not allow this.'
      : 'ElevenLabs answered with an error (' + status + ').';
    const whole = what + (words ? ' ' + words : '') + (code && !words.includes(code) ? ' [' + code + ']' : ''), e = new Error(k ? whole.split(k).join('[key]') : whole);
    return Object.assign(e, { status, code, named });
  }
  /** One request, read to its end or given up on: { status, type, data }. */
  async function ask(url, body, max) {
    const k = key();
    if (!k) throw new Error('Add your ElevenLabs API key on the AI page first.');
    if (!url.startsWith(HOST + '/')) throw new Error('Not allowed.');
    const ctrl = new AbortController();
    let timer, fail;
    const gone = new Promise((_, no) => { fail = no; }); gone.catch(() => {});
    const step = (p, ms = idleMs) => { clearTimeout(timer); timer = setTimeout(() => { fail(new Error('ElevenLabs stopped answering.')); ctrl.abort(); }, ms); return Promise.race([p, gone]); };
    try {
      const r = fetchFn(url, { method: body ? 'POST' : 'GET', redirect: 'error', signal: ctrl.signal, headers: { 'xi-api-key': k, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const res = await step(r.catch(() => { throw new Error('Could not reach ElevenLabs. Check your internet connection.'); }), body ? headMs : idleMs); // a long line takes long to make, and giving up does not give the credits back
      const parts = []; let size = 0;
      const reader = res.body && res.body.getReader();
      for (let x; reader && !(x = await step(reader.read().catch(() => { throw new Error('ElevenLabs stopped answering.'); }))).done;) {
        size += x.value.length;
        if (size > max) { ctrl.abort(); reader.cancel().catch(() => {}); throw new Error('The answer from ElevenLabs is too large.'); }
        parts.push(x.value);
      }
      const data = Buffer.concat(parts);
      if (!res.ok) throw explain(res.status, data.subarray(0, 20000).toString('utf8'));
      return { type: res.headers.get('content-type') || '', data };
    } finally { clearTimeout(timer); }
  }
  async function getJSON(p) {
    const r = await ask(HOST + p, null, MAX_JSON);
    try { return JSON.parse(r.data.toString('utf8')); } catch { throw new Error('ElevenLabs sent an answer Scripty could not read.'); }
  }
  /** Bytes in, a sound out: our own WAV from PCM, or an MP3 for the window to convert. */
  function sound(r, f) {
    if (!/^(audio\/|application\/octet-stream|$)/i.test(r.type)) throw new Error('ElevenLabs sent something that is not a sound.');
    const b = r.data;
    if (f.startsWith('pcm_')) {
      if (b.length % 2 || b.length < 480) throw new Error('ElevenLabs sent something that is not a sound.');
      const x = new Float32Array(b.length / 2);
      for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(i * 2) / 32768;
      return Buffer.from(W.encode([x], W.RATE));
    }
    if (!(b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0))) throw new Error('ElevenLabs sent something that is not a sound.');
    return b;
  }
  async function speak(voice, body) {
    const dropped = []; let tries = 0, at = format;
    body = structuredClone(body);
    const cut = f => { if (f[4]) { delete body.voice_settings[f[3]]; if (!Object.keys(body.voice_settings).length) delete body.voice_settings; } else delete body[f[3]]; };
    const has = ([, , , name, inside]) => (inside ? !!body.voice_settings && name in body.voice_settings : name in body);
    const valueOf = f => (f[4] ? body.voice_settings : body)[f[3]];
    for (const f of FIELDS) if (has(f) && isRefused(body.model_id, voice, f[0], valueOf(f))) cut(f);
    for (;;) {
      try {
        const r = await ask(HOST + '/v1/text-to-speech/' + encodeURIComponent(voice) + '?output_format=' + FORMATS[at], body, MAX_BYTES), data = sound(r, FORMATS[at]);
        format = at;
        return { data, dropped };
      } catch (e) {
        if (e.status === 429 && ++tries <= 3) { await wait(2000 * tries); continue; }
        if ([400, 402, 403, 422].includes(e.status) && /output[_ .]?format|\bpcm|\bmp3|kbps|khz|bitrate|sample rate/i.test(e.named) && at < FORMATS.length - 1) { at++; continue; }
        const bad = [400, 422].includes(e.status) ? FIELDS.filter(f => has(f) && new RegExp('(^|[^a-z])' + f[3] + '([^a-z]|$)', 'i').test(e.named)) : [];
        if (!bad.length) throw e; // each pass removes at least one setting, so this ends
        for (const f of bad) { refused.push({ model: body.model_id, voice, key: f[0], value: valueOf(f) }); cut(f); dropped.push(f[2]); }
      }
    }
  }

  // ---------- lines ----------
  function prepare(l) {
    if (!l || typeof l !== 'object' || typeof l.text !== 'string' || typeof l.voice !== 'string' || !VOICE_ID.test(l.voice)) return null;
    const o = opts(), c = caps(o), body = request({ text: l.text.trim(), say: typeof l.say === 'string' ? l.say : l.text }, o, c);
    return /[\p{L}\p{N}]/u.test(l.text) ? { id: idOf(l.voice, body), voice: l.voice, body, long: body.text.length > c.max, rate: c.rate, max: c.max } : null;
  }
  /** A finished line, if its file is whole. sure: a file that is there but cannot be read now is an error, not a line to pay for again. */
  function have(id, sure) {
    if (typeof id !== 'string' || !FILE_ID.test(id)) return null;
    let fd;
    try {
      fd = fs.openSync(fileOf(id), 'r');
      const b = Buffer.alloc(44), n = fs.readSync(fd, b, 0, 44, 0);
      return { id, path: fileOf(id), seconds: W.check(new Uint8Array(b.subarray(0, n)), fs.fstatSync(fd).size).seconds };
    } catch (e) { if (sure && e.code && e.code !== 'ENOENT') throw new Error('This line is made, but its file cannot be read now.'); return null; } finally { if (fd != null) fs.closeSync(fd); }
  }
  const files = () => { try { return fs.readdirSync(dir).filter(f => FILE_ID.test(f.replace(/\.wav$/, '')) && f.endsWith('.wav')); } catch { return []; } };
  return {
    dir,
    file: id => { const h = have(id); return h ? h.path : null; },
    status() { const o = opts(); return { voices, models: models.length ? models : Object.entries(KNOWN).map(([id, m]) => ({ id, name: m.name })), model: modelOf(o), unused: [...new Set([...unused(o, caps(o)), ...FIELDS.filter(f => isRefused(modelOf(o), null, f[0], f[5](o[f[1]]))).map(f => f[2])])], tags: caps(o).tags, left, tier }; },
    /** Read the account's voices, models and credits. A key may be limited, so only the voices are required. */
    async refresh() {
      const all = []; let token = '';
      for (let i = 0; i < 10; i++) {
        const j = await getJSON('/v2/voices?page_size=100' + (token ? '&next_page_token=' + encodeURIComponent(token) : ''));
        all.push(...list(j && j.voices).map(v => ({ id: v.voice_id, name: v.name, about: [v.category, ...Object.values(v.labels && typeof v.labels === 'object' ? v.labels : {}).filter(x => typeof x === 'string')].filter(Boolean).join(', ') })));
        token = j && j.has_more && typeof j.next_page_token === 'string' ? j.next_page_token : '';
        if (!token) break;
      }
      voices = cleanVoices(all);
      try { models = cleanModels(list(await getJSON('/v1/models')).filter(m => m.can_do_text_to_speech === true).map(m => ({ id: m.model_id, name: m.name, style: m.can_use_style, boost: m.can_use_speaker_boost, max: m.maximum_text_length_per_request, rate: m.model_rates && m.model_rates.character_cost_multiplier }))); } catch { /* the built-in list stays */ }
      try { const s = await getJSON('/v1/user/subscription'); left = Number.isFinite(s.character_limit - s.character_count) ? Math.max(0, s.character_limit - s.character_count) : null; tier = clean(s.tier, 40); } catch { left = null; tier = ''; }
      save({ voices, models });
      return this.status();
    },
    find: lines => (Array.isArray(lines) ? lines.slice(0, MAX_LINES) : []).map(l => { const p = prepare(l); return p ? have(p.id) : null; }),
    /** What making these lines would take: only those not made yet, each once. Only lines named here can be made afterwards; todo says which they are. */
    cost(lines) {
      const todo = new Map(), at = []; let tooLong = 0;
      for (const [i, l] of (Array.isArray(lines) ? lines.slice(0, MAX_LINES) : []).entries()) { const p = prepare(l); if (!p || todo.has(p.id) || have(p.id)) continue; if (p.long) { tooLong++; continue; } todo.set(p.id, pending.has(p.id) ? { ...p, body: { text: '' } } : p); at.push(i); }
      approved = new Set(todo.keys());
      const chars = [...todo.values()].reduce((n, p) => n + p.body.text.length, 0);
      return { lines: todo.size, chars, credits: Math.ceil([...todo.values()].reduce((n, p) => n + p.body.text.length * p.rate, 0)), tooLong, left, todo: at };
    },
    /** One line: what is stored, what is waiting to be stored, or a new one (this is what costs). */
    async make(l) {
      if (!enabled()) throw new Error('AI voices are off.');
      const p = prepare(l);
      if (!p) throw new Error('This line cannot be spoken.');
      const h = have(p.id, true);
      if (h) return { ready: true, ...h };
      if (p.long) throw new Error('This line is too long for the model (' + p.max + ' characters).');
      if (!pending.has(p.id)) {
        if (!approved.has(p.id)) throw new Error('The cost of this line was not shown yet.'); // its text, voice or settings changed since, or nobody asked
        if (!busy.has(p.id)) busy.set(p.id, speak(p.voice, p.body).then(r => { pending.set(p.id, r); if (left != null) left = Math.max(0, left - Math.ceil(p.body.text.length * p.rate)); }).finally(() => busy.delete(p.id)));
        await busy.get(p.id);
      }
      return { id: p.id, ...pending.get(p.id) };
    },
    /** Store what the window made of it: only for a line just made, only as a WAV. */
    save(id, wav) {
      if (typeof id !== 'string' || !FILE_ID.test(id)) throw new Error('Unknown line.');
      if (!pending.has(id)) { const h = have(id); if (h) return h; throw new Error('Unknown line.'); } // stored a moment ago by another press
      W.check(wav);
      if (wav.length > MAX_WAV) throw new Error('This line is too large.');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(fileOf(id) + '.tmp', wav);
      fs.renameSync(fileOf(id) + '.tmp', fileOf(id));
      pending.delete(id);
      return have(id);
    },
    /** What these sounds would cost. items: [{ text, seconds }], one sound each. Only what is named here can be made, each once, and only until the next quote. */
    soundCost(items) {
      const todo = (Array.isArray(items) ? items.slice(0, SOUND_MAX) : []).map(x => ({ text: clean(x && x.text, 450), seconds: Math.round(Math.max(0.5, Math.min(30, Number(x && x.seconds) || 4)) * 10) / 10 })).filter(x => x.text);
      quote = { id: crypto.randomUUID(), todo };
      return { id: quote.id, sounds: todo.length, credits: Math.ceil(todo.reduce((s, x) => s + x.seconds * SOUND_RATE, 0)), left };
    },
    /** Sound i of that quote: bytes of a WAV or MP3 for the window to measure and convert. This is what costs. */
    async makeSound(id, i) {
      const q = quote, x = q && q.id === id && Number.isInteger(i) && q.todo[i];
      if (!x) throw new Error('The cost of this sound was not shown yet.');
      q.todo[i] = null; // once, whatever happens next, except when the service says that it made nothing
      for (let tries = 0, at = soundFormat; ; ) {
        try {
          const r = await ask(HOST + '/v1/sound-generation?output_format=' + SOUND_FORMATS[at], { text: x.text, duration_seconds: x.seconds, prompt_influence: 0.5, model_id: SOUND_MODEL }, MAX_BYTES);
          const b = r.data, wav = b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WAVE';
          if (!wav && !(b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0))) throw new Error('ElevenLabs sent something that is not a sound.');
          soundFormat = at;
          if (left != null) left = Math.max(0, left - Math.ceil(x.seconds * SOUND_RATE));
          return b;
        } catch (e) {
          if (e.status === 429 && ++tries <= 3) { await wait(2000 * tries); continue; }
          if ([400, 402, 403, 422].includes(e.status) && /output[_ .]?format|\bwav|\bpcm|\bmp3|kbps|khz|bitrate|sample rate/i.test(e.named) && at < SOUND_FORMATS.length - 1) { at++; continue; }
          if (e.status) q.todo[i] = x;
          throw e;
        }
      }
    },
    size: () => files().reduce((s, f) => { try { s.bytes += fs.statSync(path.join(dir, f)).size; s.files++; } catch { /* just deleted */ } return s; }, { files: 0, bytes: 0 }),
    /** Only when the user asks. */
    clear() { const f = files(); for (const x of f) fs.rmSync(path.join(dir, x), { force: true }); return f.length; },
  };
}
module.exports = { createVoice, capsOf, lineText, unused, HOST, VOICE_ID };
