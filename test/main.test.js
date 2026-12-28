/* The main process's sound handlers, run for real with Electron stubbed: what may be read, written, moved and kept. No network. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const path = require('path');
const fs = require('fs');
const os = require('os');
const W = require('../src/core/wav.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-main-')), data = path.join(root, 'data'), sfx = path.join(data, 'sfx');
process.env.DENWRIGHT_TETHER_DIR = path.join(root, 'tether'); // never the real one of this PC
fs.mkdirSync(sfx, { recursive: true });
const handlers = {}, noop = () => {}, events = {}, log = [];
let ready, pick = [];
const on = name => (ev, f) => { events[name + ':' + ev] = f; };
const app = { setPath: noop, setName: noop, setAppUserModelId: noop, getPath: () => data, getVersion: () => '0', isPackaged: false, requestSingleInstanceLock: () => true, on: noop, quit: noop, exit: noop, whenReady: () => ({ then: f => { ready = f; } }) };
const wins = []; // every window made, the newest last
class BrowserWindow { constructor() { wins.push(this); this.webContents = { on: on('wc'), once: noop, setWindowOpenHandler: noop, send: noop }; } loadFile() {} on(ev, f) { on('win')(ev, f); } isDestroyed() { return false; } minimize() {} }
let blockers = new Set(), nextBlocker = 0;
const electron = { app, BrowserWindow, ipcMain: { handle: (c, f) => { handlers[c] = f; }, on: on('ipc') }, dialog: { showOpenDialog: async () => ({ canceled: !pick.length, filePaths: pick }) }, shell: {}, nativeTheme: {},
  Menu: { setApplicationMenu: noop }, globalShortcut: { unregisterAll: noop }, safeStorage: { isEncryptionAvailable: () => false },
  powerSaveBlocker: { start: () => { blockers.add(++nextBlocker); return nextBlocker; }, stop: id => blockers.delete(id) } };
const load = Module._load, realExists = fs.existsSync, repo = path.join(__dirname, '..');
let remoteOpts = null; const drawn = []; // every QR picture made
Module._load = function (id, ...a) { return id === 'electron' ? electron : id === 'qrcode' ? { toDataURL: async text => { drawn.push(text); return 'data:' + text; } } : id === './src/core/remote.js' ? { ...load.call(this, id, ...a), createRemote: o => { remoteOpts = o; return require('../src/core/remote.js').createRemote(o); } } : load.call(this, id, ...a); };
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
  const r = await call('hotkeys:set', { next: 'F9', source: 'F7', replay: 'F8', stop: 'F10', aivoice: 'F6', music: 'F5', follow: 'F4', global: true });
  assert.deepEqual([keys.sort(), r.failed], [['F10', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9'], ['F8']]);
  keys.length = 0; await call('hotkeys:set', { next: 'F9', source: '', global: true }); assert.deepEqual(keys, ['F9'], 'an unset key is skipped');
});

test('reading keeps the screen on only while reading, whatever happens to the window', async () => {
  for (const end of [() => call('win:reading', false), () => events['wc:render-process-gone'](), () => events['wc:did-start-loading'](), () => events['win:closed']()]) {
    await call('win:reading', true); assert.equal(log.at(-1), false, 'reading: timers stay exact behind other windows');
    await call('win:reading', 'yes');
    assert.equal(blockers.size, 1, 'one blocker however often it is asked for');
    await end();
    assert.equal(blockers.size, 0, String(end));
  }
  assert.ok(log.every(v => typeof v === 'boolean'));
  await call('win:reading', true); await call('win:reading', false); assert.equal(log.at(-1), true, 'and after it the window may rest again');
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
  const proto = BrowserWindow.prototype, keep = { save: d.showSaveDialog, load: proto.loadFile }, left = async () => { const now = () => fs.readdirSync(data).filter(n => /^print-/.test(n)); for (const t = Date.now(); now().length && Date.now() - t < 5000;) await new Promise(r => setTimeout(r, 10)); return now(); };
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
test('the project list reads a project file again only when it changed', async () => {
  const dir = path.join(data, 'projects'), file = id => path.join(dir, id + '.json');
  const put = (id, title, content) => call('projects:save', { id, title, content, updatedAt: Date.now(), brief: { type: 'asmr' } });
  const age = id => { const t = new Date(Date.now() - 60000); fs.utimesSync(file(id), t, t); };
  await put('list-one-0001', 'One', 'a b c'); await put('list-two-0002', 'Two', 'd e'); age('list-one-0001'); age('list-two-0002');
  const realRead = fs.readFileSync; let reads = 0;
  fs.readFileSync = (p, ...a) => { if (String(p).startsWith(dir)) reads++; return realRead(p, ...a); };
  try {
    const first = await call('projects:list');
    assert.deepEqual(first.filter(p => /^list-/.test(p.id)).map(p => [p.title, p.words]).sort(), [['One', 3], ['Two', 2]]);
    reads = 0; await call('projects:list'); assert.equal(reads, 0, 'nothing changed, nothing read');
    await put('list-two-0002', 'Two, longer', 'd e f g');
    reads = 0; const again = await call('projects:list');
    assert.equal(reads, 1, 'only the changed one is read');
    assert.deepEqual(again.find(p => p.id === 'list-two-0002').words, 4);
    await put('list-two-0002', 'Two, LONGER', 'd e f g'); // the same size, perhaps within the same clock tick: one just written is never taken from the cache
    assert.equal((await call('projects:list')).find(p => p.id === 'list-two-0002').title, 'Two, LONGER');
    fs.writeFileSync(file('list-one-0001'), JSON.stringify({ id: 'list-one-0001', title: 'Edited by hand', content: 'x', updatedAt: 5 })); // the same size is possible: the time differs
    assert.equal((await call('projects:list')).find(p => p.id === 'list-one-0001').title, 'Edited by hand');
    await call('projects:delete', 'list-one-0001');
    assert.ok(!(await call('projects:list')).some(p => p.id === 'list-one-0001'), 'a deleted one is gone');
    fs.writeFileSync(file('list-bad-0003'), '{ broken');
    assert.ok(!(await call('projects:list')).some(p => p.id === 'list-bad-0003'), 'and a broken file is left out, as before');
    // held by another program at that moment: missing once, not for the rest of the session. A copy made by hand is no second row for the original
    age('list-two-0002'); fs.writeFileSync(path.join(dir, 'list-two-0002 - Copy.json'), fs.readFileSync(file('list-two-0002')));
    const counted = fs.readFileSync; fs.readFileSync = (p, ...a) => { if (String(p) === file('list-two-0002')) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return counted(p, ...a); };
    fs.utimesSync(file('list-two-0002'), new Date(Date.now() - 90000), new Date(Date.now() - 90000)); // changed: it has to be read
    const two = async () => (await call('projects:list')).filter(p => p.id === 'list-two-0002').length;
    assert.equal(await two(), 0, 'control: it could not be read'); fs.readFileSync = counted;
    assert.equal(await two(), 1, 'back as soon as it can be read, and listed once');
  } finally { fs.readFileSync = realRead; for (const id of ['list-one-0001', 'list-two-0002', 'list-bad-0003', 'list-two-0002 - Copy']) fs.rmSync(file(id), { force: true }); }
});

const until = async f => { for (const t = Date.now(); Date.now() - t < 5000; await new Promise(r => setImmediate(r))) if (await f()) return; assert.fail('waited too long for ' + f); };
/** Scripty started again, in a data folder of its own. Afterwards the first one's handlers are back. */
async function restarted(files, use) {
  const dir = fs.mkdtempSync(path.join(root, 'again-')), keep = { handlers: { ...handlers }, events: { ...events }, getPath: app.getPath, opts: remoteOpts };
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
  app.getPath = () => dir; delete require.cache[require.resolve('../main.js')];
  try { require('../main.js'); ready(); return await use(dir, wins.at(-1)); }
  finally { app.getPath = keep.getPath; Object.assign(handlers, keep.handlers); Object.assign(events, keep.events); remoteOpts = keep.opts; fs.rmSync(dir, { recursive: true, force: true }); }
}

