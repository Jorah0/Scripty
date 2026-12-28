/* The Routing page: where cue sounds go. The mixer itself is in sfx.js; this only shows it, stores the choices and reports what happened. */
'use strict';
const ROUTE_MAX = 8;
let routeResult = { local: '', devices: {} }, routeOuts = [], routeNote = '', routeLinks = { rows: [], tooBig: [] }, routeOffered = null, shownError = ''; // offered: null until something was, for main may still hold the list from before a reload
let routeOffer = api.routeOffer; // swapped out by the self-check

/** Settings can come from an older version, another PC or a hand-edited file: always a complete, sane object. */
function routeSettings() {
  const r = state.settings.route && typeof state.settings.route === 'object' ? state.settings.route : {};
  const vol = v => (v == null || !Number.isFinite(Number(v)) ? 1 : Math.max(0, Math.min(1, Number(v)))), s = v => String(v == null ? '' : v).slice(0, 200);
  const l = r.local && typeof r.local === 'object' ? r.local : {};
  return (state.settings.route = {
    local: { on: l.on !== false, volume: vol(l.volume), device: s(l.device), label: s(l.label) },
    devices: (Array.isArray(r.devices) ? r.devices : []).filter(d => d && typeof d === 'object' && d.id).slice(0, ROUTE_MAX)
      .map(d => ({ id: s(d.id), name: s(d.name) || 'Output', on: !!d.on, volume: vol(d.volume), device: s(d.device), label: s(d.label) })),
  });
}
const soundName = id => (state.sfxLib.find(s => s.id === id) || state.tracks.find(s => s.id === id) || K.BUILTIN_SOUNDS.find(s => s.id === id) || { name: 'a sound' }).name;
/** The open script's own sounds, from Next onwards first, so receivers hold them before they are needed. again: also when nothing changed. */
function offerSounds(again) {
  const all = deckCues(), labels = [...new Set([...all.slice(deck.i), ...all.slice(0, deck.i)].map(c => c.label))], track = musicTrack(); // each label once: finding its sounds goes through the whole library
  // what plays next for every cue, the spoken lines, the music (large, and they are fetched one at a time), then the other takes
  const ids = [...new Set([...labels.map(l => cueMatch(l)), ...linesAhead().map(id => ({ id, path: id })), ...(track ? [track] : []), ...labels.flatMap(l => cuePool(l))].filter(m => m && m.path).map(m => m.id))];
  const s = ids.slice().sort().join(); // a new order alone is not worth a message
  if (!again && s === routeOffered) return;
  routeOffered = s; routeOffer(ids);
}
function gotLinks(s) {
  if (s !== routeLinks) { const was = musicTooBig(); routeLinks = s; checkLive(); if (musicTooBig() !== was && $('#music-body')) renderMusic(); }
  if (state.view !== 'routing') return;
  const at = document.activeElement, body = $('#routing-body'), rows = [...body.querySelectorAll('[data-route^="row-"]')];
  // A control in use is left alone: only the words beside it change. Unless there is an error to show, or one is gone: the very switch in use can cause it.
  if ((s.error || '') === shownError && at && body.contains(at) && /^(INPUT|SELECT)$/.test(at.tagName) && rows.map(x => x.dataset.route).join() === s.rows.map(l => l.id).join()) { for (const l of rxState.links) { const el = body.querySelector('[data-rx="' + CSS.escape(l.id) + '"] .meta span'); if (el) el.textContent = rxWord(l); } return s.rows.forEach((l, i) => { rows[i].querySelector('.meta span').textContent = linkWord(l); }); }
  renderRouting();
}
const linkWord = l => l.unavailable ? 'Not available on this PC or account' : (!l.linked ? 'Copy the link, then add it in OBS' : !l.on ? 'Off' : !l.online ? 'Offline' : l.method === 'live' ? ({ on: 'Live', failed: 'Live could not connect. Trying again soon' }[liveState[l.id]] || 'Live, connecting…') : 'Ready, ' + l.ready + ' of ' + l.total + (l.total === 1 ? ' sound' : ' sounds')) +
  (l.online && l.missed.length ? ' · missed: ' + l.missed.map(soundName).join(', ') : '') +
  (l.on && l.method === 'there' && routeLinks.tooBig.length ? ' · too large to send ahead: ' + routeLinks.tooBig.map(soundName).join(', ') + '. Use Live for them.' : '') +
  (l.on && l.method === 'there' && (routeLinks.unavailable || []).length ? ' · cannot be sent (not a WAV): ' + routeLinks.unavailable.map(soundName).join(', ') : '');
