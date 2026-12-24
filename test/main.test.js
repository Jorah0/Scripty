/* The main process's sound handlers, run for real with Electron stubbed: what may be read, written, moved and kept. No network. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const path = require('path');
const fs = require('fs');
const os = require('os');
const W = require('../src/core/wav.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-main-')), data = path.join(root, 'data'), sfx = path.join(data, 'sfx');
fs.mkdirSync(sfx, { recursive: true });
const handlers = {}, noop = () => {}, events = {}, log = [];
let ready, pick = [];
const on = name => (ev, f) => { events[name + ':' + ev] = f; };
const app = { setPath: noop, setName: noop, setAppUserModelId: noop, getPath: () => data, getVersion: () => '0', isPackaged: false, requestSingleInstanceLock: () => true, on: noop, quit: noop, exit: noop, whenReady: () => ({ then: f => { ready = f; } }) };
class BrowserWindow { constructor() { this.webContents = { on: on('wc'), once: noop, setWindowOpenHandler: noop, send: noop }; } loadFile() {} on(ev, f) { on('win')(ev, f); } isDestroyed() { return false; } minimize() {} }
let blockers = new Set(), nextBlocker = 0;
const electron = { app, BrowserWindow, ipcMain: { handle: (c, f) => { handlers[c] = f; }, on: noop }, dialog: { showOpenDialog: async () => ({ canceled: !pick.length, filePaths: pick }) }, shell: {}, nativeTheme: {},
  Menu: { setApplicationMenu: noop }, globalShortcut: { unregisterAll: noop }, safeStorage: { isEncryptionAvailable: () => false },
  powerSaveBlocker: { start: () => { blockers.add(++nextBlocker); return nextBlocker; }, stop: id => blockers.delete(id) } };
const load = Module._load, realExists = fs.existsSync, repo = path.join(__dirname, '..');
let remoteOpts = null, remote = null;
Module._load = function (id, ...a) { return id === 'electron' ? electron : id === 'qrcode' ? {} : id === './src/core/remote.js' ? { ...load.call(this, id, ...a), createRemote: o => { remoteOpts = o; return remote = require('../src/core/remote.js').createRemote(o); } } : load.call(this, id, ...a); };
let answer = null;
global.fetch = async (u, o) => answer(String(u), o);
fs.existsSync = p => !String(p).endsWith('.apk') && realExists(p); // as in a clone without the Android build
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ keys: { elevenlabs: { enc: false, data: Buffer.from('in-clear').toString('base64') } } })); // put there by hand
require('../main.js');
ready();
fs.existsSync = realExists;
const e = { sender: { setBackgroundThrottling: v => log.push(v), isDestroyed: () => false, send: noop } };
const call = async (ch, ...a) => handlers[ch](e, ...a);
const lib = () => JSON.parse(fs.readFileSync(path.join(sfx, 'library.json'), 'utf8'));
const setLib = l => fs.writeFileSync(path.join(sfx, 'library.json'), JSON.stringify(l));
const wav = (n = 100) => W.encode([new Float32Array(n).fill(0.1)], W.RATE);
test.after(() => { Module._load = load; fs.rmSync(root, { recursive: true, force: true }); });

test('the stand-in phone app exists only for the self-check of a source checkout', () => {
  const { apkFor } = require('../src/core/remote.js'), real = path.join(root, 'none', 'Scripty-Remote.apk'), dir = path.join(root, 'stub');
  for (const [packaged, smoke] of [[true, true], [true, false], [false, false]]) assert.equal(apkFor({ packaged, smoke, real, dir }), real, 'packaged ' + packaged + ', self-check ' + smoke);
  assert.ok(!fs.existsSync(dir), 'and nothing was written');
  const fake = apkFor({ packaged: false, smoke: true, real, dir }), v = JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8'));
  assert.ok(path.dirname(fake) === dir && v.sha256 === require('crypto').createHash('sha256').update(fs.readFileSync(fake)).digest('hex'));
  assert.equal(apkFor({ packaged: false, smoke: true, real: fake, dir: real }), fake, 'a real one is always used');
  fs.rmSync(dir, { recursive: true });
  assert.equal(remoteOpts.apkPath, path.join(repo, 'android', 'dist', 'Scripty-Remote.apk'), 'a normal run never gets it');
  assert.ok(!fs.existsSync(path.join(data, 'android')));
});

test('a hand-edited library can never reach outside the sound folder', async () => {
  const secret = path.join(data, 'config.json'); fs.writeFileSync(secret, 'SECRET');
  const outside = path.join(root, 'outside.mp3'); fs.writeFileSync(outside, 'KEEP');
  for (const file of ['..\\config.json', '../config.json', '..\\..\\outside.mp3', outside, 'a/../../config.json', '..', '.', '', 'x.mp3:stream', 'con', null, 5, {}]) {
    setLib([{ id: 'abcdef12', name: 'x', file, keywords: [] }]);
    const list = await call('sfx:list');
    assert.ok(!list.some(s => s.path), 'no playable path for ' + JSON.stringify(file));
    await assert.rejects(call('sfx:read', 'abcdef12'), undefined, 'read ' + JSON.stringify(file));
    await call('sfx:replace', 'abcdef12', wav()).catch(noop);
    await call('sfx:remove', 'abcdef12').catch(noop);
    assert.ok(fs.readFileSync(secret, 'utf8') === 'SECRET' && fs.readFileSync(outside, 'utf8') === 'KEEP', 'untouched by ' + JSON.stringify(file));
  }
  fs.writeFileSync(path.join(sfx, 'ok1.mp3'), 'x');
  for (const id of ['..\\..\\evil', '../evil', 'a/b/c/d/e', '']) { setLib([{ id, name: 'x', file: 'ok1.mp3', keywords: [] }]); await assert.rejects(call('sfx:replace', id, wav())); }
  assert.deepEqual(fs.readdirSync(root).sort(), ['data', 'outside.mp3']);
  assert.ok(fs.existsSync(path.join(sfx, 'ok1.mp3')), 'and nothing was moved');
});

test('converting an old sound keeps the original, never overwrites one, and is tried only once', async () => {
  fs.writeFileSync(path.join(sfx, 'old1.mp3'), 'ORIGINAL');
  setLib([{ id: 'old-sound-1', name: 'Old', file: 'old1.mp3', volume: 0.7, keywords: ['old'] }]);
  assert.equal((await call('sfx:read', 'old-sound-1')).toString(), 'ORIGINAL');
  await assert.rejects(call('sfx:replace', 'old-sound-1', new Uint8Array(100)), /WAV/);
  assert.ok(fs.existsSync(path.join(sfx, 'old1.mp3')) && lib()[0].file === 'old1.mp3', 'a bad result changes nothing');
  fs.mkdirSync(path.join(sfx, 'originals')); fs.writeFileSync(path.join(sfx, 'originals', 'old1.mp3'), 'EARLIER');
  await call('sfx:replace', 'old-sound-1', wav());
  const s = lib()[0];
  assert.ok(s.file === 'old-sound-1.wav' && s.opt === 2 && s.volume === 0.7);
  assert.ok(W.check(fs.readFileSync(path.join(sfx, s.file))));
  assert.deepEqual(fs.readdirSync(path.join(sfx, 'originals')).map(f => fs.readFileSync(path.join(sfx, 'originals', f), 'utf8')).sort(), ['EARLIER', 'ORIGINAL']);
  // A WAV from the earlier, lower-quality format is remade from the kept original, not from the reduced copy.
  setLib([{ ...s, opt: 1 }]); fs.writeFileSync(path.join(sfx, s.file), 'REDUCED');
  assert.equal((await call('sfx:read', 'old-sound-1')).toString(), 'ORIGINAL');
  await call('sfx:replace', 'old-sound-1', wav());
  assert.ok(lib()[0].opt === 2 && lib()[0].original === s.original && W.check(fs.readFileSync(path.join(sfx, s.file))));
  assert.deepEqual(fs.readdirSync(path.join(sfx, 'originals')).map(f => fs.readFileSync(path.join(sfx, 'originals', f), 'utf8')).sort(), ['EARLIER', 'ORIGINAL']);
  fs.writeFileSync(path.join(sfx, 'no-original.wav'), 'KEPT'); setLib([...lib(), { id: 'no-original', name: 'n', file: 'no-original.wav', opt: 1, keywords: [] }]);
  await call('sfx:replace', 'no-original', wav());
  assert.ok(lib()[1].opt === 2 && fs.readFileSync(path.join(sfx, 'originals', lib()[1].original), 'utf8') === 'KEPT', 'without one, the old file becomes it');
  await call('sfx:remove', 'no-original');
  await call('sfx:remove', 'old-sound-1');
  assert.deepEqual(fs.readdirSync(path.join(sfx, 'originals')), ['old1.mp3'], 'removing the sound removes its own original, not others');
  // Power lost half way: whatever was written last, the sound can still be read and converted the next time.
  const rename = fs.renameSync;
  for (const dieAt of [1, 2]) {
    const id = 'crash-sound-' + dieAt; fs.writeFileSync(path.join(sfx, id + '.mp3'), 'PRECIOUS'); setLib([{ id, name: 'c', file: id + '.mp3', keywords: [] }]);
    let n = 0, died = false;
    fs.renameSync = (a, b) => { if (died) throw new Error('off'); if (!String(b).includes('library.json') && ++n === dieAt) { died = true; throw new Error('power lost'); } return rename(a, b); };
    await call('sfx:replace', id, wav()).catch(noop); fs.renameSync = rename;
    assert.ok(died && lib()[0].opt !== 2);
    assert.equal((await call('sfx:read', id)).toString(), 'PRECIOUS', 'readable after dying at step ' + dieAt);
    await call('sfx:replace', id, wav());
    assert.ok(lib()[0].opt === 2 && W.check(fs.readFileSync(path.join(sfx, lib()[0].file))), 'converted after dying at step ' + dieAt);
    assert.equal(fs.readFileSync(path.join(sfx, 'originals', lib()[0].original), 'utf8'), 'PRECIOUS');
  }
  fs.writeFileSync(path.join(sfx, 'bad.mp3'), 'x');
  setLib([{ id: 'bad-sound-1', name: 'Bad', file: 'bad.mp3', keywords: [] }]);
  await call('sfx:replace', 'bad-sound-1', null);
  await call('sfx:replace', 'bad-sound-1', wav());
  assert.ok(lib()[0].opt === -1 && lib()[0].file === 'bad.mp3' && fs.existsSync(path.join(sfx, 'bad.mp3')), 'one that cannot be converted is marked and left as it is');
});

test('imports: only files picked in the dialog, only as WAV, and a second dialog does not break the first', async () => {
  setLib([]);
  const a = path.join(root, 'My_sound.mp3'), b = path.join(root, 'b.ogg'); fs.writeFileSync(a, 'AAA'); fs.writeFileSync(b, 'BBB');
  pick = [a]; const [fa] = await call('sfx:pick');
  pick = []; assert.deepEqual(await call('sfx:pick'), []);
  pick = [b]; const [fb] = await call('sfx:pick');
  assert.equal((await call('sfx:read', fa.token)).toString(), 'AAA');
  assert.equal((await call('sfx:read', fb.token)).toString(), 'BBB');
  for (const ref of [a, '../config.json', '__proto__', undefined, null, {}]) await assert.rejects(call('sfx:read', ref));
  await assert.rejects(call('sfx:save', fa.token, Buffer.from('MZ not a wav at all, but long enough to be one really')), /WAV/);
  const list = await call('sfx:save', fa.token, wav());
  assert.deepEqual([list.length, list[0].name, list[0].opt, list[0].keywords], [1, 'My sound', 2, ['sound']]);
  assert.match(path.basename(list[0].path), /^[0-9a-f-]{36}\.wav$/);
  await assert.rejects(call('sfx:save', fa.token, wav()), /Unknown/, 'a token works once');
  assert.ok(fs.readFileSync(a, 'utf8') === 'AAA', 'the source file is untouched');
  assert.ok(!fs.readdirSync(sfx).some(f => f.endsWith('.tmp')));
  for (const f of [a, b]) fs.rmSync(f);
});

test('online clips: only from our own search, kept once, with a sane size', async () => {
  setLib([]);
  const id = '00000000-0000-4000-8000-000000000001';
  answer = async u => (u.startsWith('https://api.openverse.org/') ? Response.json({ results: [{ id, title: 'Page Turn.wav', url: 'https://cdn.freesound.org/previews/1/1-hq.mp3', creator: 'Ann', license: 'by', license_version: '4.0', license_url: 'https://creativecommons.org/licenses/by/4.0/', foreign_landing_url: 'https://freesound.org/s/1', duration: 1500, filetype: 'mp3', tags: [] }] }) : new Response(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(20)])));
  await assert.rejects(call('clips:get', id), /Search/, 'not before a search');
  const list = await call('clips:search', 'page turn', 'sfx', {});
  assert.ok(list.length === 1 && !('url' in list[0]), 'the page never learns the address');
  assert.equal((await call('clips:get', id)).length, 23);
  await assert.rejects(call('clips:add', id, Buffer.from('ID3 raw mp3 bytes are never stored, whatever happens here'), 'x'), /WAV/);
  await assert.rejects(call('clips:add', id, W.encode([new Float32Array(48000 * 60 * 8)], 48000), 'x'), /large/i, 'far longer than any clip');
  const r = await call('clips:add', id, wav(), 'Page Turn softly');
  assert.ok(r.lib[0].name === 'Page Turn' && r.lib[0].source.license === 'by' && r.lib[0].keywords[0] === 'page turn softly');
  assert.equal((await call('clips:add', id, wav(), 'again')).id, r.id);
  assert.equal(lib().length, 1);
  for (const x of [undefined, null, '__proto__', {}, '../x']) await assert.rejects(call('clips:add', x, wav(), 'x'));
});

test('every sound hotkey can work system-wide', async () => {
  const keys = []; electron.globalShortcut.register = (acc, f) => { keys.push(acc); return acc !== 'F8'; };
  const r = await call('hotkeys:set', { next: 'F9', source: 'F7', replay: 'F8', stop: 'F10', global: true });
  assert.deepEqual([keys.sort(), r.failed], [['F10', 'F7', 'F8', 'F9'], ['F8']]);
  keys.length = 0; await call('hotkeys:set', { next: 'F9', source: '', global: true }); assert.deepEqual(keys, ['F9'], 'an unset key is skipped');
});

test('reading keeps the screen on only while reading, whatever happens to the window', async () => {
  for (const end of [() => call('win:reading', false), () => events['wc:render-process-gone'](), () => events['wc:did-start-loading'](), () => events['win:closed']()]) {
    await call('win:reading', true); await call('win:reading', 'yes');
    assert.equal(blockers.size, 1, 'one blocker however often it is asked for');
    await end();
    assert.equal(blockers.size, 0, String(end));
  }
  assert.ok(log.every(v => typeof v === 'boolean'));
});

test('AI voices: the key is encrypted or refused, never shown; nothing is made while they are off; nothing outside the folder', async () => {
  const KEY = 'voice-key-77'; // secret-scan: fake
  delete process.env.ELEVENLABS_API_KEY;
  const asked = [], st = electron.safeStorage, keep = { ...st }, PCM = Buffer.alloc(48000), V = 'abcDEF1234567890';
  for (let i = 0; i < PCM.length / 2; i++) PCM.writeInt16LE(Math.round(5000 * Math.sin(i / 20)), i * 2);
  answer = async (u, o) => { asked.push([u, o]); return new Response(u.includes('/text-to-speech/') ? PCM : JSON.stringify({ voices: [{ voice_id: V, name: 'Ann' }], has_more: false }), { headers: { 'content-type': u.includes('/text-to-speech/') ? 'audio/pcm' : 'application/json' } }); };
  const conf = () => fs.readFileSync(path.join(data, 'config.json'), 'utf8'), L = { text: 'Hello', say: 'Hello', voice: V };
  assert.equal((await call('voice:status')).key, 'none', 'a key kept in clear is not used'); await call('voice:setKey', '');
  await assert.rejects(call('voice:setKey', KEY), /encrypt/i); assert.ok(!conf().includes('elevenlabs'), 'no encryption, no key');
  st.isEncryptionAvailable = () => true; st.encryptString = t => Buffer.from([...t].reverse().join('')); st.decryptString = b => [...b.toString()].reverse().join('');
  try {
    assert.equal((await call('voice:status')).key, 'none');
    const s = await call('voice:setKey', ' ' + KEY + ' '); assert.equal(s.key, 'saved');
    assert.ok(!JSON.stringify(s).includes(KEY) && !conf().includes(KEY) && !conf().includes(Buffer.from(KEY).toString('base64')) && JSON.parse(conf()).keys.elevenlabs.enc === true);
    assert.ok(!JSON.stringify([await call('config:get'), await call('app:info'), await call('voice:status')]).includes(KEY));
    await assert.rejects(call('voice:make', L), /off/); assert.equal(asked.length, 0, 'off: nothing is sent');
    for (const on of ['yes', 1, {}]) { await call('config:setSettings', { aiVoice: on }); await assert.rejects(call('voice:make', L), /off/); }
    await call('config:setSettings', { aiVoice: true });
    assert.equal((await call('voice:refresh')).voices[0].name, 'Ann'); assert.equal(JSON.parse(conf()).voice.voices[0].name, 'Ann', 'the list is kept');
    { const ok = answer; answer = async () => new Response(JSON.stringify({ detail: { code: 'invalid_text', message: 'no' } }), { status: 400 }); const bad = { ...L, text: 'Bad', say: 'Bad' }; await call('voice:cost', [bad]); assert.match((await call('voice:make', bad)).refused, /no/, 'a refused line is an answer'); answer = async () => new Response('{}', { status: 402 }); await assert.rejects(call('voice:make', bad), /credits/, 'no credits is not'); answer = ok; }
    await assert.rejects(call('voice:make', L), /cost/, 'not before the cost was shown'); await call('voice:cost', [L]);
    const a = await call('voice:make', L); assert.ok(asked.every(([u, o]) => u.startsWith('https://api.elevenlabs.io/') && o.headers['xi-api-key'] === KEY));
    for (const bad of [Buffer.from('MZ'), new Uint8Array(100), null]) await assert.rejects(call('voice:save', a.id, bad));
    const done = await call('voice:save', a.id, wav(48000)); assert.equal(path.dirname(done.path), path.join(data, 'voices')); assert.deepEqual(fs.readdirSync(path.join(data, 'voices')), [a.id + '.wav']);
    assert.equal((await call('voice:find', [L]))[0].id, a.id); assert.equal((await call('voice:cost', [L])).lines, 0);
    const before = asked.length; assert.ok((await call('voice:make', L)).ready); assert.equal(asked.length, before, 'made once');
    await call('voice:setKey', ''); assert.equal((await call('voice:status')).key, 'none'); assert.ok(!conf().includes('elevenlabs'));
    await call('voice:cost', [{ ...L, text: 'More' }]); await assert.rejects(call('voice:make', { ...L, text: 'More' }), /key/i);
    for (const id of ['elevenlabs', '__proto__', 'constructor']) await assert.rejects(call('config:setKey', id, 'x'));
    assert.ok(!JSON.parse(conf()).keys.elevenlabs);
    assert.equal((await call('voice:clear')).files, 0);
  } finally { Object.assign(st, keep); delete st.encryptString; delete st.decryptString; }
});

test('an import is read in its own encoding, and a long script becomes a PDF', async () => {
  const f = path.join(root, 'in.txt'), to = path.join(root, 'out.pdf'), big = '<p>' + 'x'.repeat(3e6) + 'é</p>', d = electron.dialog, seen = [];
  fs.writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('café', 'utf16le')])); pick = [f]; assert.deepEqual(await call('file:import'), { name: 'in.txt', ext: 'txt', content: 'café' }); pick = [];
  const proto = BrowserWindow.prototype, keep = { save: d.showSaveDialog, load: proto.loadFile }, left = async () => { await new Promise(r => setTimeout(r, 60)); return fs.readdirSync(data).filter(n => /^print-/.test(n)); };
  d.showSaveDialog = async () => ({ filePath: to }); proto.loadFile = async p => { seen.push(fs.readFileSync(p, 'utf8') === big); }; proto.destroy = () => seen.push('closed');
  Object.defineProperty(proto, 'webContents', { configurable: true, set(v) { Object.defineProperty(this, 'webContents', { value: { ...v, printToPDF: async () => Buffer.from('%PDF') }, writable: true }); } });
  try {
    assert.equal(await call('file:export', { format: 'pdf', name: 'n', content: big }), to); assert.deepEqual(seen, [true, 'closed']); assert.equal(fs.readFileSync(to, 'utf8'), '%PDF'); assert.deepEqual(await left(), [], 'the page it was made from is gone');
    proto.loadFile = async () => { throw new Error('no'); }; await assert.rejects(call('file:export', { format: 'pdf', name: 'n', content: big }), /no/); assert.deepEqual(await left(), [], 'also when it fails');
  } finally { d.showSaveDialog = keep.save; proto.loadFile = keep.load; delete proto.destroy; delete proto.webContents; }
});

test('phrases are kept, one removal takes one, and a file that cannot be read is never overwritten', async () => {
  const f = path.join(data, 'phrases.json'), set = (n, at) => ({ id: 'phrase-' + n, at, kind: 'degrade', level: 5, lines: ['Line ' + n] });
  assert.deepEqual(await call('phrases:list'), []);
  await call('phrases:add', [set('one', 1)]); await call('phrases:add', [set('two', 2), { id: 'x' }, set('one', 9)]);
  assert.deepEqual((await call('phrases:list')).map(s => s.id), ['phrase-two', 'phrase-one']);
  { const l = JSON.parse(fs.readFileSync(f, 'utf8')), odd = [{ id: 'from-a-newer-version', kind: 'newkind', lines: 'other' }, null]; fs.writeFileSync(f, JSON.stringify([...l, ...odd])); await call('phrases:add', [set('three', 3)]); await call('phrases:remove', 'phrase-three');
    assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')).slice(-2), odd, 'what this version does not know is kept as it is'); assert.equal((await call('phrases:list')).length, 2); fs.writeFileSync(f, JSON.stringify(l)); }
  await assert.rejects(call('phrases:add', 'x')); await call('phrases:remove', 'phrase-one'); assert.deepEqual((await call('phrases:list')).map(s => s.id), ['phrase-two']);
  for (const broken of ['[{"id":', '{}', 'null']) {
    fs.writeFileSync(f, broken);
    for (const a of [['phrases:list'], ['phrases:add', [set('new', 3)]], ['phrases:remove', 'phrase-two']]) await assert.rejects(call(...a), /Could not read your phrases/);
    assert.equal(fs.readFileSync(f, 'utf8'), broken); assert.equal(JSON.parse(fs.readFileSync(f + '.bak', 'utf8')).length, 2);
  }
  fs.rmSync(f); await call('phrases:add', [set('new', 3)]); assert.equal((await call('phrases:list')).length, 1, 'control');
});

// Another program on this PC starts Scripty with the address of a local AI server ("quick wiring").
const WIRES = [['ollama', 'SCRIPTY_OLLAMA_URL', 'http://127.0.0.1:51434'], ['lmstudio', 'SCRIPTY_LMSTUDIO_URL', 'http://localhost:51235']];
const onDisk = () => fs.readdirSync(data, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => fs.readFileSync(path.join(f.parentPath, f.name), 'latin1')).join('\n');
const wired = fn => async () => {
  const was = WIRES.map(([, name]) => process.env[name]), keep = answer;
  for (const [, name] of WIRES) delete process.env[name];
  try { await fn(); } finally {
    answer = keep;
    for (const [i, [id, name]] of WIRES.entries()) { if (was[i] === undefined) delete process.env[name]; else process.env[name] = was[i]; await call('config:setProvider', id, { baseUrl: '', model: '' }); await call('config:setKey', id, ''); }
  }
};
/** Every way Scripty reaches a local server: the addresses asked, and whether a key went along. */
async function reach(id) {
  const asked = [], auth = [];
  answer = async (u, o) => { asked.push(u); auth.push(new Headers((o || {}).headers).get('authorization')); return Response.json({ models: [{ name: 'm' }], data: [{ id: 'm' }], message: { content: 'hi' }, choices: [{ message: { content: 'hi' } }] }); };
  await call('ai:stream', { reqId: 'r1', provider: id, model: 'm', messages: [{ role: 'user', content: 'hi' }], params: {} });
  await call('ai:models', id);
  if (id === 'ollama') { await call('lab:catalog', '', false); await call('lab:pull', 'm').catch(noop); }
  return { asked, auth: [...new Set(auth)] };
}
const PATHS = { ollama: ['/api/chat', '/v1/models', '/api/tags', '/api/show', '/api/pull'], lmstudio: ['/v1/chat/completions', '/v1/models'] };
const at = (base, id) => PATHS[id].map(p => base + p);
const down = async id => { answer = async () => { const x = new Error('fetch failed'); x.cause = { code: 'ECONNREFUSED' }; throw x; }; return call('ai:models', id).then(() => '', x => x.message); };

