# Closes, minimises or restores one process, checked by its start time so a
# reused id can never reach another program.
param(
  [Parameter(Mandatory)][int]$ProcessId,
  [Parameter(Mandatory)][double]$StartedAt,
  [Parameter(Mandatory)][ValidateSet("close", "minimize", "restore")][string]$Action
)
$process = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
if (-not $process) { exit 0 }
$epoch = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)
$actual = ($process.StartTime.ToUniversalTime() - $epoch).TotalMilliseconds
if ([math]::Abs($actual - $StartedAt) -gt 1000) { throw "Process $ProcessId is not the one that was started" }

if ($Action -eq "close") {
  $null = $process.CloseMainWindow()
  if (-not $process.WaitForExit(15000)) { $process.Kill() }
  exit 0
}
Add-Type -Namespace Perf -Name Window -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);'
# SW_MINIMIZE, SW_SHOWNOACTIVATE
$null = [Perf.Window]::ShowWindow($process.MainWindowHandle, $(if ($Action -eq "minimize") { 6 } else { 4 }))
