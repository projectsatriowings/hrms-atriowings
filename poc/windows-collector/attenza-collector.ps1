<#
.SYNOPSIS
  Attenza Windows Activity Collector (Optional POC)
.DESCRIPTION
  Metadata-only foreground application & idle duration collector.
  - Collects ONLY foreground process name, start/end timestamps, and idle duration.
  - NEVER captures keystrokes, passwords, clipboard, screenshots, or window contents.
  - Polls Attenza /work-tracker/collector/status every 5s, honors expectedEndAt locally,
    flushes the final segment, clears state, and exits cleanly when the session ends.
#>
param(
  [Parameter(Mandatory = $true)][string]$ApiBase,
  [Parameter(Mandatory = $true)][string]$DeviceToken,
  [int]$PollSeconds = 5
)

Add-Type @"
using System;
using System.Runtime.InteropServices;

public static class AttenzaWin32 {
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [StructLayout(LayoutKind.Sequential)]
  public struct LASTINPUTINFO {
    public uint cbSize;
    public uint dwTime;
  }

  [DllImport("user32.dll")]
  public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

  public static int GetIdleMinutes() {
    LASTINPUTINFO lii = new LASTINPUTINFO();
    lii.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
    if (!GetLastInputInfo(ref lii)) return 0;
    uint idleMs = (uint)Environment.TickCount - lii.dwTime;
    return (int)(idleMs / 60000);
  }
}
"@

$headers = @{ "x-device-token" = $DeviceToken; "Content-Type" = "application/json" }
$currentApp = $null
$segmentStart = $null
$expectedEndUtc = $null
$wasActive = $false
$consecutiveFailures = 0

function Clear-CollectorState {
  $script:currentApp = $null
  $script:segmentStart = $null
  $script:expectedEndUtc = $null
}

function Flush-Segment($app, $startUtc, $endUtc) {
  if (-not $app -or -not $startUtc) { return }
  if ($expectedEndUtc -and $endUtc -gt $expectedEndUtc) { $endUtc = $expectedEndUtc }
  if (($endUtc - $startUtc).TotalSeconds -lt 5) { return }
  if ($endUtc -le $startUtc) { return }

  $idleMins = [AttenzaWin32]::GetIdleMinutes()
  $body = @{
    source = "desktop_agent"
    items = @(
      @{
        appOrDomain = "$app.exe"
        startedAt = $startUtc.ToString("o")
        endedAt = $endUtc.ToString("o")
        idleMinutes = $idleMins
      }
    )
  } | ConvertTo-Json -Depth 4
  Invoke-RestMethod -Uri "$ApiBase/work-tracker/collector/usage" -Headers $headers -Method Post -Body $body -TimeoutSec 5 | Out-Null
}

Write-Host "Attenza Collector POC started. Polling $ApiBase every ${PollSeconds}s..."

while ($true) {
  try {
    $now = [DateTime]::UtcNow
    if ($expectedEndUtc -and $now -ge $expectedEndUtc) {
      Flush-Segment $currentApp $segmentStart $expectedEndUtc
      Clear-CollectorState
      Write-Host "Scheduled cutoff reached. Collector exiting cleanly."
      break
    }

    $status = Invoke-RestMethod -Uri "$ApiBase/work-tracker/collector/status" -Headers $headers -Method Get -TimeoutSec 5
    $consecutiveFailures = 0

    if (-not $status.active) {
      if ($wasActive) {
        Flush-Segment $currentApp $segmentStart $now
        Clear-CollectorState
        Write-Host "Work session ended (checkout/cutoff). Collector exiting cleanly."
        break
      }
      Clear-CollectorState
      Write-Host "No active work session found. Collector exiting cleanly."
      break
    }

    $wasActive = $true
    if ($status.expectedEndAt) {
      $expectedEndUtc = ([DateTime]::Parse($status.expectedEndAt)).ToUniversalTime()
      if ([DateTime]::UtcNow -ge $expectedEndUtc) {
        Flush-Segment $currentApp $segmentStart $expectedEndUtc
        Clear-CollectorState
        Write-Host "Scheduled cutoff reached. Collector exiting cleanly."
        break
      }
    }

    $hwnd = [AttenzaWin32]::GetForegroundWindow()
    $procId = 0
    [AttenzaWin32]::GetWindowThreadProcessId($hwnd, [ref]$procId) | Out-Null
    $procName = if ($procId -gt 0) { (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName } else { $null }
    $now = [DateTime]::UtcNow

    if ($procName -ne $currentApp) {
      Flush-Segment $currentApp $segmentStart $now
      $currentApp = $procName
      $segmentStart = if ($procName) { $now } else { $null }
    } elseif ($currentApp -and $segmentStart -and ($now - $segmentStart).TotalSeconds -ge 60) {
      Flush-Segment $currentApp $segmentStart $now
      $segmentStart = $now
    }
  } catch {
    $consecutiveFailures += 1
    Clear-CollectorState
    if ($consecutiveFailures -ge 3) {
      Write-Host "Cannot confirm active session after 3 attempts. Stopping collector safely."
      break
    }
  }

  Start-Sleep -Seconds $PollSeconds
}
