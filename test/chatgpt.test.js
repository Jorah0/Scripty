/* ChatGPT plan: the whole sign-in and every request against a stand-in for OpenAI in this file. Nothing here reaches the network. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const { createChatGPT, AUTH, API } = require('../src/core/chatgpt.js');
const P = require('../src/core/providers.js');

const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const JWK = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' };
const b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
const sign = (claims, { head = {}, key = keys.privateKey } = {}) => { const h = b64({ alg: 'RS256', typ: 'JWT', kid: 'k1', ...head }), c = b64(claims); return h + '.' + c + '.' + crypto.sign('RSA-SHA256', Buffer.from(h + '.' + c), key).toString('base64url'); };
const get = (port, p, headers = {}, method = 'GET') => new Promise(res => { const r = http.request({ host: '127.0.0.1', port, path: p, method, headers }, x => { let b = ''; x.on('data', d => { b += d; }); x.on('end', () => res({ status: x.statusCode, text: b, headers: x.headers })); }); r.on('error', () => res({ status: 0 })); r.end(); });
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const json = (status, x) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
/** web: what the browser does. o: how OpenAI answers. */
function setup(o = {}) {
  const x = { calls: [], saved: {}, urls: [], t: 1.8e12, o, n: 0 };
  const token = () => ({ access_token: 'acc-' + ++x.n, refresh_token: 'ref-' + x.n, token_type: 'Bearer', expires_in: 3600, scope: o.scope === undefined ? SCOPE : o.scope });
  x.browser = async u => { // the user agrees
    const q = new URL(u).searchParams; x.q = q; x.port = Number(new URL(q.get('redirect_uri')).port); x.nonce = q.get('nonce');
    x.page = await get(x.port, '/auth/callback?code=the-code&state=' + encodeURIComponent(q.get('state')) + '&client_id=oaiapp_1&scope=' + encodeURIComponent(SCOPE), { host: '127.0.0.1:' + x.port });
  };
  x.c = createChatGPT({
    load: () => x.saved.v, save: v => { x.saved.v = JSON.parse(JSON.stringify(v)); }, now: () => x.t, waitMs: 3000, pause: () => Promise.resolve(),
    encrypt: k => ({ enc: true, data: Buffer.from([...k].reverse().join('')).toString('base64') }), decrypt: e => [...Buffer.from(e.data, 'base64').toString()].reverse().join(''),
    openBrowser: u => { x.urls.push(u); return (x.last = (o.browser || x.browser)(u, x)); },
    fetchFn: async (u, i) => {
      x.calls.push({ u: String(u), i, body: i.body && Object.fromEntries(new URLSearchParams(i.body)) });
      if (u === AUTH + '/.well-known/jwks.json') return json(200, o.jwks || { keys: [JWK] });
      if (u === AUTH + '/api/accounts/oauth/token') {
        const b = x.calls.at(-1).body; if (o.token) { const r = await o.token(b, x); if (r) return r; }
        return json(200, { ...token(), ...(b.grant_type === 'refresh_token' ? {} : { id_token: (o.id || (c => sign(c)))({ iss: AUTH, aud: b.client_id, sub: 'user-1', email: 'a@example.test', email_verified: true, nonce: x.nonce, iat: x.t / 1000, exp: x.t / 1000 + 3600 }) }) });
      }
      if (u === AUTH + '/api/accounts/oauth/revoke') return o.revoke ? o.revoke(x) : new Response('', { status: 200 });
      if (u === API + '/v1/models') return json(200, o.models || { models: [{ slug: 'gpt-x', visibility: 'list' }, { slug: 'hidden', visibility: 'hide' }, { slug: '../bad', visibility: 'list' }, null] });
      throw new Error('unexpected ' + u);
    }, ...o.opts });
  return x;
}
const secrets = x => ['acc-', 'ref-', 'the-code', x.nonce, ...(x.q ? [x.q.get('state'), x.q.get('code_challenge')] : [])].filter(Boolean);

