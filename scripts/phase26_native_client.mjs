// Shared acceptance-only process/client helpers. No formal EXE fallback.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { chromium } from "@playwright/test";
import { operateOwnedSaveDialog } from "./native_owned_save_dialog.mjs";

const runFile = promisify(execFile);
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function poll(read, done, timeout = 120_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { const value = await read(); if (done(value)) return value; await pause(50); }
  throw new Error("Native Phase 26 acceptance timed out.");
}
export async function powershell(script, env = {}) {
  const { stdout } = await runFile("powershell", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)\n$ErrorActionPreference='Stop'\n" + script], { windowsHide: true, timeout: 30_000, env: { ...process.env, ...env } });
  return stdout.trim();
}
export class Phase26NativeClient {
  constructor(root, scratch, port = 9527) {
    this.root = root; this.scratch = scratch; this.port = port;
    this.binary = path.join(root, "src-tauri/target/release/candidates/phase-26-notebook/data-viewer.exe");
    this.identifier = "com.denrew88.data-viewer-phase26-acceptance";
    this.launches = []; this.dialogs = [];
  }
  async invoke(command, args = {}) {
    const response = await this.page.evaluate(async ({ command, args }) => {
      try { return { ok: true, value: await window.__TAURI_INTERNALS__.invoke(command, args) }; }
      catch (error) { return { ok: false, error }; }
    }, { command, args });
    if (!response.ok) throw new Error(`${command}: ${JSON.stringify(response.error)}`);
    return response.value;
  }
  async launch(paths = []) {
    await fs.stat(this.binary); // An absent draft is a blocker, never a fallback.
    this.owned = JSON.parse(await powershell(`
$arguments=@((ConvertFrom-Json $env:P26_ARGUMENTS) | ForEach-Object { '"'+$_+'"' })
$p=if($arguments.Count){Start-Process -FilePath $env:P26_BINARY -WorkingDirectory $env:P26_ROOT -ArgumentList $arguments -WindowStyle Hidden -PassThru}else{Start-Process -FilePath $env:P26_BINARY -WorkingDirectory $env:P26_ROOT -WindowStyle Hidden -PassThru}
[pscustomobject]@{pid=$p.Id;path=$p.Path;ticks=$p.StartTime.Ticks.ToString()} | ConvertTo-Json -Compress
`, { P26_BINARY: this.binary, P26_ROOT: this.root, P26_ARGUMENTS: JSON.stringify(paths), WEBVIEW2_USER_DATA_FOLDER: path.join(this.scratch, `webview-${this.launches.length}`), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${this.port}` }));
    this.launches.push({ ...this.owned, paths });
    this.browser = await poll(async () => { try { return await chromium.connectOverCDP(`http://127.0.0.1:${this.port}`, { timeout: 1500 }); } catch { return null; } }, Boolean);
    this.page = await poll(() => this.browser.contexts().flatMap((context) => context.pages()).find((page) => page.url().includes("tauri.localhost")), Boolean);
    this.page.setDefaultTimeout(60_000);
    await this.page.waitForFunction(() => typeof window.__TAURI_INTERNALS__?.invoke === "function");
    assert.equal(await this.invoke("plugin:app|identifier"), this.identifier);
    assert.equal((await this.invoke("health_check")).appVersion, "0.26.0");
    await this.page.getByRole("button", { name: this.readyButtonName ?? "Notebook", exact: true }).waitFor();
    await this.page.evaluate(async () => { await document.fonts.ready; await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  }
  async choose(kind, destination, alreadyTriggered = false) {
    const title = { save: "Save notebook", open: "Open notebook", source: "Locate source file", html: "Export interactive HTML", jupyter: "Export Jupyter notebook bundle" }[kind];
    assert(title);
    const pending = alreadyTriggered ? Promise.resolve(null) : this.invoke("notebook_choose_path", { kind, defaultName: path.basename(destination) });
    const exists = await fs.stat(destination).then(() => true, () => false);
    const result = await operateOwnedSaveDialog(powershell, { pid: this.owned.pid, title, kind: ["open", "source"].includes(kind) ? kind : "save", destination, overwrite: exists && ["save", "html", "jupyter"].includes(kind) ? "accept" : "" });
    this.dialogs.push({ kind, destination, ...result });
    return alreadyTriggered ? result : pending;
  }
  async memory() {
    return JSON.parse(await powershell(`
$main=Get-Process -Id ([int]$env:P26_PID) -ErrorAction Stop
if($main.StartTime.Ticks.ToString() -ne $env:P26_TICKS){throw 'Reused owned PID'}
if(-not [string]::Equals([IO.Path]::GetFullPath($main.Path),[IO.Path]::GetFullPath($env:P26_BINARY),[StringComparison]::OrdinalIgnoreCase)){throw 'Unowned executable'}
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class Phase26OwnedProcessIO {
  [StructLayout(LayoutKind.Sequential)]
  public struct Counters {
    public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
    public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
  }
  [DllImport("kernel32.dll", SetLastError=true)]
  [return: MarshalAs(UnmanagedType.Bool)]
  private static extern bool GetProcessIoCounters(IntPtr process, out Counters counters);
  public static Counters Read(IntPtr process) {
    Counters counters;
    if (!GetProcessIoCounters(process, out counters)) throw new Win32Exception(Marshal.GetLastWin32Error());
    return counters;
  }
}
'@
# Query children of an already-owned PID only; never enumerate unrelated process
# command lines, paths, counters, or memory. Capture birth times against PID reuse.
$birth=@{};$birth[$main.Id]=$main.StartTime.ToUniversalTime()
$queue=[Collections.Generic.Queue[int]]::new();$queue.Enqueue($main.Id)
while($queue.Count -gt 0){
  $parentId=$queue.Dequeue()
  foreach($child in @(Get-CimInstance Win32_Process -Filter ('ParentProcessId='+$parentId) | Select-Object ProcessId,CreationDate)){
    $childId=[int]$child.ProcessId
    if($birth.ContainsKey($childId) -or -not $child.CreationDate){continue}
    $created=([DateTime]$child.CreationDate).ToUniversalTime()
    if($created -lt $birth[$parentId]){continue}
    $birth[$childId]=$created;$queue.Enqueue($childId)
  }
}
$owned=@();$errors=@()
foreach($id in @($birth.Keys)){
  $p=Get-Process -Id $id -ErrorAction SilentlyContinue
  if(-not $p){$errors+=('Owned child exited before counters were read: '+$id);continue}
  if([Math]::Abs(($p.StartTime.ToUniversalTime()-$birth[$id]).TotalMilliseconds) -gt 1){$errors+=('Owned PID birth identity changed: '+$id);continue}
  $io=$null;$ioError=$null
  try{$counter=[Phase26OwnedProcessIO]::Read($p.Handle);$io=[pscustomobject]@{readTransferBytes=$counter.ReadTransferCount.ToString();writeTransferBytes=$counter.WriteTransferCount.ToString();otherTransferBytes=$counter.OtherTransferCount.ToString();readOperations=$counter.ReadOperationCount.ToString();writeOperations=$counter.WriteOperationCount.ToString();otherOperations=$counter.OtherOperationCount.ToString()}}
  catch{$ioError=$_.Exception.GetType().Name;$errors+=('Owned counter unavailable: '+$id+' '+$ioError)}
  $role=if($p.Id -eq $main.Id){'candidate'}elseif($p.ProcessName -match 'msedgewebview'){'webview'}else{'worker'}
  $owned+=[pscustomobject]@{pid=$p.Id;ticks=$p.StartTime.Ticks.ToString();role=$role;workingSetBytes=$p.WorkingSet64;peakWorkingSetBytes=$p.PeakWorkingSet64;privateBytes=$p.PrivateMemorySize64;cpuMs=$p.TotalProcessorTime.TotalMilliseconds;userCpuMs=$p.UserProcessorTime.TotalMilliseconds;kernelCpuMs=$p.PrivilegedProcessorTime.TotalMilliseconds;io=$io;ioError=$ioError}
}
[pscustomobject]@{at=[DateTime]::UtcNow.ToString('o');processes=$owned;errors=$errors;workingSetBytes=($owned|Measure-Object workingSetBytes -Sum).Sum;privateBytes=($owned|Measure-Object privateBytes -Sum).Sum;cpuMs=($owned|Measure-Object cpuMs -Sum).Sum}|ConvertTo-Json -Depth 6 -Compress
`, { P26_PID: String(this.owned.pid), P26_TICKS: this.owned.ticks, P26_BINARY: this.binary }));
  }
  async stop() {
    await this.browser?.close().catch(() => {}); this.browser = null;
    if (!this.owned) return;
    await powershell(`
$p=Get-Process -Id ([int]$env:P26_PID) -ErrorAction SilentlyContinue
if($p){try{if($p.HasExited){return}
if($p.StartTime.Ticks.ToString() -ne $env:P26_TICKS){throw 'Reused owned PID'}
if(-not [string]::Equals([IO.Path]::GetFullPath($p.Path),[IO.Path]::GetFullPath($env:P26_BINARY),[StringComparison]::OrdinalIgnoreCase)){throw 'Unowned executable'}
$p.Kill();if(-not $p.WaitForExit(5000)){throw 'Owned process did not exit'}
}catch{if(-not $p.HasExited){throw}}}
exit 0
`, { P26_PID: String(this.owned.pid), P26_TICKS: this.owned.ticks, P26_BINARY: this.binary });
    this.owned = null;
  }
}
