# Read-only, candidate/installed acceptance process only. Never changes display settings.
param([Parameter(Mandatory=$true)][int]$OwnedProcessId)
$ErrorActionPreference='Stop'
function Hash([string]$Path){
    $stream=[IO.File]::OpenRead($Path);$algorithm=[Security.Cryptography.SHA256]::Create()
    try{return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-','').ToLowerInvariant()}
    finally{$algorithm.Dispose();$stream.Dispose()}
}
$projectRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$candidate=Join-Path $projectRoot 'src-tauri/target/release/candidates/phase-26-notebook/data-viewer.exe'
$installed=Join-Path $projectRoot '.tmp/phase-26/installer/installed/Data Viewer Phase26 Acceptance/data-viewer-phase26-acceptance.exe'
$proc=Get-Process -Id $OwnedProcessId
if($proc.Path -ine $candidate -and $proc.Path -ine $installed){throw 'PID is not the exact owned acceptance executable'}
if($proc.MainWindowHandle -eq 0){throw 'Owned process has no native top-level window'}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class P26DpiProbe {
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h,uint flags);
  [DllImport("shcore.dll")] public static extern int GetScaleFactorForMonitor(IntPtr h,out int scale);
}
'@
$windowOwner=[uint32]0
[P26DpiProbe]::GetWindowThreadProcessId($proc.MainWindowHandle,[ref]$windowOwner)|Out-Null
if($windowOwner -ne $OwnedProcessId){throw 'Native window belongs to a different PID'}
$dpi=[P26DpiProbe]::GetDpiForWindow($proc.MainWindowHandle)
$monitor=[P26DpiProbe]::MonitorFromWindow($proc.MainWindowHandle,2)
$scale=0;$hr=[P26DpiProbe]::GetScaleFactorForMonitor($monitor,[ref]$scale)
if($dpi -eq 0 -or $hr -ne 0){throw 'OS DPI query failed; never substitute browser emulation'}
[ordered]@{At=(Get-Date).ToUniversalTime().ToString('o');OwnedProcessId=$OwnedProcessId;ProcessStartUtc=$proc.StartTime.ToUniversalTime().ToString('o');Executable=$proc.Path;Sha256=(Hash $proc.Path);WindowHandle=$proc.MainWindowHandle.ToInt64();OsWindowDpi=$dpi;OsWindowScalePercent=($dpi/96.0*100);MonitorScalePercent=$scale;ScaleHresult=$hr;SettingsChanged=$false}|ConvertTo-Json