test('sign-in: the documented address and parameters, fresh every time, and what comes back is kept encrypted', async () => {
  const x = setup(), s = await x.c.signIn(); await x.last;
  assert.ok(s.signedIn && s.plan && s.email === 'a@example.test' && s.first, JSON.stringify(s));
  const u = new URL(x.urls[0]), q = u.searchParams; assert.equal(u.origin + u.pathname, 'https://auth.openai.com/api/accounts/authorize');
  assert.deepEqual([q.get('client_id'), q.get('agent_name_hint'), q.get('response_type'), q.get('scope'), q.get('resource'), q.get('code_challenge_method')], ['dynamic_agent_client', 'Scripty', 'code', SCOPE, 'https://api.openai.com/v1', 'S256']);
  assert.match(q.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/); assert.match(q.get('ext_agent_host_id'), /^urn:uuid:[0-9a-f-]{36}$/);
  for (const k of ['state', 'nonce', 'code_challenge']) assert.ok(q.get(k).length >= 43, k);
  const ex = x.calls.find(c => c.body && c.body.grant_type === 'authorization_code').body;
  assert.deepEqual([ex.client_id, ex.code, ex.redirect_uri, ex.resource], ['oaiapp_1', 'the-code', q.get('redirect_uri'), 'https://api.openai.com/v1']);
  assert.equal(crypto.createHash('sha256').update(ex.code_verifier).digest('base64url'), q.get('code_challenge')); assert.ok(!('client_secret' in ex));
  assert.ok(x.calls.every(c => c.i.redirect === 'error' && (c.u.startsWith('https://auth.openai.com/') || c.u.startsWith('https://api.openai.com/'))));
  const stored = JSON.stringify(x.saved.v); for (const k of secrets(x)) assert.ok(!stored.includes(k) && !JSON.stringify(s).includes(k), k);
  assert.equal(await x.c.access(), 'acc-1'); assert.ok(x.page.status === 200 && /close/i.test(x.page.text) && !x.page.text.includes('the-code'));
  x.c.noticed(); assert.equal(x.c.status().first, false);
  const host = q.get('ext_agent_host_id'), old = ['state', 'nonce', 'code_challenge'].map(k => q.get(k));
  await x.c.signIn(); const q2 = new URL(x.urls[1]).searchParams;
  assert.ok(q2.get('client_id') === 'oaiapp_1' && q2.get('agent_name_hint') === null && q2.get('ext_agent_host_id') === host && q2.get('login_hint') === 'a@example.test' && q2.get('id_token_hint') === null && !old.includes(q2.get('state')) && !old.includes(q2.get('nonce')));
  assert.equal(x.c.status().first, false, 'the notice is for the first time only');
});

test('the listener: only while signing in, only 127.0.0.1, one answer, and a wrong one does not end it', async () => {
  let seen = [];
  const x = setup({ browser: async (u, y) => {
    const q = new URL(u).searchParams, port = Number(new URL(q.get('redirect_uri')).port), host = { host: '127.0.0.1:' + port }, ok = '/auth/callback?code=c&client_id=oaiapp_1&state=' + encodeURIComponent(q.get('state')); y.nonce = q.get('nonce'); y.port = port;
    seen.push((await get(port, '/auth/callback?code=c&client_id=oaiapp_1&state=wrong', host)).status, (await get(port, '/auth/callback?code=c&client_id=oaiapp_1', host)).status, (await get(port, '/auth/callback?error=access_denied&state=nope', host)).status,
      (await get(port, ok, { host: 'evil.example' })).status, (await get(port, ok, { host: 'localhost:' + port })).status, (await get(port, ok, host, 'POST')).status, (await get(port, '/other' + ok.slice(14), host)).status, (await get(port, ok + '&state=second', host)).status, (await get(port, ok, { ...host, origin: 'https://evil.example' })).status);
    seen.push((await get(port, ok, host)).status, (await get(port, ok, host)).status);
  } });
  const s = await x.c.signIn(); await x.last; assert.ok(s.signedIn);
  assert.deepEqual(seen.slice(0, 9), [400, 400, 400, 403, 403, 405, 404, 400, 403]); assert.equal(seen[9], 200); assert.ok(seen[10] !== 200, 'one answer');
  assert.equal((await get(x.port, '/auth/callback')).status, 0, 'and it is gone');
  assert.equal(x.calls.filter(c => c.body && c.body.grant_type === 'authorization_code').length, 1);
});

