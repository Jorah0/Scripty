/* Online sound clips: search queries, validation of API results, ranking, signal tests and the download guard. No network. */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/core/clips.js');

const ID = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const raw = (n, o) => ({ id: ID(n), title: 'Page Turn', url: 'https://cdn.freesound.org/previews/1/' + n + '-hq.mp3', creator: 'Ann', license: 'cc0', license_version: '1.0',
  license_url: 'https://creativecommons.org/publicdomain/zero/1.0/', foreign_landing_url: 'https://freesound.org/people/a/sounds/' + n, duration: 1500, filetype: 'mp3', source: 'freesound',
  tags: [{ name: 'paper' }], attribution: 'credit ' + n, mature: false, ...o });
const parse = (...r) => C.parseResults({ results: r });

test('queries go from the exact cue to broader ones, without filler words', () => {
  assert.equal(C.queries('brushing the microphone softly')[0], 'brushing microphone');
  assert.equal(C.queries('gentle tapping on wood')[0], 'tapping wood');
  assert.ok(C.queries('match striking and candle lighting').some(q => q.includes('|')), 'ends with an any-word query');
  assert.deepEqual(C.queries('rain'), ['rain']);
  assert.deepEqual(C.queries('softly'), ['softly'], 'a cue of only filler words is still searched');
  assert.deepEqual(C.queries('  ((")) '), []);
  assert.ok(!C.queries('rain" | (evil) -x *').join('').match(/["()*]|-x/), 'search operators in a cue are not passed on');
});

test('only safe, usable results survive', () => {
  assert.equal(parse(raw(1)).length, 1);
  const bad = { 'other host': { url: 'https://evil.example/a.mp3' }, 'look-alike host': { url: 'https://cdn.freesound.org.evil.example/a.mp3' }, 'neighbour host': { url: 'https://evilcdn.freesound.org/a.mp3' }, subdomain: { url: 'https://a.cdn.freesound.org/a.mp3' }, http: { url: 'http://cdn.freesound.org/a.mp3' },
    'local address': { url: 'https://127.0.0.1/a.mp3' }, credentials: { url: 'https://cdn.freesound.org@evil.example/a.mp3' }, port: { url: 'https://cdn.freesound.org:8443/a.mp3' }, 'path as id': { id: '../../evil' },
    'non-commercial': { license: 'by-nc' }, 'share-alike': { license: 'by-sa' }, 'no license': { license: null }, 'not mp3': { filetype: 'html' }, mature: { mature: true },
    'too long': { duration: 181000 }, 'no duration': { duration: null }, 'no title': { title: '' } };
  for (const [why, o] of Object.entries(bad)) assert.equal(parse(raw(1, o)).length, 0, why);
  const [c] = parse(raw(1, { title: 'x'.repeat(500), creator: null, tags: null, foreign_landing_url: 'javascript:alert(1)', license_url: 'javascript:1' }));
  assert.ok(c.title.length <= 120 && c.page === '' && c.licenseUrl === '' && Array.isArray(c.tags));
  const [far] = parse(raw(1, { foreign_landing_url: 'https://evil.example/login', license_url: 'https://creativecommons.org.evil.example/' }));
  assert.ok(far.page === '' && far.licenseUrl === '', 'links go only to Freesound and Creative Commons');
  assert.ok(parse(raw(1))[0].page && parse(raw(1))[0].licenseUrl);
  for (const j of [null, {}, { results: 'x' }, { results: [null, 5] }]) assert.deepEqual(C.parseResults(j), []);
  assert.equal(parse(raw(1), raw(1)).length, 1, 'no duplicates');
});

test('ranking puts the clip that is actually the sound first', () => {
  const list = parse(raw(1, { title: 'Plants rustling', tags: [{ name: 'brushing' }], duration: 4800 }), raw(2, { title: 'Cymbal hard hit', tags: [] }),
    raw(3, { title: 'Soft brush on microphone', tags: [{ name: 'asmr' }], duration: 6000 }), raw(4, { title: 'Microphone brushing beat', tags: [{ name: 'music' }, { name: 'loop' }], duration: 6000 }));
  assert.equal(C.rank('brushing the microphone softly', 'sfx', list)[0].id, ID(3), 'word forms match and music is avoided');
  const len = parse(raw(1, { title: 'Rain on window', duration: 900 }), raw(2, { title: 'Rain on window', duration: 60000 }));
  assert.equal(C.rank('rain on the window', 'sfx', len)[0].id, ID(2), 'ambience wants a long clip');
  const hit = parse(raw(1, { title: 'Door knock', duration: 120000 }), raw(2, { title: 'Door knock', duration: 1500 }));
  assert.equal(C.rank('door knock', 'sfx', hit)[0].id, ID(2), 'a single hit wants a short one');
  const beat = parse(raw(1, { title: 'Paper crumple', tags: [{ name: 'music' }] }), raw(2, { title: 'Paper crumple', license: 'by' }));
  assert.equal(C.rank('paper crumple', 'sfx', beat)[0].id, ID(2), 'a musical take loses to the plain sound');
  const broken = parse(raw(1), raw(2, { title: 'Dog bark', tags: [] }));
  broken[0].error = 'gone';
  assert.equal(C.rank('page turn', 'sfx', broken)[0].id, ID(2), 'a clip that cannot be fetched sinks below everything');
  const mus = parse(raw(1, { title: 'Soft piano', duration: 60000, tags: [{ name: 'music' }] }));
  assert.ok(C.rank('soft piano', 'music', mus)[0].score > C.rank('soft piano', 'sfx', mus)[0].score, 'music is welcome on a music cue');
  const lic = parse(raw(1, { license: 'by' }), raw(2));
  assert.equal(C.rank('page turn', 'sfx', lic)[0].id, ID(2), 'equal clips: the one needing no credit');
  assert.ok(C.rank('page turn', 'sfx', parse(raw(1)))[0].score >= C.GOOD && C.rank('page turn', 'sfx', parse(raw(1, { title: 'Dog bark', tags: [] })))[0].score < C.GOOD);
});

test('a soft cue never gets a harsh clip, and a half match is never picked automatically', () => {
  const list = parse(raw(1, { title: 'Cymbol 1 Hard Hit Brushes.wav', tags: [{ name: 'drum' }], duration: 4000 }), raw(2, { title: 'brush rising', tags: [], duration: 1800 }));
  for (const c of list) c.stats = C.stats(sig(1, tone(0.1)), RATE);
  const r = C.rank('brushing the microphone softly', 'sfx', list);
  assert.equal(r[0].id, ID(2));
  for (const c of r) assert.ok(c.score < C.GOOD, c.title + ' ' + c.score);
  const knock = parse(raw(1, { title: 'Door knocking (Angry)' }), raw(2, { title: 'Door knocking', license: 'by' }));
  assert.equal(C.rank('gentle door knock', 'sfx', knock)[0].id, ID(2));
  assert.equal(C.rank('door knock', 'sfx', knock)[0].id, ID(1), 'only when the cue asks for softness');
});

test('of two equal matches, the better recording wins', () => {
  const rec = (air, noise) => ({ ...C.stats(sig(2, t => (t < 1 ? tone(0.2)(t) : noise * Math.sin(5000 * t))), RATE), air });
  const pair = (a, b, label = 'page turn') => { const l = parse(raw(1), raw(2)); l[0].stats = a; l[1].stats = b; return C.rank(label, 'sfx', l)[0].id; };
  assert.equal(pair(rec(6000, 1e-5), rec(15000, 1e-5)), ID(2), 'full bandwidth beats dull');
  assert.equal(pair(rec(15000, 0.01), rec(15000, 1e-5)), ID(2), 'a quiet background beats a noisy one');
  assert.ok(C.quality(rec(15000, 1e-5)) === 10 && C.quality(rec(0, 0.05)) < 3);
  const steady = { ...C.stats(sig(2, tone(0.2)), RATE), air: 15000 };
  assert.equal(C.quality(steady, true), 10, 'rain is steady by nature: that is not noise');
  const loose = parse(raw(1, { title: 'Metal impact 3', tags: [{ name: 'door' }, { name: 'knock' }] })); loose[0].stats = rec(15000, 1e-5);
  const [lr] = C.rank('door knock', 'sfx', loose);
  assert.ok(lr.match < C.GOOD && lr.score > lr.match, 'a fine recording of something loosely related is never picked automatically: ' + lr.match);
  const good = parse(raw(1)); good[0].stats = rec(0, 0.05); assert.ok(C.rank('page turn', 'sfx', good)[0].match >= C.GOOD, 'and a plain recording of the right thing is');
  good[0].stats = { ...good[0].stats, clipped: 0.1 }; assert.ok(C.rank('page turn', 'sfx', good)[0].match < C.GOOD, 'unless it is distorted');
  const match = parse(raw(1), raw(2, { title: 'Dog bark', tags: [] })); match[0].stats = rec(0, 0.05); match[1].stats = rec(15000, 1e-5);
  assert.equal(C.rank('page turn', 'sfx', match)[0].id, ID(1), 'but the right sound always comes before the better recording');
});

const RATE = 8000;
const sig = (secs, f) => Float32Array.from({ length: secs * RATE }, (_, i) => f(i / RATE));
const tone = (a, from = 0, to = 99) => t => (t >= from && t < to ? a * Math.sin(2 * Math.PI * 440 * t) : 0);

test('the signal test measures loudness, distortion and length', () => {
  const ok = C.stats(sig(2, tone(0.1)), RATE);
  assert.ok(Math.abs(ok.rmsDb - -23) < 0.5, 'rms ' + ok.rmsDb);
  assert.ok(ok.clipped === 0 && Math.abs(ok.seconds - 2) < 0.05);
  const late = C.stats(sig(3, tone(0.3, 1.2, 2)), RATE);
  assert.ok(Math.abs(late.seconds - 0.8) < 0.05, JSON.stringify(late));
  assert.ok(C.stats(sig(1, t => Math.max(-1, Math.min(1, tone(4)(t)))), RATE).clipped > 0.1);
  for (const s of [C.stats(sig(1, () => 0), RATE), C.stats(new Float32Array(0), RATE)]) assert.ok(s.seconds === 0 && Number.isFinite(s.rmsDb));
});

test('the verdict names problems and sinks bad clips', () => {
  const v = (f, secs = 2) => C.verdict(C.stats(sig(secs, f), RATE));
  assert.deepEqual(v(tone(0.1)).problems, []);
  for (const [f, want] of [[t => Math.max(-1, Math.min(1, tone(4)(t))), /distort/i], [tone(0.002), /quiet/i], [() => 0, /silent/i]]) assert.match(v(f).problems.join(), want);
  const list = parse(raw(1), raw(2));
  list[0].stats = C.stats(sig(1, () => 0), RATE); list[1].stats = C.stats(sig(1, tone(0.1)), RATE);
  assert.equal(C.rank('page turn', 'sfx', list)[0].id, ID(2));
  list[0].stats = undefined; list[0].error = 'failed';
  assert.equal(C.rank('page turn', 'sfx', list)[0].id, ID(2), 'a clip that could not be downloaded never wins');
});

const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)]);
const reply = (body, o = {}) => new Response(body, o);
const URL1 = 'https://cdn.freesound.org/previews/1/1-hq.mp3';

