/* "Phrases": short lines to say (praise, flirt, degrade, ...) at a chosen strength, and every generation so far.
   What is asked and how a reply is read: src/core/phrases.js. Main keeps the generations (phrases.json); nothing is made unless a button is pressed. */
'use strict';
const Ph = window.Phrases;
// mine: the user's own forms. batch: from Generate until the last kind picked is made (null when idle); run: the set being written now.
const ph = { o: Ph.options(), mine: [], sets: [], loaded: false, error: '', q: '', shown: 30, run: null, batch: null };
/** An emote is stored bare: shown and copied *like this*, as a chat shows it. */
const shownLine = (s, l) => (s.mode === 'emote' ? '*' + l + '*' : l);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
let cancelPhrase = id => api.cancel(id); // a check replaces these two
let savePhrases = sets => api.phraseAdd(sets);
const phSave = () => { state.settings.phrases = { ...ph.o }; saveSettings(); };

async function openPhrases() {
  ph.o = Ph.options(state.settings.phrases); ph.mine = Ph.cleanForms(state.settings.phraseForms);
  const chip = (k, v, t, title) => '<button class="chip" data-action="ph-set" data-k="' + k + '" data-v="' + v + '"' + (title ? ' title="' + esc(cap(title)) + '"' : '') + '>' + esc(t) + '</button>';
  const group = (name, chips) => '<div class="ph-group" role="group" aria-label="' + name + '"><span class="lbl">' + name + '</span><div class="chips">' + chips.join('') + '</div></div>';
  $('#phrases-form').innerHTML =
    '<div class="ph-group" role="group" aria-label="Said aloud or emotes"><div class="seg full">' + Object.entries(Ph.MODES).map(([id, t]) => '<button data-action="ph-set" data-k="mode" data-v="' + id + '">' + t + '</button>').join('') + '</div></div>' +
    '<span class="hint">Pick one kind, or several to make them one after another.</span>' +
    [...new Set(Object.values(Ph.KINDS).map(k => k[1]))].map(g => group(g, Object.entries(Ph.KINDS).filter(([, k]) => k[1] === g).map(([id, k]) => chip('kind', id, k[0], k[2])))).join('') +
    '<input class="input" id="ph-custom" data-ph="custom" maxlength="80" placeholder="Your own kind, e.g. smug, disappointed, mysterious" aria-label="Your own kind">' +
    '<div class="ph-group" role="group" aria-label="How strong"><span class="lbl">How strong</span><div class="seg full">' + [1, 2, 3, 4, 5, 0].map(n => '<button data-action="ph-set" data-k="level" data-v="' + n + '">' + Ph.LEVELS[n] + '</button>').join('') + '</div><span class="hint" id="ph-scale"></span></div>' +
    '<div class="ph-group" role="group" aria-label="Form"><span class="lbl">Form <span class="muted">· pick any number to mix, or none</span></span><div class="chips" id="ph-forms"></div>' +
    '<div class="ph-add"><input class="input" id="ph-fname" maxlength="40" placeholder="Your own form, e.g. rhyming couplet" aria-label="Your own form"><input class="input" id="ph-fhow" maxlength="200" placeholder="How it goes (optional)" aria-label="How your form goes (optional)">' +
    '<button class="btn sm" data-action="ph-form-add">' + ic('plus') + 'Add</button></div></div>' +
    '<div class="ph-pair">' + group('Length', Object.entries(Ph.LENGTHS).map(([id, l]) => chip('length', id, l[0]))) + group('How many', Ph.COUNTS.map(n => chip('count', n, n))) + '</div>' +
    '<div class="two"><input class="input" data-ph="by" maxlength="60" placeholder="Said by (optional)" aria-label="Said by"><input class="input" data-ph="about" maxlength="400" placeholder="To whom, about what" aria-label="To whom, about what (optional)"></div>' +
    '<div class="hint" id="ph-ai"></div>';
  $$('#phrases-form [data-ph]').forEach(el => { el.value = ph.o[el.dataset.ph]; el.oninput = () => { ph.o[el.dataset.ph] = el.value; phSave(); }; });
  $('#ph-fname').onkeydown = $('#ph-fhow').onkeydown = e => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.isComposing) { e.preventDefault(); ACTIONS['ph-form-add'](); } }; // Ctrl+Enter still generates
  $('#ph-q').value = ph.q; $('#ph-q').oninput = e => { ph.q = e.target.value; ph.shown = 30; renderPhrases(); };
  renderForms(); renderPhrases();
  if (ph.loaded) return;
  try { const kept = await api.phraseList(), mine = ph.sets; ph.sets = Ph.addSets(kept, mine); ph.loaded = true; ph.error = ''; if (mine.length) await api.phraseAdd(mine); } catch (e) { ph.error = cleanErr(e); }
  renderPhrases();
}
/** The forms to pick from: the given ones, then the user's own, which can be removed. A picked one that is in neither (removed, renamed by
    a later version, typed into the settings file) is shown too: it is sent with every Generate, so it must be seen and can be unpicked. */