test('a sign-in that is declined, abandoned, cancelled or started twice leaves things as they were', async () => {
  const no = setup({ browser: async u => { const q = new URL(u).searchParams; await get(new URL(q.get('redirect_uri')).port, '/auth/callback?error=access_denied&state=' + q.get('state'), { host: new URL(q.get('redirect_uri')).host }); } });
  await assert.rejects(no.c.signIn(), /declined/i); assert.ok(!no.c.status().signedIn && !no.calls.length);
  const slow = setup({ browser: async () => {}, opts: { waitMs: 60 } }); await assert.rejects(slow.c.signIn(), /too long/i); assert.equal(slow.c.status().busy, false);
  const cancel = setup({ browser: async () => {} }), p = cancel.c.signIn(); await assert.rejects(cancel.c.signIn(), /already/i); cancel.c.cancel(); await assert.rejects(p, /cancel/i);
  const noBrowser = setup({ browser: async () => { throw new Error('no browser C:\\x'); } }); await assert.rejects(noBrowser.c.signIn(), e => /browser/i.test(e.message) && !/C:/.test(e.message));
  const plain = setup({ opts: { encrypt: () => null } }); await assert.rejects(plain.c.signIn(), /encrypt/i); assert.equal(plain.urls.length, 0, 'asked before the browser opens');
  const again = setup(); await again.c.signIn(); again.o.browser = async () => {}; again.c.cancel(); const before = JSON.stringify(again.saved.v); const q = again.c.signIn(); again.c.cancel(); await assert.rejects(q); assert.equal(JSON.stringify(again.saved.v), before); assert.equal(await again.c.access(), 'acc-1', 'a failed second sign-in does not sign out');
});

test('the ID token: signature, algorithm, key, issuer, audience, time, nonce and subject all have to fit', async () => {
  const bad = { 'another key': c => sign(c, { key: other.privateKey }), 'alg none': c => b64({ alg: 'none', kid: 'k1' }) + '.' + b64(c) + '.', 'alg HS256 with the public key': c => { const h = b64({ alg: 'HS256', kid: 'k1' }), b = b64(c); return h + '.' + b + '.' + crypto.createHmac('sha256', keys.publicKey.export({ type: 'spki', format: 'pem' })).update(h + '.' + b).digest('base64url'); },
    'unknown kid': c => sign(c, { head: { kid: 'zz' } }), 'no kid': c => sign(c, { head: { kid: undefined } }), issuer: c => sign({ ...c, iss: 'https://evil.example' }), audience: c => sign({ ...c, aud: 'someone-else' }), 'two audiences': c => sign({ ...c, aud: [c.aud, 'someone-else'] }), expired: c => sign({ ...c, exp: c.iat - 60 }), 'no expiry': c => sign({ ...c, exp: undefined }),
    nonce: c => sign({ ...c, nonce: 'x' }), 'no nonce': c => sign({ ...c, nonce: undefined }), subject: c => sign({ ...c, sub: '' }), 'from the future': c => sign({ ...c, iat: c.iat + 3600 }), tampered: c => { const [h, , s] = sign(c).split('.'); return [h, b64({ ...c, sub: 'other' }), s].join('.'); }, 'not a token': () => 'x.y.z', missing: () => undefined, huge: () => 'x'.repeat(200000) };
  for (const [k, id] of Object.entries(bad)) { const x = setup({ id }); await assert.rejects(x.c.signIn(), e => /could not be checked/i.test(e.message), k); assert.ok(!x.c.status().signedIn && !JSON.stringify(x.saved.v || {}).includes('"tokens":{'), k); await assert.rejects(x.c.access(), undefined, k); }
  assert.ok((await setup({ id: c => sign({ ...c, aud: [c.aud] }) }).c.signIn()).signedIn, 'control');
  assert.ok((await setup({ jwks: { keys: [{ ...JWK, kid: 'old' }, JWK, { kty: 'EC', kid: 'e' }] } }).c.signIn()).signedIn);
  for (const jwks of [{}, { keys: 'x' }, { keys: [{ ...JWK, kty: 'oct' }] }]) await assert.rejects(setup({ jwks }).c.signIn(), /could not be checked/i);
});

