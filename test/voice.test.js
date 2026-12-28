/* AI voices: what is sent, what it costs, what may be stored. The service is a function in this file: nothing here reaches the network. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const W = require('../src/core/wav.js');
const { createVoice, capsOf, lineText, unused, HOST } = require('../src/core/voice.js');

const KEY = 'test-key-5a1f'; // secret-scan: fake
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-voice-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const VOICE = 'abcDEF1234567890';
const pcm = (secs = 0.5) => { const b = Buffer.alloc(Math.round(48000 * secs) * 2); for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 20)), i * 2); return b; };
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(2000)]);
const res = (status, body, type) => new Response(Buffer.isBuffer(body) || body instanceof ReadableStream ? body : JSON.stringify(body), { status, headers: { 'content-type': type || (Buffer.isBuffer(body) ? 'audio/mpeg' : 'application/json') } });
const fail = (status, code, o = {}) => () => res(status, { detail: { type: 'x', code, message: o.message || code, param: o.param } });
let dirs = 0;
/** answers: one function per request; the last one repeats. */
function setup({ answers = [], opts = {} } = {}) {
  const calls = [], saved = {};
  const v = createVoice({ dir: path.join(tmp, 'd' + ++dirs), key: () => KEY, enabled: () => true, options: () => ({}), load: () => saved.v, save: x => { saved.v = x; }, wait: () => Promise.resolve(),
    fetchFn: async (u, o) => { calls.push({ u: String(u), o, body: o.body ? JSON.parse(o.body) : null }); const a = answers.length > 1 ? answers.shift() : answers[0]; return a ? a(u, o) : res(200, pcm()); }, ...opts });
  const ask = v.make; v.make = l => { v.cost([l]); return ask(l); }; // the cost is always shown first; `ask` is for what happens when it was not
  return { v, calls, saved, ask };
}
const line = (text, o = {}) => ({ text, say: text, voice: VOICE, ...o });
const store = async (v, l) => { const a = await v.make(l); return v.save(a.id, new Uint8Array(a.data)); };

test('a line: the right address, key only in its header, the whole body, nothing unasked for', async () => {
  const { v, calls } = setup(), r = await v.make(line('Hello there.'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].u, HOST + '/v1/text-to-speech/' + VOICE + '?output_format=pcm_48000');
  assert.equal(HOST, 'https://api.elevenlabs.io');
  assert.equal(calls[0].o.headers['xi-api-key'], KEY);
  assert.equal(calls[0].o.redirect, 'error', 'a redirect must not take the key elsewhere');
  assert.deepEqual(calls[0].body, { text: 'Hello there.', model_id: 'eleven_multilingual_v2' });
  assert.ok(!JSON.stringify([r.id, v.status()]).includes(KEY) && !calls[0].u.includes(KEY));
  const w = W.check(new Uint8Array(r.data));
  assert.ok(w.rate === 48000 && w.channels === 1 && Math.abs(w.seconds - 0.5) < 0.001, 'PCM becomes a WAV without loss');
  assert.equal(Buffer.from(r.data).readIntLE(44 + 3 * 100, 3), pcm().readInt16LE(200) * 256);
});

test('off, without a key, or with a bad voice: nothing is sent', async () => {
  for (const [why, opts, l] of [['off', { enabled: () => false }, line('Hi')], ['no key', { key: () => '' }, line('Hi')], ['no text', {}, line('')], ['no letters', {}, line('... !')],
    ...['', '../v1/user', 'a/b', 'abc?x=1', 'abc%2f..', '__proto__', null, {}, 'x'.repeat(65)].map(voice => ['voice ' + voice, {}, line('Hi', { voice })]), ['not a line', {}, null]]) {
    const { v, calls } = setup({ opts });
    await assert.rejects(v.make(l), undefined, why); assert.equal(calls.length, 0, why);
  }
  const { v, calls } = setup(); await v.make(line('Hi')); assert.equal(calls.length, 1, 'control');
});

