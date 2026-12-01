const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f));
const text = f => read(f).toString('utf8').replace(/\r\n/g, '\n');
const pngSize = b => { assert.equal(b.toString('latin1', 1, 4), 'PNG'); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); };
const bmpSize = b => { assert.equal(b.toString('latin1', 0, 2), 'BM'); return b.readInt32LE(18) + 'x' + b.readInt32LE(22) + 'x' + b.readUInt16LE(28); };
const RES = 'android/app/src/main/res/';

// pixel(x, y) of an 8-bit RGB / RGBA PNG
function pixels(b) {
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), n = { 2: 3, 6: 4 }[b[25]], idat = [];
  assert.ok(b[24] === 8 && n && !b[28], 'a plain 8-bit PNG');
  for (let o = 8; o < b.length; o += 12 + b.readUInt32BE(o)) if (b.toString('latin1', o + 4, o + 8) === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + b.readUInt32BE(o)));
  const raw = zlib.inflateSync(Buffer.concat(idat)), row = w * n, out = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let i = 0; i < row; i++) {
    const a = i < n ? 0 : out[y * row + i - n], u = y ? out[(y - 1) * row + i] : 0, c = y && i >= n ? out[(y - 1) * row + i - n] : 0, p = a + u - c;
    const pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c);
    out[y * row + i] = raw[y * (row + 1) + 1 + i] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][raw[y * (row + 1)]];
  }
  return (x, y) => [...out.subarray((y * w + x) * n, (y * w + x) * n + n)];
}
const white = p => p.slice(0, 3).every(v => v > 225);
function ico() {
  const b = read('build/icon.ico'), all = {};
  for (let i = 0, o = 6; i < b.readUInt16LE(4); i++, o += 16) all[b[o] || 256] = b.subarray(b.readUInt32LE(o + 12), b.readUInt32LE(o + 12) + b.readUInt32LE(o + 8));
  return all;
}

test('every icon is there in its size', () => {
  const want = { 'build/icon.png': 1024, 'assets/icon.png': 256, 'src/remote/icon.png': 512, 'src/remote/icon-maskable.png': 512 };
  for (const [d, px] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) want[RES + 'mipmap-' + d + '/ic_launcher.png'] = px;
  for (const [f, px] of Object.entries(want)) {
    assert.equal(pngSize(read(f)), px + 'x' + px, f);
    const at = pixels(read(f)), k = px / 64, m = f.includes('maskable') ? 0.9 : 1, x = Math.floor((32 - 17 * m) * k);
    assert.ok(white(at(px >> 1, px >> 1)) && white(at(x, px >> 1)) && !white(at(Math.floor(24 * k), Math.floor(8 * k))), f + ' shows the S and the bars');
    assert.equal(at(0, 0)[3] ?? 255, f.includes('maskable') ? 255 : 0, f + ': corner');
  }
  const sizes = Object.keys(ico()).map(Number);
  assert.deepEqual(sizes, [16, 20, 24, 32, 40, 48, 64, 128, 256]);
  for (const s of sizes) {
    assert.equal(pngSize(ico()[s]), s + 'x' + s);
    const at = pixels(ico()[s]), bar = at(Math.floor(s * 15 / 64), s >> 1);
    assert.ok(white(at(s >> 1, s >> 1)), s + ': the S');
    assert.equal(bar[1] > 160, s >= 48, s + ': small sizes are drawn without bars, not shrunk');
  }
  assert.equal(bmpSize(read('build/installerSidebar.bmp')), '164x314x24'); // what NSIS takes
  assert.equal(bmpSize(read('build/installerHeader.bmp')), '150x57x24');
});

