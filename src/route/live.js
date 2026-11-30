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

  class LiveSender {
    constructor({ RTC, stream, send, onState = () => {}, connectMs = 10000, retryMs = 30000 }) { Object.assign(this, { RTC, stream, send, onState, connectMs, retryMs, pc: null, timer: null, over: false }); }
    async start() {
      if (this.over) return;
      let pc = null;
      const k = this.k = (this.k || 0) + 1;
      this.given = null;
      this.onState('connecting');
      const fail = () => { if (this.pc !== pc) return; this.end(); if (this.over) return; this.onState('failed'); this.timer = setTimeout(() => this.start(), this.retryMs); };
      try { pc = this.pc = new this.RTC({ iceServers: [] }); } catch { return fail(); }
      this.timer = setTimeout(fail, this.connectMs);
      pc.onconnectionstatechange = () => { if (this.pc !== pc) return; if (pc.connectionState === 'connected') { clearTimeout(this.timer); this.onState('on'); this.proper(pc).then(ok => { if (!ok) fail(); }); } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') fail(); };
      try {
        pc.addTrack(this.stream.getAudioTracks()[0], this.stream);
        const o = await pc.createOffer();
        if (this.pc !== pc) return;
        await pc.setLocalDescription({ type: 'offer', sdp: opusHigh(o.sdp) });
        await gathered(pc);
        if (this.pc === pc) this.send(pc.localDescription.sdp, k);
      } catch { fail(); }
    }
    /** Is it connected to an address main let through? ICE also accepts a peer from an address nobody named: that ends here. */
    async proper(pc) {
      if (!pc.getStats || !this.given) return true;
      try {
        const all = [...(await pc.getStats()).values()], t = all.find(x => x.type === 'transport' && x.selectedCandidatePairId), p = all.find(x => x.id === (t && t.selectedCandidatePairId)), r = p && all.find(x => x.id === p.remoteCandidateId);
        return !r || this.given.includes(r.address);
      } catch { return true; }
    }
    async answer(sdp, k) {
      const pc = this.pc;
      if (!pc || k !== this.k || pc.signalingState !== 'have-local-offer') return; // late, repeated, or for a connection that is gone
      const given = [...String(sdp).matchAll(/a=candidate:\S+ \d udp \d+ (\S+)/gi)].map(m => m[1]);
      this.given = given.length ? given : null;
      try { await pc.setRemoteDescription({ type: 'answer', sdp }); } catch { /* not an answer to this: the time limit ends it */ }
    }
    end() { clearTimeout(this.timer); const pc = this.pc; this.pc = null; if (pc) { pc.onconnectionstatechange = null; pc.close(); } }
    stop() { this.over = true; this.end(); }
  }

  class LiveReceiver {
    /** play(stream) -> { volume(v), stop() } */
    constructor({ RTC, answer, play }) { Object.assign(this, { RTC, answer, play, pc: null, out: null }); }
    async offer(sdp, volume, k) {
      this.stop();
      let pc;
      try { pc = this.pc = new this.RTC({ iceServers: [] }); } catch { return; }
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
    stop() { const { pc, out } = this; this.pc = this.out = null; if (out) out.stop(); if (pc) pc.close(); }
  }

  const api = { LiveSender, LiveReceiver, opusHigh };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : globalThis);
