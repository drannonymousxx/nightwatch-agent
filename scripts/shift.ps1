[CmdletBinding()]
param([Parameter(Mandatory)][ValidateSet("rehearsal","official")][string]$Mode)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$Mode = $Mode.ToLowerInvariant()
$base = "5a66e081a75b347ac209b58c4d396dd80e2e71d8"
$git = Join-Path $env:ProgramFiles "Git\cmd\git.exe"
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
if (-not $env:TIRION_BIN) {
    $env:TIRION_BIN = (Resolve-Path "..\tools\tirion\tirion.exe").Path
}
if (-not (Test-Path -LiteralPath $env:TIRION_BIN -PathType Leaf)) { throw "Missing Tirion executable" }
if ((& $git branch --show-current) -ne "main" -or (& $git status --porcelain)) {
    throw "Start on a clean main checkout."
}
$head = & $git rev-parse HEAD
if ($LASTEXITCODE -or $head -notmatch '^[0-9a-f]{40}$') { throw "Cannot verify main" }
if (-not ("NightWatchPower" -as [type])) {
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public static class NightWatchPower {
  [DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint state);
  [DllImport("kernel32.dll")] public static extern bool GetSystemPowerStatus([Out] byte[] status);
}
"@
}
$power = New-Object byte[] 12
if (-not [NightWatchPower]::GetSystemPowerStatus($power)) { throw "Cannot check AC status." }
if ($Mode -eq "official" -and $power[0] -ne 1) { throw "Connect AC before the official run." }
$remote = Invoke-RestMethod "https://api.github.com/repos/drannonymousxx/nightwatch-agent/commits/main" -TimeoutSec 20
if ($remote.sha -ne $head) { throw "Local main is not the published revision." }
$env:GITHUB_SHA = $head
& $node dist/src/gate.js
if ($LASTEXITCODE) { throw "Current main gate did not pass." }
$id = "nw-$Mode-$([DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'))"
$tree = "../$id"
& $git worktree add -b "nightwatch/$id" $tree $base
if ($LASTEXITCODE) { throw "No isolated worktree" }
if (-not [NightWatchPower]::SetThreadExecutionState(2147483649)) { throw "Cannot request wakefulness." }
try {
    Write-Output "NightWatch $id / main $head / AC $($power[0])"
    & $node dist/src/night.js $Mode $tree $id
    if ($LASTEXITCODE) { throw "Review runs/$id before retrying." }
    Write-Output "Report saved in runs/$id/morning-report.md"
} finally {
    [void][NightWatchPower]::SetThreadExecutionState(2147483648)
}