const routeAdd = async where => gotLinks(await api.routeAdd(where));
const routeRowSet = async (id, patch) => gotLinks(await api.routeSet(id, patch));
const routeRemove = async id => gotLinks(await api.routeRemove(id));
const routeCopy = async id => gotLinks(await api.routeCopy(id));
// ---------- links to other Scriptys: this window receives ----------
let rxState = { links: [] }, rxFound = [], rxNote = '';
const rxPlayers = new Map(), rxLive = new Map();
const rxVol = id => (rxState.links.find(l => l.id === id) || { volume: 1 }).volume;
function rxLiveOf(id) {
  if (!rxLive.has(id)) rxLive.set(id, new LiveReceiver({ RTC: RTCPeerConnection, answer: (sdp, k) => { api.rxSignal(id, sdp, k).catch(() => {}); }, play: stream => Sound.liveIn(id, stream) }));
  return rxLive.get(id);
}
function rxPlayer(id) {
  if (!rxPlayers.has(id)) rxPlayers.set(id, new RoutePlayer({
    now: () => performance.now(), reportMs: 250,
    fetchSound: async s => new Blob([await api.rxSound(id, s.id, s.ver)], { type: 'audio/wav' }),
    report: r => api.rxReport(id, r).catch(() => false),
    sound: { has: Sound.has, stopReceived: () => Sound.stopReceived(id), playAs: (t, max, v, vol) => Sound.playAs(t, max, v, vol * rxVol(id), id), musicAs: (t, vol) => Sound.musicAs(t, vol * rxVol(id), id) },
  }));
  return rxPlayers.get(id);
}
async function rxClock(id) { const p = rxPlayer(id), t = performance.now(); try { const theirs = await api.rxTime(id); p.clock.sample(t, performance.now(), theirs); } catch { /* it just went */ } }
/** Never waits before handing a message on: an older list must not overtake a newer one. */
async function rxEvent(id, m) {
  const p = rxPlayer(id);
  if (m.type === 'lost') { rxLiveOf(id).stop(); return p.lost(); }
  if (m.type === 'signal') { if (p.config.on && p.config.method === 'live') rxLiveOf(id).offer(m.sdp, p.config.volume * rxVol(id), m.k); return; }
  if (m.type === 'wake') return Sound.wakeLive(id);
  if (m.type === 'config' && !p.clock.ready) (async () => { for (let i = 0; i < 3; i++) await rxClock(id); })();
  const done = p.message(m);
  if (m.type === 'config') { if (p.config.on && p.config.method === 'live') rxLiveOf(id).volume(p.config.volume * rxVol(id)); else rxLiveOf(id).stop(); }
  return done;
}
function gotRx(s) {
  rxState = s;
  for (const [id, p] of rxPlayers) if (!s.links.some(l => l.id === id)) { p.lost(); rxPlayers.delete(id); if (rxLive.has(id)) { rxLive.get(id).stop(); rxLive.delete(id); } }
  for (const p of rxPlayers.values()) p.tune();
  for (const [id, x] of rxLive) x.volume(rxPlayer(id).config.volume * rxVol(id));
  gotLinks(routeLinks);
}
const lostKeys = () => (state.settings.keysTo && !rxState.links.some(l => l.id === state.settings.keysTo) ? [state.settings.keysTo] : []);
const rxVolume = async (id, v) => gotRx(await api.rxVolume(id, v));
const rxDisconnect = async id => { if (state.settings.keysTo === id) rxKeysTo(''); gotRx(await api.rxDisconnect(id)); }; // the only thing that gives the keys back by itself
function rxKeysTo(id) { state.settings.keysTo = rxState.links.some(l => l.id === id) ? id : ''; saveSettings(); }
const rxWord = l => l.unavailable ? 'Not available on this PC or account' : (l.refused ? 'The other PC refuses this link: it was probably removed there' : l.online ? 'Connected' : 'Offline: looking for it') + (l.kept ? '' : ' · until Scripty closes');
const showCode = c => c.slice(0, 5) + '-' + c.slice(5);
const rxHTML = () => '<div class="card"><h3>' + ic('share') + 'Another Scripty</h3>' +
  '<div class="hint"><b>To send from this PC:</b> let the other one connect, then type the code there. <b>To play sounds here:</b> find the PC that is sending and type its code.</div>' +
  (routeLinks.pairing ? '<div class="row gap wrap"><span>Code for the other PC:</span><b style="font-size:20px;letter-spacing:1px">' + esc(showCode(routeLinks.pairing.code)) + '</b><button class="btn sm" data-action="route-pair-copy" title="For when the other PC cannot find this one. It holds no secret.">' + ic('copy') + 'Copy address</button><button class="btn sm ghost" data-action="route-pair-stop">Stop</button></div><div class="hint">Works once, for ten minutes. The first time, allow Scripty through Windows Firewall on Private networks.</div>'
    : '<div class="row gap"><button class="btn sm" data-action="route-pair">' + ic('plus') + 'Let another Scripty connect</button></div>') +
  '<div class="row gap wrap"><button class="btn sm" data-action="rx-find">' + ic('search') + 'Find a Scripty on this network</button><button class="btn sm ghost" data-action="rx-paste" title="When searching is blocked: copy the address on the other PC first">Paste address</button><span class="hint">' + esc(rxNote) + '</span></div>' +
  rxFound.map(f => '<div class="list-row"><div class="meta"><b>' + esc(f.name) + '</b><span>Type the code it shows</span></div><input class="input" data-rx-code="' + esc(f.id) + '" maxlength="14" placeholder="ABCDE-12345" autocomplete="off" style="width:140px" aria-label="Code shown on ' + esc(f.name) + '"><button class="btn sm primary" data-action="rx-pair" data-id="' + esc(f.id) + '">Connect</button></div>').join('') +
  rxState.links.map(l => '<div class="list-row" data-rx="' + esc(l.id) + '"><div class="meta"><b>Playing sounds from ' + esc(l.name) + '</b><span>' + esc(rxWord(l)) + '</span></div><input type="range" min="0" max="1" step="0.05" value="' + Number(l.volume) + '" data-rx-volume="' + esc(l.id) + '" style="width:110px" aria-label="Volume of ' + esc(l.name) + '"><button class="btn sm danger" data-action="rx-disconnect" data-id="' + esc(l.id) + '">Disconnect</button></div>').join('') +
  (rxState.links.length || state.settings.keysTo ? '<div class="row gap"><label class="hint" for="rx-keys">My Next, Replay and Stop keys control</label><select class="input" id="rx-keys" style="width:200px">' + opts(['', ...rxState.links.map(l => l.id), ...lostKeys()], state.settings.keysTo || '', ['This Scripty', ...rxState.links.map(l => l.name), ...lostKeys().map(() => 'A link that is not available now')]) + '</select></div>' : '') +
  '<div class="hint">A link lets the other PC hear these sounds and, if you allow it, press Next, Replay and Stop. It can never read scripts, settings or keys, or use AI. The connection is encrypted, and only a PC that was given the code can make it.</div></div>';
