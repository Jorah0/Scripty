/* AI apps: the real server over HTTP, the real bridge as a child process, the extension file read by an independent unzip. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { createAiApps, KINDS, TOOLS, MODERN, LEGACY } = require('../src/core/aiapps.js');
const K = require('../src/core/scriptkit.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-apps-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const SAFE = /^[a-z0-9-]{6,64}$/;
function setup(over = {}) {
  const saved = {}, files = new Map(), asked = [], win = { open: null, content: '', title: 'Open one', runs: [], busy: false };
  const proj = (id, o = {}) => { const p = { id, title: 'T ' + id, content: 'one two three', runs: [], snapshots: [], brief: { type: 'asmr' }, updatedAt: 5, ...o }; files.set(id, JSON.stringify(p)); return p; };
  const apps = createAiApps({
    load: () => saved.cfg, save: c => { saved.cfg = JSON.parse(JSON.stringify(c)); }, version: '1.2.3', port: 0,
    store: { list: () => [...files.keys()], read: id => (files.has(id) ? JSON.parse(files.get(id)) : null), write: p => { assert.match(p.id, SAFE); files.set(p.id, JSON.stringify(p)); } },
    ask: async (what, a) => { // the window
      asked.push([what, a]);
      if (win.busy) return new Promise(() => {});
      if (what === 'open') return { id: win.open };
      if (a.id !== win.open) return { open: false };
      if (what === 'read') return { open: true, id: win.open, title: win.title, type: 'asmr', content: win.content };
      if (what === 'brief') return { open: true, id: win.open, title: win.title, content: win.content, instructions: 'WRITE IT' };
      if (what === 'draft') { const r = K.addDraft(win.runs, a.run); win.runs = r.runs; return { open: true, dropped: r.dropped }; }
    }, ...over });
  return { apps, saved, files, asked, win, proj };
}
/** One raw request: full control over headers. */
function raw(port, { method = 'POST', p = '/mcp', headers = {}, body = '', host } = {}) {
  return new Promise((res, no) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { host: host || '127.0.0.1:' + port, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, x => {
      const c = []; x.on('data', d => c.push(d)); x.on('end', () => { const t = Buffer.concat(c).toString(); let j = null; try { j = JSON.parse(t); } catch { /* none */ } res({ status: x.statusCode, headers: x.headers, text: t, json: j }); });
    });
    r.on('error', no); r.end(body);
  });
}
const META = { 'io.modelcontextprotocol/protocolVersion': MODERN, 'io.modelcontextprotocol/clientCapabilities': {}, 'io.modelcontextprotocol/clientInfo': { name: 't', version: '1' } };
const auth = k => ({ authorization: 'Bearer ' + k });
const modern = (port, key, method, params = {}, o = {}) => raw(port, { headers: { ...auth(key), 'mcp-protocol-version': MODERN, 'mcp-method': method, ...(params.name ? { 'mcp-name': params.name } : {}), ...o.headers }, body: JSON.stringify({ jsonrpc: '2.0', id: o.id === undefined ? 1 : o.id, method, params: { ...params, _meta: o.meta || META } }) });
const legacy = (port, key, method, params, o = {}) => raw(port, { headers: { ...auth(key), ...(method === 'initialize' ? {} : { 'mcp-protocol-version': '2025-06-18' }), ...o.headers }, body: JSON.stringify({ jsonrpc: '2.0', ...(o.note ? {} : { id: 7 }), method, ...(params ? { params } : {}) }) });
const call = async (port, key, name, args = {}) => { const r = await modern(port, key, 'tools/call', { name, arguments: args }); assert.equal(r.status, 200, r.text); return r.json.result || r.json; };
async function on(over) { const s = setup(over); s.key = s.apps.connect('claude-code'); await s.apps.enable(true); s.port = s.apps.status().port; return s; }

