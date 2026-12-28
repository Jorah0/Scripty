'use strict';
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, nativeTheme, Menu, globalShortcut, powerSaveBlocker, clipboard, session, utilityProcess } = require('electron');
const K = require('./src/core/scriptkit.js');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const P = require('./src/core/providers.js');
const C = require('./src/core/clips.js');
const ScriptSearch = require('./src/core/scriptsearch.js');
const W = require('./src/core/wav.js');
const ML = require('./src/core/modellab.js');
const Ph = require('./src/core/phrases.js');
const F = require('./src/core/scriptfile.js');
const { execFile } = require('child_process');
const { createRouting, cleanEvent } = require('./src/core/routing.js');
const { createRouteLink } = require('./src/core/routelink.js');
const { createTether } = require('./src/core/tether.js');
const { createRemote, apkFor } = require('./src/core/remote.js');
const { createVoice } = require('./src/core/voice.js');
const { createPacks } = require('./src/core/packs.js');
const { createSoundMaker } = require('./src/core/soundmaker.js');
const { createAiApps } = require('./src/core/aiapps.js');
const { createChatGPT } = require('./src/core/chatgpt.js');
const QRCode = require('qrcode');

const SMOKE = process.argv.includes('--smoke');
const SHOT_DIR = (process.argv.find(a => a.startsWith('--shot=')) || '').slice(7);
if (SMOKE) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-smoke-')));
app.setName('Scripty');
if (process.platform === 'win32') app.setAppUserModelId('app.scripty.studio');

const dataPath = (...p) => path.join(app.getPath('userData'), ...p);
const CONFIG = () => dataPath('config.json');
const SFX_DIR = () => dataPath('sfx');
const SFX_INDEX = () => dataPath('sfx', 'library.json');
const PROJECTS = () => dataPath('projects');

function readJSON(p, def) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; } }
function writeJSON(p, v) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2), { flush: true }); // on the disk before the rename is: a power cut never leaves an empty file in its place
  fs.renameSync(tmp, p); // atomic replace: a crash mid-write never corrupts the original
}
/** The user's work. A file that is there but cannot be read is an error, never an empty answer that the next save would write over it. Not there: undefined. */
function readKept(p, what, ok) {
  try { const v = JSON.parse(fs.readFileSync(p, 'utf8')); if (!ok(v)) throw new Error('not what belongs in it'); return v; }
  catch (e) { if (e.code === 'ENOENT') return undefined; throw new Error('Could not read ' + what + ' (' + (e.code || 'invalid JSON') + '). Nothing was changed.' + (fs.existsSync(p + '.bak') ? ' A backup is in ' + path.basename(p) + '.bak.' : '')); }
}
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
/** Settings: without them Scripty starts with the usual ones, but what could not be read is copied before the first save writes over it. */
const unread = new Set();
function readSettings(p) {
  for (let tries = 0; ; tries++) {
    try { const v = JSON.parse(fs.readFileSync(p, 'utf8')); if (isObject(v)) return v; }
    catch (e) {
      if (e.code === 'ENOENT') return {};
      if (e.code && tries < 10) { for (const t = Date.now(); Date.now() - t < 50;); continue; } // another program holds it for a moment
    }
    unread.add(p); return {};
  }
}
function writeSettings(p, v) {
  if (unread.has(p) && fs.existsSync(p)) fs.copyFileSync(p, p + '.bad-' + Date.now()); // no copy, no save
  unread.delete(p);
  writeJSON(p, v);
}

const DEFAULT_SETTINGS = {
  theme: 'dark', accent: 'violet', editorFont: 'sans', editorSize: 16, temperature: 0.8, maxTokens: 8192,
  topP: null, topK: null, minP: null, frequencyPenalty: null, presencePenalty: null, repeatPenalty: null, seed: null, stop: '', effort: '', numCtx: null, keepAlive: null,
  sfxVolume: 0.8, defaultType: 'youtube', readRate: 1, readSfx: true, minimizeOnClose: true, openAtLogin: false, aiVoice: false,
};
// Start with Windows. The portable build runs from a temp copy, so register the real exe it was launched from.
function applyLoginItem() {
  if (!app.isPackaged) return; // dev runs would register electron.exe
  app.setLoginItemSettings({ openAtLogin: !!config.settings.openAtLogin, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--autostart'] });
}
function loadConfig() {
  const c = readSettings(CONFIG());
  return { settings: { ...DEFAULT_SETTINGS, ...(c.settings || {}) }, providers: c.providers || {}, keys: c.keys || {}, voice: c.voice || null,
    remote: { enabled: false, port: 47830, devices: [], ...(c.remote || {}) } };
}
let config;
const saveConfig = () => writeSettings(CONFIG(), config);

// ---------- API keys: encrypted with the OS keystore (DPAPI on Windows); never sent to the renderer ----------
const ENV_KEYS = { anthropic: ['ANTHROPIC_API_KEY'], openai: ['OPENAI_API_KEY'], gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  openrouter: ['OPENROUTER_API_KEY'], groq: ['GROQ_API_KEY'], mistral: ['MISTRAL_API_KEY'], deepseek: ['DEEPSEEK_API_KEY'],
  xai: ['XAI_API_KEY'], together: ['TOGETHER_API_KEY'], elevenlabs: ['ELEVENLABS_API_KEY'] };
function envKey(id) { for (const k of ENV_KEYS[id] || []) if (process.env[k]) return process.env[k]; return ''; }
function encKey(k) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('This PC cannot encrypt the key, so Scripty does not keep it.');
  return { enc: true, data: safeStorage.encryptString(k).toString('base64') };
}
const encOrNull = k => (safeStorage.isEncryptionAvailable() ? encKey(k) : null); // for the modules that say it in their own words
function decKey(e) { // enc: false was written by older versions
  if (!e) return '';
  try { return e.enc ? safeStorage.decryptString(Buffer.from(e.data, 'base64')) : Buffer.from(e.data, 'base64').toString(); } catch { return ''; }
}
function providerCfg(id, override) {
  const saved = config.providers[id] || {}, apiKey = (decKey(config.keys[id]) || envKey(id)).trim();
  // Said here, without the key: fetch would put the whole of it in its own error, and that is shown and stored.
  if (/[^\x20-\x7e]/.test(apiKey)) throw new Error((P.PROVIDERS[id] || { label: id }).label + ': the API key contains characters that cannot be part of a key. Paste it again on the Providers page, or correct the environment variable.');
  return { ...saved, ...(override || {}), apiKey };
}
function publicProviders() {
  const out = {};
  for (const [id, p] of Object.entries(P.PROVIDERS)) {
    const saved = config.providers[id] || {};
    const keyStatus = decKey(config.keys[id]) ? 'saved' /* one that cannot be decrypted any more is no key */ : envKey(id) ? 'env' : 'none';
    out[id] = { id, label: p.label, vendor: p.vendor, kind: p.kind, color: p.color, params: P.PARAMS[id], local: !!p.local, needsKey: p.needsKey, keyUrl: p.keyUrl,
      defaultBaseUrl: p.baseUrl, baseUrl: saved.baseUrl || '', model: saved.model || p.defaultModel, models: saved.models || p.models,
      enabled: saved.enabled != null ? saved.enabled : false, keyStatus,
      plan: !!p.plan, ready: p.plan ? chatgpt.status().plan : !p.needsKey || keyStatus !== 'none' };
  }
  return out;
}

// ---------- AI streaming ----------
// A stored key must only travel to that vendor's own URL; only local/custom servers take a renderer-supplied URL.
const urlOverridable = id => !!(Object.hasOwn(P.PROVIDERS, id) && (P.PROVIDERS[id].local || id === 'custom'));
const running = new Map();
function friendlyError(id, err, status, bodyText) {
  const p = P.PROVIDERS[id] || { label: id }, code = err && err.cause && err.cause.code;
  if (code === 'UND_ERR_HEADERS_TIMEOUT' || code === 'UND_ERR_BODY_TIMEOUT') return p.label + ': no answer for 5 minutes, so the connection was closed. Try a smaller model or a shorter script.';
  if (p.plan) return status ? chatgpt.explain(status, bodyText) : err && err.code ? chatgpt.explain(0, '', err.code) : 'ChatGPT plan: ' + String((err && err.message) || 'the request failed.').slice(0, 300);
  let msg = bodyText || (err && err.message) || 'Request failed';
  try { const j = JSON.parse(bodyText); msg = (j.error && (j.error.message || j.error)) || j.message || msg; } catch { /* not JSON */ }
  const { apiKey } = providerCfg(id);
  if (apiKey) msg = String(msg).split(apiKey).join('[key]');
  if (status === 401) return p.label + ': the API key was rejected (401). Check it on the Providers page.';
  if (status === 403) return p.label + ': not allowed (403). ' + String(msg).slice(0, 400) + (apiKey ? ' (If that does not explain it, check the API key on the Providers page.)' : ''); // also moderation, no credits, a country
  if (status === 404) return p.label + ': not found (404). The model name may be wrong — use "Load models". ' + msg;
  if (status === 429) return p.label + ': rate limited or out of credit (429). ' + msg;
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND') return p.label + ': cannot reach ' + ((urlOverridable(id) && providerCfg(id).baseUrl) || p.baseUrl) + (p.local ? ' — is it running?' : ' — check your connection.');
  return p.label + (status ? ' (' + status + ')' : '') + ': ' + String(msg).slice(0, 400);
}
/** A vendor's own address never sends us elsewhere: a redirect would take the key and the script along. A server the user typed may. */
const stayPut = id => (urlOverridable(id) ? {} : { redirect: 'error' });
/** Node ends a request after five minutes without a byte. A model on the user's own PC may need longer for its first word, and Stop is always there. */
let noLimit = null;
function patient(id) {
  if (!urlOverridable(id)) return {};
  void Response; // loads Node's fetch, which brings the class with it: it cannot be required
  const usual = globalThis[Symbol.for('undici.globalDispatcher.1')];
  noLimit = noLimit || (usual && usual.constructor.name === 'Agent' && new usual.constructor({ headersTimeout: 0, bodyTimeout: 0 }));
  return noLimit ? { dispatcher: noLimit } : {};
}

async function streamAI(sender, req) {
  const { reqId, provider, model, baseUrl, system, messages, params } = req;
  const p = Object.hasOwn(P.PROVIDERS, provider) && P.PROVIDERS[provider];
  if (!p) throw new Error('Unknown provider ' + provider);
  const cfg = providerCfg(provider, { ...(model ? { model } : {}), ...(baseUrl && urlOverridable(provider) ? { baseUrl } : {}) });
  if (p.needsKey && !cfg.apiKey) throw new Error(p.label + ' has no API key yet. Add one on the Providers page.');
  const ctrl = new AbortController();
  ctrl.plan = !!p.plan;
  running.set(reqId, ctrl); // before anything is waited for: Stop has to find it
  const stopped = text => { if (ctrl.signedOut) throw new Error('ChatGPT plan: you signed out before the reply was complete.'); return { text, cancelled: true }; };
  let r;
  try {
    if (p.plan) cfg.apiKey = await chatgpt.access(); // the user's plan: never an API key in its place, and never the other way round
    if (ctrl.signal.aborted) { running.delete(reqId); return stopped(''); }
    r = P.buildRequest(provider, cfg, messages, { ...params, system });
  } catch (e) { running.delete(reqId); throw e; }
  let full = '';
  const dropped = [];
  let renewed = false;
  const done = stop => {
    if (p.plan && stop === 'refusal') throw new Error('ChatGPT plan: the model declined to finish this reply.'); // only a complete reply counts
    if (!full.trim() && stop === 'length') throw new Error(p.label + ': the model used its whole output budget before writing anything. Raise "Max output length" or lower "Reasoning effort" in Settings.');
    if (!full.trim() && stop === 'refusal') throw new Error(p.label + ' declined this request.');
    return { text: full, stop, dropped };
  };
  try {
    let res;
    for (;;) {
      let errText;
      try {
        res = await (p.plan ? planFetch : fetch)(r.url, { method: 'POST', headers: r.headers, body: JSON.stringify(r.body), signal: ctrl.signal, ...stayPut(provider), ...patient(provider) });
        if (res.ok) break;
        errText = await res.text();
      } catch (e) { if (ctrl.signal.aborted) return stopped(full); throw new Error(friendlyError(provider, e)); }
      if (p.plan && res.status === 401 && !renewed) { renewed = true; cfg.apiKey = await chatgpt.access(cfg.apiKey); r.headers.Authorization = 'Bearer ' + cfg.apiKey; continue; }
      // Each pass removes at least one optional setting this model refused, so the loop ends.
      const bad = P.dropRejected(r.body, res.status, errText);
      if (!bad.length) throw new Error(friendlyError(provider, null, res.status, errText));
      dropped.push(...bad);
    }
    const send = (text) => { full += text; if (!sender.isDestroyed()) sender.send('ai:event', { reqId, type: 'chunk', text }); };
    if ((res.headers.get('content-type') || '').includes('application/json')) {
      let j; // server ignored stream:true
      try { j = await res.json(); } catch (e) { if (ctrl.signal.aborted) return stopped(full); throw new Error(friendlyError(provider, e)); }
      const reply = P.parseReply(r.stream, j);
      if (p.plan && j.status !== 'completed' && reply.stop !== 'length') throw new Error(j.error ? chatgpt.explain(0, JSON.stringify(j), String(j.error.code || '')) : 'ChatGPT plan: the reply ended before it was complete.');
      send(reply.text);
      return done(reply.stop);
    }
    const parse = P.createStreamParser(r.stream);
    const dec = new TextDecoder();
    try {
      for await (const chunk of res.body) {
        for (const t of parse(dec.decode(chunk, { stream: true }))) send(t);
      }
      for (const t of parse(dec.decode() + '\n\n')) send(t);
    } catch (e) {
      if (ctrl.signal.aborted) return stopped(full);
      throw new Error(friendlyError(provider, e));
    }
    if (p.plan && !parse.done) throw new Error('ChatGPT plan: the reply ended before it was complete.');
    return done(parse.done ? parse.stop : 'cut'); // the stream just stopped. Not an error: some servers never say that they are done
  } finally { running.delete(reqId); }
}

async function fetchJSON(url, headers, ms, more) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 15000);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal, ...more });
    const text = await res.text();
    if (!res.ok) { const e = new Error(text); e.status = res.status; throw e; }
    return JSON.parse(text);
  } finally { clearTimeout(t); }
}

// ---------- Model Lab: hardware probe, catalog, learning examples, training kits ----------
const LAB = () => dataPath('lab.json');
const EXAMPLES = () => dataPath('lab-examples.json');
const readList = (p, what) => readKept(p, 'your ' + what, Array.isArray) || [];
function writeList(p, list) {
  if (fs.existsSync(p)) fs.copyFileSync(p, p + '.bak');
  writeJSON(p, list);
}
const readExamples = () => readList(EXAMPLES(), 'training examples');
const writeExamples = list => writeList(EXAMPLES(), list);
// ponytail: one file, rewritten for each generation; a line per generation if thousands of them ever feel slow
const PHRASES = () => dataPath('phrases.json');
const readPhrases = () => readList(PHRASES(), 'phrases');
// The sound library. Everything that changes it reads it with readLib, so that a file edited by hand with a typo is never replaced.
let soundFiles = null; // id -> file name, for soundFile()
const readLib = () => readList(SFX_INDEX(), 'sound library');
const writeLib = list => { soundFiles = null; writeList(SFX_INDEX(), list); };
/** An offer asks for hundreds of sounds in one go: the library is read once for all of them, then forgotten, so it is never an old one. */
function soundFile(id) {
  if (!soundFiles) {
    const l = readJSON(SFX_INDEX(), []);
    soundFiles = new Map((Array.isArray(l) ? l : []).filter(s => s && s.file).map(s => [s.id, s.file]));
    setImmediate(() => { soundFiles = null; });
  }
  return soundFiles.get(id);
}
const LAB_KEYS = ['profile', 'workload', 'route', 'design', 'base', 'loraRank', 'tokenizer', 'name', 'epochs', 'teacher', 'autoLearn', 'filters'];
const str = (v, n) => String(v == null ? '' : v).slice(0, n);

