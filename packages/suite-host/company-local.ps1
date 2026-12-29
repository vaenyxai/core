# User-scoped standalone local model. No administrator rights or CLI profile.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Runtime,
      [Parameter(Mandatory=$true)][string]$Binding,
      [Parameter(Mandatory=$true)][string]$Node)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$entry=Join-Path $PSScriptRoot 'company-local.mjs'
$sealed=[IO.File]::ReadAllBytes($Binding)
$info=New-Object Diagnostics.ProcessStartInfo
$info.FileName=$Node
$info.Arguments='"'+$entry+'" "'+$Runtime+'"'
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
$clear=[Security.Cryptography.ProtectedData]::Unprotect($sealed,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
try {
  if (-not $child.Start()) { throw 'Could not start the company host.' }
  $child.StandardInput.BaseStream.Write($clear,0,$clear.Length)
  $child.StandardInput.Close()
} finally { [Array]::Clear($clear,0,$clear.Length) }
$child.WaitForExit()
exit $child.ExitCode
