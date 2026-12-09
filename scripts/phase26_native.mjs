// Actual isolated WebView2 + Rust IPC. Seed creation is identified separately
// from UI interactions; browser mocks and the formal EXE are never substituted.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import { chromium, expect } from "@playwright/test";
import { operateOwnedSaveDialog } from "./native_owned_save_dialog.mjs";

const root = path.resolve(import.meta.dirname, "..");
const binary = path.join(root, "src-tauri/target/release/candidates/phase-26-notebook/data-viewer.exe");
const output = path.join(root, ".tmp/phase-26/native");
const runId = randomUUID();
const scratch = path.join(output, runId);
const resumePortableExport = process.argv.includes("--resume-portable-export");
const files = {
  notebook: path.join(output, "매출분석.dvnb"), external: path.join(output, "external.dvnb"),
  html: path.join(output, "analysis.html"), current: path.join(output, "analysis-current.zip"),
  sources: path.join(output, "analysis-sources.zip"), ack: path.join(output, "ack-after-release.dvnb"),
};
const report = { state: "running", runId, binary, startedAt: new Date().toISOString(), checks: [], launches: [], dialogs: [], consoleErrors: [], outputs: files,
  scope: "Composite seed uses actual native SQL/capture IPC. Open/Save/export/dirty guard/Locate use the actual UI and owned Windows dialogs. OS association is a separate installer gate." };
