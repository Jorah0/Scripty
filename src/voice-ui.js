/* AI voices in the window: which character is spoken by which voice, making the lines, playing them. The service itself is in src/core/voice.js (main).
   Off by default: then nothing here changes a reading. Making lines costs money, so it only ever starts from a button that has shown the cost. */
'use strict';
let voiceInfo = { voices: [], models: [], model: '', unused: [], tags: false, left: null, tier: '', key: 'none', made: { files: 0, bytes: 0 } };
let making = false;
const voiceClips = new Map(); // what is made and whole, by speaker's voice and text
const aiVoiceOn = () => !!state.settings && state.settings.aiVoice === true;
const voiceUsable = () => voiceInfo.key !== 'none';
/** A project file can hold anything. */
function cleanVoices(m) {
  const out = {};
  if (m && typeof m === 'object') for (const [who, v] of Object.entries(m).slice(0, 500)) if (who !== '__proto__' && v && typeof v === 'object' && /^[A-Za-z0-9]{8,64}$/.test(v.id)) out[who] = { id: String(v.id), name: String(v.name || v.id).slice(0, 80) };
  return out;
}
const voiceOf = who => { const m = state.project && state.project.aiVoices; return m && Object.hasOwn(m, who) ? m[who] : null; };
const lineOf = it => { const v = it.type === 'speech' ? voiceOf(it.speaker) : null; return v ? { text: it.text, say: it.say, voice: v.id } : null; };
const lineKey = l => l.voice + '\n' + l.text + '\n' + l.say;
/** The finished line for a step of the reading, or null: then it is read as without AI voices. */
function clipFor(it) { if (!aiVoiceOn()) return null; const l = lineOf(it); return (l && voiceClips.get(lineKey(l))) || null; }
const voiceLines = (seq = state.readSeq) => [...new Map(seq.map(lineOf).filter(Boolean).map(l => [lineKey(l), l])).values()].slice(0, 5000);
/** The next lines, so that another PC holds them before they are needed. */
const linesAhead = () => { if (!aiVoiceOn()) return []; const at = state.reading ? state.readAt || 0 : reader.i; return [...new Set(state.readSeq.slice(at).map(clipFor).filter(Boolean).map(c => c.id))].slice(0, 40); };
/** Look up what is made, with the settings as they are now. Never throws: a reading goes on without. */
async function voicesReady(say) {
  if (!aiVoiceOn()) return 0;
  try {
    const lines = voiceLines();
    if (!lines.length) return 0;
    await api.setSettings(state.settings);
    const found = await api.voiceFind(lines);
    let missing = 0;
    lines.forEach((l, i) => { if (found[i]) voiceClips.set(lineKey(l), found[i]); else { voiceClips.delete(lineKey(l)); missing++; } });
    if (missing && say) toast(missing + (missing === 1 ? ' AI line is' : ' AI lines are') + ' not made yet, so ' + (missing === 1 ? 'it is' : 'they are') + ' read as before.', '', { label: 'Make them', fn: () => { stopRead(); readerStop(); makeModal().catch(e => toast(cleanErr(e), 'err')); } });
    return missing;
  } catch (e) { toast('AI voices: ' + cleanErr(e), 'err'); return 0; }
}
const playLine = c => { const n = Number(state.settings.aiVoiceVolume); Sound.play({ id: c.id, path: c.path, volume: n > 0 ? Math.min(2, n) : 1, plain: true }, 0, true); };
/** How long one word of a spoken line stays marked: longer words longer, all together exactly the length of the line. */
function lineWord(c, words, i) {
  const size = w => w.toString().length + 2, all = words.reduce((n, w) => n + size(w), 0);
  return c.seconds * 1000 * (words[i] ? size(words[i]) : 0) / all;
}
/** Table read: the line's own length decides, not the player, so a muted or stopped sound never shortens it. */
async function speakLine(c, token) {
  playLine(c);
  for (const end = performance.now() + c.seconds * 1000; performance.now() < end && state.readToken === token && !readingStale();) await sleep(Math.max(1, Math.min(50, end - performance.now())));
}
function renderVoiceBtn() {
  const b = $('#ai-voice-btn'); if (!b) return;
  b.classList.toggle('hidden', !voiceUsable() && !aiVoiceOn()); b.classList.toggle('primary', aiVoiceOn()); b.setAttribute('aria-pressed', String(aiVoiceOn()));
  b.textContent = 'AI voices'; // on or off is the pressed state and the colour
}
async function setAiVoice(on) {
  if (on && !voiceUsable()) return toast('Add your ElevenLabs API key on the AI page first.', 'err', { label: 'Set up', fn: () => setView('providers') });
  state.settings.aiVoice = !!on;
  saveSettings(); renderVoiceBtn();
  const box = $('#ai-voice-on'); if (box) box.checked = aiVoiceOn(); // only the switch: what is typed beside it stays
  if (on) await voicesReady(readingOn()); else await api.setSettings(state.settings);
}
async function startVoices() { gotVoice(await api.voiceStatus()); }
function gotVoice(s) { voiceInfo = s; renderVoiceBtn(); if (state.view === 'providers') renderVoiceCard(); }
const voiceChanged = debounce(async () => { await api.setSettings(state.settings); gotVoiceNote(await api.voiceStatus()); voicesReady(); }, 400);
/** Only the note, so the field being typed in keeps the cursor. */
function gotVoiceNote(s) { voiceInfo = s; const el = $('#voice-unused'); if (el) el.textContent = voiceNote(); }
const voiceNote = () => (voiceInfo.unused.length ? 'Not sent (this model does not use or accept it, or it is not valid): ' + voiceInfo.unused.join(', ') + '. ' : '') + (voiceInfo.tags ? 'This model reads directions such as (whispering).' : 'This model does not act on directions; Eleven v3 does.');