test('another client than the one it has, a bad code, odd answers', async () => {
  const x = setup(); await x.c.signIn();
  x.o.browser = async (u, y) => { const q = new URL(u).searchParams; y.nonce = q.get('nonce'); await get(new URL(q.get('redirect_uri')).port, '/auth/callback?code=c&client_id=oaiapp_OTHER&state=' + q.get('state'), { host: new URL(q.get('redirect_uri')).host }); };
  await assert.rejects(x.c.signIn(), /another/i);
  for (const client of ['', '../x', 'a b', 'x'.repeat(201)]) { const y = setup({ browser: async u => { const q = new URL(u).searchParams; await get(new URL(q.get('redirect_uri')).port, '/auth/callback?code=c&client_id=' + encodeURIComponent(client) + '&state=' + q.get('state'), { host: new URL(q.get('redirect_uri')).host }); } }); await assert.rejects(y.c.signIn()); assert.ok(!y.calls.length); }
  for (const r of [json(400, { error: 'invalid_grant' }), json(500, {}), new Response('<html>', { status: 200 }), json(200, {}), json(200, { access_token: 5 }), json(200, { access_token: 'a', refresh_token: 'b', id_token: 'c', expires_in: 'x' })]) { const y = setup({ token: () => r }); await assert.rejects(y.c.signIn()); assert.ok(!y.c.status().signedIn); }
  const big = setup({ token: () => new Response('x'.repeat(2 << 20)) }); await assert.rejects(big.c.signIn());
});

test('signed in without the permission to use the plan: says so, and sends nothing', async () => {
  const x = setup({ scope: 'openid profile email offline_access' }), s = await x.c.signIn();
  assert.ok(s.signedIn && !s.plan && !s.first); await assert.rejects(x.c.access(), /allow/i);
  x.o.scope = SCOPE; await x.c.signIn(); assert.equal(new URL(x.urls[1]).searchParams.get('prompt'), 'consent'); assert.ok(x.c.status().plan); assert.equal(await x.c.access(), 'acc-2');
  for (const scope of ['xchatgpt.tokens.use.direct', 'chatgpt.tokens.use.directx', 5, null]) assert.equal((await setup({ scope }).c.signIn()).plan, false, String(scope));
});

test('refreshing: near the end, once at a time, the new one kept before it is used', async () => {
  const x = setup(); await x.c.signIn(); x.calls.length = 0;
  x.t += 3000e3; assert.equal(await x.c.access(), 'acc-1'); assert.equal(x.calls.length, 0);
  x.t += 500e3; const all = await Promise.all([x.c.access(), x.c.access(), x.c.access()]); assert.deepEqual(all, ['acc-2', 'acc-2', 'acc-2']); assert.equal(x.calls.length, 1);
  assert.deepEqual(x.calls[0].body, { grant_type: 'refresh_token', client_id: 'oaiapp_1', refresh_token: 'ref-1', resource: 'https://api.openai.com/v1' });
  const next = setup({ opts: { load: () => x.saved.v } }); assert.equal(await next.c.access(), 'acc-2', 'after a restart');
  x.t += 3590e3; x.o.token = () => { throw new TypeError('fetch failed'); }; await assert.rejects(x.c.access(), /reach/i); assert.ok(x.c.status().signedIn, 'a network fault keeps the sign-in');
  x.o.token = () => json(503, {}); await assert.rejects(x.c.access()); assert.ok(x.c.status().signedIn);
  x.o.token = null; assert.equal(await x.c.access(), 'acc-3');
  for (const code of ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']) for (const body of [{ error: code }, { error: { code } }]) {
    const y = setup(); await y.c.signIn(); y.t += 3590e3; y.o.token = () => json(400, body); await assert.rejects(y.c.access(), /sign in again/i, code); assert.ok(!y.c.status().signedIn && !y.saved.v.tokens && y.saved.v.client === 'oaiapp_1' && y.saved.v.host, code);
  }
  const cfg = setup(); await cfg.c.signIn(); cfg.t += 3590e3; cfg.o.token = () => json(401, { error: 'invalid_client' }); await assert.rejects(cfg.c.access()); assert.ok(cfg.c.status().signedIn);
  const f = setup(); await f.c.signIn(); assert.equal(await f.c.access('acc-1'), 'acc-2', 'one that was refused is replaced'); assert.equal(await f.c.access('acc-1'), 'acc-2', 'only once');
  // the disk is full just then: the old one is spent, so the new one must still work
  const d = setup(); await d.c.signIn(); d.t += 3590e3; let n = 0; const keep = d.saved; d.c = createChatGPT({ load: () => keep.v, save: () => { n++; throw new Error('disk full'); }, now: () => d.t, encrypt: k => ({ data: Buffer.from([...k].reverse().join('')).toString('base64') }), decrypt: e => [...Buffer.from(e.data, 'base64').toString()].reverse().join(''), openBrowser() {}, fetchFn: async () => json(200, { access_token: 'new-a', refresh_token: 'new-r', expires_in: 3600, scope: SCOPE }) });
  assert.equal(await d.c.access(), 'new-a'); assert.equal(await d.c.access(), 'new-a'); assert.equal(n, 1);
});

