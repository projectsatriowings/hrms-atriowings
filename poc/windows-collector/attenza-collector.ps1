<#
.SYNOPSIS
  Attenza Windows Activity Collector (Optional POC)
.DESCRIPTION
  Metadata-only foreground application & idle duration collector.
  - Collects ONLY foreground process name, start/end timestamps, and idle duration.
  - NEVER captures keystrokes, passwords, clipboard, screenshots, or window contents.
  - Polls Attenza /work-tracker/collector/status and stops immediately on checkout or cutoff.
#>
param(
  [Parameter(Mandatory = $true)][string]$ApiBase,
  [Parameter(Mandatory = $true)][string]$DeviceToken,
  [int]$PollSeconds = 60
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

Write-Host "Attenza Collector POC started. Polling $ApiBase every ${PollSeconds}s..."

while ($true) {
  try {
    $status = Invoke-RestMethod -Uri "$ApiBase/work-tracker/collector/status" -Headers $headers -Method Get -TimeoutSec 10
    if (-not $status.active) {
      $currentApp = $null
      $segmentStart = $null
      Start-Sleep -Seconds $PollSeconds
      continue
    }

    $hwnd = [AttenzaWin32]::GetForegroundWindow()
    $procId = 0
    [AttenzaWin32]::GetWindowThreadProcessId($hwnd, [ref]$procId) | Out-Null
    $procName = if ($procId -gt 0) { (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName } else { $null }
    $now = [DateTime]::UtcNow

    if ($currentApp -and $segmentStart -and ($now - $segmentStart).TotalSeconds -ge 60) {
      $idleMins = [AttenzaWin32]::GetIdleMinutes()
      $body = @{
        source = "desktop_agent"
        items = @(
          @{
            appOrDomain = "$currentApp.exe"
            startedAt = $segmentStart.ToString("o")
            endedAt = $now.ToString("o")
            idleMinutes = $idleMins
          }
        )
      } | ConvertTo-Json -Depth 4
      Invoke-RestMethod -Uri "$ApiBase/work-tracker/collector/usage" -Headers $headers -Method Post -Body $body -TimeoutSec 10 | Out-Null
      $segmentStart = $now
    }

    if ($procName -ne $currentApp) {
      $currentApp = $procName
      $segmentStart = $now
    }
  } catch {
    # Transient network/session errors stop segment accumulation safely
    $currentApp = $null
    $segmentStart = $null
  }

  Start-Sleep -Seconds $PollSeconds
}