function probeHardware() {
  const cpus = os.cpus();
  const hw = { host: os.hostname(), cpu: (cpus[0] || {}).model || '', cores: cpus.length, ramGiB: os.totalmem() / ML.GiB,
    diskFreeGiB: null, gpus: [], telemetry: 'nvidia-smi', at: Date.now() };
  try { const s = fs.statfsSync(app.getPath('userData')); hw.diskFreeGiB = s.bavail * s.bsize / ML.GiB; } catch { /* unsupported FS */ }
  return new Promise(resolve => {
    // ponytail: NVIDIA only (nvidia-smi ships with the driver); AMD/Intel/Apple fall back to a manual profile.
    execFile('nvidia-smi', ['--query-gpu=name,memory.total,memory.free,driver_version', '--format=csv,noheader,nounits'], { timeout: 5000, windowsHide: true }, (err, out) => {
      if (err) { hw.telemetry = 'unavailable'; return resolve(hw); }
      hw.gpus = String(out).trim().split(/\r?\n/).filter(Boolean).map(l => {
        const [name, total, free, driver] = l.split(',').map(s => s.trim());
        return { name, totalGiB: Number(total) / 1024, freeGiB: Number(free) / 1024, driver };
      });
      resolve(hw);
    });
  });
}
const ollamaBase = () => String(providerCfg('ollama').baseUrl || P.PROVIDERS.ollama.baseUrl).replace(/\/+$/, '').replace(/\/v1$/, '');
async function postJSON(url, body, ms) {
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), ms || 15000);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
    if (!res.ok) throw new Error(res.status + ' ' + (await res.text()).slice(0, 200));
    return await res.json();
  } finally { clearTimeout(t); }
}
async function labCatalog(q, withHF) {
  const items = [], sources = [];
  const base = ollamaBase();
  try {
    const tags = ((await fetchJSON(base + '/api/tags', {}, 6000)).models || []).slice(0, 80);
    const shows = await Promise.all(tags.map(t => postJSON(base + '/api/show', { model: t.name }, 8000).catch(() => null)));
    tags.forEach((t, i) => items.push(ML.variantFromOllama(t, shows[i])));
    sources.push({ id: 'ollama', label: 'Ollama · ' + base, ok: true, count: tags.length, at: Date.now() });
  } catch (e) { sources.push({ id: 'ollama', label: 'Ollama · ' + base, ok: false, error: e.name === 'AbortError' ? 'timed out' : 'not reachable — is Ollama running?' }); }
  if (withHF) {
    const url = 'https://huggingface.co/api/models?filter=gguf&sort=downloads&limit=40' + (q ? '&search=' + encodeURIComponent(String(q).slice(0, 100)) : '') +
      ['gguf', 'downloads', 'likes', 'pipeline_tag', 'tags'].map(x => '&expand[]=' + x).join('');
    try {
      const list = await fetchJSON(url, {}, 12000);
      for (const m of list) items.push(ML.variantFromHF(m));
      sources.push({ id: 'huggingface', label: 'Hugging Face Hub (GGUF)', ok: true, count: list.length, at: Date.now(), partial: true });
    } catch (e) { sources.push({ id: 'huggingface', label: 'Hugging Face Hub', ok: false, error: e.status ? 'HTTP ' + e.status : 'not reachable' }); }
  }
  return { items, sources };
}
const pulls = new Map();
async function labPull(sender, name) {
  if (!/^[\w.:/-]{1,200}$/.test(name)) throw new Error('Bad model name');
  const ctrl = new AbortController();
  pulls.set(name, ctrl);
  try {
    const res = await fetch(ollamaBase() + '/api/pull', { method: 'POST', body: JSON.stringify({ model: name, stream: true }), signal: ctrl.signal });
    if (!res.ok) throw new Error('Ollama: ' + (await res.text()).slice(0, 200));
    let buf = '';
    for await (const chunk of res.body) {
      buf += Buffer.from(chunk).toString();
      const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) {
        let j; try { j = JSON.parse(l); } catch { continue; }
        if (j.error) throw new Error('Ollama: ' + j.error);
        if (!sender.isDestroyed()) sender.send('lab:event', { name, status: j.status, completed: j.completed, total: j.total });
      }
    }
    return true;
  } catch (e) { if (ctrl.signal.aborted) return false; throw e; } finally { pulls.delete(name); }
}
function cleanExample(x) {
  return { id: crypto.randomUUID(), createdAt: Date.now(), label: str(x.label, 120), provider: str(x.provider, 40), model: str(x.model, 120),
    system: str(x.system, 20000), user: str(x.user, 60000), output: str(x.output, 60000), teacher: '', teacherModel: '' };
}
function exportKit(o) {
  o = o || {};
  const design = o.design ? Object.fromEntries([...ML.ARCH_FIELDS.map(k => [k, Number(o.design[k])]), ['tied', !!o.design.tied]]) : null;
  const opts = { mode: o.route === 'lora' ? 'lora' : 'scratch', design, base: str(o.base, 120), name: o.name, tokenizer: o.tokenizer === 'new' ? 'new' : str(o.tokenizer, 120),
    lora: { rank: o.loraRank }, epochs: o.epochs, context: o.context, ai: P.cleanAI(config.settings) };
  if (opts.tokenizer !== 'new' && !/^[\w.-]+\/[\w.-]+$/.test(opts.tokenizer)) opts.tokenizer = 'new';
  const kit = ML.trainingKit(opts);
  const examples = readExamples();
  const ds = ML.buildDataset(examples);
  if (!ds.train.length) throw new Error('No training examples yet. Turn on "Learn from results I accept" or press Teach on an AI result first.');
  const dir = dataPath('lab', 'kits', ML.safeName(o.name) + '-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, body] of Object.entries(kit)) fs.writeFileSync(path.join(dir, f), body);
  fs.writeFileSync(path.join(dir, 'train.jsonl'), ds.train.join('\n') + (ds.train.length ? '\n' : ''));
  fs.writeFileSync(path.join(dir, 'eval.jsonl'), ds.eval.join('\n') + (ds.eval.length ? '\n' : ''));
  const sha = crypto.createHash('sha256').update(ds.train.join('\n') + '\u0000' + ds.eval.join('\n')).digest('hex');
  writeJSON(path.join(dir, 'design.json'), { mode: opts.mode, design, base: opts.base || null, tokenizer: opts.tokenizer, params: design && opts.mode === 'scratch' ? ML.paramCount(design) : null, createdAt: new Date().toISOString() });
  writeJSON(path.join(dir, 'manifest.json'), { datasetSha256: sha, datasetHash: ds.hash, train: ds.train.length, eval: ds.eval.length,
    teacherTargets: examples.filter(e => e.teacher).length, sources: [...new Set(examples.map(e => e.provider + '/' + e.model))], scripty: app.getVersion() });
  shell.openPath(dir);
  return { dir, train: ds.train.length, eval: ds.eval.length, hash: sha.slice(0, 12) };
}

// ---------- sound hotkeys: work system-wide (e.g. while OBS or a game has focus) when "global" is on ----------
const HOTKEY_ACTIONS = ['next', 'source', 'replay', 'stop', 'aivoice', 'music', 'follow'];
function applyHotkeys(hk) {
  globalShortcut.unregisterAll();
  const failed = [];
  if (hk && hk.global) for (const a of HOTKEY_ACTIONS) {
    const acc = String(hk[a] || '');
    if (!acc) continue;
    let ok = false;
    try { ok = globalShortcut.register(acc, () => tell('hotkey', a)); } catch { /* invalid accelerator */ }
    if (!ok) failed.push(acc); // taken by another app, or not a valid key
  }
  return { failed };
}

// ---------- window ----------
let win, quitting = false, awake = null;
/** Reading aloud means minutes without input, often with a recorder covering the window: keep the screen on and the timers exact. */
function setAwake(on, wc) {
  // The self-check never throttles: minutes without input let Windows count the window as hidden, and every timer would wait a second.
  if (wc) wc.setBackgroundThrottling(!on && !SMOKE);
  if (on && awake == null) awake = powerSaveBlocker.start('prevent-display-sleep');
  if (!on && awake != null) { powerSaveBlocker.stop(awake); awake = null; }
}
const THEME_BAR = { dark: { color: '#0b0d12', symbolColor: '#c7cede' }, light: { color: '#f6f7fb', symbolColor: '#3b4252' } };
function barFor(theme) { const t = theme === 'system' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : theme; return { ...(THEME_BAR[t] || THEME_BAR.dark), height: 46 }; }

function createWindow() {
  const theme = config.settings.theme;
  nativeTheme.themeSource = theme;
  // The self-check delivers a late script late: startup must not depend on how fast the files arrive.
  if (SMOKE) session.defaultSession.webRequest.onBeforeRequest((d, cb) => setTimeout(() => cb({}), d.url.endsWith('/route/player.js') && d.url.startsWith('file:') ? 1200 : 0));
  win = new BrowserWindow({
    // Shown immediately (the dark backgroundColor avoids a white flash). Waiting for 'ready-to-show' left the app
    // running with an invisible window on some launches, and every later click then did nothing.
    width: 1480, height: 920, minWidth: 1100, minHeight: 680, show: true, title: 'Scripty',
    backgroundColor: barFor(theme).color, icon: path.join(__dirname, 'assets', 'icon.png'),
    titleBarStyle: 'hidden', titleBarOverlay: barFor(theme),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true, backgroundThrottling: !SMOKE },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  let closing = false;
  win.on('close', (e) => {
    if (closing || SMOKE) return;
    // ponytail: X minimizes to the taskbar; closing it again while minimized (taskbar "Close window") really quits.
    if (config.settings.minimizeOnClose && !quitting && !win.isMinimized()) { e.preventDefault(); win.minimize(); return; }
    e.preventDefault(); closing = true;
    const done = () => { if (!win.isDestroyed()) win.destroy(); };
    const timer = setTimeout(done, 2500);
    win.webContents.executeJavaScript('window.__scripty && window.__scripty.flush()').catch(() => {}).then(async saved => {
      if (saved !== false) return done(); // also a broken window, which could never be closed otherwise
      clearTimeout(timer); closing = quitting = false; // X means what it did before
      if (win.isMinimized()) win.restore();
      const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Keep open', 'Quit anyway'], defaultId: 0, cancelId: 0, noLink: true, message: 'The script could not be saved', detail: 'If you quit now, what you wrote since the last save is lost. The disk may be full, or another program may be holding the file.' });
      if (r.response === 1) done();
    });
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  let crashed = 0;
  /** A window whose page died stays blank for good: load it again, from the last autosave. Dying again within a minute is not tried for ever. */
  const revive = async why => {
    if (SMOKE || closing || !why || why.reason === 'clean-exit') return;
    const again = Date.now() - crashed < 60000; crashed = Date.now();
    if (again) {
      const r = await dialog.showMessageBox(win, { type: 'error', buttons: ['Try again', 'Quit'], defaultId: 0, cancelId: 0, noLink: true, message: 'Scripty stopped working twice', detail: 'Your script is as it was at the last autosave.' });
      if (r.response === 1) { if (!win.isDestroyed()) win.destroy(); return; }
    }
    setImmediate(() => { if (!win.isDestroyed()) win.webContents.reload(); }); // not from inside the event itself
  };
  for (const ev of ['render-process-gone', 'did-start-loading']) win.webContents.on(ev, (e, why) => { setAwake(false); if (routing) routing.silence(); if (ev === 'render-process-gone') revive(why); }); // a reload or crash cannot say it stopped
  win.on('closed', () => setAwake(false));
  win.webContents.on('context-menu', (e, params) => {
    const items = [];
    for (const s of params.dictionarySuggestions || []) items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
    if (params.misspelledWord) items.push({ label: 'Add to dictionary', click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord) }, { type: 'separator' });
    if (params.isEditable) items.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' });
    else if (params.selectionText) items.push({ role: 'copy' });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  if (SMOKE) runSmoke();
  else if (process.argv.includes('--autostart')) win.minimize(); // launched at login: sit in the taskbar
}

/** For the self-checks: waits for what should happen, however busy the PC is; false when it did not in time. */
const until = async (f, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise(r => setTimeout(r, 30))) if (await f()) return true; return false; };
function runSmoke() {
  const errors = [], ms = {}; let result = null, over = false;
  const finish = () => { if (over) return; over = true; console.log('SMOKE ' + JSON.stringify({ result, errors, ms })); app.exit(result === true && !errors.length ? 0 : 1); };
  setTimeout(() => { errors.push('self-check: not finished after 8 minutes'); finish(); }, 8 * 60000); // before verify.py gives up, which could not say how far it came
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message + ' @' + e.sourceId + ':' + e.lineNumber); });
  win.webContents.on('preload-error', (e, p, err) => errors.push('preload: ' + err));
  win.webContents.on('render-process-gone', (e, d) => { errors.push('renderer gone: ' + d.reason); finish(); }); // nothing it was asked is answered any more
  const seen = []; for (const ev of ['show', 'hide', 'minimize', 'restore', 'ready-to-show']) win.on(ev, () => seen.push(ev + ' ' + Math.round(performance.now()))); // seen a few times, never reproduced: leave evidence
  win.setAlwaysOnTop(true); // covered windows stop painting, which would make screenshots show stale frames
  const check = async () => {
    await new Promise(r => setTimeout(r, 1500));
    // The window must be visible without relying on 'ready-to-show'. Asked now: later, whoever sits here may have minimised it.
    if (!(await until(() => win.isVisible()))) errors.push('window: not visible after load: ' + JSON.stringify({ seen, minimized: win.isMinimized(), focused: win.isFocused(), bounds: win.getBounds() }));
    await win.webContents.executeJavaScript('until(() => { const f = Sound.onRouted(null); Sound.onRouted(f); return !!f || /Startup error/.test(document.getElementById("toasts").textContent); }, 15000)');
    const began = await win.webContents.executeJavaScript('({ toast: document.getElementById("toasts").textContent, routed: (() => { const f = Sound.onRouted(null); Sound.onRouted(f); return !!f; })() })');
    if (/Startup error/.test(began.toast) || !began.routed) errors.push('startup: ' + JSON.stringify(began));
    let lap = performance.now(); const took = k => { const n = performance.now(); ms[k] = Math.round(n - lap); lap = n; }; // where a slow self-check spends its time
    try { result = await win.webContents.executeJavaScript('window.__scripty.selfTest()'); } catch (e) { errors.push('selfTest threw: ' + e.message); }
    took('selfTest'); ms.inSelfTest = await win.webContents.executeJavaScript('window.__laps').catch(() => null);
    // and a second launch must bring a hidden one back
    win.hide(); win.webContents.setBackgroundThrottling(true); // hidden and throttled as in real use: the reader must unthrottle it itself
    try { const r = await win.webContents.executeJavaScript('window.__scripty.readerHidden()'); if (r !== true) errors.push('reader while hidden: ' + r); } catch (e) { errors.push('reader while hidden: ' + e.message); }
    await until(() => awake == null); // the reader's own has ended
    await win.webContents.executeJavaScript('(async () => { const t = editor().value; setEditorMode("perform"); editor().value = "[PAUSE 3s]"; refreshAnalysis(); tableRead(0); window.__t = t; return true; })()');
    if (!(await until(() => awake != null))) errors.push('table read: slow timers while another window covers Scripty');
    await win.webContents.executeJavaScript('stopRead(); editor().value = window.__t; refreshAnalysis(); setEditorMode("edit"); true');
    if (!(await until(() => awake == null))) errors.push('table read: the screen is kept on after it stopped');
    app.emit('second-instance', {}, [], process.cwd());
    if (!win.isVisible()) errors.push('window: second launch did not bring the hidden window back');
    if (SHOT_DIR) fs.mkdirSync(SHOT_DIR, { recursive: true });
    took('hidden');
    for (const f of [smokeRemote, smokeRouting, smokeVoice, smokePerforming, smokeLink, smokeAiApps]) { await f(errors); took(f.name.slice(5)); }
    if (SHOT_DIR) {
      for (const view of ['studio', 'scene', 'reader', 'perform', 'writers', 'providers', 'sounds', 'projects', 'scripts', 'settings', 'remote', 'lab', 'lab-design', 'models', 'light']) {
        try { await win.webContents.executeJavaScript('window.__scripty.show(' + JSON.stringify(view) + ')'); } catch (e) { errors.push('show ' + view + ': ' + e.message); }
        await new Promise(r => setTimeout(r, 500));
        fs.writeFileSync(path.join(SHOT_DIR, view + '.png'), (await win.webContents.capturePage()).toPNG());
      }
    }
  };
  win.webContents.once('did-finish-load', () => check().catch(e => errors.push('self-check: ' + e.message)).finally(finish)); // whatever breaks, it ends and says why
}

/** End-to-end routing check: the real page that OBS opens, in a hidden window that makes no sound, fed by the real reader. */
async function smokeRouting(errors) {
  const wait = ms => new Promise(r => setTimeout(r, ms)), js = c => win.webContents.executeJavaScript(c);
  let obs;
  try {
    await js('routeAdd("here")'); let row = routing.status().rows[0];
    await js('routeRowSet(' + JSON.stringify(row.id) + ', { on: true })'); await js('routeCopy(' + JSON.stringify(row.id) + ')');
    const link = copied;
    if (!link.startsWith('http://127.0.0.1:' + routing.status().port + '/route/#')) return errors.push('routing: no link on the clipboard');
    const ui = await js('document.documentElement.outerHTML + JSON.stringify(state.settings) + JSON.stringify(routeLinks)');
    if (ui.includes(link.split('#')[1])) errors.push('routing: the key reached the window');
    obs = new BrowserWindow({ show: false, webPreferences: { sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
    obs.webContents.setAudioMuted(true);
    obs.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push('routing page: ' + e.message); });
    await obs.loadURL(link);
    const on = c => obs.webContents.executeJavaScript(c);
    await on('window.__got = []; for (const k of ["playAs", "stopReceived"]) { const f = Sound[k]; Sound[k] = function (...a) { window.__got.push([k, a[0] && a[0].id, a[0] && a[0].blob ? a[0].blob.size : 0, a[3]]); return f.apply(this, a); }; } true');
    if (!(await until(() => routing.status().rows[0].online, 5000))) return errors.push('routing: the page did not connect');
    // a real library file, a built-in sound and a stop, through the real reader
    const id = await js('(async () => { const x = Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin(i / 8)); state.sfxLib = await api.clipTest(Wav.encode([x], 48000)); const s = state.sfxLib.at(-1); await setView("studio"); editor().value = "[SFX: routing test tone]\\nALEX: one two\\n[SFX: door knock]"; refreshAnalysis(); state.settings.readSfx = true; setEditorMode("perform"); return s.id; })()');
    if (!(await until(() => routing.status().rows[0].ready === 1, 5000))) errors.push('routing: the page did not fetch the sound: ' + JSON.stringify(routing.status().rows[0]));
    await js('(async () => { brief().wpm = 300; await readerStart(0); })()');
    let got; await until(async () => { got = await on('window.__got'); return got.some(g => g[1] === 'knock'); });
    if (!(got[0] && got[0][0] === 'playAs' && got[0][1] === id && got[0][2] > 100000 && got.some(g => g[1] === 'knock'))) errors.push('routing: the page played ' + JSON.stringify(got));
    // how far behind this PC it starts
    await on('window.__got = []; window.__t = 0; { const f = Sound.playAs; Sound.playAs = function (...a) { window.__t = performance.timeOrigin + performance.now(); return f.apply(this, a); }; } true');
    const sent = await js('(() => { playCueLabel("door knock"); return performance.timeOrigin + performance.now(); })()');
    await until(() => on('window.__t > 0'), 2000); const behind = (await on('window.__t')) - sent;
    if (!(behind > -1000 && behind < 500)) errors.push('routing: started ' + Math.round(behind) + ' ms behind'); // far below 0: it never started. 500 ms: as late as the page still plays a cue
    await js('Sound.stopAll(true)'); if (!(await until(() => on('window.__got.some(g => g[0] === "stopReceived")'), 2000))) errors.push('routing: Stop did not reach the page');
    // trying a sound stays here; a missing sound is reported by name
    await on('window.__got = []; true'); await js('playCueLabel("door knock", null, 1, true)'); await wait(200);
    if ((await on('window.__got')).some(g => g[0] === 'playAs')) errors.push('routing: trying a sound reached the page');
    await js('state.sfxLib.push({ id: "not-there-1", name: "Vanished sound", keywords: [], volume: 1, path: "C:/nowhere/x.wav" }); api.routeEvent({ type: "play", n: 1e9, id: "not-there-1", file: true, level: 1, v: { pitch: 1, gain: 1, offset: 0 }, volume: 1, max: 0 }); setView("routing")');
    if (!(await until(() => js('/missed: .*Vanished sound/.test(document.getElementById("routing-body").textContent)'), 3000))) errors.push('routing: a missed sound is not named on the page: ' + (await js('document.getElementById("routing-body").textContent')).slice(0, 300));
    await js('state.sfxLib.pop(); api.routeEvent({ type: "stop", n: 1e9 + 1 }); setView("studio")');
    // a real library file, from disk, through the mixer
    const peak = await js('(async () => { await Sound.route({ live: true }); const t = Sound.tap(); await t.ctx.setSinkId({ type: "none" }).catch(() => {}); await t.ctx.resume(); Sound.setVolume(1); Sound.setVariation(0); let top = 0, over = false; const x = new Float32Array(16384), level = () => { t.feed.getFloatTimeDomainData(x); return x.reduce((m, v) => Math.max(m, Math.abs(v)), 0); }; Sound.stopAll(true); await until(() => level() < 0.01); Sound.play(state.sfxLib.find(s => s.id === ' + JSON.stringify(id) + '), 2, true).then(() => { over = true; }); await until(() => { top = Math.max(top, level()); return over && top > 0.45; }, 5000); await t.ctx.setSinkId("").catch(() => {}); await Sound.route({}); Sound.setVariation(state.settings.sfxVary); return top; })()');
    if (Math.abs(peak - 0.5) > 0.05) errors.push('routing: a library file reached the mixer at ' + peak);
    // the same link open twice
    await on('window.__lost = 0; { const f = player.lost; player.lost = function (...a) { window.__lost++; return f.apply(this, a); }; } true');
    const twin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, backgroundThrottling: false } }); twin.webContents.setAudioMuted(true); await twin.loadURL(link); await until(() => on('window.__lost > 0'), 10000); await wait(6000);
    const lost = await on('window.__lost'); if (lost !== 1) errors.push('routing: two pages with one link fought over it: ' + lost);
    twin.destroy(); await until(() => !routing.status().rows[0].online, 5000); if (!(await until(() => routing.status().rows[0].online, 9000))) errors.push('routing: the first page did not come back');
    await on('window.__got = []; true'); await until(() => on('player.clock.ready'), 3000);
    // Live: the real mixer, over the real connection, measured at the receiver
    await js('setView("routing")'); if (!(await js('!!document.querySelector("#routing-body option[value=live]")'))) errors.push('live: not offered');
    await js('Sound.setVolume(1); Sound.setVariation(0); true'); await js('routeRowSet(' + JSON.stringify(row.id) + ', { method: "live" })');
    if (!(await until(() => js('liveState[' + JSON.stringify(row.id) + '] === "on"'), 9000))) errors.push('live: did not connect: ' + await js('JSON.stringify(liveState)'));
    else {
      if (!(await js('/Live/.test(document.querySelector("[data-route=\\"' + row.id + '\\"] .meta span").textContent)'))) errors.push('live: the row does not say so');
      await js('(async () => { const t = Sound.tap(); await t.ctx.setSinkId({ type: "none" }).catch(() => {}); await t.ctx.resume(); return true; })()');
      await on('(async () => { window.__c = new AudioContext({ sampleRate: 48000 }); await __c.setSinkId({ type: "none" }).catch(() => {}); await __c.resume(); window.__an = __c.createAnalyser(); __an.fftSize = 16384; __c.createMediaStreamSource(liveOut.stream).connect(__an); window.__peak = async (ms, want = 0) => { let m = 0; const x = new Float32Array(16384); for (const t = performance.now(); performance.now() - t < (m < want ? 5000 : ms); await new Promise(r => setTimeout(r, 40))) { __an.getFloatTimeDomainData(x); m = x.reduce((a, v) => Math.max(a, Math.abs(v)), m); } return m; }; return true; })()');
      // calm: what was played before has died away. want: listen longer than ms while nothing this loud has arrived.
      const calm = () => until(async () => await on('__peak(1)') < 0.01), hear = async (code, ms, want = 0) => { await wait(600); await calm(); const p = on('__peak(' + ms + ', ' + want + ')'); await wait(100); await js(code); return p; };
      const tone = '(() => { Sound.play(state.sfxLib.find(s => s.id === ' + JSON.stringify(id) + '), 2, true); return true; })()', quiet = await hear('true', 500), loud = await hear(tone, 1500, 0.35);
      if (!(quiet < 0.01 && loud > 0.35 && loud < 0.65)) errors.push('live: heard ' + loud + ' for a 0.5 tone, and ' + quiet + ' for silence');
      const tried = await hear('(() => { playCueLabel("routing test tone", null, 1, true); return true; })()', 1200); if (tried > 0.01) errors.push('live: trying a sound reached the receiver: ' + tried);
      await js(tone); await wait(250); await js('Sound.stopAll(true)'); await wait(500); const after = await on('__peak(400)'); if (after > 0.02) errors.push('live: Stop did not reach the receiver: ' + after);
      await on('window.__got = []; true'); await js('playCueLabel("door knock")'); await wait(300); if ((await on('window.__got')).some(g => g[0] === 'playAs')) errors.push('live: the message method played as well');
      const bits = await on('(async () => { const s = [...(await live.pc.getStats()).values()]; return { servers: live.pc.getConfiguration().iceServers.length, pair: s.filter(x => x.type === "candidate-pair" && x.state === "succeeded").length, hosts: [...new Set(s.filter(x => /candidate$/.test(x.type)).map(x => x.candidateType))].join() }; })()'); if (bits.servers || !bits.pair) errors.push('live: ' + JSON.stringify(bits));
      // left stays left
      const sid = await js('(async () => { const x = Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin(i / 8)); state.sfxLib = await api.clipTest(Wav.encode([x, new Float32Array(48000)], 48000)); return state.sfxLib.at(-1).id; })()');
      await on('(() => { const s = __c.createChannelSplitter(2); __c.createMediaStreamSource(liveOut.stream).connect(s); window.__lr = [0, 1].map(i => { const a = __c.createAnalyser(); a.fftSize = 16384; s.connect(a, i); return a; }); return true; })()'); await calm(); await js('Sound.play(state.sfxLib.find(s => s.id === ' + JSON.stringify(sid) + '), 2, true), true');
      let lr; await until(async () => { lr = await on('__lr.map(a => { const x = new Float32Array(16384); a.getFloatTimeDomainData(x); return x.reduce((m, v) => Math.max(m, Math.abs(v)), 0); })'); return lr[0] > 0.35; }); if (!(lr[0] > 0.35 && lr[1] < 0.05)) errors.push('live: left-only arrived as ' + lr.join(' / ')); await js('Sound.stopAll(true)');
      // the same link in a second page: it gets Live at once, not after a timeout
      { const two = new BrowserWindow({ show: false, webPreferences: { sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } }); two.webContents.setAudioMuted(true); await two.loadURL(link); const t0 = Date.now();
        if (!(await until(() => two.webContents.executeJavaScript('!!liveOut && live.pc && live.pc.connectionState === "connected"'), 8000))) errors.push('live: a second page with the link got no Live in ' + (Date.now() - t0) + ' ms'); two.destroy();
        await until(() => !routing.status().rows[0].online, 5000); if (!(await until(() => on('!!liveOut && live.pc && live.pc.connectionState === "connected"'), 12000))) errors.push('live: the first page did not get Live back'); }
      await js('routeRowSet(' + JSON.stringify(row.id) + ', { volume: 0.5 })'); if (!(await until(() => on('Math.abs(liveOut.el.volume - 0.5) < 0.001'), 2000))) errors.push('live: the row volume was not used');
      await js('routeRowSet(' + JSON.stringify(row.id) + ', { volume: 1, method: "there" })'); if (!(await until(() => on('!live.pc && !liveOut'), 3000)) || !(await until(() => js('!Sound.mixing() && !liveSenders.size'), 3000))) errors.push('live: changing the method left it running');
      await js('(async () => { const t = Sound.tap(); await t.ctx.setSinkId("").catch(() => {}); return true; })()');
    }
    await js('Sound.setVariation(state.settings.sfxVary); Sound.setVolume(state.settings.sfxVolume); setView("studio")');
    // volume, off, and a replaced link
    await js('routeRowSet(' + JSON.stringify(row.id) + ', { volume: 0.5 })'); await js('Sound.setVolume(0.8); playCueLabel("door knock")');
    if (!(await until(async () => (await on('window.__got')).some(g => g[0] === 'playAs' && Math.abs(g[3] - 0.4) < 0.001), 2000))) errors.push('routing: the row volume was not used: ' + JSON.stringify(await on('window.__got')));
    await js('routeRowSet(' + JSON.stringify(row.id) + ', { on: false })'); if (!(await until(() => !routing.status().running, 3000))) errors.push('routing: the server kept listening with every row off');
    if (!(await until(() => on('window.__got.some(g => g[0] === "stopReceived")'), 6000))) errors.push('routing: the page did not go silent when the server went away');
    if (SHOT_DIR) { await js('setView("routing")'); await wait(300); fs.writeFileSync(path.join(SHOT_DIR, 'routing.png'), (await win.webContents.capturePage()).toPNG()); }
    await js('routeRemove(' + JSON.stringify(row.id) + ')'); await js('Sound.setVolume(state.settings.sfxVolume); setView("studio").then(() => setEditorMode("edit"))');
    if (routing.status().rows.length) errors.push('routing: the row was not removed');
  } catch (e) { errors.push('routing e2e: ' + e.message); } finally { if (obs) obs.destroy(); await routing.stop(); }
}