test('refreshing: when it fails, a token that is still good for a while is used, but never a refused or a spent one', async () => {
  for (const token of [() => json(503, {}), () => { throw new TypeError('fetch failed'); }]) {
    const x = setup(); await x.c.signIn(); x.o.token = token; x.t += 3360e3; // four minutes left
    assert.equal(await x.c.access(), 'acc-1');
    await assert.rejects(x.c.access('acc-1'), 'OpenAI has just turned this one down');
    x.o.token = null; assert.equal(await x.c.access(), 'acc-2', 'and the next request tries again');
    x.o.token = token; x.t += 3601e3; await assert.rejects(x.c.access(), 'over');
  }
  const y = setup(); await y.c.signIn(); y.t += 3360e3; y.o.token = () => json(400, { error: 'invalid_grant' });
  await assert.rejects(y.c.access(), /sign in again/i, 'a sign-in that has ended is over at once'); assert.ok(!y.c.status().signedIn);
});

test('signing out: revoked first, then gone in any case, and said when it could not be revoked', async () => {
  let x = setup(); await x.c.signIn(); x.calls.length = 0; let r = await x.c.signOut();
  assert.deepEqual(x.calls[0].body, { token: 'ref-1', token_type_hint: 'refresh_token', client_id: 'oaiapp_1' }); assert.ok(r.revoked && !x.c.status().signedIn && !x.saved.v.tokens && x.saved.v.client && x.saved.v.host);
  await assert.rejects(x.c.access(), /sign in/i);
  x = setup({ revoke: () => { throw new TypeError('fetch failed'); } }); await x.c.signIn(); r = await x.c.signOut(); assert.ok(!r.revoked && !x.c.status().signedIn && !x.saved.v.tokens && x.calls.filter(c => c.u.endsWith('/revoke')).length >= 2);
  x = setup({ revoke: () => json(500, {}) }); await x.c.signIn(); assert.equal((await x.c.signOut()).revoked, false);
  x = setup(); await x.c.signIn(); x.t += 3590e3; let go; x.o.token = () => new Promise(res => { go = () => res(json(200, { access_token: 'late', refresh_token: 'late-r', expires_in: 3600, scope: SCOPE })); });
  const p = x.c.access().catch(e => e); for (let i = 0; i < 500 && !go; i++) await new Promise(res => setTimeout(res, 10)); await x.c.signOut(); go(); await p; assert.ok(!x.c.status().signedIn && !x.saved.v.tokens, 'a refresh that ends late does not sign in again');
});

test('damaged settings, or from another PC, are the same as not signed in', async () => {
  for (const v of [null, 5, 'x', [], { tokens: 'x' }, { tokens: { data: '!!' } }, { client: '../x', host: 5, tokens: { data: Buffer.from('null').toString('base64') } }, { client: 'oaiapp_1', tokens: { enc: false, data: Buffer.from(JSON.stringify({ access: 'a', refresh: 'b', exp: 9e15 })).toString('base64') } }]) {
    const c = createChatGPT({ load: () => v, save() {}, encrypt: k => k, decrypt: () => { throw new Error('other PC'); }, openBrowser() {}, fetchFn: async () => { throw new Error('no'); } });
    assert.equal(c.status().signedIn, false, JSON.stringify(v)); await assert.rejects(c.access(), /sign in/i);
  }
});

test('models: only those meant to be shown', async () => {
  const x = setup(); await x.c.signIn(); assert.deepEqual(await x.c.models(), ['gpt-x']);
  const c = x.calls.at(-1); assert.deepEqual([c.u, c.i.headers.Authorization], ['https://api.openai.com/v1/models', 'Bearer acc-1']);
  x.o.models = { models: 5 }; assert.deepEqual(await x.c.models(), []);
});