test('nothing listens until it is switched on, and nothing after it is switched off', async () => {
  const s = setup(); s.apps.connect('codex'); await s.apps.sync();
  assert.equal(s.apps.status().running, false);
  await s.apps.enable(true); const { port } = s.apps.status(); assert.ok(port > 0 && s.saved.cfg.on === true);
  assert.equal((await raw(port)).status, 401, 'control');
  await s.apps.enable(false); await assert.rejects(raw(port)); assert.equal(s.apps.status().running, false);
});

test('only this PC, only this address, no browsers, only POST /mcp', async () => {
  const s = await on();
  try {
    assert.equal(s.apps.address().address, '127.0.0.1');
    const good = { headers: { ...auth(s.key), 'mcp-protocol-version': '2025-06-18' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) };
    assert.equal((await raw(s.port, good)).status, 200, 'control');
    assert.equal((await raw(s.port, { ...good, host: 'localhost:' + s.port })).status, 200);
    for (const host of ['evil.example', '127.0.0.1', '127.0.0.1:1', 'localhost', '[::1]:' + s.port, '127.0.0.1:' + s.port + '.evil', '0.0.0.0:' + s.port]) assert.equal((await raw(s.port, { ...good, host })).status, 403, host);
    for (const origin of ['http://localhost:' + s.port, 'https://evil.example', 'null', 'file://', '']) assert.equal((await raw(s.port, { ...good, headers: { ...good.headers, origin } })).status, 403, 'origin ' + origin);
    for (const method of ['GET', 'DELETE', 'PUT', 'OPTIONS', 'HEAD', 'PATCH']) { const r = await raw(s.port, { ...good, method }); assert.equal(r.status, 405, method); assert.equal(r.headers.allow, 'POST'); assert.ok(!Object.keys(r.headers).some(h => h.startsWith('access-control'))); }
    for (const p of ['/', '/mcp/', '/mcp?x=1', '/mcp/../mcp', '//mcp', '/MCP', '/api']) assert.equal((await raw(s.port, { ...good, p })).status, 404, p);
    for (const t of ['text/plain', 'application/x-www-form-urlencoded', '']) assert.equal((await raw(s.port, { ...good, headers: { ...good.headers, 'content-type': t } })).status, 415, t);
    assert.equal((await raw(s.port, { ...good, headers: { ...good.headers, 'content-type': 'application/json; charset=utf-8' } })).status, 200);
  } finally { await s.apps.stop(); }
});

test('the secret: 256 bits, kept only as a hash, one per app, made again or removed means the old one is dead', async () => {
  const s = await on();
  try {
    const ping = (k, o = {}) => raw(s.port, { headers: { authorization: 'Bearer ' + k, 'mcp-protocol-version': '2025-06-18', ...o }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) }).then(r => r.status);
    assert.match(s.key, /^[\w-]{43}$/); assert.equal(await ping(s.key), 200);
    assert.ok(!JSON.stringify([s.saved.cfg, s.apps.status()]).includes(s.key));
    for (const bad of ['', 'x', s.key.slice(0, -1), s.key + 'x', s.key.toLowerCase(), crypto.createHash('sha256').update(s.key).digest('hex'), s.saved.cfg.apps[0].hash]) assert.equal(await ping(bad), 401, bad);
    for (const a of ['Basic ' + s.key, s.key, 'bearer  ' + s.key]) assert.equal((await raw(s.port, { headers: { authorization: a }, body: '{}' })).status, 401, a);
    const other = s.apps.connect('codex'); assert.ok(other !== s.key && await ping(other) === 200 && await ping(s.key) === 200);
    const again = s.apps.connect('claude-code'); assert.equal(await ping(s.key), 401, 'made again'); assert.equal(await ping(again), 200);
    s.apps.disconnect('codex'); assert.equal(await ping(other), 401, 'removed'); assert.equal(await ping(again), 200, 'alone');
    assert.throws(() => s.apps.connect('__proto__')); assert.throws(() => s.apps.connect('evil'));
    assert.equal(s.apps.status().apps.find(a => a.kind === 'claude-code').used > 0, true);
  } finally { await s.apps.stop(); }
});