test('quick wiring: every caller uses the address from the environment, and one the user saved wins', wired(async () => {
  for (const [id, name, base] of WIRES) {
    const usual = id === 'ollama' ? 'http://localhost:11434' : 'http://localhost:1234', own = 'http://box.local:9';
    assert.deepEqual((await reach(id)).asked, at(usual, id), 'control: not set');
    for (const v of [base + '/v1', base]) { process.env[name] = v; assert.deepEqual((await reach(id)).asked, at(base, id), v); }
    assert.ok((await down(id)).includes('cannot reach ' + base + '/v1 '), await down(id));
    if (id === 'ollama') assert.match((await call('lab:catalog', '', false)).sources[0].label, /51434/);
    assert.equal((await call('config:get')).providers[id].defaultBaseUrl, base + '/v1', 'the page shows it as what an empty field means');
    for (const v of ['http://192.168.1.5:11434/v1', base + '/', base + '/v1?x', 'http://u:p@127.0.0.1/v1', ' ' + base]) { process.env[name] = v; assert.deepEqual((await reach(id)).asked, at(usual, id), 'ignored: ' + v); }
    assert.ok((await down(id)).includes('cannot reach ' + usual));
    process.env[name] = base + '/v1';
    await call('config:setProvider', id, { baseUrl: own + '/v1' });
    assert.deepEqual((await reach(id)).asked, at(own, id), 'the saved one wins'); assert.ok((await down(id)).includes(own));
    await call('config:setProvider', id, { baseUrl: '' }); assert.deepEqual((await reach(id)).asked, at(base, id), 'and emptied again it does not');
    delete process.env[name];
  }
}));

