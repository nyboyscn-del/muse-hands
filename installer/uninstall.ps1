[CmdletBinding()]param([Parameter(Mandatory=$true)][string]$InstallRoot)
$ErrorActionPreference='Stop';$repo=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path;$root=[IO.Path]::GetFullPath($InstallRoot)
if(-not $root.StartsWith($repo+'\.p3-accept\',[StringComparison]::OrdinalIgnoreCase)){throw 'Refusing uninstall: InstallRoot is outside repository .p3-accept.'}
$pf=Join-Path $root 'pids.json';if(-not(Test-Path $pf)){throw 'Refusing uninstall: pids.json missing.'};$p=Get-Content $pf|ConvertFrom-Json
foreach($id in @($p.gateway,$p.bridge)){if($x=Get-Process -Id $id -ErrorAction SilentlyContinue){Stop-Process -Id $id -Force}}
Remove-Item -LiteralPath $root -Recurse -Force;Write-Output "UNINSTALL PASS removed=$root"
