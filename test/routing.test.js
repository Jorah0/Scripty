const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const W = require('../src/core/wav.js');
const { createRouting, isPrivate, cleanEvent } = require('../src/core/routing.js');
const { RouteClock, RoutePlayer } = require('../src/route/player.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-routing-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (f()) return true; return false; };
const wav = secs => Buffer.from(W.encode([new Float32Array(Math.round(48000 * secs)).fill(0.1)], 48000));

function setup(over) {
  let saved = null;
  const sounds = { 'sound-aaa': { buf: wav(0.1), ver: '1' }, 'sound-bbb': { buf: wav(0.2), ver: '1' } }, statuses = [];
  const routing = createRouting({
    staticDir: path.join(__dirname, '..', 'src'), load: () => saved, save: r => { saved = JSON.parse(JSON.stringify(r)); },
    soundInfo: id => (Object.hasOwn(sounds, id) ? { ver: sounds[id].ver, size: sounds[id].size || sounds[id].buf.length } : null), soundFile: id => { const f = path.join(tmp, id + '-' + crypto.randomUUID()); fs.writeFileSync(f, sounds[id].buf); return f; }, onStatus: () => statuses.push(1), port: 0, ...over,
  });
  return { routing, sounds, statuses, saved: () => saved };
}
const keyOf = link => link.split('#')[1];
async function obsRow(s, o = {}) { const id = s.routing.add('obs', o.where || 'here'); await s.routing.set(id, { on: true, ...o.set }); const link = s.routing.link(id); return { id, link, key: keyOf(link), port: s.routing.status().port }; }
const req = (port, p, o = {}) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method: o.method || 'GET', headers: { ...(o.key ? { authorization: 'Bearer ' + o.key } : {}), ...(o.body ? { 'content-type': 'application/json' } : {}), ...o.headers } }, res => {
    const c = []; res.on('data', d => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c) }));
  });
  r.on('error', reject); r.end(o.body ? (typeof o.body === 'string' ? o.body : JSON.stringify(o.body)) : undefined);
});
/** Opens the event stream; got fills with the messages. */
function listen(port, key) {
  const got = []; let r;
  const opened = new Promise((resolve, reject) => {
    r = http.get({ host: '127.0.0.1', port, path: '/api/route/events', headers: { authorization: 'Bearer ' + key } }, res => {
      let buf = ''; res.on('data', d => { buf += d; const l = buf.split('\n'); buf = l.pop(); for (const x of l) if (x) got.push(JSON.parse(x)); else got.beats = (got.beats || 0) + 1; });
      res.on('close', () => { got.closed = true; }); res.on('error', () => {}); resolve(res.statusCode);
    });
    r.on('error', e => { got.closed = true; reject(e); });
  });
  return { got, opened, close: () => r.destroy() };
}
const play = (n, o) => ({ type: 'play', n, id: 'rain', v: { pitch: 1, gain: 1, offset: 0 }, volume: 0.8, max: 0, ...o });

test('nothing listens until a row needs it, and only on this PC when that is enough', async () => {
  const s = setup(); const { routing } = s;
  await routing.sync(); assert.equal(routing.status().running, false);
  const id = routing.add('obs', 'here'); assert.equal(routing.status().running, false, 'a row that is off');
  await routing.set(id, { on: true }); assert.equal(routing.status().running, true); assert.equal(routing.status().host, '127.0.0.1');
  const lan = routing.add('obs', 'lan'); await routing.set(lan, { on: true }); assert.equal(routing.status().host, '0.0.0.0');
  await routing.set(lan, { on: false }); assert.equal(routing.status().host, '127.0.0.1', 'closed to the network again');
  await routing.remove(id); assert.equal(routing.status().running, false);
  await routing.remove(lan); assert.equal(routing.status().rows.length, 0);
  await routing.stop();
});

