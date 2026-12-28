/* The AI apps page, and the window's side of the connection: it answers four questions about the open script and adds drafts to AI Runs.
   Nothing here changes the text, the view or the focus. The server is src/core/aiapps.js (main). */
'use strict';
let appsInfo = { on: false, running: false, port: 0, configuredPort: 0, error: '', last: null, apps: [], kinds: [] };
/** Exactly four questions. Anything else, or about a script that is not open, is answered with nothing. */
function answerApp(what, a) {
  const p = state.project, here = p && a && a.id === p.id;
  if (what === 'open') return { id: p ? p.id : null };
  if (!here) return { open: false };
  if (what === 'read') return { open: true, id: p.id, title: $('#project-title').value.trim() || 'Untitled script', type: brief().type, content: editor().value };
  if (what === 'brief') { const b = { ...buildBriefForAI(true), refs: [] } /* reference scripts are settings: never an AI app's */, q = K.buildPrompt(b); return { open: true, id: p.id, title: $('#project-title').value.trim() || 'Untitled script', content: editor().value, instructions: q.system + '\n\n' + q.user }; }
  if (what === 'draft') return { open: true, dropped: takeDrafts([a.run]) };
  return { open: false };
}
/** Into AI Runs of the open script, like any other run. */
function takeDrafts(runs) {
  let dropped = null;
  for (const run of runs) { const r = K.addDraft(state.project.runs, run); state.project.runs = r.runs; dropped = r.dropped || dropped; }
  markDirty(); renderToolIf('runs');
  toast(runs[0].lanes[0].name + ' sent a draft: “' + runs[0].title + '”.', 'ok', { label: 'Show', fn: () => { if (state.view !== 'studio') setView('studio'); setTool('runs'); } });
  return dropped;
}
function startAiApps() {
  api.onAppAsk((n, what, a) => { let r = {}; try { r = answerApp(String(what), a); } catch (e) { console.warn(e); } api.appAnswer(n, r); });
  api.onAppLate((id, runs) => {
    if (!state.project || state.project.id !== id) return;
    const drafts = runs.filter(r => r.app);
    for (const r of runs) if (!r.app) state.project.runs = K.mergeRun(state.project.runs, r);
    if (drafts.length) takeDrafts(drafts); else { markDirty(); renderToolIf('runs'); }
  });
  api.onAppStatus(gotApps);
  return api.appsStatus().then(gotApps);
}
function gotApps(s) { appsInfo = s; if (state.view === 'aiapps') renderAiApps(); }
function renderAiApps() {
  const i = appsInfo, at = document.activeElement, typing = at && at.id === 'apps-port';
  if (typing) return; // a status update must not take the cursor away
  const row = k => {
    const a = i.apps.find(x => x.kind === k.kind), file = k.kind === 'claude-desktop';
    const how = { 'claude-desktop': 'Save the file, then double-click it. Claude asks whether to install it.', codex: 'Paste it at the end of the file config.toml in the folder .codex of your user folder, then restart the app.', 'claude-code': 'Paste it into a terminal.' }[k.kind];
    return '<div class="list-row" data-app="' + esc(k.kind) + '"><div class="meta"><b>' + esc(k.name) + '</b><span>' + esc(a ? (a.used ? 'Used ' + timeAgo(a.used) : 'Set up, not used since Scripty started') : 'Not set up') + '</span><span class="hint">' + esc(how) + '</span></div>' +
      '<button class="btn sm' + (a ? '' : ' primary') + '"' + (i.running ? '' : ' disabled title="Switch AI apps on first"') + ' data-action="app-connect" data-kind="' + esc(k.kind) + '">' + ic(file ? 'save' : 'copy') + (file ? 'Save extension…' : 'Copy setup') + '</button>' +
      (a ? '<button class="btn sm ghost" data-action="app-disconnect" data-kind="' + esc(k.kind) + '">Disconnect</button>' : '') + '</div>';
  };
  $('#aiapps-body').innerHTML = '<div class="card"><h3>' + ic('link') + 'AI apps</h3><div class="hint">Use your Claude or ChatGPT plan from its own app. No API key needed. The app can read your scripts and the brief, and send drafts into AI Runs. You decide what to use: it cannot change a script, and it never sees your keys, settings, files or sounds.</div>' +
    '<div class="switch-row"><div><div>Let AI apps on this PC connect</div><div class="hint">' + esc(i.error || (i.running ? 'On, at 127.0.0.1:' + i.port + '. Only this PC can reach it.' : i.on ? 'Not running.' : 'Off.')) + '</div></div><label class="switch"><input type="checkbox" id="apps-on" aria-label="Let AI apps on this PC connect"' + (i.on ? ' checked' : '') + '><span></span></label></div></div>' +
    '<div class="card"><h3>' + ic('users') + 'Your apps</h3>' + i.kinds.map(row).join('') +
      '<div class="hint">Making a setup again, or Disconnect, ends the earlier one. The setup holds a secret for this connection. It is in clear in the file, on the clipboard and in that app’s own settings, and lets a program on this PC read your scripts and send drafts. It costs nothing and is not an API key. Claude desktop checks that it really is Scripty before it says anything; the other two cannot, so leave this off when you do not use it.</div></div>' +
    (i.error ? '<div class="card"><div class="field"><label for="apps-port">Port</label><div class="row gap"><input class="input" id="apps-port" type="number" min="1024" max="65535" value="' + Number(i.configuredPort) + '" style="max-width:140px"><button class="btn sm" data-action="app-port">Use</button></div><div class="hint">After a change, set up your apps again.</div></div></div>' : '') +
    (i.last ? '<div class="hint">Last draft: from ' + esc(i.last.name) + ', ' + esc(timeAgo(i.last.at)) + ', for “' + esc(i.last.title) + '”</div>' : '');
}
Object.assign(ACTIONS, {
  'app-connect': async el => { const r = await api.appConnect(el.dataset.kind); gotApps(r.status); if (r.done) toast(el.dataset.kind === 'claude-desktop' ? 'Extension saved. Double-click it to install.' : 'Setup copied. It holds a secret: paste it only into the app.', 'ok'); },
  'app-disconnect': async el => gotApps(await api.appDisconnect(el.dataset.kind)),
  'app-port': async () => { const v = Number($('#apps-port').value); document.activeElement.blur(); gotApps(await api.appPort(v)); },
});
document.addEventListener('change', e => { if (e.target.id === 'apps-on') api.appEnable(e.target.checked).then(gotApps).catch(err => toast(cleanErr(err), 'err')); });
