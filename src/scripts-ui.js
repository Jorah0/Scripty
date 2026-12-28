/* "Find scripts": search for a script to read, or bring one in, then choose which sounds it gets. What is searched and how a text is scanned:
   src/core/scriptsearch.js. Nothing is added to a script until "Use" is pressed, and the words of its author stay as they are. */
'use strict';
const SS = window.ScriptSearch;
let scriptApi = { search: api.scriptSearch, get: api.scriptGet, open: api.openExternal, cancel: id => api.cancel(id) }; // a check replaces these
// list: what the last search found (null before one). sel: the script being looked at. turn: only the newest search or text may answer.
const ss = { q: '', voice: '', list: null, sel: null, busy: '', turn: 0 };
const ssSafe = () => state.settings.scriptsSafe !== false;
const VOICE_NAMES = { '': 'Any voice, any listener', F4A: 'Woman, to anyone', M4A: 'Man, to anyone', A4A: 'Anyone, to anyone', F4M: 'Woman, to a man', M4F: 'Man, to a woman', F4F: 'Woman, to a woman', M4M: 'Man, to a man' };

function openScripts() {
  const f = $('#ss-form');
  if (!f.firstChild) { // once: what is being typed stays
    f.innerHTML = '<div class="field"><label for="ss-q">What should it be about?</label><input class="input" id="ss-q" maxlength="120" placeholder="e.g. rain, lullaby, lighthouse, librarian" spellcheck="false"></div>' +
      '<button class="btn primary" data-action="ss-search">' + ic('search') + '<span>Search</span></button>' +
      '<span class="hint">Shows stories, poems and lullabies from Wikisource here. Free to use; some ask you to name the author.</span>' +
      '<div class="ph-group"><span class="lbl">ASMR scripts, in your browser</span><div class="two"><select class="input" id="ss-voice" aria-label="Who speaks to whom">' + SS.VOICES.map(v => '<option value="' + v + '">' + VOICE_NAMES[v] + '</option>').join('') + '</select>' +
      '<label class="mini"><input type="checkbox" id="ss-safe"> No adult scripts</label></div><div class="ss-sites" id="ss-sites"></div>' +
      '<span class="hint">These sites do not let an app search them, so your search opens there. Copy the script you like and paste it below. Each author sets their own rules for use.</span></div>' +
      '<div class="ph-group"><span class="lbl">Bring in a script</span><textarea class="input" id="ss-text" rows="6" placeholder="Paste the script here" aria-label="The script"></textarea>' +
      '<div class="two"><input class="input" id="ss-title" maxlength="200" placeholder="Title" aria-label="Title"><input class="input" id="ss-author" maxlength="120" placeholder="Author" aria-label="Author"></div>' +
      '<input class="input" id="ss-url" maxlength="2000" placeholder="Link to its page (optional)" aria-label="Link to its page (optional)" spellcheck="false">' +
      '<button class="btn" data-action="ss-paste">' + ic('wave') + 'Scan it for sounds</button></div>';
    $('#ss-q').oninput = e => { ss.q = e.target.value; };
    $('#ss-voice').onchange = e => { ss.voice = e.target.value; };
    $('#ss-safe').onchange = e => { state.settings.scriptsSafe = e.target.checked; saveSettings(); ssSites(); };
    $('#view-scripts').onkeydown = e => { // on this page these keys never start the AI writer
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.key !== 'Enter' || e.isComposing || !(ctrl || e.target.id === 'ss-q')) return;
      e.preventDefault(); e.stopPropagation();
      if (e.target.id === 'ss-q') ACTIONS['ss-search'](); else if (f.contains(e.target)) ACTIONS['ss-paste']();
    };
  }
  $('#ss-safe').checked = ssSafe(); ssSites(); renderScripts();
}
function ssSites() {
  $('#ss-sites').innerHTML = SS.links('', '', ssSafe()).filter(l => !(l.adult && ssSafe())).map(l => '<button class="btn sm" data-action="ss-open" data-id="' + l.id + '" title="' + esc(l.about) + '">' + ic('external') + esc(l.label) + '</button>').join('');
}