test('settings that cannot be read are kept beside the new ones, and the user is told', async t => {
  const told = [], real = fs.readFileSync; electron.dialog.showMessageBox = async (w, o) => { told.push(o.message); return { response: 0 }; };
  t.after(() => { delete electron.dialog.showMessageBox; fs.readFileSync = real; });
  const good = JSON.stringify({ settings: { theme: 'light' }, keys: { openai: { enc: false, data: Buffer.from('old').toString('base64') } } });
  const side = (dir, name) => fs.readdirSync(dir).filter(f => f.startsWith(name + '.bad-')).map(f => fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const bytes of [good.slice(0, -1), 'null', '[]', '']) await restarted({ 'config.json': bytes, 'lab.json': bytes }, async dir => {
    assert.deepEqual([told.splice(0).length, side(dir, 'config.json')], [1, []], 'told, and nothing written yet');
    assert.equal((await call('config:get')).settings.theme, 'dark', 'it starts all the same');
    await call('config:setSettings', { editorSize: 20 }); await call('config:setSettings', { editorSize: 21 });
    assert.deepEqual(side(dir, 'config.json'), [bytes], 'what was there still exists, once'); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).settings.editorSize, 21);
    assert.deepEqual(await call('lab:get'), {}); await call('lab:set', { name: 'x' }); assert.deepEqual([side(dir, 'lab.json'), (await call('lab:get')).name], [[bytes], 'x']);
  });
  await restarted({}, async dir => { await call('config:setSettings', { editorSize: 20 }); assert.deepEqual([told.length, side(dir, 'config.json')], [0, []], 'control: a first start is no fault'); });
  let busy = 3; fs.readFileSync = (p, ...a) => { if (String(p).endsWith('config.json') && busy && busy--) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return real(p, ...a); };
  await restarted({ 'config.json': good }, async () => { assert.deepEqual([busy, told.length, (await call('config:get')).settings.theme], [0, 0, 'light'], 'held for a moment by another program: read a moment later'); });
});

