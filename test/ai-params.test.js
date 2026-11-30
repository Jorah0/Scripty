/* Generation settings: every one reaches the wire, under the right name, and only where the model accepts it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/core/providers.js');
const L = require('../src/core/modellab.js');

const msgs = [{ role: 'user', content: 'hi' }];
const ALL = { temperature: 0.6, topP: 0.9, topK: 40, minP: 0.05, frequencyPenalty: 0.3, presencePenalty: 0.2, repeatPenalty: 1.1,
  seed: 0, stop: 'END\n###', effort: 'high', numCtx: 16384, keepAlive: 10, maxTokens: 500 };
const body = (id, model, o) => P.buildRequest(id, { apiKey: 'k', baseUrl: id === 'custom' ? 'http://x/v1' : '', model }, msgs, o || ALL).body;
const has = (b, keys) => keys.filter(k => k in b);

test('current Claude models get effort and never a sampling parameter', () => {
  for (const m of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-4-7', 'claude-opus-4-8', 'claude-future-9']) {
    const b = body('anthropic', m);
    assert.deepEqual(has(b, ['temperature', 'top_p', 'top_k']), [], m);
    assert.deepEqual(b.output_config, { effort: 'high' }, m);
    assert.deepEqual(b.stop_sequences, ['END', '###']);
    assert.equal(b.max_tokens, 500);
  }
});

test('older Claude models get temperature or top_p but never both, and only efforts they know', () => {
  for (const m of ['claude-3-haiku-20240307', 'claude-sonnet-4-20250514', 'claude-sonnet-4-5-20250929', 'claude-haiku-4-5', 'claude-opus-4-6']) {
    const b = body('anthropic', m);
    assert.equal(b.temperature, 0.6, m);
    assert.equal(b.top_k, 40, m);
    assert.ok(!('top_p' in b), m);
  }
  assert.equal(body('anthropic', 'claude-haiku-4-5', { topP: 0.9 }).top_p, 0.9);
  assert.ok(!('output_config' in body('anthropic', 'claude-haiku-4-5')));
  assert.equal(body('anthropic', 'claude-sonnet-4-6', { effort: 'xhigh' }).output_config.effort, 'high');
  assert.equal(body('anthropic', 'claude-opus-4-5', { effort: 'max' }).output_config.effort, 'high');
  assert.equal(body('anthropic', 'claude-opus-5-5', { effort: 'none' }).output_config.effort, 'low');
});

test('OpenAI chat models get sampling; reasoning models get effort instead', () => {
  const c = body('openai', 'gpt-4o');
  assert.deepEqual([c.temperature, c.top_p, c.frequency_penalty, c.presence_penalty, c.seed], [0.6, 0.9, 0.3, 0.2, 0]);
  assert.deepEqual(c.stop, ['END', '###']);
  assert.equal(c.max_completion_tokens, 500);
  assert.deepEqual(has(c, ['top_k', 'min_p', 'reasoning_effort', 'max_tokens']), []);
  for (const m of ['o3', 'gpt-5-mini', 'gpt-6.2-astra']) {
    const b = body('openai', m);
    assert.deepEqual(has(b, ['temperature', 'top_p', 'frequency_penalty', 'presence_penalty', 'stop']), [], m);
    assert.equal(b.reasoning_effort, 'high', m);
  }
});

test('each vendor gets its own field names, ranges and omissions', () => {
  assert.equal(body('mistral', 'm').random_seed, 0);
  assert.ok(!('seed' in body('mistral', 'm')));
  assert.equal(body('mistral', 'm', { temperature: 2 }).temperature, 1.5);
  assert.equal(body('together', 'm', { temperature: 1.5 }).temperature, 1);
  assert.equal(body('together', 'm').repetition_penalty, 1.1);
  assert.equal(body('lmstudio', 'm').repeat_penalty, 1.1);
  assert.deepEqual(has(body('groq', 'm'), ['frequency_penalty', 'presence_penalty', 'top_k']), []);
  assert.deepEqual(has(body('deepseek', 'm'), ['seed', 'frequency_penalty', 'presence_penalty']), []);
  assert.deepEqual(has(body('xai', 'grok-4.7'), ['frequency_penalty', 'presence_penalty', 'stop']), []);
  assert.deepEqual(has(body('xai', 'grok-3'), ['stop', 'frequency_penalty']), ['stop', 'frequency_penalty']);
  const o = body('openrouter', 'm');
  assert.deepEqual([o.top_k, o.min_p, o.repetition_penalty, o.reasoning_effort], [40, 0.05, 1.1, 'high']);
});

test('Ollama uses its native API, the only one that can set the context window', () => {
  const r = P.buildRequest('ollama', { model: 'm' }, msgs, { ...ALL, system: 'S' });
  assert.equal(r.stream, 'ollama');
  assert.deepEqual(r.body.options, { temperature: 0.6, top_p: 0.9, top_k: 40, min_p: 0.05, frequency_penalty: 0.3, presence_penalty: 0.2,
    repeat_penalty: 1.1, seed: 0, stop: ['END', '###'], num_ctx: 16384, num_predict: 500 });
  assert.equal(r.body.think, 'high');
  assert.equal(r.body.keep_alive, '10m');
  assert.equal(r.body.messages[0].content, 'S');
  assert.equal(body('ollama', 'm', { effort: 'none' }).think, false);
  const p = P.createStreamParser('ollama');
  const l = '{"message":{"thinking":"hmm","content":""},"done":false}\n{"message":{"content":"Hel"}}\n{"message":{"content":"lo"}}\n{"message":{"content":""},"done":true,"done_reason":"length"}\n';
  assert.equal([...p(l.slice(0, 80)), ...p(l.slice(80))].join(''), 'Hello');
  assert.equal(p.stop, 'length');
  assert.throws(() => P.createStreamParser('ollama')('{"error":"out of memory"}\n'), /out of memory/);
});

test('blank, junk and out-of-range settings are omitted or clamped for every provider', () => {
  const blank = Object.fromEntries(Object.keys(ALL).map(k => [k, '']));
  for (const id of Object.keys(P.PROVIDERS)) for (const o of [{}, blank, { temperature: null, topP: 'x', seed: NaN, effort: 'evil', stop: [1, {}, '  '] }]) {
    const extra = Object.keys(body(id, 'm', o)).filter(k => !['model', 'messages', 'stream', 'max_tokens', 'input', 'store'].includes(k));
    assert.deepEqual(extra, [], id + ' ' + JSON.stringify(o));
  }
  assert.equal(body('openai', 'gpt-4o', { temperature: 99 }).temperature, 2);
  assert.equal(body('openai', 'gpt-4o', { temperature: 0 }).temperature, 0);
  assert.equal(body('openai', 'gpt-4o', { stop: 'a\nb\nc\nd\ne' }).stop.length, 4);
});

const err = (message, param) => JSON.stringify({ error: { message, param } });
test('a rejected optional parameter is dropped, anything else is left as an error', () => {
  const b = body('openai', 'gpt-4o');
  assert.deepEqual(P.dropRejected(b, 400, err("Unsupported value: 'temperature' does not support 0.6 with this model.", 'temperature')), ['temperature']);
  assert.ok(!('temperature' in b) && 'top_p' in b);
  const o = body('ollama', 'm');
  assert.deepEqual(P.dropRejected(o, 400, JSON.stringify({ error: '"phi3" does not support thinking' })), ['think']);
  assert.ok(!('think' in o) && o.options.num_ctx === 16384);
  assert.deepEqual(P.dropRejected(body('custom', 'm'), 400, JSON.stringify({ message: 'Unknown field: min_p' })), ['min_p']);
  const a = body('anthropic', 'claude-opus-5-5');
  assert.deepEqual(P.dropRejected(a, 400, err('max_tokens: 500000 > 128000, not supported')), []);
  assert.deepEqual(P.dropRejected(a, 400, err('This model does not support the effort parameter.')), ['output_config']);
  assert.deepEqual(P.dropRejected(b, 400, err('model not supported')), []);
  assert.deepEqual(P.dropRejected(b, 400, err('This model does not support system messages; stop and check your request')), []);
  assert.deepEqual(P.dropRejected(b, 400, err('top_p must be between 0 and 1')), [], 'a bad value is shown to the user, not hidden');
  const old = body('ollama', 'm'); // Ollama before string think levels
  assert.deepEqual(P.dropRejected(old, 400, JSON.stringify({ error: 'json: cannot unmarshal string into Go struct field ChatRequest.think of type bool' })), ['think']);
  for (const st of [401, 404, 429, 500]) assert.deepEqual(P.dropRejected(b, st, 'top_p is not supported'), []);
});

test('stream parsers report why the model stopped', () => {
  const stopOf = (kind, s) => { const p = P.createStreamParser(kind); p(s); return p.stop; };
  assert.equal(stopOf('anthropic', 'data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n\n'), 'length');
  assert.equal(stopOf('anthropic', 'data: {"type":"message_delta","delta":{"stop_reason":"refusal"}}\n\n'), 'refusal');
  assert.equal(stopOf('openai', 'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n'), 'length');
  assert.equal(stopOf('openai', 'data: {"choices":[{"delta":{"content":"x"},"finish_reason":"stop"}]}\n\n'), 'stop');
});

test('PARAMS names the settings each provider can use', () => {
  for (const id of Object.keys(P.PROVIDERS)) for (const k of P.PARAMS[id]) assert.ok(k in ALL, id + '.' + k);
  assert.ok(P.PARAMS.ollama.includes('numCtx') && !P.PARAMS.openai.includes('numCtx'));
});

test('the exported Modelfile carries the generation settings', () => {
  const kit = ai => L.trainingKit({ mode: 'lora', base: 'a/b', name: 'x', context: 4096, ai }).Modelfile;
  const m = kit(P.cleanAI({ temperature: 0.3, topP: 0.9, topK: 40, minP: 0.05, repeatPenalty: 1.1, seed: 0, numCtx: 8192, stop: ['a"\nFROM evil'] }));
  for (const l of ['temperature 0.3', 'top_p 0.9', 'top_k 40', 'min_p 0.05', 'repeat_penalty 1.1', 'seed 0', 'num_ctx 4096']) assert.ok(m.includes('PARAMETER ' + l + '\n'), l);
  assert.ok(!m.includes('FROM evil'));
  assert.ok(kit().includes('PARAMETER temperature 0.7\nPARAMETER num_ctx 4096\n'));
});
