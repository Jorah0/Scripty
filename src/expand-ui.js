/* Make it longer: core/expand.js asks for the new text part by part until the length is reached. The user then sees every addition and change,
   leaves out what they do not want, goes on adding, or puts it into the script. Until then the script is not touched. */
'use strict';
let longer = null; // the open window: { proj, base, doc, cursor, where, target, note, skip, run, last, status, form }
const wordsOf = text => lengthNow(K.analyzeScript(text, wpm())).words;
const longerText = x => Expand.result(x.doc, x.skip);
const timeOf = words => K.fmtTime(Math.round(words / wpm() * 60));

function expandModal() {
  const base = editor().value;
  if (!base.trim()) return toast('Write or generate a script first.', 'err');
  const doc = Expand.open(base), have = wordsOf(base), plan = targetPlan().words;
  let at = base.slice(0, editor().selectionStart).split(/\r?\n/).length - 1;
  while (at > 0 && !doc.lines[at].text.trim()) at--;
  openModal({ title: 'Make it longer', wide: true, body: '<div id="longer-body"></div>', onClose: () => { if (longer && longer.run) cancelRun(longer.run); longer = null; } });
  longer = { proj: state.project, base, doc, cursor: doc.lines[at], where: 'spread', target: plan > have * 1.05 ? plan : Math.round(have * 1.25), note: '', skip: new Set(), run: null, last: null, status: '', form: true };
  renderLonger();
}
function longerPlan(x) {
  const have = wordsOf(longerText(x)), p = Expand.plan(have, x.target);
  if (!p.need) return 'The script already has ' + have.toLocaleString() + ' words. Choose more.';
  return 'Adds about ' + p.need.toLocaleString() + ' words (' + timeOf(p.need) + ') in ' + (p.parts === 1 ? '1 part' : 'about ' + p.parts + ' parts') + (p.each > Expand.PART ? '. That is more than one go adds: you can go on afterwards' : '') + '. Each part is one request to ' + pname(primaryMember().provider) + '.';
}
function renderLonger() {
  const host = $('#longer-body'), x = longer;
  if (!host || !x) return;
  const have = wordsOf(longerText(x)), list = Expand.changes(x.doc), cut = s => esc(s.length > 90 ? s.slice(0, 90) + '…' : s), brieftarget = targetPlan().words;
  const quick = [['+25%', have * 1.25], ['+50%', have * 1.5], ['Double', have * 2], ['Brief: ' + brieftarget.toLocaleString(), brieftarget]].filter(q => q[1] > have);
  host.innerHTML = (x.form && !x.run ?
    '<div class="hint">Your lines stay exactly as they are. New passages go in between, and only the ending and the lines next to something new may be adjusted.</div>' +
    '<div class="row gap wrap"><label class="mini">Length <input class="input longer-num" id="longer-target" type="number" min="1" max="200000" value="' + x.target + '"> words</label>' +
      quick.map(q => '<button class="btn sm" data-action="longer-set" data-v="' + Math.round(q[1]) + '">' + esc(q[0]) + '</button>').join('') + '<span class="hint"><span id="longer-time">' + timeOf(x.target) + '</span>. Now ' + have.toLocaleString() + ' words, ' + timeOf(have) + '.</span></div>' +
    '<div class="field"><label for="longer-where">Where</label><select class="input" id="longer-where">' + opts(['spread', 'end', 'cursor'], typeof x.where === 'object' ? 'cursor' : x.where, ['Through the whole script, where it helps most', 'Before the ending, so it goes on longer', 'After the line with the cursor: ' + x.cursor.text.trim().slice(0, 60)]) + '</select></div>' +
    '<div class="field"><label for="longer-note">What to add (optional)</label><textarea class="input" id="longer-note" rows="2" placeholder="e.g. more about the storm, one more example, a second guest">' + esc(x.note) + '</textarea></div>' +
    '<div class="hint" id="longer-plan">' + esc(longerPlan(x)) + '</div>' : '') +
    '<div class="hint" role="status">' + (x.run ? '<span class="spinner"></span> ' : '') + esc(x.status) + '</div>' +
    (list.length ? '<div class="row gap wrap"><b>' + have.toLocaleString() + ' words, ' + timeOf(have) + '</b><span class="hint">Untick what you do not want.</span></div>' + list.map(c => '<label class="list-row longer-row"><input type="checkbox" data-longer="' + esc(c.group) + '"' + (x.skip.has(c.group) ? '' : ' checked') + (x.run ? ' disabled' : '') + '><div class="meta"><span>' +
      (c.kind === 'add' ? (c.before ? 'Added after: ' + cut(c.before) : 'Added at the beginning') : 'Adjusted, was: ' + esc(c.was)) + '</span><div class="longer-text">' + esc(c.lines.join('\n').trim()) + '</div></div></label>').join('') : '');
  const b = (a, l, primary) => '<button class="btn' + (primary ? ' primary' : '') + '" data-action="' + a + '">' + l + '</button>';
  $('#modal-root .modal-foot').innerHTML = x.run ? b('longer-stop', 'Stop, keep what is done')
    : b('longer-close', list.length ? 'Discard' : 'Cancel') + (x.form ? b('longer-go', list.length ? 'Add more' : 'Start', !list.length) : b('longer-more', 'Make it longer still')) + (list.length ? b('longer-use', 'Use in script', true) : '');
}
/** What the user left out is gone now, so the next parts join the script as it would be. */
function dropSkipped(x) {
  const gone = l => l.group && x.skip.has(l.group);
  x.doc = { part: x.doc.part, lines: x.doc.lines.filter(l => !(l.was == null && gone(l))).map(l => { if (!gone(l)) return l; const back = { text: l.was }; if (x.cursor === l) x.cursor = back; if (x.where === l) x.where = back; return back; }) };
  x.skip = new Set();
}
async function expandRun(x) {
  const m = primaryMember();
  if (x.run || !checkReady([m])) return;
  if (!Expand.plan(wordsOf(longerText(x)), x.target).need) return toast('Choose a length above what the script has now.');
  dropSkipped(x);
  const r = x.run = newRun('assist', 'Make longer'), b = JSON.parse(JSON.stringify(brief())), close = Math.max(40, x.target * 0.03);
  let weak = 0;
  x.form = false;
  try {
    for (let i = 0; ; i++) {
      const have = wordsOf(Expand.result(x.doc)), p = Expand.plan(have, x.target), n = i + p.parts;
      if (p.need < close && i) { x.status = 'Done.'; break; }
      if (i === Expand.MAX_PARTS) { x.status = 'This is as much as one go adds. Make it longer still to go on.'; break; }
      x.status = 'Writing part ' + (i + 1) + ' of about ' + n + '. ' + have.toLocaleString() + ' of ' + x.target.toLocaleString() + ' words so far.';
      if (longer === x) renderLonger();
      const lane = addLane(r, m, 'Part ' + (i + 1)), out = await runLane(r, lane, Expand.prompt(x.doc, { where: x.where, i, n, words: Math.min(p.each, Expand.PART), note: x.note.trim(), brief: b }));
      lanePrompts.delete(lane.id); // not an example to learn from: the text below is not what this prompt was answered with
      if (out && !r.cancelled) {
        const done = Expand.apply(x.doc, Expand.parse(out).ops, Expand.zone(x.doc, x.where, i, n));
        x.doc = done.doc;
        if (isPlan(lane.provider)) x.plan = lane.provider; // kept for longer-use; m is the live setting, which can change meanwhile
        x.cursor = done.moved.get(x.cursor) || x.cursor; x.where = done.moved.get(x.where) || x.where; // that line itself was adjusted, wherever this part went
      }
      lane.text = Expand.result(x.doc); // AI Runs offers it for the script, so it has to be the script and not the AI's instructions
      delete lane.ended; // the script itself is whole: only the unfinished last block was left out
      if (!out || r.cancelled) { x.status = r.cancelled ? 'Stopped.' : 'Stopped: ' + (lane.error || 'the AI gave no answer.'); if (r.lanes.length > 1) r.final = r.lanes.at(-2).id; break; }
      r.final = lane.id; r.lanes = r.lanes.slice(-2); // each part holds the whole script so far, so the older ones would only fill the project file
      weak = wordsOf(lane.text) - have < 40 ? weak + 1 : 0;
      if (weak === 2) { x.status = 'The AI added almost nothing in the last two parts, so this stopped early. A note about what to add helps.'; break; }
    }
  } finally {
    finishRun(r, x.proj);
    x.run = null; x.last = r;
    if (longer === x) renderLonger();
  }
}
Object.assign(ACTIONS, {
  expand: () => expandModal(),
  'longer-close': () => closeModal(),
  'longer-set': el => { longer.target = Number(el.dataset.v); renderLonger(); },
  'longer-go': () => expandRun(longer),
  'longer-stop': () => { if (longer.run) cancelRun(longer.run); },
  'longer-more': () => { const x = longer; x.target = Math.max(x.target, Math.round(wordsOf(longerText(x)) * 1.25)); x.form = true; x.status = ''; renderLonger(); },
  'longer-use': () => {
    const x = longer, text = longerText(x), lane = x.last && x.last.lanes.find(l => l.id === x.last.final);
    if (lane) lane.text = text;
    if (state.project !== x.proj || editor().value !== x.base) return toast('The script changed since you opened this, so nothing was replaced. The longer version is in AI Runs.', 'err');
    const snap = replaceEditor(text, 'Before making it longer');
    notePlanText(x.plan);
    if (lane) x.last.applied = lane.id;
    closeModal(); renderToolIf('runs'); markDirty();
    toast('The script is longer now: ' + wordsOf(text).toLocaleString() + ' words.', 'ok', { label: 'Undo', fn: undoFor(snap) });
  },
});
document.addEventListener('input', e => {
  const x = longer, el = e.target;
  if (!x) return;
  if (el.id === 'longer-target') { if (!(Number(el.value) > 0)) return; x.target = Math.round(Math.min(200000, Number(el.value))); $('#longer-plan').textContent = longerPlan(x); $('#longer-time').textContent = timeOf(x.target); } else if (el.id === 'longer-where') x.where = el.value === 'cursor' ? x.cursor : el.value;
  else if (el.id === 'longer-note') x.note = el.value;
  else if (el.dataset.longer) {
    const id = el.dataset.longer;
    if (el.checked) x.skip.delete(id); else x.skip.add(id);
    renderLonger();
    const again = $('[data-longer="' + CSS.escape(id) + '"]'); if (again) again.focus(); // the list was drawn anew
  }
});
