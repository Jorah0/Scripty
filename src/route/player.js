/* The receiving end of "Play there": used by the OBS page and by a linked Scripty. It keeps the sounds ready, plays them on time or
   not at all, and reports what it missed. No page, network or audio code here, so the rules can be tested. */
(function (root) {
  'use strict';
  const K = typeof module !== 'undefined' && module.exports ? require('../core/scriptkit.js') : root.ScriptKit;
  const MAX_SOUND = 60 * 1024 * 1024, MAX_ALL = 256 * 1024 * 1024, LATE = 500, MAX_SOUNDS = 500;
  const SOUND_ID = /^[a-z0-9][a-z0-9-]{0,63}$/i;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const num = (v, lo, hi, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def);

  /** The sender's clock, seen from here. The fastest round trip of the last 8 is the most exact; older ones leave, so drift and steps do too. */
  class RouteClock {
    constructor() { this.reset(); }
    reset() { this.all = []; }
    get ready() { return this.all.length > 0; }
    sample(sent, received, theirs) {
      if (![sent, received, theirs].every(Number.isFinite) || received < sent) return;
      this.all.push({ rtt: received - sent, offset: theirs - (sent + received) / 2 });
      if (this.all.length > 8) this.all.shift();
    }
    /** How long ago, in ms, the sender's time `at` was. */
    age(at, now) { const best = this.all.reduce((a, b) => (b.rtt <= a.rtt ? b : a)); return now + best.offset - at; }
  }

  class RoutePlayer {
    /** fetchSound({ id, ver, size }) -> something playAs can play; sound: the engine (sfx.js); report({ ready, missed }). */
    constructor({ now, fetchSound, sound, report, wait = LATE, retryMs = 2000, reportMs = 0 }) {
      Object.assign(this, { now, fetchSound, sound, report, wait, retryMs, reportMs, lives: 0, timer: null });
      this.clock = new RouteClock(); this.held = new Map(); this.missed = []; this.config = { on: false, volume: 1, method: 'there' }; this.last = -1; this.stopped = -1; this.gen = 0; this.told = ''; this.music = null; this.musicN = -1; this.playing = false;
    }
    /** Reports what changed: at most one message per reportMs, and again later when it was not accepted. */
    tell() {
      if (this.timer) return;
      const r = { ready: [...this.held.values()].filter(h => h.sound).length, missed: this.missed.slice(-20) }, s = JSON.stringify(r);
      if (s === this.told) return;
      this.told = s;
      const later = ms => { if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.tell(); }, ms); };
      if (this.reportMs) later(this.reportMs);
      const life = this.lives;
      Promise.resolve(this.report(r)).catch(() => false).then(ok => { if (ok === false && life === this.lives) { this.told = ''; later(this.retryMs); } });
    }
    miss(id) { if (!this.missed.includes(id)) this.missed.push(id); this.tell(); }
    async message(m) {
      if (!m || typeof m !== 'object') return;
      if (m.type === 'config') return this.setConfig(m);
      if (!Number.isSafeInteger(m.n)) return;
      if (m.type === 'stop') { this.stopped = Math.max(this.stopped, m.n); this.missed = []; this.sound.stopReceived(); return this.tell(); }
      if (m.type === 'play') return this.play(m);
      if (m.type === 'music') {
        if (m.n <= this.musicN) return;
        this.musicN = m.n; this.music = m.on === true && typeof m.id === 'string' && SOUND_ID.test(m.id) ? { id: m.id, volume: num(m.volume, 0, 1, 0) } : null;
        return this.tune();
      }
    }
    /** Background music as it should be now. It may start late: when its file has arrived, or after the link was away. */
    tune() {
      const m = this.music, h = m && this.config.on && this.config.method !== 'live' && this.held.get(m.id), want = !!(h && h.sound);
      if (!want && !this.playing) return;
      this.playing = want;
      this.sound.musicAs(want ? { id: m.id, blob: h.sound } : null, want ? m.volume * this.config.volume : 0);
    }
    async setConfig(m) {
      const gen = ++this.gen, life = this.lives, on = m.on === true, method = m.method === 'live' ? 'live' : 'there';
      if (this.config.on && (!on || (method === 'live' && this.config.method !== 'live'))) this.sound.stopReceived();
      this.config = { on, method, volume: num(m.volume, 0, 1, 1) };
      let total = 0;
      const want = new Map();
      for (const s of (Array.isArray(m.sounds) ? m.sounds : []).slice(0, MAX_SOUNDS)) {
        if (!s || typeof s.id !== 'string' || !SOUND_ID.test(s.id) || typeof s.ver !== 'string' || !Number.isSafeInteger(s.size) || s.size < 1 || s.size > MAX_SOUND || total + s.size > MAX_ALL) continue;
        total += s.size; want.set(s.id, { id: s.id, ver: s.ver, size: s.size });
      }
      for (const [id, h] of this.held) if (!want.has(id) || want.get(id).ver !== h.ver) this.held.delete(id);
      for (const s of want.values()) if (!this.held.has(s.id)) this.held.set(s.id, { ver: s.ver, sound: null });
      this.tell(); this.tune();
      const open = s => { const h = this.held.get(s.id); return h && !h.sound && h.ver === s.ver ? h : null; };
      for (let left = [...want.values()]; ;) { // in rounds: one that keeps failing must not hold up the ones after it
        for (const s of left) {
          const h = open(s);
          if (!h) continue;
          try { h.getting = h.getting || this.fetchSound(s); h.sound = await h.getting; h.failed = false; } catch { h.failed = true; h.getting = null; }
          if (life !== this.lives) return; // the sender is gone: nobody to report to. A new connection sends its own list.
          this.tell(); this.tune();
          if (this.gen !== gen) return; // a newer list goes on with the rest
        }
        left = left.filter(open);
        if (!left.length) return;
        await sleep(this.retryMs);
        if (this.gen !== gen || life !== this.lives) return;
      }
    }
    async play(m) {
      if (m.n <= this.last || m.n <= this.stopped) return;
      this.last = m.n;
      if (!this.config.on || this.config.method === 'live' || typeof m.id !== 'string' || !SOUND_ID.test(m.id) || !Number.isFinite(m.at)) return;
      const v = m.v && typeof m.v === 'object' ? m.v : {}, volume = num(m.volume, 0, 1, 0) * this.config.volume, t0 = this.now();
      let target;
      if (m.file) target = { id: m.id, level: num(m.level, 0, 4, 1) };
      else if (m.layers) { try { target = { id: m.id, recipe: { layers: K.sanitizeRecipe({ layers: m.layers }).layers } }; } catch { return; } }
      else if (this.sound.has(m.id)) target = { id: m.id };
      else return;
      if (!this.clock.ready || this.clock.age(m.at, t0) > LATE) return this.miss(m.id);
      if (m.file) {
        if (m.file && typeof m.ver === 'string' && this.held.has(m.id) && this.held.get(m.id).ver !== m.ver) return this.miss(m.id);
        const life = this.lives;
        for (const until = Date.now() + this.wait; ; await sleep(5)) { // it may be arriving right now
          if (life !== this.lives) return; // the sender went away meanwhile: nobody could stop it
          const h = this.held.get(m.id);
          if (h && h.sound) { target.blob = h.sound; break; }
          if (!h || h.failed || Date.now() >= until) return this.miss(m.id);
        }
        if (m.n <= this.stopped || !this.config.on) return;
      }
      return this.sound.playAs(target, num(m.max, 0, 3600, 0), { pitch: num(v.pitch, 0.25, 4, 1), gain: num(v.gain, 0, 4, 1), offset: num(v.offset, 0, 1, 0) }, volume);
    }
    /** The sender is gone: nothing may keep playing that nobody can stop. A new connection counts from the start. */
    lost() { this.lives++; clearTimeout(this.timer); this.timer = null; this.sound.stopReceived(); this.music = null; this.musicN = -1; this.tune(); this.clock.reset(); this.last = this.stopped = -1; this.told = ''; this.missed = []; }
  }

  const api = { RouteClock, RoutePlayer, SOUND_ID, MAX_SOUND, MAX_ALL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : globalThis);
