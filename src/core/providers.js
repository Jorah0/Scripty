/* AI provider catalog, request builders and streaming parsers. Used by the Electron main process. */
'use strict';

// kind: 'anthropic' = native Messages API; 'openai' = OpenAI-compatible /chat/completions (covers most vendors and local servers).
const PROVIDERS = {
  anthropic: { label: 'Claude', vendor: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', needsKey: true, color: '#D97757',
    defaultModel: 'claude-sonnet-5-5', models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'], keyUrl: 'https://console.anthropic.com/settings/keys' },
  openai: { label: 'ChatGPT API', vendor: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', needsKey: true, color: '#10A37F',
    defaultModel: 'gpt-4o', models: [], keyUrl: 'https://platform.openai.com/api-keys' },
  gemini: { label: 'Gemini', vendor: 'Google', kind: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true, color: '#4285F4',
    defaultModel: 'gemini-2.5-flash', models: [], keyUrl: 'https://aistudio.google.com/app/apikey' },
  ollama: { label: 'Ollama', vendor: 'Local', kind: 'openai', baseUrl: 'http://localhost:11434/v1', needsKey: false, local: true, color: '#9CA3AF',
    defaultModel: 'llama3.2', models: [], keyUrl: 'https://ollama.com/download' },
  lmstudio: { label: 'LM Studio', vendor: 'Local', kind: 'openai', baseUrl: 'http://localhost:1234/v1', needsKey: false, local: true, color: '#7C3AED',
    defaultModel: '', models: [], keyUrl: 'https://lmstudio.ai' },
  openrouter: { label: 'OpenRouter', vendor: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true, color: '#6366F1',
    defaultModel: 'openrouter/auto', models: [], keyUrl: 'https://openrouter.ai/keys' },
  groq: { label: 'Groq', vendor: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true, color: '#F55036',
    defaultModel: 'llama-3.3-70b-versatile', models: [], keyUrl: 'https://console.groq.com/keys' },
  mistral: { label: 'Mistral', vendor: 'Mistral AI', kind: 'openai', baseUrl: 'https://api.mistral.ai/v1', needsKey: true, color: '#FA520F',
    defaultModel: 'mistral-large-latest', models: [], keyUrl: 'https://console.mistral.ai/api-keys' },
  deepseek: { label: 'DeepSeek', vendor: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', needsKey: true, color: '#4D6BFE',
    defaultModel: 'deepseek-chat', models: [], keyUrl: 'https://platform.deepseek.com/api_keys' },
  xai: { label: 'Grok', vendor: 'xAI', kind: 'openai', baseUrl: 'https://api.x.ai/v1', needsKey: true, color: '#E5E7EB',
    defaultModel: 'grok-3', models: [], keyUrl: 'https://console.x.ai' },
  together: { label: 'Together AI', vendor: 'Together', kind: 'openai', baseUrl: 'https://api.together.xyz/v1', needsKey: true, color: '#0F6FFF',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', models: [], keyUrl: 'https://api.together.xyz/settings/api-keys' },
  chatgpt: { label: 'ChatGPT plan', vendor: 'OpenAI', kind: 'responses', baseUrl: 'https://api.openai.com/v1', needsKey: false, plan: true, color: '#0E8F6E',
    defaultModel: '', models: [], keyUrl: '' }, // no key: a sign-in (src/core/chatgpt.js), the user's own plan
  custom: { label: 'Custom (OpenAI-compatible)', vendor: 'Any', kind: 'openai', baseUrl: '', needsKey: false, color: '#14B8A6',
    defaultModel: '', models: [], keyUrl: '' },
};

function baseOf(id, cfg) {
  const p = PROVIDERS[id];
  if (!p) throw new Error('Unknown provider: ' + id);
  // A cloud key only ever travels to its vendor's own URL; only local servers and "custom" take a user URL.
  const custom = (p.local || id === 'custom') && cfg && cfg.baseUrl;
  const base = String(custom || p.baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error(p.label + ' needs a base URL (Providers page).');
  return { p, base };
}

// ---------- generation settings ----------
const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
// setting -> [min, max, integer]
const RANGES = { temperature: [0, 2], topP: [0, 1], topK: [0, 1000, 1], minP: [0, 1], frequencyPenalty: [-2, 2], presencePenalty: [-2, 2],
  repeatPenalty: [0, 2], seed: [0, 2147483647, 1], numCtx: [512, 2097152, 1], keepAlive: [-1, 1440, 1], maxTokens: [1, 1000000, 1] };

// Settings come from the renderer and a hand-editable config file. Blank or junk means "not set": the model's own default applies.
function cleanAI(o) {
  o = o || {};
  const out = {};
  for (const [k, [min, max, int]] of Object.entries(RANGES)) {
    const v = o[k];
    if (typeof v !== 'number' && !(typeof v === 'string' && v.trim())) continue;
    const n = Number(v);
    if (Number.isFinite(n)) out[k] = Math.max(min, Math.min(max, int ? Math.round(n) : n));
  }
  if (EFFORTS.includes(o.effort)) out.effort = o.effort;
  const stop = (Array.isArray(o.stop) ? o.stop : String(o.stop || '').split(/\r?\n/)).filter(x => typeof x === 'string' && x.trim()).slice(0, 4);
  if (stop.length) out.stop = stop;
  return out;
}

// What each provider accepts, per vendor docs (2026-11). Per-model exceptions live in modelParams; dropRejected covers the rest.
const STD = ['temperature', 'topP', 'frequencyPenalty', 'presencePenalty', 'seed', 'stop', 'maxTokens'];
const PARAMS = {
  anthropic: ['temperature', 'topP', 'topK', 'stop', 'effort', 'maxTokens'],
  openai: [...STD, 'effort'],
  gemini: ['temperature', 'topP', 'stop', 'effort', 'maxTokens'],
  ollama: [...STD, 'topK', 'minP', 'repeatPenalty', 'effort', 'numCtx', 'keepAlive'],
  lmstudio: [...STD, 'topK', 'repeatPenalty'],
  openrouter: [...STD, 'topK', 'minP', 'repeatPenalty', 'effort'],
  groq: ['temperature', 'topP', 'seed', 'stop', 'effort', 'maxTokens'],
  mistral: [...STD, 'effort'],
  deepseek: ['temperature', 'topP', 'stop', 'effort', 'maxTokens'],
  xai: [...STD, 'effort'],
  together: [...STD, 'topK', 'minP', 'repeatPenalty', 'effort'],
  custom: [...STD, 'topK', 'minP', 'repeatPenalty', 'effort'],
  chatgpt: ['effort'], // this route refuses everything else
};
const WIRE = { temperature: 'temperature', topP: 'top_p', topK: 'top_k', minP: 'min_p', frequencyPenalty: 'frequency_penalty', presencePenalty: 'presence_penalty',
  repeatPenalty: 'repetition_penalty', seed: 'seed', stop: 'stop', effort: 'reasoning_effort', maxTokens: 'max_tokens' };
const WIRE_FOR = { openai: { maxTokens: 'max_completion_tokens' }, groq: { maxTokens: 'max_completion_tokens' }, mistral: { seed: 'random_seed' },
  lmstudio: { repeatPenalty: 'repeat_penalty' }, ollama: { repeatPenalty: 'repeat_penalty', numCtx: 'num_ctx', maxTokens: 'num_predict' } };
const MAX_TEMP = { anthropic: 1, mistral: 1.5, together: 1 };

/** The subset of the user's settings this exact model accepts. Unknown models are assumed to be new ones. */
function modelParams(id, model, opts) {
  const all = cleanAI(opts), out = {};
  for (const k of PARAMS[id]) if (k in all) out[k] = all[k];
  const drop = (...ks) => { for (const k of ks) delete out[k]; };
  if (MAX_TEMP[id] && out.temperature > MAX_TEMP[id]) out.temperature = MAX_TEMP[id];
  if (id === 'anthropic') {
    // Claude 4.7 and everything after it rejects sampling parameters; earlier models take temperature or top_p, not both.
    const older = /^claude-(\d|instant|(opus|sonnet|haiku)-4(-[0-6])?(-\d{8}|-latest)?$)/.test(model);
    if (!older) drop('temperature', 'topP', 'topK');
    else if ('temperature' in out) drop('topP');
    if (older && !/-4-6/.test(model) && !/opus-4-5/.test(model)) drop('effort');
    if (out.effort === 'none' || out.effort === 'minimal') out.effort = 'low';
    if (older && out.effort === 'xhigh') out.effort = 'high';
    if (/opus-4-5/.test(model) && out.effort === 'max') out.effort = 'high';
  }
  if (id === 'openai') {
    if (/^(ft:)?(gpt-(3|4)|chatgpt-)/i.test(model)) drop('effort');
    else drop('temperature', 'topP', 'frequencyPenalty', 'presencePenalty', 'stop');
  }
  if (id === 'xai') {
    if (/^grok-(2|3(?!-mini))/i.test(model)) drop('effort');
    else drop('frequencyPenalty', 'presencePenalty', 'stop');
  }
  return out;
}

function buildRequest(id, cfg, messages, opts) {
  opts = opts || {};
  const { p, base } = baseOf(id, cfg);
  const model = (cfg && cfg.model) || p.defaultModel;
  if (!model) throw new Error('Choose a model for ' + p.label + '.');
  const a = modelParams(id, model, opts);
  if (p.kind === 'anthropic') {
    const body = { model, max_tokens: a.maxTokens || 8192, messages, stream: true };
    if (opts.system) body.system = opts.system;
    for (const k of ['temperature', 'topP', 'topK']) if (k in a) body[WIRE[k]] = a[k];
    if (a.stop) body.stop_sequences = a.stop;
    if (a.effort) body.output_config = { effort: a.effort };
    return {
      url: base + '/messages',
      headers: { 'content-type': 'application/json', 'x-api-key': (cfg && cfg.apiKey) || '', 'anthropic-version': '2023-06-01' },
      body, stream: 'anthropic',
    };
  }
  const headers = { 'content-type': 'application/json' };
  if (p.kind === 'responses') {
    const body = { model, ...(opts.system ? { instructions: opts.system } : {}), input: messages.map(m => ({ role: m.role, content: m.content })), store: false, stream: true };
    if (a.effort) body.reasoning = { effort: a.effort };
    return { url: base + '/responses', headers: { ...headers, Authorization: 'Bearer ' + ((cfg && cfg.apiKey) || '') }, body, stream: 'responses' };
  }
  if (cfg && cfg.apiKey) headers.Authorization = 'Bearer ' + cfg.apiKey;
  if (id === 'openrouter') { headers['HTTP-Referer'] = 'https://scripty.app'; headers['X-Title'] = 'Scripty'; }
  const body = { model, messages: opts.system ? [{ role: 'system', content: opts.system }, ...messages] : messages, stream: true };
  const names = { ...WIRE, ...WIRE_FOR[id] };
  if (id === 'ollama') {
    // Native API: Ollama's OpenAI-compatible endpoint has no way to set the context window, top_k, min_p or repeat_penalty.
    const { effort, keepAlive, ...rest } = a;
    if (Object.keys(rest).length) body.options = Object.fromEntries(Object.entries(rest).map(([k, v]) => [names[k], v]));
    if (effort) body.think = effort === 'none' ? false : effort;
    if (keepAlive != null) body.keep_alive = keepAlive < 0 ? -1 : keepAlive + 'm';
    return { url: base.replace(/\/v1$/, '') + '/api/chat', headers, body, stream: 'ollama' };
  }
  for (const [k, v] of Object.entries(a)) body[names[k]] = v;
  return { url: base + '/chat/completions', headers, body, stream: 'openai' };
}

// "stop", "seed" and "think" are everyday words, so those must be quoted or called a parameter to count.
const named = w => new RegExp('["\'`]' + w + '["\'`]|\\b' + w + ' (parameter|field|value)|(parameter|field|argument)s?:? ["\'`]?' + w + '\\b');
const DROPPABLE = { temperature: /\btemperature\b/, top_p: /\btop_p\b/, top_k: /\btop_k\b/, min_p: /\bmin_p\b/, frequency_penalty: /\bfrequency_?penalty\b/i,
  presence_penalty: /\bpresence_?penalty\b/i, repetition_penalty: /\brepetition_penalty\b/, repeat_penalty: /\brepeat_penalty\b/, random_seed: /\brandom_seed\b/,
  reasoning_effort: /\breasoning_?effort\b/i, reasoning: /\breasoning\b/i, output_config: /\beffort\b|\boutput_config\b/, stop_sequences: /\bstop_sequences\b/,
  seed: named('seed'), stop: named('stop'), think: new RegExp(named('think').source + '|\\bthinking\\b|\\.think\\b') };
const UNSUPPORTED = /unsupported|not (yet )?support|unknown|unrecogni[sz]ed|unexpected|not (permitted|allowed)|deprecated|must be one of|cannot unmarshal|cannot (both )?be (both )?specified/i;

/** A model refused an optional setting: remove it from the body and return its name(s), or [] when the error is about something else. */
function dropRejected(body, status, text) {
  if (status !== 400 && status !== 422) return [];
  let param = '', msg = String(text || '');
  try { const e = JSON.parse(msg).error; param = (e && e.param) || ''; if (e) msg = typeof e === 'string' ? e : String(e.message || msg) + ' ' + String(e.code || ''); } catch { /* not JSON */ }
  if (!UNSUPPORTED.test(msg)) return [];
  const out = [];
  for (const box of [body, body.options || {}]) for (const k of Object.keys(DROPPABLE)) {
    if (k in box && (param ? param === k || String(param).startsWith(k + '.') : DROPPABLE[k].test(msg))) { delete box[k]; out.push(k); }
  }
  return out;
}

function modelsRequest(id, cfg) {
  const { p, base } = baseOf(id, cfg);
  if (p.kind === 'anthropic') {
    return { url: base + '/models?limit=100', headers: { 'x-api-key': (cfg && cfg.apiKey) || '', 'anthropic-version': '2023-06-01' } };
  }
  const headers = {};
  if (cfg && cfg.apiKey) headers.Authorization = 'Bearer ' + cfg.apiKey;
  return { url: base + '/models', headers };
}

function parseModels(json) {
  const list = Array.isArray(json) ? json : (json && (json.data || json.models)) || []; // Together answers with the bare list
  const ids = list.map(m => String(m.id || m.name || m.model || '').replace(/^models\//, '')).filter(Boolean);
  return [...new Set(ids)].sort();
}

// Mistral sends reasoning as a list of parts: only its text parts belong to the reply.
const words = c => (Array.isArray(c) ? c.map(x => (x && x.type === 'text' && x.text) || '').join('') : typeof c === 'string' ? c : '');

// Returns push(chunkText) -> array of text deltas. Buffers partial SSE events between chunks.
function createStreamParser(kind) {
  let buf = '';
  push.done = false; // the reply's own end marker has arrived. A stream that just stops was cut. The responses route: only its 'completed' or 'incomplete' counts
  push.stop = ''; // normalized: 'length' = cut off by the output limit, 'refusal' = declined
  return push;
  function push(chunk) {
    if (push.failed) throw push.failed;
    buf += chunk;
    const events = buf.split(kind === 'ollama' ? /\r?\n/ : /\r?\n\r?\n/); // Ollama streams one JSON object per line
    buf = events.pop();
    const out = [];
    for (const ev of events) {
      const data = kind === 'ollama' ? ev.trim() : ev.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n');
      if (data === '[DONE]' && kind !== 'responses') push.done = true;
      if (!data || data === '[DONE]') continue;
      let obj;
      try { obj = JSON.parse(data); } catch { continue; }
      if (kind === 'responses') {
        const r = obj.response || {};
        if (obj.type === 'response.output_text.delta' && typeof obj.delta === 'string') out.push(obj.delta);
        else if (obj.type === 'response.refusal.delta') push.stop = 'refusal';
        else if (obj.type === 'response.completed') push.done = true;
        else if (obj.type === 'response.incomplete') { push.done = true; push.stop = (r.incomplete_details && r.incomplete_details.reason) === 'content_filter' ? 'refusal' : 'length'; }
        else if (obj.type === 'response.failed' || obj.type === 'error') { const e = r.error || obj.error || obj; push.failed = Object.assign(new Error(e.message || 'Provider error'), { code: String(e.code || '') }); if (!out.length) throw push.failed; return out; } // what came with it is handed over first
        continue;
      }
      if (obj.error || obj.type === 'error') {
        const e = obj.error || {};
        throw new Error(e.message || (typeof e === 'string' ? e : 'Provider error'));
      }
      if (kind === 'anthropic') {
        if (obj.type === 'message_delta' && obj.delta) push.stop = stopReason(obj.delta.stop_reason) || push.stop;
        if (obj.type === 'content_block_delta' && obj.delta && obj.delta.type === 'text_delta') out.push(obj.delta.text);
      } else if (kind === 'ollama') {
        push.stop = stopReason(obj.done_reason) || push.stop;
        if (obj.message && obj.message.content) out.push(obj.message.content);
      } else {
        const c = obj.choices && obj.choices[0];
        if (c) push.stop = stopReason(c.finish_reason) || push.stop;
        const t = words(c && c.delta && c.delta.content);
        if (t) out.push(t);
      }
      if (push.stop || obj.type === 'message_stop' || obj.done === true) push.done = true; // a stop reason, or Anthropic's and Ollama's own marker
    }
    return out;
  }
}
const stopReason = r => (r === 'max_tokens' || r === 'model_context_window_exceeded' ? 'length' : r === 'content_filter' ? 'refusal' : r || '');
/** Text and stop reason of a whole (non-streamed) reply. */
function parseReply(kind, j) {
  if (kind === 'anthropic') return { text: (j.content || []).map(c => c.text || '').join(''), stop: stopReason(j.stop_reason) };
  if (kind === 'responses') return { text: (Array.isArray(j.output) ? j.output : []).flatMap(o => (o && Array.isArray(o.content) ? o.content : [])).map(c => (c && c.type === 'output_text' ? c.text || '' : '')).join(''), stop: j.status !== 'incomplete' ? '' : (j.incomplete_details && j.incomplete_details.reason) === 'content_filter' ? 'refusal' : 'length' };
  if (kind === 'ollama') return { text: (j.message && j.message.content) || '', stop: stopReason(j.done_reason) };
  const c = (j.choices && j.choices[0]) || {};
  return { text: words(c.message && c.message.content), stop: stopReason(c.finish_reason) };
}

module.exports = { PROVIDERS, buildRequest, modelsRequest, parseModels, createStreamParser, parseReply, cleanAI, dropRejected, PARAMS };
