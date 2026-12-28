const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createRemote } = require('../src/core/remote.js');

function setup() {
  const commands = [];
  let devices = [];
  const clock = { t: Date.now() };
  const remote = createRemote({
    staticDir: path.join(__dirname, '..', 'src'),
    onCommand: c => commands.push(c),
    loadDevices: () => devices,
    saveDevices: d => { devices = d; },
    now: () => clock.t,
  });
  return { remote, commands, clock, devices: () => devices };
}
const http = require('http');
function raw(port, p, headers) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, headers }, res => { res.resume(); resolve(res.statusCode); });
    r.on('error', reject); r.end();
  });
}
async function req(port, p, opts = {}) {
  const res = await fetch('http://127.0.0.1:' + port + p, opts);
  return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
}
const post = (port, p, body, token) => req(port, p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });

test('pairing: wrong code rejected, right code issues a working token, commands reach the app', async () => {
  const { remote, commands } = setup();
  const { port } = await remote.start(0);
  try {
    const st = remote.status();
    assert.match(st.code, /^\d{6}$/);
    assert.equal((await post(port, '/api/pair', { code: st.code === '000000' ? '111111' : '000000', name: 'x' })).status, 403);
    const ok = await post(port, '/api/pair', { code: st.code, name: 'Phone' });
    assert.equal(ok.status, 200);
    const token = ok.body.token;
    assert.ok(token && token.length >= 40);
    assert.equal((await post(port, '/api/command', { type: 'play-sound', id: 'rain' })).status, 401, 'no token');
    assert.equal((await post(port, '/api/command', { type: 'play-sound', id: 'rain' }, 'bogus')).status, 401, 'bad token');
    assert.equal((await post(port, '/api/command', { type: 'rm -rf' }, token)).status, 400, 'unknown command type');
    assert.equal((await post(port, '/api/command', { type: 'play-sound', id: 'rain' }, token)).status, 204);
    assert.deepEqual(commands, [{ type: 'play-sound', id: 'rain' }]);
    assert.equal(remote.status().devices[0].name, 'Phone');
    assert.ok(!JSON.stringify(remote.status().devices).includes(token), 'raw token never exposed');
  } finally { await remote.stop(); }
});

test('a phone that missed the answer to its link has the key already, and nothing but a right code makes one work', async () => {
  const { remote, devices } = setup();
  const { port } = await remote.start(0), key = c => c.repeat(43);
  try {
    assert.equal((await post(port, '/api/pair', { code: 'wrong', token: key('a') })).status, 403);
    assert.equal((await req(port, '/api/state', { headers: { authorization: 'Bearer ' + key('a') } })).status, 401, 'a key without a code is worth nothing');
    const link = remote.status().pairToken, body = { pairToken: link, name: 'Phone', token: key('a') };
    assert.equal((await post(port, '/api/pair', body)).status, 200); // the answer gets lost
    assert.equal((await post(port, '/api/command', { type: 'snapshot' }, key('a'))).status, 204);
    assert.equal((await post(port, '/api/pair', body)).status, 403, 'the link stays single-use, also for that phone');
    assert.equal((await post(port, '/api/pair', { code: remote.status().code, name: 'Phone', token: key('a') })).status, 200);
    assert.equal(devices().length, 1, 'linking again with the same key is the same phone');
    for (const bad of ['short', key('a') + 'a', 'ü'.repeat(43), 7, null, [key('b')], '']) {
      const r = await post(port, '/api/pair', { code: remote.status().code, token: bad });
      assert.equal(r.status, 200); assert.match(r.body.token, /^[\w-]{43}$/); assert.notEqual(r.body.token, bad, 'a key that is not one is replaced');
    }
    assert.ok(!JSON.stringify(devices()).includes(key('a')), 'only its hash is kept');
  } finally { await remote.stop(); }
});

