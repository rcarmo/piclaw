[CmdletBinding()]
param(
  [Parameter(Mandatory=$true, Position=0)] [ValidateSet('--install','--activate')] [string]$Action,
  [Parameter(Mandatory=$true, Position=1)] [string]$Prefix,
  [Parameter(Position=2)] [string]$Release
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
function Fail([string]$Message) { throw $Message }
$Source = Split-Path -Parent $MyInvocation.MyCommand.Path
if ($Action -eq '--install') {
  $Release = (Get-Content -LiteralPath (Join-Path $Source 'RELEASE') -Raw).Trim()
} elseif ([string]::IsNullOrWhiteSpace($Release)) { Fail 'An exact release name is required for --activate.' }
if ($Release -notmatch '^piclaw-[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9][A-Za-z0-9.-]*)?-windows-x64-aot$') { Fail 'Invalid AOT release name.' }
$Prefix = [IO.Path]::GetFullPath($Prefix)
if ([IO.Path]::GetPathRoot($Prefix) -eq $Prefix) { Fail 'Use a non-root install prefix.' }
New-Item -ItemType Directory -Force -Path $Prefix | Out-Null
$Releases = Join-Path $Prefix 'releases'
New-Item -ItemType Directory -Force -Path $Releases | Out-Null
$Lock = Join-Path $Prefix '.install.lock'
if (Test-Path -LiteralPath $Lock) { Fail 'Install is already running.' }
New-Item -ItemType File -Path $Lock | Out-Null
try {
  function Verify-Release([string]$Root) {
    $name = (Get-Content -LiteralPath (Join-Path $Root 'RELEASE') -Raw).Trim()
    if ($name -ne $Release) { Fail 'AOT release identity mismatch.' }
    Get-Content -LiteralPath (Join-Path $Root 'SHA256SUMS') | ForEach-Object {
      if ($_ -notmatch '^([0-9a-f]{64})  (.+)$') { Fail 'Invalid SHA256SUMS line.' }
      $path = Join-Path $Root $Matches[2]
      if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { Fail "Missing file: $($Matches[2])" }
      $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
      if ($actual -ne $Matches[1]) { Fail "Checksum mismatch: $($Matches[2])" }
    }
    & (Join-Path $Root 'bin\piclaw.exe') --verify-compiled-install
    if ($LASTEXITCODE -ne 0) { Fail 'Installed AOT verification failed.' }
  }
  $Destination = Join-Path $Releases $Release
  if ($Action -eq '--install') {
    if (Test-Path -LiteralPath $Destination) {
      $existing = (Get-Content -LiteralPath (Join-Path $Destination 'SHA256SUMS') -Raw)
      $incoming = (Get-Content -LiteralPath (Join-Path $Source 'SHA256SUMS') -Raw)
      if ($existing -ne $incoming) { Fail 'Release name already belongs to different bytes.' }
      Verify-Release $Destination
    } else {
      $Stage = Join-Path $Releases ('.stage-' + [Guid]::NewGuid().ToString('N'))
      Copy-Item -LiteralPath $Source -Destination $Stage -Recurse
      try { Verify-Release $Stage; Move-Item -LiteralPath $Stage -Destination $Destination } finally { if (Test-Path -LiteralPath $Stage) { Remove-Item -LiteralPath $Stage -Recurse -Force } }
    }
  } else {
    if (-not (Test-Path -LiteralPath (Join-Path $Destination 'bin\piclaw.exe') -PathType Leaf)) { Fail 'Release is not installed.' }
    Verify-Release $Destination
  }
  $Current = Join-Path $Prefix 'current'
  $Switch = Join-Path $Prefix ('.switch-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Junction -Path $Switch -Target $Destination | Out-Null
  try {
    if (Test-Path -LiteralPath $Current) { Remove-Item -LiteralPath $Current -Recurse -Force }
    Move-Item -LiteralPath $Switch -Destination $Current
  } finally { if (Test-Path -LiteralPath $Switch) { Remove-Item -LiteralPath $Switch -Recurse -Force } }
  Write-Output "Selected $Release at $Current"
} finally { Remove-Item -LiteralPath $Lock -Force }