/** End-to-end check of linking: a second Scripty server in this process plays the other PC. Both directions, through the real window. */
async function smokeLink(errors) {
  const wait = ms => new Promise(r => setTimeout(r, ms)), js = c => win.webContents.executeJavaScript(c);
  const wav = Buffer.from(W.encode([Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin(i / 8))], 48000)), f = dataPath('other.wav'); fs.writeFileSync(f, wav);
  let saved = null; const pressed = [], heardSdp = [];
  const other = createRouting({ staticDir: path.join(__dirname, 'src'), load: () => saved, save: r => { saved = r; }, soundInfo: id => (id === 'other-snd-1' ? { ver: '1', size: wav.length } : null), soundFile: () => f, onSignal: (id, s) => heardSdp.push(s), encrypt: k => ({ k }), decrypt: o => o.k, onCommand: t => pressed.push(t), port: 0, findPort: SMOKE_FIND, pcName: 'OTHER-PC <b id=evil5>' });
  try {
    // this window receives
    const { code } = await other.pairOpen(); await js('setView("routing")');
    await js('document.querySelector("[data-action=rx-find]").click()');
    if (!(await until(() => js('!!document.querySelector("[data-action=rx-pair]")'), 5000))) return errors.push('link: the other PC was not found');
    if (await js('/127\\.0\\.0\\.1/.test(document.documentElement.outerHTML + JSON.stringify(rxState)) || !!document.getElementById("evil5")')) errors.push('link: the window was given an address, or a name became HTML');
    await js('(() => { const i = document.querySelector("[data-rx-code]"); i.value = ' + JSON.stringify(code.toLowerCase().replace(/(.{5})/, '$1-')) + '; document.querySelector("[data-action=rx-pair]").click(); })()');
    if (!(await until(() => js('rxState.links.length === 1 && rxState.links[0].online'), 6000))) return errors.push('link: did not link: ' + JSON.stringify(await js('({ s: rxState, t: document.getElementById("toasts").textContent })')));
    const key = decKey(config.remote.routeLinks[0].key); if (!key || (await js('document.documentElement.outerHTML + JSON.stringify(state.settings) + JSON.stringify(rxState)')).includes(key) || fs.readFileSync(CONFIG(), 'utf8').includes(key)) errors.push('link: the key is readable in the window or on disk');
    await js('Sound.setVolume(0.8); window.__rx = []; for (const k of ["playAs", "stopReceived"]) { const g = Sound[k]; Sound[k] = function (...a) { window.__rx.push([k, a[0] && a[0].id, a[0] && a[0].blob ? a[0].blob.size : 0, a[3]]); return k === "playAs" ? Promise.resolve() : g.apply(this, a); }; } true');
    other.offer(['other-snd-1']); if (!(await until(() => other.status().rows[0].ready === 1, 5000))) errors.push('link: the sound was not fetched: ' + JSON.stringify(other.status().rows[0]));
    await js('rxVolume(rxState.links[0].id, 0.5)');
    other.send(cleanEvent({ type: 'play', n: 1, id: 'other-snd-1', file: true, level: 1, v: { pitch: 1, gain: 1, offset: 0 }, volume: 1, max: 0 }));
    if (!(await until(() => js('window.__rx.some(x => x[0] === "playAs" && x[2] === ' + wav.length + ' && Math.abs(x[3] - 0.5) < 0.001)'), 3000))) errors.push('link: the sound did not play here: ' + JSON.stringify(await js('window.__rx')));
    if (routing.status().rows.length) errors.push('link: a received sound made a row'); other.send({ type: 'stop', n: 2 }); if (!(await until(() => js('window.__rx.some(x => x[0] === "stopReceived")'), 2000))) errors.push('link: Stop did not arrive');
    // messages are taken in the order they came, however long the clock takes
    const order = await js('(async () => { const log = [], was = rxClock; let k = 0; rxClock = () => sleep(k++ ? 1 : 120); rxPlayers.set("t", { clock: { ready: false }, config: { on: false }, message: m => { log.push(m.k); }, lost() { log.push("lost"); } }); rxEvent("t", { type: "config", k: 1 }); rxEvent("t", { type: "config", k: 2 }); rxEvent("t", { type: "stop", k: 3 }); rxEvent("t", { type: "lost" }); await until(() => log.length >= 4, 5000); rxClock = was; rxPlayers.delete("t"); return log.join(); })()');
    if (order !== '1,2,3,lost') errors.push('link: messages were taken out of order: ' + order);
    // Live from the other PC: an oscillator in this window plays its mixer, everything between is real
    { const rid = other.status().rows[0].id; await other.set(rid, { method: 'live' }); await until(() => js('rxPlayer(rxState.links[0].id).config.method === "live"'), 3000);
      await js('window.__sig = []; window.__lc = new AudioContext({ sampleRate: 48000 }); (async () => { await __lc.setSinkId({ type: "none" }).catch(() => {}); await __lc.resume(); const o = __lc.createOscillator(), d = __lc.createMediaStreamDestination(); o.connect(d); o.start(); window.__ls = new LiveSender({ RTC: RTCPeerConnection, stream: d.stream, send: s => { window.__offer = s; }, onState: s => window.__sig.push(s) }); await __ls.start(); return true; })()');
      await until(() => js('!!window.__offer'), 4000); other.signal(rid, await js('window.__offer'), 1); if (!(await until(() => heardSdp.length, 5000))) errors.push('live: no answer from the linked window'); else await js('__ls.answer(' + JSON.stringify(heardSdp[0]) + ', 1)');
      if (!(await until(() => js('window.__sig.includes("on") && !!rxLive.get(rxState.links[0].id).out'), 9000))) errors.push('live: the linked window did not connect: ' + await js('JSON.stringify(window.__sig)'));
      else { const v = await js('rxLive.get(rxState.links[0].id).out.el.volume'); if (Math.abs(v - 0.5) > 0.01) errors.push('live: the link volume was not used: ' + v); await js('Sound.stopAll(true)'); if (!(await until(() => js('rxLive.get(rxState.links[0].id).out.el.muted'), 3000))) errors.push('live: Stop here does not silence it'); }
      await other.set(rid, { method: 'there' }); if (!(await until(() => js('!rxLive.get(rxState.links[0].id).pc'), 3000))) errors.push('live: changing the method there left it running here'); await js('__ls.stop(); __lc.close(); true'); }
    // a received sound is never sent on
    await js('window.__out = 0; { const was = Sound.onRouted(null); Sound.onRouted(m => { if (m.type === "play") window.__out++; was && was(m); }); } true'); other.send(cleanEvent({ type: 'play', n: 3, id: 'rain', v: { pitch: 1, gain: 1, offset: 0 }, volume: 1, max: 0 }));
    await until(() => js('window.__rx.some(x => x[1] === "rain")'), 2000); if (await js('window.__out')) errors.push('link: a received sound was sent on');
    // Stop from a linked PC is a real Stop, also for a recorded timing
    await js('window.__late = 0; deck.timers.push(setTimeout(() => { window.__late++; }, 400)); handleRemote({ type: "stop-sounds" }); true'); await wait(600); if (await js('window.__late')) errors.push('link: Stop from elsewhere let a recorded timing go on');
    // a link that is missing at the moment does not hand its keys back to this script
    await js('rxKeysTo(rxState.links[0].id); window.__s = rxState; gotRx({ links: [] }); true'); if (!(await js('state.settings.keysTo'))) errors.push('link: a missing link silently changed what the keys do'); await js('document.getElementById("toasts").innerHTML = ""; editor().value = "[SFX: rain]"; refreshAnalysis(); deckRestart(); gotRx(window.__s); state.settings.keysTo = "row-gone"; runHotkey("next"); true');
    if (!(await until(() => js('/no longer exists/.test(document.getElementById("toasts").textContent) && deck.i === 0'), 3000))) errors.push('link: a key for a missing link played here, or said nothing'); await js('rxKeysTo("")');
    if (!(await js('(async () => { const was = [rxState, routeLinks]; gotRx({ links: [{ id: "row-lost", name: "<b id=evil6>", unavailable: true, volume: 1 }] }); gotLinks({ ...routeLinks, rows: [{ id: "row-gone", kind: "scripty", name: "Old PC", unavailable: true, volume: 1, missed: [] }] }); await setView("routing"); await renderRouting(); const t = document.getElementById("routing-body"), ok = (t.textContent.match(/Not available on this PC or account/g) || []).length === 2 && !!t.querySelector("[data-action=rx-disconnect][data-id=row-lost]") && !!t.querySelector("[data-action=route-remove][data-id=row-gone]") && !document.getElementById("evil6"); rxState = was[0]; gotLinks(was[1]); return ok; })()'))) errors.push('link: a link that cannot be used is not shown, or cannot be removed');
    // the sound keys drive the other PC, and only when asked to
    await js('runHotkey("stop")'); await wait(150); if (pressed.length) errors.push('link: a key reached the other PC without being told to');
    await js('rxKeysTo(rxState.links[0].id); for (const k of ["next", "replay", "stop", "source"]) runHotkey(k); true'); if (!(await until(() => pressed.length === 3, 3000)) || pressed.sort().join() !== 'next-sound,replay-sound,stop-sounds') errors.push('link: the keys sent ' + pressed.join());
    await other.set(other.status().rows[0].id, { keys: false }); await js('document.getElementById("toasts").innerHTML = ""; runHotkey("next")'); if (!(await until(() => js('/turned off/.test(document.getElementById("toasts").textContent)'), 3000))) errors.push('link: a refused key is not reported');
    // the other PC goes away: silence, a word about it, and the key does not fall back to this script
    await js('window.__rx = []; true'); await other.stop(); if (!(await until(() => js('window.__rx.some(x => x[0] === "stopReceived") && !rxState.links[0].online'), 7000))) errors.push('link: losing the other PC did not silence it');
    await js('document.getElementById("toasts").innerHTML = ""; editor().value = "[SFX: door knock]"; refreshAnalysis(); deckRestart(); runHotkey("next"); true'); if (!(await until(() => js('/offline/.test(document.getElementById("toasts").textContent) && deck.i === 0'), 3000))) errors.push('link: the key fell back to this script, or said nothing: ' + await js('document.getElementById("toasts").textContent + deck.i'));
    if (SHOT_DIR) { await js('setView("routing")'); await wait(300); fs.writeFileSync(path.join(SHOT_DIR, 'link.png'), (await win.webContents.capturePage()).toPNG()); }
    await js('rxDisconnect(rxState.links[0].id)'); if (config.remote.routeLinks.length || await js('rxState.links.length || state.settings.keysTo')) errors.push('link: disconnecting left something behind');
    // this PC sends
    await js('setView("routing").then(() => document.querySelector("[data-action=route-pair]").click())'); if (!(await until(() => routing.status().pairing, 3000))) return errors.push('link: no code was made');
    if (!(await until(() => js('document.getElementById("routing-body").textContent.replace(/[\\s-]/g, "").includes(' + JSON.stringify(routing.status().pairing.code) + ')'), 3000))) errors.push('link: the code is not shown');
    const there = createRouteLink({ load: () => [], save: () => {}, encrypt: () => null, decrypt: () => '', findPort: SMOKE_FIND, targets: () => ['127.0.0.1'], findMs: 400, pcName: 'STUDIO' });
    try {
      const found = await there.find(); await there.pair(found[0].id, routing.status().pairing.code); const id = there.status().links[0].id;
      if (!(await until(() => there.status().links[0].online, 5000))) errors.push('link: the other PC could not connect here');
      await js('editor().value = "[SFX: door knock]\\nALEX: one\\n[SFX: rain]"; refreshAnalysis(); deckRestart(); true'); await there.command(id, 'next-sound'); if (!(await until(() => js('deck.i === 1'), 3000))) errors.push('link: Next from the other PC did nothing here');
      await js('setView("routing")'); const box = '[data-route="' + routing.status().rows[0].id + '"]'; if (!(await js('/STUDIO/.test(document.querySelector(' + JSON.stringify(box) + ').textContent)'))) errors.push('link: the row is not on the page');
      await js('document.querySelector(' + JSON.stringify(box + ' [data-route-set=keys]') + ').click()'); if (!(await until(() => routing.status().rows[0].keys === false, 2000))) errors.push('link: “its keys work here” does not turn off');
    } finally { there.stop(); }
    if (!(config.remote.routing.rows[0].key || {}).enc) errors.push('link: the sender does not keep the key encrypted');
    await js('routeRemove(' + JSON.stringify(routing.status().rows[0].id) + ')');
  } catch (e) { errors.push('link e2e: ' + e.message); } finally { await other.stop(); routeLink.stop(); await routing.stop(); }
}

