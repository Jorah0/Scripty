/* Takes: several different sounds for one cue, made on this PC, bought from ElevenLabs or found as free recordings. Each is measured, then waits
   until the user has heard and kept it. Also here: the downloads these need, and the background music. */
'use strict';
const makeApi = { make: api.takeMake, buy: api.takeBuy, cost: api.takeCost, store: api.takeStore, keep: api.takeKeep, clip: api.clipAdd, remove: api.sfxRemove }; // swapped out by the self-test

/** Writes a part of a window only when it changed, so that a field in use keeps its caret and a button being pressed its click. */
function drawPart(sel, html) { const el = $(sel); if (el.drawn !== html) { el.drawn = html; el.innerHTML = html; } }
/** What a field shows, unless the user is in it. */
function showValue(sel, v) { const el = $(sel); if (el && el !== document.activeElement) el.value = v; }
/** A question takes the place of the takes or music window: this opens it again afterwards. */
function comeBack() {
  const t = takes, music = !!$('#music-body');
  return () => { if (t) takesModal(t.labels, { text: t.text, seconds: t.seconds, count: t.count, source: t.source }); else if (music) musicModal(); };
}

// ---------- downloads ----------
let packState = {};
const packReady = id => !!(packState[id] && packState[id].ready);
const packSize = n => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB');
function packHTML(id) {
  const p = packState[id];
  if (!p) return '';
  return '<div class="list-row" data-pack="' + esc(id) + '"><div class="meta"><b>' + esc(p.label) + '</b><span>' + esc(p.about) + '</span>' +
    (p.busy ? '<progress max="' + p.size + '" value="' + p.done + '" aria-label="Download of ' + esc(p.label) + '"></progress><span>' + packSize(p.done) + ' of ' + packSize(p.size) + '</span>' : '') + (p.error ? '<span class="take-bad">' + esc(p.error) + '</span>' : '') + '</div>' +
    (p.busy ? '<button class="btn sm" data-action="pack-stop" data-id="' + esc(id) + '">Stop</button>'
      : p.ready ? '<span class="pill ok">Installed</span><button class="btn sm ghost" data-action="pack-remove" data-id="' + esc(id) + '">Remove</button>'
        : '<button class="btn sm ghost" data-action="open-url" data-url="' + esc(p.licence.url) + '" title="The licence of this download">' + esc(p.licence.name) + '</button><button class="btn sm primary" data-action="pack-install" data-id="' + esc(id) + '" title="Downloads it once. By installing it you accept its licence.">' + ic('download') + 'Install (' + packSize(p.left) + ')</button>') + '</div>';
}
function gotPacks(s) {
  const was = packState;
  packState = s;
  for (const el of $$('[data-pack]')) el.outerHTML = packHTML(el.dataset.pack);
  if (Object.keys(s).some(id => !!(was[id] || {}).ready !== s[id].ready)) { followShow(); if (takes) renderTakes(); if ($('#music-body')) renderMusic(); }
}
Object.assign(ACTIONS, {
  'pack-install': async el => { const id = el.dataset.id; gotPacks(await api.packInstall(id)); if (packReady(id)) toast(packState[id].label + ' is installed.', 'ok'); },
  'pack-stop': async el => gotPacks(await api.packStop(el.dataset.id)),
  'pack-remove': async el => {
    const id = el.dataset.id, again = comeBack();
    if (id !== 'speech' && (makingHere || (takes && takes.run))) return toast('Wait until the sounds are made, or stop that first.'); // its files are in use
    try { if (await confirmModal('Remove the downloaded “' + packState[id].label + '” from this PC? Sounds you made stay. You can install it again.', 'Remove')) gotPacks(await api.packRemove(id)); } finally { again(); }
  },
});

