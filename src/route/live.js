/* "Live": one WebRTC audio connection from the window's mixer to a receiver. No servers: main lets only the authenticated addresses through. */
(function (root) {
  'use strict';
  const HIGH = 'stereo=1;sprop-stereo=1;maxaveragebitrate=256000';
  /** Stereo at 256 kbit/s, for whoever receives this description. */
  function opusHigh(sdp) {
    const m = /a=rtpmap:(\d+) opus\/48000\/2/i.exec(sdp);
    if (!m || sdp.includes(HIGH)) return sdp;
    const line = new RegExp('(a=fmtp:' + m[1] + ' [^\\r\\n]*)');
    return line.test(sdp) ? sdp.replace(line, '$1;' + HIGH) : sdp.replace(/(a=rtpmap:\d+ opus\/48000\/2[^\r\n]*\r?\n)/i, '$1a=fmtp:' + m[1] + ' ' + HIGH + '\r\n');
  }
  /** Everything it can offer, in one message. */
  const gathered = pc => (pc.iceGatheringState === 'complete' ? Promise.resolve() : new Promise(r => { const t = setTimeout(r, 2000); pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } }; }));

  /** The addresses a description names: whole candidate lines only, exactly as main writes them. */
  const named = sdp => [...String(sdp).matchAll(/^a=candidate:\S+ \d udp \d+ (\S+) \d+ typ host\r?$/gm)].map(m => m[1]);
  /** Is it connected to an address main let through? ICE also accepts a peer from one nobody named. true, false, or null: cannot be told. */
  async function proper(pc, given) {
    try {
      const all = [...(await pc.getStats()).values()], t = all.find(x => x.type === 'transport' && x.selectedCandidatePairId), p = t && all.find(x => x.id === t.selectedCandidatePairId), r = p && all.find(x => x.id === p.remoteCandidateId);
      return r ? given.includes(r.address) : null;
    } catch { return null; }
  }
  /** Watches for as long as it lasts: a connection can move. What cannot be told three times in a row counts as wrong. */
  function guard(pc, given, checkMs, bad) {
    let unknown = 0, over = false;
    const look = async () => {
      const ok = await proper(pc, given);
      if (over) return;
      unknown = ok === null ? unknown + 1 : 0;
      if (ok === false || unknown >= 3) { end(); bad(); }
    };
    const t = setInterval(look, checkMs), end = () => { over = true; clearInterval(t); };
    look();
    return end;
  }

  class LiveSender {
    constructor({ RTC, stream, send, onState = () => {}, connectMs = 10000, retryMs = 30000, checkMs = 1000 }) { Object.assign(this, { RTC, stream, send, onState, connectMs, retryMs, checkMs, pc: null, timer: null, over: false, given: [], unguard: null }); }
    async start() {
      if (this.over) return;
      let pc = null;
      const k = this.k = (this.k || 0) + 1;
      this.given = [];
      this.onState('connecting');
      const fail = () => { if (this.pc !== pc) return; this.end(); if (this.over) return; this.onState('failed'); this.timer = setTimeout(() => this.start(), this.retryMs); };
      try { pc = this.pc = new this.RTC({ iceServers: [] }); } catch { return fail(); }
      this.timer = setTimeout(fail, this.connectMs);
      pc.onconnectionstatechange = () => { if (this.pc !== pc) return; if (pc.connectionState === 'connected') { clearTimeout(this.timer); this.onState('on'); if (this.unguard) this.unguard(); this.unguard = guard(pc, this.given, this.checkMs, fail); } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') fail(); };
      try {
        pc.addTrack(this.stream.getAudioTracks()[0], this.stream);
        const o = await pc.createOffer();
        if (this.pc !== pc) return;
        await pc.setLocalDescription({ type: 'offer', sdp: opusHigh(o.sdp) });
        await gathered(pc);
        if (this.pc === pc) this.send(pc.localDescription.sdp, k);
      } catch { fail(); }
    }
    async answer(sdp, k) {
      const pc = this.pc;
      if (!pc || k !== this.k || pc.signalingState !== 'have-local-offer') return; // late, repeated, or for a connection that is gone
      this.given = named(sdp);
      try { await pc.setRemoteDescription({ type: 'answer', sdp }); } catch { /* not an answer to this: the time limit ends it */ }
    }
    end() { if (this.unguard) this.unguard(); this.unguard = null; clearTimeout(this.timer); const pc = this.pc; this.pc = null; if (pc) { pc.onconnectionstatechange = null; pc.close(); } }
    stop() { this.over = true; this.end(); }
  }

  class LiveReceiver {
    /** play(stream) -> { volume(v), stop() } */
    constructor({ RTC, answer, play, checkMs = 1000 }) { Object.assign(this, { RTC, answer, play, checkMs, pc: null, out: null, unguard: null }); }
    async offer(sdp, volume, k) {
      this.stop();
      let pc;
      try { pc = this.pc = new this.RTC({ iceServers: [] }); } catch { return; }
      const given = named(sdp);
      pc.onconnectionstatechange = () => { if (this.pc === pc && pc.connectionState === 'connected' && !this.unguard) this.unguard = guard(pc, given, this.checkMs, () => { if (this.pc === pc) this.stop(); }); };
      pc.ontrack = e => { if (this.pc !== pc || this.out) return; this.out = this.play(e.streams[0]); this.out.volume(volume); };
      try {
        await pc.setRemoteDescription({ type: 'offer', sdp });
        const a = await pc.createAnswer();
        if (this.pc !== pc) return;
        await pc.setLocalDescription({ type: 'answer', sdp: opusHigh(a.sdp) });
        await gathered(pc);
        if (this.pc === pc) this.answer(pc.localDescription.sdp, k);
      } catch { if (this.pc === pc) this.stop(); }
    }
    volume(v) { if (this.out) this.out.volume(v); }
    stop() { if (this.unguard) this.unguard(); this.unguard = null; const { pc, out } = this; this.pc = this.out = null; if (out) out.stop(); if (pc) pc.close(); }
  }

  const api = { LiveSender, LiveReceiver, opusHigh };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : globalThis);
