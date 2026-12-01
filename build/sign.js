// Signs each Windows file electron-builder makes (package.json, win.signtoolOptions.sign). Which certificate:
//   SCRIPTY_SIGN_SHA1 set: exactly that one (a public certificate), with a timestamp; anything else than a valid result stops the build.
//   otherwise: this PC's own self-signed "CN=Scripty" (npm run cert). None there: the file stays unsigned, and that is said.
// The key never leaves the Windows certificate store; nothing is sent but, for a public certificate, the file's hash to the timestamp server.
'use strict';
const { spawnSync } = require('child_process');

const PS = String.raw`
try {
$ErrorActionPreference = 'Stop'
$file = $env:SCRIPTY_FILE
$sha = $env:SCRIPTY_SHA1
if ($sha) {
  $cert = Get-ChildItem Cert:\CurrentUser\My, Cert:\LocalMachine\My | Where-Object { $_.Thumbprint -eq $sha -and $_.HasPrivateKey } | Select-Object -First 1
  if (-not $cert) { throw 'SCRIPTY_SIGN_SHA1 names a certificate that is not in the Windows store with its key' }
} else {
  $now = Get-Date
  $cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Where-Object { $_.Subject -eq $env:SCRIPTY_SUBJECT -and $_.Issuer -eq $_.Subject -and $_.HasPrivateKey -and $_.NotBefore -le $now -and $_.NotAfter -gt $now } | Sort-Object NotAfter -Descending | Select-Object -First 1
  if (-not $cert) { 'NONE'; exit 0 }
}
$how = @{ LiteralPath = $file; Certificate = $cert; HashAlgorithm = 'SHA256' }
if ($sha) { $how.TimestampServer = 'http://timestamp.digicert.com' }
Set-AuthenticodeSignature @how | Out-Null
$got = Get-AuthenticodeSignature -LiteralPath $file
if (-not $got.SignerCertificate -or $got.SignerCertificate.Thumbprint -ne $cert.Thumbprint -or $got.Status -eq 'HashMismatch') { throw "not signed: $($got.Status) $($got.StatusMessage)" }
if ($sha -and ($got.Status -ne 'Valid' -or -not $got.TimeStamperCertificate)) { throw "the signature is not valid or has no timestamp: $($got.Status) $($got.StatusMessage)" }
'SIGNED ' + $cert.Thumbprint
} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }
`;

function signFile(file, { subject = 'CN=Scripty', sha1 = process.env.SCRIPTY_SIGN_SHA1 || '', prelude = '' } = {}) { // prelude: the tests' stand-ins for PowerShell's certificate commands
  const sha = sha1.replace(/[^0-9a-f]/gi, '').toUpperCase(); // copied from Windows it has spaces and an invisible mark
  if (sha1.trim() && sha.length !== 40) throw new Error('SCRIPTY_SIGN_SHA1 is not a certificate thumbprint (40 hex digits)');
  const env = { ...process.env, SCRIPTY_FILE: file, SCRIPTY_SUBJECT: subject, SCRIPTY_SHA1: sha };
  for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k]; // started from PowerShell 7, 5.1 would load 7's modules
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from("$ProgressPreference='SilentlyContinue'\n" + prelude + PS, 'utf16le').toString('base64')], { env, encoding: 'utf8', windowsHide: true, timeout: 180000 });
  const out = (r.stdout || '').trim();
  if (r.status === 0 && out === 'NONE') return false;
  if (r.status === 0 && /^SIGNED [0-9A-F]{40}$/.test(out)) return out.slice(7);
  throw new Error('Signing ' + file + ' failed: ' + ((r.error && r.error.message) || (r.stderr || out).trim()));
}

// electron-builder takes any hook that returns as "signed" and leaves a certificate named its own way to the hook: refuse it rather than sign with another.
async function sign(config, packager, how) {
  const named = (config.options && config.options.signtoolOptions) || {};
  if (config.cscInfo || process.env.CSC_LINK || process.env.WIN_CSC_LINK || named.certificateFile || named.certificateSha1 || named.certificateSubjectName) throw new Error('CSC_LINK and electron-builder’s certificate options are not used here: put the certificate in the Windows store and set SCRIPTY_SIGN_SHA1 to its thumbprint');
  const by = signFile(config.path, how);
  if (!by && packager && packager.forceCodeSigning) throw new Error('forceCodeSigning is on and this PC has no certificate (npm run cert, or SCRIPTY_SIGN_SHA1)');
  console.log(by ? '  • signed by ' + by + '  ' + config.path : '  • NOT SIGNED (no certificate on this PC; npm run cert makes one)  ' + config.path);
}

module.exports = { sign, signFile };