// ---------- takes ----------
let takes = null; // the open window: { labels, text, seconds, count, source, quote, jobs, run, status }
const poolKey = K.poolKey;
const ownKey = label => String(label).toLowerCase(); // in sfxOverrides
const unsaved = []; // bought, but could not be stored: { job, data, bad }, kept until it can be; bad: it is not audio Scripty can read
let makingHere = 0; // how many sounds this PC is asked for now
const makeHere = async (...a) => { makingHere++; try { return await makeApi.make(...a); } finally { makingHere--; } };
const waitingFor = label => state.takes.filter(t => t.pool === poolKey(label));
const keptFor = label => state.sfxLib.filter(t => t.pool === poolKey(label));
const passed = t => !(t.checks || []).length;
const TAKE_SOURCES = { pc: 'This PC (free)', elevenlabs: 'ElevenLabs', free: 'Free recordings' };
function takesModal(labels, keep) {
  const all = labels.length > 1;
  openModal({ title: all ? 'Takes for every cue' : 'Takes for “' + labels[0] + '”', wide: true, body: '<div id="takes-body"><div id="takes-from"></div><div id="takes-fields"></div><div class="hint" role="status" id="takes-status"></div><div id="takes-list"></div></div>', onClose: () => { if (takes) takes.run = null; takes = null; Sound.stopAll(); },
    actions: [{ label: 'Stop sound', onClick: () => { Sound.stopAll(); return false; } }, { label: 'Close', primary: true }] });
  takes = { labels, text: all ? '' : labels[0], seconds: 4, count: all ? 3 : 4, source: packReady('sounds') ? 'pc' : 'free', ...keep, quote: null, jobs: null, run: null, status: '' };
  renderTakes();
}
function takeRow(t, waits) {
  const from = t.source ? 'By ' + t.source.creator + ' · ' + t.source.licenseName + (t.source.license === 'by' ? ' (credit required)' : '') : (t.made === 'elevenlabs' ? 'ElevenLabs' : t.made ? 'Made on this PC' : 'Your library') + (t.prompt ? ' · ' + t.prompt : '');
  return '<div class="list-row"><button class="round-play" data-action="take-play" data-id="' + esc(t.id) + '" title="Hear it exactly as it is stored" aria-label="Play ' + esc(t.name) + '">' + ic('play') + '</button><div class="meta"><b>' + esc(t.name) + '</b><span>' + esc((waits && !takes ? 'For “' + t.pool + '” · ' : '') + from) + '</span></div>' +
    (waits ? (t.checks || []).map(c => '<span class="pill warn">' + esc(c) + '</span>').join('') + (passed(t) ? '<span class="pill ok" title="Measured: no distortion, good level, full sound. Whether it is the right sound is for you to hear.">Tested</span>' : '') +
      '<button class="btn sm primary" data-action="take-keep" data-id="' + esc(t.id) + '">Keep</button><button class="btn sm" data-action="take-drop" data-id="' + esc(t.id) + '">Reject</button>'
      : '<span class="pill ok">In use</span><button class="icon-btn" data-action="take-drop" data-id="' + esc(t.id) + '" data-kept="1" title="Remove" aria-label="Remove ' + esc(t.name) + '">' + ic('trash') + '</button>') + '</div>';
}
function renderTakes() {
  const t = takes;
  if (!$('#takes-body') || !t) return;
  const one = t.labels.length === 1, waiting = t.labels.flatMap(waitingFor), good = waiting.filter(passed), n = t.count * t.labels.length, pc = t.source === 'pc';
  const need = pc && !packReady('sounds') ? packHTML('sounds') : t.source === 'elevenlabs' && !voiceUsable() ? '<div class="hint">Add your ElevenLabs API key on the AI page first.</div>' : '';
  const chosen = t.labels.filter(l => state.project.sfxOverrides[ownKey(l)]);
  drawPart('#takes-from', '<div class="row gap wrap"><div class="seg" role="group" aria-label="Where the sounds come from">' + Object.entries(TAKE_SOURCES).map(([k, l]) => '<button data-action="take-source" data-v="' + k + '" class="' + (t.source === k ? 'active' : '') + '" aria-pressed="' + (t.source === k) + '"' + (t.run ? ' disabled' : '') + '>' + l + '</button>').join('') + '</div></div>' + need);
  // without the values: the fields are drawn again only for another source, never while they are typed in
  drawPart('#takes-fields', (one && t.source !== 'free' ? '<div class="field"><label for="take-text">What it should sound like</label><input class="input" id="take-text" maxlength="400" placeholder="e.g. slow knock on a heavy wooden door, close"></div>' : '') +
    '<div class="row gap wrap"><label class="mini">Takes' + (one ? '' : ' per cue') + ' <input class="input take-num" id="take-count" type="number" min="1" max="10"></label>' +
      (t.source === 'free' ? '' : '<label class="mini">Seconds <input class="input take-num" id="take-seconds" type="number" min="0.5" max="30" step="0.5"></label>') + '<span id="take-go" style="display:contents"></span></div>');
  showValue('#take-text', t.text); showValue('#take-count', t.count); showValue('#take-seconds', t.seconds);
  drawPart('#take-go', t.run ? '<button class="btn sm" data-action="take-stop">' + ic('stop') + 'Stop</button>'
    : t.quote ? '<button class="btn sm primary" data-action="take-make">Make ' + t.quote.sounds + ' for ' + t.quote.credits.toLocaleString() + ' credits</button><span class="hint">' + (t.quote.left == null ? '' : 'You have ' + t.quote.left.toLocaleString() + ' left. ') + 'Nothing is made until you press this.</span>'
      : '<button class="btn sm primary" data-action="' + (t.source === 'elevenlabs' ? 'take-cost' : 'take-make') + '"' + (need ? ' disabled' : '') + '>' + (t.source === 'elevenlabs' ? 'Show the cost of ' : t.source === 'free' ? 'Find up to ' : 'Make ') + n + '</button>');
  drawPart('#takes-status', esc(t.status));
  drawPart('#takes-list', (unsaved.length && !t.run ? '<div class="row gap wrap"><span class="hint">' + unsaved.length + ' bought ' + (unsaved.length === 1 ? 'sound was' : 'sounds were') + ' not stored yet. Closing Scripty loses that.</span><button class="btn sm" data-action="take-save">Store now</button></div>' : '') +
    (chosen.length ? '<div class="row gap wrap"><span class="hint">' + (one ? 'You chose one sound for this cue, so only that one plays.' : chosen.length + ' of these cues have one chosen sound, so only that one plays.') + '</span><button class="btn sm" data-action="take-all">Play all takes in turn</button></div>' : '') +
    (waiting.length ? '<div class="row gap wrap"><b>' + waiting.length + ' to check</b><span class="hint">Listen to each one. Nothing plays in your script until you keep it.</span>' + (good.length ? '<button class="btn sm" data-action="take-keep-good">Keep all ' + good.length + ' that passed the test</button>' : '') + '</div>' : '') +
    t.labels.map(l => { const w = waitingFor(l), k = keptFor(l); return w.length + k.length ? (one ? '' : '<h4>' + esc(l) + '</h4>') + w.map(x => takeRow(x, true)).join('') + k.map(x => takeRow(x, false)).join('') : ''; }).join('') +
    (pc && !need ? packHTML('sounds') : '')); // installed: it can be removed here
}
function takesChanged() { renderTakes(); renderToolIf('cues'); if (state.view === 'sounds') renderSounds(); if (state.editorMode === 'perform' && !readerActive() && !state.reading) renderPerform(); }
/** One job per sound, each described a little differently. */
const takeJobs = t => t.labels.flatMap(label => {
  const have = waitingFor(label).length + keptFor(label).length, text = (t.labels.length === 1 && t.text.trim()) || label;
  return Array.from({ length: t.count }, (_, i) => ({ label, seconds: t.seconds, n: have + i + 1, text: K.takePrompt(text, have + i) }));
});
async function storeTake(job, data, made) {
  const { wav, stats } = await toWav(new Uint8Array(data), { level: true }).catch(e => { e.unreadable = true; throw e; });
  if (!wav) return false;
  state.sfxLib = (await makeApi.store(wav, { pool: job.label, name: cap(job.label) + ' ' + job.n, made, prompt: job.text, checks: Clips.takeProblems(stats) })).lib;
  return true;
}
/** Stores what was paid for, oldest first, each taken off the list while it is stored, so that a second call never stores it too. What fails goes back,
    and holds up no other. One that cannot be read would fail every time: only all (Store now) tries it again. Resolves to whether the last one had sound in it. */
