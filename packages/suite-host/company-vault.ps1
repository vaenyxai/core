# Windows current-user protection. Binary pipes only, never print inputs or errors.
param([Parameter(Mandatory=$true)][ValidateSet("seal","open")][string]$Mode)
$ErrorActionPreference='Stop'
try {
  Add-Type -AssemblyName System.Security
  $buffer=New-Object IO.MemoryStream
  [Console]::OpenStandardInput().CopyTo($buffer)
  $bytes=$buffer.ToArray()
  if (!$bytes.Length -or $bytes.Length -gt 524288) { throw 'Invalid input.' }
  $scope=[Security.Cryptography.DataProtectionScope]::CurrentUser
  if ($Mode -eq 'seal') {
    $result=[Security.Cryptography.ProtectedData]::Protect($bytes,$null,$scope)
  } else {
    $result=[Security.Cryptography.ProtectedData]::Unprotect($bytes,$null,$scope)
  }
  [Console]::OpenStandardOutput().Write($result,0,$result.Length)
} catch {
  exit 1
} finally {
  if ($bytes) { [Array]::Clear($bytes,0,$bytes.Length) }
  if ($result) { [Array]::Clear($result,0,$result.Length) }
  if ($buffer) {
    [Array]::Clear($buffer.GetBuffer(),0,$buffer.Capacity)
    $buffer.Dispose()
  }
}
