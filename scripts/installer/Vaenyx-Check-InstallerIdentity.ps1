# The compiler pads VERSIONINFO fields with ASCII spaces. Ignore only that
# padding, never a missing field, a version suffix or a different product.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Path,
  [Parameter(Mandatory)][string]$Version
)
$ErrorActionPreference = 'Stop'
$info = (Get-Item -LiteralPath $Path).VersionInfo
if ($info.ProductName.TrimEnd([char]32) -cne 'Vaenyx' -or
    $info.ProductVersion.TrimEnd([char]32) -cne $Version) {
  throw 'Installer product or version mismatch.'
}