test('linking again with a key that is linked keeps the phone, so unlinking it still ends its connection', async () => {
  const { remote, devices } = setup();
  const { port } = await remote.start(0), token = 'k'.repeat(43);
  try {
    await post(port, '/api/pair', { code: remote.status().code, token }); const id = devices()[0].id;
    let got = '', ended = false;
    const r = http.get({ host: '127.0.0.1', port, path: '/api/events?token=' + token }, res => { res.on('data', d => { got += d; }); res.on('close', () => { ended = true; }); }); r.on('error', () => { ended = true; });
    for (let i = 0; i < 250 && !got; i++) await new Promise(x => setTimeout(x, 20));
    assert.equal((await post(port, '/api/pair', { code: remote.status().code, token })).status, 200);
    assert.deepEqual(devices().map(d => d.id), [id]); assert.deepEqual(remote.status().online, [id]);
    remote.revoke(id); remote.setState({ content: 'SECRET' });
    for (let i = 0; i < 250 && !ended; i++) await new Promise(x => setTimeout(x, 20));
    assert.ok(ended, 'the connection ends'); assert.ok(!got.includes('SECRET'), 'and gets nothing more');
  } finally { await remote.stop(); }
});

test('QR pair token is single-use; code rotates after 5 failures', async () => {
  const { remote } = setup();
  const { port } = await remote.start(0);
  try {
    const qr = remote.status().pairToken;
    assert.equal((await post(port, '/api/pair', { pairToken: qr, name: 'A' })).status, 200);
    assert.equal((await post(port, '/api/pair', { pairToken: qr, name: 'B' })).status, 403, 'reuse rejected');
    const code = remote.status().code;
    for (let i = 0; i < 5; i++) await post(port, '/api/pair', { code: 'bad' + i, name: 'x' });
    assert.notEqual(remote.status().code, code, 'code rotated after brute-force attempts');
    assert.equal((await post(port, '/api/pair', { code, name: 'x' })).status, 403);
  } finally { await remote.stop(); }
});

test('brute-force counter survives code expiry: 20 total failures lock pairing', async () => {
  const { remote, clock } = setup();
  const { port } = await remote.start(0);
  try {
    for (let i = 0; i < 15; i++) await post(port, '/api/pair', { code: 'x' + i });
    clock.t += 11 * 60 * 1000; // code expires; this must NOT reset the failure count
    for (let i = 0; i < 5; i++) await post(port, '/api/pair', { code: 'y' + i });
    assert.equal((await post(port, '/api/pair', { code: remote.status().code })).status, 429, 'locked even with the right code');
    remote.newPairing(); // desktop user unlocks
    assert.equal((await post(port, '/api/pair', { code: remote.status().code })).status, 200);
  } finally { await remote.stop(); }
});

test('the code the desktop shows can always be used, also when the page was opened long after the start', async () => {
  const { remote, clock } = setup();
  const { port } = await remote.start(0);
  try {
    const first = remote.status().pairToken; clock.t += 9 * 60 * 1000; assert.equal(remote.status().pairToken, first, 'it stays while it is good');
    clock.t += 2 * 60 * 1000; assert.notEqual(remote.status().pairToken, first);
    assert.equal((await post(port, '/api/pair', { code: remote.status().code })).status, 200);
    clock.t += 11 * 60 * 1000; assert.equal((await post(port, '/api/pair', { pairToken: remote.status().pairToken })).status, 200, 'the QR code too');
  } finally { await remote.stop(); }
});

test('a body that is not a JSON object is a bad request, not a server error', async () => {
  const { remote } = setup();
  const { port } = await remote.start(0);
  try {
    const token = (await post(port, '/api/pair', { code: remote.status().code })).body.token;
    for (const bad of [null, 5, [], 'x']) { assert.equal((await post(port, '/api/pair', bad)).status, 400, JSON.stringify(bad)); assert.equal((await post(port, '/api/command', bad, token)).status, 400, JSON.stringify(bad)); }
  } finally { await remote.stop(); }
});

test('a phone that stops reading is not sent every state it missed, only the newest', async () => {
  const { remote } = setup(), wait = ms => new Promise(x => setTimeout(x, ms));
  const { port } = await remote.start(0);
  let r;
  try {
    const token = (await post(port, '/api/pair', { code: remote.status().code })).body.token;
    const res = await new Promise((resolve, reject) => { r = http.get({ host: '127.0.0.1', port, path: '/api/events?token=' + token, agent: false }, x => { x.pause(); resolve(x); }); r.on('error', reject); });
    const content = 'x'.repeat(60000);
    for (let i = 1; i <= 500; i++) { remote.setState({ n: i, content }); if (i % 50 === 0) await wait(5); }
    let buf = ''; const got = [];
    res.setEncoding('utf8'); res.on('error', () => {}); res.on('data', d => { const l = (buf + d).split('\n\n'); buf = l.pop(); for (const m of l) if (/^data: |\ndata: /.test(m)) got.push(JSON.parse(m.slice(m.indexOf('data: ') + 6)).n); }); res.resume();
    for (let i = 0; i < 250 && got.at(-1) !== 500; i++) await wait(20);
    assert.equal(got.at(-1), 500, 'it ends with the newest'); assert.ok(got.length < 100, 'messages: ' + got.length);
    remote.setState({ n: 501 }); for (let i = 0; i < 250 && got.at(-1) !== 501; i++) await wait(20); assert.equal(got.at(-1), 501, 'and it goes on as before');
  } finally { if (r) r.destroy(); await remote.stop(); }
});