// ---------- the AI page ----------
function renderVoiceCard() {
  const s = state.settings, i = voiceInfo, n = k => esc(s[k] == null ? '' : s[k]);
  const field = (k, label, attrs, hint) => '<div class="field"><label for="v-' + k + '">' + label + '</label><input class="input" id="v-' + k + '" type="number" ' + attrs + ' data-bind="S:' + k + '" data-type="optnum" placeholder="Default" value="' + n(k) + '"><div class="hint">' + hint + '</div></div>';
  const was = $('#voice-card details'), open = !!was && was.open, typed = $('#voice-key') ? $('#voice-key').value : ''; // a redraw keeps what is open and typed
  const models = i.models.some(m => m.id === i.model) ? i.models : [{ id: i.model, name: i.model }, ...i.models];
  $('#voice-card').innerHTML = '<div class="pv" style="margin-top:14px"><div class="pv-head"><div class="pv-logo" style="background:#111;color:#fff">11</div><div><b>AI voice</b><span>ElevenLabs</span></div><span class="pill ' + (i.key === 'none' ? 'err' : 'ok') + '">' + (i.key === 'saved' ? 'Key saved' : i.key === 'env' ? 'From env' : 'Needs key') + '</span></div>' +
    '<div class="hint">You read, until you switch this on. Then the characters you give an AI voice (Perform, Voices) are spoken by it, and everyone else is read as before. Lines are made once, when you ask, and kept. Only the text of those characters is sent, only to ElevenLabs. Their free plan is for non-commercial use.</div>' +
    '<div class="switch-row"><div>AI voices in readings</div><label class="switch"><input type="checkbox" id="ai-voice-on" aria-label="AI voices in readings"' + (aiVoiceOn() ? ' checked' : '') + '><span></span></label></div>' +
    '<div class="field"><label for="voice-key">' + ic('key') + 'API key</label><div class="row gap"><input class="input" type="password" id="voice-key" autocomplete="off" placeholder="' + (i.key === 'saved' ? '•••••••• saved — paste to replace' : 'Paste your ElevenLabs API key') + '"><button class="btn sm" data-action="voice-key">Save</button>' +
      (i.key === 'saved' ? '<button class="icon-btn" data-action="voice-key-rm" title="Remove key">' + ic('trash') + '</button>' : '') + '<button class="btn sm ghost" data-action="open-url" data-url="https://elevenlabs.io/app/developers/api-keys">' + ic('external') + 'Get a key</button></div>' +
      '<div class="hint">In ElevenLabs you can limit a key to text to speech and to a number of credits.</div></div>' +
    '<div class="row gap wrap"><button class="btn sm" data-action="voice-refresh"' + (voiceUsable() ? '' : ' disabled') + '>' + ic('refresh') + 'Load my voices</button><span class="muted">' + (i.voices.length ? i.voices.length + ' voices' : 'No voices loaded yet') +
      (i.left != null ? ' · ' + i.left.toLocaleString() + ' credits left' + (i.tier ? ' (' + esc(i.tier) + ')' : '') : '') + '</span></div>' +
    '<details class="more"' + (open ? ' open' : '') + '><summary>Voice settings</summary><div class="field"><label for="v-model">Model</label><select class="input" id="v-model" data-bind="S:voiceModel">' + opts(models.map(m => m.id), i.model, models.map(m => m.name)) + '</select><div class="hint" id="voice-unused" aria-live="polite">' + esc(voiceNote()) + '</div></div>' +
      '<div class="two">' + field('voiceStability', 'Stability', 'min="0" max="1" step="any"', 'Lower is more emotional, higher more even.') + field('voiceSimilarity', 'Similarity', 'min="0" max="1" step="any"', 'How closely it keeps to the original voice.') + '</div>' +
      '<div class="two">' + field('voiceStyle', 'Style', 'min="0" max="1" step="any"', 'Exaggerates the voice’s style. 0 is the safest.') + field('voiceSpeed', 'Speed', 'min="0.7" max="1.2" step="any"', '0.7 to 1.2.') + '</div>' +
      '<div class="two">' + field('voiceSeed', 'Seed', 'min="0" max="4294967295" step="1"', 'Same seed and text: closest to the same result.') + '<div class="field"><label for="v-lang">Language code</label><input class="input" id="v-lang" data-bind="S:voiceLang" maxlength="3" pattern="[a-z]{2,3}" placeholder="Automatic" value="' + n('voiceLang') + '"><div class="hint">Two letters, such as en or de.</div></div></div>' +
      '<div class="two"><div class="field"><label for="v-boost">Speaker boost</label><select class="input" id="v-boost" data-bind="S:voiceBoost">' + opts(['', 'on', 'off'], s.voiceBoost || '', ['Default', 'On', 'Off']) + '</select></div><div class="field"><label for="v-norm">Write out numbers</label><select class="input" id="v-norm" data-bind="S:voiceNormalize">' + opts(['', 'on', 'off'], s.voiceNormalize || '', ['Automatic', 'Always', 'Never']) + '</select></div></div>' +
      '<div class="switch-row"><div><div>Act on directions</div><div class="hint">(whispering) is sent as a tag to models that read it.</div></div><label class="switch"><input type="checkbox" aria-label="Act on directions" data-bind="S:voiceTags" data-type="bool"' + (s.voiceTags !== false ? ' checked' : '') + '><span></span></label></div>' +
      '<div class="field"><label for="v-vol">Volume of the AI voices</label><input type="range" id="v-vol" min="0.1" max="2" step="0.05" data-bind="S:aiVoiceVolume" data-type="number" value="' + (Number(s.aiVoiceVolume) || 1) + '"></div>' +
      '<div class="hint">A changed setting makes a line new: it has to be made again. Changing back costs nothing.</div></details>' +
    (i.made.files ? '<div class="row gap wrap"><span class="muted">' + i.made.files + ' lines kept, ' + mb(i.made.bytes) + '</span><button class="btn sm ghost" data-action="voice-clear">' + ic('trash') + 'Delete made lines</button></div>' : '') + '</div>';
  $('#voice-key').value = typed;
}
Object.assign(ACTIONS, {
  'ai-voice': () => setAiVoice(!aiVoiceOn()),
  'voice-key': async () => { const v = $('#voice-key').value.trim(); if (!v) return toast('Paste a key first.'); $('#voice-key').value = ''; gotVoice(await api.voiceSetKey(v)); toast('ElevenLabs key saved and encrypted', 'ok'); ACTIONS['voice-refresh'](); },
  'voice-key-rm': async () => { gotVoice(await api.voiceSetKey('')); toast('Key removed'); },
  'voice-refresh': async () => { try { gotVoice(await api.voiceRefresh()); toast(voiceInfo.voices.length + ' voices loaded', 'ok'); } catch (e) { toast(cleanErr(e), 'err'); } },
  'voice-clear': async () => { if (!(await confirmModal('Delete all made AI lines? Making them again costs credits again.', 'Delete'))) return; voiceClips.clear(); await api.voiceClear(); gotVoice(await api.voiceStatus()); },
});
document.addEventListener('change', e => { if (e.target.id === 'ai-voice-on') setAiVoice(e.target.checked).then(() => { e.target.checked = aiVoiceOn(); }).catch(err => toast(cleanErr(err), 'err')); });