/** A text to look at. o.project: it is the open script, so the sounds go into that one. */
function lookAt(o) {
  const text = o.text.replace(/\r\n?/g, '\n'), edits = SS.scan(text);
  ss.turn++; ss.busy = '';
  ss.sel = { title: '', author: '', url: '', licence: '', project: null, ...o, text, edits, off: new Set(), req: '', pauses: edits.some(e => e.label === 'Pause') ? [] : SS.pauses(text), quiet: !o.project, timed: true };
  renderScripts(); $('#view-scripts').scrollTop = 0;
}
const chosen = s => [...s.edits.filter(e => !s.off.has(e) && (s.timed || e.label !== 'Pause')), ...(s.quiet ? s.pauses : [])];

function renderScripts() {
  const out = $('#ss-out');
  $('#ss-status').innerHTML = ss.busy ? '<span class="spinner"></span> ' + esc(ss.busy) : '';
  if (ss.sel) return renderFound(ss.sel, out);
  out.innerHTML = !ss.list ? (ss.busy ? '' : '<div class="empty">' + ic('book') + '<div>Search, or paste a script you found.</div></div>')
    : !ss.list.length ? '<div class="empty">' + ic('search') + '<div>Nothing found here. Try fewer or other words, or search one of the sites on the left.</div></div>'
      : ss.list.map(r => '<div class="list-row ss-about"><div class="meta"><b title="' + esc(r.title) + '">' + esc(r.title) + '</b><span>' + r.words.toLocaleString() + ' words · about ' + K.fmtTime(r.words / K.SCRIPT_TYPES.asmr.wpm * 60) + '</span><span>' + esc(r.about) + '</span></div>' +
        '<button class="icon-btn" data-action="open-url" data-url="' + esc(r.page) + '" title="Open its page" aria-label="Open the page of ' + esc(r.title) + '">' + ic('external') + '</button>' +
        '<button class="btn sm primary" data-action="ss-get" data-id="' + r.id + '">' + ic('wave') + 'Scan for sounds</button></div>').join('');
}
function renderFound(s, out) {
  const sounds = s.edits.filter(e => e.label !== 'Pause'), rest = s.edits.length - sounds.length, ai = esc(pname(primaryMember().provider)), terms = s.project ? [] : SS.terms(s.text);
  const row = e => {
    const found = cueMatch(e.label), name = esc(e.label);
    return '<div class="list-row"><input type="checkbox" data-ss-edit="' + s.edits.indexOf(e) + '"' + (s.off.has(e) ? '' : ' checked') + ' aria-label="Add ' + name + '">' +
      '<button class="round-play" data-action="play-cue" data-label="' + name + '" title="Play" aria-label="Play ' + name + '"' + (found ? '' : ' disabled') + '>' + ic('play') + '</button>' +
      '<div class="meta"><b>' + name + '</b><span title="' + esc(e.line) + '">' + (e.kind === 'note' ? 'the author’s direction: ' : 'after: ') + '“' + esc(e.line) + '”</span></div>' + (found ? '' : '<span class="badge" title="Use Find or Takes for it once the script is open">no sound yet</span>') + '</div>';
  };
  out.innerHTML = '<div class="row gap wrap" style="margin-bottom:10px"><button class="btn sm ghost" data-action="ss-back">' + (s.project ? 'Cancel' : ss.list ? 'Back to the results' : 'Back') + '</button>' +
    (s.url ? '<button class="btn sm ghost" data-action="open-url" data-url="' + esc(s.url) + '">' + ic('external') + 'Its page</button>' : '') +
    (s.project ? '' : '<button class="btn sm" data-action="ss-ref" title="The AI takes the style, layout and pacing of new ASMR scripts from it, never its lines">' + ic('book') + 'Keep as a style reference</button>') + '<button class="btn primary" style="margin-left:auto" data-action="ss-use">' + ic('check') + (s.project ? 'Put these in my script' : 'Use this script') + '</button></div>' +
    '<div class="card" style="padding:12px 14px"><b>' + esc(s.title || 'Untitled script') + '</b>' + (s.author ? ' <span class="muted">by ' + esc(s.author) + '</span>' : '') + '<div class="hint" id="ss-size"></div>' +
    (!s.project && SS.adult(s.title + '\n' + s.text) ? '<div class="hint" style="color:var(--warn)">This looks like a script for adults.</div>' : '') +
    (s.project ? '' : '<div class="hint">' + (s.licence ? esc(s.licence) : terms.length ? 'What the text says about using it:' : 'The text does not say how it may be used. Look on its page, or ask the author, before you publish a reading.') + '</div>') +
    (s.licence ? '' : terms.map(t => '<div class="hint">“' + esc(t) + '”</div>').join('')) + '</div>' +
    '<div class="row gap wrap" style="margin:12px 0 8px"><b>Sounds (' + sounds.length + ')</b><button class="btn sm" data-action="ss-ai" style="margin-left:auto" title="Sends the text to ' + ai + '. It can only suggest sounds, never change a word.">' + (s.req ? ic('stop') + 'Stop' : ic('sparkles') + 'Ask ' + ai + ' for more') + '</button></div>' +
    (s.req ? '<div class="hint"><span class="spinner"></span> ' + ai + ' is reading the script…</div>' : '') +
    (sounds.length ? sounds.map(row).join('') : '<div class="hint">No sound found in the text. Ask your AI for ideas, or add cues yourself once the script is open.</div>') +
    (rest ? '<label class="mini" style="margin:6px 0"><input type="checkbox" id="ss-timed"' + (s.timed ? ' checked' : '') + '> Make the author’s ' + (rest === 1 ? 'pause a timed one' : rest + ' pauses timed ones') + '</label>' : '') +
    (s.pauses.length ? '<label class="mini" style="margin:6px 0"><input type="checkbox" id="ss-quiet"' + (s.quiet ? ' checked' : '') + '> 2 seconds of quiet after each paragraph (' + s.pauses.length + ')</label>' : '') +
    (s.text.length > SS.MAX_TEXT ? '<div class="hint">Only the first ' + SS.MAX_TEXT.toLocaleString() + ' characters were scanned. The rest is kept as it is.</div>' : '') +
    '<details class="card" open style="margin-top:10px"><summary>' + ic('book') + 'The script with these sounds</summary><pre class="ss-text" id="ss-text-out" tabindex="0" aria-label="The script with these sounds"></pre></details>';
  showChosen();
}
/** Only what depends on the ticks: drawing the list again would lose the focus. */
function showChosen() {
  const s = ss.sel, text = SS.apply(s.text, chosen(s)), a = K.analyzeScript(text, s.project ? wpm() : K.SCRIPT_TYPES.asmr.wpm);
  $('#ss-text-out').textContent = text;
  $('#ss-size').textContent = a.spokenWords.toLocaleString() + ' spoken words · about ' + K.fmtTime(a.seconds) + ' · ' + a.cues.filter(c => c.kind !== 'pause').length + ' sounds in all';
}
document.addEventListener('change', e => {
  const s = ss.sel, i = e.target.dataset && e.target.dataset.ssEdit;
  if (!s || (i == null && !['ss-quiet', 'ss-timed'].includes(e.target.id))) return;
  if (i == null) s[e.target.id.slice(3)] = e.target.checked; else if (e.target.checked) s.off.delete(s.edits[i]); else s.off.add(s.edits[i]);
  showChosen();
});
const ssStopAI = () => { if (ss.sel && ss.sel.req) scriptApi.cancel(ss.sel.req); };
/** One look-up at a time: a newer one, or a text opened since, makes an older answer too late. */
async function ssAsk(saying, what, then) {
  const turn = ++ss.turn;
  ssStopAI(); ss.sel = null; ss.busy = saying; renderScripts();
  let got, failed = '';
  try { got = await what(); } catch (e) { failed = cleanErr(e); }
  if (turn !== ss.turn) return;
  ss.busy = '';
  if (failed) toast(failed, 'err'); else then(got);
  renderScripts();
}

