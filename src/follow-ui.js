/* Follow where I'm reading: the reader goes where the user is in the script instead of by the clock. The listener (core/ear.js) turns the microphone into
   words on this PC, core/follow.js finds the place, and readerStart (app.js) asks here before every word. The microphone is open only during that. */
'use strict';
const hear = { start: api.hearStart, stop: api.hearStop, send: api.hearAudio, mic: openMic }; // swapped out by the self-test
let following = null; // the reading that is being followed
let hearing = null; // the open microphone
const followOn = () => state.settings.follow === true && packReady('speech');

async function openMic(onSound, onLost) {
  const ask = id => navigator.mediaDevices.getUserMedia({ audio: { ...(id ? { deviceId: { exact: id } } : {}), echoCancellation: true, noiseSuppression: false, autoGainControl: true } }); // noise suppression takes whispering for noise
  let stream;
  try {
    stream = await ask(state.settings.followMic).catch(e => {
      if (!state.settings.followMic || !/Overconstrained|NotFound/.test(e.name)) throw e;
      toast('The microphone you chose is not connected, so the Windows default is used.', 'err');
      return ask('');
    });
  } catch (e) { throw new Error(/NotFound/.test(e.name) ? 'No microphone is connected.' : /NotAllowed/.test(e.name) ? 'Windows does not let Scripty use the microphone. Allow desktop apps in Windows Settings, Privacy, Microphone.' : 'The microphone could not be opened. Another program may be using it.'); }
  let ctx; const close = () => { for (const t of stream.getTracks()) { t.onended = null; t.stop(); } if (ctx) ctx.close().catch(() => {}); };
  try {
    ctx = new AudioContext({ sampleRate: 16000 });
    await ctx.audioWorklet.addModule('mic-worklet.js');
    const node = new AudioWorkletNode(ctx, 'mic', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    node.port.onmessage = e => onSound(e.data);
    ctx.createMediaStreamSource(stream).connect(node);
  } catch (e) { close(); throw e; }
  stream.getTracks()[0].onended = onLost;
  return { close };
}
/** One listening session: opens the listener and the microphone. onText gets only what is said from now on. */
async function listen(onText, onLost) {
  const me = { seg: Infinity, deaf: false, closed: false, quiet: 0, mic: null, onText, onLost, close() { if (me.closed) return; me.closed = true; if (me.mic) me.mic.close(); if (hearing === me) hearing = null; } };
  if (hearing) hearing.close();
  hearing = me;
  try {
    me.seg = await hear.start();
    if (me.closed) return me;
    me.mic = await hear.mic(x => {
      if (me.closed || me.deaf) return;
      me.quiet = x.some(v => Math.abs(v) > 0.0005) ? 0 : me.quiet + x.length;
      hear.send(x, Date.now());
    }, () => { me.close(); onLost('The microphone was disconnected.'); });
    if (me.closed) me.mic.close();
  } catch (e) { me.close(); throw e; }
  return me;
}
function gotHeard(m) { const h = hearing; if (h && !h.deaf && m.seg >= h.seg) h.onText(m); }

/** Called when the reader starts; live() is false once that reading is over. Resolves to what readerStart asks on its way through the script. */
async function followBegin(live) {
  const words = [], base = [], at = [];
  state.readSeq.forEach((it, i) => {
    base.push(words.length);
    const el = it.type === 'speech' && document.getElementById(it.seg);
    if (el) for (const r of wordRanges(el)) { words.push(r.toString()); at.push(i); }
  });
  base.push(words.length);
  const f = Follow.createFollower(words), me = following = { text: '', heard: [], seg: null, lag: 0, to: null, slow: 0, ready: false, at: Infinity, part: -1, since: 0 }; // at: when the last new word came
  let k = -1; // the last word that was said: f.k, or the one after it as soon as it is recognised
  const seek = n => { f.seek(n); k = n - 1; me.at = Infinity; };
  followShow();
  seek(base[reader.i] + reader.w);
  const went = r => { if (r) k = r.k; if (r && r.jump && r.k < words.length) me.to = { i: at[r.k], w: r.k - base[at[r.k]] }; };
  me.hearing = await listen(m => {
    went(f.hear(m.seg, m.text));
    clearTimeout(me.quiet); me.quiet = setTimeout(() => { if (following === me) went(f.settle()); }, 500);
    if (m.text && m.text !== me.text) me.at = performance.now();
    if (m.seg !== me.seg && me.text) me.heard = [...me.heard, me.text].slice(-8); // a finished stretch stays on show
    me.seg = m.seg; me.text = m.text; me.lag = m.lag;
    if (m.lag > 1500 && ++me.slow === 5) toast('This PC is too busy to follow your voice in time: it is ' + (m.lag / 1000).toFixed(1) + ' s behind. Closing a game or another AI program helps.', 'err');
    followShow();
  }, why => { if (following === me) { readerPause(); toast(why, 'err'); } });
  if (!live()) { me.hearing.close(); return null; }
  me.ready = true; followShow();
  const lead = Math.max(0, Math.min(3, Math.round(Number(state.settings.followLead)) || 0)), past = i => !!me.to || k >= base[i + 1];
  return {
    /** Has word w of part i been said? Before a sound, the last few words need not be: recognising them takes a moment. */
    said(i, w, n) {
      const next = state.readSeq[i + 1], sound = !!(next && next.label), early = sound ? Math.min(w, Math.max(0, n - 1 - lead)) : w;
      if (me.part !== i) { me.part = i; me.since = performance.now(); }
      if (me.to || k >= base[i] + early) return true;
      const begun = k >= base[i] || (f.stray > 0 && me.at > me.since); // something of this part was said
      return begun && Follow.over(k, base[i] + n - 1, f.stray, performance.now() - me.at, sound, base[i + 1] >= words.length); // last: nothing is spoken after this part
    },
    moved: () => !!me.to,
    jumped() { const to = me.to; me.to = null; return to; },
    /** Is the user already saying something after part i? */
    past,
    async pastSoon(i, on) { while (on() && !past(i)) await sleep(50); },
    seek: i => seek(base[Math.min(i, base.length - 1)]),
    listen(on) {
      const h = me.hearing;
      if (h.deaf === !on) return;
      h.deaf = !on;
      if (on) { h.seg = Infinity; hear.start().then(s => { h.seg = s; }, () => {}); } // begin anew: nothing heard before this counts
    },
  };
}
function followEnd() {
  const me = following;
  following = null;
  if (me) { if (me.hearing) me.hearing.close(); else if (hearing) hearing.close(); }
  followShow();
}
function followShow() {
  const el = $('#follow-state'), me = following, on = followOn();
  if ($('#follow-on').checked !== on) $('#follow-on').checked = on;
  el.classList.toggle('hidden', !me);
  showHeard(me);
  if (!me) return;
  const quiet = me.hearing && me.hearing.quiet > 16000 * 4;
  const text = !me.ready ? 'Getting ready to listen…' : quiet ? 'No sound from the microphone' : me.lag > 1500 ? 'Listening, ' + (me.lag / 1000).toFixed(1) + ' s behind' : me.text || me.heard.length ? 'Listening' : 'Listening. Start reading.';
  if (el.textContent !== text) el.textContent = text;
}
/** What is being said, written out as the recognizer hears it: earlier stretches dimmed, the newest words always in view. */
function showHeard(me) {
  const strip = $('#follow-heard'), on = !!(me && me.ready);
  strip.classList.toggle('hidden', !on);
  if (!on) { strip.querySelector('.txt').textContent = ''; return; } // what was heard is not kept once the reading is over
  const words = t => String(t).trim().split(/\s+/).filter(Boolean), now = words(me.text), room = Math.max(0, 40 - now.length), old = room ? words(me.heard.join(' ')).slice(-room) : [];
  const html = !now.length && !old.length ? '<span class="old">Say the first line…</span>' : '<span class="old">' + esc(old.join(' ')) + '</span> <span class="now">' + esc(now.join(' ')) + '</span>';
  const box = strip.querySelector('.txt');
  if (box.innerHTML !== html) box.innerHTML = html;
}
async function setFollow(on) {
  if (on && !packReady('speech')) { followShow(); return followModal(); }
  state.settings.follow = on; saveSettings(); followShow();
  if (on) try { await hear.start(); /* loads the model first: a reading goes on by the clock until it can listen */ } catch (e) { if (followOn()) { state.settings.follow = false; saveSettings(); followShow(); throw e; } }
  if (followOn() !== on) return; // switched again meanwhile
  readerAgain();
  if (!on) { endTry(); hear.stop(); }
}

// ---------- microphone, lead and a try-out ----------
let tryOut = null;
/** The try-out is over. The listener goes with it, unless it is needed. */
function endTry() { if (tryOut) tryOut.close(); tryOut = null; if (!followOn() && !hearing) hear.stop(); }
async function followModal() {
  let mics = [];
  try { mics = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId)); } catch { /* the default stays */ }
  const s = state.settings;
  openModal({
    title: 'Follow where I’m reading', onClose: endTry,
    body: '<div class="hint">You read aloud, and Scripty keeps your place: it plays each sound when you reach it, waits when you stop, and finds you again when you skip or repeat a part. Sounds go to this PC and to your OBS links. What you say is never stored or sent.</div>' + packHTML('speech') +
      '<div class="field"><label for="follow-mic">Microphone</label><select class="input" id="follow-mic">' + opts(['', ...mics.map(m => m.deviceId)], mics.some(m => m.deviceId === s.followMic) ? s.followMic : '', ['Windows default', ...mics.map((m, i) => m.label || 'Microphone ' + (i + 1))]) + '</select></div>' +
      '<div class="field"><label for="follow-lead">Play a sound</label><select class="input" id="follow-lead">' + opts(['0', '1', '2', '3'], String(s.followLead), ['After the last word before it', '1 word early', '2 words early', '3 words early']) + '</select><div class="hint">Recognising a word takes a moment. Early makes up for that.</div></div>' +
      '<div class="row gap"><button class="btn sm" data-action="follow-try">' + ic('mic') + 'Try it</button><span id="follow-try" class="hint">Read a line the way you perform, also whispering, and see what it hears.</span></div>',
    actions: [{ label: 'Close' }, { label: 'Turn on', primary: true, onClick: () => { if (!packReady('speech')) { toast('Install voice following first.'); return false; } setFollow(true).catch(e => toast(cleanErr(e), 'err')); } }],
  });
  $('#follow-mic').onchange = e => { s.followMic = e.target.value; saveSettings(); };
  $('#follow-lead').onchange = e => { s.followLead = Number(e.target.value); saveSettings(); };
}
Object.assign(ACTIONS, {
  'follow-setup': () => followModal(),
  'follow-try': async el => {
    if (tryOut) { endTry(); el.innerHTML = ic('mic') + 'Try it'; return; }
    if (!packReady('speech')) return toast('Install voice following first.');
    if (reader.token) readerPause();
    const out = $('#follow-try'), say = t => { if (out.isConnected) out.textContent = t; };
    el.disabled = true; say('Getting ready to listen…');
    try {
      const l = await listen(m => say(m.text || '…'), why => { endTry(); say(why); });
      if (!out.isConnected) { l.close(); return endTry(); } // the window was closed meanwhile
      tryOut = l; el.innerHTML = ic('stop') + 'Stop'; say('Listening…');
    } catch (e) { say(cleanErr(e)); } finally { el.disabled = false; }
  },
});
async function startFollow() {
  api.onPacks(gotPacks);
  api.onHeard(gotHeard);
  api.onHearLost(why => { const h = hearing; if (h) { h.close(); h.onLost(why); } });
  $('#follow-on').onchange = e => setFollow(e.target.checked).catch(err => toast(cleanErr(err), 'err'));
  gotPacks(await api.packStatus());
  followShow();
}
