// Actual isolated candidate acceptance. Root registers/runs the fixed task.
// Only the original Tauri invocation is delayed; no success/error is mocked.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { expect } from "@playwright/test";
import { Phase26NativeClient, poll, powershell } from "./phase26_native_client.mjs";
import { operateOwnedSaveDialog } from "./native_owned_save_dialog.mjs";

const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, ".tmp/phase-26/export-faults");
const scratch = path.join(output, randomUUID());
const client = new Phase26NativeClient(root, path.join(scratch, "webview"), 9539);
const seed = path.join(root, ".tmp/phase-26/native/매출분석.dvnb");
const expectedPath = path.join(root, ".tmp/phase-26/native/expected-analysis.json");
const runFile = promisify(execFile);
const check = expect.configure({ timeout: 60_000 });
const formats = [
  { name: "html", kind: "html", command: "notebook_export_html", title: "Export interactive HTML", source: "analysis.html", extension: "html" },
  { name: "jupyter-current", kind: "jupyter", mode: "currentResults", command: "notebook_export_jupyter", title: "Export Jupyter notebook bundle", source: "analysis-current.zip", extension: "zip" },
  { name: "jupyter-sources", kind: "jupyter", mode: "rerunSources", command: "notebook_export_jupyter", title: "Export Jupyter notebook bundle", source: "analysis-sources.zip", extension: "zip" },
];
const report = { state: "running", startedAt: new Date().toISOString(), binary: client.binary, checks: [], dialogs: [],
  scope: "Real seed notebook UI/native export picker cancellation, real Rust destination-fingerprint conflict, actual UI successful retry and Save as/Ctrl+S. Invocation interception is used only if the bridge supports assignment. Immutable bridges use real picker-granted direct IPC conflict plus actual UI retry; no UI conflict-alert assertion is claimed in that fallback. No native result is mocked." };