test('closing after a save that failed asks first; a window that does not answer still closes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); t.after(() => { delete electron.dialog.showMessageBox; });
  const no = async () => false;
  for (const [what, flush, response, closed, asks] of [['not saved, keep open', no, 0, 0, 1], ['not saved, quit anyway', no, 1, 1, 1], ['saved', async () => true, 0, 1, 0], ['no page', async () => undefined, 0, 1, 0], ['a broken page', async () => { throw new Error('x'); }, 0, 1, 0]]) await restarted({}, async (dir, w) => {
    let gone = 0, back = 0; const asked = [], close = () => events['win:close']({ preventDefault: noop });
    Object.assign(w, { isMinimized: () => true, restore: () => { back++; }, destroy: () => { gone++; } }); w.webContents.executeJavaScript = flush;
    electron.dialog.showMessageBox = async (x, o) => { asked.push(o); return { response }; };
    close(); await until(() => gone || asked.length); await until(() => gone === closed);
    t.mock.timers.tick(3000); assert.deepEqual([gone > 0, asked.length, back], [!!closed, asks, asks], what);
    if (asks) { assert.deepEqual([asked[0].defaultId, asked[0].cancelId, asked[0].buttons[1]], [0, 0, 'Quit anyway']); close(); await until(() => asked.length === 2); } // and it can be tried again
  });
});

test('a window whose page crashed is loaded again, once', async t => {
  t.after(() => { delete electron.dialog.showMessageBox; });
  await restarted({}, async (dir, w) => {
    let loads = 0, gone = 0, asked = 0; w.webContents.reload = () => { loads++; }; w.destroy = () => { gone++; };
    electron.dialog.showMessageBox = async () => { asked++; return { response: 1 }; };
    const die = reason => events['wc:render-process-gone']({}, { reason });
    die('clean-exit'); die('crashed'); await until(() => loads); assert.deepEqual([loads, asked], [1, 0]);
    die('oom'); await until(() => gone); assert.deepEqual([loads, asked], [1, 1], 'again at once: the user is asked');
  });
});

test('what is saved is on the disk before it takes the place of the old file', async t => {
  setLib([]); const real = fs.writeFileSync, seen = []; t.after(() => { fs.writeFileSync = real; fs.rmSync(path.join(data, 'projects', 'flush-one-01.json'), { force: true }); });
  fs.writeFileSync = (p, d, o) => { seen.push([path.extname(String(p)), !!(o && o.flush)]); return real(p, d, o); };
  await call('projects:save', { id: 'flush-one-01', content: 'x' }); await call('takes:store', wav(), { pool: 'door' });
  assert.deepEqual(seen, [['.tmp', true], ['.tmp', true], ['.tmp', true]], 'the script, the sound, the library');
});