test('DNS-rebinding hosts and foreign origins are rejected; token in query only for events', async () => {
  const { remote } = setup();
  const { port } = await remote.start(0);
  try {
    assert.equal(await raw(port, '/', { host: 'evil.example.com' }), 421);
    assert.equal(await raw(port, '/', { host: 'my-pc.tail1234.ts.net:' + port }), 200);
    assert.equal(await raw(port, '/', { host: '127.0.0.1:' + port, origin: 'http://evil.example.com' }), 403);
    const token = (await post(port, '/api/pair', { code: remote.status().code })).body.token;
    assert.equal((await req(port, '/api/state?token=' + token)).status, 401, 'query token not accepted on normal routes');
  } finally { await remote.stop(); }
});

test('commands are rate limited per device; AI commands more strictly', async () => {
  const { remote, commands } = setup();
  const { port } = await remote.start(0);
  try {
    const token = (await post(port, '/api/pair', { code: remote.status().code })).body.token;
    const codes = [];
    for (let i = 0; i < 8; i++) codes.push((await post(port, '/api/command', { type: 'generate' }, token)).status);
    assert.deepEqual(codes.slice(0, 6), [204, 204, 204, 204, 204, 204]);
    assert.equal(codes[7], 429, 'AI commands limited to 6/min');
    assert.equal(commands.length, 6);
    assert.equal((await post(port, '/api/command', { type: 'assist', k: 'constructor' }, token)).status, 400, 'prototype keys rejected');
  } finally { await remote.stop(); }
});

test('serves the Android app download when it is bundled, 404 otherwise', async () => {
  const fs = require('fs'), os = require('os');
  const apk = path.join(os.tmpdir(), 'scripty-test-' + process.pid + '.apk');
  fs.writeFileSync(apk, 'PK-fake-apk');
  const remote = createRemote({ staticDir: path.join(__dirname, '..', 'src'), onCommand() {}, loadDevices: () => [], saveDevices() {}, apkPath: apk });
  const { port } = await remote.start(0);
  try {
    const res = await fetch('http://127.0.0.1:' + port + '/scripty-remote.apk');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.match(res.headers.get('content-disposition'), /attachment; filename="Scripty-Remote.apk"/);
    assert.equal(await res.text(), 'PK-fake-apk');
    assert.equal(remote.status().apk, true);
  } finally { await remote.stop(); fs.rmSync(apk, { force: true }); }
  const { remote: r2 } = setup();
  const p2 = (await r2.start(0)).port;
  try { assert.equal((await req(p2, '/scripty-remote.apk')).status, 404); assert.equal(r2.status().apk, false); } finally { await r2.stop(); }
});

test('a download of the app that is broken off closes the file', async t => {
  const fs = require('fs'), os = require('os'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-apk-')), apk = path.join(dir, 'Scripty-Remote.apk'), streams = [], real = fs.createReadStream;
  fs.writeFileSync(apk, ''); fs.truncateSync(apk, 64 * 1024 * 1024); // more than the connection takes by itself
  fs.createReadStream = (...a) => { const s = real(...a); streams.push(s); return s; };
  const remote = createRemote({ staticDir: path.join(__dirname, '..', 'src'), onCommand() {}, loadDevices: () => [], saveDevices() {}, apkPath: apk });
  t.after(async () => { fs.createReadStream = real; for (const s of streams) s.destroy(); await remote.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10 }); });
  const { port } = await remote.start(0);
  await new Promise((resolve, reject) => { const r = http.get({ host: '127.0.0.1', port, path: '/scripty-remote.apk', agent: false }, res => { res.on('error', () => {}); res.once('data', () => { r.destroy(); resolve(); }); }); r.on('error', reject); });
  for (let i = 0; i < 250 && !streams[0].closed; i++) await new Promise(x => setTimeout(x, 20));
  assert.equal(streams.length, 1); assert.ok(streams[0].closed);
});