test('every setting is sent when the model takes it, left out when it does not, and said so', async () => {
  const all = { voiceStability: 0.2, voiceSimilarity: 0.9, voiceStyle: 0.4, voiceSpeed: 1.1, voiceBoost: 'off', voiceSeed: 7, voiceLang: 'de', voiceNormalize: 'on' };
  const run = async model => { const { v, calls } = setup({ opts: { options: () => ({ ...all, voiceModel: model }) } }); await v.make(line('Hi')); return calls[0].body; };
  assert.deepEqual(await run('eleven_flash_v2_5'), { text: 'Hi', model_id: 'eleven_flash_v2_5', voice_settings: { stability: 0.2, similarity_boost: 0.9, style: 0.4, speed: 1.1, use_speaker_boost: false }, seed: 7, language_code: 'de', apply_text_normalization: 'on' });
  assert.deepEqual((await run('eleven_v3')).voice_settings, { stability: 0.2, style: 0.4 });
  assert.deepEqual((await run('eleven_v4')).voice_settings, { stability: 0.2, similarity_boost: 0.9, use_speaker_boost: false });
  assert.ok(!('language_code' in await run('eleven_multilingual_v2')));
  assert.deepEqual(unused({ ...all, voiceModel: 'eleven_v3' }, capsOf('eleven_v3')).sort(), ['Similarity', 'Speaker boost', 'Speed']);
  assert.deepEqual(unused({ ...all, voiceModel: 'eleven_flash_v2_5' }, capsOf('eleven_flash_v2_5')), []);
  assert.deepEqual(unused(all, capsOf('eleven_multilingual_v2')), ['Language code']);
  assert.deepEqual(unused(all, capsOf('eleven_new', { style: false, boost: false })), ['Style', 'Speaker boost'], 'what the service itself says about a model counts too');
});

test('settings from a damaged file are corrected, never passed on', async () => {
  for (const [k, bad] of [['voiceStability', 5], ['voiceStability', 'x'], ['voiceSpeed', 9], ['voiceSpeed', 0.1], ['voiceSeed', -1], ['voiceSeed', 1.5], ['voiceSeed', 4294967296], ['voiceLang', 'english please'], ['voiceLang', {}], ['voiceNormalize', 'maybe'], ['voiceBoost', 'x'], ['voiceModel', '../x']]) {
    const { v, calls } = setup({ opts: { options: () => ({ [k]: bad }) } }); await v.make(line('Hi'));
    const b = calls[0].body, vs = b.voice_settings || {};
    assert.ok((vs.stability == null || (vs.stability >= 0 && vs.stability <= 1)) && (vs.speed == null || (vs.speed >= 0.7 && vs.speed <= 1.2)) && (b.seed == null || (Number.isSafeInteger(b.seed) && b.seed >= 0 && b.seed <= 4294967295)), k + ' ' + bad);
    assert.ok(b.language_code == null && b.apply_text_normalization == null && vs.use_speaker_boost == null && /^[a-z0-9_]+$/.test(b.model_id), k + ' ' + bad);
  }
});

test('directions become voice tags only for models that read them, and only when wanted', () => {
  const say = '(whispering) Come **closer** [sighs] now (pause).', text = 'Come closer now .';
  assert.equal(lineText({ text, say }, { tags: true }, {}), '[whispering] Come closer [sighs] now [pause].');
  assert.equal(lineText({ text, say }, { tags: false }, {}), text);
  assert.equal(lineText({ text, say }, { tags: true }, { voiceTags: false }), text);
  assert.equal(lineText({ text: 'a', say: '(' + 'x'.repeat(200) + ') a' }, { tags: true }, {}), 'a', 'a long note is not a direction');
  assert.equal(lineText({ text: 'Hello there', say: '(leans in (slowly) and smiles) Hello there' }, { tags: true }, {}), '[leans in slowly and smiles] Hello there', 'a direction with a pair of its own is one tag, never read');
});

test('a line is paid for once: kept, asked twice at once, and kept in memory until it is stored', async () => {
  const { v, calls } = setup();
  const [a, b] = await Promise.all([v.make(line('Same')), v.make(line('Same'))]);
  assert.ok(a.id === b.id && calls.length === 1, 'twice at once');
  assert.equal((await v.make(line('Same'))).id, a.id); assert.equal(calls.length, 1, 'before it is stored');
  assert.throws(() => v.save(a.id, new Uint8Array(100)), /WAV/); await v.make(line('Same')); assert.equal(calls.length, 1, 'after a failed store');
  assert.throws(() => v.save('voice-' + '0'.repeat(40), new Uint8Array(a.data)), /line/, 'only what was made can be stored');
  for (const id of ['../x', 'x', '', null, '__proto__', {}]) assert.throws(() => v.save(id, new Uint8Array(a.data)));
  const s = v.save(a.id, new Uint8Array(a.data));
  assert.ok(Math.abs(s.seconds - 0.5) < 0.01 && fs.existsSync(s.path) && path.dirname(s.path) === v.dir);
  const again = await v.make(line('Same')); assert.ok(again.ready && again.path === s.path && calls.length === 1, 'and once stored');
  assert.deepEqual(v.find([line('Same'), line('Other'), null, 5]).map(x => x && x.id), [a.id, null, null, null]);
  assert.deepEqual(fs.readdirSync(v.dir), [a.id + '.wav'], 'no leftovers');
  await v.make(line('Same', { voice: 'another0Voice99' })); assert.equal(calls.length, 2, 'another voice is another line');
  await v.make(line('Same.')); assert.equal(calls.length, 3, 'and so is another text');
});

