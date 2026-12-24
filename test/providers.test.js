const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/core/providers.js');

const msgs = [{ role: 'user', content: 'hi' }];

test('catalog covers the major providers', () => {
  for (const id of ['anthropic', 'openai', 'gemini', 'ollama', 'openrouter', 'groq', 'mistral', 'deepseek', 'xai', 'lmstudio', 'custom']) {
    assert.ok(P.PROVIDERS[id], id);
  }
});

test('anthropic request uses native messages API with system split out', () => {
  const r = P.buildRequest('anthropic', { apiKey: 'k', model: 'm' }, msgs, { system: 'S', temperature: 0.5, maxTokens: 100 });
  assert.equal(r.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(r.headers['x-api-key'], 'k');
  assert.ok(r.headers['anthropic-version']);
  assert.equal(r.body.system, 'S');
  assert.equal(r.body.stream, true);
  assert.deepEqual(r.body.messages, msgs);
});

test('anthropic temperature is clamped to its 0..1 range', () => {
  const r = P.buildRequest('anthropic', { apiKey: 'k', model: 'claude-haiku-4-5' }, msgs, { temperature: 1.4 });
  assert.equal(r.body.temperature, 1);
});

test('openai-compatible request puts system first and bearer auth; ollama needs no key', () => {
  const r = P.buildRequest('openai', { apiKey: 'k', model: 'm' }, msgs, { system: 'S' });
  assert.equal(r.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(r.headers.Authorization, 'Bearer k');
  assert.deepEqual(r.body.messages[0], { role: 'system', content: 'S' });
  const o = P.buildRequest('ollama', { model: 'llama3' }, msgs, {});
  assert.equal(o.url, 'http://localhost:11434/api/chat');
  assert.equal(o.headers.Authorization, undefined);
  const c = P.buildRequest('custom', { baseUrl: 'http://x/v1/', model: 'm' }, msgs, {});
  assert.equal(c.url, 'http://x/v1/chat/completions');
});

test('a cloud provider key never goes to a stored or supplied base URL', () => {
  const r = P.buildRequest('anthropic', { apiKey: 'k', model: 'm', baseUrl: 'https://evil.example/v1' }, msgs, {});
  assert.equal(r.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(P.modelsRequest('openai', { apiKey: 'k', baseUrl: 'https://evil.example' }).url, 'https://api.openai.com/v1/models');
  assert.equal(P.buildRequest('ollama', { model: 'm', baseUrl: 'http://box:11434/v1' }, msgs, {}).url, 'http://box:11434/api/chat');
});

test('an address from the environment is taken only when it is a plain one on this PC', () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) for (const port of ['', ':1', ':11434', ':65535']) for (const path of ['', '/v1'])
    assert.equal(P.localUrl('http://' + host + port + path), 'http://' + host + port + '/v1');
  const bad = ['https://127.0.0.1/v1', 'HTTP://127.0.0.1', 'ftp://127.0.0.1', '//127.0.0.1/v1', '127.0.0.1:11434', 'http:127.0.0.1', 'http:/127.0.0.1', 'http:\\\\127.0.0.1\\v1',
    'http://192.168.1.5:11434/v1', 'http://0.0.0.0', 'http://127.0.0.2', 'http://127.1', 'http://2130706433', 'http://0x7f.0.0.1', 'http://127。0。0。1', 'http://::1', 'http://[::]', 'http://[::ffff:127.0.0.1]', 'http://[0:0:0:0:0:0:0:1]',
    'http://localhost.', 'http://localhost.evil.example', 'http://127.0.0.1.evil.example/v1', 'http://evil.example/127.0.0.1', 'http://evil.example#http://127.0.0.1', 'http://xlocalhost', 'http://127x0.0.1', 'http://lòcalhost',
    'http://u@127.0.0.1/v1', 'http://u:p@127.0.0.1/v1', 'http://127.0.0.1@evil.example/v1', 'http://127.0.0.1:80@evil.example', 'http://@127.0.0.1',
    'http://127.0.0.1:/v1', 'http://127.0.0.1:0', 'http://127.0.0.1:0080', 'http://127.0.0.1:65536', 'http://127.0.0.1:99999', 'http://127.0.0.1:123456', 'http://127.0.0.1:1e3', 'http://127.0.0.1:-1', 'http://127.0.0.1:１１',
    'http://127.0.0.1/', 'http://127.0.0.1/v1/', 'http://127.0.0.1//v1', 'http://127.0.0.1/v2', 'http://127.0.0.1/v1/x', 'http://127.0.0.1/./v1', 'http://127.0.0.1/%761', 'http://127.0.0.1/V1', 'http://127.0.0.1/api',
    'http://127.0.0.1?x', 'http://127.0.0.1/v1?x=1', 'http://127.0.0.1/v1?', 'http://127.0.0.1/v1#x', 'http://127.0.0.1/v1#',
    ' http://127.0.0.1/v1', 'http://127.0.0.1/v1 ', 'http://127.0.0.1/v1\n', '\nhttp://127.0.0.1/v1', 'x\nhttp://127.0.0.1/v1\ny', 'http://127.0.0.1\t/v1', 'http://127.0.0.1/v1\0', 'http://127.0.0.1,http://evil.example',
    '', ' ', undefined, null, 5, {}, ['http://127.0.0.1'], { toString: () => 'http://127.0.0.1' }];
  for (const u of bad) assert.equal(P.localUrl(u), '', JSON.stringify(u));
});

test('stream parser extracts text deltas across chunk boundaries', () => {
  const a = P.createStreamParser('anthropic');
  const ev = 'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hel"}}\n\n';
  const ev2 = 'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"lo"}}\n\n';
  const whole = ev + ev2;
  const out = [...a(whole.slice(0, 30)), ...a(whole.slice(30))].join('');
  assert.equal(out, 'Hello');

  const o = P.createStreamParser('openai');
  const s = 'data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: {"choices":[{"delta":{"content":" there"}}]}\n\ndata: [DONE]\n\n';
  assert.equal(o(s).join(''), 'Hi there');
});

test('stream parser surfaces provider errors', () => {
  const a = P.createStreamParser('anthropic');
  assert.throws(() => a('data: {"type":"error","error":{"message":"overloaded"}}\n\n'), /overloaded/);
});

test('model list URL and parse', () => {
  assert.equal(P.modelsRequest('openai', { apiKey: 'k' }).url, 'https://api.openai.com/v1/models');
  assert.deepEqual(P.parseModels({ data: [{ id: 'b' }, { id: 'a' }] }), ['a', 'b']);
  assert.deepEqual(P.parseModels({ models: [{ name: 'models/gemini-x' }] }), ['gemini-x']);
});
