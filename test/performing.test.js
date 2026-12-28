/* Voice following, making a script longer, takes, the downloads and the sound maker. Programs, downloads and services are functions in this file. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const K = require('../src/core/scriptkit.js');
const C = require('../src/core/clips.js');
const F = require('../src/core/follow.js');
const X = require('../src/core/expand.js');
const { createPacks, PACKS } = require('../src/core/packs.js');
const { createSoundMaker } = require('../src/core/soundmaker.js');
const { createVoice, HOST } = require('../src/core/voice.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-performing-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// ---------- following ----------
const SCRIPT = 'Good evening, and welcome to the lighthouse. Tonight the storm is close, so come and sit by the fire with me. I will pour the tea first. Then I will brush the microphone, slowly, from left to right. There are 12 steps down to the water, and I have counted every single one of them.'.split(' ');
/** Says the words one by one, the way the recognizer reports them: the whole stretch so far, the last word still growing. */
function speak(f, seg, said) { const jumps = [], w = said.split(' '); for (let i = 1; i <= w.length; i++) { const r = f.hear(seg, w.slice(0, i).join(' ')); if (r && r.jump) jumps.push(r.k); } return jumps; }
const at = w => SCRIPT.findIndex(x => F.norm(x) === w);

test('following: a normal reading moves word by word and never jumps', () => {
  const f = F.createFollower(SCRIPT); f.seek(0);
  for (let i = 0; i < SCRIPT.length; i++) { const late = i >= 25, r = f.hear(late ? 2 : 1, SCRIPT.slice(late ? 25 : 0, i + 1).join(' ')); assert.ok(!(r && r.jump), 'jump at ' + i); assert.ok(f.k >= i - 1 && f.k <= i, 'word ' + i + ': ' + f.k); }
});
test('following: misheard, added and left out words do not lose the place, and numbers are understood', () => {
  const f = F.createFollower(SCRIPT); f.seek(0);
  assert.deepEqual(speak(f, 1, 'good evening um and well come to the light house tonight the storm was close so sit by the fire with me I will pour the'), []);
  assert.ok(f.k >= at('pour') && f.k <= at('pour') + 1, 'at ' + f.k);
  f.seek(at('there')); speak(f, 2, 'there are twelve steps down to'); assert.ok(f.k >= at('down'), 'at ' + f.k);
});
test('following: silence and talk that is not in the script move nothing', () => {
  const f = F.createFollower(SCRIPT); f.seek(at('pour')); const k = f.k;
  assert.equal(f.hear(1, ''), null); speak(f, 1, 'hello chat thanks for subscribing yesterday everybody'); assert.equal(f.k, k);
});
test('following: going back or far ahead is found after a few words, and said so', () => {
  const f = F.createFollower(SCRIPT); f.seek(0); speak(f, 1, 'good evening and welcome');
  assert.ok(speak(f, 2, 'there are twelve steps down to the water and').length >= 1); assert.ok(f.k >= at('water'), 'ahead: ' + f.k);
  assert.ok(speak(f, 3, 'good evening and welcome to the lighthouse tonight').length >= 1); assert.ok(f.k >= at('lighthouse') && f.k <= at('tonight'), 'back: ' + f.k);
});
test('following: the last word before a silence counts, also when a word before it was left out', () => {
  const f = F.createFollower(SCRIPT); f.seek(0); speak(f, 1, 'good evening and welcome to lighthouse'); assert.ok(f.k < at('lighthouse'));
  const r = f.settle(); assert.deepEqual([r.k, r.jump, f.k], [at('lighthouse'), false, at('lighthouse')]); assert.equal(f.settle(), null);
  speak(f, 1, 'good evening and welcome to lighthouse tonight the storm'); assert.ok(f.k >= at('storm') - 1, 'and it goes on from there: ' + f.k);
});
test('following: a last word that was misheard or missed does not hold the reading up for ever', () => {
  const f = F.createFollower('It was built in 1995'.split(' ')); f.seek(0); speak(f, 1, 'it was built in nineteen ninety five'); f.settle();
  assert.equal(f.k, 3); assert.ok(f.stray > 0); assert.equal(F.over(f.k, 4, f.stray, 100, true), false, 'the user may still be speaking'); assert.equal(F.over(f.k, 4, f.stray, 700, true), true);
  assert.equal(F.over(3, 4, 0, 60000, true), false, 'a pause for effect before a sound'); assert.equal(F.over(3, 4, 0, 2500, false), true, 'no sound follows: go on');
  assert.equal(F.over(1, 4, 3, 60000, false), false, 'too far from the end'); assert.equal(F.over(4, 4, 0, 0, true), true); f.seek(0); assert.equal(f.stray, 0);
});
test('following: a script that ends in a sound does not wait for ever for a last word that was not heard', () => {
  assert.equal(F.over(3, 4, 0, 2500, true, true), false, 'a pause for effect before the last sound is still one'); assert.equal(F.over(3, 4, 0, 8000, true, true), true, 'no later word can come: go on');
  assert.equal(F.over(3, 4, 0, 60000, true, false), false, 'more is spoken after the sound: wait'); assert.equal(F.over(1, 4, 0, 60000, true, true), false, 'too far from the end'); assert.equal(F.over(3, 4, 1, 700, true, true), true, 'something was heard there');
});
test('following: each different word is compared once, and the places stay as they were tuned', () => {
  const f = F.createFollower([...SCRIPT, ...SCRIPT]), places = []; f.seek(0); // the list comes from the version that was tuned on audio; j: a jump, ~: a word that fitted nowhere
  for (const [i, w] of 'good evening and wellcome to the light house to night the storm was close come sit by the fires I will brush the microphones slowly there are twelve steps there are twelve stops down good evening um and welcome I will pour the tee first then'.split(' ').entries()) { const r = f.hear(i, w); places.push(f.k + (r && r.jump ? 'j' : '') + (f.stray ? '~' : '')); }
  assert.equal(places.join(' '), '-1 0 1 2 3 4 5 5~ 5~ 5~ 7 8 9 9~ 11 13 13~ 16 17 18 18~ 22 22~ 24 32 33 33~ 39 40 41 41~ 41~ 41~ 41 42 42~ 42~ 42~ 42~ 58j 58~ 58~ 58~ 60 60~ 60~');
  const long = Array.from({ length: 200 }, () => SCRIPT).flat(), kinds = new Set(long.map(F.norm)).size, g = F.createFollower(long), real = String.prototype.startsWith; let n = 0; g.seek(0);
  String.prototype.startsWith = function (...a) { n++; return real.apply(this, a); }; // alike() asks it for every pair of longer words
  try { g.hear(1, 'lighthouses and'); } finally { String.prototype.startsWith = real; }
  assert.ok(n > 0 && n <= 4 * kinds, n + ' comparisons for ' + kinds + ' different words in ' + long.length);
});
test('listener: new text is reported once, a silence begins a new stretch, and an error is said', () => {
  const out = [], asked = []; let hear, text = '', end = false; process.parentPort = { on: (_, f) => { hear = m => f({ data: m }); }, postMessage: m => out.push(m) };
  const id = require.resolve('sherpa-onnx-node'), was = require.cache[id]; let bad = false;
  require.cache[id] = { id, filename: id, loaded: true, exports: { OnlineRecognizer: class { constructor(c) { asked.push(c); if (bad) throw new Error('no model'); } createStream() { return { acceptWaveform() {} }; } isReady() { return false; } getResult() { return { text }; } isEndpoint() { return end; } reset() {} } } };
  try {
    require('../src/core/ear.js'); const x = new Float32Array(1600), t = () => Date.now(); hear({ type: 'audio', samples: x, t: t() }); assert.deepEqual(out, [], 'nothing before it is open');
    hear({ type: 'open', dir: 'm' }); assert.deepEqual(out.splice(0), [{ type: 'ready', seg: 1 }]); assert.equal(asked[0].modelConfig.tokens, path.join('m', 'tokens.txt'));
    text = ' good evening'; hear({ type: 'audio', samples: x, t: t() }); hear({ type: 'audio', samples: x, t: t() }); assert.deepEqual(out.splice(0).map(m => [m.type, m.seg, m.text]), [['text', 1, 'good evening']]);
    end = true; hear({ type: 'audio', samples: x, t: t() }); end = false; text = 'and'; hear({ type: 'audio', samples: x, t: t() }); assert.deepEqual(out.splice(0).map(m => [m.seg, m.text]), [[2, 'and']]);
    hear({ type: 'fresh' }); assert.deepEqual(out.splice(0), [{ type: 'ready', seg: 3 }]); for (const samples of [null, [1], new Float32Array(0), new Float32Array(16000 * 6)]) hear({ type: 'audio', samples, t: t() }); assert.deepEqual(out, []);
    bad = true; hear({ type: 'open', dir: 'm' }); assert.deepEqual(out, [{ type: 'error', text: 'no model' }]);
  } finally { delete process.parentPort; if (was) require.cache[id] = was; else delete require.cache[id]; }
});
test('following: a word heard split in two, or two heard as one, still moves the place', () => {
  const split = F.createFollower('Sleep well, my friend. Goodnight.'.split(' ')); split.seek(0);
  speak(split, 1, 'sleep well my friend good night'); split.settle();
  assert.equal(split.k, 4, 'Goodnight heard as good night: ' + split.k);
  const joined = F.createFollower('Sleep well, my friend. Good night.'.split(' ')); joined.seek(0);
  speak(joined, 1, 'sleep well my friend goodnight'); joined.settle();
  assert.equal(joined.k, 5, 'good night heard as goodnight: ' + joined.k);
  const plain = F.createFollower('I am good. Night falls.'.split(' ')); plain.seek(0);
  speak(plain, 1, 'i am good night falls'); plain.settle();
  assert.equal(plain.k, 4, 'two words that are two words in the script stay two: ' + plain.k);
  const blank = F.createFollower('Hello, ____. Sleep well tonight.'.split(' ')); blank.seek(0); // a word with no letters, such as a blank to fill in
  assert.doesNotThrow(() => { speak(blank, 1, 'hello sleep well tonight'); blank.settle(); }, 'a blank in the script does not stop the following');
  assert.equal(blank.k, 4, 'and the reading gets past it: ' + blank.k);
});
test('following: an empty script and odd input are harmless', () => {
  const f = F.createFollower([]); f.seek(0); assert.equal(f.hear(1, 'anything at all'), null); assert.equal(F.createFollower(['...']).hear(1, '... !'), null);
});

