const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createRouting } = require('../src/core/routing.js');
const { createTether } = require('../src/core/tether.js');

// Denwright's Hushfang tether: a file with the hash of a key makes a link in Scripty that only Hushfang can use.
const hashOf = k => crypto.createHash('sha256').update(k).digest('hex');
const KEY = 'a'.repeat(43), KEY2 = 'b'.repeat(43);

function setup(saved = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-tether-'));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const s = { dir, saved };
  s.start = () => {
    s.routing = createRouting({ staticDir: path.join(__dirname, '..', 'src'), port: 0, load: () => s.saved, save: r => { s.saved = JSON.parse(JSON.stringify(r)); }, soundInfo: () => null, soundFile: () => null, onStatus() {}, encrypt: () => null, decrypt: () => '', onSignal() {}, onCommand() {} });
    s.tether = createTether({ dir, routing: s.routing });
  };
  s.offer = key => fs.writeFileSync(path.join(dir, 'scripty.json'), JSON.stringify({ v: 1, hash: hashOf(key) }));
  s.off = () => fs.rmSync(path.join(dir, 'scripty.json'));
  s.here = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'scripty.here.json'), 'utf8')); } catch { return null; } };
  s.rows = () => s.routing.status().rows;
  s.start();
  return s;
}
const ask = (port, key) => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: '/api/route/time', agent: false, headers: { authorization: 'Bearer ' + key } }, r => { r.resume(); resolve(r.statusCode); }).on('error', reject));

test('nothing happens without Denwright', async () => {
  const s = setup();
  await s.tether.tick();
  assert.deepEqual([s.rows().length, s.here(), s.saved], [0, null, null]);
  const none = createTether({ dir: path.join(s.dir, 'missing'), routing: s.routing });
  await none.tick();
  assert.equal(s.rows().length, 0);
});

test('the link is made once, answers to the key, and Denwright hears the port', async () => {
  const s = setup();
  s.offer(KEY);
  await s.tether.tick(); await s.tether.tick();
  assert.deepEqual(s.rows().map(r => [r.name, r.on, r.where]), [['Hushfang', true, 'here']]);
  const { port, v } = s.here();
  assert.equal(v, 1);
  assert.equal(await ask(port, KEY), 200);
  assert.equal(await ask(port, KEY2), 401);
  s.offer(KEY2); // switched off and on in Denwright
  await s.tether.tick();
  assert.equal(s.rows().length, 1);
  assert.equal(await ask(s.here().port, KEY2), 200);
  assert.equal(await ask(s.here().port, KEY), 401);
  await s.routing.stop();
});

test('what the person does to it here is kept, also over a restart', async () => {
  const s = setup();
  s.offer(KEY);
  await s.tether.tick();
  await s.routing.set(s.rows()[0].id, { on: false });
  await s.routing.stop(); s.start();
  await s.tether.tick();
  assert.equal(s.rows()[0].on, false);
  await s.routing.remove(s.rows()[0].id);
  await s.tether.tick();
  assert.equal(s.rows().length, 0);
  await s.routing.stop(); s.start();
  await s.tether.tick();
  assert.equal(s.rows().length, 0);
  s.offer(KEY2); // a fresh start
  await s.tether.tick();
  assert.deepEqual(s.rows().map(r => r.on), [true]);
  await s.routing.stop();
});

test('switching the tether off takes only its own link away', async () => {
  const s = setup();
  const mine = s.routing.add('obs', 'here');
  s.offer(KEY);
  await s.tether.tick();
  assert.equal(s.rows().length, 2);
  s.off();
  await s.tether.tick();
  assert.deepEqual(s.rows().map(r => r.id), [mine]);
  assert.equal(s.here(), null);
  await s.routing.stop();
});

test('a link copied by hand from it is the person\'s own from then on', async () => {
  const s = setup();
  s.offer(KEY);
  await s.tether.tick();
  s.routing.link(s.rows()[0].id);
  s.off();
  await s.tether.tick();
  assert.equal(s.rows().length, 1);
  await s.routing.stop();
});

test('sounds that OBS already plays by a link of its own are not sent twice', async () => {
  const s = setup();
  const id = s.routing.add('obs', 'here');
  await s.routing.set(id, { on: true });
  s.offer(KEY);
  await s.tether.tick();
  assert.equal(s.rows().length, 1);
  await s.routing.set(id, { on: false });
  await s.tether.tick();
  assert.equal(s.rows().length, 2);
  await s.routing.stop();
});

test('a file that is not one changes nothing', async () => {
  const s = setup();
  s.offer(KEY);
  await s.tether.tick();
  for (const bad of ['', '{', '[]', 'null', '{"v":1}', '{"v":1,"hash":"x"}', '{"v":2,"hash":"' + hashOf(KEY2) + '"}']) {
    fs.writeFileSync(path.join(s.dir, 'scripty.json'), bad);
    await s.tether.tick();
    assert.equal(s.rows().length, 1, bad);
  }
  assert.equal(await ask(s.here().port, KEY), 200);
  await s.routing.stop();
});