test('limits: size, time, how many at once, how many a minute, wrong secrets', async () => {
  let t = 1e6; const s = await on({ now: () => t, bodyMs: 150 });
  try {
    const big = await raw(s.port, { headers: auth(s.key), body: 'x'.repeat(1024 * 1024 + 1) }).catch(() => ({ status: 413 })); assert.equal(big.status, 413);
    const slow = await new Promise(done => { const r = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path: '/mcp', headers: { host: '127.0.0.1:' + s.port, ...auth(s.key), 'content-type': 'application/json', 'content-length': 50 } }, x => done(x.statusCode)); r.on('error', () => done('closed')); r.write('{'); });
    assert.ok(slow === 408 || slow === 'closed', String(slow));
    t += 60001; const codes = []; for (let i = 0; i < 65; i++) codes.push((await legacy(s.port, s.key, 'ping')).status);
    assert.deepEqual([codes.filter(c => c === 200).length, codes.at(-1)], [60, 429]);
    t += 60001; assert.equal((await legacy(s.port, s.key, 'ping')).status, 200, 'a minute later');
    const wrong = []; for (let i = 0; i < 40; i++) wrong.push((await legacy(s.port, 'nope', 'ping')).status);
    assert.ok(wrong[0] === 401 && wrong.at(-1) === 429, 'guessing is slowed down'); assert.equal((await legacy(s.port, s.key, 'ping')).status, 200, 'and does not lock the real one out');
  } finally { await s.apps.stop(); }
  const b = await on({ askMs: 400 }); b.win.open = 'open-one'; b.win.busy = true;
  try { const many = await Promise.all(Array.from({ length: 7 }, () => modern(b.port, b.key, 'tools/call', { name: 'read_script', arguments: {} }).then(r => r.status))); assert.equal(many.filter(x => x === 429).length, 3, many.join()); } finally { await b.apps.stop(); }
});

test('the current protocol: every header and field it requires, and the errors it names', async () => {
  const s = await on();
  try {
    const d = await modern(s.port, s.key, 'server/discover');
    assert.equal(d.status, 200); assert.equal(d.headers['content-type'], 'application/json');
    assert.deepEqual([d.json.result.resultType, d.json.result.supportedVersions, d.json.result.capabilities, d.json.result.cacheScope, d.json.result._meta['io.modelcontextprotocol/serverInfo']], ['complete', [MODERN, ...LEGACY], { tools: {} }, 'private', { name: 'scripty', version: '1.2.3' }]);
    assert.ok(Number.isInteger(d.json.result.ttlMs) && d.json.result.instructions.slice(0, 512).includes('Scripty'));
    const l = await modern(s.port, s.key, 'tools/list');
    assert.deepEqual(l.json.result.tools.map(t => t.name), ['list_scripts', 'read_script', 'get_brief', 'send_draft', 'new_script']);
    assert.ok(l.json.result.resultType === 'complete' && l.json.result.ttlMs >= 0 && l.json.result.cacheScope === 'private' && l.json.result.tools.every(t => t.inputSchema.type === 'object' && t.inputSchema.additionalProperties === false));
    assert.ok(l.json.result.tools.slice(0, 3).every(t => t.annotations.readOnlyHint) && l.json.result.tools.slice(3).every(t => !t.annotations.readOnlyHint && t.annotations.destructiveHint === false) && l.json.result.tools.every(t => t.annotations.openWorldHint === false));
    const code = r => [r.status, r.json && r.json.error && r.json.error.code];
    assert.deepEqual(code(await modern(s.port, s.key, 'nope/x')), [404, -32601]);
    assert.deepEqual(code(await modern(s.port, s.key, 'tools/list', {}, { headers: { 'mcp-method': 'tools/call' } })), [400, -32020]);
    assert.deepEqual(code(await modern(s.port, s.key, 'tools/list', {}, { headers: { 'mcp-method': '' } })), [400, -32020]);
    assert.deepEqual(code(await modern(s.port, s.key, 'tools/list', {}, { headers: { 'mcp-protocol-version': '2025-11-25' } })), [400, -32020]);
    assert.deepEqual(code(await modern(s.port, s.key, 'tools/call', { name: 'list_scripts', arguments: {} }, { headers: { 'mcp-name': 'send_draft' } })), [400, -32020]);
    assert.equal((await modern(s.port, s.key, 'tools/call', { name: 'list_scripts', arguments: {} }, { headers: { 'mcp-name': '=?base64?' + Buffer.from('list_scripts').toString('base64') + '?=' } })).status, 200);
    const far = await modern(s.port, s.key, 'tools/list', {}, { headers: { 'mcp-protocol-version': '2099-01-01' }, meta: { ...META, 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } });
    assert.deepEqual([...code(far), far.json.error.data], [400, -32022, { supported: [MODERN, ...LEGACY], requested: '2099-01-01' }]);
    assert.deepEqual(code(await modern(s.port, s.key, 'tools/list', {}, { meta: {} })), [400, -32602]);
    assert.deepEqual(code(await modern(s.port, s.key, 'tools/list', {}, { meta: { 'io.modelcontextprotocol/protocolVersion': MODERN } })), [400, -32602]);
    assert.deepEqual(code(await modern(s.port, s.key, 'tools/call', { name: 'evil', arguments: {} })), [200, -32602]);
    assert.deepEqual(code(await raw(s.port, { headers: auth(s.key), body: '{' })), [400, -32700]);
    for (const body of ['[]', '[{"jsonrpc":"2.0","id":1,"method":"ping"}]', '5', 'null', '{}', '{"jsonrpc":"1.0","id":1,"method":"ping"}', '{"jsonrpc":"2.0","id":{},"method":"ping"}', '{"jsonrpc":"2.0","id":1,"method":5}', '{"jsonrpc":"2.0","id":null,"method":"ping"}']) assert.deepEqual(code(await raw(s.port, { headers: auth(s.key), body })), [400, -32600], body);
    assert.ok(!('mcp-session-id' in d.headers));
  } finally { await s.apps.stop(); }
});