/** End-to-end Remote Link check: real server, real phone page linked via a QR URL, real command round-trip. */
async function smokeRemote(errors) {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let phone;
  try {
    await remote.start(0);
    const st = remote.status(), base = 'http://127.0.0.1:' + st.port + '/';
    await win.webContents.executeJavaScript('refreshRemoteStatus()');
    phone = new BrowserWindow({ width: 390, height: 844, x: 40, y: 40, title: 'Scripty Remote (smoke)', alwaysOnTop: true, webPreferences: { sandbox: true } });
    phone.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push('phone: ' + e.message); });
    await phone.loadURL(base + '?pair=' + encodeURIComponent(st.pairToken));
    const linked = () => phone.webContents.executeJavaScript('!!localStorage.getItem("scripty.token") && !document.getElementById("app").classList.contains("hidden")');
    if (!(await until(linked, 10000))) errors.push('remote: phone did not link from the QR URL');
    let title; await until(async () => /Welcome/.test(title = await phone.webContents.executeJavaScript('document.getElementById("h-title").textContent')));
    if (!/Welcome/.test(title)) errors.push('remote: desktop state not mirrored to phone (title=' + title + ')');
    await phone.webContents.executeJavaScript('document.getElementById("b-mode").click()');
    for (let i = 0; i < 50 && !/Write/.test(await phone.webContents.executeJavaScript('document.getElementById("b-mode").textContent')); i++) await wait(100);
    const mode = await win.webContents.executeJavaScript('document.getElementById("perform").classList.contains("hidden") ? "edit" : "perform"');
    if (mode !== 'perform') errors.push('remote: phone command did not reach the desktop');
    const btn = await phone.webContents.executeJavaScript('document.getElementById("b-mode").textContent');
    if (!/Write/.test(btn)) errors.push('remote: phone did not receive the updated state (' + btn + ')');
    // App self-update push: desktop -> only this phone -> Android bridge (stubbed here) gets the verified version.
    const v = remote.status().apkVersion;
    if (v) {
      await phone.webContents.executeJavaScript('window.__upd = []; window.ScriptyApp = { versionCode: () => 1, update: (s, c) => window.__upd.push([s, c]) }; true');
      const dev = remote.status().devices[remote.status().devices.length - 1];
      if (remote.pushUpdate(dev.id) !== 1) errors.push('remote update: push did not reach the connected phone');
      await until(() => phone.webContents.executeJavaScript('window.__upd.length > 0')); await wait(200); // and not twice
      const got = JSON.parse(await phone.webContents.executeJavaScript('JSON.stringify(window.__upd)'));
      if (!(got.length === 1 && got[0][0] === v.sha256 && got[0][1] === v.versionCode)) errors.push('remote update: phone bridge got ' + JSON.stringify(got));
      if (await phone.webContents.executeJavaScript('document.getElementById("upd").classList.contains("hidden")')) errors.push('remote update: progress overlay not shown');
      await phone.webContents.executeJavaScript('window.onAppUpdate({ state: "downloading", message: "Downloading the update from your PC…", percent: 62 }); true');
      const shown = await phone.webContents.executeJavaScript('document.getElementById("upd-msg").textContent + "|" + document.getElementById("upd-bar").style.width');
      if (shown !== 'Downloading the update from your PC…|62%') errors.push('remote update: progress not rendered (' + shown + ')');
      await wait(400);
      if (SHOT_DIR) fs.writeFileSync(path.join(SHOT_DIR, 'phone-update.png'), (await phone.webContents.capturePage()).toPNG());
      if (!(await phone.webContents.executeJavaScript('window.onAppUpdate({ state: "permission", message: "x", percent: 0 }); (() => { const b = document.getElementById("upd-close"), shown = !b.classList.contains("hidden"); b.click(); return shown && document.getElementById("upd").classList.contains("hidden"); })()'))) errors.push('remote update: the message cannot be closed while it waits for the user');
      await phone.webContents.executeJavaScript('document.getElementById("upd").classList.add("hidden"); delete window.ScriptyApp; true');
    } else errors.push('remote update: not exercised, no app package');
    if (SHOT_DIR) {
      for (const t of ['control', 'sounds', 'script', 'assist']) {
        await phone.webContents.executeJavaScript('document.querySelector(\'[data-tab="' + t + '"]\').click()');
        await wait(400);
        fs.writeFileSync(path.join(SHOT_DIR, 'phone-' + t + '.png'), (await phone.webContents.capturePage()).toPNG());
      }
    }
    await win.webContents.executeJavaScript('setEditorMode("edit")');
    // a script that is too long to be sent whole: the phone says so, and only then
    const desk = s => win.webContents.executeJavaScript(s), told = want => phone.webContents.executeJavaScript('(async () => { for (let i = 0; i < 50; i++) { if (document.getElementById("sc-text").textContent.includes("only on the desktop") === ' + want + ') return true; await new Promise(r => setTimeout(r, 100)); } return false; })()');
    await phone.webContents.executeJavaScript('document.querySelector(\'[data-tab="script"]\').click()');
    await desk('window.__long = editor().value; editor().value = "word ".repeat(18000); refreshAnalysis(); true'); if (!(await told(true))) errors.push('remote: the phone does not say that a long script was shortened');
    await desk('editor().value = window.__long; refreshAnalysis(); true'); if (!(await told(false))) errors.push('remote: the phone says that a short script was shortened');
    if (!(await desk('until(() => (state.remoteProjects || []).length > 0)'))) errors.push('remote: a linked phone does not get the list of scripts');
    // Android recreates the app while a scanned link is being answered, and opens the same link again.
    const on = () => until(() => page('!!token && !document.getElementById("app").classList.contains("hidden")'), 10000);
    const page = s => phone.webContents.executeJavaScript(s), used = st.pairToken, n = () => remote.status().devices.length, code = remote.status().code;
    for (let i = 0; i < 6; i++) { await phone.loadURL(base + '?pair=' + encodeURIComponent(used)); if (!(await on())) errors.push('remote: a linked phone that opens its old link again is not linked any more'); }
    if (remote.status().code !== code || n() !== 1) errors.push('remote: opening an old link again counted as guessing codes, or linked the phone twice');
    await page('window.__sent = null; window.fetch = (u, o) => { if (u !== "/api/pair") return Promise.resolve({ ok: false, status: 401 }); window.__sent = [JSON.parse(o.body).token, store.get("scripty.pending")]; return new Promise(() => {}); }; token = null; store.del("scripty.token"); pair({ code: "000000" }); true');
    await until(() => page('!!window.__sent')); const [sent, kept] = (await page('window.__sent')) || []; if (!/^[\w-]{43}$/.test(sent || '') || kept !== sent) errors.push('remote: the phone does not keep its key before it sends it');
    const again = remote.status().pairToken; await fetch(base + 'api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pairToken: again, name: 'Phone', token: sent }) });
    const code2 = remote.status().code; await phone.loadURL(base + '?pair=' + encodeURIComponent(again)); // the answer never came
    if (!(await on()) || await page('token') !== sent || await page('store.get("scripty.pending")') !== null || remote.status().code !== code2) errors.push('remote: a phone that missed the answer to its link is not linked');
    // what a phone does with each answer to its link
    await page(`window.answers = async (pairing, state) => { const real = window.fetch; let body = null; window.fetch = (u, o) => { const a = u === "/api/pair" ? (body = JSON.parse(o.body), pairing) : state.length > 1 ? state.shift() : state[0];
      return a ? Promise.resolve({ ok: a[0] === 200, status: a[0], json: async () => a[1] || {} }) : Promise.reject(new TypeError("Failed to fetch")); };
      store.set("scripty.pending", "p".repeat(43)); token = null; store.del("scripty.token"); store.del("scripty.link"); let err = ""; try { await pair({ pairToken: "L" }); } catch (e) { err = e.message; } window.fetch = real; return [token, store.get("scripty.pending"), store.get("scripty.link"), err]; }; true`);
    const P = 'p'.repeat(43), answer = async (what, a, s, want) => { const r = await page('answers(' + JSON.stringify(a) + ',' + JSON.stringify(s) + ')'); want.forEach((w, i) => { if (w instanceof RegExp ? !w.test(r[i]) : r[i] !== w) errors.push('remote: ' + what + ': ' + JSON.stringify(r)); }); };
    await answer('a lost answer, the desktop has linked it', null, [null, [200]], [P, null, null, '']);
    await answer('the desktop out of reach', null, [null], [null, P, null, /reach/]);
    await answer('a refused code', [403, { error: 'No.' }], [[401]], [null, null, 'L', 'No.']);
    await answer('a used code of a linked phone', [403], [[200]], [P, null, 'L', '']);
    await answer('pairing locked', [429, { error: 'Locked.' }], [[401]], [null, null, null, 'Locked.']);
    await answer('a desktop that made its own key', [200, { token: 'own' }], [[401]], ['own', null, 'L', '']);
    // unlinked on the desktop, its used link does not count as guessing; unlinked on the phone, it stays unlinked
    await phone.loadURL(base + '?pair=' + encodeURIComponent(remote.status().pairToken)); if (!(await on())) errors.push('remote: a fresh link does not link');
    const spent = await page('store.get("scripty.link")'); remote.revoke(remote.status().devices.pop().id); await page('store.del("scripty.token")'); const code3 = remote.status().code, off = () => page('!token && document.getElementById("app").classList.contains("hidden")');
    for (let i = 0; i < 6; i++) { await phone.loadURL(base + '?pair=' + encodeURIComponent(spent)); await wait(150); }
    if (!spent || remote.status().code !== code3 || !(await until(off))) errors.push('remote: the used link of an unlinked phone counts as guessing codes');
    await page('store.set("scripty.pending", "p".repeat(43)); document.getElementById("unlink") ? 0 : (tab = "projects", showTab("projects")); document.getElementById("unlink").click(); true');
    if (await page('store.get("scripty.pending")') !== null) errors.push('remote: Unlink on the phone can undo itself');
    if (await page('/class="hd"/.test(renderScript("SCENE 4")) && /class="hd"/.test(renderScript("FADE OUT.")) && !/class="hd"/.test(renderScript("ALEX: hi"))') !== true) errors.push('remote: headings on the phone');
  } catch (e) { errors.push('remote e2e: ' + e.message); }
  finally { if (phone && !phone.isDestroyed()) phone.destroy(); }
}