test('quick wiring: a saved key never goes to an address from the environment', wired(async () => {
  for (const [id, name, base] of WIRES) {
    await call('config:setKey', id, 'local-key-1'); // secret-scan: fake
    assert.ok((await reach(id)).auth.includes('Bearer local-key-1'), 'control: sent as before without one');
    process.env[name] = base; assert.deepEqual((await reach(id)).auth, [null]);
    await call('config:setProvider', id, { baseUrl: 'http://box.local:9/v1' });
    assert.ok((await reach(id)).auth.includes('Bearer local-key-1'), 'control: and to the address the user saved');
    await call('config:setProvider', id, { baseUrl: '' });
  }
}));

test('quick wiring: nothing of it is stored, also when the page posts back all it was shown', wired(async () => {
  for (const [id, name, base] of WIRES) {
    process.env[name] = base + '/v1';
    const shown = (await call('config:get')).providers[id]; assert.ok(JSON.stringify(shown).includes(base) && shown.baseUrl === '', 'control: shown, but not as the saved address');
    const back = await call('config:setProvider', id, shown); assert.equal(back.baseUrl, '');
    await call('config:setProvider', id, { model: 'm', enabled: true }); await call('config:setSettings', (await call('config:get')).settings); await reach(id);
    // A failed run is stored with its script, error and all: both ways there, the window's save and a run that ended after its script was closed.
    const error = await down(id), other = 'Claude: cannot reach https://api.anthropic.com/v1', run = n => ({ id: 'run-' + n, lanes: [{ id: 'l', provider: id, status: 'error', error: error + ' ' + base + '/api/chat' }, null, { error: 5 }, { error: other }] });
    assert.ok(error.includes(base), 'control: the user is told');
    const proj = { id: 'wired-project', title: 't', content: 'x', runs: [run('one')] };
    for (const runs of [undefined, 'x', [null, {}, { lanes: 'x' }], [run('one')]]) assert.equal(await call('projects:save', { ...proj, runs }), true);
    assert.equal(await call('projects:addRun', proj.id, run('two')), true);
    const kept = (await call('projects:load', proj.id)).runs.filter(r => r && r.lanes); assert.equal(kept.length, 2);
    for (const r of kept) { assert.ok(r.lanes[0].error.includes(name) && /cannot reach/.test(r.lanes[0].error), r.lanes[0].error); assert.equal(r.lanes[3].error, other); }
    assert.ok(onDisk().includes('wired-project') && !onDisk().includes(base.slice(7)), 'in no file');
    delete process.env[name];
    const after = (await call('config:get')).providers[id]; assert.ok(!JSON.stringify(after).includes(base.slice(7)) && after.baseUrl === '', 'gone with the variable');
    await call('projects:save', { ...proj, runs: [run('three')] }); assert.ok(onDisk().includes(base.slice(7)), 'control: this would have been found'); await call('projects:delete', proj.id);
  }
}));