test('download follows only trusted addresses, checks the size and that it is audio', async () => {
  assert.deepEqual(await C.download(URL1, async () => reply(MP3)), MP3);
  const seen = [];
  const redirect = to => async u => { seen.push(u); return seen.length === 1 ? reply(null, { status: 302, headers: { location: to } }) : reply(MP3); };
  assert.ok(await C.download(URL1, redirect('/previews/1/other.mp3')));
  for (const to of ['http://127.0.0.1:11434/api/tags', 'https://evil.example/x.mp3', 'file:///etc/passwd', '//localhost/x']) {
    seen.length = 0;
    await assert.rejects(C.download(URL1, redirect(to)), /not allowed/, to);
    assert.equal(seen.length, 1, 'the redirect target was never contacted: ' + to);
  }
  await assert.rejects(C.download(URL1, async () => reply(null, { status: 302, headers: { location: URL1 } })), /redirect/i, 'loops end');
  await assert.rejects(C.download('https://evil.example/x.mp3', async () => { throw new Error('contacted'); }), /not allowed/);
  await assert.rejects(C.download(URL1, async () => reply('<html>')), /not an MP3/);
  await assert.rejects(C.download(URL1, async () => reply('nope', { status: 404 })), /404/);
  await assert.rejects(C.download(URL1, async () => reply(Buffer.concat([MP3, Buffer.alloc(5000)])), 1000), /too large/);
  let opts; await C.download(URL1, async (u, o) => { opts = o; return reply(MP3); });
  assert.ok(opts.redirect === 'manual' && opts.signal && !JSON.stringify(opts.headers || {}).match(/authorization|cookie/i));
});

