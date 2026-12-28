# Installs a separate, pinned work component. Never replaces the personal CLI.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Root,
  [Parameter(Mandatory)][string]$SuiteOrigin,
  [Parameter(Mandatory)][string]$Component
)
$ErrorActionPreference = 'Stop'
$uri = [Uri]$SuiteOrigin
if ($uri.Scheme -cne 'https' -or $uri.GetLeftPart([UriPartial]::Authority) -cne $SuiteOrigin -or $uri.UserInfo) {
  throw 'Expected an HTTPS origin without a path or credentials.'
}
$base = Get-Item -LiteralPath $Root
if (!$base.PSIsContainer -or $base.FullName -notmatch '^[A-Za-z]:\\' -or ($base.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid installation root.' }
$dir = $base.FullName
foreach ($segment in @('private','work-plan')) {
  $dir = Join-Path $dir $segment
  if (!(Test-Path -LiteralPath $dir)) { $null = New-Item -ItemType Directory -Path $dir }
  if ((Get-Item -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected link.' }
}
$config = Join-Path $dir 'config.json'
if (Test-Path -LiteralPath $config) { throw 'Already configured. Refusing to replace host or account bindings.' }
$binary = Join-Path $dir 'codex-plan.exe'
$hash = '1CED3037C27AB68BD7E53E7EF5801293FEA743EC7474B6318D2788C8D0BBF9A2'
if ((Get-FileHash -LiteralPath $Component -Algorithm SHA256).Hash -ne $hash) {throw 'Unexpected build.'}
& (Join-Path $PSScriptRoot 'Vaenyx-Verify-WindowsSignatures.ps1') -Path $Component -ExpectedPublisher 'OpenAI OpCo, LLC'
if (!(Test-Path -LiteralPath $binary)) { [IO.File]::Copy((Resolve-Path -LiteralPath $Component).Path,$binary,$false) }
if ((Get-Item -LiteralPath $binary).Attributes -band [IO.FileAttributes]::ReparsePoint -or (Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash -ne $hash) {throw 'Unexpected installed build.'}
$contents = @{suiteOrigin=$SuiteOrigin;hostId=('urn:uuid:' + [Guid]::NewGuid().ToString())} | ConvertTo-Json -Compress
$stream = [IO.File]::Open($config,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
try { $bytes=[Text.Encoding]::UTF8.GetBytes($contents);$stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
Write-Output 'Work component ready for the next start.'