// ---------- the Voices dialog ----------
function aiVoiceRow(who) {
  if (!voiceUsable()) return '';
  const cur = voiceOf(who), known = voiceInfo.voices, all = cur && !known.some(v => v.id === cur.id) ? [{ id: cur.id, name: cur.name + ' (not in your list)', about: '' }, ...known] : known;
  return '<span class="muted">AI voice</span><select class="input" data-ai-voice="' + esc(who) + '" aria-label="AI voice of ' + esc(who) + '"><option value="">None: read as before</option>' +
    all.map(v => '<option value="' + esc(v.id) + '"' + (cur && cur.id === v.id ? ' selected' : '') + '>' + esc(v.name + (v.about ? ' · ' + v.about : '')) + '</option>').join('') + '</select><span></span>' +
    '<button class="icon-btn" data-try-voice="' + esc(who) + '" title="Try this AI voice. The first time costs credits: you are told how many first.">' + ic('play') + '</button>';
}
const aiVoiceNote = () => '<div class="hint">' + (!voiceUsable() ? 'For AI voices, add an ElevenLabs key on the AI page.' : !voiceInfo.voices.length ? 'Load your AI voices on the AI page.' : aiVoiceOn() ? 'AI voices are on.' : 'AI voices are off: you read, and nothing is made. Switch them on in the Perform bar.') + '</div>';
function takeAiVoices(speakers) {
  for (const who of speakers) {
    const sel = $('[data-ai-voice="' + CSS.escape(who) + '"]'); if (!sel) continue;
    const id = sel.value, was = voiceOf(who), v = voiceInfo.voices.find(x => x.id === id);
    if (!id) delete state.project.aiVoices[who];
    else if (v || (was && was.id === id)) state.project.aiVoices[who] = { id, name: v ? v.name : was.name };
  }
  voicesReady();
}
const trying = who => 'Hi, I am ' + who.toLowerCase() + '. This is how I sound.';
async function tryVoice(who) {
  const id = $('[data-ai-voice="' + CSS.escape(who) + '"]').value;
  if (!id) return toast('Choose an AI voice first.');
  if (!aiVoiceOn()) return toast('Switch AI voices on first (Perform bar or AI page).');
  await api.setSettings(state.settings);
  const l = { text: trying(who), say: trying(who), voice: id }, b = $('[data-try-voice="' + CSS.escape(who) + '"]'), q = await api.voiceCost([l]);
  if (q.credits && b && b.dataset.sure !== id) { b.dataset.sure = id; return toast('Trying this voice costs about ' + q.credits + ' credits. Press again to do it.'); }
  const c = await makeLine(l);
  if (c) { Sound.stopAll(); Sound.play({ id: c.id, path: c.path, plain: true }, 20); }
}
/** One line, made and stored. null when it came back silent. */
async function makeLine(l) {
  const r = await api.voiceMake(l);
  if (r.refused) throw Object.assign(new Error(r.refused), { refused: true });
  if (r.ready) return r;
  const { wav } = await toWav(new Uint8Array(r.data));
  if (!wav) return null;
  const c = await api.voiceSave(r.id, wav);
  if (r.dropped && r.dropped.length) toast('ElevenLabs did not accept ' + r.dropped.join(', ') + ' with this model, so the line was made without.');
  return c;
}
/** Shows what it costs; nothing is made before the button is pressed. */
async function makeModal() {
  if (making) return toast('Lines are being made already.');
  if (!aiVoiceOn()) return toast('AI voices are off, so nothing is made. Switch them on first.', '', { label: 'Switch on', fn: () => setAiVoice(true).then(makeModal).catch(e => toast(cleanErr(e), 'err')) });
  const lines = voiceLines(buildPerform(editor().value, false).seq); // of the script on screen, also when Perform is not
  if (!lines.length) return toast('No character in this script has an AI voice yet. Choose one under Voices.');
  await api.setSettings(state.settings);
  const c = await api.voiceCost(lines), left = c.left == null ? '' : ' You have ' + c.left.toLocaleString() + ' credits left.';
  const long = c.tooLong ? ' ' + c.tooLong + ' too long for this model: read as before.' : '';
  if (!c.lines) return toast(c.tooLong ? 'Nothing to make.' + long : 'Every AI line is made already.', 'ok');
  let stop = false;
  openModal({ title: 'Make AI lines', onClose: () => { stop = true; },
    body: '<p>' + esc(c.lines + (c.lines === 1 ? ' line' : ' lines') + ', ' + c.chars.toLocaleString() + ' characters: about ' + c.credits.toLocaleString() + ' ElevenLabs credits.' + left + long) + '</p><div class="hint">About ' + esc(mb(c.chars / 15 * 144000)) + ' on this PC. The text of these lines is sent to ElevenLabs. Each line is made once and kept.</div><div id="voice-progress" aria-live="polite"></div>',
    actions: [{ label: 'Close' }, { label: 'Make ' + c.lines + (c.lines === 1 ? ' line' : ' lines'), primary: true, onClick: () => { runMake(c.todo.map(i => lines[i]), () => stop); return false; } }] });
}
/** todo: exactly the lines whose cost was shown. Main refuses any other. */
async function runMake(todo, stopped) {
  if (making) return;
  making = true;
  let made = 0, silent = 0; const refused = [];
  const b = $('#modal-root [data-mi="1"]'); if (b) b.disabled = true;
  try {
    for (const [k, l] of todo.entries()) {
      if (stopped()) break;
      const p = $('#voice-progress'); if (p) p.innerHTML = '<span class="spinner"></span> Line ' + (k + 1) + ' of ' + todo.length + '. Closing this stops after the line.';
      try { if (await makeLine(l)) made++; else silent++; }
      catch (e) { if (!e.refused) throw e; refused.push('“' + l.text.slice(0, 40) + '”: ' + cleanErr(e)); } // the others can still be made
    }
    toast(made + ' of ' + todo.length + ' lines made' + (silent ? ', ' + silent + ' came back silent' : '') + '.', made || !refused.length ? 'ok' : 'err');
    if (refused.length) toast(refused.length + (refused.length === 1 ? ' line was' : ' lines were') + ' refused and stay as before. ' + refused[0], 'err');
    if (!stopped()) closeModal();
  } catch (e) { const p = $('#voice-progress'); if (p) p.textContent = ''; toast((made ? made + ' lines made and kept. ' : '') + cleanErr(e), 'err'); if (b) b.disabled = false; }
  finally { making = false; await voicesReady(); gotVoice(await api.voiceStatus()); }
}

