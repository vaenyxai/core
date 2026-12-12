# Offline tests. No certificates, signing operations, downloads or temporary files.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$checker = Join-Path $PSScriptRoot 'Vaenyx-Verify-WindowsSignatures.ps1'
$publisher = 'Sample Publisher'
$pin = 'A' * 40

# Load the actual policy functions without running the release command or
# giving that command a test-only switch for bypassing Windows trust checks.
$tokens = $null
$parseErrors = $null
$tree = [System.Management.Automation.Language.Parser]::ParseFile($checker, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw $parseErrors[0] }
foreach ($definition in $tree.EndBlock.Statements) {
    if ($definition -is [System.Management.Automation.Language.FunctionDefinitionAst]) {
        . ([scriptblock]::Create($definition.Extent.Text))
    }
}

function New-ExampleSignature {
    param($Status = 'Valid', $Publisher = 'Sample Publisher', $Type = 'Authenticode')
    $cert = [pscustomobject]@{ Publisher = $Publisher; Thumbprint = 'A' * 40 }
    $cert | Add-Member -MemberType ScriptMethod -Name GetNameInfo -Value {
        param($NameType, $Issuer)
        if ($Issuer -or "$NameType" -ne 'SimpleName') { throw 'Wrong certificate field.' }
        $this.Publisher
    }
    [pscustomobject]@{ Status = $Status; SignatureType = $Type; SignerCertificate = $cert }
}

function Assert-Rejected {
    param([scriptblock]$Check, [string]$Reason)
    try {
        & $Check | Out-Null
    } catch {
        if ($_.Exception.Message -match $Reason) { return }
        throw
    }
    throw "Expected rejection matching '$Reason'."
}

$example = New-ExampleSignature
$actual = Assert-VaenyxSignature $example @('Other', $publisher) $pin
if ($actual -cne $publisher) { throw 'Publisher was not reported.' }
foreach ($status in 'NotSigned', 'HashMismatch', 'NotTrusted', 'UnknownError', 'NotSupportedFileFormat') {
    Assert-Rejected { Assert-VaenyxSignature (New-ExampleSignature $status) $publisher } $status
}
Assert-Rejected { Assert-VaenyxSignature $null $publisher } 'No signature'
Assert-Rejected { Assert-VaenyxSignature $example 'Sample' } 'Unexpected publisher'
Assert-Rejected { Assert-VaenyxSignature $example '*' } 'Unexpected publisher'
Assert-Rejected { Assert-VaenyxSignature $example $publisher ('B' * 40) } 'thumbprint mismatch'
Assert-Rejected { Assert-VaenyxSignature (New-ExampleSignature -Type Catalog) $publisher } 'embedded'
$example.SignerCertificate = $null
Assert-Rejected { Assert-VaenyxSignature $example $publisher } 'No signer certificate'

foreach ($extension in '.PS1', '.cmd', '.vbs', '.JS', '.MSI', '.exe', '.dll', '.node', '.psm1') {
    if (-not (Test-VaenyxSignableExtension $extension)) { throw "Missed $extension" }
}
if (Test-VaenyxSignableExtension '.txt') { throw 'Unexpected text target.' }

# Exercise the real CLI exit code with the two unmodified repository scripts
# in the installer directory. No live installation or user files are touched.
$engine = (Get-Process -Id $PID).Path
function Assert-CommandFailed {
    param([string]$Target, [string[]]$Messages)
    $ErrorActionPreference = 'Continue'
    $output = & $engine -NoProfile -NonInteractive -File $checker -Path $Target -ExpectedPublisher $publisher 2>&1
    if ($LASTEXITCODE -eq 0) { throw "Unexpected success for $Target" }
    $report = $output | Out-String
    foreach ($message in $Messages) {
        if ($report -notmatch $message) { throw "Missing diagnostic '$message' in $report" }
    }
}
Assert-CommandFailed $checker @('FAIL', 'NotSigned')
Assert-CommandFailed (Join-Path $PSScriptRoot 'installer') @(
    'FAIL .+Vaenyx-Build-Installer.ps1', 'FAIL .+Vaenyx-Stage-Payload.ps1'
)
Assert-CommandFailed (Join-Path $PSScriptRoot 'installer/Read-Me-First.txt') @('No Windows executable')
Assert-CommandFailed (Join-Path $PSScriptRoot 'nonexistent-installer.exe') @('nonexistent-installer')
Write-Output 'Windows signature policy and CLI tests passed.'
