/* The receiving side of a link between two Scriptys. Main makes every connection: the window only ever knows a link's id and name.
   Everything that arrives is rebuilt field by field; sounds stay in memory and must be WAVs. */
'use strict';
const http = require('http');
const https = require('https');
const dgram = require('dgram');
const os = require('os');
const crypto = require('crypto');
const H = require('./handshake.js');
const W = require('./wav.js');
const { cleanEvent, isPrivate, rewriteSdp, peerAddresses, FIND_PORT } = require('./routing.js');
const { SOUND_ID, MAX_SOUND, MAX_ALL } = require('../route/player.js');

const MAX_LINKS = 4, MAX_LINE = 1024 * 1024, COMMANDS = ['next-sound', 'replay-sound', 'stop-sounds'];
const num = (v, lo, hi, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def);
const name = v => (typeof v === 'string' ? v : '').replace(/[^\p{L}\p{N} .,'()_-]/gu, '').trim().slice(0, 40);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const okPort = p => Number.isInteger(p) && p >= 1 && p <= 65535;

/** An address copied on the other PC. Only this network's addresses, exactly in this form. */
function parseLink(text) {
  const m = /^\s*scripty-link:(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})\s*$/.exec(String(text == null ? '' : text)), port = m && Number(m[2]);
  if (!m || /\n\S/.test(String(text).trim()) || !isPrivate(m[1])) return null;
  return m[1].startsWith('127.') || (port >= 1024 && port <= 65535) ? { address: m[1], port } : null;
}
/** Every address of this network that reaches all its machines. */
function broadcasts() {
  const out = new Set(['255.255.255.255']);
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
    if (a.family !== 'IPv4' || a.internal || !isPrivate(a.address)) continue;
    const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
    out.add(ip.map((x, i) => (x & mask[i]) | (~mask[i] & 255)).join('.'));
  }
  return [...out];
}

/** A link's own connection: encrypted, and only to a machine that has its key. */
const secure = l => ({ ...H.TLS, agent: false, pskCallback: () => ({ psk: H.psk(l.key), identity: l.id }), checkServerIdentity: () => undefined });
/** One request to a machine of this network, inside the link's connection when there is one. Never follows a redirect, never reads more than it was told to expect. */
function ask({ address, port }, { method = 'GET', path, as, body, max = 65536, ms = 5000, idle, during }) {
  return new Promise((resolve, reject) => {
    if (!isPrivate(address) || !okPort(port)) return reject(new Error('Not an address of this network.'));
    const data = body ? JSON.stringify(body) : null;
    const q = (as ? https : http).request({ ...(as ? secure(as) : { agent: false }), host: address, port, path, method, headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } }, res => {
      const c = []; let n = 0;
      res.on('data', d => { n += d.length; if (n > max) { q.destroy(new Error('The other PC sent too much.')); } else c.push(d); });
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(c) }));
      res.on('error', reject);
    });
    const t = setTimeout(() => q.destroy(new Error('The other PC did not answer.')), ms);
    if (idle) q.setTimeout(idle, () => q.destroy(new Error('The other PC stopped sending.')));
    q.on('close', () => clearTimeout(t));
    q.on('error', e => reject(/^The other PC /.test(e.message) ? e : new Error('The other PC could not be reached.'))); // the system's own words hold its address
    if (during) { during.add(q); q.on('close', () => during.delete(q)); }
    q.end(data);
  });
}
async function askJSON(at, o) {
  const r = await ask(at, o);
  let v = null;
  try { v = JSON.parse(r.body.toString('utf8')); } catch { /* not ours */ }
  return { status: r.status, body: v && typeof v === 'object' ? v : {} };
}

/** A message from the other PC, rebuilt. null: not one of ours. */
function cleanMessage(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.type === 'config') {
    let total = 0;
    const sounds = (Array.isArray(m.sounds) ? m.sounds : []).slice(0, 500).filter(s => s && typeof s === 'object' && typeof s.id === 'string' && SOUND_ID.test(s.id) && typeof s.ver === 'string' && s.ver.length <= 60 &&
      Number.isSafeInteger(s.size) && s.size > 0 && s.size <= MAX_SOUND && (total += s.size) <= MAX_ALL).map(s => ({ id: s.id, ver: s.ver, size: s.size }));
    return { type: 'config', on: m.on === true, volume: num(m.volume, 0, 1, 1), method: m.method === 'live' ? 'live' : 'there', sounds };
  }
  if (m.type === 'replaced') return { type: 'replaced' };
  if (m.type === 'signal') return typeof m.sdp === 'string' && Number.isSafeInteger(m.k) ? { type: 'signal', sdp: m.sdp, k: m.k } : null;
  if (m.type === 'wake') return Number.isSafeInteger(m.n) ? { type: 'wake', n: m.n } : null;
  const e = cleanEvent(m);
  if (!e || e.type === 'stop') return e;
  return Number.isFinite(m.at) ? { ...e, at: m.at, ...(typeof m.ver === 'string' && m.ver.length <= 60 ? { ver: m.ver } : {}) } : null;
}

