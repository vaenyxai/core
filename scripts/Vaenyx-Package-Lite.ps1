# Build from the explicit Lite allow-list. Never archive the working directory.
[CmdletBinding()]
param([string]$ExpectedTag)
$ErrorActionPreference = "Stop"
Push-Location (Join-Path $PSScriptRoot '..')
try {
  & node lite/build.mjs
  if ($LASTEXITCODE) { throw "Lite build failed." }
  $info = Get-Content -Raw -LiteralPath 'lite/dist/lite/version.json' | ConvertFrom-Json
  if ($info.edition -cne 'lite' -or $info.version -cnotmatch '^\d+\.\d+\.\d+\.\d+(-dev)?$') {
    throw 'Invalid Lite metadata.'
  }
  if ($ExpectedTag -and ($ExpectedTag -cne "v$($info.version)" -or $info.version.EndsWith('-dev'))) {
    throw 'Refusing to publish a DEV build or a mismatched Lite version.'
  }
  $files = @('SHA256SUMS')
  foreach ($line in Get-Content -LiteralPath 'lite/dist/SHA256SUMS') {
    if ($line -cnotmatch '^([a-f0-9]{64})  ([a-zA-Z0-9_./-]+)$') { throw 'Invalid hash list.' }
    $hash = $Matches[1]
    $name = $Matches[2]
    if ($name.StartsWith('/') -or $name.Contains('..') -or $name.StartsWith('-') -or $name -in $files) {
      throw 'Invalid Lite entry.'
    }
    if ((Get-FileHash -LiteralPath "lite/dist/$name" -Algorithm SHA256).Hash -ne $hash) {
      throw "Lite checksum failed for $name."
    }
    $files += $name
  }
  New-Item -ItemType Directory -Path release -Force | Out-Null
  $out = 'release/vaenyx-lite.zip'
  & tar.exe -a -cf $out -C lite/dist @files
  if ($LASTEXITCODE) { throw 'Lite zip failed.' }
  $packed = & tar.exe -tf $out
  if ($LASTEXITCODE -or (Compare-Object $files $packed -CaseSensitive)) { throw 'Unexpected Lite zip entries.' }
  $digest = (Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash.ToLowerInvariant()
  "$digest *vaenyx-lite.zip" | Set-Content -LiteralPath "$out.sha256" -Encoding ascii
  Write-Host "Verified Lite $($info.version) with $($files.Count) entries."
} finally {
  Pop-Location
}
