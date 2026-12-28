/* "ChatGPT plan" in the window: the sign-in card, the notices OpenAI asks for, and the rules about what plan text may be used for.
   The sign-in and the tokens are in src/core/chatgpt.js (main); none of it ever reaches this window. */
'use strict';
const USAGE_URL = 'https://chatgpt.com/settings/usage';
let planInfo = { signedIn: false, plan: false, email: '', first: false, busy: false }, planTold = false;
const isPlan = id => !!(state.providers[id] && state.providers[id].plan);
/** Vendors do not allow text written on a plan to train other models: such a run is never learned from, and a plan is never a teacher.
    planText: the script this run started from held such text, so what another AI makes of it does too. */
const fromPlan = r => !!r.planText || r.lanes.some(l => isPlan(l.provider));
const manageUsage = { label: 'Manage usage', fn: () => api.openExternal(USAGE_URL) };
function gotPlan(r) {
  if (!r) return;
  const same = JSON.stringify([planInfo, state.providers.chatgpt]) === JSON.stringify([r.status, r.provider]);
  planInfo = r.status; state.providers.chatgpt = r.provider;
  if (!same) { renderBrief(); renderDatalists(); if (state.view === 'providers') renderProviders(); } // a token renewed in the background is nothing to redraw for
  if (planInfo.first && !$('#modal-root').innerHTML) openModal({ title: 'You’re using your ChatGPT plan', body: '<p>Eligible usage in this app uses your ChatGPT plan. Manage usage in your ChatGPT settings.</p>',
    actions: [{ label: 'Manage usage', onClick: () => { api.openExternal(USAGE_URL); return false; } }, { label: 'Got it', primary: true }], onClose: () => api.planNoticed().then(gotPlan).catch(() => {}) });
}
async function startPlan() { api.onPlan(gotPlan); gotPlan(await api.planStatus()); }
function planCard(p) {
  const i = planInfo, usage = '<button class="btn sm ghost" data-action="plan-usage">' + ic('external') + 'Manage usage</button>';
  return '<div class="pv" style="order:-1"><div class="pv-head"><div class="pv-logo" style="background:' + p.color + '">Ch</div><div><b>' + esc(p.label) + '</b><span>Use your ChatGPT plan</span></div><span class="pill ' + (i.plan ? 'ok' : i.signedIn ? 'warn' : 'run') + '">' + (i.plan ? 'Using ChatGPT plan' : i.signedIn ? 'Not allowed yet' : 'Optional') + '</span></div>' +
    '<div class="hint">Write with your ChatGPT plan instead of paying for each request. It never falls back to an API key, and an API key never to the plan. Settings such as temperature and output length are not accepted here; reasoning effort is, where the model has it. Text written on the plan is kept out of the Model Lab.</div>' +
    (i.signedIn ? '<div class="row gap wrap"><span class="muted">' + esc(i.email || 'Signed in') + '</span>' + (i.plan ? '' : i.busy ? '<span class="spinner"></span><button class="btn sm ghost" data-action="plan-cancel">Cancel</button>' : '<button class="btn sm primary" data-oai-siwc-button data-action="plan-in">Allow plan use</button>') + usage + '<button class="btn sm ghost" data-action="plan-out">Sign out</button></div>' +
      (i.plan ? '<div class="field"><label>' + ic('cpu') + 'Default model</label><div class="row gap">' + modelCombo('<input class="input" data-pbind="model" data-id="chatgpt" value="' + esc(p.model) + '" spellcheck="false" placeholder="model id">', 'chatgpt') + '<button class="btn sm" data-action="load-models" data-id="chatgpt">' + ic('refresh') + 'Models</button></div></div>' +
        '<div class="row gap"><button class="btn sm" data-action="test-provider" data-id="chatgpt">' + ic('zap') + 'Test</button><span class="pv-test muted" id="pvt-chatgpt"></span></div>' : '')
      : i.busy ? '<div class="row gap"><span class="spinner"></span><span>Finish the sign-in in your browser.</span><button class="btn sm ghost" data-action="plan-cancel">Cancel</button></div>'
        : '<div class="row gap"><button class="btn primary" data-oai-siwc-button data-action="plan-in">Continue with ChatGPT</button></div>') + '</div>';
}
/** Where the plan is picked as a writer, it says so. */
const planNote = id => (isPlan(id) && planInfo.plan ? '<div class="member-warn" style="color:var(--muted)">Using ChatGPT plan · <a href="#" data-action="plan-usage">Manage usage</a></div>' : '');
/** Once per session, and only about settings the user changed themselves. */
function planSettings() {
  if (planTold) return;
  const set = state.settings, changed = [['temperature', v => v != null && v !== 0.8], ['maxTokens', v => v != null && Number(v) !== 8192], ['stop', v => !!String(v || '').trim()], ...['topP', 'topK', 'minP', 'frequencyPenalty', 'presencePenalty', 'repeatPenalty', 'seed', 'numCtx', 'keepAlive'].map(k => [k, v => v != null && v !== ''])].filter(([k, f]) => f(set[k])).map(([k]) => (AI_FIELDS.find(f => f[0] === k) || [k, k === 'maxTokens' ? 'Max output length' : 'Stop sequences'])[1]);
  if (!changed.length) return;
  planTold = true;
  toast('ChatGPT plan does not take these settings, so they are not used: ' + changed.join(', ') + '.');
}
Object.assign(ACTIONS, {
  'plan-in': async () => { planInfo = { ...planInfo, busy: true }; renderProviders(); try { gotPlan(await api.planSignIn()); } catch (e) { toast(cleanErr(e), 'err'); gotPlan(await api.planStatus()); } },
  'plan-cancel': () => api.planCancel(),
  'plan-out': async () => { const r = await api.planSignOut(); gotPlan(r); if (r.revoked) toast('Signed out', 'ok'); else toast('Signed out here, but ChatGPT could not be told. Disconnect Scripty in your ChatGPT settings.', 'err'); },
  'plan-usage': (el, e) => { if (e && e.preventDefault) e.preventDefault(); api.openExternal(USAGE_URL); },
});