test('settings belong to the line: going back to earlier ones costs nothing', async () => {
  let o = { voiceStability: 0.3 };
  const { v, calls } = setup({ opts: { options: () => o } }), a = await store(v, line('Hi'));
  o = { voiceStability: 0.9 }; assert.equal(v.find([line('Hi')])[0], null); const b = await v.make(line('Hi')); assert.ok(b.id !== a.id && calls.length === 2);
  o = { voiceStability: 0.3 }; assert.equal(v.find([line('Hi')])[0].id, a.id);
  o = { voiceStability: 0.3, voiceSpeed: null }; assert.equal(v.find([line('Hi')])[0].id, a.id, 'unset is unset');
  o = { voiceModel: 'eleven_v3', voiceSpeed: 1.1 }; const c = (await v.make(line('Hi'))).id; o = { voiceModel: 'eleven_v3' }; assert.equal((await v.make(line('Hi'))).id, c, 'a setting the model does not take is not part of it');
});

test('a damaged, foreign or cut-off file counts as not made', async () => {
  const { v } = setup(), s = await store(v, line('Hi')), good = fs.readFileSync(s.path);
  assert.ok(v.find([line('Hi')])[0], 'control');
  for (const bad of [Buffer.alloc(0), Buffer.from('RIFF'), good.subarray(0, good.length - 3), Buffer.concat([good, Buffer.alloc(3)]), MP3]) { fs.writeFileSync(s.path, bad); assert.equal(v.find([line('Hi')])[0], null); assert.equal(v.file(s.id), null); }
  fs.writeFileSync(s.path, good); assert.equal(v.file(s.id), s.path);
  for (const id of ['../x', s.id + '/../x', 'voice-x', '', null, 'C:\\x', {}]) assert.equal(v.file(id), null);
});

test('the best format the plan allows, remembered; mp3 is handed to the window as it is', async () => {
  const no = fail(403, 'output_format_not_allowed'), { v, calls } = setup({ answers: [no, fail(400, 'invalid_parameters', { param: 'output_format' }), () => res(200, MP3)] });
  const a = await v.make(line('One'));
  assert.deepEqual(calls.map(c => new URL(c.u).searchParams.get('output_format')), ['pcm_48000', 'mp3_44100_192', 'mp3_44100_128']);
  assert.ok(Buffer.from(a.data).equals(MP3));
  await v.make(line('Two')); assert.equal(calls.length, 4); assert.ok(calls[3].u.endsWith('mp3_44100_128'));
  const all = setup({ answers: [no] }); await assert.rejects(all.v.make(line('x')), /output_format/); assert.equal(all.calls.length, 3, 'and then it stops');
});

test('a setting the service refuses is left out once and named; anything else it refuses is an error', async () => {
  const opts = { options: () => ({ voiceStability: 0.2, voiceSeed: 5 }) };
  let x = setup({ opts, answers: [fail(400, 'invalid_voice_settings', { message: 'stability must be one of 0.0, 0.5, 1.0' }), () => res(200, pcm())] });
  let r = await x.v.make(line('Hi')); assert.deepEqual(r.dropped, ['Stability']); assert.ok(!x.calls[1].body.voice_settings && x.calls[1].body.seed === 5);
  x = setup({ opts, answers: [() => res(422, { detail: [{ loc: ['body', 'seed'], msg: 'bad', type: 'x' }] }), () => res(200, pcm())] });
  r = await x.v.make(line('Hi')); assert.deepEqual(r.dropped, ['Seed']); assert.ok(x.calls[1].body.voice_settings.stability === 0.2 && !('seed' in x.calls[1].body));
  x = setup({ opts, answers: [fail(400, 'text_too_long', { param: 'text' })] }); await assert.rejects(x.v.make(line('Hi')), /text_too_long/); assert.equal(x.calls.length, 1);
  x = setup({ opts, answers: [fail(401, 'invalid_api_key', { message: 'seed stability' })] }); await assert.rejects(x.v.make(line('Hi'))); assert.equal(x.calls.length, 1, 'only a refused request is repeated');
});

