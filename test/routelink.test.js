const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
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
const until = async (f, ms = 3000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (await f()) return true; return false; };
const wav = secs => Buffer.from(W.encode([new Float32Array(Math.round(48000 * secs)).fill(0.1)], 48000));
const play = (n, o) => cleanEvent({ type: 'play', n, id: 'rain', v: { pitch: 1, gain: 1, offset: 0 }, volume: 0.8, max: 0, ...o });
const freePort = () => new Promise(r => { const s = dgram.createSocket('udp4'); s.bind(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

async function sender(o = {}) {
  let saved = o.saved || null; const commands = [], sounds = { 'sound-aaa': { buf: wav(0.1), ver: '1' } }, clock = { t: Date.now() };
  const r = createRouting({ staticDir: path.join(__dirname, '..', 'src'), load: () => saved, save: x => { saved = JSON.parse(JSON.stringify(x)); }, port: o.port || 0, findPort: o.findPort || await freePort(), pcName: 'DESK-PC', now: () => clock.t, beatMs: 100,
    soundInfo: id => (Object.hasOwn(sounds, id) ? { ver: sounds[id].ver, size: sounds[id].size || sounds[id].buf.length } : null), soundFile: id => { const f = path.join(tmp, crypto.randomUUID()); fs.writeFileSync(f, sounds[id].buf); return f; }, onCommand: (type, id) => commands.push(type + ' ' + id), ...o.over });
  return { r, commands, sounds, clock, saved: () => saved };
}
function receiver(findPort, o = {}) {
  let saved = o.saved || null; const events = [];
  const l = createRouteLink({ load: () => saved, save: x => { saved = JSON.parse(JSON.stringify(x)); }, encrypt: k => ({ enc: Buffer.from(k).toString('hex') }), decrypt: e => Buffer.from(e.enc, 'hex').toString(), onEvent: (id, m) => events.push(m), pcName: 'STUDIO',
    findPort, targets: () => ['127.0.0.1'], findMs: 120, retryMs: 60, silenceMs: 500, ...o.over });
  return { l, events, saved: () => saved };
}
/** Two Scriptys on this PC, linked the way a person would. */
async function linked(o = {}) {
  const findPort = await freePort(), s = await sender({ findPort, ...o.s }), c = receiver(findPort, o.c);
  const code = (await s.r.pairOpen()).code, found = await c.l.find();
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

test('code: easy to read out, forgiving to type, 50 bits', () => {
  const all = new Set(); for (let i = 0; i < 500; i++) { const c = H.newCode(); assert.match(c, /^[0-9A-HJKMNP-TV-Z]{10}$/); all.add(c); } assert.equal(all.size, 500);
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

test('where the key is, and where it is not', async () => {
  const x = await linked(); const { s, c } = x;
  try {
    const link = c.saved()[0], key = Buffer.from(link.key.enc, 'hex').toString(); assert.match(key, /^[\w-]{43}$/);
    assert.equal(s.saved().rows[0].hash, crypto.createHash('sha256').update(key).digest('hex')); for (const t of [JSON.stringify(s.saved()), JSON.stringify(s.r.status()), JSON.stringify(c.l.status()), JSON.stringify(c.saved())]) assert.ok(!t.includes(key));
    assert.ok(!/hash|"key"|address/.test(JSON.stringify(c.l.status())), 'the window gets no key and no address: ' + JSON.stringify(c.l.status()));
    for (const p of ['/api/state', '/api/command', '/api/pair']) assert.equal((await raw(s.r.status().port, p, { type: 'generate' }, { authorization: 'Bearer ' + key })).status, 404);
    assert.equal((await raw(s.r.status().port, '/api/route/command', { type: 'generate' }, { authorization: 'Bearer ' + key })).status, 400);
    const obs = s.r.add('obs', 'lan'); await s.r.set(obs, { on: true }); const k2 = s.r.link(obs).split('#')[1]; assert.equal((await raw(s.r.status().port, '/api/route/command', { type: 'next-sound' }, { authorization: 'Bearer ' + k2 })).status, 403, 'an OBS link presses nothing');
    assert.throws(() => s.r.link(x.row), /link/i, 'a Scripty link cannot be turned into an address to copy');
  } finally { await x.done(); }
});

test('without OS encryption the key is for this session only', async () => {
  const x = await linked({ c: { over: { encrypt: () => null } } }); try { assert.deepEqual(x.c.saved(), []); assert.equal(x.c.l.status().links.length, 1); } finally { await x.done(); }
});

test('pairing: only while open, one use, five tries, ten minutes', async () => {
  const s = await sender(), port = () => s.r.status().port;
  try {
    assert.equal(s.r.status().running, false); const { code } = await s.r.pairOpen(); assert.equal(s.r.status().host, '0.0.0.0', 'open to the network before the first link exists'); assert.equal(s.r.status().pairing.code, code);
    const tryCode = async (text, name) => { const c = H.nonce(), a = await raw(port(), '/api/route/pair/start', { c }); if (a.status !== 200) return a.status; const k = await H.keys(text, c, a.body.s); const b = await raw(port(), '/api/route/pair/finish', { id: a.body.id, proof: H.proof(k.mac, 'client', c, a.body.s), name }); return b.status; };
    for (let i = 0; i < 4; i++) assert.equal(await tryCode('0000000000'), 403); assert.equal(await tryCode(code, '<b>X</b>'), 200); assert.equal(s.r.status().rows[0].name, 'bXb'); assert.equal(s.r.status().pairing, null); assert.equal(await tryCode(code), 404, 'a code works once');
    const two = (await s.r.pairOpen()).code; assert.notEqual(two, code); for (let i = 0; i < 5; i++) assert.equal(await tryCode('0000000000'), 403); assert.equal(await tryCode(two), 404, 'five wrong codes close it'); assert.equal(s.r.status().pairing, null);
    const three = (await s.r.pairOpen()).code; s.clock.t += 10 * 60000 + 1; assert.equal(await tryCode(three), 404, 'ten minutes'); assert.equal(s.r.status().rows.length, 1);
    await s.r.pairOpen(); await s.r.pairClose(); assert.equal(s.r.status().pairing, null); await s.r.remove(s.r.status().rows[0].id); assert.equal(s.r.status().running, false, 'and nothing listens any more');
  } finally { await s.r.stop(); }
});

test('pairing: a recorded proof is worth nothing, and sessions cannot pile up', async () => {
  const s = await sender(), port = () => s.r.status().port;
  try {
    const { code } = await s.r.pairOpen(), c = H.nonce(), a = (await raw(port(), '/api/route/pair/start', { c })).body, k = await H.keys(code, c, a.s), body = { id: a.id, proof: H.proof(k.mac, 'client', c, a.s), name: 'A' };
    assert.equal((await raw(port(), '/api/route/pair/finish', body)).status, 200); await s.r.pairOpen(); assert.notEqual((await raw(port(), '/api/route/pair/finish', body)).status, 200);
    for (const bad of [{}, { c: 5 }, { c: 'x' }, { c: '__proto__' }, { c: 'a'.repeat(500) }]) assert.equal((await raw(port(), '/api/route/pair/start', bad)).status, 400); for (const bad of [{}, { id: 5 }, { id: '__proto__', proof: 'x' }, { id: 'x', proof: {} }]) assert.ok([400, 403, 404].includes((await raw(port(), '/api/route/pair/finish', bad)).status));
    const codes = []; for (let i = 0; i < 60; i++) codes.push((await raw(port(), '/api/route/pair/start', { c: H.nonce() })).status); assert.ok(codes.includes(429), 'limited'); assert.equal((await raw(port(), '/api/route/pair/start', { c: H.nonce() }, { origin: 'http://evil.example' })).status, 403);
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

test('a linked PC is asked to prove itself before it is given the key', async () => {
  const x = await linked(), link = x.c.saved()[0], key = Buffer.from(link.key.enc, 'hex').toString(); await x.done();
  const f = await impostor(u => ({ body: { proof: 'A'.repeat(43), t: 1 } })), c = receiver(x.findPort, { saved: [{ ...link, port: f.port }] });
  try { c.l.start(); await sleep(400); assert.ok(f.seen.length >= 1); assert.ok(!f.seen.join().includes(key) && !/authorization/i.test(f.seen.join()), 'it saw: ' + f.seen[0]); assert.equal(c.l.status().links[0].online, false); } finally { c.l.stop(); f.close(); }
});

test('searching: answered only while pairing, or for a link it knows, and says nothing secret', async () => {
  const x = await linked(), { s, c, findPort } = x;
  const ask = body => new Promise(r => { const k = dgram.createSocket('udp4'), got = []; k.on('message', m => got.push(m.toString())); k.send(typeof body === 'string' ? body : JSON.stringify(body), findPort, '127.0.0.1'); setTimeout(() => { k.close(); r(got); }, 150); });
  try {
    const n = H.nonce(); assert.deepEqual(await ask({ scripty: 1, find: n }), [], 'pairing is over'); assert.deepEqual(await ask({ scripty: 1, find: n, id: 'row-unknown' }), []);
    const known = await ask({ scripty: 1, find: n, id: x.row }); assert.equal(known.length, 1); assert.deepEqual(Object.keys(JSON.parse(known[0])).sort(), ['find', 'name', 'port', 'scripty']);
    await s.r.pairOpen(); const open = await ask({ scripty: 1, find: n }); assert.equal(open.length, 1); assert.ok(!open[0].includes(s.r.status().pairing.code) && !/hash|key/.test(open[0]));
    for (const bad of ['', 'x', '{}', '[]', 'null', JSON.stringify({ scripty: 1, find: 5 }), JSON.stringify({ scripty: 1, find: n, id: {} }), 'x'.repeat(2000)]) await ask(bad); assert.equal((await ask({ scripty: 1, find: n })).length, 1, 'still answering');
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
    s2 = await sender({ findPort: x.findPort, saved }); await s2.r.sync(); assert.notEqual(s2.r.status().port, was); assert.ok(await until(() => x.c.l.status().links[0].online, 6000)); assert.equal(x.c.saved()[0].port, s2.r.status().port);
    s2.r.send(play(1)); assert.ok(await until(() => x.c.events.some(m => m.type === 'play')));
  } finally { x.c.l.stop(); if (s2) await s2.r.stop(); await x.s.r.stop(); }
});

test('rows: off ends the sound but not the keys; keys off ends the keys; removing ends everything', async () => {
  const x = await linked(), { s, c, row } = x, id = c.l.status().links[0].id;
  try {
    await s.r.set(row, { on: false }); assert.equal(s.r.status().host, '0.0.0.0'); assert.ok(await until(() => c.events.some(m => m.type === 'config' && !m.on))); await c.l.command(id, 'next-sound'); assert.equal(s.commands.length, 1); await assert.rejects(c.l.sound(id, 'sound-aaa'));
    await s.r.set(row, { keys: false }); await assert.rejects(c.l.command(id, 'next-sound'), /off/i); assert.equal(s.commands.length, 1); await s.r.set(row, { keys: true });
    const codes = await Promise.all(Array.from({ length: 60 }, () => c.l.command(id, 'next-sound').then(() => 1, () => 0))); assert.ok(codes.includes(0), 'presses are limited');
    const keep = s.r.add('obs', 'lan'); await s.r.set(keep, { on: true }); await s.r.remove(row); assert.ok(await until(() => c.l.status().links[0].removed), 'the other side says so: ' + JSON.stringify(c.l.status().links[0])); c.l.disconnect(id); assert.deepEqual([c.l.status().links, c.saved()], [[], []]);
  } finally { await x.done(); }
});

test('what arrives is checked: sounds', async () => {
  const x = await linked(), { s, c } = x, id = c.l.status().links[0].id; s.r.offer(['sound-aaa']); await until(() => c.events.some(m => m.type === 'config' && m.sounds.length));
  try { for (const bad of ['../x', '', null, 'a b', 'unknown-1', '__proto__']) await assert.rejects(c.l.sound(id, bad)); await assert.rejects(c.l.sound('nope', 'sound-aaa')); await assert.rejects(c.l.sound(id, 'sound-aaa', 'old-version')); assert.equal((await c.l.sound(id, 'sound-aaa', '1')).length, wav(0.1).length); } finally { await x.done(); }
  const good = wav(0.1), fake = Buffer.from(good); fake.write('XXXX', 8);
  for (const [what, buf, size] of [['not a WAV', fake, good.length], ['longer than announced', Buffer.concat([good, good]), good.length], ['shorter', good.subarray(0, 100), good.length]]) {
    const link = { id: 'row-x', name: 'x', address: '127.0.0.1', key: { enc: Buffer.from('k').toString('hex') } }, hash = crypto.createHash('sha256').update('k').digest('hex');
    const f = await impostor((u, b) => (u.includes('hello') ? { body: { proof: H.hello(hash, 'row-x', JSON.parse(b).n) } } : u.includes('events') ? { raw: JSON.stringify({ type: 'config', on: true, volume: 1, method: 'there', sounds: [{ id: 'sound-aaa', ver: '1', size }] }) + '\n' } : { raw: buf, headers: { 'content-type': 'audio/wav' } }));
    const r = receiver(1, { saved: [{ ...link, port: f.port }] }); r.l.start(); assert.ok(await until(() => r.events.some(m => m.type === 'config')), 'control'); await assert.rejects(r.l.sound('row-x', 'sound-aaa'), undefined, what); r.l.stop(); f.close();
  }
});

test('what arrives is checked: messages are rebuilt, strangers and floods are dropped', async () => {
  const hash = crypto.createHash('sha256').update('k').digest('hex'), lines = [{ type: 'config', on: 1, volume: 9, method: 'x', sounds: [null, { id: '../x', ver: '1', size: 5 }, { id: 'sound-aaa', ver: '1', size: 1e12 }, { id: 'sound-bbb', ver: 1, size: 5 }, { id: 'sound-ccc', ver: '1', size: 5, path: 'C:/x' }], evil: 1 }, { ...play(1), name: 'x', path: 'C:/x', at: 5, ver: '1' }, { ...play(2), at: 'x' }, { type: 'open-project', id: 'x' }, { type: '__proto__' }, 5, null, { type: 'stop', n: 3, x: 1 }];
  const f = await impostor((u, b) => (u.includes('hello') ? { body: { proof: H.hello(hash, 'row-x', JSON.parse(b).n) } } : { raw: lines.map(l => JSON.stringify(l)).join('\n') + '\nnot json\n' })), r = receiver(1, { saved: [{ id: 'row-x', name: 'x', address: '127.0.0.1', port: f.port, key: { enc: Buffer.from('k').toString('hex') } }], over: { retryMs: 5000 } });
  try {
    r.l.start(); assert.ok(await until(() => r.events.some(m => m.type === 'lost'))); const got = r.events.filter(m => m.type !== 'lost');
    assert.deepEqual(got[0], { type: 'config', on: false, volume: 1, method: 'there', sounds: [{ id: 'sound-ccc', ver: '1', size: 5 }] }); assert.deepEqual(Object.keys(got[1]).sort(), ['at', 'id', 'max', 'n', 'type', 'v', 'ver', 'volume']); assert.deepEqual(got[2], { type: 'stop', n: 3 }); assert.equal(got.length, 3);
  } finally { r.l.stop(); f.close(); }
  const g = await impostor((u, b) => (u.includes('hello') ? { body: { proof: H.hello(hash, 'row-x', JSON.parse(b).n) } } : { raw: 'x'.repeat(9e6) })), q = receiver(1, { saved: [{ id: 'row-x', name: 'x', address: '127.0.0.1', port: g.port, key: { enc: Buffer.from('k').toString('hex') } }], over: { retryMs: 5000 } });
  try { q.l.start(); assert.ok(await until(() => q.events.some(m => m.type === 'lost'))); assert.equal(q.events.length, 1, 'a line without end is cut off'); } finally { q.l.stop(); g.close(); }
});

test('a sender that goes quiet is given up on, so nothing plays with no way to stop it', async () => {
  const x = await linked({ s: { over: { beatMs: 60000 } } }); try { assert.ok(await until(() => x.c.events.some(m => m.type === 'lost'), 2000)); } finally { await x.done(); }
});

test('an open code ends by itself, without anyone looking', async () => {
  const s = await sender({ over: { pairMs: 150, now: Date.now } }); try { await s.r.pairOpen(); assert.equal(s.r.status().running, true); const port = s.r.status().port; await sleep(500); await assert.rejects(raw(port, '/api/route/pair/start', { c: H.nonce() }), 'nothing listens any more'); } finally { await s.r.stop(); }
});
test('a window that reloads gets its connections again, so it hears the list and the sounds', async () => {
  const x = await linked(); try { const n = x.c.events.filter(m => m.type === 'config').length; x.c.l.start(); assert.ok(await until(() => x.c.events.filter(m => m.type === 'config').length > n)); } finally { await x.done(); }
});
test('links are limited, and rows load safely', async () => {
  const s = await sender({ saved: { rows: [{ id: 'row-9', kind: 'scripty', name: '<x>', hash: 'a'.repeat(64), on: true, where: 'here', keys: 'yes' }, { id: 'row-8', kind: 'scripty' }] } }); await s.r.sync();
  try { assert.deepEqual(s.r.status().rows.map(r => [r.id, r.name, r.where, r.keys]), [['row-9', 'x', 'lan', false], ['row-8', 'Scripty', 'lan', false]]); for (let i = 0; i < 6; i++) s.r.add('obs', 'here'); await assert.rejects(s.r.pairOpen(), /8/); } finally { await s.r.stop(); }
});