async function storeBought(all) {
  const todo = unsaved.filter(x => all || !x.bad); let any = false, err = null;
  for (const x of todo) unsaved.splice(unsaved.indexOf(x), 1);
  for (const x of todo) try { any = await storeTake(x.job, x.data, 'elevenlabs'); } catch (e) { x.bad = !!e.unreadable; unsaved.push(x); err = err || e; }
  if (err) throw err;
  return any;
}
async function makeTakes(t) {
  const run = t.run = {}, live = () => t.run === run, bought = t.source === 'elevenlabs', quote = t.quote, jobs = bought ? t.jobs : takeJobs(t);
  const say = s => { t.status = s; if (takes === t) takesChanged(); };
  let made = 0, silent = 0;
  t.quote = null;
  try {
    if (bought) await storeBought(); // while what was paid for cannot be stored, nothing more is bought
    if (t.source === 'free') for (const [i, label] of t.labels.entries()) {
      if (!live()) break;
      say('Searching and testing' + (t.labels.length > 1 ? ' ' + (i + 1) + ' of ' + t.labels.length : '') + ': ' + label);
      const cue = deckCues().find(c => poolKey(c.label) === poolKey(label)), used = new Set([...state.sfxLib, ...state.takes].filter(s => s.source).map(s => s.source.id));
      const list = await bestClips(label, cue && cue.kind === 'music' ? 'music' : 'sfx', false, clipApi.wait * 3);
      for (const c of list.filter(x => x.wav && x.match >= Clips.GOOD && !clipProblems(x).length && !used.has(x.id)).slice(0, t.count)) { if (!live()) break; state.sfxLib = (await makeApi.clip(c.id, c.wav, label, true)).lib; made++; }
    } else for (const [i, job] of jobs.entries()) {
      if (!live()) break;
      say('Making ' + (i + 1) + ' of ' + jobs.length + ': ' + job.label + (i || bought ? '' : '. The first one takes longest.'));
      const data = bought ? await makeApi.buy(quote.id, i) : await makeHere('sounds', job.text + ', high-quality recording', job.seconds);
      if (bought) unsaved.push({ job, data });
      if (bought ? await storeBought() : await storeTake(job, data, 'pc')) made++; else silent++;
    }
    say((made ? made + (made === 1 ? ' take is' : ' takes are') + ' ready to check.' : t.source === 'free' ? 'No more free recordings matched well enough. Try another source.' : 'Nothing was made.') + (silent ? ' ' + silent + ' came out silent and ' + (silent === 1 ? 'was' : 'were') + ' left out.' : ''));
  } catch (e) { say((made ? made + ' ready to check. Then: ' : '') + cleanErr(e)); if (takes !== t) toast(cleanErr(e), 'err'); } finally {
    if (live()) t.run = null;
    if (takes === t) takesChanged(); else { renderToolIf('cues'); if (made) toast(made + (made === 1 ? ' new take is' : ' new takes are') + ' waiting for you to check.', 'ok'); }
  }
}
document.addEventListener('input', e => {
  const el = e.target, t = takes;
  if (!t || !/^take-(text|count|seconds)$/.test(el.id)) return;
  if (el.id === 'take-text') t.text = el.value; else if (!el.value || !el.validity.valid) return; else if (el.id === 'take-count') t.count = Number(el.value); else t.seconds = Number(el.value);
  t.quote = null; renderTakes(); // an edit changes the price, so the one that was shown is void
});
/** A number that cannot be used goes back to the last good one. Nothing is redrawn here: this comes between the press and the release on a button. */
document.addEventListener('change', e => { const el = e.target; if (takes && /^take-(count|seconds)$/.test(el.id) && (!el.value || !el.validity.valid)) el.value = el.id === 'take-count' ? takes.count : takes.seconds; });
let auditioned = null; // the sound tried from a window, while it plays
const takeOf = id => [state.takes, state.sfxLib, state.tracks].flat().find(x => x.id === id);
Object.assign(ACTIONS, {
  takes: el => takesModal([el.dataset.label]),
  'takes-all': () => { const l = [...new Map(deckCues().map(c => [poolKey(c.label), c.label])).values()]; return l.length ? takesModal(l) : toast('No cues yet.'); },
  'take-source': el => { takes.source = el.dataset.v; takes.quote = null; takes.status = ''; renderTakes(); },
  'take-cost': async () => {
    const t = takes, jobs = takeJobs(t), q = await makeApi.cost(jobs.map(j => ({ text: j.text, seconds: j.seconds })));
    if (takes !== t) return;
    if (q.sounds !== jobs.length) return toast('That is too many at once. Choose fewer takes: ' + q.sounds + ' sounds at most.', 'err');
    t.jobs = jobs; t.quote = q; renderTakes();
  },
  'take-make': () => (takes.run ? null : makeTakes(takes)),
  'take-save': async el => { el.disabled = true; try { await storeBought(true); if (takes) takes.status = ''; } finally { el.disabled = false; takesChanged(); } }, // by hand: a list that is the same as before is not drawn anew
  'take-stop': () => { if (takes.run) { takes.run = null; takes.status = 'Stopping after this one…'; renderTakes(); } },
  'take-play': el => { const s = takeOf(el.dataset.id); Sound.stopAll(); if (s) { const p = auditioned = Sound.play({ id: 'take-test', path: s.path, volume: s.volume, plain: true }, 30); p.then(() => { if (auditioned === p) auditioned = null; }); } },
  'take-keep': async el => { state.sfxLib = await makeApi.keep([el.dataset.id]); takesChanged(); },
  'take-keep-good': async () => { state.sfxLib = await makeApi.keep(takes.labels.flatMap(waitingFor).filter(passed).map(t => t.id)); takesChanged(); },
  'take-drop': async el => {
    const t = takes, s = takeOf(el.dataset.id), kept = !!el.dataset.kept, again = comeBack();
    if (!s) return;
    if (kept && t && t.run) return toast('Wait until the new takes are made, or stop that first.');
    Sound.stopAll();
    if (kept && !(await confirmModal('Remove “' + s.name + '” from your library? Every script that uses it loses it.', 'Remove'))) return again();
    state.sfxLib = await makeApi.remove(s.id);
    if (kept) again();
    takesChanged();
  },
  'take-all': () => { for (const l of takes.labels) delete state.project.sfxOverrides[ownKey(l)]; markDirty(); takesChanged(); },
});

