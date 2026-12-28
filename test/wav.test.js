/* Every stored sound is a clean 24-bit, 48 kHz WAV: folding, trimming, perceptual levelling, resampling, encoding and the check on what gets written. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const W = require('../src/core/wav.js');
const { createSoundMaker } = require('../src/core/soundmaker.js');

const RATE = 44100;
const sig = (secs, f) => Float32Array.from({ length: Math.round(secs * RATE) }, (_, i) => f(i / RATE));
const sine = (a, from = 0, to = 99, hz = 440) => t => (t >= from && t < to ? a * Math.sin(2 * Math.PI * hz * t) : 0);
const rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const peak = x => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

const pcm = w => Float64Array.from({ length: (w.length - 44) / 3 }, (_, i) => ((w[44 + i * 3] | w[45 + i * 3] << 8 | w[46 + i * 3] << 16) << 8 >> 8) / 8388608);
const R48 = 48000, s48 = (secs, f) => Float32Array.from({ length: Math.round(secs * R48) }, (_, i) => f(i / R48));
test('encode writes a standard 24-bit 48 kHz WAV that check accepts', () => {
  const l = s48(0.5, sine(0.5)), r = s48(0.5, sine(0.25)), w = W.encode([l, r], R48), d = new DataView(w.buffer);
  assert.equal(Buffer.from(w.subarray(0, 4)).toString() + Buffer.from(w.subarray(8, 16)).toString(), 'RIFFWAVEfmt ');
  assert.deepEqual([d.getUint16(20, true), d.getUint16(22, true), d.getUint32(24, true), d.getUint32(28, true), d.getUint16(32, true), d.getUint16(34, true)], [1, 2, R48, R48 * 6, 6, 24]);
  assert.ok(w.length === 44 + l.length * 6 && d.getUint32(4, true) === w.length - 8);
  const x = pcm(w);
  for (const i of [0, 100, 5000]) assert.ok(Math.abs(x[i * 2] - l[i]) < 2e-7 && Math.abs(x[i * 2 + 1] - r[i]) < 2e-7, 'left and right, to 24 bits');
  assert.deepEqual(W.check(w), { rate: R48, channels: 2, seconds: 0.5 });
  assert.deepEqual([...pcm(W.encode([Float32Array.from([2, -2, NaN, 1, -1, 0])], R48))].map(v => Math.round(v * 8388608)), [8388607, -8388608, 0, 8388607, -8388608, 0], 'never wraps around');
  const odd = W.encode([Float32Array.from([0.1, 0.2, 0.3])], R48);
  assert.ok(odd.length % 2 === 0 && W.check(odd), 'chunks have an even size, as the format requires');
  const quiet = s48(1, sine(0.001 * Math.SQRT2, 0, 99, 441.3)), q = pcm(W.encode([quiet], R48));
  let e = 0, s = 0; for (let i = 0; i < quiet.length; i++) { e += (q[i] - quiet[i]) ** 2; s += quiet[i] ** 2; }
  assert.ok(10 * Math.log10(s / e) > 80, 'a -60 dBFS whisper keeps more than 80 dB of clean range: ' + 10 * Math.log10(s / e));
});

test('check refuses anything that is not exactly such a file', () => {
  const good = W.encode([s48(0.1, sine(0.5))], R48);
  const bad = (f) => { const b = Uint8Array.from(good); f(new DataView(b.buffer), b); return b; };
  const cases = { mp3: Buffer.from('ID3aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), empty: new Uint8Array(0), 'header only': good.subarray(0, 44), truncated: good.subarray(0, 1000),
    'trailing data': Buffer.concat([good, Buffer.from('<script>')]), 'not pcm': bad(d => d.setUint16(20, 85, true)), '3 channels': bad(d => d.setUint16(22, 3, true)), '16 bit': bad(d => d.setUint16(34, 16, true)), '44.1 kHz': bad(d => { d.setUint32(24, 44100, true); d.setUint32(28, 132300, true); }),
    'odd rate': bad(d => { d.setUint32(24, 12345, true); d.setUint32(28, 24690, true); }), 'wrong size': bad(d => d.setUint32(40, 8, true)), 'wrong block': bad(d => d.setUint16(32, 4, true)), 'half a sample': bad(d => d.setUint16(22, 2, true)), 'not bytes': 'RIFF', nothing: null };
  for (const [why, b] of Object.entries(cases)) assert.throws(() => W.check(b), /WAV/, why);
  assert.ok(W.check(Buffer.from(good)), 'a Buffer is fine too');
});

test('identical channels become mono; real stereo and one-sided (binaural) sound is kept', () => {
  const l = sig(0.5, sine(0.5));
  assert.equal(W.fold([l, Float32Array.from(l)]).length, 1);
  assert.equal(W.fold([l, sig(0.5, t => sine(0.5)(t) + 0.0005 * Math.sin(9000 * t))]).length, 1, 'inaudible difference');
  assert.equal(W.fold([l, new Float32Array(l.length)]).length, 2, 'left ear only');
  assert.equal(W.fold([l, sig(0.5, sine(0.45))]).length, 2, 'a 1 dB pan is real');
  assert.equal(W.fold([l, sig(0.5, t => -sine(0.5)(t))]).length, 2, 'opposite phase would cancel out');
  assert.equal(W.fold([l]).length, 1);
  assert.ok(Math.abs(rms(W.fold([l, Float32Array.from(l)])[0]) - rms(l)) < 1e-6, 'folding does not change the level');
  assert.equal(W.fold([l, l, l, l, l, l]).length, 1, 'surround is mixed down');
});

test('trim removes silence but never an attack or a soft tail, and leaves no clicks', () => {
  const x = [sig(4, sine(0.5, 1, 2))];
  const [t] = W.trim(x, RATE, {});
  assert.ok(t.length < RATE * 1.3 && t.length > RATE * 1.0, (t.length / RATE) + ' s');
  assert.ok(peak(t.subarray(Math.round(0.02 * RATE), Math.round(0.06 * RATE))) > 0.45, 'the attack is intact');
  assert.ok(Math.abs(t[0]) < 1e-3 && Math.abs(t[t.length - 1]) < 1e-3, 'starts and ends at zero');
  const decay = sig(4, t => 0.8 * Math.exp(-2.2 * t) * Math.sin(2765 * t)); // about -60 dB after 3.1 s
  assert.ok(W.trim([decay], RATE, {})[0].length > 2.8 * RATE, 'a long decay is kept');
  const noisy = sig(3, t => (t < 1 ? 0.002 : 0) * Math.sin(9000 * t) + sine(0.5, 1, 3)(t));
  assert.ok(W.trim([noisy], RATE, {})[0].length > 2.9 * RATE, 'quiet room tone is kept by default');
  assert.ok(W.trim([noisy], RATE, { leadDb: -40 })[0].length < 2.1 * RATE, 'and skipped when the sound must land on its cue');
  const cutNoise = W.trim([sig(3, t => 0.003 + sine(0.5, 1, 2)(t))], RATE, { leadDb: -40, tailDb: -40 })[0];
  assert.ok(cutNoise.length < 1.4 * RATE && Math.abs(cutNoise[0]) < 1e-3 && Math.abs(cutNoise[cutNoise.length - 1]) < 1e-3, 'cutting through room tone makes no click');
  const st = W.trim([sig(2, sine(0.5, 1, 2)), sig(2, sine(0.5, 0.5, 2))], RATE, {});
  assert.ok(st[0].length === st[1].length && st[0].length > 1.45 * RATE, 'channels stay aligned');
  assert.equal(W.trim([new Float32Array(RATE)], RATE, {})[0].length, 0, 'pure silence is nothing');
  const click = sig(0.5, t => 0.8 * Math.exp(-900 * t) * Math.cos(2 * Math.PI * 5000 * t)); // all over in about 5 ms, starting on the very first sample
  assert.ok(rms(W.trim([click], RATE, {})[0].subarray(0, 100)) > 0.9 * rms(click.subarray(0, 100)), 'a click on the first sample is not faded away');
  const loop = [sig(1, sine(0.5))];
  assert.ok(Math.abs(W.trim(loop, RATE, {})[0].length - RATE) < RATE * 0.01, 'sound from edge to edge keeps its length');
});

test('level matching goes by how loud things sound, without clipping or amplifying hiss', () => {
  const L = ch => W.loudness(ch), one = (a, hz, secs = 1) => [s48(secs, sine(a, 0, 99, hz))];
  assert.ok(Math.abs(L([s48(5, sine(1, 0, 99, 997)), s48(5, sine(1, 0, 99, 997))]) - 0) < 0.15, 'calibrated: a full-scale 997 Hz stereo tone is 0 LUFS: ' + L([s48(5, sine(1, 0, 99, 997)), s48(5, sine(1, 0, 99, 997))]));
  assert.ok(Math.abs(L(one(0.3, 440)) - L([...one(0.3, 440), ...one(0.3, 440)])) < 0.01, 'mono plays on both sides, so it counts like stereo');
  for (const hz of [60, 440, 4000, 10000]) for (const a of [0.4, 0.05]) assert.ok(Math.abs(L(W.level(one(a, hz), -20)) + 20) < 0.3, hz + ' Hz from ' + a);
  const rmsOf = hz => 20 * Math.log10(rms(W.level(one(0.3, hz), -20)[0]));
  assert.ok(rmsOf(4000) < rmsOf(440) - 2.5 && rmsOf(60) > rmsOf(440) + 1.5, 'piercing sounds are set lower and rumble higher: ' + [60, 440, 4000].map(rmsOf));
  assert.ok(Math.abs(L(W.level(one(0.3, 1000, 0.05), -20)) + 20) < 0.5, 'a 50 ms tap is matched too');
  const gap = [s48(6, t => (t < 1 ? 0.2 * Math.sin(2 * Math.PI * 440 * t) : 0))];
  assert.ok(Math.abs(L(gap) - L([gap[0].subarray(0, R48)])) < 1.2, 'silence does not drag the measurement down');
  const at = f => [s48(60, t => f(t) * Math.sin(2 * Math.PI * 440 * t))], loud = L([s48(5, sine(0.3))]);
  assert.ok(Math.abs(L([s48(6, t => (t < 3 ? 0.3 : 0.02) * Math.sin(2 * Math.PI * 440 * t))]) - loud) < 0.6, 'a quiet passage does not make a sound seem quieter than it is');
  assert.ok(Math.abs(L(at(t => (t < 1 ? 0.3 : t < 2 ? 0.05 : 0))) - loud) < 1.2, 'nor does a long silence let one back in');
  const hit = secs => L([s48(secs, t => (t < 0.4 ? 0.5 : 0.1) * Math.sin(2 * Math.PI * 440 * t))]);
  for (let t = 1; t < 8; t += 0.1) assert.ok(Math.abs(hit(t) - hit(t + 0.1)) < 0.5, 'no jump in level at any length: ' + t + ' s ' + (hit(t) - hit(t + 0.1)));
  assert.ok(hit(8) < hit(1) - 5, 'one knock does not set the level of a long recording');
  const ring = s48(2, t => 0.5 * Math.exp(-3 * t) * Math.sin(2 * Math.PI * 440 * t));
  assert.ok(Math.abs(L([ring]) - L([ring.subarray(0, R48 * 0.4)])) < 0.2, 'a short sound goes by its loudest moment, not its tail');
  assert.ok(20 * Math.log10(rms(W.level(one(0.0005, 440), -20)[0]) / rms(one(0.0005, 440)[0])) < 18.5, 'boost is limited');
  assert.ok(peak(W.level([s48(1, t => (Math.floor(t * R48) % 4800 === 0 ? 0.9 : 0.002 * Math.sin(2765 * t)))], -20)[0]) <= 0.892, 'peaks stay under -1 dB');
  const two = W.level([s48(1, sine(0.5)), s48(1, sine(0.25))], -20);
  assert.ok(Math.abs(rms(two[0]) / rms(two[1]) - 2) < 0.01, 'left/right balance is untouched');
  const none = [new Float32Array(4800)]; assert.deepEqual(W.level(none, -20), none);
});

test('loudness is the standard one to the last digit, and keeps nothing as long as the file', t => {
  // The same measurement written out the slow way: both filters over the whole sound, then a window of 0.4 s every 0.1 s.
  const filter = (x, b0, b1, b2, a1, a2) => { const y = []; for (let i = 0; i < x.length; i++) y.push(b0 * x[i] + b1 * (x[i - 1] || 0) + b2 * (x[i - 2] || 0) - a1 * (y[i - 1] || 0) - a2 * (y[i - 2] || 0)); return y; };
  const slow = ch => {
    const k = ch.map(c => filter(filter(c, 1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585), 1, -2, 1, -1.99004745483398, 0.99007225036621)), len = ch[0].length, n = Math.min(len, 19200), z = [];
    for (let i = 0; i + n <= len; i += Math.max(1, Math.floor(n / 4))) { let s = 0; for (const c of k) for (let j = i; j < i + n; j++) s += c[j] ** 2; z.push(s * (ch.length === 1 ? 2 : 1) / n); }
    const db = v => -0.691 + 10 * Math.log10(Math.max(v, 1e-12)), avg = a => a.reduce((s, v) => s + v, 0) / a.length, on = z.filter(v => db(v) > -70), w = Math.max(0, Math.min(1, (len / R48 - 2) / 4));
    return db(Math.max(...on)) * (1 - w) + db(avg(on.filter(v => db(v) > db(avg(on)) - 10))) * w;
  };
  const f = u => (u < 1 ? 0.5 : 0.05) * Math.sin(2765 * u) + 0.05 * Math.sin(40000 * u * u);
  for (const len of [5, 4801, 19199, 19200, 24001, 100003, 300001]) for (const ch of [[s48(len / R48, f)], [s48(len / R48, f), s48(len / R48, u => 0.3 * f(u))]]) assert.ok(Math.abs(W.loudness(ch) - slow(ch)) < 1e-9, len + ' samples, ' + ch.length + ' sides: ' + W.loudness(ch) + ' and ' + slow(ch));
  const long = [s48(20, f), s48(20, f)], F = globalThis.Float64Array; let kept = 0;
  t.after(() => { globalThis.Float64Array = F; });
  globalThis.Float64Array = class extends F { constructor(...a) { super(...a); kept += this.length; } };
  W.loudness(long);
  assert.ok(kept < long[0].length / 100, 'a long file must not be copied: ' + kept + ' numbers kept for ' + long[0].length + ' samples');
});

test('a sound that was made is not lost because its temporary file cannot be deleted', async t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-wav-')), held = () => { throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); };
  t.after(() => { t.mock.restoreAll(); fs.rmSync(cwd, { recursive: true, force: true }); });
  const m = createSoundMaker({ packs: { ready: () => true, path: () => cwd }, run: async (exe, args, o) => fs.writeFileSync(path.join(o.cwd, args[args.indexOf('--out') + 1]), 'WAV') });
  t.mock.method(fs, 'rmSync', held); t.mock.method(fs.promises, 'rm', async () => held()); // a virus scanner has it open
  assert.equal(String((await m.make('sounds', 'rain', 2)).data), 'WAV');
});

test('bandwidth tells a full recording from a dull one', () => {
  const air = (...x) => W.bandwidth(x, R48);
  for (const [hz, want] of [[440, 0], [7000, 6000], [10000, 9000], [13000, 12000], [16500, 15000]]) assert.equal(air(s48(1, t => sine(0.3)(t) + sine(0.05, 0, 99, hz)(t))), want, hz + ' Hz');
  assert.equal(air(s48(1, sine(0.3)), s48(1, sine(0.3, 0, 99, 16500))), 15000, 'either side counts');
  assert.equal(air(s48(5, t => sine(0.3)(t) + (t > 3 && t < 3.01 ? 0.05 * Math.sin(2 * Math.PI * 16500 * t) : 0))), 15000, 'a short crinkle counts');
  assert.equal(air(s48(1, t => sine(0.3)(t) + 1e-5 * Math.sin(2 * Math.PI * 16500 * t))), 0, 'inaudible hiss does not');
  assert.equal(air(s48(1.00037, sine(0.3))), 0, 'nor does being cut off mid-wave');
  for (const x of [new Float32Array(0), new Float32Array(100)]) assert.equal(air(x), 0);
  const time = secs => { const x = [s48(secs, sine(0.3))]; let best = 1e9; for (let i = 0; i < 3; i++) { const t0 = performance.now(); W.bandwidth(x, R48); best = Math.min(best, performance.now() - t0); } return best; };
  time(16); assert.ok(time(160) < 4 * time(16) + 30, 'a long file is only sampled');
});

test('resampling is flat right up to the edge and adds nothing of its own', () => {
  for (const [from, to] of [[48000, 22050], [48000, 24000], [48000, 32000], [48000, 44100], [44100, 32000], [44100, 22050], [44100, 16000], [96000, 48000], [11025, 16000], [48000, 8000], [44100, 11025], [44100, 48000], [22050, 48000], [8000, 48000], [32000, 48000]]) {
    const top = Math.min(from, to) * 0.45;
    for (const hz of [200, top / 2, top]) {
      const x = Float32Array.from({ length: from }, (_, i) => 0.5 * Math.sin(2 * Math.PI * hz * i / from)), y = W.resample(x, from, to);
      assert.equal(y.length, to, from + '>' + to);
      let err = 0, sig2 = 0;
      for (let i = 500; i < to - 500; i++) { const want = 0.5 * Math.sin(2 * Math.PI * hz * i / to); err += (y[i] - want) ** 2; sig2 += want ** 2; }
      const snr = 10 * Math.log10(sig2 / err);
      assert.ok(snr > 60, from + '>' + to + ' at ' + Math.round(hz) + ' Hz: ' + snr.toFixed(0) + ' dB');
    }
  }
  for (const [from, to, hz] of [[48000, 22050, 15000], [44100, 16000, 12000], [96000, 48000, 40000]]) {
    const y = W.resample(Float32Array.from({ length: from }, (_, i) => 0.5 * Math.sin(2 * Math.PI * hz * i / from)), from, to);
    assert.ok(20 * Math.log10(rms(y.subarray(500, to - 500)) + 1e-9) < -75, 'what does not fit is removed, not folded back as a whistle: ' + hz);
  }
  const dc = W.resample(new Float32Array(48000).fill(0.5), 48000, 22050);
  assert.ok(dc.subarray(500, 21000).every(v => Math.abs(v - 0.5) < 1e-6));
  const x = new Float32Array(1000).fill(0.1); assert.equal(W.resample(x, 44100, 44100), x);
  assert.equal(W.resample(new Float32Array(0), 48000, 22050).length, 0);
  const t0 = performance.now(); W.resample(new Float32Array(48000 * 30), 48000, 22050); assert.ok(performance.now() - t0 < 2500);
});

test('sourceRate reads the file\'s own rate so decoding does not resample it', () => {
  const b = (...parts) => new Uint8Array(Buffer.concat(parts.map(p => Buffer.from(p))));
  const u32 = (n, le) => { const x = Buffer.alloc(4); le ? x.writeUInt32LE(n) : x.writeUInt32BE(n); return x; };
  for (const r of [44100, 48000]) assert.equal(W.sourceRate(W.encode([new Float32Array(10)], r)), r);
  assert.equal(W.RATE, 48000);
  const chunky = b('RIFF', u32(100, 1), 'WAVE', 'JUNK', u32(4, 1), 'abcd', 'fmt ', u32(16, 1), [1, 0, 1, 0], u32(96000, 1), Buffer.alloc(20));
  assert.equal(W.sourceRate(chunky), 96000, 'extra chunks first');
  const frame = (v, i) => [0xff, 0xe0 | (v << 3) | 2, 0x90 | (i << 2), 0];
  assert.equal(W.sourceRate(b(frame(3, 0), Buffer.alloc(40))), 44100);
  assert.equal(W.sourceRate(b(frame(3, 1), Buffer.alloc(40))), 48000);
  assert.equal(W.sourceRate(b(frame(2, 0), Buffer.alloc(40))), 22050);
  assert.equal(W.sourceRate(b(frame(0, 2), Buffer.alloc(40))), 8000);
  assert.equal(W.sourceRate(b('ID3', [4, 0, 0, 0, 0, 1, 0x7f], Buffer.alloc(255, Buffer.from(frame(3, 0))), frame(3, 1), Buffer.alloc(40))), 48000, 'after the ID3 tag');
  assert.equal(W.sourceRate(b('fLaC', [0, 0, 0, 34], Buffer.alloc(10), [0x0a, 0xc4, 0x42, 0xf0], Buffer.alloc(40))), 44100);
  assert.equal(W.sourceRate(b('OggS', Buffer.alloc(24), [1], 'vorbis', Buffer.alloc(4), [2], u32(44100, 1), Buffer.alloc(20))), 44100);
  assert.equal(W.sourceRate(b('OggS', Buffer.alloc(24), 'OpusHead', Buffer.alloc(20))), 48000);
  const track = (scale, kind) => [Buffer.alloc(20), 'mdhd', [0, 0, 0, 0], Buffer.alloc(8), u32(scale), Buffer.alloc(16), 'hdlr', Buffer.alloc(8), kind, Buffer.alloc(20)];
  assert.equal(W.sourceRate(b(Buffer.alloc(4), 'ftypM4A ', ...track(44100, 'soun'))), 44100);
  assert.equal(W.sourceRate(b(Buffer.alloc(4), 'ftypM4A ', ...track(12800, 'vide'), ...track(44100, 'soun'))), 44100, 'a cover-art or video track is not the sound');
  assert.equal(W.sourceRate(b(Buffer.alloc(4), 'ftypM4A ', ...track(90000, 'vide'))), 48000);
  const adts = i => [0xff, 0xf1, 0x40 | (i << 2), 0x80, 0, 0, 0];
  assert.equal(W.sourceRate(b(adts(4), Buffer.alloc(40))), 44100, 'AAC');
  assert.equal(W.sourceRate(b(adts(3), Buffer.alloc(40))), 48000);
  assert.equal(W.sourceRate(b(adts(7), Buffer.alloc(40))), 44100, 'HE-AAC states half its real rate');
  assert.equal(W.sourceRate(b(Buffer.alloc(4), 'ftypM4A ', ...track(24000, 'soun'))), 48000);
  // Compressed data is full of bytes that look like MP3 frames. Reading a rate out of them would throw the top end away for good.
  const rnd = require('crypto').randomBytes;
  for (let i = 0; i < 60; i++) {
    assert.equal(W.sourceRate(b([0x1a, 0x45, 0xdf, 0xa3], rnd(50000))), 48000, 'WebM');
    assert.equal(W.sourceRate(b(adts(4), rnd(50000))), 44100, 'AAC body');
    assert.equal(W.sourceRate(b('unknown!', rnd(50000))), 48000, 'anything else');
  }
  for (const junk of [new Uint8Array(0), b('hello'), b('RIFF'), b('ID3'), b('fLaC'), b('OggS'), b([0xff, 0xfb]), b('RIFF', u32(9, 1), 'WAVE', 'fmt ', u32(16, 1), [1, 0, 1, 0], u32(7, 1), Buffer.alloc(20))]) assert.equal(W.sourceRate(junk), 48000, 'unknown falls back');
});