function renderForms() {
  const chip = f => '<button class="chip" data-action="ph-form" data-name="' + esc(f.name) + '"' + (f.how ? ' title="' + esc(cap(f.how)) + '"' : '') + '>' + esc(f.name) + '</button>';
  const known = [...Ph.FORMS, ...ph.mine];
  $('#ph-forms').innerHTML = Ph.FORMS.map(chip).join('') + ph.o.forms.filter(f => !known.some(x => same(x.name, f.name))).map(chip).join('') +
    ph.mine.map(f => '<span class="ph-mine">' + chip(f) + '<button class="icon-btn" data-action="ph-form-rm" data-name="' + esc(f.name) + '" title="Remove this form" aria-label="Remove the form ' + esc(f.name) + '">' + ic('x') + '</button></span>').join('');
  showPhraseOptions();
}
/** Only marks what is chosen: drawing the form again would lose what is being typed and the focus. */
function showPhraseOptions() {
  $$('#phrases-form [data-action="ph-form"]').forEach(b => { const on = ph.o.forms.some(f => same(f.name, b.dataset.name)); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $$('#phrases-form [data-action="ph-set"]').forEach(b => { const on = b.dataset.k === 'kind' ? ph.o.kinds.includes(b.dataset.v) : String(ph.o[b.dataset.k]) === b.dataset.v; b.classList.toggle(b.classList.contains('chip') ? 'on' : 'active', on); b.setAttribute('aria-pressed', on); });
  const k = Ph.KINDS[ph.o.kind], n = ph.o.kinds.length, m = primaryMember(), model = m.model || defModel(m.provider);
  $('#ph-custom').classList.toggle('hidden', !ph.o.kinds.includes('custom'));
  $('#ph-scale').textContent = n > 1 ? n + ' kinds, made one after another: ' + ph.o.kinds.map(id => (id === 'custom' && ph.o.custom) || Ph.KINDS[id][0]).join(', ') + '.' : 'Gentle: ' + k[3] + '. Extreme: ' + k[4] + '. Rising goes through all five.';
  const b = $('#ph-go'); b.className = 'btn ' + (ph.batch ? 'stop' : 'primary'); b.innerHTML = ph.batch ? ic('stop') + '<span>Stop</span>' : ic('sparkles') + '<span>Generate' + (n > 1 ? ' ' + n + ' sets' : '') + '</span>';
  $('#ph-ai').textContent = 'Written by ' + pname(m.provider) + (model ? ' · ' + model : '') + ', the AI chosen in the Studio.' + (brief().rating || brief().language ? ' Follows the open script: ' + [brief().language, brief().rating].filter(Boolean).join(', ') + '.' : '');
}
function phraseSetHTML(s, live) {
  return '<div class="card ph-set" data-set="' + esc(s.id) + '"><div class="ph-head"><b>' + esc(Ph.label(s)) + '</b><span class="muted">' + (live ? '<span class="spinner"></span> writing' + (ph.batch && ph.batch.n > 1 ? ' ' + ph.batch.i + ' of ' + ph.batch.n : '') + '…' : esc([s.by, timeAgo(s.at), s.ai].filter(Boolean).join(' · '))) + '</span>' +
    (live ? '' : '<span class="ph-acts"><button class="btn sm" data-action="ph-more" title="Generate again with these choices">' + ic('refresh') + 'More</button><button class="icon-btn" data-action="ph-copyall" title="Copy all">' + ic('copy') + '</button><button class="icon-btn" data-action="ph-rm" title="Delete this set">' + ic('trash') + '</button></span>') + '</div>' +
    (s.about ? '<div class="hint">' + esc(s.about) + '</div>' : '') +
    s.lines.map((l, i) => '<div class="ph-row"><button class="ph-line" data-action="ph-copy" title="Copy">' + esc(shownLine(s, l)) + '</button>' + (live ? '' : '<button class="icon-btn" data-action="ph-insert" data-i="' + i + '" title="Insert into the script at the cursor">' + ic('plus') + '</button>') + '</div>').join('') + '</div>';
}
function renderPhrases() {
  if (state.view !== 'phrases') return;
  const list = Ph.filter(ph.sets, ph.q), more = list.length - ph.shown;
  $('#phrases-list').innerHTML = (ph.error ? '<div class="card ph-set">' + esc(ph.error) + '</div>' : '') + '<div id="ph-live">' + (ph.run ? phraseSetHTML(ph.run, true) : '') + '</div>' + list.slice(0, ph.shown).map(s => phraseSetHTML(s)).join('') +
    (more > 0 ? '<button class="btn" data-action="ph-older">Show older (' + more + ')</button>' : '') +
    (!list.length && !ph.run && !ph.error ? '<div class="empty">' + ic('msg') + '<div>' + (ph.q.trim() ? 'Nothing matches.' : 'Pick a kind and a strength, then Generate. Everything you make stays here.') + '</div></div>' : '');
}
/** Every kind picked, one set each, back to back. Stop ends the one being written and the rest; so does a failure, which would most likely repeat. */
async function makePhrases(opts) {
  if (ph.batch) { ph.batch.stopped = true; if (ph.run) { ph.run.stopped = true; cancelPhrase(ph.run.reqId); } return; }
  const o = Ph.options(opts || ph.o), m = { ...primaryMember() };
  if (o.kinds.includes('custom') && !o.custom) { $('#ph-custom').focus(); return toast('Say what kind of phrases you want.', 'err'); }
  if (!checkReady([m])) return;
  const batch = ph.batch = { stopped: false, i: 0, n: o.kinds.length };
  ph.q = $('#ph-q').value = ''; // a search would hide what is being made
  const b = brief(); // one batch follows the script open when Generate was pressed
  try { for (const k of o.kinds) { batch.i++; if (!(await makeSet(Ph.options({ ...o, kinds: [k] }), m, b)) || batch.stopped) break; } } // stopped: also between two sets, while one is saved
  finally { ph.batch = null; showPhraseOptions(); renderPhrases(); }
}
/** One set; false when it was stopped or failed. */
async function makeSet(o, m, b) {
  const model = m.model || defModel(m.provider), run = ph.run = { ...o, id: uid(), reqId: uid(), at: Date.now(), ai: pname(m.provider) + (model ? ' · ' + model : ''), lines: [], text: '', stopped: false };
  const avoid = ph.sets.filter(s => s.kind === o.kind && s.custom === o.custom && s.mode === o.mode).flatMap(s => s.lines).slice(0, 60);
  const angle = Ph.ANGLES[Math.floor(Math.random() * Ph.ANGLES.length)]; // a new lean each time: the same choices twice must not come back alike
  const p = Ph.buildPrompt(o, { language: b.language, rating: b.rating, avoid, angle }), emote = o.mode === 'emote';
  /** The reply's lines, without any made before (the model may repeat one it was told to avoid). */
  const seen = Ph.seenOf(ph.sets), fresh = (t, cut) => Ph.unseen(Ph.parse(t, 40, cut, emote), seen).slice(0, o.count);
  showPhraseOptions(); renderPhrases(); $('#view-phrases').scrollTop = 0;
  const how = { stop: '' }; let text = '', failed = '';
  try {
    text = await callAI(m, p.system, p.user, t => {
      run.text += t; const lines = fresh(run.text, true);
      if (lines.length !== run.lines.length) { run.lines = lines; if (state.view === 'phrases') $('#ph-live').innerHTML = phraseSetHTML(run, true); }
    }, run.reqId, how);
  } catch (e) { failed = cleanErr(e); }
  ph.run = null;
  const cut = run.stopped || !!failed || endedEarly(how.ended), said = Ph.parse(text || run.text, 40, cut, emote);
  const set = Ph.cleanSet({ ...run, lines: fresh(text || run.text, cut) }); // what was written before a stop or an error is kept too
  if (set) ph.sets = Ph.addSets(ph.sets, [set]);
  if (failed) toast(failed, 'err');
  else if (!set && !run.stopped) toast(said.length ? 'Every line that came back was one made before, so none was kept. Try again.' : 'No phrases came back. Try again or pick another model.', 'err');
  showPhraseOptions(); renderPhrases();
  if (set) await savePhrases(ph.sets).catch(e => toast('These phrases are shown but could not be saved yet: ' + cleanErr(e), 'err')); // all of them: main adds only those it does not have, so one that failed before is saved now
  return !failed && !run.stopped;
}
const phSetOf = el => ph.sets.find(s => s.id === el.closest('[data-set]').dataset.set);
/** "Said by" in front, if a script can read it as a speaker: anything else would be read aloud. An emote goes in (parentheses), which the reader skips;
    brackets of its own are taken out: the reader takes one pair inside a direction, not more. Without a speaker, a phrase that would itself be taken
    for a name, a heading or a note (KNEEL. or "Listen: you are mine.") gets the name the reader uses for lines nobody says. */
const spoken = (s, line) => {
  const by = s.by.toUpperCase(); line = s.mode === 'emote' ? '(' + line.replace(/[()（）]/g, '') + ')' : line;
  if (by && Object.keys(K.analyzeScript(by + ': x', 150).speakers).length === 1) return by + ': ' + line;
  return K.isName(line) || K.speakerOf(line) || K.isHeading(line) || K.isLabel(line) || K.isNoteLine(line) ? 'NARRATOR: ' + line : line;
};
/** On a line of its own after the cursor's; a selection is never replaced and a line never split. */
function insertPhrase(s, line) {
  const ed = editor(), was = ed.selectionEnd, end = ed.value.indexOf('\n', was), at = end < 0 ? ed.value.length : end, before = ed.value.slice(0, at), after = ed.value.slice(at);
  const snapId = replaceRange(at, at, (before && !before.endsWith('\n') ? '\n' : '') + spoken(s, line) + (after.startsWith('\n') ? '' : '\n'), 'Before phrase');
  const undo = undoFor(snapId), proj = state.project;
  if (s.ai.startsWith(pname('chatgpt'))) notePlanText('chatgpt'); // a stored set knows its writer only by this label
  toast('Added to the script', 'ok', { label: 'Undo', fn: () => { undo(); if (state.project === proj) ed.setSelectionRange(was, was); } });
}
const saveForms = () => { state.settings.phraseForms = ph.mine.map(f => ({ ...f })); saveSettings(); };
/** A chosen form is kept as it was then, so a set made with it can be made again after the form is removed. */
function toggleForm(name) {
  const at = ph.o.forms.findIndex(f => same(f.name, name)), f = [...Ph.FORMS, ...ph.mine].find(x => same(x.name, name));
  if (at >= 0) ph.o.forms.splice(at, 1);
  else if (ph.o.forms.length >= Ph.MAX_FORMS) return toast('At most ' + Ph.MAX_FORMS + ' forms at once.', 'err');
  else if (f) ph.o.forms.push({ ...f });
  showPhraseOptions(); phSave();
}
Object.assign(ACTIONS, {
  'ph-form': el => toggleForm(el.dataset.name),
  'ph-form-add': () => {
    const n = $('#ph-fname'), h = $('#ph-fhow'), [f] = Ph.options({ forms: [{ name: n.value, how: h.value }] }).forms; // what is typed stays until it is added
    if (!f) { n.focus(); return toast('Give your form a name.', 'err'); }
    if ([...Ph.FORMS, ...ph.mine].some(x => same(x.name, f.name))) { if (!ph.o.forms.some(x => same(x.name, f.name))) toggleForm(f.name); n.focus(); return toast(f.name + ' is already there, and picked. Give a new form another name.'); }
    if (ph.mine.length >= Ph.MAX_OWN) { n.focus(); return toast('At most ' + Ph.MAX_OWN + ' forms of your own. Remove one first.', 'err'); }
    ph.mine.push(f); saveForms(); renderForms(); toggleForm(f.name);
    n.value = h.value = '';
  },
  'ph-form-rm': el => {
    const f = ph.mine.find(x => same(x.name, el.dataset.name)); if (!f) return;
    const at = ph.mine.indexOf(f), was = ph.o.forms.some(x => same(x.name, f.name));
    ph.mine.splice(at, 1); ph.o.forms = ph.o.forms.filter(x => !same(x.name, f.name)); saveForms(); phSave(); renderForms();
    toast('Form removed', '', { label: 'Undo', fn: () => { if (ph.mine.some(x => same(x.name, f.name))) return; ph.mine.splice(at, 0, f); saveForms(); if (was && ph.o.forms.length < Ph.MAX_FORMS) ph.o.forms.push({ ...f }); phSave(); if (state.view === 'phrases') renderForms(); } });
  },
  'ph-set': el => {
    const k = el.dataset.k, v = el.dataset.v;
    if (k === 'kind') { const ks = ph.o.kinds, at = ks.indexOf(v); if (at < 0) ks.push(v); else if (ks.length > 1) ks.splice(at, 1); ph.o.kind = ks[0]; } // the last one picked stays: there is always a kind
    else ph.o[k] = k === 'level' || k === 'count' ? Number(v) : v;
    showPhraseOptions(); phSave(); if (v === 'custom' && ph.o.kinds.includes('custom')) $('#ph-custom').focus();
  },
  'ph-go': () => makePhrases(),
  'ph-more': el => (ph.batch ? toast('Still writing. Stop it first.') : makePhrases(phSetOf(el))),
  'ph-copy': el => { navigator.clipboard.writeText(el.textContent); toast('Copied', 'ok'); },
  'ph-copyall': el => { const s = phSetOf(el); navigator.clipboard.writeText(s.lines.map(l => shownLine(s, l)).join('\n')); toast('Copied', 'ok'); },
  'ph-insert': (el, e) => { if (e.detail > 1) return; const s = phSetOf(el); insertPhrase(s, s.lines[Number(el.dataset.i)]); },
  'ph-older': () => { ph.shown += 30; renderPhrases(); },
  'ph-rm': async (el, e) => {
    if (e.detail > 1) return; // the second click of a double click would hit the set that moved up
    const s = phSetOf(el);
    ph.sets = ph.sets.filter(x => x !== s); renderPhrases();
    try { await api.phraseRemove(s.id); } catch (err) { ph.sets = Ph.addSets(ph.sets, [s]); renderPhrases(); throw err; }
    toast('Set deleted', '', { label: 'Undo', fn: () => { ph.sets = Ph.addSets(ph.sets, [s]); renderPhrases(); api.phraseAdd([s]).catch(e => toast(cleanErr(e), 'err')); } });
  },
});

/** Self-check: the AI is a stand-in and the clipboard is left alone. */
async function phrasesCheck() {
  const errs = [], ok = (c, m) => { if (!c) errs.push(m); };
  const keep = { call: callAI, text: editor().value, set: state.settings.phrases, forms: state.settings.phraseForms, engine: JSON.parse(JSON.stringify(state.settings.engine)), ready: state.providers.ollama.ready, toasts: $('#toasts').innerHTML, snaps: [...state.project.snapshots], cancel: cancelPhrase, save: savePhrases };
  const asked = [], click = s => $(s).click(), remove = () => { $('#toasts').innerHTML = ''; click('[data-action="ph-rm"]'); return until(() => /Set deleted/.test($('#toasts').textContent)); }; // said once it is gone from the file too
  let reply = '', copied = '', hold = null;
  try {
    Object.assign(state.settings.engine, { mode: 'single', single: { provider: 'ollama', model: 'm' } }); state.providers.ollama.ready = true; state.settings.phrases = { kind: 'constructor', level: 9, forms: 'x' }; state.settings.phraseForms = [{ name: {} }, 'junk'];
    callAI = async (m, system, user, onChunk, id, o) => { asked.push({ m, system, user, id, o }); for (const c of reply.match(/[\s\S]{1,7}/g) || []) onChunk(c); if (hold) await hold; return reply; };
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async t => { copied = t; } });
    setEditorMode('edit'); await setView('phrases'); ok($('#view-phrases').classList.contains('active') && await until(() => ph.loaded), 'the page opens: ' + ph.error);
    ok(ph.o.kind === 'praise' && ph.o.level === 3 && $$('#phrases-form .chip').length === Object.keys(Ph.KINDS).length + Object.keys(Ph.LENGTHS).length + Ph.COUNTS.length + Ph.FORMS.length && !ph.o.forms.length && !ph.mine.length && ph.o.mode === 'say' && ph.o.kinds.join() === 'praise' && $$('#phrases-form .seg button').length === 6 + Object.keys(Ph.MODES).length, 'every kind and strength is there, whatever the settings held');
    ok(!asked.length, 'opening the page asks nothing');
    const b = $('[data-k="kind"][data-v="degrade"]'); b.focus(); b.click(); ok(ph.o.kinds.join() === 'praise,degrade' && /Generate 2 sets/.test($('#ph-go').textContent), 'a second kind is added to the first: ' + $('#ph-go').textContent);
    click('[data-k="kind"][data-v="praise"]'); click('[data-k="level"][data-v="5"]'); click('[data-k="count"][data-v="5"]');
    ok(document.activeElement === b && b.getAttribute('aria-pressed') === 'true' && !$('[data-k="kind"][data-v="praise"]').classList.contains('on') && !asked.length, 'choosing only chooses'); ok(/contempt/.test($('#ph-scale').textContent), 'the strength is explained: ' + $('#ph-scale').textContent);
    reply = 'Here you go:\n1. "Pathetic, really."\n2. <img src=x onerror=1>\n3. Is that all you have?\n'; click('#ph-go'); await until(() => !ph.batch && ph.sets.length);
    ok(asked.length === 1 && /talks down/.test(asked[0].user) && /5 of 5/.test(asked[0].user) && asked[0].m.provider === 'ollama' && asked[0].o.stop === '' && !('maxTokens' in asked[0].o), 'one request, as chosen: ' + JSON.stringify(asked));
    ok($$('#phrases-list .ph-line').map(x => x.textContent).join('|') === 'Pathetic, really.|<img src=x onerror=1>|Is that all you have?' && !$('#phrases-list img'), 'shown as text: ' + $('#phrases-list').textContent); ok((await api.phraseList()).length === 1, 'and kept');
    click('[data-action="ph-copy"]'); ok(copied === 'Pathetic, really.', 'a click copies: ' + copied); click('[data-action="ph-copyall"]'); ok(copied.split('\n').length === 3, 'all of them');
    // into the script, from this page, with the focus in a field
    const ed = editor(); ed.value = 'One\nTwo'; ed.setSelectionRange(0, 3); const by = $('[data-ph="by"]'); by.value = 'Sam'; by.dispatchEvent(new Event('input')); by.focus(); click('[data-action="ph-insert"]');
    ok(ed.value === 'One\nPathetic, really.\nTwo' && by.value === 'Sam', 'inserted on its own line, nothing replaced: ' + JSON.stringify([ed.value, by.value])); $('#toasts .toast:last-child button').click(); ok(ed.value === 'One\nTwo', 'Undo: ' + ed.value);
    ed.value = 'Hello there\nTwo'; ed.setSelectionRange(2, 2); click('[data-action="ph-insert"]'); ok(ed.value === 'Hello there\nPathetic, really.\nTwo', 'a line is not split: ' + ed.value); $('#toasts .toast:last-child button').click(); ok(ed.value === 'Hello there\nTwo' && ed.selectionEnd === 2, 'Undo puts the cursor back too: ' + ed.selectionEnd);
    setEditorMode('perform'); click('[data-action="ph-insert"]'); $$('[data-action="ph-insert"]')[2].click(); ok(ed.value === 'Hello there\nPathetic, really.\nIs that all you have?\nTwo', 'in Perform the next one follows the last: ' + ed.value); setEditorMode('edit');
    $('[data-action="ph-insert"]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })); ok(ed.value.split('Pathetic').length === 2, 'a double click adds it once');
    ok(spoken({ by: 'Sam' }, 'Hi.') === 'SAM: Hi.' && spoken({ by: 'a strict teacher, female' }, 'Hi.') === 'Hi.' && spoken({ by: 'José' }, 'Hi.') === 'JOSÉ: Hi.' && spoken({ by: '' }, 'Hi.') === 'Hi.', 'a label a script cannot read as a speaker is left out');
    for (const [l, n] of [['KNEEL.', 1], ['OBEY ME', 2], ['Listen: you are mine.', 4], ['Note: you are mine.', 4]]) for (const who of ['', 'a strict teacher, female']) { const a = K.analyzeScript('ALEX: Come here.\n' + spoken({ by: who }, l) + '\nAnd stay.', 150); ok(a.spokenWords === 4 + n && Object.keys(a.speakers).sort().join() === 'ALEX,NARRATOR', 'a phrase is not taken for a name or a note: ' + l + ' ' + JSON.stringify([a.spokenWords, a.speakers])); }
    { const was = state.project.planText, plan = ai => { state.project.planText = false; insertPhrase({ by: '', mode: 'say', ai }, 'Hi.'); return state.project.planText; }; ok(plan('ChatGPT plan · gpt-x') === true && plan('ChatGPT API · gpt-x') === false, 'a phrase written on the plan marks the script, one from the API does not'); state.project.planText = was; }
    ed.value = 'One\nTwo';
    by.focus(); replaceRange(0, 3, 'X'); ok(ed.value === 'X\nTwo' && by.value === 'Sam', 'a change to the script never lands in a field of another page: ' + JSON.stringify([ed.value, by.value]));
    // the next one: newest first, with the speaker and without repeats
    reply = 'New line one.\nNew line two.'; document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); await until(() => ph.sets.length === 2 && !ph.batch);
    ok(asked.length === 2 && /Spoken by: Sam/.test(asked[1].user) && /- Pathetic, really\./.test(asked[1].user) && state.view === 'phrases' && !state.genRun, 'Ctrl+Enter: ' + JSON.stringify(asked[1])); ok($('#phrases-list .ph-line').textContent === 'New line one.', 'newest first');
    ed.value = ''; click('[data-action="ph-insert"]'); ok(ed.value === 'SAM: New line one.\n', 'as that character: ' + ed.value);
    // previous generations: found, made again as they were, deleted and brought back
    const q = $('#ph-q'), search = v => { q.value = v; q.dispatchEvent(new Event('input')); return $$('#phrases-list .ph-set').length; }; ok(search('PATHETIC') === 1 && search('') === 2, 'search');
    click('[data-k="kind"][data-v="praise"]'); reply = 'Third.\n'; $$('[data-action="ph-more"]')[1].click(); await until(() => ph.sets.length === 3 && !ph.batch); ok(asked.length === 3 && /talks down/.test(asked[2].user) && ph.o.kinds.join() === 'degrade,praise' && ph.sets[0].kind === 'degrade', 'More repeats that set, only it, and leaves the form alone'); click('[data-k="kind"][data-v="degrade"]');
    $('[data-action="ph-rm"]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })); await sleep(50); ok(ph.sets.length === 3, 'the second click of a double click deletes nothing');
    search('pathetic'); reply = 'Seen at once.\n'; click('#ph-go'); await until(() => ph.sets.length === 4 && !ph.batch); ok(!q.value && $('#phrases-list .ph-line').textContent === 'Seen at once.', 'a search does not hide what is made'); await remove(); asked.pop();
    const gone = ph.sets[0].id; await remove(); ok(ph.sets.length === 2 && !(await api.phraseList()).some(s => s.id === gone), 'deleted'); $('#toasts .toast:last-child button').click(); await sleep(80); ok((await api.phraseList())[0].id === gone && ph.sets[0].id === gone, 'and Undo brings it back');
    // Stop keeps whole phrases only; a failure keeps what came and is said
    { let go, cancelled = ''; hold = new Promise(r => { go = r; }); cancelPhrase = id => { cancelled = id; go(); }; reply = 'Whole one.\nHalf of'; click('#ph-go'); await until(() => ph.run && ph.run.lines.length); ok($('#ph-live .ph-line').textContent === 'Whole one.' && /Stop/.test($('#ph-go').textContent), 'shown while it is written');
      await setView('studio'); await setView('phrases'); ok(/Stop/.test($('#ph-go').textContent) && !!$('#ph-live .ph-line'), 'also after looking elsewhere'); click('#ph-go'); await until(() => !ph.batch); cancelPhrase = keep.cancel; hold = null; ok(cancelled === asked[3].id && ph.sets[0].lines.join() === 'Whole one.', 'Stop: ' + JSON.stringify(ph.sets[0])); }
    callAI = async (m, s, u, f) => { f('Kept one.\nLost ha'); throw new Error('no connection'); }; $('#toasts').innerHTML = ''; click('#ph-go'); await until(() => !ph.batch && /no connection/.test($('#toasts').textContent)); ok(ph.sets[0].lines.join() === 'Kept one.' && /Generate/.test($('#ph-go').textContent), 'an error: ' + $('#toasts').textContent);
    for (const ended of ['length', 'refusal', 'cut', '']) { callAI = async (m, s, u, f, id, o) => { o.ended = ended; return 'Complete ' + ended + '.\nHalf of'; }; const id = ph.sets[0].id; click('#ph-go'); await until(() => ph.sets[0].id !== id && !ph.batch); ok(ph.sets[0].lines.length === (ended ? 1 : 2), 'a reply cut by ' + ended + ': ' + ph.sets[0].lines); await remove(); }
    { const n = ph.sets.length; callAI = async () => '```\n'; $('#toasts').innerHTML = ''; click('#ph-go'); await until(() => /No phrases/.test($('#toasts').textContent)); ok(ph.sets.length === n && /No phrases/.test($('#toasts').textContent), 'an empty reply is no set'); }
    { let n = 0; callAI = async () => { n++; return 'x'; }; click('[data-k="kind"][data-v="custom"]'); click('[data-k="kind"][data-v="praise"]'); const c = $('#ph-custom'); ok(!c.classList.contains('hidden') && document.activeElement === c, 'your own kind is typed'); click('#ph-go'); await sleep(30); ok(!n && !ph.batch, 'and asked for before anything is sent');
      c.value = 'smug'; c.dispatchEvent(new Event('input')); click('#ph-go'); await until(() => n && !ph.batch); ok(n === 1 && /^smug/.test($('#phrases-list .ph-head b').textContent), 'control: with it, it is'); state.providers.ollama.ready = false; $('#toasts').innerHTML = ''; click('#ph-go'); await sleep(30); ok(n === 1 && !!$('#toasts').textContent, 'an AI that is not set up is said'); state.providers.ollama.ready = true; }
    await sleep(80); await setView('studio'); ph.loaded = false; ph.sets = []; await setView('phrases'); await until(() => ph.loaded); ok(ph.o.kind === 'custom' && ph.o.custom === 'smug' && ph.o.count === 5, 'the choices are remembered: ' + JSON.stringify(ph.o)); ok(ph.sets.length === 6 && (await api.phraseList()).length === 6, 'and every generation, read back: ' + ph.sets.length);
    { const lost = { ...ph.sets[0], id: uid(), lines: ['Not saved yet.'] }; ph.sets = Ph.addSets(ph.sets, [lost]); callAI = async () => 'And now.'; click('#ph-go'); await until(() => ph.sets.length === 8 && !ph.batch); await sleep(80); const l = await api.phraseList(); ok(l.length === 8 && l.some(s => s.id === lost.id), 'one that could not be saved is saved with the next: ' + l.length); }
    { const l2 = { ...ph.sets[0], id: uid() }; ph.loaded = false; ph.sets = [l2]; await openPhrases(); ok((await api.phraseList()).some(s => s.id === l2.id) && ph.sets.length === 9, 'or when the list can be read again'); }
    // forms: any number mixed, your own kept, and removed only when asked
    { let user = '', made = 0; callAI = async (m, s, u) => { user = u; return 'Formed ' + ++made + '.'; };
      const fb = n => $$('[data-action="ph-form"]').find(b => b.dataset.name === n), names = () => ph.o.forms.map(f => f.name).join(), n = $('#ph-fname'), h = $('#ph-fhow');
      fb('Question').click(); fb('Order').click(); fb('Question').click(); ok(names() === 'Order' && fb('Order').getAttribute('aria-pressed') === 'true' && fb('Question').getAttribute('aria-pressed') === 'false', 'a form is picked and unpicked: ' + names());
      n.value = 'Rhyme'; h.value = 'two lines that rhyme'; n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      ok(ph.mine.length === 1 && state.settings.phraseForms[0].how === 'two lines that rhyme' && fb('Rhyme').classList.contains('on') && !n.value && !h.value && names() === 'Order,Rhyme', 'your own form is added and picked: ' + names());
      $('#toasts').innerHTML = ''; n.value = 'RHYME'; h.value = 'mine now'; click('[data-action="ph-form-add"]');
      ok(ph.mine.length === 1 && names() === 'Order,Rhyme' && n.value === 'RHYME' && h.value === 'mine now' && /already there/.test($('#toasts').textContent), 'a name that is there is not added twice, it is said, and what was typed stays');
      n.value = 'question'; click('[data-action="ph-form-add"]'); ok(ph.mine.length === 1 && names() === 'Order,Rhyme,Question', 'a given name is not taken either, it is picked: ' + names()); fb('Question').click();
      n.value = h.value = ''; n.blur(); click('[data-action="ph-form-add"]'); ok(ph.mine.length === 1 && document.activeElement === n, 'a form needs a name');
      fb('Question').click(); click('#ph-go'); await until(() => !ph.batch && user);
      ok(/Mix these forms/.test(user) && /- Order: an instruction/.test(user) && /- Rhyme: two lines that rhyme/.test(user) && /- Question: a question/.test(user), 'all of them are asked for: ' + user);
      ok(/^smug · \w+ · Order \/ Rhyme \/ Question$/.test($('#phrases-list .ph-head b').textContent) && Ph.filter(ph.sets, 'rhyme').length === 1, 'named on the set and found: ' + $('#phrases-list .ph-head b').textContent);
      fb('Order').click(); fb('Question').click(); user = ''; click('#ph-go'); await until(() => !ph.batch && user); ok(/Form of each: Rhyme: two lines that rhyme\./.test(user) && !/Mix/.test(user), 'one form: ' + user);
      click('[data-action="ph-form-rm"]'); ok(!ph.mine.length && !state.settings.phraseForms.length && !fb('Rhyme') && !ph.o.forms.length, 'removed when asked'); $('#toasts .toast:last-child button').click();
      ok(ph.mine.length === 1 && state.settings.phraseForms.length === 1 && fb('Rhyme').classList.contains('on'), 'and Undo brings it back, picked');
      click('[data-action="ph-form-rm"]'); user = ''; $$('[data-action="ph-more"]')[0].click(); await until(() => !ph.batch && user); ok(/Form of each: Rhyme/.test(user), 'a set made with a removed form is made again as it was: ' + user);
      n.value = '<img src=x onerror=1>'; click('[data-action="ph-form-add"]'); ok(!$('#ph-forms img') && fb('<img src=x onerror=1>'), 'a name is shown as text'); $$('[data-action="ph-form-rm"]').at(-1).click();
      // as many of your own as are read back, and not one more: a form past that would be dropped the next time the settings are read
      ph.mine = Array.from({ length: Ph.MAX_OWN - 1 }, (_, i) => ({ name: 'F' + i, how: '' })); renderForms(); n.value = 'Last'; click('[data-action="ph-form-add"]');
      ok(ph.mine.length === Ph.MAX_OWN && state.settings.phraseForms.length === Ph.MAX_OWN && Ph.cleanForms(state.settings.phraseForms).length === Ph.MAX_OWN, 'control: form ' + Ph.MAX_OWN + ' is added and read back');
      $('#toasts').innerHTML = ''; n.value = 'One more'; click('[data-action="ph-form-add"]');
      ok(ph.mine.length === Ph.MAX_OWN && n.value === 'One more' && $('#toasts').textContent.includes('At most ' + Ph.MAX_OWN), 'one more is refused before it could be lost, and what was typed stays');
      ph.mine = []; ph.o.forms = []; saveForms(); phSave(); n.value = '';
      ph.o.forms = [{ name: 'Gone', how: 'from an older version' }]; renderForms(); ok(fb('Gone') && fb('Gone').classList.contains('on'), 'a picked form that is no longer there is shown'); fb('Gone').click(); ok(!ph.o.forms.length, 'and can be unpicked');
      $('#toasts').innerHTML = ''; for (const f of Ph.FORMS) fb(f.name).click(); n.value = 'Extra'; click('[data-action="ph-form-add"]');
      ok(ph.o.forms.length === Ph.MAX_FORMS && !fb('Extra').classList.contains('on') && /At most/.test($('#toasts').textContent), 'at most ' + Ph.MAX_FORMS + ': ' + names()); $$('[data-action="ph-form-rm"]').at(-1).click();
      await setView('studio'); await setView('phrases'); ok(ph.o.forms.length === Ph.MAX_FORMS && fb('Promise').classList.contains('on') && !ph.mine.length, 'remembered: ' + names()); }
    // several kinds: one set each, back to back in the order picked; Stop or a failure ends the rest
    { const users = []; ph.o.forms = []; ph.o.kinds = ['praise']; ph.o.kind = 'praise'; renderForms();
      click('[data-k="kind"][data-v="praise"]'); ok(ph.o.kinds.join() === 'praise', 'the last kind picked stays picked');
      click('[data-k="kind"][data-v="tease"]'); click('[data-k="kind"][data-v="scold"]'); ok(/Generate 3 sets/.test($('#ph-go').textContent) && /^3 kinds.*Praise, Tease, Scold/.test($('#ph-scale').textContent), 'what Generate makes is said: ' + $('#ph-scale').textContent);
      callAI = async (m, s, u) => { users.push(u); return 'Line ' + users.length + '.'; }; const n0 = ph.sets.length; click('#ph-go'); await until(() => !ph.batch && users.length);
      ok(users.length === 3 && /praises/.test(users[0]) && /teases/.test(users[1]) && /scolds/.test(users[2]) && ph.sets.length === n0 + 3 && ph.sets.slice(0, 3).map(s => s.kind).join() === 'scold,tease,praise', 'one set per kind, in order: ' + ph.sets.slice(0, 3).map(s => s.kind));
      $$('[data-action="ph-more"]')[0].click(); await until(() => !ph.batch && users.length === 4); await sleep(30); ok(users.length === 4 && /scolds/.test(users[3]), 'More makes that one kind again, not all three');
      { let go; const before = users.length, h = new Promise(r => { go = r; }); cancelPhrase = () => go(); callAI = async (m, s, u, f) => { users.push(u); f('One.\n'); await h; return 'One.\n'; };
        click('#ph-go'); await until(() => ph.run && ph.run.lines.length); ok(/1 of 3/.test($('#ph-live').textContent), 'which of how many is being written is said: ' + $('#ph-live').textContent);
        click('#ph-go'); await until(() => !ph.batch); cancelPhrase = keep.cancel; ok(users.length === before + 1 && /Generate 3 sets/.test($('#ph-go').textContent), 'Stop ends the rest too: ' + (users.length - before)); }
      { let go; const before = users.length, h = new Promise(r => { go = r; }); callAI = async (m, s, u) => { users.push(u); return 'Saved first.'; }; savePhrases = async sets => { await h; return api.phraseAdd(sets); };
        click('#ph-go'); await until(() => users.length === before + 1 && !ph.run); click('#ph-go'); go(); await until(() => !ph.batch); savePhrases = keep.save; await sleep(50);
        ok(users.length === before + 1 && (await api.phraseList()).some(s => s.lines[0] === 'Saved first.'), 'Stop between two sets, while one is saved, ends the rest and keeps that one: ' + (users.length - before)); }
      { const before = users.length; callAI = async (m, s, u) => { users.push(u); throw new Error('down'); }; $('#toasts').innerHTML = ''; click('#ph-go'); await until(() => !ph.batch);
        ok(users.length === before + 1 && /down/.test($('#toasts').textContent), 'a failure ends the rest, and is said: ' + (users.length - before)); } }
    // emotes: actions, not words, one toggle away; shown and copied *like this*, and put in a script where the reader skips them
    { let sys = '', user = ''; ph.o.kinds = ['flirt']; ph.o.kind = 'flirt'; click('[data-k="mode"][data-v="emote"]');
      ok(ph.o.mode === 'emote' && $('[data-k="mode"][data-v="emote"]').classList.contains('active') && !$('[data-k="mode"][data-v="say"]').classList.contains('active'), 'one toggle: ' + ph.o.mode);
      callAI = async (m, s, u) => { sys = s; user = u; return '*leans in close*\n(smiles slowly)\n[sighs]\nbites her lip\n_hums (softly) and sways_'; }; click('#ph-go'); await until(() => !ph.batch && user);
      ok(/emotes: things the speaker does/.test(user) && /flirts/.test(user) && /Done by: Sam/.test(user) && /roleplay/.test(sys) && !/say aloud/.test(sys), 'emotes are asked for: ' + user);
      ok(ph.sets[0].lines.join('|') === 'leans in close|smiles slowly|sighs|bites her lip|hums (softly) and sways' && $('#phrases-list .ph-line').textContent === '*leans in close*' && / · Emote$/.test($('#phrases-list .ph-head b').textContent), 'stored bare, shown as emotes: ' + ph.sets[0].lines);
      click('[data-action="ph-copy"]'); ok(copied === '*leans in close*', 'copied as one: ' + copied); click('[data-action="ph-copyall"]'); ok(copied.split('\n')[3] === '*bites her lip*', 'all of them: ' + copied);
      const ed = editor(); ed.value = ''; click('[data-action="ph-insert"]'); ok(ed.value === 'SAM: (leans in close)\n' && !K.analyzeScript(ed.value, 150).spokenWords, 'in the script, where it is not read aloud: ' + ed.value); $('#toasts .toast:last-child button').click();
      ed.value = ''; $$('[data-action="ph-insert"]')[4].click(); ok(ed.value === 'SAM: (hums softly and sways)\n' && !K.analyzeScript(ed.value, 150).spokenWords, 'one with brackets of its own is not read aloud either: ' + ed.value); $('#toasts .toast:last-child button').click();
      click('[data-k="mode"][data-v="say"]'); user = ''; click('#ph-go'); await until(() => !ph.batch && user); ok(/different phrases/.test(user) && /say aloud/.test(sys) && ph.o.mode === 'say', 'and back to words said aloud'); }
    // every press varies, and nothing made before comes back
    { const users = []; let reply2 = ''; callAI = async (m, s, u) => { users.push(u); return reply2; }; const angle = u => (u.match(/This batch leans on (.+?)\. /) || [])[1];
      reply2 = 'Line 1.\nBrand new one.\nLINE 2.'; const n0 = ph.sets.length; click('#ph-go'); await until(() => !ph.batch && users.length); // Line 1 and 2: made by the batch above
      ok(ph.sets.length === n0 + 1 && ph.sets[0].lines.join('|') === 'Brand new one.', 'lines made before are dropped, whatever their case: ' + ph.sets[0].lines);
      ok(Ph.ANGLES.includes(angle(users[0])) && /do not repeat these/.test(users[0]), 'a lean is picked and what came before is listed: ' + users[0]);
      for (let i = 0; i < 6; i++) { reply2 = 'Fresh ' + i + '.'; click('#ph-go'); await until(() => !ph.batch && users.length === i + 2); }
      ok(new Set(users.map(angle)).size > 1, 'the lean changes from press to press: ' + users.map(angle));
      $('#toasts').innerHTML = ''; reply2 = 'Brand new one.\nfresh 1.'; const n1 = ph.sets.length; click('#ph-go'); await until(() => !ph.batch && users.length === 8);
      ok(ph.sets.length === n1 && /made before/.test($('#toasts').textContent), 'a reply of repeats only is no set, and is said: ' + $('#toasts').textContent); }
  } catch (e) { errs.push('threw ' + (e.stack || e)); } finally {
    callAI = keep.call; cancelPhrase = keep.cancel; savePhrases = keep.save; delete navigator.clipboard.writeText;
    for (const s of ph.sets) await api.phraseRemove(s.id).catch(() => {});
    ph.sets = []; ph.q = ''; state.providers.ollama.ready = keep.ready; state.settings.engine = keep.engine; state.settings.phrases = keep.set; state.settings.phraseForms = keep.forms; saveSettings();
    await setView('studio'); editor().value = keep.text; state.project.snapshots = keep.snaps; refreshAnalysis(); $('#toasts').innerHTML = keep.toasts;
  }
  return errs.join('; ');
}