test('quick wiring: only for the two local servers, and never in a self-check', wired(async () => {
  for (const [, name, base] of WIRES) process.env[name] = base;
  for (const n of ['SCRIPTY_CUSTOM_URL', 'SCRIPTY_OPENAI_URL', 'undefined']) process.env[n] = 'http://127.0.0.1:51999/v1';
  try {
    const all = (await call('config:get')).providers;
    for (const id of Object.keys(all)) if (!WIRES.some(w => w[0] === id)) assert.ok(!/:51/.test(JSON.stringify(all[id])), id);
    let asked = ''; answer = async u => { asked = u; return Response.json({ data: [] }); };
    await assert.rejects(call('ai:models', 'custom'), /needs a base URL/); assert.equal(asked, '');
    await call('ai:models', 'openai'); assert.equal(asked, 'https://api.openai.com/v1/models');
  } finally { for (const n of ['SCRIPTY_CUSTOM_URL', 'SCRIPTY_OPENAI_URL', 'undefined']) delete process.env[n]; }
  for (const [id, , base] of WIRES) assert.deepEqual((await reach(id)).asked, at(base, id), 'control: a normal run takes it');
  const main = require.resolve('../main.js'), keep = { ...handlers }, setPath = app.setPath; let tmp = '';
  process.argv.push('--smoke'); delete require.cache[main]; app.setPath = (k, p) => { tmp = p; };
  try {
    require(main); assert.throws(ready, /defaultSession/); // the handlers are there before the window, which has no stand-in here
    assert.equal((await call('app:info')).smoke, true);
    for (const [id] of WIRES) { assert.deepEqual((await reach(id)).asked, at(id === 'ollama' ? 'http://localhost:11434' : 'http://localhost:1234', id)); assert.ok(!/:51/.test(JSON.stringify((await call('config:get')).providers[id]))); }
  } finally { process.argv.pop(); app.setPath = setPath; for (const k of Object.keys(handlers)) delete handlers[k]; Object.assign(handlers, keep); if (/scripty-smoke-/.test(tmp)) fs.rmSync(tmp, { recursive: true, force: true }); }
}));