test('keys: only a hash is kept, a new link replaces the old one, removing ends it at once', async () => {
  const s = setup(), a = await obsRow(s);
  try {
    assert.match(a.link, /^http:\/\/127\.0\.0\.1:\d+\/route\/#[\w-]{43}$/);
    assert.ok(!JSON.stringify(s.saved()).includes(a.key) && s.saved().rows[0].hash === crypto.createHash('sha256').update(a.key).digest('hex'));
    assert.ok(!JSON.stringify(s.routing.status()).includes(a.key) && !/hash/.test(JSON.stringify(s.routing.status())), 'the window never sees a key or its hash');
    for (const p of ['/api/route/events', '/api/route/time', '/api/route/sound/sound-aaa']) for (const key of ['', 'x', a.key.slice(1), a.key + 'A']) assert.equal((await req(a.port, p, { key })).status, 401, p);
    const l = listen(a.port, a.key); assert.equal(await l.opened, 200);
    const again = keyOf(s.routing.link(a.id)); assert.notEqual(again, a.key);
    assert.ok(await until(() => l.got.closed), 'the old connection ends'); assert.equal((await req(a.port, '/api/route/time', { key: a.key })).status, 401);
    const m = listen(a.port, again); await m.opened; const other = await obsRow(s);
    await s.routing.remove(a.id); assert.ok(await until(() => m.got.closed)); assert.equal((await req(a.port, '/api/route/time', { key: again })).status, 401);
    assert.equal((await req(other.port, '/api/route/time', { key: other.key })).status, 200, 'another row is not touched');
    assert.equal((await req(other.port, '/api/route/time?token=' + other.key)).status, 401, 'a key in an address is not accepted');
  } finally { await s.routing.stop(); }
});

test('an OBS link can hear and report, nothing else', async () => {
  const s = setup(), a = await obsRow(s);
  try {
    for (const p of ['/', '/api/state', '/api/events', '/api/command', '/api/pair', '/remote.js', '/api/route/command', '/../main.js', '/route/../core/routing.js', '/core/routing.js', '/config.json', '/api/route/sound/', '/api/route/sound/..%2f..%2fconfig.json', '/api/route/sound/unknown-id', '/api/route/sound/__proto__'])
      for (const method of ['GET', 'POST']) assert.ok([400, 403, 404, 405].includes((await req(a.port, p, { method, key: a.key, body: method === 'POST' ? { type: 'next-sound' } : undefined })).status), method + ' ' + p);
    for (const p of ['/route/', '/route/route.js', '/route/player.js', '/scriptkit.js', '/sfx.js']) assert.equal((await req(a.port, p)).status, 200, p);
    const page = await req(a.port, '/route/'); assert.match(page.headers['content-security-policy'], /default-src 'none'/); assert.ok(!/unsafe/.test(page.headers['content-security-policy'].replace("style-src 'unsafe-inline'", '')));
    assert.equal((await req(a.port, '/route/', { headers: { host: 'evil.example:1' } })).status, 421);
    assert.equal((await req(a.port, '/api/route/time', { key: a.key, headers: { origin: 'http://evil.example' } })).status, 403);
    assert.equal((await req(a.port, '/api/route/status', { method: 'POST', key: a.key, body: '{', headers: {} })).status, 400);
    assert.equal((await req(a.port, '/api/route/status', { method: 'POST', key: a.key, headers: { 'content-type': 'text/plain' } })).status, 415);
    assert.equal((await req(a.port, '/api/route/status', { method: 'POST', key: a.key, body: { missed: ['x'.repeat(70000)] } }).catch(() => ({ status: 400 }))).status, 400, 'too large');
  } finally { await s.routing.stop(); }
});

test('sounds: only what was offered, only real WAVs, within the limits, and never an old version', async () => {
  const s = setup(), a = await obsRow(s);
  try {
    assert.equal((await req(a.port, '/api/route/sound/sound-aaa', { key: a.key })).status, 404, 'not offered yet');
    s.routing.offer(['sound-aaa', 'sound-aaa', 'sound-zzz', '../x', 5, null]);
    const r = await req(a.port, '/api/route/sound/sound-aaa', { key: a.key }); assert.equal(r.status, 200); assert.deepEqual(r.body, s.sounds['sound-aaa'].buf); assert.equal(r.headers['content-type'], 'audio/wav');
    assert.equal((await req(a.port, '/api/route/sound/sound-bbb', { key: a.key })).status, 404);
    const l = listen(a.port, a.key); await l.opened; await until(() => l.got.length);
    assert.deepEqual(l.got[0], { type: 'config', on: true, volume: 1, method: 'there', sounds: [{ id: 'sound-aaa', ver: '1', size: s.sounds['sound-aaa'].buf.length }] });
    s.sounds['sound-aaa'] = { buf: wav(0.3), ver: '2' }; s.routing.offer(['sound-aaa', 'sound-bbb']); assert.ok(await until(() => l.got.length === 2));
    assert.deepEqual(l.got[1].sounds.map(x => x.id + x.ver), ['sound-aaa2', 'sound-bbb1']);
    s.sounds['sound-aaa'].buf = Buffer.from('not a wav at all, but long enough to look like something'.repeat(3)); assert.equal((await req(a.port, '/api/route/sound/sound-aaa', { key: a.key })).status, 404);
    const good = wav(0.4), fake = Buffer.from(good); fake.write('XXXX', 8); s.sounds['sound-aaa'] = { buf: fake, ver: '3' }; s.routing.offer(['sound-aaa']); assert.equal((await req(a.port, '/api/route/sound/sound-aaa', { key: a.key })).status, 404, 'the right size, but not a WAV');
    s.sounds['sound-aaa'].buf = good; assert.equal((await req(a.port, '/api/route/sound/sound-aaa', { key: a.key })).status, 200, 'control'); s.routing.offer(['sound-aaa', 'sound-bbb']);
    s.sounds['sound-aaa'].size = 61 * 1024 * 1024; s.routing.offer(['sound-aaa', 'sound-bbb']); await until(() => l.got.at(-1).sounds.length === 1 && l.got.at(-1).sounds[0].id === 'sound-bbb');
    assert.deepEqual(l.got.at(-1).sounds.map(x => x.id), ['sound-bbb']); assert.deepEqual(s.routing.status().tooBig, ['sound-aaa'], 'and the page can say which');
    for (let i = 0; i < 9; i++) s.sounds['big-00000' + i] = { buf: wav(0.1), ver: '1', size: 50 * 1024 * 1024 };
    s.routing.offer(Object.keys(s.sounds).filter(k => k.startsWith('big'))); assert.equal(s.routing.status().rows[0].total, 5, '256 MB in all'); assert.equal(s.routing.status().tooBig.length, 4);
  } finally { await s.routing.stop(); }
});

test('play and stop reach every row that is on, in order, stamped with the time', async () => {
  const s = setup(), a = await obsRow(s), b = await obsRow(s);
  try {
    const la = listen(a.port, a.key), lb = listen(b.port, b.key); await Promise.all([la.opened, lb.opened]); await until(() => la.got.length && lb.got.length);
    await s.routing.set(b.id, { on: false }); assert.ok(await until(() => lb.got.some(m => m.type === 'config' && !m.on)));
    s.routing.send(play(1)); s.routing.send({ type: 'stop', n: 2 }); assert.ok(await until(() => la.got.length === 3));
    assert.equal(la.got[1].type + la.got[1].n + la.got[2].type + la.got[2].n, 'play1stop2'); assert.ok(Number.isFinite(la.got[1].at));
    const t = JSON.parse((await req(a.port, '/api/route/time', { key: a.key })).body).t; assert.ok(t >= la.got[1].at && t - la.got[1].at < 2000, 'the same clock');
    await sleep(50); assert.ok(!lb.got.some(m => m.type === 'play'), 'a row that is off hears nothing');
    await s.routing.set(a.id, { volume: 0.25, method: 'live' }); assert.ok(await until(() => la.got.at(-1).type === 'config')); assert.equal(la.got.at(-1).volume + la.got.at(-1).method, '0.25live');
    const n = la.got.length; s.routing.send(play(3)); await until(() => la.got.length > n); await sleep(40); assert.deepEqual(la.got.slice(n), [{ type: 'wake', n: 3 }], 'Live gets the audio, and only a word that something new plays');
    s.routing.send({ type: 'stop', n: 4 });
  } finally { await s.routing.stop(); }
});

test('what the window sends is rebuilt field by field', () => {
  assert.equal(cleanEvent(null), null); assert.equal(cleanEvent({ type: 'next-sound' }), null); assert.equal(cleanEvent({ type: 'play', n: 1, id: '../x' }), null); assert.equal(cleanEvent({ type: 'play', n: 'x', id: 'rain' }), null);
  const e = cleanEvent({ ...play(5, { volume: 9, max: -1, level: 99, file: 1, id: 'sound-aaa', v: { pitch: 'x', gain: 1e9, offset: -4 } }), key: 'secret', name: 'label', path: 'C:/x' });
  assert.deepEqual(e, { type: 'play', n: 5, id: 'sound-aaa', file: true, level: 4, v: { pitch: 1, gain: 4, offset: 0 }, volume: 1, max: 0 });
  const r = cleanEvent(play(6, { id: 'gen-1', layers: [{ type: 'tone', freq: 1e9, evil: 1 }] }));
  assert.ok(r.layers.length === 1 && r.layers[0].freq <= 20000 && !('evil' in r.layers[0]) && !('name' in r));
  assert.equal(cleanEvent(play(7, { layers: [] })), null); assert.equal(cleanEvent(play(8, { layers: 'x' })), null);
  assert.deepEqual(cleanEvent({ type: 'stop', n: 9, x: 1 }), { type: 'stop', n: 9 });
});

test('the receiver’s report is numbers and known ids only', async () => {
  const s = setup(), a = await obsRow(s);
  try {
    s.routing.offer(['sound-aaa', 'sound-bbb']); const l = listen(a.port, a.key); await l.opened; await until(() => s.routing.status().rows[0].online);
    assert.equal((await req(a.port, '/api/route/status', { method: 'POST', key: a.key, body: { ready: 1, missed: ['sound-aaa', '<img src=x>', 'nope', 7], extra: '<b>' } })).status, 204);
    const row = s.routing.status().rows[0]; assert.equal(row.ready, 1); assert.equal(row.total, 2); assert.deepEqual(row.missed, ['sound-aaa']);
    await req(a.port, '/api/route/status', { method: 'POST', key: a.key, body: { ready: 1e9, missed: 'x' } }); assert.equal(s.routing.status().rows[0].ready, 2);
    l.close(); assert.ok(await until(() => !s.routing.status().rows[0].online), 'offline when it goes');
  } finally { await s.routing.stop(); }
});

test('the connection proves it is alive, and a receiver that stops reading is dropped without holding anything up', async () => {
  const s = setup({ beatMs: 40, maxPending: 50000 }), a = await obsRow(s);
  try {
    const l = listen(a.port, a.key); await l.opened; assert.ok(await until(() => l.got.beats >= 3), 'beats: ' + l.got.beats); l.close();
    const stuck = await new Promise(r => { const q = http.get({ host: '127.0.0.1', port: a.port, path: '/api/route/events', headers: { authorization: 'Bearer ' + a.key } }, res => { res.pause(); res.on('error', () => {}); r(q); }); });
    const layers = Array(6).fill({ type: 'tone', freq: 500, dur: 0.1 }), t0 = Date.now(); for (let i = 1; i < 8000; i++) s.routing.send(cleanEvent(play(i, { id: 'gen-1', layers })));
    assert.ok(Date.now() - t0 < 4000, 'sending never waits'); assert.ok(await until(() => !s.routing.status().rows[0].online, 4000), 'the stalled one is dropped'); stuck.destroy();
  } finally { await s.routing.stop(); }
});

test('one receiver cannot use up the server', async () => {
  const s = setup(), a = await obsRow(s), all = [];
  try {
    for (let i = 0; i < 6; i++) { const l = listen(a.port, a.key); all.push(l); await l.opened; }
    assert.ok(await until(() => all.filter(l => !l.got.closed).length === 1), 'the newest connection of a row replaces the older ones');
    const codes = []; for (let i = 0; i < 120; i++) codes.push((await req(a.port, '/api/route/time', { key: a.key })).status);
    assert.ok(codes.includes(429), 'too many requests are refused');
  } finally { all.forEach(l => l.close()); await s.routing.stop(); }
});

test('a link that is off gives nothing away', async () => {
  const s = setup(), a = await obsRow(s), b = await obsRow(s); s.routing.offer(['sound-aaa']);
  try {
    const l = listen(b.port, b.key); await l.opened; await until(() => l.got.length);
    assert.equal((await req(b.port, '/api/route/sound/sound-aaa', { key: b.key })).status, 200);
    await s.routing.set(b.id, { on: false }); assert.ok(await until(() => l.got.length === 2)); assert.deepEqual([l.got[1].on, l.got[1].sounds], [false, []]); await s.routing.set(b.id, { on: true, method: 'live' }); assert.ok(await until(() => l.got.length >= 3)); assert.deepEqual([l.got.at(-1).on, l.got.at(-1).sounds], [true, []], 'a Live row is sent no list: it has nothing to fetch'); await s.routing.set(b.id, { on: false, method: 'there' }); await until(() => !l.got.at(-1).on);
    assert.equal((await req(b.port, '/api/route/sound/sound-aaa', { key: b.key })).status, 403);
    assert.equal((await req(a.port, '/api/route/sound/sound-aaa', { key: a.key })).status, 200, 'the other row still works'); l.close();
  } finally { await s.routing.stop(); }
});

test('a link for this PC is worth nothing from another one, even while the network can reach the server', async () => {
  let from = '127.0.0.1'; const s = setup({ addressOf: () => from }), here = await obsRow(s), lan = await obsRow(s, { where: 'lan' }); s.routing.offer(['sound-aaa']);
  const port = s.routing.status().port, paths = ['/api/route/time', '/api/route/events', '/api/route/sound/sound-aaa'];
  try {
    assert.equal(s.routing.status().host, '0.0.0.0');
    for (from of ['192.168.1.9', '::ffff:10.0.0.4', '100.64.0.9']) for (const p of paths) assert.equal((await req(port, p, { key: here.key })).status, 403, from + p);
    assert.equal((await req(port, '/api/route/status', { method: 'POST', key: here.key, body: { ready: 1 } })).status, 403);
    assert.equal((await req(port, '/api/route/time', { key: lan.key })).status, 200, 'a network link works from there');
    from = '8.8.8.8'; assert.equal((await req(port, '/api/route/time', { key: lan.key })).status, 403, 'but never from the internet');
    for (from of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.equal((await req(port, '/api/route/time', { key: here.key })).status, 200, from);
  } finally { await s.routing.stop(); }
});

test('downloads: two at a time for a link, and they end with it', async () => {
  const s = setup({ idleMs: 800 }), a = await obsRow(s), big = wav(60); s.sounds['sound-big'] = { buf: big, ver: '1' }; s.routing.offer(['sound-big']);
  const hold = key => new Promise(resolve => { const r = http.get({ host: '127.0.0.1', port: a.port, path: '/api/route/sound/sound-big', agent: false, headers: { authorization: 'Bearer ' + key } }, res => { res.pause(); res.on('error', () => {}); open.push(r); resolve(res.statusCode); }); r.on('error', () => resolve(0)); });
  const open = []; // the server is asked, not the client: a paused client does not notice that it was cut off
  const free = async (key, ms) => { let code; for (const t = Date.now(); (code = await hold(key)) === 429 && Date.now() - t < ms;) await sleep(20); return code; };
  try {
    assert.deepEqual([await hold(a.key), await hold(a.key), await hold(a.key)], [200, 200, 429]);
    assert.equal(await free(a.key, 8000), 200, 'readers that stopped were dropped'); await hold(a.key); assert.equal(await hold(a.key), 429);
    const key = keyOf(s.routing.link(a.id)); assert.deepEqual([await free(key, 600), await free(key, 600)], [200, 200], 'a replaced link ends its downloads at once'); // sooner than a reader that stopped is dropped
  } finally { open.forEach(r => r.destroy()); await s.routing.stop(); }
});

test('requests queued behind an unread answer are refused', async () => {
  const s = setup({ idleMs: 60000 }), a = await obsRow(s), open = []; s.sounds['sound-big'] = { buf: wav(60), ver: '1' }; s.routing.offer(['sound-big']);
  const get = 'GET /api/route/sound/sound-big HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ' + a.key + '\r\n\r\n';
  const raw = text => new Promise(resolve => { const k = require('net').connect(a.port, '127.0.0.1', () => { k.pause(); k.write(text); open.push(k); setTimeout(() => resolve(k), 80); }); k.on('error', () => {}); });
  const hold = () => new Promise(resolve => { const r = http.get({ host: '127.0.0.1', port: a.port, path: '/api/route/sound/sound-big', agent: false, headers: { authorization: 'Bearer ' + a.key } }, res => { res.pause(); res.on('error', () => {}); open.push(r); resolve(res.statusCode); }); r.on('error', () => resolve(0)); });
  try {
    const k = await raw(get); assert.equal(await hold(), 200, 'control: one real download takes one slot'); open.pop().destroy(); await sleep(60);
    const free = async () => { let code; for (const t = Date.now(); (code = await hold()) === 429 && Date.now() - t < 5000;) await sleep(20); return code; }; // the server hears of an end a moment later
    k.write(get); await sleep(80); assert.equal(await free(), 200, 'a queued request takes none'); assert.equal(await free(), 200, 'and its connection was closed, with the download it was queued behind');
  } finally { open.forEach(k => k.destroy()); await s.routing.stop(); }
});

test('a long list of sounds arrives whole: fetching and reporting are never refused for their number', async () => {
  const s = setup(), a = await obsRow(s); for (let i = 0; i < 150; i++) s.sounds['many-' + i] = { buf: wav(0.01), ver: '1' };
  s.routing.offer(Object.keys(s.sounds).filter(k => k.startsWith('many')));
  const l = listen(a.port, a.key); await l.opened; await until(() => l.got.length);
  const codes = new Set(), p = new RoutePlayer({ now: () => performance.now(), reportMs: 20, sound: { stopReceived() {}, has: () => false }, report: async r => (await req(a.port, '/api/route/status', { method: 'POST', key: a.key, body: r })).status === 204,
    fetchSound: async x => { const r = await req(a.port, '/api/route/sound/' + x.id, { key: a.key }); codes.add(r.status); if (r.status !== 200) throw new Error(String(r.status)); return r.body; } });
  try { await p.message(l.got[0]); assert.equal([...p.held.values()].filter(h => h.sound).length, 150); assert.deepEqual([...codes], [200]); assert.ok(await until(() => s.routing.status().rows[0].ready === 150), 'and the row says so: ' + s.routing.status().rows[0].ready); } finally { p.lost(); l.close(); await s.routing.stop(); }
});

test('a second page with the same link: the newest one plays, and the older one is told instead of fighting for it', async () => {
  const s = setup(), a = await obsRow(s);
  try {
    const x = listen(a.port, a.key); await x.opened; await until(() => x.got.length); assert.equal(JSON.parse((await req(a.port, '/api/route/time', { key: a.key })).body).open, true);
    const before = s.routing.status().rows[0].conn; const y = listen(a.port, a.key); await y.opened; assert.ok(Number.isInteger(before) && s.routing.status().rows[0].conn !== before, 'the page can see that it is another connection'); assert.ok(await until(() => x.got.closed)); assert.equal(x.got.at(-1).type, 'replaced'); assert.ok(!y.got.closed);
    y.close(); assert.ok(await until(() => !s.routing.status().rows[0].online)); assert.equal(JSON.parse((await req(a.port, '/api/route/time', { key: a.key })).body).open, false, 'so the older one knows when it may come back');
  } finally { await s.routing.stop(); }
});

test('nothing that stayed silent goes unreported', async () => {
  const s = setup(), a = await obsRow(s), l = listen(a.port, a.key); await l.opened; await until(() => s.routing.status().rows[0].online);
  try {
    s.routing.offer(['sound-aaa', 'lost-file-1']); assert.deepEqual(s.routing.status().unavailable, ['lost-file-1'], 'a sound of the script that cannot be sent at all');
    s.routing.send(cleanEvent(play(1, { id: 'gen-ai-1', layers: [{ type: 'tone', freq: 500, dur: 0.1 }] }))); s.routing.send(cleanEvent(play(2, { id: 'other-file', file: true })));
    await req(a.port, '/api/route/status', { method: 'POST', key: a.key, body: { ready: 1, missed: ['gen-ai-1', 'other-file', 'never-sent-1'] } });
    assert.deepEqual(s.routing.status().rows[0].missed, ['gen-ai-1', 'other-file']);
  } finally { l.close(); await s.routing.stop(); }
});

test('a new order alone sends nothing; a file that changed is never played from an old copy', async () => {
  const s = setup(), a = await obsRow(s), l = listen(a.port, a.key); await l.opened; await until(() => l.got.length);
  try {
    s.routing.offer(['sound-aaa', 'sound-bbb']); assert.ok(await until(() => l.got.length === 2)); s.routing.offer(['sound-bbb', 'sound-aaa']); await sleep(60); assert.equal(l.got.length, 2);
    s.routing.send(cleanEvent(play(1, { id: 'sound-aaa', file: true }))); s.sounds['sound-aaa'].ver = '2'; s.routing.send(cleanEvent(play(2, { id: 'sound-aaa', file: true }))); assert.ok(await until(() => l.got.length === 4));
    assert.deepEqual([l.got[2].ver, l.got[3].ver], ['1', '2']); assert.equal((await req(a.port, '/api/route/sound/sound-aaa', { key: a.key })).status, 404, 'nor fetched under the old name');
  } finally { l.close(); await s.routing.stop(); }
});

test('a link that cannot be made leaves the old one working', async () => {
  let nets = [{ url: 'http://192.168.1.2:1/' }]; const s = setup({ nets: () => nets }), a = await obsRow(s, { where: 'lan' });
  try { nets = []; assert.throws(() => s.routing.link(a.id), /network/); assert.equal((await req(a.port, '/api/route/time', { key: a.key })).status, 200); } finally { await s.routing.stop(); }
});

test('offering never throws, asks only about proper ids, and stops at 500', async () => {
  const asked = []; let s = setup({ soundInfo: id => { asked.push(id); if (id === 'boom-0001') throw new Error('library'); return { ver: '1', size: 10 }; } });
  s.routing.offer(['../x', 'C:/x', 'a b', '__proto__', '', 'boom-0001', 'fine-0001']); assert.deepEqual(asked, ['boom-0001', 'fine-0001']);
  s.routing.offer(Array.from({ length: 700 }, (_, i) => 'many-' + i)); const id = s.routing.add('obs', 'here'); assert.equal(s.routing.status().rows.find(r => r.id === id).total, 500); s.routing.offer('x'); s.routing.offer(null); await s.routing.stop();
});

test('when the window is gone every receiver is cut off, so it falls silent', async () => {
  const s = setup(), a = await obsRow(s), l = listen(a.port, a.key); await l.opened; s.routing.silence(); assert.ok(await until(() => l.got.closed)); assert.equal(s.routing.status().running, true); await s.routing.stop();
});

test('names, ports and frames', async () => {
  const bad = { port: 80, rows: [{ id: 'row-1', kind: 'obs', name: '<b>Stream</b> "PC"', on: false }] }, routing = createRouting({ staticDir: '.', load: () => bad, save: () => {}, soundInfo: () => null, soundFile: () => null });
  assert.equal(routing.status().rows[0].name, 'bStreamb PC'); assert.equal(routing.status().configuredPort, 47831); await routing.set('row-1', { name: 'x<script>' }); assert.equal(routing.status().rows[0].name, 'xscript');
  const s = setup(), a = await obsRow(s); try { assert.equal((await req(a.port, '/route/')).headers['x-frame-options'], 'DENY'); await assert.rejects(s.routing.setPort(80)); await assert.rejects(s.routing.setPort(70000)); } finally { await s.routing.stop(); }
});

const stalled = (port, key, list, p = '/api/route/events') => new Promise(r => { const q = http.get({ host: '127.0.0.1', port, path: p, agent: false, headers: { authorization: 'Bearer ' + key } }, res => { res.pause(); res.on('error', () => {}); list.push(q); r(res.statusCode); }); q.on('error', () => {}); });
test('a replaced connection that stopped reading does not linger, and ends at once with its link', async () => {
  const layers = Array(20).fill({ type: 'tone', freq: 500, dur: 0.1 }), fill = async s => { for (let b = 0; b < 4; b++) { for (let i = 1; i < 300; i++) s.routing.send(cleanEvent(play(i, { id: 'gen-1', layers }))); await sleep(15); } }; // in turns: Windows accepts any single write at once
  const s = setup({ replaceMs: 3000, maxPending: 1e9 }), a = await obsRow(s), open = [];
  try {
    for (let i = 0; i < 4; i++) { await stalled(a.port, a.key, open); await fill(s); }
    assert.ok(s.routing.status().connections >= 4, 'control: they are open: ' + s.routing.status().connections);
    assert.ok(await until(() => s.routing.status().connections <= 1, 10000), 'only the newest is left: ' + s.routing.status().connections);
  } finally { open.forEach(q => q.destroy()); await s.routing.stop(); }
  for (const end of ['link', 'remove', 'silence']) {
    const t = setup({ replaceMs: 60000, maxPending: 1e9 }), b = await obsRow(t), l = []; await obsRow(t);
    try {
      for (let i = 0; i < 3; i++) { await stalled(b.port, b.key, l); await fill(t); }
      assert.ok(t.routing.status().connections >= 3); await t.routing[end](b.id); assert.ok(await until(() => t.routing.status().connections === 0), end + ' cuts off every connection of the link: ' + t.routing.status().connections);
    } finally { l.forEach(q => q.destroy()); await t.routing.stop(); }
  }
});

test('asking for sounds is limited too, refused requests included, and a refused one costs nothing', async t => {
  let asked = 0; const s = setup({ soundInfo: () => { asked++; return { ver: '1', size: 10 }; } }), a = await obsRow(s); s.routing.offer(['sound-aaa']);
  const flood = (n, o) => Promise.all(Array.from({ length: n }, () => req(a.port, o.p, { method: o.method, key: a.key, body: o.body }).then(r => r.status, () => 0)));
  let at = performance.now(); const time = t.mock.method(performance, 'now', () => at); // the limit is per second: on a busy PC the flood itself takes several
  try {
    const codes = []; for (let i = 0; i < 60; i++) codes.push(...await flood(40, { p: '/api/route/sound/unknown-1' })); assert.ok(codes.includes(429) && codes.filter(c => c === 404).length >= 500, 'a long list fits, a flood does not: ' + codes.filter(c => c === 404).length + ' of ' + codes.length);
    at += 1100; const posts = []; for (let i = 0; i < 5; i++) posts.push(...await flood(40, { p: '/api/route/sound/sound-aaa', method: 'POST', body: {} })); assert.ok(posts.includes(429), 'only fetching has the higher limit'); at += 1100; const day = t.mock.method(Date, 'now', () => 0); assert.equal((await req(a.port, '/api/route/sound/unknown-1', { key: a.key })).status, 404, 'a PC clock that is set back locks nobody out'); day.mock.restore(); time.mock.restore();
    const hold = [], big = wav(60), f = path.join(tmp, 'hold.wav'); fs.writeFileSync(f, big);
    const u = setup({ soundInfo: () => { asked++; return { ver: '1', size: big.length }; }, soundFile: () => f }), b = await obsRow(u); u.routing.offer(['sound-aaa']);
    for (let i = 0; i < 2; i++) assert.equal(await stalled(b.port, b.key, hold, '/api/route/sound/sound-aaa'), 200);
    asked = 0; assert.equal((await req(b.port, '/api/route/sound/sound-aaa', { key: b.key })).status, 429); assert.equal(asked, 0, 'refused before the library is read'); hold.forEach(q => q.destroy()); await u.routing.stop();
  } finally { await s.routing.stop(); }
});

test('Live messages pass only between a live row and its own receiver, with only their addresses in them', async () => {
  const got = [], cand = ip => 'a=candidate:1 1 udp 2113937151 ' + ip + ' 50000 typ host', body = (...l) => ['v=0', 'o=- 1 2 IN IP4 203.0.113.5', 's=-', 't=0 0', 'm=audio 9 UDP/TLS/RTP/SAVPF 111', 'c=IN IP4 203.0.113.5', 'a=mid:0', ...l].join('\r\n') + '\r\n';
  let from = '192.168.1.9'; const s = setup({ addressOf: () => from, onSignal: (id, sdp) => got.push([id, sdp]) }), a = await obsRow(s, { where: 'lan', set: { method: 'live' } }), b = await obsRow(s, { where: 'lan', set: { method: 'there' } });
  try {
    const la = listen(a.port, a.key), lb = listen(b.port, b.key); await la.opened; await lb.opened; await until(() => la.got.length && lb.got.length);
    const post = (key, o) => req(a.port, '/api/route/signal', { method: 'POST', key, body: o }).then(r => r.status);
    assert.equal(await post(a.key, { sdp: body(cand('192.168.1.9'), cand('8.8.8.8')) }), 204); assert.equal(got.length, 1); assert.equal(got[0][0], a.id); assert.ok(got[0][1].includes('192.168.1.9') && !/8\.8\.8\.8|203\.0/.test(got[0][1]));
    for (const bad of [{}, { sdp: 5 }, { sdp: 'x' }, { sdp: body() }, { sdp: body(cand('8.8.8.8')) }, { sdp: body('a=x a=candidate:1 1 udp 1 192.168.1.9 50000 typ host') }, { sdp: body() + 'm=video 9 UDP/TLS/RTP/SAVPF 96\r\n' }]) assert.equal(await post(a.key, bad), 400); assert.equal(await post(b.key, { sdp: body(cand('192.168.1.9')) }), 403, 'a row that is not live'); await s.routing.set(a.id, { on: false }); assert.equal(await post(a.key, { sdp: body(cand('192.168.1.9')) }), 403, 'or is off'); assert.equal(got.length, 1);
    s.routing.signal(a.id, body(cand('127.0.0.1'))); await s.routing.set(a.id, { on: true }); const n = la.got.length; s.routing.signal(a.id, 'junk'); s.routing.signal(b.id, body()); s.routing.signal('nope', body()); s.routing.signal(a.id, body(cand('8.8.8.8'))); assert.ok(await until(() => la.got.length > n)); const m = la.got.at(-1); assert.equal(m.type, 'signal'); assert.ok(!/8\.8\.8\.8|203\.0/.test(m.sdp)); assert.ok(!lb.got.some(x => x.type === 'signal')); assert.equal(la.got.filter(x => x.type === 'signal').length, 1);
    const codes = []; for (let i = 0; i < 30; i++) codes.push(await post(a.key, { sdp: body(cand('192.168.1.9')) })); assert.ok(codes.includes(429), 'connecting is limited');
  } finally { await s.routing.stop(); }
});

test('a key that was replaced while a message was arriving is worth nothing', async () => {
  const own = require('../src/core/routing.js').peerAddresses('127.0.0.1'), got = []; const s = setup({ onSignal: (id, t) => got.push(t) }), a = await obsRow(s, { set: { method: 'live' } }), body = JSON.stringify({ sdp: ['v=0', 'o=- 1 2 IN IP4 1.2.3.4', 's=-', 't=0 0', 'm=audio 9 UDP/TLS/RTP/SAVPF 111', 'a=mid:0', ...own.map(ip => 'a=candidate:1 1 udp 1 ' + ip + ' 50000 typ host')].join('\r\n') + '\r\n' });
  const held = (p, b, then) => new Promise(resolve => { const q = http.request({ host: '127.0.0.1', port: a.port, path: p, method: 'POST', agent: false, headers: { authorization: 'Bearer ' + a.key, 'content-type': 'application/json', 'content-length': b.length } }, r => { r.resume(); resolve(r.statusCode); }); q.on('error', () => resolve(0)); q.write(b.slice(0, 5)); setTimeout(async () => { await then(); q.end(b.slice(5)); }, 80); });
  try {
    assert.equal(await held('/api/route/signal', body, () => {}), 204, 'control'); assert.equal(got.length, 1); const l = listen(a.port, a.key); await l.opened;
    assert.notEqual(await held('/api/route/signal', body, () => { s.routing.link(a.id); }), 204); assert.equal(got.length, 1); l.close();
  } finally { await s.routing.stop(); }
  const u = setup(), b = await obsRow(u); u.routing.offer(['sound-aaa']); try { const l = listen(b.port, b.key); await l.opened; await until(() => u.routing.status().rows[0].online); const text = JSON.stringify({ ready: 1, missed: ['sound-aaa'] }); const p = new Promise(resolve => { const q = http.request({ host: '127.0.0.1', port: b.port, path: '/api/route/status', method: 'POST', agent: false, headers: { authorization: 'Bearer ' + b.key, 'content-type': 'application/json', 'content-length': text.length } }, r => { r.resume(); resolve(r.statusCode); }); q.on('error', () => resolve(0)); q.write(text.slice(0, 5)); setTimeout(async () => { const k = keyOf(u.routing.link(b.id)), m = listen(b.port, k); await m.opened; setTimeout(() => m.close(), 400); q.end(text.slice(5)); }, 80); }); assert.notEqual(await p, 204); assert.equal(u.routing.status().rows[0].ready, 0); l.close(); } finally { await u.routing.stop(); }
});

test('an error goes away when what it was about does', async () => {
  const blocker = http.createServer(); await new Promise(r => blocker.listen(0, '127.0.0.1', r)); const taken = blocker.address().port;
  const s = setup({ port: undefined }); await s.routing.setPort(taken); const id = s.routing.add('obs', 'here'); await s.routing.set(id, { on: true }); assert.match(s.routing.status().error, new RegExp('Port ' + taken)); await new Promise(r => blocker.close(r));
  await s.routing.set(id, { on: false }); await s.routing.set(id, { on: true }); assert.equal(s.routing.status().error, ''); assert.equal(s.routing.status().running, true); await s.routing.stop();
});

test('settings from an older or edited file load safely', async () => {
  for (const bad of [null, 5, {}, { rows: 'x' }, { rows: [null, 5, { id: 1 }, { id: 'row-1', kind: 'phone' }, { id: 'row-2', kind: 'obs', volume: 'x', method: 'shell', where: 'internet', name: 5, on: 'yes', hash: 7 }] }]) {
    const routing = createRouting({ staticDir: '.', load: () => bad, save: () => {}, soundInfo: () => null, soundFile: () => null, port: 0 });
    const rows = routing.status().rows; assert.ok(rows.length <= 1);
    if (rows[0]) assert.deepEqual({ kind: rows[0].kind, volume: rows[0].volume, method: rows[0].method, where: rows[0].where, on: rows[0].on, linked: rows[0].linked }, { kind: 'obs', volume: 1, method: 'there', where: 'here', on: false, linked: false });
  }
  const s = setup(); for (let i = 0; i < 12; i++) try { s.routing.add('obs', 'here'); } catch { /* full */ } assert.equal(s.routing.status().rows.length, 8);
  await assert.rejects(async () => s.routing.set('nope', { on: true })); assert.throws(() => s.routing.add('phone', 'here')); assert.throws(() => s.routing.link('nope'));
  await s.routing.stop();
});

test('a port that is taken is reported and the app goes on', async () => {
  const blocker = http.createServer(); await new Promise(r => blocker.listen(0, '127.0.0.1', r));
  const s = setup({ port: blocker.address().port }); const id = s.routing.add('obs', 'here'); await s.routing.set(id, { on: true });
  assert.equal(s.routing.status().running, false); assert.match(s.routing.status().error, /in use/); s.routing.send(play(1)); await s.routing.stop(); blocker.close();
});

test('only private addresses', () => {
  for (const a of ['10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.5', '169.254.1.1', '100.64.0.1', '100.127.255.255', '127.0.0.1', '::ffff:192.168.1.5', '::1']) assert.ok(isPrivate(a), a);
  for (const a of ['8.8.8.8', '172.15.0.1', '172.32.0.1', '192.169.0.1', '100.63.255.255', '100.128.0.1', '11.0.0.1', '0.0.0.0', '255.255.255.255', '224.0.0.1', '2001:db8::1', '::ffff:8.8.8.8', '', 'localhost', '10.0.0.1.evil.com', '010.0.0.1', '10.0.0', null]) assert.ok(!isPrivate(a), String(a));
});

// ---------- the player ----------
test('clock: the fastest round trip wins; drift and a slow answer do not matter; a step is forgotten after a few samples', () => {
  const c = new RouteClock(); assert.equal(c.ready, false);
  c.sample(1000, 1010, 51005); assert.equal(c.ready, true); assert.equal(Math.round(c.age(51005, 1005)), 0);
  c.sample(2000, 2900, 52800); assert.ok(Math.abs(c.age(53000, 3000)) < 1, 'a slow answer is ignored: ' + c.age(53000, 3000));
  let offset = 50000; for (let i = 0; i < 400; i++) { offset += 30000 * 50e-6; const t = 10000 + i * 30000; c.sample(t, t + 8, t + 4 + offset); } // 3.3 hours at 50 ppm
  const t = 10000 + 400 * 30000; assert.ok(Math.abs(c.age(t + offset, t)) < 20, 'drift: ' + c.age(t + offset, t));
  for (let i = 0; i < 8; i++) c.sample(t + i * 10, t + i * 10 + 8, t + i * 10 + 4 + 900000); assert.ok(Math.abs(c.age(t + 900000, t)) < 5, 'after a step');
  c.reset(); c.sample(0, 1, 1000.5); for (let i = 1; i <= 8; i++) c.sample(i * 100, i * 100 + 8, i * 100 + 4 + 2000); assert.ok(Math.abs(c.age(3000, 1000)) < 1, 'a very fast sample from before a step does not outlive it: ' + c.age(3000, 1000));
  c.reset(); assert.equal(c.ready, false); c.sample(5, 1, 0); c.sample(NaN, 1, 0); c.sample(0, 1, 'x'); assert.equal(c.ready, false, 'nonsense is not a sample');
});
function player(over) {
  const heard = [], reports = [], blobs = { 'sound-aaa': 'A', 'sound-bbb': 'B' }, clock = { t: 0 };
  const p = new RoutePlayer({ now: () => clock.t, fetchSound: async s => { if (!blobs[s.id]) throw new Error('404'); return blobs[s.id] + s.ver; }, report: r => reports.push(r),
    sound: { playAs: (target, max, v, volume) => { heard.push({ ...target, max, volume }); return sleep(1); }, stopReceived: () => heard.push('stop'), has: id => id === 'rain' }, wait: 60, ...over });
  p.clock.sample(0, 0, 0);
  return { p, heard, reports, blobs, clock };
}
const cfg = (o, list) => ({ type: 'config', on: true, volume: 0.5, method: 'there', sounds: (list || ['sound-aaa', 'sound-bbb']).map(id => ({ id, ver: '1', size: 10 })), ...o });

test('player: plays what is ready, with the row volume, once', async () => {
  const { p, heard, reports } = player();
  await p.message(cfg()); assert.equal(reports.at(-1).ready, 2);
  await p.message({ ...play(1, { id: 'sound-aaa', file: true, level: 0.5 }), at: 0 }); assert.deepEqual(heard[0], { id: 'sound-aaa', blob: 'A1', volume: 0.4, level: 0.5, max: 0 });
  await p.message({ ...play(1, { id: 'sound-aaa', file: true }), at: 0 }); assert.equal(heard.length, 1, 'a repeated message');
  await p.message({ ...play(2), at: 0 }); assert.equal(heard[1].id, 'rain');
  await p.message({ ...play(3, { id: 'gen-1', layers: [{ type: 'tone', freq: 500, dur: 0.1 }] }), at: 0 }); assert.ok(heard[2].recipe.layers.length === 1);
  for (const m of [null, 5, {}, { type: 'play' }, { ...play(4, { id: 'nope' }), at: 0 }, { ...play(5, { layers: [{}] }), at: 'x' }, { type: 'config', sounds: 'x' }, { type: '__proto__' }]) await p.message(m);
  assert.equal(heard.filter(x => x !== 'stop').length, 3, 'nonsense plays nothing');
});
test('background music: checked, sent to who connects later, and gone when it is off', async () => {
  assert.deepEqual(cleanEvent({ type: 'music', n: 1, on: true, id: 'sound-aaa', volume: 9 }), { type: 'music', n: 1, on: true, id: 'sound-aaa', volume: 1 });
  for (const id of ['../x', 5, null, '']) assert.equal(cleanEvent({ type: 'music', n: 1, on: true, id }).on, false, String(id));
  const s = setup(), a = await obsRow(s), l = listen(a.port, a.key), musics = x => x.got.filter(m => m.type === 'music');
  try {
    await l.opened; s.routing.send(cleanEvent({ type: 'music', n: 5, on: true, id: 'sound-aaa', volume: 0.4 })); assert.ok(await until(() => musics(l).length === 1));
    const late = listen(a.port, a.key); await late.opened; assert.ok(await until(() => musics(late).length === 1), 'a page that opens later joins in'); assert.equal(musics(late)[0].volume, 0.4); late.close();
    s.routing.send(cleanEvent({ type: 'music', n: 6, on: false })); const after = listen(a.port, a.key); await after.opened; await until(() => after.got.length); await sleep(50); assert.equal(musics(after).length, 0); after.close();
  } finally { l.close(); await s.routing.stop(); }
});
test('music that was switched off while a row was Live or off does not start again when the row is back', async () => {
  for (const away of [{ method: 'live' }, { on: false }]) {
    const s = setup(), a = await obsRow(s); await obsRow(s); s.routing.offer(['sound-aaa']); // the second row keeps the server, and so the connection, open
    const l = listen(a.port, a.key), configs = () => l.got.filter(m => m.type === 'config').length, tunes = [], { p } = player(); p.sound.musicAs = t => tunes.push(t && t.id);
    try {
      await l.opened; assert.ok(await until(() => configs() === 1)); s.routing.send(cleanEvent({ type: 'music', n: 5, on: true, id: 'sound-aaa', volume: 0.4 }));
      await s.routing.set(a.id, away); s.routing.send(cleanEvent({ type: 'music', n: 6, on: false })); await s.routing.set(a.id, { on: true, method: 'there' });
      assert.ok(await until(() => configs() === 3)); for (const m of l.got) await p.message(m);
      assert.equal(tunes[0], 'sound-aaa', 'control: it played'); assert.equal(tunes.at(-1), null, JSON.stringify(away) + ': ' + tunes);
    } finally { l.close(); p.lost(); await s.routing.stop(); }
  }
});
test('player: what was still under way when the sender went away plays nothing and reports nothing', async () => {
  let go, x = player({ fetchSound: () => new Promise(r => { go = () => r('late'); }) }); x.p.message(cfg({}, ['sound-aaa'])); await sleep(5);
  const run = x.p.message({ ...play(1, { id: 'sound-aaa', file: true }), at: 0 }); await sleep(5); x.p.lost(); go(); await run; assert.deepEqual(x.heard, ['stop'], 'a cue that waited for its file');
  const sent = []; let fail; x = player({ retryMs: 10, fetchSound: () => new Promise((r, no) => { fail = () => no(new Error('gone')); }), report: async r => { sent.push(r); return false; } });
  const list = x.p.message(cfg({}, ['sound-aaa'])); await sleep(5); x.p.lost(); const n = sent.length; fail(); await sleep(80); const after = sent.length; x.p.lost(); await list; assert.equal(after, n, 'reports to nobody: ' + (after - n));
});
test('player: music starts when its file is there, follows the levels, outlives Stop, and ends with the link', async () => {
  const tunes = [], { p } = player(); p.sound.musicAs = (t, vol) => tunes.push([t && t.id, t && t.blob, Math.round(vol * 100) / 100]);
  const on = { type: 'music', n: 1, on: true, id: 'sound-aaa', volume: 0.5 };
  await p.message(cfg({}, [])); await p.message({ ...on, at: 0 }); assert.equal(tunes.length, 0, 'not without its file');
  await p.message(cfg()); assert.deepEqual(tunes.at(-1), ['sound-aaa', 'A1', 0.25]);
  await p.message({ ...on, n: 2, volume: 1, at: 0 }); assert.deepEqual(tunes.at(-1), ['sound-aaa', 'A1', 0.5]); await p.message({ ...on, n: 1, volume: 0, at: 0 }); assert.equal(tunes.at(-1)[2], 0.5, 'an older message');
  const c = tunes.length; await p.message({ type: 'stop', n: 9, at: 0 }); assert.ok(tunes.slice(c).every(t => t[0]), 'Stop is for the sounds');
  await p.message(cfg({ on: false })); assert.equal(tunes.at(-1)[0], null); await p.message(cfg()); assert.equal(tunes.at(-1)[0], 'sound-aaa');
  p.lost(); assert.equal(tunes.at(-1)[0], null);
});
test('player: late, missing and off are skipped and reported, never queued', async () => {
  const { p, heard, reports, clock, blobs } = player();
  await p.message(cfg());
  clock.t = 10000; await p.message({ ...play(1), at: 9600 }); assert.equal(heard.length, 1, '400 ms old still plays');
  await p.message({ ...play(2), at: 9400 }); assert.equal(heard.length, 1, '600 ms old does not'); assert.deepEqual(reports.at(-1).missed, ['rain']);
  await p.message({ ...play(3), at: 10400 }); assert.equal(heard.length, 2, 'a clock a little ahead is fine');
  delete blobs['sound-aaa']; p.message(cfg({ sounds: [{ id: 'sound-aaa', ver: '2', size: 9 }] })); await sleep(5); await p.message({ ...play(4, { id: 'sound-aaa', file: true }), at: 10000 });
  assert.equal(heard.length, 2, 'the old version never plays'); assert.ok(reports.at(-1).missed.includes('sound-aaa'));
  p.message(cfg({ on: false })); await sleep(5); await p.message({ ...play(5), at: 10000 }); assert.equal(heard.length, 3); assert.equal(heard[2], 'stop', 'turning the row off stops it');
  p.message(cfg({ method: 'live' })); await sleep(5); const n = heard.length; await p.message({ ...play(6), at: 10000 }); assert.equal(heard.length, n, 'Live: the audio itself arrives');
  p.clock.reset(); p.message(cfg()); await sleep(5); await p.message({ ...play(7), at: 10000 }); p.lost(); heard.pop(); assert.equal(heard.filter(x => x.id).length, 2, 'without a clock nothing can be called on time');
});
test('player: a sound that arrives within the wait plays; a stop in between cancels it', async () => {
  let go; const slow = (wait = 10000) => player({ wait, fetchSound: () => new Promise(r => { go = () => r('late'); }) }); // long: a busy PC must not turn 'in time' into 'too late'
  let x = slow(); x.p.message(cfg({}, ['sound-aaa'])); await sleep(5); let run = x.p.message({ ...play(1, { id: 'sound-aaa', file: true }), at: 0 }); await sleep(10); go(); await run; assert.equal(x.heard.length, 1);
  x = slow(); x.p.message(cfg({}, ['sound-aaa'])); await sleep(5); run = x.p.message({ ...play(1, { id: 'sound-aaa', file: true }), at: 0 }); await sleep(5); await x.p.message({ type: 'stop', n: 2 }); go(); await run; assert.deepEqual(x.heard, ['stop']);
  x = slow(60); x.p.message(cfg({}, ['sound-aaa'])); await sleep(5); await x.p.message({ ...play(1, { id: 'sound-aaa', file: true }), at: 0 }); assert.ok(!x.heard.length && x.reports.at(-1).missed[0] === 'sound-aaa', 'too slow');
});
test('player: limits hold on the receiving side too', async () => {
  const asked = []; const { p } = player({ fetchSound: async s => { asked.push(s.id); return 'x'; } });
  await p.message(cfg({ sounds: [{ id: 'huge-0001', ver: '1', size: 61 * 1024 * 1024 }, { id: '../../x', ver: '1', size: 5 }, { id: 'no-size-1', ver: '1' }, ...Array.from({ length: 9 }, (_, i) => ({ id: 'big-00000' + i, ver: '1', size: 50 * 1024 * 1024 }))] }));
  assert.deepEqual(asked, ['big-000000', 'big-000001', 'big-000002', 'big-000003', 'big-000004']);
  asked.length = 0; await p.message(cfg({ sounds: [{ id: 'big-000000', ver: '1', size: 50 * 1024 * 1024 }] })); assert.deepEqual(asked, [], 'what is held is not fetched again'); assert.equal(p.held.size, 1, 'and the rest is let go');
});
test('player: a failed fetch is tried again, one at a time, and a refused report is sent again', async () => {
  let n = 0, x = player({ retryMs: 15, fetchSound: async () => { if (++n < 3) throw new Error('busy'); return 'ok'; } }); x.p.message(cfg({}, ['sound-aaa'])); assert.ok(await until(() => x.p.held.get('sound-aaa').sound === 'ok'), 'tries: ' + n); x.p.lost();
  let go; n = 0; x = player({ fetchSound: () => { n++; return new Promise(r => { go = () => r('one'); }); } }); const runs = []; for (let i = 0; i < 5; i++) runs.push(x.p.message(cfg({ volume: i / 10 }, ['sound-aaa']))); await sleep(5); go(); await sleep(10); assert.equal(n, 1, 'five lists, one download'); assert.equal(x.p.held.get('sound-aaa').sound, 'one'); x.p.lost();
  const sent = []; let accept = false; x = player({ retryMs: 15, report: async r => { sent.push(r); return accept; } }); await x.p.message(cfg()); assert.ok(await until(() => sent.filter(r => r.ready === 2).length >= 3), 'the same report again'); accept = true; await sleep(50); const at = sent.length; await sleep(80); assert.equal(sent.length, at, 'until it is accepted'); x.p.lost();
});
test('player: a sound that keeps failing does not hold up the ones after it', async () => {
  const asked = []; let busy = 0, most = 0; const { p } = player({ retryMs: 15, fetchSound: async s => { asked.push(s.id); most = Math.max(most, ++busy); await sleep(2); busy--; if (s.id === 'sound-aaa') throw new Error('404'); return 'ok'; } });
  p.message(cfg()); assert.ok(await until(() => p.held.get('sound-bbb').sound === 'ok'), 'asked: ' + asked); assert.ok(await until(() => asked.filter(x => x === 'sound-aaa').length >= 3), 'and it is still tried again');
  assert.equal(asked.filter(x => x === 'sound-bbb').length, 1); assert.equal(most, 1, 'one at a time'); p.lost();
});
test('player: an old copy, a tampered recipe, a play older than a stop, off while waiting, and a new connection', async () => {
  let { p, heard, reports } = player(); await p.message(cfg());
  await p.message({ ...play(1, { id: 'sound-aaa', file: true, ver: '2' }), at: 0 }); assert.ok(!heard.length && reports.at(-1).missed.includes('sound-aaa'), 'another version than the one held');
  await p.message({ ...play(2, { id: 'gen-1', layers: [{ type: 'tone', freq: 1e12, gain: 1e6, repeat: 1e9, evil: 1 }] }), at: 0 }); const l = heard[0].recipe.layers[0]; assert.ok(l.freq <= 18000 && l.gain <= 1.5 && l.repeat <= 400 && !('evil' in l));
  await p.message({ type: 'stop', n: 9 }); await p.message({ ...play(7), at: 0 }); assert.equal(heard.filter(x => x.id).length, 1, 'a play that was overtaken by a stop');
  p.lost(); p.clock.sample(0, 0, 0); await p.message(cfg()); await p.message({ ...play(1), at: 0 }); assert.equal(heard.filter(x => x.id === 'rain').length, 1, 'after Scripty restarts its numbers start again');
  let go; const y = player({ fetchSound: () => new Promise(r => { go = () => r('late'); }) }); y.p.message(cfg({}, ['sound-aaa'])); await sleep(5); const run = y.p.message({ ...play(1, { id: 'sound-aaa', file: true }), at: 0 }); await sleep(5); y.p.message(cfg({ on: false, sounds: [] })); go(); await run; assert.ok(!y.heard.some(h => h.id), 'turned off while it was waiting');
  const asked = []; const z = player({ fetchSound: async s => { asked.push(s.id); await sleep(15); return 'x'; } }); z.p.message(cfg()); await sleep(2); await z.p.message(cfg({}, ['sound-bbb'])); await sleep(40); assert.deepEqual(asked, ['sound-aaa', 'sound-bbb'], 'a newer list takes over'); assert.deepEqual([...z.p.held.keys()], ['sound-bbb']);
});
test('player: losing the sender silences everything', () => {
  const { p, heard } = player(); p.lost(); assert.deepEqual(heard, ['stop']); assert.equal(p.clock.ready, false, 'and its clock is measured again');
});
