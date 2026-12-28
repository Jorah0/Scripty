/* ChatGPT plan: "Continue with ChatGPT", OpenAI's documented sign-in for open-source, locally run apps, so that requests use the user's own plan.
   The addresses are constants. Tokens are kept encrypted or not at all, and reach nothing but OpenAI. Design: docs/superpowers/specs/2026-11-29-ai-apps-design.md */
'use strict';
const http = require('http');
const crypto = require('crypto');

const AUTH = 'https://auth.openai.com', API = 'https://api.openai.com', RESOURCE = API + '/v1';
const PLAN = 'chatgpt.tokens.use.direct', SCOPE = 'openid profile email offline_access resource.invoke ' + PLAN;
const MAX_ANSWER = 1024 * 1024, EARLY = 300000, SKEW = 5;
const SPENT = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']); // only a new sign-in helps
const rand = () => crypto.randomBytes(32).toString('base64url');
const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const same = (a, b) => { if (typeof a !== 'string') return false; const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
class Told extends Error {}

function createChatGPT({ load, save, encrypt, decrypt, openBrowser, fetchFn, now = Date.now, waitMs = 5 * 60 * 1000, askMs = 30000, pause = ms => new Promise(r => setTimeout(r, ms)), onChange = () => {} }) {
  const raw = load(), c = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}, isClient = v => typeof v === 'string' && /^[\w-]{1,200}$/.test(v);
  const cfg = { host: typeof c.host === 'string' && /^urn:uuid:[0-9a-f-]{36}$/.test(c.host) ? c.host : '', client: isClient(c.client) ? c.client : '', email: text(c.email, 200), plan: c.plan === true, noticed: c.noticed === true };
  let tokens = null, attempt = null, refreshing = null, round = 0;
  try { const t = JSON.parse(decrypt(c.tokens)); if (t && typeof t.access === 'string' && typeof t.refresh === 'string' && Number.isFinite(t.exp) && cfg.client) { tokens = t; cfg.tokens = c.tokens; } } catch { /* none, or kept on another PC or account */ }
  /** tokens are in cfg only encrypted. */
  function keep() {
    if (tokens) { const e = encrypt(JSON.stringify(tokens)); if (!e) throw new Told('This PC cannot encrypt the sign-in, so Scripty does not keep it.'); cfg.tokens = e; } else delete cfg.tokens;
    save(cfg);
  }
  const forget = () => { tokens = null; round++; try { keep(); } catch { /* the disk: gone from memory in any case */ } onChange(); };

  // ---------- OpenAI ----------
  /** One request to one of the constants above. No redirects, a limit on time and size. */
  async function ask(url, o = {}) {
    if (!url.startsWith(AUTH + '/') && !url.startsWith(API + '/')) throw new Error('Not allowed.');
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), askMs);
    try {
      const res = await fetchFn(url, { ...o, redirect: 'error', signal: ctrl.signal });
      let size = 0; const parts = [], reader = res.body && res.body.getReader();
      for (let r; reader && !(r = await reader.read()).done;) { size += r.value.length; if (size > MAX_ANSWER) { ctrl.abort(); throw new Error('too large'); } parts.push(r.value); }
      const body = Buffer.concat(parts).toString('utf8');
      let j = null; try { j = JSON.parse(body); } catch { /* not JSON */ }
      return { ok: res.ok, status: res.status, j, body };
    } catch { throw new Told('Could not reach ChatGPT. Check your internet connection.'); } finally { clearTimeout(t); }
  }
  const form = (url, fields) => ask(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(fields).toString() });
  const grants = j => typeof j.scope === 'string' && j.scope.split(' ').includes(PLAN);
  const usable = j => j && ['access_token', 'refresh_token'].every(k => typeof j[k] === 'string' && j[k] && j[k].length < 20000) && Number.isFinite(j.expires_in) && j.expires_in > 0;
  const bearer = j => ({ access: j.access_token, refresh: j.refresh_token, exp: now() + j.expires_in * 1000 });
  /** Is this really OpenAI's statement, for us, about this sign-in? */
  async function checkId(token, client, nonce) {
    const no = () => { throw new Told('The sign-in could not be checked, so it was not used. Try again.'); };
    if (typeof token !== 'string' || token.length > 50000) no();
    const [h, b, s, more] = token.split('.');
    let head, claims;
    try { head = JSON.parse(Buffer.from(h, 'base64url')); claims = JSON.parse(Buffer.from(b, 'base64url')); } catch { no(); }
    if (!s || more !== undefined || !head || head.alg !== 'RS256' || typeof head.kid !== 'string' || !claims || typeof claims !== 'object') no();
    const r = await ask(AUTH + '/.well-known/jwks.json'), list = r.j && Array.isArray(r.j.keys) ? r.j.keys : [];
    const jwk = list.find(k => k && k.kid === head.kid && k.kty === 'RSA' && (k.use === undefined || k.use === 'sig'));
    let good = false;
    try { good = !!jwk && crypto.verify('RSA-SHA256', Buffer.from(h + '.' + b), crypto.createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' }), Buffer.from(s, 'base64url')); } catch { /* not a key */ }
    const t = now() / 1000, aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!good || claims.iss !== AUTH || aud.length !== 1 || aud[0] !== client || !(claims.exp > t - SKEW) || !(claims.iat <= t + 300) || !same(claims.nonce, nonce) || typeof claims.sub !== 'string' || !claims.sub) no();
    return claims;
  }

  // ---------- signing in ----------
  /** A page that shows nothing of the request, and a listener that exists only while the browser is open. */
  function listen(state) {
    let done, fail, over = false;
    const result = new Promise((a, b) => { done = a; fail = b; }); result.catch(() => {});
    const s = http.createServer({ requestTimeout: 10000, maxHeaderSize: 32768 }, (req, res) => {
      const say = (status, t) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'", connection: 'close' }); res.end('<!doctype html><meta charset="utf-8"><title>Scripty</title><p>' + t + '</p>'); };
      const p = s.address() && s.address().port;
      if (req.headers.host !== '127.0.0.1:' + p || req.headers.origin !== undefined) return say(403, 'Not allowed.');
      let u; try { u = new URL(req.url, 'http://127.0.0.1'); } catch { return say(400, 'Not a sign-in.'); }
      if (u.pathname !== '/auth/callback') return say(404, 'Not found.');
      if (req.method !== 'GET') return say(405, 'Not allowed.');
      const q = u.searchParams;
      if (q.getAll('state').length !== 1 || !same(q.get('state'), state)) return say(400, 'This is not the sign-in Scripty is waiting for.'); // checked before anything else; the real one can still come
      if (over) return say(400, 'This sign-in is over.');
      over = true;
      say(200, 'You can close this page and go back to Scripty.');
      done({ code: q.get('code'), client: q.get('client_id'), error: q.get('error') });
    });
    s.maxConnections = 16;
    return new Promise((ok, no) => { s.once('error', () => no(new Told('Scripty could not wait for the sign-in on this PC.'))); s.listen(0, '127.0.0.1', () => ok({ port: s.address().port, result, fail, close: () => { s.close(); setTimeout(() => s.closeAllConnections(), 200).unref(); } })); });
  }
  async function signIn() {
    if (attempt) throw new Told('A sign-in is already open in your browser.');
    if (!encrypt('test')) throw new Told('This PC cannot encrypt the sign-in, so Scripty does not keep it.');
    const mine = attempt = { cancel: () => { mine.cancelled = true; } };
    let door, timer;
    try {
      onChange();
      const state = rand(), nonce = rand(), verifier = rand(), old = cfg.client, was = tokens && !cfg.plan;
      const host = cfg.host || 'urn:uuid:' + crypto.randomUUID();
      door = await listen(state);
      if (mine.cancelled) throw new Told('The sign-in was cancelled.');
      mine.cancel = () => { mine.cancelled = true; door.fail(new Told('The sign-in was cancelled.')); };
      timer = setTimeout(() => { if (old && !tokens) { cfg.client = ''; try { save(cfg); } catch { /* next time */ } } door.fail(new Told('The sign-in took too long.')); }, waitMs); // perhaps Scripty was disconnected there: the next try registers anew
      if (!cfg.host) { cfg.host = host; save(cfg); } // the same for every sign-in on this PC
      const redirect = 'http://127.0.0.1:' + door.port + '/auth/callback', u = new URL(AUTH + '/api/accounts/authorize');
      u.search = new URLSearchParams({ client_id: old || 'dynamic_agent_client', ...(old ? {} : { agent_name_hint: 'Scripty' }), ext_agent_host_id: host, ...(old && cfg.email ? { login_hint: cfg.email } : {}), ...(was ? { prompt: 'consent' } : {}),
        response_type: 'code', redirect_uri: redirect, scope: SCOPE, resource: RESOURCE, state, nonce, code_challenge_method: 'S256', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url') });
      Promise.resolve().then(() => openBrowser(u.href)).catch(() => door.fail(new Told('Your browser could not be opened.')));
      const back = await door.result;
      if (back.error) throw new Told(back.error === 'access_denied' ? 'The sign-in was declined.' : 'ChatGPT did not complete the sign-in.');
      const client = old || back.client;
      if (!isClient(client) || typeof back.code !== 'string' || !back.code) throw new Told('ChatGPT did not complete the sign-in.');
      if (old && back.client && back.client !== old) throw new Told('The answer was for another sign-in.');
      const r = await form(AUTH + '/api/accounts/oauth/token', { grant_type: 'authorization_code', client_id: client, code: back.code, code_verifier: verifier, redirect_uri: redirect, resource: RESOURCE });
      if (!r.ok || !usable(r.j)) throw new Told('ChatGPT did not complete the sign-in (' + r.status + '). Try again.');
      const id = await checkId(r.j.id_token, client, nonce);
      if (mine.cancelled) throw new Told('The sign-in was cancelled.');
      const before = { ...cfg }, had = tokens;
      try { tokens = bearer(r.j); round++; Object.assign(cfg, { client, email: text(id.email, 200), plan: grants(r.j) }); keep(); }
      catch (e) { tokens = had; for (const k of Object.keys(cfg)) delete cfg[k]; Object.assign(cfg, before); throw e instanceof Told ? e : new Told('The sign-in could not be saved.'); }
      return status();
    } finally { clearTimeout(timer); if (door) door.close(); attempt = null; onChange(); }
  }

  // ---------- using it ----------
  /** The token for a request. refused: one that OpenAI has just turned down. */
  async function access(refused) {
    if (!tokens) throw new Told('Sign in with ChatGPT on the AI page first.');
    if (!cfg.plan) throw new Told('You are signed in, but Scripty is not allowed to use your ChatGPT plan. Allow it on the AI page.');
    if (tokens.exp - now() > EARLY && tokens.access !== refused) return tokens.access;
    if (!refreshing) refreshing = refresh().finally(() => { refreshing = null; });
    try { await refreshing; } catch (e) { if (!tokens || tokens.access === refused || tokens.exp - now() < 60000) throw e; } // still good for a minute or more: use it, the next request tries again
    if (!tokens) throw new Told('Sign in again with ChatGPT on the AI page.');
    if (!cfg.plan) throw new Told('Scripty is no longer allowed to use your ChatGPT plan. Allow it on the AI page.');
    return tokens.access;
  }
  async function refresh() {
    const mine = round, r = await form(AUTH + '/api/accounts/oauth/token', { grant_type: 'refresh_token', client_id: cfg.client, refresh_token: tokens.refresh, resource: RESOURCE });
    if (mine !== round) return; // signed out, or in again, meanwhile
    if (r.ok && usable(r.j)) {
      tokens = bearer(r.j);
      if (typeof r.j.scope === 'string') cfg.plan = grants(r.j);
      try { keep(); } catch { /* the old one is spent: the new one still works until Scripty closes */ }
      return onChange();
    }
    const code = r.j && (typeof r.j.error === 'string' ? r.j.error : r.j.error && r.j.error.code);
    if (!r.ok && SPENT.has(code)) { forget(); throw new Told('Your ChatGPT sign-in has ended. Sign in again on the AI page.'); }
    throw new Told('ChatGPT could not renew the sign-in (' + r.status + '). Try again.');
  }
  async function signOut() {
    if (attempt) attempt.cancel(); // a sign-in that is still open must not undo this
    const t = tokens, client = cfg.client;
    let revoked = !t;
    forget(); // first here: nothing is sent with it any more
    for (let i = 0; t && !revoked && i < 3; i++) {
      try { const r = await form(AUTH + '/api/accounts/oauth/revoke', { token: t.refresh, token_type_hint: 'refresh_token', client_id: client }); if (r.ok) revoked = true; else if (r.status < 500) break; } catch { /* again */ }
      if (!revoked) await pause(1000 * (i + 1));
    }
    return { ...status(), revoked };
  }
  const status = () => ({ signedIn: !!tokens, plan: !!tokens && cfg.plan, email: tokens ? cfg.email : '', first: !!tokens && cfg.plan && !cfg.noticed, busy: !!attempt });
  /** What an answer that is not a reply means. Never with a token in it. */
  function explain(status_, body, code) {
    let j = null; try { j = JSON.parse(body); } catch { /* not JSON */ }
    const e = (j && j.error) || {}, why = code || (typeof e.code === 'string' ? e.code : ''), said = typeof e === 'string' ? e : e.message || '';
    if (why === 'subscription_sharing_usage_limit_exceeded') return 'ChatGPT plan: usage limit reached. Nothing else was used in its place. See your usage in ChatGPT settings.';
    if (why === 'subscription_sharing_user_not_eligible') return 'ChatGPT plan: using the plan in apps is not available for your account.';
    if (/_unavailable$/.test(why) || status_ === 503) return 'ChatGPT plan: temporarily unavailable. Try again in a minute.';
    if (status_ === 401 || why === 'subscription_sharing_invalid_user') return 'ChatGPT plan: the sign-in was not accepted. Sign in again on the AI page.';
    if (status_ === 403) return 'ChatGPT plan: this is not allowed for your account or region.';
    if (status_ === 429) return 'ChatGPT plan: too many requests. Try again in a minute.';
    let words = text(said, 300); for (const t of tokens ? [tokens.access, tokens.refresh] : []) words = words.split(t).join('[token]');
    return 'ChatGPT plan' + (status_ ? ' (' + status_ + ')' : '') + ': ' + (words || text(why, 80) || 'the request failed.');
  }
  return {
    signIn, signOut, access, status, explain, cancel: () => { if (attempt) attempt.cancel(); },
    noticed() { cfg.noticed = true; save(cfg); return status(); },
    async models() {
      const r = await ask(API + '/v1/models', { headers: { Authorization: 'Bearer ' + (await access()) } });
      if (!r.ok) throw new Told(explain(r.status, r.body));
      return [...new Set((r.j && Array.isArray(r.j.models) ? r.j.models : []).filter(m => m && m.visibility === 'list' && typeof m.slug === 'string' && /^[\w.:-]{1,100}$/.test(m.slug)).map(m => m.slug))];
    },
  };
}
module.exports = { createChatGPT, AUTH, API };
