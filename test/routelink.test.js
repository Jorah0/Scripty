const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const https = require('https');
const net = require('net');
const dgram = require('dgram');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const W = require('../src/core/wav.js');
const H = require('../src/core/handshake.js');
const { createRouting, cleanEvent } = require('../src/core/routing.js');
const { createRouteLink, parseLink } = require('../src/core/routelink.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-routelink-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (await f()) return true; return false; };
const wav = secs => Buffer.from(W.encode([new Float32Array(Math.round(48000 * secs)).fill(0.1)], 48000));
const play = (n, o) => cleanEvent({ type: 'play', n, id: 'rain', v: { pitch: 1, gain: 1, offset: 0 }, volume: 0.8, max: 0, ...o });
const freePort = () => new Promise(r => { const s = dgram.createSocket('udp4'); s.bind(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

async function sender(o = {}) {
  let saved = o.saved || null; const commands = [], sounds = { 'sound-aaa': { buf: wav(0.1), ver: '1' } }, clock = { t: Date.now() };
  const r = createRouting({ staticDir: path.join(__dirname, '..', 'src'), load: () => saved, save: x => { saved = JSON.parse(JSON.stringify(x)); }, port: o.port || 0, findPort: o.findPort || await freePort(), encrypt: k => ({ enc: Buffer.from(k).toString('hex') }), decrypt: e => Buffer.from(e.enc, 'hex').toString(), pcName: 'DESK-PC', now: () => clock.t, beatMs: 100,
    soundInfo: id => (Object.hasOwn(sounds, id) ? { ver: sounds[id].ver, size: sounds[id].size || sounds[id].buf.length } : null), soundFile: id => { const f = path.join(tmp, crypto.randomUUID()); fs.writeFileSync(f, sounds[id].buf); return f; }, onCommand: (type, id) => commands.push(type + ' ' + id), ...o.over });
  return { r, commands, sounds, clock, saved: () => saved };
}
/** Searching takes a fixed short time, which a busy PC can miss. */
const findOne = async l => { let found = []; await until(async () => (found = await l.find()).length); return found; };
function receiver(findPort, o = {}) {
  let saved = o.saved || null; const events = [];
  const l = createRouteLink({ load: () => saved, save: x => { saved = JSON.parse(JSON.stringify(x)); }, encrypt: k => ({ enc: Buffer.from(k).toString('hex') }), decrypt: e => Buffer.from(e.enc, 'hex').toString(), onEvent: (id, m) => events.push(m), pcName: 'STUDIO',
    findPort, targets: () => ['127.0.0.1'], findMs: 120, retryMs: 60, silenceMs: 1500, ...o.over });
  return { l, events, saved: () => saved };
}
/** Two Scriptys on this PC, linked the way a person would. */
async function linked(o = {}) {
  const findPort = await freePort(), s = await sender({ findPort, ...o.s }), c = receiver(findPort, o.c);
  const code = (await s.r.pairOpen()).code, found = await findOne(c.l);
  await c.l.pair(found[0].id, code);
  assert.ok(await until(() => c.l.status().links[0].online), 'online');
  return { s, c, code, findPort, row: s.r.status().rows[0].id, done: async () => { c.l.stop(); await s.r.stop(); } };
}
const raw = (port, p, body, headers) => new Promise((resolve, reject) => { const q = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { 'content-type': 'application/json', ...headers } }, r => { const c = []; r.on('data', d => c.push(d)); r.on('end', () => { let j = null; try { j = JSON.parse(Buffer.concat(c)); } catch { /* not JSON */ } resolve({ status: r.statusCode, body: j }); }); }); q.on('error', reject); q.end(JSON.stringify(body)); });
/** A machine that answers like a Scripty and writes down everything it is told. */
async function impostor(answer) {
  const seen = [], s = http.createServer((q, r) => { const c = []; q.on('data', d => c.push(d)); q.on('end', () => { const body = Buffer.concat(c).toString(); seen.push(q.method + ' ' + q.url + ' ' + JSON.stringify(q.headers) + ' ' + body); const a = answer(q.url, body); r.writeHead(a.status || 200, a.headers || { 'content-type': 'application/json' }); r.end(a.raw || JSON.stringify(a.body || {})); }); });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  return { port: s.address().port, seen, close: () => { s.closeAllConnections(); s.close(); } };
}

/** The same, but it really holds a link's key: what a linked PC that has been taken over could do. */
const TLS = { ciphers: 'ECDHE-PSK-CHACHA20-POLY1305', minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2' }, pskOf = k => crypto.createHash('sha256').update(k).digest();
async function evil(answer) {
  const s = https.createServer({ ...TLS, pskCallback: () => pskOf('k') }, (q, r) => { const c = []; q.on('data', d => c.push(d)); q.on('end', () => answer(q.url, r, Buffer.concat(c).toString())); }); s.on('tlsClientError', () => {});
  await new Promise(r => s.listen(0, '127.0.0.1', r)); return { port: s.address().port, close: () => { s.closeAllConnections(); s.close(); } };
}
const evilLink = port => [{ id: 'row-x', name: 'x', address: '127.0.0.1', port, key: { enc: Buffer.from('k').toString('hex') } }];
/** A linked PC speaking for itself, with whatever it likes. */
const speak = (port, key, id, p, body, o = {}) => new Promise((resolve, reject) => { const q = https.request({ host: '127.0.0.1', port, path: p, method: o.method || 'POST', agent: false, ...TLS, pskCallback: () => ({ psk: pskOf(key), identity: id }), checkServerIdentity: () => undefined, headers: { 'content-type': 'application/json', ...o.headers } }, r => { r.resume(); r.on('end', () => resolve(r.statusCode)); }); q.on('error', reject); if (o.hold) { q.write(body.slice(0, 5)); o.hold.then(() => q.end(body.slice(5))); } else q.end(body); });

test('code: easy to read out, forgiving to type, 50 bits', () => {
  const all = new Set(); for (let i = 0; i < 500; i++) { const c = H.newCode(); assert.match(c, /^[0-9A-HJKMNP-TV-Z]{10}$/); all.add(c); } assert.equal(all.size, 500); assert.ok(new Set([...all].join('')).size === 32, 'every letter is used');
  assert.equal(H.cleanCode(' abcde-12o4i '), 'ABCDE12041'); for (const bad of ['', null, 'ABCDE', 'ABCDE12345X', 'ABCDE1234U', 'ABCDE1234!', {}, 5]) assert.equal(H.cleanCode(bad), '');
});

test('two Scriptys link, and sounds, stops, files and keys pass between them', async () => {
  const x = await linked(); const { s, c } = x;
  try {
    const row = s.r.status().rows[0]; assert.deepEqual([row.kind, row.name, row.where, row.on, row.keys, row.method], ['scripty', 'STUDIO', 'lan', true, true, 'there']);
    assert.equal(c.l.status().links[0].name, 'DESK-PC'); s.r.offer(['sound-aaa']); assert.ok(await until(() => c.events.some(m => m.type === 'config' && m.sounds.length === 1)));
    s.r.send(play(1, { id: 'sound-aaa', file: true })); s.r.send({ type: 'stop', n: 2 }); assert.ok(await until(() => c.events.some(m => m.type === 'stop')));
    const p = c.events.find(m => m.type === 'play'); assert.deepEqual([p.id, p.n, p.file, p.ver], ['sound-aaa', 1, true, '1']); assert.ok(Number.isFinite(p.at));
    const id = c.l.status().links[0].id; assert.deepEqual(await c.l.sound(id, 'sound-aaa'), s.sounds['sound-aaa'].buf);
    const t = await c.l.time(id); assert.ok(t >= p.at && t - p.at < 5000); await c.l.report(id, { ready: 1, missed: ['rain'] }); assert.deepEqual([s.r.status().rows[0].ready, s.r.status().rows[0].missed], [1, ['rain']]);
    for (const k of ['next-sound', 'replay-sound', 'stop-sounds']) await c.l.command(id, k); assert.deepEqual(s.commands, ['next-sound', 'replay-sound', 'stop-sounds'].map(k => k + ' ' + x.row));
    for (const k of ['generate', 'open-project', 'assist', 'prompter-open', '', null, '__proto__']) await assert.rejects(c.l.command(id, k)); assert.equal(s.commands.length, 3);
  } finally { await x.done(); }
});

test('a linked Scripty that connects, or is switched on, while background music plays joins in', async () => {
  const x = await linked(); const { s, c } = x, music = n => s.r.send(cleanEvent({ type: 'music', n, on: true, id: 'sound-aaa', volume: 0.4 })), heard = n => c.events.filter(m => m.type === 'music' && m.on && m.n === n).length;
  try {
    music(5); assert.ok(await until(() => heard(5) === 1), 'control');
    c.l.start(); assert.ok(await until(() => heard(5) === 2), 'after connecting again'); const m = c.events.filter(e => e.type === 'music').at(-1); assert.deepEqual([m.id, m.volume], ['sound-aaa', 0.4]);
    await s.r.set(x.row, { on: false }); music(6); await s.r.set(x.row, { on: true }); assert.ok(await until(() => heard(6) === 1), 'after its row was switched on');
  } finally { await x.done(); }
});

test('where the key is, and where it is not', async () => {
  const x = await linked(); const { s, c } = x;
  try {
    const link = c.saved()[0], key = Buffer.from(link.key.enc, 'hex').toString(); assert.match(key, /^[\w-]{43}$/);
    assert.equal(Buffer.from(s.saved().rows[0].key.enc, 'hex').toString(), key, 'both ends keep it encrypted'); const psk = pskOf(key).toString('hex'); for (const t of [s.saved(), c.saved()]) assert.ok(!JSON.stringify(t).includes(psk)); for (const t of [JSON.stringify(s.saved()), JSON.stringify(s.r.status()), JSON.stringify(c.l.status()), JSON.stringify(c.saved())]) assert.ok(!t.includes(key));
    assert.ok(!/hash|secret|stored|"key"/.test(JSON.stringify(s.r.status()))); assert.ok(!/hash|"key"|address/.test(JSON.stringify(c.l.status())), 'the window gets no key and no address: ' + JSON.stringify(c.l.status()));
    const lp = s.r.status().linkPort; for (const p of ['/api/state', '/api/command', '/api/pair', '/api/route/pair/start']) assert.ok([404, 403].includes(await speak(lp, key, x.row, p, '{"type":"generate"}')), p);
    assert.equal(await speak(lp, key, x.row, '/api/route/command', '{"type":"generate"}'), 400); assert.equal(await speak(lp, key, x.row, '/api/route/command', '{"type":"next-sound"}'), 204, 'control'); for (const [k, id] of [['x', x.row], [key, 'row-unknown'], [key, '']]) await assert.rejects(speak(lp, k, id, '/api/route/time', '', { method: 'GET' }));
    const obs = s.r.add('obs', 'lan'); await s.r.set(obs, { on: true }); const k2 = s.r.link(obs).split('#')[1]; assert.equal((await raw(s.r.status().port, '/api/route/command', { type: 'next-sound' }, { authorization: 'Bearer ' + k2 })).status, 403, 'an OBS link presses nothing');
    assert.equal((await raw(s.r.status().port, '/api/route/command', { type: 'next-sound' }, { authorization: 'Bearer ' + key })).status, 401, 'the key is worth nothing outside the encrypted connection'); await assert.rejects(speak(lp, k2, obs, '/api/route/time', '', { method: 'GET' }), undefined, 'nor an OBS key inside it');
    assert.throws(() => s.r.link(x.row), /link/i, 'a Scripty link cannot be turned into an address to copy');
  } finally { await x.done(); }
});

test('without OS encryption the key is for this session only', async () => {
  const x = await linked({ s: { over: { encrypt: () => null } }, c: { over: { encrypt: () => null } } }); try { assert.deepEqual(x.c.saved(), []); assert.deepEqual(x.s.saved().rows, []); assert.equal(x.c.l.status().links.length, 1); } finally { await x.done(); }
});

test('pairing: only while open, one use, five tries, ten minutes', async () => {
  const s = await sender(), port = () => s.r.status().pairPort;
  try {
    assert.equal(s.r.status().running, false); const { code } = await s.r.pairOpen(); assert.ok(port(), 'a server of its own, only while linking'); assert.equal(s.r.status().host, ''); assert.equal(s.r.status().pairing.code, code);
    const tryCode = (text, name) => tryOnce(text, name).catch(e => (e.code === 'ECONNREFUSED' ? 404 : Promise.reject(e))), tryOnce = async (text, name) => { const c = H.nonce(), a = await raw(port(), '/api/route/pair/start', { c }); if (a.status !== 200) return a.status; const k = await H.keys(text, c, a.body.s); const b = await raw(port(), '/api/route/pair/finish', { id: a.body.id, proof: H.proof(k.mac, 'client'), name }); return b.status; };
    for (let i = 0; i < 4; i++) assert.equal(await tryCode('0000000000'), 403); assert.equal(await tryCode(code, '<b>X</b>'), 200); assert.equal(s.r.status().rows[0].name, 'bXb'); assert.equal(s.r.status().pairing, null); assert.ok(await until(() => !port()), 'and it closes again'); assert.equal(await tryCode(code), 404, 'a code works once');
    const two = (await s.r.pairOpen()).code; assert.notEqual(two, code); for (let i = 0; i < 5; i++) assert.equal(await tryCode('0000000000'), 403); assert.equal(await tryCode(two), 404, 'five wrong codes close it'); assert.equal(s.r.status().pairing, null);
    const three = (await s.r.pairOpen()).code; s.clock.t += 10 * 60000 + 1; assert.equal(await tryCode(three), 404, 'ten minutes'); assert.equal(s.r.status().rows.length, 1);
    await s.r.pairOpen(); await s.r.pairClose(); assert.equal(s.r.status().pairing, null); await s.r.remove(s.r.status().rows[0].id); assert.equal(s.r.status().running, false, 'and nothing listens any more');
  } finally { await s.r.stop(); }
});

test('pairing: a recorded proof is worth nothing, and sessions cannot pile up', async () => {
  let from = () => '127.0.0.1', turn = 0, first = ''; const s = await sender({ over: { addressOf: () => from() } }), port = () => s.r.status().pairPort;
  try {
    const { code } = await s.r.pairOpen(), c = H.nonce(), a = (await raw(port(), '/api/route/pair/start', { c })).body, k = await H.keys(code, c, a.s), body = { id: a.id, proof: H.proof(k.mac, 'client'), name: 'A' };
    assert.equal((await raw(port(), '/api/route/pair/finish', body)).status, 200); await s.r.pairOpen(); assert.notEqual((await raw(port(), '/api/route/pair/finish', body)).status, 200);
    for (const bad of [{}, { c: 5 }, { c: 'x' }, { c: '__proto__' }, { c: 'a'.repeat(500) }]) assert.equal((await raw(port(), '/api/route/pair/start', bad)).status, 400); for (const bad of [{}, { id: 5 }, { id: '__proto__', proof: 'x' }, { id: 'x', proof: {} }]) assert.ok([400, 403, 404].includes((await raw(port(), '/api/route/pair/finish', bad)).status));
    await sleep(1100); const c2 = H.nonce(), a2 = (await raw(port(), '/api/route/pair/start', { c: c2 })).body, k2 = await H.keys(s.r.status().pairing.code, c2, a2.s), fin = t => raw(port(), '/api/route/pair/finish', { id: a2.id, proof: t, name: 'A' }).then(r => r.status); assert.equal(await fin('A'.repeat(43)), 403); assert.equal(await fin(H.proof(k2.mac, 'client')), 403, 'one try for each session');
    await s.r.pairOpen(); const many = []; for (let i = 0; i < 8; i++) { const c3 = H.nonce(), a3 = (await raw(port(), '/api/route/pair/start', { c: c3 })).body, k3 = await H.keys(i === 7 ? s.r.status().pairing.code : '0000000000', c3, a3.s); many.push({ id: a3.id, proof: H.proof(k3.mac, 'client'), name: 'A' }); }
    const n0 = s.r.status().rows.length; await Promise.all(many.map((b, i) => sleep(i * 2).then(() => raw(port(), '/api/route/pair/finish', b)))).catch(() => {}); assert.equal(s.r.status().rows.length, n0, 'guesses sent together are counted before they are checked');
    await s.r.pairOpen(); await sleep(1100); from = () => '10.0.0.' + (1 + (turn++ % 9)); for (let i = 0; i < 20; i++) { const r = await raw(port(), '/api/route/pair/start', { c: H.nonce() }); assert.equal(r.status, 200); if (!i) first = r.body.id; }
    const old = first; assert.equal((await raw(port(), '/api/route/pair/start', { c: H.nonce() })).status, 200, 'the oldest makes room'); assert.equal((await raw(port(), '/api/route/pair/finish', { id: old, proof: 'x', name: 'A' })).status, 403); from = () => '127.0.0.1';
    await sleep(1100); const codes = []; for (let i = 0; i < 60; i++) codes.push((await raw(port(), '/api/route/pair/start', { c: 5 })).status); assert.ok(codes.includes(429) && codes.includes(400), 'limited'); assert.equal((await raw(port(), '/api/route/pair/start', { c: H.nonce() }, { origin: 'http://evil.example' })).status, 403);
  } finally { await s.r.stop(); }
});

test('a machine pretending to be the other PC learns neither the code nor a key, and gets no link', async () => {
  const findPort = await freePort(), c = receiver(findPort), code = H.newCode();
  for (const answer of [u => ({ body: { id: 'x', s: H.nonce(), proof: 'A'.repeat(43), box: 'AAAA' } }), u => ({ body: { id: 'x', s: 5 } }), u => ({ raw: 'x'.repeat(300000) }), u => ({ status: 302, headers: { location: 'http://127.0.0.1:1/' } }), u => ({ raw: 'not json' })]) {
    const f = await impostor(answer), id = c.l.paste('scripty-link:127.0.0.1:' + f.port).id; await assert.rejects(c.l.pair(id, code)); const all = f.seen.join('\n');
    assert.ok(!all.includes(code) && !/authorization/i.test(all), 'it saw: ' + all.slice(0, 200)); assert.deepEqual(c.l.status().links, []); f.close();
  }
  for (const bad of ['', 'short', 'UUUUUUUUUU']) await assert.rejects(c.l.pair(c.l.paste('scripty-link:127.0.0.1:9').id, bad), /code/i); await assert.rejects(c.l.pair('nope', code)); c.l.stop();
});

test('a machine in the middle that passes everything on sees nothing and changes nothing', async () => {
  const x = await linked(), link = x.c.saved()[0], key = Buffer.from(link.key.enc, 'hex').toString(), bytes = []; x.c.l.stop(); let flip = false;
  const relay = net.createServer(a => { const b = net.connect(x.s.r.status().linkPort, '127.0.0.1'); for (const [p, q] of [[a, b], [b, a]]) { p.on('data', d => { bytes.push(d); if (flip && p === b) { d = Buffer.from(d); d[d.length - 1] ^= 1; } q.write(d); }); p.on('error', () => {}); p.on('close', () => q.destroy()); } }); await new Promise(r => relay.listen(0, '127.0.0.1', r));
  const c = receiver(x.findPort, { saved: [{ ...link, port: relay.address().port }] }); c.l.start();
  try {
    assert.ok(await until(() => c.l.status().links[0].online), 'control: it works through it'); x.s.r.offer(['sound-aaa']); assert.ok(await until(() => c.events.some(m => m.type === 'config' && m.sounds.length))); await c.l.sound(link.id, 'sound-aaa'); await c.l.command(link.id, 'next-sound'); x.s.r.send(play(1)); assert.ok(await until(() => c.events.some(m => m.type === 'play')));
    const all = Buffer.concat(bytes); assert.ok(all.length > 10000); for (const secret of [key, 'next-sound', 'sound-aaa', 'RIFF', 'config', 'Bearer', pskOf(key)]) assert.equal(all.indexOf(secret), -1, 'it read ' + secret);
    const n = c.events.length; flip = true; x.s.r.send(play(2)); assert.ok(await until(() => c.events.slice(n).some(m => m.type === 'lost'))); assert.ok(!c.events.slice(n).some(m => m.type === 'play'), 'a changed byte ends the connection');
  } finally { c.l.stop(); relay.close(); await x.done(); }
});

test('a machine that took the other PC’s address is given nothing', async () => {
  const x = await linked(), link = x.c.saved()[0], key = Buffer.from(link.key.enc, 'hex').toString(); await x.done();
  const f = await impostor(() => ({ body: {} })), got = []; const tcp = net.createServer(k => { k.on('data', d => got.push(d)); k.on('error', () => {}); }); await new Promise(r => tcp.listen(0, '127.0.0.1', r)); const wrong = https.createServer({ ...TLS, pskCallback: () => pskOf('another') }, (q, r) => { got.push(Buffer.from(q.url)); r.end(); }); wrong.on('tlsClientError', () => {}); await new Promise(r => wrong.listen(0, '127.0.0.1', r));
  try { for (const port of [f.port, tcp.address().port, wrong.address().port]) { const c = receiver(x.findPort, { saved: [{ ...link, port }] }); c.l.start(); await sleep(250); if (port === tcp.address().port) await until(() => got.length); assert.equal(c.l.status().links[0].online, false); c.l.stop(); } const all = Buffer.concat(got); assert.ok(all.length > 0, 'control: it was tried'); assert.ok(all.indexOf(key) < 0 && all.indexOf('/api/') < 0 && !f.seen.length); } finally { f.close(); tcp.close(); wrong.closeAllConnections(); wrong.close(); }
});

test('searching: answered only while pairing, or for a link it knows, and says nothing secret', async () => {
  const x = await linked(), { s, c, findPort } = x;
  const ask = async (body, want = 0) => { const k = dgram.createSocket('udp4'), got = []; k.on('message', m => got.push(m.toString())); k.send(typeof body === 'string' ? body : JSON.stringify(body), findPort, '127.0.0.1'); await sleep(150); await until(() => got.length >= want); k.close(); return got; };
  try {
    const n = H.nonce(); assert.deepEqual(await ask({ scripty: 1, find: n }), [], 'pairing is over'); assert.deepEqual(await ask({ scripty: 1, find: n, id: 'row-unknown' }), []);
    const known = await ask({ scripty: 1, find: n, id: x.row }, 1); assert.equal(known.length, 1); assert.deepEqual(Object.keys(JSON.parse(known[0])).sort(), ['find', 'link', 'name', 'port', 'scripty']);
    await s.r.pairOpen(); const open = await ask({ scripty: 1, find: n }, 1); assert.equal(open.length, 1); assert.ok(!open[0].includes(s.r.status().pairing.code) && !/hash|key/.test(open[0]));
    for (const bad of ['', 'x', '{}', '[]', 'null', JSON.stringify({ scripty: 1, find: 5 }), JSON.stringify({ scripty: 1, find: n, id: {} }), 'x'.repeat(2000)]) await ask(bad); assert.equal((await ask({ scripty: 1, find: n }, 1)).length, 1, 'still answering');
    const flood = await new Promise(r => { const k = dgram.createSocket('udp4'); let got = 0; k.on('message', () => got++); for (let i = 0; i < 100; i++) k.send(JSON.stringify({ scripty: 1, find: n }), findPort, '127.0.0.1'); setTimeout(() => { k.close(); r(got); }, 300); }); assert.ok(flood <= 20, 'answers are limited: ' + flood);
    const found = await c.l.find(); assert.ok(found.every(f => Object.keys(f).sort().join() === 'id,name') && !JSON.stringify(found).includes('127.0.0.1'), 'the window gets an id and a name: ' + JSON.stringify(found));
  } finally { await x.done(); }
});

test('only addresses on this network, however they arrive', async () => {
  for (const ok of ['scripty-link:192.168.1.5:47831', '  scripty-link:10.0.0.2:1024 ']) assert.ok(parseLink(ok), ok);
  for (const bad of ['', null, 'x', '192.168.1.5:47831', 'scripty-link:8.8.8.8:47831', 'scripty-link:192.168.1.5:80', 'scripty-link:192.168.1.5:99999', 'scripty-link:evil.example:47831', 'scripty-link:192.168.1.5:47831/x', 'scripty-link:192.168.1.5@8.8.8.8:47831', 'scripty-link:[::1]:47831', 'scripty-link:010.0.0.1:47831', 'scripty-link:192.168.1.5:47831\nscripty-link:8.8.8.8:1']) assert.equal(parseLink(bad), null, String(bad));
  const c = receiver(1, { saved: [null, 5, { id: 'row-1', name: 'x', address: '8.8.8.8', port: 47831, key: { enc: '41' } }, { id: 'row-2', address: 'evil.example', port: 47831, key: { enc: '41' } }, { id: '../x', address: '10.0.0.1', port: 47831, key: { enc: '41' } }, { id: 'row-3', name: '<b>', address: '127.0.0.1', port: 9, key: { enc: '41' }, volume: 'x' }] });
  assert.deepEqual(c.l.status().links.map(l => [l.id, l.name, l.volume]), [['row-3', 'b', 1]]); assert.throws(() => c.l.paste('scripty-link:8.8.8.8:47831')); c.l.stop();
});

test('the other PC moved to a new address: found again by its link, and proved again', async () => {
  const x = await linked(); let s2;
  try {
    const saved = x.s.saved(), was = x.c.saved()[0].port; await x.s.r.stop(); assert.ok(await until(() => !x.c.l.status().links[0].online)); assert.ok(x.c.events.some(m => m.type === 'lost'), 'and the window is told, so it falls silent');
    s2 = await sender({ findPort: x.findPort, saved }); await s2.r.sync(); assert.notEqual(s2.r.status().linkPort, was); assert.ok(await until(() => x.c.l.status().links[0].online, 6000)); assert.equal(x.c.saved()[0].port, s2.r.status().linkPort);
    s2.r.send(play(1)); assert.ok(await until(() => x.c.events.some(m => m.type === 'play')));
  } finally { x.c.l.stop(); if (s2) await s2.r.stop(); await x.s.r.stop(); }
});

test('rows: off ends the sound but not the keys; keys off ends the keys; removing ends everything', async () => {
  const x = await linked(), { s, c, row } = x, id = c.l.status().links[0].id;
  try {
    await s.r.set(row, { on: false }); assert.ok(s.r.status().linkPort); assert.equal(s.r.status().host, '', 'the unencrypted server is not needed for this, so it does not listen'); assert.ok(await until(() => c.events.some(m => m.type === 'config' && !m.on))); await c.l.command(id, 'next-sound'); assert.equal(s.commands.length, 1); await assert.rejects(c.l.sound(id, 'sound-aaa'));
    await s.r.set(row, { keys: false }); await assert.rejects(c.l.command(id, 'next-sound'), /off/i); assert.equal(s.commands.length, 1); await s.r.set(row, { keys: true });
    const codes = await Promise.all(Array.from({ length: 60 }, () => c.l.command(id, 'next-sound').then(() => 1, () => 0))); assert.ok(codes.includes(0), 'presses are limited');
    const keep = s.r.add('obs', 'lan'); await s.r.set(keep, { on: true }); await s.r.pairOpen(); const f2 = receiver(x.findPort), fo = await findOne(f2.l); await f2.l.pair(fo[0].id, s.r.status().pairing.code); await s.r.remove(row); assert.ok(await until(() => c.l.status().links[0].refused), 'the other side says so: ' + JSON.stringify(c.l.status().links[0])); assert.ok(await until(() => f2.l.status().links[0].online), 'another link is not touched'); f2.l.stop(); c.l.disconnect(id); assert.deepEqual([c.l.status().links, c.saved()], [[], []]);
  } finally { await x.done(); }
});

test('what arrives is checked: sounds', async () => {
  const x = await linked(), { s, c } = x, id = c.l.status().links[0].id; s.r.offer(['sound-aaa']); await until(() => c.events.some(m => m.type === 'config' && m.sounds.length));
  try { for (const bad of ['../x', '', null, 'a b', 'unknown-1', '__proto__']) await assert.rejects(c.l.sound(id, bad)); await assert.rejects(c.l.sound('nope', 'sound-aaa')); await assert.rejects(c.l.sound(id, 'sound-aaa', 'old-version')); assert.equal((await c.l.sound(id, 'sound-aaa', '1')).length, wav(0.1).length); } finally { await x.done(); }
  const good = wav(0.1), fake = Buffer.from(good); fake.write('XXXX', 8); const list = (size, n = 1) => JSON.stringify({ type: 'config', on: true, volume: 1, method: 'there', sounds: Array.from({ length: n }, (_, i) => ({ id: 'sound-aa' + i, ver: '1', size })) }) + '\n';
  for (const [what, buf, size] of [['not a WAV', fake, good.length], ['longer than announced', Buffer.concat([good, good]), good.length], ['shorter', good.subarray(0, 100), good.length], ['a WAV, but not the length announced', wav(0.05), good.length]]) {
    const f = await evil((u, r) => (u.includes('events') ? r.write(list(size)) : r.end(buf))), r = receiver(1, { saved: evilLink(f.port) }); r.l.start();
    assert.ok(await until(() => r.events.some(m => m.type === 'config')), 'control'); await assert.rejects(r.l.sound('row-x', 'sound-aa0'), undefined, what); r.l.stop(); f.close();
  }
  let now = 0, most = 0; const f = await evil((u, r) => { if (u.includes('events')) return r.write(list(good.length, 12)); now++; most = Math.max(most, now); setTimeout(() => { now--; r.end(good); }, 20); }), r = receiver(1, { saved: evilLink(f.port), over: { silenceMs: 30000 } }); /* it speaks once: twelve downloads may take longer than the silence allowed here */ r.l.start();
  assert.ok(await until(() => r.events.some(m => m.type === 'config'))); assert.equal((await Promise.all(Array.from({ length: 12 }, (_, i) => r.l.sound('row-x', 'sound-aa' + i)))).length, 12); assert.equal(most, 1, 'one at a time, whatever the other PC asks for'); r.l.stop(); f.close();
  let n = 0; const g = await evil((u, r) => { n++; const t = setInterval(() => { for (let i = 0; i < 3; i++) r.write(list(good.length)); }, 50); r.on('close', () => clearInterval(t)); }), q = receiver(1, { saved: evilLink(g.port), over: { retryMs: 5000 } }); q.l.start(); assert.ok(await until(() => q.events.some(m => m.type === 'lost')), 'a flood of lists ends the connection'); q.l.stop(); g.close();
});

test('taking the keys away counts at once, even for a press under way', async () => {
  const x = await linked(), { s, c, row } = x, key = Buffer.from(c.saved()[0].key.enc, 'hex').toString(), port = s.r.status().linkPort, body = '{"type":"next-sound"}'; let go;
  try {
    let p = speak(port, key, row, '/api/route/command', body, { hold: new Promise(r => { go = r; }), headers: { 'content-length': body.length } }); await sleep(80); await s.r.set(row, { keys: false }); go(); assert.equal(await p, 403); assert.deepEqual(s.commands, []);
    await s.r.set(row, { keys: true }); p = speak(port, key, row, '/api/route/command', body, { hold: new Promise(r => { go = r; }), headers: { 'content-length': body.length } }).catch(() => 0); await sleep(80); await s.r.remove(row); go(); assert.notEqual(await p, 204); assert.deepEqual(s.commands, []);
  } finally { await x.done(); }
});

test('what arrives is checked: messages are rebuilt, strangers and floods are dropped', async () => {
  const lines = [{ type: 'config', on: 1, volume: 9, method: 'x', sounds: [null, { id: '../x', ver: '1', size: 5 }, { id: 'sound-aaa', ver: '1', size: 1e12 }, { id: 'sound-bbb', ver: 1, size: 5 }, { id: 'sound-ccc', ver: '1', size: 5, path: 'C:/x' }], evil: 1 }, { ...play(1), name: 'x', path: 'C:/x', at: 5, ver: '1' }, { ...play(2), at: 'x' }, { type: 'open-project', id: 'x' }, { type: '__proto__' }, 5, null, { type: 'stop', n: 3, x: 1 }];
  const f = await evil((u, r) => r.end(lines.map(l => JSON.stringify(l)).join('\n') + '\nnot json\n')), r = receiver(1, { saved: evilLink(f.port), over: { retryMs: 5000 } });
  try {
    r.l.start(); assert.ok(await until(() => r.events.some(m => m.type === 'lost'))); const got = r.events.filter(m => m.type !== 'lost');
    assert.deepEqual(got[0], { type: 'config', on: false, volume: 1, method: 'there', sounds: [{ id: 'sound-ccc', ver: '1', size: 5 }] }); assert.deepEqual(Object.keys(got[1]).sort(), ['at', 'id', 'max', 'n', 'type', 'v', 'ver', 'volume']); assert.deepEqual(got[2], { type: 'stop', n: 3 }); assert.equal(got.length, 3);
  } finally { r.l.stop(); f.close(); }
  const g = await evil((u, r) => r.end('x'.repeat(9e6))), q = receiver(1, { saved: evilLink(g.port), over: { retryMs: 5000 } });
  try { q.l.start(); assert.ok(await until(() => q.events.some(m => m.type === 'lost'))); assert.equal(q.events.length, 1, 'a line without end is cut off'); } finally { q.l.stop(); g.close(); }
});

test('a sender that goes quiet is given up on, so nothing plays with no way to stop it', async () => {
  const x = await linked({ s: { over: { beatMs: 60000 } } }); try { assert.ok(await until(() => x.c.events.some(m => m.type === 'lost'))); } finally { await x.done(); }
});

test('an open code ends by itself, without anyone looking', async () => {
  const s = await sender({ over: { pairMs: 400, now: Date.now } }); try { await s.r.pairOpen(); assert.equal(s.r.status().running, true); const port = s.r.status().pairPort; assert.ok(port); // only a connection: a request would be somebody looking
    await until(() => new Promise(r => { const k = net.connect(port, '127.0.0.1', () => { k.destroy(); r(false); }); k.on('error', () => r(true)); })); await assert.rejects(raw(port, '/api/route/pair/start', { c: H.nonce() }), 'nothing listens any more'); } finally { await s.r.stop(); }
});
test('a window that reloads gets its connections again, so it hears the list and the sounds', async () => {
  const x = await linked(); try { const n = x.c.events.filter(m => m.type === 'config').length; x.c.l.start(); assert.ok(await until(() => x.c.events.filter(m => m.type === 'config').length > n)); } finally { await x.done(); }
});
test('one machine that floods the linking server does not keep another one out', async () => {
  let from = '10.0.0.9'; const s = await sender({ over: { addressOf: () => from } });
  try { await s.r.pairOpen(); const port = s.r.status().pairPort, codes = []; for (let i = 0; i < 60; i++) codes.push((await raw(port, '/api/route/pair/start', { c: H.nonce() })).status); assert.ok(codes.includes(429)); from = '10.0.0.10'; assert.equal((await raw(port, '/api/route/pair/start', { c: H.nonce() })).status, 200); from = '8.8.8.8'; assert.equal((await raw(port, '/api/route/pair/start', { c: H.nonce() })).status, 403); } finally { await s.r.stop(); }
});
test('opening and closing a code never touches what OBS is hearing', async () => {
  const s = await sender(); const id = s.r.add('obs', 'here'); await s.r.set(id, { on: true }); const key = s.r.link(id).split('#')[1]; let closed = false, n = 0;
  const q = http.get({ host: '127.0.0.1', port: s.r.status().port, path: '/api/route/events', agent: false, headers: { authorization: 'Bearer ' + key } }, r => { r.on('data', () => n++); r.on('close', () => { closed = true; }); }); q.on('error', () => {});
  try { assert.ok(await until(() => n)); await s.r.pairOpen(); assert.equal(s.r.status().host, '127.0.0.1'); await s.r.pairClose(); await s.r.pairOpen(); for (let i = 0; i < 5; i++) { const c = H.nonce(), a = (await raw(s.r.status().pairPort, '/api/route/pair/start', { c })).body; await raw(s.r.status().pairPort, '/api/route/pair/finish', { id: a.id, proof: 'x', name: 'A' }); } await sleep(150); assert.equal(s.r.status().pairing, null); const before = n; assert.ok(await until(() => n > before) && !closed, 'still connected, still hearing'); } finally { q.destroy(); await s.r.stop(); }
});
test('closing the code while it is being opened is not an error', async () => {
  const s = await sender(); try { const p = s.r.pairOpen(); s.r.pairClose(); assert.match((await p).code, /^.{10}$/); await s.r.pairClose(); assert.equal(s.r.status().pairPort, 0); } finally { await s.r.stop(); }
});
test('a flood of plays ends the connection, and what was being fetched ends with it', async () => {
  const layers = Array(20).fill({ type: 'tone', freq: 500, dur: 0.1 }), one = JSON.stringify({ ...play(1, { id: 'gen-1', layers }), at: 5 }) + '\n';
  const g = await evil((u, r) => { const t = setInterval(() => { for (let i = 0; i < 200; i++) r.write(one); }, 5); r.on('close', () => clearInterval(t)); }), q = receiver(1, { saved: evilLink(g.port), over: { retryMs: 5000 } }); q.l.start(); assert.ok(await until(() => q.events.some(m => m.type === 'lost'))); assert.ok(q.events.length < 600, 'got through: ' + q.events.length); q.l.stop(); g.close();
  for (const what of ['nonsense'.repeat(20) + '\n', '{}\n', ' '.repeat(900000) + '\n']) { const j = await evil((u, r) => { const t = setInterval(() => { for (let i = 0; i < (what.length > 1000 ? 8 : 200); i++) r.write(what); }, 5); r.on('close', () => clearInterval(t)); }), k = receiver(1, { saved: evilLink(j.port), over: { retryMs: 5000 } }); k.l.start(); assert.ok(await until(() => k.events.some(m => m.type === 'lost')), 'lines that are not messages count too: ' + what.slice(0, 10)); k.l.stop(); j.close(); }
  let open = 0; const f = await evil((u, r) => { if (u.includes('events')) { r.write(JSON.stringify({ type: 'config', on: true, volume: 1, method: 'there', sounds: [{ id: 'sound-aa0', ver: '1', size: 5000 }, { id: 'sound-aa1', ver: '1', size: 5000 }] }) + '\n'); const t = setInterval(() => r.write('\n'), 50); r.on('close', () => clearInterval(t)); return; } open++; r.on('close', () => open--); r.write('x'); });
  const c = receiver(1, { saved: evilLink(f.port) }); c.l.start(); assert.ok(await until(() => c.events.some(m => m.type === 'config'))); const a = c.l.sound('row-x', 'sound-aa0'), b = c.l.sound('row-x', 'sound-aa1'); a.catch(() => {}); b.catch(() => {}); assert.ok(await until(() => open === 1), 'control'); c.l.disconnect('row-x'); await assert.rejects(a); await assert.rejects(b); assert.ok(await until(() => open === 0)); c.l.stop(); f.close();
  const d = receiver(1, { saved: evilLink(1) }); const many = Array.from({ length: 900 }, () => d.l.sound('row-x', 'sound-aa0').catch(e => e.message)); assert.ok((await Promise.all(many)).some(m => /many/.test(m)), 'a queue has an end'); d.l.stop();
});
test('a link that cannot be used now is kept, not erased', async () => {
  const c = receiver(1, { saved: [{ id: 'row-a', name: 'A', address: '127.0.0.1', port: 9, key: { other: 1 } }, ...evilLink(9)], over: { decrypt: e => { if (!e.enc) throw new Error('another account'); return Buffer.from(e.enc, 'hex').toString(); } } });
  assert.deepEqual(c.l.status().links.map(l => [l.id, !!l.unavailable]), [['row-x', false], ['row-a', true]]); assert.ok(!JSON.stringify(c.l.status()).includes('other')); c.l.setVolume('row-x', 0.5); assert.deepEqual(c.saved().map(l => l.id).sort(), ['row-a', 'row-x']); assert.deepEqual(c.saved().find(l => l.id === 'row-a').key, { other: 1 }); c.l.disconnect('row-a'); assert.deepEqual(c.saved().map(l => l.id), ['row-x'], 'and it can be removed for good'); assert.deepEqual(c.l.status().links.map(l => l.id), ['row-x']); c.l.stop();
  const s = await sender({ saved: { rows: [{ id: 'row-1', kind: 'scripty', name: 'A', key: { other: 1 } }, { id: 'row-2', kind: 'scripty', name: 'B', key: { enc: '41' } }] }, over: { decrypt: e => { if (!e.enc) throw new Error('another account'); return 'k'; } } }); try { await s.r.set('row-2', { volume: 0.5 }); assert.deepEqual(s.saved().rows.map(r => r.id).sort(), ['row-1', 'row-2']); assert.deepEqual(s.saved().rows.find(r => r.id === 'row-1').key, { other: 1 }); assert.deepEqual(s.r.status().rows.map(r => [r.id, !!r.unavailable]), [['row-2', false], ['row-1', true]]); assert.ok(!JSON.stringify(s.r.status()).includes('other')); await assert.rejects(s.r.set('row-1', { on: true })); for (let i = 0; i < 6; i++) s.r.add('obs', 'here'); assert.throws(() => s.r.add('obs', 'here'), /8/, 'it counts'); await s.r.remove('row-1'); assert.ok(!s.saved().rows.some(r => r.id === 'row-1'), 'and it can be removed for good'); } finally { await s.r.stop(); }
});
test('no address reaches the window, not even in an error', async () => {
  const c = receiver(1); const p = c.l.paste('scripty-link:127.0.0.1:9'); assert.ok(!/127/.test(JSON.stringify(p))); await assert.rejects(c.l.pair(p.id, H.newCode()), e => !/\d+\.\d+|ECONN|:9/.test(e.message) && /reach/.test(e.message)); c.l.stop();
  const s = await sender({ over: { nets: () => [{ url: 'http://203.0.113.9:1/' }, { url: 'http://192.168.7.7:1/' }] } }); try { await s.r.pairOpen(); assert.equal(s.r.pairLink(), 'scripty-link:192.168.7.7:' + s.r.status().pairPort); assert.ok(parseLink(s.r.pairLink()), 'what one side copies the other accepts'); } finally { await s.r.stop(); }
});
test('searching: one address cannot fill the list, strangers are ignored, and a PC does not find itself', async () => {
  const findPort = await freePort(), f = dgram.createSocket('udp4'); let seen = ''; f.on('message', (b, from) => { seen = JSON.parse(b).find; f.send(JSON.stringify({ scripty: 1, find: H.nonce(), name: 'wrong', port: 6, link: 6 }), from.port, from.address); for (let i = 0; i < 50; i++) f.send(JSON.stringify({ scripty: 1, find: seen, name: 'x' + i, port: 2000 + i, link: 1 }), from.port, from.address); f.send(JSON.stringify({ scripty: 1, find: H.nonce(), name: 'wrong', port: 5 }), from.port, from.address); }); await new Promise(r => f.bind(findPort, '127.0.0.1', r));
  const c = receiver(findPort), got = await findOne(c.l); assert.ok(got.length >= 1 && got.length <= 3, String(got.length)); assert.ok(!got.some(x => x.name === 'wrong')); f.close(); c.l.stop();
  const p2 = await freePort(), s = await sender({ findPort: p2 }); const own = receiver(p2, { over: { onSearch: n => s.r.ignore(n) } }); try { await s.r.pairOpen(); assert.deepEqual(await own.l.find(), []); assert.equal((await findOne(receiver(p2).l)).length, 1, 'control'); } finally { own.l.stop(); await s.r.stop(); }
});
test('a client that hangs up in the middle of linking leaves nothing open', async () => {
  for (const good of [true, false]) {
    const s = await sender(); const { code } = await s.r.pairOpen(), port = s.r.status().pairPort;
    for (let i = 0; i < (good ? 1 : 5); i++) { const c = H.nonce(), a = (await raw(port, '/api/route/pair/start', { c })).body, k = await H.keys(good ? code : '0000000000', c, a.s), b = JSON.stringify({ id: a.id, proof: H.proof(k.mac, 'client'), name: 'A' }); await new Promise(r => { const q = http.request({ host: '127.0.0.1', port, path: '/api/route/pair/finish', method: 'POST', agent: false, headers: { 'content-type': 'application/json' } }); q.on('error', () => {}); q.end(b, () => setTimeout(() => { q.destroy(); r(); }, 15)); }); await sleep(150); }
    assert.ok(await until(() => !s.r.status().pairPort, 4000), 'the linking server closes: ' + good); await s.r.stop();
  }
});
test('one PC that stalls does not hold up another', async () => {
  const good = wav(0.1), list = JSON.stringify({ type: 'config', on: true, volume: 1, method: 'there', sounds: [{ id: 'sound-aa0', ver: '1', size: good.length }] }) + '\n', beat = r => { const t = setInterval(() => r.write('\n'), 50); r.on('close', () => clearInterval(t)); };
  const bad = await evil((u, r) => { if (u.includes('events')) { r.write(list); beat(r); } else r.write(good.subarray(0, 10)); }), ok = await evil((u, r) => { if (u.includes('events')) { r.write(list); beat(r); } else r.end(good); });
  const c = receiver(1, { saved: [{ ...evilLink(bad.port)[0], id: 'row-bad' }, { ...evilLink(ok.port)[0], id: 'row-ok' }], over: { idleMs: 2000 } }); c.l.start(); assert.ok(await until(() => c.events.filter(m => m.type === 'config').length === 2));
  const t0 = Date.now(), slow = c.l.sound('row-bad', 'sound-aa0'); slow.catch(() => {}); await sleep(30); const quick = await Promise.race([c.l.sound('row-ok', 'sound-aa0'), sleep(1600).then(() => null)]); assert.ok(quick && quick.length === good.length, 'the other one is served at once'); await assert.rejects(slow); assert.ok(Date.now() - t0 < 8000, 'and the stalled one is given up on'); c.l.stop(); bad.close(); ok.close();
});
test('a long track gets the time a slow link needs; one that stalls is still given up on', async () => {
  const size = 60 * 1024 * 1024, f = await evil((u, r) => { if (u.includes('events')) r.write(JSON.stringify({ type: 'config', on: true, volume: 1, method: 'there', sounds: [{ id: 'sound-aa0', ver: '1', size }] }) + '\n'); }), c = receiver(1, { saved: evilLink(f.port), over: { idleMs: 200, silenceMs: 60000 } }), real = setTimeout, limits = [];
  try {
    c.l.start(); assert.ok(await until(() => c.events.some(m => m.type === 'config')));
    global.setTimeout = (g, ms, ...a) => { limits.push(ms); return real(g, ms, ...a); }; await assert.rejects(c.l.sound('row-x', 'sound-aa0'), /stopped sending/); assert.ok(Math.max(...limits) > size * 8 / 1000, 'enough for 1 Mbit/s: ' + Math.max(...limits));
  } finally { global.setTimeout = real; c.l.stop(); f.close(); }
});
test('Live between two Scriptys: through the link, with only the other PC’s address', async () => {
  const x = await linked({ s: { over: { onSignal: (id, sdp, k) => { answers.push(sdp); ks.push(k); } } } }), answers = [], ks = [], own = Object.values(os.networkInterfaces()).flat().find(a => a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.)/.test(a.address)), me = own ? own.address : '127.0.0.1', cand = ip => 'a=candidate:1 1 udp 2113937151 ' + ip + ' 50000 typ host', body = ip => ['v=0', 'o=- 1 2 IN IP4 203.0.113.5', 's=-', 't=0 0', 'm=audio 9 UDP/TLS/RTP/SAVPF 111', 'c=IN IP4 203.0.113.5', cand(ip), cand('8.8.8.8')].join('\r\n') + '\r\n';
  try {
    await x.s.r.set(x.row, { method: 'live' }); assert.ok(await until(() => x.c.events.some(m => m.type === 'config' && m.method === 'live'))); x.s.r.signal(x.row, body(me), 3); assert.ok(await until(() => x.c.events.some(m => m.type === 'signal'))); x.s.r.send(play(8)); assert.ok(await until(() => x.c.events.some(m => m.type === 'wake' && m.n === 8))); const m = x.c.events.find(m => m.type === 'signal'); assert.deepEqual(Object.keys(m).sort(), ['k', 'sdp', 'type']); assert.equal(m.k, 3); assert.ok(m.sdp.includes(me) && !/8\.8\.8\.8|203\.0/.test(m.sdp));
    const id = x.c.l.status().links[0].id; await x.c.l.signal(id, body(me), 3); assert.ok(await until(() => answers.length)); assert.equal(ks[0], 3); assert.ok(!/8\.8\.8\.8/.test(answers[0])); await assert.rejects(x.c.l.signal(id, 5)); await assert.rejects(x.c.l.signal(id, 'x'.repeat(40000))); await assert.rejects(x.c.l.signal('nope', body(me)));
  } finally { await x.done(); }
  const f = await evil((u, r) => r.end([{ type: 'signal', sdp: body('8.8.8.8').replace('m=audio', 'm=video') }, { type: 'signal', sdp: 5 }, { type: 'signal' }, { type: 'stop', n: 1 }].map(l => JSON.stringify(l)).join('\n') + '\n')), r = receiver(1, { saved: evilLink(f.port), over: { retryMs: 5000 } }); r.l.start(); assert.ok(await until(() => r.events.some(m => m.type === 'stop'))); assert.ok(!r.events.some(m => m.type === 'signal'), 'nonsense never reaches the window'); r.l.stop(); f.close();
});
test('a flood of Live offers ends the connection', async () => {
  const sdp = ['v=0', 'o=- 1 2 IN IP4 1.2.3.4', 's=-', 't=0 0', 'm=audio 9 UDP/TLS/RTP/SAVPF 111', 'a=mid:0'].join('\r\n') + '\r\n', f = await evil((u, r) => { const t = setInterval(() => { for (let i = 0; i < 4; i++) r.write(JSON.stringify({ type: 'signal', sdp, k: 1 }) + '\n'); }, 50); r.on('close', () => clearInterval(t)); });
  const c = receiver(1, { saved: evilLink(f.port), over: { retryMs: 5000 } }); c.l.start(); assert.ok(await until(() => c.events.some(m => m.type === 'lost'))); const n = c.events.filter(m => m.type === 'signal').length; assert.ok(n >= 1 && n <= 6, 'got through: ' + n); c.l.stop(); f.close();
});
test('handshake: everything that should matter does', async () => {
  const c = H.nonce(), s = H.nonce(), k = await H.keys('ABCDE12345', c, s), hex = x => x.mac.toString('hex') + x.enc.toString('hex');
  for (const [code, a, b] of [['ABCDE12346', c, s], ['ABCDE12345', H.nonce(), s], ['ABCDE12345', c, H.nonce()]]) assert.notEqual(hex(await H.keys(code, a, b)), hex(k)); assert.notEqual(k.mac.toString('hex'), k.enc.toString('hex'));
  assert.notEqual(H.proof(k.mac, 'client'), H.proof(k.mac, 'server'), 'one side’s proof is not the other’s'); const box = H.seal(k.enc, { a: 1 }); assert.deepEqual(H.open(k.enc, box), { a: 1 }); assert.notEqual(box, H.seal(k.enc, { a: 1 }));
  const b = Buffer.from(box, 'base64url'); for (let i = 0; i < b.length; i++) { const x = Buffer.from(b); x[i] ^= 1; assert.throws(() => H.open(k.enc, x.toString('base64url')), 'byte ' + i); } for (const bad of ['', 'AAAA', null, b.subarray(0, 20).toString('base64url')]) assert.throws(() => H.open(k.enc, bad)); assert.throws(() => H.open(k.mac, box));
});
test('linking: an expired code, a code closed half way, and the oldest unfinished one', async () => {
  const s = await sender(); const begin = async port => { const c = H.nonce(), a = (await raw(port, '/api/route/pair/start', { c })).body, code = s.r.status().pairing.code, k = await H.keys(code, c, a.s); return { id: a.id, proof: H.proof(k.mac, 'client'), name: 'A' }; };
  try {
    await s.r.pairOpen(); let port = s.r.status().pairPort, b = await begin(port); s.clock.t += 10 * 60000 + 1; assert.equal((await raw(port, '/api/route/pair/finish', b).catch(() => ({ status: 404 }))).status, 404, 'expired, though nobody looked');
    await s.r.pairOpen(); port = s.r.status().pairPort; b = await begin(port); const keys = H.keys, checking = new Promise(r => { H.keys = (...a) => { r(); return keys(...a); }; }), p = raw(port, '/api/route/pair/finish', b).then(r => r.status, () => 0); await checking; H.keys = keys; s.r.pairClose(); assert.notEqual(await p, 200, 'closed while it was being checked'); assert.equal(s.r.status().rows.length, 0);
    await s.r.pairOpen(); port = s.r.status().pairPort; b = await begin(port); await sleep(1100); for (let i = 0; i < 12; i++) await raw(port, '/api/route/pair/start', { c: H.nonce() }); await sleep(1100); for (let i = 0; i < 12; i++) await raw(port, '/api/route/pair/start', { c: H.nonce() }); assert.equal((await raw(port, '/api/route/pair/finish', b)).status, 403, 'the oldest made room, even with the right code'); assert.equal(s.r.status().rows.length, 0);
  } finally { await s.r.stop(); }
});
test('removing a link ends every connection it has open, also an idle one', async () => {
  const x = await linked(), key = Buffer.from(x.c.saved()[0].key.enc, 'hex').toString(), tls = require('tls'), k = tls.connect({ host: '127.0.0.1', port: x.s.r.status().linkPort, ...TLS, pskCallback: () => ({ psk: pskOf(key), identity: x.row }), checkServerIdentity: () => undefined }); let closed = false; k.on('error', () => {}); k.on('close', () => { closed = true; });
  try { await new Promise(r => k.on('secureConnect', r)); const keep = await x.s.r.pairOpen(), f2 = receiver(x.findPort), fo = await findOne(f2.l); await f2.l.pair(fo[0].id, keep.code); assert.ok(!closed, 'control'); await x.s.r.remove(x.row); assert.ok(await until(() => closed)); f2.l.stop(); } finally { k.destroy(); await x.done(); }
});
test('a sound that does not end is not read to the end', async () => {
  let sent = 0; const f = await evil((u, r) => { if (u.includes('events')) return r.write(JSON.stringify({ type: 'config', on: true, volume: 1, method: 'there', sounds: [{ id: 'sound-aa0', ver: '1', size: 5000 }] }) + String.fromCharCode(10)); const x = Buffer.alloc(65536), t = setInterval(() => { for (let i = 0; i < 20; i++) { r.write(x); sent += x.length; } }, 5); r.on('close', () => clearInterval(t)); }), c = receiver(1, { saved: evilLink(f.port), over: { silenceMs: 60000 } });
  c.l.start(); assert.ok(await until(() => c.events.some(m => m.type === 'config'))); await assert.rejects(c.l.sound('row-x', 'sound-aa0')); await sleep(300); const n = sent; assert.ok(n < 40e6, 'sent ' + n); await sleep(200); assert.equal(sent, n, 'and the connection is closed'); c.l.stop(); f.close();
});
const busy = port => new Promise((resolve, reject) => { const b = net.createServer(k => k.destroy()); b.on('error', reject); b.listen(port, '0.0.0.0', () => resolve(b)); });
async function ports() { for (let p = 42000 + Math.floor(Math.random() * 3000); ; p += 7) { try { const all = []; for (const x of [p, p + 2, p + 4]) all.push(await busy(x)); await Promise.all(all.map(b => new Promise(r => b.close(r)))); return p; } catch { /* taken */ } } }
test('linking when a port is taken: nothing is stored, both sides are told the truth, and it works afterwards', async () => {
  const p = await ports(), findPort = await freePort(), s = await sender({ findPort, over: { port: undefined } }); await s.r.setPort(p); let b = await busy(p + 2); const c = receiver(findPort);
  try {
    const { code } = await s.r.pairOpen(), id = c.l.paste('scripty-link:127.0.0.1:' + (p + 4)).id; await assert.rejects(c.l.pair(id, code), e => /port/i.test(e.message) && !/prove/.test(e.message)); assert.deepEqual(s.r.status().rows, []); assert.match(s.r.status().error, new RegExp('Port ' + (p + 2)));
    await new Promise(r => b.close(r)); const again = (await s.r.pairOpen()).code; await c.l.pair(c.l.paste('scripty-link:127.0.0.1:' + (p + 4)).id, again); assert.ok(await until(() => c.l.status().links[0].online)); assert.equal(s.r.status().error, '', 'and the error is gone');
    await s.r.remove(s.r.status().rows[0].id); await s.r.pairClose(); b = await busy(p + 4); await assert.rejects(s.r.pairOpen(), new RegExp('Port ' + (p + 4))); assert.equal(s.r.status().pairing, null, 'no code that nobody could use'); await new Promise(r => b.close(r)); assert.match((await s.r.pairOpen()).code, /^.{10}$/); assert.equal(s.r.status().error, '');
  } finally { c.l.stop(); await s.r.stop(); }
});
test('one machine cannot use up the connections, and an idle one holds nothing up', async () => {
  const x = await linked(), idle = []; const fill = (port, n) => Promise.all(Array.from({ length: n }, () => new Promise(r => { const k = net.connect(port, '127.0.0.1', () => r()); k.on('error', () => r()); idle.push(k); })));
  try {
    const kept = () => idle.filter(k => !k.destroyed).length <= 20; await fill(x.s.r.status().linkPort, 70); assert.ok(await until(kept), 'most are refused'); assert.ok(x.c.l.status().links[0].online);
    for (const k of idle) k.destroy(); idle.length = 0; assert.ok(await until(() => x.c.l.command(x.row, 'next-sound').then(() => true, () => false)), 'as soon as they are gone'); assert.equal(x.s.commands.length, 1);
    await fill(x.s.r.status().linkPort, 5); await sleep(50); const t0 = Date.now(); await x.s.r.remove(x.row); assert.ok(Date.now() - t0 < 4000, 'removing a link does not wait for strangers: ' + (Date.now() - t0));
    await x.s.r.pairOpen(); const port = x.s.r.status().pairPort; await fill(port, 60); assert.ok(await until(kept)); const t1 = Date.now(); await x.s.r.pairClose(); assert.ok(Date.now() - t1 < 4000);
  } finally { for (const k of idle) k.destroy(); await x.done(); }
});
test('links are limited, and rows load safely', async () => {
  const s = await sender({ saved: { rows: [{ id: 'row-9', kind: 'scripty', name: '<x>', key: { enc: '41' }, on: true, where: 'here', keys: 'yes' }, { id: 'row-8', kind: 'scripty', key: { enc: '42' } }, { id: 'row-7', kind: 'scripty' }, { id: 'row-6', kind: 'scripty', key: 5 }, { id: 'row-5', kind: 'scripty', hash: 'a'.repeat(64) }] } }); await s.r.sync();
  try { assert.deepEqual(s.r.status().rows.map(r => [r.id, r.name, r.where, r.keys]), [['row-9', 'x', 'lan', false], ['row-8', 'Scripty', 'lan', false], ['row-6', 'Scripty', 'lan', false]]); for (let i = 0; i < 5; i++) s.r.add('obs', 'here'); await assert.rejects(s.r.pairOpen(), /8/); } finally { await s.r.stop(); }
});