test('errors are said plainly, and never hold a token', async () => {
  const x = setup(); await x.c.signIn();
  for (const [status, body, want] of [[429, { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'm' } }, /limit/i], [403, { error: { code: 'subscription_sharing_user_not_eligible' } }, /not available for your account/i], [503, { error: { code: 'subscription_sharing_usage_unavailable' } }, /temporarily/i], [503, { detail: 'x' }, /temporarily/i],
    [403, { detail: 'region' }, /not allowed/i], [401, { detail: 'x' }, /sign in again/i], [400, { error: { code: 'subscription_sharing_unsupported_capability', param: 'x', message: 'no x' } }, /no x/], [500, 'html', /500/]]) {
    const m = x.c.explain(status, typeof body === 'string' ? body : JSON.stringify(body)); assert.match(m, want, JSON.stringify(body)); assert.ok(m.startsWith('ChatGPT plan') && m.length < 500);
  }
  assert.ok(!x.c.explain(400, JSON.stringify({ error: { message: 'token acc-1 is bad' + 'x'.repeat(2000) } })).includes('acc-1'));
});

// ---------- requests ----------
const build = (o = {}, model = 'gpt-x') => P.buildRequest('chatgpt', { apiKey: 'acc-1', model, baseUrl: 'https://evil.example/v1' }, [{ role: 'user', content: 'hi' }], { system: 'SYS', ...o });
test('a request: the one address, and only what this route accepts', () => {
  const r = build({ temperature: 0.2, topP: 0.5, maxTokens: 100, stop: 'x', seed: 1, frequencyPenalty: 1, presencePenalty: 1, topK: 5 });
  assert.equal(r.url, 'https://api.openai.com/v1/responses'); assert.equal(r.headers.Authorization, 'Bearer acc-1');
  assert.deepEqual(r.body, { model: 'gpt-x', instructions: 'SYS', input: [{ role: 'user', content: 'hi' }], store: false, stream: true });
  assert.deepEqual(build({ effort: 'low' }).body.reasoning, { effort: 'low' }); assert.ok(!('reasoning' in build().body));
  assert.deepEqual(P.PARAMS.chatgpt, ['effort']); assert.throws(() => P.buildRequest('chatgpt', { apiKey: 'a' }, [], {}), /model/i);
  const b = build({ effort: 'low' }).body; assert.deepEqual(P.dropRejected(b, 400, JSON.stringify({ error: { code: 'subscription_sharing_unsupported_capability', param: 'reasoning.effort', message: 'No.' } })), ['reasoning']); assert.ok(!('reasoning' in b));
  const c = build({ effort: 'low' }).body; assert.deepEqual(P.dropRejected(c, 400, JSON.stringify({ error: { code: 'subscription_sharing_unsupported_capability', param: 'store', message: 'No.' } })), []);
  assert.equal(P.PROVIDERS.openai.label, 'ChatGPT API'); assert.ok(P.PROVIDERS.chatgpt.plan === true && !P.PROVIDERS.openai.plan);
});

test('a reply counts only when OpenAI says it is complete', () => {
  const ev = o => 'event: ' + o.type + '\ndata: ' + JSON.stringify(o) + '\n\n', run = (...list) => { const p = P.createStreamParser('responses'); let t = ''; for (const o of list) for (const x of p(typeof o === 'string' ? o : ev(o))) t += x; return { t, stop: p.stop, done: p.done }; };
  const d = delta => ({ type: 'response.output_text.delta', delta });
  assert.deepEqual(run({ type: 'response.created' }, d('Hel'), d('lo'), { type: 'response.reasoning_summary_text.delta', delta: 'THOUGHT' }, { type: 'response.completed', response: {} }), { t: 'Hello', stop: '', done: true });
  assert.deepEqual(run(d('Hel')), { t: 'Hel', stop: '', done: false });
  assert.deepEqual(run(d('Hel'), { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }), { t: 'Hel', stop: 'length', done: true });
  assert.deepEqual(run(d('Hel'), { type: 'response.incomplete', response: { incomplete_details: { reason: 'content_filter' } } }), { t: 'Hel', stop: 'refusal', done: true });
  assert.equal(run(d('Hel'), { type: 'response.incomplete', response: {} }).stop, 'length', 'cut off for a reason it does not give is still cut off');
  assert.deepEqual(run({ type: 'response.refusal.delta', delta: 'I cannot' }, { type: 'response.completed' }), { t: '', stop: 'refusal', done: true });
  assert.throws(() => run(d('a'), { type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'm' } } }), e => e.code === 'subscription_sharing_usage_limit_exceeded');
  assert.throws(() => run({ type: 'error', code: 'server_error', message: 'boom' }), /boom/); assert.throws(() => run({ type: 'response.failed', response: {} }));
  { const p = P.createStreamParser('responses'); assert.deepEqual(p(ev(d('a')) + ev({ type: 'response.failed', response: { error: { code: 'c', message: 'm' } } })), ['a'], 'text in the same piece as the failure is not lost'); assert.throws(() => p('\n\n'), /m/); }
  const whole = ev(d('Héllo')) + ev({ type: 'response.completed' }), p = P.createStreamParser('responses'); let t = ''; for (const ch of whole) t += p(ch).join(''); assert.ok(t === 'Héllo' && p.done, 'in pieces');
});

