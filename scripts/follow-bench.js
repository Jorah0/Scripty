/* Voice following benchmark: how close and how late the place found by voice is, on recordings whose truth is known.
   A Windows voice reads a script the way people do (straight, a skipped sentence, ad-libs, a sentence read again, a jump back), at an ASMR pace.
   The recording goes through the app's own recognizer settings (core/ear.js) in 0.1 s pieces, and its words through core/follow.js, as follow-ui.js does.
   Needs the Voice following pack installed and Windows. Not part of verify: run `node scripts/follow-bench.js [--rate -2] [--voice Zira] [--json] [--heard]`. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const { OnlineRecognizer } = require('sherpa-onnx-node');
const { config, RATE } = require('../src/core/ear.js');
const Follow = require('../src/core/follow.js');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const MODEL = arg('--model', path.join(process.env.APPDATA || '', 'Scripty', 'packs', 'speech'));
const SAPI_RATE = Number(arg('--rate', -2)), VOICE = arg('--voice', '');

const SCRIPT = `Hey there. Come in out of the rain, and sit with me by the fire for a little while.
I lit the lavender candle you like, the one from the market by the lighthouse.
Let me take your coat. It is soaked through, so I will hang it here to dry.
Now close your eyes, and breathe in slowly. One, two, three, four.
And breathe out just as slowly. Good. You are doing so well tonight.
I am going to brush your hair now, very gently, starting at the top.
Can you hear the rain against the window? It sounds like soft static.
The wind is calling over the harbour, but in here we are warm and safe.
Twenty minutes from now you will be fast asleep, and I will still be right here.
Sleep well, my friend. Goodnight.`;
const sentences = SCRIPT.split('\n');
const tok = s => s.split(/\s+/).filter(Boolean);
const words = tok(SCRIPT);
const startOf = sentences.map((_, i) => tok(sentences.slice(0, i).join(' ')).length);
// a performance: what is said, each word with the script word it is (-1: not in the script)
const sent = i => tok(sentences[i]).map((w, j) => ({ w, j: startOf[i] + j }));
const adlib = s => tok(s).map(w => ({ w, j: -1 }));
const idx = n => Array.from({ length: n }, (_, i) => i);
const SCENARIOS = {
  straight: idx(sentences.length).flatMap(sent),
  skip: idx(sentences.length).filter(i => i !== 4).flatMap(sent), // a sentence left out
  adlib: idx(sentences.length).flatMap(i => (i % 3 === 2 ? [...adlib('mm, okay, just like that.'), ...sent(i)] : sent(i))),
  reread: idx(sentences.length).flatMap(i => (i === 5 ? [...sent(i), ...sent(i)] : sent(i))), // a sentence said again
  back: [...idx(8).flatMap(sent), ...sent(2), ...sent(3)], // goes back to sentence 3 after sentence 8
};

/** The Windows voice reads text into a 16 kHz WAV; returns [character position, start in seconds] for each word. */
function speak(text, wav) {
  const ps = `Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
${VOICE ? `$s.SelectVoice(($s.GetInstalledVoices() | % { $_.VoiceInfo.Name } | ? { $_ -match '${VOICE.replace(/[^\w ]/g, '')}' } | Select-Object -First 1))` : ''}
$s.Rate = ${SAPI_RATE}
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile('${wav.replace(/'/g, "''")}', $fmt)
$marks = New-Object System.Collections.ArrayList
$s.add_SpeakProgress({ param($o, $e) [void]$marks.Add(@($e.CharacterPosition, $e.AudioPosition.TotalSeconds)) })
$s.Speak([Console]::In.ReadToEnd())
$s.Dispose()
$marks | % { $_[0].ToString() + ' ' + $_[1].ToString([Globalization.CultureInfo]::InvariantCulture) }`;
  const out = execFileSync('powershell', ['-NoProfile', '-Command', ps], { input: text, encoding: 'utf8' });
  return out.trim().split(/\r?\n/).map(l => l.split(' ').map(Number));
}
function readWav(file) {
  const b = fs.readFileSync(file);
  let o = 12; while (b.toString('ascii', o, o + 4) !== 'data') o += 8 + b.readUInt32LE(o + 4);
  const n = b.readUInt32LE(o + 4) / 2, x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = b.readInt16LE(o + 8 + i * 2) / 32768;
  return x;
}
const q = (xs, p) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
function wer(ref, hyp) {
  const a = ref.map(Follow.norm).filter(Boolean), b = hyp.map(Follow.norm).filter(Boolean);
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const was = row; row = [i]; for (let j = 1; j <= b.length; j++) row[j] = Math.min(was[j] + 1, row[j - 1] + 1, was[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); }
  return row[b.length] / a.length;
}