/** In the self-check main answers for OpenAI and for the browser. */
async function planCheck() {
  const errs = [], ok = (c, m) => { if (!c) errs.push(m); };
  const keep = { engine: JSON.parse(JSON.stringify(state.settings.engine)), text: editor().value, toasts: $('#toasts').innerHTML, learn: state.lab.autoLearn, topP: state.settings.topP, auto: state.settings.autoApply, runs: state.project.runs, planText: state.project.planText, open: api.openExternal };
  const card = () => $('#provider-grid [data-oai-siwc-button], #provider-grid [data-action="plan-out"]');
  try {
    await setView('providers'); ok(card() && card().textContent === 'Continue with ChatGPT', 'the button: ' + (card() && card().textContent)); ok($$('#provider-grid .pv').length === Object.keys(state.providers).length, 'one card each');
    ok(!state.providers.chatgpt.ready && pname('openai') === 'ChatGPT API', 'not ready before, and not confused with the API');
    let err = ''; await api.stream({ reqId: uid(), provider: 'chatgpt', model: 'gpt-x', system: '', messages: [{ role: 'user', content: 'x' }], params: {} }).catch(e => { err = e.message; }); ok(/sign in/i.test(err), 'nothing without a sign-in: ' + err);
    err = ''; await api.setKey('chatgpt', 'sk-x').catch(e => { err = e.message; }); ok(!!err, 'it takes no API key');
    ok(!checkReady([{ provider: 'chatgpt' }]) && /Sign in/.test($('#toasts').textContent), 'and says what is missing');
    await ACTIONS['plan-in'](); ok(planInfo.signedIn && planInfo.plan && state.providers.chatgpt.ready, 'signed in: ' + JSON.stringify(planInfo));
    ok($('#modal-root').textContent.includes('You’re using your ChatGPT plan') && $('#modal-root').textContent.includes('Got it'), 'the notice, once'); $('#modal-root .primary').click(); await until(() => !planInfo.first); ok(!planInfo.first && !$('#modal-root').innerHTML, 'and never again');
    ok(!/acc-|ref-/.test(document.body.innerHTML + JSON.stringify([planInfo, state.providers, await api.getConfig()])), 'no token reaches the window');
    ok(state.providers.chatgpt.models.join() === 'gpt-x' && state.providers.chatgpt.model === 'gpt-x', 'its models: ' + state.providers.chatgpt.models);
    await setView('studio'); Object.assign(state.settings.engine, { mode: 'single', single: { provider: 'chatgpt', model: '' } }); renderBrief();
    ok($('#brief-body').textContent.includes('Using ChatGPT plan'), 'said where it is picked');
    $('#toasts').innerHTML = ''; state.settings.topP = 0.5; state.lab.autoLearn = true; editor().value = 'hello'; planTold = false; const before = (await api.labExamples()).length;
    const text = await callAI({ provider: 'chatgpt', model: '' }, 'S', 'U'); ok(text === 'Plan says hi.', 'it writes: ' + text); { const how = {}; await callAI({ provider: 'chatgpt', model: '' }, 'S', 'U', null, null, how); ok('ended' in how, 'how it ended is told'); }
    ok(/Top P/.test($('#toasts').textContent), 'changed settings are named: ' + $('#toasts').textContent); $('#toasts').innerHTML = ''; await callAI({ provider: 'chatgpt', model: '' }, 'S', 'U'); ok(!$('#toasts').textContent, 'once'); state.settings.topP = keep.topP;
    state.project.runs = []; state.project.planText = false; state.settings.autoApply = true; await assist('x', 'Plan edit', true); ok(editor().value === 'Plan says hi.', 'used like any writer: ' + editor().value);
    await sleep(100); ok((await api.labExamples()).length === before && !$('[data-action="lane-teach"]'), 'never learned from, never offered for Teach');
    ok(state.project.planText === true, 'the script is marked');
    { const call = callAI, eng = JSON.stringify(state.settings.engine), rdy = state.providers.ollama.ready, n = (await api.labExamples()).length;
      try { Object.assign(state.settings.engine, { mode: 'single', single: { provider: 'ollama', model: 'm' } }); state.providers.ollama.ready = true; callAI = async () => 'Edited by another AI.';
        await assist('x', 'Other edit', true); await sleep(150); ok(editor().value === 'Edited by another AI.' && (await api.labExamples()).length === n && !$('[data-action="lane-teach"]'), 'what another AI makes of plan text is not learned either');
      } finally { callAI = call; state.settings.engine = JSON.parse(eng); state.providers.ollama.ready = rdy; } }
    err = ''; await api.labAddExample({ system: 's', user: 'u', output: 'o', label: 'l', provider: 'chatgpt', model: 'm' }).then(x => { if (x) err = 'kept'; }); ok(!err, 'main refuses it too');
    await setView('lab'); ok(!$$('[data-lab="teacher.provider"] option').some(o => o.value === 'chatgpt'), 'and it is no teacher'); await setView('studio');
    for (const [u, want, kept] of [['LIMIT', /usage limit reached/i, ''], ['CUT', /before it was complete/i, 'Half'], ['MID', /usage limit reached/i, 'Half'], ['INELIGIBLE', /not available for your account/i, ''], ['DOWN', /temporarily/i, '']]) {
      const r = newRun('assist', 't'), l = addLane(r, { provider: 'chatgpt' }); await runLane(r, l, { system: 'S', user: u }); finishRun(r);
      ok(l.status === 'error' && want.test(l.error) && l.text === kept, u + ': ' + l.status + ' ' + l.error + ' ' + l.text);
      if (kept) { r.activeLane = l.id; setTool('runs'); ok($('#lb-' + l.id).textContent.includes('Half'), 'what it wrote so far is still shown'); }
    }
    for (const [u, want] of [['REFUSED', /declined to finish/], ['JSON FAILED', /it failed/]]) { const r = newRun('assist', 't'), l = addLane(r, { provider: 'chatgpt' }); await runLane(r, l, { system: 'S', user: u }); finishRun(r); ok(l.status === 'error' && want.test(l.error), u + ': ' + l.status + ' ' + l.error); }
    // the ready-made calls set their own values: that is not the user's setting
    planTold = false; $('#toasts').innerHTML = ''; await callAI({ provider: 'chatgpt', model: '' }, 'S', 'U', null, null, { maxTokens: 1024, temperature: 0 }); ok(!$('#toasts').textContent && !planTold, 'a call’s own values are not reported: ' + $('#toasts').textContent);
    // a room: an API model merged the plan's draft
    { const n = (await api.labExamples()).length, r = { id: uid(), title: 'room', lanes: [{ id: 'pl1', provider: 'chatgpt', text: 'a' }, { id: 'ml1', provider: 'openai', model: 'm', text: 'merged' }] }; lanePrompts.set('ml1', { system: 's', user: 'holds the plan draft' });
      ok((await learn(r, r.lanes[1])) === null, 'a merge of plan text is not learned'); ok(!!(await learn({ ...r, lanes: [r.lanes[1]] }, r.lanes[1])), 'control: the same without the plan is'); await sleep(150); const ex = await api.labExamples(); ok(ex.length === n + 1, 'exactly one: ' + (ex.length - n)); if (ex.length > n) await api.labRemoveExample(ex[ex.length - 1].id); lanePrompts.delete('ml1'); if (lab.examples) lab.examples.pop(); }
    $('#toasts').innerHTML = ''; await callAI({ provider: 'chatgpt', model: '' }, 'S', 'LIMIT').catch(() => {});
    ok(/Manage usage/.test($('#toasts').textContent), 'the limit offers Manage usage');
    ok((await callAI({ provider: 'chatgpt', model: '' }, 'S', 'REFRESH')) === 'Plan says hi.', 'a refused token is renewed once');
    // signing out while it writes: not half a script
    { state.settings.autoApply = true; editor().value = 'KEEP ME'; const r = newRun('assist', 't'), l = addLane(r, { provider: 'chatgpt' }), p = runLane(r, l, { system: 'S', user: 'SLOW' }); await until(() => l.text === 'Half'); const out = api.planSignOut(); await p; finishRun(r); gotPlan(await out); ok(l.status === 'error' && /signed out/.test(l.error) && editor().value === 'KEEP ME', 'signing out ends a reply as unfinished: ' + l.status + ' ' + l.error); await ACTIONS['plan-in'](); }
    await setView('providers'); await ACTIONS['plan-out'](); ok(!planInfo.signedIn && !state.providers.chatgpt.ready && card().textContent === 'Continue with ChatGPT', 'signed out');
    err = ''; await callAI({ provider: 'chatgpt', model: 'gpt-x' }, 'S', 'U').catch(e => { err = e.message; }); ok(/sign in/i.test(err), 'and nothing more is sent: ' + err);
  } catch (e) { errs.push('threw ' + (e.stack || e)); } finally {
    closeModal(); await api.planSignOut().then(gotPlan).catch(() => {}); Object.assign(state.settings, { engine: keep.engine, topP: keep.topP, autoApply: keep.auto }); state.lab.autoLearn = keep.learn; state.project.runs = keep.runs; state.project.planText = keep.planText; await setView('studio');
    editor().value = keep.text; refreshAnalysis(); renderBrief(); renderToolIf('runs'); $('#toasts').innerHTML = keep.toasts;
  }
  return errs.join('; ');
}