test('the window, the phone and the file show the same drawing', () => {
  const svg = text('build/icon.svg'), glyph = /<g fill="none".*<\/g><\/g>/.exec(svg)[0], logo = /<svg class="logo"[\s\S]*?<\/svg>/.exec(text('src/index.html'))[0];
  const stops = s => [...s.matchAll(/<stop offset="0?([^"]+)" stop-color="([^"]+)"/g)].map(m => [Number(m[1]), m[2]]);
  assert.ok(logo.includes(glyph), 'in-app logo');
  assert.equal(stops(svg).length, 3);
  assert.deepEqual(stops(logo), stops(svg));
  const fg = text(RES + 'drawable/ic_launcher_foreground.xml'), bg = text(RES + 'drawable/ic_launcher_background.xml');
  assert.deepEqual([...fg.matchAll(/pathData="([^"]+)"/g)].map(m => m[1]), [...svg.matchAll(/ d="([^"]+)"/g)].map(m => m[1]), 'Android');
  assert.deepEqual(['start', 'center', 'end'].map(k => new RegExp('android:' + k + 'Color="([^"]+)"').exec(bg)[1]), stops(svg).map(s => s[1]));
  assert.doesNotMatch(svg, /<text|font/, 'no font: it would look different on a PC without it');
  const adaptive = text(RES + 'mipmap-anydpi-v26/ic_launcher.xml');
  for (const [part, file] of [['background', 'background'], ['foreground', 'foreground'], ['monochrome', 'foreground']]) assert.ok(adaptive.includes('<' + part + ' android:drawable="@drawable/ic_launcher_' + file + '"'), part);
});

test('the phone page serves every icon its manifest names', () => {
  const icons = JSON.parse(text('src/remote/manifest.webmanifest')).icons, served = text('src/core/remote.js');
  assert.deepEqual(icons.map(i => i.purpose).sort(), ['any', 'maskable']);
  for (const i of icons) {
    assert.ok(served.includes("'" + i.src + "': ['remote" + i.src + "', 'image/png']"), i.src);
    assert.equal(pngSize(read('src/remote' + i.src)), i.sizes);
  }
});

const onWindows = { skip: process.platform !== 'win32' && 'Windows only' };
const tempExe = () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "scripty-sign [1] it's ")), 'a b.exe');
  fs.writeFileSync(file, 'MZ not a program');
  return file;
};

test('signing: none of our own only warns, a named one that is missing stops the build, and the file is untouched', onWindows, async () => {
  const { sign, signFile } = require('../build/sign.js'), file = tempExe(), subject = 'CN=Scripty test, no such certificate';
  assert.equal(signFile(file, { subject, sha1: '' }), false);
  for (const sha1 of ['0'.repeat(40), 'zzz', '???', 'not a thumbprint']) assert.throws(() => signFile(file, { subject, sha1 }), /: SCRIPTY_SIGN_SHA1 names|^Error: SCRIPTY_SIGN_SHA1 is not/, sha1);
  const was = process.env.SCRIPTY_SIGN_SHA1;
  process.env.SCRIPTY_SIGN_SHA1 = '0'.repeat(40);
  try { await assert.rejects(sign({ path: file }), /SCRIPTY_SIGN_SHA1/); } finally { if (was === undefined) delete process.env.SCRIPTY_SIGN_SHA1; else process.env.SCRIPTY_SIGN_SHA1 = was; }
  assert.equal(fs.readFileSync(file, 'utf8'), 'MZ not a program');
});

// PowerShell's own certificate commands replaced by functions (they win over cmdlets): nothing is signed and no certificate is needed.
const SHA = 'A'.repeat(40);
const fake = ({ cert = {}, status = 'Valid', signer = SHA, stamp = true } = {}) => {
  const c = { Thumbprint: SHA, Subject: 'CN=Scripty', Issuer: 'CN=Scripty', ...cert };
  return `function Get-ChildItem { [pscustomobject]@{ Thumbprint='${c.Thumbprint}'; Subject='${c.Subject}'; Issuer='${c.Issuer}'; HasPrivateKey=$${c.HasPrivateKey !== false}; NotBefore=(Get-Date).AddDays(${c.from ?? -1}); NotAfter=(Get-Date).AddDays(${c.to ?? 1}) } }
function Set-AuthenticodeSignature { param($LiteralPath, $Certificate, $HashAlgorithm, $TimestampServer) $global:ts = $TimestampServer; if ($HashAlgorithm -ne 'SHA256') { throw 'not SHA256' } }
function Get-AuthenticodeSignature { param($LiteralPath) [pscustomobject]@{ Status='${status}'; SignerCertificate=[pscustomobject]@{ Thumbprint='${signer}' }; TimeStamperCertificate=$(if ($global:ts -and $${stamp}) { 1 }) } }
`;
};

