# Download only when the subscriber selects the optional Lite component.
# No npm install, user credentials or shell launchers are needed.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Tools, [switch]$PlanWorker)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$file = 'codex-0.177.3-win32-x64.tgz'
if ($PlanWorker) { $file = 'codex-0.180.0-win32-x64.tgz' }
$url = 'https://registry.npmjs.org/@openai/codex/-/' + $file
$digest = 'F519573DB75B9A5174D8E28339E7A5D523C663AB5D66B1FDAEE822092324DCC3'
if ($PlanWorker) { $digest = 'A268036769577A16341C3ADFA83671AD659D18E955F8293EF803EF8ADA7774ED' }
$member = 'package/vendor/x86_64-pc-windows-msvc/bin/codex.exe'
$toolsDir = Get-Item -LiteralPath $Tools
if (!$toolsDir.PSIsContainer -or ($toolsDir.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
  throw 'Expected an ordinary installation tools directory.'
}
$work = Join-Path $toolsDir.FullName ('download-' + [guid]::NewGuid().ToString('N'))
$archive = Join-Path $work $file
$exe = Join-Path $work $member
$target = Join-Path $toolsDir.FullName 'codex.exe'
if ($PlanWorker) { $target = Join-Path $toolsDir.FullName 'codex-plan.exe' }
$null = New-Item -Path $work -ItemType Directory
try {
  Invoke-WebRequest -Uri $url -UseBasicParsing -OutFile $archive -TimeoutSec 300
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash -ne $digest) {
    throw 'Codex download checksum mismatch.'
  }
  & "$env:SystemRoot\System32\tar.exe" -xf $archive -C $work $member
  if ($LASTEXITCODE) { throw 'Could not unpack the Codex component.' }
  $validator = Join-Path $PSScriptRoot 'Vaenyx-Verify-WindowsSignatures.ps1'
  if (!(Test-Path -LiteralPath $validator)) {
    $validator = Join-Path (Split-Path -Parent $PSScriptRoot) 'Vaenyx-Verify-WindowsSignatures.ps1'
  }
  & $validator -Path $exe -ExpectedPublisher 'OpenAI OpCo, LLC'
  if (Test-Path -LiteralPath $target) {
    if ((Get-Item -LiteralPath $target).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected component link.' }
    # Windows PowerShell 5.1 coerces a null backup path to an invalid empty path.
    [IO.File]::Replace($exe, $target, (Join-Path $work 'previous.exe'))
  } else {
    [IO.File]::Move($exe, $target)
  }
} finally {
  $resolved = (Resolve-Path -LiteralPath $work).Path
  if ($resolved -ceq $work -and (Split-Path -Parent $resolved) -ceq $toolsDir.FullName -and
      (Split-Path -Leaf $resolved) -match '^download-[0-9a-f]{32}$') {
    Remove-Item -LiteralPath $resolved -Recurse -Force
  }
}