test('a sound library that cannot be read is an error and is never written over', async t => {
  const f = path.join(sfx, 'library.json'), a = path.join(root, 'New.mp3'), clip = '00000000-0000-4000-8000-0000000000c1'; t.after(() => { pick = []; fs.rmSync(a, { force: true }); fs.rmSync(f + '.bak', { force: true }); setLib([]); });
  fs.writeFileSync(a, 'AAA'); pick = [a]; const [{ token }] = await call('sfx:pick');
  answer = async () => Response.json({ results: [{ id: clip, title: 'Clip', url: 'https://cdn.freesound.org/previews/1/2-hq.mp3', creator: 'Ann', license: 'by', license_version: '4.0', license_url: 'https://creativecommons.org/licenses/by/4.0/', foreign_landing_url: 'https://freesound.org/s/2', duration: 1500, filetype: 'mp3', tags: [] }] });
  await call('clips:search', 'clip', 'sfx', {});
  const every = [['sfx:list'], ['sfx:read', 'lib-one-01'], ['sfx:save', token, wav()], ['sfx:replace', 'lib-one-01', wav()], ['sfx:addGenerated', { name: 'x', layers: [{}] }, 'x'], ['clips:add', clip, wav(), 'x'], ['takes:store', wav(), { pool: 'door' }], ['takes:keep', ['lib-one-01']], ['sfx:update', { id: 'lib-one-01', name: 'y' }], ['sfx:remove', 'lib-one-01']];
  for (const broken of ['[{"id":"lib-one-01","file":"x.wav","keywords":[]},]', '{}', '']) {
    fs.writeFileSync(f, broken); const before = fs.readdirSync(sfx).sort();
    for (const [ch, ...args] of every) await assert.rejects(call(ch, ...args), /Could not read your sound library/, ch);
    assert.equal(fs.readFileSync(f, 'utf8'), broken); assert.deepEqual(fs.readdirSync(sfx).sort(), before, 'and no sound is left behind that nothing lists');
  }
  fs.rmSync(f); assert.deepEqual(await call('sfx:list'), [], 'none yet is an empty library');
  assert.equal((await call('sfx:save', token, wav())).length, 1, 'control'); await call('sfx:addGenerated', { name: 'x', layers: [{}] }, 'x'); assert.equal(JSON.parse(fs.readFileSync(f + '.bak', 'utf8')).length, 1, 'the one before is kept');
});

test('offering the sounds of a script reads the library once, however many there are', async t => {
  const ids = Array.from({ length: 50 }, (_, i) => 'offer-sound-' + i), real = fs.readFileSync; let reads = 0; t.after(() => { fs.readFileSync = real; setLib([]); });
  setLib(ids.map(id => ({ id, name: id, file: id + '.wav', keywords: [] }))); const offer = () => { reads = 0; events['ipc:route:offer'](e, ids); return reads; };
  fs.readFileSync = (p, ...a) => { if (String(p).endsWith('library.json')) reads++; return real(p, ...a); };
  assert.equal(offer(), 1); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); assert.equal(offer(), 1, 'and it is looked up again the next time');
});

test('a script that cannot be read is an error, and a late sound changes only its own cue', async t => {
  const id = 'late-clip-01', f = path.join(data, 'projects', id + '.json'), disk = () => JSON.parse(fs.readFileSync(f, 'utf8')); t.after(() => fs.rmSync(f, { force: true }));
  assert.equal(await call('projects:load', id), null, 'none there'); assert.equal(await call('projects:setOverride', id, 'rain', 's1'), false); assert.ok(!fs.existsSync(f), 'a deleted script stays deleted');
  const p = { id, title: 'T', content: 'NEWER', updatedAt: 5, snapshots: [{ id: 'x' }], sfxOverrides: { knock: 's0' } }; await call('projects:save', p);
  assert.equal(await call('projects:setOverride', id, 'rain', 's1'), true); assert.deepEqual(disk(), { ...p, sfxOverrides: { knock: 's0', rain: 's1' } });
  assert.equal(await call('projects:setOverride', id, 'knock', null), true); assert.deepEqual(disk().sfxOverrides, { rain: 's1' });
  for (const bad of [['../config', 'a', 'b'], [id, 5, 'b'], [id, 'a', {}], [id, 'a']]) await assert.rejects(call('projects:setOverride', ...bad)); assert.deepEqual(disk().sfxOverrides, { rain: 's1' });
  for (const broken of ['{"id":', 'null', '[]']) { fs.writeFileSync(f, broken); for (const a of [['projects:load', id], ['projects:setOverride', id, 'a', 'b']]) await assert.rejects(call(...a), /Could not read this script/); assert.equal(fs.readFileSync(f, 'utf8'), broken); }
});

