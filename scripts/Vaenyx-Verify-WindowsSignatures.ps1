# Audit a Windows installer or a clean, already-extracted release tree.
# Invoke with pwsh -NoProfile -File. Audit the outer installer AND its staged
# contents separately. This command never extracts, launches or signs a file.
# ExpectedPublisher is the signer's exact Windows certificate display name
# (normally its common name). For dependency trees supply an explicit array.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$Path,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string[]]$ExpectedPublisher,
    [ValidatePattern('^[0-9A-Fa-f]{40}$')][string]$ExpectedThumbprint
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-VaenyxSignature {
    param($Signature, [string[]]$Publishers, [string]$Thumbprint)

    if ($null -eq $Signature) { throw 'No signature result.' }
    if ([string]$Signature.Status -ne 'Valid') {
        throw "Windows signature status $($Signature.Status)."
    }
    if ([string]$Signature.SignatureType -ne 'Authenticode') {
        throw 'No embedded Authenticode signature.'
    }
    $certificate = $Signature.SignerCertificate
    if ($null -eq $certificate) { throw 'No signer certificate.' }
    $name = $certificate.GetNameInfo(
        [System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false
    )
    if ([string]::IsNullOrWhiteSpace($name) -or $Publishers -cnotcontains $name) {
        throw "Unexpected publisher '$name'."
    }
    if ($Thumbprint -and $certificate.Thumbprint -ne $Thumbprint) {
        throw "Certificate thumbprint mismatch for '$name'."
    }
    return $name
}

function Test-VaenyxSignableExtension {
    param([string]$Extension)
    # Include native Node modules, Windows script hosts and script launchers.
    # Unsupported formats fail closed, even when the installer itself is signed.
    return $Extension -in @(
        '.exe', '.dll', '.com', '.node', '.sys', '.cpl', '.ocx', '.scr', '.drv',
        '.msi', '.msp', '.mst', '.msix', '.msixbundle', '.appx', '.appxbundle',
        '.ps1', '.psm1', '.psd1', '.ps1xml', '.cdxml', '.bat', '.cmd',
        '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.hta'
    )
}

function Get-VaenyxReleaseCode {
    param([System.IO.FileSystemInfo]$Item)
    if ($Item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        throw "Refusing linked release entry '$($Item.Name)'."
    }
    if ($Item.Name -in @('userdata', 'private', '.git') -or $Item.Name -like '.env*') {
        throw "Refusing non-release entry '$($Item.Name)'."
    }
    if ($Item -is [System.IO.DirectoryInfo]) {
        foreach ($child in $Item.EnumerateFileSystemInfos()) {
            Get-VaenyxReleaseCode $child
        }
    } elseif (Test-VaenyxSignableExtension $Item.Extension) {
        $Item
    } else {
        # Native code can be shipped with an unconventional suffix.
        $stream = $Item.OpenRead()
        try {
            if ($stream.ReadByte() -eq 0x4D -and $stream.ReadByte() -eq 0x5A) {
                $Item
            }
        } finally {
            $stream.Dispose()
        }
    }
}

$root = Get-Item -LiteralPath $Path -Force
if ($root -isnot [System.IO.FileSystemInfo]) { throw 'A filesystem path is required.' }
$targets = @(Get-VaenyxReleaseCode $root)
if ($targets.Count -eq 0) { throw 'No Windows executable or script to verify.' }

$failures = 0
foreach ($file in $targets) {
    try {
        $signature = Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath $file.FullName -ErrorAction Stop
        $publisher = Assert-VaenyxSignature $signature $ExpectedPublisher $ExpectedThumbprint
        Write-Output "PASS $($file.FullName) [$publisher]"
    } catch {
        $failures++
        [Console]::Error.WriteLine("FAIL $($file.FullName) - $($_.Exception.Message)")
    }
}
if ($failures -gt 0) { throw "$failures of $($targets.Count) Windows signature checks failed." }
Write-Output "Verified $($targets.Count) Windows signatures."
