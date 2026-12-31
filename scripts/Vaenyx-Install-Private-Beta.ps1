# Run from a verified clean checkout, never from the running installation.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$InstallRoot,
  [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Commit,
  [switch]$Install
)
$ErrorActionPreference = "Stop"
if ($env:OS -ne "Windows_NT") { throw "Windows only." }
$source = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$root = (Resolve-Path -LiteralPath $InstallRoot).Path
if ((Test-Path (Join-Path $root ".git")) -or $source.StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) {
  throw "Only an independent packaged installation is supported."
}
function Assert-Source {
  $head = git -C $source rev-parse HEAD
  if ($LASTEXITCODE -or $head -ne $Commit) { throw "Commit mismatch." }
  $dirty = git -C $source status --porcelain --untracked-files=no
  if ($LASTEXITCODE -or $dirty) { throw "Expected clean source." }
}
Assert-Source
foreach ($file in @("scripts\Vaenyx-Stop.ps1","scripts\Vaenyx-Apply-Update.ps1","scripts\backup.mjs","Vaenyx-Start.cmd")) {
  if ((Get-FileHash (Join-Path $root $file)).Hash -ne (Get-FileHash (Join-Path $source $file)).Hash) {
    # Git and the setup archive may differ only by CRLF.
    $a = [IO.File]::ReadAllText((Join-Path $root $file)).Replace([string][char]13,"")
    $b = [IO.File]::ReadAllText((Join-Path $source $file)).Replace([string][char]13,"")
    if ($a -cne $b) { throw "Installed update tools differ. Stop for review." }
  }
}
function Version-At($folder) {
  $text = [IO.File]::ReadAllText((Join-Path $folder "apps\server\src\config.ts"))
  return [regex]::Match($text,'version:\s*"(\d+\.\d+\.\d+\.\d+)"').Groups[1].Value
}
$old = Version-At $root
if (!$old) { throw "Unknown installed version." }
$stage = Join-Path ([IO.Path]::GetTempPath()) ("vaenyx-private-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $stage | Out-Null
& "$PSScriptRoot\Vaenyx-Make-Release-Zip.ps1" -Beta -OutputDirectory $stage
Assert-Source
$zip = Join-Path $stage "vaenyx-setup.zip"
if ((Get-FileHash $zip).Hash -ne ((Get-Content "$zip.sha256" -Raw) -split '\s+')[0]) { throw "Checksum mismatch." }
& tar.exe -xf $zip -C $stage
if ($LASTEXITCODE) { throw "Could not unpack Beta." }
$payload = Join-Path $stage "Vaenyx"
$target = Version-At $payload
if (!$target -or ([version]$target -le [version]$old) -or ([version]$target).Revision -le 0) { throw "Expected a newer Beta." }
Write-Host "Verified $old -> $target"
if (!$Install) { return }
foreach ($key in @("VAENYX_INSTANCE_LOCK_TOKEN","VAENYX_INSTANCE_LOCK_PATH","VAENYX_DATA_DIR","VAENYX_PORT")) {
  if (Test-Path "Env:$key") { throw "Run without service or data overrides." }
}
function Check-Service {
  $status = Invoke-RestMethod "http://127.0.0.1:3000/v1/system/status" -TimeoutSec 5 -MaximumRedirection 0
  if ($status.name -ne "Vaenyx" -or $status.status -ne "ready" -or $status.database.status -ne "ready") {
    throw "Service health check failed."
  }
  return $status.version
}
$config = Join-Path $root "userdata\config"
function Confirm-Service {
  $listeners = @(Get-NetTCPConnection -State Listen -LocalPort 3000 -LocalAddress 127.0.0.1 -ErrorAction Stop)
  if ($listeners.Count -ne 1) { throw "Expected one loopback listener." }
  $id = $listeners[0].OwningProcess
  $proc = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $id)
  $owner = Get-Content -LiteralPath (Join-Path $config "instance.lock.json") -Raw | ConvertFrom-Json
  if (!$proc -or $proc.Name -ne "node.exe" -or !$proc.CreationDate -or
      $owner.version -ne 1 -or $owner.role -ne "server" -or $owner.pid -ne $id -or !$owner.createdAt) {
    throw "Cannot associate the installed service lock with the listener."
  }
  $age = (([datetimeoffset]$owner.createdAt).UtcDateTime - $proc.CreationDate.ToUniversalTime()).TotalSeconds
  if ($age -lt -1 -or $age -gt 120) { throw "Stale instance lock." }
  if ($proc.CommandLine -and $proc.CommandLine.Replace("/","\") -notmatch 'apps\\server\\dist\\index\.js(?:["\s]|$)') {
    throw "Unexpected service command."
  }
  if ((Check-Service) -ne $old) { throw "Installed and running versions differ." }
  return $id
}
$initialId = Confirm-Service
$pending = Join-Path $config "update-pending.json"
function Assert-Idle {
  foreach ($name in @("update-pending.json","update-transaction.json","update-switch.json")) {
    if (Test-Path -LiteralPath (Join-Path $config $name)) { throw "Existing update. No new update staged." }
  }
}
Assert-Idle
Push-Location $root
try {
  & node.exe --no-warnings scripts\backup.mjs *> $null
  if ($LASTEXITCODE) { throw "Backup failed. Service unchanged." }
  Write-Host "Backup verified."
  Assert-Idle
  if ((Confirm-Service) -ne $initialId) { throw "Service changed during backup." }
  & powershell.exe -NoProfile -File scripts\Vaenyx-Stop.ps1
  if ($LASTEXITCODE) { throw "Stop failed." }
  try {
    Assert-Idle
    if ((Get-Process -Id $initialId -ErrorAction SilentlyContinue) -or
        (Test-Path -LiteralPath (Join-Path $config "instance.lock.json"))) {
      throw "Service not stopped cleanly."
    }
    $data = ConvertTo-Json @{ version=$target; source=$payload }
    $tmp = Join-Path $config ([guid]::NewGuid().ToString("N") + ".tmp")
    [IO.File]::WriteAllText($tmp,$data,(New-Object Text.UTF8Encoding($false)))
    [IO.File]::Move($tmp,$pending)
    & powershell.exe -NoProfile -File scripts\Vaenyx-Apply-Update.ps1 *> $null
    if ($LASTEXITCODE -or (Version-At $root) -ne $target) { throw "Update did not commit." }
    & node.exe scripts\Vaenyx-Enable-Beta.mjs --confirm-beta
    if ($LASTEXITCODE) { throw "Channel change failed." }
  } finally {
    Assert-Idle
    $launcher = Start-Process -FilePath $env:ComSpec -ArgumentList @(
      "/d", "/s", "/c", ('""{0}" --no-browser"' -f (Join-Path $root "Vaenyx-Start.cmd"))
    ) -WorkingDirectory $root -WindowStyle Hidden -PassThru
    if (!$launcher.WaitForExit(600000) -or $launcher.ExitCode -ne 0) { throw "Check launcher status." }
  }
  if ((Check-Service) -ne $target) { throw "Unexpected running version." }
  Write-Host "Beta $target ready."
} finally { Pop-Location }