test('the earlier protocols: initialize, then the same tools', async () => {
  const s = await on();
  try {
    for (const v of LEGACY) { const r = await legacy(s.port, s.key, 'initialize', { protocolVersion: v, capabilities: {}, clientInfo: { name: 'x', version: '1' } }); assert.deepEqual([r.status, r.json.result.protocolVersion, r.json.result.serverInfo, r.json.result.capabilities], [200, v, { name: 'scripty', version: '1.2.3' }, { tools: {} }]); assert.ok(!('resultType' in r.json.result)); }
    assert.equal((await legacy(s.port, s.key, 'initialize', { protocolVersion: '2024-01-01', capabilities: {} })).json.result.protocolVersion, LEGACY[0]);
    const n = await legacy(s.port, s.key, 'notifications/initialized', null, { note: true }); assert.deepEqual([n.status, n.text], [202, '']);
    assert.equal((await legacy(s.port, s.key, 'evil', null, { note: true })).status, 400);
    assert.deepEqual((await legacy(s.port, s.key, 'ping')).json, { jsonrpc: '2.0', id: 7, result: {} });
    const l = await legacy(s.port, s.key, 'tools/list', {}); assert.equal(l.json.result.tools.length, 5); assert.ok(!('ttlMs' in l.json.result));
    s.proj('abc-123'); const c = await legacy(s.port, s.key, 'tools/call', { name: 'list_scripts', arguments: {} }); assert.ok(c.json.result.content[0].text.includes('abc-123') && !('resultType' in c.json.result));
    assert.equal((await legacy(s.port, s.key, 'tools/list', {}, { headers: { 'mcp-protocol-version': '1999-01-01' } })).status, 400);
    assert.equal((await raw(s.port, { headers: auth(s.key), body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })).status, 400, 'no version at all');
    assert.equal((await legacy(s.port, s.key, 'nope')).json.error.code, -32601);
  } finally { await s.apps.stop(); }
});

