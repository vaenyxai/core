# Dedicated company host. Existing -Runtime, -Node and -Binding calls are unchanged.
[CmdletBinding()]
param([string]$Runtime,
      [Parameter(Mandatory=$true)][string]$Binding,
      [string]$Node,
      [switch]$Initialize)
$ErrorActionPreference='Stop'
$entry=Join-Path $PSScriptRoot 'company-local.mjs'
if (!$Node) { $Node=(Get-Command node.exe -CommandType Application).Source }
$Node=(Resolve-Path -LiteralPath $Node).ProviderPath
$Binding=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Binding)
if (!$Binding -or $Binding.Contains('"') -or $Binding.StartsWith('\\') -or
    !(Test-Path -LiteralPath (Split-Path -Parent $Binding) -PathType Container)) {
  throw 'Choose an existing private local directory for the company binding.'
}
if ($Runtime) {
  $Runtime=(Resolve-Path -LiteralPath $Runtime).ProviderPath.TrimEnd('\')
  if (!(Test-Path -LiteralPath (Join-Path $Runtime 'bin\llama-server.exe') -PathType Leaf) -or
      !(Test-Path -LiteralPath (Join-Path $Runtime 'Qwen3-4B-Q4_K_M.gguf') -PathType Leaf)) {
    throw 'Company local runtime unavailable. Check the model directory.'
  }
}
$mode='start'
if ($Initialize) {
  if ((Test-Path -LiteralPath $Binding) -or (Test-Path -LiteralPath ($Binding+'.connections'))) {
    throw 'This binding already exists. Start without -Initialize.'
  }
  $origin=(Read-Host 'Suite HTTPS origin').Trim().TrimEnd('/')
  if ($origin -notmatch '^https://[a-z0-9.-]+(:[0-9]{1,5})?$') { throw 'Invalid Suite origin.' }
  $company=(Read-Host 'Company ID').Trim()
  if ($company -notmatch '^[a-zA-Z0-9._-]{1,100}$') { throw 'Invalid company.' }
  $mode='initialize'
} elseif (!(Test-Path -LiteralPath $Binding -PathType Leaf)) {
  throw 'No saved company host. Connect the Mini PC in Suite and run with -Initialize.'
}
$info=New-Object Diagnostics.ProcessStartInfo
$info.FileName=$Node
$info.Arguments='"'+$entry+'" "'+$Binding+'" '+$mode
if ($Runtime) { $info.Arguments+=' "'+$Runtime+'"' }
$info.WorkingDirectory=$PSScriptRoot
$info.UseShellExecute=$false
$info.CreateNoWindow=$true
$info.RedirectStandardInput=$true
$info.EnvironmentVariables.Clear()
foreach ($name in @('TEMP','TMP','SystemRoot','WINDIR','USERPROFILE','LOCALAPPDATA')) {
  $info.EnvironmentVariables[$name]=[Environment]::GetEnvironmentVariable($name)
}
$child=New-Object Diagnostics.Process
$child.StartInfo=$info
if ($Initialize) {
  $secret=Read-Host 'Paste the host token from Suite on this Mini PC' -AsSecureString
  $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  try {
    $record=@{company=$company;origin=$origin;token=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)}
    $clear=[Text.Encoding]::UTF8.GetBytes(($record | ConvertTo-Json -Compress))
  } finally {
    $record=$null
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $secret.Dispose()
  }
}
try {
  if (-not $child.Start()) { throw 'Could not start the company host.' }
  if ($Initialize) { $child.StandardInput.BaseStream.Write($clear,0,$clear.Length) }
  $child.StandardInput.Close()
} finally { if ($Initialize) { [Array]::Clear($clear,0,$clear.Length) } }
$child.WaitForExit()
if ($child.ExitCode -ne 0) {
  [Console]::Error.WriteLine('Company host stopped. Check the host binding, runtime and local ports before trying again.')
}
exit $child.ExitCode
