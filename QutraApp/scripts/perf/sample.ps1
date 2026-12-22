# Memory, CPU, wake-ups and writes of a process and everything it started,
# over a number of seconds. One JSON object per process on standard output.
#
# privateMB is committed private memory; workingSetMB is the private working
# set, the number Task Manager shows. gpuMB is dedicated video memory. writtenKB counts every write the process
# made, pipes between WebView2 processes included, so it is an upper bound for
# the disk.
param([Parameter(Mandatory)][int]$ProcessId, [int]$Seconds = 120)
$ErrorActionPreference = "Stop"

function Get-Tree([int]$Root) {
  $all = Get-CimInstance Win32_Process
  $ids = [Collections.Generic.List[int]]::new()
  $ids.Add($Root)
  for ($i = 0; $i -lt $ids.Count; $i++) {
    foreach ($child in $all) {
      if ($child.ParentProcessId -eq $ids[$i] -and -not $ids.Contains([int]$child.ProcessId)) {
        $ids.Add([int]$child.ProcessId)
      }
    }
  }
  $all | Where-Object { $ids.Contains([int]$_.ProcessId) }
}

function Get-Switches([int[]]$Ids) {
  $switches = @{}
  Get-CimInstance Win32_PerfRawData_PerfProc_Thread |
    Where-Object { $Ids -contains $_.IDProcess } |
    ForEach-Object { $switches["$($_.IDProcess):$($_.IDThread)"] = [double]$_.ContextSwitchesPersec }
  $switches
}

$before = @(Get-Tree $ProcessId)
$switchesBefore = Get-Switches $before.ProcessId
$clock = [Diagnostics.Stopwatch]::StartNew()
Start-Sleep -Seconds $Seconds
$after = @(Get-Tree $ProcessId)
$elapsed = [math]::Max($clock.Elapsed.TotalSeconds, 0.001)
$switchesAfter = Get-Switches $after.ProcessId
$workingSets = @{}
Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object { $workingSets[[int]$_.IDProcess] = $_.WorkingSetPrivate }

$gpu = @{}
Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction SilentlyContinue |
  ForEach-Object { if ($_.Name -match "^pid_(\d+)_") { $gpu[[int]$matches[1]] += $_.DedicatedUsage } }

$rows = foreach ($p in $after) {
  $old = $before | Where-Object ProcessId -eq $p.ProcessId
  $role = if ($p.Name -ne "msedgewebview2.exe") { $p.Name }
    elseif ($p.CommandLine -match "--utility-sub-type=([\w.]+)") { "webview:" + $matches[1].Split(".")[0] }
    elseif ($p.CommandLine -match "--type=([\w-]+)") { "webview:" + $matches[1] }
    else { "webview:browser" }
  $switches = 0
  foreach ($key in $switchesAfter.Keys) {
    if ($key.StartsWith("$($p.ProcessId):")) { $switches += $switchesAfter[$key] - [double]$switchesBefore[$key] }
  }
  [ordered]@{
    role = $role
    privateMB = [math]::Round($p.PrivatePageCount / 1MB, 1)
    workingSetMB = [math]::Round($workingSets[[int]$p.ProcessId] / 1MB, 1)
    gpuMB = [math]::Round($gpu[[int]$p.ProcessId] / 1MB, 1)
    cpuMs = if ($old) { [math]::Round((($p.KernelModeTime + $p.UserModeTime) - ($old.KernelModeTime + $old.UserModeTime)) / 10000) } else { 0 }
    switchesPerSec = [math]::Round($switches / $elapsed, 1)
    writtenTotalKB = [math]::Round($p.WriteTransferCount / 1KB, 1)
    writtenKB = if ($old) { [math]::Round(($p.WriteTransferCount - $old.WriteTransferCount) / 1KB, 1) } else { 0 }
  }
}
ConvertTo-Json -Compress -InputObject @($rows)