const runFile = promisify(execFile);
const check = expect.configure({ timeout: 30_000 });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let owned, browser, page, previousReport;
async function ps(script, env = {}) {
  const { stdout } = await runFile("powershell", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)\n$ErrorActionPreference='Stop'\n" + script], { windowsHide: true, timeout: 30_000, env: { ...process.env, ...env } });
  return stdout.trim();
}
async function poll(read, done, timeout = 60_000) {
  const end = performance.now() + timeout;
  while (performance.now() < end) { const value = await read(); if (done(value)) return value; await sleep(75); }
  throw new Error("Timed out waiting for the Phase 26 native candidate.");
}
async function invoke(command, args = {}) {
  const response = await page.evaluate(async ({ command, args }) => {
    try { return { ok: true, value: await window.__TAURI_INTERNALS__.invoke(command, args) }; }
    catch (error) { return { ok: false, error }; }
  }, { command, args });
  if (!response.ok) { (report.nativeInvokeErrors ??= []).push({ command, code: response.error?.code ?? null, message: String(response.error?.message ?? response.error).slice(0, 4096) }); const error = new Error(`${command}: ${JSON.stringify(response.error)}`); error.nativeError = response.error; throw error; }
  return response.value;
}
async function launch(paths = []) {
  owned = JSON.parse(await ps(`
$arguments=@((ConvertFrom-Json $env:P26_ARGUMENTS) | ForEach-Object { '"'+$_+'"' })
$p=if($arguments.Count){Start-Process -FilePath $env:P26_BINARY -WorkingDirectory $env:P26_ROOT -ArgumentList $arguments -WindowStyle Hidden -PassThru}else{Start-Process -FilePath $env:P26_BINARY -WorkingDirectory $env:P26_ROOT -WindowStyle Hidden -PassThru}
[pscustomobject]@{pid=$p.Id;path=$p.Path;ticks=$p.StartTime.Ticks.ToString()} | ConvertTo-Json -Compress
`, { P26_BINARY: binary, P26_ROOT: root, P26_ARGUMENTS: JSON.stringify(paths), WEBVIEW2_USER_DATA_FOLDER: path.join(scratch, `webview-${report.launches.length}`), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9526" }));
  report.launches.push({ ...owned, operands: paths });
  browser = await poll(async () => { try { return await chromium.connectOverCDP("http://127.0.0.1:9526", { timeout: 1500 }); } catch { return null; } }, Boolean);
  page = await poll(() => browser.contexts().flatMap((context) => context.pages()).find((candidate) => candidate.url().includes("tauri.localhost")), Boolean);
  page.on("pageerror", (error) => report.consoleErrors.push(error.stack ?? error.message));
  await page.waitForFunction(() => typeof window.__TAURI_INTERNALS__?.invoke === "function");
  const bridgeTrace = await page.evaluate(() => {
    const bridge = window.__TAURI_INTERNALS__, original = bridge.invoke;
    window.__P26_NATIVE_FAILURES__ = [];
    bridge.invoke = async function (...args) {
      try { return await original.apply(bridge, args); }
      catch (error) { const entries = window.__P26_NATIVE_FAILURES__; entries.push({ command: String(args[0]), code: error?.code ?? null, message: String(error?.message ?? error).slice(0, 4096) }); if (entries.length > 64) entries.shift(); throw error; }
    };
    return { installed: bridge.invoke !== original, method: "Pass-through native invoke error trace; no mocked response or changed arguments" };
  });
  (report.bridgeTrace ??= []).push(bridgeTrace);
  assert.equal(await invoke("plugin:app|identifier"), "com.denrew88.data-viewer-phase26-acceptance", "Refuse the formal application namespace");
  assert.equal((await invoke("health_check")).appVersion, "0.26.0");
  await check(page.getByRole("button", { name: "Notebook", exact: true })).toBeVisible();
}
async function stop() {
  await browser?.close().catch(() => {}); browser = null;
  if (!owned) return;
  await ps(`
$p=Get-Process -Id ([int]$env:P26_PID) -ErrorAction SilentlyContinue
if($p){if(-not [string]::Equals([IO.Path]::GetFullPath($p.Path),[IO.Path]::GetFullPath($env:P26_BINARY),[StringComparison]::OrdinalIgnoreCase)){throw 'Unowned PID path'}
if($p.StartTime.Ticks.ToString() -ne $env:P26_TICKS){throw 'Reused PID'}
Stop-Process -Id $p.Id
if(-not $p.WaitForExit(5000)){throw 'Owned process did not stop'}}
`, { P26_PID: String(owned.pid), P26_BINARY: binary, P26_TICKS: owned.ticks });
  owned = null;
}
async function record(testId, action) {
  const start = performance.now(), item = { testId, state: "pass" };
  try { Object.assign(item, await action()); }
  catch (error) { item.state = "fail"; item.error = error.stack ?? String(error); if (!String(error).includes("Native export diagnostics:")) item.diagnostics = await failureDiagnostics("checkpoint", error); throw error; }
  finally { item.elapsedMs = Math.round(performance.now() - start); report.checks.push(item); await checkpoint(); console.log(JSON.stringify(item)); }
}
async function checkpoint() { const text = JSON.stringify(report, null, 2) + "\n"; await fs.writeFile(path.join(scratch, "native-results.json"), text); await fs.writeFile(path.join(output, "native-results.json"), text); }
async function failureDiagnostics(label, error) {
  const basename = `failure-${Date.now()}-${label.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80)}`;
  const diagnostic = { label, error: String(error), expectedDialogTitle: { html: "Export interactive HTML", jupyter: "Export Jupyter notebook bundle", save: "Save notebook", open: "Open notebook", source: "Locate source file" }[label] ?? null };
  try {
    diagnostic.ui = await page.evaluate(() => ({ bodyText: document.body.innerText.slice(0, 24_000), alerts: [...document.querySelectorAll("[role='alert']")].map((node) => node.textContent?.slice(0, 4096)), notices: [...document.querySelectorAll(".notebook-notice")].map((node) => node.textContent?.slice(0, 4096)), progress: [...document.querySelectorAll(".notebook-progress,[aria-label='Capturing notebook']")].map((node) => node.textContent?.slice(0, 4096)), invokeErrors: window.__P26_NATIVE_FAILURES__ ?? [] }));
    diagnostic.screenshot = path.join(scratch, `${basename}.png`);
    await page.screenshot({ path: diagnostic.screenshot });
  } catch (captureError) { diagnostic.captureError = String(captureError); }
  try {
    diagnostic.ownedWindowTitles = JSON.parse(await ps(`
$ownedProcess=Get-Process -Id ([int]$env:P26_PID) -ErrorAction Stop
if($ownedProcess.StartTime.Ticks.ToString() -ne $env:P26_TICKS){throw 'Reused diagnostic PID'}
if(-not [string]::Equals([IO.Path]::GetFullPath($ownedProcess.Path),[IO.Path]::GetFullPath($env:P26_BINARY),[StringComparison]::OrdinalIgnoreCase)){throw 'Unowned diagnostic PID'}
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class P26ObservedWindows {
  private delegate bool Enumerate(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] private static extern bool EnumWindows(Enumerate callback,IntPtr p);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr h,StringBuilder text,int capacity);
  public static string[] Titles(uint pid){var titles=new List<string>();EnumWindows((h,p)=>{uint owner;GetWindowThreadProcessId(h,out owner);if(owner==pid){var text=new StringBuilder(512);GetWindowText(h,text,text.Capacity);if(text.Length>0)titles.Add(text.ToString());}return true;},IntPtr.Zero);return titles.ToArray();}
}
'@
@([P26ObservedWindows]::Titles([uint32]$env:P26_PID))|ConvertTo-Json -Compress
`, { P26_PID: String(owned.pid), P26_TICKS: owned.ticks, P26_BINARY: binary }));
  } catch (titlesError) { diagnostic.titlesError = String(titlesError); }
  const file = path.join(scratch, `${basename}.json`);
  await fs.writeFile(file, JSON.stringify(diagnostic, null, 2) + "\n");
  (report.failureDiagnostics ??= []).push({ file, ...diagnostic });
  return file;
}
async function nativeDialog(kind, destination, trigger) {
  const titles = { save: "Save notebook", open: "Open notebook", source: "Locate source file", html: "Export interactive HTML", jupyter: "Export Jupyter notebook bundle" };
  const pending = (trigger ? Promise.resolve().then(trigger) : invoke("notebook_choose_path", { kind, defaultName: destination ? path.basename(destination) : undefined })).then((value) => ({ ok: true, value }), (error) => ({ ok: false, error }));
  // The helper selects only a dialog with this exact title and verified PID.
  try {
    const observed = await operateOwnedSaveDialog(ps, { pid: owned.pid, title: titles[kind], kind: ["open", "source"].includes(kind) ? kind : "save", destination: destination ?? "", overwrite: ["save", "html", "jupyter"].includes(kind) && destination && await fs.stat(destination).then(() => true, () => false) ? "accept" : "" });
    report.dialogs.push({ kind, ...observed, destination: destination ?? null });
    const result = await pending;
    if (!result.ok) throw result.error;
    return trigger ? observed : result.value;
  } catch (error) { const file = await failureDiagnostics(kind, error); throw new Error(`${String(error)}\nNative export diagnostics: ${file}`); }
}
async function menu(name) { await page.getByRole("button", { name: "Notebook", exact: true }).click(); await page.getByRole("menuitem", { name, exact: true }).click(); }
async function discardIfAsked() { const guard = page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true }); if (await guard.isVisible().catch(() => false)) await guard.getByRole("button", { name: "Discard changes", exact: true }).click(); }
async function openUi(file) { await menu("Open notebook"); await discardIfAsked(); await nativeDialog("open", file, () => Promise.resolve()); await check(page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible(); }
const editor = () => page.getByRole("textbox", { name: "SQL editor", exact: true });
async function editorText() {
  return editor().evaluate((element) => {
    if (element.querySelector(".cm-gap")) throw new Error("This exact small-fixture SQL check must not read a virtualized partial document");
    const lines = [...element.querySelectorAll(":scope > .cm-line")];
    if (!lines.length) throw new Error("CodeMirror has not exposed its small-fixture lines");
    return lines.map((line) => line.textContent ?? "").join("\n");
  });
}
async function assertEditorExact(expected) {
  await check.poll(editorText).toBe(expected);
}
async function assertDraftB() {
  const expected = JSON.parse(await fs.readFile(path.join(output, "expected-analysis.json"), "utf8"));
  await assertEditorExact(expected.draft);
}
const plan = () => ({ filters: [], search: null, sort: [], projection: [] });
const view = (columns) => ({ draftPlan: plan(), committedPlan: plan(), grid: { order: columns.map((column) => column.id), hidden: [], widths: {} } });
const portableColumns = (columns, labels = {}) => columns.map((column, ordinal) => ({ id: `c${ordinal}`, ordinal, name: labels[column.name] ?? column.name, logicalType: column.valueLogicalType || column.logicalType, nullable: column.nullable }));
const snapshot = (id) => ({ entry: `snapshots/${id}.parquet`, bytes: null, sha256: null });
const identity = (source) => ({ documentId: source.documentId, sessionId: source.sessionId });
async function readWorkspace(file) {
  assert((await fs.stat(file)).size < 32 * 1024 * 1024, "Inspect only the small native acceptance notebook");
  const python = path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe");
  const script = String.raw`
import json, struct, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    entries = [entry for entry in archive.infolist() if entry.filename == "workspace.json"]
    if len(entries) != 1 or entries[0].file_size > 16 * 1024 * 1024:
        raise ValueError("Expected one bounded workspace.json")
    entry = entries[0]
    workspace = json.loads(archive.read(entry).decode("utf-8"))
    raw_size = None
    with open(sys.argv[1], "rb") as source:
        source.seek(archive.start_dir)
        for _ in archive.infolist():
            header = source.read(46)
            if header[:4] != b"PK\x01\x02":
                raise ValueError("Invalid central directory while recording ZIP64 evidence")
            name_size, extra_size, comment_size = struct.unpack_from("<HHH", header, 28)
            name = source.read(name_size)
            source.seek(extra_size + comment_size, 1)
            if name == b"workspace.json":
                raw_size = struct.unpack_from("<I", header, 24)[0]
                break
    result = {"workspace": workspace, "zipDiagnostics": {"reader": "Python stdlib zipfile", "workspaceBytes": entry.file_size, "compressedBytes": entry.compress_size, "centralSize32": raw_size, "usesZip64Size": raw_size == 0xffffffff, "jsonValid": True}}
    sys.stdout.write(json.dumps(result, ensure_ascii=True))
`;
  const { stdout } = await runFile(python, ["-c", script, file], { windowsHide: true, timeout: 30_000, maxBuffer: 32 * 1024 * 1024 });
  const parsed = JSON.parse(stdout);
  (report.zipDiagnostics ??= []).push({ file, ...parsed.zipDiagnostics });
  return parsed.workspace;
}
async function readyCsvInput(input, expectedRows) {
  const deadline = performance.now() + 120_000;
  let active = input;
  while (performance.now() < deadline) {
    try {
      const latest = await invoke("get_data_file_status", identity(active));
      active = { ...active, ...latest };
      const rowState = latest.summary.rowCountStatus;
      if (["failed", "cancelled"].includes(rowState.state)) throw new Error(`Native CSV row scan failed for ${path.basename(input.path)}: ${JSON.stringify(rowState)}`);
      let preparation = await invoke("get_csv_preparation_status", identity(active));
      if (preparation === null) preparation = await invoke("prepare_csv_session", identity(active));
      if (["failed", "cancelled"].includes(preparation.state)) throw new Error(`Native CSV preparation failed for ${path.basename(input.path)}: ${JSON.stringify(preparation)}`);
      assert(["preparing", "ready"].includes(preparation.state), "Unexpected native CSV preparation state");
      if (rowState.state === "complete" && preparation.state === "ready") {
        assert.equal(latest.summary.rowCount, expectedRows);
        assert.equal(preparation.totalRows, expectedRows);
        assert.equal(preparation.error, null);
        const profile = await invoke("get_csv_profile", identity(active));
        assert.equal(profile.documentId, active.documentId);
        assert.equal(profile.sessionId, active.sessionId);
        // A late profile/header application must not mix the prior summary with
        // a new runtime identity. Only StaleSession re-resolves the same file.
        const confirmed = await invoke("get_data_file_status", identity(active));
        (report.csvReady ??= []).push({ file: path.basename(input.path), ...identity(active), rows: expectedRows, preparationState: preparation.state, sourceReadBytes: preparation.sourceReadBytes, profileGeneration: profile.profile.generation, profileMode: profile.profile.mode });
        return { ...active, ...confirmed, readyProfile: profile.profile };
      }
    } catch (error) {
      if (error.nativeError?.code !== "StaleSession") throw error;
      const refreshed = await invoke("open_data_file", { path: input.path });
      assert.equal(refreshed.documentId, input.documentId, "The fixture must remain the same native document");
      active = { ...input, ...refreshed };
    }
    await sleep(50);
  }
  throw new Error(`CSV source did not reach complete row count and ready native preparation within 120 seconds: ${path.basename(input.path)}`);
}
async function seedAnalysis(salesPath, customersPath) {
  const opened = await invoke("open_data_paths", { request: { requestId: `native-${randomUUID()}`, origin: "startupArg", paths: [salesPath, customersPath] } });
  assert.deepEqual(opened.failures, []);
  const inputs = [];
  for (const [index, input] of opened.opened.entries()) inputs.push(await readyCsvInput(input, index === 0 ? 48 : 4));
  const sources = [], runtime = { sources: [], results: [], blocks: [] };
  for (const [index, input] of inputs.entries()) {
    const profile = structuredClone(input.readyProfile);
    delete profile.generation; const metadata = input.summary.csvMetadata;
    const source = { id: `source-native-${index}`, fileId: `file-native-${index}`, label: path.basename(input.path), format: "csv", path: input.path, csv: { headerMode: metadata.headerMode, headerUsed: metadata.headerUsed, delimiter: metadata.delimiter, profile }, columns: portableColumns(input.summary.columns, input.summary.columnLabels), rowCount: input.summary.rowCount, fingerprint: null, entry: null };
    sources.push(source); runtime.sources.push({ sourceId: source.id, ...identity(input), columnIds: input.summary.columns.map((column) => column.name) });
  }
  const bindings = sources.map((source, index) => ({ sourceId: source.id, alias: index ? "customers" : "sales", columnMode: "name" }));
  const statement = "SELECT s.id, s.amount, c.segment, s.category FROM sales s JOIN customers c ON s.customer_id = c.customer_id ORDER BY s.id";
  const draft = "-- draft B has not been executed\nSELECT 999999 AS draft_only;";
  const runId = `native-sql-${randomUUID()}`;
  await invoke("start_sql_query", { request: { runId, sql: statement, action: "execute", tables: inputs.map((input, index) => ({ ...identity(input), alias: index ? "customers" : "sales", columnMode: "name" })) } });
  const status = await poll(() => invoke("get_sql_query_status", { runId }), (value) => ["complete", "failed", "cancelled"].includes(value.state));
  assert.equal(status.state, "complete", JSON.stringify(status.error)); assert.equal(status.rowCount, 48);
  const columns = status.columns.map((column, ordinal) => ({ id: `c${ordinal}`, ordinal, name: column.name, logicalType: column.logicalType, nullable: column.nullable }));
  const resultId = "result-native-actual-A", blockId = "block-native-selected", blockRuntimeId = `native-block-${randomUUID()}`;
  const executionSources = runtime.sources.map((source) => ({ sourceId: source.sourceId, documentId: source.documentId, sessionId: source.sessionId }));
  runtime.results.push({ resultId, runId, runtimeResultId: status.resultId, columnIds: status.columns.map((column) => column.id), executionSources });
  const selection = { rowStart: 2, rowEndExclusive: 18, columnIds: [status.columns[2].id, status.columns[1].id] };
  await invoke("capture_chart_selection", { request: { requestId: blockRuntimeId, source: { kind: "sql", runId, resultId: status.resultId }, selection } });
  const blockColumns = [columns[2], columns[1]].map((column, ordinal) => ({ ...column, id: `c${ordinal}`, ordinal }));
  runtime.blocks.push({ blockId, runtimeBlockId: blockRuntimeId, columnIds: selection.columnIds, executionSources });
  const reference = (datasetId, schema, ordinal) => ({ datasetId, columnId: schema[ordinal].id, ordinal, name: schema[ordinal].name, logicalType: schema[ordinal].logicalType });
  const tabId = "sql-native-analysis";
  const card = (kind, binding, datasetId, schema, x, y, options = {}) => ({ id: `card-native-${kind}`, title: `${kind} analysis`, kind, binding, x: reference(datasetId, schema, x), y: y === null ? null : reference(datasetId, schema, y), filter: null, options, width: 48, height: 300, view: null });
  const cards = [
    card("scatter", { kind: "pinned", resultId }, resultId, columns, 0, 1, { scatterLabel: reference(resultId, columns, 3), xScale: "linear", yScale: "linear" }),
    card("line", { kind: "follow", tabId }, resultId, columns, 0, 1, { line: { aggregate: "raw" } }),
    card("histogram", { kind: "file", sourceId: sources[0].id, selection: null }, sources[0].id, sources[0].columns, 1, null, { histogram: { mode: "count", count: 9 } }),
    card("box", { kind: "block", blockId }, blockId, blockColumns, 0, 1, { whiskers: "iqr", showOutliers: true }),
    card("violin", { kind: "follow", tabId }, resultId, columns, 2, 1, { violinBandwidth: 2, showOutliers: true }),
    card("bar", { kind: "follow", tabId }, resultId, columns, 2, 1, { bar: { aggregate: "sum", sort: "category", limit: 32 }, barOrientation: "vertical" }),
  ];
  const now = new Date().toISOString();
  const workspace = { format: "Data Viewer Notebook", formatVersion: 1, id: "notebook-native-integration", createdAt: now, savedAt: now, sources, results: [{ id: resultId, sql: statement, bindings, referencedSourceIds: sources.map((source) => source.id), columns, rowCount: 48, capturedAt: now, snapshot: snapshot(resultId) }], blocks: [{ id: blockId, name: "Selected segment and amount", columns: blockColumns, rowCount: 16, snapshot: snapshot(blockId), capturedAt: now, origin: { kind: "sql", resultId, plan: null }, selection: { rowStart: 2, rowEndExclusive: 18, columnIds: ["c2", "c1"] } }], state: { data: sources.map((source) => ({ fileId: source.fileId, sourceId: source.id, activeTab: "data", view: view(source.columns) })), sql: [{ id: tabId, name: "Revenue analysis", sql: draft, bindings, originSourceId: sources[0].id, lastResultId: resultId, resultView: view(columns) }], charts: [{ id: "sheet-native-analysis", name: "Analysis", cards }, { id: "sheet-native-comparison", name: "Comparison", cards: [{ ...structuredClone(cards[5]), id: "card-native-comparison", title: "Comparison totals" }] }], active: { workspace: "charts", fileId: sources[0].fileId, sqlTabId: tabId, sheetId: "sheet-native-analysis", selectedCards: { "sheet-native-analysis": cards[0].id } } } };
  for (const [destination, includeSourceIds] of [[files.external, []], [files.notebook, sources.map((source) => source.id)]]) {
    const operationId = `native-save-${randomUUID()}`;
    const capture = await invoke("notebook_begin_capture", { request: { operationId, revision: 1, workspace, runtime, options: { includeSourceIds, includeLastResults: true } } });
    try { const authorized = await nativeDialog("save", destination); await invoke("notebook_write", { request: { operationId, captureId: capture.captureId, target: { path: authorized, expected: null } } }); }
    finally { await invoke("notebook_release_capture", { captureId: capture.captureId }); }
  }
  const manifest = await readWorkspace(files.notebook);
  assert.equal(manifest.state.sql[0].sql, draft); assert.equal(manifest.results[0].sql, statement); assert.equal(manifest.blocks[0].rowCount, 16);
  assert.equal(new Set(manifest.state.charts[0].cards.map((item) => item.kind)).size, 6); assert.equal(manifest.state.charts.length, 2);
  await fs.writeFile(path.join(output, "expected-analysis.json"), JSON.stringify({ statement, draft, rows: 48, selectedRows: 16, workspace: manifest }, null, 2));
  return { seedMethod: "Actual Rust SQL and capture IPC; not a UI creation test", sourceFiles: 2, rows: 48, selectedRows: 16, chartKinds: cards.map((item) => item.kind), sheets: 2, statement, draft };
}
async function exportUi(kind, destination, mode) {
  await menu(kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook");
  const dialog = page.getByRole("dialog", { name: kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook", exact: true });
  await dialog.getByRole("combobox", { name: "Export sheet", exact: true }).selectOption({ label: "Analysis" });
  if (mode) await dialog.getByRole("combobox", { name: "Notebook analysis mode", exact: true }).selectOption(mode);
  await dialog.getByLabel("Include point labels", { exact: true }).check();
  await dialog.getByRole("button", { name: "Export analysis", exact: true }).click();
  await nativeDialog(kind, destination, () => Promise.resolve());
  await poll(() => fs.stat(destination).then((item) => item.size, () => 0), (size) => size > 0);
  await check(page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
  return { bytes: (await fs.stat(destination)).size, path: destination, method: "Actual UI rendering and native destination dialog" };
}

async function verifyRestoredAnalysis() {
  const expected = JSON.parse(await fs.readFile(path.join(output, "expected-analysis.json"), "utf8"));
  await page.getByRole("button", { name: "SQL workspace", exact: true }).click();
  await assertEditorExact(expected.draft);
  await check(page.getByText(/Saved result/).first()).toBeVisible();
  const results = page.getByRole("region", { name: "SQL workspace", exact: true }).getByRole("tabpanel", { name: "Results", exact: true });
  await check(results.getByRole("grid", { name: "Data preview", exact: true })).toHaveAttribute("aria-rowcount", "48");
  await page.getByRole("button", { name: "Charts workspace", exact: true }).click();
  const visited = [];
  // Cards may be lazy while outside the viewport. Inspect each real rendered
  // card rather than requiring off-screen computations to finish implicitly.
  for (const kind of ["scatter", "line", "histogram", "box", "violin", "bar"]) {
    const card = page.getByRole("article", { name: `${kind} analysis`, exact: true });
    await card.scrollIntoViewIfNeeded();
    await check(card).toHaveAttribute("data-state", "ready");
    await check(card.locator("canvas").first()).toBeVisible();
    visited.push(kind);
  }
  const selected = page.getByRole("article", { name: "box analysis", exact: true });
  await selected.scrollIntoViewIfNeeded();
  await selected.getByRole("button", { name: "Edit box analysis", exact: true }).click();
  await page.getByRole("button", { name: "Source Reference", exact: true }).click();
  const reference = page.getByRole("complementary", { name: "Chart source reference", exact: true });
  await reference.getByRole("button", { name: "Selection Preview", exact: true }).click();
  await check(reference.getByRole("table", { name: "Selection preview", exact: true }).locator("tbody tr")).toHaveCount(6);
  await check(reference.getByText("1–6 / 16 rows", { exact: true })).toBeVisible();
  await reference.getByRole("button", { name: "Close chart settings", exact: true }).click();
  return { chartKindsVisitedAndRendered: visited, sqlDraft: expected.draft, savedSql: expected.statement, savedRows: 48, selectedRows: 16, verification: "Actual restored UI grid/canvases/selection preview; seed manifest independently records executed A." };
}

await fs.mkdir(scratch, { recursive: true });
const priorText = await fs.readFile(path.join(output, "native-results.json"), "utf8").catch((error) => { if (error.code === "ENOENT") return null; throw error; });
if (priorText !== null) {
  assert(Buffer.byteLength(priorText) < 32 * 1024 * 1024, "Bound the prior native report before preserving it");
  previousReport = JSON.parse(priorText);
  const history = path.join(output, "history", `${Date.now()}-${runId}-previous.json`);
  await fs.mkdir(path.dirname(history), { recursive: true });
  await fs.writeFile(history, priorText, { flag: "wx" });
  report.previousReport = history;
}
try {
  const stat = await fs.stat(binary).catch(() => null);
  if (!stat) { report.state = "blocked"; report.error = "Phase 26 draft candidate is absent. Build it before running native acceptance; the formal EXE was not launched."; process.exitCode = 2; }
  else {
    report.executable = { bytes: stat.size, sha256: createHash("sha256").update(await fs.readFile(binary)).digest("hex") };
    if (resumePortableExport) {
      const portable = previousReport?.portableNotebook;
      assert.equal(typeof portable, "string", "Resume requires the previously verified portable notebook artifact");
      assert(path.resolve(portable).toLowerCase().startsWith(path.join(output, "portable").toLowerCase() + path.sep), "Resume only an owned portable artifact under .tmp/phase-26/native/portable");
      await fs.stat(portable);
      report.mode = "resume-portable-export";
      report.portableNotebook = portable;
      report.resumedBaseline = { report: report.previousReport, runId: previousReport.runId, earlierPasses: previousReport.checks.filter((item) => item.state === "pass").map((item) => item.testId), priorExecutable: previousReport.executable, portableSha256: createHash("sha256").update(await fs.readFile(portable)).digest("hex"), interpretation: "Earlier PASS evidence remains separate; this run verifies the same saved analysis and exports, not a rerun of those earlier checkpoints." };
      await launch([portable]);
      await check(page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
      await record("T-P26-039 resume same portable analysis", verifyRestoredAnalysis);
      await record("T-P26-032 resumed interactive HTML UI export", () => exportUi("html", files.html));
      await record("T-P26-034 resumed current-result notebook UI export", () => exportUi("jupyter", files.current, "currentResults"));
      await record("T-P26-035 resumed source-rerun notebook UI export", () => exportUi("jupyter", files.sources, "rerunSources"));
      report.state = "pass-resume-exports-only";
    } else {
    const salesPath = path.join(scratch, "sales.csv"), customersPath = path.join(scratch, "customers.csv");
    const hostile = "</script><script>globalThis.__DVNB_INJECTED__=true</script>&\"<tag>";
    const quoted = (value) => `"${value.replaceAll('"', '""')}"`;
    await fs.writeFile(salesPath, "id,amount,category,customer_id\n" + Array.from({ length: 48 }, (_, i) => `${i + 1},${i === 47 ? 10000 : (i * 1.25 + 1).toFixed(2)},${quoted(i === 47 ? hostile : `Group ${i % 3}`)},${i % 4 + 1}`).join("\n") + "\n");
    await fs.writeFile(customersPath, "customer_id,segment\n1,North\n2,South\n3,Rare\n4,West\n");
    await launch([salesPath, customersPath]);
    await record("T-P26-002/004/039 composite native seed", () => seedAnalysis(salesPath, customersPath));
    await record("T-P26-009 actual UI Open and portable restoration", async () => { await openUi(files.notebook); const restored = await verifyRestoredAnalysis(); await page.screenshot({ path: path.join(output, "native-analysis.png") }); return restored; });
    await record("T-P26-009 actual Save as dialog cancellation", async () => { await menu("Save as"); await page.getByRole("dialog", { name: "Save notebook options", exact: true }).getByRole("button", { name: "Save notebook", exact: true }).click(); await nativeDialog("save", null, () => Promise.resolve()); await check(page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled(); return { cancelledOwnedPicker: true }; });
    await record("T-P26-010 dirty New and native close cancellation", async () => {
      const guardDraft = "-- unsaved native guard probe\nSELECT 123;";
      await page.getByRole("button", { name: "SQL workspace", exact: true }).click(); await editor().fill(guardDraft);
      await assertEditorExact(guardDraft);
      await menu("New notebook"); const guard = page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true }); await check(guard).toBeVisible(); await guard.getByRole("button", { name: "Cancel", exact: true }).click(); await assertEditorExact(guardDraft);
      await ps(`$p=Get-Process -Id ([int]$env:P26_PID);if($p.StartTime.Ticks.ToString() -ne $env:P26_TICKS){throw 'Reused PID'}
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class P26Close { [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l); }'
if(-not [P26Close]::PostMessage($p.MainWindowHandle,0x0010,[IntPtr]::Zero,[IntPtr]::Zero)){throw 'WM_CLOSE failed'}`, { P26_PID: String(owned.pid), P26_TICKS: owned.ticks });
      await check(guard).toBeVisible(); await page.screenshot({ path: path.join(output, "native-dirty-close.png") }); await guard.getByRole("button", { name: "Cancel", exact: true }).click(); await assertEditorExact(guardDraft); return { newCancelled: true, nativeCloseCancelled: true };
    });
    await record("T-P26-017 complete process restart without old WebView storage", async () => { const pid = owned.pid; await stop(); await launch([files.notebook]); assert.notEqual(owned.pid, pid); await check(page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible(); await page.getByRole("button", { name: "SQL workspace", exact: true }).click(); await assertDraftB(); return { oldPid: pid, newPid: owned.pid, freshWebViewProfile: true }; });
    await record("T-P26-015 open failure preserves current UI", async () => { const corrupt = path.join(scratch, "corrupt.dvnb"); await fs.writeFile(corrupt, "not a ZIP notebook"); await menu("Open notebook"); await discardIfAsked(); await nativeDialog("open", corrupt, () => Promise.resolve()); await check(page.getByRole("alert").filter({ hasText: /notebook|archive|ZIP/i })).toBeVisible(); await assertDraftB(); return { failedOpenDidNotClearEditor: true }; });
    await record("T-P26-020 Locate moved original with actual picker", async () => {
      await stop(); const moved = path.join(scratch, "sales-moved.csv"); await fs.rename(salesPath, moved); await launch([files.external]); await check(page.getByText(/notebook source or result notices/)).toBeVisible();
      await menu("Notebook sources"); const panel = page.getByRole("dialog", { name: "Notebook sources", exact: true }); await panel.locator(".notebook-source-item").filter({ hasText: "sales.csv" }).getByRole("button", { name: "Locate file", exact: true }).click(); await nativeDialog("source", moved, () => Promise.resolve());
      await check(page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
      await check(page.getByRole("dialog", { name: "Source changed", exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Data workspace", exact: true }).click();
      await page.getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab", { name: /sales(?:-moved)?\.csv/ }).click();
      await check(page.getByRole("grid", { name: "Data preview", exact: true })).toHaveAttribute("aria-rowcount", "48");
      await check(page.getByRole("columnheader").filter({ hasText: "amount" })).toBeVisible();
      return { movedFile: moved, hashMatched: true, reconnectedSourceRows: 48, originalColumnVisible: "amount" };
    });
    await record("T-P26-022/039 embedded notebook in another directory without original hints", async () => {
      const previousPid = owned.pid;
      await stop();
      await fs.rename(customersPath, path.join(scratch, "customers-moved.csv"));
      for (const hint of [salesPath, customersPath]) assert.equal(await fs.stat(hint).then(() => true, () => false), false, "The original external hint must really be absent");
      const portable = path.join(output, "portable", runId, "매출분석.dvnb");
      await fs.mkdir(path.dirname(portable), { recursive: true });
      await fs.copyFile(files.notebook, portable);
      assert.equal(createHash("sha256").update(await fs.readFile(portable)).digest("hex"), createHash("sha256").update(await fs.readFile(files.notebook)).digest("hex"));
      report.portableNotebook = portable;
      await launch([portable]);
      assert.notEqual(owned.pid, previousPid);
      await check(page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
      assert((await page.getByLabel("Notebook status").getAttribute("title")).includes(path.join("portable", runId)));
      const restored = await verifyRestoredAnalysis();
      await page.screenshot({ path: path.join(output, "native-portable-restored.png") });
      return { ...restored, portablePath: portable, previousPid, newPid: owned.pid, freshWebViewProfile: true, originalHintsAbsent: [salesPath, customersPath], embeddedBytesUnchanged: true };
    });
    // These exports deliberately follow restart, moved-source reconnection, and
    // opening the embedded notebook at a different path with no original hints.
    await record("T-P26-032 interactive HTML UI export after portable restoration", () => exportUi("html", files.html));
    await record("T-P26-034 current-result notebook UI export after portable restoration", () => exportUi("jupyter", files.current, "currentResults"));
    await record("T-P26-035 source-rerun notebook UI export after portable restoration", () => exportUi("jupyter", files.sources, "rerunSources"));
    await record("T-P26-021 schema-changed Locate requires explicit acceptance", async () => {
      await stop(); const moved = path.join(scratch, "sales-moved.csv"); const csv = await fs.readFile(moved, "utf8"); await fs.writeFile(moved, csv.replace("id,amount,category,customer_id", "id,revenue,category,customer_id")); await launch([files.external]); await check(page.getByText(/notebook source or result notices/)).toBeVisible();
      await menu("Notebook sources"); const panel = page.getByRole("dialog", { name: "Notebook sources", exact: true }); await panel.locator(".notebook-source-item").filter({ hasText: "sales.csv" }).getByRole("button", { name: "Locate file", exact: true }).click(); await nativeDialog("source", moved, () => Promise.resolve());
      const changed = page.getByRole("dialog", { name: "Source changed", exact: true }); await check(changed).toBeVisible(); await changed.getByRole("button", { name: "Use changed source", exact: true }).click(); await check(changed).toHaveCount(0);
      await check(page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
      await page.getByRole("button", { name: "Data workspace", exact: true }).click();
      await page.getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab", { name: /sales(?:-moved)?\.csv/ }).click();
      await check(page.getByRole("columnheader").filter({ hasText: "revenue" })).toBeVisible();
      await page.screenshot({ path: path.join(output, "native-schema-changed.png") }); return { explicitAcceptance: true, oldAmountRenamedTo: "revenue" };
    });
    await record("T-P26-011 native capture survives source/result/block release after ACK", async () => {
      const authorized = await nativeDialog("open", files.notebook); const opened = await invoke("notebook_open", { operationId: `native-stage-${randomUUID()}`, path: authorized }); await invoke("notebook_commit_open", { stageId: opened.stageId });
      const operationId = `native-ack-${randomUUID()}`; const capture = await invoke("notebook_begin_capture", { request: { operationId, revision: 17, workspace: opened.workspace, runtime: opened.runtime, options: { includeSourceIds: opened.workspace.sources.map((source) => source.id), includeLastResults: true } } });
      try {
        for (const result of opened.runtime.results) { await invoke("release_sql_result", { runId: result.runId, resultId: result.runtimeResultId }); const owners = opened.workspace.state.charts.flatMap((sheet) => sheet.cards).filter((card) => card.binding?.kind === "pinned" && card.binding.resultId === result.resultId).length; for (let count = 0; count < owners; count++) await invoke("release_chart_sql_result", { runId: result.runId, resultId: result.runtimeResultId }); }
        for (const block of opened.runtime.blocks) await invoke("release_chart_block", { blockId: block.runtimeBlockId });
        for (const source of opened.runtime.sources) await invoke("close_document", { documentId: source.documentId, sessionId: source.sessionId });
        for (const card of opened.workspace.state.charts[0].cards) { const rendered = await invoke("notebook_compute_card", { captureId: capture.captureId, cardId: card.id, requestId: `native-frozen-${randomUUID()}`, extent: "entire" }); assert(rendered.data.validRows > 0); }
        const destination = await nativeDialog("save", files.ack); const saved = await invoke("notebook_write", { request: { operationId, captureId: capture.captureId, target: { path: destination, expected: null } } }); assert.equal(saved.revision, 17); const manifest = await readWorkspace(files.ack); assert.equal(manifest.results[0].rowCount, 48); assert.equal(manifest.blocks[0].rowCount, 16);
      } finally { await invoke("notebook_release_capture", { captureId: capture.captureId }); }
      return { nativeOwnersReleasedAfterAck: true, frozenChartsComputed: 6, savedRevision: 17, method: "Actual Rust IPC; separate from UI delete interaction" };
    });
    report.checks.push({ testId: "T-P26-042 installer association", state: "blocked", reason: "This harness proves direct CLI .dvnb startup only. An installed .dvnb registry association and OS double-click require the separate approved installer gate." });
    report.state = "pass-with-installer-gate-pending";
    }
  }
} catch (error) { report.state = "fail"; report.error = error.stack ?? String(error); process.exitCode = 1; }
finally { try { await stop(); } catch (error) { report.state = "fail"; report.cleanupError = error.stack ?? String(error); process.exitCode = 1; } report.finishedAt = new Date().toISOString(); await checkpoint(); console.log(JSON.stringify({ state: report.state, report: path.join(output, "native-results.json"), outputs: files })); }