test('only what Scripty itself wrote is shown in its folder', async t => {
  const to = path.join(root, 'out.txt'), shown = [], d = electron.dialog, save = d.showSaveDialog; t.after(() => { d.showSaveDialog = save; delete electron.shell.showItemInFolder; fs.rmSync(to, { force: true }); });
  electron.shell.showItemInFolder = p => shown.push(p); d.showSaveDialog = async () => ({ filePath: to }); fs.writeFileSync(to, 'x');
  for (const p of [to, path.join(data, 'config.json'), '\\\\server\\share', null, {}]) await call('file:reveal', p); assert.deepEqual(shown, []);
  await call('file:reveal', await call('file:export', { format: 'txt', name: 'n', content: 'hello' })); assert.deepEqual(shown, [to]);
});

/** Runs with exactly these keys in the environment. */
function withKeys(t, keys) {
  const names = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'], was = names.map(n => process.env[n]); t.after(() => names.forEach((n, i) => { if (was[i] === undefined) delete process.env[n]; else process.env[n] = was[i]; }));
  for (const n of names) { if (keys[n]) process.env[n] = keys[n]; else delete process.env[n]; }
}
let asked = 0;
const ask = (provider, o = {}) => call('ai:stream', { reqId: 'r' + ++asked, provider, model: 'm', messages: [{ role: 'user', content: 'x' }], params: {}, ...o });
const stream = (...l) => new Response(l.map(x => 'data: ' + (typeof x === 'string' ? x : JSON.stringify(x)) + '\n\n').join(''), { headers: { 'content-type': 'text/event-stream' } });

test('a provider key is encrypted or refused, and one that can no longer be read is not shown as saved', async t => {
  withKeys(t, {}); const st = electron.safeStorage, keep = { ...st }, KEY = 'provider-key-9', conf = () => fs.readFileSync(path.join(data, 'config.json'), 'utf8'); // secret-scan: fake
  t.after(async () => { await call('config:setKey', 'openai', ''); delete st.encryptString; delete st.decryptString; Object.assign(st, keep); });
  await call('config:setSettings', {});
  await assert.rejects(call('config:setKey', 'openai', KEY), /encrypt/); assert.ok(!conf().includes(KEY) && !conf().includes(Buffer.from(KEY).toString('base64')));
  assert.equal((await call('config:setKey', 'openai', '')).keyStatus, 'none', 'removing one always works');
  st.isEncryptionAvailable = () => true; st.encryptString = s => Buffer.from([...s].reverse().join('')); st.decryptString = b => [...b.toString()].reverse().join('');
  const saved = await call('config:setKey', 'openai', KEY); assert.deepEqual([saved.keyStatus, saved.ready], ['saved', true]);
  st.decryptString = () => { throw new Error('another account'); };
  const { openai } = (await call('config:get')).providers; assert.deepEqual([openai.keyStatus, openai.ready], ['none', false]);
});