test('signing: only the intended certificate counts, and a public one must come out valid and timestamped', onWindows, () => {
  const { signFile } = require('../build/sign.js'), file = tempExe();
  const run = (sha1, o) => signFile(file, { sha1, prelude: fake(o) });
  assert.equal(run(SHA), SHA);
  assert.equal(run('‎' + 'aa '.repeat(20)), SHA, 'as Windows shows it');
  for (const o of [{ status: 'NotTrusted' }, { status: 'UnknownError' }, { status: 'HashMismatch' }, { stamp: false }, { signer: 'B'.repeat(40) }, { cert: { Thumbprint: 'B'.repeat(40) } }, { cert: { HasPrivateKey: false } }]) assert.throws(() => run(SHA, o), /Signing /, JSON.stringify(o));
  assert.equal(run('', { status: 'UnknownError' }), SHA, 'self-signed: Windows does not know the publisher');
  for (const o of [{ status: 'HashMismatch' }, { signer: 'B'.repeat(40) }]) assert.throws(() => run('', o), /not signed/, JSON.stringify(o));
  for (const cert of [{ Issuer: 'CN=Someone' }, { Subject: 'CN=Scripty2' }, { to: -0.5 }, { from: 0.5 }, { HasPrivateKey: false }]) assert.equal(run('', { cert }), false, JSON.stringify(cert));
});

test('signing: a certificate named the way electron-builder does it is refused, never replaced by ours', async () => {
  const { sign } = require('../build/sign.js'), file = tempExe(), no = /SCRIPTY_SIGN_SHA1/;
  await assert.rejects(sign({ path: file, cscInfo: { file: 'x.pfx', password: '' } }), no);
  for (const k of ['certificateFile', 'certificateSha1', 'certificateSubjectName']) await assert.rejects(sign({ path: file, options: { signtoolOptions: { [k]: 'x' } } }), no, k);
  for (const k of ['CSC_LINK', 'WIN_CSC_LINK']) {
    const was = process.env[k]; process.env[k] = 'x.pfx';
    try { await assert.rejects(sign({ path: file }), no, k); } finally { if (was === undefined) delete process.env[k]; else process.env[k] = was; }
  }
  if (process.platform === 'win32') await assert.rejects(sign({ path: file }, { forceCodeSigning: true }, { subject: 'CN=Scripty test, no such certificate', sha1: '' }), /forceCodeSigning/);
});

test('builds go through the signing hook, and no private key can be committed', () => {
  const win = JSON.parse(text('package.json')).build.win;
  if (!win.azureSignOptions) assert.deepEqual(win.signtoolOptions, { sign: './build/sign.js', signingHashAlgorithms: ['sha256'] }); // README: Azure replaces it
  const ignored = text('.gitignore').split('\n');
  for (const x of ['*.pfx', '*.p12', '*.pem', '*.key', '*.jks']) assert.ok(ignored.includes(x), x);
  const code = text('build/make-cert.ps1').replace(/^\s*#.*$/gm, '');
  assert.match(code, /KeyExportPolicy NonExportable/);
  assert.doesNotMatch(code, /\bRoot\b|TrustedPublisher|AuthRoot|addstore|X509Store|Import-\w+Certificate|Import-Certificate|PfxCertificate|\bPfx\b/i, 'trusting it is the user’s decision; the key stays');
});