/** main.js once more, as a start of its own: `argv` are its arguments. The handlers of before are put back afterwards. */
async function startAgain({ argv = [], lock = true, open = true }, fn) {
  const main = require.resolve('../main.js'), keep = { ...handlers }, was = { on: app.on, quit: app.quit, lock: app.requestSingleInstanceLock }, on = {}, seen = { quits: 0, on };
  process.argv.push(...argv); delete require.cache[main]; ready = null;
  Object.assign(app, { on: (ev, f) => { on[ev] = f; }, quit: () => { seen.quits++; }, requestSingleInstanceLock: () => { seen.asked = true; return lock; } });
  try { require(main); seen.opens = !!ready; if (ready && open) ready(); await fn(seen); }
  finally { process.argv.splice(process.argv.length - argv.length, argv.length); Object.assign(app, { on: was.on, quit: was.quit, requestSingleInstanceLock: was.lock }); for (const k of Object.keys(handlers)) delete handlers[k]; Object.assign(handlers, keep); }
}
const withEnv = (vars, fn) => async () => {
  const was = Object.fromEntries(Object.keys(vars).map(k => [k, process.env[k]])), put = o => { for (const [k, v] of Object.entries(o)) if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  put(vars); try { await fn(); } finally { put(was); }
};

test('the AI chosen by the program that started Scripty is told to the window, checked, and never stored', withEnv({ SCRIPTY_AI_PROVIDER: undefined, SCRIPTY_AI_MODEL: undefined }, async () => {
  const writer = async (p, m) => { for (const [k, v] of [['SCRIPTY_AI_PROVIDER', p], ['SCRIPTY_AI_MODEL', m]]) if (v === undefined) delete process.env[k]; else process.env[k] = v; return (await call('config:get')).writer; };
  assert.equal(await writer(), null, 'not set: nothing changes');
  for (const [p, m] of [['ollama', 'qwen3:8b'], ['lmstudio', 'qwen/qwen3-8b@q4_k_m'], ['ollama', 'hf.co/a-b/C_d-GGUF:Q4_K_M'], ['anthropic', 'claude-opus-5-5']]) assert.deepEqual(await writer(p, m), { provider: p, model: m });
  assert.deepEqual(await writer('ollama'), { provider: 'ollama', model: '' }, 'no model: the one saved for that provider');
  for (const p of ['', 'Ollama', 'nope', 'constructor', '__proto__', ' ollama', 'elevenlabs']) assert.equal(await writer(p, 'm'), null, JSON.stringify(p));
  assert.equal(await writer(undefined, 'm'), null, 'a model alone says nothing');
  for (const m of ['', ' ', 'a b', '-x', '"><b>', 'm\n', '../x y', 'x'.repeat(201)]) assert.deepEqual(await writer('ollama', m), { provider: 'ollama', model: '' }, 'no such model name: ' + JSON.stringify(m));
  const own = { mode: 'room', single: { provider: 'gemini', model: 'mine' } };
  await call('config:setSettings', { engine: own });
  await writer('ollama', 'from-outside:1');
  const cfg = await call('config:get'); assert.deepEqual(cfg.settings.engine, own); assert.equal(cfg.writer.model, 'from-outside:1', 'control');
  await call('config:setSettings', cfg.settings); await call('config:setProvider', 'ollama', { enabled: true });
  assert.ok(!onDisk().includes('from-outside')); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8')).settings.engine, own, 'the user\'s own choice is what is kept');
  await call('config:setSettings', { engine: undefined });
}));

