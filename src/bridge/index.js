/* Part of the Scripty extension for Claude desktop, run by the app's own Node: passes messages between the app (one per line) and Scripty on this PC.
   It knows one address, 127.0.0.1, and does nothing else. */
'use strict';
const http = require('http');
const path = require('path');
const { url, secret } = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const at = new URL(url);
if (at.protocol !== 'http:' || at.hostname !== '127.0.0.1') process.exit(1);
const VERSION = 'io.modelcontextprotocol/protocolVersion';
let agreed = '', waiting = 0, ended = false;
const out = m => process.stdout.write(JSON.stringify(m) + '\n');
const plain = s => (/^[\x21-\x7e]+$/.test(s) ? s : '=?base64?' + Buffer.from(s).toString('base64') + '?=');
const done = () => { waiting--; if (ended && !waiting) process.exit(0); };
function pass(m) {
  const fail = text => { if (m.id !== undefined) out({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: text } }); done(); };
  const params = m.params && typeof m.params === 'object' ? m.params : {}, meta = params._meta && params._meta[VERSION], version = meta || (m.method === 'initialize' ? '' : agreed);
  const body = Buffer.from(JSON.stringify(m));
  waiting++;
  const req = http.request({ host: '127.0.0.1', port: at.port, path: at.pathname, method: 'POST', timeout: 30000, headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'content-length': body.length,
    ...(version ? { 'mcp-protocol-version': String(version) } : {}), ...(meta ? { 'mcp-method': plain(String(m.method)), ...(typeof params.name === 'string' ? { 'mcp-name': plain(params.name) } : {}) } : {}) } }, res => {
    const parts = [];
    res.on('data', d => parts.push(d));
    res.on('error', () => fail('Scripty stopped answering.'));
    res.on('end', () => {
      if (m.id === undefined) return done();
      let a = null;
      try { a = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { /* not a message */ }
      if (!a || a.jsonrpc !== '2.0') return fail(res.statusCode === 401 ? 'Scripty does not know this connection any more. Save the extension again on its AI apps page.' : res.statusCode === 429 ? 'Too many requests. Wait a minute.' : 'Scripty refused the request (' + res.statusCode + ').');
      if (m.method === 'initialize' && a.result) agreed = a.result.protocolVersion;
      out(a); done();
    });
  });
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.on('error', () => fail('Scripty is not reachable. Open it, and switch on AI apps.'));
  req.end(body);
}
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => {
  buf += d;
  for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
    let m = null;
    try { m = JSON.parse(buf.slice(0, i)); } catch { continue; }
    if (m && typeof m === 'object' && typeof m.method === 'string') pass(m);
  }
});
process.stdin.on('end', () => { ended = true; if (!waiting) process.exit(0); });