function run(name, perf, rec, tmp) {
  const wav = path.join(tmp, name + '.wav'), marks = speak(perf.map(p => p.w).join(' '), wav), audio = readWav(wav), dur = audio.length / RATE;
  // each spoken word's start and end, from the voice's own progress marks
  const charStart = []; { let c = 0; for (const p of perf) { charStart.push(c); c += p.w.length + 1; } }
  const tStart = perf.map((_, i) => { const m = marks.find(([c]) => c >= charStart[i]); return m ? m[1] : dur; });
  const tEnd = perf.map((_, i) => Math.max(tStart[i], (i + 1 < perf.length ? tStart[i + 1] : dur) - 0.05));
  const f = Follow.createFollower(words), stream = rec.createStream(), heardAll = [], trace = []; // trace: [t, k]
  let seg = 1, last = '', lastMsg = 0, compute = 0;
  const pcm = new Float32Array(audio.length + RATE * 3); pcm.set(audio); // quiet after the reading, so the last words come out
  for (let i = 0; i < pcm.length; i += 1600) {
    const t0 = process.hrtime.bigint();
    stream.acceptWaveform({ samples: pcm.subarray(i, i + 1600), sampleRate: RATE });
    while (rec.isReady(stream)) rec.decode(stream);
    const now = rec.getResult(stream).text.trim();
    compute += Number(process.hrtime.bigint() - t0) / 1e9;
    const t = Math.max(Math.min(pcm.length, i + 1600) / RATE, compute); // a PC slower than real time falls behind
    if (now !== last) { last = now; f.hear(seg, now); lastMsg = t; }
    if (rec.isEndpoint(stream)) { heardAll.push(last); rec.reset(stream); seg++; last = ''; }
    if (lastMsg && t - lastMsg >= 0.5) { f.settle(); lastMsg = 0; } // follow-ui: 500 ms without news
    trace.push([t, f.k]);
  }
  if (last) heardAll.push(last);
  // truth at time t: the last script word whose end has passed
  const truthAt = t => { let k = -1; for (let i = 0; i < perf.length && tEnd[i] <= t; i++) if (perf[i].j >= 0) k = perf[i].j; return k; };
  const errs = trace.filter(([t]) => t <= dur + 0.5).map(([t, k]) => k - truthAt(t));
  // lag: from the end of saying a script word until the follower is on it (or past it, before the next pass over it)
  const lat = []; let missed = 0;
  perf.forEach((p, i) => {
    if (p.j < 0) return;
    const again = perf.findIndex((x, n) => n > i && x.j >= 0 && x.j <= p.j), until = again < 0 ? Infinity : tStart[again];
    const hit = trace.find(([t, k]) => t >= tStart[i] && t < until && k >= p.j);
    if (hit) lat.push(hit[0] - tEnd[i]); else missed++;
  });
  return {
    name, seconds: +dur.toFixed(1), rtf: +(compute / (pcm.length / RATE)).toFixed(2), wer: +wer(perf.map(p => p.w), heardAll.join(' ').split(/\s+/)).toFixed(3),
    within1: errs.filter(e => Math.abs(e) <= 1).length / errs.length, within3: errs.filter(e => Math.abs(e) <= 3).length / errs.length,
    latP50: +q(lat, 0.5).toFixed(2), latP90: +q(lat, 0.9).toFixed(2), missed, finalK: f.k, finalTruth: truthAt(Infinity), heard: heardAll.join(' | '),
  };
}

if (!fs.existsSync(path.join(MODEL, 'encoder.int8.onnx'))) { console.error('The Voice following pack is not installed (' + MODEL + ').'); process.exit(2); }
const rec = new OnlineRecognizer(config(MODEL)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'follow-bench-'));
const only = arg('--only', ''), results = [];
try { for (const [name, perf] of Object.entries(SCENARIOS)) if (!only || only.split(',').includes(name)) results.push(run(name, perf, rec, tmp)); }
finally { fs.rmSync(tmp, { recursive: true, force: true }); }
if (process.argv.includes('--json')) console.log(JSON.stringify(results, null, 1));
else {
  console.log('scenario   secs   rtf    WER  ±1 word ±3 words  lag p50  lag p90  missed  end k/truth');
  for (const r of results) console.log([r.name.padEnd(8), String(r.seconds).padStart(6), String(r.rtf).padStart(5), r.wer.toFixed(3).padStart(6), (r.within1 * 100).toFixed(0).padStart(7) + '%', (r.within3 * 100).toFixed(0).padStart(7) + '%', (r.latP50 + 's').padStart(8), (r.latP90 + 's').padStart(8), String(r.missed).padStart(7), (r.finalK + '/' + r.finalTruth).padStart(12)].join(' '));
  if (process.argv.includes('--heard')) for (const r of results) console.log('\n' + r.name + ': ' + r.heard);
}