test('busy: it waits and tries again, a few times; the rest is said plainly', async () => {
  let x = setup({ answers: [fail(429, 'concurrent_limit_exceeded'), fail(429, 'rate_limit_exceeded'), () => res(200, pcm())] }); await x.v.make(line('Hi')); assert.equal(x.calls.length, 3);
  x = setup({ answers: [fail(429, 'rate_limit_exceeded')] }); await assert.rejects(x.v.make(line('Hi')), /busy/i); assert.ok(x.calls.length >= 3 && x.calls.length <= 5, String(x.calls.length));
  for (const [status, code, want] of [[401, 'invalid_api_key', /key/i], [402, 'insufficient_credits', /credits/i], [401, 'quota_exceeded', /credits/i], [403, 'subscription_required', /plan/i], [404, 'voice_not_found', /voice/i], [500, 'internal_error', /error/i]]) {
    x = setup({ answers: [fail(status, code)] }); await assert.rejects(x.v.make(line('Hi')), want, code); assert.ok(x.calls.length <= 3, code);
  }
  x = setup({ opts: { fetchFn: async () => { throw new Error('getaddrinfo ' + KEY); } } });
  await assert.rejects(x.v.make(line('Hi')), e => !e.message.includes(KEY) && /reach/i.test(e.message));
  x = setup({ answers: [fail(400, 'x', { message: 'your key ' + KEY + ' <b>bad</b> ' + 'y'.repeat(5000) })] });
  await assert.rejects(x.v.make(line('Hi')), e => !e.message.includes(KEY) && e.message.length < 400, 'the key is never in an error');
  x = setup(); assert.ok((await x.v.make(line('Hi'))).data, 'control');
});

test('what is not a sound, never ends, or is too large is refused and nothing is stored', async () => {
  const cases = { json: () => res(200, { ok: 1 }), empty: () => res(200, Buffer.alloc(0)), odd: () => res(200, Buffer.alloc(10001)), 'a few samples': () => res(200, Buffer.alloc(20)), page: () => res(200, Buffer.alloc(10000, '<'), 'text/html') };
  for (const [k, a] of Object.entries(cases)) { const { v } = setup({ answers: [a] }); await assert.rejects(v.make(line('Hi')), undefined, k); assert.ok(!fs.existsSync(v.dir) || !fs.readdirSync(v.dir).length, k); }
  const big = () => { let n = 0; return res(200, new ReadableStream({ pull(c) { n++ < 400 ? c.enqueue(new Uint8Array(1 << 20)) : c.close(); } }), 'audio/pcm'); };
  await assert.rejects(setup({ answers: [big] }).v.make(line('Hi')), /large/);
  const stuck = () => res(200, new ReadableStream({ pull() { return new Promise(() => {}); } }), 'audio/pcm');
  await assert.rejects(setup({ answers: [stuck], opts: { idleMs: 60 } }).v.make(line('Hi')), /stopped/);
  const never = setup({ opts: { idleMs: 60, headMs: 60, fetchFn: (u, o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('aborted')))) } });
  await assert.rejects(never.v.make(line('Hi')), /stopped|reach/i);
  const { v } = setup({ opts: { options: () => ({ voiceModel: 'eleven_v3' }) } }); await assert.rejects(v.make(line('x'.repeat(5001))), /long/); await v.make(line('x'.repeat(5000)));
});

