/* Online sound clips: find, rank, signal-test and safely download real recordings for a cue.
   Source: Openverse (no key) limited to Freesound recordings that are CC0 / public domain / CC BY.
   Shared by main (search, download), renderer (window.Clips: rank, stats, verdict) and tests. */
(function (root) {
  'use strict';
  const API = 'https://api.openverse.org/v1/audio/';
  const HOST = 'cdn.freesound.org'; // the only place audio is ever downloaded from
  const MAX_BYTES = 12 * 1024 * 1024, MAX_SECONDS = 180, ENOUGH = 8;
  const GOOD = 65; // how well a clip must match, whatever its recording quality, to be picked without asking

  // ---------- words ----------
  const tokens = s => String(s || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  /** Crude stem so crinkling/crinkle, tapping/tap and brushes/brush count as the same word. */
  function stem(w) {
    const s = w.replace(/(ing|ed|es|s)$/, '');
    return (s.length < 3 ? w : s).replace(/(.)\1$/, '$1').replace(/e$/, '');
  }
  const FILLER = new Set(('a an the of on in at to and or with from for by into over under as is it its his her their your my some very softly soft gently gentle quietly quiet slowly slow ' +
    'loudly loud lightly light faint faintly distant nearby sound sounds effect sfx fades fade fading begins starts stops again continues briefly').split(' '));
  const AMBIENCE = new Set('rain ocean sea wave wind storm thunderstorm forest fire fireplace campfire crowd ambience ambient atmosphere room stream river water night cricket bird cafe traffic engine hum drone background'.split(' ').map(stem));
  const OFF_TOPIC = new Set('music loop song beat melody remix voice vocal speech spoken talking singing lyrics podcast synth 8bit chiptune'.split(' ').map(stem));
  const SOFT = /\b(soft|gentl|quiet|light|faint|whisper|sooth|calm|delicate|slow)/i;
  const HARSH = new Set('hard loud angry heavy harsh slam bang smash crash urgent urgency scream aggressive explosion'.split(' ').map(stem));
  function contentWords(label) {
    const all = [...new Set(tokens(label))], kept = all.filter(w => !FILLER.has(w));
    return (kept.length ? kept : all).slice(0, 8);
  }
  /** Search phrases from exact to broad. Rebuilt from words, so operators typed in a cue never reach the API. */
  function queries(label) {
    const w = contentWords(label);
    if (!w.length) return [];
    return [...new Set([w.join(' '), w.slice(0, 2).join(' '), w.join('|')])];
  }

  // ---------- results ----------
  const link = u => { try { const x = new URL(u); return x.protocol === 'https:' && /^(www\.)?(freesound|creativecommons)\.org$/.test(x.hostname) ? x.href : ''; } catch { return ''; } };
  function allowed(u) {
    try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === HOST && !x.port && !x.username && !x.password; } catch { return false; }
  }
  const text = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  function parseResults(json) {
    const seen = new Set(), out = [];
    for (const r of Array.isArray(json && json.results) ? json.results : []) {
      if (!r || !/^[0-9a-f-]{36}$/.test(r.id) || seen.has(r.id) || !allowed(r.url) || r.filetype !== 'mp3' || r.mature) continue;
      if (!['cc0', 'pdm', 'by'].includes(r.license)) continue;
      const seconds = Number(r.duration) / 1000, title = text(r.title, 120);
      if (!title || !(seconds > 0 && seconds <= MAX_SECONDS)) continue;
      seen.add(r.id);
      out.push({ id: r.id, title, url: r.url, seconds, creator: text(r.creator, 80) || 'Unknown', license: r.license, credit: text(r.attribution, 400),
        licenseName: r.license === 'by' ? 'CC BY ' + text(r.license_version, 5) : r.license === 'cc0' ? 'CC0' : 'Public domain',
        licenseUrl: link(r.license_url), page: link(r.foreign_landing_url),
        tags: (Array.isArray(r.tags) ? r.tags : []).slice(0, 40).map(t => text(t && t.name, 40).toLowerCase()).filter(Boolean) });
    }
    return out;
  }

  // ---------- ranking ----------
  function score(label, words, kind, c) {
    const title = new Set(tokens(c.title).map(stem)), tags = new Set(c.tags.flatMap(tokens).map(stem));
    const want = words.map(stem);
    let s = 60 * want.reduce((n, w) => n + (title.has(w) ? 1 : tags.has(w) ? 0.7 : 0), 0) / (want.length || 1);
    const steady = kind === 'music' || want.some(w => AMBIENCE.has(w)), [lo, hi] = steady ? [15, 180] : [0.2, 10];
    s += 15 * Math.min(1, c.seconds < lo ? c.seconds / lo : hi / c.seconds); // full marks inside the range, less the further outside
    if (kind !== 'music' && !want.some(w => OFF_TOPIC.has(w)) && [...title, ...tags].some(t => OFF_TOPIC.has(t))) s -= 20;
    if (SOFT.test(label) && [...title, ...tags].some(t => HARSH.has(t))) s -= 25;
    if (c.license !== 'by') s += 5;
    if (c.error) s -= 100;
    else if (c.stats) s -= verdict(c.stats).penalty;
    return Math.round(s);
  }
  /** Best first. Uses the measurements of clips that have been tested. */
  function rank(label, kind, list) {
    const words = contentWords(label);
    const steady = kind === 'music' || words.some(w => AMBIENCE.has(stem(w)));
    return list.map(c => { const match = score(label, words, kind, c), q = c.stats ? quality(c.stats, steady) : 0; return { ...c, match, quality: q, score: match + q }; }).sort((a, b) => b.score - a.score);
  }

  // ---------- signal test ----------
  const db = x => (x > 1e-6 ? 20 * Math.log10(x) : -120);
  /** Measure one channel in 10 ms windows: loudness of the audible part, its length, share of clipped samples. */
  function stats(samples, rate) {
    const win = Math.max(1, Math.round(rate / 100)), rms = [];
    let clipped = 0;
    for (let i = 0; i < samples.length; i += win) {
      let sum = 0; const n = Math.min(win, samples.length - i);
      for (let k = i; k < i + n; k++) { const x = samples[k]; sum += x * x; if (x >= 0.999 || x <= -0.999) clipped++; }
      rms.push(Math.sqrt(sum / n));
    }
    const floor = Math.max(1e-3, rms.reduce((a, b) => Math.max(a, b), 0) / 100); // audible = within 40 dB of the loudest moment, and above -60 dBFS
    const on = rms.map((x, i) => (x >= floor ? i : -1)).filter(i => i >= 0);
    if (!on.length) return { rmsDb: -120, seconds: 0, clipped: 0 };
    const first = on[0], last = on[on.length - 1], rmsDb = db(Math.sqrt(on.reduce((s, i) => s + rms[i] * rms[i], 0) / on.length));
    return { rmsDb, snr: rmsDb - db([...rms].sort((a, b) => a - b)[Math.floor(rms.length / 10)]), seconds: Math.min(samples.length / rate, (last + 1) * win / rate) - first * win / rate, clipped: clipped / samples.length };
  }
  /** How good the recording itself is, 0-10: bandwidth, and how far the sound stands above the background. Steady ambience has no background to compare with. */
  function quality(s, steady) { return 1.5 * [6000, 9000, 12000, 15000].filter(hz => s.air >= hz).length + (steady || s.snr > 50 ? 4 : s.snr > 35 ? 2 : 0); }
  /** What the measurements mean: problems to show and score penalty. (Level and silence are fixed when the WAV is made.) */
  function verdict(s) {
    const problems = [];
    let penalty = 0;
    if (!s.seconds) { problems.push('Silent'); penalty += 100; }
    else {
      if (s.clipped > 0.0005) { problems.push('Distorted'); penalty += 20; }
      if (s.rmsDb < -48) { problems.push('Very quiet'); penalty += 15; }
    }
    return { problems, penalty };
  }

  /** A made take is held to more than a found clip: the measured problems that keep it out of "keep all that passed". */
  function takeProblems(s) {
    const p = verdict(s).problems;
    if (s.seconds && s.seconds < 0.1) p.push('Almost nothing to hear');
    if (s.seconds && s.air < 9000) p.push('Muffled');
    return p;
  }

  // ---------- network (main process only) ----------
  async function search(label, kind, o, fetchFn) {
    const out = new Map();
    for (const q of queries(label)) {
      const u = new URL(API);
      u.search = new URLSearchParams({ q, license: o && o.noCredit ? 'cc0,pdm' : 'cc0,pdm,by', source: 'freesound', mature: 'false', page_size: '20' });
      let res, json;
      try {
        try { res = await fetchFn(u.href, { signal: AbortSignal.timeout(15000) }); } catch { throw new Error('Could not reach the sound library. Check your internet connection.'); }
        if (res.status === 429) throw new Error('The sound library is busy (too many searches). Try again in a minute.');
        if (!res.ok) throw new Error('The sound library answered with an error (' + res.status + '). Try again later.');
        try { json = await res.json(); } catch { throw new Error('The sound library sent an answer Scripty could not read.'); }
      } catch (e) { if (out.size) break; throw e; } // a broader search that fails does not take away what a closer one found
      for (const c of parseResults(json)) if (!out.has(c.id)) out.set(c.id, c);
      if (out.size >= ENOUGH) break;
    }
    return rank(label, kind, [...out.values()]);
  }
  /** Fetch one clip. Every hop must be the trusted host: an answer can never point this at the local network. */
  async function download(url, fetchFn, max, limits) {
    max = max || MAX_BYTES;
    // Freesound sends about 80 KB a second, so long recordings are slow but fine. Give up on silence, not on slowness.
    const { idle, total } = { idle: 15000, total: 120000, ...limits }, ctrl = new AbortController(), began = Date.now();
    const moving = p => {
      let t;
      const left = total - (Date.now() - began), ms = Math.max(0, Math.min(idle, left));
      return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => { no(new Error(left <= idle ? 'The clip took too long to download.' : 'The sound library stopped sending this clip.')); ctrl.abort(); }, ms); })]).finally(() => clearTimeout(t));
    };
    for (let hop = 0; hop < 4; hop++) {
      if (!allowed(url)) throw new Error('This clip address is not allowed.');
      const res = await moving(fetchFn(url, { redirect: 'manual', signal: ctrl.signal }));
      const drop = () => { if (res.body) res.body.cancel().catch(() => {}); };
      if (res.status >= 300 && res.status < 400) { drop(); url = new URL(res.headers.get('location') || '', url).href; continue; }
      if (!res.ok) drop();
      if (!res.ok) throw new Error('The clip could not be downloaded (' + res.status + ').');
      const parts = [];
      let size = 0;
      const reader = res.body && res.body.getReader();
      for (let r; reader && !(r = await moving(reader.read())).done;) {
        size += r.value.length;
        if (size > max) { ctrl.abort(); reader.cancel().catch(() => {}); throw new Error('This clip is too large.'); }
        parts.push(r.value);
      }
      const buf = Buffer.concat(parts);
      if (!(buf.subarray(0, 3).toString('latin1') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0))) throw new Error('The download is not an MP3 file.');
      return buf;
    }
    throw new Error('Too many redirects.');
  }

  const Clips = { GOOD, queries, contentWords, parseResults, rank, stats, quality, verdict, takeProblems, search, download };
  if (typeof module !== 'undefined' && module.exports) module.exports = Clips;
  else root.Clips = Clips;
})(typeof window !== 'undefined' ? window : globalThis);
