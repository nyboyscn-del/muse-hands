[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$InstallRoot,[int]$BridgePort=18110,[int]$GatewayPort=18787,[string]$BridgePackagePath)

$ErrorActionPreference='Stop'; $repo=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path; $root=[IO.Path]::GetFullPath($InstallRoot)
if(-not $root.StartsWith($repo+'\.p3-accept\',[StringComparison]::OrdinalIgnoreCase)){throw 'InstallRoot must be under repository .p3-accept.'}

# Existing healthy installation is the idempotent fast path. It never overwrites running files.
if(Test-Path -LiteralPath $root -PathType Container){
  $existing=Join-Path $root 'pids.json'
  if(Test-Path -LiteralPath $existing -PathType Leaf){
    $old=Get-Content -Raw -LiteralPath $existing|ConvertFrom-Json
    $bridge=Get-Process -Id ([int]$old.bridge.pid) -ErrorAction SilentlyContinue
    try{$health=Invoke-RestMethod "http://127.0.0.1:$([int]$old.bridgePort)/health" -TimeoutSec 2}catch{$health=$null}
    if($bridge -and $health -and $health.ok -and $health.ready -and $health.version -eq '2.1'){
      $before=(Get-ChildItem -LiteralPath $root -Recurse -File|Get-FileHash|ForEach-Object {"$($_.Path)|$($_.Hash)"}|Sort-Object)
      $after=(Get-ChildItem -LiteralPath $root -Recurse -File|Get-FileHash|ForEach-Object {"$($_.Path)|$($_.Hash)"}|Sort-Object)
      if((Compare-Object $before $after)) { throw 'Idempotency check failed: existing installation changed during snapshot.' }
      Write-Output "INSTALL IDEMPOTENT root=$root bridge=$($old.bridgePort) gateway=$($old.gatewayPort) health=$($health|ConvertTo-Json -Compress) snapshot=UNCHANGED"
      return
    }
    throw "Existing installation is present but not healthy; refusing overwrite. Restore or uninstall it after identity verification: $root"
  }
  throw "InstallRoot exists without pids.json; refusing overwrite to preserve unknown state: $root"
}

if(-not $BridgePackagePath){
  $repoPackagePath=Join-Path $repo 'packages\FlaUI-MCP-win-x64-0.3.0-self-contained.zip'
  $envPackagePath=[Environment]::GetEnvironmentVariable('MUSE_HANDS_BRIDGE_PACKAGE')
  if(Test-Path -LiteralPath $repoPackagePath -PathType Leaf){$BridgePackagePath=$repoPackagePath}
  elseif($envPackagePath -and (Test-Path -LiteralPath $envPackagePath -PathType Leaf)){$BridgePackagePath=$envPackagePath}
  else{
    $envLocation=if($envPackagePath){$envPackagePath}else{'(未设置)'}
    throw "Bridge package missing. Searched: $repoPackagePath; MUSE_HANDS_BRIDGE_PACKAGE=$envLocation. 请用 -BridgePackagePath 显式指定桥包路径。"
  }
}
if(-not(Test-Path -LiteralPath $BridgePackagePath)){throw "Bridge package missing: $BridgePackagePath (expected frozen P1 source)."}
$hash=(Get-FileHash -LiteralPath $BridgePackagePath -Algorithm SHA256).Hash.ToLower();if($hash -ne '87a17503c9de62a75f96e04a71b68b57d1fd30b314b9203e7028b706bb80c451'){throw "Bridge package SHA-256 mismatch: $hash"}

function Normalize([string]$Value){if($Value){return [IO.Path]::GetFullPath($Value).TrimEnd('\').ToLowerInvariant()};return ''}
function Get-Metadata([int]$Pid,[string]$Marker){
  $q=Get-Process -Id $Pid -ErrorAction Stop;$path=$q.MainModule.FileName;$cmd=$null
  try{$c=Get-CimInstance Win32_Process -Filter "ProcessId=$Pid" -ErrorAction Stop;if($c){$path=if($c.ExecutablePath){$c.ExecutablePath}else{$path};$cmd=$c.CommandLine}}catch{}
  [ordered]@{pid=$Pid;startTimeUtc=$q.StartTime.ToUniversalTime().ToString('o');executablePath=$path;commandLine=$cmd;instanceMarker=$Marker}
}
function Stop-Started($Proc,[string]$Role){if($Proc -and -not $Proc.HasExited){Stop-Process -Id $Proc.Id -Force -ErrorAction SilentlyContinue;Write-Output "ROLLBACK stopped=$Role pid=$($Proc.Id)"}}

$stage="$root.staging-$([guid]::NewGuid().ToString('N'))";$bp=$null;$gp=$null;$committed=$false
try{
  New-Item -ItemType Directory -Force -Path $stage,(Join-Path $stage 'gateway'),(Join-Path $stage 'gateway\.secrets'),(Join-Path $stage 'gateway\audit')|Out-Null
  $zip=Join-Path $stage 'bridge-package.zip';Copy-Item -LiteralPath $BridgePackagePath -Destination $zip;Expand-Archive -LiteralPath $zip -DestinationPath $stage -Force;Remove-Item -LiteralPath $zip -Force;Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'bridge-host.mjs') -Destination (Join-Path $stage 'bridge-host.mjs') -Force
  if(Test-Path (Join-Path $repo '.p1-r8\TestApp.exe')){Copy-Item (Join-Path $repo '.p1-r8\TestApp.exe') (Join-Path $stage 'TestApp.exe') -Force}
  $marker=((New-Guid).Guid.Replace('-','')+(New-Guid).Guid.Replace('-',''));Set-Content -LiteralPath (Join-Path $stage 'instance.marker') -Value $marker -NoNewline
  $key=Join-Path $stage 'bridge.key';Set-Content -LiteralPath $key -Value ((New-Guid).Guid.Replace('-','')+(New-Guid).Guid.Replace('-','')) -NoNewline
  $token=Join-Path $stage 'gateway\.secrets\gateway.token';Set-Content -LiteralPath $token -Value ((New-Guid).Guid.Replace('-','')+(New-Guid).Guid.Replace('-','')) -NoNewline
  $cfg=@{auth=@{tokenEnv='MUSE_GATEWAY_TOKEN'};bridge=@{baseUrl="http://127.0.0.1:$BridgePort";rpcPath='/rpc';keyFile=$key;allowedHosts=@('127.0.0.1')};policy=@{default='deny';rules=@(@{caller='local-mcp';backend='gui';host='127.0.0.1';tool='health';level='read';effect='allow'},@{caller='local-mcp';backend='gui';host='127.0.0.1';tool='tools/list';level='read';effect='allow'})};audit=@{file=(Join-Path $stage 'gateway\audit\gateway.jsonl')}}|ConvertTo-Json -Depth 8;Set-Content -LiteralPath (Join-Path $stage 'gateway\config.local.json') -Value $cfg
  $env:MUSE_BRIDGE_PORT=[string]$BridgePort;$env:MUSE_GATEWAY_TOKEN=(Get-Content $token -Raw).Trim();$node=(Get-Command node.exe -ErrorAction Stop).Source;$hostScript=Join-Path $stage 'bridge-host.mjs'
  $bp=Start-Process -FilePath $node -ArgumentList @($hostScript) -WorkingDirectory $stage -WindowStyle Hidden -RedirectStandardOutput (Join-Path $stage 'bridge-host.stdout.log') -RedirectStandardError (Join-Path $stage 'bridge-host.stderr.log') -PassThru
  $gp=Start-Process -FilePath $node -ArgumentList @((Join-Path $repo 'gateway\server.js'),'--config',(Join-Path $stage 'gateway\config.local.json'),'--http',"127.0.0.1:$GatewayPort") -WorkingDirectory $repo -WindowStyle Hidden -RedirectStandardOutput (Join-Path $stage 'gateway.stdout.log') -RedirectStandardError (Join-Path $stage 'gateway.stderr.log') -PassThru
  $h=$null;$lastHealthError='';for($i=0;$i-lt 40;$i++){try{$h=Invoke-RestMethod "http://127.0.0.1:$BridgePort/health" -TimeoutSec 2;if($h.ok -and $h.ready -and $h.version -eq '2.1'){break};$lastHealthError="unexpected health: $($h|ConvertTo-Json -Compress)"}catch{$lastHealthError=$_.Exception.Message};if($bp.HasExited){throw "Bridge host exited before health became ready. $lastHealthError"};Start-Sleep -Milliseconds 500};if(-not($h -and $h.ok -and $h.ready -and $h.version -eq '2.1')){throw "Bridge health did not become ready within 20s. $lastHealthError"}
  $bm=Get-Metadata $bp.Id $marker;$gm=Get-Metadata $gp.Id $marker
  Set-Content -LiteralPath (Join-Path $stage 'pids.json') (@{schemaVersion=2;installRoot=$root;instanceMarker=$marker;bridge=$bm;gateway=$gm;bridgePort=$BridgePort;gatewayPort=$GatewayPort}|ConvertTo-Json -Depth 8)
  Move-Item -LiteralPath $stage -Destination $root; $committed=$true
  Write-Output "INSTALL PASS bridge=$BridgePort gateway=$GatewayPort health=$($h|ConvertTo-Json -Compress) root=$root"
}catch{
  Stop-Started $bp 'bridge';Stop-Started $gp 'gateway';if(Test-Path -LiteralPath $stage){Remove-Item -LiteralPath $stage -Recurse -Force};throw "INSTALL FAILED; rollback complete; old installation preserved if present. $($_.Exception.Message)"
}finally{if(-not $committed -and (Test-Path -LiteralPath $stage)){Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue}}