/** The phone page's script with just enough of a page under it: elements by selector, nothing drawn. run() sees what the script declares. */
function phonePage() {
  const vm = require('vm'), els = {}, make = () => { const c = new Set(['hidden']); return { classList: { add: x => c.add(x), remove: x => c.delete(x), toggle: (x, on) => (on ? c.add(x) : c.delete(x)), contains: x => c.has(x) }, style: {}, dataset: {}, options: [], children: [], addEventListener() {}, textContent: '', innerHTML: '', value: '', scrollTop: 0, clientHeight: 10, scrollHeight: 1000 }; };
  const at = s => els[s] || (els[s] = make());
  const page = vm.createContext({ performance, URLSearchParams, setTimeout, clearTimeout, requestAnimationFrame: () => 0, scrollTo() {}, navigator: { userAgent: 'test' }, location: { search: '' }, history: { replaceState() {} }, fetch: async () => ({ ok: false, status: 401 }),
    document: { querySelector: at, getElementById: id => at('#' + id), querySelectorAll: () => [], addEventListener() {} }, ScriptKit: require('../src/core/scriptkit.js') });
  page.window = page;
  const run = code => vm.runInContext(code, page);
  run(require('fs').readFileSync(path.join(__dirname, '..', 'src', 'remote', 'remote.js'), 'utf8'));
  return { at, run };
}

test('phone page: an update that waits for the user can be closed, one that is under way cannot', () => {
  const { at, run } = phonePage(), closable = state => { run('onAppUpdate(' + JSON.stringify({ state, message: 'm', percent: 5 }) + ')'); assert.ok(!at('#upd').classList.contains('hidden')); return !at('#upd-close').classList.contains('hidden'); };
  for (const s of ['permission', 'confirm', 'error', 'current']) assert.ok(closable(s), s);
  for (const s of ['starting', 'downloading', 'installing']) assert.ok(!closable(s), s);
});