Object.assign(ACTIONS, {
  'ss-search': () => {
    const q = ss.q.trim();
    if (!q) { toast('Type what it should be about.'); return $('#ss-q').focus(); }
    return ssAsk('Searching Wikisource for “' + q + '”…', () => scriptApi.search(q), list => { ss.list = list; });
  },
  'ss-open': el => { const l = SS.links(ss.q, ss.voice, ssSafe()).find(x => x.id === el.dataset.id); return l && scriptApi.open(l.url); },
  'ss-get': el => {
    const r = ss.list.find(x => String(x.id) === el.dataset.id);
    return r && ssAsk('Getting “' + r.title + '”…', () => scriptApi.get(r.id), page => {
      const w = SS.fromWiki(new DOMParser().parseFromString(page.html, 'text/html'), ScriptFile.fromPage);
      if (K.countWords(w.text) < 30) return toast('This page is only an overview of a longer work. Open its page to choose a part, then paste that here.', 'err');
      lookAt({ title: r.title, author: w.author, url: r.page, licence: 'From Wikisource. ' + (w.licence || 'See its page for the licence.'), text: w.text });
    });
  },
  'ss-paste': () => {
    const v = id => $('#' + id).value.trim(), text = $('#ss-text').value, url = v('ss-url');
    if (!text.trim()) { toast('Paste the script first.'); return $('#ss-text').focus(); }
    if (url && !/^https?:\/\/\S+$/i.test(url)) { toast('The link has to start with https://', 'err'); return $('#ss-url').focus(); }
    ssStopAI(); lookAt({ title: v('ss-title') || SS.titleOf(text), author: v('ss-author'), url, text });
  },
  'ss-scan-open': async () => {
    const text = editor().value;
    if (!text.trim()) return toast('The script is empty. Write or find one first.');
    ssStopAI(); await setView('scripts'); lookAt({ title: state.project.title, project: state.project, text });
  },
  'ss-back': async () => {
    const s = ss.sel;
    ssStopAI(); ss.sel = null; renderScripts();
    if (s && s.project) { await setView('studio'); setTool('cues'); }
  },
  'ss-ai': async () => {
    const s = ss.sel, m = primaryMember(), by = m.provider; // m is the live setting: the writer can be changed while it writes
    if (s.req) return ssStopAI();
    if (!checkReady([m])) return;
    const p = SS.prompt(SS.head(s.text)), req = s.req = uid(); renderScripts();
    let got = [], failed = '';
    try { got = SS.parse(await callAI(m, p.system, p.user, null, req, { temperature: 0.5 }), s.text); } catch (e) { failed = cleanErr(e); }
    for (const e of got) e.by = by; // kept for ss-use
    s.req = '';
    const lineOf = e => s.text.lastIndexOf('\n', e.start - 1), taken = new Set(s.edits.filter(e => e.label !== 'Pause').map(lineOf)), more = got.filter(e => !taken.has(lineOf(e))); // one sound to a line
    s.edits = [...s.edits, ...more].sort((a, b) => a.start - b.start);
    if (ss.sel !== s) return;
    renderScripts();
    toast(failed || (more.length ? more.length + (more.length === 1 ? ' more sound' : ' more sounds') + ' to choose from.' : 'No new sounds came back.'), failed ? 'err' : '');
  },
  // the author's own text, as found: its layout is what the writer learns from (see K.buildPrompt)
  'ss-ref': () => {
    const s = ss.sel, refs = state.settings.styleRefs;
    if (!s || s.project) return;
    if (refs.some(r => r.text === s.text.slice(0, 20000))) return toast('This script is already one of your reference scripts.');
    if (refs.length >= MAX_REFS) return toast('You have ' + MAX_REFS + ' reference scripts. Remove one in the brief (Reference scripts) first.', 'err');
    const r = { id: uid(), title: (s.title || 'Reference script').slice(0, 200), text: s.text.slice(0, 20000), on: true };
    refs.push(r); saveSettings(); renderBrief();
    toast('Kept as a style reference. New ASMR scripts the AI writes will follow its style.', 'ok', { label: 'Undo', fn: () => { const i = refs.indexOf(r); if (i >= 0) { refs.splice(i, 1); saveSettings(); renderBrief(); } } });
  },
  'go-scripts': () => setView('scripts'),
  'baseline-on': el => { const r = state.settings.styleRefs.find(x => x.id === el.dataset.id); if (r) { r.on = el.checked; saveSettings(); renderBrief(); } },
  'baseline-rm': el => {
    const refs = state.settings.styleRefs, i = refs.findIndex(x => x.id === el.dataset.id);
    if (i < 0) return;
    const [r] = refs.splice(i, 1); saveSettings(); renderBrief();
    toast('Removed “' + r.title + '”.', 'ok', { label: 'Undo', fn: () => { if (refs.length >= MAX_REFS) return toast('You have ' + MAX_REFS + ' reference scripts again, so it was not put back.', 'err'); refs.splice(Math.min(i, refs.length), 0, r); saveSettings(); renderBrief(); } });
  },
  'ss-use': async () => {
    const s = ss.sel;
    if (!s || s.saving) return;
    const edits = chosen(s), text = SS.apply(s.text, edits), n = edits.filter(e => e.label !== 'Pause').length, said = n + (n === 1 ? ' sound added.' : ' sounds added.');
    ssStopAI();
    if (s.project) {
      if (state.project !== s.project || editor().value !== s.text) return toast('The script changed since it was scanned, so nothing was added. Scan it again.', 'err');
      ss.sel = null; await setView('studio');
      if (!edits.length) return;
      const snap = replaceEditor(text, 'Before adding sounds'); for (const e of edits) if (e.by) notePlanText(e.by); setTool('cues');
      return toast(said, 'ok', { label: 'Undo', fn: undoFor(snap) });
    }
    const p = newProject('asmr');
    Object.assign(p, { title: s.title || 'Untitled script', content: text, origin: cleanOrigin({ ...s, terms: s.licence ? [] : SS.terms(s.text) }) }); p.brief.mode = 'fix';
    p.planText = edits.some(e => e.by && isPlan(e.by)); // as notePlanText does for the open script
    if (text !== s.text) p.snapshots = [{ id: uid(), t: Date.now(), label: 'As you found it', content: s.text, words: K.countWords(s.text), auto: false }];
    s.saving = true;
    const opened = await openProjectObj(p).finally(() => { s.saving = false; });
    if (opened === false) return; // the script that is open could not be saved: this one is still here
    if (ss.sel === s) ss.sel = null;
    setTool('cues');
    if (n) toast(said + ' Want several real recordings for each?', 'ok', { label: 'Takes for every cue', fn: () => { if (state.project === p) ACTIONS['takes-all'](); } });
  },
});

