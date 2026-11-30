/* Part of the Scripty extension for Claude desktop, run by the app's own Node: passes messages between the app (one per line) and Scripty on this PC.
   It knows one address, 127.0.0.1, and does nothing else. */
'use strict';
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { url, secret, about } = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const at = new URL(url);
if (at.protocol !== 'http:' || at.hostname !== '127.0.0.1') process.exit(1);
const VERSION = 'io.modelcontextprotocol/protocolVersion';
let agreed = '', waiting = 0, ended = false;
const out = m => process.stdout.write(JSON.stringify(m) + '\n');
const plain = s => (/^[\x21-\x7e]+$/.test(s) ? s : '=?base64?' + Buffer.from(s).toString('base64') + '?=');
const mac = (...p) => crypto.createHmac('sha256', secret).update(p.join('|')).digest('base64url');
/** One request: { status, text }, or null when nobody answers. */
const post = (to, headers, body) => new Promise(res => {
  const req = http.request({ host: '127.0.0.1', port: at.port, path: to, method: 'POST', timeout: 30000, headers: { 'content-type': 'application/json', 'content-length': body.length, ...headers } }, r => {
    const parts = []; let size = 0;
    r.on('data', d => { size += d.length; if (size > 16 * 1024 * 1024) req.destroy(); else parts.push(d); });
    r.on('error', () => res(null));
    r.on('close', () => res(null));
    r.on('end', () => res({ status: r.statusCode, text: Buffer.concat(parts).toString('utf8') }));
  });
  req.on('timeout', () => req.destroy());
  req.on('error', () => res(null));
  req.end(body);
});
const json = t => { try { return JSON.parse(t); } catch { return null; } };
const AWAY = 'Scripty is not reachable. Open it, and switch on AI apps.';
/** The app may start before Scripty does: what this extension is and can do is known without it. Nothing else is. */
function offline(m, p) {
  if (!about) return null;
  const modern = !!(p._meta && p._meta[VERSION]), info = { name: 'scripty', version: about.version }, full = r => (modern ? { resultType: 'complete', ...r, ttlMs: 0, cacheScope: 'private', _meta: { 'io.modelcontextprotocol/serverInfo': info } } : r);
  if (m.method === 'initialize') { const old = about.versions.slice(1); agreed = old.includes(p.protocolVersion) ? p.protocolVersion : old[0]; return { protocolVersion: agreed, capabilities: { tools: {} }, serverInfo: info, instructions: about.instructions }; }
  if (m.method === 'server/discover' && modern) return full({ supportedVersions: about.versions, capabilities: { tools: {} }, instructions: about.instructions });
  if (m.method === 'tools/list') return full({ tools: about.tools });
  return m.method === 'ping' ? {} : null;
}
/** Who is there? Only Scripty can answer this, and only on this port. Nothing else is said before. The secret itself is never sent. */
async function greet() {
  const n = crypto.randomBytes(24).toString('base64url'), r = await post('/hello', {}, Buffer.from(JSON.stringify({ n })));
  if (!r) return AWAY;
  if (r.status === 429) return 'Too many requests. Wait a minute.';
  if (r.status === 404) return 'Scripty does not know this connection any more. Save the extension again on its AI apps page.';
  const a = json(r.text), want = a && typeof a.s === 'string' ? mac('server', n, a.s, at.port) : '';
  if (!want || typeof a.proof !== 'string' || a.proof.length !== want.length || !crypto.timingSafeEqual(Buffer.from(a.proof), Buffer.from(want))) return 'Another program is using Scripty\u2019s address, so nothing was sent to it.';
  return { n, s: a.s };
}
async function pass(m) {
  const fail = text => { if (m.id !== undefined) out({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: text } }); };
  const params = m.params && typeof m.params === 'object' ? m.params : {}, meta = params._meta && params._meta[VERSION], version = meta || (m.method === 'initialize' ? '' : agreed);
  const hi = await greet();
  if (hi === AWAY && m.id !== undefined) { const r = offline(m, params); if (r) return out({ jsonrpc: '2.0', id: m.id, result: r }); }
  if (typeof hi === 'string') return fail(hi);
  const body = Buffer.from(JSON.stringify(m)), r = await post(at.pathname, { accept: 'application/json, text/event-stream', authorization: 'Scripty ' + hi.s + '.' + mac('client', hi.n, hi.s, crypto.createHash('sha256').update(body).digest('base64url')),
    ...(version ? { 'mcp-protocol-version': String(version) } : {}), ...(meta ? { 'mcp-method': plain(String(m.method)), ...(typeof params.name === 'string' ? { 'mcp-name': plain(params.name) } : {}) } : {}) }, body);
  if (!r) return fail('Scripty stopped answering.');
  if (m.id === undefined) return;
  const a = json(r.text);
  if (!a || a.jsonrpc !== '2.0') return fail(r.status === 429 ? 'Too many requests. Wait a minute.' : 'Scripty refused the request (' + r.status + ').');
  if (m.method === 'initialize' && a.result) agreed = a.result.protocolVersion;
  out(a);
}
let queue = Promise.resolve(); // in the order they came: what initialize agrees on is known to the next one
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => {
  buf += d;
  for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
    let m = null;
    try { m = JSON.parse(buf.slice(0, i)); } catch { continue; }
    if (m && typeof m === 'object' && typeof m.method === 'string') { waiting++; queue = queue.then(() => pass(m)).catch(() => {}).then(() => { waiting--; if (ended && !waiting) process.exit(0); }); }
  }
});
process.stdin.on('end', () => { ended = true; if (!waiting) process.exit(0); });