function createRouteLink({ load, save, encrypt, decrypt, onEvent = () => {}, onStatus = () => {}, onSearch = () => {}, pcName = os.hostname(), findPort = FIND_PORT, targets = broadcasts, findMs = 1500, retryMs = 2000, silenceMs = 4500, idleMs = 10000 }) {
  const links = new Map(), found = new Map();
  let stopped = false;
  const locked = []; // links that cannot be used now: kept as they are
  for (const l of Array.isArray(load()) ? load() : []) {
    if (!l || typeof l !== 'object' || typeof l.id !== 'string' || !SOUND_ID.test(l.id) || !isPrivate(l.address) || !okPort(l.port) || !l.key) continue;
    if (links.size >= MAX_LINKS) { locked.push(l); continue; }
    let key = ''; try { key = decrypt(l.key); } catch { /* made on another PC or account: cannot be used here */ }
    if (!key) locked.push(l);
    else links.set(l.id, { id: l.id, name: name(l.name) || 'Scripty', address: l.address, port: l.port, key, stored: l.key, volume: num(l.volume, 0, 1, 1) });
  }
  const store = () => save([...links.values()].filter(l => l.stored).map(l => ({ id: l.id, name: l.name, address: l.address, port: l.port, key: l.stored, volume: l.volume })).concat(locked));
  const link = id => { const l = links.get(id); if (!l) throw new Error('That link no longer exists.'); return l; };
  const at = l => ({ address: l.address, port: l.port });

  /** Ask the network. id: only the PC that knows this link answers. */
  function search(id) {
    return new Promise(resolve => {
      const s = dgram.createSocket('udp4'), n = H.nonce(), got = [];
      onSearch(n);
      const end = () => { try { s.close(); } catch { /* closed */ } resolve(got); };
      s.on('error', end);
      s.on('message', (b, from) => {
        let m = null; try { m = b.length <= 500 ? JSON.parse(b.toString('utf8')) : null; } catch { return; }
        if (!m || m.scripty !== 1 || m.find !== n || !(okPort(m.port) || okPort(m.link)) || !isPrivate(from.address) || got.length >= 20 || got.filter(x => x.address === from.address).length >= 3 || got.some(x => x.address === from.address && x.port === m.port && x.link === m.link)) return;
        got.push({ address: from.address, port: m.port, link: m.link, name: name(m.name) || 'Scripty' });
      });
      s.bind(0, () => {
        try { s.setBroadcast(true); } catch { /* then the direct targets only */ }
        const msg = JSON.stringify({ scripty: 1, find: n, ...(id ? { id } : {}) });
        for (const t of targets()) s.send(msg, findPort, t, () => {});
        setTimeout(end, findMs);
      });
    });
  }
  const remember = x => { const id = 'found-' + crypto.randomUUID(); found.set(id, x); while (found.size > 100) found.delete(found.keys().next().value); return { id, name: x.name }; };

  /** One connection, until it ends. The handshake proves both sides and encrypts everything; where: an address to try. */
  function listen(l, where) {
    return new Promise(resolve => {
      let q, was = false, heard = Date.now(), buf = '', lists = { t: 0, n: 0 }, all = { t: 0, n: 0, bytes: 0, signals: 0 };
      try { q = l.req = https.get({ ...secure(l), host: where.address, port: where.port, path: '/api/route/events' }); } catch { return resolve(false); }
      const watch = setInterval(() => { if (Date.now() - heard > silenceMs) q.destroy(); }, Math.min(500, silenceMs / 4));
      q.on('error', e => { if (!was && e.code === 'EPROTO') l.refused = true; });
      q.on('close', () => { clearInterval(watch); if (l.req === q) l.req = null; for (const r of l.loads || []) r.destroy(); if (was) { l.online = false; onEvent(l.id, { type: 'lost' }); } resolve(was); });
      q.on('response', res => {
        if (res.statusCode !== 200) return q.destroy();
        was = l.online = true; l.refused = false;
        if (l.address !== where.address || l.port !== where.port) { l.address = where.address; l.port = where.port; store(); }
        onStatus();
        res.setEncoding('utf8');
        res.on('error', () => {});
        res.on('data', d => {
          heard = Date.now(); if (heard - all.t >= 1000) all = { t: heard, n: 0, bytes: 0, signals: 0 };
          if ((all.bytes += d.length) > 4 * MAX_LINE) return q.destroy();
          buf += d;
          const lines = buf.split('\n'); buf = lines.pop();
          if (buf.length > MAX_LINE || lines.some(x => x.length > MAX_LINE)) return q.destroy();
          for (const t of lines) if (t) {
            if (++all.n > 200) return q.destroy(); // no reading plays 200 sounds a second. Counted before anything is made of it.
            let m = null; try { m = cleanMessage(JSON.parse(t)); } catch { continue; }
            if (!m) continue;
            if (m.type === 'config') { const now = Date.now(); if (now - lists.t >= 1000) lists = { t: now, n: 0 }; if (++lists.n > 20) return q.destroy(); l.sounds = m.sounds; }
            if (m.type === 'signal') { if (++all.signals > 5) return q.destroy(); m.sdp = rewriteSdp(m.sdp, peerAddresses(where.address)); if (!m.sdp) continue; }
            if (m.type !== 'replaced') onEvent(l.id, m);
          }
        });
        res.on('end', () => q.destroy());
      });
    });
  }
  async function run(l) {
    if (l.running) return;
    l.running = true;
    for (let fails = 0; !l.over && !stopped;) {
      const was = await listen(l, at(l));
      onStatus();
      if (l.over || stopped) break;
      fails = was ? 0 : fails + 1;
      await sleep(Math.min(retryMs * Math.max(1, fails), retryMs * 8));
      if (fails % 2 === 1 && !l.over && !stopped) for (const x of await search(l.id)) { // it may have a new address: only the PC with the key can answer there
        if (l.over || stopped || !okPort(x.link) || (x.address === l.address && x.link === l.port)) continue;
        if (await listen(l, { address: x.address, port: x.link })) break;
      }
    }
    l.running = false;
  }
  const drop = l => { l.over = true; l.online = l.online && !!l.req; for (const r of l.loads || []) r.destroy(); if (l.req) l.req.destroy(); };

  return {
    /** Also after the window reloaded: it needs the list of sounds again. */
    start() { for (const l of links.values()) { if (l.req) l.req.destroy(); else run(l); } },
    stop() { stopped = true; for (const l of links.values()) drop(l); },
    async find() { found.clear(); return (await search()).map(remember); },
    /** Text the user copied on the other PC (main reads the clipboard itself). */
    paste(text) { const a = parseLink(text); if (!a) throw new Error('There is no Scripty link on the clipboard. Copy it on the other PC first.'); return remember({ ...a, name: 'The PC whose address you copied' }); },
    async pair(foundId, typed) {
      const where = found.get(foundId), code = H.cleanCode(typed);
      if (!where) throw new Error('Search again.');
      if (!code) throw new Error('That is not a complete code: ten letters and digits.');
      if (links.size >= MAX_LINKS) throw new Error('There are already ' + MAX_LINKS + ' links.');
      const c = H.nonce(), a = await askJSON(where, { method: 'POST', path: '/api/route/pair/start', body: { c } });
      if (a.status === 404) throw new Error('The other PC is not waiting for a link. Press “Let another Scripty connect” there.');
      if (a.status !== 200 || !H.isNonce(a.body.s) || typeof a.body.id !== 'string') throw new Error('The other PC did not answer as Scripty does.');
      const k = await H.keys(code, c, a.body.s);
      const b = await askJSON(where, { method: 'POST', path: '/api/route/pair/finish', body: { id: a.body.id, proof: H.proof(k.mac, 'client'), name: name(pcName) } });
      if (b.status === 503) throw new Error('The other PC cannot open its port for links. Its Routing page says which one to change.');
      if (b.status === 403) throw new Error('That code is not right.');
      if (b.status !== 200 || !H.same(b.body.proof, H.proof(k.mac, 'server'))) throw new Error('The other PC could not prove it knows the code, so nothing was linked.');
      let got = null; try { got = H.open(k.enc, b.body.box); } catch { /* not sealed by it */ }
      if (!got || typeof got.key !== 'string' || !/^[\w-]{43}$/.test(got.key) || typeof got.id !== 'string' || !SOUND_ID.test(got.id) || !okPort(got.link) || links.has(got.id) || locked.some(x => x.id === got.id)) throw new Error('The other PC could not prove it knows the code, so nothing was linked.');
      const l = { id: got.id, name: name(got.name) || where.name, address: where.address, port: got.link, key: got.key, stored: encrypt(got.key) || null, volume: 1 };
      links.set(l.id, l); found.delete(foundId); store(); run(l); onStatus();
      return l.id;
    },
    disconnect(id) {
      const i = locked.findIndex(x => x.id === id);
      if (i >= 0) { locked.splice(i, 1); store(); onStatus(); return; }
      const l = link(id); drop(l); links.delete(id); store(); onStatus(); },
    setVolume(id, v) { link(id).volume = num(v, 0, 1, 1); store(); },
    /** A sound the other PC announced: exactly as long as it said, a WAV, in memory only. */
    sound(id, soundId, ver) {
      const l = links.get(id); // one at a time for each link, so a slow PC holds up nobody else
      if (!l) return Promise.reject(new Error('That link no longer exists.'));
      if ((l.waiting = l.waiting || 0) >= 600) return Promise.reject(new Error('Too many sounds at once.'));
      l.waiting++;
      const run = (l.loading || Promise.resolve()).then(() => this.fetchSound(id, soundId, ver)); l.loading = run.catch(() => {}).then(() => { l.waiting--; }); return run;
    }, // one at a time, whatever the other PC announces
    async fetchSound(id, soundId, ver) {
      const l = link(id), s = (l.sounds || []).find(x => x.id === soundId);
      if (!s || !l.online || (ver !== undefined && ver !== s.ver)) throw new Error('Not available.');
      // The limit grows with the file (32 KB/s is enough): a fixed one would cut a long track off on a slow link every time. idle ends one that stalls.
      const r = await ask(at(l), { path: '/api/route/sound/' + s.id, as: l, max: s.size, ms: 120000 + s.size / 32, idle: idleMs, during: (l.loads = l.loads || new Set()) });
      if (!l.online || links.get(id) !== l || r.status !== 200 || r.body.length !== s.size) throw new Error('Not available.');
      W.check(r.body);
      return r.body;
    },
    async time(id) { const l = link(id); if (!l.online) throw new Error('Offline.'); const r = await askJSON(at(l), { path: '/api/route/time', as: l, ms: 3000 }); if (r.status !== 200 || !Number.isFinite(r.body.t)) throw new Error('Offline.'); return r.body.t; },
    async report(id, r) { const l = link(id); if (!l.online) return false; return (await ask(at(l), { method: 'POST', path: '/api/route/status', as: l, body: { ready: num(r && r.ready, 0, 500, 0), missed: (r && Array.isArray(r.missed) ? r.missed : []).filter(x => typeof x === 'string' && SOUND_ID.test(x)).slice(0, 20) } })).status === 204; },
    async signal(id, sdp, k) { const l = link(id), t = rewriteSdp(sdp, l.req && l.req.socket ? peerAddresses(l.req.socket.localAddress) : []); if (!t || !l.online) throw new Error('Not available.'); await ask(at(l), { method: 'POST', path: '/api/route/signal', as: l, body: { sdp: t, k: Number.isSafeInteger(k) ? k : 0 } }); },
    async command(id, type) {
      const l = link(id);
      if (!COMMANDS.includes(type)) throw new Error('Unknown command.');
      if (!l.online) throw new Error(l.name + ' is offline.');
      const r = await ask(at(l), { method: 'POST', path: '/api/route/command', as: l, body: { type }, ms: 3000 });
      if (r.status === 403) throw new Error(l.name + ' has “its keys work here” turned off for this PC.');
      if (r.status !== 204) throw new Error(l.name + ' did not accept it.');
    },
    status() { return { links: [...links.values()].map(l => ({ id: l.id, name: l.name, online: !!l.online, refused: !!l.refused && !l.online, kept: !!l.stored, volume: l.volume })).concat(locked.map(l => ({ id: l.id, name: name(l.name) || 'Scripty', unavailable: true, online: false, refused: false, kept: true, volume: 1 }))) }; },
  };
}

module.exports = { createRouteLink, parseLink, cleanMessage };