test('voices, models and credits: read with the key, cleaned, kept, and each part may fail alone', async () => {
  const evil = { voice_id: VOICE, name: 'Ann\u0000 <b>', category: 'premade', labels: { accent: 'british', x: { y: 1 } } };
  const route = u => {
    const p = new URL(u).pathname;
    if (p === '/v2/voices') return res(200, new URL(u).searchParams.get('next_page_token') ? { voices: [{ voice_id: 'second0voice1', name: 'Bob' }], has_more: false } : { voices: [evil, { voice_id: '../x', name: 'bad' }, null, { voice_id: VOICE, name: 'twice' }], has_more: true, next_page_token: 't' });
    if (p === '/v1/models') return res(200, [{ model_id: 'eleven_v3', name: 'Eleven v3', can_do_text_to_speech: true, can_use_style: true, can_use_speaker_boost: false, maximum_text_length_per_request: 5000, model_rates: { character_cost_multiplier: 1 } }, { model_id: 'sts', can_do_text_to_speech: false }, { model_id: '../x', can_do_text_to_speech: true }, 5]);
    return res(200, { tier: 'creator', character_count: 900, character_limit: 1000 });
  };
  const x = setup({ answers: [route] }), s = await x.v.refresh();
  assert.ok(x.calls.length === 4 && x.calls.every(c => c.u.startsWith(HOST + '/') && c.o.redirect === 'error' && c.o.headers['xi-api-key'] === KEY));
  assert.deepEqual(s.voices.map(y => y.id), [VOICE, 'second0voice1']);
  assert.ok(!/[\u0000-\u001f]/.test(s.voices[0].name));
  assert.deepEqual(s.models.map(m => m.id), ['eleven_v3']);
  assert.equal(s.left, 100); assert.equal(s.tier, 'creator');
  assert.ok(!JSON.stringify([s, x.saved]).includes(KEY));
  const at = load => createVoice({ dir: tmp, key: () => KEY, enabled: () => true, options: () => ({}), load: () => load, save() {}, fetchFn: async () => { throw new Error('no'); } }).status();
  assert.equal(at(x.saved.v).voices.length, 2, 'kept for the next start');
  const part = setup({ answers: [u => (u.includes('/v2/voices') ? route(u) : res(403, { detail: { code: 'missing_permissions', message: 'user_read' } }))] }), p = await part.v.refresh();
  assert.ok(p.voices.length === 2 && p.left === null && p.models.length > 1, 'a key with fewer rights still works');
  await assert.rejects(setup({ answers: [fail(401, 'invalid_api_key')] }).v.refresh(), /key/i);
  const none = setup({ opts: { key: () => '' } }); await assert.rejects(none.v.refresh(), /key/i); assert.equal(none.calls.length, 0);
  for (const junk of [null, 5, 'x', { voices: 5, models: 'x' }, { voices: [{ id: '../x' }] }]) { const st = at(junk); assert.ok(Array.isArray(st.voices) && !st.voices.length && st.models.length > 1); }
});

test('the cost is counted as the service counts it', async () => {
  const { v } = setup({ opts: { options: () => ({ voiceModel: 'eleven_flash_v2_5' }) } });
  const c = v.cost([line('1234567890'), line('12345'), line('1234567890')]);
  assert.deepEqual({ lines: c.lines, chars: c.chars, credits: c.credits }, { lines: 2, chars: 15, credits: 8 }, 'the same line twice is made once; half a credit a character, rounded up');
  await store(v, line('12345'));
  assert.equal(v.cost([line('1234567890'), line('12345')]).lines, 1, 'what is made already is free');
  const long = setup({ opts: { options: () => ({ voiceModel: 'eleven_v3' }) } }).v.cost([line('x'.repeat(5001)), line('ok')]);
  assert.ok(long.lines === 1 && long.tooLong === 1, 'a line that is too long is said, not counted');
});

test('deleting is only of made lines', async () => {
  const { v } = setup(); await store(v, line('Hi'));
  fs.writeFileSync(path.join(v.dir, 'mine.txt'), 'keep'); fs.writeFileSync(path.join(v.dir, 'voice-x.wav'), 'keep');
  assert.ok(v.size().files === 1 && v.size().bytes > 1000);
  assert.equal(v.clear(), 1);
  assert.deepEqual(fs.readdirSync(v.dir).sort(), ['mine.txt', 'voice-x.wav']);
});

