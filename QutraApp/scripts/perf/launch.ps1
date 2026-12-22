# Starts the perf build and reports when its window became visible.
#
#   powershell -File launch.ps1 -Exe <path>\qutra-labs-perf.exe
#
# Every build of the app reads the same keys in Windows Credential Manager, and
# a second copy would spoil the numbers, so nothing starts while one runs.
param([Parameter(Mandatory)][string]$Exe)
$ErrorActionPreference = "Stop"

if ([IO.Path]::GetFileName($Exe) -ne "qutra-labs-perf.exe") {
  throw "Refusing to start $Exe`: only the perf build has a profile of its own."
}
$running = Get-Process -Name "Qutra Labs", "qutra-labs-smoke", "qutra-labs-perf" -ErrorAction SilentlyContinue
if ($running) { throw "app_running:$($running.Name -join ',')" }

$process = [Diagnostics.Process]::Start([Diagnostics.ProcessStartInfo]@{
    FileName = $Exe; WorkingDirectory = [IO.Path]::GetDirectoryName($Exe); UseShellExecute = $true })
$deadline = [DateTime]::UtcNow.AddSeconds(60)
do {
  $process.Refresh()
  if ($process.HasExited) { throw "The app exited with code $($process.ExitCode)" }
  $shown = [DateTime]::UtcNow
} while ($process.MainWindowHandle -eq [IntPtr]::Zero -and $shown -lt $deadline)
if ($process.MainWindowHandle -eq [IntPtr]::Zero) { throw "No window within 60 s" }

$started = $process.StartTime.ToUniversalTime()
$epoch = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)
@{
  pid = $process.Id
  startedAt = ($started - $epoch).TotalMilliseconds
  windowMs = [math]::Round(($shown - $started).TotalMilliseconds)
} | ConvertTo-Json -Compress