// ---------- longer ----------
const TEXT = '# Night\n\nWREN: The storm came in at nine. [SFX: thunder]\n\nTOM: I never liked this place much at all.\n\nWREN: Then why did you stay here?\n\nTOM: Because of the light. Good night.';
test('longer: every line that was not adjusted is still there, in order, and additions join the layout', () => {
  const d = X.open(TEXT), r = X.apply(d, X.parse('@@ AFTER 5\nWREN: Nobody does at first, and then they learn.\n@@ REWRITE 9\nTOM: Because of the light, and now of you. Good night.\n@@ END').ops, [1, 9]);
  assert.ok(r.added > 5 && !r.refused.length);
  assert.equal(X.result(r.doc), TEXT.replace('much at all.\n', 'much at all.\n\nWREN: Nobody does at first, and then they learn.\n').replace('of the light. Good', 'of the light, and now of you. Good'));
  assert.equal(X.result(r.doc, new Set(X.changes(r.doc).map(c => c.group))), TEXT, 'leaving everything out gives the script back, byte for byte');
  assert.deepEqual(X.changes(r.doc).map(c => c.kind), ['add', 'change']);
});
test('longer: what the AI may not do is refused', () => {
  const tryIt = s => X.apply(X.open(TEXT), X.parse(s + '\n@@ END').ops, [1, 9]), add = '@@ AFTER 5\nWREN: Something new to say about the sea.\n';
  for (const [why, op] of [['a line far from an addition', '@@ REWRITE 1\nNight, again'], ['a lost speaker', '@@ REWRITE 9\nBecause of the light.'], ['no such line', '@@ REWRITE 99\nx']]) {
    const r = tryIt(add + op); assert.equal(r.refused.length, 1, why); assert.equal(X.changes(r.doc).length, 1, why);
  }
  assert.equal(X.changes(tryIt('@@ AFTER 3\nTOM: It was loud.\n@@ REWRITE 3\nWREN: The storm came in late.').doc).length, 1, 'a cue is never lost');
  assert.equal(X.result(X.apply(X.open(TEXT), X.parse('@@ REWRITE 9\nTOM: No.\n@@ END').ops, [1, 9]).doc), TEXT, 'nothing added: nothing changed');
  assert.equal(tryIt('@@ AFTER 5\nTOM: I never liked this place much at all.').added, 0, 'a repeat of the script is not an addition');
  assert.equal(X.apply(X.open(TEXT), X.parse(add + '@@ END').ops, [7, 9]).added, 0, 'outside the place that was chosen');
});
test('longer: a remembered line is followed when it is adjusted, also one of two alike', () => {
  const d = X.open('A: one.\nGood.\nB: two.\nA: three.\nGood.\nB: four.\nA: the end.'), last = d.lines[6], good = d.lines[4];
  const r = X.apply(d, [{ kind: 'AFTER', line: 1, text: ['B: Something new about the sea.'] }, { kind: 'AFTER', line: 5, text: ['B: And something else about the night.'] },
    { kind: 'REWRITE', line: 2, text: ['Good then.'] }, { kind: 'REWRITE', line: 5, text: ['Good then.'] }, { kind: 'REWRITE', line: 7, text: ['A: the very end.'] }]);
  assert.deepEqual(X.zone(r.doc, r.moved.get(good), 0, 1), [6, 7], 'the second of two lines alike');
  assert.deepEqual(X.zone(r.doc, r.moved.get(last), 0, 1), [9, 9]);
  assert.equal(X.apply(d, []).moved.size, 0, 'also when nothing was added');
});
test('longer: an answer that was cut off loses only its last block', () => {
  const p = X.parse('Sure!\n@@ AFTER 3\nTOM: One whole line.\n@@ AFTER 5\nWREN: And then the li');
  assert.equal(p.whole, false); assert.deepEqual(p.ops.map(o => o.line), [3]); assert.deepEqual(X.parse('').ops, []); assert.deepEqual(X.parse('I cannot help with that.').ops, []);
});
test('longer: parts add up to any length, and the next part builds on the last', () => {
  assert.deepEqual(X.plan(1000, 900), { need: 0, parts: 0, each: 0 });
  assert.deepEqual(X.plan(1000, 3000), { need: 2000, parts: 3, each: 667 });
  assert.equal(X.plan(0, 1e6).parts, X.MAX_PARTS);
  let d = X.open(TEXT);
  for (let i = 0; i < 6; i++) { const z = X.zone(d, 'spread', i, 6); assert.ok(z[0] >= 1 && z[1] <= d.lines.length && z[0] <= z[1], JSON.stringify(z)); d = X.apply(d, [{ kind: 'AFTER', line: z[1], text: ['WREN: New sentence ' + 'abcdef'[i].repeat(5) + ' about the sea tonight.'] }], z).doc; }
  assert.equal(X.changes(d).filter(c => c.kind === 'add').length, 6); assert.equal(X.result(d, new Set(X.changes(d).map(c => c.group))), TEXT);
  const one = d.lines.find(l => l.text.startsWith('TOM: I never')); assert.equal(X.zone(d, one, 0, 1)[0], d.lines.indexOf(one) + 1);
});

