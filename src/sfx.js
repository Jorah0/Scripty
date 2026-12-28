/* Scripty sound engine: procedural Web Audio sound effects (no audio files needed) + user audio library playback. */
(function (root) {
  'use strict';
  let ctx = null, master = null, out = null, pf = 1, volume = 0.8, vary = 0.5; // out/pf: the current play's variation bus and pitch factor
  const lastVar = {};
  const noiseBufs = {};
  const playingAudio = new Set(), mixedAudio = new Set(); // elements that play by themselves / through the mixer
  // Routing. A routed (performed) sound also reaches `feed`, which exists only while something needs it; trying a sound never does.
  let local = { on: true, volume: 1, device: '' }, sink = '', wantMixer = false, onRouted = null, routeN = 0, routing = Promise.resolve();
  let localIn = null, feed = null, feedLimit = null, feedOut = null, live = null;
  let rx48 = false; const rx = new Map(); // by link: { node, audio }.
  const rxOf = g => { if (!rx.has(g)) rx.set(g, { node: gain(1, limiter), audio: new Set() }); return rx.get(g); };
  // // sounds received from another Scripty: apart from everything of our own
  const lv = e => { const n = Number(e.volume); return e.volume == null || !Number.isFinite(n) ? 1 : Math.max(0, Math.min(4, n)) || 1; }; // library.json can hold anything
  const liveIn = new Map(); // Live streams from other PCs
  const outs = new Map(); // extra Windows devices: id -> { device, trim, dest, el }
  const R = (a, b) => a + Math.random() * (b - a);

  function ac() {
    if (!ctx) { ctx = new AudioContext(wantMixer || rx48 ? { sampleRate: 48000 } : undefined); newMaster(); }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  let limiter = null;
  /** Straight through up to 85%, then a smooth bend that never exceeds full scale: overlapping sounds cannot crackle. */
  function makeLimiter(dest) {
    const n = 16385, curve = new Float32Array(n), reach = 4, knee = 0.85, pre = ctx.createGain(), shape = ctx.createWaveShaper();
    for (let i = 0; i < n; i++) { const x = (i / (n - 1) * 2 - 1) * reach, a = Math.abs(x); curve[i] = a <= knee ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee))) * 0.999; }
    pre.gain.value = 1 / reach; shape.curve = curve;
    pre.connect(shape); shape.connect(dest);
    pre.end = shape;
    return pre;
  }
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
  function newMaster() { limiter = limiter || makeLimiter(ctx.destination); master = out = gain(volume, limiter); localIn = gain(local.on ? local.volume : 0, master); }
  function newFeed() { feed = feedLimit ? gain(volume, feedLimit) : null; }

  function noiseBuffer(kind) {
    if (noiseBufs[kind]) return noiseBufs[kind];
    // Two half-related channels: natural width on speakers and headphones, still solid in mono.
    const len = ctx.sampleRate * 4, b = ctx.createBuffer(2, len, ctx.sampleRate), l = b.getChannelData(0), r = b.getChannelData(1);
    const source = () => {
      let last = 0, b0 = 0, b1 = 0, b2 = 0;
      return () => {
        const w = Math.random() * 2 - 1;
        if (kind === 'white') return w;
        if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; return last * 3.5; }
        b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
        return (b0 + b1 + b2 + w * 0.1848) * 0.11;
      };
    };
    const mid = source(), side = source();
    for (let i = 0; i < len; i++) { const m = mid() * 0.866, s = side() * 0.5; l[i] = m + s; r[i] = m - s; }
    return (noiseBufs[kind] = b);
  }

  // Gain envelope: attack -> hold at peak -> exponential release.
  function env(t, attack, peak, release, hold) {
    const g = ctx.createGain(), p = Math.max(peak, 0.0002), a = Math.max(attack, 0.002);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(p, t + a);
    g.gain.setValueAtTime(p, t + a + (hold || 0));
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + (hold || 0) + Math.max(release, 0.005));
    return g;
  }
  const endOf = (t, o, dur) => t + (o.attack != null ? o.attack : 0.005) + (o.hold || 0) + (o.release != null ? o.release : dur) + 0.05;

  function nz(t, dur, o) {
    o = o || {};
    t = Math.max(t, ctx.currentTime); // recipes add random jitter; never schedule in the past
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(o.color || 'white'); src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(Math.min(20000, (o.freq || 1000) * pf), t);
    if (o.freqTo) f.frequency.exponentialRampToValueAtTime(Math.min(20000, o.freqTo * pf), t + dur);
    f.Q.value = o.q != null ? o.q : 1;
    const g = env(t, o.attack != null ? o.attack : 0.005, o.gain != null ? o.gain : 0.5, o.release != null ? o.release : dur, o.hold);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t, Math.random() * 3); src.stop(endOf(t, o, dur));
  }

  function tone(t, dur, o) {
    o = o || {};
    t = Math.max(t, ctx.currentTime);
    const osc = ctx.createOscillator();
    osc.type = o.wave || 'sine';
    osc.frequency.setValueAtTime((o.freq || 440) * pf, t);
    if (o.freqTo) osc.frequency.exponentialRampToValueAtTime(o.freqTo * pf, t + (o.sweep || dur));
    if (o.detune) osc.detune.value = o.detune;
    let node = osc;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); node = f; }
    const g = env(t, o.attack != null ? o.attack : 0.005, o.gain != null ? o.gain : 0.3, o.release != null ? o.release : dur, o.hold);
    node.connect(g);
    if (dur <= 0.1) { const p = ctx.createStereoPanner(), w = ctx.createGain(); p.pan.value = R(-0.5, 0.5); w.gain.value = Math.SQRT2; g.connect(p); p.connect(w); w.connect(out); } // droplets, ticks and taps spread out a little
    else g.connect(out);
    osc.start(t); osc.stop(endOf(t, o, dur));
  }

  // Each recipe schedules nodes starting at t and returns its length in seconds.
  const RECIPES = {
    rain(t) { nz(t, 4, { color: 'pink', filter: 'highpass', freq: 900, q: 0.5, attack: 0.6, hold: 2.4, release: 1, gain: 0.35 });
      for (let i = 0; i < 50; i++) tone(t + R(0, 3.8), 0.03, { freq: R(1800, 4200), freqTo: R(900, 1500), gain: R(0.02, 0.07), release: 0.03 }); return 4; },
    thunder(t) { nz(t, 0.25, { filter: 'bandpass', freq: 1200, q: 0.6, gain: 0.5, release: 0.3 });
      nz(t + 0.05, 3.5, { color: 'brown', filter: 'lowpass', freq: 300, freqTo: 60, q: 0.7, attack: 0.08, gain: 1, release: 3.4 }); return 3.7; },
    wind(t) { nz(t, 4, { color: 'pink', filter: 'bandpass', freq: 350, freqTo: 900, q: 2.5, attack: 1.2, hold: 1.3, release: 1.5, gain: 0.6 });
      nz(t + 0.8, 3, { color: 'pink', filter: 'bandpass', freq: 700, freqTo: 300, q: 4, attack: 1, hold: 0.5, release: 1.5, gain: 0.3 }); return 4; },
    ocean(t) { for (let i = 0; i < 2; i++) {
      nz(t + i * 2.2, 2.4, { color: 'brown', filter: 'lowpass', freq: 500, freqTo: 1500, q: 0.5, attack: 1, hold: 0.2, release: 1.3, gain: 0.9 });
      nz(t + i * 2.2 + 0.9, 1.2, { filter: 'highpass', freq: 2500, q: 0.5, attack: 0.3, release: 0.9, gain: 0.08 }); } return 4.6; },
    water(t) { for (let i = 0; i < 14; i++) tone(t + R(0, 2), 0.08, { freq: R(250, 500), freqTo: R(700, 1400), sweep: 0.06, gain: R(0.08, 0.18), release: 0.07 }); return 2.2; },
    fire(t) { nz(t, 3.5, { color: 'brown', filter: 'lowpass', freq: 450, q: 0.5, attack: 0.4, hold: 2.4, release: 0.7, gain: 0.5 });
      for (let i = 0; i < 45; i++) nz(t + R(0, 3.4), 0.02, { filter: 'highpass', freq: R(1500, 4000), q: 0.7, gain: R(0.1, 0.45), release: R(0.01, 0.04) }); return 3.6; },
    birds(t) { let x = t; for (let n = 0; n < 5; n++) { const base = R(2400, 3800), reps = Math.floor(R(2, 5));
      for (let i = 0; i < reps; i++) { tone(x, 0.09, { freq: base, freqTo: base * R(1.2, 1.6), sweep: 0.07, gain: 0.12, release: 0.08 }); x += 0.11; } x += R(0.2, 0.6); } return x - t; },
    knock(t) { for (let i = 0; i < 3; i++) { const s = t + i * 0.24;
      nz(s, 0.1, { color: 'brown', filter: 'lowpass', freq: 700, q: 1, gain: 1.2, release: 0.12 }); tone(s, 0.12, { freq: 140, freqTo: 90, gain: 0.5, release: 0.12 }); } return 0.8; },
    door(t) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(90, t);
      for (let i = 1; i <= 12; i++) o.frequency.linearRampToValueAtTime(R(70, 160), t + i * 0.12);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 6;
      const g = env(t, 0.1, 0.35, 0.5, 1.0); o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + 1.7);
      nz(t + 1.55, 0.3, { color: 'brown', filter: 'lowpass', freq: 300, gain: 1.1, release: 0.35 }); return 2; },
    footsteps(t) { for (let i = 0; i < 6; i++) { const s = t + i * 0.45 + R(-0.03, 0.03);
      nz(s, 0.12, { color: 'brown', filter: 'lowpass', freq: 500, gain: 1, release: 0.12 }); nz(s + 0.02, 0.06, { filter: 'highpass', freq: 2500, gain: 0.12, release: 0.06 }); } return 2.8; },
    tap(t) { let s = t; for (let i = 0; i < 10; i++) { nz(s, 0.04, { filter: 'bandpass', freq: R(2000, 3200), q: 3, gain: 0.9, release: 0.04 });
      tone(s, 0.05, { freq: R(700, 900), gain: 0.12, release: 0.05 }); s += R(0.11, 0.2); } return s - t + 0.1; },
    crinkle(t) { for (let i = 0; i < 90; i++) nz(t + R(0, 1.8), 0.02, { filter: 'highpass', freq: R(3000, 7000), q: 0.8, gain: R(0.05, 0.4), release: R(0.005, 0.03) }); return 1.9; },
    paper(t) { nz(t, 0.5, { color: 'pink', filter: 'bandpass', freq: 1200, freqTo: 4500, q: 0.8, attack: 0.15, release: 0.35, gain: 0.7 });
      nz(t + 0.42, 0.12, { color: 'brown', filter: 'lowpass', freq: 600, gain: 0.4, release: 0.12 }); return 0.7; },
    brush(t) { for (let i = 0; i < 4; i++) nz(t + i * 0.5, 0.45, { color: 'pink', filter: 'bandpass', freq: R(2500, 4000), q: 0.7, attack: 0.2, release: 0.25, gain: 0.6 }); return 2.1; },
    scratch(t) { for (let i = 0; i < 8; i++) nz(t + i * 0.18, 0.14, { filter: 'bandpass', freq: R(3500, 5500), freqTo: R(2500, 4000), q: 2, attack: 0.03, release: 0.11, gain: 0.5 }); return 1.6; },
    breath(t) { nz(t, 1.2, { color: 'pink', filter: 'bandpass', freq: 900, freqTo: 1400, q: 0.6, attack: 0.9, release: 0.4, gain: 0.4 });
      nz(t + 1.4, 1.6, { color: 'pink', filter: 'bandpass', freq: 1300, freqTo: 700, q: 0.6, attack: 0.2, release: 1.3, gain: 0.35 }); return 3; },
    pen(t) { for (let i = 0; i < 16; i++) nz(t + i * 0.09 + R(0, 0.03), 0.08, { filter: 'bandpass', freq: R(4000, 7000), q: 3, attack: 0.02, release: 0.06, gain: 0.35 }); return 1.6; },
    typing(t) { let s = t; for (let i = 0; i < 22; i++) { nz(s, 0.03, { filter: 'bandpass', freq: R(2500, 4500), q: 2, gain: 0.6, release: 0.03 });
      tone(s, 0.03, { wave: 'square', freq: R(180, 260), gain: 0.03, release: 0.02 }); s += R(0.06, 0.16); } return s - t; },
    click(t) { nz(t, 0.02, { filter: 'highpass', freq: 2000, gain: 0.8, release: 0.02 }); tone(t, 0.03, { wave: 'square', freq: 1500, gain: 0.08, release: 0.02 }); return 0.15; },
    beep(t) { for (let i = 0; i < 3; i++) tone(t + i * 0.3, 0.18, { wave: 'square', freq: 880, gain: 0.12, hold: 0.15, release: 0.03, lp: 3000 }); return 0.95; },
    phone(t) { for (let r = 0; r < 2; r++) { const s = t + r * 1.1;
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 20;
      const am = ctx.createGain(); am.gain.value = 0.5; const lg = ctx.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(am.gain);
      const g = env(s, 0.01, 0.25, 0.05, 0.8); am.connect(g); g.connect(out);
      for (const f of [440, 480]) { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(am); o.start(s); o.stop(s + 0.9); }
      lfo.start(s); lfo.stop(s + 0.9); } return 2.1; },
    camera(t) { nz(t, 0.04, { filter: 'bandpass', freq: 3000, q: 1, gain: 0.9, release: 0.04 }); nz(t + 0.09, 0.06, { filter: 'bandpass', freq: 1800, q: 1, gain: 0.7, release: 0.06 }); return 0.3; },
    static(t) { for (let i = 0; i < 15; i++) nz(t + i * 0.1, 0.1, { filter: 'bandpass', freq: R(1500, 4000), q: 0.5, gain: R(0.1, 0.45), hold: 0.08, release: 0.02 }); return 1.6; },
    whoosh(t) { nz(t, 0.8, { color: 'pink', filter: 'bandpass', freq: 300, freqTo: 3500, q: 1.5, attack: 0.35, release: 0.45, gain: 0.9 }); return 0.9; },
    pop(t) { tone(t, 0.08, { freq: 900, freqTo: 150, sweep: 0.06, gain: 0.5, release: 0.08 }); return 0.2; },
    ding(t) { tone(t, 1.6, { freq: 1318.5, gain: 0.3, release: 1.6 }); tone(t, 1.2, { freq: 2637, gain: 0.08, release: 1 }); tone(t, 0.8, { freq: 3951, gain: 0.03, release: 0.6 }); return 1.7; },
    success(t) { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { tone(t + i * 0.09, 0.5, { wave: 'triangle', freq: f, gain: 0.22, release: 0.5 }); tone(t + i * 0.09, 0.4, { freq: f * 2, gain: 0.05, release: 0.35 }); });
      for (let i = 0; i < 10; i++) tone(t + 0.35 + R(0, 0.6), 0.2, { freq: R(2500, 5000), gain: 0.04, release: 0.2 }); return 1.3; },
    boom(t) { nz(t, 2.2, { color: 'brown', filter: 'lowpass', freq: 400, freqTo: 60, q: 0.7, attack: 0.01, gain: 1.4, release: 2.2 }); tone(t, 1.5, { freq: 70, freqTo: 30, sweep: 1.2, gain: 0.7, release: 1.5 }); return 2.3; },
    glass(t) { for (let k = 0; k < 2; k++) { const s = t + k * 0.18;
      [2600, 3900, 5300].forEach((f, i) => tone(s, 0.9, { freq: f * R(0.98, 1.02), gain: 0.12 / (i + 1), release: 0.9 - i * 0.2 }));
      nz(s, 0.02, { filter: 'highpass', freq: 5000, gain: 0.3, release: 0.02 }); } return 1.2; },
    heartbeat(t) { for (let i = 0; i < 4; i++) { const s = t + i * 0.85;
      tone(s, 0.15, { freq: 65, freqTo: 45, gain: 0.9, release: 0.15, lp: 200 }); tone(s + 0.22, 0.15, { freq: 55, freqTo: 40, gain: 0.65, release: 0.15, lp: 200 }); } return 3.5; },
    clock(t) { for (let i = 0; i < 8; i++) nz(t + i * 0.5, 0.03, { filter: 'bandpass', freq: i % 2 ? 2200 : 3200, q: 4, gain: 0.8, release: 0.03 }); return 4; },
    zipper(t) { let s = t; for (let i = 0; i < 70; i++) { nz(s, 0.006, { filter: 'highpass', freq: 3000, gain: 0.35, release: 0.006 }); s += 0.004 + i * 0.00012; } return s - t + 0.1; },
    splash(t) { nz(t, 1, { filter: 'lowpass', freq: 5000, freqTo: 800, q: 0.5, attack: 0.01, gain: 0.8, release: 1 });
      for (let i = 0; i < 10; i++) tone(t + R(0.2, 1.2), 0.06, { freq: R(300, 600), freqTo: R(800, 1500), gain: 0.08, release: 0.06 }); return 1.4; },
    applause(t) { for (let i = 0; i < 260; i++) { const s = t + R(0, 3), fade = s - t > 2.2 ? (3 - (s - t)) / 0.8 : 1;
      nz(s, 0.03, { filter: 'bandpass', freq: R(900, 2500), q: 1, gain: R(0.15, 0.4) * fade, release: R(0.02, 0.05) }); } return 3.1; },
    crowd(t) { for (let i = 0; i < 6; i++) nz(t + R(0, 0.5), 3, { color: 'pink', filter: 'bandpass', freq: R(350, 1400), q: R(3, 8), attack: R(0.4, 1), hold: R(0.5, 1.5), release: 0.8, gain: R(0.3, 0.6) }); return 3.4; },
    engine(t) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(40, t);
      o.frequency.linearRampToValueAtTime(75, t + 1.5); o.frequency.linearRampToValueAtTime(55, t + 3);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 9; const lg = ctx.createGain(); lg.gain.value = 4; lfo.connect(lg); lg.connect(o.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
      const g = env(t, 0.4, 0.35, 0.6, 2); o.connect(f); f.connect(g); g.connect(out);
      o.start(t); lfo.start(t); o.stop(t + 3.1); lfo.stop(t + 3.1); return 3.1; },
    drumroll(t) { let s = t; for (let i = 0; i < 48; i++) { nz(s, 0.05, { filter: 'bandpass', freq: 1800, q: 0.8, gain: 0.25 + i * 0.008, release: 0.05 }); s += Math.max(0.035, 0.07 - i * 0.001); }
      nz(s, 1.8, { filter: 'highpass', freq: 5000, q: 0.5, gain: 0.6, release: 1.8 }); tone(s, 0.3, { freq: 120, freqTo: 60, gain: 0.6, release: 0.3 }); return s - t + 1.8; },
    rimshot(t) { tone(t, 0.15, { freq: 180, freqTo: 140, gain: 0.5, release: 0.15 }); nz(t, 0.05, { filter: 'bandpass', freq: 1500, gain: 0.3, release: 0.05 });
      tone(t + 0.18, 0.18, { freq: 120, freqTo: 90, gain: 0.55, release: 0.18 }); nz(t + 0.18, 0.05, { filter: 'bandpass', freq: 1200, gain: 0.3, release: 0.05 });
      nz(t + 0.42, 0.9, { filter: 'highpass', freq: 6000, q: 0.5, gain: 0.5, release: 0.9 }); return 1.4; },
    pad(t) { [220, 261.63, 329.63, 392].forEach((f, i) => {
      tone(t + i * 0.05, 4, { wave: 'triangle', freq: f, gain: 0.09, attack: 1.2, hold: 1.6, release: 1.4, lp: 1800, detune: R(-6, 6) });
      tone(t + i * 0.05, 4, { freq: f * 2, gain: 0.03, attack: 1.4, hold: 1.2, release: 1.4 }); }); return 4.3; },
    stinger(t) { [73.4, 110, 146.8, 174.6].forEach(f => tone(t, 2.4, { wave: 'sawtooth', freq: f, gain: 0.12, attack: 0.02, hold: 0.6, release: 1.8, lp: 900 }));
      nz(t, 2, { color: 'brown', filter: 'lowpass', freq: 200, gain: 0.9, release: 2 }); return 2.5; },
  };

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function fileUrl(p) { return 'file:///' + encodeURI(String(p).replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F'); }

  // AI-designed recipe (validated by ScriptKit.sanitizeRecipe): layers of repeated noise/tone events with per-hit randomness.
  function playRecipe(r, t) {
    for (const l of r.layers) for (let k = 0; k < l.repeat; k++) {
      const spread = () => 1 + (Math.random() * 2 - 1) * (l.rand || 0);
      const o = { ...l, freq: l.freq * spread(), gain: l.gain * spread() };
      if (l.freqTo) o.freqTo = l.freqTo * spread();
      const at = t + l.at + k * l.every + (Math.random() * 2 - 1) * (l.jitter || 0);
      (l.type === 'tone' ? tone : nz)(at, l.dur, o);
    }
    return root.ScriptKit.recipeDuration(r);
  }

  /** Cutting a sound off mid-wave clicks, so it fades over 20 ms first. */
  function fadeOut(a) { if (a.quit) return a.quit(); const v = a.volume; let k = 4; const t = setInterval(() => { k--; a.volume = Math.max(0, v * k / 4); if (!k) { clearInterval(t); a.pause(); } }, 5); }
  function playFile(entry, maxSeconds, v, routed) {
    return new Promise(resolve => {
      const a = new Audio(entry.url || fileUrl(entry.path)), level = Math.min(1, volume * lv(entry) * v.gain), mixed = routed && feed, set = mixed ? mixedAudio : playingAudio;
      if (mixed) { const g = gain(volume ? level / volume : 0, localIn); g.connect(feed); ctx.createMediaElementSource(a).connect(g); }
      else a.volume = level * (!routed ? 1 : local.on ? local.volume : 0);
      a.preservesPitch = false; a.playbackRate = v.pitch; // varispeed: pitch and length shift together, like a tape
      set.add(a);
      let timer = null;
      const done = () => { clearTimeout(timer); set.delete(a); resolve(); };
      a.onended = done; a.onerror = done; a.onpause = done;
      if (maxSeconds && (mixed || a.volume)) timer = setTimeout(() => fadeOut(a), maxSeconds * 1000);
      if (!mixed && !a.volume) { // Chromium pauses a silent element in a covered window at once: keep its time without playing it
        a.quit = done;
        a.onloadedmetadata = () => { timer = setTimeout(done, 1000 * Math.min(a.duration / v.pitch, maxSeconds || Infinity)); };
      } else if (sink && !mixed) a.setSinkId(sink).catch(() => {}).then(() => { if (set.has(a)) a.play().catch(done); else done(); }); // device gone: the Windows default
      else a.play().catch(done);
    });
  }

  const fadeMaster = (m, t) => m.gain.setTargetAtTime(0, t, 0.005);
  /** To silence in 20 ms, then f. In a hidden page timers are too slow for a fade. */
  function ease(x, f) { clearInterval(x.easing); if (document.hidden) return f(); const v = x.volume; let k = 4; x.easing = setInterval(() => { k--; x.volume = Math.max(0, v * k / 4); if (!k) { clearInterval(x.easing); f(); } }, 5); }
  function closeOut(id) { const o = outs.get(id); if (!o) return; outs.delete(id); o.trim.disconnect(); o.el.pause(); o.el.srcObject = null; }
  function closeFeed() {
    for (const id of [...outs.keys()]) closeOut(id);
    if (feed) feed.disconnect();
    if (feedOut) feedOut.disconnect();
    feed = feedLimit = feedOut = live = null;
  }
  // ---------- background music ----------
  let music = null; // { id, entry, level, ctx, loop }: our own
  const rxMusic = new Map(); // received, by link: { id, blob, vol, g, loop }
  /** One track over and over: its end fades into its next start, so there is no gap to hear. */
  function looper(url, onend, onfail) {
    const c = ctx, bus = c.createGain(), all = new Set(); let cur = null, over = false;
    const curve = up => Float32Array.from({ length: 33 }, (_, i) => Math.sin((up ? i : 32 - i) / 32 * Math.PI / 2));
    const over3 = a => Math.max(0.05, Math.min(3, a.duration / 4 || 3));
    const start = first => {
      const a = new Audio(url), g = c.createGain(), me = cur = { a, g, out: false };
      g.gain.value = 0; g.connect(bus); c.createMediaElementSource(a).connect(g); all.add(me);
      a.onplaying = () => { a.onplaying = null; g.gain.setValueCurveAtTime(curve(true), c.currentTime, first ? Math.min(1, over3(a)) : over3(a)); };
      a.onended = () => { all.delete(me); g.disconnect(); if (!over && cur === me) start(false); }; // the timer was late: no fade, but no silence either
      a.onerror = () => { if (!over) { stop(); if (onfail) onfail(); } };
      a.play().catch(() => {});
    };
    const timer = setInterval(() => {
      const { a, g, out } = cur, left = a.duration - a.currentTime;
      if (out || !(left <= over3(a))) return;
      cur.out = true; g.gain.setValueCurveAtTime(curve(false), c.currentTime, Math.max(0.05, left)); start(false);
    }, 100);
    function stop() { if (over) return; over = true; clearInterval(timer); bus.gain.setTargetAtTime(0, c.currentTime, 0.15); setTimeout(() => { for (const x of all) x.a.pause(); bus.disconnect(); if (onend) onend(); }, 900); }
    start(true);
    return { bus, stop };
  }
  function lostMusic() { Sound.music(null); if (Sound.onMusicLost) Sound.onMusicLost(); }
  /** Music has its own way out, beside the cues', so that stopping the cues leaves it playing. */
  function wireMusic() {
    if (!music) return;
    if (!ctx || music.ctx !== ctx) { ac(); music.loop.stop(); music.ctx = ctx; music.loop = looper(music.url, null, lostMusic); } // the engine was replaced
    const v = Math.min(1, volume * music.level), bus = music.loop.bus;
    bus.disconnect();
    bus.connect(gain(v * (local.on ? local.volume : 0), limiter));
    if (feedLimit) bus.connect(gain(v, feedLimit));
  }
  async function setRoute(cfg) {
    const { devices = [] } = cfg, result = { local: '', devices: {} };
    local = { on: true, volume: 1, device: '', ...cfg.local };
    wantMixer = !!(cfg.live || devices.length);
    const there = local.device || devices.length ? (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput').map(d => d.deviceId) : [];
    if (wantMixer && ctx && ctx.sampleRate !== 48000) { // the mixer runs at the rate sounds are stored at
      closeFeed(); Sound.stopAll();
      for (const a of mixedAudio) fadeOut(a); // only when the engine itself is replaced: otherwise a cue goes on, and so does the reading's clock
      mixedAudio.clear();
      const old = ctx;
      ctx = master = limiter = localIn = null; rx.clear(); sink = '';
      const got = [...rxMusic]; rxMusic.clear(); // started again below, in the new engine
      setTimeout(() => { for (const [g, x] of got) { x.loop.stop(); if (rxMusic.has(g)) continue; if (x.hushed) rxMusic.set(g, x); else Sound.musicAs(x, x.vol, g); } });
      for (const k of Object.keys(noiseBufs)) delete noiseBufs[k];
      setTimeout(() => old.close(), 100);
    }
    if (wantMixer || local.device) ac();
    if (!wantMixer) closeFeed();
    else if (!feed) { feedOut = ctx.createGain(); feedLimit = makeLimiter(feedOut); live = ctx.createMediaStreamDestination(); feedOut.connect(live); newFeed(); }
    for (const [id, o] of [...outs]) if (!devices.some(d => d.id === id && d.device === o.device) || !there.includes(o.device)) closeOut(id);
    for (const d of devices) {
      if (!there.includes(d.device)) { result.devices[d.id] = 'missing'; continue; }
      let o = outs.get(d.id);
      if (!o) {
        o = { device: d.device, trim: ctx.createGain(), dest: ctx.createMediaStreamDestination(), el: new Audio() };
        o.trim.connect(o.dest); o.el.srcObject = o.dest.stream;
        outs.set(d.id, o);
        try { await o.el.setSinkId(d.device); feedOut.connect(o.trim); await o.el.play(); } // connected only once it is on the right device
        catch { closeOut(d.id); result.devices[d.id] = 'failed'; continue; }
      }
      o.trim.gain.value = d.volume;
      result.devices[d.id] = 'ok';
    }
    let want = local.device;
    if (want && !there.includes(want)) { result.local = 'missing'; want = ''; }
    if (ctx && want !== sink) {
      try { await ctx.setSinkId(want); sink = want; }
      catch { // a refused switch suspends everything: go back to the device before it, or else to the default
        result.local = 'failed';
        try { await ctx.setSinkId(sink); } catch { sink = ''; await ctx.setSinkId('').catch(() => {}); }
        await ctx.resume().catch(() => {});
      }
      for (const el of liveIn.values()) el.setSinkId(sink).catch(() => el.setSinkId('').catch(() => {}));
    }
    if (localIn) localIn.gain.value = local.on ? local.volume : 0;
    wireMusic();
    return result;
  }
  const tellMusic = () => { if (onRouted) onRouted({ type: 'music', n: ++routeN, on: true, id: music.id, volume: Math.min(1, volume * music.level) }); };
  const Sound = {
    has: id => !!RECIPES[id],
    /** Play a built-in sound id or a library entry. Resolves when it finishes (capped at maxSeconds). */
    /** Every play is a fresh random variant (pitch, level, start), never the same as the previous play of that sound. */
    play(target, maxSeconds, routed) {
      const id = typeof target === 'object' && target ? target.id : target;
      const plain = !!(target && target.plain), v = plain ? { pitch: 1, gain: 1, offset: 0 } : root.ScriptKit.soundVariation(vary, lastVar[id]); // a spoken line is played exactly as it is
      if (!plain) lastVar[id] = v;
      const file = !!(target && typeof target === 'object' && (target.path || target.url)), made = !file && target && typeof target === 'object' && target.recipe;
      if (routed && onRouted && (file || made || RECIPES[id])) {
        onRouted({ type: 'play', n: ++routeN, id, ...(file ? { file: true, level: Math.min(lv(target), 1 / (volume * v.gain)) /* as heard here: playFile goes no louder than 1 */ } : made ? { layers: made.layers } : {}),
          v: { pitch: v.pitch, gain: v.gain, offset: v.offset }, volume, max: maxSeconds || 0 });
      }
      if (file) return playFile(target, maxSeconds, v, routed);
      const custom = target && typeof target === 'object' && target.recipe, recipe = RECIPES[id];
      if (!custom && !recipe) return Promise.resolve();
      ac();
      const bus = gain(v.gain, routed ? localIn : master); if (routed && feed) bus.connect(feed);
      out = bus; pf = v.pitch;
      let dur;
      try { const t = ctx.currentTime + 0.02 + v.offset; dur = custom ? playRecipe(custom, t) : recipe(t); }
      finally { out = master; pf = 1; }
      return sleep(Math.min(dur, maxSeconds || dur) * 1000);
    },
    setVariation(a) { vary = Math.max(0, Math.min(1, Number(a) || 0)); },
    lastVariation: id => lastVar[id] || null,
    /** Match a cue label to a sound and play it. Returns { sound, done } or null when nothing matches. */
    playCue(label, library, override, maxSeconds) {
      const K = root.ScriptKit;
      let sound = null;
      if (override) sound = (library || []).find(s => s.id === override) || K.BUILTIN_SOUNDS.find(s => s.id === override) || null;
      if (!sound) sound = K.matchSound(label, library || [], K.BUILTIN_SOUNDS);
      if (!sound) return null;
      return { sound, done: Sound.play(sound, maxSeconds) };
    },
    setVolume(v) { volume = Math.max(0, Math.min(1, Number(v))); if (master) master.gain.value = volume; if (feed) feed.gain.value = volume; if (music) { wireMusic(); tellMusic(); } },
    /** Background music: a library entry and a level, or null for off. It goes wherever performed sounds go. */
    music(entry, level) {
      const was = music, id = entry && entry.id;
      if (was && was.id !== id) { was.loop.stop(); music = null; }
      if (!entry) { if (was && onRouted) onRouted({ type: 'music', n: ++routeN, on: false }); return; }
      ac();
      const url = entry.url || fileUrl(entry.path);
      music = music || { id, url, ctx, loop: looper(url, null, lostMusic) };
      music.level = Math.max(0, Number(level) || 0) * lv(entry);
      wireMusic(); tellMusic();
    },
    musicOn: () => (music ? music.id : ''),
    onMusicLost: null, // the window's: the track could not be played
    /** Stop here for music from other PCs. It stays known, so only something new starts again, not the next change of its level. */
    hushMusic() { for (const x of rxMusic.values()) { x.hushed = true; x.loop.stop(); } },
    /** Music from another PC: { id, blob }, or null. The same track again only changes its level. */
    musicAs(target, vol, group) {
      const was = rxMusic.get(group);
      if (was && target && was.id === target.id && was.blob === target.blob) { was.vol = vol; was.g.gain.setTargetAtTime(vol, ctx.currentTime, 0.05); return; }
      if (was) { rxMusic.delete(group); was.loop.stop(); }
      if (!target) return;
      rx48 = true; ac();
      const url = URL.createObjectURL(target.blob), g = gain(vol, limiter), loop = looper(url, () => URL.revokeObjectURL(url));
      loop.bus.connect(g); rxMusic.set(group, { id: target.id, blob: target.blob, vol, g, loop });
    },
    /** Everything heard on this PC. routed: the destinations too (Stop, Escape, the end of a reading; not the end of trying a sound). */
    stopAll(routed) {
      for (const a of playingAudio) fadeOut(a);
      playingAudio.clear();
      if (routed) {
        for (const a of mixedAudio) fadeOut(a);
        mixedAudio.clear();
        if (feed) { const old = feed; fadeMaster(old, ctx.currentTime); setTimeout(() => old.disconnect(), 60); newFeed(); }
        if (onRouted) onRouted({ type: 'stop', n: ++routeN });
        Sound.stopReceived(); // the Stop key also silences what comes from another PC
      }
      if (ctx && master) { const old = master; fadeMaster(old, ctx.currentTime); setTimeout(() => old.disconnect(), 60); newMaster(); } // fade, then orphan every scheduled node (and every variation bus) at once
    },
    /** A Live stream from another PC. */
    liveIn(group, stream) {
      const el = new Audio();
      el.srcObject = stream; liveIn.set(group, el);
      (sink ? el.setSinkId(sink).catch(() => {}) : Promise.resolve()).then(() => el.play()).catch(() => {});
      el.level = 1;
      return { el, stream, volume(v) { el.level = v; el.volume = v; }, stop() { if (liveIn.get(group) === el) liveIn.delete(group); ease(el, () => { el.pause(); el.srcObject = null; }); } };
    },
    /** Something new plays there: an earlier Stop here does not silence it. */
    wakeLive(group) { const x = liveIn.get(group); if (x) { clearInterval(x.easing); x.easing = 0; x.muted = false; x.volume = x.level; } },
    /** Play a received sound exactly as told: { id } built-in, { recipe } or { blob, level }. Resolves when it ends. */
    playAs(target, maxSeconds, v, vol, group) {
      if (target.blob) {
        const level = vol * target.level * v.gain;
        if (!level) return Promise.resolve();
        rx48 = true; ac(); // a page that only receives runs at the rate sounds are stored at
        const mine = rxOf(group), bus = gain(level, mine.node);
        return new Promise(resolve => {
          const url = URL.createObjectURL(target.blob), a = new Audio(url);
          let timer = null;
          const done = () => { clearTimeout(timer); mine.audio.delete(a); URL.revokeObjectURL(url); setTimeout(() => bus.disconnect(), 200); resolve(); };
          a.preservesPitch = false; a.playbackRate = v.pitch;
          ctx.createMediaElementSource(a).connect(bus); // through the limiter: overlapping sounds must not clip
          mine.audio.add(a);
          a.onended = done; a.onerror = done; a.onpause = done;
          if (maxSeconds) { bus.gain.setTargetAtTime(0, ctx.currentTime + maxSeconds, 0.005); timer = setTimeout(() => a.pause(), maxSeconds * 1000 + 40); } // faded by the engine: a hidden page's timers are too slow for it
          a.play().catch(done);
        });
      }
      ac();
      const bus = out = gain(v.gain * vol, rxOf(group).node);
      pf = v.pitch;
      let dur;
      try { const t = ctx.currentTime + 0.02 + v.offset; dur = target.recipe ? playRecipe(target.recipe, t) : RECIPES[target.id](t); }
      finally { out = master; pf = 1; }
      if (maxSeconds) { bus.gain.setTargetAtTime(0, ctx.currentTime + maxSeconds, 0.005); }
      return sleep(Math.min(dur, maxSeconds || dur) * 1000);
    },
    /** group: only what came from that PC. */
    stopReceived(group) {
      for (const [g, x] of liveIn) if (group === undefined || g === group) ease(x, () => { x.muted = true; x.volume = x.level; }); // a stream cannot be rewound: silent until something new plays
      const gone = [...rx].filter(([g]) => group === undefined || g === group), playing = gone.flatMap(([, x]) => [...x.audio]);
      for (const [g] of gone) rx.delete(g);
      setTimeout(() => { for (const a of playing) a.pause(); }, 40);
      for (const [, x] of gone) { fadeMaster(x.node, ctx.currentTime); setTimeout(() => x.node.disconnect(), 60); }
    },
    onRouted(fn) { const was = onRouted; onRouted = fn; return was; },
    mixing: () => !!feed,
    feed: () => (live ? live.stream : null),
    /** Where routed sounds play: { local: { on, volume, device }, devices: [{ id, device, volume }], live }. Resolves to what could not be done. */
    route(cfg) { const run = routing.then(() => setRoute(cfg || {})); routing = run.catch(() => {}); return run; },
    /** Measuring points for the self-check: what leaves for this PC, what leaves for the destinations. */
    tap() {
      ac();
      const at = node => { if (!node) return null; const a = ctx.createAnalyser(); a.fftSize = 16384; node.connect(a); return a; };
      return { ctx, local: at(limiter.end), feed: at(feedLimit && feedLimit.end), outs: Object.fromEntries([...outs].map(([k, o]) => [k, o.el])) };
    },
    selfTest() { ac(); const v = volume; Sound.setVolume(0); for (const id of Object.keys(RECIPES)) RECIPES[id](ctx.currentTime + 0.01); Sound.stopAll(); Sound.setVolume(v); return Object.keys(RECIPES).length; },
    ids: () => Object.keys(RECIPES),
    /** Render sounds through the real engine into a buffer instead of the speakers (for the self-check). stopAt: fade out then, as stopAll does. */
    async renderTest(ids, level, stopAt) {
      const was = { ctx, master, limiter, out, volume, localIn, feed, feedLimit };
      let done;
      try {
        const o = ctx = new OfflineAudioContext(2, 48000 * 4, 48000);
        limiter = feed = feedLimit = null; volume = level; newMaster();
        for (const id of ids) RECIPES[id](0.01);
        if (stopAt) { master.gain.setValueAtTime(level, stopAt); fadeMaster(master, stopAt); }
        done = o.startRendering();
      } finally { ({ ctx, master, limiter, out, volume, localIn, feed, feedLimit } = was); }
      return done;
    },
  };
  root.Sound = Sound;
})(window);