// ---------- Remote Link (phone / tablet / other PC controls this app) ----------
let remote = null, remoteError = '';
/** End to end: the real server, asked over HTTP as an AI app would, against the real window. */
async function smokeAiApps(errors) {
  const ok = (c, m) => { if (!c) errors.push('ai apps: ' + m); }, js = s => win.webContents.executeJavaScript(s);
  const made = [];
  try {
    ok(!aiApps.status().running, 'listening before it was switched on');
    await js('setView("aiapps")'); await js('document.getElementById("apps-on").click(); true');
    ok(await until(() => aiApps.status().running), 'the switch does not start it');
    ok(await js('until(() => document.querySelector("[data-app=codex] [data-action=app-connect]"), 5000)'), 'nothing to connect with');
    await js('document.querySelector("[data-app=codex] [data-action=app-connect]").click(); true'); await until(() => copied.startsWith('[mcp_servers.scripty]'));
    ok(await js('until(() => document.querySelector("[data-app=codex] [data-action=app-disconnect]"), 5000)'), 'the page does not show the connection');
    const toml = copied, secret = (/Bearer ([\w-]{43})"/.exec(toml) || [])[1]; ok(!!secret && toml.startsWith('[mcp_servers.scripty]'), 'setup text: ' + toml.replace(/Bearer [\w-]+/, 'Bearer ...'));
    ok(!(await js('document.body.innerHTML + JSON.stringify(appsInfo)')).includes(secret), 'the secret reached the window');
    ok(!fs.readFileSync(CONFIG(), 'utf8').includes(secret), 'the secret is in the settings');
    await js('setView("studio")');
    const call = async (name, args = {}) => { const r = await fetch('http://127.0.0.1:' + aiApps.status().port + '/mcp', { method: 'POST', headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json', 'mcp-protocol-version': '2025-06-18' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }); const j = await r.json().catch(() => ({})); return j.result || { isError: true, content: [{ text: 'HTTP ' + r.status }] }; };
    await js('window.__a = editor().value; editor().value = "ON SCREEN, NOT SAVED"; refreshAnalysis(); window.__runs = state.project.runs; state.project.runs = []; true');
    const open = await js('state.project.id'), list = (await call('list_scripts')).structuredContent; ok(list && list.scripts.some(s => s.id === open && s.open), 'list: ' + JSON.stringify(list));
    const read = (await call('read_script')).structuredContent; ok(read && read.text === 'ON SCREEN, NOT SAVED' && read.script_id === open, 'the open script as it is on screen');
    const b = (await call('get_brief')).structuredContent; ok(b && /Scripty|script/i.test(b.instructions) && b.instructions.length > 200 && b.version === read.version, 'the brief');
    const before = await js('JSON.stringify([state.view, state.tool, state.editorMode, editor().value, document.activeElement.id])');
    const sent = await call('send_draft', { script_id: open, text: 'DRAFT <img src=x onerror="window.__xss=1">', title: '<b>T</b>' }); ok(!sent.isError, 'draft: ' + JSON.stringify(sent));
    ok(await js('JSON.stringify([state.view, state.tool, state.editorMode, editor().value, document.activeElement.id])') === before, 'a draft changed the editor, the view or the focus');
    ok(await js('setTool("runs"); state.project.runs.length === 1 && document.querySelector(".lane-body").textContent.includes("<img") && !document.querySelector(".lane-body img") && !document.querySelector(".run-head b b")'), 'it is shown as text in AI Runs');
    await js('state.settings.autoApply = true; document.querySelector("[data-action=lane-use]").click(); true'); ok(await js('until(() => editor().value.startsWith("DRAFT")).then(async y => { await sleep(50); return y; })'), 'Use applies it'); ok(!(await js('window.__xss')), 'and runs nothing');
    ok(!(await js('!!document.querySelector("[data-action=lane-teach]")')), 'it is never offered to the Model Lab');
    await js('[...document.querySelectorAll("#toasts .toast button")].pop().click(); true'); ok(await js('until(() => editor().value === "ON SCREEN, NOT SAVED")'), 'and Undo takes it back');
    for (let i = 0; i < 11; i++) await call('send_draft', { script_id: open, text: 'd' + i }); ok(await js('state.project.runs.filter(r => r.app).length') === 10, 'at most ten');
    // one that is not open
    const other = await js('(async () => { const p = newProject("asmr"); p.title = "Closed one"; p.content = "CLOSED"; await api.saveProject(p); return p.id; })()'); made.push(other);
    ok(!(await call('send_draft', { script_id: other, text: 'for the closed one' })).isError, 'a draft for a closed script');
    const file = readJSON(path.join(PROJECTS(), other + '.json'), {}); ok(file.content === 'CLOSED' && file.runs.length === 1 && file.runs[0].app === 'codex', 'is in its file, beside the text');
    await js('(async () => { window.__p = state.project; await openProjectObj(normalizeProject(await api.loadProject(' + JSON.stringify(other) + '))); return true; })()'); ok(await js('editor().value === "CLOSED" && state.project.runs.length === 1 && state.project.runs[0].lanes[0].text === "for the closed one"'), 'and is there when it is opened');
    // it arrives while that script is being opened
    const race = await js('(async () => { const p = await api.loadProject(window.__p.id); return p.id; })()'); ok(!(await call('send_draft', { script_id: race, text: 'IN BETWEEN' })).isError, 'a draft in between');
    await js('(async () => { await openProjectObj(window.__p); return true; })()'); ok(await js('until(() => state.project.runs.some(r => r.lanes[0].text === "IN BETWEEN"))'), 'is not lost when the window saves what it had read');
    const fresh = (await call('new_script', { title: 'Made by an app', type: 'asmr', text: 'HELLO' })).structuredContent; made.push(fresh.script_id); ok(await js('state.project.id') === open, 'a new script does not open');
    await js('(async () => { await openProjectObj(normalizeProject(await api.loadProject(' + JSON.stringify(fresh.script_id) + '))); return true; })()'); ok(await js('editor().value === "HELLO" && brief().type === "asmr" && $("#project-title").value === "Made by an app"'), 'and opens like any other');
    await js('(async () => { await openProjectObj(window.__p); editor().value = window.__a; state.project.runs = window.__runs; refreshAnalysis(); await saveNow(); document.getElementById("toasts").innerHTML = ""; return true; })()');
    await js('setView("aiapps")'); ok(await js('until(() => /Used /.test(document.querySelector("[data-app=codex]").textContent))'), 'the page does not show that the app used the connection');
    await js('document.querySelector("[data-app=codex] [data-action=app-disconnect]").click(); true'); ok(await until(async () => (await call('list_scripts')).content[0].text === 'HTTP 401', 3000), 'Disconnect ends it at once');
    await js('document.querySelector("[data-app=claude-desktop] [data-action=app-connect]").click(); true'); ok(await until(() => fs.existsSync(dataPath('Scripty.mcpb')) && fs.statSync(dataPath('Scripty.mcpb')).size > 1000), 'the extension is saved');
    await js('document.getElementById("apps-on").click(); true'); ok(await until(() => !aiApps.status().running), 'and off means off');
    await js('setView("studio")');
  } catch (e) { errors.push('ai apps threw: ' + e.message); } finally { for (const i of made) if (SAFE_ID.test(i)) fs.rmSync(path.join(PROJECTS(), i + '.json'), { force: true }); }
}
function initRemote() {
  remote = createRemote({
    staticDir: path.join(__dirname, 'src'),
    // Android companion app: bundled in resources\android when packaged, android\dist during development
    apkPath: apkFor({ packaged: app.isPackaged, smoke: SMOKE, dir: dataPath('android'),
      real: app.isPackaged ? path.join(process.resourcesPath, 'android', 'Scripty-Remote.apk') : path.join(__dirname, 'android', 'dist', 'Scripty-Remote.apk') }),
    onCommand: cmd => tell('remote:command', cmd),
    loadDevices: () => config.remote.devices,
    saveDevices: (d) => { config.remote.devices = d; saveConfig(); },
  });
}
async function startRemote() {
  remoteError = '';
  try { await remote.start(config.remote.port); }
  catch (e) { remoteError = e.code === 'EADDRINUSE' ? 'Port ' + config.remote.port + ' is already in use. Pick another port.' : e.message; }
}
let qrKept = new Map();
async function remoteStatus() {
  const s = remote.status();
  // One QR per address (the pair token is single-use, so whichever one gets scanned first wins).
  // The window asks every few seconds: a picture is made again only when its text changed.
  const next = new Map(), qr = async (text, width) => { const v = qrKept.get(text) || await QRCode.toDataURL(text, { margin: 1, width, color: { dark: '#111827', light: '#ffffff' } }); next.set(text, v); return v; };
  const qrs = await Promise.all(s.urls.map(u => qr(u + '?pair=' + encodeURIComponent(s.pairToken), 240)));
  const apkQrs = s.apk ? await Promise.all(s.urls.map(u => qr(u + 'scripty-remote.apk', 200))) : [];
  qrKept = next;
  return { ...s, pairToken: undefined, enabled: config.remote.enabled, configuredPort: config.remote.port, error: remoteError, qrs, apkQrs };
}

// ---------- sound routing (OBS, another Scripty) ----------
let routing = null, routeLink = null, copied = '';
const SMOKE_FIND = 41000 + Math.floor(Math.random() * 6000); // a self-check never meets a Scripty that is really running
const copyText = t => { if (SMOKE) copied = t; else clipboard.writeText(t); }; // a self-check leaves the user's clipboard alone
/** config.remote.routing: older versions keep what is inside config.remote and never read it. */
function initRouting() {
  const file = id => { const line = voice.file(id); if (line) return line; const f = soundFile(id); return f && /^[\w-]+\.wav$/i.test(f) ? path.join(SFX_DIR(), f) : null; };
  routing = createRouting({
    staticDir: path.join(__dirname, 'src'), load: () => config.remote.routing, save: r => { config.remote.routing = r; saveConfig(); },
    soundInfo: id => { try { const s = fs.statSync(file(id)); return { ver: s.mtimeMs.toString(36) + '-' + s.size.toString(36), size: s.size }; } catch { return null; } },
    soundFile: file,
    onStatus: () => tell('route:status', routing.status()),
    encrypt: encOrNull, decrypt: decKey,
    onSignal: (id, sdp, k) => tell('route:answer', id, sdp, k),
    onCommand: type => tell('remote:command', { type }),
    ...(SMOKE ? { port: 0, findPort: SMOKE_FIND } : {}),
  });
  routeLink = createRouteLink({
    load: () => config.remote.routeLinks, save: l => { config.remote.routeLinks = l; saveConfig(); },
    encrypt: encOrNull, decrypt: decKey,
    onEvent: (id, m) => tell('rx:event', id, m), onStatus: () => tell('rx:status', routeLink.status()), onSearch: n => routing.ignore(n),
    ...(SMOKE ? { findPort: SMOKE_FIND, targets: () => ['127.0.0.1'], findMs: 400 } : {}),
  });
}

// ---------- AI voices (ElevenLabs) ----------
let voice = null;
const spoken = []; // self-check only: what would have been sent
/** The new performing tools in the window, then background music at the mixer and on the page that OBS opens. */
async function smokePerforming(errors) {
  const js = c => win.webContents.executeJavaScript(c); let obs, row;
  try {
    const bad = await js('window.__scripty.performing()'); if (bad) errors.push('performing: ' + bad);
    await js('routeAdd("here")'); row = routing.status().rows.at(-1); await js('routeRowSet(' + JSON.stringify(row.id) + ', { on: true })'); await js('routeCopy(' + JSON.stringify(row.id) + ')');
    const page = async () => { const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } }); w.webContents.setAudioMuted(true); await w.loadURL(copied); return w; };
    const id = await js('(async () => { const x = Float32Array.from({ length: 96000 }, (_, i) => 0.5 * Math.sin(i / 8)); const r = await api.takeStore(Wav.encode([x], 48000), { music: true, name: "Smoke music" }); state.sfxLib = r.lib; chooseMusic(r.id); state.project.music.volume = 0.5; return r.id; })()');
    if (await js('cuePool("smoke music").some(s => s.id === ' + JSON.stringify(id) + ')')) errors.push('music: a cue could play the track');
    obs = await page(); const on = c => obs.webContents.executeJavaScript(c), hook = 'window.__m = []; { const f = Sound.musicAs; Sound.musicAs = function (...a) { window.__m.push(a[0] ? [a[0].id, a[0].blob.size, a[1]] : null); return f.apply(this, a); }; } true'; await on(hook);
    await js('Sound.setVolume(1); musicToggle(); true'); if (!(await until(() => on('window.__m.some(m => m && m[0] === ' + JSON.stringify(id) + ' && m[1] > 100000 && Math.abs(m[2] - 0.5) < 0.01)'), 6000))) errors.push('music: not on the page: ' + JSON.stringify(await on('window.__m')) + JSON.stringify(routing.status().rows.at(-1)));
    if (!(await js('$("#music-btn").getAttribute("aria-pressed") === "true"'))) errors.push('music: the button does not say that it is on');
    const peak = await js('(async () => { await Sound.route({ live: true }); const t = Sound.tap(); await t.ctx.setSinkId({ type: "none" }).catch(() => {}); await t.ctx.resume(); const x = new Float32Array(16384), level = () => { t.feed.getFloatTimeDomainData(x); return x.reduce((m, v) => Math.max(m, Math.abs(v)), 0); }; const top = async () => { let lo = 9, hi = 0; for (let i = 0; i < 12; i++) { await sleep(250); const p = level(); lo = Math.min(lo, p); hi = Math.max(hi, p); } return [lo, hi]; }; await until(() => level() > 0.1, 8000); await sleep(500); const going = await top(); Sound.stopAll(true); const after = await top(); musicToggle(); await until(() => level() < 0.01, 5000); const off = await top(); await t.ctx.setSinkId("").catch(() => {}); await Sound.route({}); return { going, after, off }; })()');
    if (!(peak.going[0] > 0.1 && peak.going[1] < 0.5 && peak.after[0] > 0.1 && peak.off[1] < 0.01)) errors.push('music: levels at the mixer over the loop points, after Stop, and off: ' + JSON.stringify(peak));
    if (!(await until(() => on('window.__m.at(-1) === null'), 3000))) errors.push('music: still on the page after it was turned off');
    await js('musicToggle(); true'); obs.destroy(); obs = await page(); if (!(await until(() => on('player.playing === true'), 8000))) errors.push('music: a page that opens later does not join in');
    await js('(async () => { musicOff(); state.sfxLib = await api.sfxRemove(' + JSON.stringify(id) + '); state.project.music.id = ""; return true; })()');
  } catch (e) { errors.push('performing: ' + e.message); } finally { if (obs && !obs.isDestroyed()) obs.destroy(); if (row) await js('routeRemove(' + JSON.stringify(row.id) + ')').catch(() => {}); }
}
/** A spoken line reaches the page that OBS opens, as a file, like any other sound. */
async function smokeVoice(errors) {
  const js = c => win.webContents.executeJavaScript(c); let obs;
  try {
    await js('routeAdd("here")'); const row = routing.status().rows.at(-1), on = c => obs.webContents.executeJavaScript(c);
    await js('routeRowSet(' + JSON.stringify(row.id) + ', { on: true })'); await js('routeCopy(' + JSON.stringify(row.id) + ')');
    obs = new BrowserWindow({ show: false, webPreferences: { sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } }); obs.webContents.setAudioMuted(true); await obs.loadURL(copied);
    await on('window.__got = []; { const f = Sound.playAs; Sound.playAs = function (...a) { window.__got.push([a[0].id, a[0].blob ? a[0].blob.size : 0, a[2].pitch]); return f.apply(this, a); }; } true');
    const id = await js('(async () => { window.__t = editor().value; window.__ai = state.project.aiVoices; gotVoice(await api.voiceSetKey("smoke-key")); state.settings.aiVoice = true; state.project.aiVoices = { SAM: { id: "smokeVoice0001", name: "x" } }; await setView("studio"); setEditorMode("perform"); editor().value = "SAM: A line for the receiver."; refreshAnalysis(); const l = lineOf(state.readSeq[0]); await api.setSettings(state.settings); await api.voiceCost([l]); const c = await makeLine(l); await voicesReady(); offerSounds(); return c.id; })()');
    if (!(await until(() => routing.status().rows.at(-1).ready >= 1, 6000))) errors.push('routing: the page did not fetch the spoken line: ' + JSON.stringify(routing.status().rows.at(-1)));
    await js('readerStart(0)'); if (!(await until(() => on('window.__got.some(g => g[0] === ' + JSON.stringify(id) + ' && g[1] > 10000 && g[2] === 1)'), 3000))) errors.push('routing: a spoken line did not play on the page: ' + JSON.stringify(await on('window.__got')));
    await js('(async () => { readerStop(); state.settings.aiVoice = false; state.project.aiVoices = window.__ai; editor().value = window.__t; refreshAnalysis(); setEditorMode("edit"); await api.setSettings(state.settings); gotVoice(await api.voiceSetKey("")); voiceClips.clear(); await api.voiceClear(); return true; })()');
    await js('routeRemove(' + JSON.stringify(row.id) + ')');
  } catch (e) { errors.push('spoken line: ' + e.message); } finally { if (obs && !obs.isDestroyed()) obs.destroy(); }
}
/** The self-check's stand-in for the service: a tone as long as the text. */
async function fakeSpeech(url, o) {
  spoken.push({ url, body: o.body ? JSON.parse(o.body) : null });
  const json = x => new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } });
  if (url.includes('/v2/voices')) return json({ voices: [{ voice_id: 'smokeVoice0001', name: 'Test <b>voice</b>', category: 'premade' }], has_more: false });
  if (url.includes('/v1/models')) return json([{ model_id: 'eleven_multilingual_v2', name: 'Multilingual', can_do_text_to_speech: true, can_use_style: true, can_use_speaker_boost: true, maximum_text_length_per_request: 10000, model_rates: { character_cost_multiplier: 1 } }]);
  if (url.includes('/subscription')) return json({ tier: 'test', character_count: 0, character_limit: 5000 });
  if (o.body.includes('REFUSE')) return new Response(JSON.stringify({ detail: { code: 'invalid_text', message: 'not this' } }), { status: 400, headers: { 'content-type': 'application/json' } });
  const n = Math.round(48000 * 0.02 * JSON.parse(o.body).text.length), b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 48000 * 2 * Math.PI * 1000)), i * 2);
  return new Response(b, { headers: { 'content-type': 'audio/pcm' } });
}
const voiceKey = () => { const k = config.keys.elevenlabs; return k && k.enc ? decKey(k) : SMOKE ? '' : envKey('elevenlabs'); }; // one stored in clear is never used
function initVoice() {
  voice = createVoice({ dir: dataPath('voices'), key: voiceKey, enabled: () => config.settings.aiVoice === true, options: () => config.settings,
    load: () => config.voice, save: v => { config.voice = v; saveConfig(); }, fetchFn: SMOKE ? fakeSpeech : (u, o) => fetch(u, o) });
}
// ---------- what runs on this PC: the downloads, the sound and music maker, the listener ----------
let packs = null, maker = null;
const tell = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };
const noKeys = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/KEY|TOKEN|SECRET|PASSW/i.test(k))); // what such a program may see of the environment
const runTool = (exe, args, o) => new Promise((res, rej) => execFile(exe, args, { windowsHide: true, env: noKeys(), maxBuffer: 16 * 1024 * 1024, ...o }, (e, out, err) => (e ? rej(Object.assign(e, { stderr: String(err || '') })) : res())));
function initPacks() {
  packs = createPacks({ dir: dataPath('packs'), fetchFn: SMOKE ? () => Promise.reject(new Error('The self-check downloads nothing.')) : (u, o) => fetch(u, o), onChange: () => tell('packs:status', packs.status()),
    unzip: (zip, into, names) => runTool(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', path.basename(zip), ...names], { cwd: into, timeout: 120000 }) });
  maker = createSoundMaker({ packs, run: runTool });
}
/** The listener is a process of its own. It is started when the user wants to be followed, holds the model while that is on, and never gets more than sound. */
let ear = null;
function earStart() {
  if (!packs.ready('speech')) return Promise.reject(new Error('Install voice following first.'));
  if (!ear) {
    const p = utilityProcess.fork(path.join(__dirname, 'src', 'core', 'ear.js'), [], { serviceName: 'Scripty voice following', stdio: 'ignore', env: noKeys() }), me = ear = { p, waits: [] };
    const fail = why => { if (ear === me) ear = null; p.kill(); for (const w of me.waits.splice(0)) w.no(new Error(why)); tell('hear:lost', why); };
    p.on('message', m => { if (ear !== me) return; if (m.type === 'ready') for (const w of me.waits.splice(0)) w.yes(m.seg); else if (m.type === 'error') fail('Voice following stopped: ' + m.text); else tell('hear:text', { seg: m.seg, text: m.text, lag: m.lag }); });
    p.on('exit', () => { if (ear === me) fail('Voice following stopped.'); });
    p.postMessage({ type: 'open', dir: packs.path('speech') });
  } else ear.p.postMessage({ type: 'fresh' });
  return new Promise((yes, no) => ear.waits.push({ yes, no }));
}
async function earStop() {
  const me = ear; ear = null;
  if (!me) return;
  for (const w of me.waits.splice(0)) w.no(new Error('Switched off.'));
  const gone = new Promise(r => { me.p.once('exit', r); setTimeout(r, 3000).unref(); });
  me.p.kill(); await gone;
}
const voiceStatus = () => ({ ...voice.status(), key: config.keys.elevenlabs && voiceKey() ? 'saved' : voiceKey() ? 'env' : 'none', made: voice.size() });

// ---------- AI apps (Claude, ChatGPT / Codex over MCP) ----------
let aiApps = null;
const asks = new Map();
/** One question to the window; its answer comes back by number. No window: nothing is open. */
function askWindow(what, args) {
  if (!win || win.isDestroyed()) return Promise.resolve({ id: null, open: false });
  return new Promise(res => { const n = crypto.randomUUID(); asks.set(n, res); setTimeout(() => asks.delete(n), 20000); win.webContents.send('apps:ask', n, what, args); });
}
/** config.remote.aiApps: older versions keep what is inside config.remote and never read it. */
function initAiApps() {
  aiApps = createAiApps({
    load: () => config.remote.aiApps, save: c => { config.remote.aiApps = c; saveConfig(); }, encrypt: encOrNull, decrypt: e => (e.enc ? decKey(e) : ''), version: app.getVersion(), ask: askWindow,
    store: { rows: projectRows,
      read: i => (SAFE_ID.test(i) ? readJSON(path.join(PROJECTS(), i + '.json'), null) : null),
      write: p => { if (!p || !SAFE_ID.test(p.id)) throw new Error('Bad project'); writeJSON(path.join(PROJECTS(), p.id + '.json'), p); } },
    late: (i, runs) => tell('apps:late', i, runs), onStatus: () => { if (aiApps) tell('apps:status', aiApps.status()); },
    ...(SMOKE ? { port: 0 } : {}),
  });
}

// ---------- ChatGPT plan ----------
let chatgpt = null;
const planFetch = (u, o) => (SMOKE ? fakeOpenAI(u, o) : fetch(u, o));
function initChatGPT() {
  chatgpt = createChatGPT({ load: () => config.remote.chatgpt, save: c => { config.remote.chatgpt = c; saveConfig(); }, encrypt: encOrNull, decrypt: e => (e && e.enc ? decKey(e) : ''),
    openBrowser: SMOKE ? fakeBrowser : u => shell.openExternal(u), fetchFn: planFetch, onChange: () => { if (chatgpt) tell('plan:status', planStatus()); } });
}
const planStatus = () => ({ status: chatgpt.status(), provider: publicProviders().chatgpt });
// The self-check's stand-ins for OpenAI and for the browser.
const fake = { keys: null, nonce: '', n: 0, refused: '' };
async function fakeBrowser(url) { const q = new URL(url).searchParams, to = new URL(q.get('redirect_uri')); fake.nonce = q.get('nonce'); await fetch(to.href + '?code=c&client_id=oaiapp_smoke&state=' + encodeURIComponent(q.get('state'))); }
async function fakeOpenAI(url, o) {
  const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
  const k = fake.keys = fake.keys || crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), b64 = x => Buffer.from(JSON.stringify(x)).toString('base64url'), t = Math.floor(Date.now() / 1000);
  if (url.endsWith('/jwks.json')) return json({ keys: [{ ...k.publicKey.export({ format: 'jwk' }), kid: 'k' }] });
  if (url.endsWith('/oauth/revoke')) return new Response('');
  if (url.endsWith('/oauth/token')) { const c = b64({ alg: 'RS256', kid: 'k' }) + '.' + b64({ iss: 'https://auth.openai.com', aud: 'oaiapp_smoke', sub: 's', email: 'me@example.test', nonce: fake.nonce, iat: t, exp: t + 600 }); fake.n++; return json({ access_token: 'acc-' + fake.n, refresh_token: 'ref-' + fake.n, expires_in: 3600, scope: 'openid chatgpt.tokens.use.direct', id_token: c + '.' + crypto.sign('RSA-SHA256', Buffer.from(c), k.privateKey).toString('base64url') }); }
  if (url.endsWith('/v1/models')) return json({ models: [{ slug: 'gpt-x', visibility: 'list' }] });
  if (o.redirect !== 'error') return json({ detail: 'redirects' }, 401);
  const b = JSON.parse(o.body), ask = b.input[0].content, ev = (...l) => new Response(l.map(x => 'data: ' + JSON.stringify(x) + '\n\n').join(''), { headers: { 'content-type': 'text/event-stream' } }), d = delta => ({ type: 'response.output_text.delta', delta }), code = c => ({ error: { code: 'subscription_sharing_' + c, message: 'm' } });
  if (ask === 'REFRESH' && !fake.refused) { fake.refused = o.headers.Authorization; return json({ detail: 'x' }, 401); }
  if (o.headers.Authorization === fake.refused || !/^Bearer acc-\d+$/.test(o.headers.Authorization) || 'temperature' in b || b.store !== false) return json({ detail: 'x' }, 401);
  if (ask === 'LIMIT') return json(code('usage_limit_exceeded'), 429);
  if (ask === 'INELIGIBLE') return json(code('user_not_eligible'), 403);
  if (ask === 'DOWN') return json(code('usage_unavailable'), 503);
  if (ask === 'CUT') return ev(d('Half'));
  if (ask === 'REFUSED') return ev(d('Half'), { type: 'response.incomplete', response: { incomplete_details: { reason: 'content_filter' } } });
  if (ask === 'JSON FAILED') return json({ status: 'failed', error: { code: 'x', message: 'it failed' }, output: [{ content: [{ type: 'output_text', text: 'Half' }] }] });
  if (ask === 'SLOW') return new Response(new ReadableStream({ start(c) { c.enqueue(Buffer.from('data: ' + JSON.stringify(d('Half')) + '\n\n')); o.signal.addEventListener('abort', () => c.error(new Error('aborted'))); } }), { headers: { 'content-type': 'text/event-stream' } });
  if (ask === 'MID') return ev(d('Half'), { type: 'response.failed', response: code('usage_limit_exceeded') });
  return ev(d('Plan '), d('says hi.'), { type: 'response.completed', response: {} });
}

// ---------- IPC ----------
const SAFE_ID = /^[a-z0-9-]{6,64}$/;
function handle(ch, fn) { ipcMain.handle(ch, async (e, ...a) => fn(e, ...a)); }

const projectFile = id => { if (!SAFE_ID.test(id)) throw new Error('Bad id'); return path.join(PROJECTS(), id + '.json'); };
const readProject = id => readKept(projectFile(id), 'this script', isObject) || null;
let listed = new Map(); // file -> { key, row }: a project is read again only when its time or size changed (its history makes it large)
/** Every script, the newest first: for the Projects page and for AI apps. */
function projectRows() {
  fs.mkdirSync(PROJECTS(), { recursive: true });
  const next = new Map(), rows = fs.readdirSync(PROJECTS()).filter(f => f.endsWith('.json')).map(f => {
    const file = path.join(PROJECTS(), f);
    let st; try { st = fs.statSync(file); } catch { return null; }
    const key = st.mtimeMs + ':' + st.size, hit = listed.get(file);
    if (hit && hit.key === key) { next.set(file, hit); return hit.row; }
    const p = readJSON(file, null);
    // A copy made by hand has the id of the original inside: a row for it would open and delete the original.
    const row = p && SAFE_ID.test(p.id) && p.id + '.json' === f ? { id: p.id, title: p.title, type: p.brief && p.brief.type, updatedAt: p.updatedAt, createdAt: p.createdAt,
      words: (String(p.content || '').match(/\S+/g) || []).length, preview: String(p.content || '').slice(0, 220) } : null;
    if (row && st.mtimeMs < Date.now() - 2000) next.set(file, { key, row }); // one written this moment may change again within the same clock tick, and one that could not be read may be readable next time
    return row;
  });
  listed = next;
  return rows.filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

function registerIPC() {
  handle('app:info', () => ({ version: app.getVersion(), dataDir: app.getPath('userData'), encryption: safeStorage.isEncryptionAvailable(), smoke: SMOKE }));
  handle('config:get', () => ({ settings: config.settings, providers: publicProviders(), encryption: safeStorage.isEncryptionAvailable() }));
  handle('config:setSettings', (e, s) => {
    const was = config.settings.openAtLogin;
    config.settings = { ...config.settings, ...(s || {}) }; saveConfig();
    if (config.settings.openAtLogin !== was) applyLoginItem();
    return config.settings;
  });
  handle('config:setProvider', (e, id, patch) => {
    if (!Object.hasOwn(P.PROVIDERS, id)) throw new Error('Unknown provider');
    const allowed = {};
    for (const k of ['model', 'baseUrl', 'enabled', 'models']) if (patch && k in patch) allowed[k] = patch[k];
    config.providers[id] = { ...(config.providers[id] || {}), ...allowed };
    saveConfig();
    return publicProviders()[id];
  });
  handle('config:setKey', (e, id, key) => {
    if (!Object.hasOwn(P.PROVIDERS, id)) throw new Error('Unknown provider');
    if (P.PROVIDERS[id].plan) throw new Error('This one uses a sign-in, not a key.');
    key = String(key || '').trim();
    if (key) config.keys[id] = encKey(key); else delete config.keys[id];
    saveConfig();
    return publicProviders()[id];
  });

  const planModels = async () => {
    const models = await chatgpt.models(), was = config.providers.chatgpt || {};
    config.providers.chatgpt = { ...was, models, model: was.model || models[0] || '' };
    saveConfig();
    return models;
  };
  handle('plan:status', () => planStatus());
  handle('plan:signIn', async () => { await chatgpt.signIn(); if (chatgpt.status().plan) await planModels().catch(() => {}); return planStatus(); });
  handle('plan:cancel', () => chatgpt.cancel());
  handle('plan:signOut', async () => {
    for (const x of running.values()) if (x.plan) { x.signedOut = true; x.abort(); }
    const { revoked } = await chatgpt.signOut();
    return { ...planStatus(), revoked };
  });
  handle('plan:noticed', () => { chatgpt.noticed(); return planStatus(); });
  handle('ai:models', async (e, id, baseUrl) => {
    if (Object.hasOwn(P.PROVIDERS, id) && P.PROVIDERS[id].plan) return planModels();
    const cfg = providerCfg(id, baseUrl && urlOverridable(id) ? { baseUrl } : {});
    const r = P.modelsRequest(id, cfg);
    try {
      const models = P.parseModels(await fetchJSON(r.url, r.headers, 0, stayPut(id)));
      config.providers[id] = { ...(config.providers[id] || {}), models };
      saveConfig();
      return models;
    } catch (err) { throw new Error(friendlyError(id, err, err.status, err.status ? err.message : '')); }
  });
  handle('ai:stream', (e, req) => streamAI(e.sender, req));
  handle('ai:cancel', (e, reqId) => { const c = running.get(reqId); if (c) c.abort(); return !!c; });

  handle('projects:list', () => projectRows());
  handle('projects:load', (e, id) => { const p = readProject(id); aiApps.loaded(id); return p; });
  handle('projects:save', (e, proj) => {
    if (!proj || !SAFE_ID.test(proj.id)) throw new Error('Bad project');
    writeJSON(path.join(PROJECTS(), proj.id + '.json'), aiApps.saving(proj)); // with any draft that arrived since the window read it
    return true;
  });
  handle('projects:addRun', (e, id, run) => aiApps.addRun(String(id), run));
  /** A sound that arrives after the user left its script: only the choice for that cue is written, into the file as it is now. */
  handle('projects:setOverride', (e, id, key, sound) => {
    if (typeof key !== 'string' || (sound !== null && typeof sound !== 'string')) throw new Error('Bad sound choice');
    const p = readProject(id);
    if (!p) return false; // deleted since
    const sfxOverrides = { ...p.sfxOverrides, [key]: sound };
    if (sound === null) delete sfxOverrides[key];
    writeJSON(projectFile(id), { ...p, sfxOverrides });
    return true;
  });
  handle('projects:delete', (e, id) => { fs.rmSync(projectFile(id), { force: true }); return true; });

  handle('file:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Import script', properties: ['openFile'],
      filters: [{ name: 'Scripts & text', extensions: ['txt', 'md', 'fountain', 'srt', 'vtt', 'json', 'html', 'htm', 'rtf', 'csv'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const f = r.filePaths[0];
    if (fs.statSync(f).size > 10 * 1024 * 1024) throw new Error('File is larger than 10 MB.');
    return { name: path.basename(f), ext: path.extname(f).slice(1).toLowerCase(), content: F.decode(fs.readFileSync(f)) };
  });
  const written = new Set(); // what Scripty itself just wrote for the user: the window cannot have any other place opened
  handle('file:export', async (e, { format, name, content }) => {
    const filters = { txt: 'Plain text', md: 'Markdown', fountain: 'Fountain screenplay', html: 'Web page', pdf: 'PDF', srt: 'Subtitles (SRT)', json: 'Scripty project' };
    const safeName = String(name || 'script').replace(/[<>:"/\\|?*\x00-\x1f]+/g, '').trim() || 'script';
    const r = await dialog.showSaveDialog(win, { title: 'Export', defaultPath: safeName + '.' + format, filters: [{ name: filters[format] || format, extensions: [format] }] });
    if (r.canceled || !r.filePath) return null;
    if (format === 'pdf') {
      const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
      const page = dataPath('print-' + crypto.randomUUID() + '.html'); // a file: an address cannot hold a long script. Beside the scripts, so no copy is left anywhere else
      try {
        fs.writeFileSync(page, content, 'utf8');
        await pw.loadFile(page);
        fs.writeFileSync(r.filePath, await pw.webContents.printToPDF({ printBackground: true, pageSize: 'Letter', margins: { marginType: 'default' } }));
      } finally { pw.destroy(); fs.rm(page, { force: true, maxRetries: 5 }, () => {}); } // a scanner holding it must not turn a finished PDF into a failure
    } else fs.writeFileSync(r.filePath, content, 'utf8');
    written.add(r.filePath);
    return r.filePath;
  });
  handle('file:reveal', (e, p) => { if (written.has(p) && fs.existsSync(p)) shell.showItemInFolder(p); });

  // library.json can be edited by hand: a file name is only ever a plain name inside the sound folder.
  const isSfxFile = f => typeof f === 'string' && /^[\w-]+\.[a-z0-9]{2,5}$/i.test(f);
  const sfxPath = (f, sub) => { if (!isSfxFile(f)) throw new Error('Bad sound file name.'); return path.join(SFX_DIR(), sub || '', f); };
  const sfxLib = () => readLib().map(s => (isSfxFile(s.file) ? { ...s, path: sfxPath(s.file) } : s));
  handle('sfx:list', () => sfxLib());
  // Every stored sound is a WAV the renderer made (it has the decoders); W.check refuses anything else before it touches the disk.
  const writeWav = (id, wav, limit) => {
    W.check(wav);
    if (limit && wav.length > limit) throw new Error('This sound is too large.');
    if (!SAFE_ID.test(id)) throw new Error('Bad sound id.');
    fs.mkdirSync(SFX_DIR(), { recursive: true });
    const to = path.join(SFX_DIR(), id + '.wav');
    fs.writeFileSync(to + '.tmp', wav, { flush: true });
    return { file: id + '.wav', commit: () => fs.renameSync(to + '.tmp', to) };
  };
  const storeWav = (id, wav, limit) => { const w = writeWav(id, wav, limit); w.commit(); return w.file; };
  const picked = new Map(); // token -> a path the user chose in the dialog: the renderer cannot ask for any other file
  handle('sfx:pick', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Add sounds to your library', properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'opus', 'm4a', 'flac', 'webm', 'aac'] }] });
    while (picked.size > 500) picked.delete(picked.keys().next().value);
    return (r.canceled ? [] : r.filePaths).map(f => { const token = crypto.randomUUID(); picked.set(token, f); return { token, name: path.basename(f), size: fs.statSync(f).size }; });
  });
  handle('sfx:read', async (e, ref) => {
    const s = !picked.has(ref) && readLib().find(x => x.id === ref && x.file);
    if (!picked.has(ref) && !s) throw new Error('Unknown sound.');
    const kept = s && isSfxFile(s.original) && sfxPath(s.original, 'originals'); // remake a sound from what the user gave us, not from an earlier copy
    const f = kept && fs.existsSync(kept) ? kept : s ? sfxPath(s.file) : picked.get(ref);
    if (fs.statSync(f).size > 400 * 1024 * 1024) throw new Error('larger than 400 MB');
    return fs.promises.readFile(f);
  });
  handle('sfx:save', (e, token, wav, music) => {
    const from = picked.get(token);
    if (!from) throw new Error('Unknown sound.');
    const lib = readLib(), id = crypto.randomUUID(), file = storeWav(id, wav); // the library first: refused, it leaves no sound behind that nothing lists
    const name = path.basename(from, path.extname(from)).replace(/[_\-]+/g, ' ').trim();
    lib.push({ id, name, file, opt: 2, volume: 1, keywords: name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2), ...(music === true ? { music: true } : {}) });
    writeLib(lib);
    picked.delete(token);
    return sfxLib();
  });
  /** A file from an older version becomes a WAV; the original moves to sfx/originals. No WAV means it cannot be converted: remember that, so it is tried once. */
  handle('sfx:replace', (e, id, wav) => {
    const lib = readLib(), s = lib.find(x => x.id === id && x.file && x.opt !== 2 && x.opt !== -1);
    if (!s) return sfxLib();
    if (!wav) s.opt = -1;
    else {
      const from = sfxPath(s.file), next = writeWav(s.id, wav), has = isSfxFile(s.original) && fs.existsSync(sfxPath(s.original, 'originals'));
      if (!has) {
        s.original = fs.existsSync(sfxPath(s.file, 'originals')) ? crypto.randomUUID() + path.extname(s.file) : s.file;
        writeLib(lib); // first note where it will go: if the power fails in between, it is still found
        fs.mkdirSync(path.join(SFX_DIR(), 'originals'), { recursive: true });
        fs.renameSync(from, sfxPath(s.original, 'originals'));
      }
      next.commit();
      Object.assign(s, { file: next.file, opt: 2 });
    }
    writeLib(lib);
    return sfxLib();
  });
  handle('sfx:addGenerated', (e, recipe, prompt) => {
    const r = K.sanitizeRecipe(recipe); // never trust the renderer's copy of an AI reply
    const lib = readLib();
    lib.push({ id: crypto.randomUUID(), name: r.name, volume: 1, keywords: r.keywords, recipe: r, ai: true, prompt: String(prompt || '').slice(0, 300) });
    writeLib(lib);
    return sfxLib();
  });
  // Online clips. The renderer names clips by id, and only ids from our own search results exist: it can never supply an address.
  const found = new Map();
  const clipOf = id => { const c = found.get(String(id)); if (!c) throw new Error('Search for this clip again.'); return c; };
  handle('clips:search', async (e, label, kind, o) => {
    const list = await C.search(str(label, 200), kind === 'music' ? 'music' : 'sfx', { noCredit: !!(o && o.noCredit) }, fetch);
    for (const c of list) found.set(c.id, c);
    while (found.size > 1000) found.delete(found.keys().next().value);
    return list.map(({ url, ...c }) => c);
  });
  // Scripts to read: from Wikisource only. The window gives the words to look for, or the number of a text, never an address.
  const wikiFetch = SMOKE ? () => Promise.reject(new Error('The self-check searches nothing.')) : (u, o) => fetch(u, o);
  handle('scripts:search', (e, q) => ScriptSearch.find(str(q, 200), wikiFetch));
  handle('scripts:get', (e, id) => ScriptSearch.get(id, wikiFetch));
  handle('clips:get', (e, id) => C.download(clipOf(id).url, fetch)); // kept in memory only; nothing is stored until it is a WAV
  handle('clips:add', (e, id, wav, label, waiting) => {
    const c = clipOf(id), lib = readLib();
    let s = lib.find(x => x.source && x.source.id === c.id);
    if (!s) {
      s = { id: crypto.randomUUID(), name: c.title.replace(/\.(wav|mp3|aiff?|flac|ogg|m4a)$/i, ''), opt: 2, volume: 1,
        keywords: [K.poolKey(label)].filter(Boolean), ...(K.poolKey(label) ? { pool: K.poolKey(label) } : {}), ...(waiting === true ? { waiting: true } : {}), // the whole phrase: "door knock" must not capture every cue with "door" in it
        source: { id: c.id, title: c.title, creator: c.creator, license: c.license, licenseName: c.licenseName, licenseUrl: c.licenseUrl, page: c.page, credit: c.credit } };
      s.file = storeWav(s.id, wav, 55 * 1024 * 1024); // three minutes of stereo
      lib.push(s);
      writeLib(lib);
    } else if (s.waiting && waiting !== true) { delete s.waiting; writeLib(lib); } // chosen by hand after all
    return { id: s.id, lib: sfxLib() };
  });
  // Takes: several sounds for one cue. A made one waits for the user to hear and keep it; until then nothing plays it.
  handle('takes:cost', (e, items) => voice.soundCost(items));
  handle('takes:buy', (e, quote, i) => voice.makeSound(String(quote), i));
  handle('takes:make', (e, pack, text, seconds) => maker.make(pack === 'music' ? 'music' : 'sounds', str(text, 600), Number(seconds)).then(r => r.data));
  handle('takes:store', (e, wav, o) => {
    o = o && typeof o === 'object' ? o : {};
    const id = crypto.randomUUID(), lib = readLib(), pool = K.poolKey(o.pool), music = o.music === true, name = str(o.name, 80).trim() || (music ? 'Music' : 'Sound');
    if (!music && !pool) throw new Error('Which cue is this sound for?');
    lib.push({ id, name, file: storeWav(id, wav, 60 * 1024 * 1024), opt: 2, volume: 1, keywords: music ? [] : [pool], made: o.made === 'elevenlabs' ? 'elevenlabs' : 'pc', prompt: str(o.prompt, 600),
      checks: (Array.isArray(o.checks) ? o.checks : []).slice(0, 8).map(x => str(x, 60)), ...(music ? { music: true } : { pool, waiting: true }) });
    writeLib(lib);
    return { id, lib: sfxLib() };
  });
  handle('takes:keep', (e, ids) => {
    const want = new Set((Array.isArray(ids) ? ids : []).map(String)), lib = readLib();
    for (const s of lib) if (want.has(s.id)) delete s.waiting;
    writeLib(lib);
    return sfxLib();
  });
  handle('packs:status', () => packs.status());
  handle('packs:install', async (e, id) => { await packs.install(String(id)); return packs.status(); });
  handle('packs:stop', (e, id) => { packs.stop(String(id)); return packs.status(); });
  handle('packs:remove', async (e, id) => {
    if (Object.values(packs.status()).some(p => p.busy)) throw new Error('A download is running.');
    if (id === 'speech') { tell('hear:lost', 'Voice following was removed.'); await earStop(); } // its files are free only when it has ended
    packs.remove(String(id)); return packs.status();
  });
  handle('hear:start', () => earStart());
  handle('hear:stop', () => earStop());
  ipcMain.on('hear:audio', (e, samples, t) => { if (ear && samples instanceof Float32Array && samples.length <= 16000) ear.p.postMessage({ type: 'audio', samples, t: Number(t) }); });
  if (SMOKE) handle('smoke:wav', (e, wav) => { const id = crypto.randomUUID(), lib = readLib(); lib.push({ id, name: 'Routing test tone', file: storeWav(id, wav), opt: 2, volume: 1, keywords: ['routing test tone'] }); writeLib(lib); return sfxLib(); });
  handle('hotkeys:set', (e, hk) => applyHotkeys(hk));
  handle('sfx:update', (e, entry) => {
    const lib = readLib();
    const i = lib.findIndex(s => s.id === entry.id);
    if (i >= 0) {
      lib[i] = { ...lib[i], name: String(entry.name || lib[i].name), volume: Number(entry.volume) || 1,
        keywords: (entry.keywords || []).map(k => String(k).toLowerCase().trim()).filter(Boolean) };
      writeLib(lib);
    }
    return sfxLib();
  });
  handle('sfx:remove', (e, id) => {
    const lib = readLib();
    const s = lib.find(x => x.id === id);
    if (s && isSfxFile(s.file)) fs.rmSync(sfxPath(s.file), { force: true });
    if (s && isSfxFile(s.original)) fs.rmSync(sfxPath(s.original, 'originals'), { force: true });
    writeLib(lib.filter(x => x.id !== id));
    return sfxLib();
  });

  handle('shell:openExternal', (e, url) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); });
  handle('win:setTheme', (e, theme) => {
    nativeTheme.themeSource = theme;
    if (win && win.setTitleBarOverlay) win.setTitleBarOverlay(barFor(theme));
  });
  handle('win:reading', (e, on) => setAwake(!!on, e.sender));
  handle('data:open', () => shell.openPath(app.getPath('userData')));

  // ---------- Model Lab ----------
  handle('phrases:list', () => readPhrases().map(Ph.cleanSet).filter(Boolean));
  handle('phrases:add', (e, sets) => { if (!Array.isArray(sets)) throw new Error('Bad phrases'); const l = readPhrases(), add = Ph.newSets(l, sets); if (add.length) writeList(PHRASES(), [...add, ...l]); return true; }); // what is there stays as it is, even what this version does not know
  handle('phrases:remove', (e, id) => { writeList(PHRASES(), readPhrases().filter(s => !s || s.id !== id)); return true; });
  handle('lab:get', () => readSettings(LAB()));
  handle('lab:set', (e, patch) => {
    const lab = readSettings(LAB());
    for (const k of LAB_KEYS) if (patch && k in patch) lab[k] = patch[k];
    if (JSON.stringify(lab).length > 50000) throw new Error('Lab settings too large');
    writeSettings(LAB(), lab);
    return lab;
  });
  handle('lab:hardware', () => probeHardware());
  handle('lab:catalog', (e, q, withHF) => labCatalog(q, !!withHF));
  handle('lab:pull', (e, name) => labPull(e.sender, String(name)));
  handle('lab:cancelPull', (e, name) => { const c = pulls.get(String(name)); if (c) c.abort(); return !!c; });
  handle('lab:examples', () => readExamples());
  handle('lab:addExample', (e, x) => {
    if (!x || !String(x.user || '').trim() || !String(x.output || '').trim()) return null;
    if (Object.hasOwn(P.PROVIDERS, x.provider) && P.PROVIDERS[x.provider].plan) return null; // plan text never trains another model
    const list = readExamples();
    const ex = cleanExample(x);
    list.push(ex);
    writeExamples(list.slice(-3000)); // ponytail: keep the newest 3000; a real store when anyone needs more
    return ex;
  });
  handle('lab:patchExample', (e, id, patch) => {
    const list = readExamples(), ex = list.find(x => x.id === id);
    if (!ex) return null;
    if (patch && 'teacher' in patch) { ex.teacher = str(patch.teacher, 60000); ex.teacherModel = str(patch.teacherModel, 160); }
    writeExamples(list);
    return ex;
  });
  handle('lab:removeExample', (e, id) => { writeExamples(id === '*' ? [] : readExamples().filter(x => x.id !== id)); return true; });
  handle('lab:exportKit', (e, o) => { const r = exportKit(o); written.add(r.dir); return r; });

  // ---------- Remote Link ----------
  handle('route:status', () => routing.status());
  handle('route:add', (e, where) => { routing.add('obs', where === 'lan' ? 'lan' : 'here'); return routing.status(); });
  handle('route:set', async (e, id, patch) => { await routing.set(String(id), patch && typeof patch === 'object' ? patch : {}); return routing.status(); });
  handle('route:remove', async (e, id) => { await routing.remove(String(id)); return routing.status(); });
  handle('route:copy', (e, id) => { copyText(routing.link(String(id))); return routing.status(); }); // the key goes to the clipboard, never to the window
  handle('route:port', async (e, p) => { await routing.setPort(Number(p)); return routing.status(); });
  handle('route:pairOpen', async () => { await routing.pairOpen(); return routing.status(); });
  handle('route:pairClose', async () => { await routing.pairClose(); return routing.status(); });
  handle('route:pairCopy', () => { copyText(routing.pairLink()); return routing.status(); });
  // Links to other Scriptys: the window passes ids, codes and text it shows. Addresses and keys stay here.
  handle('rx:ready', () => { routeLink.start(); return routeLink.status(); });
  handle('rx:find', () => routeLink.find());
  handle('rx:paste', async () => {
    const text = clipboard.readText(), m = /scripty-link:([\d.]+):/.exec(text), found = routeLink.paste(text);
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Connect', 'Cancel'], defaultId: 1, cancelId: 1, message: 'Connect to the PC at ' + m[1] + '?', detail: 'Only do this if you copied the link on your own other PC.' });
    return r.response === 0 ? found : null;
  });
  handle('rx:pair', async (e, id, code) => { await routeLink.pair(String(id), String(code).slice(0, 40)); return routeLink.status(); });
  handle('rx:disconnect', (e, id) => { routeLink.disconnect(String(id)); return routeLink.status(); });
  handle('rx:volume', (e, id, v) => { routeLink.setVolume(String(id), Number(v)); return routeLink.status(); });
  handle('rx:sound', (e, id, sound, ver) => routeLink.sound(String(id), String(sound), String(ver)));
  handle('rx:time', (e, id) => routeLink.time(String(id)));
  handle('rx:report', (e, id, r) => routeLink.report(String(id), r));
  handle('rx:command', (e, id, type) => routeLink.command(String(id), String(type)));
  ipcMain.on('route:signal', (e, id, sdp, k) => routing.signal(String(id), sdp, k));
  handle('rx:signal', (e, id, sdp, k) => routeLink.signal(String(id), sdp, k));
  ipcMain.on('route:offer', (e, ids) => { try { routing.offer(ids); } catch (err) { console.error(err); } });
  ipcMain.on('route:event', (e, m) => routing.send(cleanEvent(m)));
  handle('voice:status', () => voiceStatus());
  handle('voice:setKey', (e, key) => {
    key = str(key, 500).trim();
    if (key) config.keys.elevenlabs = encKey(key); else delete config.keys.elevenlabs;
    saveConfig();
    return voiceStatus();
  });
  handle('voice:refresh', async () => { await voice.refresh(); return voiceStatus(); });
  handle('voice:find', (e, lines) => voice.find(lines));
  handle('voice:cost', (e, lines) => voice.cost(lines));
  /** A line the service refuses is an answer, so that the others still get made; everything else stops. */
  handle('voice:make', async (e, line) => { try { return await voice.make(line); } catch (err) { if ([400, 404, 422].includes(err.status)) return { refused: err.message }; throw err; } });
  handle('voice:save', (e, id, wav) => voice.save(id, wav));
  handle('voice:clear', () => { voice.clear(); return voice.size(); });
  if (SMOKE) handle('smoke:spoken', (e, id) => (id ? fs.readFileSync(voice.file(id)) : spoken));
  handle('apps:status', () => aiApps.status());
  handle('apps:enable', async (e, on) => { await aiApps.enable(on === true); return aiApps.status(); });
  handle('apps:port', async (e, p) => { await aiApps.setPort(Number(p)); return aiApps.status(); });
  handle('apps:disconnect', (e, kind) => { aiApps.disconnect(String(kind)); return aiApps.status(); });
  /** The secret goes to the app's own setup, the clipboard or a file the user chose, never to the window. */
  handle('apps:connect', async (e, kind) => {
    kind = String(kind);
    aiApps.setup('codex', ''); // not running: said before anything is asked or made
    if (kind !== 'claude-desktop') { aiApps.setup(kind, ''); aiApps.connect(kind, s => copyText(aiApps.setup(kind, s))); return { done: true, status: aiApps.status() }; }
    const r = SMOKE ? { filePath: dataPath('Scripty.mcpb') } : await dialog.showSaveDialog(win, { title: 'Save the Scripty extension for Claude', defaultPath: 'Scripty.mcpb', filters: [{ name: 'Claude extension', extensions: ['mcpb'] }] });
    if (r.canceled || !r.filePath) return { done: false, status: aiApps.status() }; // nothing made: an earlier setup still works
    aiApps.connect(kind, s => fs.writeFileSync(r.filePath, aiApps.extension(kind, s)));
    return { done: true, status: aiApps.status() };
  });
  ipcMain.on('apps:answer', (e, n, r) => { const f = asks.get(n); if (f) { asks.delete(n); f(r && typeof r === 'object' ? r : {}); } });
  handle('remote:status', () => remoteStatus());
  handle('remote:enable', async (e, on) => {
    config.remote.enabled = !!on; saveConfig();
    if (on) await startRemote(); else { await remote.stop(); remoteError = ''; }
    return remoteStatus();
  });
  handle('remote:port', async (e, port) => {
    port = Math.round(Number(port));
    if (!(port >= 1024 && port <= 65535)) throw new Error('Port must be between 1024 and 65535.');
    config.remote.port = port; saveConfig();
    if (config.remote.enabled) { await remote.stop(); await startRemote(); }
    return remoteStatus();
  });
  handle('remote:newCode', () => { remote.newPairing(); return remoteStatus(); });
  handle('remote:revoke', (e, id) => { remote.revoke(String(id)); return remoteStatus(); });
  handle('remote:pushUpdate', (e, id) => ({ sent: remote.pushUpdate(String(id)) }));
  ipcMain.on('remote:state', (e, s) => remote.setState(s));
}

if (!SMOKE && !app.requestSingleInstanceLock()) app.quit();
else {
  // Clicking Scripty again always brings a usable window forward: restores, un-hides, or recreates it.
  app.on('second-instance', () => {
    if (!config) return;
    if (!win || win.isDestroyed()) return createWindow();
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show();
    win.focus();
  });
  app.whenReady().then(() => {
    config = loadConfig();
    initRemote();
    initVoice();
    initPacks();
    initRouting();
    initAiApps();
    initChatGPT();
    Menu.setApplicationMenu(null);
    registerIPC();
    createWindow();
    if (unread.has(CONFIG())) dialog.showMessageBox(win, { type: 'warning', noLink: true, message: 'Scripty could not read its settings', detail: 'It started with the usual ones, without your keys and linked devices. Your scripts and sounds are not affected. Before anything new is saved, the file is kept as config.json.bad-(number) in the data folder.' });
    if (config.remote.enabled && !SMOKE) startRemote();
    routing.sync();
    if (!SMOKE && process.env.LOCALAPPDATA) createTether({ dir: process.env.DENWRIGHT_TETHER_DIR || path.join(process.env.LOCALAPPDATA, 'Denwright', 'tether'), routing }).start();
    aiApps.sync();
  });
  app.on('before-quit', () => { quitting = true; if (remote) remote.stop(); });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); earStop(); });
  app.on('window-all-closed', () => app.quit());
}