function startRouting() {
  api.onRxEvent((id, m) => { rxEvent(id, m).catch(() => {}); });
  api.onRxStatus(gotRx);
  api.onRouteAnswer((id, sdp, k) => { const s = liveSenders.get(id); if (s) s.answer(sdp, k); });
  api.rxReady().then(gotRx);
  setInterval(() => { for (const l of rxState.links) if (l.online) rxClock(l.id); }, 30000);
  Sound.onRouted(m => api.routeEvent(m));
  api.onRouteStatus(gotLinks);
  api.routeStatus().then(gotLinks);
  let ticks = 0; setInterval(() => { if (!state.project || !routeLinks.rows.some(r => r.on)) return; offerSounds(++ticks % 5 === 0); }, 1000); // every 5 s in any case: a sound may have been replaced under the same id
  return applyRoute();
}
// ---------- Live: one connection for each row that wants it ----------
const liveSenders = new Map(), liveState = {};
const wantsLive = l => l.on && l.method === 'live' && !l.unavailable;
function syncLive() {
  const stream = Sound.feed();
  for (const [id, s] of liveSenders) { const l = routeLinks.rows.find(x => x.id === id); if (!l || !wantsLive(l) || !l.online || s.conn !== l.conn || s.stream !== stream) { s.stop(); liveSenders.delete(id); delete liveState[id]; } }
  if (stream) for (const l of routeLinks.rows) if (wantsLive(l) && l.online && !liveSenders.has(l.id)) {
    const s = new LiveSender({ RTC: RTCPeerConnection, stream, send: (sdp, k) => api.routeSignal(l.id, sdp, k), onState: st => { if (liveSenders.get(l.id) !== s) return; liveState[l.id] = st; gotLinks(routeLinks); } });
    s.conn = l.conn; liveSenders.set(l.id, s); s.start();
  }
}
let liveWanted = false;
/** The mixer runs only while something needs it. */
function checkLive() { const want = routeLinks.rows.some(wantsLive); if (want !== liveWanted) { liveWanted = want; applyRoute().catch(() => { liveWanted = !want; setTimeout(checkLive, 2000); }); } else syncLive(); }
async function applyRoute() {
  const r = routeSettings();
  routeResult = await Sound.route({ local: r.local, devices: r.devices.filter(d => d.on && d.device).map(({ id, volume, device }) => ({ id, volume, device })), live: liveWanted });
  syncLive();
  const note = routeResult.local ? 'This PC’s output “' + (r.local.label || 'device') + '” ' + (routeResult.local === 'missing' ? 'is not connected' : 'could not be opened') + ', so sounds play on the Windows default.' : '';
  if (note && note !== routeNote) toast(note, 'err');
  routeNote = note;
  if (state.view === 'routing') await renderRouting();
}
function saveRoute() { saveSettings(); return applyRoute(); }
async function routeDevices() {
  try { routeOuts = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'communications'); }
  catch { routeOuts = []; }
  return routeOuts;
}
/** A device that is not connected stays in the list, so opening the page never changes the choice. */
function deviceOptions(sel, label, first) {
  const list = routeOuts.filter(d => d.deviceId !== 'default');
  return '<option value="">' + first + '</option>' + list.map(d => '<option value="' + esc(d.deviceId) + '"' + (d.deviceId === sel ? ' selected' : '') + '>' + esc(d.label || 'Output') + '</option>').join('') +
    (sel && !list.some(d => d.deviceId === sel) ? '<option value="' + esc(sel) + '" selected>' + esc(label || 'Saved device') + ' (not connected)</option>' : '');
}
const routeRow = (id, name, on, volume, controls, status, remove) =>
  '<div class="list-row route-row" data-route="' + esc(id) + '"><label class="switch"><input type="checkbox" data-route-set="on"' + (on ? ' checked' : '') + ' aria-label="' + esc(name) + ' on"><span></span></label>' +
  '<div class="meta"><b>' + esc(name) + '</b><span>' + esc(status) + '</span></div>' + controls +
  '<input type="range" min="0" max="1" step="0.05" data-route-set="volume" value="' + volume + '" style="width:110px" aria-label="' + esc(name) + ' volume">' +
  (remove ? '<button class="btn sm danger" data-action="route-remove" data-id="' + esc(id) + '">Remove</button>' : '') + '</div>';