test('a refused answer is not left hanging open', async () => {
  let cancelled = 0;
  const open = o => new Response(new ReadableStream({ cancel() { cancelled++; } }), o);
  await assert.rejects(C.download(URL1, async () => open({ status: 500 })), /500/);
  let n = 0; await C.download(URL1, async () => (n++ ? reply(MP3) : open({ status: 302, headers: { location: '/x.mp3' } })));
  assert.equal(cancelled, 2);
});

test('a slow download finishes; only silence or an endless one is given up', async () => {
  const trickle = (chunks, gap, hang) => async () => reply(new ReadableStream({ async start(c) { c.enqueue(MP3); for (let i = 0; i < chunks; i++) { await new Promise(r => setTimeout(r, gap)); try { c.enqueue(Buffer.alloc(10)); } catch { return; } } if (!hang) c.close(); } }));
  assert.equal((await C.download(URL1, trickle(12, 40), 0, { idle: 400, total: 20000 })).length, MP3.length + 120, 'slower in total than the idle limit, but always moving');
  const t0 = performance.now();
  await assert.rejects(C.download(URL1, trickle(1, 5, true), 0, { idle: 80, total: 5000 }), /stopped sending/);
  await assert.rejects(C.download(URL1, trickle(200, 10), 0, { idle: 1000, total: 200 }), /too long/);
  await assert.rejects(C.download(URL1, () => new Promise(() => {}), 0, { idle: 80, total: 5000 }), /stopped sending/, 'a server that never answers');
  assert.ok(performance.now() - t0 < 4500);
});