test('reading: titles, the open script as it is on screen, others from their file, the brief', async () => {
  const s = await on();
  try {
    s.proj('abc-123', { title: 'Rain', content: 'a b c d' }); s.proj('def-456', { content: 'stale on disk' }); s.files.set('broken-1', 'null');
    s.win.open = 'def-456'; s.win.content = 'fresh on screen'; s.win.title = 'Open now';
    const l = await call(s.port, s.key, 'list_scripts'); assert.deepEqual(l.structuredContent.scripts.map(x => [x.id, x.title, x.type, x.words, x.open]).sort(), [['abc-123', 'Rain', 'asmr', 4, false], ['def-456', 'Open now', 'asmr', 3, true]]);
    const r = await call(s.port, s.key, 'read_script', { script_id: 'abc-123' }); assert.equal(r.structuredContent.text, 'a b c d'); assert.match(r.structuredContent.version, /^[0-9a-f]{12}$/);
    const o = await call(s.port, s.key, 'read_script'); assert.ok(o.structuredContent.script_id === 'def-456' && o.structuredContent.text === 'fresh on screen' && o.structuredContent.version !== r.structuredContent.version);
    const b = await call(s.port, s.key, 'get_brief'); assert.ok(b.structuredContent.instructions === 'WRITE IT' && b.structuredContent.script_id === 'def-456');
    for (const id of ['../config', 'abc-123/../x', 'nope-nope', '', 'x'.repeat(65), 5, null, {}, '__proto__']) { const e = await call(s.port, s.key, 'read_script', { script_id: id }); assert.ok(e.isError, String(id)); }
    s.win.open = null; assert.ok((await call(s.port, s.key, 'read_script')).isError && (await call(s.port, s.key, 'get_brief')).isError, 'nothing open');
  } finally { await s.apps.stop(); }
});

test('a draft never touches the text: it goes to AI Runs of exactly the script it names', async () => {
  const s = await on();
  try {
    const before = s.proj('abc-123'); s.win.open = 'def-456'; s.proj('def-456');
    let r = await call(s.port, s.key, 'send_draft', { script_id: 'abc-123', text: 'NEW TEXT <b>x</b>', title: 'Try 1' });
    assert.ok(!r.isError, JSON.stringify(r)); const p = JSON.parse(s.files.get('abc-123'));
    assert.ok(p.content === before.content && p.snapshots.length === 0 && p.title === before.title && p.runs.length === 1);
    const run = p.runs[0]; assert.ok(run.app === 'claude-code' && run.status === 'done' && run.kind === 'app' && run.lanes.length === 1 && run.lanes[0].text === 'NEW TEXT <b>x</b>' && run.applied === undefined && run.title === 'Try 1' && run.final === run.lanes[0].id && SAFE.test(run.id));
    r = await call(s.port, s.key, 'send_draft', { script_id: 'def-456', text: 'for the open one' });
    assert.ok(!r.isError && s.win.runs.length === 1 && JSON.parse(s.files.get('def-456')).runs.length === 0, 'the open script is the window’s own');
    assert.equal(s.apps.status().last.app, 'claude-code'); assert.equal(s.apps.status().last.title, 'Open one');
    const v = (await call(s.port, s.key, 'read_script', { script_id: 'abc-123' })).structuredContent.version;
    assert.ok(!/changed since/.test((await call(s.port, s.key, 'send_draft', { script_id: 'abc-123', text: 'x', based_on_version: v })).content[0].text));
    assert.ok(/changed since/.test((await call(s.port, s.key, 'send_draft', { script_id: 'abc-123', text: 'x', based_on_version: '000000000000' })).content[0].text));
    for (const a of [{}, { script_id: 'abc-123' }, { text: 'x' }, { script_id: 'abc-123', text: '' }, { script_id: 'abc-123', text: '   ' }, { script_id: 'abc-123', text: 5 }, { script_id: 'abc-123', text: 'x', apply: true }, { script_id: 'abc-123', text: 'x', __proto__x: 1 }, { script_id: 'nope-nope', text: 'x' }, { script_id: '../x-evil', text: 'x' }, { script_id: 'abc-123', text: 'x'.repeat(400001) }, { script_id: 'abc-123', text: 'x', title: 'y'.repeat(201) }]) assert.ok((await call(s.port, s.key, 'send_draft', a)).isError, JSON.stringify(a).slice(0, 80));
    assert.ok(!s.asked.some(([w]) => !['open', 'read', 'brief', 'draft'].includes(w)));
  } finally { await s.apps.stop(); }
});

