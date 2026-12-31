# Attenza Windows Collector — Feasibility & Smart App Control Report

## 1. Why Desktop Collection Is Optional
A web browser cannot monitor other desktop applications (e.g., VS Code, Premiere Pro, Excel). Therefore, automatic desktop application tracking requires an optional local collector. Attenza's core HRMS, attendance, tasks, field visits, and **+ Add Work Activity** work 100% in the browser without installing any desktop software.

## 2. Smart App Control (Windows 11) Compatibility
Windows 11 Smart App Control (SAC) blocks unsigned or untrusted `.exe`/`.msi` binaries.
- **Never** ask employees to disable Smart App Control, Microsoft Defender, or Windows security policies.
- For production distribution of a compiled `.exe`/`.msi` collector, the binary and installer **must be Authenticode-signed** using a trusted certificate (OV/EV Code Signing Certificate or **Microsoft Trusted Signing**).
- Until a signed installer is provisioned, the PowerShell POC (`attenza-collector.ps1`) can be evaluated internally on developer/managed machines without distributing unsigned executables.

## 3. Privacy & Session Boundaries
- Collects **only**: foreground process name (`Code.exe`, `Premiere.exe`), start/end timestamps, and idle duration via Win32 `GetForegroundWindow` + `GetLastInputInfo`.
- **Never** captures: keystrokes, passwords, clipboard contents, screenshots, webcam, or microphone.
- Polls `GET /api/v1/work-tracker/collector/status` and immediately stops collecting when the employee checks out or reaches the scheduled cutoff.
- Server-side `ApplicationRule` (`work | personal | restricted`) drops detailed records for `personal` and `restricted` apps.
