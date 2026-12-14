/* The microphone, in pieces of a tenth of a second (16 kHz mono). Loaded by follow-ui.js. */
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1600); this.n = 0; }
  process([input]) {
    for (const v of input[0] || []) { this.buf[this.n++] = v; if (this.n === this.buf.length) { this.port.postMessage(this.buf); this.n = 0; } }
    return true;
  }
}
registerProcessor('mic', Mic);