async function renderRouting() {
  await routeDevices();
  const r = routeSettings(), hk = state.settings.hotkeys || {};
  const pick = (d, first) => '<select class="input" data-route-set="device" style="width:230px" aria-label="Output device">' + deviceOptions(d.device, d.label, first) + '</select>';
  const word = (d, v) => (!d.on ? 'Off' : !d.device ? 'Choose a device' : v === 'ok' ? 'Windows device · playing here' : v === 'missing' ? 'Not connected' : v ? 'Could not open it' : '');
  shownError = routeLinks.error || '';
  $('#routing-body').innerHTML = '<div class="card"><h3>' + ic('wave') + 'Where cue sounds play</h3>' +
    routeRow('local', 'This PC', r.local.on, r.local.volume, pick(r.local, 'Windows default'), !r.local.on ? 'Off: the reading keeps its timing, silently' : routeResult.local ? 'Device not available, using the Windows default' : '', false) +
    r.devices.map(d => routeRow(d.id, d.name, d.on, d.volume, pick(d, 'Choose…'), word(d, routeResult.devices[d.id]), true)).join('') +
    routeLinks.rows.map(l => l.unavailable ? '<div class="list-row" data-route="' + esc(l.id) + '"><div class="meta"><b>' + esc(l.name) + '</b><span>' + esc(linkWord(l)) + '</span></div><button class="btn sm danger" data-action="route-remove" data-id="' + esc(l.id) + '">Remove</button></div>' : routeRow(l.id, l.name, l.on, l.volume,
      '<select class="input" data-route-set="method" style="width:130px" aria-label="Method">' + opts(['there', 'live'], l.method, ['Play there', 'Live']) + '</select>' +
      (l.kind === 'scripty' ? '<label class="hint" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-route-set="keys"' + (l.keys ? ' checked' : '') + '>Its keys work here</label>' : '<button class="btn sm" data-action="route-copy" data-id="' + esc(l.id) + '" title="Makes a new link. The old one stops working.">' + ic('copy') + (l.linked ? 'New link' : 'Copy link') + '</button>'), linkWord(l), true)).join('') +
    (routeLinks.error ? '<div class="advice"><div class="warn">' + esc(routeLinks.error) + '</div></div><div class="row gap"><input class="input" id="route-port" type="number" min="1024" max="65535" value="' + Number(routeLinks.configuredPort) + '" style="max-width:130px" aria-label="Port"><button class="btn sm" data-action="route-port">Use this port</button></div>' : '') +
    '<div class="row gap wrap"><button class="btn sm" data-action="route-add" data-where="here">' + ic('plus') + 'OBS on this PC</button><button class="btn sm" data-action="route-add" data-where="lan">' + ic('plus') + 'OBS on another PC</button>' +
    '<button class="btn sm" data-action="route-add-device"' + (r.devices.length >= ROUTE_MAX ? ' disabled' : '') + '>' + ic('plus') + 'Windows device</button></div>' +
    '<div class="hint"><b>Into OBS with a link:</b> copy the link, add a Browser Source with it in OBS, and tick “Control audio via OBS”. <b>Play there</b> sends your sounds ahead and plays the original quality on time. <b>Live</b> streams the mix as it plays: nothing to send ahead and any length, but compressed and a little later. Copy the link again if this PC’s address changes.</div>' +
    '<div class="hint">Keep the link private: whoever has it can hear these sounds on your network. It cannot read scripts, change anything or use AI.</div>' +
    '<div class="hint">Cue sounds from the reader, the table read, the cue deck and Perform go to every row that is on. Trying a sound (the library, the clip finder, the cue list, the next-source key) stays on this PC.</div>' +
    '<div class="hint"><b>Into OBS with a Windows device:</b> choose a device nothing else plays on, then add an Audio Output Capture of it in OBS. If OBS also captures the device This PC plays on, you hear each sound twice.</div></div>' +
    rxHTML() +
    '<div class="card"><h3>' + ic('keyboard') + 'Stream Deck</h3><div class="hint">Add a System, Hotkey button' + (hk.next ? ' set to <b>' + hkLabel('next') + '</b>' : ', after giving “Play the next cue” a key in Settings') + '. It plays the next cue, in step with the reading.' +
      (hk.global ? '' : ' “Work in other apps” is off, so it only works while Scripty has focus.') + '</div>' +
      (hk.global ? '' : '<div class="row gap"><button class="btn sm primary" data-action="route-hk-global">Turn on “Work in other apps”</button></div>') + '</div>';
}
Object.assign(ACTIONS, {
  'route-add-device': () => { const r = routeSettings(); if (r.devices.length < ROUTE_MAX) r.devices.push({ id: 'out-' + crypto.randomUUID(), name: 'Output ' + (r.devices.length + 1), on: true, volume: 1, device: '', label: '' }); return saveRoute(); },
  'route-add': el => routeAdd(el.dataset.where), 'route-copy': async el => { await routeCopy(el.dataset.id); toast('Link copied. Paste it into a Browser Source in OBS.', 'ok'); },
  'route-pair': async () => gotLinks(await api.routePairOpen()), 'route-pair-stop': async () => gotLinks(await api.routePairClose()), 'route-pair-copy': async () => { await api.routePairCopy(); toast('Address copied. On the other PC, press Paste address.', 'ok'); },
  'rx-find': async () => { rxNote = 'Searching…'; await renderRouting(); rxFound = await api.rxFind(); rxNote = rxFound.length ? '' : 'None found. On the other PC press “Let another Scripty connect”, or use Paste address.'; await renderRouting(); },
  'rx-paste': async () => { const f = await api.rxPaste(); if (f) { rxFound = [f]; rxNote = ''; } await renderRouting(); },
  'rx-pair': async el => { const s = await api.rxPair(el.dataset.id, $('[data-rx-code="' + CSS.escape(el.dataset.id) + '"]').value); rxFound = []; if (document.activeElement) document.activeElement.blur(); gotRx(s); toast('Linked.', 'ok'); },
  'rx-disconnect': el => rxDisconnect(el.dataset.id),
  'route-port': async () => gotLinks(await api.routePort(Number($('#route-port').value))),
  'route-remove': el => { if (routeLinks.rows.some(l => l.id === el.dataset.id)) return routeRemove(el.dataset.id); const r = routeSettings(); r.devices = r.devices.filter(d => d.id !== el.dataset.id); return saveRoute(); },
  'route-hk-global': async () => { state.settings.hotkeys.global = true; saveSettings(); await applyHotkeys(); return renderRouting(); },
});
document.addEventListener('change', e => {
  if (e.target.id === 'rx-keys') return rxKeysTo(e.target.value);
  if (e.target.dataset && e.target.dataset.rxVolume) return void rxVolume(e.target.dataset.rxVolume, Number(e.target.value)).catch(err => toast(cleanErr(err), 'err'));
  const k = e.target.dataset && e.target.dataset.routeSet, row = k && e.target.closest('[data-route]');
  if (!row) return;
  if (routeLinks.rows.some(l => l.id === row.dataset.route)) return void routeRowSet(row.dataset.route, { [k]: k === 'on' || k === 'keys' ? e.target.checked : k === 'volume' ? Number(e.target.value) : e.target.value }).catch(err => toast(cleanErr(err), 'err'));
  const r = routeSettings(), d = row.dataset.route === 'local' ? r.local : r.devices.find(x => x.id === row.dataset.route);
  if (!d) return;
  if (k === 'on') d.on = e.target.checked;
  if (k === 'volume') d.volume = Number(e.target.value);
  if (k === 'device') { d.device = e.target.value; d.label = (routeOuts.find(x => x.deviceId === d.device) || { label: d.label }).label; }
  saveRoute();
});
if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', () => { if (state.settings && state.settings.route) applyRoute(); });

