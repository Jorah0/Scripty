/* Speech recognition on this PC, in a process of its own (utilityProcess): a model this size must not hold up the window or the sounds.
   In: { type: 'open', dir }, { type: 'fresh' } to begin anew, { type: 'audio', samples (16 kHz mono), t }. Out: ready, text { seg, text, lag }, error. Nothing is stored or sent anywhere. */
'use strict';
const path = require('path');
const RATE = 16000;
let rec = null, stream = null, seg = 0, text = '';
const say = m => process.parentPort.postMessage(m);

/** The recognizer's settings. Also used by scripts/follow-bench.js, so the benchmark hears the way the app does. */
function config(dir) {
  const f = n => path.join(dir, n);
  return {
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: { transducer: { encoder: f('encoder.int8.onnx'), decoder: f('decoder.int8.onnx'), joiner: f('joiner.int8.onnx') }, tokens: f('tokens.txt'), numThreads: 4, provider: 'cpu', debug: 0 },
    decodingMethod: 'greedy_search',
    enableEndpoint: true, rule1MinTrailingSilence: 2.4, rule2MinTrailingSilence: 2.4, rule3MinUtteranceLength: 1e6, // a new stretch only after a silence, never in the middle of a sentence
  };
}
function open(dir) {
  const { OnlineRecognizer } = require('sherpa-onnx-node');
  rec = new OnlineRecognizer(config(dir));
  fresh();
}
/** Forget what was heard. A new number for the stretch, so that the window can tell old text from new. */
function fresh() { if (!rec) return; stream = rec.createStream(); seg++; text = ''; say({ type: 'ready', seg }); }
function audio(samples, t) {
  if (!stream || !(samples instanceof Float32Array) || !samples.length || samples.length > RATE * 5) return;
  stream.acceptWaveform({ samples, sampleRate: RATE });
  while (rec.isReady(stream)) rec.decode(stream);
  const now = rec.getResult(stream).text.trim(), lag = Math.max(0, Date.now() - t);
  if (now !== text || lag > 1500) say({ type: 'text', seg, text: text = now, lag });
  if (rec.isEndpoint(stream)) { rec.reset(stream); seg++; text = ''; }
}
if (!process.parentPort) module.exports = { config, RATE }; // required by the benchmark, not started by the app
else process.parentPort.on('message', ({ data: m }) => {
  try { if (m.type === 'open') open(m.dir); else if (m.type === 'fresh') fresh(); else if (m.type === 'audio') audio(m.samples, m.t); }
  catch (e) { say({ type: 'error', text: String(e && e.message || e).slice(0, 300) }); }
});