// ---------- background music ----------
const musicMake = { text: 'calm ambient pad, slow, warm, no drums', seconds: 60, busy: false, status: '' };
const musicTrack = () => state.tracks.find(t => t.id === state.project.music.id) || null;
function musicShow() {
  const b = $('#music-btn'), on = !!Sound.musicOn();
  b.textContent = 'Music: ' + (on ? 'on' : 'off'); b.setAttribute('aria-pressed', String(on));
  if ($('#music-body')) renderMusic();
}
/** Files over 60 MB are not sent ahead to a link that plays there itself. */
const musicTooBig = () => routeLinks.tooBig.includes(state.project.music.id) && routeLinks.rows.some(l => l.on && l.method === 'there');
const TOO_BIG = 'This track is too large for your OBS links set to “Play there” (60 MB, about 3½ minutes of stereo). Set them to Live under Routing, or use a shorter track.';
/** Stop: everything heard here, also what another PC sends. */
function stopSounds() { musicOff(); Sound.hushMusic(); Sound.stopAll(true); }
function musicOff() { if (Sound.musicOn()) { Sound.music(null); musicShow(); } }
function musicToggle() {
  if (Sound.musicOn()) return musicOff();
  if (!musicTrack()) return musicModal();
  Sound.music(musicTrack(), state.project.music.volume); musicShow();
  if (musicTooBig()) toast(TOO_BIG, 'err');
}
function musicModal() {
  openModal({ title: 'Background music', wide: true, onClose: () => { if (auditioned) Sound.stopAll(); /* only what was tried: a reading may be going on */ }, actions: [{ label: 'Close', primary: true }], body: '<div id="music-body"><div class="hint">One track plays under this script, over and over, here and in your OBS links. It starts only when you turn it on.</div>' +
    '<div class="row gap wrap"><span id="music-on" style="display:contents"></span><label class="mini">Level <input type="range" id="music-volume" min="0" max="1" step="0.01"></label></div>' +
    '<div id="music-list"></div><div id="music-own"></div><div class="hint" role="status" id="music-status"></div><div id="music-pack"></div></div>' });
  renderMusic();
}
function renderMusic() {
  const m = state.project.music, on = !!Sound.musicOn(), M = musicMake, had = document.activeElement && document.activeElement.id === 'music-switch';
  drawPart('#music-on', '<button class="btn sm' + (on ? '' : ' primary') + '" id="music-switch" data-action="music-toggle" aria-pressed="' + on + '"' + (musicTrack() ? '' : ' disabled') + '>' + ic(on ? 'stop' : 'play') + (on ? 'Turn off' : 'Turn on') + '</button>');
  if (had) $('#music-switch').focus();
  showValue('#music-volume', m.volume);
  drawPart('#music-list', (musicTooBig() ? '<div class="hint take-bad">' + TOO_BIG + '</div>' : '') +
    (state.tracks.map(t => '<div class="list-row"><button class="round-play" data-action="take-play" data-id="' + esc(t.id) + '" title="Hear 30 seconds, only on this PC" aria-label="Play ' + esc(t.name) + '">' + ic('play') + '</button><div class="meta"><b>' + esc(t.name) + '</b><span>' + esc(t.prompt ? 'Made on this PC · ' + t.prompt : 'Your file') + '</span></div>' + (t.checks || []).map(c => '<span class="pill warn">' + esc(c) + '</span>').join('') +
      (t.id === m.id ? '<span class="pill ok">Chosen</span>' : '<button class="btn sm" data-action="music-choose" data-id="' + esc(t.id) + '">Choose</button>') + '<button class="icon-btn" data-action="music-remove" data-id="' + esc(t.id) + '" title="Remove" aria-label="Remove ' + esc(t.name) + '">' + ic('trash') + '</button></div>').join('') || '<div class="hint">No music yet. Add a file or let this PC make some.</div>') +
    '<div class="row gap"><button class="btn sm" data-action="music-add">' + ic('upload') + 'Add a music file</button></div>');
  const ready = packReady('music');
  drawPart('#music-own', ready ? '<div class="field"><label for="music-text">Make music on this PC</label><input class="input" id="music-text" maxlength="400"></div><div class="row gap"><label class="mini">Seconds <input class="input take-num" id="music-seconds" type="number" min="10" max="120" step="5"></label><button class="btn sm primary" data-action="music-make">' + ic('sparkles') + 'Make</button></div>' : packHTML('music'));
  showValue('#music-text', M.text); showValue('#music-seconds', M.seconds);
  if (ready) $('#music-own [data-action="music-make"]').disabled = M.busy;
  drawPart('#music-status', esc(M.status));
  drawPart('#music-pack', ready ? packHTML('music') : ''); // installed: it can be removed here
}
const musicSay = s => { musicMake.status = s; if ($('#music-body')) renderMusic(); };
function chooseMusic(id) { state.project.music.id = id; markDirty(); if (Sound.musicOn()) Sound.music(musicTrack(), state.project.music.volume); musicShow(); }
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'music-text') musicMake.text = el.value;
  else if (el.id === 'music-seconds') { if (el.value && el.validity.valid) musicMake.seconds = Number(el.value); } else if (el.id === 'music-volume') { state.project.music.volume = Number(el.value); markDirty(); if (Sound.musicOn()) Sound.music(musicTrack(), state.project.music.volume); }
});
Object.assign(ACTIONS, {
  'music-toggle': () => musicToggle(),
  'music-setup': () => musicModal(),
  'music-choose': el => chooseMusic(el.dataset.id),
  'music-add': async () => {
    const proj = state.project; let bad = '';
    for (const f of await api.sfxPick()) {
      musicSay('Adding ' + f.name + '…');
      try { const { wav } = await toWav(await api.sfxRead(f.token), { level: true }); if (!wav) throw new Error('it is silent'); state.sfxLib = await api.sfxSave(f.token, wav, true); } catch (e) { bad = f.name + ' was not added: ' + cleanErr(e); }
    }
    musicSay(bad);
    if (proj === state.project && !musicTrack() && state.tracks.length) chooseMusic(state.tracks.at(-1).id);
  },
  'music-make': async () => {
    const proj = state.project, text = musicMake.text.trim();
    if (musicMake.busy) return;
    if (!text) return toast('Describe the music first.');
    musicMake.busy = true; musicSay('Making music. This can take a minute…');
    try {
      const { wav, stats } = await toWav(new Uint8Array(await makeHere('music', text, musicMake.seconds)), { level: true });
      if (!wav) throw new Error('It came out silent. Try other words.');
      const r = await makeApi.store(wav, { music: true, name: cap(text.split(',')[0].slice(0, 40)), made: 'pc', prompt: text, checks: Clips.takeProblems(stats) });
      state.sfxLib = r.lib; musicMake.busy = false; musicSay('Done. Listen to it before you use it.');
    } catch (e) { musicMake.busy = false; musicSay(cleanErr(e)); }
    if (proj === state.project && !musicTrack() && state.tracks.length === 1) chooseMusic(state.tracks[0].id);
  },
  'music-remove': async el => {
    const s = takeOf(el.dataset.id);
    if (s && await confirmModal('Remove “' + s.name + '”? Scripts that use it will have no music.', 'Remove')) { if (Sound.musicOn() === s.id) musicOff(); state.sfxLib = await makeApi.remove(s.id); }
    musicModal();
  },
});
async function startTakes() { Sound.onMusicLost = () => { musicShow(); toast('The music file could not be played, so the music is off.', 'err'); }; musicShow(); }