test('a second start with --quit closes the running Scripty as its own quit does, and never opens one', async () => {
  await startAgain({ open: false }, ({ on, quits }) => {
    assert.equal(quits, 0);
    let quit = 0; app.quit = () => { quit++; };
    on['second-instance']({}, ['Scripty.exe', '.', '--quit'], ''); assert.equal(quit, 1);
    on['second-instance']({}, ['Scripty.exe', '.'], ''); on['second-instance']({}, ['Scripty.exe', '--quitter'], ''); assert.equal(quit, 1, 'control: any other start does not');
  });
  await startAgain({ argv: ['--quit'], open: false }, s => assert.deepEqual([s.asked, s.quits, s.opens], [true, 1, false], 'none was running: this one ends at once'));
  await startAgain({ argv: ['--quit'], lock: false, open: false }, s => assert.deepEqual([s.asked, s.quits, s.opens], [true, 1, false], 'one was running'));
});

test('closing never loses writing: the window goes once its text is saved, or when a person says so', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const Plain = electron.BrowserWindow, settle = () => new Promise(r => setImmediate(r)); let seen, page, crashed, gone, reply, stops;
  electron.BrowserWindow = class extends Plain {
    constructor() { super(); Object.assign(this.webContents, { isCrashed: () => crashed, once: (ev, f) => { if (ev === 'render-process-gone') gone = f; }, executeJavaScript: () => { seen.push('save'); return new Promise((yes, no) => { page = { yes, no }; }); } }); }
    isDestroyed() { return seen.includes('destroy'); } isMinimized() { return false; } minimize() { seen.push('minimize'); } destroy() { seen.push('destroy'); }
  };
  electron.dialog.showMessageBox = (w, o) => { seen.push('ask'); return new Promise(r => { reply = i => r({ response: i }); o.signal.addEventListener('abort', () => reply(o.cancelId)); }); };
  const close = async () => { let kept = false; events['win:close']({ preventDefault: () => { kept = true; } }); assert.ok(kept, 'never closed by the event itself'); await settle(); };
  const run = fn => { seen = []; crashed = false; stops = 0; return startAgain({}, async ({ on }) => { const stop = remote.stop; remote.stop = () => { stops++; return stop(); }; await fn(async () => { on['before-quit'](); await close(); }, on); }); };
  try {
    await run(async quit => {
      await close(); assert.deepEqual(seen, ['minimize'], 'control: X alone minimizes');
      await quit(); await quit(); assert.deepEqual(seen, ['minimize', 'save'], 'a second --quit while it saves changes nothing');
      page.yes(true); await settle(); assert.deepEqual(seen, ['minimize', 'save', 'destroy']);
    });
    await run(async (quit, on) => {
      await quit(); page.yes(false); await settle(); assert.deepEqual(seen, ['save', 'ask'], 'not saved: it stays, and says so');
      t.mock.timers.tick(60000); await settle(); assert.deepEqual(seen, ['save', 'ask'], 'also when nobody answers');
      reply(0); await settle(); assert.equal(stops, 0, 'kept open: the Remote still works');
      await close(); assert.deepEqual(seen, ['save', 'ask', 'minimize'], 'and X minimizes again');
      await quit(); page.no(new Error('x')); await settle(); reply(1); await settle(); assert.deepEqual(seen.slice(3), ['save', 'ask', 'destroy'], 'closed without saving only by that button');
      on['will-quit'](); assert.equal(stops, 1);
    });
    await run(async quit => {
      await quit(); t.mock.timers.tick(2500); await settle(); assert.deepEqual(seen, ['save', 'ask'], 'busy: not forced shut');
      page.yes(true); await settle(); assert.deepEqual(seen, ['save', 'ask', 'destroy'], 'saved after all: the question goes away and it closes');
    });
    await run(async quit => { await quit(); gone(); await settle(); assert.deepEqual(seen, ['save', 'destroy'], 'the page crashed: nothing left to save'); });
    await run(async quit => { crashed = true; await quit(); assert.deepEqual(seen, ['destroy']); });
  } finally { electron.BrowserWindow = Plain; delete electron.dialog.showMessageBox; }
});