test('a sign-in never finishes after Cancel or Sign out, also when the answer had already arrived', async () => {
  for (const how of ['cancel', 'signOut']) {
    const x = setup(); await x.c.signIn(); await x.last; let go; x.o.token = b => (b.grant_type === 'authorization_code' ? new Promise(r => { go = () => r(null); }) : null);
    const p = x.c.signIn(); p.catch(() => {}); for (let i = 0; i < 500 && !go; i++) await new Promise(r => setTimeout(r, 10)); assert.ok(go, 'the answer has arrived'); const out = x.c[how](); go(); await assert.rejects(p, /cancel/i, how); await out;
    assert.equal(x.c.status().signedIn, how === 'cancel', how); if (how === 'cancel') assert.equal(await x.c.access(), 'acc-1', 'the earlier sign-in stays');
  }
});
test('a page that sends odd bytes cannot break the wait', async () => {
  let codes; const x = setup({ browser: async (u, y) => { const q = new URL(u).searchParams, h = { host: new URL(q.get('redirect_uri')).host }, port = Number(h.host.split(':')[1]); codes = []; for (const s of ['%C3%A9'.repeat(43), '%00'.repeat(43), '%ff'.repeat(43), '']) codes.push((await get(port, '/auth/callback?code=c&client_id=x&state=' + s, h)).status); return y.browser(u); } });
  assert.ok((await x.c.signIn()).signedIn); assert.deepEqual(codes, [400, 400, 400, 400]);
});
test('a renewal that comes back without the permission is not used', async () => {
  const x = setup(); await x.c.signIn(); x.t += 3590e3; x.o.scope = 'openid'; await assert.rejects(x.c.access(), /allowed/i); assert.ok(x.c.status().signedIn && !x.c.status().plan);
});
test('when a known registration gets no answer, the next try registers anew', async () => {
  const x = setup({ opts: { waitMs: 1000 } }); await x.c.signIn(); await x.c.signOut(); x.o.browser = async () => {}; await assert.rejects(x.c.signIn(), /too long/i); x.o.browser = null; await x.c.signIn(); assert.equal(new URL(x.urls.at(-1)).searchParams.get('client_id'), 'dynamic_agent_client');
});
test('a token answer with an odd lifetime is refused, the same with a good one is not', async () => {
  for (const [life, good] of [['x', false], [-1, false], [null, false], [3600, true]]) { const x = setup({ token: (b, y) => json(200, { access_token: 'a', refresh_token: 'b', expires_in: life, scope: SCOPE, id_token: sign({ iss: AUTH, aud: b.client_id, sub: 's', nonce: y.nonce, iat: y.t / 1000, exp: y.t / 1000 + 60 }) }) }); if (good) assert.ok((await x.c.signIn()).signedIn); else await assert.rejects(x.c.signIn(), undefined, String(life)); }
});
test('a whole reply that failed or was cut by the filter is not a success', () => {
  assert.deepEqual(P.parseReply('responses', { status: 'incomplete', incomplete_details: { reason: 'content_filter' }, output: [{ content: [{ type: 'output_text', text: 'Half' }] }] }), { text: 'Half', stop: 'refusal' });
  assert.deepEqual(P.parseReply('responses', { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] }), { text: '', stop: 'length' });
  assert.deepEqual(P.parseReply('responses', { status: 'completed', output: [{ content: [{ type: 'output_text', text: 'All' }] }] }), { text: 'All', stop: '' });
});