test('phone page: a script that was shortened says so, in the Script tab and in the prompter', () => {
  const { at, run } = phonePage(), note = /only on the desktop/;
  const show = st => { run('st = ' + JSON.stringify(st) + '; update()'); return at('#sc-text').innerHTML; };
  run('showTab("script")');
  assert.doesNotMatch(show({ content: 'Hello there.' }), note);
  assert.match(show({ content: 'Hello there.', cut: true }), note, 'the same text, now with more behind it');
  run('openLocalPrompter()'); assert.match(at('#pr-text').textContent, /^Hello there\.\s+\(.*only on the desktop/);
  assert.doesNotMatch(show({ content: 'Hello there.', cut: false }), note); run('openLocalPrompter()'); assert.equal(at('#pr-text').textContent, 'Hello there.');
  assert.doesNotMatch(show({ content: 'From an older desktop.' }), note);
});

test('phone page: the screen stays on while its teleprompter runs, and an app that cannot do that still scrolls', () => {
  const { at, run } = phonePage(); run('st = { content: "Hello there." }; openLocalPrompter(); window.awake = []; window.ScriptyApp = { keepAwake: on => awake.push(on) }');
  run('toggleLocalPrompter()'); run('toggleLocalPrompter()'); assert.deepEqual([...run('awake')], [true, false]);
  run('window.ScriptyApp = { versionCode: () => 1 }; toggleLocalPrompter()'); assert.equal(at('#pr-play').textContent, 'Pause');
});

test('phone page: its teleprompter goes on where it was after the phone was away', () => {
  const { run } = phonePage(); run('st = { content: "Hello there." }; openLocalPrompter(); window.requestAnimationFrame = f => { window.frame = f; }; toggleLocalPrompter()');
  assert.ok(Math.abs(run('lp.speed = 40; frame(lp.last + 50); lp.pos') - 2) < 0.01, 'control: an ordinary frame'); assert.ok(run('frame(lp.last + 20000); lp.pos') <= 6.01, 'not 20 seconds further');
});

test('app update: records phone app version, pushes the update only to the chosen connected phone', async () => {
  const fs = require('fs'), os = require('os'), crypto = require('crypto');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-upd-'));
  const apk = path.join(dir, 'Scripty-Remote.apk');
  fs.writeFileSync(apk, 'PK-new-version');
  const sha = crypto.createHash('sha256').update('PK-new-version').digest('hex');
  fs.writeFileSync(path.join(dir, 'version.json'), JSON.stringify({ versionCode: 10200, versionName: '1.2.0', sha256: sha }));
  let devices = [];
  const remote = createRemote({ staticDir: path.join(__dirname, '..', 'src'), onCommand() {}, loadDevices: () => devices, saveDevices: d => { devices = d; }, apkPath: apk });
  const { port } = await remote.start(0);
  const sse = (token, ua) => new Promise((resolve, reject) => {
    const r = http.get({ host: '127.0.0.1', port, path: '/api/events?token=' + token, headers: { 'user-agent': ua } }, res => {
      let buf = ''; res.setEncoding('utf8');
      const s = { res, events: () => buf, close: () => r.destroy() };
      res.on('data', d => { buf += d; });
      setTimeout(() => resolve(s), 100);
    });
    r.on('error', reject);
  });
  try {
    const phone = (await post(port, '/api/pair', { code: remote.status().code, name: 'Pixel' })).body.token;
    const other = (await post(port, '/api/pair', { code: remote.status().code, name: 'Tablet' })).body.token;
    const s1 = await sse(phone, 'Mozilla/5.0 (Linux; Android 14) ScriptyRemoteApp/10100');
    const s2 = await sse(other, 'Mozilla/5.0 (Linux; Android 14) ScriptyRemoteApp/10100');
    const st = remote.status();
    assert.equal(st.apkVersion.versionCode, 10200);
    const pixel = st.devices.find(d => d.name === 'Pixel');
    assert.equal(pixel.appVersion, 10100, 'phone app version recorded from its user agent');
    assert.equal(remote.pushUpdate(pixel.id), 1, 'delivered to the one connected stream of that phone');
    await new Promise(r => setTimeout(r, 100)); for (let i = 0; i < 250 && !/app-update/.test(s1.events()); i++) await new Promise(r => setTimeout(r, 20));
    assert.match(s1.events(), /event: app-update\ndata: \{"versionCode":10200,"versionName":"1.2.0","sha256":"[0-9a-f]{64}"/);
    assert.doesNotMatch(s2.events(), /app-update/, 'other devices are not told to update');
    assert.equal(remote.pushUpdate('nope'), 0);
    await req(port, '/api/state', { headers: { authorization: 'Bearer ' + phone, 'user-agent': 'x ScriptyRemoteApp/10200' } }); assert.equal(remote.pushUpdate(pixel.id), 0, 'a phone that already has this version is not updated');
    await req(port, '/api/state', { headers: { authorization: 'Bearer ' + phone, 'user-agent': 'x ScriptyRemoteApp/10100' } }); assert.equal(remote.pushUpdate(pixel.id), 1, 'control: one with another version is');
    const info = await req(port, '/api/app-update', { headers: { authorization: 'Bearer ' + phone } });
    assert.equal(info.status, 200);
    assert.equal(info.body.sha256, sha);
    assert.equal((await req(port, '/api/app-update')).status, 401, 'update info needs a linked device');
    s1.close(); s2.close();
  } finally { await remote.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('revoked devices lose access; state requires auth; static files are whitelisted', async () => {
  const { remote } = setup();
  const { port } = await remote.start(0);
  try {
    const token = (await post(port, '/api/pair', { code: remote.status().code, name: 'P' })).body.token;
    remote.setState({ title: 'Hello' });
    const s = await req(port, '/api/state', { headers: { authorization: 'Bearer ' + token } });
    assert.equal(s.status, 200);
    assert.equal(s.body.title, 'Hello');
    assert.equal((await req(port, '/api/state')).status, 401);
    remote.revoke(remote.status().devices[0].id);
    assert.equal((await req(port, '/api/state', { headers: { authorization: 'Bearer ' + token } })).status, 401);
    assert.equal((await req(port, '/')).status, 200);
    assert.equal((await req(port, '/sfx.js')).status, 200);
    assert.equal((await req(port, '/..%2f..%2fpackage.json')).status, 404);
    assert.equal((await req(port, '/app.js')).status, 404, 'desktop renderer code not served');
  } finally { await remote.stop(); }
});
