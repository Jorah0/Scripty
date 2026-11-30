/* How two Scriptys link: both prove they know the code shown on the other screen without ever sending it, and the key travels sealed under it. */
'use strict';
const crypto = require('crypto');

const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U: nothing to confuse. 10 of them are 50 bits.
const CODE_LENGTH = 10;
const newCode = () => Array.from({ length: CODE_LENGTH }, () => LETTERS[crypto.randomInt(32)]).join('');
/** What a person typed, as the code it means. '' when it cannot be one. */
function cleanCode(v) {
  const c = String(v == null ? '' : v).toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return c.length === CODE_LENGTH && [...c].every(x => LETTERS.includes(x)) ? c : '';
}
const nonce = () => crypto.randomBytes(16).toString('base64url');
const isNonce = v => typeof v === 'string' && /^[\w-]{22}$/.test(v);
/** Slow on purpose: someone who records a proof cannot try codes against it at any useful speed. */
function keys(code, c, s) {
  return new Promise((resolve, reject) => crypto.scrypt(code, 'scripty-link|' + c + '|' + s, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? reject(e) : resolve({ mac: k.subarray(0, 32), enc: k.subarray(32) }))));
}
const proof = (mac, who) => crypto.createHmac('sha256', mac).update(who) /* the key already depends on both random values */.digest('base64url');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
function seal(enc, o) {
  const iv = crypto.randomBytes(12), x = crypto.createCipheriv('aes-256-gcm', enc, iv), body = Buffer.concat([x.update(JSON.stringify(o), 'utf8'), x.final()]);
  return Buffer.concat([iv, x.getAuthTag(), body]).toString('base64url');
}
function open(enc, box) {
  const b = Buffer.from(String(box), 'base64url'), x = crypto.createDecipheriv('aes-256-gcm', enc, b.subarray(0, 12), { authTagLength: 16 });
  x.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([x.update(b.subarray(28)), x.final()]).toString('utf8'));
}
/** A link's connection: TLS with the shared key. Each side proves it has the key and neither sends it, so a machine in between learns nothing. */
const TLS = { ciphers: 'ECDHE-PSK-CHACHA20-POLY1305', minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2' };
const psk = key => crypto.createHash('sha256').update(key).digest();

module.exports = { newCode, cleanCode, nonce, isNonce, keys, proof, same, seal, open, psk, TLS, CODE_LENGTH };