/** Runs the real engine silently (its output goes to no device) and measures what reaches each place. Returns '' or what went wrong. */
async function routeCheck() {
  const errs = [], ok = (c, m) => { if (!c) errs.push(m); };
  const keep = { route: state.settings.route, play: Sound.play, toasts: $('#toasts').innerHTML, text: editor().value, vary: state.settings.sfxVary, enumerate: navigator.mediaDevices.enumerateDevices,
    elSink: HTMLMediaElement.prototype.setSinkId, ctxSink: AudioContext.prototype.setSinkId, src: AudioContext.prototype.createMediaElementSource, elPlay: HTMLMediaElement.prototype.play };
  const tone = (secs, amp) => Wav.encode([Float32Array.from({ length: 48000 * secs }, (_, i) => amp * Math.sin(i / 48000 * 2 * Math.PI * 1000))], 48000);
  const urls = [], clip = (secs, amp, id) => { const url = URL.createObjectURL(new Blob([tone(secs, amp)], { type: 'audio/wav' })); urls.push(url); return { id: id || 'tone', url, volume: 1 }; };
  /** Level of the 1 kHz tone and of everything else, in dB, over the last 0.34 s of what passed a point. */
  const measure = async a => {
    const x = new Float32Array(16384); a.getFloatTimeDomainData(x);
    let re = 0, im = 0, all = 0, w2 = 0;
    for (let i = 0; i < x.length; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / x.length), p = 2 * Math.PI * 1000 * i / a.context.sampleRate; re += w * x[i] * Math.cos(p); im += w * x[i] * Math.sin(p); w2 += w; all += (w * x[i]) ** 2; }
    const amp = 2 * Math.hypot(re, im) / w2, toneE = amp * amp / 2 * x.length * 0.375, db = v => 10 * Math.log10(Math.max(v, 1e-14));
    return { level: db(amp * amp), rest: db(Math.max(0, all - toneE) / Math.max(all, 1e-14)), peak: x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) };
  };
  /** Measures until it is so, or gives up and returns what there is: a busy PC starts and stops a sound late. */
  const reach = async (a, f, ms = 2500) => { for (const end = performance.now() + ms; ;) { const m = await measure(a); if (f(m) || performance.now() > end) return m; await sleep(50); } };
  const steady = m => m.level > -60 && m.rest < -45, quiet = m => m.level < -60; // steady: all of what was measured is the tone
  const out = []; let graph = 0;
  const silent = async () => { const t = Sound.tap(); await keep.ctxSink.call(t.ctx, { type: 'none' }).catch(() => {}); await t.ctx.resume(); return t; };
  api.setReading(true); // a covered window gets slow timers otherwise
  try {
    Sound.setVariation(0); Sound.setVolume(0.5);
    const long = clip(8, 0.5), late = 2000; // long: longer than any wait here, so only Stop can end it. late: a busy PC is, but a sound that is not ended takes 5 s
    AudioContext.prototype.createMediaElementSource = function (...a) { graph++; return keep.src.apply(this, a); };
    HTMLMediaElement.prototype.setSinkId = async function (id) { this.sinkAsked = id; };
    keep.onRouted = Sound.onRouted(m => out.push(m));
    // everything off: files play exactly as before
    await Sound.route({});
    ok(!Sound.mixing(), 'nothing configured: no mixer');
    const muted = []; HTMLMediaElement.prototype.play = function () { muted.push(this); this.volumeSeen = this.volume; if (!this.volume) return Promise.reject(new DOMException('paused to save power', 'AbortError')); /* what a covered window does to a silent element */ this.volume = 0.0002; return keep.elPlay.call(this); };
    await Sound.play(clip(0.2, 0.5), 5); ok(!graph && !out.length && muted[0].volumeSeen === 0.5 && muted[0].sinkAsked === undefined, 'an audition is untouched and goes nowhere else: ' + graph + ' ' + out.length);
    await Sound.play(clip(0.2, 0.5, 'lib-1'), 5, true);
    ok(!graph && muted[1].volumeSeen === 0.5, 'a routed file too, with the mixer off');
    ok(out.length === 1 && out[0].type === 'play' && out[0].id === 'lib-1' && out[0].file === true && out[0].max === 5 && out[0].v.pitch === 1 && out[0].volume === 0.5, 'and is announced: ' + JSON.stringify(out));
    out.length = 0; Sound.play({ id: 'r1', name: 'Secret label', keywords: ['secret'], recipe: K.sanitizeRecipe({ name: 'Secret label', keywords: ['secret'], layers: [{ type: 'tone', freq: 500, dur: 0.1 }] }) }, 1, true); Sound.play('pop', 1, true); Sound.play('pop', 1);
    ok(out.length === 2 && out[0].layers.length === 1 && !JSON.stringify(out).toLowerCase().includes('secret') && out[1].id === 'pop' && out[1].n > out[0].n, 'recipes go as layers, without their words: ' + JSON.stringify(out));
    out.length = 0; Sound.stopAll(); ok(!out.length, 'stopping an audition stops no destination'); Sound.stopAll(true); ok(out.length === 1 && out[0].type === 'stop', 'stopping the sounds does');
    // This PC off: the timing stays
    await Sound.route({ local: { on: false, volume: 1, device: '' } });
    let t0 = performance.now(); muted.length = 0; await Sound.play(clip(0.4, 0.5), 5, true);
    ok(!muted.some(a => a.volumeSeen) && performance.now() - t0 > 350 && performance.now() - t0 < late, 'This PC off: silent, same length: ' + Math.round(performance.now() - t0) + ' ms');
    t0 = performance.now(); await Sound.play(clip(5, 0.5), 0.3, true); ok(performance.now() - t0 > 250 && performance.now() - t0 < late, 'and the same limit: ' + Math.round(performance.now() - t0) + ' ms');
    t0 = performance.now(); let cut = Sound.play(clip(5, 0.5), 5, true); await sleep(60); Sound.stopAll(true); await cut; ok(performance.now() - t0 < late, 'and Stop ends it: ' + Math.round(performance.now() - t0) + ' ms');
    t0 = performance.now(); await Sound.play({ id: 'bad', url: 'data:audio/wav;base64,AAAA' }, 5, true); ok(performance.now() - t0 < late, 'and a broken file does not hang');
    muted.length = 0; await Sound.play(clip(0.1, 0.5), 5); ok(muted[0].volumeSeen === 0.5, 'and trying a sound can still be heard');
    await Sound.route({ local: { on: true, volume: 0.5, device: '' } }); muted.length = 0; await Sound.play(clip(0.1, 0.5), 5, true); ok(muted[0].volumeSeen === 0.25, 'This PC’s own volume: ' + muted[0].volumeSeen);
    HTMLMediaElement.prototype.play = keep.elPlay;
    // the mixer
    Sound.setVolume(1);
    await Sound.route({ live: true }); ok(Sound.mixing() && Sound.feed().getAudioTracks().length === 1, 'the mixer is on and has a feed');
    let t = await silent(); ok(t.ctx.sampleRate === 48000 && t.ctx.state === 'running', 'at 48 kHz: ' + t.ctx.sampleRate + ' ' + t.ctx.state);
    let p = Sound.play(clip(1.2, 0.5), 5, true);
    const feed = await reach(t.feed, steady), local = await measure(t.local), want = 20 * Math.log10(0.5);
    const ref = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(tone(1, 0.5).slice().buffer), rx = ref.getChannelData(0).subarray(4000, 20384);
    const direct = await measure({ context: { sampleRate: 48000 }, getFloatTimeDomainData: x => x.set(rx) });
    ok(Math.abs(direct.level - want) < 0.2 && direct.rest < -60, 'control: the file itself: ' + JSON.stringify(direct));
    ok(Math.abs(feed.level - direct.level) < 0.5 && feed.rest < Math.max(-45, direct.rest + 3), 'a file reaches the feed at its own level, clean: ' + JSON.stringify(feed) + ' ctx ' + t.ctx.state + ' ' + t.ctx.currentTime);
    ok(Math.abs(local.level - direct.level) < 0.5, 'and this PC: ' + JSON.stringify(local)); await p;
    p = Sound.play(clip(0.9, 0.5), 5); await sleep(700);
    ok((await measure(t.feed)).level < -100 && !(await p), 'an audition never reaches the feed: ' + JSON.stringify(await measure(t.feed)));
    p = Sound.play({ id: 'r2', recipe: K.sanitizeRecipe({ name: 'x', layers: [{ type: 'tone', freq: 1000, dur: 1, attack: 0.01, hold: 5, release: 0.2, gain: 0.5 }] }) }, 2, true); const loud = m => m.level > -20, made = await reach(t.feed, loud); // it sounds for 5 s
    ok(loud(made), 'a synthesized sound reaches the feed: ' + JSON.stringify(made));
    Sound.stopAll(); ok(quiet(await reach(t.local, quiet)) && loud(await measure(t.feed)), 'stopping an audition cuts this PC, not the stream'); Sound.stopAll(true);
    ok(quiet(await reach(t.feed, quiet)), 'Stop cuts the stream'); await p;
    p = Sound.play(long, 5, true); await reach(t.feed, loud); Sound.stopAll(); await sleep(450); ok(loud(await measure(t.feed)), 'the same for a file'); Sound.stopAll(true); ok(quiet(await reach(t.feed, quiet)), 'and Stop'); await p;
    await Sound.route({ live: true, local: { on: false, volume: 1, device: '' } }); t = await silent(); p = Sound.play(clip(0.9, 0.5), 5, true);
    ok((await reach(t.feed, m => m.level > -7)).level > -7 && (await measure(t.local)).level < -100, 'This PC off: only the feed has it'); await p;
    Sound.setVolume(0); p = Sound.play(clip(0.9, 0.5), 5, true); await sleep(700); ok((await measure(t.feed)).level < -100, 'volume 0 is silent everywhere'); await p; Sound.setVolume(1);
    await Promise.all(Array.from({ length: 20 }, () => Sound.play(clip(0.8, 1), 5, true)).concat(sleep(500).then(async () => ok((await measure(t.feed)).peak <= 1, '20 at once stay within full scale: ' + (await measure(t.feed)).peak))));
    // devices
    const dev = [{ kind: 'audiooutput', deviceId: 'default', label: 'Default' }, { kind: 'audiooutput', deviceId: 'mix', label: 'Mix <b>x</b>' }];
    navigator.mediaDevices.enumerateDevices = async () => dev;
    let r = await Sound.route({ devices: [{ id: 'a', device: 'mix', volume: 0.5 }, { id: 'b', device: 'gone', volume: 1 }] });
    ok(r.devices.a === 'ok' && r.devices.b === 'missing' && Sound.mixing(), 'a device that exists plays, one that does not says so: ' + JSON.stringify(r));
    t = await silent(); ok(t.outs.a && t.outs.a.sinkAsked === 'mix' && !t.outs.a.paused && !t.outs.b, 'on the chosen device only');
    dev.pop(); r = await Sound.route({ devices: [{ id: 'a', device: 'mix', volume: 0.5 }] }); t = Sound.tap(); ok(r.devices.a === 'missing' && !t.outs.a, 'unplugged: it plays nowhere else');
    r = await Sound.route({ local: { on: true, volume: 1, device: 'gone' } }); t = Sound.tap(); ok(r.local === 'missing' && t.ctx.state === 'running', 'This PC’s device is gone: the default, still running: ' + JSON.stringify(r) + t.ctx.state);
    dev.push({ kind: 'audiooutput', deviceId: 'mix', label: 'Mix <b>x</b>' });
    AudioContext.prototype.setSinkId = function (id) { return keep.ctxSink.call(this, id === 'mix' ? 'does-not-exist' : id); }; // refused by the system: suspends the context
    r = await Sound.route({ local: { on: true, volume: 1, device: 'mix' } }); await sleep(100); t = Sound.tap(); await until(() => t.ctx.state === 'running'); ok(r.local && t.ctx.state === 'running', 'a refused switch leaves the sound running: ' + JSON.stringify(r) + t.ctx.state);
    AudioContext.prototype.setSinkId = keep.ctxSink;
    { const asked = []; AudioContext.prototype.setSinkId = async function (id) { asked.push(id); if (id === 'bad') throw new Error('refused'); };
      dev.push({ kind: 'audiooutput', deviceId: 'bad', label: 'Bad' }); await Sound.route({ local: { on: true, volume: 1, device: 'mix' } }); r = await Sound.route({ local: { on: true, volume: 1, device: 'bad' } });
      ok(r.local === 'failed' && asked.join() === 'mix,bad,mix', 'a refused switch goes back to the device before it: ' + asked.join()); dev.pop(); await Sound.route({ local: { on: true, volume: 1, device: '' } }); AudioContext.prototype.setSinkId = keep.ctxSink; }
    // received sounds go through the limiter
    t = await silent(); { const blob = new Blob([tone(1.2, 1)], { type: 'audio/wav' }), blob8 = new Blob([tone(8, 1)], { type: 'audio/wav' }), v = { pitch: 1, gain: 1, offset: 0 };
      p = Sound.playAs({ id: 'x', blob, level: 0.5 }, 0, v, 0.5); const one = await reach(t.local, steady); ok(Math.abs(one.level - 20 * Math.log10(0.25)) < 0.5 && one.rest < -45, 'a received file at its own level, clean: ' + JSON.stringify(one)); await p;
      p = Promise.all(Array.from({ length: 6 }, () => Sound.playAs({ id: 'x', blob: blob8, level: 1 }, 0, v, 1))); await reach(t.local, m => m.peak > 0.85); await sleep(400); const six = await measure(t.local); ok(six.peak <= 1 && six.peak > 0.85, 'six at once stay within full scale, at the output: ' + six.peak); Sound.stopReceived(); ok(quiet(await reach(t.local, quiet)), 'and stop'); await p;
      const t1 = performance.now(); await Sound.playAs({ id: 'x', blob: blob8, level: 1 }, 0.3, v, 0.5); ok(performance.now() - t1 < late, 'the time limit holds: ' + Math.round(performance.now() - t1)); }
    { const blob = new Blob([tone(8, 0.5)], { type: 'audio/wav' }), v = { pitch: 1, gain: 1, offset: 0 }; await reach(t.local, quiet); /* the one before is gone */ p = Promise.all([Sound.playAs({ id: 'x', blob, level: 1 }, 0, v, 0.5, 'A'), Sound.playAs({ id: 'x', blob, level: 0.25 }, 0, v, 0.5, 'B')]); // B is softer: two equal tones that start one block apart are together as loud as one
      const both = await reach(t.local, m => m.level > -15); Sound.stopReceived('A'); const alone = m => Math.abs(m.level - 20 * Math.log10(0.0625)) < 1, one = await reach(t.local, alone);
      ok(both.level > -15 && alone(one), 'one PC’s Stop leaves another PC’s sound alone: ' + both.level + ' ' + one.level); Sound.stopReceived(); ok(quiet(await reach(t.local, quiet)), 'and Stop here ends them all'); await p; }
    for (const volume of ['loud', -3, NaN, {}]) { out.length = 0; let err = ''; await Promise.resolve().then(() => Sound.play({ ...clip(0.1, 0.2), volume }, 1, true)).catch(e => { err = e.message; }); ok(!err && out.length === 1 && out[0].level >= 0 && out[0].level <= 4, 'a damaged library volume does not break a reading: ' + err + JSON.stringify(out)); }
    Sound.setVolume(0.8); out.length = 0; await Sound.play({ ...clip(0.1, 0.05), volume: 2, plain: true }, 1, true); ok(out.length === 1 && Math.abs(out[0].level * out[0].volume - 1) < 1e-6, 'another PC plays a loud line as loud as it is heard here, not louder: ' + JSON.stringify(out)); Sound.setVolume(1);
    await Sound.route({}); ok(!Sound.mixing() && !Object.keys(Sound.tap().outs).length, 'and off again'); graph = 0;
    // a method that changes during a cue: the cue and the reading's clock go on
    for (const to of [{}, { local: { on: true, volume: 1, device: '' } }]) { await Sound.route({ live: true }); t = await silent(); const t2 = performance.now(), long = Sound.play(clip(1.6, 0.5), 5, true); await sleep(400); await Sound.route(to); const now = Sound.tap().local; await sleep(500); const still = await measure(now); await long; ok(performance.now() - t2 > 1400 && still.level > -20, 'changing the method during a cue does not cut it: ' + Math.round(performance.now() - t2) + ' ms ' + still.level); }
    await Sound.route({ live: true }); t = await silent(); p = Sound.play(long, 5, true); await sleep(300); await Sound.route({}); await sleep(100); { const t3 = performance.now(); Sound.stopAll(true); await p; ok(performance.now() - t3 < late, 'and Stop still ends it: ' + Math.round(performance.now() - t3)); }
    // Live from another PC: the output device, Stop, and the next sound
    { const g = keep.ctxSink, c9 = new AudioContext(), d9 = c9.createMediaStreamDestination(); await g.call(c9, { type: 'none' }).catch(() => {}); const o = Sound.liveIn('L', d9.stream); o.volume(0.8); AudioContext.prototype.setSinkId = async () => {}; await Sound.route({ local: { on: true, volume: 1, device: 'mix' } }); ok(o.el.sinkAsked === 'mix', 'Live follows this PC’s output: ' + o.el.sinkAsked); await Sound.route({ local: { on: true, volume: 1, device: '' } }); ok(o.el.sinkAsked === '', 'and back'); AudioContext.prototype.setSinkId = keep.ctxSink;
      Sound.stopReceived(); await until(() => o.el.muted); ok(o.el.muted, 'Stop silences it'); await sleep(3500); ok(o.el.muted, 'for as long as nothing new plays'); Sound.wakeLive('other'); ok(o.el.muted, 'another PC’s sound does not bring it back'); Sound.wakeLive('L'); ok(!o.el.muted && Math.abs(o.el.volume - 0.8) < 0.01, 'the next sound does, at its volume: ' + o.el.volume); o.stop(); await until(() => !o.el.srcObject); ok(!o.el.srcObject, 'and it ends'); await c9.close(); }
    // what counts as a performance
    const calls = []; Sound.play = (x, max, routed) => { calls.push(!!routed); return sleep(1); };
    const stops = [], stop0 = Sound.stopAll; Sound.stopAll = x => stops.push(!!x);
    await setView('studio'); editor().value = '[SFX: door knock]\nALEX: one'; refreshAnalysis(); setEditorMode('perform'); setTool('cues');
    const heard = async (what, f, expect) => { calls.length = 0; await f(); await until(() => calls.length); await sleep(20); ok(calls.length && calls.every(x => x === expect), what + (expect ? ' is routed' : ' stays here') + ': ' + calls.join()); };
    await heard('a cue in Perform', () => $('#perform .cue[data-action="play-cue"]').click(), true);
    await heard('the cue list', () => $('#tool-body [data-action="play-cue"], .round-play[data-action="play-cue"]').click(), false);
    await heard('Play all in order', () => ACTIONS['play-all-cues'](), false);
    await heard('the Next key', () => { deckRestart(); deckNext(); }, true);
    await heard('the next-source key', () => nextSource(), false);
    await heard('a phone’s cue', () => handleRemote({ type: 'play-cue', label: 'door knock' }), true);
    await heard('a phone’s sound board', () => handleRemote({ type: 'play-sound', id: 'pop' }), false);
    await heard('the table read', () => { editor().value = '[SFX: door knock]'; refreshAnalysis(); return tableRead(0); }, true);
    await heard('the reader', () => readerStart(), true); readMode = 'reader';
    const halts = async (what, f, expect) => { stops.length = 0; await f(); ok(stops.length && stops.some(x => x) === expect, what + (expect ? ' stops' : ' does not stop') + ' the destinations: ' + stops.join()); };
    await halts('the Stop key', () => deckStop(), true); await halts('a phone’s Stop', () => handleRemote({ type: 'stop-sounds' }), true); await halts('the next-source key', () => nextSource(), false);
    await halts('Escape', () => { closeModal(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }, true);
    editor().value = 'ALEX: one two three'; refreshAnalysis(); await halts('pausing the reader', async () => { const run = readerStart(); await sleep(20); readerPause(); await run; }, true); await halts('stopping it', () => readerStop(), true);
    Sound.stopAll = stop0; Sound.play = keep.play;
    // the page
    state.settings.route = { local: { on: 'yes', volume: 7, device: 5 }, devices: [null, 3, { id: 'x', volume: 'loud', name: '<img src=x>' }, ...Array(20).fill({ id: 'y' })] };
    const clean = routeSettings(); ok(clean.local.volume === 1 && clean.local.device === '5' && clean.devices.length === ROUTE_MAX && clean.devices[0].volume === 1, 'a damaged file loads: ' + JSON.stringify(clean.local));
    state.settings.route = { devices: [{ id: 'x', name: '<img src=x id=evil>', on: true, device: 'old', label: 'Old <i id=evil2>' }] }; await setView('routing'); await applyRoute();
    ok(!$('#evil') && !$('#evil2') && /Not connected/.test($('[data-route="x"]').textContent) && /Old <i/.test($('[data-route="x"]').textContent), 'names are text and a missing device says so: ' + $('#routing-body').textContent.slice(0, 200));
    const sel = $('[data-route="x"] select'); sel.value = 'mix'; sel.dispatchEvent(new Event('change', { bubbles: true })); await until(() => routeResult.devices.x === 'ok');
    ok(state.settings.route.devices[0].device === 'mix' && state.settings.route.devices[0].label === 'Mix <b>x</b>' && routeResult.devices.x === 'ok', 'choosing a device uses and stores it: ' + JSON.stringify(routeResult));
    $('[data-action="route-remove"]').click(); await until(() => !Sound.mixing()); ok(!state.settings.route.devices.length && !Sound.mixing(), 'removing it stops it');
    { const real = routeLinks, row = { id: 'row-x', kind: 'obs', name: 'OBS', where: 'here', on: true, volume: 1, method: 'there', linked: true, online: true, ready: 1, total: 2, missed: [] }, links = o => ({ rows: [{ ...row, ...o }], tooBig: [], unavailable: [], error: '', configuredPort: 47831 });
      gotLinks(links()); await until(() => $('[data-route="row-x"]')); await sleep(60); /* no redraw is still on its way */ const s = $('[data-route="row-x"] input[type=range]'); s.focus(); s.value = '0.3'; gotLinks(links({ ready: 2 })); await sleep(60);
      ok(document.contains(s) && s.value === '0.3' && /2 of 2/.test($('[data-route="row-x"]').textContent), 'a status message does not snatch a slider away: ' + document.contains(s) + ' ' + $('[data-route="row-x"]').textContent); s.blur();
      gotLinks({ ...links(), error: 'Port 47831 is already in use. Pick another port.', unavailable: ['zz-1'] }); await until(() => $('#route-port')); ok(!!$('#route-port') && !!$('[data-action="route-port"]') && /cannot be sent/.test($('[data-route="row-x"]').textContent), 'a taken port can be changed, and sounds that cannot be sent are named');
      // the switch that caused the error still has the focus
      const taken = n => ({ ...links({ ready: n }), error: 'Port 47831 is already in use. Pick another port.' });
      gotLinks(links()); await until(() => !$('#route-port')); $('[data-route="row-x"] [data-route-set="on"]').focus(); gotLinks(taken(1)); ok(await until(() => $('#route-port')), 'an error is shown also while the switch that caused it is in use');
      const port = $('#route-port'); if (port) { port.focus(); port.value = '5'; gotLinks(taken(2)); ok(await until(() => /2 of 2/.test($('[data-route="row-x"]').textContent)) && document.contains(port) && port.value === '5', 'and the same error again does not disturb typing a port'); port.blur(); }
      gotLinks(real); await sleep(60); }
    // what receivers are told to hold: each label looked up once, and nothing at all is told too
    { const pool = cuePool, asked = [], sent = []; routeOffer = ids => sent.push(ids); cuePool = l => { asked.push(l); return pool(l); };
      try {
        const look = text => { editor().value = text; refreshAnalysis(); asked.length = 0; offerSounds(true); return asked.length; }, once = look('[SFX: door knock]\n[SFX: rain]');
        ok(once > 0 && look('[SFX: door knock]\n[SFX: rain]\n' + '[SFX: door knock]\n'.repeat(5)) === once, 'a cue that comes back is looked up once: ' + asked.length + ' ' + once);
        look('ALEX: one'); sent.length = 0; offerSounds(); ok(!sent.length, 'the same again is not told every second'); offerSounds(true); ok(sent.length === 1, 'but now and then, also when a script has no sounds: ' + JSON.stringify(sent));
      } finally { cuePool = pool; routeOffer = api.routeOffer; routeOffered = null; } }
    { const was = rxFound; rxFound = [{ id: 'found-1', name: '<b id=evil7>' }]; await renderRouting(); ok(!$('#evil7') && !!$('[data-rx-code="found-1"]'), 'a found PC’s name is text'); rxFound = was; }
    state.settings.hotkeys.global = false; await renderRouting(); ok(/F9/.test($('#routing-body').textContent) && !!$('[data-action="route-hk-global"]'), 'the Stream Deck steps are there');
  } catch (e) { errs.push(e.message + ' ' + String(e.stack).split('\n')[1]); } finally {
    navigator.mediaDevices.enumerateDevices = keep.enumerate; HTMLMediaElement.prototype.setSinkId = keep.elSink; HTMLMediaElement.prototype.play = keep.elPlay;
    AudioContext.prototype.setSinkId = keep.ctxSink; AudioContext.prototype.createMediaElementSource = keep.src; Sound.play = keep.play; Sound.onRouted(keep.onRouted); // what startup installed, not a copy of it
    state.settings.route = keep.route; await Sound.route({}); Sound.setVariation(keep.vary); Sound.setVolume(state.settings.sfxVolume); urls.forEach(u => URL.revokeObjectURL(u));
    api.setReading(false);
    const t = Sound.tap(); if (t.ctx) await t.ctx.setSinkId('').catch(() => {});
    await setView('studio'); editor().value = keep.text; refreshAnalysis(); setEditorMode('edit'); $('#toasts').innerHTML = keep.toasts;
  }
  return errs.join(' | ');
}