test('drafts: ten at most, the oldest unapplied goes first, and a run of the user never does', () => {
  const run = (id, o = {}) => ({ id, createdAt: Number(id.slice(1)), lanes: [], ...o }), draft = (n, o) => run('d' + n, { app: 'codex', ...o });
  let runs = Array.from({ length: 25 }, (_, i) => run('u' + i));
  for (let i = 1; i <= 10; i++) { const r = K.addDraft(runs, draft(i, i === 1 ? { applied: 'l' } : {})); assert.equal(r.dropped, null); runs = r.runs; }
  assert.equal(runs.length, 35);
  let r = K.addDraft(runs, draft(11)); assert.equal(r.dropped, 'd2', 'the oldest one that was not used'); runs = r.runs;
  assert.ok(runs.filter(x => x.app).length === 10 && runs.filter(x => !x.app).length === 25 && runs[0].id === 'd11' && runs.some(x => x.id === 'd1'));
  assert.equal(K.addDraft(runs, draft(11)).runs, runs, 'the same draft twice is stored once');
  runs = K.keepRuns([run('u99'), ...runs]); assert.ok(runs.filter(x => !x.app).length === 25 && runs.filter(x => x.app).length === 10 && runs[0].id === 'u99' && !runs.some(x => x.id === 'u24'), 'a new run of the user pushes out an old one of the user');
  r = K.addDraft(Array.from({ length: 10 }, (_, i) => draft(10 - i, { applied: 'x' })), draft(11)); assert.equal(r.dropped, 'd1', 'all used: the oldest');
});

test('a draft written to a file while the window was opening that script is not lost when the window saves', async () => {
  const late = [], s = await on({ late: (id, runs) => late.push([id, runs.length]) });
  try {
    const p = s.proj('abc-123'); s.win.open = 'def-456'; s.apps.loaded('abc-123'); // the window has just read it, but has not switched yet
    await call(s.port, s.key, 'send_draft', { script_id: 'abc-123', text: 'in between' });
    const back = s.apps.saving({ ...p, title: 'window copy' }); assert.ok(back.runs.length === 1 && back.title === 'window copy'); assert.deepEqual(late, [['abc-123', 1]]);
    assert.equal(s.apps.saving({ ...p }).runs.length, 0, 'told once: if the user then removes it, it stays removed');
    await call(s.port, s.key, 'send_draft', { script_id: 'abc-123', text: 'again' }); s.apps.loaded('abc-123'); assert.equal(s.apps.saving({ ...p }).runs.length, 0, 'once the window has read it, it is the window’s');
  } finally { await s.apps.stop(); }
});

test('a new script never opens, and has the text it was given', async () => {
  const s = await on();
  try {
    const r = await call(s.port, s.key, 'new_script', { title: 'Fresh', type: 'podcast', text: 'Hello' }); const id = r.structuredContent.script_id, p = JSON.parse(s.files.get(id));
    assert.ok(SAFE.test(id) && p.title === 'Fresh' && p.brief.type === 'podcast' && p.content === 'Hello' && s.win.open === null && !s.asked.some(([w]) => w !== 'open'));
    for (const a of [{}, { title: '' }, { title: 'x', type: 'evil' }, { title: 'x', type: '__proto__' }, { title: 'x', id: 'abc-123' }, { title: 'x'.repeat(201) }, { title: 'x', text: 'x'.repeat(400001) }]) { const n = s.files.size; assert.ok((await call(s.port, s.key, 'new_script', a)).isError, JSON.stringify(a).slice(0, 60)); assert.equal(s.files.size, n); }
    let made = 0, stopped = false; for (let i = 0; i < 25 && !stopped; i++) { const x = await call(s.port, s.key, 'new_script', { title: 'n' + i }); if (x.isError) stopped = true; else made++; } assert.ok(stopped && made >= 10 && made < 25, 'not without end: ' + made);
  } finally { await s.apps.stop(); }
});