/** In the self-check main answers for the service: a 1 kHz tone, 20 ms a character. */
async function voiceCheck() {
  const errs = [], ok = (c, m) => { if (!c) errs.push(m); };
  const keep = { text: editor().value, ai: state.project.aiVoices, wpm: brief().wpm, play: Sound.play, toasts: $('#toasts').innerHTML, set: { ...state.settings } }, plays = [];
  const load = t => { readerStop(); stopRead(); editor().value = t; refreshAnalysis(); plays.length = 0; };
  const speech = async () => (await api.voiceSpoken()).filter(x => x.url.includes('/text-to-speech/'));
  const V = 'smokeVoice0001', S = 'ALEX: one two three\nSAM: This is spoken by the voice.\nALEX: four five';
  const near = (ms, want, early, late = 1000) => ms > want - early && ms < want + late; // a busy PC may be late, never early
  try {
    setEditorMode('perform'); brief().wpm = 300;
    Sound.play = (x, max, routed) => { plays.push({ ...x, routed, t: performance.now() }); return sleep(1); };
    ok(!aiVoiceOn() && state.settings.aiVoice === false, 'off until it is switched on');
    state.project.aiVoices = { SAM: { id: V, name: 'x' } };
    load(S); let t0 = performance.now(); await readerStart(); ok(near(performance.now() - t0, 11 * 200, 300) && !plays.length, 'off: the user reads everything: ' + Math.round(performance.now() - t0));
    await makeModal(); ok(!$('#modal-root').innerHTML && $('#toasts').textContent.includes('AI voices are off'), 'off: nothing can be made');
    let err = ''; await api.voiceMake({ text: 'Hi', say: 'Hi', voice: V }).catch(e => { err = e.message; }); ok(/off/.test(err), 'main refuses too: ' + err);
    ok(!(await speech()).length, 'and nothing was sent');
    gotVoice(await api.voiceSetKey('smoke-key')); ok(voiceInfo.key === 'saved' && !JSON.stringify(voiceInfo).includes('smoke-key'), 'the key is kept and not shown');
    ok(!$('#ai-voice-btn').classList.contains('hidden') && $('#ai-voice-btn').textContent === 'AI voices' && $('#ai-voice-btn').getAttribute('aria-pressed') === 'false', 'the switch appears with the key');
    gotVoice(await api.voiceRefresh()); ok(voiceInfo.voices.length === 1 && voiceInfo.left === 5000, 'voices and credits');
    // the dialog
    state.project.aiVoices = {}; voicesModal();
    const sel = $('[data-ai-voice="SAM"]'); ok(!!sel && sel.value === '' && !$('#modal-root b').querySelector('b') && sel.options[1].textContent.includes('<b>voice</b>'), 'the list is text, and none is chosen');
    if (sel) { sel.value = V; $('#modal-root .primary').click(); await until(() => voiceOf('SAM') && !$('#modal-root').innerHTML); }
    ok((voiceOf('SAM') || {}).id === V && !voiceOf('ALEX') && !voiceOf('constructor'), 'chosen for one character only');
    ok(JSON.stringify(normalizeProject({ aiVoices: { SAM: { id: V, name: 'n' }, X: { id: '../x' }, Y: 5, Z: null } }).aiVoices) === JSON.stringify({ SAM: { id: V, name: 'n' } }) && Object.keys(normalizeProject({}).aiVoices).length === 0 && Object.keys(normalizeProject({ aiVoices: 'junk' }).aiVoices).length === 0, 'a project file is cleaned');
    await setAiVoice(true); ok(aiVoiceOn() && $('#ai-voice-btn').getAttribute('aria-pressed') === 'true', 'switched on');
    // not made yet: read as before, and said
    load(S); $('#toasts').innerHTML = ''; t0 = performance.now(); await readerStart(); ok(!plays.length && near(performance.now() - t0, 11 * 200, 350) && /1 AI line is not made/.test($('#toasts').textContent), 'a missing line is read by the user: ' + Math.round(performance.now() - t0) + ' ' + $('#toasts').textContent);
    ok(!(await speech()).length, 'a reading never starts making');
    // make
    load(S); await makeModal(); const said = $('#modal-root .modal-body').textContent; ok(/1 line, 28 characters: about 28/.test(said) && /5,000/.test(said), 'the cost comes first: ' + said); ok(!(await speech()).length, 'and nothing is made before the button');
    $('#modal-root [data-mi="1"]').click(); for (let i = 0; i < 100 && (making || $('#modal-root').innerHTML); i++) await sleep(30);
    const sent = await speech(); ok(sent.length === 1 && sent[0].body.text === 'This is spoken by the voice.' && sent[0].url.includes('/' + V + '?'), 'one line, its text, its voice: ' + JSON.stringify(sent));
    await makeModal(); ok(!$('#modal-root').innerHTML && (await speech()).length === 1, 'made once');
    const clip = clipFor(state.readSeq.find(x => x.speaker === 'SAM')); ok(!!clip && Math.abs(clip.seconds - 0.6) < 0.15, 'the stored line: ' + JSON.stringify(clip));
    { const x = (await new OfflineAudioContext(1, 1, 48000).decodeAudioData(new Uint8Array(await api.voiceSpoken(clip.id)).buffer)).getChannelData(0).subarray(4800, 19200); let z = 0; for (let k = 1; k < x.length; k++) if (x[k - 1] < 0 && x[k] >= 0) z++; const hz = z / (x.length / 48000), top = x.reduce((m, y) => Math.max(m, Math.abs(y)), 0); ok(Math.abs(hz - 1000) < 10 && Math.abs(top - 8000 / 32768) < 0.005, 'the stored file, decoded as the player does, is the same sound at the same level: ' + hz + ' Hz, ' + top); }
    // what was not shown is not made; Stop ends after the line; one refused line does not stop the others
    err = ''; await api.voiceMake({ text: 'Never quoted', say: 'Never quoted', voice: V }).catch(e => { err = e.message; }); ok(/cost/.test(err) && (await speech()).length === 1, 'a line whose cost was not shown is refused: ' + err);
    load('SAM: Stop test line number one.\nSAM: Stop test line number two.\nSAM: Stop test line number three.'); await makeModal(); $('#modal-root [data-mi="1"]').click(); closeModal(); for (let i = 0; i < 100 && making; i++) await sleep(30);
    { const n = (await speech()).length; ok(n === 2, 'closing the window stops after the line: ' + n); await makeModal(); ok(/2 lines/.test($('#modal-root').textContent), 'and what was made is kept: ' + $('#modal-root').textContent.slice(0, 60)); closeModal(); }
    load('SAM: REFUSE this one.\nSAM: Keep this one please.'); $('#toasts').innerHTML = ''; await makeModal(); $('#modal-root [data-mi="1"]').click(); for (let i = 0; i < 100 && (making || $('#modal-root').innerHTML); i++) await sleep(30); ok(/1 of 2 lines made/.test($('#toasts').textContent) && /REFUSE this one/.test($('#toasts').textContent), 'a refused line is named and skipped: ' + $('#toasts').textContent);
    { const was = state.project; setEditorMode('edit'); editor().value = 'SAM: Only this text counts.'; await makeModal(); ok(/1 line, 22 characters/.test($('#modal-root').textContent), 'the script on screen, not the one Perform showed last: ' + $('#modal-root').textContent.slice(0, 80)); closeModal(); setEditorMode('perform'); state.project = was; }
    // the Reader
    load(S); t0 = performance.now(); let run = readerStart(); await sleep(100); ok(!plays.length || performance.now() - t0 > 600 /* this check came late */, 'the user still reads ALEX'); await run;
    ok(plays.length === 1 && plays[0].id === clip.id && plays[0].routed === true && plays[0].plain && near(plays[0].t - t0, 600, 150, 800), 'SAM is played, routed, unvaried, in its place: ' + JSON.stringify(plays));
    ok(near(performance.now() - t0, 1000 + clip.seconds * 1000, 250, 550) /* read by the user it would take 600 more */, 'and takes exactly as long as it is: ' + Math.round(performance.now() - t0));
    const left = K.timeLeft(state.readSeq, 300, 0, 0, it => (clipFor(it) || { seconds: 0 }).seconds); ok(Math.abs(left - 1 - clip.seconds) < 0.01, 'the time left knows it: ' + left);
    load(S); run = readerStart(); await until(() => reader.line && reader.w > 0); ok(reader.line && reader.w > 0, 'in the middle of the line: ' + reader.w); readerPause(); await run; ok(reader.w === 0 && reader.i === 1 && readerActive(), 'Pause goes back to its start: ' + reader.w);
    run = readerStart(); await until(() => plays.length === 2); ok(plays.length === 2, 'Resume says it again'); await run; ok(plays.length === 2 && !readerActive() && !reader.line, 'and then carries on');
    load(S); run = readerStart(); await until(() => reader.line); $('#toasts').innerHTML = ''; editor().value += ' x'; await until(() => !readerActive()); ok(!readerActive() && !reader.line && /script changed/.test($('#toasts').textContent) /* not simply at its end */, 'an edit stops it'); await run;
    { let stops = 0; const stop0 = Sound.stopAll; Sound.stopAll = r => { if (r) stops++; }; load(S); run = readerStart(); await until(() => reader.line); $$('#perform .blk.speech')[2].click(); await run; await until(() => stops); await sleep(30); ok(stops === 1, 'a jump ends the spoken line: ' + stops); stops = 0; $$('#perform .blk.speech')[0].click(); await sleep(30); ok(!stops, 'a line the user reads is nothing to stop'); Sound.stopAll = stop0; readerStop(); await sleep(60); }
    load('SAM: This is spoken by the voice.'); brief().wpm = 120; await setAiVoice(false); run = readerStart(); await until(() => reader.w > 1); readerPause(); await run; const mid = reader.w; await voicesReady(); await setAiVoice(true); ok(!!clipFor(state.readSeq[0]), 'control: this line has been made'); run = readerStart(); await sleep(60); ok(mid > 0 && reader.w >= mid && !plays.length, 'a line the user is in the middle of stays theirs: ' + mid + ' ' + reader.w); readerStop(); await run; brief().wpm = 300;
    load('ALEX: one two three four five\nSAM: Never made this line.'); await setAiVoice(false); run = readerStart(); await until(() => reader.w); $('#toasts').innerHTML = ''; await setAiVoice(true); ok(/not made yet/.test($('#toasts').textContent), 'switched on during a reading, it says what is missing: ' + $('#toasts').textContent); readerStop(); await run;
    load('SAM: This is spoken by the voice.\nSAM: This is spoken by the voice.'); run = tableRead(0); await until(() => plays.length); editor().value += ' x'; await run; ok(!state.reading && plays.length === 1, 'an edit stops a table read in the middle of a spoken line');
    load('SAM: This is spoken by the voice.'); brief().wpm = 60; run = readerStart(); await until(() => reader.line); readerPause(); await run; await setAiVoice(false); ok(!clipFor(state.readSeq[0]), 'switched off: read by the user again'); readerStop(); await setAiVoice(true); brief().wpm = 300;
    load(S); run = readerStart(); await until(() => reader.w); await setAiVoice(false); await run; ok(!plays.length, 'switched off during a reading: at the next line');
    load(S); run = readerStart(); await until(() => reader.w); await setAiVoice(true); await run; ok(plays.length === 1, 'and on');
    // the Table read
    load('SAM: This is spoken by the voice.\n[PAUSE 1s]'); t0 = performance.now(); run = tableRead(0); await run; ok(plays.length === 1 && plays[0].routed === true && near(performance.now() - t0, 1000 * clip.seconds + 1000 / (Number(state.settings.readRate) || 1), 300), 'table read: ' + Math.round(performance.now() - t0));
    load('SAM: This is spoken by the voice.\nSAM: This is spoken by the voice.'); run = tableRead(0); await until(() => plays.length); stopRead(); await run; ok(plays.length === 1 && !state.reading, 'Stop ends it');
    // directions go along
    load('SAM\n(whispering)\nCome here.\n\nSAM: (softly) And you. [SFX: rain] (loud) Now.'); ok(state.readSeq.filter(x => x.type === 'speech').map(x => x.say).join('|') === '(whispering) Come here.|(softly) And you.|(loud) Now.', 'directions: ' + state.readSeq.map(x => x.say).join('|'));
    load('ALEX: (sighs)\nSAM: hello there\n# Two\nSAM: (laughs)\n# Three\nSAM: bye\nSAM: (cries)\nSCENE 2\nSAM: end'); ok(state.readSeq.filter(x => x.type === 'speech').map(x => x.say).join('|') === 'hello there|bye|end', 'a direction never reaches another character or scene: ' + state.readSeq.map(x => x.say).join('|'));
    load('SAM\n(whispering)\n\nALEX: hi'); ok(state.readSeq[0].say === 'hi', 'and belong to one line only: ' + state.readSeq[0].say);
    // the mixer plays it exactly as it is
    Sound.play = keep.play; { const got = [], was = Sound.onRouted(m => got.push(m)); Sound.setVolume(0); await Sound.play({ id: clip.id, path: clip.path, plain: true }, 0.05, true); Sound.onRouted(was); Sound.setVolume(state.settings.sfxVolume); ok(got.length === 1 && got[0].id === clip.id && got[0].file && got[0].v.pitch === 1 && got[0].v.gain === 1 && got[0].v.offset === 0, 'routed as it is: ' + JSON.stringify(got)); }
    Sound.play = (x, max, routed) => { plays.push({ ...x, routed, t: performance.now() }); return sleep(1); };
    load(S); await voicesReady(); ok(linesAhead().join() === clip.id, 'receivers are offered the lines ahead: ' + linesAhead());
    // settings
    await setView('providers'); $('#voice-card details').open = true; $('#voice-key').value = 'half-typed'; $('#ai-voice-on').focus(); $('#ai-voice-on').click(); await sleep(60); ok($('#voice-key').value === 'half-typed' && document.activeElement.id === 'ai-voice-on' && $('#voice-card details').open, 'the switch leaves what is typed, open and focused'); $('#ai-voice-on').click(); await until(() => aiVoiceOn()); ok(aiVoiceOn(), 'and back on'); $('#voice-key').value = '';
    { const g = $('#v-lang'); g.value = 'x1'; g.dispatchEvent(new Event('input', { bubbles: true })); for (let i = 0; i < 60 && !/Language code/.test($('#voice-unused').textContent); i++) await sleep(50); ok(/Language code/.test($('#voice-unused').textContent), 'a language code that is none is said: ' + $('#voice-unused').textContent); g.value = ''; g.dispatchEvent(new Event('input', { bubbles: true })); await sleep(600); }
    const f = $('#v-voiceSpeed'); f.value = '1.1'; f.dispatchEvent(new Event('input', { bubbles: true })); await sleep(500); await setView('studio'); load(S); await voicesReady(); ok(state.settings.voiceSpeed === 1.1 && !clipFor(state.readSeq[1]), 'a changed setting is another line');
    state.settings.voiceSpeed = null; await voicesReady(); ok(!!clipFor(state.readSeq[1]), 'and changing back costs nothing');
    await setView('providers'); ok(!!$('#voice-card .pv') && $$('#provider-grid .pv').length === Object.keys(state.providers).length, 'the card is on the AI page'); await setView('studio');
    gotVoice(await api.voiceSetKey('')); ok(voiceInfo.key === 'none' && !$('#ai-voice-btn').classList.contains('hidden'), 'the key can be removed, and what is on can still be switched off'); await setAiVoice(false); ok($('#ai-voice-btn').classList.contains('hidden'), 'then it is gone');
  } catch (e) { errs.push('threw ' + (e.stack || e)); } finally {
    closeModal(); Sound.play = keep.play; await api.voiceSetKey('').catch(() => {});
    for (const k of Object.keys(state.settings)) if (!(k in keep.set)) delete state.settings[k]; Object.assign(state.settings, keep.set); await api.setSettings({ ...state.settings, voiceSpeed: null });
    state.project.aiVoices = keep.ai; brief().wpm = keep.wpm; load(keep.text); voiceClips.clear(); $('#toasts').innerHTML = keep.toasts; renderVoiceBtn();
  }
  return errs.join('; ');
}
