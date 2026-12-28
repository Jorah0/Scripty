/* Stored sounds are always 24-bit, 48 kHz WAV: enough range for a whisper, and the rate sound cards run at, because browsers
   dull anything they have to resample themselves (-1.4 to -6 dB near the top). Same on both sides is stored once; silence is trimmed.
   Pure functions shared by the renderer (window.Wav), main (check) and tests. */
(function (root) {
  'use strict';
  const RATE = 48000;
  const END_FADE = 0.005;
  const MAX_BYTES = 360 * 1024 * 1024; // 20 minutes of stereo
  const lin = db => Math.pow(10, db / 20);
  const energy = x => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return s; };
  const map = (x, f) => { const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) y[i] = f(x[i], i); return y; };

  /** Mono when both channels are the same to the ear (difference 50 dB down). Anything panned or binaural stays stereo. */
  function fold(ch) {
    if (ch.length > 2) return [map(ch[0], (_, i) => { let s = 0; for (const c of ch) s += c[i]; return s / ch.length; })]; // surround
    if (ch.length < 2) return ch;
    const [l, r] = ch;
    let diff = 0;
    for (let i = 0; i < l.length; i++) diff += (l[i] - r[i]) ** 2;
    return Math.sqrt(diff) <= lin(-50) * Math.sqrt(energy(l) + energy(r)) ? [map(l, (v, i) => (v + r[i]) / 2)] : ch;
  }

  /** Loudest level per 10 ms window across the channels. */
  function windows(ch, rate) {
    const n = Math.max(1, Math.round(rate / 100)), out = [];
    for (let i = 0; i < ch[0].length; i += n) {
      let m = 0;
      for (const c of ch) { const w = c.subarray(i, i + n); m = Math.max(m, Math.sqrt(energy(w) / w.length)); }
      out.push(m);
    }
    return { n, rms: out, max: out.reduce((a, b) => Math.max(a, b), 0) };
  }
  /** Cut silence from both ends: below leadDb / tailDb relative to the loudest moment (default -60), or under -72 dBFS. Short fades prevent clicks. */
  function trim(ch, rate, o) {
    const { n, rms, max } = windows(ch, rate);
    const at = db => Math.max(lin(-72), max * lin(db == null ? -60 : db));
    const first = rms.findIndex(v => v >= at(o && o.leadDb)), last = rms.findLastIndex(v => v >= at(o && o.tailDb));
    if (first < 0 || last < first) return ch.map(() => new Float32Array(0));
    const a = Math.max(0, first * n - Math.round(rate * 0.02)), b = Math.min(ch[0].length, (last + 1) * n + Math.round(rate * 0.1));
    // With silence around the sound there is room to fade. Without it, an attack on the very first sample stays untouched and the end gets only a brief fade.
    const len = b - a, fi = first ? Math.round(rate * 0.003) : 0, fo = Math.min(Math.floor(len / 4), Math.round(rate * (b - (last + 1) * n > rate * 0.01 ? 0.02 : END_FADE)));
    return ch.map(c => map(c.subarray(a, b), (v, i) => v * Math.min(1, fi ? i / fi : 1, fo ? (len - 1 - i) / fo : 1)));
  }

  // ---------- loudness as heard (ITU-R BS.1770, 48 kHz) ----------
  /** Adds the energy of x as the ear weighs it (two filters in one pass) to blocks of hop samples. Nothing as long as the file is kept: that took seconds and gigabytes. */
  function addHeard(x, blocks, hop) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
    for (let b = 0, i = 0; b < blocks.length; b++) {
      let s = 0;
      for (const end = i + hop; i < end; i++) {
        const v = x[i], y = 1.53512485958697 * v - 2.69169618940638 * x1 + 1.19839281085285 * x2 + 1.69065929318241 * y1 - 0.73248077421585 * y2;
        const z = y - 2 * y1 + y2 + 1.99004745483398 * z1 - 0.99007225036621 * z2;
        x2 = x1; x1 = v; y2 = y1; y1 = y; z2 = z1; z1 = z; s += z * z;
      }
      blocks[b] += s;
    }
  }
  /** LUFS of the audible part. Short sounds go by their loudest moment. Mono plays on both sides, so it counts twice. */
  function loudness(ch) {
    const len = ch[0].length, n = Math.min(len, RATE * 0.4), per = len < RATE * 0.4 ? 1 : 4, hop = n / per; // windows of 0.4 s, a quarter further each time; a shorter sound is one window
    if (!len) return -120;
    const blocks = new Float64Array(Math.floor(len / hop)), z = [];
    for (const c of ch) addHeard(c, blocks, hop);
    for (let b = 0; b + per <= blocks.length; b++) { let s = 0; for (let k = 0; k < per; k++) s += blocks[b + k]; z.push(s * (ch.length === 1 ? 2 : 1) / n); }
    const lufs = v => -0.691 + 10 * Math.log10(Math.max(v, 1e-12)), avg = a => a.reduce((s, v) => s + v, 0) / a.length;
    const on = z.filter(v => lufs(v) > -70);
    if (!on.length) return -120;
    const loudest = lufs(on.reduce((a, b) => Math.max(a, b))), gate = lufs(avg(on)) - 10, whole = lufs(avg(on.filter(v => lufs(v) > gate)));
    const w = Math.max(0, Math.min(1, (len / RATE - 2) / 4)); // up to 2 s the loudest moment, from 6 s the whole, in between a blend
    return loudest * (1 - w) + whole * w;
  }
  /** Bring a sound to a target loudness. Never past -1 dBFS, and never more than +18 dB so hiss is not pulled up. */
  function level(ch, target) {
    const l = loudness(ch);
    if (l <= -119) return ch;
    let peak = 0;
    for (const c of ch) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > peak) peak = v; }
    const g = Math.min(lin(target - l), lin(18), lin(-1) / peak);
    return ch.map(c => map(c, v => v * g));
  }

  // ---------- bandwidth: how much top end a recording really has ----------
  const BANDS = [6000, 9000, 12000, 15000];
  const N = 2048, REV = new Uint16Array(N), COS = new Float64Array(N / 2), SIN = new Float64Array(N / 2), HANN = new Float64Array(N);
  let HANN2 = 0;
  for (let i = 0; i < N; i++) {
    REV[i] = (REV[i >> 1] >> 1) | (i & 1 ? N / 2 : 0);
    HANN[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); HANN2 += HANN[i] ** 2;
    if (i < N / 2) { COS[i] = Math.cos(2 * Math.PI * i / N); SIN[i] = -Math.sin(2 * Math.PI * i / N); }
  }
  function fft(re, im) {
    for (let i = 0; i < N; i++) { const j = REV[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= N; size *= 2) for (let h = size / 2, step = N / size, at = 0; at < N; at += size) for (let k = 0; k < h; k++) {
      const c = COS[k * step], s = SIN[k * step], a = at + k, b = a + h, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
  /** Sample i as it will be stored, continued past the start: cutting a wave off at an edge must not look like high frequencies. */
  function at(x, i, fade) {
    const n = x.length;
    if (i < 0) return 2 * x[0] - x[Math.min(n - 1, -i)];
    const left = n - 1 - i;
    return i >= n ? 0 : left < fade ? x[i] * (0.5 - 0.5 * Math.cos(Math.PI * left / fade)) : x[i];
  }
  /** Highest band (Hz) the recording audibly reaches: 0 is dull, 15000 is full range. Long files are sampled in eight 2 s pieces. */
  function bandwidth(ch, rate) {
    const top = BANDS.map(() => 0), cut = BANDS.map(hz => Math.ceil(hz / rate * N)), re = new Float64Array(N), im = new Float64Array(N);
    let power = 0;
    for (const x of ch) {
      const fade = Math.min(x.length / 4, rate * END_FADE), piece = rate * 2, step = Math.max(piece, Math.floor(x.length / 8));
      power = Math.max(power, energy(x) / (x.length || 1));
      for (let from = 0; from < x.length; from += step) for (let pos = from; pos < Math.min(x.length, from + (step === piece ? step : piece)); pos += N) {
        // Two overlapping windows per transform, one as the real and one as the imaginary part; their energies add.
        for (let i = 0; i < N; i++) { re[i] = at(x, pos + i - N / 2, fade) * HANN[i]; im[i] = at(x, pos + i, fade) * HANN[i]; }
        fft(re, im);
        let sum = 0;
        for (let k = N / 2 - 1, i = BANDS.length - 1; i >= 0; i--) {
          for (; k >= cut[i]; k--) sum += (re[k] ** 2 + im[k] ** 2 + re[N - k] ** 2 + im[N - k] ** 2) / 2;
          top[i] = Math.max(top[i], Math.sqrt(2 * sum / (N * HANN2)));
        }
      }
    }
    const floor = Math.max(lin(-80), Math.sqrt(power) * lin(-60));
    return BANDS.filter((_, i) => top[i] > floor).pop() || 0;
  }

  // ---------- resampling ----------
  const tables = new Map(); // built once per pair of rates: long sounds are resampled in pieces
  const bessel = x => { let s = 1, t = 1; for (let k = 1; k < 40; k++) { t *= (x / (2 * k)) ** 2; s += t; } return s; };
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  /** Windowed-sinc (Kaiser, 80 dB): flat to 0.46 of the lower rate. Browser resamplers are already 2-3 dB down there. Pass a range to work in pieces. */
  function resample(x, from, to, out, begin, end) {
    if (from === to) return x;
    const g = gcd(from, to), L = to / g, M = from / g, low = Math.min(from, to) / from, beta = 7.857, half = Math.ceil(72 / (2.285 * 2 * Math.PI * 0.08 * low) / 2);
    out = out || new Float32Array(Math.ceil(x.length * L / M));
    const id = from + '>' + to, table = tables.get(id) || [], b0 = bessel(beta);
    for (let p = table.length; p < L; p++) {
      const h = new Float64Array(2 * half); let sum = 0;
      for (let k = 0; k < 2 * half; k++) {
        const d = k - half + 1 - p / L, u = d / half, a = Math.PI * d * low;
        h[k] = Math.abs(u) >= 1 ? 0 : low * (Math.abs(a) < 1e-9 ? 1 : Math.sin(a) / a) * bessel(beta * Math.sqrt(1 - u * u)) / b0;
        sum += h[k];
      }
      table.push(h.map(v => v / sum));
    }
    if (!tables.has(id)) { if (tables.size > 8) tables.clear(); tables.set(id, table); }
    for (let j = begin || 0, stop = Math.min(out.length, end == null ? out.length : end); j < stop; j++) {
      const i0 = Math.floor(j * M / L) - half + 1, h = table[(j * M) % L];
      let s = 0;
      for (let k = Math.max(0, -i0), kEnd = Math.min(2 * half, x.length - i0); k < kEnd; k++) s += x[i0 + k] * h[k];
      out[j] = s;
    }
    return out;
  }

  /** The rate a file was recorded at, from its header, so it can be decoded without being resampled. Unknown formats: 48000. */
  function sourceRate(b) {
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength), is = (o, s) => o + s.length <= b.length && [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
    const find = (s, max) => { for (let i = 0, e = Math.min(b.length, max); i < e; i++) if (b[i] === s.charCodeAt(0) && is(i, s)) return i; return -1; };
    const full = r => (r <= 24000 ? r * 2 : r); // HE-AAC states half its real rate
    const read = () => {
      if (is(0, 'RIFF')) { for (let p = 12; p + 16 <= b.length; p += 8 + d.getUint32(p + 4, true) + (d.getUint32(p + 4, true) & 1)) if (is(p, 'fmt ')) return d.getUint32(p + 12, true); return 0; }
      if (is(0, 'fLaC')) return (b[18] << 12) | (b[19] << 4) | (b[20] >> 4);
      if (is(0, 'OggS')) { if (find('OpusHead', 200) >= 0) return 48000; const v = find('\x01vorbis', 200); return v < 0 ? 0 : d.getUint32(v + 12, true); }
      if (is(4, 'ftyp')) { // the sound track's clock; cover art and video have their own
        for (let i = 0; i + 40 < b.length; i++) if (b[i] === 109 && is(i, 'mdhd')) {
          for (let h = i + 4, e = Math.min(b.length - 16, i + 200); h < e; h++) if (is(h, 'hdlr')) { if (is(h + 12, 'soun')) return full(d.getUint32(i + (b[i + 4] ? 24 : 16))); break; }
        }
        return 0;
      }
      if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return full([96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000][(b[2] >> 2) & 15]); // AAC
      // MP3, only where one really starts: at the very beginning, or after an ID3 tag. Other formats contain look-alikes.
      let p = 0, e = 1;
      if (is(0, 'ID3')) { p = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]); e = p + 4096; }
      for (e = Math.min(b.length - 4, e); p < e; p++) {
        if (b[p] !== 0xff || (b[p + 1] & 0xe0) !== 0xe0) continue;
        const v = (b[p + 1] >> 3) & 3, layer = (b[p + 1] >> 1) & 3, i = (b[p + 2] >> 2) & 3;
        if (v !== 1 && layer && i < 3 && b[p + 2] >> 4 !== 15) return [44100, 48000, 32000][i] >> (v === 3 ? 0 : v === 2 ? 1 : 2);
      }
      return 0;
    };
    let r = 0;
    try { r = read(); } catch { /* cut-off header */ }
    return r >= 8000 && r <= 192000 ? r : 48000;
  }

  function encode(ch, rate) {
    const k = ch.length, n = ch[0].length + (k & ch[0].length & 1), b = new Uint8Array(44 + n * k * 3), d = new DataView(b.buffer); // an odd mono length gets one silent sample: chunks must be even
    const put = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
    put(0, 'RIFF'); d.setUint32(4, b.length - 8, true); put(8, 'WAVEfmt '); d.setUint32(16, 16, true);
    d.setUint16(20, 1, true); d.setUint16(22, k, true); d.setUint32(24, rate, true); d.setUint32(28, rate * k * 3, true); d.setUint16(32, k * 3, true); d.setUint16(34, 24, true);
    put(36, 'data'); d.setUint32(40, n * k * 3, true);
    for (let c = 0; c < k; c++) for (let i = 0, o = 44 + c * 3; i < n; i++, o += k * 3) {
      const v = Math.max(-8388608, Math.min(8388607, Math.round((ch[c][i] || 0) * 8388608)));
      b[o] = v; b[o + 1] = v >> 8; b[o + 2] = v >> 16;
    }
    return b;
  }
  /** Main's gate before anything is written to the library: exactly the format encode() makes, nothing else. */
  function check(b, size = b && b.length) { // size: of the whole file, when b is only its first 44 bytes
    const bad = why => { throw new Error('Not a valid Scripty WAV (' + why + ').'); };
    if (!(b instanceof Uint8Array)) bad('no data');
    if (b.length < 44 || size <= 44) bad('empty');
    if (size > MAX_BYTES) bad('too large');
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength), s = (o, n) => String.fromCharCode(...b.subarray(o, o + n));
    const k = d.getUint16(22, true), rate = d.getUint32(24, true);
    if (s(0, 4) !== 'RIFF' || s(8, 8) !== 'WAVEfmt ' || s(36, 4) !== 'data' || d.getUint32(16, true) !== 16 || d.getUint16(20, true) !== 1) bad('format');
    if (k < 1 || k > 2 || d.getUint16(34, true) !== 24 || d.getUint16(32, true) !== k * 3 || d.getUint32(28, true) !== rate * k * 3 || rate !== RATE) bad('layout');
    if (d.getUint32(4, true) !== size - 8 || d.getUint32(40, true) !== size - 44 || (size - 44) % (k * 3)) bad('size');
    return { rate, channels: k, seconds: (size - 44) / (rate * k * 3) };
  }

  const Wav = { RATE, MAX_BYTES, fold, trim, loudness, level, bandwidth, resample, sourceRate, encode, check };
  if (typeof module !== 'undefined' && module.exports) module.exports = Wav;
  else root.Wav = Wav;
})(typeof window !== 'undefined' ? window : globalThis);