test('a window that does not answer is an error, and an unexpected fault says nothing about this PC', async () => {
  const s = await on({ askMs: 80 }); s.proj('abc-123'); s.win.busy = true;
  try {
    const t = Date.now(), r = await call(s.port, s.key, 'read_script'); assert.ok(r.isError && Date.now() - t < 3000 && /did not answer/.test(r.content[0].text));
    const f = await on({ ask: async () => { throw new Error('ENOENT C:\\Users\\someone\\secret.json'); } });
    try { const e = await call(f.port, f.key, 'read_script'); assert.ok(e.isError && !/someone|secret/.test(JSON.stringify(e))); } finally { await f.apps.stop(); }
  } finally { await s.apps.stop(); }
});

test('settings from a damaged file start clean; a taken port is said, not hidden', async () => {
  for (const cfg of [null, 5, 'x', [], { apps: 'x' }, { apps: [{ kind: 'evil', hash: 'x' }, { kind: 'codex', hash: 5 }, null] }, { port: 'x', on: 'yes' }]) { const a = createAiApps({ load: () => cfg, save() {}, version: '1', store: {}, ask: async () => ({}) }); const st = a.status(); assert.ok(st.on === false && st.apps.length === 0 && st.port >= 1024, JSON.stringify(cfg)); }
  const block = http.createServer().listen(0, '127.0.0.1'); await new Promise(r => block.once('listening', r));
  const s = setup({ port: block.address().port }); try { await s.apps.enable(true); const st = s.apps.status(); assert.ok(!st.running && /in use/.test(st.error)); } finally { block.close(); await s.apps.stop(); }
  const x = setup(); for (const p of [0, 80, 70000, 1.5, 'x', NaN]) await assert.rejects(Promise.resolve().then(() => x.apps.setPort(p)), undefined, String(p));
});

/** Reads a zip through its central directory, checking every CRC: not the code that wrote it. */
function unzip(b) {
  const z = require('zlib'), end = b.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')), n = b.readUInt16LE(end + 10); let p = b.readUInt32LE(end + 16); const out = {};
  for (let i = 0; i < n; i++) {
    assert.equal(b.readUInt32LE(p), 0x02014b50); const method = b.readUInt16LE(p + 10), crc = b.readUInt32LE(p + 16), size = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), name = b.subarray(p + 46, p + 46 + nl).toString(), at = b.readUInt32LE(p + 42);
    assert.equal(b.readUInt32LE(at), 0x04034b50); const from = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), d = method === 8 ? z.inflateRawSync(b.subarray(from, from + size)) : b.subarray(from, from + size);
    assert.equal(z.crc32(d), crc, name); out[name] = d; p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}