test('AI requests: a vendor cannot send the key elsewhere, and a model on this PC gets the time it needs', async t => {
  withKeys(t, { ANTHROPIC_API_KEY: 'env-key-1', OPENAI_API_KEY: 'env-key-2' }); const seen = []; // secret-scan: fake
  answer = async (u, o) => { seen.push(o); return u.endsWith('/models') || u.includes('/models?') ? Response.json({ data: [{ id: 'm' }] }) : u.endsWith('/api/chat') ? new Response('{"message":{"content":"Hi"},"done":true}\n') : stream({ type: 'message_stop' }, { choices: [{ finish_reason: 'stop' }] }); };
  for (const id of ['anthropic', 'openai']) { await ask(id); await call('ai:models', id); }
  assert.equal(seen.length, 4); assert.ok(seen.every(o => o.redirect === 'error' && !o.dispatcher));
  seen.length = 0; assert.equal((await ask('ollama')).text, 'Hi'); await ask('custom', { baseUrl: 'http://127.0.0.1:9/v1' }); await call('ai:models', 'ollama');
  assert.ok(seen.length === 3 && seen.every(o => o.redirect === undefined), 'a server the user chose may redirect');
  assert.ok(seen[0].dispatcher && seen[0].dispatcher.constructor.name === 'Agent' && seen[1].dispatcher === seen[0].dispatcher, 'no five minute limit');
  for (const code of ['UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']) { answer = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code } }); }; await assert.rejects(ask('openai'), /5 minutes/); }
});

test('AI errors say what the vendor said, and never the key', async t => {
  withKeys(t, { ANTHROPIC_API_KEY: 'env-key-1\nsecond-line', OPENAI_API_KEY: 'env-key-2' }); let sent = 0; // secret-scan: fake
  answer = async () => { sent++; return Response.json({ error: { message: 'no credits for env-key-2' } }, { status: 403 }); };
  await assert.rejects(ask('openai'), x => /no credits for \[key\]/.test(x.message) && !/rejected|env-key/.test(x.message)); assert.equal(sent, 1);
  answer = async () => { sent++; return Response.json({ error: { message: 'bad' } }, { status: 401 }); }; await assert.rejects(ask('openai'), /key was rejected/);
  sent = 0; for (const go of [() => ask('anthropic'), () => call('ai:models', 'anthropic')]) await assert.rejects(go(), x => /cannot be part of a key/.test(x.message) && !/env-key|second-line/.test(x.message)); assert.equal(sent, 0, 'and nothing was sent');
});

test('a reply that just stops is told apart from a finished one, and Stop is never an error', async t => {
  withKeys(t, { OPENAI_API_KEY: 'env-key-2' }); const half = { choices: [{ delta: { content: 'Half' } }] }; // secret-scan: fake
  answer = async () => stream(half); assert.deepEqual([(await ask('openai')).text, (await ask('openai')).stop], ['Half', 'cut']);
  for (const end of ['[DONE]', { choices: [{ delta: {}, finish_reason: 'stop' }] }]) { answer = async () => stream(half, end); assert.notEqual((await ask('openai')).stop, 'cut'); }
  answer = async () => stream(half, { choices: [{ delta: {}, finish_reason: 'length' }] }); assert.equal((await ask('openai')).stop, 'length');
  let waiting = false; // a server that ignores streaming, stopped while its answer is on the way
  answer = async (u, o) => new Response(new ReadableStream({ pull(c) { waiting = true; return new Promise(r => o.signal.addEventListener('abort', () => { c.error(o.signal.reason); r(); })); } }, { highWaterMark: 0 }), { headers: { 'content-type': 'application/json' } });
  const r = ask('custom', { reqId: 'stop-me', baseUrl: 'http://127.0.0.1:9/v1' }); await until(() => waiting); assert.equal(await call('ai:cancel', 'stop-me'), true);
  assert.deepEqual(await r, { text: '', cancelled: true });
});

test('the QR pictures are made again only when what they say has changed', async () => {
  const real = os.networkInterfaces, port = await new Promise(r => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  os.networkInterfaces = () => ({ Ethernet: [{ family: 'IPv4', internal: false, address: '192.168.7.7', netmask: '255.255.255.0' }] });
  try {
    await call('remote:port', port); drawn.length = 0; const a = await call('remote:enable', true); assert.deepEqual([a.error, a.qrs.length], ['', 1]);
    const n = drawn.length; assert.equal(n, 1 + a.apkQrs.length); assert.deepEqual((await call('remote:status')).qrs, a.qrs); assert.equal(drawn.length, n, 'nothing changed, nothing drawn');
    const b = await call('remote:newCode'); assert.notDeepEqual(b.qrs, a.qrs, 'a new code is a new picture'); assert.equal(drawn.length, n + 1, 'and only that one');
  } finally { await call('remote:enable', false); os.networkInterfaces = real; }
});