// ---------- takes ----------
test('takes: all are dealt before one comes again, and never the same twice in a row', () => {
  const ids = ['a', 'b', 'c', 'd'], seq = []; let left, last;
  for (let i = 0; i < 400; i++) { const d = K.dealTake(ids, left, last); seq.push(d.id); last = d.id; left = d.left; }
  for (let i = 1; i < seq.length; i++) assert.notEqual(seq[i], seq[i - 1], 'at ' + i);
  for (const id of ids) assert.equal(seq.filter(x => x === id).length, 100);
  assert.equal(K.dealTake(['a'], [], 'a').id, 'a', 'one take is all there is'); assert.ok(ids.includes(K.dealTake(ids, ['gone'], 'gone').id), 'a removed take is forgotten');
  assert.equal(new Set(Array.from({ length: 8 }, (_, i) => K.takePrompt('door', i))).size, 8);
});
test('takes: a cue finds its takes by one name, however long it is', () => {
  const long = 'Slow footsteps ' + 'on old wooden boards '.repeat(8); assert.equal(K.poolKey(long).length <= 80, true); assert.equal(K.poolKey(long), K.poolKey(K.poolKey(long))); assert.equal(K.poolKey(' Door '), 'door'); assert.equal(K.poolKey(null), '');
});
test('takes: muffled and empty ones are named', () => {
  const rate = 48000, s = { ...C.stats(Float32Array.from({ length: rate }, (_, i) => 0.5 * Math.sin(i / 8) * Math.min(1, (rate - i) / 4000)), rate), air: 18000 }, base = C.takeProblems(s);
  assert.ok(!base.includes('Muffled') && !base.includes('Almost nothing to hear'), String(base));
  assert.ok(C.takeProblems({ ...s, air: 5000 }).includes('Muffled')); assert.ok(C.takeProblems({ ...s, seconds: 0.05 }).includes('Almost nothing to hear'));
});