test('only a line whose cost was shown, with the settings of then, can be made', async () => {
  let o = {}; const { v, calls, ask } = setup({ opts: { options: () => o } });
  await assert.rejects(ask(line('Hi')), /cost/); v.cost([line('Other')]); await assert.rejects(ask(line('Hi')), /cost/); assert.equal(calls.length, 0);
  v.cost([line('Hi')]); o = { voiceSpeed: 1.1 }; await assert.rejects(ask(line('Hi')), /cost/, 'changed since'); o = {}; await ask(line('Hi')); assert.equal(calls.length, 1, 'control');
  const many = Array.from({ length: 5010 }, (_, i) => line('Line ' + i)), c = v.cost(many); assert.ok(c.lines === 5000 && c.todo.length === 5000 && c.todo.at(-1) === 4999); await assert.rejects(ask(many[5005]), /cost/, 'beyond what was counted');
  assert.deepEqual(v.cost([line('A one'), line('Hi'), line('A one'), line('B two')]).todo, [0, 1, 3], 'a paid line that is not stored yet can be fetched again, for nothing');
});
test('a line too long to be stored is never paid for, whatever the model takes', async () => {
  for (const m of ['eleven_flash_v2_5', 'eleven_v4']) { const { v, calls } = setup({ opts: { options: () => ({ voiceModel: m }) } }), c = v.cost([line('x '.repeat(10000))]); assert.deepEqual([c.lines, c.tooLong], [0, 1]); await assert.rejects(v.make(line('x '.repeat(10000))), /long/); assert.equal(calls.length, 0); }
});
test('a long wait for the first byte is allowed; a silence in the middle is not', async () => {
  const slow = () => new Promise(r => setTimeout(() => r(res(200, pcm())), 300));
  assert.ok((await setup({ answers: [slow], opts: { idleMs: 200, headMs: 5000 } }).v.make(line('Hi'))).data);
  await assert.rejects(setup({ answers: [slow], opts: { idleMs: 2000, headMs: 50 } }).v.make(line('Hi')), /stopped/, 'control');
});
test('a language code: cleaned, or said', async () => {
  const run = async lang => { const { v, calls } = setup({ opts: { options: () => ({ voiceModel: 'eleven_v3', voiceLang: lang }) } }); await v.make(line('Hi')); return [calls[0].body.language_code, v.status().unused]; };
  assert.deepEqual(await run(' EN '), ['en', []]); assert.deepEqual(await run('en-'), [undefined, ['Language code']]); assert.deepEqual(await run('english'), [undefined, ['Language code']]); assert.deepEqual(await run(''), [undefined, []]);
});
test('a refused setting is tried once, and only the service’s own naming of it counts', async () => {
  const opts = { options: () => ({ voiceStability: 0.2 }) }, no = fail(400, 'invalid_voice_settings', { message: 'stability is wrong' });
  const x = setup({ opts, answers: [no, () => res(200, pcm()), () => res(200, pcm())] }); assert.deepEqual((await x.v.make(line('One'))).dropped, ['Stability']); assert.deepEqual((await x.v.make(line('Two'))).dropped, []); assert.equal(x.calls.length, 3); assert.ok(!x.calls[2].body.voice_settings);
  const y = setup({ opts: { options: () => ({ voiceSpeed: 1.1 }) }, answers: [fail(400, 'invalid_text', { message: 'not allowed: “full speed ahead”' })] }); await assert.rejects(y.v.make(line('Hi')), /invalid_text/); assert.equal(y.calls.length, 1, 'a word of the script is not a setting');
});
test('the key is in no part of an error; a line stored twice is no error; a file that cannot be read now is not bought again', async () => {
  const x = setup({ answers: [fail(400, KEY + ' bad', { message: 'm ' + KEY, param: KEY })] }); await assert.rejects(x.v.make(line('Hi')), e => !e.message.includes(KEY));
  const { v, calls } = setup(), a = await v.make(line('Hi')), s = v.save(a.id, new Uint8Array(a.data)); assert.equal(v.save(a.id, new Uint8Array(a.data)).path, s.path);
  const open = fs.openSync; fs.openSync = (f, ...r) => { if (String(f) === s.path) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return open(f, ...r); };
  try { await assert.rejects(v.make(line('Hi')), /cannot be read/); } finally { fs.openSync = open; } assert.equal(calls.length, 1);
  fs.writeFileSync(path.join(v.dir, '..', 'x.wav'), fs.readFileSync(s.path)); assert.equal(v.file('../x'), null, 'a sound outside the folder is not a line'); assert.equal(v.file('voice-' + 'A'.repeat(40)), null);
});
test('a refused value is remembered for that value only, and the page says so', async () => {
  let o = { voiceModel: 'eleven_flash_v2_5', voiceSpeed: 1.2 }; const { v, calls } = setup({ opts: { options: () => o }, answers: [fail(400, 'invalid_voice_settings', { message: 'speed is wrong' }), () => res(200, pcm())] });
  assert.deepEqual((await v.make(line('One'))).dropped, ['Speed']); assert.deepEqual(v.status().unused, ['Speed']); await v.make(line('Two')); assert.ok(!calls.at(-1).body.voice_settings, 'not tried again');
  o = { ...o, voiceSpeed: 1.1 }; assert.deepEqual(v.status().unused, []); await v.make(line('One')); assert.equal(calls.at(-1).body.voice_settings.speed, 1.1, 'another value is tried');
  o = { ...o, voiceSpeed: 1.2 }; await v.make(line('One', { voice: 'another0Voice99' })); assert.equal(calls.at(-1).body.voice_settings.speed, 1.2, 'and so is another voice');
});