const dir = path.join(tmp, 'ext');
test('the Claude extension: a plain zip, a valid manifest, one script, and what the manifest starts exists in it', () => {
  const s = setup(), b = s.apps.extension('claude-desktop', 'SECRET-HERE'), f = unzip(b);
  assert.deepEqual(Object.keys(f).sort(), ['manifest.json', 'server/config.json', 'server/index.js']);
  const m = JSON.parse(f['manifest.json']);
  assert.ok(m.manifest_version === '0.3' && m.name === 'scripty' && m.version === '1.2.3' && m.description && m.author.name && m.server.type === 'node' && m.server.mcp_config.command === 'node');
  assert.equal(m.server.mcp_config.args[0].replace('${__dirname}/', ''), m.server.entry_point); assert.ok(f[m.server.entry_point]);
  assert.ok(!f['manifest.json'].includes('SECRET-HERE') && JSON.parse(f['server/config.json']).secret === 'SECRET-HERE');
  fs.mkdirSync(path.join(dir, 'server'), { recursive: true }); for (const [n, d] of Object.entries(f)) fs.writeFileSync(path.join(dir, n), d);
  if (process.platform === 'win32') { fs.writeFileSync(path.join(tmp, 'x.zip'), b); execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-tf', path.join(tmp, 'x.zip')]); } // Windows' own reader opens it too
});

test('setup texts: the address and the secret, nothing else, and only for known apps', () => {
  const s = setup(); assert.deepEqual(Object.keys(KINDS), ['claude-desktop', 'codex', 'claude-code']); assert.equal(TOOLS.length, 5);
  const c = s.apps.setup('codex', 'SEC'); assert.match(c, /^\[mcp_servers\.scripty\]\nurl = "http:\/\/127\.0\.0\.1:\d+\/mcp"\nhttp_headers = \{ "Authorization" = "Bearer SEC" \}\n$/);
  assert.match(s.apps.setup('claude-code', 'SEC'), /^claude mcp add --transport http scripty http:\/\/127\.0\.0\.1:\d+\/mcp --header "Authorization: Bearer SEC"$/);
  assert.throws(() => s.apps.setup('evil', 'x'));
});

test('the bridge: both protocols through a real pipe, one message a line, Scripty closed is an answer and not a hang', async () => {
  const s = setup(); const key = s.apps.connect('claude-desktop'); await s.apps.enable(true); const { port } = s.apps.status();
  fs.writeFileSync(path.join(dir, 'server', 'config.json'), JSON.stringify({ url: 'http://127.0.0.1:' + port + '/mcp', secret: key }));
  const p = spawn(process.execPath, [path.join(dir, 'server', 'index.js')], { stdio: ['pipe', 'pipe', 'pipe'] }); let buf = '', err = ''; const got = [], waiting = [];
  p.stdout.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { got.push(JSON.parse(buf.slice(0, i))); for (const w of waiting.splice(0)) w(); } }); p.stderr.on('data', d => { err += d; });
  const wait = async id => { for (const end = Date.now() + 8000; Date.now() < end;) { const x = got.find(y => y.id === id); if (x) return x; await new Promise(r => { waiting.push(r); setTimeout(r, 100); }); } throw new Error('no answer to ' + id + ' ' + err); };
  const send = m => p.stdin.write(JSON.stringify(m) + '\n');
  try {
    send({ jsonrpc: '2.0', id: 'd', method: 'server/discover', params: { _meta: META } }); assert.equal((await wait('d')).result.resultType, 'complete');
    s.proj('abc-123', { title: 'Regen – Ünï' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_scripts', arguments: {}, _meta: META } }); assert.ok((await wait(2)).result.content[0].text.includes('Regen – Ünï'));
    send({ jsonrpc: '2.0', id: 3, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } }); assert.equal((await wait(3)).result.protocolVersion, '2025-06-18');
    send({ jsonrpc: '2.0', method: 'notifications/initialized' }); send({ jsonrpc: '2.0', id: 4, method: 'tools/list' }); assert.equal((await wait(4)).result.tools.length, 5);
    p.stdin.write('not json\n'); send({ jsonrpc: '2.0', id: 5, method: 'ping' }); assert.deepEqual((await wait(5)).result, {});
    send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'send_draft', arguments: { script_id: 'abc-123', text: 'line one\nline two' } } }); assert.ok(!(await wait(6)).result.isError); assert.equal(JSON.parse(s.files.get('abc-123')).runs[0].lanes[0].text, 'line one\nline two');
    await s.apps.stop(); send({ jsonrpc: '2.0', id: 8, method: 'tools/list' }); const gone = await wait(8); assert.ok(/Scripty/.test(gone.error.message) && /AI apps/.test(gone.error.message));
    assert.ok(!err.includes(key) && !JSON.stringify(got).includes(key));
    const ended = new Promise(r => p.once('exit', r)); p.stdin.end(); assert.equal(await ended, 0, 'ends when the app closes it');
  } finally { p.kill(); await s.apps.stop(); }
});