test('search widens only when needed, asks for the right licenses and explains failures', async () => {
  const urls = [];
  const api = lists => async u => { urls.push(new URL(u)); return Response.json({ results: lists.shift() || [] }); };
  const many = Array.from({ length: 9 }, (_, i) => raw(i + 1));
  assert.equal((await C.search('page turn', 'sfx', {}, api([many]))).length, 9);
  assert.equal(urls.length, 1);
  assert.equal(urls[0].host, 'api.openverse.org');
  assert.deepEqual([urls[0].searchParams.get('license'), urls[0].searchParams.get('source'), urls[0].searchParams.get('mature')], ['cc0,pdm,by', 'freesound', 'false']);
  urls.length = 0;
  const got = await C.search('match striking loudly', 'sfx', { noCredit: true }, api([[raw(1)], [raw(1), raw(2)]]));
  assert.ok(urls.length > 1 && got.length === 2 && urls[0].searchParams.get('license') === 'cc0,pdm');
  assert.deepEqual(await C.search('  ', 'sfx', {}, async () => { throw new Error('contacted'); }), []);
  await assert.rejects(C.search('rain', 'sfx', {}, async () => reply('', { status: 429 })), /busy/i);
  await assert.rejects(C.search('rain', 'sfx', {}, async () => { throw new TypeError('fetch failed'); }), /reach/i);
  await assert.rejects(C.search('rain', 'sfx', {}, async () => reply('<html>')), /reach|answer/i);
  for (const fails of [() => reply('', { status: 429 }), () => { throw new TypeError('fetch failed'); }, () => reply('<html>')]) {
    let n = 0;
    const found = await C.search('match striking loudly', 'sfx', {}, async () => (n++ ? fails() : Response.json({ results: [raw(1), raw(2), raw(3)] })));
    assert.ok(n === 2 && found.length === 3, 'what the closer search found is kept when the broader one fails, and nothing more is asked');
  }
});