test('the logins file says states only, at the start and after each change, and only when asked for', withEnv({ DENWRIGHT_LOGINS: undefined, OPENAI_API_KEY: 'env-key-5678', ELEVENLABS_API_KEY: undefined }, async () => { // secret-scan: fake
  const dir = path.join(root, 'told'), file = path.join(dir, 'logins.json'), cfg = path.join(data, 'config.json'), before = fs.readFileSync(cfg, 'utf8'), s = electron.safeStorage, was = { ...s };
  Object.assign(s, { isEncryptionAvailable: () => true, encryptString: t => Buffer.from('E' + t), decryptString: b => b.toString().slice(1) });
  const enc = t => ({ enc: true, data: Buffer.from('E' + t).toString('base64') }), state = () => { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return Object.fromEntries(Object.entries(j.logins).map(([k, v]) => [k, v.state])); };
  fs.mkdirSync(dir);
  fs.writeFileSync(cfg, JSON.stringify({ keys: { gemini: enc('gem-key-1234') }, remote: { chatgpt: { client: 'oaiapp_x', email: 'me@example.test', plan: true, tokens: enc(JSON.stringify({ access: 'acc-1', refresh: 'ref-1', exp: Date.now() + 9e6 })) } } }));
  try {
    await startAgain({}, async () => { await call('config:setSettings', {}); assert.deepEqual(fs.readdirSync(dir), [], 'not asked for: nothing written'); });
    process.env.DENWRIGHT_LOGINS = file;
    await startAgain({}, async () => {
      const j = JSON.parse(fs.readFileSync(file, 'utf8')); assert.deepEqual([j.v, Object.keys(j)], [1, ['v', 'at', 'logins']]); assert.ok(Math.abs(Date.parse(j.at) - Date.now()) < 60000 && /Z$/.test(j.at));
      assert.deepEqual(state(), { anthropic: 'none', openai: 'none', gemini: 'saved', openrouter: 'none', groq: 'none', mistral: 'none', deepseek: 'none', xai: 'none', together: 'none', elevenlabs: 'none', chatgpt: 'saved' }, 'a key from the environment is not Scripty\'s own');
      const same = fs.readFileSync(file, 'utf8'); await new Promise(r => setTimeout(r, 5)); await call('config:setSettings', {}); assert.equal(fs.readFileSync(file, 'utf8'), same, 'nothing changed: not written again');
      await call('config:setKey', 'anthropic', 'ant-key-9999'); await call('voice:setKey', 'eleven-key-1'); assert.deepEqual([state().anthropic, state().elevenlabs], ['saved', 'saved']); // secret-scan: fake
      await call('config:setKey', 'anthropic', ''); await call('voice:setKey', ''); assert.deepEqual([state().anthropic, state().elevenlabs], ['none', 'none']);
      const text = fs.readFileSync(file, 'utf8'); for (const x of ['gem-key', 'env-key', 'ant-key', 'eleven-key', 'me@example', 'acc-1', 'ref-1', 'oaiapp']) assert.ok(!text.includes(x), x);
      for (const l of Object.values(JSON.parse(text).logins)) assert.deepEqual(Object.keys(l), ['state']);
      answer = async () => new Response(''); await call('plan:signOut'); assert.equal(state().chatgpt, 'none');
      assert.deepEqual(fs.readdirSync(dir), ['logins.json'], 'no half-written file is left');
      // a place that cannot be written, or is not a full path, changes nothing for the user
      for (const bad of [path.join(file, 'x.json'), dir, 'logins-here.json']) { process.env.DENWRIGHT_LOGINS = bad; assert.equal((await call('config:setKey', 'groq', 'groq-key-1')).keyStatus, 'saved', bad); await call('config:setKey', 'groq', ''); } // secret-scan: fake
      assert.ok(!fs.existsSync('logins-here.json'));
      process.env.DENWRIGHT_LOGINS = file; fs.rmSync(file); await call('config:setKey', 'xai', 'xai-key-1'); assert.equal(state().xai, 'saved', 'and it is told again as soon as it can be'); // secret-scan: fake
    });
    fs.rmSync(file); process.argv.push('--smoke'); const setPath = app.setPath; let tmp = ''; app.setPath = (k, p) => { tmp = p; };
    try { await startAgain({ open: false }, async () => { assert.throws(ready, /defaultSession/); await call('config:setSettings', {}); assert.ok(!fs.existsSync(file), 'a self-check tells nothing'); }); } finally { process.argv.splice(process.argv.indexOf('--smoke'), 1); app.setPath = setPath; if (/scripty-smoke-/.test(tmp)) fs.rmSync(tmp, { recursive: true, force: true }); }
  } finally { Object.assign(s, was); fs.writeFileSync(cfg, before); fs.rmSync(dir, { recursive: true, force: true }); }
}));
