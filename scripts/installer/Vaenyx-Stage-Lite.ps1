# Build the exact same Lite files as the portable zip, plus a private Node runtime.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Repository,
  [Parameter(Mandatory)][string]$Version,
  [Parameter(Mandatory)][string]$Lite,
  [Parameter(Mandatory)][string]$Runtime,
  [string]$NodeLicensePath,
  [string]$ExpectedPublisher
)
$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$verify = Join-Path $Repository 'scripts\Vaenyx-Verify-WindowsSignatures.ps1'
& $verify -Path $node -ExpectedPublisher 'OpenJS Foundation'
if ([int](& $node -p 'parseInt(process.versions.node)') -lt 24) { throw 'Node 24+ required.' }
if ((& $node -p 'process.arch') -ne 'x64') { throw 'The universal Windows installer requires x64 Node.' }
if (!$NodeLicensePath) { $NodeLicensePath = Join-Path (Split-Path $node) 'LICENSE' }
if (!(Test-Path -LiteralPath $NodeLicensePath -PathType Leaf) -or
    (Get-Content -LiteralPath $NodeLicensePath -Raw) -notmatch 'Node\.js') {
  throw 'Supply -NodeLicensePath with the official license for the bundled Node version.'
}
if ($ExpectedPublisher -match '[\r\n]' -or $ExpectedPublisher.Length -gt 240) { throw 'Invalid publisher.' }
New-Item -Type Directory -Path $Runtime, $Lite -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath $node -Destination (Join-Path $Runtime 'node.exe')
Copy-Item -LiteralPath $NodeLicensePath -Destination (Join-Path $Runtime 'NODE-LICENSE.txt')
Copy-Item -LiteralPath $verify -Destination $Runtime
Copy-Item -LiteralPath (Join-Path $Repository 'scripts\Vaenyx-Enable-WorkPlan.ps1') -Destination $Runtime
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'lite-manager.mjs') -Destination $Runtime
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Vaenyx-Check-InstallerIdentity.ps1') -Destination $Runtime
[IO.File]::WriteAllText((Join-Path $Runtime 'publisher.txt'), [string]$ExpectedPublisher)
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Vaenyx-Get-LiteCodex.ps1') -Destination $Runtime
& $node (Join-Path $Repository 'lite\build.mjs')
if ($LASTEXITCODE) { throw 'Lite build failed.' }
$dist = Join-Path $Repository 'lite\dist'
$info = Get-Content -Raw -LiteralPath (Join-Path $dist 'lite\version.json') | ConvertFrom-Json
if ($info.version -cne $Version -or $info.edition -cne 'lite') { throw 'Mismatched Lite build.' }
$manifest = Join-Path $dist 'SHA256SUMS'
Copy-Item -LiteralPath $manifest -Destination $Lite
foreach ($line in Get-Content -LiteralPath $manifest) {
  if ($line -cnotmatch '^([a-f0-9]{64})  ([a-zA-Z0-9_./-]+)$') { throw 'Invalid Lite hash list.' }
  $hash = $Matches[1]
  $name = $Matches[2]
  if ($name.Contains('..') -or $name.StartsWith('/')) { throw 'Invalid Lite entry.' }
  $target = Join-Path $Lite $name
  New-Item -Type Directory -Path (Split-Path $target) -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $dist $name) -Destination $target
  if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $hash) { throw 'Invalid Lite checksum.' }
}
& $node (Join-Path $Runtime 'lite-manager.mjs') 'verify' $Lite $Version
if ($LASTEXITCODE) { throw 'Lite preflight failed.' }