/** Self-check: the search, the browser and the AI are stand-ins. */
async function scriptsCheck() {
  const errs = [], ok = (c, m) => { if (!c) errs.push(m); };
  const was = state.project, keep = { api: scriptApi, call: callAI, text: editor().value, engine: JSON.parse(JSON.stringify(state.settings.engine)), ready: state.providers.ollama.ready, plan: state.providers.chatgpt.ready, planText: was.planText, toasts: $('#toasts').innerHTML, safe: state.settings.scriptsSafe, refs: [...state.settings.styleRefs], tool: state.tool, snaps: [...was.snapshots] };
  const click = q => $(q).click(), opened = []; let made = null;
  try {
    const page = '<div class="ws-header"><span class="contributor-text">by <span class="fn">Nathaniel <b>H</b></span></span></div><p>Listen to the rain<span class="pagenum">12</span> on the roof of this old house, and come a little closer to me now, my dear friend, for the night is long.</p><p>(thunder rolls)</p><p>He knocked on the door. &lt;img src=x onerror="window.__ss=1"&gt;</p><div class="licenseContainer"><style>x{}</style>Creative Commons  Attribution 3.0</div><script>window.__ss = 1</scr' + 'ipt>';
    let slow = null, sent = ''; const row = { id: 7, title: '<img src=x onerror="window.__ss=1">Night', words: 1900, about: '<b>bold</b>', page: 'https://en.wikisource.org/?curid=7' };
    scriptApi = { search: async q => { if (q === 'slow') await new Promise(r => { slow = r; }); if (q === 'down') throw new Error('Could not reach Wikisource.'); return q === 'none' ? [] : [row]; }, get: async () => ({ id: 7, title: 'x', html: page, page: row.page }), open: u => { opened.push(u); }, cancel: () => {} };
    state.settings.scriptsSafe = undefined; await setView('scripts'); ok($('#view-scripts').classList.contains('active') && $('#ss-safe').checked && !$('#ss-sites [data-id="scriptbin"]'), 'the page opens, with adult sites left out');
    const type = (id, v) => { const x = $('#' + id); x.value = v; x.dispatchEvent(new Event('input')); }, enter = o => $('#ss-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...o }));
    type('ss-q', 'rain & tea'); $('#ss-voice').value = 'F4A'; $('#ss-voice').dispatchEvent(new Event('change')); click('#ss-sites [data-id="reddit"]'); ok(/^https:\/\/www\.reddit\.com\/r\/ASMRScriptHaven\/search\/\?q=rain\+%26\+tea\+F4A\+nsfw%3Ano/.test(opened[0]), 'a community opens in the browser: ' + opened[0]);
    click('#ss-safe'); ok(!!$('#ss-sites [data-id="scriptbin"]') && state.settings.scriptsSafe === false, 'the rest only when asked');
    type('ss-q', 'none'); enter(); ok(await until(() => /Nothing found/.test($('#ss-out').textContent)), 'nothing found is said'); type('ss-q', 'down'); enter(); ok(await until(() => /Could not reach/.test($('#toasts').textContent)) && !ss.busy, 'a failed search is said');
    type('ss-q', 'slow'); enter(); await until(() => slow); ok(/Searching/.test($('#ss-status').textContent), 'a search shows'); type('ss-q', 'rain'); enter({ ctrlKey: true }); await until(() => ss.list && ss.list.length); const kept = ss.list;
    ok(state.view === 'scripts' && !state.genRun, 'Ctrl+Enter searches, it does not write'); slow(); await sleep(30); ok(ss.list === kept, 'a late answer does not replace a newer one');
    ok(/20/.test($('#ss-out').textContent) && !$('#ss-out img') && !$('#ss-out .meta b b'), 'results are shown as text: ' + $('#ss-out').textContent);
    click('[data-action="ss-get"]'); ok(await until(() => ss.sel), 'a text opens'); const s = ss.sel;
    ok(s.author === 'Nathaniel H' && s.licence === 'From Wikisource. Creative Commons Attribution 3.0' && !/Commons/.test(s.text) && !/12|window\.__ss = 1/.test(s.text) && s.edits.map(e => e.label).join() === 'Gentle rain,thunder rolls,Soft knock', 'it is read and scanned: ' + JSON.stringify([s.author, s.text, s.edits.map(e => e.label)]));
    ok($('#ss-text-out').textContent.includes('the night is long. [SFX: Gentle rain]') && !$('#ss-out img') && /Wikisource/.test($('#ss-out').textContent), 'and shown with its sounds');
    const box = $('[data-ss-edit="2"]'); box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); ok(state.view === 'scripts' && !state.genRun, 'Ctrl+Enter on a sound starts nothing'); box.focus(); box.click(); ok(!$('#ss-text-out').textContent.includes('Soft knock') && document.activeElement === box, 'a sound can be left out');
    Object.assign(state.settings.engine, { mode: 'single', single: { provider: 'chatgpt', model: 'm' } }); state.providers.ollama.ready = state.providers.chatgpt.ready = true;
    const at = s.text.split('\n').findIndex(l => l.startsWith('He knocked')) + 1; callAI = async (m, sys, user) => { sent = user; return '1: [SFX: second one here]\n' + at + ': [SFX: candle flame flutter]\n' + at + ': New words.'; };
    s.edits = s.edits.filter(e => e.label !== 'Soft knock'); click('[data-action="ss-ai"]'); ok(await until(() => sent && !s.req) && s.edits.length === 3 && s.edits[2].kind === 'ai' && !$('#ss-text-out').textContent.includes('New words'), 'the AI can only add sounds, one to a line: ' + JSON.stringify(s.edits));
    ok(state.project === was, 'nothing is made before Use'); click('[data-action="ss-use"]'); await until(() => state.project !== was && state.view === 'studio' && !ss.sel && state.tool === 'cues'); made = state.project;
    ok(made !== was && made.brief.type === 'asmr' && made.origin.author === 'Nathaniel H' && made.origin.url === row.page && editor().value.includes('[SFX: thunder rolls]') && made.snapshots.some(x => x.content === s.text) && !window.__ss, 'Use makes a new ASMR script that knows its author: ' + JSON.stringify(made.origin)); ok(/Nathaniel H/.test($('#view-studio').textContent), 'the Sounds page names them'); ok(made.planText === true, 'a cue the ChatGPT plan wrote marks the new script');
    let copied = ''; Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async t => { copied = t; } }); ACTIONS['copy-credits'](); delete navigator.clipboard.writeText; ok(/^Script: ".*Night" by Nathaniel H, From Wikisource. Creative Commons Attribution/.test(copied), 'credits name the author: ' + copied);
    ok(normalizeProject({ ...made, origin: { title: 4, author: 'A', url: 'javascript:alert(1)', terms: ['x', 5] } }).origin.url === '' && normalizeProject({ ...made, origin: 'x' }).origin === null, 'an odd project file is made whole');
    // the open script: only cues go in, an edit in between stops it, and it can be undone
    const own = 'WREN: Let me pour you some tea.\n\nWREN: Sleep now.', put = t => { editor().value = t; markDirty(); refreshAnalysis(); };
    put(own); await ACTIONS['ss-scan-open'](); ok(ss.sel.edits.length === 1 && !ss.sel.quiet && /Put these/.test($('#ss-out').textContent), 'the open script is scanned');
    put(own + ' More.'); $('#toasts').innerHTML = ''; await ACTIONS['ss-use'](); ok(/changed/.test($('#toasts').textContent) && editor().value === own + ' More.', 'typing since then is not lost'); put(own);
    await ACTIONS['ss-use'](); ok(editor().value === 'WREN: Let me pour you some tea. [SFX: Pouring water]\n\nWREN: Sleep now.' && state.view === 'studio', 'its sounds go in: ' + editor().value); [...$$('#toasts button')].pop().click(); ok(editor().value === own, 'and out again');
    // a cue the ChatGPT plan wrote marks the open script too: who wrote it counts, not who is chosen by the time it is there, and not one left out
    { const cues = async (by, then, leaveOut) => {
        put(own); state.project.planText = false; Object.assign(state.settings.engine, { mode: 'single', single: { provider: by, model: 'm' } }); await ACTIONS['ss-scan-open']();
        let go = null; callAI = () => new Promise(r => { go = r; }); click('[data-action="ss-ai"]'); await until(() => go); state.settings.engine.single.provider = then; go('3: [SFX: candle flame flutter]'); await until(() => !ss.sel.req);
        const e = ss.sel.edits.find(x => x.kind === 'ai'); if (leaveOut) ss.sel.off.add(e); await ACTIONS['ss-use'](); return [!!e && editor().value.includes(e.label), state.project.planText].join(); };
      const got = [await cues('chatgpt', 'chatgpt'), await cues('chatgpt', 'ollama'), await cues('chatgpt', 'chatgpt', true), await cues('ollama', 'chatgpt'), await cues('ollama', 'ollama')].join(' ');
      ok(got === 'true,true true,true false,false true,false true,false', 'plan cues mark the script they go into: ' + got); put(own); }
    // pasted
    await setView('scripts'); $('#ss-text').value = '[F4A] A quiet night [Comfort]\nFree to use with credit to me.\n(door opens)\nHello.'; $('#ss-url').value = 'file:///c:/x'; click('[data-action="ss-paste"]'); ok(!ss.sel, 'a link that is not a web page is refused');
    $('#ss-url').value = ''; click('[data-action="ss-paste"]'); ok(ss.sel && ss.sel.title === 'A quiet night' && /credit to me/.test($('#ss-out .card').textContent) && ss.sel.edits.length === 1, 'a pasted script shows what its author asks'); click('[data-action="ss-back"]'); ok(!ss.sel && $('#ss-text').value, 'Back keeps what was pasted');
    // a style reference: kept once, the author's own text, and it goes with an ASMR request only while switched on
    state.settings.styleRefs = []; click('[data-action="ss-paste"]'); const pasted = ss.sel.text; click('[data-action="ss-ref"]'); click('[data-action="ss-ref"]');
    const refs = state.settings.styleRefs, sentRef = () => K.buildPrompt(buildBriefForAI(true)).user.includes('<reference_script title="A quiet night">'), mode = brief().mode; brief().mode = 'create';
    ok(refs.length === 1 && refs[0].text === pasted && refs[0].on, 'a script is kept once as a style reference: ' + JSON.stringify(refs));
    ok(brief().type === 'asmr' && sentRef(), 'it goes with an ASMR request'); ok(!JSON.stringify(answerApp('brief', { id: state.project.id })).includes('reference_script'), 'an AI app never gets it: it is kept in the settings'); renderBrief(); ok(/A quiet night/.test($('#brief-body').textContent) && /1 of 1 in use/.test($('#brief-body').textContent), 'the brief lists it');
    $('#brief-body [data-action="baseline-on"]').click(); ok(!refs[0].on && !sentRef(), 'switched off, it stays home');
    $('#brief-body [data-action="baseline-rm"]').click(); ok(!state.settings.styleRefs.length, 'it can be removed'); [...$$('#toasts button')].pop().click(); ok(state.settings.styleRefs.length === 1, 'and put back'); brief().mode = mode;
  } catch (e) { errs.push('threw ' + (e.stack || e)); } finally {
    scriptApi = keep.api; callAI = keep.call; state.providers.ollama.ready = keep.ready; state.providers.chatgpt.ready = keep.plan; was.planText = keep.planText; state.settings.engine = keep.engine; state.settings.scriptsSafe = keep.safe; state.settings.styleRefs = keep.refs; renderBrief();
    Object.assign(ss, { q: '', voice: '', list: null, sel: null, busy: '' }); $('#ss-form').innerHTML = '';
    if (state.project !== was) { await openProjectObj(was); if (made) await api.deleteProject(made.id).catch(() => {}); }
    await setView('studio'); editor().value = keep.text; was.snapshots = keep.snaps; markDirty(); refreshAnalysis(); setTool(keep.tool); $('#toasts').innerHTML = keep.toasts; saveSettings();
  }
  return errs.join('; ');
}
