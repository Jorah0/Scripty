/* Scripty renderer: UI, AI orchestration (single + Writers' Room), editor tools, performance tools. */
'use strict';
const K = window.ScriptKit;
const api = window.scripty;

// ================= utilities =================
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => crypto.randomUUID();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const cleanErr = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
function timeAgo(t) {
  const s = (Date.now() - (t || 0)) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return new Date(t).toLocaleDateString();
}
function cleanOutput(t) {
  t = String(t || '').trim();
  const m = /^```[\w-]*\n([\s\S]*?)\n?```$/.exec(t);
  return m ? m[1].trim() : t;
}

const ICONS = {
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  wave: '<path d="M2 13a2 2 0 0 0 2-2V7a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0V4a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0v-4a2 2 0 0 1 2-2"/>',
  cpu: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  wand: '<path d="m15 4 5 5M3 21l12-12M14 7l3 3"/><path d="M20 15v4M18 17h4M8 2v4M6 4h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  share: '<path d="M4 12h6m0 0 8-7m-8 7 8 7M15 5h3v3M15 19h3v-3"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  timer: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.7 9.7 0 0 0-6.7 2.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15 6.7L3 16M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M3 21v-5h5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10a7 7 0 0 1-14 0M12 17v5"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  bulb: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7l10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15zM20 17v5H6.5A2.5 2.5 0 0 1 4 19.5"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  crown: '<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zM5 20h14"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 17h8M10 13h4"/>',
  'panel-left': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
  'panel-right': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A5.6 5.6 0 0 0 22 10c0-4.4-4.5-8-10-8z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20"/>',
  video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m22 8-6 4 6 4V8z"/>',
  headphones: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>',
  megaphone: '<path d="m3 11 18-5v12L3 14v-3zM11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  gamepad: '<path d="M6 12h4M8 10v4M15 13h.01M18 11h.01"/><rect x="2" y="6" width="20" height="12" rx="2"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  phone: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
  merge: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
};
const ic = name => '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
function hydrateIcons(root) { $$('i[data-icon]', root).forEach(i => { i.outerHTML = ic(i.dataset.icon); }); }

const GROUP_ICON = { Video: 'video', Audio: 'headphones', Screen: 'film', Marketing: 'megaphone', Live: 'mic', Interactive: 'gamepad', Written: 'book' };
const LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Dutch', 'Polish', 'Russian', 'Ukrainian', 'Turkish', 'Arabic', 'Hindi',
  'Bengali', 'Japanese', 'Korean', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Indonesian', 'Vietnamese', 'Thai', 'Filipino', 'Swedish', 'Greek', 'Hebrew'];
const POVS = ['', 'First person (I)', 'Second person (you)', 'Third person', 'Mixed'];
const RATINGS = ['', 'Family-friendly', 'Teen', 'Mature'];
const ACCENTS = { violet: ['#8b5cf6', '#ec4899'], blue: ['#3b82f6', '#06b6d4'], emerald: ['#10b981', '#84cc16'], amber: ['#f59e0b', '#ef4444'], rose: ['#f43f5e', '#f97316'] };
const FONTS = { sans: ['Sans', 'var(--ui)'], serif: ['Serif', 'Georgia, Cambria, "Times New Roman", serif'], mono: ['Mono', '"Cascadia Code", Consolas, monospace'], courier: ['Courier (screenplay)', '"Courier Prime", "Courier New", Courier, monospace'] };
const SPK_COLORS = ['#8b5cf6', '#ec4899', '#06b6d4', '#f59e0b', '#10b981', '#3b82f6', '#ef4444', '#84cc16', '#f97316', '#14b8a6'];
const STRATEGIES = {
  synthesize: ['Draft & Merge', 'Every AI writes a draft at the same time, then the lead AI merges the best parts into one script.'],
  relay: ['Relay', 'Outline → Draft → Critique → Polish. Each stage is handled by the AI you assign.'],
  judge: ['Compete & Judge', 'Every AI writes a draft; a judge AI scores them and picks the winner. You can still use any draft.'],
};
const GEN_LABEL = { create: 'Generate script', revise: 'Revise script', fix: 'Fix & polish', continue: 'Continue writing', adapt: 'Adapt to script' };

// ================= state =================
const state = {
  /** The library as main sends it. Takes that wait for the user's ear and background music are kept apart, so no cue can ever play one. */
  get sfxLib() { return this.sounds; },
  set sfxLib(all) { this.sounds = all.filter(s => !s.waiting && !s.music); this.takes = all.filter(s => s.waiting); this.tracks = all.filter(s => s.music); },
  sounds: [], takes: [], tracks: [],
  settings: null, given: null, providers: {}, info: {}, project: null, view: 'studio', editorMode: 'edit', tool: 'runs',
  analysis: K.analyzeScript('', 150), liveRuns: new Set(), genRun: null, readSeq: [], reading: false, readToken: null, voices: [], dirty: false,
};
const brief = () => state.project.brief;
const editor = () => $('#editor');
const wpm = () => Number(brief().wpm) || K.typeOf(brief().type).wpm;
/** What the length counts: the spoken words, or in an emote-only script (nothing is said aloud) all of its words, as read. */
const lengthNow = a => (brief().delivery === 'emote' ? { words: a.words, seconds: Math.round(a.words / wpm() * 60) } : { words: a.spokenWords, seconds: a.seconds });
const targetPlan = () => K.lengthPlan({ type: brief().type, value: brief().length.value, unit: brief().length.unit, wpm: brief().wpm });
const pname = id => (state.providers[id] && state.providers[id].label) || id;
const pcolor = id => (state.providers[id] && state.providers[id].color) || '#888';
const defModel = id => (state.providers[id] && state.providers[id].model) || '';
/** Who writes now: an AI that the program which started Scripty chose (state.given, this start only, never saved), else the user's own choice. */
const engineNow = () => (state.given ? { ...state.settings.engine, mode: 'single', single: state.given } : state.settings.engine);

function defaultEngine() {
  return {
    mode: 'single', single: { provider: 'anthropic', model: '' }, strategy: 'synthesize',
    room: [{ provider: 'anthropic', model: '' }, { provider: 'openai', model: '' }, { provider: 'gemini', model: '' }],
    lead: { provider: 'anthropic', model: '' },
    relay: { outline: { provider: 'gemini', model: '' }, draft: { provider: 'anthropic', model: '' }, critique: { provider: 'openai', model: '' }, polish: { provider: 'anthropic', model: '' } },
  };
}
function withDefaults(s) {
  const e = defaultEngine();
  s.engine = { ...e, ...(s.engine || {}), relay: { ...e.relay, ...((s.engine || {}).relay || {}) } };
  if (s.autoApply == null) s.autoApply = true;
  if (s.sfxVary == null) s.sfxVary = 0.5;
  if (s.followLead == null) s.followLead = 1;
  const taken = Object.values(s.hotkeys || {}).includes('F7');
  s.hotkeys = { next: 'F9', source: taken ? '' : 'F7', replay: 'F8', stop: 'F10', aivoice: '', music: '', follow: '', global: false, ...(s.hotkeys || {}) };
  return s;
}

function newProject(type) {
  type = K.SCRIPT_TYPES[type] ? type : 'youtube';
  const t = K.typeOf(type);
  return {
    id: uid(), title: 'Untitled script', createdAt: Date.now(), updatedAt: Date.now(), content: '', snapshots: [], runs: [], voices: {}, aiVoices: {}, sfxOverrides: {}, music: { id: '', volume: 0.25 },
    brief: {
      mode: 'create', type, title: '', ideas: '', focus: '', audience: '', tones: [], tags: [], pov: '', rating: '', language: 'English', delivery: 'say',
      people: 1, characters: [{ name: '', notes: '', lore: '' }], scene: { location: '', describe: '', context: '' }, length: { value: t.defaultLength[0], unit: t.defaultLength[1] }, wpm: 0, options: [],
      include: { sfx: true, music: false, visuals: false, timestamps: false, pauses: ['asmr', 'meditation'].includes(type) },
      extra: '', useEditorAsSource: true, source: '',
    },
  };
}
function normalizeProject(p) {
  const d = newProject(p && p.brief && p.brief.type);
  const b = (p && p.brief) || {};
  const SAFE = /^[\w-]{1,64}$/;
  const safeRun = r => r && SAFE.test(r.id) && Array.isArray(r.lanes) && r.lanes.every(l => l && SAFE.test(l.id) && SAFE.test(String(l.provider || '')))
    && [r.final, r.activeLane, r.winner, r.applied].every(x => x == null || SAFE.test(x));
  const timing = l => (Array.isArray(l) ? l : []).filter(x => x && typeof x === 'object').slice(0, 5000).map(x => ({ label: String(x.label).slice(0, 500), t: Math.max(0, Number(x.t) || 0) })), spare = p && Array.isArray(p.cueTimings) ? p.cueTimings : [];
  const arr = v => (Array.isArray(v) ? v : []), strs = v => arr(v).filter(x => typeof x === 'string'), obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const fixRun = r => r.status === 'running' ? { ...r, status: 'cancelled', lanes: (r.lanes || []).map(l => ['running', 'waiting'].includes(l.status) ? { ...l, status: 'cancelled' } : l) } : r;
  return {
    ...d, ...p,
    title: typeof p.title === 'string' ? p.title : d.title, content: typeof p.content === 'string' ? p.content : '',
    brief: { ...d.brief, ...b, type: d.brief.type, mode: Object.hasOwn(K.MODES, b.mode) ? b.mode : 'create', delivery: Object.hasOwn(K.DELIVERIES, b.delivery) ? b.delivery : 'say', tones: strs(b.tones), tags: strs(b.tags), options: strs(b.options),
      people: Math.max(1, Math.min(200, Math.round(Number(b.people)) || 1)), length: { ...d.brief.length, ...(b.length || {}) }, include: { ...d.brief.include, ...(b.include || {}) },
      scene: { ...d.brief.scene, ...(b.scene && typeof b.scene === 'object' ? b.scene : {}) },
      characters: arr(b.characters).length ? b.characters.map(c => ({ ...obj(c), ...Object.fromEntries(['name', 'notes', 'lore'].map(k => [k, String(obj(c)[k] ?? '')])) })) : d.brief.characters },
    snapshots: arr(p.snapshots).filter(s => s && SAFE.test(s.id) && typeof s.content === 'string').map(s => ({ ...s, words: Number(s.words) || K.countWords(s.content), t: Number(s.t) || Date.now(), label: String(s.label || 'Snapshot') })),
    runs: arr(p.runs).filter(safeRun).map(fixRun), voices: obj(p.voices), aiVoices: cleanVoices(p.aiVoices), sfxOverrides: obj(p.sfxOverrides),
    music: { id: typeof obj(p.music).id === 'string' ? p.music.id : '', volume: Number.isFinite(obj(p.music).volume) ? Math.max(0, Math.min(1, p.music.volume)) : 0.25 },
    cueTiming: timing(p.cueTiming), cueTimings: spare.map(timing).filter(t => t.length), origin: cleanOrigin(p.origin),
  };
}
/** Where a script that was found came from, and what its author says about using it; null for one written here. */
function cleanOrigin(o) {
  if (!o || typeof o !== 'object') return null;
  const s = (k, n) => (typeof o[k] === 'string' ? o[k].trim().slice(0, n) : ''), url = s('url', 2000);
  return { title: s('title', 200), author: s('author', 120), url: /^https?:\/\/[^\s]+$/i.test(url) ? url : '', licence: s('licence', 700), terms: (Array.isArray(o.terms) ? o.terms : []).filter(x => typeof x === 'string').slice(0, 8).map(x => x.slice(0, 300)) };
}
function welcomeProject() {
  const p = newProject('youtube');
  p.title = 'Welcome to Scripty';
  p.brief.people = 2;
  p.brief.characters = [{ name: 'Alex', notes: 'curious host' }, { name: 'Sam', notes: 'skeptical co-host' }];
  p.brief.tones = ['Conversational', 'Funny'];
  p.brief.include.music = true;
  p.brief.include.timestamps = true;
  p.content = [
    '## [00:00] Cold Open',
    '[MUSIC: upbeat intro sting]',
    'ALEX: What if your next script could practically write itself — and still sound like you?',
    'SAM: (laughing) You say that about every app.',
    '[SFX: whoosh]',
    '',
    '## [00:15] The Hook',
    'ALEX: Today three different AIs get the same brief. One judge. One winner.',
    'SAM: And the loser reads the sponsor segment in an ASMR whisper.',
    '[SFX: drum roll]',
    'VISUAL: Split screen of three AI logos racing each other.',
    '',
    '## [00:45] Round One',
    'ALEX: First up, a cozy rainy-night story.',
    '[SFX: rain on the window]',
    '[PAUSE 2s]',
    'SAM: (whispering) Okay. I am already sleepy.',
    '[SFX: page turn]',
    'ALEX: Switch to Perform mode and click any sound chip to hear it. Then hit Table read.',
    '[SFX: door knock]',
    'SAM: Who is there?',
    '[SFX: applause]',
  ].join('\n');
  return p;
}

// ================= persistence =================
const saveSettings = debounce(() => api.setSettings(state.settings), 400);
const saveSoon = debounce(() => saveNow(), 800);
function markDirty() { state.dirty = true; const s = $('#save-state'); s.textContent = 'Unsaved'; s.classList.add('dirty'); saveSoon(); }
let saver = api.saveProject; // swapped out by the self-test
async function saveNow() {
  if (!state.project) return true;
  const p = state.project;
  p.content = editor().value;
  p.title = $('#project-title').value.trim() || 'Untitled script';
  p.updatedAt = Date.now();
  try {
    state.dirty = false; // what changes while it is being written counts as new
    await saver(p);
    if (!state.dirty) { const s = $('#save-state'); s.textContent = 'Saved'; s.classList.remove('dirty'); }
    return true;
  } catch (e) { state.dirty = true; toast('Save failed: ' + cleanErr(e), 'err'); return false; }
}

// ================= toasts, modals, menus =================
function toast(msg, kind, action) {
  const el = document.createElement('div');
  el.className = 'toast ' + (kind || '');
  el.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button>' + esc(action.label) + '</button>' : '');
  if (action) el.querySelector('button').onclick = () => { action.fn(); el.remove(); };
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'err' ? 7000 : 4000);
}
let modalClosed = null;
function closeModal() { const f = modalClosed; modalClosed = null; $('#modal-root').innerHTML = ''; if (f) f(); }
function openModal({ title, body, actions = [], wide, onClose }) {
  closeModal();
  modalClosed = onClose || null;
  const root = $('#modal-root');
  root.innerHTML = '<div class="backdrop"><div class="modal ' + (wide ? 'wide' : '') + '" role="dialog" aria-label="' + esc(title) + '"><div class="modal-head"><h2>' + esc(title) +
    '</h2><button class="icon-btn" data-close style="margin-left:auto">' + ic('x') + '</button></div><div class="modal-body">' + body + '</div><div class="modal-foot">' +
    actions.map((a, i) => '<button class="btn ' + (a.primary ? 'primary' : '') + (a.danger ? ' danger' : '') + '" data-mi="' + i + '">' + esc(a.label) + '</button>').join('') + '</div></div></div>';
  const close = closeModal;
  root.querySelector('.backdrop').addEventListener('mousedown', e => { if (e.target.classList.contains('backdrop')) close(); });
  root.querySelector('[data-close]').onclick = close;
  root.querySelectorAll('[data-mi]').forEach(b => { b.onclick = async () => { const a = actions[+b.dataset.mi]; const r = a.onClick ? await a.onClick() : undefined; if (r !== false) close(); }; });
  hydrateIcons(root);
  return close;
}
function confirmModal(text, okLabel) {
  return new Promise(res => openModal({ title: 'Are you sure?', body: '<p>' + esc(text) + '</p>', actions: [{ label: 'Cancel', onClick: () => res(false) }, { label: okLabel || 'Confirm', primary: true, danger: true, onClick: () => res(true) }] }));
}
function closeMenu() { $('#menu-root').innerHTML = ''; document.removeEventListener('mousedown', menuOutside); }
function menuOutside(e) { if (!e.target.closest('.menu')) closeMenu(); }
function openMenu(anchor, items) {
  closeMenu();
  const root = $('#menu-root');
  root.innerHTML = '<div class="menu">' + items.map((it, i) => it === '-' ? '<hr>' : '<button data-mi="' + i + '">' + (it.icon ? ic(it.icon) : '') + esc(it.label) + (it.hint ? '<span>' + esc(it.hint) + '</span>' : '') + '</button>').join('') + '</div>';
  const m = root.firstChild, r = anchor.getBoundingClientRect();
  m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 10) + 'px';
  m.style.top = (r.bottom + m.offsetHeight + 8 > innerHeight ? r.top - m.offsetHeight - 6 : r.bottom + 6) + 'px';
  m.querySelectorAll('[data-mi]').forEach(b => { b.onclick = () => { closeMenu(); items[+b.dataset.mi].onClick(); }; });
  setTimeout(() => document.addEventListener('mousedown', menuOutside), 0);
}

// ================= settings & theme =================
function resolvedTheme() { const t = state.settings.theme; return t === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t; }
function applySettings() {
  const s = state.settings, root = document.documentElement;
  root.dataset.theme = resolvedTheme();
  root.dataset.accent = s.accent || 'violet';
  root.style.setProperty('--editor-font', (FONTS[s.editorFont] || FONTS.sans)[1]);
  root.style.setProperty('--editor-size', (Number(s.editorSize) || 16) + 'px');
  Sound.setVolume(s.sfxVolume);
  Sound.setVariation(s.sfxVary);
  $('#read-rate').value = s.readRate || 1;
  $('#read-sfx').checked = !!s.readSfx;
  $('#view-studio').classList.toggle('no-brief', !!s.hideBrief);
  $('#view-studio').classList.toggle('no-tools', !!s.hideTools);
  const tbtn = $('[data-action="toggle-theme"]');
  if (tbtn) tbtn.innerHTML = ic(resolvedTheme() === 'dark' ? 'sun' : 'moon');
}
function setTheme(t) { state.settings.theme = t; applySettings(); api.setTheme(t); saveSettings(); if (state.view === 'settings') renderSettings(); }

// ================= data binding =================
function getPath(o, p) { return p.split('.').reduce((x, k) => (x == null ? x : x[k]), o); }
function setPath(o, p, v) {
  const ks = p.split('.');
  let x = o;
  for (let i = 0; i < ks.length - 1; i++) { if (x[ks[i]] == null) x[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; x = x[ks[i]]; }
  x[ks[ks.length - 1]] = v;
}
function onBind(el) {
  const path = el.dataset.bind;
  const isS = path.startsWith('S:');
  const target = isS ? state.settings : state.project;
  const p = isS ? path.slice(2) : path;
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.type === 'optnum') { if (!el.validity.valid) { el.reportValidity(); return; } v = v === '' ? null : Number(v); }
  if (el.dataset.type === 'number') v = v === '' ? 0 : Number(v);
  if (el.dataset.type === 'bool') v = !!v;
  if (isS && state.given && p.startsWith('engine.single.')) { // changed here: from now on it is the user's own choice
    Object.assign(state.settings.engine, { mode: 'single', single: state.given }); state.given = null;
    $('#given-note').remove();
  }
  setPath(target, p, v);
  if (p.endsWith('.provider')) setPath(target, p.replace(/\.provider$/, '.model'), '');
  if (isS) saveSettings(); else markDirty();
  if (p === 'brief.type') onTypeChanged();
  if (p.startsWith('brief.length') || p === 'brief.wpm') { renderLengthCalc(); refreshAnalysis(); }
  if (p === 'brief.wpm') { syncWpm(); readerStatus(); }
  if (el.dataset.apply != null) applySettings();
  if (p === 'sfxVolume') Sound.setVolume(v);
  if (isS && p.startsWith('voice')) voiceChanged();
  if (el.dataset.rerender != null) renderBrief();
}
function onTypeChanged() {
  const b = brief(), t = K.typeOf(b.type);
  b.length = { value: t.defaultLength[0], unit: t.defaultLength[1] };
  b.options = b.options.filter(o => t.options.includes(o));
  if (['asmr', 'meditation'].includes(b.type)) b.include.pauses = true;
  renderBrief(); refreshAnalysis(); renderTitleBadge();
  toast('Length set to a typical ' + t.label + ': ' + t.defaultLength[0] + ' ' + t.defaultLength[1]);
}

