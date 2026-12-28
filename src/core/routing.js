/* Sound routing: the server that OBS (a Browser Source) and linked Scriptys connect to. Separate from Remote Link on purpose: a routing key
   must never be worth anything there, not even to an older version of this app. Pure Node, no dependencies. Runs in the main process. */
'use strict';
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { pipeline } = require('stream');
const dgram = require('dgram');
const os = require('os');
const H = require('./handshake.js');
const K = require('./scriptkit.js');
const W = require('./wav.js');
const { lanNets, HOST_OK, sha, send, readJSON } = require('./remote.js');
const { SOUND_ID, MAX_SOUND, MAX_ALL } = require('../route/player.js');

const PORT = 47831, FIND_PORT = 47832, MAX_ROWS = 8, MAX_SOUNDS = 500, PAIR_MS = 10 * 60 * 1000, PAIR_TRIES = 5;
const COMMANDS = new Set(['next-sound', 'replay-sound', 'stop-sounds']); // all that another Scripty may press
const STATIC = {
  '/route/': ['route/index.html', 'text/html; charset=utf-8'],
  '/route/route.js': ['route/route.js', 'text/javascript; charset=utf-8'],
  '/route/player.js': ['route/player.js', 'text/javascript; charset=utf-8'],
  '/scriptkit.js': ['core/scriptkit.js', 'text/javascript; charset=utf-8'],
  '/route/live.js': ['route/live.js', 'text/javascript; charset=utf-8'],
  '/sfx.js': ['sfx.js', 'text/javascript; charset=utf-8'],
};
const CSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; media-src blob:";
const num = (v, lo, hi, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def);
const name = v => (typeof v === 'string' ? v : '').replace(/[^\p{L}\p{N} .,'()_-]/gu, '').trim().slice(0, 40);

/** This PC, the local network, or Tailscale. Nothing on the internet is ever contacted or answered. */
function isPrivate(a) {
  a = String(a == null ? '' : a).replace(/^::ffff:/i, '');
  if (a === '::1') return true;
  if (!net.isIPv4(a) || /(^|\.)0\d/.test(a)) return false;
  const [x, y] = a.split('.').map(Number);
  return x === 10 || x === 127 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254) || (x === 100 && y >= 64 && y <= 127);
}

const isLoopback = a => /^(::1|(::ffff:)?127\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.test(String(a));

const bare = a => String(a == null ? '' : a).replace(/^::ffff:/i, '');
const ownAddresses = () => Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal && isPrivate(a.address)).map(a => a.address);
/** The addresses a peer may name: the one it is connected from, or, on this very PC, the ones this PC has (a connection cannot use 127.0.0.1). */
const peerAddresses = a => (isLoopback(bare(a)) ? ownAddresses() : [bare(a)]);
/** A WebRTC description with only these addresses left in it, so it can make nobody contact anything else. '' when it is not one plain audio description. */
function rewriteSdp(text, addresses) {
  const ok = (Array.isArray(addresses) ? addresses : []).filter(a => net.isIPv4(String(a)) && isPrivate(a));
  if (typeof text !== 'string' || text.length > 32768 || !ok.length) return '';
  const lines = text.split(/\r?\n/).filter(Boolean), out = [];
  if (lines[0] !== 'v=0' || lines.length > 500 || lines.filter(l => l.startsWith('m=')).length !== 1 || !lines.some(l => /^m=audio \d+ UDP\/TLS\/RTP\/SAVPF [\d ]+$/.test(l))) return '';
  let n = 0;
  for (const l of lines) {
    if (l.length > 1000 || !/^[a-z]=[\x20-\x7e]*$/.test(l)) return '';
    if (l.startsWith('a=candidate')) {
      const f = /^a=candidate:([\w+/]{1,32}) (\d) udp (\d{1,10}) (\S+) (\d{1,5}) typ host/i.exec(l), port = f && Number(f[5]), at = f && (ok.includes(f[4]) ? f[4] : /^[\w-]{1,63}\.local$/i.test(f[4]) ? ok[0] : '');
      if (at && port >= 1024 && port <= 65535 && n++ < 20) out.push('a=candidate:' + f[1] + ' ' + f[2] + ' udp ' + f[3] + ' ' + at + ' ' + port + ' typ host');
    } else if (l.startsWith('a=remote-candidates')) continue;
    else if (l.startsWith('c=')) out.push('c=IN IP4 0.0.0.0');
    else if (l.startsWith('o=')) out.push('o=- ' + ((/^o=\S+ (\d{1,20}) (\d{1,10}) /.exec(l) || []).slice(1).join(' ') || '1 1') + ' IN IP4 127.0.0.1');
    else if (l.startsWith('a=rtcp:')) out.push('a=rtcp:9 IN IP4 0.0.0.0');
    else out.push(l);
  }
  return out.join('\r\n') + '\r\n';
}

/** What the window may announce, rebuilt field by field: no names, no labels, no paths. null: not something to send. */
function cleanEvent(m) {
  if (!m || typeof m !== 'object' || !Number.isSafeInteger(m.n) || m.n < 0) return null;
  if (m.type === 'stop') return { type: 'stop', n: m.n };
  if (m.type === 'music') return m.on === true && typeof m.id === 'string' && SOUND_ID.test(m.id) ? { type: 'music', n: m.n, on: true, id: m.id, volume: num(m.volume, 0, 1, 0) } : { type: 'music', n: m.n, on: false };
  if (m.type !== 'play' || typeof m.id !== 'string' || !SOUND_ID.test(m.id)) return null;
  const v = m.v && typeof m.v === 'object' ? m.v : {};
  const e = { type: 'play', n: m.n, id: m.id, v: { pitch: num(v.pitch, 0.25, 4, 1), gain: num(v.gain, 0, 4, 1), offset: num(v.offset, 0, 1, 0) }, volume: num(m.volume, 0, 1, 0), max: num(m.max, 0, 3600, 0) };
  if (m.file) Object.assign(e, { file: true, level: num(m.level, 0, 4, 1) });
  else if ('layers' in m) { try { e.layers = K.sanitizeRecipe({ layers: m.layers }).layers; } catch { return null; } }
  return e;
}

function createRouting({ staticDir, load, save, soundInfo, soundFile, onStatus = () => {}, port: forced, addressOf = req => req.socket.remoteAddress, nets = lanNets, findPort = FIND_PORT, pcName = os.hostname(), onCommand = () => {}, onSignal = () => {}, encrypt = () => null, decrypt = () => '', now = Date.now, pairMs = PAIR_MS, idleMs = 30000, replaceMs = 1000, beatMs = 1500, maxPending = 1024 * 1024 }) {
  const raw = load() || {};
  const unlock = k => { try { return k && typeof k === 'object' ? String(decrypt(k) || '') : ''; } catch { return ''; } }; // stored on another PC or account: no use here
  const cfg = {
    port: Number.isInteger(raw.port) && raw.port >= 1024 && raw.port <= 65535 ? raw.port : PORT,
    rows: (Array.isArray(raw.rows) ? raw.rows : []).filter(r => r && typeof r === 'object' && typeof r.id === 'string' && SOUND_ID.test(r.id) && (r.kind === 'obs' || r.kind === 'scripty')).slice(0, MAX_ROWS)
      .map(r => ({ id: r.id, kind: r.kind, name: name(r.name) || (r.kind === 'obs' ? 'OBS' : 'Scripty'), where: r.where === 'lan' || r.kind === 'scripty' ? 'lan' : 'here', on: r.on === true, ...(r.kind === 'scripty' ? { keys: r.keys === true } : {}), volume: num(r.volume, 0, 1, 1), method: r.method === 'live' ? 'live' : 'there',
        ...(r.kind === 'obs' && r.tether === true ? { tether: true } : {}), hash: r.kind === 'obs' && typeof r.hash === 'string' && /^[0-9a-f]{64}$/.test(r.hash) ? r.hash : '', ...(r.kind === 'scripty' ? { stored: r.key, secret: unlock(r.key) } : {}) })).filter(r => r.kind === 'obs' || r.secret),
    tether: typeof raw.tether === 'string' && /^[0-9a-f]{64}$/.test(raw.tether) ? raw.tether : '', // the last one taken: a link that was removed here is not made again
  };
  const locked = (Array.isArray(raw.rows) ? raw.rows : []).filter(r => r && typeof r === 'object' && r.kind === 'scripty' && r.key && typeof r.id === 'string' && SOUND_ID.test(r.id) && !cfg.rows.some(x => x.id === r.id)).slice(0, MAX_ROWS); // links that cannot be used on this PC or account now: kept as they are, shown, removable
  const full = () => cfg.rows.length + locked.length >= MAX_ROWS;
  let server = null, host = '', port = 0, linkServer = null, linkPort = 0, pairServer = null, pairPort = 0, offered = new Map(), tooBig = [], unavailable = [], queue = Promise.resolve();
  let connN = 0;
  let music = null; // the background music that is on: a receiver that connects later joins in
  const sent = new Set(); // ids announced lately: the only other ones a receiver may name
  const sockets = new Set(), conns = new Map(), reports = new Map(), rates = new Map(), loads = new Map(), retired = new Map(); // by row id
  const linked = new Set(); // connections of linked Scriptys
  let pair = null, finder = null, answers = { t: 0, n: 0 };
  const ownSearches = new Set(); // this PC does not find itself
  const sessions = new Map(); // pairings under way: id -> { c, s, t }
  const pairing = () => { if (pair && now() > pair.until) { pair = null; sessions.clear(); sync(); } return pair; };
  const store = () => save({ port: cfg.port, ...(cfg.tether ? { tether: cfg.tether } : {}), rows: cfg.rows.filter(r => r.kind === 'obs' || r.stored).map(({ secret, stored, ...r }) => (r.kind === 'scripty' ? { ...r, key: stored } : r)).concat(locked) }); // without OS encryption a link lasts until Scripty closes
  const row = id => { const r = cfg.rows.find(x => x.id === id); if (!r) throw new Error('That link no longer exists.'); return r; };
  const clock = () => performance.now(); // never set back or forward, unlike the time of day

  function find(req) {
    if (req.socket.encrypted) return cfg.rows.find(r => r.kind === 'scripty' && r.id === req.socket.scriptyRow) || null; // proved by the handshake
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ') || h.length > 200) return null;
    const given = sha(h.slice(7));
    return cfg.rows.find(r => r.hash && crypto.timingSafeEqual(Buffer.from(r.hash, 'hex'), given)) || null;
  }
  function allow(id, kind, max) {
    const k = kind + id, t = clock(), r = rates.get(k) || { t, n: 0 };
    if (t - r.t >= 1000) { r.t = t; r.n = 0; }
    rates.set(k, r);
    return ++r.n <= max;
  }
  const configOf = r => ({ type: 'config', on: r.on, volume: r.volume, method: r.method, sounds: !r.on || r.method === 'live' ? [] : [...offered].map(([id, s]) => ({ id, ver: s.ver, size: s.size })) });
  /** How a receiver should be now: its settings, then the music if there is any. With the time: a linked Scripty drops music without it. */
  const hello = r => JSON.stringify(configOf(r)) + '\n' + (music && r.on && r.method === 'there' ? JSON.stringify({ ...music, at: clock() }) + '\n' : '');
  function write(id, text) {
    const c = conns.get(id);
    if (!c) return;
    if (c.res.writableLength > maxPending) return drop(id); // it stopped reading: nothing waits for it
    c.res.write(text);
  }
  function drop(id) {
    const c = conns.get(id);
    if (!c) return;
    conns.delete(id); reports.delete(id);
    clearInterval(c.beat); c.res.destroy();
    onStatus();
  }

  /** The older page is told. One that has stopped reading would never take the message, so it gets a second, and it goes with its link. */
  function retire(id, res) {
    const all = retired.get(id) || new Set(), t = setTimeout(() => res.destroy(), replaceMs);
    retired.set(id, all.add(res));
    res.on('close', () => { clearTimeout(t); all.delete(res); });
    res.end(JSON.stringify({ type: 'replaced' }) + '\n');
  }
  const bury = id => { for (const res of retired.get(id) || []) res.destroy(); };
  function cut(id) { drop(id); bury(id); for (const k of linked) if (k.scriptyRow === id) k.destroy(); for (const res of loads.get(id) || []) res.destroy(); }

  async function handle(req, res) {
    if (!res.socket) return req.socket.destroy(); // queued behind an answer nobody has read: its limits and clean-up could not be relied on
    const from = addressOf(req);
    if (!isPrivate(from)) return send(res, 403, { error: 'Only from this network' });
    const h = String(req.headers.host || '');
    if (!HOST_OK.test(h)) return send(res, 421, { error: 'Bad host' });
    if (req.headers.origin && req.headers.origin !== 'http://' + h) return send(res, 403, { error: 'Cross-origin requests are not allowed' });
    const p = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && Object.hasOwn(STATIC, p)) {
      const [file, type] = STATIC[p];
      return fs.readFile(path.join(staticDir, file), (err, data) => (err ? send(res, 404, 'Not found', 'text/plain') : send(res, 200, data, type, type.startsWith('text/html') ? { 'Content-Security-Policy': CSP } : {})));
    }
    if (!p.startsWith('/api/route/')) return send(res, 404, { error: 'Not found' });
    const r = find(req);
    if (!r) return send(res, 401, { error: 'Not linked' });
    if (r.where !== 'lan' && !isLoopback(from)) return send(res, 403, { error: 'This link is for the other PC only' });
    const m = /^\/api\/route\/sound\/([^/]+)$/.exec(p);
    const fetching = req.method === 'GET' && m; // a list of 500 sounds must get through, a flood must not
    if (!allow(r.id, fetching ? 'sound:' : 'other:', fetching ? 600 : 100)) return send(res, 429, { error: 'Slow down' });
    if (req.method === 'GET' && p === '/api/route/time') return send(res, 200, { t: clock(), open: conns.has(r.id) });
    if (req.method === 'GET' && p === '/api/route/events') {
      const old = conns.get(r.id); // one connection per link: the newest. The older page is told, so the two do not take turns cutting each other off.
      if (old) { conns.delete(r.id); clearInterval(old.beat); retire(r.id, old.res); }
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      req.socket.setNoDelay(true);
      const c = { res, n: ++connN, beat: setInterval(() => write(r.id, '\n'), beatMs) };
      conns.set(r.id, c);
      res.on('error', () => {});
      res.on('close', () => { if (conns.get(r.id) === c) drop(r.id); });
      res.write(hello(r));
      return onStatus();
    }
    if (fetching) {
      if (!r.on) return send(res, 403, { error: 'Off' });
      const mine = loads.get(r.id) || new Set();
      if (mine.size >= 2) return send(res, 429, { error: 'Slow down' });
      const s = offered.get(m[1]), now = s && soundInfo(m[1]);
      if (!s || !now || now.ver !== s.ver) return send(res, 404, { error: 'Not found' });
      let fd = -1;
      try { // streamed in pieces: Windows would take a whole file into memory at once and never push back
        fd = fs.openSync(soundFile(m[1]), 'r');
        const head = Buffer.alloc(44); fs.readSync(fd, head, 0, 44, 0);
        if (fs.fstatSync(fd).size !== s.size) throw new Error('changed');
        W.check(head, s.size);
      } catch { if (fd >= 0) fs.closeSync(fd); return send(res, 404, { error: 'Not found' }); }
      loads.set(r.id, mine.add(res));
      const file = fs.createReadStream('', { fd, start: 0, end: s.size - 1 }), sock = req.socket;
      let seen = -1;
      const idle = setInterval(() => { if (sock.bytesWritten === seen) sock.destroy(); seen = sock.bytesWritten; }, idleMs);
      const over = () => { clearInterval(idle); mine.delete(res); file.destroy(); sock.off('close', over); };
      res.on('close', over); sock.on('close', over);
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': s.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return pipeline(file, res, () => {});
    }
    if (req.method === 'POST' && p === '/api/route/signal') {
      if (!allow(r.id, 'signal:', 10)) return send(res, 429, { error: 'Slow down' });
      let b; try { b = await readJSON(req, 65536); } catch { return send(res, 400, { error: 'Bad request' }); }
      if (find(req) !== r || !r.on || r.method !== 'live') return send(res, 403, { error: 'Off' });
      const sdp = rewriteSdp(b.sdp, peerAddresses(from));
      if (!/^a=candidate:/m.test(sdp)) return send(res, 400, { error: 'Bad request' }); // without an address of its own there is nothing to connect to
      onSignal(r.id, sdp, Number.isSafeInteger(b.k) ? b.k : 0);
      return send(res, 204);
    }
    if (req.method === 'POST' && p === '/api/route/command') {
      if (r.kind !== 'scripty' || !r.keys) return send(res, 403, { error: 'Off' });
      if (!allow(r.id, 'press:', 20)) return send(res, 429, { error: 'Slow down' });
      let b; try { b = await readJSON(req, 65536); } catch { return send(res, 400, { error: 'Bad request' }); }
      if (find(req) !== r || !r.keys) return send(res, 403, { error: 'Off' }); // it may have been taken away while this was arriving
      if (!COMMANDS.has(b.type)) return send(res, 400, { error: 'Unknown command' });
      onCommand(b.type, r.id);
      return send(res, 204);
    }
    if (req.method === 'POST' && p === '/api/route/status') {
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'JSON only' });
      let b; try { b = await readJSON(req, 65536); } catch { return send(res, 400, { error: 'Bad request' }); }
      if (find(req) !== r) return send(res, 401, { error: 'Not linked' });
      const known = id => typeof id === 'string' && (offered.has(id) || sent.has(id) || K.BUILTIN_SOUNDS.some(x => x.id === id));
      if (conns.has(r.id)) reports.set(r.id, { ready: Math.round(num(b.ready, 0, offered.size, 0)), missed: (Array.isArray(b.missed) ? b.missed : []).filter(known).slice(0, 20) });
      onStatus();
      return send(res, 204);
    }
    return send(res, 404, { error: 'Not found' });
  }

  /** Requests without a key: only to link, on a server of its own that exists only while a code is shown. */
  async function greet(req, res) {
    if (!res.socket) return req.socket.destroy();
    const from = addressOf(req), h = String(req.headers.host || '');
    if (!isPrivate(from)) return send(res, 403, { error: 'Only from this network' });
    if (!HOST_OK.test(h)) return send(res, 421, { error: 'Bad host' });
    if (req.headers.origin) return send(res, 403, { error: 'Cross-origin requests are not allowed' });
    const p = new URL(req.url, 'http://localhost').pathname;
    if (req.method !== 'POST' || !/^\/api\/route\/pair\/(start|finish)$/.test(p)) return send(res, 404, { error: 'Not found' });
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'JSON only' });
    if (!allow(from, p + ' ', 15) || !allow('', p, 200)) return send(res, 429, { error: 'Slow down' });
    let b; try { b = await readJSON(req, 65536); } catch { return send(res, 400, { error: 'Bad request' }); }
    if (!pairing()) return send(res, 404, { error: 'Not linking now' });
    if (p.endsWith('/start')) {
      if (!H.isNonce(b.c)) return send(res, 400, { error: 'Bad request' });
      if (sessions.size >= 20) sessions.delete(sessions.keys().next().value); // the oldest makes room: unfinished ones must not keep others out
      const id = crypto.randomUUID(), s = H.nonce();
      sessions.set(id, { c: b.c, s });
      return send(res, 200, { id, s });
    }
    const x = typeof b.id === 'string' && sessions.get(b.id), mine = pair;
    if (!x) return send(res, 403, { error: 'Start again' });
    sessions.delete(b.id); // one try per session, so a recorded proof is worth nothing
    if (mine.tries >= PAIR_TRIES) return send(res, 404, { error: 'Not linking now' });
    mine.tries++; // counted before the slow part, so guesses sent together count too
    const k = await H.keys(mine.code, x.c, x.s);
    if (pair !== mine || !H.same(b.proof, H.proof(k.mac, 'client'))) {
      if (pair === mine && mine.tries >= PAIR_TRIES) { pair = null; sessions.clear(); after(res); }
      return send(res, 403, { error: 'That code is not right' });
    }
    pair = null; sessions.clear(); // a code works once
    if (full()) { after(res); return send(res, 409, { error: 'Too many links' }); }
    const key = crypto.randomBytes(32).toString('base64url'), r = { id: 'row-' + crypto.randomUUID(), kind: 'scripty', name: name(b.name) || 'Scripty', where: 'lan', on: true, keys: true, volume: 1, method: 'there', hash: '', secret: key, stored: encrypt(key) || null };
    await (queue = queue.then(startLink));
    after(res);
    if (!linkPort) return send(res, 503, { error: 'port' }); // nothing is stored that could never connect
    cfg.rows.push(r); store();
    return send(res, 200, { proof: H.proof(k.mac, 'server'), box: H.seal(k.enc, { key, id: r.id, name: name(pcName), link: linkPort }) });
  }
  /** Answers a search on the network: while linking, or from a PC that is linked and looks for this one. Never says anything secret. */
  function startFinder() {
    if (finder) return;
    const s = finder = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    s.on('error', () => { if (finder === s) finder = null; try { s.close(); } catch { /* closed */ } }); // then Paste link is the way
    s.on('message', (b, from) => {
      if (b.length > 500 || !isPrivate(from.address) || !from.port || (!linkPort && !pairPort)) return;
      let m = null; try { m = JSON.parse(b.toString('utf8')); } catch { return; }
      if (!m || m.scripty !== 1 || !H.isNonce(m.find) || ownSearches.has(m.find)) return;
      if (m.id !== undefined ? !cfg.rows.some(r => r.kind === 'scripty' && r.id === m.id) : !pairing()) return;
      const t = Date.now(); if (t - answers.t >= 1000) answers = { t, n: 0 };
      if (++answers.n > 10) return;
      try { s.send(JSON.stringify({ scripty: 1, find: m.find, name: name(pcName), port: pairPort, link: linkPort }), from.port, from.address, () => {}); } catch { /* an address that cannot be answered */ }
    });
    s.bind(findPort);
  }
  function stopFinder() { const s = finder; finder = null; if (s) try { s.close(); } catch { /* closed */ } }

  /** One machine gets so many connections and no more, so it cannot keep the others out. */
  function admit(k, most) {
    if (!isPrivate(k.remoteAddress) || [...sockets].filter(x => x.server === k.server && x.remoteAddress === k.remoteAddress).length >= most) return k.destroy();
    sockets.add(k); k.on('error', () => {}); k.on('close', () => sockets.delete(k));
  }
  const errors = { http: '', link: '', pair: '' };
  const failed = (which, e, p) => { errors[which] = e.code === 'EADDRINUSE' ? 'Port ' + p + ' is already in use. Pick another port.' : 'Port ' + p + ' cannot be used (' + (e.code || 'error') + ').'; };
  const shut = s => { for (const k of sockets) if (k.server === s) k.destroy(); };

  function listen(at) {
    return new Promise(resolve => {
      const s = http.createServer({ connectionsCheckingInterval: 1000 }, (req, res) => handle(req, res).catch(() => { if (!res.headersSent) send(res, 500, { error: 'Server error' }); }));
      s.on('connection', k => admit(k, 24));
      s.maxConnections = 64; s.headersTimeout = 10000; s.requestTimeout = 15000; s.keepAliveTimeout = 5000;
      s.on('error', e => { failed('http', e, cfg.port); resolve(); });
      s.listen(forced != null ? forced : cfg.port, at, () => { server = s; host = at; port = s.address().port; errors.http = ''; resolve(); });
    });
  }
  /** Where linked Scriptys connect. The handshake decides who they are: no key, no connection. */
  function startLink() {
    if (linkServer) return Promise.resolve();
    return new Promise(resolve => {
      const who = id => cfg.rows.find(r => r.kind === 'scripty' && r.secret && r.id === id);
      const s = https.createServer({ ...H.TLS, connectionsCheckingInterval: 1000, handshakeTimeout: 5000, pskCallback: (k, id) => { const r = who(id); if (!r) return null; k.scriptyRow = r.id; return H.psk(r.secret); } },
        (req, res) => handle(req, res).catch(() => { if (!res.headersSent) send(res, 500, { error: 'Server error' }); }));
      s.on('connection', k => admit(k, 12));
      s.on('secureConnection', k => { linked.add(k); k.on('close', () => linked.delete(k)); if (!who(k.scriptyRow)) k.destroy(); });
      s.on('tlsClientError', (e, k) => k.destroy());
      s.maxConnections = 64; s.headersTimeout = 10000; s.requestTimeout = 15000; s.keepAliveTimeout = 5000;
      s.on('error', e => { failed('link', e, linkPortWanted()); resolve(); });
      s.listen(forced != null ? forced : linkPortWanted(), '0.0.0.0', () => { linkServer = s; linkPort = s.address().port; errors.link = ''; resolve(); });
    });
  }
  /** Close the linking server once its last answer is out: at once when nobody is left to read it, and soon in any case. */
  function after(res) {
    if (res.closed || res.destroyed || !res.socket || res.socket.destroyed) return void sync();
    const t = setTimeout(sync, 2000);
    res.once('close', () => { clearTimeout(t); sync(); });
  }
  function startPair() {
    if (pairServer) return Promise.resolve();
    return new Promise(resolve => {
      const s = http.createServer({ connectionsCheckingInterval: 1000 }, (req, res) => greet(req, res).catch(() => { if (!res.headersSent) send(res, 500, { error: 'Server error' }); }));
      s.on('connection', k => admit(k, 12));
      s.maxConnections = 32; s.headersTimeout = 5000; s.requestTimeout = 10000; s.keepAliveTimeout = 1000;
      const want = cfg.port + 4 <= 65535 ? cfg.port + 4 : cfg.port - 4;
      s.on('error', e => { failed('pair', e, want); resolve(); });
      s.listen(forced != null ? forced : want, '0.0.0.0', () => { pairServer = s; pairPort = s.address().port; errors.pair = ''; resolve(); });
    });
  }
  function stopPair() {
    const s = pairServer; pairServer = null; pairPort = 0; errors.pair = '';
    if (!s) return Promise.resolve();
    return new Promise(r => { s.close(() => r()); for (const k of sockets) if (k.server === s) k.destroy(); });
  }
  const linkPortWanted = () => (cfg.port + 2 <= 65535 ? cfg.port + 2 : cfg.port - 2);
  function stopLink() {
    const s = linkServer; linkServer = null; linkPort = 0;
    if (s) errors.link = '';
    for (const k of linked) k.destroy();
    return s ? new Promise(r => { s.close(() => r()); shut(s); }) : Promise.resolve();
  }
  function close() {
    return new Promise(resolve => {
      for (const [id, c] of [...conns]) if (!c.res.socket || !c.res.socket.encrypted) drop(id); // the other server's connections are its own business
      if (!server) return resolve();
      const s = server; server = null; host = ''; port = 0;
      s.close(() => resolve());
      for (const k of sockets) if (k.server === s) k.destroy();
    });
  }
  /** Listen exactly where the rows need it: nowhere, on this PC only, or on the network. */
  function sync() {
    queue = queue.then(async () => {
      const scriptys = cfg.rows.some(r => r.kind === 'scripty'); // their keys work even while their sound is off
      const need = cfg.rows.some(r => r.kind === 'obs' && r.on && r.where === 'lan') ? '0.0.0.0' : cfg.rows.some(r => r.kind === 'obs' && r.on) ? '127.0.0.1' : '';
      if (need !== host) { await close(); errors.http = ''; if (need) await listen(need); }
      if (scriptys) await startLink(); else await stopLink();
      if (pair) await startPair(); else await stopPair();
      if (pair || scriptys) startFinder(); else stopFinder();
      onStatus();
    });
    return queue;
  }

  return {
    sync,
    /** The window is gone or reloading: nobody could stop what is playing, so every receiver is cut off and falls silent. */
    silence() { music = null; for (const r of cfg.rows) { drop(r.id); bury(r.id); } },
    stop() { pair = null; queue = queue.then(async () => { stopFinder(); for (const id of [...conns.keys()]) drop(id); await stopPair(); await stopLink(); return close(); }); return queue; },
    /** Shows a code for ten minutes, for one link. */
    async pairOpen() {
      if (full()) throw new Error('There are already ' + MAX_ROWS + ' links.');
      const mine = pair = { code: H.newCode(), until: now() + pairMs, tries: 0 }; sessions.clear(); errors.link = errors.pair = '';
      setTimeout(pairing, pairMs + 50).unref();
      await sync();
      if (!pairPort && pair === mine) { const why = errors.pair; pair = null; await sync(); errors.pair = why; onStatus(); throw new Error(why || 'The linking server could not start.'); }
      return { code: mine.code };
    },
    async pairClose() { pair = null; sessions.clear(); await sync(); },
    /** Where the other PC can find this one when searching is blocked. An address, nothing secret. */
    pairLink() { const n = nets(pairPort).find(x => isPrivate(new URL(x.url).hostname)); if (!n) throw new Error('No network connection found.'); if (!pairPort) throw new Error('Press “Let another Scripty connect” first.'); return 'scripty-link:' + new URL(n.url).hostname + ':' + pairPort; },
    /** A search this PC sends itself. */
    ignore(n) { ownSearches.add(n); if (ownSearches.size > 50) ownSearches.delete(ownSearches.values().next().value); },
    add(kind, where) {
      if (kind !== 'obs') throw new Error('Unknown kind of link.');
      if (full()) throw new Error('There are already ' + MAX_ROWS + ' links.');
      const r = { id: 'row-' + crypto.randomUUID(), kind, name: where === 'lan' ? 'OBS, other PC' : 'OBS on this PC', where: where === 'lan' ? 'lan' : 'here', on: false, volume: 1, method: 'there', hash: '' };
      cfg.rows.push(r); store();
      return r.id;
    },
    async set(id, patch) {
      const r = row(id);
      if (typeof patch.on === 'boolean') r.on = patch.on;
      if (typeof patch.volume === 'number') r.volume = num(patch.volume, 0, 1, r.volume);
      if (r.kind === 'scripty' && typeof patch.keys === 'boolean') r.keys = patch.keys;
      if (patch.method === 'live' || patch.method === 'there') r.method = patch.method;
      if (typeof patch.name === 'string') r.name = name(patch.name) || r.name;
      store();
      write(id, hello(r));
      await sync();
    },
    async remove(id) {
      const i = locked.findIndex(r => r.id === id);
      if (i >= 0) { locked.splice(i, 1); store(); onStatus(); return; }
      row(id); cfg.rows = cfg.rows.filter(r => r.id !== id); store(); cut(id); rates.delete('sound:' + id); rates.delete('other:' + id); rates.delete('press:' + id); rates.delete('signal:' + id); loads.delete(id); retired.delete(id); await sync(); },
    /** A fresh address for one row. The old one stops working. Goes to the clipboard, never to the window. */
    link(id) {
      const r = row(id), key = crypto.randomBytes(32).toString('base64url');
      if (r.kind !== 'obs') throw new Error('A linked Scripty has no link to copy.');
      const at = r.where === 'lan' ? (nets(port || cfg.port)[0] || {}).url : 'http://127.0.0.1:' + (port || cfg.port) + '/';
      if (!at) throw new Error('No network connection found.');
      r.hash = sha(key).toString('hex'); delete r.tether; store(); cut(id);
      return at + 'route/#' + key;
    },
    /** Denwright's Hushfang tether: a link whose key only Hushfang has, by its hash. '' takes it back. What was done to it here is kept until
        another hash comes. Answers with the port it is at. */
    async tether(hash) {
      const r = cfg.rows.find(x => x.tether), obs = cfg.rows.some(x => x !== r && x.kind === 'obs' && x.where === 'here' && x.on); // OBS on this PC has the sounds already
      if (hash !== cfg.tether && !(hash && (obs || (!r && full())))) {
        cfg.tether = hash;
        if (!hash) { if (r) await this.remove(r.id); else store(); }
        else {
          if (r) { r.hash = hash; r.on = true; } else cfg.rows.push({ id: 'row-' + crypto.randomUUID(), kind: 'obs', name: 'Hushfang', where: 'here', on: true, volume: 1, method: 'there', hash, tether: true });
          store(); if (r) cut(r.id);
          await sync();
        }
      }
      return port || cfg.port;
    },
    async setPort(p) { if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Error('Use a port from 1024 to 65535.'); cfg.port = p; store(); queue = queue.then(async () => { await stopPair(); await stopLink(); return close(); }); await sync(); },
    /** The sounds of the open script, most urgent first. Receivers fetch them ahead of time. */
    offer(ids) {
      const next = new Map(), big = [], gone = [];
      let total = 0;
      for (const id of Array.isArray(ids) ? ids : []) {
        if (typeof id !== 'string' || !SOUND_ID.test(id) || next.has(id) || next.size >= MAX_SOUNDS) continue;
        let s = null;
        try { s = soundInfo(id); } catch { /* the library cannot be read */ }
        if (!s) { if (gone.length < 50 && !gone.includes(id)) gone.push(id); continue; }
        if (s.size > MAX_SOUND || total + s.size > MAX_ALL) { if (!big.includes(id)) big.push(id); continue; }
        total += s.size; next.set(id, { ver: s.ver, size: s.size });
      }
      const flat = x => JSON.stringify(x.map(y => JSON.stringify(y)).sort()); // the order alone is not worth a message
      const same = flat([...next]) === flat([...offered]) && flat(big) === flat(tooBig) && flat(gone) === flat(unavailable);
      if (same) return;
      offered = next; tooBig = big; unavailable = gone;
      for (const r of cfg.rows) write(r.id, JSON.stringify(configOf(r)) + '\n');
      onStatus();
    },
    /** A Live offer for one row's receiver. */
    signal(id, text, k) {
      const r = cfg.rows.find(x => x.id === id), c = conns.get(id);
      if (!r || !c || !r.on || r.method !== 'live' || !c.res.socket) return;
      const sdp = rewriteSdp(text, peerAddresses(c.res.socket.localAddress));
      if (sdp) write(id, JSON.stringify({ type: 'signal', sdp, k: Number.isSafeInteger(k) ? k : 0 }) + '\n');
    },
    /** e: from cleanEvent. Never waits for anyone. */
    send(e) {
      if (!e) return;
      let ver;
      if (e.type === 'music') music = e.on ? e : null;
      if (e.type === 'play') {
        sent.delete(e.id); sent.add(e.id); if (sent.size > 200) sent.delete(sent.values().next().value);
        if (e.file) try { ver = (soundInfo(e.id) || {}).ver; } catch { /* then whatever the receiver holds */ }
      }
      const text = JSON.stringify({ ...e, ...(ver ? { ver } : {}), at: clock() }) + '\n';
      for (const r of cfg.rows) {
        if ((r.on && r.method === 'there') || (e.type === 'music' && !e.on)) write(r.id, text); // music off goes to every row: one that is off or Live would start the old track when it is back
        else if (r.on && (e.type === 'play' || e.on)) write(r.id, JSON.stringify({ type: 'wake', n: e.n }) + '\n');
      }
    },
    status() {
      return { running: !!(server || linkServer || pairServer), linkPort, pairPort, connections: sockets.size, host, port: port || cfg.port, configuredPort: cfg.port, error: [errors.http, errors.link, errors.pair].filter(Boolean).join(' '), pairing: pairing() ? { code: pair.code, until: pair.until } : null, tooBig: [...tooBig], unavailable: [...unavailable],
        rows: cfg.rows.map(({ hash, secret, stored, ...r }) => ({ ...r, linked: !!(hash || secret), kept: !secret || !!stored, online: conns.has(r.id), conn: conns.has(r.id) ? conns.get(r.id).n : 0, total: offered.size, ready: 0, missed: [], ...reports.get(r.id) }))
          .concat(locked.map(r => ({ id: r.id, kind: 'scripty', name: name(r.name) || 'Scripty', where: 'lan', unavailable: true, on: false, keys: false, volume: 1, method: 'there', linked: true, kept: true, online: false, total: 0, ready: 0, missed: [] }))) };
    },
  };
}

module.exports = { createRouting, cleanEvent, isPrivate, rewriteSdp, peerAddresses, PORT, FIND_PORT };
