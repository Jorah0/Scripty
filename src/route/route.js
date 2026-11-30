/* The page OBS opens as a Browser Source. The key is after the # of its address, so it is never part of a request line or a log. */
'use strict';
const key = location.hash.slice(1);
const auth = { Authorization: 'Bearer ' + key };
const note = t => { document.getElementById('note').textContent = t; }; // only shown when something is wrong: it would be visible on the stream
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = () => performance.now();
const SILENCE = 4500; // the sender writes at least every 1.5 s

Sound.setVolume(1); // every message carries its own volume
const player = new RoutePlayer({
  now, sound: Sound,
  async fetchSound(s) {
    const r = await fetch('/api/route/sound/' + s.id, { headers: auth, cache: 'no-store' });
    const b = r.ok ? await r.blob() : null;
    if (!b || b.size !== s.size) throw new Error('not available');
    return b;
  },
  reportMs: 250,
  report: r => fetch('/api/route/status', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(r) }).then(x => x.ok, () => false),
});
let liveOut = null;
const live = new LiveReceiver({
  RTC: RTCPeerConnection,
  answer: (sdp, k) => { fetch('/api/route/signal', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ sdp, k }) }).catch(() => {}); },
  play: stream => { const o = Sound.liveIn('', stream), stop = o.stop; liveOut = o; o.stop = () => { stop(); if (liveOut === o) liveOut = null; }; return o; },
});
function take(m) {
  if (m && m.type === 'signal') { if (player.config.on && player.config.method === 'live') live.offer(m.sdp, player.config.volume, m.k); return; }
  if (m && m.type === 'wake') return Sound.wakeLive('');
  player.message(m);
  if (m && m.type === 'config') { if (player.config.on && player.config.method === 'live') live.volume(player.config.volume); else live.stop(); }
}
async function syncClock() {
  const t = now(), r = await fetch('/api/route/time', { headers: auth, cache: 'no-store' });
  if (!r.ok) return {};
  const got = await r.json();
  player.clock.sample(t, now(), got.t);
  return got;
}
async function listen() {
  const stop = new AbortController();
  let heard = now(), replaced = false;
  const watch = setInterval(() => { if (now() - heard > SILENCE) stop.abort(); }, 500), tick = setInterval(() => syncClock().catch(() => {}), 30000);
  try {
    for (let i = 0; i < 3; i++) await syncClock();
    const r = await fetch('/api/route/events', { headers: auth, cache: 'no-store', signal: stop.signal });
    if (r.status === 401) { note('This Scripty link was replaced or removed. Copy a new one from Scripty’s Routing page.'); return 10000; }
    if (!r.ok) return 2000;
    note('');
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      heard = now();
      buf += value;
      if (buf.length > 4e6) break;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) if (l) { let m = null; try { m = JSON.parse(l); } catch { continue; } if (m && m.type === 'replaced') replaced = true; else take(m); }
    }
  } catch { /* Scripty closed, or the network is gone: try again */ } finally { clearInterval(watch); clearInterval(tick); live.stop(); player.lost(); }
  if (replaced) { // the same link is open somewhere newer, which now plays: wait until it has gone
    for (;;) { await sleep(3000); try { if (!(await syncClock()).open) break; } catch { break; } }
    player.clock.reset();
    return 0;
  }
  return 2000;
}
(async () => {
  if (!/^[\w-]{43}$/.test(key)) return note('This is not a complete Scripty link. Copy it again from Scripty’s Routing page.');
  for (;;) await sleep(await listen());
})();
