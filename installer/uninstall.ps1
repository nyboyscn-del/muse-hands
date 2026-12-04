[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$InstallRoot)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$root = [IO.Path]::GetFullPath($InstallRoot)
if (-not $root.StartsWith($repo + '\.p3-accept\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Refusing uninstall: InstallRoot is outside repository .p3-accept.'
}

$pf = Join-Path $root 'pids.json'
if (-not (Test-Path -LiteralPath $pf -PathType Leaf)) { throw 'Refusing uninstall: pids.json missing.' }
$p = Get-Content -Raw -LiteralPath $pf | ConvertFrom-Json
$audit = Join-Path $root 'uninstall.audit.jsonl'
$now = [DateTime]::UtcNow.ToString('o')

function Write-Audit([string]$ProcessId, [string]$Role, [string]$Result, [string]$Detail) {
  $line = ([ordered]@{timeUtc=$now;pid=$ProcessId;role=$Role;result=$Result;detail=$Detail}|ConvertTo-Json -Compress)
  Add-Content -LiteralPath $audit -Value $line
  Write-Output "AUDIT $line"
}

function Get-ObservedProcess([int]$ProcessId) {
  $proc = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
  if (-not $proc) { return $null }
  $path = $null; $cmd = $null
  try { $path = $proc.MainModule.FileName } catch {}
  try {
    $c = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction Stop
    if ($c) { $path = if ($c.ExecutablePath) { $c.ExecutablePath } else { $path }; $cmd = $c.CommandLine }
  } catch {}
  [pscustomobject]@{ Process = $proc; Pid = $ProcessId; StartTimeUtc = $proc.StartTime.ToUniversalTime(); Path = $path; CommandLine = $cmd }
}

function Normalize([string]$Value) { if ($Value) { return [IO.Path]::GetFullPath($Value).TrimEnd('\').ToLowerInvariant() }; return '' }

$entries = @()
foreach ($role in @('bridge','gateway')) { if ($p.$role) { $entries += [pscustomobject]@{ Role=$role; Expected=$p.$role } } }
if (-not $entries) { throw 'Refusing uninstall: pids.json has no bridge/gateway entries.' }

foreach ($entry in $entries) {
  $e = $entry.Expected
  $processId = [int]$e.pid
  $observed = Get-ObservedProcess $processId
  $checks = @()
  $checks += "PID=" + ($(if ($observed -and $observed.Pid -eq $processId) {'PASS'} else {'FAIL'}))
  $actualStart = if ($observed) { $observed.StartTimeUtc.ToString('o') } else { '(missing)' }
  $expectedStartUtc = ([DateTime]$e.startTimeUtc).ToUniversalTime()
  $expectedStart = $expectedStartUtc.ToString('o')
  $checks += "StartTime=" + ($(if ($observed -and [Math]::Abs(($observed.StartTimeUtc - $expectedStartUtc).TotalSeconds) -lt 2) {'PASS'} else {'FAIL'}))
  $checks += "ExecutablePath=" + ($(if ($observed -and (Normalize $observed.Path) -eq (Normalize $e.executablePath)) {'PASS'} else {'FAIL'}))
  $owned = $false
  if ($observed) {
    $marker = Join-Path $root 'instance.marker'
    $markerOk = (Test-Path -LiteralPath $marker -PathType Leaf) -and ((Get-Content -Raw -LiteralPath $marker).Trim() -eq [string]$e.instanceMarker)
    $commandRootOk = $observed.CommandLine -and $observed.CommandLine.IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0
    $owned = $markerOk -or $commandRootOk
  }
  $checks += "InstanceOwnership=" + ($(if ($owned) {'PASS'} else {'FAIL'}))
  $detail = "expectedStart=$expectedStart actualStart=$actualStart expectedPath=$($e.executablePath) actualPath=$($observed.Path) commandLine=$($observed.CommandLine) checks=$($checks -join ',')"
  if (-not ($observed -and $checks[0] -like '*PASS' -and $checks[1] -like '*PASS' -and $checks[2] -like '*PASS' -and $checks[3] -like '*PASS')) {
    Write-Audit "$processId" $entry.Role 'REJECTED' $detail
    throw "Refusing uninstall: identity check failed for $($entry.Role) PID $processId; $($checks -join '; ')"
  }
  Write-Audit "$processId" $entry.Role 'VERIFIED' $detail
  Stop-Process -Id $processId -Force
  Write-Audit "$processId" $entry.Role 'STOPPED' 'identity verified before Stop-Process -Force'
}

Remove-Item -LiteralPath $root -Recurse -Force
Write-Output "UNINSTALL PASS removed=$root"