// ================= brief panel =================
function typeOptions(sel) {
  const groups = {};
  for (const [id, t] of Object.entries(K.SCRIPT_TYPES)) (groups[t.group] = groups[t.group] || []).push([id, t]);
  return Object.entries(groups).map(([g, list]) => '<optgroup label="' + g + '">' + list.map(([id, t]) => '<option value="' + id + '"' + (id === sel ? ' selected' : '') + '>' + esc(t.label) + '</option>').join('') + '</optgroup>').join('');
}
function opts(list, sel, labels) { return list.map((v, i) => '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(labels ? labels[i] : (v || '—')) + '</option>').join(''); }
function providerOptions(sel) {
  return Object.values(state.providers).map(p => '<option value="' + p.id + '"' + (p.id === sel ? ' selected' : '') + '>' + esc(p.label) + '</option>').join('');
}
/** A model text box with a ▾ button that opens the full, scrollable, searchable model list. */
function modelCombo(inputHtml, provider) {
  return '<div class="combo">' + inputHtml + '<button class="combo-btn" data-action="model-menu" data-provider="' + esc(provider) + '" title="Show all models" aria-label="Show all models">▾</button></div>';
}
function openModelMenu(btn) {
  const id = btn.dataset.provider, input = btn.parentElement.querySelector('input');
  closeMenu();
  const root = $('#menu-root');
  root.innerHTML = '<div class="menu model-menu"><input class="input" id="mm-q" placeholder="Search models…" spellcheck="false" autocomplete="off">' +
    '<div class="mm-list" id="mm-list"></div><div class="mm-foot"><span class="hint" id="mm-count"></span>' +
    '<button class="icon-btn" id="mm-refresh" title="Fetch the latest list from the provider">' + ic('refresh') + 'Refresh</button></div></div>';
  const m = root.firstChild, r = btn.parentElement.getBoundingClientRect();
  m.style.width = Math.max(r.width, 300) + 'px';
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px';
  const below = innerHeight - r.bottom;
  m.style.top = (below < 300 && r.top > below ? Math.max(8, r.top - m.offsetHeight - 6) : r.bottom + 6) + 'px';
  let status = '';
  const all = () => [...new Set([state.providers[id].model, ...(state.providers[id].models || [])].filter(Boolean))];
  const draw = () => {
    const q = $('#mm-q').value.trim().toLowerCase(), cur = input.value.trim() || state.providers[id].model;
    const list = all().filter(x => !q || x.toLowerCase().includes(q));
    $('#mm-list').innerHTML = list.map(x => '<button class="mm-item' + (x === cur ? ' on' : '') + '" data-model="' + esc(x) + '">' + esc(x) +
        (x === state.providers[id].model ? '<span>default</span>' : '') + '</button>').join('') +
      (q && !list.includes($('#mm-q').value.trim()) ? '<button class="mm-item custom" data-model="' + esc($('#mm-q').value.trim()) + '">Use “' + esc($('#mm-q').value.trim()) + '”</button>' : '') +
      (status ? '<div class="hint mm-status">' + status + '</div>' : '');
    $('#mm-count').textContent = list.length + ' of ' + all().length + ' models';
    const on = $('#mm-list .on'); if (on && !q) on.scrollIntoView({ block: 'nearest' });
  };
  const pick = model => {
    input.value = model;
    input.dispatchEvent(new Event('input', { bubbles: true })); // runs the normal save/bind path
    closeMenu();
  };
  const refresh = async () => {
    const p = state.providers[id];
    if (!p.ready) { status = esc(p.label) + ' needs an API key before its model list can be loaded.'; return draw(); }
    status = '<span class="spinner"></span> Loading models from ' + esc(p.label) + '…'; draw();
    try { p.models = await api.models(id, p.baseUrl || undefined); renderDatalists(); status = ''; }
    catch (e) { status = esc(cleanErr(e)); }
    if (document.getElementById('mm-list')) draw();
  };
  $('#mm-q').addEventListener('input', draw);
  $('#mm-q').addEventListener('keydown', e => { if (e.key === 'Enter') { const f = $('#mm-list [data-model]'); if (f) pick(f.dataset.model); } });
  $('#mm-list').addEventListener('click', e => { const b = e.target.closest('[data-model]'); if (b) pick(b.dataset.model); });
  $('#mm-refresh').onclick = refresh;
  draw();
  $('#mm-q').focus();
  setTimeout(() => document.addEventListener('mousedown', menuOutside), 0);
  if (all().length <= 1 || !(state.providers[id].models || []).length) refresh(); // first open: fetch the full list
}
function memberRow(path, m, role, removeIdx) {
  const p = state.providers[m.provider];
  const warn = p && !p.ready ? '<div class="member-warn">' + esc(p.label) + (p.plan ? ' needs you to sign in · ' : ' needs an API key · ') + '<a href="#" data-action="goto-providers">set up</a></div>' : '';
  return '<div class="member">' + (role ? '<div class="role">' + esc(role) + '</div>' : '') +
    '<select class="input" data-bind="' + path + '.provider" data-rerender>' + providerOptions(m.provider) + '</select>' +
    modelCombo('<input class="input" data-bind="' + path + '.model" value="' + esc(m.model || '') + '" placeholder="' + esc(defModel(m.provider) || 'model') + '" spellcheck="false" title="Model (blank = provider default)">', m.provider) +
    (removeIdx != null && state.settings.engine.room.length > 1 ? '<button class="icon-btn" data-action="room-rm" data-i="' + removeIdx + '" title="Remove writer">' + ic('x') + '</button>' : '<span></span>') + warn + planNote(m.provider) + '</div>';
}
function engineCard() {
  const e = engineNow(), room = e.mode === 'room';
  let body;
  if (!room) body = memberRow('S:engine.single', e.single) + (state.given ? '<div class="hint" id="given-note">The program that started Scripty chose this AI, for this start only. <a href="#" data-action="engine-own">Use my own choice</a></div>' : '') +
    '<div class="hint">One AI writes everything. Fastest and cheapest.</div>';
  else {
    body = '<div class="field"><label>Strategy</label><select class="input" data-bind="S:engine.strategy" data-rerender>' +
      Object.entries(STRATEGIES).map(([k, [l]]) => '<option value="' + k + '"' + (e.strategy === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div>' +
      '<div class="strategy-desc">' + STRATEGIES[e.strategy][1] + '</div>';
    if (e.strategy === 'relay') body += K.RELAY_STAGES.map(s => memberRow('S:engine.relay.' + s.id, e.relay[s.id], s.label)).join('');
    else body += e.room.map((m, i) => memberRow('S:engine.room.' + i, m, 'Writer ' + (i + 1), i)).join('') +
      (e.room.length < 6 ? '<button class="btn sm ghost" data-action="room-add">' + ic('plus') + 'Add writer</button>' : '') +
      memberRow('S:engine.lead', e.lead, e.strategy === 'judge' ? 'Judge' : 'Lead (merges the drafts)');
  }
  return '<details class="card" open><summary>' + ic('cpu') + 'AI engine<span class="sum-meta">' + esc(room ? STRATEGIES[e.strategy][0] : pname(e.single.provider)) + '</span></summary><div class="card-body">' +
    '<div class="seg full"><button data-action="engine-mode" data-mode="single" class="' + (!room ? 'active' : '') + '">' + ic('zap') + 'Single AI</button>' +
    '<button data-action="engine-mode" data-mode="room" class="' + (room ? 'active' : '') + '">' + ic('users') + 'Writers\' Room</button></div>' + body + '</div></details>';
}
function sourceCard() {
  const b = brief();
  return '<details class="card" open><summary>' + ic('file') + 'Source material</summary><div class="card-body">' +
    '<div class="seg full"><button data-action="source-mode" data-v="editor" class="' + (b.useEditorAsSource ? 'active' : '') + '">Script in editor</button>' +
    '<button data-action="source-mode" data-v="paste" class="' + (!b.useEditorAsSource ? 'active' : '') + '">Paste / import</button></div>' +
    (b.useEditorAsSource ? '<div class="hint" id="source-hint">The ' + K.countWords(editor().value).toLocaleString() + ' words in the editor will be sent as the source.</div>'
      : '<textarea class="input" rows="6" data-bind="brief.source" placeholder="Paste the existing script, article, notes or transcript…">' + esc(b.source) + '</textarea>' +
        '<button class="btn sm ghost" data-action="import-source">' + ic('upload') + 'Import a file into the source</button>') + '</div></details>';
}
function sceneCard() {
  const s = brief().scene, area = (k, label, rows, ph) => '<div class="field"><label>' + label + '</label><textarea class="input" rows="' + rows + '" data-bind="brief.scene.' + k + '" placeholder="' + esc(ph) + '">' + esc(s[k]) + '</textarea></div>';
  return '<details class="card" open><summary>' + ic('film') + 'Scene & lore<span class="sum-meta">' + esc(s.location) + '</span></summary><div class="card-body">' +
    '<div class="field"><label>Location</label><input class="input" list="scene-locations" data-bind="brief.scene.location" value="' + esc(s.location) + '" placeholder="Pick one or type your own place">' +
      '<datalist id="scene-locations">' + K.SCENE_LOCATIONS.map(x => '<option value="' + esc(x) + '">').join('') + '</datalist></div>' +
    area('describe', 'Or describe what you want', 3, 'In your own words: the place, the mood, what happens, how it should make the listener feel…') +
    area('context', 'Context & backstory', 4, 'When is it? What just happened? Who is the listener to the speaker, and why are they here?') +
    '<div class="hint">Fill in as much or as little as you like. The AI works from it and invents the rest to fit. Each character’s lore goes under <b>Cast</b>.</div></div></details>';
}
function renderBrief() {
  const b = brief(), t = K.typeOf(b.type);
  const scroll = $('#brief-body').scrollTop;
  const includes = [['sfx', 'Sound effect cues', '[SFX: …] lines you can click to play'], ['music', 'Music cues', '[MUSIC: …]'], ['pauses', 'Timed pauses', '[PAUSE 3s]'],
    ['visuals', 'Visual / B-roll notes', 'VISUAL: …'], ['timestamps', 'Section timestamps', '## [01:30] Section']];
  $('#brief-body').innerHTML = engineCard() +
    '<details class="card" open><summary>' + ic('file') + 'Script<span class="sum-meta">' + esc(t.label) + '</span></summary><div class="card-body">' +
      '<div class="field"><label>Task</label><div class="seg wrap">' + Object.entries(K.MODES).map(([k, m]) => '<button data-action="set-mode" data-mode="' + k + '" class="' + (b.mode === k ? 'active' : '') + '" title="' + esc(m.hint) + '">' + m.label + '</button>').join('') + '</div><div class="hint">' + esc(K.MODES[b.mode].hint) + '</div></div>' +
      '<div class="field"><label>Script type</label><select class="input" data-bind="brief.type">' + typeOptions(b.type) + '</select></div>' +
      '<div class="field"><label>Working title</label><input class="input" data-bind="brief.title" value="' + esc(b.title) + '" placeholder="Optional"></div></div></details>' +
    (b.mode !== 'create' ? sourceCard() : '') +
    (t.scene ? sceneCard() : '') +
    '<details class="card" open><summary>' + ic('bulb') + 'Concept<span class="sum-meta"></span></summary><div class="card-body">' +
      '<div class="field"><label>Ideas / premise <span class="aside"><button class="icon-btn" data-action="brainstorm" title="Let the AI suggest ideas">' + ic('sparkles') + 'Brainstorm</button></span></label>' +
      '<textarea class="input" rows="3" data-bind="brief.ideas" placeholder="What is it about? Key points, story beats, anything…">' + esc(b.ideas) + '</textarea><div id="idea-list" class="idea-list"></div></div>' +
      '<div class="field"><label>Focus / goal</label><input class="input" data-bind="brief.focus" value="' + esc(b.focus) + '" placeholder="e.g. help viewers fall asleep · sell the course · explain black holes"></div>' +
      '<div class="field"><label>Audience</label><input class="input" data-bind="brief.audience" value="' + esc(b.audience) + '" placeholder="Who is it for?"></div></div></details>' +
    '<details class="card" open><summary>' + ic('palette') + 'Style<span class="sum-meta">' + esc(b.tones.join(', ')) + '</span></summary><div class="card-body">' +
      '<div class="field"><label>Tone</label><div class="chips">' + K.TONES.map(x => '<span class="chip ' + (b.tones.includes(x) ? 'on' : '') + '" data-action="toggle-tone" data-v="' + x + '">' + x + '</span>').join('') + '</div></div>' +
      '<div class="field"><label>Tags & keywords</label><div class="tag-input" data-action="focus-tag">' + b.tags.map((g, i) => '<span class="tag">' + esc(g) + '<button data-action="rm-tag" data-i="' + i + '" title="Remove">×</button></span>').join('') +
        '<input id="tag-in" placeholder="' + (b.tags.length ? '' : 'Type and press Enter') + '"></div></div>' +
      '<div class="three"><div class="field"><label>Point of view</label><select class="input" data-bind="brief.pov">' + opts(POVS, b.pov) + '</select></div>' +
        '<div class="field"><label>Rating</label><select class="input" data-bind="brief.rating">' + opts(RATINGS, b.rating) + '</select></div>' +
        '<div class="field"><label>Language</label><select class="input" data-bind="brief.language">' + opts(LANGUAGES, b.language) + '</select></div></div>' +
      '<div class="field"><label>Lines</label><select class="input" data-bind="brief.delivery" title="Emotes are actions, written as NAME: (action) so the reader does not say them">' +
        opts(Object.keys(K.DELIVERIES), Object.hasOwn(K.DELIVERIES, b.delivery) ? b.delivery : 'say', Object.values(K.DELIVERIES)) + '</select></div></div></details>' +
    '<details class="card" open><summary>' + ic('users') + 'Cast<span class="sum-meta">' + b.people + (b.people === 1 ? ' person' : ' people') + '</span></summary><div class="card-body">' +
      '<div class="row gap"><span class="lbl">Number of people</span><div class="stepper"><button data-action="people" data-d="-1" aria-label="Fewer">−</button><span>' + b.people + '</span><button data-action="people" data-d="1" aria-label="More">+</button></div>' +
      '<button class="icon-btn" data-action="detect-cast" title="Fill from the speakers in your script" style="margin-left:auto">' + ic('search') + 'Detect</button></div>' +
      b.characters.slice(0, b.people).map((c, i) => '<div class="char-row"><input class="input" data-bind="brief.characters.' + i + '.name" value="' + esc(c.name) + '" placeholder="Name ' + (i + 1) + '"><input class="input" data-bind="brief.characters.' + i + '.notes" value="' + esc(c.notes) + '" placeholder="Role, voice, personality">' +
        (t.scene ? '<textarea class="input char-lore" rows="3" data-bind="brief.characters.' + i + '.lore" placeholder="Lore: history, secrets, relationships, how they know the listener…">' + esc(c.lore) + '</textarea>' : '') + '</div>').join('') + '</div></details>' +
    '<details class="card" open><summary>' + ic('timer') + 'Length<span class="sum-meta" id="len-meta"></span></summary><div class="card-body">' +
      '<div class="three"><div class="field"><label>Target</label><input class="input" type="number" min="0" step="any" data-bind="brief.length.value" data-type="number" value="' + esc(b.length.value) + '"></div>' +
      '<div class="field"><label>Unit</label><select class="input" data-bind="brief.length.unit">' + opts(K.UNITS, b.length.unit) + '</select></div>' +
      '<div class="field"><label title="Speaking rate, words per minute">WPM</label><input class="input" type="number" min="40" max="320" data-bind="brief.wpm" data-type="number"></div></div>' +
      '<div class="length-out" id="len-out"></div><div class="advice" id="len-advice"></div></div></details>' +
    '<details class="card" open><summary>' + ic('list') + 'Format & elements<span class="sum-meta"></span></summary><div class="card-body">' +
      '<div class="field"><label>' + esc(t.label) + ' elements</label><div class="chips">' + t.options.map(o => '<span class="chip ' + (b.options.includes(o) ? 'on' : '') + '" data-action="toggle-option" data-v="' + esc(o) + '">' + esc(o) + '</span>').join('') + '</div></div>' +
      includes.map(([k, l, h]) => '<div class="switch-row"><div><div>' + l + '</div><div class="hint">' + esc(h) + '</div></div><label class="switch"><input type="checkbox" data-bind="brief.include.' + k + '" data-type="bool"' + (b.include[k] ? ' checked' : '') + '><span></span></label></div>').join('') + '</div></details>' +
    '<details class="card"' + (b.extra ? ' open' : '') + '><summary>' + ic('msg') + 'Extra instructions<span class="sum-meta"></span></summary><div class="card-body"><textarea class="input" rows="4" data-bind="brief.extra" placeholder="Must-include lines, things to avoid, references, style notes…">' + esc(b.extra) + '</textarea></div></details>';
  $('#brief-body').scrollTop = scroll;
  renderLengthCalc();
  updateGenerateBtn();
  syncWpm();
}
/** Words per minute is one number shown in two places (Length card and reader bar). Blank means the script type's usual pace. */
function syncWpm() {
  for (const el of $$('[data-bind="brief.wpm"]')) { el.placeholder = K.typeOf(brief().type).wpm; if (el !== document.activeElement) el.value = brief().wpm || ''; }
}
function setWpm(v) { brief().wpm = K.clampWpm(v); markDirty(); for (const el of $$('[data-bind="brief.wpm"]')) el.value = brief().wpm; renderLengthCalc(); refreshAnalysis(); readerStatus(); }
function renderLengthCalc() {
  const b = brief(), plan = targetPlan(), t = K.typeOf(b.type);
  const out = $('#len-out');
  if (!out) return;
  out.innerHTML = '<b>≈ ' + plan.words.toLocaleString() + '</b> words <span class="muted">· ' + K.fmtTime(plan.seconds) + (t.reading ? ' reading' : ' spoken') + ' at ' + plan.wpm + ' wpm</span>';
  $('#len-meta').textContent = K.fmtTime(plan.seconds);
  $('#len-advice').innerHTML = K.adviseLength(b.type, plan.seconds).map(a => '<div class="' + a.level + '">' + esc(a.text) + '</div>').join('');
}
function renderTitleBadge() { $('#type-badge').textContent = K.typeOf(brief().type).label; }
function updateGenerateBtn() {
  const btn = $('#generate-btn');
  if (state.genRun) { btn.className = 'btn stop grow'; btn.innerHTML = ic('stop') + '<span>Stop</span>'; return; }
  const e = engineNow();
  const n = e.mode === 'room' ? (e.strategy === 'relay' ? 4 : e.room.length + 1) : 1;
  btn.className = 'btn primary grow';
  btn.innerHTML = ic(e.mode === 'room' ? 'users' : 'sparkles') + '<span>' + GEN_LABEL[brief().mode] + (n > 1 ? ' · ' + n + ' AI steps' : '') + '</span>';
}

// ================= editor =================
function refreshAnalysis() {
  state.analysis = K.analyzeScript(editor().value, wpm());
  renderStatus();
  if (state.editorMode === 'perform') renderPerform();
  if (['length', 'cues'].includes(state.tool)) renderTool();
  const sh = $('#source-hint');
  if (sh) sh.textContent = 'The ' + K.countWords(editor().value).toLocaleString() + ' words in the editor will be sent as the source.';
}
const refreshSoon = debounce(refreshAnalysis, 250);
function onEditorInput() { markDirty(); refreshSoon(); }
function selectionText() { const ed = editor(); return state.editorMode === 'edit' ? ed.value.slice(ed.selectionStart, ed.selectionEnd) : ''; }
function renderStatus() {
  const a = state.analysis, plan = targetPlan();
  const pct = plan.seconds ? Math.min(100, a.seconds / plan.seconds * 100) : 0;
  const over = plan.seconds && a.seconds > plan.seconds * 1.1;
  const sel = selectionText();
  $('#statusbar').innerHTML = '<span><b>' + a.words.toLocaleString() + '</b> words</span><span><b>' + a.spokenWords.toLocaleString() + '</b> spoken</span>' +
    '<span title="Estimated runtime vs target">' + ic('timer') + ' <b>' + K.fmtTime(a.seconds) + '</b> / ' + K.fmtTime(plan.seconds) + '</span>' +
    '<div class="meter ' + (over ? 'over' : '') + '" title="' + Math.round(a.seconds / (plan.seconds || 1) * 100) + '% of target"><i style="width:' + pct + '%"></i></div>' +
    '<span>' + Object.keys(a.speakers).length + ' speakers</span><span>' + a.cues.filter(c => c.kind !== 'pause').length + ' cues</span>' +
    (sel.trim() ? '<span class="sel">' + K.countWords(sel) + ' words selected</span>' : '');
  updateSelNote();
}
function updateSelNote() {
  const n = $('#sel-note');
  if (!n) return;
  const sel = selectionText();
  n.innerHTML = sel.trim() ? 'Applies to your <b>selection</b> (' + K.countWords(sel) + ' words).' : 'Applies to the <b>whole script</b>. Select text in the editor to target a passage.';
}
function replaceRange(s, e, text, snapLabel) {
  const snapId = snapLabel ? snapshot(snapLabel, true) : null;
  const ed = editor();
  if (state.editorMode === 'edit') {
    ed.focus();
    ed.setSelectionRange(s, e);
    // on another page the editor cannot take the focus, and the text would go into whatever field has it
    if (document.activeElement !== ed || !document.execCommand('insertText', false, text)) ed.setRangeText(text, s, e, 'end'); // keeps native undo when possible
  } else ed.setRangeText(text, s, e, 'end'); // the cursor stays where the text went
  markDirty(); refreshAnalysis();
  return snapId;
}
function replaceEditor(text, label) { return replaceRange(0, editor().value.length, text, label); }
function insertAtCursor(text) { const ed = editor(); replaceRange(ed.selectionStart, ed.selectionEnd, text); }
function appendToEditor(text, label) { const v = editor().value; return replaceRange(v.length, v.length, (v && !v.endsWith('\n') ? '\n\n' : v ? '\n' : '') + text, label); }
function insertSnippet(text, back) {
  if (state.editorMode !== 'edit') setEditorMode('edit');
  const ed = editor(), s = ed.selectionStart;
  const before = ed.value.slice(0, s);
  const prefix = before && !before.endsWith('\n') ? '\n' : '';
  replaceRange(s, ed.selectionEnd, prefix + text);
  const pos = s + prefix.length + text.length - (back || 0);
  ed.setSelectionRange(pos, pos);
}
function setEditorValue(v) { editor().value = v; markDirty(); refreshAnalysis(); }
function setEditorMode(mode) {
  state.editorMode = mode;
  $$('#editor-mode button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  editor().classList.toggle('hidden', mode !== 'edit');
  $('#perform').classList.toggle('hidden', mode !== 'perform');
  $('#read-bar').classList.toggle('hidden', mode !== 'perform');
  if (mode === 'perform') renderPerform(); else { stopRead(); readerFull(false); }
  renderStatus();
}

// find & replace
function findOpts() { return { q: $('#find-q').value, cs: $('#find-case').checked }; }
function findRegex() { const { q, cs } = findOpts(); return q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g' + (cs ? '' : 'i')) : null; }
function updateFindCount() { const re = findRegex(); $('#find-count').textContent = re ? ((editor().value.match(re) || []).length + ' found') : ''; }
function findNext() {
  const { q, cs } = findOpts(); if (!q) return;
  if (state.editorMode !== 'edit') setEditorMode('edit');
  const ed = editor(), hay = cs ? ed.value : ed.value.toLowerCase(), needle = cs ? q : q.toLowerCase();
  let i = hay.indexOf(needle, ed.selectionEnd);
  if (i < 0) i = hay.indexOf(needle);
  if (i < 0) { toast('No matches for “' + q + '”'); return; }
  ed.focus(); ed.setSelectionRange(i, i + q.length);
  const line = ed.value.slice(0, i).split('\n').length;
  ed.scrollTop = Math.max(0, (line - 5) * parseFloat(getComputedStyle(ed).lineHeight));
}
function replaceOne() {
  const { q, cs } = findOpts(); const ed = editor(); const sel = ed.value.slice(ed.selectionStart, ed.selectionEnd);
  if (q && (cs ? sel === q : sel.toLowerCase() === q.toLowerCase())) replaceRange(ed.selectionStart, ed.selectionEnd, $('#find-r').value);
  findNext(); updateFindCount();
}
function replaceAll() {
  const re = findRegex(); if (!re) return;
  const n = (editor().value.match(re) || []).length;
  if (!n) return toast('No matches');
  const r = $('#find-r').value;
  replaceEditor(editor().value.replace(re, () => r), 'Before replace all');
  toast('Replaced ' + n + ' match' + (n === 1 ? '' : 'es'), 'ok'); updateFindCount();
}

// snapshots
/** Save a version; returns its id, the id of an identical latest version, or null when the editor is empty. */
function snapshot(label, auto) {
  const c = editor().value;
  if (!c.trim()) return null;
  const last = state.project.snapshots[0];
  if (last && last.content === c) return last.id;
  const id = uid();
  state.project.snapshots.unshift({ id, t: Date.now(), label: label || 'Snapshot', content: c, words: K.countWords(c), auto: !!auto });
  state.project.snapshots = K.keepSnapshots(state.project.snapshots);
  markDirty();
  if (state.tool === 'history') renderTool();
  return id;
}
/** The button of a message can be pressed after another script was opened. */
const undoFor = snapId => { const proj = state.project; return () => (state.project === proj ? undoTo(snapId) : toast('That change was in another script. Open it and use History.', 'err')); };
/** Undo an AI change: keep the AI version as a snapshot, then put back what was there before (possibly an empty editor). */
function undoTo(snapId) {
  if (snapId) return restoreSnapshot(snapId, true);
  snapshot('Before undo', true);
  replaceEditor('');
  toast('Undone', 'ok');
}
function restoreSnapshot(id, snapFirst) {
  const s = state.project.snapshots.find(x => x.id === id);
  if (!s) return;
  if (snapFirst) snapshot('Before restore', true);
  replaceEditor(s.content);
  toast('Restored “' + s.label + '”', 'ok');
}

// ================= perform view =================
/** Every sound that may play for a cue: the one the user chose, or all its takes, or the best match. */
function cuePool(label) {
  const key = K.poolKey(label), ov = state.project.sfxOverrides[String(label).toLowerCase()];
  if (ov) { const s = state.sfxLib.find(x => x.id === ov) || K.BUILTIN_SOUNDS.find(x => x.id === ov); if (s) return [s]; }
  const own = state.sfxLib.filter(x => x.pool === key);
  if (own.length) return own;
  const m = K.matchSound(label, state.sfxLib, K.BUILTIN_SOUNDS);
  return !m ? [] : m.pool ? state.sfxLib.filter(x => x.pool === m.pool) : [m];
}
const dealt = new Map(); // by pool: { id: the take that plays next, left: those not played in this round }
function deal(pool, last) { const key = pool[0].pool || pool[0].id, d = K.dealTake(pool.map(s => s.id), (dealt.get(key) || {}).left, last); dealt.set(key, d); return d; }
/** The sound this cue plays next. Asking changes nothing, so receivers can be told in advance. */
function cueMatch(label) {
  const pool = cuePool(label);
  if (pool.length < 2) return pool[0] || null;
  const d = dealt.get(pool[0].pool || pool[0].id);
  return (d && pool.find(s => s.id === d.id)) || pool.find(s => s.id === deal(pool).id);
}
const cueSays = label => { const p = cuePool(label); return p.length > 1 ? p.length + ' takes in turn' : p.length ? p[0].name : ''; };
function speechText(s) { return s.replace(K.PARENS, ' ').replace(K.BRACKETS, ' ').replace(/[*_#>`~]/g, '').replace(/\s+/g, ' ').trim(); }
function fmtInline(s) { return esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(K.PARENS, m => '<span class="paren">' + m + '</span>'); }
/** Turn script text into rendered blocks and an ordered read sequence (speech, cues, pauses). */
function buildPerform(text, interactive) {
  const seq = [], html = [], colors = {};
  const cueAt = K.parseCues(text).filter(c => c.kind !== 'pause').map((c, i) => ({ start: c.start, i, label: c.label })); // the order the cue deck uses
  let ci = 0, at0 = 0, current = null, bid = 0, cid = 0, pos = 0, after = 0, here = [], held = null; // a direction on its own line, for that character's next line
  const next = () => (here.length ? here[0].i : after); // the first cue at or after this place in the text
  const color = n => colors[n] || (colors[n] = SPK_COLORS[ci++ % SPK_COLORS.length]);
  const chip = c => {
    const id = 'cue' + (cid++);
    if (c.kind === 'pause') { seq.push({ type: 'pause', seconds: c.seconds, el: id, next: next() }); return '<span class="cue pause" id="' + id + '">⏸ ' + c.seconds + 's pause</span>'; }
    const m = cueMatch(c.label);
    const k = here.findIndex(x => x.label === c.label), cue = k < 0 ? undefined : here.splice(0, k + 1).pop().i;
    seq.push({ type: c.kind, label: c.label, el: id, cue, next: cue != null ? cue : next() });
    return '<span class="cue ' + c.kind + (m ? '' : ' nomatch') + '" id="' + id + '"' + (interactive ? ' data-action="play-cue" data-label="' + esc(c.label) + '"' : '') +
      ' title="' + (m ? 'Plays: ' + esc(cueSays(c.label)) : 'No matching sound — assign one in the Sounds tab') + '"><span class="pi">' + ic('play') + '</span>' +
      (c.kind === 'music' ? 'MUSIC' : 'SFX') + ': ' + esc(c.label) + (m ? ' <small>· ' + esc(cueSays(c.label)) + '</small>' : '') + '</span>';
  };
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    const at = text.indexOf(raw, pos);
    pos = at + raw.length;
    here = []; for (; at0 < cueAt.length && cueAt[at0].start < pos; at0++) here.push(cueAt[at0]);
    after = at0;
    if (!line) { current = null; held = null; continue; }
    if (/^#{1,6}\s/.test(line)) { html.push('<div class="blk blk-heading md">' + fmtInline(line.replace(/^#+\s*/, '')) + '</div>'); current = null; held = null; continue; }
    if (K.isHeading(line)) { html.push('<div class="blk blk-heading">' + esc(line) + '</div>'); current = null; held = null; continue; }
    const cues = K.parseCues(line);
    let rest = line;
    for (const c of cues.slice().reverse()) rest = rest.slice(0, c.start) + rest.slice(c.end);
    if (cues.length && !rest.replace(/[\s*_-]/g, '')) { html.push('<div class="blk blk-cue">' + cues.map(chip).join(' ') + '</div>'); continue; }
    const own = list => html.push('<div class="blk blk-cue">' + list.map(chip).join(' ') + '</div>'), lead = K.leadCues(line);
    if (cues.length && K.isHeading(K.bare(line))) { own(cues); html.push('<div class="blk blk-heading">' + esc(K.bare(line)) + '</div>'); current = null; held = null; continue; }
    if (lead && (K.speakerOf(line.slice(lead)) || K.isNoteLine(line.slice(lead)))) { own(K.parseCues(line.slice(0, lead))); line = line.slice(lead).trim(); } // [SFX: rain] SAM: two
    if (K.isNoteLine(K.bare(line))) { html.push('<div class="blk blk-visual">' + fmtInline(line) + '</div>'); continue; }
    if (K.isName(line)) { current = K.isName(line); held = null; continue; }
    if (K.isLabel(line)) { html.push('<div class="blk blk-visual">' + esc(line) + '</div>'); current = null; held = null; continue; }
    let speaker = current, body = line;
    const sp = K.speakerOf(line);
    if (sp) { speaker = sp.name; body = (sp.par ? '(' + sp.par + ') ' : '') + sp.text; }
    const id = 'pb' + (bid++), start = seq.length;
    let inner = '', last = 0;
    const part = raw => {
      const t = speechText(raw), seg = id + 's' + seq.length;
      inner += t && interactive ? '<span id="' + seg + '">' + fmtInline(raw) + '</span>' : fmtInline(raw); // the reader finds its words inside this span
      const who = speaker || 'NARRATOR', before = held && held.who === who ? held.text : '';
      if (t) { seq.push({ type: 'speech', speaker: who, text: t, say: before + raw.trim(), el: id, seg, next: next() }); held = null; }
      else if (/^\s*\(.{1,80}\)\s*$/.test(raw)) held ={ who, text: before + raw.trim() + ' ' };
    };
    for (const c of K.parseCues(body)) { part(body.slice(last, c.start)); inner += chip(c); last = c.end; }
    part(body.slice(last));
    html.push('<div class="blk speech" id="' + id + '"' + (interactive ? ' data-action="read-from" data-seq="' + start + '"' : '') + '>' +
      (speaker ? '<span class="spk" style="background:' + color(speaker) + '">' + esc(speaker) + '</span>' : '') + inner + '</div>');
  }
  return { html: html.join(''), seq };
}
function renderPerform() {
  const host = $('#perform'), text = editor().value;
  if (!text.trim()) { host.innerHTML = '<div class="empty">' + ic('play') + '<div>Nothing to perform yet. Write or generate a script first.</div></div>'; state.readSeq = []; return; }
  const scroll = host.scrollTop;
  const r = buildPerform(text, true);
  host.innerHTML = r.html;
  host.scrollTop = scroll;
  state.readSeq = r.seq;
}
/** tryOut: only to hear it, so it stays on this PC. Otherwise it goes everywhere the Routing page says. */
function playCueLabel(label, elId, maxSeconds, tryOut) {
  lastCue = label; sources.label = ''; // the next-source key continues from what was just heard
  const m = cueMatch(label);
  if (!m) {
    toast('No sound matches “' + label + '”. Assign one in the Sounds tab or add a file to your library.', 'err', { label: 'Open Sounds', fn: () => setTool('cues') });
    return null;
  }
  const el = elId && document.getElementById(elId);
  if (el) el.classList.add('playing');
  const done = Sound.play(m, maxSeconds, !tryOut), pool = cuePool(label);
  if (pool.length > 1) deal(pool, m.id);
  done.then(() => el && el.classList.remove('playing'));
  return done;
}

// table read (text-to-speech with per-speaker voices + SFX)
function loadVoices() { state.voices = speechSynthesis.getVoices(); }
function voiceFor(speaker) {
  const map = state.project.voices[speaker];
  const voices = state.voices;
  if (map && map.voice) return { voice: voices.find(v => v.name === map.voice) || null, pitch: map.pitch || 1 };
  const speakers = Object.keys(state.analysis.speakers);
  const lang = (LANG_CODES[brief().language] || 'en');
  const pool = voices.filter(v => v.lang && v.lang.toLowerCase().startsWith(lang)).length ? voices.filter(v => v.lang.toLowerCase().startsWith(lang)) : voices;
  const i = Math.max(0, speakers.indexOf(speaker));
  return { voice: pool.length ? pool[i % pool.length] : null, pitch: [1, 0.85, 1.15, 0.95, 1.08][i % 5] };
}
const LANG_CODES = { English: 'en', Spanish: 'es', French: 'fr', German: 'de', Portuguese: 'pt', Italian: 'it', Dutch: 'nl', Polish: 'pl', Russian: 'ru', Japanese: 'ja', Korean: 'ko', 'Chinese (Simplified)': 'zh', 'Chinese (Traditional)': 'zh', Hindi: 'hi', Arabic: 'ar', Turkish: 'tr',
  Ukrainian: 'uk', Bengali: 'bn', Indonesian: 'id', Vietnamese: 'vi', Thai: 'th', Filipino: 'fil', Swedish: 'sv', Greek: 'el', Hebrew: 'he' };
function speak(text, speaker, token) {
  return new Promise(res => {
    const chunks = text.match(/[^.!?]+[.!?]*\s*/g) || [text];
    let i = 0;
    const next = () => {
      if (i >= chunks.length || state.readToken !== token) return res(); // a newer read (or stop) owns the voice now
      const u = new SpeechSynthesisUtterance(chunks[i++]);
      const v = voiceFor(speaker);
      if (v.voice) u.voice = v.voice;
      u.pitch = v.pitch; u.rate = Number(state.settings.readRate) || 1;
      u.onend = next; u.onerror = next;
      speechSynthesis.speak(u);
    };
    next();
  });
}
async function tableRead(from) {
  if (state.reading) { stopRead(); return; }
  readerStop();
  if (!state.readSeq.length) return toast('Nothing to read yet.');
  state.reading = true; readMode = 'table';
  const token = state.readToken = {};
  state.readText = editor().value;
  updateReadBtn();
  api.setReading(true);
  deckFrom(from || 0);
  try {
  if (aiVoiceOn()) { await voicesReady(true); if (state.readToken !== token) return; }
  for (let i = from || 0; i < state.readSeq.length; i++) {
    if (state.readToken !== token) return;
    if (readingStale()) return;
    const it = state.readSeq[state.readAt = i];
    state.readingNow = it.type === 'speech' ? it.speaker + ': ' + it.text : it.type === 'pause' ? 'Pause ' + it.seconds + 's' : (it.type === 'music' ? 'MUSIC: ' : 'SFX: ') + it.label;
    $$('#perform .reading').forEach(x => x.classList.remove('reading'));
    const el = document.getElementById(it.el);
    if (el) { (el.closest('.blk') || el).classList.add('reading'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    const line = clipFor(it);
    if (line) await speakLine(line, token);
    else if (it.type === 'speech') await speak(it.text, it.speaker, token);
    else if (it.type === 'pause') await sleep(it.seconds * 1000 / (Number(state.settings.readRate) || 1));
    else if (state.settings.readSfx && !deckPass(it)) { const p = playCueLabel(it.label, it.el, it.type === 'music' ? 4 : 6); if (p) await p; }
  }
  } finally { if (state.readToken === token) stopRead(); } // however it ends, the screen is released
}
function stopRead() {
  readerStop();
  if (!state.reading) return;
  state.reading = false; state.readToken = null;
  api.setReading(false);
  speechSynthesis.cancel(); Sound.stopAll(true);
  $$('#perform .reading').forEach(x => x.classList.remove('reading'));
  updateReadBtn(); renderDeck();
}
function updateReadBtn() { const b = $('[data-action="read-play"]'); b.innerHTML = ic(state.reading ? 'stop' : 'play') + '<span>' + (state.reading ? 'Stop reading' : 'Table read') + '</span>'; }

// ================= paced reader =================
// The user reads aloud; this keeps their place at their words per minute: marks each word, holds the pauses, fires the sounds.
const reader = { token: null, paused: false, i: 0, w: 0, text: '', wait: null, line: false };
let readMode = 'reader'; // what a click on a line starts: whichever of the two readers was used last
const readerWpm = () => K.clampWpm(wpm());
const readerActive = () => !!(reader.token || reader.paused || reader.i || reader.w);
/** One DOM Range per spoken word, so words are marked without adding a tag around each (CSS Custom Highlight API). */
function wordRanges(el) {
  const nodes = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let text = '';
  while (walk.nextNode()) { nodes.push({ n: walk.currentNode, at: text.length }); text += walk.currentNode.data; }
  const at = p => nodes.findLast(x => x.at <= p);
  return K.spokenWords(text).map(({ start, end }) => {
    const r = document.createRange(), a = at(start), b = at(end - 1);
    r.setStart(a.n, start - a.at); r.setEnd(b.n, end - b.at);
    return r;
  });
}
function readerMark(it, range) {
  const el = document.getElementById(it.seg || it.el), host = $('#perform');
  if (!el) return;
  const blk = el.closest('.blk') || el;
  if (!blk.classList.contains('reading')) { $$('#perform .reading').forEach(x => x.classList.remove('reading')); blk.classList.add('reading'); }
  if (range) CSS.highlights.set('reader', new Highlight(range)); else CSS.highlights.delete('reader');
  const r = (range || el).getBoundingClientRect(), h = host.getBoundingClientRect(), y = (r.top - h.top) / h.height;
  if (y < 0.3 || y > 0.6) host.scrollBy({ top: r.top - h.top - h.height * 0.4, behavior: 'smooth' });
}
function readerStatus() {
  const b = $('[data-action="reader-play"]');
  b.innerHTML = ic(reader.token ? 'pause' : 'play') + '<span>' + (reader.token ? 'Pause' : readerActive() ? 'Resume' : 'Start reader') + '</span>';
  followShow();
  $('#reader-left').textContent = readerActive() ? K.fmtTime(K.timeLeft(state.readSeq, readerWpm(), reader.i, reader.w, it => (clipFor(it) || { seconds: 0 }).seconds)) + ' left' : '';
}
function readerHalt() { // stop the clock but keep the place
  if (!reader.token) return;
  reader.token = reader.wait = null; reader.line = false;
  followEnd();
  api.setReading(false);
}
function readerPause() { if (reader.token) reader.paused = true; if (reader.wait != null) deck.done.delete(reader.wait); /* cut off: Resume plays it again */ if (reader.line) reader.w = 0; /* so does a spoken line */ readerHalt(); Sound.stopAll(true); readerStatus(); }
/** The same reading, from the same word, with other settings. Sounds that play go on. */
function readerAgain() {
  if (!reader.token) return;
  if (reader.line) { reader.w = 0; Sound.stopAll(true); } // a line the AI voice is in the middle of is said again
  readerHalt(); reader.paused = true;
  readerStart().catch(e => toast(cleanErr(e), 'err'));
}
function readerStop(keepSounds) {
  if (!readerActive()) return;
  readerHalt();
  reader.i = reader.w = 0; reader.paused = false;
  CSS.highlights.delete('reader');
  $$('#perform .reading').forEach(x => x.classList.remove('reading'));
  if (!keepSounds) Sound.stopAll(true);
  readerStatus(); renderDeck();
}
async function readerStart(from) {
  if (reader.token) return;
  if (state.reading) stopRead();
  if (!state.readSeq.length) return toast('Nothing to read yet.');
  const fresh = from != null || !readerActive() || reader.text !== editor().value;
  if (reader.text !== editor().value) { reader.text = editor().value; reader.i = reader.w = 0; } // never resume into a different script
  if (from != null) { reader.i = from; reader.w = 0; }
  if (fresh) deckFrom(reader.i);
  if (!reader.i && !reader.w && state.settings.readSfx) {
    const lost = new Set(state.readSeq.filter(x => x.label && !cueMatch(x.label)).map(x => x.label.toLowerCase())).size;
    if (lost) toast(lost + (lost === 1 ? ' cue has' : ' cues have') + ' no matching sound and will be silent.', '', { label: 'Open Sounds', fn: () => setTool('cues') });
  }
  reader.paused = false; readMode = 'reader';
  const token = reader.token = {}, live = () => reader.token === token;
  api.setReading(true);
  let t = performance.now();
  let voice = null; // while the user is followed: where they are in the script (follow-ui.js)
  let begun = false; // an error after this ends the reading; one before it keeps the place
  // Each step is timed from when the last one was due, so delays never add up. The length is a function: a new pace applies mid-word.
  const hold = async (ms, over) => {
    for (;;) {
      if (!live()) return false;
      if (readingStale()) return false;
      if (over && over()) { t = performance.now(); return true; }
      const due = t + ms(), now = performance.now();
      if (now >= due) { t = now - due > 1000 ? now : due; return true; } // after a sleep or freeze, carry on instead of racing to catch up
      await sleep(Math.min(due - now, 50));
    }
  };
  /** On to the next part, or to where the user went. */
  const step = () => { const to = voice && voice.jumped(); if (to) { reader.i = to.i; reader.w = to.w; deckFrom(to.i); } else { reader.i++; reader.w = 0; } };
  try {
    if (aiVoiceOn()) { await voicesReady(fresh); if (!live() || readingStale()) return; t = performance.now(); }
    if (followOn()) { voice = await followBegin(live); if (!live() || readingStale()) return; t = performance.now(); }
    begun = true;
    for (; reader.i < state.readSeq.length; step()) {
      const it = state.readSeq[reader.i];
      state.readingNow = it.type === 'speech' ? it.speaker + ': ' + it.text : it.type === 'pause' ? 'Pause ' + it.seconds + 's' : (it.type === 'music' ? 'MUSIC: ' : 'SFX: ') + it.label;
      if (it.type === 'speech') {
        let el = null, words = [];
        const line = reader.w ? null : clipFor(it); // one the user is in the middle of stays theirs
        if (line) { reader.w = 0; reader.line = true; t = performance.now(); playLine(line); }
        if (voice) voice.listen(!line); // what the AI voice says is not the user
        for (;; reader.w++) {
          if (!el || !el.isConnected) { el = document.getElementById(it.seg); words = el ? wordRanges(el) : []; } // the view re-renders when the pace changes
          if (reader.w >= words.length) break;
          readerMark(it, words[reader.w]); readerStatus();
          if (voice && !line) { if (!(await hold(() => Infinity, () => voice.said(reader.i, reader.w, words.length)))) return; if (voice.moved()) break; continue; }
          if (!(await hold(line ? () => lineWord(line, words, reader.w) : () => 60000 / readerWpm()))) return;
        }
        if (line && !words.length && !(await hold(() => line.seconds * 1000))) return;
        reader.line = false;
        if (voice && line) { voice.seek(reader.i + 1); voice.listen(true); }
      } else if (it.type === 'pause') {
        readerMark(it); readerStatus();
        if (!(await hold(() => it.seconds * 1000, voice && (() => voice.past(reader.i))))) return; // who speaks on already does not want the rest of the pause
      } else {
        readerMark(it);
        const done = state.settings.readSfx && !deckPass(it) && cueMatch(it.label) && playCueLabel(it.label, it.el);
        const next = state.readSeq[reader.i + 1];
        // Sounds play under the reading. Only cues with nothing to read between them take turns (6 s at most each).
        if (done && next && next.label) { reader.wait = it.cue; await Promise.race([done, sleep(6000), ...(voice ? [voice.pastSoon(reader.i, live)] : [])]); if (!live()) return; reader.wait = null; t = performance.now(); }
      }
    }
    readerStop(true); // let the last sound ring out
    toast('End of the script.', 'ok');
  } catch (e) { if (live()) { if (begun) readerStop(); else { readerHalt(); reader.paused = true; readerStatus(); } } throw e; } // it could not begin: the place is kept
}
function readerJump(i) {
  const playing = !!reader.token;
  if (reader.line) Sound.stopAll(true); // a spoken line ends where it is left; cue sounds ring on as before
  readerHalt();
  reader.i = i; reader.w = 0;
  deckFrom(i);
  if (playing) return readerStart();
  if (state.readSeq[i]) readerMark(state.readSeq[i]);
  readerStatus();
}
function readerFull(on) {
  document.body.classList.toggle('focus-read', on);
  if (on) document.documentElement.requestFullscreen().catch(() => {}); // refused: the in-window version still works
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
function voicesModal() {
  loadVoices();
  const speakers = [...new Set([...Object.keys(state.analysis.speakers), 'NARRATOR'])];
  if (!state.voices.length && !voiceUsable()) return toast('No text-to-speech voices are installed on this PC.', 'err');
  const keep = () => {
    for (const s of speakers) if ($('[data-voice="' + CSS.escape(s) + '"]').value) state.project.voices[s] = { voice: $('[data-voice="' + CSS.escape(s) + '"]').value, pitch: Number($('[data-pitch="' + CSS.escape(s) + '"]').value) };
    takeAiVoices(speakers); markDirty();
  };
  openModal({
    title: 'Voices for the table read',
    body: '<div class="hint">Pick a voice and pitch for each speaker. Lines without a speaker use NARRATOR.</div>' + speakers.map(s => {
      const cur = voiceFor(s);
      return '<div class="member" style="grid-template-columns:110px 1fr 90px auto"><b>' + esc(s) + '</b><select class="input" data-voice="' + esc(s) + '">' +
        state.voices.map(v => '<option' + (cur.voice && cur.voice.name === v.name ? ' selected' : '') + '>' + esc(v.name) + '</option>').join('') + '</select>' +
        '<input type="range" min="0.5" max="1.6" step="0.05" value="' + cur.pitch + '" data-pitch="' + esc(s) + '" title="Pitch">' +
        '<button class="icon-btn" data-test-voice="' + esc(s) + '" title="Preview">' + ic('play') + '</button>' + aiVoiceRow(s) + '</div>';
    }).join('') + aiVoiceNote(),
    actions: [{ label: 'Cancel' }, { label: 'Save voices', primary: true, onClick: () => { keep(); toast('Voices saved', 'ok'); } },
      ...(voiceUsable() ? [{ label: 'Save and make AI lines…', onClick: () => { keep(); makeModal().catch(e => toast(cleanErr(e), 'err')); return false; } }] : [])],
  });
  $$('[data-try-voice]').forEach(b => { b.onclick = () => tryVoice(b.dataset.tryVoice).catch(e => toast(cleanErr(e), 'err')); });
  $$('[data-test-voice]').forEach(b => { b.onclick = () => {
    const s = b.dataset.testVoice; speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance('Hi, I am ' + s.toLowerCase() + '. This is how I sound.');
    u.voice = state.voices.find(v => v.name === $('[data-voice="' + CSS.escape(s) + '"]').value) || null;
    u.pitch = Number($('[data-pitch="' + CSS.escape(s) + '"]').value);
    speechSynthesis.speak(u);
  }; });
}

// ================= AI orchestration =================
// Every generation setting, in display order: key, label, input attributes, hint. callAI sends all of them;
// src/core/providers.js decides which ones the chosen model accepts and what they are called there.
const AI_FIELDS = [
  ['temperature', 'Creativity (temperature)', 'min="0" max="2" step="any"', 'Higher is more surprising. 0.8 suits most scripts.'],
  ['topP', 'Top P', 'min="0" max="1" step="any"', 'Keep only the likeliest words adding up to this share.'],
  ['topK', 'Top K', 'min="0" max="1000" step="1"', 'Choose from this many candidate words.'],
  ['minP', 'Min P', 'min="0" max="1" step="any"', 'Skip words far less likely than the best one.'],
  ['frequencyPenalty', 'Frequency penalty', 'min="-2" max="2" step="any"', 'Above 0 repeats words less.'],
  ['presencePenalty', 'Presence penalty', 'min="-2" max="2" step="any"', 'Above 0 moves to new topics sooner.'],
  ['repeatPenalty', 'Repeat penalty', 'min="0" max="2" step="any"', 'Local-model repetition control. 1 is off.'],
  ['seed', 'Seed', 'min="0" max="2147483647" step="1"', 'Same seed and prompt: closest to the same result.'],
  ['numCtx', 'Context window (tokens)', 'min="512" max="2097152" step="1"', 'Must hold the prompt plus the output. Larger uses more GPU memory.'],
  ['keepAlive', 'Keep model loaded (minutes)', 'min="-1" max="1440" step="1"', '-1 keeps it loaded; 0 unloads right away.'],
];
const AI_EFFORTS = ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const AI_KEYS = [...AI_FIELDS.map(f => f[0]), 'maxTokens', 'effort', 'stop'];
const aiParams = o => Object.fromEntries(AI_KEYS.map(k => [k, o && k in o ? o[k] : state.settings[k]]));
function usedBy(k) {
  const all = Object.values(state.providers), yes = all.filter(p => (p.params || []).includes(k));
  return yes.length === all.length ? 'All providers' : yes.map(p => p.label.replace(/ \(.*/, '')).join(', ');
}
let askAI = api.stream; // swapped out by the self-test
async function callAI(member, system, user, onChunk, reqId, o) {
  o = o || {};
  reqId = reqId || uid();
  if (isPlan(member.provider)) planSettings(o);
  const off = api.onAI(d => { if (d.reqId === reqId && d.type === 'chunk' && onChunk) onChunk(d.text); });
  try {
    const r = await askAI({ reqId, provider: member.provider, model: member.model || undefined, system, messages: [{ role: 'user', content: user }],
      params: aiParams(o) });
    if (r.dropped && r.dropped.length) toast(pname(member.provider) + ' does not accept ' + r.dropped.join(', ') + ' with this model, so it ran without.');
    o.ended = r.stop; // 'length' or 'refusal': what came back is not complete
    if (r.stop === 'length' && !r.cancelled) toast(pname(member.provider) + ' hit the output limit, so the text is cut off. Raise "Max output length" in Settings' + (state.providers[member.provider].params.includes('numCtx') ? ', and the context window if the script is long.' : '.'), 'err');
    const text = K.withoutReasoning(r.text);
    if (!text.trim() && (r.text || '').trim() && !r.cancelled) throw Object.assign(new Error(pname(member.provider) + ' wrote only its reasoning and no result. Raise "Max output length" or lower "Reasoning effort" in Settings.'), { reasoning: true });
    return text;
  } catch (e) {
    if (isPlan(member.provider) && /usage limit reached/.test(e.message)) toast(cleanErr(e), 'err', manageUsage);
    throw e;
  } finally { off(); }
}
function primaryMember() { const e = engineNow(); return e.mode === 'room' ? e.lead : e.single; }
function checkReady(members) {
  for (const m of members) {
    const p = state.providers[m.provider];
    if (!p) { toast('Unknown provider ' + m.provider, 'err'); return false; }
    if (!p.ready) { toast(p.plan ? 'Sign in with ChatGPT before your plan can write.' : p.label + ' needs an API key before it can write.', 'err', { label: 'Set up', fn: () => setView('providers') }); return false; }
  }
  return true;
}
function newRun(kind, title, strategy) {
  const r = { id: uid(), kind, title, strategy: strategy || '', createdAt: Date.now(), status: 'running', lanes: [], winner: null, activeLane: null, final: null };
  state.project.runs.unshift(r);
  state.project.runs = K.keepRuns(state.project.runs);
  state.liveRuns.add(r.id);
  setTool('runs');
  updateGhost();
  return r;
}
function addLane(r, member, role) {
  const model = member.model || defModel(member.provider);
  const l = { id: uid(), provider: member.provider, model, name: (role ? role + ' · ' : '') + pname(member.provider) + (model ? ' · ' + model : ''), role: role || '', text: '', status: 'waiting' };
  r.lanes.push(l);
  r.activeLane = l.id;
  renderToolIf('runs');
  return l;
}
async function runLane(r, lane, prompt) {
  if (r.cancelled) { lane.status = 'cancelled'; return null; }
  lane.status = 'running'; lane.reqId = uid(); r.activeLane = lane.id;
  lanePrompts.set(lane.id, prompt);
  if (lanePrompts.size > 300) lanePrompts.delete(lanePrompts.keys().next().value);
  renderToolIf('runs');
  try {
    const text = await callAI(lane, prompt.system, prompt.user, t => { lane.text += t; laneUpdated(lane); }, lane.reqId);
    lane.text = text || lane.text;
    lane.status = r.cancelled ? 'cancelled' : 'done';
  } catch (e) { lane.status = 'error'; lane.error = cleanErr(e); }
  renderToolIf('runs'); updateGhost(); markDirty();
  return lane.status === 'done' && lane.text.trim() ? lane.text : null;
}
function finishRun(r, proj) {
  r.status = r.cancelled ? 'cancelled' : r.lanes.some(l => l.status === 'done') ? 'done' : 'error';
  if (r.final) r.activeLane = r.final;
  state.liveRuns.delete(r.id);
  if (proj && proj !== state.project) { // finished after the user switched projects: it belongs to its own
    if (proj.id === state.project.id) state.project.runs = K.mergeRun(state.project.runs, r); // opened again since: the copy on screen is newer
    else api.addRun(proj.id, r).catch(e => toast('A result could not be saved: ' + cleanErr(e), 'err')); // only this run goes into its file: what we hold of the script may be older
  }
  renderToolIf('runs'); updateGhost(); markDirty();
}
function cancelRun(r) {
  r.cancelled = true;
  for (const l of r.lanes) if (l.status === 'running') api.cancel(l.reqId);
  toast('Stopping…');
}
const pendingLanes = new Set();
let laneRaf = 0;
function laneUpdated(lane) {
  pendingLanes.add(lane);
  if (laneRaf) return;
  laneRaf = requestAnimationFrame(() => {
    laneRaf = 0;
    for (const l of pendingLanes) {
      const el = document.getElementById('lb-' + l.id);
      if (!el) continue;
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      el.textContent = l.text;
      if (atBottom) el.scrollTop = el.scrollHeight;
    }
    pendingLanes.clear();
    updateGhost();
  });
}
function updateGhost() {
  const g = $('#stream-ghost');
  const live = state.project.runs.filter(r => state.liveRuns.has(r.id));
  const lanes = live.flatMap(r => r.lanes.filter(l => l.status === 'running'));
  if (!lanes.length) { g.classList.add('hidden'); return; }
  g.classList.remove('hidden');
  g.innerHTML = '<span class="spinner"></span>' + lanes.map(l => esc(pname(l.provider)) + ' · ' + K.countWords(l.text).toLocaleString() + ' words').join(' &nbsp;|&nbsp; ');
}

function buildBriefForAI(silent) {
  const b = JSON.parse(JSON.stringify(brief()));
  b.characters = (b.characters || []).slice(0, b.people);
  b.wpm = Number(b.wpm) || 0;
  if (b.mode !== 'create') {
    b.source = b.useEditorAsSource ? editor().value : b.source;
    if (!String(b.source || '').trim() && !silent) {
      toast(b.mode === 'adapt' ? 'Add source material to adapt (paste it or import a file).' : 'There is no script to ' + K.MODES[b.mode].label.toLowerCase() + ' yet. Write, paste or import one first.', 'err');
      return null;
    }
  }
  return b;
}
const anAngle = () => K.ANGLES[Math.floor(Math.random() * K.ANGLES.length)];
async function generate(customPrompt) {
  if (state.genRun) { cancelRun(state.genRun); return; }
  const b = buildBriefForAI();
  if (!b) return;
  b.angle = anAngle(); // a new lean for each draft: the same brief twice must not come back alike
  const e = engineNow();
  const title = K.MODES[b.mode].label + ' · ' + K.typeOf(b.type).label;
  const proj = state.project, startText = editor().value;
  let r;
  try {
    if (e.mode === 'single' || customPrompt) {
      const m = customPrompt ? primaryMember() : e.single;
      if (!checkReady([m])) return;
      r = state.genRun = newRun('generate', title);
      updateGenerateBtn();
      const lane = addLane(r, m);
      if (await runLane(r, lane, customPrompt || K.buildPrompt(b))) r.final = lane.id;
    } else if (e.strategy === 'relay') {
      if (!checkReady(K.RELAY_STAGES.map(s => e.relay[s.id]))) return;
      r = state.genRun = newRun('generate', title, 'Relay');
      updateGenerateBtn();
      const hist = {};
      let prev = '';
      for (const st of K.RELAY_STAGES) {
        const lane = addLane(r, e.relay[st.id], st.label);
        const out = await runLane(r, lane, st.make(b, prev, hist));
        if (!out) break;
        hist[st.id] = out; hist[st.id + 'Lane'] = lane.id; prev = out;
      }
      r.final = hist.polish ? hist.polishLane : hist.draft ? hist.draftLane : null;
    } else {
      if (!checkReady([...e.room, e.lead])) return;
      r = state.genRun = newRun('generate', title, STRATEGIES[e.strategy][0]);
      updateGenerateBtn();
      const lanes = e.room.map(m => addLane(r, m, 'Draft'));
      const texts = await Promise.all(lanes.map(l => runLane(r, l, K.buildPrompt({ ...b, angle: anAngle() })))); // each writer leans its own way
      const drafts = lanes.map((l, i) => texts[i] ? { name: pname(l.provider), text: texts[i], lane: l } : null).filter(Boolean);
      if (drafts.length === 1) r.final = drafts[0].lane.id;
      else if (drafts.length > 1 && !r.cancelled) {
        if (e.strategy === 'judge') {
          const judge = addLane(r, e.lead, 'Judge');
          const verdict = await runLane(r, judge, K.judgePrompt(drafts, b));
          const w = K.parseWinner(verdict, drafts.length);
          if (w >= 0) { r.winner = drafts[w].lane.id; r.final = r.winner; }
          else toast('The judge did not name a winner. Pick a draft yourself in AI Runs.');
        } else {
          const lead = addLane(r, e.lead, 'Merge');
          r.final = (await runLane(r, lead, K.synthesisPrompt(drafts, b))) ? lead.id : drafts[0].lane.id;
        }
      }
    }
    finishRun(r, proj);
    const unchanged = state.project === proj && editor().value === startText;
    if (r.final && !r.cancelled && state.settings.autoApply && !unchanged) toast('The script or project changed while the AI was writing, so nothing was replaced. Use the result from AI Runs.', 'err');
    else if (r.final && !r.cancelled && state.settings.autoApply) applyLane(r, r.lanes.find(l => l.id === r.final), b.mode === 'continue' ? 'append' : 'replace');
    else if (r.status === 'error') toast('Generation failed — see AI Runs for details.', 'err');
  } finally {
    state.genRun = null;
    updateGenerateBtn();
  }
}
function applyLane(r, lane, how) {
  if (!lane || !lane.text) return;
  const text = cleanOutput(lane.text);
  let snapId;
  if (how === 'append') snapId = appendToEditor(text, 'Before ' + r.title);
  else if (how === 'insert') { snapId = snapshot('Before insert', true); insertAtCursor(text); }
  else snapId = replaceEditor(text, 'Before ' + r.title);
  r.applied = lane.id;
  if (state.lab.autoLearn) learn(r, lane);
  toast('Script updated from ' + (r.app ? lane.name : pname(lane.provider)), 'ok', { label: 'Undo', fn: undoFor(snapId) });
}
async function assist(instruction, label, wholeOnly) {
  const ed = editor();
  const s = ed.selectionStart, e = ed.selectionEnd, whole = ed.value;
  const hasSel = !wholeOnly && state.editorMode === 'edit' && e > s && whole.slice(s, e).trim();
  const passage = hasSel ? whole.slice(s, e) : whole;
  if (!passage.trim()) return toast('Write or generate a script first.', 'err');
  const m = primaryMember();
  if (!checkReady([m])) return;
  const proj = state.project;
  const r = newRun('assist', label + (hasSel ? ' · selection' : ' · whole script'));
  const lane = addLane(r, m);
  const out = await runLane(r, lane, K.buildAssistPrompt(instruction, passage, brief(), whole));
  r.final = out ? lane.id : null;
  finishRun(r, proj);
  if (!out || r.cancelled || !state.settings.autoApply) return;
  if (state.project !== proj) return toast('You switched projects, so the result stayed in that project\'s AI Runs.', 'err');
  const text = cleanOutput(out);
  let snapId;
  if (hasSel && editor().value.slice(s, e) === passage) { snapId = replaceRange(s, e, text, 'Before ' + label); r.applied = lane.id; }
  else if (!hasSel && editor().value === whole) { snapId = replaceEditor(text, 'Before ' + label); r.applied = lane.id; }
  else return toast('The script changed while the AI was working, so nothing was replaced. Use the result in AI Runs.', 'err');
  if (state.lab.autoLearn) learn(r, lane);
  toast(label + ' applied', 'ok', { label: 'Undo', fn: undoFor(snapId) });
}
async function runTool(key, extra) {
  const t = K.TOOL_ACTIONS[key] || { label: 'Answer', prompt: extra };
  const m = primaryMember();
  if (!checkReady([m])) return;
  const proj = state.project;
  const r = newRun('tool', t.label);
  const lane = addLane(r, m);
  const prompt = K.buildToolPrompt(t.prompt, editor().value, brief());
  if (!editor().value.trim()) prompt.user += '\n\nBrief:\n' + K.buildPrompt({ ...brief(), mode: 'create' }).user;
  const seenKey = proj.id + ':' + key;
  if (t.fresh) prompt.user = K.withEarlier(prompt.user, toolSeen[seenKey]);
  const text = await runLane(r, lane, prompt);
  if (text && t.fresh) toolSeen[seenKey] = ((toolSeen[seenKey] || '') + '\n' + text).slice(-6000);
  finishRun(r, proj);
}
/** Per project and tool, while the app is open: what a list tool or Brainstorm gave, so the next press asks for new ones. */
const toolSeen = {};
async function brainstorm() {
  const m = primaryMember();
  if (!checkReady([m])) return;
  const list = $('#idea-list');
  list.innerHTML = '<span class="muted"><span class="spinner"></span> Brainstorming with ' + esc(pname(m.provider)) + '…</span>';
  try {
    const seenKey = state.project.id + ':brainstorm', seen = toolSeen[seenKey] || [], old = new Set(seen.map(x => x.toLowerCase()));
    const text = await callAI(m, 'You are Scripty, a creative script ideation partner.', K.withEarlier(K.TOOL_ACTIONS.ideas.prompt + '\n\nBrief so far:\n' + K.buildPrompt({ ...brief(), mode: 'create' }).user, seen.join('\n')), null, null, { maxTokens: 4000 });
    const said = text.split('\n').map(x => x.replace(/^[\s\-*•\d.)]+/, '').trim()).filter(x => x.length > 8), ideas = said.filter(x => !old.has(x.toLowerCase())).slice(0, 10); // one shown before is not shown again
    toolSeen[seenKey] = [...seen, ...ideas].slice(-60);
    list.innerHTML = ideas.map(i => '<button data-action="use-idea" data-v="' + esc(i) + '" title="Add to ideas">' + esc(i) + '</button>').join('') || '<span class="muted">' + (said.length ? 'Every idea that came back was one shown before. Press again.' : 'No ideas came back.') + '</span>';
  } catch (err) { list.innerHTML = ''; toast(cleanErr(err), 'err'); }
}
/** Self-check: the Studio's Lines choice is offered, reaches the request and is checked when read; Brainstorm asks for new ideas and never shows one twice. */
async function freshCheck() {
  const errs = [], ok = (c, m) => { if (!c) errs.push(m); }, seenKey = state.project.id + ':brainstorm', titlesKey = state.project.id + ':titles';
  const keep = { call: callAI, delivery: brief().delivery, mode: brief().mode, runs: state.project.runs.slice(), ideas: toolSeen[seenKey], titles: toolSeen[titlesKey], engine: JSON.parse(JSON.stringify(state.settings.engine)), ready: state.providers.ollama.ready, toasts: $('#toasts').innerHTML };
  try {
    Object.assign(state.settings.engine, { mode: 'single', single: { provider: 'ollama', model: 'm' } }); state.providers.ollama.ready = true; delete toolSeen[seenKey];
    await setView('studio'); renderBrief();
    const sel = $('[data-bind="brief.delivery"]'); ok(sel && [...sel.options].map(o => o.value).join() === 'say,emote,mix' && sel.value === (Object.hasOwn(K.DELIVERIES, keep.delivery) ? keep.delivery : 'say'), 'the Lines choice is offered');
    sel.value = 'emote'; sel.dispatchEvent(new Event('input', { bubbles: true })); ok(brief().delivery === 'emote' && /Write emotes only/.test(K.buildPrompt(brief()).system), 'Emotes only reaches the request');
    ok(normalizeProject({ brief: { delivery: 'nope' } }).brief.delivery === 'say' && normalizeProject({ brief: {} }).brief.delivery === 'say' && normalizeProject({ brief: { delivery: 'mix' } }).brief.delivery === 'mix', 'a project file is checked: junk or none reads as said aloud');
    const asked = []; let reply = 'Idea one is a good one.\nIdea two is a good one.'; callAI = async (m, s, u) => { asked.push(u); return reply; };
    await brainstorm(); ok($$('#idea-list button').length === 2 && !/Already suggested/.test(asked[0]), 'ideas are shown');
    reply = 'IDEA ONE IS A GOOD ONE.\nIdea three is a new one.'; await brainstorm();
    ok($$('#idea-list button').map(b => b.textContent).join('|') === 'Idea three is a new one.' && /Already suggested earlier[\s\S]*Idea two is a good one\./.test(asked[1]), 'the next press asks for new ones and never shows one again: ' + $('#idea-list').textContent);
    await brainstorm(); ok(/one shown before/.test($('#idea-list').textContent), 'only repeats back: said so, not "no ideas"');
    const len = lengthNow({ words: 150, spokenWords: 0, seconds: 0 }); ok(len.words === 150 && len.seconds > 0, 'an emote-only script has a length: ' + JSON.stringify(len));
    brief().mode = 'create'; asked.length = 0; callAI = async (m, s, u) => { asked.push(u); throw new Error('stand-in'); }; // fails, so nothing is applied
    await generate(); ok(asked.length === 1 && /- Fresh take: lean on /.test(asked[0]), 'a draft gets a fresh angle');
    delete toolSeen[titlesKey]; asked.length = 0; callAI = async (m, s, u) => { asked.push(u); return asked.length === 1 ? 'Title Alpha' : 'Title Beta'; };
    await runTool('titles'); await runTool('titles');
    ok(!/Already suggested/.test(asked[0]) && /Already suggested earlier[\s\S]*Title Alpha/.test(asked[1] || ''), 'Titles is told what it gave before');
  } catch (e) { errs.push('threw ' + (e.stack || e)); } finally {
    callAI = keep.call; brief().delivery = keep.delivery; brief().mode = keep.mode; state.project.runs = keep.runs; if (keep.ideas) toolSeen[seenKey] = keep.ideas; else delete toolSeen[seenKey];
    if (keep.titles) toolSeen[titlesKey] = keep.titles; else delete toolSeen[titlesKey];
    state.settings.engine = keep.engine; state.providers.ollama.ready = keep.ready; renderBrief(); $('#toasts').innerHTML = keep.toasts;
  }
  return errs.join('; ');
}
/** Self-check: an AI chosen by the program that started Scripty writes, what is saved stays the user's own choice, and any choice made here is the user's again. */
async function writerCheck(first) {
  const errs = [], ok = (c, m) => { if (!c) errs.push(m); }, own = { mode: 'room', strategy: 'judge', single: { provider: 'gemini', model: 'mine' } };
  const keep = { call: callAI, engine: JSON.parse(JSON.stringify(state.settings.engine)), mode: brief().mode, runs: state.project.runs.slice(), toasts: $('#toasts').innerHTML };
  const start = () => { Object.assign(state.settings.engine, JSON.parse(JSON.stringify(own))); state.given = { provider: 'ollama', model: 'from-outside:1' }; renderBrief(); };
  const box = n => $('[data-bind="S:engine.single.' + n + '"]'), put = (n, v) => { box(n).value = v; box(n).dispatchEvent(new Event('input', { bubbles: true })); };
  const saved = async () => { const e = (await api.setSettings(state.settings)).engine; return e.mode + ' ' + e.single.provider + ' ' + e.single.model; };
  try {
    ok(first && first.provider === 'ollama' && first.model === 'from-outside:1', 'the start hands it to the window: ' + JSON.stringify(first));
    await setView('studio'); start();
    ok(box('provider') && box('provider').value === 'ollama' && box('model').value === 'from-outside:1' && $('#given-note'), 'the card shows it and says where it is from');
    ok(await saved() === 'room gemini mine', 'saving keeps the own choice: ' + await saved());
    const asked = []; callAI = async m => { asked.push(m.provider + ' ' + m.model); throw new Error('stand-in'); }; brief().mode = 'create';
    await generate(); await brainstorm(); ok(asked.join() === 'ollama from-outside:1,ollama from-outside:1', 'it writes, not the room: ' + asked.join());
    $('[data-action="engine-mode"][data-mode="single"]').click(); ok(state.given, 'the button that is already on changes nothing');
    put('model', 'picked'); ok(!state.given && !$('#given-note') && await saved() === 'single ollama picked', 'a model typed here is the own choice: ' + await saved());
    start(); put('provider', 'openai'); ok(!state.given && await saved() === 'single openai ', 'and so is another provider: ' + await saved());
    start(); $('[data-action="engine-mode"][data-mode="room"]').click(); ok(!state.given && await saved() === 'room gemini mine', 'and the Writers\' Room: ' + await saved());
    start(); $('[data-action="engine-own"]').click(); ok(!state.given && !$('#given-note') && await saved() === 'room gemini mine', 'back to the own choice: ' + await saved());
    const lama = state.providers.ollama; start(); await ACTIONS['lab-use']({ dataset: { name: 'from-lab:1' } }); ok(!state.given && await saved() === 'single ollama from-lab:1', 'the Model Lab\'s Use: ' + await saved());
    state.providers.ollama = { ...lama, ...(await api.setProvider('ollama', { model: lama.model, enabled: lama.enabled })) };
  } catch (e) { errs.push('threw ' + (e.stack || e)); } finally {
    callAI = keep.call; state.given = null; state.settings.engine = keep.engine; brief().mode = keep.mode; state.project.runs = keep.runs; await api.setSettings(state.settings); renderBrief(); $('#toasts').innerHTML = keep.toasts;
  }
  return errs.join('; ');
}
function previewPrompt() {
  const b = buildBriefForAI(true);
  const p = K.buildPrompt(b);
  const tokens = Math.round((p.system.length + p.user.length) / 4);
  const room = engineNow().mode === 'room';
  openModal({
    title: 'Prompt preview', wide: true,
    body: '<div class="hint">This is what Scripty sends' + (room ? ' to each writer (the Writers\' Room adds its merge, judge or relay steps afterwards)' : '') +
      '. The Generate button also adds a fresh angle picked at random for each draft; this preview, and a version you edit here, go without one. About ' + tokens.toLocaleString() + ' input tokens. Edit it and generate with your version if you like.</div>' +
      '<div class="field"><label>System</label><textarea class="input" id="pp-sys" rows="8">' + esc(p.system) + '</textarea></div>' +
      '<div class="field"><label>Message</label><textarea class="input" id="pp-user" rows="14">' + esc(p.user) + '</textarea></div>',
    actions: [
      { label: 'Copy', onClick: () => { navigator.clipboard.writeText('SYSTEM:\n' + $('#pp-sys').value + '\n\nUSER:\n' + $('#pp-user').value); toast('Copied', 'ok'); return false; } },
      { label: 'Generate with this prompt', primary: true, onClick: () => { const c = { system: $('#pp-sys').value, user: $('#pp-user').value }; setTimeout(() => generate(c)); } },
    ],
  });
}

// ================= tools panel =================
function setTool(t) { state.tool = t; renderTool(); }
function renderToolIf(t) { if (state.tool === t) renderTool(); }
function renderTool() {
  $$('#tool-tabs button').forEach(b => b.classList.toggle('active', b.dataset.tool === state.tool));
  const body = $('#tool-body');
  const scroll = body.scrollTop;
  ({ runs: renderRuns, assist: renderAssist, length: renderLengthTool, cues: renderCuesTool, history: renderHistory })[state.tool](body);
  body.scrollTop = scroll;
}
function statusPill(s) { return { running: '<span class="pill run"><span class="spinner"></span></span>', done: '<span class="pill ok">Done</span>', error: '<span class="pill err">Failed</span>', cancelled: '<span class="pill">Stopped</span>' }[s] || ''; }
function laneStatus(l) { return { waiting: '<span class="st faint">•</span>', running: '<span class="spinner"></span>', done: '<span class="st" style="color:var(--ok)">✓</span>', error: '<span class="st" style="color:var(--err)">✕</span>', cancelled: '<span class="st faint">■</span>' }[l.status] || ''; }
function runCard(r) {
  const active = r.lanes.find(l => l.id === r.activeLane) || r.lanes[r.lanes.length - 1];
  if (!active) return '';
  const btn = (act, label, icon, cls) => '<button class="btn sm ' + (cls || '') + '" data-action="' + act + '" data-run="' + r.id + '" data-lane="' + active.id + '">' + (icon ? ic(icon) : '') + label + '</button>';
  const actions = active.status === 'done' && active.text ? '<div class="lane-actions">' +
    (r.kind !== 'tool' ? btn('lane-use', r.applied === active.id ? 'Applied' : 'Use in editor', 'check', 'primary') + btn('lane-insert', 'Insert at cursor') + btn('lane-append', 'Append') : btn('lane-insert', 'Insert at cursor')) +
    btn('lane-copy', 'Copy', 'copy', 'ghost') + (lanePrompts.has(active.id) && !fromPlan(r) ? btn('lane-teach', 'Teach', 'bulb', 'ghost') : '') + '</div>' : '';
  return '<div class="run"><div class="run-head">' + statusPill(r.status) + '<b>' + esc(r.title) + '</b>' + (r.strategy ? '<span class="pill">' + esc(r.strategy) + '</span>' : '') +
    '<span class="when">' + timeAgo(r.createdAt) + '</span>' +
    (r.status === 'running' ? '<button class="btn sm stop" data-action="cancel-run" data-run="' + r.id + '">' + ic('stop') + 'Stop</button>' : '<button class="icon-btn" data-action="rm-run" data-run="' + r.id + '" title="Remove">' + ic('x') + '</button>') + '</div>' +
    (r.lanes.length > 1 ? '<div class="lanes">' + r.lanes.map(l => '<button class="lane-tab ' + (l === active ? 'active' : '') + '" data-action="lane" data-run="' + r.id + '" data-lane="' + l.id + '" title="' + esc(l.name) + '">' +
      '<span class="provider-dot" style="background:' + pcolor(l.provider) + '"></span>' + esc(l.role || pname(l.provider)) + (l.role ? ' · ' + esc(pname(l.provider)) : '') + ' ' + laneStatus(l) +
      (r.winner === l.id ? ' <span class="winner" title="Judge\'s pick">' + ic('crown') + '</span>' : '') + '</button>').join('') + '</div>' : '<div class="lanes"><span class="hint">' + esc(active.name) + '</span></div>') +
    '<div class="lane-body ' + (active.status === 'error' ? 'err' : '') + (active.status === 'running' ? ' caret' : '') + '" id="lb-' + active.id + '">' +
      (active.status === 'error' ? esc(active.error + (active.text ? '\n\n' + active.text : '')) : active.text ? esc(active.text) : '<span class="muted">' + (active.status === 'waiting' ? 'Waiting for the previous step…' : 'Thinking…') + '</span>') + '</div>' + actions + '</div>';
}
function renderRuns(body) {
  const runs = state.project.runs;
  body.innerHTML = runs.length ? runs.map(runCard).join('') + '<button class="btn sm ghost" data-action="clear-runs" style="width:100%">Clear history</button>'
    : '<div class="empty">' + ic('layers') + '<div><b>AI output appears here.</b></div><div class="hint">Press Generate, or use Assist on a selection. Writers\' Room runs show every AI\'s draft side by side.</div></div>';
}
function renderAssist(body) {
  const typeSel = '<select class="input" id="convert-type">' + typeOptions(brief().type) + '</select>';
  body.innerHTML = '<div class="sel-note" id="sel-note"></div>' +
    '<div class="tool-section"><h4>' + ic('wand') + 'Quick edits</h4><div class="action-grid">' +
      Object.entries(K.ASSIST_ACTIONS).map(([k, a]) => '<button class="btn" data-action="assist" data-k="' + k + '">' + esc(a.label) + '</button>').join('') + '</div></div>' +
    '<div class="tool-section"><h4>' + ic('pen') + 'Tell the AI what to change</h4><textarea class="input" id="custom-instr" rows="3" placeholder="e.g. Make Sam sarcastic · Add a twist at the midpoint · Replace jargon with plain words"></textarea>' +
      '<div class="row gap" style="margin-top:6px"><button class="btn sm primary" data-action="assist-custom">' + ic('sparkles') + 'Apply</button></div></div>' +
    '<div class="tool-section"><h4>' + ic('palette') + 'Change tone · translate · convert</h4>' +
      '<div class="row gap"><select class="input" id="tone-sel">' + opts(K.TONES, 'Funny') + '</select><button class="btn sm" data-action="assist-tone">Retone</button></div>' +
      '<div class="row gap" style="margin-top:6px"><select class="input" id="lang-sel">' + opts(LANGUAGES, 'Spanish') + '</select><button class="btn sm" data-action="assist-translate">Translate</button></div>' +
      '<div class="row gap" style="margin-top:6px">' + typeSel + '<button class="btn sm" data-action="assist-convert">Convert</button></div></div>' +
    '<div class="tool-section"><h4>' + ic('sparkles') + 'Publish & review (results stay in AI Runs)</h4><div class="action-grid">' +
      Object.entries(K.TOOL_ACTIONS).filter(([k]) => k !== 'ideas').map(([k, a]) => '<button class="btn" data-action="tool" data-k="' + k + '">' + esc(a.label) + '</button>').join('') + '</div></div>' +
    '<div class="tool-section"><h4>' + ic('msg') + 'Ask about this script</h4><div class="row gap"><input class="input" id="ask-q" placeholder="Is the pacing right for a 10-minute video?"><button class="btn sm" data-action="ask">Ask</button></div></div>';
  const ct = $('#convert-type');
  if (ct) ct.value = brief().type === 'short' ? 'youtube' : 'short';
  updateSelNote();
}
function renderLengthTool(body) {
  const a = { ...state.analysis, ...lengthNow(state.analysis) }, plan = targetPlan(), t = K.typeOf(brief().type);
  if (!a.words) { body.innerHTML = '<div class="empty">' + ic('timer') + '<div><b>Live length analysis</b></div><div class="hint">Target: ' + plan.words.toLocaleString() + ' words (' + K.fmtTime(plan.seconds) + '). Start writing and this panel tracks runtime, pacing and speaker balance.</div></div>' +
    '<div class="advice">' + K.adviseLength(brief().type, plan.seconds).map(x => '<div class="' + x.level + '">' + esc(x.text) + '</div>').join('') + '</div>'; return; }
  const max = Math.max(plan.seconds * 1.4, a.seconds, 1);
  const over = a.seconds > plan.seconds * 1.1, under = a.seconds < plan.seconds * 0.9;
  const diff = Math.abs(a.words - plan.words);
  const verdict = over ? '<div class="warn">About ' + K.fmtTime(a.seconds - plan.seconds) + ' over target. Trim roughly ' + diff.toLocaleString() + ' words.</div>'
    : under ? '<div class="warn">About ' + K.fmtTime(plan.seconds - a.seconds) + ' under target. Add roughly ' + diff.toLocaleString() + ' words.</div>'
    : '<div class="ok">On target — within 10% of ' + K.fmtTime(plan.seconds) + '.</div>';
  const total = Object.values(a.speakers).reduce((x, y) => x + y, 0) || 1;
  let ci = 0;
  const bars = Object.entries(a.speakers).sort((x, y) => y[1] - x[1]).map(([s, n]) => '<div class="bar-row"><span>' + esc(s) + '</span><div class="bar"><i style="width:' + (n / total * 100) + '%;background:' + SPK_COLORS[ci++ % SPK_COLORS.length] + '"></i></div><span class="muted">' + Math.round(n / total * 100) + '%</span></div>').join('');
  const stat = (v, l) => '<div class="stat"><b>' + v + '</b><span>' + l + '</span></div>';
  body.innerHTML = '<div class="tool-section"><div class="lbl">Estimated ' + (t.reading ? 'reading time' : 'runtime') + '</div><div class="big-time">' + K.fmtTime(a.seconds) + ' <small>/ ' + K.fmtTime(plan.seconds) + ' target</small></div>' +
    '<div class="gauge"><div class="zone" style="left:' + (plan.seconds * 0.9 / max * 100) + '%;width:' + (plan.seconds * 0.2 / max * 100) + '%"></div><div class="fill ' + (over ? 'over' : '') + '" style="width:' + (a.seconds / max * 100) + '%"></div></div>' +
    '<div class="hint">Green zone = within 10% of target · ' + wpm() + ' wpm' + (a.pauseSeconds ? ' · includes ' + K.fmtTime(a.pauseSeconds) + ' of pauses' : '') + '</div></div>' +
    '<div class="advice">' + verdict + '</div>' +
    '<div class="row gap wrap" style="margin:10px 0">' + (over ? '<button class="btn sm primary" data-action="fit-length">' + ic('wand') + 'Trim to ~' + plan.words.toLocaleString() + ' words</button>' : '') +
      '<button class="btn sm' + (under ? ' primary' : '') + '" data-action="expand" title="Adds to the script in parts. Your lines stay as they are.">' + ic('plus') + 'Make it longer…</button></div>' +
    '<div class="stat-grid">' + stat(state.analysis.words.toLocaleString(), 'total words') + stat(a.spokenWords.toLocaleString(), 'spoken words') + stat(a.scenes, 'sections') +
      stat(a.cues.filter(c => c.kind === 'sfx').length, 'sound cues') + stat(a.avgSentence, 'words / sentence') + stat(a.flesch == null ? '—' : a.flesch, K.readingLevel(a.flesch)) + '</div>' +
    (bars ? '<div class="tool-section"><h4>' + ic('users') + 'Speaking share</h4>' + bars + '</div>' : '') +
    '<div class="tool-section"><h4>' + ic('info') + 'Advice for ' + esc(t.label) + '</h4><div class="advice">' + K.adviseLength(brief().type, a.seconds).map(x => '<div class="' + x.level + '">' + esc(x.text) + '</div>').join('') +
      (a.avgSentence > 22 && !t.reading ? '<div class="warn">Sentences average ' + a.avgSentence + ' words. Spoken scripts read best under about 20.</div>' : '') + '</div></div>';
}
function soundOptions(sel) {
  return '<option value="">Auto match</option>' + (state.sfxLib.length ? '<optgroup label="My library">' + state.sfxLib.map(s => '<option value="' + s.id + '"' + (s.id === sel ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</optgroup>' : '') +
    '<optgroup label="Built-in">' + K.BUILTIN_SOUNDS.map(s => '<option value="' + s.id + '"' + (s.id === sel ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</optgroup>';
}
function renderCuesTool(body) {
  const seen = new Set();
  const cues = state.analysis.cues.filter(c => c.kind !== 'pause' && !seen.has(c.label.toLowerCase()) && seen.add(c.label.toLowerCase()));
  const from = state.project.origin, credits = usedCredits().length + (from ? 1 : 0), scan = '<button class="btn sm" data-action="ss-scan-open" title="Looks for sounds in the text and shows them to you before anything is added">' + ic('search') + 'Scan the text for sounds</button>';
  const credit = credits ? '<button class="btn sm ghost" data-action="copy-credits" title="Attribution for the script and the CC BY clips it uses">' + ic('copy') + 'Copy credits (' + credits + ')</button>' : '';
  body.innerHTML = deckHTML() + '<div class="tool-section"><h4>' + ic('wave') + 'Cues in this script (' + cues.length + ')</h4>' +
    (from ? '<div class="hint" style="margin-bottom:8px">' + esc('Written by ' + (from.author || 'someone else') + '. ' + (from.licence ? from.licence + '. ' : '') + (from.terms.length ? 'The author says: ' + from.terms.join(' ') : '')) +
      (from.url ? ' <button class="btn sm ghost" data-action="open-url" data-url="' + esc(from.url) + '">' + ic('external') + 'Its page</button>' : '') + '</div>' : '') +
    (cues.length ? cues.map(c => { const m = cueMatch(c.label); const ov = state.project.sfxOverrides[c.label.toLowerCase()] || '', wait = waitingFor(c.label).length;
      return '<div class="list-row"><button class="round-play" data-action="play-cue" data-label="' + esc(c.label) + '" title="Play">' + ic('play') + '</button>' +
        '<div class="meta"><b>' + (c.kind === 'music' ? 'MUSIC: ' : '') + esc(c.label) + '</b><span>' + (m ? '→ ' + esc(cueSays(c.label)) : '<span style="color:var(--warn)">No match</span>') + '</span></div>' +
        (m ? '' : '<button class="btn sm" data-action="gen-cue" data-label="' + esc(c.label) + '" title="Have your AI design this sound">' + ic('sparkles') + 'AI</button>') +
        '<button class="btn sm" data-action="find-clips" data-label="' + esc(c.label) + '" data-kind="' + esc(c.kind) + '" data-cue="1" title="Find and test real recordings for this cue">' + ic('search') + 'Find</button>' +
        '<button class="btn sm' + (wait ? ' primary' : '') + '" data-action="takes" data-label="' + esc(c.label) + '" title="Several different sounds for this cue, played in turn. You hear and approve each one.">' + ic('layers') + 'Takes' + (wait ? ' · ' + wait + ' to check' : '') + '</button>' +
        '<select class="input" style="width:110px" data-override="' + esc(c.label.toLowerCase()) + '">' + soundOptions(ov) + '</select></div>'; }).join('') +
      '<div class="row gap wrap" style="margin-top:4px"><button class="btn sm primary" data-action="takes-all" title="Give every cue several different sounds">' + ic('layers') + 'Takes for every cue</button><button class="btn sm" data-action="play-all-cues">' + ic('play') + 'Play all in order</button>' +
      (silentCues().length ? '<button class="btn sm primary" data-action="find-all-clips" title="Searches the free sound library with each cue’s words and adds the best tested match">' + ic('search') + 'Find clips for ' + silentCues().length + ' unmatched</button>' : '') +
      scan + credit + '</div>'
      : '<div class="hint">No [SFX: …] or [MUSIC: …] cues yet. Turn on “Sound effect cues” in the brief, use Assist → Add SFX cues, or insert them from the board below.</div><div class="row gap wrap" style="margin-top:8px">' + scan + credit + '</div>') + '</div>' +
    '<div class="tool-section"><h4>' + ic('music') + 'Quick board <span class="hint" style="text-transform:none;letter-spacing:0;font-weight:400">· click to play, Shift+click to insert</span></h4><div class="mini-board">' +
      K.BUILTIN_SOUNDS.map(s => '<button data-action="board-play" data-id="' + s.id + '" data-name="' + esc(s.name) + '" title="' + esc(s.keywords.join(', ')) + '">' + esc(s.name) + '</button>').join('') + '</div></div>';
}
function renderHistory(body) {
  const snaps = state.project.snapshots;
  body.innerHTML = '<button class="btn sm primary" data-action="snapshot" style="width:100%;margin-bottom:10px">' + ic('save') + 'Save snapshot now</button>' +
    (snaps.length ? snaps.map(s => '<div class="list-row"><div class="meta"><b>' + esc(s.label) + '</b><span>' + timeAgo(s.t) + ' · ' + s.words.toLocaleString() + ' words' + (s.auto ? ' · auto' : '') + '</span></div>' +
      '<button class="icon-btn" data-action="snap-view" data-id="' + s.id + '" title="Preview">' + ic('eye') + '</button>' +
      '<button class="btn sm" data-action="snap-restore" data-id="' + s.id + '">Restore</button>' +
      '<button class="icon-btn" data-action="snap-rm" data-id="' + s.id + '" title="Delete">' + ic('trash') + '</button></div>').join('')
      : '<div class="empty">' + ic('history') + '<div class="hint">Snapshots are saved automatically before every AI change, so you can always go back.</div></div>');
}

// ================= pages =================
async function setView(v) {
  state.view = v;
  $$('#rail .rail-btn[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $$('#views .view').forEach(s => s.classList.toggle('active', s.id === 'view-' + v));
  if (v === 'projects') await renderProjects();
  if (v === 'sounds') renderSounds();
  if (v === 'providers') renderProviders();
  if (v === 'settings') renderSettings();
  if (v === 'routing') await renderRouting();
  if (v === 'aiapps') renderAiApps();
  if (v === 'phrases') openPhrases();
  if (v === 'scripts') openScripts();
  if (v === 'remote') { renderRemote(); refreshRemoteStatus(); }
  if (v === 'lab') openLab();
  if (v !== 'studio') { stopRead(); readerFull(false); }
}
async function renderProjects() {
  const list = await api.listProjects();
  const q = $('#project-search').value.trim().toLowerCase();
  $('#template-grid').innerHTML = Object.entries(K.SCRIPT_TYPES).map(([id, t]) => '<button class="tpl" data-action="new-from-type" data-type="' + id + '"><div class="tpl-ic">' + ic(GROUP_ICON[t.group] || 'file') + '</div><b>' + esc(t.label) + '</b><span>' + esc(t.guide.split('. ')[0]) + '.</span></button>').join('');
  const shown = list.filter(p => !q || (p.title + ' ' + p.preview).toLowerCase().includes(q));
  $('#project-grid').innerHTML = shown.map(p => '<div class="pcard ' + (p.id === state.project.id ? 'current' : '') + '" data-action="open-project" data-id="' + p.id + '"><h3>' + esc(p.title || 'Untitled') + '</h3><p>' + esc(p.preview || 'Empty script') + '</p>' +
    '<div class="foot"><span class="badge">' + esc(K.typeOf(p.type).label) + '</span><span>' + p.words.toLocaleString() + ' words · ' + timeAgo(p.updatedAt) + '</span><div class="acts">' +
    '<button class="icon-btn" data-action="dup-project" data-id="' + p.id + '" title="Duplicate">' + ic('copy') + '</button><button class="icon-btn" data-action="del-project" data-id="' + p.id + '" title="Delete">' + ic('trash') + '</button></div></div></div>').join('') ||
    '<div class="empty">' + ic('folder') + '<div>' + (q ? 'No projects match.' : 'No projects yet.') + '</div></div>';
}
function renderSounds() {
  $('#sfx-volume').value = state.settings.sfxVolume;
  $('#library-list').innerHTML = (state.takes.length ? '<h4>Takes to check</h4><div class="hint">Nothing plays in a script until you keep it.</div>' + state.takes.map(t => takeRow(t, true)).join('') : '') + (state.sfxLib.length ? state.sfxLib.map(s => '<div class="list-row"><button class="round-play" data-action="lib-play" data-id="' + esc(s.id) + '">' + ic('play') + '</button>' +
    '<input class="input" style="max-width:220px" data-lib="name" data-id="' + esc(s.id) + '" value="' + esc(s.name) + '" title="Name">' +
    '<input class="input" data-lib="keywords" data-id="' + esc(s.id) + '" value="' + esc((s.keywords || []).join(', ')) + '" placeholder="keywords that trigger it, comma separated" title="Cue keywords">' +
    '<input type="range" min="0.1" max="1" step="0.05" data-lib="volume" data-id="' + esc(s.id) + '" value="' + esc(s.volume || 1) + '" title="Volume" style="width:90px">' +
    (s.source ? '<button class="pill' + (s.source.license === 'by' ? ' warn' : ' ok') + '" style="border:0;cursor:pointer" data-action="open-url" data-url="' + esc(s.source.page) + '" title="' + esc('By ' + s.source.creator + (s.source.license === 'by' ? ' — credit required' : ' — no credit needed')) + '">' + esc(s.source.licenseName) + '</button>' : '') +
    '<button class="icon-btn" data-action="lib-rm" data-id="' + esc(s.id) + '" title="Remove">' + ic('trash') + '</button></div>').join('')
    : '<div class="card" style="padding:16px"><div class="hint">Add your own .mp3 / .wav / .ogg / .flac / .m4a files. Scripty stores each as a 24-bit, 48 kHz WAV (your file is not changed). Give each a few keywords, and any cue containing those words (e.g. <code>[SFX: dog barking]</code>) plays your file instead of a built-in sound.</div></div>');
  const cats = {};
  for (const s of K.BUILTIN_SOUNDS) (cats[s.category] = cats[s.category] || []).push(s);
  $('#board-grid').innerHTML = Object.entries(cats).map(([c, list]) => '<div class="board-cat"><h4>' + esc(c) + '</h4><div class="board">' + list.map(s =>
    '<div class="snd" data-action="board-play" data-id="' + s.id + '" data-name="' + esc(s.name) + '"><span class="round-play">' + ic('play') + '</span><div class="meta"><b>' + esc(s.name) + '</b><span>' + esc(s.keywords.slice(0, 3).join(' · ')) + '</span></div>' +
    '<button class="icon-btn ins" data-action="board-insert" data-name="' + esc(s.name) + '" title="Insert as a cue in the script">' + ic('plus') + '</button></div>').join('') + '</div></div>').join('');
}
function renderProviders() {
  $('#provider-grid').innerHTML = Object.values(state.providers).map(p => {
    if (p.plan) return planCard(p);
    const st = p.local ? ['Local', 'run'] : p.keyStatus === 'saved' ? ['Key saved', 'ok'] : p.keyStatus === 'env' ? ['From env', 'ok'] : p.needsKey ? ['Needs key', 'err'] : ['Optional key', 'run'];
    return '<div class="pv"><div class="pv-head"><div class="pv-logo" style="background:' + p.color + (p.id === 'xai' ? ';color:#111' : '') + '">' + esc(p.label.slice(0, 2)) + '</div><div><b>' + esc(p.label) + '</b><span>' + esc(p.vendor) + (p.kind === 'openai' && p.id !== 'openai' ? ' · OpenAI-compatible' : '') + '</span></div><span class="pill ' + st[1] + '">' + st[0] + '</span></div>' +
      (!p.local ? '<div class="field"><label>' + ic('key') + 'API key</label><div class="row gap"><input class="input" type="password" id="key-' + p.id + '" placeholder="' + (p.keyStatus === 'saved' ? '•••••••• saved — paste to replace' : p.keyStatus === 'env' ? 'Using environment variable' : 'Paste your API key') + '" autocomplete="off" spellcheck="false">' +
        '<button class="btn sm" data-action="save-key" data-id="' + p.id + '">Save</button>' + (p.keyStatus === 'saved' ? '<button class="icon-btn" data-action="clear-key" data-id="' + p.id + '" title="Remove key">' + ic('trash') + '</button>' : '') + '</div></div>' : '') +
      (p.local || p.id === 'custom' ? '<div class="field"><label>' + ic('link') + 'Server URL</label><input class="input" data-pbind="baseUrl" data-id="' + p.id + '" value="' + esc(p.baseUrl) + '" placeholder="' + esc(p.defaultBaseUrl || 'https://your-server/v1') + '" spellcheck="false"></div>' : '') +
      '<div class="field"><label>' + ic('cpu') + 'Default model</label><div class="row gap">' + modelCombo('<input class="input" data-pbind="model" data-id="' + p.id + '" value="' + esc(p.model) + '" spellcheck="false" placeholder="model id">', p.id) +
        '<button class="btn sm" data-action="load-models" data-id="' + p.id + '" title="Fetch the models available to you">' + ic('refresh') + 'Models</button></div>' +
        ((p.models || []).length ? '<div class="hint">' + p.models.length + ' models available — pick one from the list.</div>' : p.local ? '<div class="hint">Start ' + esc(p.label) + ', then press Models to list what you have installed.</div>' : '') + '</div>' +
      '<div class="row gap"><button class="btn sm" data-action="test-provider" data-id="' + p.id + '">' + ic('zap') + 'Test</button>' +
        (p.keyUrl ? '<button class="btn sm ghost" data-action="open-url" data-url="' + esc(p.keyUrl) + '">' + ic('external') + (p.local ? 'Download' : 'Get a key') + '</button>' : '') + '<span class="pv-test muted" id="pvt-' + p.id + '"></span></div></div>';
  }).join('');
  renderVoiceCard();
}
function renderDatalists() {
  $('#datalists').innerHTML = Object.values(state.providers).map(p => '<datalist id="dl-' + p.id + '">' + [...new Set([p.model, ...(p.models || [])].filter(Boolean))].map(m => '<option value="' + esc(m) + '">').join('') + '</datalist>').join('');
}
function renderSettings() {
  const s = state.settings;
  const sw = (k, l, h) => '<div class="switch-row"><div><div>' + l + '</div>' + (h ? '<div class="hint">' + h + '</div>' : '') + '</div><label class="switch"><input type="checkbox" data-bind="S:' + k + '" data-type="bool" data-apply' + (s[k] ? ' checked' : '') + '><span></span></label></div>';
  $('#settings-body').innerHTML =
    '<div class="card"><h3>' + ic('palette') + 'Appearance</h3>' +
      '<div class="field"><label>Theme</label><div class="seg">' + ['dark', 'light', 'system'].map(t => '<button data-action="set-theme" data-v="' + t + '" class="' + (s.theme === t ? 'active' : '') + '">' + cap(t) + '</button>').join('') + '</div></div>' +
      '<div class="field"><label>Accent</label><div class="swatches">' + Object.entries(ACCENTS).map(([k, c]) => '<span class="swatch ' + (s.accent === k ? 'on' : '') + '" data-action="set-accent" data-v="' + k + '" style="background:linear-gradient(135deg,' + c[0] + ',' + c[1] + ')" title="' + k + '"></span>').join('') + '</div></div>' +
      '<div class="two"><div class="field"><label>Editor font</label><select class="input" data-bind="S:editorFont" data-apply>' + Object.entries(FONTS).map(([k, [l]]) => '<option value="' + k + '"' + (s.editorFont === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div>' +
      '<div class="field"><label>Editor text size</label><input class="input" type="number" min="12" max="28" data-bind="S:editorSize" data-type="number" data-apply value="' + s.editorSize + '"></div></div></div>' +
    '<div class="card"><h3>' + ic('keyboard') + 'Sound hotkeys &amp; variation</h3>' +
      Object.entries(HK_ACTIONS).map(([a, [l, h]]) => '<div class="switch-row"><div><div>' + l + '</div>' + (h ? '<div class="hint">' + h + '</div>' : '') + '</div>' +
        '<button class="btn sm hk-btn" data-action="hk-capture" data-a="' + a + '">' + hkLabel(a) + '</button></div>').join('') +
      '<div class="switch-row"><div><div>Work in other apps</div><div class="hint">The keys fire even while OBS, a game or your browser has focus.</div></div><label class="switch"><input type="checkbox" id="hk-global"' + (s.hotkeys.global ? ' checked' : '') + '><span></span></label></div>' +
      '<div class="hint" id="hk-deck"><b>Stream Deck:</b> add a System, Hotkey button' + (s.hotkeys.next ? ', set to ' + hkLabel('next') + '. It plays the next cue.' : ' and give “Play the next cue” a key above first.') +
        (s.hotkeys.global ? (hkFailed.includes(s.hotkeys.next) ? ' <b>' + hkLabel('next') + ' is taken by another app</b>, so choose a different key.' : '') : ' Then turn on “Work in other apps”, or it only works while Scripty has focus.') + ' F13 to F24 are good choices: few keyboards and games use them. During a reading, Next follows your place.</div>' +
      (s.hotkeys.global ? '' : '<div class="row gap"><button class="btn sm" data-action="hk-global-on">Turn on “Work in other apps”</button></div>') +
      '<div class="field"><label>Variation per play <span class="aside">' + Math.round(s.sfxVary * 100) + '%</span></label><input type="range" min="0" max="1" step="0.05" data-bind="S:sfxVary" data-type="number" data-apply value="' + s.sfxVary + '">' +
        '<div class="hint">Pitch, level and timing shift a little on every play, so repeats never sound identical. 0% plays the exact same sound each time.</div></div></div>' +
    '<div class="card"><h3>' + ic('sparkles') + 'AI generation</h3>' +
      '<div class="field"><label>Max output length</label><select class="input" data-bind="S:maxTokens" data-type="number">' + [2048, 4096, 8192, 16000, 32000, 64000].map(n => '<option value="' + n + '"' + (Number(s.maxTokens) === n ? ' selected' : '') + '>' + n.toLocaleString() + ' tokens (≈ ' + Math.round(n * 0.75).toLocaleString() + ' words)</option>').join('') + '</select><div class="hint">Scripts over ~30 minutes need 16k or more. Some models cap lower.</div></div>' +
      '<div class="field"><label for="ai-effort">Reasoning effort</label><select class="input" id="ai-effort" data-bind="S:effort">' + opts(AI_EFFORTS, s.effort || '', ['Model default', ...AI_EFFORTS.slice(1)]) + '</select><div class="hint">How hard thinking models think; it uses up output length. This is the control on current Claude and OpenAI reasoning models, which do not accept temperature. ' + esc(usedBy('effort')) + '.</div></div>' +
      '<div class="hint">Leave a box blank to use the model\'s own default. Each request sends only what the chosen model accepts.</div>' +
      '<div class="two">' + AI_FIELDS.map(([k, l, attrs, h]) => '<div class="field"><label for="ai-' + k + '">' + l + '</label><input class="input" id="ai-' + k + '" type="number" ' + attrs + ' data-bind="S:' + k + '" data-type="optnum" placeholder="Model default" value="' + esc(s[k] == null ? '' : s[k]) + '"><div class="hint">' + h + ' <i>' + esc(usedBy(k)) + '</i></div></div>').join('') + '</div>' +
      '<div class="field"><label for="ai-stop">Stop sequences</label><textarea class="input" id="ai-stop" rows="2" data-bind="S:stop" placeholder="None">' + esc(s.stop || '') + '</textarea><div class="hint">One per line, up to 4. Writing ends when the model produces one. ' + esc(usedBy('stop')) + '.</div></div>' +
      sw('autoApply', 'Apply AI results to the editor automatically', 'A snapshot is saved first, so every change can be undone.') + '</div>' +
    '<div class="card"><h3>' + ic('play') + 'Performance</h3>' +
      '<div class="field"><label>Table-read speed <span class="aside">' + s.readRate + '×</span></label><input type="range" min="0.6" max="1.6" step="0.1" data-bind="S:readRate" data-type="number" data-apply value="' + s.readRate + '"></div>' +
      sw('readSfx', 'Play sound cues during the table read') +
      '<div class="field"><label>Sound effect volume</label><input type="range" min="0" max="1" step="0.05" data-bind="S:sfxVolume" data-type="number" value="' + s.sfxVolume + '"></div></div>' +
    '<div class="card"><h3>' + ic('monitor') + 'Window & startup</h3>' +
      sw('minimizeOnClose', 'Minimize to the taskbar when closed', 'The X button keeps Scripty running. To quit, right-click it in the taskbar and choose Close window.') +
      sw('openAtLogin', 'Start Scripty when Windows starts', 'Opens minimized in the taskbar.') + '</div>' +
    '<div class="card"><h3>' + ic('file') + 'Defaults</h3><div class="field"><label>Script type for new projects</label><select class="input" data-bind="S:defaultType">' + typeOptions(s.defaultType) + '</select></div>' +
      '<div class="hint">Tip: the brief keeps a separate speaking rate (WPM) per project, so you can match your own delivery.</div></div>' +
    '<div class="card"><h3>' + ic('key') + 'Privacy & data</h3><div class="hint">Projects, settings and your sound library are stored on this computer:</div><code>' + esc(state.info.dataDir) + '</code>' +
      '<div class="hint">API keys are ' + (state.info.encryption ? 'encrypted with Windows DPAPI (tied to your Windows account)' : 'stored obfuscated because OS encryption is unavailable') + '. Scripts are only sent to the AI providers you choose. Finding sound clips sends only that cue’s words to Openverse, and Find scripts sends only your search words to Wikisource (or, when you press one of the sites, to that site in your browser).</div>' +
      '<div class="row gap"><button class="btn sm" data-action="open-data">' + ic('folder') + 'Open data folder</button></div></div>' +
    '<div class="card"><h3>' + ic('info') + 'About</h3><div class="row gap"><svg viewBox="0 0 64 64" width="44" height="44">' + $('.logo').innerHTML + '</svg><div><b>Scripty ' + esc(state.info.version) + '</b><div class="hint">AI Script Studio — write, revise and perform scripts with Claude, ChatGPT, Gemini, Ollama and more.</div></div></div>' +
      '<button class="btn sm ghost" data-action="shortcuts">' + ic('keyboard') + 'Keyboard shortcuts</button></div>';
}

// ================= projects =================
/** Saves until nothing has changed while it was saving. */
async function saveAll() { do { if (!(await saveNow())) return false; } while (state.dirty); return true; }
async function openProjectObj(p) {
  if (state.project && !(await saveAll())) return false; // it is not left while its changes are not safe
  stopRead();
  musicOff(); // it belongs to the script that is left
  closeFinder();
  lastCue = '';
  if (deck.rec) { // a recording belongs to the script it was made in; a saved one is only replaced when the user says so
    const pr = state.project;
    if (pr && deck.rec.length) { if ((pr.cueTiming || []).length) pr.cueTimings = [deck.rec, ...(pr.cueTimings || [])]; else pr.cueTiming = deck.rec; }
    deck.rec = null;
  }
  if (state.project && !(await saveAll())) return false;
  state.project = p;
  state.settings.lastProjectId = p.id;
  saveSettings();
  editor().value = p.content || '';
  $('#project-title').value = p.title;
  deck.last = -1; deckFrom(0);
  renderAll();
  await saveNow();
  await setView('studio');
}
async function openProject(id) {
  if (state.project && id === state.project.id) { await saveNow(); return setView('studio'); } // what is on disk may be older than what is open
  const p = await api.loadProject(id);
  if (!p) return toast('Could not open that project.', 'err');
  await openProjectObj(normalizeProject(p));
}
async function newScript(type) {
  const p = newProject(type || state.settings.defaultType);
  if ((await openProjectObj(p)) === false) return;
  toast('New ' + K.typeOf(p.brief.type).label + ' script — fill in the brief and press Generate, or start typing.');
}

// ================= import / export =================
async function importFile(intoSource) {
  let f;
  try { f = await api.importFile(); } catch (e) { return toast(cleanErr(e), 'err'); }
  if (!f) return;
  let text = f.content;
  if (f.ext === 'json') {
    try {
      const j = JSON.parse(text);
      if (j && typeof j.content === 'string' && j.brief) { if ((await openProjectObj(normalizeProject({ ...j, id: uid(), updatedAt: Date.now() }))) === false) return; return toast('Project imported', 'ok'); }
    } catch { /* plain JSON text */ }
  }
  if (f.ext === 'srt' || f.ext === 'vtt') text = ScriptFile.fromSubtitles(text);
  else if (f.ext === 'html' || f.ext === 'htm') text = ScriptFile.fromPage(new DOMParser().parseFromString(text, 'text/html'));
  else if (f.ext === 'rtf') text = ScriptFile.fromRtf(text);
  else if (f.ext === 'fountain') text = ScriptFile.fromFountain(text);
  if (!text.trim()) return toast('There is no text in “' + f.name + '”, so nothing was imported.', 'err');
  if (intoSource) { brief().source = text; brief().useEditorAsSource = false; renderBrief(); markDirty(); return toast('Imported “' + f.name + '” into the source material', 'ok'); }
  const title = f.name.replace(/\.[^.]+$/, '');
  if (editor().value.trim()) {
    const p = newProject(brief().type);
    p.title = title; p.content = text; p.brief.mode = 'fix';
    if ((await openProjectObj(p)) === false) return;
  } else {
    setEditorValue(text);
    $('#project-title').value = title;
    brief().mode = 'fix';
    renderBrief();
  }
  toast('Imported “' + f.name + '”. Choose Revise or Fix & Polish in the brief, or use Assist.', 'ok');
}
function exportHTML() {
  const p = state.project, a = state.analysis, r = buildPerform(editor().value, false);
  const css = 'body{font:15px/1.7 "Segoe UI",system-ui,sans-serif;color:#161a26;max-width:780px;margin:40px auto;padding:0 24px}h1{margin:0 0 4px}.meta{color:#667;margin-bottom:28px;font-size:13px}' +
    '.blk{margin:0 0 6px}.blk-heading{font-weight:800;margin:22px 0 8px;border-bottom:1px solid #ddd;padding-bottom:4px;text-transform:uppercase;font-size:13px;color:#555}.blk-heading.md{text-transform:none;font-size:17px;color:#161a26}' +
    '.spk{display:inline-block;font-size:11px;font-weight:800;padding:1px 7px;border-radius:5px;margin-right:8px;color:#fff}.paren{color:#777;font-style:italic}.blk-visual{color:#0369a1;font-size:13px;border-left:3px solid #38bdf8;padding-left:10px}' +
    '.cue{display:inline-block;border:1px solid #ccd;border-radius:99px;padding:0 10px;font-size:12px;font-weight:600;background:#f4f5fb}.cue .pi{display:none}.cue small{color:#889}';
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(p.title) + '</title><style>' + css + '</style></head><body><h1>' + esc(p.title) + '</h1><div class="meta">' +
    esc(K.typeOf(brief().type).label) + ' · ' + a.words.toLocaleString() + ' words · est. ' + K.fmtTime(a.seconds) + ' · ' + new Date().toLocaleDateString() + '</div>' + r.html + '</body></html>';
}
function toSRT() {
  const r = buildPerform(editor().value, false), rate = wpm();
  const out = []; let t = 0, n = 1;
  const ts = s => { const ms = Math.round(s * 1000); const p = (x, l) => String(x).padStart(l || 2, '0'); return p(Math.floor(ms / 3600000)) + ':' + p(Math.floor(ms % 3600000 / 60000)) + ':' + p(Math.floor(ms % 60000 / 1000)) + ',' + p(ms % 1000, 3); };
  for (const it of r.seq) {
    if (it.type === 'pause') { t += it.seconds; continue; }
    if (it.type !== 'speech') continue;
    const words = K.pieces(it.text);
    for (let i = 0; i < words.length; i += 10) {
      const chunk = words.slice(i, i + 10), d = chunk.length / rate * 60;
      out.push(n++ + '\n' + ts(t) + ' --> ' + ts(t + d) + '\n' + chunk.join('').trim() + '\n');
      t += d;
    }
  }
  return out.join('\n');
}
async function exportAs(fmt) {
  await saveNow();
  const p = state.project, text = editor().value;
  if (!text.trim() && fmt !== 'json') return toast('Nothing to export yet.', 'err');
  const content = fmt === 'txt' ? text : fmt === 'md' ? '# ' + p.title + '\n\n' + text
    : fmt === 'fountain' ? ScriptFile.toFountain(p.title, text, new Date().toLocaleDateString())
    : fmt === 'html' || fmt === 'pdf' ? exportHTML() : fmt === 'srt' ? toSRT() : JSON.stringify(p, null, 2);
  try {
    const path = await api.exportFile({ format: fmt, name: p.title, content });
    if (path) toast('Exported ' + fmt.toUpperCase(), 'ok', { label: 'Show file', fn: () => api.reveal(path) });
  } catch (e) { toast('Export failed: ' + cleanErr(e), 'err'); }
}

// ================= teleprompter =================
const pr = { playing: false, pos: 0, last: 0 };
function prompterHTML(text, showCues) {
  return text.split(/\r?\n/).map(line => {
    let h = esc(line);
    h = h.replace(/\[(SFX|SOUND|FX|MUSIC|AMBIENCE|AMBIENT|PAUSE|BEAT|BREATH)\b[^\]]*\]/gi, m => showCues ? '<span class="pc">' + m + '</span>' : '');
    if (K.speakerOf(line)) h = h.replace(/^(\s*)([^:：(（]+?)(\s*[(（][^)）]*[)）])?\s*[:：]/, (m, s, n, par) => s + '<span class="ps">' + n + ':</span>' + (par ? '<span class="pc">' + par + '</span>' : ''));
    h = h.replace(K.PARENS, m => '<span class="pc">' + m + '</span>').replace(/^#+\s*/, '');
    return h;
  }).join('\n');
}
function openPrompter() {
  const text = editor().value;
  if (!text.trim()) return toast('Nothing to show in the teleprompter yet.');
  $('#prompter-text').innerHTML = prompterHTML(text, $('#pr-cues').checked);
  $('#prompter').classList.remove('hidden');
  pr.pos = 0; $('#prompter-scroll').scrollTop = 0;
  stylePrompter();
}
function stylePrompter() { const t = $('#prompter-text'); t.style.fontSize = $('#pr-size').value + 'px'; t.classList.toggle('mirror', $('#pr-mirror').checked); }
function prompterToggle() {
  pr.playing = !pr.playing;
  const b = $('[data-action="prompter-play"]');
  b.innerHTML = ic(pr.playing ? 'stop' : 'play') + '<span>' + (pr.playing ? 'Pause' : 'Start') + '</span>';
  if (!pr.playing) return;
  const sc = $('#prompter-scroll');
  pr.pos = sc.scrollTop; pr.last = performance.now();
  const step = now => {
    if (!pr.playing) return;
    pr.pos += Number($('#pr-speed').value) * (now - pr.last) / 1000; pr.last = now;
    sc.scrollTop = pr.pos;
    if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2) { prompterToggle(); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function closePrompter() { if (pr.playing) prompterToggle(); $('#prompter').classList.add('hidden'); }

// ================= actions (event delegation) =================
const ACTIONS = {
  'new-project': () => newScript(),
  'new-from-type': el => newScript(el.dataset.type),
  'open-project': el => openProject(el.dataset.id),
  'dup-project': async el => { if (el.dataset.id === state.project.id && !(await saveAll())) return; const p = await api.loadProject(el.dataset.id); if (!p) return; await api.saveProject({ ...p, id: uid(), title: p.title + ' (copy)', updatedAt: Date.now() }); renderProjects(); toast('Duplicated', 'ok'); },
  'del-project': async el => {
    if (!(await confirmModal('Delete this project permanently? This cannot be undone.', 'Delete'))) return;
    await api.deleteProject(el.dataset.id);
    if (el.dataset.id === state.project.id) { state.project = null; await newScript(); await setView('projects'); }
    renderProjects();
  },
  import: () => importFile(false),
  'import-source': () => importFile(true),
  'export-menu': el => openMenu(el, [
    { label: 'PDF document', icon: 'file', onClick: () => exportAs('pdf') }, { label: 'Web page (HTML)', icon: 'globe', onClick: () => exportAs('html') },
    { label: 'Plain text', icon: 'file', onClick: () => exportAs('txt') }, { label: 'Markdown', icon: 'file', onClick: () => exportAs('md') },
    { label: 'Fountain screenplay', icon: 'film', onClick: () => exportAs('fountain') }, { label: 'Subtitles (SRT, timed)', icon: 'msg', onClick: () => exportAs('srt') }, '-',
    { label: 'Copy script to clipboard', icon: 'copy', onClick: () => { navigator.clipboard.writeText(editor().value); toast('Copied', 'ok'); } },
    { label: 'Scripty project (.json)', icon: 'save', onClick: () => exportAs('json') }]),
  teleprompter: () => openPrompter(),
  'prompter-play': () => prompterToggle(),
  'prompter-close': () => closePrompter(),
  'toggle-theme': () => setTheme(resolvedTheme() === 'dark' ? 'light' : 'dark'),
  'set-theme': el => setTheme(el.dataset.v),
  'set-accent': el => { state.settings.accent = el.dataset.v; applySettings(); saveSettings(); renderSettings(); },
  shortcuts: () => openModal({ title: 'Keyboard shortcuts', body: [['Ctrl+Enter', 'Generate / stop'], ['Ctrl+S', 'Save snapshot'], ['Ctrl+F', 'Find & replace'], ['Ctrl+P', 'Toggle Write / Perform'], ['Ctrl+T', 'Teleprompter'],
    ['Ctrl+N', 'New script'], ['Ctrl+O', 'Projects'], ['Ctrl+E', 'Export menu'], ['Esc', 'Stop sounds & reading, close dialogs'], ['Space / ↑ ↓', 'Reader and teleprompter: pause · pace']]
    .map(([k, d]) => '<div class="switch-row"><span>' + d + '</span><span>' + k.split(' / ').map(x => '<span class="kbd">' + x + '</span>').join(' ') + '</span></div>').join(''), actions: [{ label: 'Close', primary: true }] }),
  'open-data': () => api.openData(),
  'open-url': el => api.openExternal(el.dataset.url),
  'goto-providers': (el, e) => { e.preventDefault(); setView('providers'); },
  'model-menu': el => openModelMenu(el),
  'copy-text': el => { navigator.clipboard.writeText(el.dataset.v); toast('Copied', 'ok'); },
  'remote-update': async el => {
    const { sent } = await api.remotePushUpdate(el.dataset.id);
    toast(sent ? 'Update sent to ' + el.dataset.name + '. The phone downloads it, installs it and restarts Scripty Remote.' : el.dataset.name + ' is not connected right now. Open Scripty Remote on it and try again.', sent ? 'ok' : 'err');
  },
  'remote-qr': el => { state.remoteQr = Number(el.dataset.i) || 0; renderRemote(); },
  'remote-newcode': async () => { state.remote = await api.remoteNewCode(); renderRemote(); },
  'remote-revoke': async el => {
    if (!(await confirmModal('Unlink this device? It will need a new code to connect again.', 'Unlink'))) return;
    state.remote = await api.remoteRevoke(el.dataset.id); renderRemote();
  },
  'remote-port': async () => { state.remote = await api.remotePort(Number($('#remote-port').value)); lastRemoteJSON = ''; renderRemote(); },
  // brief
  'engine-own': (el, e) => { e.preventDefault(); state.given = null; renderBrief(); },
  'engine-mode': el => { if (state.given && el.dataset.mode === 'single') return; state.given = null; state.settings.engine.mode = el.dataset.mode; saveSettings(); renderBrief(); },
  'room-add': () => { const used = state.settings.engine.room.map(m => m.provider); const next = Object.values(state.providers).find(p => p.ready && !used.includes(p.id)) || Object.values(state.providers)[0];
    state.settings.engine.room.push({ provider: next.id, model: '' }); saveSettings(); renderBrief(); },
  'room-rm': el => { state.settings.engine.room.splice(+el.dataset.i, 1); saveSettings(); renderBrief(); },
  'set-mode': el => { brief().mode = el.dataset.mode; markDirty(); renderBrief(); },
  'source-mode': el => { brief().useEditorAsSource = el.dataset.v === 'editor'; markDirty(); renderBrief(); },
  'toggle-tone': el => { const t = brief().tones, v = el.dataset.v; const i = t.indexOf(v); if (i >= 0) t.splice(i, 1); else t.push(v); el.classList.toggle('on'); markDirty(); },
  'toggle-option': el => { const o = brief().options, v = el.dataset.v; const i = o.indexOf(v); if (i >= 0) o.splice(i, 1); else o.push(v); el.classList.toggle('on'); markDirty(); },
  'focus-tag': (el, e) => { if (e.target === el) $('#tag-in').focus(); },
  'rm-tag': el => { brief().tags.splice(+el.dataset.i, 1); markDirty(); renderBrief(); $('#tag-in').focus(); },
  people: el => { const b = brief(); b.people = Math.max(1, Math.min(20, b.people + Number(el.dataset.d))); while (b.characters.length < b.people) b.characters.push({ name: '', notes: '', lore: '' }); markDirty(); renderBrief(); },
  'detect-cast': () => {
    const names = Object.keys(state.analysis.speakers);
    if (!names.length) return toast('No speakers found. Lines need to look like “NAME: text”.');
    const b = brief(), old = b.characters;
    b.people = names.length;
    const found = names.map(n => old.find(c => c.name.toUpperCase() === n) || { name: cap(n.toLowerCase()), notes: '', lore: '' });
    b.characters = [...found, ...old.filter(c => !found.includes(c) && (c.name || c.notes || c.lore))]; // people not in the script yet keep their lore, hidden behind the count
    markDirty(); renderBrief(); toast('Found ' + names.length + ' speakers', 'ok');
  },
  brainstorm: () => brainstorm(),
  'use-idea': el => { const b = brief(); b.ideas = (b.ideas ? b.ideas.trim() + '\n' : '') + el.dataset.v; const ta = $('[data-bind="brief.ideas"]'); if (ta) ta.value = b.ideas; el.remove(); markDirty(); },
  'preview-prompt': () => previewPrompt(),
  generate: () => generate(),
  // editor
  'editor-mode': el => setEditorMode(el.dataset.mode),
  'insert-menu': el => openMenu(el, [
    { label: 'Sound effect cue', hint: '[SFX: ]', icon: 'wave', onClick: () => insertSnippet('[SFX: ]', 1) },
    { label: 'Music cue', hint: '[MUSIC: ]', icon: 'music', onClick: () => insertSnippet('[MUSIC: ]', 1) },
    { label: 'Pause', hint: '[PAUSE 3s]', icon: 'timer', onClick: () => insertSnippet('[PAUSE 3s]') },
    { label: 'Speaker line', hint: 'NAME:', icon: 'users', onClick: () => { const c = brief().characters.find(x => x.name); insertSnippet((c ? c.name.toUpperCase() : 'NAME') + ': '); } },
    { label: 'Scene heading', hint: 'INT.', icon: 'film', onClick: () => insertSnippet('INT. LOCATION - DAY') },
    { label: 'Section with timestamp', hint: '##', icon: 'list', onClick: () => insertSnippet('## [' + K.fmtTime(state.analysis.seconds) + '] Section') },
    { label: 'Visual / B-roll note', hint: 'VISUAL:', icon: 'eye', onClick: () => insertSnippet('VISUAL: ') }]),
  find: () => { $('#findbar').classList.remove('hidden'); const sel = selectionText(); if (sel && sel.length < 80) $('#find-q').value = sel; $('#find-q').focus(); $('#find-q').select(); updateFindCount(); },
  'find-next': () => findNext(), 'replace-one': () => replaceOne(), 'replace-all': () => replaceAll(),
  'find-close': () => $('#findbar').classList.add('hidden'),
  snapshot: () => { const before = state.project.snapshots.length; snapshot('Manual snapshot'); saveNow(); toast(state.project.snapshots.length > before ? 'Snapshot saved' : 'Nothing new to snapshot', 'ok'); },
  'font-down': () => { state.settings.editorSize = Math.max(12, state.settings.editorSize - 1); applySettings(); saveSettings(); },
  'font-up': () => { state.settings.editorSize = Math.min(28, state.settings.editorSize + 1); applySettings(); saveSettings(); },
  'toggle-brief': () => { state.settings.hideBrief = !state.settings.hideBrief; applySettings(); saveSettings(); },
  'toggle-tools': () => { state.settings.hideTools = !state.settings.hideTools; applySettings(); saveSettings(); },
  'play-cue': el => playCueLabel(el.dataset.label, el.id, undefined, !el.closest('#perform')),
  'read-from': (el, e) => { if (e.target.closest('.cue')) return; if (readerActive()) return readerJump(+el.dataset.seq); if (readMode === 'reader' && !state.reading) return readerStart(+el.dataset.seq); stopRead(); tableRead(+el.dataset.seq); },
  'reader-play': () => (reader.token ? readerPause() : readerStart()),
  'reader-full': () => readerFull(!document.body.classList.contains('focus-read')),
  'read-play': () => tableRead(0),
  'read-stop': () => stopRead(),
  voices: () => voicesModal(),
  // tools
  'cancel-run': el => { const r = state.project.runs.find(x => x.id === el.dataset.run); if (r) cancelRun(r); },
  'rm-run': el => { state.project.runs = state.project.runs.filter(x => x.id !== el.dataset.run); markDirty(); renderTool(); },
  'clear-runs': () => { state.project.runs = state.project.runs.filter(r => state.liveRuns.has(r.id)); markDirty(); renderTool(); },
  lane: el => { const r = state.project.runs.find(x => x.id === el.dataset.run); if (r) { r.activeLane = el.dataset.lane; renderTool(); } },
  'lane-use': el => laneAct(el, 'replace'), 'lane-insert': el => laneAct(el, 'insert'), 'lane-append': el => laneAct(el, 'append'),
  'lane-copy': el => { const l = findLane(el); if (l) { navigator.clipboard.writeText(cleanOutput(l.text)); toast('Copied', 'ok'); } },
  assist: el => { const a = K.ASSIST_ACTIONS[el.dataset.k]; assist(a.prompt, a.label); },
  'assist-custom': () => { const v = $('#custom-instr').value.trim(); if (!v) return toast('Describe the change first.'); assist(v, 'Custom edit'); },
  'assist-tone': () => { const t = $('#tone-sel').value; assist('Rewrite this in a more ' + t.toLowerCase() + ' tone, keeping the content, structure and cues.', 'Retone: ' + t); },
  'assist-translate': () => { const l = $('#lang-sel').value; assist('Translate this into ' + l + '. Keep speaker names, cue tags like [SFX: …] (translate their descriptions), formatting and timing natural for ' + l + ' speakers.', 'Translate: ' + l); },
  'assist-convert': () => { const t = K.typeOf($('#convert-type').value); assist('Convert this into a ' + t.label + ' script. ' + t.guide, 'Convert to ' + t.label); },
  tool: el => runTool(el.dataset.k),
  ask: () => { const q = $('#ask-q').value.trim(); if (!q) return; runTool(null, 'Answer this question about the script concisely and specifically: ' + q); },
  'fit-length': () => {
    const plan = targetPlan(), a = lengthNow(state.analysis), over = a.seconds > plan.seconds;
    if (!over) return expandModal(); // longer: only added to, never written again
    assist('Trim this script to about ' + plan.words + (brief().delivery === 'emote' ? ' words of emotes' : ' spoken words') + ' (it has ' + a.words + ' now). Keep the structure, voice, cues and best lines; cut repetition, filler and the weakest beats.', 'Trim to length', true);
  },
  'play-all-cues': async () => { for (const c of state.analysis.cues.filter(x => x.kind !== 'pause')) { const p = playCueLabel(c.label, null, 4, true); if (p) await p; } },
  'board-play': (el, e) => {
    if (e.target.closest('[data-action="board-insert"]')) return;
    if (e.shiftKey) { insertSnippet('[SFX: ' + el.dataset.name.toLowerCase() + ']'); setView('studio'); return; }
    el.classList.add('playing'); Sound.play(el.dataset.id).then(() => el.classList.remove('playing'));
  },
  'board-insert': el => { setView('studio'); insertSnippet('[SFX: ' + el.dataset.name.toLowerCase() + ']'); toast('Inserted cue', 'ok'); },
  'snap-view': el => { const s = state.project.snapshots.find(x => x.id === el.dataset.id); if (s) openModal({ title: s.label + ' · ' + new Date(s.t).toLocaleString(), wide: true, body: '<pre>' + esc(s.content) + '</pre>', actions: [{ label: 'Close' }, { label: 'Restore this version', primary: true, onClick: () => restoreSnapshot(s.id, true) }] }); },
  'snap-restore': el => restoreSnapshot(el.dataset.id, true),
  'snap-rm': el => { state.project.snapshots = state.project.snapshots.filter(x => x.id !== el.dataset.id); markDirty(); renderTool(); },
  // sounds page
  'stop-sounds': () => stopSounds(),
  'sfx-import': el => importSounds(el),
  'lib-play': el => { const s = state.sfxLib.find(x => x.id === el.dataset.id); if (s) Sound.play(s); },
  'lib-rm': async el => { if (!(await confirmModal('Remove this sound from your library?', 'Remove'))) return; state.sfxLib = await api.sfxRemove(el.dataset.id); renderSounds(); },
  // providers
  'save-key': async el => {
    const id = el.dataset.id, v = $('#key-' + id).value.trim();
    if (!v) return toast('Paste a key first.');
    state.providers[id] = await api.setKey(id, v);
    toast(pname(id) + ' key saved' + (state.info.encryption ? ' and encrypted' : ''), 'ok');
    renderProviders(); renderBrief();
    api.models(id).then(m => { state.providers[id].models = m; renderDatalists(); renderProviders(); }).catch(() => {});
  },
  'clear-key': async el => { state.providers[el.dataset.id] = await api.setKey(el.dataset.id, ''); renderProviders(); renderBrief(); toast('Key removed'); },
  'load-models': async el => {
    const id = el.dataset.id; el.disabled = true;
    try { const m = await api.models(id, state.providers[id].baseUrl || undefined); state.providers[id].models = m; renderDatalists(); renderProviders(); toast(m.length + ' models loaded for ' + pname(id), 'ok'); }
    catch (e) { toast(cleanErr(e), 'err'); } finally { el.disabled = false; }
  },
  'test-provider': async el => {
    const id = el.dataset.id, out = $('#pvt-' + id), t0 = performance.now();
    out.innerHTML = '<span class="spinner"></span> Testing…';
    try {
      const txt = await callAI({ provider: id, model: '' }, 'You are a connection test.', 'Reply with exactly: OK', null, null, { maxTokens: 1024, temperature: 0, effort: '', stop: '' });
      out.innerHTML = '<span style="color:var(--ok)">✓ Connected in ' + Math.round(performance.now() - t0) + ' ms</span>' + (txt ? ' · “' + esc(txt.trim().slice(0, 24)) + '”' : '');
    } catch (e) { out.innerHTML = e.reasoning ? '<span style="color:var(--ok)">✓ Connected</span> · it was still thinking' : '<span style="color:var(--err)">' + esc(cleanErr(e)) + '</span>'; }
  },
};
function findLane(el) { const r = state.project.runs.find(x => x.id === el.dataset.run); return r && r.lanes.find(l => l.id === el.dataset.lane); }
function laneAct(el, how) { const r = state.project.runs.find(x => x.id === el.dataset.run), l = findLane(el); if (r && l) { applyLane(r, l, how); renderToolIf('runs'); } }

function bindEvents() {
  document.addEventListener('click', e => {
    const nav = e.target.closest('[data-view]');
    if (nav && nav.closest('#rail')) return setView(nav.dataset.view);
    const tab = e.target.closest('#tool-tabs [data-tool]');
    if (tab) return setTool(tab.dataset.tool);
    const a = e.target.closest('[data-action]');
    if (a && ACTIONS[a.dataset.action]) { Promise.resolve(ACTIONS[a.dataset.action](a, e)).catch(err => toast(cleanErr(err), 'err')); }
  });
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.bind) onBind(el);
    else if (el.dataset.lab) { if (el.tagName !== 'SELECT' && el.type !== 'checkbox') labInput(el, false); }
    else if (el.dataset.pbind) saveProviderField(el);
    else if (el.id === 'editor') onEditorInput();
    else if (el.id === 'project-title') { markDirty(); }
    else if (el.id === 'project-search') renderProjects();
    else if (el.id === 'matcher-q') { const m = K.matchSound(el.value, state.sfxLib, K.BUILTIN_SOUNDS); $('#matcher-out').innerHTML = !el.value.trim() ? '' : m ? '→ <b>' + esc(m.name) + '</b> ' + (m.path ? '(your library)' : '(built-in)') : 'No match'; if (m) Sound.play(m, 3); }
    else if (el.id === 'sfx-volume') { state.settings.sfxVolume = Number(el.value); Sound.setVolume(el.value); saveSettings(); }
    else if (el.id === 'read-rate') { state.settings.readRate = Number(el.value); saveSettings(); }
    else if (el.id === 'find-q' || el.id === 'find-case') updateFindCount();
    else if (el.id === 'pr-size' || el.id === 'pr-mirror') stylePrompter();
    else if (el.id === 'pr-cues') $('#prompter-text').innerHTML = prompterHTML(editor().value, el.checked);
  });
  document.addEventListener('change', e => {
    // onBind refused this number, so show the value that is really in use.
    if (e.target.dataset.type === 'optnum' && !e.target.validity.valid) {
      const v = state.settings[e.target.dataset.bind.slice(2)];
      e.target.value = v == null ? '' : v;
      return toast('That number is outside ' + e.target.min + ' to ' + e.target.max + ', so it was not used.', 'err');
    }
    const el = e.target;
    if (el.dataset.bind === 'brief.wpm' && el.value !== '' && K.clampWpm(el.value) !== Number(el.value)) setWpm(el.value); // show the pace really in use
    if (el.dataset.override != null) { if (el.value) state.project.sfxOverrides[el.dataset.override] = el.value; else delete state.project.sfxOverrides[el.dataset.override]; markDirty(); renderTool(); if (state.editorMode === 'perform') renderPerform(); }
    else if (el.dataset.lib) saveLibField(el);
    else if (el.dataset.lab && (el.tagName === 'SELECT' || el.type === 'checkbox')) labInput(el, true);
    else if (el.id === 'hk-global') { state.settings.hotkeys.global = el.checked; saveSettings(); applyHotkeys(); renderSettings(); }
    else if (el.id === 'clip-nocredit') ACTIONS['clip-search']();
    else if (el.id === 'read-sfx') { state.settings.readSfx = el.checked; saveSettings(); }
    else if (el.id === 'remote-on') {
      api.remoteEnable(el.checked).then(s => { state.remote = s; lastRemoteJSON = ''; $('#remote-dot').classList.toggle('hidden', !s.running); renderRemote(); pushRemote(); })
        .catch(err => toast(cleanErr(err), 'err'));
    }
  });
  const ed = editor();
  ['select', 'keyup', 'mouseup'].forEach(ev => ed.addEventListener(ev, () => renderStatus()));
  document.addEventListener('keydown', e => {
    if (hkCapture) {
      e.preventDefault();
      const acc = e.key === 'Escape' ? null : K.accelFromEvent(e);
      if (e.key !== 'Escape' && !acc) return toast('Use an F-key, or hold Ctrl/Alt/Shift with a letter so typing never fires a sound.');
      if (acc) { for (const a of Object.keys(HK_ACTIONS)) if (state.settings.hotkeys[a] === acc) state.settings.hotkeys[a] = ''; state.settings.hotkeys[hkCapture] = acc; saveSettings(); applyHotkeys(); }
      hkCapture = null; renderSettings(); renderToolIf('cues'); return;
    }
    const acc = K.accelFromEvent(e), hk = state.settings.hotkeys;
    const act = acc && (!hk.global || hkFailed.includes(acc)) && Object.keys(HK_ACTIONS).find(a => hk[a] === acc); // global keys arrive via onHotkey instead
    if (act) { e.preventDefault(); if (!e.repeat) runHotkey(act); return; }
    if (!$('#prompter').classList.contains('hidden')) {
      if (e.key === 'Escape') closePrompter();
      else if (e.key === ' ') { e.preventDefault(); prompterToggle(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const s = $('#pr-speed'); s.value = Number(s.value) + (e.key === 'ArrowUp' ? 5 : -5); }
      return;
    }
    if (readerActive() && state.view === 'studio' && !$('#modal-root').innerHTML && !e.target.closest('input, textarea, select, button, summary, a')) {
      if (e.key === ' ') { e.preventDefault(); ACTIONS['reader-play'](); return; }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setWpm(readerWpm() + (e.key === 'ArrowUp' ? 5 : -5)); return; }
    }
    if (e.target.id === 'tag-in' && (e.key === 'Enter' || e.key === ',')) {
      e.preventDefault();
      const v = e.target.value.trim().replace(/,$/, '');
      if (v && !brief().tags.includes(v)) { brief().tags.push(v); markDirty(); renderBrief(); $('#tag-in').focus(); }
      return;
    }
    if (e.target.id === 'tag-in' && e.key === 'Backspace' && !e.target.value && brief().tags.length) { brief().tags.pop(); markDirty(); renderBrief(); $('#tag-in').focus(); return; }
    if (e.key === 'Enter' && e.target.id === 'clip-query') { e.preventDefault(); ACTIONS['clip-search'](); return; }
    if (e.key === 'Enter' && e.target.id === 'clip-q') { e.preventDefault(); ACTIONS['clip-board-search'](); return; }
    if (e.target.id === 'find-q' && e.key === 'Enter') { e.preventDefault(); findNext(); return; }
    if (e.key === 'Escape') { if ($('#modal-root').innerHTML) { closeModal(); return; } closeMenu(); stopRead(); readerFull(false); stopSounds(); $('#findbar').classList.add('hidden'); return; }
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    const map = { enter: () => (state.view === 'phrases' ? makePhrases() : generate()), s: () => ACTIONS.snapshot(), f: () => ACTIONS.find(), p: () => setEditorMode(state.editorMode === 'edit' ? 'perform' : 'edit'),
      t: () => openPrompter(), n: () => newScript(), o: () => setView('projects'), e: () => ACTIONS['export-menu']($('[data-action="export-menu"]')) };
    if (map[k]) { e.preventDefault(); if (e.repeat && k === 'enter') return; if (state.view !== 'studio' && ['enter', 'f', 'p'].includes(k) && !(k === 'enter' && state.view === 'phrases')) setView('studio'); map[k](); }
  });
  window.addEventListener('beforeunload', () => { if (state.dirty) saveNow(); });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.body.classList.remove('focus-read'); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applySettings());
  if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
}
const providerSavers = {};
function saveProviderField(el) {
  const id = el.dataset.id, field = el.dataset.pbind;
  state.providers[id][field] = el.value.trim();
  clearTimeout(providerSavers[id + field]);
  providerSavers[id + field] = setTimeout(async () => { const p = await api.setProvider(id, { [field]: el.value.trim() }); state.providers[id] = { ...state.providers[id], ...p }; renderDatalists(); }, 500);
}
async function saveLibField(el) {
  const s = state.sfxLib.find(x => x.id === el.dataset.id);
  if (!s) return;
  const f = el.dataset.lib;
  s[f] = f === 'keywords' ? el.value.split(',').map(x => x.trim()).filter(Boolean) : f === 'volume' ? Number(el.value) : el.value;
  state.sfxLib = await api.sfxUpdate(s);
}

// ================= live cue deck: next-cue hotkey, replay, recorded timing =================
const deck = { i: 0, last: -1, rec: null, t0: 0, timers: [], done: new Set() };
let hkCapture = null, hkFailed = [];
const deckCues = () => state.analysis.cues.filter(c => c.kind !== 'pause');
const deckRec = label => { if (deck.rec) deck.rec.push({ label, t: Math.round(performance.now() - deck.t0) / 1000 }); };
const readingOn = () => state.reading || readerActive();
/** A place in the reading belongs to the text it was made in. True: the text changed, and the reading was stopped. */
function readingStale() {
  if (!readingOn() || editor().value === (state.reading ? state.readText : reader.text)) return false;
  stopRead(); deck.last = -1; deckFrom(0);
  toast('The script changed, so the reading stopped.');
  return true;
}
/** Next starts from this place in the reading; nothing counts as played yet. */
function deckFrom(i) {
  const it = state.readSeq[i];
  deck.i = !i ? 0 : it ? it.next : deckCues().length; // from the top, cues before the first spoken line count too
  deck.done.clear();
  renderDeck();
}
/** The reading has reached a cue. True: the key already played it. */
function deckPass(it) {
  if (it.cue == null) return false;
  const had = deck.done.has(it.cue);
  deck.done.add(it.cue);
  deck.i = Math.max(deck.i, it.cue + 1);
  if (!had && cueMatch(it.label)) { deck.last = it.cue; deckRec(it.label); }
  renderDeck();
  return had;
}
function deckPlay(idx) {
  const c = deckCues()[idx];
  if (!c) return;
  deck.last = idx;
  deckRec(c.label);
  playCueLabel(c.label); // Sound.play makes every hit a fresh variation
  renderDeck();
}
function deckNext() {
  readingStale();
  const n = deckCues().length;
  if (!n) return toast('No [SFX: …] cues in this script yet.');
  if (readingOn()) {
    if (deck.i >= n) return toast('That was the last cue.');
    deck.done.add(deck.i);
  } else if (deck.i >= n) { deck.i = 0; toast('Back to the first cue.'); }
  deckPlay(deck.i++);
}
function deckRestart() {
  const at = !readingOn() ? 0 : state.reading ? state.readAt : reader.i, it = readingOn() && state.readSeq[at], begun = it && it.cue != null && deck.done.has(it.cue);
  deck.last = -1; deckFrom(at);
  if (begun) { deck.done.add(it.cue); deck.i = it.cue + 1; } // it is playing now: Next is the one after it
}
function deckReplay() { if (readingStale()) return; if (deck.last >= 0 && deck.last < deckCues().length) deckPlay(deck.last); else deckNext(); }
function deckStop() { deck.timers.forEach(clearTimeout); deck.timers = []; stopSounds(); renderDeck(); }
function runHotkey(a) {
  const there = { next: 'next-sound', replay: 'replay-sound', stop: 'stop-sounds' }[a], to = state.settings.keysTo;
  if (there && to) { // the keys drive another Scripty. Never this one instead: the wrong script would play.
    if (a === 'stop') deckStop(); // what is heard here falls silent in any case
    return void api.rxCommand(to, there).catch(e => toast(cleanErr(e), 'err'));
  }
  if (a === 'next') deckNext(); else if (a === 'source') nextSource(); else if (a === 'replay') deckReplay(); else if (a === 'stop') deckStop(); else if (a === 'aivoice') setAiVoice(!aiVoiceOn()).catch(e => toast(cleanErr(e), 'err')); else if (a === 'music') musicToggle(); else if (a === 'follow') setFollow(!followOn()).catch(e => toast(cleanErr(e), 'err'));
}
// Next audio source: the same cue with a different sound each press; in the clip finder, the next tested clip. Listening changes nothing until you keep one.
let lastCue = '', sources = { label: '', i: 0, list: [] };
function cueSources(label) { return [cueMatch(label), ...K.soundsFor(label, state.sfxLib, K.BUILTIN_SOUNDS)].filter((s, i, all) => s && all.findIndex(x => x && x.id === s.id) === i); }
function nextSource() {
  if (finder) return nextClip();
  const label = lastCue || (deckCues()[deck.i] || deckCues()[0] || {}).label;
  if (!label) return toast('No [SFX: …] cues in this script yet.');
  const list = cueSources(label);
  if (sources.label !== label || sources.list.map(s => s.id).join() !== list.map(s => s.id).join()) sources = { label, i: 0, list };
  if (list.length < 2) {
    if (list[0]) { Sound.stopAll(); Sound.play(list[0], 20); }
    return toast((list.length ? 'Only one sound fits “' : 'No sound fits “') + label + '”.', '', { label: 'Find more', fn: () => openFinder(label, 'sfx', label) });
  }
  sources.i = (sources.i + 1) % list.length;
  const s = list[sources.i], proj = state.project;
  Sound.stopAll(); Sound.play(s, 20);
  toast((sources.i + 1) + ' / ' + list.length + ' · ' + s.name + ' for “' + label + '”', '', { label: 'Keep', fn: () => {
    if (state.project !== proj) return;
    proj.sfxOverrides[label.toLowerCase()] = s.id; markDirty(); renderToolIf('cues');
    if (state.editorMode === 'perform') renderPerform();
  } });
}
function nextClip() {
  const ready = finder.list.filter(c => c.wav);
  if (!ready.length) return toast('The clips are still loading.');
  const c = ready[(ready.findIndex(x => x.id === finder.playing) + 1) % ready.length];
  ACTIONS['clip-play']($('[data-action="clip-play"][data-id="' + CSS.escape(c.id) + '"]'));
}
const HK_ACTIONS = { next: ['Play the next cue', ''], source: ['Play the next audio source', 'Tries another sound for the current cue. While finding clips, plays the next one.'], replay: ['Replay the last cue', ''], stop: ['Stop all sounds', ''],
  aivoice: ['AI voices on or off', 'Takes effect at the next line.'], music: ['Background music on or off', ''], follow: ['Follow where I’m reading on or off', 'Works while you read: you keep your place and the sounds go on.'] };
const hkLabel = a => esc((state.settings.hotkeys || {})[a] || '—');
function deckHTML() {
  const cues = deckCues(), next = cues[deck.i], timing = state.project.cueTiming || [];
  return '<div class="tool-section deck" id="deck-box"><h4>' + ic('zap') + 'Live cue deck</h4>' +
    '<div class="deck-next">' + (cues.length ? 'Next: <b>' + esc(next ? next.label : readingOn() ? 'that was the last cue' : 'back to the first cue') + '</b> <span class="hint">' + Math.min(deck.i + 1, cues.length) + ' / ' + cues.length + '</span>' : '<span class="hint">No cues yet.</span>') + '</div>' +
    '<div class="row gap wrap"><button class="btn sm primary" data-action="deck-next">' + ic('play') + 'Next <kbd>' + hkLabel('next') + '</kbd></button>' +
      '<button class="btn sm" data-action="deck-source" title="Try another sound for this cue">' + ic('wave') + 'Next source <kbd>' + hkLabel('source') + '</kbd></button>' +
      '<button class="btn sm" data-action="deck-replay">' + ic('refresh') + 'Replay <kbd>' + hkLabel('replay') + '</kbd></button>' +
      '<button class="btn sm ghost" data-action="deck-stop">' + ic('stop') + 'Stop <kbd>' + hkLabel('stop') + '</kbd></button>' +
      '<button class="btn sm ghost" data-action="deck-reset" title="Start again from the first cue">' + ic('history') + 'Restart</button></div>' +
    '<div class="row gap wrap"><button class="btn sm' + (deck.rec ? ' danger' : '') + '" data-action="deck-rec">' + ic(deck.rec ? 'stop' : 'mic') + (deck.rec ? 'Stop recording (' + deck.rec.length + ' presses)' : 'Record timing') + '</button>' +
      (timing.length ? '<button class="btn sm" data-action="deck-play-timed">' + ic('timer') + 'Play timed · ' + timing.length + ' cues over ' + (Number(timing[timing.length - 1].t) || 0).toFixed(1) + 's</button>' : '') +
      ((state.project.cueTimings || []).length ? '<button class="btn sm" data-action="deck-rec-use" title="Recordings you interrupted by opening another script. None is thrown away.">' + ic('history') + 'Switch recording · ' + state.project.cueTimings.length + ' other' + (state.project.cueTimings.length === 1 ? '' : 's') + '</button>' : '') + '</div>' +
    '<div class="hint">Every press plays a new variation of the sound. Record timing remembers when you pressed Next; Play timed fires the same cues on the same beats.</div></div>';
}
function renderDeck() { const el = $('#deck-box'); if (el) el.outerHTML = deckHTML(); }
function applyHotkeys() {
  return api.setHotkeys(state.settings.hotkeys).then(r => {
    hkFailed = r.failed;
    if (r.failed.length) toast('Could not use ' + r.failed.join(', ') + ' system-wide (another app has it). It still works inside Scripty.', 'err');
  });
}

// ================= online sound clips =================
const clipApi = { search: api.clipSearch, get: api.clipGet, add: api.clipAdd, save: api.saveProject, wait: 4000 }; // swapped out by the self-test
const TEST_TOP = 6;
let finder = null; // the open search: { label, kind, cue, noCredit, list, status }
const silentCues = () => { const seen = new Set(); return deckCues().filter(c => !cueMatch(c.label) && !seen.has(c.label.toLowerCase()) && seen.add(c.label.toLowerCase())); };
const usedCredits = () => [...new Set(deckCues().flatMap(c => cuePool(c.label)).filter(m => m && m.source && m.source.license === 'by'))];
const MAX_MINUTES = 20; // ponytail: the whole file is decoded in memory; stream it if anyone needs hour-long beds
const secondsOf = blob => new Promise(res => {
  const a = new Audio(), done = s => { URL.revokeObjectURL(a.src); res(s); };
  a.preload = 'metadata'; a.onloadedmetadata = () => done(a.duration); a.onerror = () => done(0); setTimeout(() => res(0), 10000); a.src = URL.createObjectURL(blob);
});
/** Any audio file in, 24-bit 48 kHz WAV out: mono if both sides match, silence trimmed. o.level also matches loudness by ear. */
async function toWav(data, o) {
  o = o || {};
  const secs = await secondsOf(new Blob([data]));
  if (secs > MAX_MINUTES * 60 && secs !== Infinity) throw new Error('longer than ' + MAX_MINUTES + ' minutes');
  if (!(secs > 0 && secs < Infinity) && data.length > 10485760) throw new Error('its length is not stated and it is larger than 10 MB'); // browser recordings often state none
  const decode = rate => new OfflineAudioContext(1, 1, rate).decodeAudioData(data.slice().buffer).catch(() => { throw new Error('not an audio file Scripty can read'); });
  const channels = b => Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
  const from = Math.min(96000, Wav.sourceRate(data)), piece = from * 10; // 10 s at a time keeps the window responsive
  let ch = channels(await decode(from));
  const power = ch.map(x => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return s / x.length; });
  const stats = { ...Clips.stats(ch[power.indexOf(Math.max(...power))], from), air: Wav.bandwidth(ch, from) }; // the louder side, before anything is changed
  ch = Wav.fold(ch);
  const rate = Wav.RATE;
  if (rate !== from) for (const [i, x] of ch.entries()) { // our own resampler: the browser's is 1.4 to 6 dB down near the top
    const out = new Float32Array(Math.ceil(x.length * rate / from));
    for (let at = 0; at < out.length; at += piece) { Wav.resample(x, from, rate, out, at, at + piece); await sleep(0); }
    ch[i] = out;
  }
  ch = Wav.trim(ch, rate, { leadDb: o.level ? -40 : -60 });
  if (!ch[0].length) return { wav: null, stats };
  if (o.level) ch = Wav.level(ch, -20);
  return { wav: Wav.encode(ch, rate), stats };
}
const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
async function importSounds(btn) {
  const files = await api.sfxPick(), failed = [], label = btn.innerHTML;
  let before = 0, after = 0, added = 0;
  btn.disabled = true;
  try {
    for (const f of files) {
      btn.innerHTML = '<span class="spinner"></span> ' + (added + failed.length + 1) + ' / ' + files.length;
      try {
        const { wav } = await toWav(await api.sfxRead(f.token));
        if (!wav) throw new Error('it is silent');
        state.sfxLib = await api.sfxSave(f.token, wav);
        added++; before += f.size; after += wav.length;
      } catch (e) { failed.push(f.name + ' (' + cleanErr(e) + ')'); }
    }
  } finally { btn.disabled = false; btn.innerHTML = label; }
  if (added) toast(added + (added === 1 ? ' sound' : ' sounds') + ' added as 24-bit WAV (' + mb(before) + ' → ' + mb(after) + ')', 'ok');
  if (failed.length) toast('Not added: ' + failed.join(', '), 'err');
  renderSounds(); renderToolIf('cues');
  if (state.editorMode === 'perform') renderPerform();
}
/** Sounds added by an older version become optimized WAVs too. */
async function optimizeLibrary() {
  const todo = state.sfxLib.filter(s => s.file && s.opt !== 2 && s.opt !== -1), failed = [];
  for (const s of todo) {
    while (reader.token) await sleep(1000); // never compete with someone reading aloud
    try { const { wav } = await toWav(await api.sfxRead(s.id)); if (!wav) throw new Error('silent'); state.sfxLib = await api.sfxReplace(s.id, wav); } catch { failed.push(s.name); const lib = await api.sfxReplace(s.id, null).catch(() => null); if (lib) state.sfxLib = lib; }
  }
  if (todo.length) { toast((todo.length - failed.length) + ' library sounds converted to optimized WAV.' + (failed.length ? ' Could not convert: ' + failed.join(', ') : ''), failed.length ? 'err' : 'ok'); if (state.view === 'sounds') renderSounds(); }
}
/** Download a candidate, measure it and make the exact WAV that would be stored, so a test plays the real thing. */
async function testClip(c) {
  if (c.stats || c.error) return;
  // The job travels with every copy of the clip, so one that is still downloading is never fetched twice.
  c.job = c.job || clipApi.get(c.id).then(d => toWav(d, { level: true })).catch(e => ({ error: cleanErr(e) }));
  Object.assign(c, await c.job);
}
/** Search, then download and measure the most promising. Slow downloads hold nothing up: each is reported to onLate when it arrives. */
async function bestClips(label, kind, noCredit, wait, onLate) {
  const list = await clipApi.search(label, kind, { noCredit });
  let ready = false;
  const tests = list.slice(0, TEST_TOP).map(c => testClip(c).then(() => { if (ready && onLate) onLate(c); }));
  await Promise.race([Promise.all(tests), sleep(wait)]);
  ready = true;
  return Clips.rank(label, kind, list);
}
const clipProblems = c => (c.stats ? Clips.verdict(c.stats).problems : []);
async function addClip(c, label, cue, proj) {
  const r = await clipApi.add(c.id, c.wav, label);
  state.sfxLib = r.lib;
  const key = String(cue || '').toLowerCase(), mine = state.sfxLib.find(s => s.id === r.id), joins = mine && mine.pool === K.poolKey(cue); // one more take of this cue; a clip that another cue already uses is chosen for this one by name
  if (cue) { if (joins) delete proj.sfxOverrides[key]; else proj.sfxOverrides[key] = r.id; if (proj === state.project) markDirty(); else await clipApi.save(proj); }
  renderToolIf('cues');
  if (state.view === 'sounds') renderSounds();
  if (state.editorMode === 'perform') renderPerform();
}
function openFinder(label, kind, cue) {
  openModal({ onClose: () => { finder = null; Sound.stopAll(); }, title: cue ? 'Find a clip for “' + cue + '”' : 'Find a real recording', wide: true, body: '<div id="clip-body"></div>',
    actions: [{ label: 'Stop sound', onClick: () => { Sound.stopAll(); return false; } }, { label: 'Close', primary: true }] });
  const f = finder = { label, kind, cue, proj: state.project, noCredit: false, list: [], status: '' };
  return searchClips(f);
}
/** Clips belong to the project they were searched for, so leaving it ends the search. */
function closeFinder() { if (finder) closeModal(); }
async function searchClips(f) {
  const run = f.run = {};
  f.list = []; f.status = 'Searching and testing the best matches…'; renderFinder();
  try {
    const list = await bestClips(f.label, f.kind, f.noCredit, clipApi.wait, c => {
      if (finder !== f || f.run !== run) return;
      f.list = Clips.rank(f.label, f.kind, f.list.map(x => (x.id === c.id ? c : x)));
      renderFinder();
    });
    if (f.run !== run || finder !== f) return; // a newer search owns the window, or it was closed
    f.list = list; f.status = list.length ? '' : 'Nothing found. Try fewer or more common words.';
  } catch (e) { if (f.run !== run || finder !== f) return; f.status = cleanErr(e); }
  renderFinder();
}
function renderFinder() {
  const host = $('#clip-body'), f = finder;
  if (!host || !f) return;
  const box = $('#clip-query'), typed = box && box.dataset.run === f.label ? box.value : f.label, focused = box && document.activeElement === box;
  host.innerHTML = '<div class="row gap"><input class="input" id="clip-query" data-run="' + esc(f.label) + '" value="' + esc(typed) + '" spellcheck="false" aria-label="Search words"><button class="btn primary" data-action="clip-search">' + ic('search') + 'Search</button></div>' +
    '<label class="mini" style="margin:8px 0"><input type="checkbox" id="clip-nocredit"' + (f.noCredit ? ' checked' : '') + '> Only clips that need no credit</label>' +
    (f.status ? '<div class="hint">' + (f.status.endsWith('…') ? '<span class="spinner"></span> ' : '') + esc(f.status) + '</div>' : '') +
    f.list.map((c, i) => '<div class="list-row' + (f.playing === c.id ? ' playing' : '') + '"><button class="round-play" data-action="clip-play" data-id="' + esc(c.id) + '" title="Test: hear it exactly as it will play">' + ic('play') + '</button>' +
      '<div class="meta"><b>' + esc(c.title) + '</b><span>' + (c.seconds < 10 ? c.seconds.toFixed(1) : Math.round(c.seconds)) + ' s · ' + esc(c.creator) + ' · ' + esc(c.licenseName) + (c.license === 'by' ? ' (credit required)' : '') + '</span></div>' +
      (i === 0 && c.stats && c.match >= Clips.GOOD ? '<span class="pill run">Best match</span>' : '') +
      (c.error ? '<span class="pill err" title="' + esc(c.error) + '">Unavailable</span>' : clipProblems(c).map(p => '<span class="pill err">' + esc(p) + '</span>').join('') || (c.stats ? '<span class="pill ok" title="Measured: no distortion, good level">Tested</span>' : c.job ? '<span class="pill" title="Still downloading">Loading</span>' : '')) +
      (c.quality >= 8 && !c.error ? '<span class="pill" title="Full bandwidth and a quiet background">HQ</span>' : '') +
      '<button class="btn sm" data-action="clip-use" data-id="' + esc(c.id) + '"' + (c.error || (c.stats && !c.wav) ? ' disabled' : '') + '>' + (f.cue ? 'Use' : 'Add') + '</button></div>').join('') +
    (f.list.length ? '<div class="hint">Free recordings from Freesound, found through Openverse. Ranked by how well they match, then measured for distortion, level and silence. Stored as 24-bit 48 kHz WAV: loudness matched by ear, silence trimmed. <b>' + hkLabel('source') + '</b> plays the next one.</div>' : '');
  if (focused) { const q = $('#clip-query'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}
Object.assign(ACTIONS, {
  'find-clips': el => openFinder(el.dataset.label, el.dataset.kind === 'music' ? 'music' : 'sfx', el.dataset.cue ? el.dataset.label : ''),
  'clip-board-search': () => { const q = $('#clip-q').value.trim(); return q ? openFinder(q, 'sfx', '') : toast('Describe the sound first.'); },
  'clip-search': () => { const q = $('#clip-query').value.trim(); if (!q) return; finder.label = q; finder.noCredit = $('#clip-nocredit').checked; return searchClips(finder); },
  'clip-play': async el => {
    const f = finder, c = f && f.list.find(x => x.id === el.dataset.id);
    if (!c) return;
    Sound.stopAll();
    if (!c.stats) { el.disabled = true; await testClip(c); el.disabled = false; if (finder !== f) return; if (c.error) renderFinder(); }
    if (!c.wav) return toast(c.error || 'This clip is silent.', 'err');
    f.playing = c.id;
    $$('#clip-body .list-row').forEach(r => r.classList.toggle('playing', r.contains($('#clip-body [data-action="clip-play"][data-id="' + CSS.escape(c.id) + '"]'))));
    const url = URL.createObjectURL(new Blob([c.wav], { type: 'audio/wav' }));
    Sound.play({ id: 'clip-test', url }, 20).then(() => URL.revokeObjectURL(url));
  },
  'clip-use': async el => {
    const f = finder, c = f && f.list.find(x => x.id === el.dataset.id);
    if (!c) return;
    el.disabled = true;
    await testClip(c); // a clip further down the list has not been measured yet
    if (!c.wav) { renderFinder(); return toast(c.error || 'This clip is silent.', 'err'); }
    await addClip(c, f.cue || f.label, f.cue, f.proj);
    if (finder === f) closeFinder();
    toast('“' + c.title + '” ' + (f.cue ? 'now plays for “' + f.cue + '”' : 'added to your library') + (c.license === 'by' ? '. Credit the creator when you publish (Copy credits).' : ''), 'ok');
  },
  'find-all-clips': async el => {
    const proj = state.project, todo = silentCues(), missed = [];
    let done = 0, added = 0;
    el.disabled = true;
    for (const c of todo) {
      if (state.project !== proj) break;
      el.innerHTML = '<span class="spinner"></span> ' + (++done) + ' / ' + todo.length;
      let list;
      try { list = await bestClips(c.label, c.kind === 'music' ? 'music' : 'sfx', false, clipApi.wait * 8); } catch (e) { toast(cleanErr(e), 'err'); break; } // offline or busy: the rest would fail too
      const best = list.find(c => c.wav && c.match >= Clips.GOOD); // the best one that has arrived and passed
      if (best) { await addClip(best, c.label, c.label, proj); added++; } else missed.push(c.label);
    }
    renderToolIf('cues');
    if (done) toast(added + (added === 1 ? ' clip' : ' clips') + ' added.' + (missed.length ? ' No close match for: ' + missed.join(', ') + '. Use Find to choose one yourself.' : ' Press play to test them.'), added ? 'ok' : '');
  },
  'copy-credits': () => {
    const list = usedCredits(), o = state.project.origin;
    navigator.clipboard.writeText((o ? 'Script: "' + (o.title || state.project.title) + '"' + (o.author ? ' by ' + o.author : '') + (o.licence ? ', ' + o.licence : '') + (o.url ? ' ' + o.url : '') + (list.length ? '\n' : '') : '') + list.map(s => s.source.credit || '"' + s.source.title + '" by ' + s.source.creator + ', ' + s.source.licenseName + ' ' + s.source.licenseUrl).map((t, i) => t + ' ' + list[i].source.page).join('\n'));
    toast('Credits copied. Paste them into your description.', 'ok');
  },
});
async function generateSound(desc, btn) {
  desc = String(desc || '').trim();
  if (!desc) return toast('Describe the sound first.');
  const m = primaryMember();
  if (!checkReady([m])) return;
  const out = $('#gen-out');
  if (btn) btn.disabled = true;
  if (out) out.innerHTML = '<span class="spinner"></span> ' + esc(pname(m.provider)) + ' is designing “' + esc(desc) + '”…';
  try {
    const p = K.soundRecipePrompt(desc);
    // Stop sequences could cut the JSON, and a fixed seed would make the retry repeat the same garbled answer.
    const ask = () => callAI(m, p.system, p.user, null, null, { temperature: 0.7, maxTokens: 8192, stop: '', seed: null });
    let recipe;
    try { recipe = K.parseSoundRecipe(await ask()); }
    catch { if (out) out.innerHTML = '<span class="spinner"></span> That design came back garbled — asking again…'; recipe = K.parseSoundRecipe(await ask()); } // small models: one retry
    // The description's own words always match, so a cue that asked for this sound finds it.
    recipe.keywords = [...new Set([...desc.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2), ...recipe.keywords])].slice(0, 12);
    Sound.play({ id: 'ai-preview', recipe });
    state.sfxLib = await api.sfxAddGenerated(recipe, desc);
    if (state.view === 'sounds') renderSounds();
    renderToolIf('cues');
    if (out) out.innerHTML = 'Added <b>' + esc(recipe.name) + '</b> to your library · keywords: ' + esc(recipe.keywords.join(', '));
    toast('AI sound “' + recipe.name + '” added to your library', 'ok');
  } catch (e) { if (out) out.textContent = cleanErr(e); toast(cleanErr(e), 'err'); }
  finally { if (btn) btn.disabled = false; }
}
Object.assign(ACTIONS, {
  'deck-next': () => deckNext(), 'deck-source': () => nextSource(), 'deck-replay': () => deckReplay(), 'deck-stop': () => deckStop(),
  'deck-reset': () => deckRestart(),
  'deck-rec': () => {
    if (deck.rec) {
      if (deck.rec.length) { state.project.cueTiming = deck.rec; markDirty(); toast('Saved timing for ' + deck.rec.length + ' cues', 'ok'); }
      deck.rec = null;
    } else { deckStop(); deckRestart(); deck.rec = []; deck.t0 = performance.now(); toast('Recording — press Next (' + (state.settings.hotkeys.next || 'button') + ') on each beat.'); }
    renderDeck();
  },
  'deck-rec-use': () => { const p = state.project; p.cueTimings.push(p.cueTiming); p.cueTiming = p.cueTimings.shift(); markDirty(); renderDeck(); },
  'deck-play-timed': () => {
    deckStop();
    for (const m of state.project.cueTiming || []) deck.timers.push(setTimeout(() => playCueLabel(m.label), Math.max(0, Number(m.t) || 0) * 1000));
    toast('Playing your recorded timing. Stop ends it.');
  },
  'gen-sound': el => generateSound($('#gen-q').value, el),
  'gen-cue': el => generateSound(el.dataset.label, el),
  'hk-global-on': async () => { state.settings.hotkeys.global = true; saveSettings(); renderSettings(); await applyHotkeys(); renderSettings(); },
  'hk-capture': el => { hkCapture = el.dataset.a; el.textContent = 'Press a key… (Esc cancels)'; },
});

// ================= Model Lab =================
const ML = window.ModelLab;
const LAB_PROFILES = { idle: ['Idle (nothing else running)', 0], obs: ['OBS live / streaming', 3], gaming: ['Gaming', 6], custom: ['Custom reserve', null] };
const LAB_DEFAULTS = { profile: { source: 'local', preset: 'idle', reserveGiB: 0, manual: { host: '', totalGiB: 24, freeGiB: 22, ramGiB: 64 } },
  workload: { context: 4096, concurrency: 1 }, route: 'scratch', design: { ...ML.PRESETS.proof }, base: 'Qwen/Qwen2.5-1.5B-Instruct', loraRank: 16, tokenizer: 'new',
  name: 'my-scripty-model', epochs: 3, teacher: { provider: 'anthropic', model: '' }, autoLearn: false, filters: { q: '', fitOnly: false, installedOnly: false } };
function withLabDefaults(s) {
  const d = LAB_DEFAULTS, p = (s && s.profile) || {};
  s = s || {};
  return { ...d, ...s, profile: { ...d.profile, ...p, manual: { ...d.profile.manual, ...(p.manual || {}) } }, workload: { ...d.workload, ...(s.workload || {}) },
    design: { ...d.design, ...(s.design || {}) }, teacher: { ...d.teacher, ...(s.teacher || {}) }, filters: { ...d.filters, ...(s.filters || {}) } };
}
const lab = { hw: null, catalog: null, sources: [], examples: null, loading: false, pull: null };
const saveLab = debounce(() => api.labSet(state.lab), 400);
const fmtParams = n => (n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : Math.max(1, Math.round(n / 1e6)) + 'M');
const gib = x => (Math.round(x * 10) / 10) + ' GiB';
/** The machine the model will run on: this PC's largest NVIDIA GPU, or a manual profile for another machine on the network. */
function labHW() {
  const p = state.lab.profile;
  if (p.source === 'manual') { const m = p.manual; return { totalGiB: Number(m.totalGiB) || 0, freeGiB: Number(m.freeGiB) || 0, budgetGiB: ML.effectiveBudget(m.freeGiB, p.reserveGiB), label: m.host || 'Other machine' }; }
  // ponytail: one GPU (the largest); splitting a model across GPUs depends on the backend, so capacity is never summed.
  const g = lab.hw && [...lab.hw.gpus].sort((a, b) => b.totalGiB - a.totalGiB)[0];
  if (!g) return { totalGiB: 0, freeGiB: 0, budgetGiB: 0, label: lab.hw ? 'No NVIDIA GPU detected' : 'Scanning…' };
  return { totalGiB: g.totalGiB, freeGiB: g.freeGiB, budgetGiB: ML.effectiveBudget(g.freeGiB, p.reserveGiB), label: g.name };
}
const FIT_PILL = { fits: ['Fits', 'ok'], borderline: ['Borderline', 'warn'], incompatible: ['Too large', 'err'], unknown: ['Unknown', ''] };
function fitHtml(est, hw) {
  const f = ML.fitStatus(est.range, hw), [t, c] = FIT_PILL[f.status];
  const range = est.range ? est.range[0] + '–' + est.range[1] + ' GiB' + (f.pct ? ' · ' + f.pct[0] + '–' + f.pct[1] + '% of ' + gib(hw.totalGiB) : '') : 'VRAM unknown';
  const extra = f.headroom ? ' · leaves ' + f.headroom[0] + '–' + f.headroom[1] + ' GiB' : f.shortfall ? ' · short by ' + f.shortfall[0] + '–' + f.shortfall[1] + ' GiB' : '';
  return { status: f.status, html: '<span class="pill ' + c + '" title="' + esc(f.reason) + '">' + t + '</span> <span class="hint">' + esc(range + extra + (est.range && est.confidence === 'rough' ? ' · rough estimate' : est.range ? ' · estimate' : '')) + '</span>' };
}
async function openLab() {
  renderLab();
  api.labHardware().then(h => { lab.hw = h; if (state.view === 'lab') renderLab(); }).catch(() => {}); // free VRAM changes as models load, so re-read on every visit
  if (!lab.catalog && !lab.loading) labRefresh(false);
  if (!lab.examples) { lab.examples = await api.labExamples(); if (state.view === 'lab') renderLab(); }
}
async function labRefresh(withHF) {
  const seq = lab.seq = (lab.seq || 0) + 1; // only the newest refresh may write the catalog
  lab.loading = true; renderLabCatalog();
  try {
    const r = await api.labCatalog(state.lab.filters.q, withHF);
    if (seq !== lab.seq) return;
    const keep = withHF ? [] : (lab.catalog || []).filter(v => v.source === 'huggingface' && !r.items.some(i => i.id === v.id));
    lab.catalog = [...r.items, ...keep];
    lab.sources = [...r.sources, ...(withHF ? [] : lab.sources.filter(s => s.id === 'huggingface'))];
  } catch (e) { if (seq === lab.seq) toast(cleanErr(e), 'err'); } finally { if (seq === lab.seq) { lab.loading = false; if (state.view === 'lab') renderLab(); } }
}
function labInput(el, full) {
  const keys = el.dataset.lab.split('.');
  const v = el.type === 'checkbox' ? el.checked : el.dataset.type === 'number' ? Number(el.value) : el.value;
  let o = state.lab;
  for (const k of keys.slice(0, -1)) o = o[k];
  o[keys[keys.length - 1]] = v;
  if (el.dataset.lab === 'profile.preset' && LAB_PROFILES[v] && LAB_PROFILES[v][1] != null) state.lab.profile.reserveGiB = LAB_PROFILES[v][1];
  saveLab();
  if (full) renderLab(); else renderLabLive();
}
function renderLabLive() { renderLabBudget(); renderLabCatalog(); renderLabDesignOut(); }

function renderLab() {
  if (!$('#lab-body')) return;
  const L = state.lab, p = L.profile, w = L.workload, hw = lab.hw;
  const num = (k, label, attrs) => '<div class="field"><label>' + label + '</label><input class="input" type="number" data-lab="' + k + '" data-type="number" ' + (attrs || '') + ' value="' + esc(k.split('.').reduce((o, x) => o[x], L)) + '"></div>';
  const local = !hw ? '<div class="hint"><span class="spinner"></span> Scanning this PC…</div>'
    : (hw.gpus.length ? hw.gpus.map(g => '<div class="list-row"><div class="meta"><b>' + esc(g.name) + '</b><span>' + gib(g.totalGiB) + ' VRAM · ' + gib(g.freeGiB) + ' free now · driver ' + esc(g.driver) + '</span></div></div>').join('')
      : '<div class="advice"><div class="warn">No NVIDIA GPU found (or nvidia-smi is unavailable). Models can still run on the CPU in Ollama, slowly. Using an AMD/Intel GPU or another machine? Choose "Another machine" and enter its memory.</div></div>') +
      '<div class="hint">' + esc(hw.cpu) + ' · ' + hw.cores + ' threads · ' + gib(hw.ramGiB) + ' RAM' + (hw.diskFreeGiB != null ? ' · ' + gib(hw.diskFreeGiB) + ' disk free' : '') + ' · read ' + timeAgo(hw.at) + '</div>' +
      '<button class="btn sm ghost" data-action="lab-rescan">' + ic('refresh') + 'Re-scan</button>';
  const manual = '<div class="field"><label>Machine name</label><input class="input" data-lab="profile.manual.host" placeholder="e.g. Studio PC (RTX 4090)" value="' + esc(p.manual.host) + '"></div>' +
    '<div class="lab-arch">' + num('profile.manual.totalGiB', 'GPU memory (GiB)', 'min="0" step="1"') + num('profile.manual.freeGiB', 'Free GPU memory', 'min="0" step="0.5"') + num('profile.manual.ramGiB', 'System RAM (GiB)', 'min="0"') + '</div>' +
    '<div class="hint">To list and run that machine\'s models, point Ollama at it on the AI page → Ollama → Server URL (for example <code>http://192.168.1.20:11434/v1</code>), then press Installed below.</div>';
  const teachers = Object.values(state.providers).filter(x => !x.local && !x.plan && x.id !== 'custom');
  $('#lab-body').innerHTML =
    '<div class="card"><h3>' + ic('monitor') + 'Your machine</h3>' +
      '<div class="seg full">' + [['local', 'This PC'], ['manual', 'Another machine']].map(([k, l]) => '<button data-action="lab-source" data-v="' + k + '" class="' + (p.source === k ? 'active' : '') + '">' + l + '</button>').join('') + '</div>' +
      (p.source === 'local' ? local : manual) +
      '<div class="two"><div class="field"><label>While it runs</label><select class="input" data-lab="profile.preset">' + Object.entries(LAB_PROFILES).map(([k, [l]]) => '<option value="' + k + '"' + (p.preset === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div>' +
        num('profile.reserveGiB', 'Keep free for other apps (GiB)', 'min="0" step="0.5"') + '</div>' +
      '<div class="two"><div class="field"><label>Context length</label><select class="input" data-lab="workload.context" data-type="number">' + [2048, 4096, 8192, 16384, 32768].map(n => '<option value="' + n + '"' + (w.context === n ? ' selected' : '') + '>' + n.toLocaleString() + ' tokens</option>').join('') + '</select></div>' +
        num('workload.concurrency', 'Simultaneous requests', 'min="1" max="8"') + '</div>' +
      '<div class="advice" id="lab-budget"></div></div>' +
    '<div class="card"><h3>' + ic('bulb') + 'Learning</h3>' +
      '<div class="switch-row"><div><div>Learn from results I accept</div><div class="hint">Each AI result you use in the editor is saved as a training example, prompt and answer. Examples stay on this PC.</div></div>' +
        '<label class="switch"><input type="checkbox" data-lab="autoLearn"' + (L.autoLearn ? ' checked' : '') + '><span></span></label></div>' +
      '<div class="field"><label>Premium teacher</label><div class="row gap"><select class="input" data-lab="teacher.provider" style="max-width:170px">' + teachers.map(t => '<option value="' + t.id + '"' + (L.teacher.provider === t.id ? ' selected' : '') + '>' + esc(t.label) + (t.ready ? '' : ' (no key)') + '</option>').join('') + '</select>' +
        '<input class="input" data-lab="teacher.model" list="dl-' + esc(L.teacher.provider) + '" placeholder="' + esc(defModel(L.teacher.provider) || 'default model') + '" value="' + esc(L.teacher.model) + '" spellcheck="false"></div>' +
        '<div class="hint">The teacher writes its best answer for each saved prompt, and your model trains on those answers (distillation). Calls use that provider\'s API credit.</div></div>' +
      '<div class="row gap"><button class="btn sm primary" data-action="lab-distill">' + ic('sparkles') + 'Improve 10 with teacher</button><button class="btn sm ghost" data-action="lab-clear-examples">' + ic('trash') + 'Clear all</button></div>' +
      '<div id="lab-examples"></div></div>' +
    '<div class="card wide"><h3>' + ic('search') + 'Model catalog</h3>' +
      '<div class="row gap"><input class="input" id="lab-q" data-lab="filters.q" placeholder="Search name, family, task, quant… e.g. qwen coder q4" value="' + esc(L.filters.q) + '" spellcheck="false">' +
        '<button class="btn sm" data-action="lab-refresh">' + ic('refresh') + 'Installed</button><button class="btn sm" data-action="lab-hf">' + ic('globe') + 'Search Hugging Face</button></div>' +
      '<div class="row gap"><label class="mini"><input type="checkbox" data-lab="filters.fitOnly"' + (L.filters.fitOnly ? ' checked' : '') + '> Fits my hardware</label>' +
        '<label class="mini"><input type="checkbox" data-lab="filters.installedOnly"' + (L.filters.installedOnly ? ' checked' : '') + '> Installed</label><span class="hint" id="lab-sources"></span></div>' +
      '<div id="lab-pull"></div><div id="lab-cat-list"></div></div>' +
    '<div class="card wide"><h3>' + ic('wand') + 'Design your model</h3>' +
      '<div class="seg full">' + [['scratch', 'Create from scratch'], ['lora', 'Fine-tune an existing model']].map(([k, l]) => '<button data-action="lab-route" data-v="' + k + '" class="' + (L.route === k ? 'active' : '') + '">' + l + '</button>').join('') + '</div>' +
      (L.route === 'scratch'
        ? '<div class="field"><label>Start from a preset</label><div class="seg wrap">' + Object.entries(ML.PRESETS).map(([k, x]) => '<button data-action="lab-preset" data-v="' + k + '">' + esc(x.label) + '</button>').join('') + '</div></div>' +
          '<div class="lab-arch">' + [['vocab', 'Vocabulary'], ['layers', 'Layers'], ['hidden', 'Hidden width'], ['mlp', 'MLP width'], ['heads', 'Attention heads'], ['kvHeads', 'KV heads'], ['context', 'Context (tokens)']]
            .map(([k, l]) => num('design.' + k, l, 'min="1" step="1"')).join('') +
          '<div class="field"><label>Tokenizer</label><input class="input" data-lab="tokenizer" value="' + esc(L.tokenizer) + '" placeholder="new" spellcheck="false" title="new = train a fresh tokenizer on your examples, or a Hugging Face id to reuse one"></div></div>' +
          '<label class="mini"><input type="checkbox" data-lab="design.tied"' + (L.design.tied ? ' checked' : '') + '> Tie input and output embeddings (fewer parameters)</label>'
        : '<div class="field"><label>Base model (Hugging Face id)</label><input class="input" data-lab="base" value="' + esc(L.base) + '" spellcheck="false" placeholder="Qwen/Qwen2.5-1.5B-Instruct">' +
            '<div class="hint">The original safetensors repo, not a -GGUF repo: GGUF files can be run but not trained.</div></div>' +
          '<div class="two"><div class="field"><label>LoRA rank</label><select class="input" data-lab="loraRank" data-type="number">' + [8, 16, 32, 64].map(n => '<option' + (L.loraRank === n ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div><div></div></div>') +
      '<div class="two">' + '<div class="field"><label>Model name</label><input class="input" data-lab="name" value="' + esc(L.name) + '" spellcheck="false"></div>' + num('epochs', 'Epochs', 'min="1" max="50"') + '</div>' +
      '<div class="advice" id="lab-design-out"></div>' +
      '<div class="row gap"><button class="btn primary" data-action="lab-export">' + ic('download') + 'Export training kit</button>' +
        '<span class="hint">Trains on this PC (or copy the folder to your GPU machine), converts to GGUF, quantizes and registers it with Ollama as <code>scripty-' + esc(ML.safeName(L.name)) + '</code>.</span></div></div>';
  renderLabLive(); renderLabExamples(); renderLabPull();
}
function renderLabBudget() {
  const el = $('#lab-budget');
  if (!el) return;
  const hw = labHW(), p = state.lab.profile, w = state.lab.workload;
  el.innerHTML = hw.totalGiB
    ? '<div class="ok">Budget for models: <b>' + gib(hw.budgetGiB) + '</b> = ' + gib(hw.freeGiB) + ' free − ' + gib(Number(p.reserveGiB) || 0) + ' reserved, on ' + esc(hw.label) + ' (' + gib(hw.totalGiB) + ' total). Workload: ' + (Number(w.context) || 0).toLocaleString() + ' tokens × ' + (Number(w.concurrency) || 1) + '.</div>'
    : '<div class="warn">' + esc(hw.label) + '. Fit checks show “Unknown” until GPU memory is known.</div>';
}
function renderLabCatalog() {
  const el = $('#lab-cat-list');
  if (!el) return;
  const L = state.lab, hw = labHW();
  if (lab.loading && !lab.catalog) { el.innerHTML = '<div class="hint"><span class="spinner"></span> Reading the catalog…</div>'; return; }
  $('#lab-sources').textContent = (lab.loading ? 'Refreshing… ' : '') + lab.sources.map(s => s.label + ': ' + (s.ok ? s.count + (s.partial ? ' top results' : ' models') + ' · ' + timeAgo(s.at) : s.error)).join(' · ');
  if (!lab.catalog) { el.innerHTML = '<div class="hint">Press Installed to list your Ollama models, or search Hugging Face.</div>'; return; }
  const rows = ML.searchCatalog(lab.catalog, L.filters.q).map(v => ({ v, fit: fitHtml(ML.estimateVram(v, L.workload), hw) }))
    .filter(x => (!L.filters.fitOnly || x.fit.status === 'fits') && (!L.filters.installedOnly || x.v.installed));
  el.innerHTML = rows.length ? rows.slice(0, 150).map(({ v, fit }) => '<div class="list-row"><div class="meta"><b>' + esc(v.name) + (v.installed ? ' <span class="pill ok">Installed</span>' : '') + '</b>' +
    '<span>' + esc([v.publisher, v.family, v.quant ? v.quant + (v.quantAssumed ? ' (typical)' : '') : '', v.params ? fmtParams(v.params) + ' params' : '', v.context ? v.context.toLocaleString() + ' ctx' : '',
      v.task, v.downloads ? v.downloads.toLocaleString() + ' downloads' : ''].filter(Boolean).join(' · ')) + '</span><div class="lab-fit">' + fit.html + '</div></div>' +
    (v.installed ? '<button class="btn sm primary" data-action="lab-use" data-name="' + esc(v.name) + '" data-fit="' + fit.status + '">' + ic('check') + 'Use</button>'
      : '<button class="btn sm" data-action="lab-pull" data-name="' + esc('hf.co/' + v.name) + '">' + ic('download') + 'Install</button><button class="icon-btn" data-action="open-url" data-url="' + esc(v.url) + '" title="Model card">' + ic('external') + '</button>') + '</div>').join('')
    : '<div class="hint">No models match.' + (L.filters.fitOnly ? ' <button class="btn sm ghost" data-action="lab-clear-fit">Show all matches</button>' : '') + '</div>';
}
function renderLabDesignOut() {
  const el = $('#lab-design-out');
  if (!el) return;
  const L = state.lab, hw = labHW(), out = [];
  const line = (label, f) => '<div class="' + (f.status === 'fits' ? 'ok' : f.status === 'unknown' ? '' : 'warn') + '">' + label + ': ' + f.html + '</div>';
  if (L.route === 'scratch') {
    const d = L.design, errs = ML.validateArch(d);
    if (errs.length) errs.forEach(e => out.push('<div class="warn">' + esc(e) + '</div>'));
    else {
      const n = ML.paramCount(d), arch = ML.archOf(d);
      out.push('<div class="ok"><b>' + n.toLocaleString() + '</b> parameters (' + fmtParams(n) + '), random initial weights, ' + (d.tied ? 'tied' : 'separate') + ' embeddings.</div>');
      out.push(line('Training it (full, AdamW)', fitHtml(ML.trainMemory({ mode: 'scratch', params: n, arch, seq: d.context, microbatch: 2 }), hw)));
      out.push(line('Running it (Q4_K_M)', fitHtml(ML.estimateVram({ params: n, quant: 'Q4_K_M', arch }, { context: d.context, concurrency: L.workload.concurrency }), hw)));
      if (n > 3e8) out.push('<div class="warn">A from-scratch model this size needs billions of training tokens to write well. With a few hundred examples, fine-tuning an existing model works far better.</div>');
    }
  } else {
    const params = ML.parseParams(L.base);
    if (!/^[\w.-]+\/[\w.-]+$/.test(L.base || '')) out.push('<div class="warn">Enter a Hugging Face id like Qwen/Qwen2.5-1.5B-Instruct.</div>');
    else if (!params) out.push('<div>The size isn\'t in the name, so memory can\'t be estimated. Check nvidia-smi during the first training steps.</div>');
    else {
      out.push(line('Training it (QLoRA, 4-bit)', fitHtml(ML.trainMemory({ mode: 'lora', params, seq: 1024 }), hw)));
      out.push(line('Running it (Q4_K_M)', fitHtml(ML.estimateVram({ params, quant: 'Q4_K_M' }, L.workload), hw)));
    }
  }
  const ex = lab.examples || [];
  out.push('<div>Training data: ' + ex.length + ' examples' + (ex.length ? ', ' + ex.filter(e => e.teacher).length + ' improved by a teacher' : '') + '. ' + (ex.length < 50 ? 'Aim for 200+ before training.' : '') + '</div>');
  el.innerHTML = out.join('');
}
function renderLabExamples() {
  const el = $('#lab-examples');
  if (!el) return;
  const ex = lab.examples || [];
  el.innerHTML = '<div class="hint">' + ex.length + ' examples · ' + ex.filter(e => e.teacher).length + ' improved by a teacher</div>' +
    ex.slice(-25).reverse().map(e => '<div class="list-row"><div class="meta"><b>' + esc(e.label || 'Example') + '</b><span>' + esc(pname(e.provider) + (e.model ? ' · ' + e.model : '') + ' · ' + timeAgo(e.createdAt)) +
      (e.teacher ? ' · <span style="color:var(--ok)">teacher: ' + esc(e.teacherModel) + '</span>' : '') + '</span></div>' +
      '<button class="icon-btn" data-action="lab-rm-example" data-id="' + esc(e.id) + '" title="Remove">' + ic('trash') + '</button></div>').join('');
}
function renderLabPull() {
  const el = $('#lab-pull');
  if (!el) return;
  const p = lab.pull;
  el.innerHTML = p ? '<div class="list-row"><div class="meta"><b>Installing ' + esc(p.name) + '</b><span>' + esc(p.status || '') + (p.pct ? ' · ' + p.pct + '%' : '') + '</span><div class="lab-bar"><i style="width:' + (p.pct || 0) + '%"></i></div></div>' +
    '<button class="btn sm ghost" data-action="lab-cancel-pull">' + ic('x') + 'Cancel</button></div>' : '';
}
const lanePrompts = new Map(); // laneId -> prompt; session-only so saved projects never grow
function learn(r, lane) {
  const p = lanePrompts.get(lane.id);
  if (!p || !lane.text || fromPlan(r)) return false;
  api.labAddExample({ system: p.system, user: p.user, output: cleanOutput(lane.text), label: r.title, provider: lane.provider, model: lane.model })
    .then(ex => { if (ex && lab.examples) lab.examples.push(ex); }).catch(() => {});
  return true;
}
Object.assign(ACTIONS, {
  'lab-rescan': async () => { lab.hw = null; renderLab(); lab.hw = await api.labHardware(); renderLab(); },
  'lab-source': el => { state.lab.profile.source = el.dataset.v; saveLab(); renderLab(); },
  'lab-route': el => { state.lab.route = el.dataset.v; saveLab(); renderLab(); },
  'lab-preset': el => { state.lab.design = { ...ML.PRESETS[el.dataset.v] }; saveLab(); renderLab(); },
  'lab-refresh': () => labRefresh(false),
  'lab-hf': () => labRefresh(true),
  'lab-clear-fit': () => { state.lab.filters.fitOnly = false; saveLab(); renderLab(); },
  'lab-use': async el => {
    const name = el.dataset.name;
    state.providers.ollama = { ...state.providers.ollama, ...(await api.setProvider('ollama', { model: name, enabled: true })) };
    state.given = null; state.settings.engine.mode = 'single'; state.settings.engine.single = { provider: 'ollama', model: name };
    saveSettings(); renderBrief(); renderDatalists();
    toast('Scripty now writes with ' + name + (el.dataset.fit === 'incompatible' ? ' — it may not fit your GPU, so expect slow CPU offload.' : '.'), el.dataset.fit === 'incompatible' ? 'err' : 'ok');
  },
  'lab-pull': async el => {
    if (lab.pull) return toast('One download at a time.');
    const name = el.dataset.name;
    lab.pull = { name, status: 'starting', pct: 0 }; renderLabPull();
    try { if (await api.labPull(name)) { toast(name + ' installed', 'ok'); await labRefresh(false); } }
    catch (e) { toast(cleanErr(e), 'err'); } finally { lab.pull = null; renderLabPull(); }
  },
  'lab-cancel-pull': () => { if (lab.pull) api.labCancelPull(lab.pull.name); },
  'lab-export': async el => {
    const L = state.lab;
    el.disabled = true;
    try {
      const r = await api.labExportKit({ route: L.route, design: L.design, base: L.base, loraRank: L.loraRank, tokenizer: String(L.tokenizer || '').trim() || 'new', name: L.name, epochs: L.epochs, context: L.workload.context });
      toast('Training kit ready: ' + r.train + ' training + ' + r.eval + ' held-out examples (dataset ' + r.hash + '). Run run.ps1 in the folder.', 'ok', { label: 'Open folder', fn: () => api.reveal(r.dir) });
    } finally { el.disabled = false; }
  },
  'lab-distill': async el => {
    const t = state.lab.teacher, p = state.providers[t.provider];
    if (!p || !p.ready || p.plan) return toast('Pick a premium teacher that has an API key (AI page).', 'err', { label: 'Set up', fn: () => setView('providers') });
    lab.examples = await api.labExamples();
    const todo = lab.examples.filter(e => !e.teacher).slice(0, 10);
    if (!todo.length) return toast(lab.examples.length ? 'Every example already has a teacher answer.' : 'No examples yet. Turn on learning or press Teach on an AI result.');
    el.disabled = true;
    let done = 0;
    try {
      for (const e of todo) {
        el.innerHTML = '<span class="spinner"></span> Teacher ' + (done + 1) + ' / ' + todo.length;
        const text = await callAI({ provider: t.provider, model: t.model || '' }, e.system, e.user, null, null, { temperature: 0.4 }).catch(err => { if (!err.reasoning) throw err; toast(cleanErr(err), 'err'); return ''; });
        if (text.trim()) { await api.labPatchExample(e.id, { teacher: cleanOutput(text), teacherModel: pname(t.provider) + ' · ' + (t.model || defModel(t.provider)) }); done++; }
      }
      toast(done + ' examples improved by ' + pname(t.provider), 'ok');
    } finally { lab.examples = await api.labExamples(); if (state.view === 'lab') renderLab(); }
  },
  'lab-rm-example': async el => { await api.labRemoveExample(el.dataset.id); lab.examples = lab.examples.filter(e => e.id !== el.dataset.id); renderLabExamples(); renderLabDesignOut(); },
  'lab-clear-examples': async () => {
    if (!(await confirmModal('Delete all ' + (lab.examples || []).length + ' training examples?', 'Delete'))) return;
    await api.labRemoveExample('*'); lab.examples = []; renderLab();
  },
  'lane-teach': el => {
    const r = state.project.runs.find(x => x.id === el.dataset.run), l = findLane(el);
    if (r && l && learn(r, l)) toast('Saved as a training example', 'ok', { label: 'Model Lab', fn: () => setView('lab') });
  },
});

// ================= remote link =================
let lastRemoteJSON = '', remoteTick = 0;
async function refreshRemoteStatus() {
  try { state.remote = await api.remoteStatus(); } catch { return; }
  $('#remote-dot').classList.toggle('hidden', !state.remote.running);
  if (state.view === 'remote') renderRemote();
}
async function refreshRemoteProjects() {
  state.remoteProjects = (await api.listProjects()).slice(0, 60).map(p => ({ id: p.id, title: p.title, type: K.typeOf(p.type).label, words: p.words, updatedAt: p.updatedAt }));
}
const verName = code => Math.floor(code / 10000) + '.' + Math.floor(code / 100) % 100 + '.' + code % 100; // 10203 -> 1.2.3
function renderRemote() {
  const r = state.remote || {}, port = r.configuredPort || 47830, on = !!r.running; // show what is actually listening
  const qi = Math.min(state.remoteQr || 0, Math.max(0, (r.nets || []).length - 1));
  $('#remote-body').innerHTML = '<div class="remote-grid"><div class="card remote-main">' +
    '<div class="switch-row"><div><b>Remote Link</b><div class="hint">' + (on ? 'On · port ' + r.port + ' · ' + r.clients + ' device' + (r.clients === 1 ? '' : 's') + ' connected now'
      : r.enabled ? 'Could not start.' : 'Off — nothing on this PC is reachable from other devices.') + '</div></div>' +
    '<label class="switch"><input type="checkbox" id="remote-on"' + (r.enabled || on ? ' checked' : '') + '><span></span></label></div>' +
    (r.error ? '<div class="advice"><div class="warn">' + esc(r.error) + '</div></div>' : '') +
    (on && r.locked ? '<div class="advice"><div class="warn">Pairing is locked after too many wrong codes.</div></div><button class="btn sm" data-action="remote-newcode">' + ic('refresh') + 'New code</button>' : '') +
    (on && !r.locked ? '<div class="pair">' + ((r.qrs || [])[qi] ? '<img class="qr" src="' + r.qrs[qi] + '" alt="Pairing QR code">' : '') +
      '<div class="pair-info"><div class="lbl">Scan with your phone camera, or open an address below and type the code</div>' +
      '<div class="pair-code">' + esc(String(r.code).slice(0, 3) + ' ' + String(r.code).slice(3)) + '</div>' +
      (r.nets || []).map((n, i) => '<div class="url-row' + (i === qi ? ' sel' : '') + '"><button class="url-pick" data-action="remote-qr" data-i="' + i + '" title="Show the QR code for this address">' +
        '<code>' + esc(n.url) + '</code><small>' + esc(n.name) + (i === qi ? ' · in QR' : '') + '</small></button>' +
        '<button class="icon-btn" data-action="copy-text" data-v="' + esc(n.url) + '" title="Copy">' + ic('copy') + '</button></div>').join('') +
      ((r.nets || []).length > 1 ? '<div class="hint">Phone can’t connect? Tap a different address to switch the QR code.</div>' : '') +
      (r.urls && r.urls.length ? '' : '<div class="hint">No network connection found.</div>') +
      '<div class="hint">Each code and QR link works once and expires after 10 minutes.</div><button class="btn sm ghost" data-action="remote-newcode">' + ic('refresh') + 'New code</button></div></div>' : '') +
    '</div><div class="card"><h3>' + ic('phone') + 'Linked devices</h3>' +
    ((r.devices || []).length ? r.devices.map(d => {
      const online = (r.online || []).includes(d.id), latest = r.apkVersion;
      const app = d.appVersion ? 'Android app ' + verName(d.appVersion) : 'browser';
      const outdated = d.appVersion && latest && d.appVersion < latest.versionCode;
      return '<div class="list-row"><div class="meta"><b>' + esc(d.name) + ' <span class="pill ' + (online ? 'ok' : '') + '">' + (online ? 'Online' : 'Offline') + '</span></b>' +
        '<span>' + esc(app) + (outdated ? ' · <b style="color:var(--warn)">update ' + esc(latest.versionName) + ' available</b>' : d.appVersion && latest ? ' · up to date' : '') + ' · last seen ' + timeAgo(d.lastSeen) + '</span></div>' +
        (outdated ? '<button class="btn sm primary" data-action="remote-update" data-id="' + esc(d.id) + '" data-name="' + esc(d.name) + '"' + (online ? '' : ' disabled title="Open Scripty Remote on the phone first"') + '>Update app</button>' : '') +
        '<button class="btn sm danger" data-action="remote-revoke" data-id="' + esc(d.id) + '">Unlink</button></div>';
    }).join('') : '<div class="hint">No devices linked yet.</div>') +
    '<div class="field" style="margin-top:10px"><label>Port</label><div class="row gap"><input class="input" id="remote-port" type="number" min="1024" max="65535" value="' + port + '" style="max-width:130px"><button class="btn sm" data-action="remote-port">Apply</button></div></div></div>' +
    '<div class="card"><h3>' + ic('phone') + 'Android app</h3>' +
      (r.apk ? (on ? '<div class="pair">' + ((r.apkQrs || [])[qi] ? '<img class="qr small" src="' + r.apkQrs[qi] + '" alt="Android app download QR code">' : '') +
          '<div class="pair-info hint remote-help"><p><b>1.</b> Scan this with your Android phone to download <b>Scripty Remote</b>, or open <code>' + esc(((r.nets || [])[qi] || {}).url || '') + 'scripty-remote.apk</code>.</p>' +
          '<p><b>2.</b> Open the download. If Android asks, allow installing apps from your browser.</p>' +
          '<p><b>3.</b> Open Scripty Remote and type this PC’s address, or scan the pairing QR above with your camera and choose <i>Open with Scripty Remote</i>.</p></div></div>'
        : '<div class="hint">Switch on Remote Link to show the download QR code for your phone.</div>')
        : '<div class="hint">The Android app isn’t bundled in this build yet. Build it with <code>npm run android</code>, then <code>npm run dist</code>. Until then, the remote works in your phone’s browser.</div>') +
    '</div>' +
    '<div class="card"><h3>' + ic('globe') + 'Use it from anywhere</h3><div class="hint remote-help">' +
      '<p><b>Same Wi-Fi:</b> works right away. The first time, let Scripty through Windows Firewall on <i>Private</i> networks.</p>' +
      '<p><b>Away from home:</b> install the free <b>Tailscale</b> app on this PC and on your phone and sign in to both. Then open <code>http://&lt;this PC’s Tailscale name&gt;:' + port + '/</code> on the phone and link with a code. Everything travels inside your own encrypted network.</p>' +
      '<p><b>Keep it private:</b> don’t port-forward this to the public internet. The link is built for trusted networks.</p>' +
      '<p><b>Install like an app:</b> after linking, choose “Add to Home Screen” in your phone’s browser.</p></div></div></div>';
}
function remoteSnapshot() {
  const a = state.analysis, b = brief(), seen = new Set();
  const live = state.project.runs.filter(r => state.liveRuns.has(r.id)).flatMap(r => r.lanes.filter(l => l.status === 'running'))[0];
  const tool = state.project.runs.find(r => r.kind === 'tool' && r.status === 'done');
  const toolLane = tool && tool.lanes.find(l => l.status === 'done');
  return {
    title: state.project.title, projectId: state.project.id, type: K.typeOf(b.type).label, content: editor().value.slice(0, 80000),
    words: a.words, seconds: a.seconds, target: targetPlan().seconds, editorMode: state.editorMode,
    cues: a.cues.filter(c => c.kind !== 'pause' && !seen.has(c.label.toLowerCase()) && seen.add(c.label.toLowerCase()))
      .map(c => { const m = cueMatch(c.label); return { label: c.label, kind: c.kind, match: m ? m.name : null }; }),
    library: state.sfxLib.map(s => ({ id: s.id, name: s.name })),
    reading: state.reading || !!reader.token, readingNow: state.reading || reader.token ? state.readingNow || '' : '',
    prompter: { open: !$('#prompter').classList.contains('hidden'), playing: pr.playing, speed: Number($('#pr-speed').value) },
    generating: !!state.genRun, busy: state.liveRuns.size > 0,
    live: live ? { name: live.name, words: K.countWords(live.text), tail: live.text.slice(-1500) } : null,
    toolResult: toolLane ? { title: tool.title, text: toolLane.text.slice(0, 6000) } : null,
    engine: engineNow().mode === 'room' ? 'Writers\' Room · ' + STRATEGIES[engineNow().strategy][0] : pname(engineNow().single.provider),
    projects: state.remoteProjects || [],
    assist: Object.entries(K.ASSIST_ACTIONS).map(([k, x]) => ({ k, label: x.label })),
    tools: Object.entries(K.TOOL_ACTIONS).filter(([k]) => k !== 'ideas').map(([k, x]) => ({ k, label: x.label })),
    types: Object.entries(K.SCRIPT_TYPES).map(([k, t]) => ({ k, label: t.label })),
  };
}
function pushRemote() {
  if (!state.remote || !state.remote.running || !state.project) return;
  if (++remoteTick % 40 === 0) refreshRemoteProjects();
  const s = remoteSnapshot(), j = JSON.stringify(s);
  if (j !== lastRemoteJSON) { lastRemoteJSON = j; api.sendRemoteState(s); }
}
/** Commands from linked devices. main.js only forwards allow-listed types with sanitized fields. */
function handleRemote(c) {
  const studio = () => { if (state.view !== 'studio') setView('studio'); };
  const quiet = ['play-sound', 'play-cue', 'stop-sounds', 'next-sound', 'replay-sound', 'prompter-speed', 'prompter-scroll'];
  switch (c.type) {
    case 'generate': studio(); if (!state.genRun) generate(); break;
    case 'stop-generate': if (state.genRun) cancelRun(state.genRun); else for (const r of state.project.runs) if (state.liveRuns.has(r.id)) cancelRun(r); break;
    case 'play-sound': { const s = state.sfxLib.find(x => x.id === c.id) || K.BUILTIN_SOUNDS.find(x => x.id === c.id); if (s) Sound.play(s); break; }
    case 'play-cue': if (c.label) playCueLabel(c.label); break;
    case 'stop-sounds': deckStop(); break;
    case 'read': studio(); stopRead(); setEditorMode('perform'); tableRead(Math.max(0, Number(c.from) || 0)); break;
    case 'read-stop': stopRead(); break;
    case 'prompter-open': openPrompter(); break;
    case 'prompter-toggle': if ($('#prompter').classList.contains('hidden')) openPrompter(); if (!$('#prompter').classList.contains('hidden')) prompterToggle(); break;
    case 'prompter-close': closePrompter(); break;
    case 'prompter-speed': { const s = $('#pr-speed'); s.value = Math.max(5, Math.min(200, Number(s.value) + (Number(c.delta) || 0))); break; }
    case 'prompter-scroll': { const sc = $('#prompter-scroll'); sc.scrollTop += Number(c.delta) || 0; pr.pos = sc.scrollTop; break; }
    case 'assist': { const a = Object.hasOwn(K.ASSIST_ACTIONS, c.k || '') && K.ASSIST_ACTIONS[c.k]; if (a) { studio(); assist(a.prompt, a.label); } break; }
    case 'assist-custom': if (c.text && c.text.trim()) { studio(); assist(c.text.slice(0, 2000), 'Remote edit'); } break;
    case 'tool': if (Object.hasOwn(K.TOOL_ACTIONS, c.k || '')) runTool(c.k); break;
    case 'open-project': if (/^[\w-]{6,64}$/.test(c.id || '')) openProject(c.id); break;
    case 'new-project': newScript(Object.hasOwn(K.SCRIPT_TYPES, c.k || '') ? c.k : undefined); break;
    case 'editor-mode': studio(); setEditorMode(c.mode === 'perform' ? 'perform' : 'edit'); break;
    case 'insert-cue': if (c.label) { studio(); insertSnippet('[SFX: ' + c.label.replace(/[[\]\r\n]/g, '').slice(0, 80) + ']'); } break;
    case 'snapshot': ACTIONS.snapshot(); break;
    case 'next-sound': deckNext(); break;
    case 'replay-sound': deckReplay(); break;
    default: return;
  }
  if (!quiet.includes(c.type)) toast('Remote: ' + c.type.replace(/-/g, ' '));
}

// ================= boot =================
function renderAll() {
  $('#project-title').value = state.project.title;
  renderTitleBadge();
  renderDatalists();
  renderBrief();
  refreshAnalysis();
  setEditorMode(state.editorMode);
  renderTool();
  updateGhost();
}
async function init() {
  hydrateIcons(document);
  const cfg = await api.getConfig();
  state.settings = withDefaults(cfg.settings);
  state.providers = cfg.providers;
  state.given = cfg.writer;
  state.info = await api.info();
  state.lab = withLabDefaults(await api.labGet());
  api.onLab(d => { if (lab.pull && d.name === lab.pull.name) { lab.pull.status = d.status; if (d.total) lab.pull.pct = Math.round(100 * (d.completed || 0) / d.total); renderLabPull(); } });
  state.sfxLib = await api.sfxList();
  let p = null;
  if (state.settings.lastProjectId) p = await api.loadProject(state.settings.lastProjectId).catch(() => null);
  if (!p) { const list = await api.listProjects(); if (list[0]) p = await api.loadProject(list[0].id); }
  state.project = normalizeProject(p || welcomeProject());
  state.settings.lastProjectId = state.project.id;
  editor().value = state.project.content;
  applySettings();
  bindEvents();
  renderAll();
  await saveNow();
  api.onHotkey(runHotkey);
  startVoices().catch(() => {});
  startAiApps().catch(() => {});
  startPlan().catch(() => {});
  startFollow().catch(() => {});
  startTakes().catch(() => {});
  startRouting().catch(e => toast('Sound routing: ' + cleanErr(e), 'err'));
  applyHotkeys().catch(() => {});
  api.onRemoteCommand(cmd => { try { handleRemote(cmd); } catch (e) { toast(cleanErr(e), 'err'); } });
  optimizeLibrary();
  await refreshRemoteProjects();
  await refreshRemoteStatus();
  setInterval(pushRemote, 500);
  setInterval(() => { if (state.view === 'remote') refreshRemoteStatus(); }, 3000);
}

// Hooks used by the --smoke self-check and screenshot run.
window.__scripty = {
  /** Asked when the window is closed: false while something written here is not in its file. */
  async flush() { await api.setSettings(state.settings).catch(() => {}); return saveAll(); },
  async selfTest() {
    const errs = [];
    const ok = (c, m) => { if (!c) errs.push(m); };
    for (let i = 0; i < 50 && !state.project; i++) await sleep(100);
    ok(state.project, 'project loaded');
    const given = state.given; state.given = null; renderBrief(); // only for writerCheck: the rest runs on the own choice
    ok(Sound.selfTest() === K.BUILTIN_SOUNDS.length, 'one synth recipe per built-in sound');
    for (const s of K.BUILTIN_SOUNDS) ok(Sound.has(s.id), 'recipe for ' + s.id);
    ok(state.analysis.words > 0 && Object.keys(state.analysis.speakers).length === 2, 'welcome script analysed');
    setEditorMode('perform');
    ok($$('#perform .cue.sfx').length >= 4 && !$$('#perform .cue.nomatch').length, 'perform view renders matched SFX chips');
    ok(state.readSeq.some(x => x.type === 'speech') && state.readSeq.some(x => x.type === 'pause'), 'read sequence has speech and pauses');
    setEditorMode('edit');
    for (const t of ['assist', 'length', 'cues', 'history', 'runs']) setTool(t);
    for (const v of ['projects', 'sounds', 'providers', 'settings', 'lab', 'studio']) await setView(v);
    ok($$('#provider-grid .pv').length === Object.keys(state.providers).length, 'provider cards');
    await setView('lab');
    ok($('#lab-design-out').textContent.includes(ML.paramCount(ML.PRESETS.proof).toLocaleString()), 'model lab shows the scratch parameter count');
    state.lab.profile = { ...state.lab.profile, source: 'manual', reserveGiB: 3, manual: { host: 'Test rig', totalGiB: 24, freeGiB: 18, ramGiB: 64 } };
    renderLab();
    ok(/15 GiB/.test($('#lab-budget').textContent), 'manual profile budget = free − reserve');
    lab.catalog = [ML.variantFromHF({ id: 'test/Tiny-1B-GGUF', gguf: { total: 1e9 } }), ML.variantFromHF({ id: 'test/Huge-70B-GGUF', gguf: { total: 70e9 } })];
    renderLabCatalog();
    ok($$('#lab-cat-list .list-row').length === 2 && $('#lab-cat-list').textContent.includes('Too large'), 'catalog keeps incompatible models visible with a reason');
    state.lab.filters.fitOnly = true; renderLabCatalog();
    ok($$('#lab-cat-list .list-row').length === 1, 'fit filter hides the model that does not fit');
    state.lab = withLabDefaults({}); lab.catalog = null;
    await setView('studio');
    ok($$('#board-grid .snd').length === K.BUILTIN_SOUNDS.length, 'sound board');
    const rec = K.parseSoundRecipe('{"name":"Zap","layers":[{"type":"tone","freq":800,"freqTo":200,"dur":0.2}]}');
    Sound.setVolume(0); Sound.play({ id: 'selftest-ai', recipe: rec }); const v1 = Sound.lastVariation('pop'); Sound.play('pop'); const v2 = Sound.lastVariation('pop'); Sound.play('pop');
    ok(Sound.lastVariation('selftest-ai') && v2 && Sound.lastVariation('pop').semis !== v2.semis && (!v1 || v1.semis !== v2.semis), 'every play is a new variation (AI recipe and built-in)');
    deck.i = 0; deck.last = -1; deckNext(); ok(deck.i === 1 && deck.last === 0, 'next-cue hotkey advances the deck');
    deck.rec = []; deck.t0 = performance.now(); deckNext(); ok(deck.rec.length === 1 && deck.rec[0].label === deckCues()[1].label, 'record timing captures presses');
    deck.rec = null; deck.i = 0; deck.last = -1; Sound.stopAll(); Sound.setVolume(state.settings.sfxVolume);
    ok(toSRT().includes('-->') && exportHTML().includes('<h1>'), 'exports build');
    // model picker: lists every model (not just matches for the current value) and saves the pick
    state.settings.engine.mode = 'single'; state.settings.engine.single = { provider: 'anthropic', model: 'claude-sonnet-5-5' }; renderBrief();
    openModelMenu($('#brief-body .combo-btn'));
    const items = $$('#mm-list .mm-item').map(b => b.dataset.model);
    ok(items.length === state.providers.anthropic.models.length && items.length >= 4, 'model picker lists all models (' + items.length + ')');
    $('#mm-list [data-model="claude-opus-5-5"]').click();
    ok(state.settings.engine.single.model === 'claude-opus-5-5' && !$('#mm-list'), 'model picker saves the pick and closes');
    state.settings.engine.single.model = ''; renderBrief();
    const writerErr = await writerCheck(given); ok(!writerErr, 'an AI chosen from outside: ' + writerErr);
    // ASMR scene & lore: typed in the brief, sent in the prompt, and never lost when the cast shrinks
    const keepBrief = JSON.parse(JSON.stringify(brief())), type = (sel, v) => { const el = $(sel); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    ok(!$('[data-bind="brief.scene.location"]') && !$('.char-lore'), 'scene card only for ASMR');
    brief().type = 'asmr'; renderBrief();
    type('[data-bind="brief.scene.location"]', 'a LIGHTHOUSE'); type('[data-bind="brief.scene.describe"]', 'feel SAFE'); type('[data-bind="brief.scene.context"]', 'SHIPWRECK');
    type('[data-bind="brief.characters.1.lore"]', 'SECRETKEEPER');
    const sent = () => K.buildPrompt(buildBriefForAI(true)).user;
    ok(['LIGHTHOUSE', 'SAFE', 'SHIPWRECK', 'SECRETKEEPER'].every(x => sent().includes(x)), 'scene and lore are sent');
    ACTIONS.people({ dataset: { d: '-1' } });
    ok(!sent().includes('SECRETKEEPER') && $$('.char-lore').length === 1, 'a removed person is not sent');
    ACTIONS.people({ dataset: { d: '1' } });
    ok(sent().includes('SECRETKEEPER') && $$('.char-lore')[1].value === 'SECRETKEEPER', 'their lore comes back');
    ACTIONS.people({ dataset: { d: '1' } }); type('[data-bind="brief.characters.2.lore"]', 'OFFSTAGE'); type('[data-bind="brief.characters.2.name"]', 'Nobody');
    ACTIONS['detect-cast']();
    ok(['SECRETKEEPER', 'OFFSTAGE'].every(x => brief().characters.some(c => c.lore === x)) && brief().people === 2, 'detecting the cast keeps lore');
    ok(normalizeProject({ brief: { type: 'asmr', scene: 'junk', characters: [{ name: 'A' }] } }).brief.scene.location === '' && normalizeProject({}).brief.scene.context === '', 'older projects load');
    // one words-per-minute, shown in both places; out-of-range numbers are corrected on screen
    type('#reader-wpm', '120');
    ok(brief().wpm === 120 && $('#brief-body [data-bind="brief.wpm"]').value === '120' && targetPlan().wpm === 120, 'reader pace drives the length');
    type('#reader-wpm', '9');
    ok(brief().wpm === 40 && $('#reader-wpm').value === '40', 'pace is clamped where the user sees it');
    type('#reader-wpm', '');
    ok(wpm() === 95 && $('#reader-wpm').placeholder === '95', 'blank pace = the ASMR default');
    type('#reader-wpm', '110'); type('[data-bind="brief.type"]', 'podcast');
    ok(brief().type === 'podcast' && wpm() === 110 && $('#reader-wpm').value === '110', 'changing the script type keeps your pace: ' + wpm());
    state.project.brief = keepBrief; renderBrief(); refreshAnalysis();
    // work is never lost between scripts
    { const p1 = state.project, keepSave = api.saveProject, keepText = editor().value;
      const t1 = newProject('youtube'), t2 = newProject('youtube'); t1.title = 'one'; t2.title = 'two'; t2.content = 'TWO';
      await openProjectObj(normalizeProject(t1)); replaceEditor('AI TEXT', 'Before x'); const undo = undoFor(''); await openProjectObj(normalizeProject(t2)); undo();
      ok(editor().value === 'TWO', 'Undo belongs to the script it was made in: ' + editor().value);
      saver = async () => { throw new Error('disk full'); }; editor().value = 'UNSAVED'; markDirty(); const stays = state.project; await openProjectObj(normalizeProject(t1)); ok(state.project === stays && editor().value === 'UNSAVED', 'a script that cannot be saved is not left');
      ok(await window.__scripty.flush() === false, 'a window whose text is not saved says so when it is closed');
      { let n = 0; saver = async p => { if (!n++) { editor().value += ' more'; markDirty(); } return keepSave(p); }; ok(await window.__scripty.flush() === true && (await api.loadProject(state.project.id)).content === 'UNSAVED more', 'and what is typed while it saves is saved too'); editor().value = 'UNSAVED'; }
      const wrote = []; saver = async p => { wrote.push(p); return keepSave(p); }; await saveNow();
      const addLate = r => addLane(r, { provider: 'ollama' }), old = state.project, run = newRun('assist', 'late'); const lane = addLate(run); lane.text = 'LATE'; lane.status = 'done'; run.final = lane.id;
      await openProjectObj(normalizeProject(t1)); await openProjectObj(normalizeProject(await api.loadProject(old.id))); editor().value = 'NEWER'; await saveNow(); wrote.length = 0; finishRun(run, old);
      ok(!wrote.some(p => p.content !== 'NEWER') && state.project.runs.some(x => x.id === run.id && x.status === 'done'), 'a run that ends late never saves an older copy over a newer one: ' + JSON.stringify(wrote.map(p => p.content)));
      // the same with the script closed again: only the run reaches its file
      { const x0 = state.project, late = newRun('assist', 'late 2'), l = addLate(late); await openProjectObj(normalizeProject(t1)); await openProjectObj(normalizeProject(await api.loadProject(x0.id))); editor().value = 'NEWEST'; await openProjectObj(normalizeProject(t1));
        l.text = 'LATE 2'; l.status = 'done'; late.final = l.id; finishRun(late, x0); await sleep(150); const f = await api.loadProject(x0.id); ok(f.content === 'NEWEST' && f.runs.some(x => x.id === late.id && x.status === 'done'), 'closed again: the text stays and the result is added: ' + f.content);
        const gone = newProject('youtube'); await api.saveProject(gone); await api.deleteProject(gone.id); await api.addRun(gone.id, late); ok(!(await api.loadProject(gone.id)), 'a deleted script is not brought back');
        // it ends between reading the file and showing it
        const read = await api.loadProject(x0.id), between = { ...late, id: uid() }; await api.addRun(x0.id, between); await openProjectObj(normalizeProject(read)); await sleep(150); ok(state.project.runs.some(x => x.id === between.id) && (await api.loadProject(x0.id)).runs.some(x => x.id === between.id), 'a result that arrives while a script is being opened is kept'); }
      // what arrives during the last save before a switch is saved too
      { const x0 = state.project; let n = 0; saver = async p => { if (!n++) { takeDrafts([{ id: uid(), app: 'codex', title: 'mid-save', lanes: [{ id: 'l', provider: 'codex', name: 'App', text: 'T', status: 'done' }], createdAt: 1, status: 'done', kind: 'app' }]); editor().value += ' typed'; } return keepSave(p); }; await openProjectObj(normalizeProject(t1)); const f = await api.loadProject(x0.id); ok(f.runs.some(x => x.title === 'mid-save') && f.content.endsWith(' typed'), 'a draft and typing during the last save: ' + f.content); }
      await api.deleteProject(old.id);
      saver = keepSave; await openProjectObj(p1); ok(editor().value === keepText, 'and the script from before is back');
      await api.deleteProject(t1.id); await api.deleteProject(t2.id); $('#toasts').innerHTML = ''; }
    // a reply that is only reasoning replaces nothing, and is said
    for (const [t, want] of [['SETTING: a dark room.\nTITLE: x\nvisual: y\nALEX: hi', 'ALEX:hi'], ['[SFX: rain] SAM: two three', 'sfx|SAM:two three'], ['[SFX: rain] INT. KITCHEN\nShe opens it.', 'sfx|NARRATOR:She opens it.'], ['BREATHE IN [PAUSE 4s]\nBREATHE OUT [PAUSE 4s]\nGood.', 'NARRATOR:BREATHE IN|pause|NARRATOR:BREATHE OUT|pause|NARRATOR:Good.'], ['ELENA\nNO [PAUSE 2s]\nI said no.', 'ELENA:NO|pause|ELENA:I said no.'], ['[SFX: rain] visual: a lake', 'sfx'], ['(' + 'a long direction '.repeat(99) + ') hello', 'NARRATOR:hello'], ['ELENA\nOne.\n[SFX: rain]\nTwo.', 'ELENA:One.|sfx|ELENA:Two.'], ['**ALEX:** One [SFX: door] two.', 'ALEX:One|sfx|ALEX:two.']]) {
      const got = buildPerform(t, true).seq.map(x => x.type === 'speech' ? x.speaker + ':' + x.text : x.type).join('|'); ok(got === want, 'read aloud as the length panel counts it: ' + JSON.stringify([t, got])); }
    { // whoever reads, and how much: the reader and the length panel agree on any script
      const kinds = ['ALEX: Hello there.', 'Sam (softly): yes.', 'Remember: hi', 'ELENA', 'THE OLD TALL MAN', 'ELENA (V.O.)', 'ELENA [PAUSE]', 'Bye now.', 'VISUAL: a lake.', 'visual: a lake.', 'NOTES', 'SETTING: dark.', '[SFX: rain]', '**SFX:** rain', '[SFX: rain] SAM: two three', '[SFX: rain] INT. KITCHEN', '[SFX: rain] visual: a lake', '[SFX: x] NOTES', 'BREATHE IN [PAUSE 4s]', '[PAUSE] I AM HERE', 'One [SFX: door] two.', '(tired)', 'Well [PAUSE] visual: no', 'ALEX: One [SFX: door] two.', '## Part', 'SCENE 4', 'FADE OUT.', '', '小明：你好。', '**ALEX:** bold'];
      let n = 5, wrong = 0; const rnd = k => { n = (n * 1103515245 + 12345) % 2147483648; return Math.floor(n / 65536) % k; };
      for (let i = 0; i < 3000 && wrong < 3; i++) {
        const t = Array.from({ length: 1 + rnd(6) }, () => kinds[rnd(kinds.length)]).join('\n'), a = K.analyzeScript(t, 150), who = {}; let all = 0;
        for (const x of buildPerform(t, false).seq) if (x.type === 'speech') { const w = K.countWords(x.text); all += w; if (x.speaker !== 'NARRATOR' && w) who[x.speaker] = (who[x.speaker] || 0) + w; }
        const s = o => JSON.stringify(Object.entries(o).sort()); if (all !== a.spokenWords || s(who) !== s(a.speakers)) { wrong++; ok(false, 'reader and panel differ: ' + JSON.stringify([t, who, a.speakers, all, a.spokenWords])); }
      } }
    { const big = ('ALEX: One line of it.\n[SFX: rain]\n').repeat(8000), t = performance.now(), n = buildPerform(big, false).seq.length; ok(n === 16000 && performance.now() - t < 4000, 'a long script is laid out in time: ' + Math.round(performance.now() - t) + ' ms'); }
    { const text0 = editor().value, ollama = { ...state.providers.ollama }, real = askAI, r = { id: uid(), lanes: [] };
      for (const [t, want] of [['<think>a</think>\nALEX: hi', 'ALEX: hi'], ['<think>a', null], ['<think>a</think>', null]]) {
        askAI = async () => ({ text: t, stop: 'stop', dropped: [] }); const l = addLane(r, { provider: 'ollama', model: 'm' }), got = await runLane(r, l, { system: '', user: '' });
        ok(got === want && l.status === (want ? 'done' : 'error') && (want || /only its reasoning/.test(l.error)), 'reasoning: ' + t + ' -> ' + JSON.stringify([got, l.status, l.error])); }
      askAI = real; state.providers.ollama = ollama; ok(editor().value === text0, 'and the script is as it was'); $('#toasts').innerHTML = ''; }
    // files: what only the window can read, a project file that holds anything, and a copy of what is on screen
    { const keepP = state.project, page = '<title>T</title><style>p{}</style><p>ALEX:\n a &amp; <b>b</b></p><!-- no --><script>window.__ran = "<!--"</scr' + 'ipt><p>SAM: two<br>three</p><a title="x<y>z">link</a><p>Rest</p>';
      const read = t => ScriptFile.fromPage(new DOMParser().parseFromString(t, 'text/html')), got = read(page); ok(got === 'ALEX: a & b\n\nSAM: two\nthree\nlink\nRest' && !window.__ran, 'a web page comes in as its lines: ' + JSON.stringify(got));
      const pre = read('<body><pre><b>INT. ROOM</b>\n\n     ALEX\n  Hello.\n</pre><table><tr><td>Rain</td><td>HOST: Hi</td></tr><tr><td>b</td></tr></table></body>'); ok(pre === 'INT. ROOM\n\n     ALEX\n  Hello.\n\nRain\tHOST: Hi\n\nb', 'with the lines of a script page and the cells of a table: ' + JSON.stringify(pre));
      ok(normalizeProject({ brief: { people: 25 } }).brief.people === 25, 'a large cast stays whole');
      const odd = normalizeProject({ id: uid(), title: 7, content: {}, brief: { type: 'nope', mode: '__proto__', tones: null, tags: 'no', options: 5, people: 'x', characters: [null, { name: 4 }] }, snapshots: {}, runs: 'x', voices: [], sfxOverrides: 1 });
      ok(odd.content === '' && odd.brief.people === 1 && odd.brief.characters[1].name === '4', 'an odd project file is made whole'); await openProjectObj(odd); K.buildPrompt(buildBriefForAI(true)); ok(state.project === odd && $('#brief-body').textContent.includes('Script type'), 'and opens');
      const fine = normalizeProject({ ...newProject('asmr'), title: 'T', content: 'C', brief: { ...newProject('asmr').brief, tones: ['Funny'], tags: ['a'], people: 2, mode: 'fix' } }); ok(fine.content === 'C' && fine.brief.type === 'asmr' && fine.brief.mode === 'fix' && fine.brief.tones[0] === 'Funny' && fine.brief.tags[0] === 'a' && fine.brief.people === 2, 'a good one is kept as it is');
      editor().value = 'TYPED JUST NOW'; markDirty(); $('#project-title').value = 'Copy me'; await ACTIONS['dup-project']({ dataset: { id: odd.id } }); const copy = (await api.listProjects()).find(p => p.title === 'Copy me (copy)'); ok(copy && copy.preview === 'TYPED JUST NOW', 'a copy has what is on screen: ' + JSON.stringify(copy));
      editor().value = 'アレックス：' + 'こんにちは、今日はいい天気ですね。'.repeat(10); refreshAnalysis(); const srt = toSRT(); ok(state.analysis.seconds > 10 && (srt.match(/-->/g) || []).length > 3 && !srt.includes('アレックス'), 'subtitles in a language without spaces: ' + srt.slice(0, 80));
      ok(LANGUAGES.every(l => LANG_CODES[l]), 'every language has its voices'); ok(/class="ps">アレックス:/.test(prompterHTML('アレックス：（小声）はい', true)) && !/class="ps"/.test(prompterHTML('no name here', true)), 'the prompter marks the same speakers');
      await openProjectObj(keepP); await api.deleteProject(odd.id); if (copy) await api.deleteProject(copy.id); $('#toasts').innerHTML = ''; }
    const routeErr = await routeCheck(); ok(!routeErr, 'routing: ' + routeErr);
    const readerErr = await this.readerCheck();
    ok(!readerErr, 'reader: ' + readerErr);
    const phErr = await phrasesCheck(); ok(!phErr, 'Phrases: ' + phErr);
    const findErr = await scriptsCheck(); ok(!findErr, 'Find scripts: ' + findErr);
    const freshErr = await freshCheck(); ok(!freshErr, 'Studio lines and fresh ideas: ' + freshErr);
    const planErr = await planCheck(); ok(!planErr, 'ChatGPT plan: ' + planErr);
    const voiceErr = await voiceCheck(); ok(!voiceErr, 'AI voices: ' + voiceErr);
    const clipErr = await this.clipCheck();
    ok(!clipErr, 'clips: ' + clipErr);
    // the sound engine itself, rendered for real: nothing clips, textures are stereo, and stop fades instead of clicking
    const peakOf = b => Math.max(...[0, 1].map(c => b.getChannelData(c).reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
    const width = b => { const l = b.getChannelData(0), r = b.getChannelData(1); let d = 0, s = 0; for (let i = 0; i < l.length; i++) { d += (l[i] - r[i]) ** 2; s += l[i] ** 2 + r[i] ** 2; } return d / s; };
    const boom = await Sound.renderTest(['boom'], 1), rain = await Sound.renderTest(['rain'], 1), all = await Sound.renderTest(['thunder', 'boom', 'knock', 'drumroll', 'rain', 'applause'], 1);
    ok(peakOf(boom) <= 1 && peakOf(all) <= 1 && peakOf(all) > 0.85, 'nothing clips, alone or together: ' + peakOf(boom).toFixed(3) + ' ' + peakOf(all).toFixed(3));
    ok(width(rain) > 0.05 && width(rain) < 0.6, 'textures are stereo but hold together in mono: ' + width(rain).toFixed(2));
    const cutOff = await Sound.renderTest(['rain'], 1, 1), x = cutOff.getChannelData(0), jump = (a, b) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
    ok(x.subarray(52800, 57600).every(v => Math.abs(v) < 1e-3) && x.subarray(40000, 47900).some(v => Math.abs(v) > 0.01) && x.subarray(48048, 48240).some(v => Math.abs(v) > 1e-3) && jump(47900, 50400) < 1.6 * jump(40000, 47900), 'stopping fades out without a click');
    ok(Sound.has('rain') && Sound.renderTest !== undefined && peakOf(await Sound.renderTest(['rain'], 1)) > 0.05, 'and can be rendered again');
    // hotkeys: the next audio source
    const keep2 = { ov: state.project.sfxOverrides, lib: state.sfxLib, text: editor().value, play: Sound.play, hk: { ...state.settings.hotkeys }, toasts: $('#toasts').innerHTML }, heard = [];
    const press = key => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    Sound.play = t => { heard.push(t.id); return sleep(1); };
    state.project.sfxOverrides = {}; state.settings.hotkeys.global = false;
    ok(state.settings.hotkeys.source === 'F7', 'the key exists by default');
    ok(withDefaults({ hotkeys: { next: 'F7' } }).hotkeys.source === '', 'and never takes a key already in use');
    state.sfxLib = [{ id: 'k1', name: 'Knock one', keywords: ['door knock'] }, { id: 'k2', name: 'Knock two', keywords: ['knock'] }];
    editor().value = '[SFX: door knock]\n[SFX: zzqx]'; refreshAnalysis(); deck.i = 0; deck.last = -1; lastCue = '';
    press('F7'); const first = heard.at(-1);
    ok(first === 'k2', 'before anything played it offers the next cue’s alternatives: ' + heard.join());
    heard.length = 0; press('F9'); ok(heard.join() === 'k1', 'the next-cue key still plays the cue: ' + heard.join());
    const n = cueSources('door knock').length; heard.length = 0; for (let i = 0; i < n; i++) press('F7');
    ok(n >= 3 && new Set(heard).size === n && heard.at(-1) === 'k1', 'each press plays another source, then starts over: ' + heard.join());
    ok(cueMatch('door knock').id === 'k1', 'listening changes nothing');
    heard.length = 0; document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'F7', repeat: true, bubbles: true })); ok(!heard.length, 'holding the key does not machine-gun');
    press('F7'); [...$$('#toasts button')].find(b => b.textContent === 'Keep').click();
    ok(cueMatch('door knock').id === 'k2' && state.project.sfxOverrides['door knock'] === 'k2', 'Keep assigns the one being heard');
    heard.length = 0; playCueLabel('zzqx'); lastCue = 'zzqx'; press('F7'); ok(!heard.length && $('#toasts').textContent.includes('Find more'), 'no other source: offers to find one');
    await setView('settings');
    ok($$('[data-action="hk-capture"]').map(b => b.dataset.a).join() === 'next,source,replay,stop,aivoice,music,follow', 'the key can be changed in Settings');
    $('[data-action="hk-capture"][data-a="source"]').click(); press('F9');
    ok(state.settings.hotkeys.source === 'F9' && state.settings.hotkeys.next === '', 'a key belongs to one action only');
    await setView('studio');
    Object.assign(state.settings.hotkeys, keep2.hk); state.project.sfxOverrides = keep2.ov; state.sfxLib = keep2.lib; Sound.play = keep2.play; editor().value = keep2.text; refreshAnalysis(); deck.i = 0; deck.last = -1; lastCue = ''; $('#toasts').innerHTML = keep2.toasts; applyHotkeys();
    // generation settings: every one has a control, a blank box means "model default", and every AI call sends them all
    await setView('settings');
    const keep = { ...state.settings };
    const put = (id, v) => { const el = $('#ai-' + id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    for (const k of AI_KEYS) ok(k === 'maxTokens' || $('#ai-' + k), 'control for ' + k);
    for (const pr of Object.values(state.providers)) for (const k of pr.params) ok(AI_KEYS.includes(k), 'setting for ' + pr.id + '.' + k);
    put('temperature', '0'); put('seed', '0'); put('topP', '0.9'); put('effort', 'high'); put('stop', 'END');
    let a = aiParams({});
    ok(a.temperature === 0 && a.seed === 0 && a.topP === 0.9 && a.effort === 'high' && a.stop === 'END' && a.maxTokens > 0, 'settings reach the request: ' + JSON.stringify(a));
    put('temperature', ''); put('topP', '5'); ok($('#ai-topP').value === '0.9', 'a refused value does not stay on screen: ' + $('#ai-topP').value);
    a = aiParams({ seed: null, maxTokens: 9 });
    ok(a.temperature === null && a.topP === 0.9 && a.seed === null && a.maxTokens === 9, 'blank = default, out of range refused, overrides win: ' + JSON.stringify(a));
    for (const k of AI_KEYS) state.settings[k] = keep[k];
    saveSettings(); await setView('studio');
    const p = K.buildPrompt(buildBriefForAI(true));
    ok(p.user.includes('Alex') && p.user.includes('words'), 'prompt built from brief');
    if (errs.length) { console.error('selfTest: ' + errs.join('; ')); return errs.join('; '); }
    return true;
  },
  /** The clip finder end to end with a fake library and real audio decoding. No network. */
  async clipCheck() {
    const errs = [], ok = (c, m) => { if (!c) errs.push(m); };
    const keep = { ...clipApi }, play0 = Sound.play, lib0 = state.sfxLib, text = editor().value, ov0 = state.project.sfxOverrides, toast0 = $('#toasts').innerHTML;
    const wav = f => { // one second, 16-bit mono
      const n = 8000, b = new DataView(new ArrayBuffer(44 + n * 2)), str = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
      str(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, n, true); b.setUint32(28, n * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); str(36, 'data'); b.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, 32767 * f(i / n), true);
      return new Uint8Array(b.buffer);
    };
    const tone = a => t => a * Math.sin(2 * Math.PI * 440 * t), DATA = { silent: wav(() => 0), late: wav(t => (t < 0.5 ? 0 : 0.6 * Math.sin(2 * Math.PI * 440 * t))), fine: wav(tone(0.1)), off: wav(tone(0.1)) };
    const clip = (id, title, o) => ({ id, title, seconds: 1, creator: '<b>Ann</b>', license: 'cc0', licenseName: 'CC0', licenseUrl: '', page: 'https://freesound.org/x', credit: 'C ' + id, tags: [], score: 0, ...o });
    const gets = [], adds = [], plays = [], heardRows = [];
    clipApi.search = async (label, kind, o) => { if (label === 'offline') throw new Error('Could not reach the sound library.'); if (label === 'nothing') return [];
      return label.includes('zzqx') ? [clip('off', 'Dog bark')] : [clip('silent', 'Zither gliss'), clip('late', 'Zither gliss', { license: 'by', licenseName: 'CC BY 4.0' }), clip('broken', 'Zither gliss'), clip('off', 'Dog bark')].filter(c => !(o && o.noCredit) || c.license !== 'by'); };
    clipApi.get = async id => { gets.push(id); if (id === 'broken') throw new Error('gone'); return DATA[id]; };
    const pcm = w => Float32Array.from({ length: (w.length - 44) / 3 }, (_, i) => ((w[44 + i * 3] | w[45 + i * 3] << 8 | w[46 + i * 3] << 16) << 8 >> 8) / 8388608);
    const db = w => { const x = pcm(w); return 10 * Math.log10(x.reduce((s, v) => s + v * v, 0) / x.length); };
    clipApi.add = async (id, wav, label) => { adds.push({ id, label, loud: Wav.loudness([pcm(wav)]), ...Wav.check(wav) }); return { id: 'lib-' + id, lib: [...state.sfxLib, { id: 'lib-' + id, name: id, volume: 1, opt: 2, keywords: [label], path: 'C:/x/' + id + '.wav', source: clip(id, id, { license: 'by', licenseName: 'CC BY 4.0' }) }] }; };
    Sound.play = (t, max) => { plays.push({ ...t, max }); return sleep(1); };
    const rows = () => $$('#clip-body .list-row').map(r => r.querySelector('[data-action="clip-play"]').dataset.id + ':' + [...r.querySelectorAll('.pill')].map(p => p.textContent).join('+'));
    try {
      // the converter, on real decoding: what it keeps and what it drops
      const N = 48000, make = f => Float32Array.from({ length: N }, (_, i) => f(i / N, i)), hz = (a, f) => t => a * Math.sin(2 * Math.PI * f * t);
      const conv = async (chs, o) => { const r = await toWav(Wav.encode(chs, N), o); return { ...Wav.check(r.wav), bytes: r.wav.length, db: db(r.wav) }; };
      const low = make(hz(0.3, 440)), air = make(t => hz(0.3, 440)(t) + hz(0.02, 19000)(t)), noise = make(() => Math.random() * 0.4 - 0.2);
      let w = await conv([low, low]);
      ok(w.rate === 48000 && w.channels === 1 && w.bytes < 150000, 'a dual-mono sound is stored once: ' + w.rate + '/' + w.channels + '/' + w.bytes);
      ok(Math.abs(w.db - 20 * Math.log10(0.3 / Math.SQRT2)) < 0.3, 'your own files keep their loudness: ' + w.db);
      w = await conv([low, make(hz(0.3, 660))]); ok(w.channels === 2, 'binaural stereo is kept');
      // what matters is what comes out of the speakers: decode the stored file the way the player does and compare every octave
      for (const rate of [8000, 22050, 44100, 48000]) for (const k of [0.1, 0.3, 0.44]) {
        const f = rate * k, src = Wav.encode([Float32Array.from({ length: rate }, (_, i) => 0.3 * Math.sin(2 * Math.PI * f * i / rate))], rate), r = await toWav(src);
        const heard = (await new OfflineAudioContext(1, 1, 48000).decodeAudioData(r.wav.slice().buffer)).getChannelData(0).subarray(4000, 40000);
        const change = 20 * Math.log10(Math.sqrt(heard.reduce((s, v) => s + v * v, 0) / heard.length) / (0.3 / Math.SQRT2));
        ok(Math.abs(change) < 0.2, rate + ' Hz source, ' + Math.round(f) + ' Hz tone is heard ' + change.toFixed(1) + ' dB off');
        let c = 0, q = 0, p = 0; heard.forEach((v, i) => { const w = 2 * Math.PI * f * i / 48000; c += v * Math.cos(w); q += v * Math.sin(w); p += v * v; });
        const rest = 10 * Math.log10(Math.max(1e-12, 1 - 2 * (c * c + q * q) / (heard.length * p)));
        ok(rest < -45, rate + ' Hz source, ' + Math.round(f) + ' Hz tone comes with ' + rest.toFixed(0) + ' dB of something else');
      }
      ok((await toWav(Wav.encode([air], N))).stats.air >= 15000 && (await toWav(Wav.encode([low], N))).stats.air === 0, 'bandwidth is measured');
      ok((await toWav(Wav.encode([new Float32Array(N)], N))).wav === null, 'a silent file has no WAV');
      for (const junk of [new Uint8Array(0), new TextEncoder().encode('<html>not audio</html>')]) { let m = ''; try { await toWav(junk); } catch (e) { m = e.message; } ok(/not an audio file/.test(m), 'junk is refused: ' + m); }
      // playing a WAV from memory really works with this page's security policy
      const url = URL.createObjectURL(new Blob([Wav.encode([low.map(v => v * 0)], N)], { type: 'audio/wav' })), t1 = performance.now();
      Sound.play = play0; await Sound.play({ id: 'blob-test', url }, 3); ok(performance.now() - t1 > 500, 'a WAV in memory plays: ' + Math.round(performance.now() - t1) + ' ms'); URL.revokeObjectURL(url);
      Sound.play = (t, max) => { plays.push({ ...t, max }); return sleep(1); };
      state.project.sfxOverrides = {};
      setEditorMode('edit'); await setView('studio'); setTool('cues');
      editor().value = '[SFX: crystal zither gliss]\n[SFX: zzqx wobble]\n[SFX: door knock]'; refreshAnalysis();
      ok($$('[data-action="find-clips"]').length === 3 && /2 unmatched/.test($('[data-action="find-all-clips"]').textContent), 'every cue can be searched; unmatched ones are counted: ' + silentCues().length);
      await openFinder('zither gliss', 'sfx', 'crystal zither gliss');
      ok(rows().join(' ') === 'late:Best match+Tested off:Tested silent:Silent broken:Unavailable', 'tested and ranked: ' + rows().join(' '));
      ok(!$('#clip-body .meta b b') && !$('#clip-body .meta span b'), 'titles and creators are shown as text');
      ok(gets.length === 4, 'the best ones were downloaded');
      $('[data-action="clip-play"][data-id="late"]').click(); await sleep(30);
      ok(plays.length === 1 && /^blob:/.test(plays[0].url), 'test plays the WAV that would be stored: ' + JSON.stringify(plays[0]));
      ok(gets.length === 4, 'testing again does not download again');
      plays.length = 0; for (let i = 0; i < 3; i++) { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'F7', bubbles: true })); await sleep(30); heardRows.push($('#clip-body .list-row.playing [data-action="clip-play"]').dataset.id); }
      ok(plays.length === 3 && heardRows.join() === 'off,late,off', 'the source key walks through the tested clips: ' + heardRows.join());
      $('#clip-nocredit').checked = true; $('#clip-nocredit').dispatchEvent(new Event('change', { bubbles: true })); await sleep(200);
      ok(rows().every(r => !r.startsWith('late')), 'no-credit filter: ' + rows().join(' '));
      await openFinder('zither gliss', 'sfx', 'crystal zither gliss');
      $('[data-action="clip-use"][data-id="late"]').click(); await sleep(60);
      ok(adds.length === 1 && adds[0].label === 'crystal zither gliss' && adds[0].rate === 48000 && adds[0].channels === 1 && Math.abs(adds[0].seconds - 0.52) < 0.04 && Math.abs(adds[0].loud + 20) < 0.6, 'use stores a 48 kHz 24-bit WAV, matched by ear, past its silence: ' + JSON.stringify(adds));
      ok(cueMatch('crystal zither gliss').id === 'lib-late' && !$('#clip-body') && silentCues().length === 1, 'the cue now plays the clip');
      ok(/Copy credits \(1\)/.test($('#tool-body').textContent), 'credit is offered');
      await ACTIONS['find-all-clips']($('[data-action="find-all-clips"]'));
      ok(adds.length === 1 && silentCues().length === 1, 'a poor match is never added by itself');
      editor().value = '[SFX: a soft zither gliss]'; state.sfxLib = []; state.project.sfxOverrides = {}; refreshAnalysis();
      await ACTIONS['find-all-clips']($('[data-action="find-all-clips"]'));
      ok(adds.length === 2 && adds[1].id === 'late' && !silentCues().length, 'one click fills a silent cue with the best tested clip: ' + JSON.stringify(adds[1]));
      // a slow download must not hold up the others, is fetched once, and takes its place when it arrives
      let release; const get0 = clipApi.get, wait0 = clipApi.wait;
      clipApi.wait = 150; clipApi.get = async id => { if (id === 'late') { gets.push('slow'); await new Promise(r => { release = r; }); } return get0(id); };
      const ts = performance.now(); gets.length = 0; await openFinder('zither gliss', 'sfx', '');
      ok(performance.now() - ts < 1500 && rows().some(r => r === 'off:Tested') && rows().includes('late:Loading'), 'a slow clip does not block the rest: ' + Math.round(performance.now() - ts) + ' ms ' + rows().join(' '));
      $('[data-action="clip-play"][data-id="late"]').click(); await sleep(30);
      ok(gets.filter(g => g === 'slow').length === 1, 'pressing play on it does not download it twice');
      $('#clip-query').value = 'half typed';
      release(); await sleep(300);
      ok(rows()[0] === 'late:Best match+Tested', 'it takes its place when it arrives: ' + rows().join(' '));
      ok($('#clip-query').value === 'half typed', 'and does not disturb what is being typed');
      await openFinder('zither gliss', 'sfx', ''); const stale = release; await openFinder('nothing', 'sfx', ''); stale(); await sleep(150);
      ok(!rows().length, 'a late clip never lands in a newer search: ' + rows().join(' '));
      // switching project closes the finder; a clip still on its way goes to the project it was chosen for
      const projA = state.project, saved = [], save0 = clipApi.save; clipApi.save = async p => { saved.push(p.id); };
      await openFinder('zither gliss', 'sfx', 'my cue'); $('[data-action="clip-use"][data-id="late"]').click(); await sleep(30);
      const projB = normalizeProject({ ...newProject('asmr') }); state.project = projB; closeFinder();
      release(); await sleep(300);
      ok(!$('#clip-body') && !finder, 'finder closed');
      ok(projA.sfxOverrides['my cue'] === 'lib-late' && !projB.sfxOverrides['my cue'] && saved.join() === projA.id, 'the override is in the right project: ' + JSON.stringify([projA.sfxOverrides, projB.sfxOverrides, saved.length]));
      state.project = projA; clipApi.save = save0;
      // however the finder is closed, the sound stops and nothing starts playing afterwards
      for (const how of ['[data-close]', 'esc', '.backdrop']) {
        await openFinder('zither gliss', 'sfx', ''); const n = plays.length, before = release;
        $('[data-action="clip-play"][data-id="late"]').click(); await sleep(20);
        if (how === 'esc') document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        else if (how === '.backdrop') $('.backdrop').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); else $(how).click();
        ok(!finder && !$('#clip-body'), 'closed and released by ' + how);
        before(); await sleep(200); ok(plays.length === n, 'nothing plays after closing by ' + how);
      }
      // filling cues: a slow clip at the top must not turn a good tested one into "no match"
      const search0 = clipApi.search, ov1 = state.project.sfxOverrides, lib1 = state.sfxLib, text1 = editor().value; adds.length = 0;
      clipApi.search = async () => [clip('late', 'Zither gliss'), clip('fine', 'Zither gliss', { license: 'by' })]; clipApi.wait = 40;
      state.sfxLib = []; state.project.sfxOverrides = {}; editor().value = '[SFX: zither gliss]'; refreshAnalysis();
      await ACTIONS['find-all-clips']($('[data-action="find-all-clips"]')); release();
      ok(adds.map(a => a.id).join() === 'fine' && !silentCues().length, 'the best tested clip is used: ' + adds.map(a => a.id).join());
      clipApi.search = search0; state.sfxLib = lib1; state.project.sfxOverrides = ov1; editor().value = text1; refreshAnalysis();
      clipApi.get = get0; clipApi.wait = wait0;
      for (const [q, want] of [['offline', /Could not reach/], ['nothing', /Nothing found/]]) { await openFinder(q, 'sfx', ''); ok(want.test($('#clip-body').textContent), q + ': ' + $('#clip-body').textContent.slice(0, 80)); }
    } catch (e) { errs.push(e.message); } finally {
      Object.assign(clipApi, keep); Sound.play = play0; state.sfxLib = lib0; state.project.sfxOverrides = ov0; editor().value = text; refreshAnalysis();
      $('#modal-root').innerHTML = ''; $('#toasts').innerHTML = toast0; finder = null; setTool('runs');
    }
    return errs.join(' | ');
  },
  /** Runs the real reader on a small script with the sound engine stubbed. Returns '' or what went wrong. */
  async readerCheck() {
    const errs = [], ok = (c, m) => { if (!c) errs.push(m); };
    const text = editor().value, wpm0 = brief().wpm, sfx0 = state.settings.readSfx, play0 = Sound.play, toast0 = $('#toasts').innerHTML;
    const played = [];
    Sound.play = t => { played.push({ id: t.id, t: performance.now() }); return sleep(150); };
    const word = () => { const h = CSS.highlights.get('reader'); return h ? [...h][0].toString() : ''; };
    const near = (ms, want, m) => ok(Math.abs(ms - want) < Math.max(120, want * 0.06), m + ': ' + Math.round(ms) + ' ms, expected ' + want);
    const load = t => { readerStop(); editor().value = t; refreshAnalysis(); played.length = 0; };
    try {
      setEditorMode('perform');
      state.settings.readSfx = true; brief().wpm = 300; // 200 ms a word
      load('ALEX: (softly) one **two** three four\n[SFX: page turn]\n[SFX: door knock]\n[PAUSE 1s]\nSAM: five [SFX: rain] six\n[SFX: zzqx unmatched]');
      let t0 = performance.now(), run = readerStart();
      await sleep(100); ok(word() === 'one', 'starts on the first spoken word, not the direction: ' + word());
      await sleep(200); ok(word() === 'two', 'moves on at the set pace: ' + word());
      await run;
      near(performance.now() - t0, 800 + 150 + 1000 + 400, 'whole script');
      ok(played.map(p => p.id).join() === 'paper,knock,rain', 'every matched sound once, in order: ' + played.map(p => p.id).join());
      near(played[0].t - t0, 800, 'first sound when its line is reached');
      ok(played[1].t - played[0].t >= 140, 'back-to-back sounds take turns');
      near(played[2].t - played[1].t, 1200, 'a sound inside a line lands between its words');
      ok(!reader.token && !readerActive() && !word(), 'ends clean');
      // drift: 40 words must take 40 x the word length
      // (a busy main thread makes every timer late, which is what used to add up)
      const busy = setInterval(() => { const e = performance.now() + 30; while (performance.now() < e); }, 45);
      load('ALEX: ' + 'word '.repeat(30)); brief().wpm = 320; t0 = performance.now(); await readerStart(); clearInterval(busy);
      ok(Math.abs(performance.now() - t0 - 30 * 187.5) < 120, 'no drift over 30 words: ' + Math.round(performance.now() - t0 - 30 * 187.5) + ' ms off');
      // pause keeps the place, resume continues, a new pace applies at once
      load('ALEX: one two three four five six seven eight'); brief().wpm = 300;
      run = readerStart(); await sleep(300); readerPause(); await run;
      const w = reader.w; await sleep(300);
      ok(w === 1 && reader.w === w && word() === 'two' && $('[data-action="reader-play"]').textContent === 'Resume', 'pause holds the place: ' + w + ' ' + word());
      setWpm(60); run = readerStart(); await sleep(250); ok(reader.w === 1, 'slower pace holds the word');
      setWpm(320); await sleep(60); ok(reader.w === 2, 'a faster pace applies mid-word: ' + reader.w);
      ok(word() === 'three', 'the mark survives the re-render: ' + word());
      // Space and arrows
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); await run;
      ok(!reader.token && readerActive(), 'Space pauses');
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); ok(brief().wpm === 315, 'arrow changes the pace: ' + brief().wpm);
      readerStop(); ok(!readerActive(), 'stop resets');
      // pausing before the first word has gone by still counts as paused
      load('[PAUSE 5s]\nALEX: one two'); run = readerStart(); await sleep(60); readerPause(); await run;
      ok(readerActive() && $('[data-action="reader-play"]').textContent === 'Resume', 'paused at the very start');
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); await sleep(30); ok(!!reader.token, 'Space resumes from the very start');
      readerStop(); await sleep(60); ok(!readerActive(), 'and stop clears it');
      // with nothing running, a click on a line starts what was used last: the reader here, the table read after a table read
      load('ALEX: one two\n\nSAM: three four five six'); $$('#perform .blk.speech')[1].click(); await sleep(80);
      ok(!!reader.token && !state.reading && word() === 'three', 'an idle click reads from that line: ' + word());
      readerStop(); await sleep(60); tableRead(0); stopRead(); $$('#perform .blk.speech')[1].click(); await sleep(30);
      ok(state.reading && !reader.token, 'after a table read it is the table read'); stopRead(); readMode = 'reader';
      // jump to a clicked line
      load('ALEX: one two\n\nSAM: three four five six'); brief().wpm = 300;
      run = readerStart(); await sleep(50); $$('#perform .blk.speech')[1].click(); await run; await sleep(50);
      ok(word() === 'three', 'clicking a line jumps there: ' + word());
      // sounds off
      readerStop(); load('[SFX: page turn]\nALEX: one'); state.settings.readSfx = false; await readerStart(); ok(!played.length, 'sounds can be switched off'); state.settings.readSfx = true;
      // editing, table read and leaving the view all stop it
      load('ALEX: one two three four five six'); run = readerStart(); await sleep(50); editor().value += ' seven'; await sleep(150); ok(!readerActive(), 'an edit stops the reader'); readerStop(); await run;
      load('ALEX: one two three four five six'); run = readerStart(); await sleep(50); await setView('projects'); ok(!readerActive(), 'leaving the studio stops the reader'); readerStop(); await run; await setView('studio');
      ok(remoteSnapshot().reading === false, 'the phone sees it stopped');
      readerFull(true); ok(getComputedStyle($('#rail')).display === 'none', 'full screen hides the rest'); readerFull(false); ok(getComputedStyle($('#rail')).display !== 'none', 'and brings it back');
      load(''); await readerStart(); ok(!reader.token, 'an empty script does nothing');
      load('[SFX: page turn]'); await readerStart(); ok(played.length === 1 && !readerActive(), 'a script of only sounds');
      const full = load('ALEX: one') || exportHTML(); ok(!/id="pb0s/.test(full), 'exports carry no reader markup');
      // the next-cue key keeps step with the reading
      const ids = () => played.map(p => p.id).join(), S3 = 'ALEX: one two\n[SFX: page turn]\nSAM: three four\n[SFX: door knock]\nALEX: five six\n[SFX: rain]\nSAM: seven';
      brief().wpm = 300; load(S3); run = readerStart(); await sleep(550);
      ok(ids() === 'paper' && deck.i === 1, 'Next follows the reader: ' + ids() + ' ' + deck.i);
      deckReplay(); ok(ids() === 'paper,paper', 'Replay repeats the cue the reader played: ' + ids()); played.length = 0;
      deckNext(); ok(ids() === 'knock', 'Next plays the cue after it: ' + ids()); await run;
      ok(ids() === 'knock,rain', 'and the reader does not repeat it: ' + ids());
      load(S3); run = readerStart(); await sleep(50); deckNext(); deckNext(); await run; ok(ids() === 'paper,knock,rain', 'two ahead: each plays once: ' + ids());
      load(S3); run = readerStart(); await sleep(50); deckNext(); deckNext(); deckNext(); $('#toasts').innerHTML = ''; deckNext();
      ok(ids() === 'paper,knock,rain' && $('#toasts').textContent.includes('last cue'), 'no wrapping to the first cue while reading: ' + ids()); readerStop(); await run;
      deckNext(); ok(ids() === 'paper,knock,rain,paper', 'outside a reading it starts over as before: ' + ids());
      load(S3); run = readerStart(); await sleep(550); readerPause(); await run; deckNext(); ok(ids() === 'paper,knock' && deck.i === 2, 'Next while paused: ' + ids());
      run = readerStart(); await sleep(30); ok(deck.i === 2, 'resuming keeps its place: ' + deck.i); await run; ok(ids() === 'paper,knock,rain', 'and nothing repeats: ' + ids());
      load(S3); run = readerStart(); await sleep(550); $$('#perform .blk.speech')[0].click(); await run; await sleep(30); ok(deck.i === 0 && !deck.done.size, 'jumping back starts again from there: ' + deck.i);
      $$('#perform .blk.speech')[2].click(); await sleep(30); ok(deck.i === 2, 'jumping ahead too: ' + deck.i); readerStop(); await sleep(60);
      load(S3); run = readerStart(); await sleep(550); ACTIONS['deck-reset'](); ok(deck.i === 1, 'Restart during a reading is from its place: ' + deck.i); readerStop(); await run;
      load(S3); ACTIONS['deck-rec'](); run = readerStart(); await sleep(50); deckNext(); await run;
      ok((deck.rec || []).map(r => r.label).join() === 'page turn,door knock,rain', 'recorded timing has the reader’s cues too: ' + JSON.stringify(deck.rec)); deck.rec = null;
      state.settings.readSfx = false; load(S3); run = readerStart(); await sleep(550); deckNext(); ok(ids() === 'paper', 'sounds off: the key keeps its own order: ' + ids());
      await run; ok(ids() === 'paper' && deck.i === 1, 'and the reader moves nothing: ' + deck.i); state.settings.readSfx = true;
      const HID = '# Title [SFX: rain]\nVISUAL: sky [SFX: thunder]\nALEX: one two [PAUSE 0s]\n[SFX: page turn]\nALEX: three';
      load(HID); run = readerStart(); await sleep(50); deckNext(); deckNext(); deckNext(); await run; ok(ids() === 'rain,thunder,paper', 'cues the reader never reaches stay reachable: ' + ids());
      load(HID); await readerStart(); ok(ids() === 'paper' && deck.i === 3, 'without the key the reader is as before: ' + ids() + ' ' + deck.i);
      load('VISUAL: sky [SFX: thunder]\nALEX: one'); run = readerStart(); await sleep(30); deckNext(); await run; ok(ids() === 'thunder', 'only cues the reader never reaches: ' + ids());
      load('ALEX: one\n[SFX: zzqx unmatched]\nALEX: two\n[SFX: rain]'); run = readerStart(); await sleep(50); deckNext(); await run; ok(ids() === 'rain', 'an unmatched cue does not hold things up: ' + ids());
      load('ALEX: one'); run = readerStart(); deckNext(); await run; ok(!ids(), 'a script with no cues');
      load('[SFX: page turn]\n[SFX: door knock]\nALEX: one'); run = readerStart(); await sleep(50); readerPause(); await run; await readerStart(); ok(ids() === 'paper,paper,knock', 'a cue cut off by Pause plays again on Resume, as before: ' + ids());
      load(S3); run = readerStart(); await sleep(50); readerPause(); await run; editor().value = '[SFX: thunder]'; refreshAnalysis(); deckNext();
      ok(ids() === 'thunder' && !readerActive(), 'a place is never carried into a changed script: ' + ids());
      // cues the reader never reaches, after a jump or a restart
      const VIS = 'ALEX: one\nSAM: two three four five\nVISUAL: sky [SFX: thunder]\nALEX: five\n[SFX: page turn]\nALEX: six';
      load(VIS); run = readerStart(); await sleep(50); $$('#perform .blk.speech')[1].click(); await sleep(50); deckNext(); await run; await sleep(50); ok(ids() === 'thunder', 'after a jump, text order still holds: ' + ids());
      for (let i = 0; i < 60 && readerActive(); i++) await sleep(50); ok(ids() === 'thunder,paper', 'and nothing is lost: ' + ids());
      load(VIS); run = readerStart(); await sleep(350); deckRestart(); deckNext(); ok(ids() === 'thunder', 'and after Restart: ' + ids()); readerStop(); await run;
      load('ALEX: one\nVISUAL: sky [SFX: thunder]'); run = readerStart(); await sleep(30); deckRestart(); deckNext(); ok(ids() === 'thunder', 'with no cue line after it: ' + ids()); readerStop(); await run;
      // a place is never carried into a changed text, with cues already passed
      const NEW = '[SFX: thunder]\nALEX: a\n[SFX: ocean waves]\nALEX: b\n[SFX: birds]\nALEX: c', swap = async () => { editor().value = NEW; refreshAnalysis(); };
      load(S3); run = readerStart(); await sleep(30); deckNext(); deckNext(); readerPause(); await run; played.length = 0; await swap(); deckNext(); ok(ids() === 'thunder', 'Next after a change starts at the top: ' + ids());
      load(S3); run = readerStart(); await sleep(30); deckNext(); deckNext(); readerPause(); await run; played.length = 0; await swap(); deckReplay(); ok(!ids() && !readerActive(), 'Replay after a change plays nothing nobody heard: ' + ids());
      load(S3); run = readerStart(); await sleep(30); deckNext(); deckNext(); await swap(); await run; ok(deck.i === 0 && deck.last === -1, 'the reader noticing it resets the deck: ' + deck.i);
      // the same label decides which cue a chip is
      load('ALEX: **SFX:** rain [SFX: door knock] one\n[SFX: page turn]\nALEX: two'); run = readerStart(); await sleep(30); await run; ok(ids() === 'knock,paper', 'an odd line plays what the chip says: ' + ids());
      ok(state.readSeq.filter(x => x.label).map(x => x.label + ':' + x.cue).join() === 'door knock:1,page turn:2', 'and keeps its number: ' + JSON.stringify(state.readSeq.map(x => [x.label, x.cue])));
      // the panel after a reading, and Restart in the middle of a cue
      setTool('cues'); load(S3); run = readerStart(); await sleep(30); deckNext(); deckNext(); deckNext(); readerStop(); await run; ok(/back to the first cue/.test($('#deck-box').textContent), 'the deck says what Next will do now: ' + $('#deck-box').textContent.slice(0, 60));
      load('[SFX: page turn]\n[SFX: door knock]\nALEX: one'); run = readerStart(); await sleep(50); deckRestart(); deckNext(); ok(ids() === 'paper,knock', 'Restart while a cue sounds: Next is the one after it: ' + ids()); readerStop(); await run; await sleep(200);
      ok(deck.last === 1, 'setup'); load(S3); run = readerStart(); await sleep(550); deckRestart(); ok(deck.last === -1, 'Restart forgets what was heard'); ACTIONS['deck-rec'](); ok(deck.i === 1, 'Record timing starts from the place in the reading: ' + deck.i); deck.rec = null; readerStop(); await run;
      load('[SFX: rain]\nALEX: one\n[SFX: zzqx unmatched]\nALEX: two three'); run = readerStart(); await sleep(500); deckReplay(); ok(ids() === 'rain,rain', 'Replay skips a cue that made no sound: ' + ids()); readerStop(); await run;
      // a recording is never lost
      load(S3); state.project.cueTiming = [{ label: 'kept', t: 1 }]; await saveNow(); ACTIONS['deck-rec'](); deckNext(); deckNext(); await openProject(state.project.id); setEditorMode('perform');
      ok(deck.rec && deck.rec.length === 2 && editor().value === S3, 'opening the script that is open changes nothing: ' + JSON.stringify(deck.rec));
      const home = state.project.id, kept0 = editor().value; await newScript('youtube'); const other = state.project.id;
      ok(!deck.rec, 'another script: not recording'); const onDisk = await api.loadProject(home);
      ok(onDisk.cueTiming[0].label === 'kept' && onDisk.cueTimings.length === 1 && onDisk.cueTimings[0].length === 2 && onDisk.content === kept0, 'the saved timing stays and the new one is kept beside it: ' + JSON.stringify([onDisk.cueTiming, onDisk.cueTimings]));
      await openProject(home); setEditorMode('perform'); ACTIONS['deck-rec'](); deckNext(); await openProject(other); await openProject(home); ok(state.project.cueTimings.length === 2, 'a second interrupted recording replaces nothing: ' + JSON.stringify(state.project.cueTimings));
      setTool('cues'); const press = () => $('[data-action="deck-rec-use"]').click(), sizes = () => [state.project.cueTiming, ...state.project.cueTimings].map(t => t.length).join(), seen = [sizes()]; for (let i = 0; i < 3; i++) { press(); seen.push(sizes()); }
      ok(new Set(seen.slice(0, 3).map(x => x[0] + x)).size === 3 && seen[3] === seen[0], 'switching goes round and loses none: ' + seen.join(' | ')); await api.deleteProject(other); setEditorMode('perform');
      const evil = normalizeProject({ ...state.project, cueTiming: { length: '<img id=evil3>' }, cueTimings: { length: '<img id=evil4>' } }); ok(Array.isArray(evil.cueTiming) && Array.isArray(evil.cueTimings) && !evil.cueTimings.length, 'a project file cannot pass something else off as a recording: ' + JSON.stringify([evil.cueTiming, evil.cueTimings]));
      const odd = normalizeProject({ ...state.project, cueTimings: [null, 5, [], [{ label: 7, t: 'x' }, null, { label: 'a', t: 2, extra: 1 }, { label: 'b', t: -3 }]] }); ok(JSON.stringify(odd.cueTimings) === JSON.stringify([[{ label: '7', t: 0 }, { label: 'a', t: 2 }, { label: 'b', t: 0 }]]), 'and its entries are text and times: ' + JSON.stringify(odd.cueTimings));
      state.settings.hotkeys.global = false; await setView('settings'); $('[data-action="hk-global-on"]').click(); ok(state.settings.hotkeys.global && !$('[data-action="hk-global-on"]') && $('#hk-global').checked, 'one press turns on Work in other apps');
      $('#hk-global').click(); await sleep(20); ok(!state.settings.hotkeys.global && !!$('[data-action="hk-global-on"]'), 'the help follows the switch');
      state.settings.hotkeys.global = true; hkFailed = ['F9']; renderSettings(); ok(/F9 is taken by another app/.test($('#hk-deck').textContent), 'a key that could not be registered is named'); hkFailed = []; state.settings.hotkeys.global = false; await applyHotkeys(); await setView('studio'); setEditorMode('perform');
      // and with the table read
      const rate0 = state.settings.readRate, timing0 = state.project.cueTiming; state.settings.readRate = 1;
      const T3 = '[SFX: page turn]\n[PAUSE 0.3s]\n[SFX: door knock]\n[PAUSE 0.3s]\n[SFX: rain]';
      load(T3); run = tableRead(0); await sleep(250); ok(deck.i === 1, 'table read: Next follows: ' + deck.i); deckNext(); await run; ok(ids() === 'paper,knock,rain', 'table read: once each: ' + ids());
      load(T3); run = tableRead(0); await sleep(200); editor().value += '\nSAM: more'; refreshAnalysis(); await run; ok(ids() === 'paper' && !state.reading, 'an edit stops the table read: ' + ids()); readMode = 'reader';
      load(T3); state.settings.readSfx = false; run = tableRead(0); await sleep(250); ok(!ids() && deck.i === 0, 'table read, sounds off: Next is the user’s: ' + deck.i); stopRead(); await run; state.settings.readSfx = true;
      load('[SFX: page turn]\n[PAUSE 0.5s]\n[SFX: door knock]\n[PAUSE 0.3s]\n[SFX: rain]'); run = tableRead(0); for (let i = 0; i < 200 && state.readAt !== 3; i++) await sleep(20); deckRestart(); ok(deck.i === 2, 'table read: Restart is from its place: ' + deck.i); stopRead(); await run; readMode = 'reader';
      { const p1 = Sound.play; Sound.play = () => { throw new Error('broken sound'); }; load(T3); let err = ''; await tableRead(0).catch(e => { err = e.message; }); Sound.play = p1; ok(err === 'broken sound' && !state.reading, 'a table read that fails lets go of everything: ' + err + ' ' + state.reading); stopRead(); readMode = 'reader'; }
      load(T3); deck.i = 2; deck.last = 1; deck.rec = [{ label: 'x', t: 1 }]; state.project.cueTiming = [{ label: 'kept', t: 1 }]; deck.done.add(1);
      await openProjectObj(state.project); setEditorMode('perform');
      state.project.cueTimings = []; ok(deck.i === 0 && deck.last === -1 && !deck.done.size && !deck.rec && state.project.cueTiming[0].label === 'kept', 'opening a script resets the deck and keeps its saved timing: ' + JSON.stringify(deck));
      state.project.cueTiming = []; deck.rec = [{ label: 'fresh', t: 1 }]; await openProjectObj(state.project);
      ok((await api.loadProject(state.project.id)).cueTiming.map(x => x.label).join() === 'fresh', 'a recording is kept, on disk, with the script it was made in');
      const was = state.project; deck.rec = [{ label: 'x', t: 1 }]; state.project = null; await openProjectObj(was); ok(state.project === was && !deck.rec, 'and a deleted script does not block opening another');
      setEditorMode('perform'); load(S3); run = readerStart(); await sleep(30); deckNext(); deckNext(); deckNext(); ok(/last cue/.test(deckHTML()), 'the deck says when there are no more'); readerStop(); await run;
      await setView('settings'); state.settings.hotkeys.global = false; renderSettings();
      ok(/Stream Deck/.test($('#settings-body').textContent) && /turn on .Work in other apps/i.test($('#settings-body').textContent), 'Settings explains the Stream Deck button');
      const hk = { ...state.settings.hotkeys }; $('[data-action="hk-capture"][data-a="next"]').click(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'F13', bubbles: true }));
      ok(state.settings.hotkeys.next === 'F13' && $('#settings-body').textContent.includes('set to F13'), 'F13 can be captured, and the steps name it');
      const tried = await Promise.all(['F13', 'F18', 'F24'].map(k => api.setHotkeys({ global: true, next: k }).then(r => !r.failed.length)));
      ok(tried.some(Boolean), 'the extended keys can be registered'); Object.assign(state.settings.hotkeys, hk); await applyHotkeys(); await setView('studio');
      state.project.cueTiming = timing0; state.settings.readRate = rate0;
    } catch (e) { errs.push(e.message); } finally {
      readerStop(); Sound.play = play0; state.settings.readSfx = sfx0; brief().wpm = wpm0;
      editor().value = text; refreshAnalysis(); syncWpm(); setEditorMode('edit'); $('#toasts').innerHTML = toast0;
    }
    return errs.join(' | ');
  },
  /** Following, takes, music and making a script longer, with stand-ins for the microphone, the models and the AI. */
  async performing() {
    const errs = [], ok = (c, m) => { if (!c) errs.push(m); }, until = async (f, ms = 3000) => { for (const t = performance.now(); performance.now() - t < ms; await sleep(20)) if (f()) return true; return false; };
    const keep = { text: editor().value, play: Sound.play, call: callAI, hear: { ...hear }, make: { ...makeApi }, packs: packState, set: JSON.stringify(state.settings), ov: state.project.sfxOverrides, lib: [...state.sounds, ...state.takes, ...state.tracks], ready: {}, runs: state.project.runs, type: brief().type, wpm: brief().wpm, toasts: $('#toasts').innerHTML };
    const all = JSON.parse(JSON.stringify(packState)); for (const p of Object.values(all)) p.ready = true;
    const noise = secs => { let b = 0; return Wav.encode([Float32Array.from({ length: 48000 * secs }, (_, i) => { b = b * 0.3 + (Math.random() - 0.5) * 0.7; return b * Math.exp(-i / 48000 / secs * 5); })], 48000); };
    try {
      // the real microphone path: the worklet loads and gives a tenth of a second at a time (a tone stands in for the device: the user's microphone is never opened by a check)
      { const gum = navigator.mediaDevices.getUserMedia, c = new AudioContext(), osc = c.createOscillator(), to = c.createMediaStreamDestination(); osc.connect(to); osc.start(); await c.resume(); let asked = null; navigator.mediaDevices.getUserMedia = async o => { asked = o; return to.stream; };
        let n = 0, loud = 0; const m = await openMic(x => { n += x.length === 1600 ? 1 : -99; loud = Math.max(loud, ...x); }, () => {}); ok(await until(() => n > 12), 'microphone: ' + n + ' pieces'); ok(loud > 0.001, 'microphone: only silence ' + loud); m.close(); await sleep(250); const was = n; await sleep(300); ok(n === was && to.stream.getTracks().every(t => t.readyState === 'ended'), 'microphone: still open after it was closed'); ok(asked.audio.noiseSuppression === false, 'whispering is not filtered out'); navigator.mediaDevices.getUserMedia = gum; c.close(); }

      // following: the reader stands still until a word is said, and each sound plays when it is reached
      const plays = []; Sound.play = t => { plays.push(t.id); return sleep(30); };
      let seg = 0, opened = 0, closed = 0; hear.start = async () => ++seg; hear.stop = () => {}; hear.send = () => {}; hear.mic = async () => { opened++; return { close() { closed++; } }; };
      gotPacks(all); state.settings.follow = true; state.settings.followLead = 0; state.settings.readSfx = true; state.settings.aiVoice = false; state.project.sfxOverrides = {}; state.sfxLib = [];
      const say = text => gotHeard({ seg, text, lag: 100 });
      setEditorMode('perform'); editor().value = 'ALEX: The old harbour was quiet tonight.\n[SFX: door knock]\nSAM: Somebody must be standing outside there.\n[SFX: rain]\nALEX: Then we should open it and see.'; brief().wpm = 320; refreshAnalysis();
      ok($('#follow-on').checked === false || followOn(), 'the switch shows the setting'); followShow(); ok($('#follow-on').checked, 'the switch is on');
      let run = readerStart(0); ok(await until(() => following && following.ready), 'it listens'); await sleep(400);
      ok(reader.i === 0 && reader.w === 0 && !plays.length, 'nothing moves before a word is said: ' + [reader.i, reader.w, plays]);
      say('the old harbour'); ok(await until(() => reader.w === 3), 'three words on: ' + reader.w); ok(!plays.length, 'no sound too early');
      say('the old harbour was quiet tonight'); ok(await until(() => plays.length === 1 && reader.i === 2), 'the sound plays when its place is reached: ' + [plays, reader.i]);
      ok(/quiet tonight/.test($('#follow-state').textContent), 'what was heard is shown: ' + $('#follow-state').textContent);
      // off and on again while reading: the place is kept and the sounds are not cut
      let cut = 0; const stop0 = Sound.stopAll; Sound.stopAll = (...a) => { cut++; return stop0.apply(Sound, a); };
      const was = opened; await setFollow(false); await run; ok(await until(() => reader.token && closed === was) && !following && !$('#follow-on').checked, 'off: the microphone closes and the reading goes on');
      ok(await until(() => reader.w > 1), 'off: it moves by the clock'); await setFollow(true); ok(await until(() => following && following.ready) && opened === was + 1, 'on again'); ok(reader.token && reader.i >= 2 && !cut, 'the place and the sounds are kept: ' + [reader.i, cut]); Sound.stopAll = stop0;
      const knocks = plays.length; seg++; say('the old harbour was quiet tonight and'); ok(await until(() => plays.length > knocks), 'going back is followed, and its sound plays again: ' + reader.i);
      const before = plays.filter(x => x === 'rain').length; seg++; say('somebody must be standing outside there then we should'); ok(await until(() => reader.i >= 4), 'going ahead is followed: ' + reader.i); ok(plays.filter(x => x === 'rain').length <= before + 1, 'a sound plays once');
      hearing.onLost('gone'); ok(!reader.token && reader.paused && !following, 'a lost microphone pauses and keeps the place'); readerStop();
      // the last words of a part are often misheard (a year, a name): the silence after them counts, and the script ends
      editor().value = 'ALEX: It was built in 1995.\n[SFX: door knock]\n(beat)\nSAM: Nobody lives there now.'; refreshAnalysis(); plays.length = 0; run = readerStart(0); await until(() => following && following.ready);
      say('it was built in'); await sleep(900); ok(!plays.length, 'a pause for effect sets no sound off'); say('it was built in nineteen ninety five'); ok(await until(() => plays.length === 1), 'a misheard last word does not hold the sound back');
      ok(await until(() => state.readSeq[reader.i] && state.readSeq[reader.i].speaker === 'SAM', 5000), 'on to the next line: ' + reader.i); say('it was built in nineteen ninety five nobody lives there cow'); ok(await until(() => !reader.token, 5000), 'and the script ends'); await run;
      // removing the download while it is in use
      run = readerStart(0); await until(() => following && following.ready); const openNow = opened - closed; await api.packRemove('speech'); ok(await until(() => !following && !reader.token && reader.paused) && openNow === 1 && opened === closed, 'removed while following: the microphone closes, the place is kept'); readerStop(true); gotPacks(all);
      // Try it, with following off, leaves nothing running
      { let off = 0; hear.stop = () => { off++; }; state.settings.follow = false; await followModal(); $('[data-action="follow-try"]').click(); ok(await until(() => tryOut), 'Try it listens'); closeModal(); ok(!tryOut && !hearing && off === 1 && opened === closed, 'closing it ends the listener: ' + off); state.settings.follow = true; hear.stop = () => {}; }
      hear.mic = async () => { throw new Error('No microphone is connected.'); }; let why = ''; await readerStart(0).catch(e => { why = e.message; }); ok(/No microphone/.test(why) && !reader.token && !hearing, 'no microphone: said, and not stuck'); readerStop(true);
      gotPacks(Object.fromEntries(Object.entries(all).map(([k, p]) => [k, { ...p, ready: false }]))); ok(!followOn() && !$('#follow-on').checked, 'not installed: off'); await setFollow(true); ok($('#modal-root [data-pack="speech"] [data-action="pack-install"]'), 'switching on offers the download'); closeModal(); gotPacks(all);
      state.settings.follow = false;

      // takes: made, measured, heard, and only then used, in turn
      editor().value = '[SFX: zither gliss]'; refreshAnalysis(); state.project.sfxOverrides = {};
      const made = []; makeApi.make = async (pack, text, s) => { made.push([pack, text, s]); return new Uint8Array(noise(1)); };
      ACTIONS.takes({ dataset: { label: 'zither gliss' } }); takes.source = 'pc'; takes.count = 3; renderTakes(); $('#takes-body [data-action="take-make"]').click();
      ok(await until(() => state.takes.length === 3 && !takes.run, 15000), 'three takes: ' + state.takes.length + ' ' + (takes && takes.status)); ok(new Set(made.map(m => m[1])).size === 3 && made[0][0] === 'sounds', 'each is described differently');
      ok($$('#takes-body [data-action="take-keep"]').length === 3 && !keptFor('zither gliss').length && cuePool('zither gliss').every(s => s.pool !== 'zither gliss'), 'none is used before it was kept');
      $('#takes-body [data-action="take-drop"]').click(); ok(await until(() => state.takes.length === 2), 'Reject removes it'); const bad = state.takes[0]; bad.checks = ['Muffled']; renderTakes();
      ok(/Muffled/.test($('#takes-body').textContent) && /Keep all 1 /.test($('#takes-body').textContent), 'a measured fault is named and not kept with the rest'); $$('#takes-body [data-action="take-keep"]')[0].click(); await until(() => keptFor('zither gliss').length === 1); $$('#takes-body [data-action="take-keep"]')[0].click(); ok(await until(() => keptFor('zither gliss').length === 2), 'kept');
      closeModal(); plays.length = 0; for (let i = 0; i < 6; i++) { const said = cueMatch('zither gliss').id; playCueLabel('zither gliss'); ok(plays.at(-1) === said, 'what was announced is what plays'); }
      ok(new Set(plays).size === 2 && plays.every((p, i) => !i || p !== plays[i - 1]), 'takes alternate: ' + plays);
      // bought ones: the price first, and an edit voids it
      let asks = 0; const buys = []; makeApi.cost = async items => { asks++; return { id: 'q' + asks, sounds: items.length, credits: 160 * items.length, left: 5000 }; }; makeApi.buy = async (q, i) => { buys.push([q, i]); return new Uint8Array(noise(1)); };
      const info = voiceInfo; voiceInfo = { ...info, key: 'saved' }; ACTIONS.takes({ dataset: { label: 'zither gliss' } }); ACTIONS['take-source']({ dataset: { v: 'elevenlabs' } }); takes.count = 2; renderTakes();
      ok(!$('#takes-body [data-action="take-make"]'), 'no buying before the cost is shown'); $('#takes-body [data-action="take-cost"]').click(); ok(await until(() => $('#takes-body [data-action="take-make"]')), 'the cost'); ok(/Make 2 for 320 credits/.test($('#takes-body').textContent), $('#takes-body').textContent.slice(0, 200));
      $('#take-text').value = 'another thing'; $('#take-text').dispatchEvent(new Event('input', { bubbles: true })); ok(!$('#takes-body [data-action="take-make"]') && !buys.length, 'an edit voids the price');
      $('#takes-body [data-action="take-cost"]').click(); await until(() => $('#takes-body [data-action="take-make"]')); $('#takes-body [data-action="take-make"]').click(); ok(await until(() => state.takes.length === 2 && !takes.run, 15000), 'bought takes wait to be checked'); ok(JSON.stringify(buys) === '[["q2",0],["q2",1]]', 'each bought once: ' + JSON.stringify(buys)); closeModal(); voiceInfo = info;

      // a bought sound that could not be stored is kept and stored later, not bought again
      { const shop = voiceInfo, store = makeApi.store; voiceInfo = { ...shop, key: 'saved' }; buys.length = 0; for (const t of [...state.takes]) state.sfxLib = await makeApi.remove(t.id); makeApi.store = async () => { throw new Error('disk full'); }; ACTIONS.takes({ dataset: { label: 'zither gliss' } }); ACTIONS['take-source']({ dataset: { v: 'elevenlabs' } }); takes.count = 1; renderTakes();
        $('#takes-body [data-action="take-cost"]').click(); await until(() => $('#takes-body [data-action="take-make"]')); $('#takes-body [data-action="take-make"]').click(); ok(await until(() => $('#takes-body [data-action="take-save"]'), 15000) && /disk full/.test(takes.status), 'a sound that was paid for is not lost: ' + (takes && takes.status));
        makeApi.store = store; $('#takes-body [data-action="take-save"]').click(); ok(await until(() => state.takes.length === 1, 15000) && buys.length === 1 && !unsaved.length, 'stored later, bought once: ' + buys.length); closeModal(); voiceInfo = shop; }
      // a cue with a very long name finds its takes; and takes are found on the Sounds page when their cue is gone
      { const long = 'zither gliss ' + 'very slowly and softly '.repeat(6) + 'end'; await storeTake({ label: long, n: 1, text: 'x' }, noise(1), 'pc'); ok(waitingFor(long).length === 1, 'a long name: waiting'); renderSounds(); const row = $('#library-list [data-action="take-keep"][data-id="' + waitingFor(long)[0].id + '"]'); ok(row && !takes, 'listed on the Sounds page'); row.click(); ok(await until(() => keptFor(long).length === 1) && cuePool(long)[0] === keptFor(long)[0], 'a long name: kept and used');
        const left = state.takes.length; renderSounds(); $('#library-list [data-action="take-drop"]').click(); ok(await until(() => state.takes.length === left - 1), 'Reject works there too'); }
      // Stop on the PC that receives: the music from the other PC ends, and its next change of level does not bring it back
      { const A = window.Audio, all = []; window.Audio = function (u) { const a = new A(u); all.push(a); return a; }; const blob = new Blob([noise(3)], { type: 'audio/wav' }), vol = state.settings.sfxVolume; Sound.musicAs({ id: 'far', blob }, 0.001, 'g'); ok(await until(() => all.length === 1 && !all[0].paused), 'received music plays'); ACTIONS['stop-sounds'](); ok(await until(() => all.every(a => a.paused)), 'Stop ends received music'); Sound.musicAs({ id: 'far', blob }, 0.002, 'g'); await sleep(200); ok(all.length === 1 && all[0].paused, 'a new level does not bring it back'); Sound.musicAs(null, 0, 'g'); Sound.musicAs({ id: 'far', blob }, 0.001, 'g'); ok(await until(() => all.length === 2), 'turned on again there: it plays'); Sound.musicAs(null, 0, 'g');
        Sound.setVolume(0); let said = 0; const lost = Sound.onMusicLost; Sound.onMusicLost = () => { said++; lost(); }; Sound.music({ id: 'gone', path: 'C:/no/such/track.wav' }, 1); ok(await until(() => said === 1) && !Sound.musicOn() && /off/.test($('#music-btn').textContent), 'a missing track: off, and said'); Sound.onMusicLost = lost; Sound.setVolume(vol); window.Audio = A; }

      // longer, in parts
      const lines = n => Array.from({ length: n }, (_, i) => 'ALEX: Fresh passage ' + Math.random().toString(36).slice(2) + ' ' + 'about the sea and the long night '.repeat(6) + i + '.').join('\n');
      const prompts = []; callAI = async (m, s, u) => { prompts.push(u); const z = /lines (\d+) (?:and|to) (\d+)/.exec(u); return '@@ AFTER ' + z[2] + '\n' + lines(13) + '\n@@ END'; };
      const prov = primaryMember().provider, rdy = state.providers[prov].ready; state.providers[prov].ready = true; keep.ready = { prov, rdy };
      const START = 'ALEX: One quiet evening by the sea.\n\nSAM: ' + 'and so it went on and on '.repeat(40) + '.\n\nALEX: The end.'; editor().value = START; refreshAnalysis(); const base = wordsOf(START);
      ACTIONS.expand(); longer.target = base + 1600; renderLonger(); ok(/about 3 parts/.test($('#longer-plan').textContent), $('#longer-plan').textContent); $('[data-action="longer-go"]').click();
      ok(await until(() => longer && longer.last && !longer.run, 8000), 'it ends'); ok(prompts.length >= 2 && Math.abs(wordsOf(longerText(longer)) - longer.target) < longer.target * 0.15, 'parts until the length is reached: ' + prompts.length + ' parts, ' + wordsOf(longerText(longer)) + ' of ' + longer.target);
      ok(editor().value === START, 'the script is untouched until Use'); const had = prompts.length; $('[data-action="longer-more"]').click(); ok(longer.target > wordsOf(longerText(longer)), 'further than the goal'); $('[data-action="longer-go"]').click(); ok(await until(() => prompts.length > had && !longer.run, 8000), 'it goes on');
      const boxes = $$('[data-longer]'); boxes[0].click(); ok(longer.skip.size === 1 && !$$('[data-longer]')[0].checked, 'one is left out'); const want = longerText(longer); $('[data-action="longer-use"]').click();
      ok(editor().value === want && START.split('\n').filter(Boolean).every(l => want.includes(l)) && wordsOf(want) > base + 1000, 'used, with every old line in it'); ok(state.project.snapshots.some(s => s.text === START || s.content === START), 'the old version is in History');
      const btn = $$('#toasts button').at(-1); btn.click(); ok(editor().value === START, 'Undo');
      prompts.length = 0; callAI = async () => { prompts.push(1); throw new Error('offline'); }; ACTIONS.expand(); longer.target = base + 900; await expandRun(longer); ok(prompts.length === 1 && /offline/.test(longer.status) && editor().value === START, 'an error stops it: ' + longer.status); closeModal();
    } catch (e) { errs.push(e.stack || e.message); } finally {
      closeModal(); readerStop(); Sound.play = keep.play; callAI = keep.call; Object.assign(hear, keep.hear); Object.assign(makeApi, keep.make); if (keep.ready.prov) state.providers[keep.ready.prov].ready = keep.ready.rdy;
      for (const t of [...state.takes, ...state.sounds].filter(s => s.pool && s.pool.startsWith('zither gliss'))) await api.sfxRemove(t.id);
      state.sfxLib = keep.lib; state.project.sfxOverrides = keep.ov; state.project.runs = keep.runs; Object.assign(state.settings, JSON.parse(keep.set)); gotPacks(keep.packs); brief().wpm = keep.wpm; editor().value = keep.text; refreshAnalysis(); syncWpm(); setEditorMode('edit'); $('#toasts').innerHTML = keep.toasts;
    }
    return errs.join(' | ');
  },
  /** Called by the smoke run while the window is hidden: the pace must not fall back to throttled timers. */
  async readerHidden() {
    const text = editor().value, wpm0 = brief().wpm, play0 = Sound.play;
    Sound.play = () => sleep(10);
    try {
      setEditorMode('perform'); editor().value = 'ALEX: ' + 'word '.repeat(16); brief().wpm = 320; refreshAnalysis();
      const t0 = performance.now(), run = readerStart();
      await run;
      const ms = performance.now() - t0;
      return Math.abs(ms - 3000) < 200 || Math.round(ms) + ' ms for 3000 ms of words (visibility ' + document.visibilityState + ')';
    } finally { readerStop(); Sound.play = play0; brief().wpm = wpm0; editor().value = text; refreshAnalysis(); syncWpm(); setEditorMode('edit'); }
  },
  async show(v) {
    if (v === 'scene') {
      const b = brief(); this.keep = JSON.parse(JSON.stringify(b));
      b.type = 'asmr'; b.scene = { location: 'A lighthouse in a winter storm', describe: 'Someone kind looking after me until the storm passes. Cozy, safe, a little mysterious.', context: 'Last night your boat went down. You woke by the stove.' };
      b.characters[0] = { name: 'Wren', notes: 'soft-spoken keeper', lore: 'Keeper of the lantern archive. Owes a debt to the sea and never says why.' };
      await setView('studio'); renderBrief(); $('[data-bind="brief.scene.location"]').closest('.card').scrollIntoView(); return;
    }
    if (v === 'reader') {
      if (this.keep) { state.project.brief = this.keep; renderBrief(); }
      await setView('studio'); setEditorMode('perform'); readerStart(); await sleep(900); readerPause(); return;
    }
    if (v === 'perform') { await setView('studio'); setEditorMode('perform'); setTool('cues'); return; }
    if (v === 'writers') {
      await setView('studio'); setEditorMode('edit');
      state.settings.engine.mode = 'room'; state.settings.engine.strategy = 'synthesize'; renderBrief();
      const r = { id: uid(), kind: 'generate', title: 'Create · YouTube Video', strategy: 'Draft & Merge', createdAt: Date.now(), status: 'done', lanes: [], final: null };
      for (const [prov, role] of [['anthropic', 'Draft'], ['openai', 'Draft'], ['gemini', 'Draft'], ['anthropic', 'Merge']]) r.lanes.push({ id: uid(), provider: prov, model: defModel(prov), role, name: role + ' · ' + pname(prov), status: 'done', text: editor().value.slice(0, 600) });
      r.final = r.activeLane = r.lanes[3].id;
      state.project.runs.unshift(r); setTool('runs'); return;
    }
    if (v === 'lab-design') { await setView('lab'); $('#lab-design-out').scrollIntoView({ block: 'center' }); return; }
    if (v === 'light') { state.settings.theme = 'light'; applySettings(); await setView('studio'); setEditorMode('edit'); setTool('length'); return; }
    if (v === 'studio') { await setView('studio'); setEditorMode('edit'); setTool('assist'); return; }
    if (v === 'scripts') { await setView('scripts'); lookAt({ title: 'The lamp by the window', author: 'Wren', text: 'Free to use, please credit me.\n\n(door opens)\nOh, you are soaked. Come in, sit by the fire.\n\nLet me pour you some tea. Listen to the rain for a moment.\n\n(long pause)\n\nNow I will brush your hair, slowly.' }); return; }
    if (v === 'models') {
      await setView('providers');
      state.providers.openai.models = ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-5', 'gpt-5-mini', 'o3', 'o4-mini', 'chatgpt-4o-latest', 'gpt-4-turbo', 'gpt-3.5-turbo'];
      renderProviders(); openModelMenu($('#provider-grid .pv:nth-child(2) .combo-btn')); return;
    }
    await setView(v);
  },
};

// After every script has loaded: startup uses what the later ones define.
addEventListener('DOMContentLoaded', () => init().catch(e => { console.error(e); toast('Startup error: ' + cleanErr(e), 'err'); }));
