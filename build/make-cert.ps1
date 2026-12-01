# Makes this PC's own code-signing certificate for Scripty (run: npm run cert). build/sign.js uses it for every build.
# The private key stays in your Windows account and cannot be exported. Nothing is added to a trusted list: that is your decision (README).
$ErrorActionPreference = 'Stop'
$subject = 'CN=Scripty'
$cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Where-Object { $_.Subject -eq $subject -and $_.Issuer -eq $subject -and $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date).AddDays(30) } | Sort-Object NotAfter -Descending | Select-Object -First 1
if ($cert) { Write-Host 'This PC already has one; nothing new was made.' }
else {
  $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $subject -FriendlyName 'Scripty code signing (self-signed)' -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 -KeyExportPolicy NonExportable -CertStoreLocation Cert:\CurrentUser\My -NotAfter (Get-Date).AddYears(5)
}
# Windows also leaves a copy of the public part among the intermediate authorities, where it has no use.
Get-ChildItem Cert:\CurrentUser\CA | Where-Object { $_.Thumbprint -eq $cert.Thumbprint -and -not $_.HasPrivateKey } | Remove-Item
$dist = Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$out = Join-Path $dist 'Scripty-certificate.cer'
Export-Certificate -Cert $cert -FilePath $out | Out-Null # the public half only
Write-Host "Thumbprint  $($cert.Thumbprint)"
Write-Host "Valid until $($cert.NotAfter.ToString('yyyy-MM-dd'))"
Write-Host "Public part $out"