let expected, seedBefore;
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fileSha = async (file) => sha(await fs.readFile(file));
const localPathKey = (value) => path.resolve(String(value).replace(/^\\\\\?\\/, "")).toLowerCase();
function owned(file) {
  const relative = path.relative(scratch, path.resolve(file));
  assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative), "Mutation escaped this owned UUID fixture");
  return path.resolve(file);
}
async function checkpoint() { await fs.writeFile(path.join(scratch, "results.json"), JSON.stringify(report, null, 2) + "\n"); }
async function record(testId, action) {
  const item = { testId, state: "pass" }, start = Date.now();
  try { Object.assign(item, await action()); }
  catch (error) {
    item.state = "fail"; item.error = error.stack ?? String(error);
    if (error.probeCleanupError) item.probeCleanupError = error.probeCleanupError;
    try {
      item.body = (await client.page.locator("body").innerText()).slice(0, 24_000);
      item.screenshot = path.join(scratch, `failure-${report.checks.length}.png`);
      await client.page.screenshot({ path: item.screenshot });
    } catch { /* Preserve the original acceptance failure. */ }
    throw error;
  } finally { item.elapsedMs = Date.now() - start; report.checks.push(item); await checkpoint(); console.log(JSON.stringify(item)); }
}
async function menu(label) {
  await client.page.getByRole("button", { name: "Notebook", exact: true }).click();
  await client.page.getByRole("menuitem", { name: label, exact: true }).click();
}
const editor = () => client.page.getByRole("textbox", { name: "SQL editor", exact: true });
async function editorText() {
  return editor().evaluate((element) => {
    if (element.querySelector(".cm-gap")) throw Error("Do not compare a partial virtualized SQL document");
    const lines = [...element.querySelectorAll(":scope > .cm-line")];
    if (!lines.length) throw Error("SQL fixture lines not present");
    return lines.map((line) => line.textContent ?? "").join("\n");
  });
}
async function assertWorkspace(draft = expected.draft) {
  await check(client.page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
  await client.page.getByRole("button", { name: "SQL workspace", exact: true }).click();
  await check.poll(editorText).toBe(draft);
  const result = client.page.getByRole("region", { name: "SQL workspace", exact: true }).getByRole("tabpanel", { name: "Results", exact: true });
  await check(result.getByRole("grid", { name: "Data preview", exact: true })).toHaveAttribute("aria-rowcount", "48");
  await client.page.getByRole("button", { name: "Charts workspace", exact: true }).click();
  for (const kind of ["scatter", "line", "histogram", "box", "violin", "bar"]) {
    const card = client.page.getByRole("article", { name: `${kind} analysis`, exact: true });
    await card.scrollIntoViewIfNeeded();
    await check(card).toHaveAttribute("data-state", "ready");
    await check(card.locator("canvas").first()).toBeVisible();
  }
}
async function usage() { return client.invoke("get_query_temp_usage"); }
async function assertReleased(baseline) {
  // activeQueries counts managed live allocations; capture-only generations must
  // leave no additional owners after cancellation/conflict/completion.
  await check.poll(async () => (await usage()).activeQueries).toBe(baseline.activeQueries);
}
async function startExport(format) {
  await menu(format.kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook");
  const dialog = client.page.getByRole("dialog", { name: format.kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook", exact: true });
  await dialog.getByRole("combobox", { name: "Export sheet", exact: true }).selectOption({ label: "Analysis" });
  if (format.mode) await dialog.getByRole("combobox", { name: "Notebook analysis mode", exact: true }).selectOption(format.mode);
  await dialog.getByRole("button", { name: "Export analysis", exact: true }).click();
}
async function ownedPicker(format, destination = "") {
  const result = await operateOwnedSaveDialog(powershell, { pid: client.owned.pid, title: format.title, kind: "save", destination,
    overwrite: destination && await fs.stat(destination).then(() => true, () => false) ? "accept" : "" });
  report.dialogs.push({ format: format.name, destination: destination || null, ...result });
  return result;
}
async function installProbe(format, destination = null) {
  if (destination) owned(destination);
  const installed = await client.page.evaluate(({ command, destination }) => {
    if (window.__P26_EXPORT_FAULTS__) throw Error("An older export probe is still installed");
    const bridge = window.__TAURI_INTERNALS__, original = bridge.invoke;
    const descriptor = Object.getOwnPropertyDescriptor(bridge, "invoke");
    const diagnostic = { own: Boolean(descriptor), writable: descriptor?.writable ?? null, configurable: descriptor?.configurable ?? null, getter: Boolean(descriptor?.get), setter: Boolean(descriptor?.set), frozen: Object.isFrozen(bridge), extensible: Object.isExtensible(bridge) };
    // Inspect the supported property contract. Never redefine immutable Tauri
    // properties, proxy the bridge or alter security configuration.
    if (descriptor && !(descriptor.writable || descriptor.set)) return { installed: false, descriptor: diagnostic, reason: "immutable-native-invoke" };
    const normalized = (value) => String(value).replace(/^\\\\\?\\/, "").replaceAll("/", "\\").toLowerCase();
    const probe = { original, wrapper: null, command, destination, choose: [], exportCalls: 0, reached: false, released: false, done: false, error: null, actualOriginalCalls: 0, release: null };
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    probe.release = () => { probe.released = true; release(); };
    probe.wrapper = async function (...args) {
      const [called, values] = args;
      if (called === command) {
        probe.exportCalls++;
        if (destination && normalized(values?.path) === normalized(destination) && !probe.reached) {
          probe.reached = true;
          // Reaching here means the real owned picker already returned/granted.
          probe.actualPath = values.path;
          await gate;
          try { probe.actualOriginalCalls++; return await Reflect.apply(original, bridge, args); }
          catch (error) { probe.error = JSON.stringify(error); throw error; }
          finally { probe.done = true; }
        }
      }
      const value = await Reflect.apply(original, bridge, args);
      if (called === "notebook_choose_path") probe.choose.push({ kind: values?.kind, path: value });
      return value;
    };
    const assigned = Reflect.set(bridge, "invoke", probe.wrapper);
    const confirmed = bridge.invoke === probe.wrapper;
    if (!assigned || !confirmed) {
      if (confirmed) Reflect.set(bridge, "invoke", original);
      return { installed: false, descriptor: diagnostic, assigned, confirmed, reason: "native-invoke-assignment-not-supported" };
    }
    window.__P26_EXPORT_FAULTS__ = probe;
    return { installed: true, descriptor: diagnostic, assigned, confirmed };
  }, { command: format.command, destination });
  report.bridge = installed;
  return installed;
}
async function probeState() {
  return client.page.evaluate(() => {
    const p = window.__P26_EXPORT_FAULTS__;
    if (!p) return null;
    return { choose: p.choose, exportCalls: p.exportCalls, reached: p.reached, released: p.released, done: p.done, error: p.error, actualOriginalCalls: p.actualOriginalCalls, actualPath: p.actualPath };
  });
}
async function restoreProbe() {
  if (!client.page || client.page.isClosed()) return;
  const held = await client.page.evaluate(() => {
    const p = window.__P26_EXPORT_FAULTS__;
    if (!p) return false;
    p.release();
    return p.reached && !p.done;
  });
  if (held) await client.page.waitForFunction(() => window.__P26_EXPORT_FAULTS__?.done === true);
  await client.page.evaluate(() => {
    const p = window.__P26_EXPORT_FAULTS__;
    if (!p) return;
    if (window.__TAURI_INTERNALS__.invoke !== p.wrapper) throw Error("Refusing to overwrite another agent's invocation wrapper");
    window.__TAURI_INTERNALS__.invoke = p.original;
    delete window.__P26_EXPORT_FAULTS__;
  });
}
async function cancelExport(format) {
  const directory = owned(path.join(scratch, `cancel-${format.name}`));
  await fs.mkdir(directory);
  const baseline = await usage(), unchanged = await fileSha(path.join(root, ".tmp/phase-26/native", format.source));
  const instrumentation = await installProbe(format);
  let primary;
  try {
    await startExport(format);
    const picker = await ownedPicker(format); // Empty destination is actual native Cancel.
    await check(client.page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
    assert.equal(picker.saved, false, "The actual owned native picker must be cancelled");
    const probe = await probeState();
    if (instrumentation.installed) {
      assert(probe.choose.some((choice) => choice.kind === format.kind && choice.path === null), "Actual native picker must return cancellation");
      assert.equal(probe.exportCalls, 0, "Cancel must not invoke the native writer");
    }
    assert.deepEqual(await fs.readdir(directory), [], "Cancelled export must leave no output");
    assert.equal(await fileSha(path.join(root, ".tmp/phase-26/native", format.source)), unchanged);
    await assertWorkspace(); await assertReleased(baseline);
    return { format: format.name, nativePickerCancelled: true, noNativeWriter: instrumentation.installed ? true : "not instrumented: native bridge is immutable", noOutput: true, workspacePreserved: true, activeQueries: baseline.activeQueries, picker, instrumentation, probe };
  } catch (error) { primary = error; throw error; }
  finally { try { await restoreProbe(); } catch (error) { if (primary) primary.probeCleanupError = String(error); else throw error; } }
}

async function prepareDirectJupyter(format, worker) {
  const lease = { opened: null, capture: null, committed: false };
  try {
    const authorized = await worker.choose("open", seed);
    lease.opened = await worker.invoke("notebook_open", { operationId: `fault-open-${randomUUID()}`, path: authorized });
    await worker.invoke("notebook_commit_open", { stageId: lease.opened.stageId }); lease.committed = true;
    const { workspace, runtime } = lease.opened;
    const operationId = `fault-jupyter-${randomUUID()}`;
    lease.capture = await worker.invoke("notebook_begin_capture", { request: { operationId, revision: 1, workspace, runtime, options: { includeSourceIds: format.mode === "rerunSources" ? workspace.sources.map((source) => source.id) : [], includeLastResults: true } } });
    await worker.invoke("notebook_release_stage", { stageId: lease.opened.stageId });
    const sheet = workspace.state.charts.find((item) => item.name === "Analysis");
    assert.equal(sheet.cards.length, 6);
    const cards = [];
    for (const card of sheet.cards) {
      const rendered = await worker.invoke("notebook_compute_card", { captureId: lease.capture.captureId, cardId: card.id, requestId: `fault-chart-${randomUUID()}`, extent: "entire" });
      assert(rendered.data.validRows > 0, "Each request card is computed by real Rust");
      let resultId;
      if (card.binding.kind === "pinned") resultId = card.binding.resultId;
      else if (card.binding.kind === "follow") resultId = workspace.state.sql.find((tab) => tab.id === card.binding.tabId)?.lastResultId;
      else if (card.binding.kind === "block") resultId = workspace.blocks.find((block) => block.id === card.binding.blockId)?.origin?.resultId;
      const result = workspace.results.find((item) => item.id === resultId);
      cards.push({ cardId: card.id, ...rendered, xLabel: card.x?.name ?? "", yLabel: card.y?.name ?? null, sourceDescription: card.binding.kind === "file" ? "Included original" : "Saved result", sql: result?.sql ?? null, capturedAt: result?.capturedAt ?? new Date().toISOString() });
    }
    lease.request = { operationId, workspace, runtime, captureId: lease.capture.captureId, cards, options: { mode: format.mode, sheetIds: [sheet.id], extent: "entire", includeSql: true, includeLabels: true, includePaths: false, includeSourceDescriptions: true } };
    return lease;
  } catch (error) {
    try { await releaseDirectJupyter(lease, worker); } catch (cleanup) { error.probeCleanupError = String(cleanup); }
    throw error;
  }
}
async function releaseDirectJupyter(lease, worker) {
  const failures = [];
  const attempt = async (command, args) => { try { await worker.invoke(command, args); } catch (error) { failures.push(String(error)); } };
  if (lease.capture) await attempt("notebook_release_capture", { captureId: lease.capture.captureId });
  if (lease.opened) {
    if (lease.committed) {
      for (const result of lease.opened.runtime.results) {
        await attempt("release_sql_result", { runId: result.runId, resultId: result.runtimeResultId });
        const pins = lease.opened.workspace.state.charts.flatMap((sheet) => sheet.cards).filter((card) => card.binding?.kind === "pinned" && card.binding.resultId === result.resultId).length;
        for (let i = 0; i < pins; i++) await attempt("release_chart_sql_result", { runId: result.runId, resultId: result.runtimeResultId });
      }
      for (const block of lease.opened.runtime.blocks) await attempt("release_chart_block", { blockId: block.runtimeBlockId });
      for (const source of lease.opened.runtime.sources) await attempt("close_document", { documentId: source.documentId, sessionId: source.sessionId });
    }
    await attempt("notebook_release_stage", { stageId: lease.opened.stageId });
  }
  assert.deepEqual(failures, [], "Every direct IPC capture/published owner must be released");
}
async function retryExportUi(format, recovered) {
  await startExport(format); await ownedPicker(format, recovered);
  await poll(() => fs.stat(recovered).then((file) => file.size, () => 0), (bytes) => bytes > 0);
  await check(client.page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
  const content = await fs.readFile(recovered);
  if (format.kind === "html") assert.match(content.subarray(0, 80).toString(), /<!doctype html>/i);
  else assert.equal(content.subarray(0, 2).toString(), "PK");
  return content.length;
}
async function directConflict(format, target, recovered, validSha, baseline, instrumentation) {
  let lease, primary, nativeError, worker, workerBaseline;
  try {
    if (format.kind === "jupyter") {
      // commit_open replaces the document registry by contract. Its direct IPC
      // construction belongs in a second blank process, never the preserved UI.
      worker = new Phase26NativeClient(root, owned(path.join(scratch, `ipc-${format.name}`)), 9540);
      await worker.launch();
      workerBaseline = await worker.invoke("get_query_temp_usage");
      lease = await prepareDirectJupyter(format, worker);
    }
    const native = worker ?? client;
    const authorized = await native.choose(format.kind, target); // REAL grant captures old fingerprint.
    assert.equal(await fileSha(target), validSha);
    await fs.appendFile(owned(target), Buffer.from(`\nEXTERNAL CHANGE ${format.name} ${randomUUID()}\n`));
    const externalSha = await fileSha(target);
    assert.notEqual(externalSha, validSha);
    try {
      if (format.kind === "html") await client.invoke(format.command, { operationId: `fault-html-${randomUUID()}`, html: await fs.readFile(path.join(root, ".tmp/phase-26/native/analysis.html"), "utf8"), path: authorized });
      else await native.invoke(format.command, { request: lease.request, path: authorized });
    } catch (error) { nativeError = String(error); }
    assert.match(nativeError ?? "", /destination was changed outside Data Viewer/i, "Real native fingerprint check must reject the changed target");
    assert.equal(await fileSha(target), externalSha);
    let workerAfter = null;
    if (lease) {
      await releaseDirectJupyter(lease, worker); lease = null;
      workerAfter = await poll(() => worker.invoke("get_query_temp_usage"), (value) => value.activeQueries === workerBaseline.activeQueries && value.queryTempBytes === workerBaseline.queryTempBytes, 30_000);
    }
    await assertWorkspace(); await assertReleased(baseline);
    const recoveredBytes = await retryExportUi(format, recovered);
    assert.equal(await fileSha(target), externalSha);
    await assertWorkspace(); await assertReleased(baseline);
    return { format: format.name, layer: "Actual native picker grant and real direct export IPC conflict; actual UI retry. UI conflict alert not exercised because bridge interception is unsupported.", instrumentation, target, beforeGrantSha: validSha, externallyChangedSha: externalSha, nativeError, preservedAfterConflictAndRetry: true, recovered, recoveredBytes, workspacePreserved: true, activeQueries: baseline.activeQueries, isolatedIpcProcess: worker?.owned?.pid ?? null, workerBaseline, workerAfter };
  } catch (error) { primary = error; throw error; }
  finally {
    let cleanup;
    if (lease) try { await releaseDirectJupyter(lease, worker); } catch (error) { cleanup = error; }
    if (worker) {
      report.ipcWorkers ??= []; report.ipcWorkers.push({ format: format.name, launches: worker.launches, dialogs: worker.dialogs });
      try { await worker.stop(); } catch (error) { cleanup ??= error; }
    }
    if (cleanup) { if (primary) primary.probeCleanupError = String(cleanup); else throw cleanup; }
  }
}
async function conflictExport(format) {
  const target = owned(path.join(scratch, `conflict-${format.name}.${format.extension}`));
  const recovered = owned(path.join(scratch, `recovered-${format.name}.${format.extension}`));
  await fs.copyFile(path.join(root, ".tmp/phase-26/native", format.source), target, 1);
  const validSha = await fileSha(target), baseline = await usage();
  const instrumentation = await installProbe(format, target);
  if (!instrumentation.installed) return directConflict(format, target, recovered, validSha, baseline, instrumentation);
  let primary;
  try {
    await startExport(format);
    await ownedPicker(format, target);
    await client.page.waitForFunction(() => window.__P26_EXPORT_FAULTS__?.reached === true);
    assert.equal(await fileSha(target), validSha, "Picker must not replace target before export invocation");
    // Mutate only this verified UUID-owned copy after the native grant digest.
    const marker = Buffer.from(`\nEXTERNAL CHANGE ${format.name} ${randomUUID()}\n`);
    await fs.appendFile(owned(target), marker);
    const externalSha = await fileSha(target);
    assert.notEqual(externalSha, validSha);
    await client.page.evaluate(() => window.__P26_EXPORT_FAULTS__.release());
    await client.page.waitForFunction(() => window.__P26_EXPORT_FAULTS__?.done === true);
    const probe = await probeState();
    assert.equal(probe.actualOriginalCalls, 1, "Real original native export must execute exactly once");
    assert.match(probe.error ?? "", /destination was changed outside Data Viewer/i);
    await check(client.page.getByRole("alert").filter({ hasText: /destination was changed outside Data Viewer/i })).toBeVisible();
    assert.equal(await fileSha(target), externalSha, "Conflict must preserve externally changed bytes");
    await assertWorkspace(); await assertReleased(baseline);
    // Prove recovery with another real export, rather than merely an enabled button.
    await restoreProbe();
    const recoveredBytes = await retryExportUi(format, recovered);
    assert.equal(await fileSha(target), externalSha);
    await assertWorkspace(); await assertReleased(baseline);
    return { format: format.name, target, beforeGrantSha: validSha, externallyChangedSha: externalSha, preservedAfterConflictAndRetry: true, recovered, recoveredBytes, actualFingerprintConflictVisible: true, workspacePreserved: true, activeQueries: baseline.activeQueries, probe, instrumentation };
  } catch (error) { primary = error; throw error; }
  finally { try { await restoreProbe(); } catch (error) { if (primary) primary.probeCleanupError = String(error); else throw error; } }
}
async function readWorkspace(file) {
  const python = path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe");
  const { stdout } = await runFile(python, ["-c", "import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n i=z.getinfo('workspace.json')\n assert i.file_size<=16*1024**2\n print(json.dumps(json.loads(z.read(i)),ensure_ascii=True))", file], { windowsHide: true, timeout: 30_000, maxBuffer: 32 * 1024 * 1024 });
  return JSON.parse(stdout);
}
async function saveAsThenCtrlS() {
  const destination = owned(path.join(scratch, "save-as.dvnb"));
  const baseline = await usage();
  await menu("Save as");
  await client.page.getByRole("dialog", { name: "Save notebook options", exact: true }).getByRole("button", { name: "Save notebook", exact: true }).click();
  await client.choose("save", destination, true);
  await poll(() => fs.stat(destination).then((file) => file.size, () => 0), (bytes) => bytes > 0);
  await check(client.page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
  await check.poll(async () => localPathKey(await client.page.getByLabel("Notebook status", { exact: true }).getAttribute("title"))).toBe(localPathKey(destination));
  const initial = await readWorkspace(destination);
  assert.equal(initial.state.sql.find((tab) => tab.name === "Revenue analysis").sql, expected.draft);
  const beforeNewTarget = await fileSha(destination);
  const changedDraft = "-- export-fault Save as target contract\nSELECT 246810 AS save_as_marker;";
  await client.page.getByRole("button", { name: "SQL workspace", exact: true }).click();
  await editor().fill(changedDraft); await check.poll(editorText).toBe(changedDraft);
  await check(client.page.getByLabel("Notebook status", { exact: true })).toContainText("Unsaved changes");
  await editor().focus(); await client.page.keyboard.press("Control+s");
  await check(client.page.getByLabel("Notebook status", { exact: true })).not.toContainText("Unsaved changes");
  await check(client.page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
  const saved = await readWorkspace(destination);
  assert.equal(saved.state.sql.find((tab) => tab.name === "Revenue analysis").sql, changedDraft);
  assert.equal(saved.results.find((result) => result.sql === expected.statement).sql, expected.statement);
  assert.notEqual(await fileSha(destination), beforeNewTarget);
  assert.equal(await fileSha(seed), seedBefore, "Ctrl+S after Save as must never write the old seed path");
  await check.poll(async () => localPathKey(await client.page.getByLabel("Notebook status", { exact: true }).getAttribute("title"))).toBe(localPathKey(destination));
  await assertWorkspace(changedDraft); await assertReleased(baseline);
  return { destination, changedDraft, changedNewTarget: true, oldSeedSha256: seedBefore, oldSeedUnchanged: true, savedSqlAUnchanged: true, activeTargetUpdated: true, activeQueries: baseline.activeQueries };
}

await fs.mkdir(scratch, { recursive: true });
try {
  await fs.stat(client.binary);
  expected = JSON.parse(await fs.readFile(expectedPath, "utf8")); seedBefore = await fileSha(seed);
  report.seedSha256 = seedBefore; report.executableSha256 = await fileSha(client.binary);
  for (const format of formats) await fs.stat(path.join(root, ".tmp/phase-26/native", format.source));
  await client.launch([seed]);
  await check(client.page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
  await assertWorkspace();
  for (const format of formats) await record(`T-P26-032 native picker Cancel ${format.name}`, () => cancelExport(format));
  for (const format of formats) {
    await client.stop(); await client.launch([seed]);
    await check(client.page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
    await assertWorkspace();
    await record(`T-P26-032 actual fingerprint conflict and recovery ${format.name}`, () => conflictExport(format));
  }
  await record("T-P26-009 Save as then Ctrl+S writes only the new active path", saveAsThenCtrlS);
  assert.equal(await fileSha(seed), seedBefore);
  report.state = "pass";
} catch (error) { report.state = error.code === "ENOENT" ? "blocked" : "fail"; report.error = error.stack ?? String(error); process.exitCode = 1; }
finally {
  await restoreProbe().catch((error) => { report.probeCleanupError = String(error); report.state = "fail"; process.exitCode = 1; });
  await client.stop().catch((error) => { report.processCleanupError = String(error); report.state = "fail"; process.exitCode = 1; });
  report.launches = client.launches; report.finishedAt = new Date().toISOString(); await checkpoint();
  console.log(JSON.stringify({ state: report.state, report: path.join(scratch, "results.json") }));
}