// ---------- downloads ----------
const sha = b => crypto.createHash('sha256').update(b).digest('hex'), A = crypto.randomBytes(5000), B = crypto.randomBytes(3000);
const file = (name, b) => ({ dir: 'x', name, url: 'https://example.test/' + name, size: b.length, sha: sha(b) });
let n = 0;
function packsWith(serve, more) {
  const dir = path.join(tmp, 'p' + ++n), asked = [], one = { label: 'One', about: '', licence: {}, files: [file('a.bin', A), file('b.bin', B)] }, two = { label: 'Two', about: '', licence: {}, files: [file('a.bin', A)] };
  const p = createPacks({ dir, packs: { one, two }, unzip: async () => {}, fetchFn: async (u, o) => { asked.push({ u, range: (o.headers || {}).Range }); return serve(u.split('/').pop(), o); }, ...more });
  return { p, dir, asked };
}
const data = { 'a.bin': A, 'b.bin': B }, whole = name => new Response(data[name]);
const ranged = (name, o) => { const r = (o.headers || {}).Range; return r ? new Response(data[name].subarray(Number(r.slice(6, -1))), { status: 206 }) : whole(name); };

test('downloads: used only when every byte is the expected one', async () => {
  const good = packsWith(whole); assert.equal(good.p.ready('one'), false); assert.equal(await good.p.install('one'), true);
  assert.ok(good.p.ready('one') && good.p.ready('two') && good.p.status().one.left === 0); assert.ok(fs.readFileSync(path.join(good.dir, 'x', 'b.bin')).equals(B));
  const evil = Buffer.from(A); evil[4999] ^= 1;
  const bad = packsWith(name => new Response(name === 'a.bin' ? evil : B)); await assert.rejects(bad.p.install('one'), /not the one Scripty expects/);
  assert.ok(!bad.p.ready('one') && !fs.readdirSync(path.join(bad.dir, 'x')).length, 'it is deleted');
  const large = packsWith(() => new Response(Buffer.concat([A, A]))); await assert.rejects(large.p.install('one'), /larger than/); assert.equal(large.p.ready('one'), false);
  for (const id of ['__proto__', 'nope', '']) await assert.rejects(good.p.install(id), /Unknown/);
});
test('downloads: a broken one goes on from where it was, and a server without ranges is fine too', async () => {
  for (const serve of [ranged, whole]) {
    let cut = true;
    const s = packsWith((name, o) => { if (cut && name === 'a.bin') { cut = false; return new Response(A.subarray(0, 2000)); } return serve(name, o); });
    await assert.rejects(s.p.install('one'), /go on from where/); assert.equal(s.p.status().one.left, 6000); assert.ok(s.p.status().one.error);
    assert.equal(await s.p.install('one'), true); assert.equal(s.asked[1].range, 'bytes=2000-'); assert.ok(fs.readFileSync(path.join(s.dir, 'x', 'a.bin')).equals(A));
  }
});
test('downloads: Stop stops, a silent server does not hang, and one runs at a time', async () => {
  const never = (_, o) => new Promise((yes, no) => o.signal.addEventListener('abort', () => no(o.signal.reason)));
  const s = packsWith(never), run = s.p.install('one'); await assert.rejects(s.p.install('two'), /Another download/); assert.throws(() => s.p.remove('one'));
  assert.equal(s.p.stop('one'), true); assert.equal(await run, false); assert.equal(s.p.status().one.busy, false);
  await assert.rejects(packsWith(never, { idleMs: 40 }).p.install('one'), /go on from where/);
});
test('downloads: removing one keeps what another needs', async () => {
  const s = packsWith(whole); await s.p.install('one'); s.p.remove('one'); assert.ok(s.p.ready('two') && !s.p.ready('one')); s.p.remove('two'); assert.equal(s.p.ready('two'), false);
});
test('downloads: a program whose unpacking was cut off is not used, and is unpacked again', async () => {
  const dir = path.join(tmp, 'p' + ++n), z = { ...file('a.bin', A), unzip: ['tool.exe'] }; let cut = true, times = 0;
  const p = createPacks({ dir, packs: { one: { label: 'One', about: '', licence: {}, files: [z] } }, fetchFn: async () => new Response(A), unzip: async (zip, into) => { times++; fs.writeFileSync(path.join(into, 'tool.exe'), 'half'); if (cut) throw new Error('cut off'); fs.writeFileSync(path.join(into, 'tool.exe'), 'whole'); } });
  await assert.rejects(p.install('one'), /cut off/); assert.equal(p.ready('one'), false, 'half a program is there'); cut = false; assert.equal(await p.install('one'), true); assert.deepEqual([p.ready('one'), times], [true, 2]); p.remove('one'); assert.deepEqual(fs.readdirSync(path.join(dir, 'x')), []);
});
test('downloads: the real list is fixed, https, and each file has a size and a hash', () => {
  for (const x of Object.values(PACKS).flatMap(p => p.files)) {
    const u = new URL(x.url); assert.ok(u.protocol === 'https:' && ['huggingface.co', 'github.com'].includes(u.host), x.url); assert.match(x.sha, /^[0-9a-f]{64}$/); assert.ok(x.size > 0);
    if (u.host === 'huggingface.co') assert.match(u.pathname, /\/resolve\/[0-9a-f]{40}\//, 'a fixed revision'); else assert.match(u.pathname, /\/releases\/download\/v[\d.]+\//);
  }
});

// ---------- the sound maker ----------
test('sound maker: one at a time, the text is one argument, nothing is left behind', async () => {
  const cwd = fs.mkdtempSync(path.join(tmp, 'maker-')), runs = []; let now = 0;
  const run = async (exe, args, o) => {
    assert.equal(++now, 1, 'two at once'); runs.push(args); await new Promise(r => setTimeout(r, 5)); now--;
    if (args.includes('boom')) throw Object.assign(new Error('x'), { stderr: 'ggml: out of device memory' });
    fs.writeFileSync(path.join(o.cwd, args[args.indexOf('--out') + 1]), 'WAV');
  };
  const m = createSoundMaker({ packs: { ready: id => id === 'sounds', path: () => cwd }, run }), arg = (i, k) => runs[i][runs[i].indexOf(k) + 1];
  const got = await Promise.all([m.make('sounds', 'door" --out C:/evil\n& calc', 900), m.make('sounds', 'boom', 3).catch(e => e), m.make('sounds', 'rain', 0.01)]);
  assert.equal(String(got[0].data), 'WAV'); assert.equal(arg(0, '--prompt'), 'door" --out C:/evil & calc'); assert.match(arg(0, '--out'), /^out-[\w-]+\.wav$/); assert.equal(arg(0, '--duration'), '30'); assert.equal(arg(2, '--duration'), '0.5');
  assert.match(got[1].message, /graphics memory/); assert.notEqual(got[0].seed, got[2].seed); assert.deepEqual(fs.readdirSync(cwd), []);
  await assert.rejects(m.make('music', 'x', 20), /Install/); await assert.rejects(m.make('toString', 'x', 2), /Unknown/); await assert.rejects(m.make('sounds', ' \n', 2), /Describe/);
});

// ---------- bought sounds ----------
const KEY = 'test-key-77aa'; // secret-scan: fake
const RIFF = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE', 'latin1'), Buffer.alloc(100)]);
function shop(...answers) {
  const calls = [], v = createVoice({ dir: path.join(tmp, 'v' + ++n), key: () => KEY, enabled: () => true, options: () => ({}), load: () => null, save() {}, wait: async () => {}, fetchFn: async (u, o) => { calls.push({ u: String(u), o, body: JSON.parse(o.body) }); return (answers.length > 1 ? answers.shift() : answers[0])(); } });
  return { v, calls };
}
const sound = () => new Response(RIFF, { headers: { 'content-type': 'audio/wav' } }), no = (status, code) => () => new Response(JSON.stringify({ detail: { code, message: code } }), { status, headers: { 'content-type': 'application/json' } });
test('bought sounds: nothing without a shown cost, each once, only to the service', async () => {
  const { v, calls } = shop(sound);
  await assert.rejects(v.makeSound('x', 0), /cost/); assert.equal(calls.length, 0);
  const q = v.soundCost([{ text: 'door', seconds: 4 }, { text: 'rain', seconds: 99 }, { text: '' }]);
  assert.deepEqual([q.sounds, q.credits], [2, 40 * 34]);
  assert.ok((await v.makeSound(q.id, 0)).equals(RIFF)); await assert.rejects(v.makeSound(q.id, 0), /cost/); assert.equal(calls.length, 1);
  assert.ok(calls[0].u.startsWith(HOST + '/v1/sound-generation?') && calls[0].o.redirect === 'error' && calls[0].o.headers['xi-api-key'] === KEY && !JSON.stringify(calls[0].body).includes(KEY));
  assert.deepEqual([calls[0].body.text, calls[0].body.duration_seconds], ['door', 4]);
  const q2 = v.soundCost([{ text: 'x', seconds: 1 }]); await assert.rejects(v.makeSound(q.id, 1), /cost/, 'an older price is void'); for (const i of [-1, 1, '0', 0.5, null]) await assert.rejects(v.makeSound(q2.id, i), /cost/);
});
test('bought sounds: a refused one may be tried again, one that was perhaps made may not', async () => {
  const a = shop(no(400, 'bad_prompt'), sound), q = a.v.soundCost([{ text: 'door', seconds: 1 }]); await assert.rejects(a.v.makeSound(q.id, 0)); assert.ok((await a.v.makeSound(q.id, 0)).length);
  const b = shop(() => { throw new TypeError('fetch failed'); }, sound), p = b.v.soundCost([{ text: 'door', seconds: 1 }]); await assert.rejects(b.v.makeSound(p.id, 0)); await assert.rejects(b.v.makeSound(p.id, 0), /cost/);
  const c = shop(() => new Response('<html>', { headers: { 'content-type': 'audio/wav' } })); await assert.rejects(c.v.makeSound(c.v.soundCost([{ text: 'door' }]).id, 0));
});
