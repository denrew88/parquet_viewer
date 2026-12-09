// Fixed native performance scenarios. Write outputs only below .tmp/phase-26.
// Run only after the draft candidate build and the ordinary native smoke.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { expect } from "@playwright/test";
import { Phase26NativeClient, pause, poll } from "./phase26_native_client.mjs";

const root = path.resolve(import.meta.dirname, "..");
const fixtureRoot = path.join(root, ".tmp/phase-26/scale-fixtures");
const output = path.join(root, ".tmp/phase-26/scale");
const runId = randomUUID();
const client = new Phase26NativeClient(root, path.join(output, runId));
const mode = process.env.P26_SCALE_MODE ?? "all";
assert(["all", "typed", "original", "exports"].includes(mode), "Use a fixed P26_SCALE_MODE");
const check = expect.configure({ timeout: 180_000 });
const report = { state: "running", startedAt: new Date().toISOString(), runId, mode, checks: [], measurements: [], blockers: [],
  limits: { additionalArchiveRssBytes: 256 * 1024 * 1024, typedBatchBytes: 8 * 1024 * 1024, copyChunkBytes: 1024 * 1024 },
  methodology: { sampleIntervalMs: 500, ownedProcessTree: "Verified candidate PID/start time plus birth-checked descendants, including WebView and workers; no unrelated process inventory/counters", memoryGate: "Scope working-set baseline, observed scope peak, and Windows lifetime peak are recorded separately. A prior startup lifetime peak is never labelled an observed archive allocation.", ioCounters: "Windows GetProcessIoCounters read/write transfer and operation-count deltas per PID+birth. Logical process I/O includes files/pipes and is not unique physical-disk traffic. The native temp-usage probe itself contributes a small amount of candidate IPC/metadata work.", cpuCounters: "Per-owned-process CPU delta from the same scope baseline; raw values include concurrent background source work and are not claimed to be exclusive archive CPU.", childLifetimeCoverage: "A known child that exits before its final counter sample causes requires-review. A process entirely between samples cannot be observed; these Arrow/native-thread scenarios must be checked for transient worker creation before claiming complete worker coverage.", decodedBatchPeakBytes: null, decodedBatchPeakReason: "Root/Data provide the fixed Rust read/write batch audit separately; this harness does not invent an IPC batch measurement." } };
const uuid = (prefix) => `${prefix}-${randomUUID()}`;
const safePlan = () => ({ filters: [], search: null, sort: [], projection: [] });
const summaryColumns = (summary) => summary.columns.map((column, ordinal) => ({ id: `c${ordinal}`, ordinal, name: summary.columnLabels?.[column.name] ?? column.name, logicalType: column.valueLogicalType || column.logicalType, nullable: column.nullable }));
const reference = (datasetId, columns, ordinal) => ({ datasetId, columnId: columns[ordinal].id, ordinal, name: columns[ordinal].name, logicalType: columns[ordinal].logicalType });
async function digest(file) { const hash = createHash("sha256"); for await (const chunk of createReadStream(file, { highWaterMark: 1024 * 1024 })) hash.update(chunk); return hash.digest("hex"); }
async function checkpoint() {
  const json = JSON.stringify(report, null, 2) + "\n";
  await fs.mkdir(path.join(output, runId), { recursive: true });
  await fs.writeFile(path.join(output, runId, "results.json"), json);
  await fs.writeFile(path.join(output, "native-results.json"), json);
}
async function record(testId, run) {
  const item = { testId, state: "pass" }; const start = performance.now();
  try { Object.assign(item, await run()); }
  catch (error) { item.state = "fail"; item.error = error.stack ?? String(error); throw error; }
  finally { item.elapsedMs = Math.round(performance.now() - start); report.checks.push(item); await checkpoint(); console.log(JSON.stringify(item)); }
}
async function measure(name, action, { archiveMemoryGate = false } = {}) {
  const initialMemory = await client.memory(); const initialStorage = await client.invoke("get_query_temp_usage");
  const record = { name, baselineAt: initialMemory.at, baselineProcesses: initialMemory.processes, baselineCpuMs: initialMemory.cpuMs, baselineWorkingSetBytes: initialMemory.workingSetBytes, baselineLifetimePeakBytes: initialMemory.processes.reduce((sum, process) => sum + process.peakWorkingSetBytes, 0), observedPeakWorkingSetBytes: initialMemory.workingSetBytes, baselineManagedBytes: initialStorage.processBytes, peakManagedBytes: initialStorage.processBytes, storageLimitBytes: initialStorage.limitBytes, scopeAttribution: "Baseline is captured after WebView/UI readiness and before this action. Prior lifetime peaks and concurrent source/background work remain separately identifiable; raw deltas are not causal attribution.", samples: [], sampleErrors: [] };
  const lifetimePeaks = new Map();
  const processKey = (process) => `${process.pid}:${process.ticks}`;
  const baselineProcesses = new Map(initialMemory.processes.map((process) => [processKey(process), process]));
  const finalProcesses = new Map();
  let lastMemory = initialMemory;
  let running = true;
  const collect = (memory, storage) => {
    record.observedPeakWorkingSetBytes = Math.max(record.observedPeakWorkingSetBytes, memory.workingSetBytes);
    record.peakManagedBytes = Math.max(record.peakManagedBytes, storage.processBytes);
    lastMemory = memory;
    for (const process of memory.processes) { const key = processKey(process); lifetimePeaks.set(key, Math.max(lifetimePeaks.get(key) ?? 0, process.peakWorkingSetBytes)); finalProcesses.set(key, process); }
    record.sampleErrors.push(...(memory.errors ?? []));
    record.samples.push({ at: memory.at, rssBytes: memory.workingSetBytes, privateBytes: memory.privateBytes, cpuMs: memory.cpuMs, processes: memory.processes.map((process) => ({ pid: process.pid, ticks: process.ticks, role: process.role, cpuMs: process.cpuMs, io: process.io })), managedBytes: storage.processBytes, queryTempBytes: storage.queryTempBytes, csvCacheBytes: storage.csvCacheBytes, availableBytes: storage.availableBytes });
  };
  collect(initialMemory, initialStorage);
  const sampler = (async () => {
    while (running) { await pause(500); if (!running) break; try { const [memory, storage] = await Promise.all([client.memory(), client.invoke("get_query_temp_usage")]); collect(memory, storage); } catch (error) { record.sampleErrors.push(String(error)); } }
  })();
  const start = performance.now(); let result, deadline;
  const boundedAction = Promise.race([action(), new Promise((_, reject) => {
    deadline = setTimeout(() => {
      client.stop().then(() => reject(new Error(`${name}: 120-second acceptance deadline exceeded; stopped only the owned candidate`)), reject);
    }, 120_000);
  })]);
  try { result = await boundedAction; record.state = "complete"; }
  catch (error) { record.state = "failed"; record.error = String(error); throw error; }
  finally {
    clearTimeout(deadline); record.elapsedMs = Math.round(performance.now() - start); running = false; await sampler;
    try { const [memory, storage] = await Promise.all([client.memory(), client.invoke("get_query_temp_usage")]); collect(memory, storage); } catch (error) { record.sampleErrors.push(String(error)); }
    record.conservativeLifetimePeakBytes = [...lifetimePeaks.values()].reduce((total, value) => total + value, 0);
    record.newLifetimePeakGrowthBytes = Math.max(0, record.conservativeLifetimePeakBytes - record.baselineLifetimePeakBytes);
    record.conservativeAdditionalRssBytes = Math.max(0, record.conservativeLifetimePeakBytes - record.baselineWorkingSetBytes);
    record.observedAdditionalRssBytes = Math.max(0, record.observedPeakWorkingSetBytes - record.baselineWorkingSetBytes);
    record.memoryGate = archiveMemoryGate ? (record.conservativeAdditionalRssBytes <= report.limits.additionalArchiveRssBytes ? "pass-conservative-upper-bound" : "requires-review") : "not-applied-to-chart-computation";
    record.priorLifetimePeakAboveScopeBaselineBytes = Math.max(0, record.baselineLifetimePeakBytes - record.baselineWorkingSetBytes);
    record.memoryAttribution = record.conservativeAdditionalRssBytes > report.limits.additionalArchiveRssBytes && record.observedAdditionalRssBytes <= report.limits.additionalArchiveRssBytes ? "Lifetime envelope exceeds gate; observed scope RSS does not. Review prior startup/earlier-work peaks before attributing this to archive staging." : "See observed scope increase and separate prior lifetime envelope.";
    const ioKeys = ["readTransferBytes", "writeTransferBytes", "otherTransferBytes", "readOperations", "writeOperations", "otherOperations"];
    const totals = Object.fromEntries(ioKeys.map((key) => [key, 0n]));
    const liveKeys = new Set(lastMemory.processes.map(processKey));
    record.counterWindowMs = Date.parse(lastMemory.at) - Date.parse(initialMemory.at);
    record.exitedOwnedProcessesWithUnmeasuredTail = [...finalProcesses.keys()].filter((key) => !liveKeys.has(key));
    record.processDeltas = [];
    for (const [key, process] of finalProcesses) {
      const baseline = baselineProcesses.get(key), delta = { pid: process.pid, ticks: process.ticks, role: process.role, appearedDuringScope: !baseline, cpuMs: Math.max(0, process.cpuMs - (baseline?.cpuMs ?? 0)), userCpuMs: Math.max(0, process.userCpuMs - (baseline?.userCpuMs ?? 0)), kernelCpuMs: Math.max(0, process.kernelCpuMs - (baseline?.kernelCpuMs ?? 0)), io: null };
      if (process.io && (!baseline || baseline.io)) {
        delta.io = {};
        for (const field of ioKeys) { const value = BigInt(process.io[field]) - BigInt(baseline?.io?.[field] ?? "0"); if (value < 0n) { record.sampleErrors.push(`Counter identity/reset error for ${key}:${field}`); delta.io[field] = null; } else { delta.io[field] = value.toString(); totals[field] += value; } }
      } else record.sampleErrors.push(`No complete baseline/final I/O counters for ${key}`);
      record.processDeltas.push(delta);
    }
    record.cpuMs = record.processDeltas.reduce((sum, process) => sum + process.cpuMs, 0);
    record.ioCoverage = record.exitedOwnedProcessesWithUnmeasuredTail.length || record.sampleErrors.length ? "incomplete-requires-review" : "all-observed-owned-processes-have-baseline-and-final-counters";
    record.cpuCoverage = record.ioCoverage;
    if (record.cpuCoverage === "incomplete-requires-review") { record.observedPartialCpuMs = record.cpuMs; record.cpuMs = null; }
    const partialIo = record.processDeltas.some((process) => process.io !== null) ? Object.fromEntries(ioKeys.map((key) => [key, totals[key].toString()])) : null;
    record.ioDeltas = record.ioCoverage === "all-observed-owned-processes-have-baseline-and-final-counters" ? partialIo : null;
    record.observedPartialIoDeltas = record.ioDeltas === null ? partialIo : null;
    if (record.exitedOwnedProcessesWithUnmeasuredTail.length) report.blockers.push(`${name}: owned child exited before the final I/O sample; its unmeasured tail requires review.`);
    record.managedStorageGate = record.peakManagedBytes <= record.storageLimitBytes ? "pass-observed" : "requires-review";
    if (record.managedStorageGate === "requires-review") report.blockers.push(`${name}: observed managed storage exceeds its configured limit.`);
    if (record.memoryGate === "requires-review") report.blockers.push(`${name}: conservative additional RSS exceeds 256 MiB; review attribution before PASS.`);
    if (!record.samples.length || record.sampleErrors.length) report.blockers.push(`${name}: resource samples are incomplete.`);
    report.measurements.push(record); await checkpoint();
  }
  return result;
}
async function withCandidate(run) {
  await client.launch(); const originalSettings = await client.invoke("get_settings");
  try {
    // Isolated acceptance namespace only. Restore even on scenario failure.
    await client.invoke("update_settings", { settings: { ...originalSettings, queryTempLimitBytes: 10 * 1024 ** 3 } });
    return await run();
  } finally { await client.invoke("update_settings", { settings: originalSettings }).catch((error) => report.blockers.push(`Could not restore acceptance settings: ${error}`)); await client.stop(); }
}
async function makeWorkspace(input, rows, typedBlock) {
  const columns = summaryColumns(input.summary), sourceId = "source-scale-input", fileId = "file-scale-input", blockId = "block-scale-selection", sheetId = "sheet-scale-analysis";
  let csv = null;
  if (input.summary.format === "csv") { const profile = (await client.invoke("get_csv_profile", { documentId: input.documentId, sessionId: input.sessionId })).profile; delete profile.generation; const meta = input.summary.csvMetadata; csv = { headerMode: meta.headerMode, headerUsed: meta.headerUsed, delimiter: meta.delimiter, profile }; }
  const source = { id: sourceId, fileId, label: input.summary.fileName, format: input.summary.format, path: input.summary.path, csv, columns, rowCount: input.summary.rowCount, fingerprint: null, entry: null };
  const now = new Date().toISOString();
  const card = (kind, x, y) => ({ id: `card-scale-${kind}`, title: `${rows.toLocaleString()} row ${kind}`, kind, binding: { kind: "block", blockId }, x: reference(blockId, columns, x), y: y === null ? null : reference(blockId, columns, y), filter: null, options: kind === "histogram" ? { histogram: { mode: "count", count: 40 } } : { xScale: "linear", yScale: "linear" }, width: 48, height: 300, view: null });
  const workspace = { format: "Data Viewer Notebook", formatVersion: 1, id: "notebook-scale-analysis", createdAt: now, savedAt: now, sources: [source], results: [], blocks: typedBlock ? [{ id: blockId, name: "Entire typed selection", columns, rowCount: rows, snapshot: { entry: `snapshots/${blockId}.parquet`, bytes: null, sha256: null }, capturedAt: now, origin: { kind: "file", sourceId, plan: null }, selection: { rowStart: 0, rowEndExclusive: rows, columnIds: columns.map((column) => column.id) } }] : [], state: { data: typedBlock ? [] : [{ fileId, sourceId, activeTab: "data", view: { draftPlan: safePlan(), committedPlan: safePlan(), grid: { order: columns.map((column) => column.id), hidden: [], widths: {} } } }], sql: [], charts: [{ id: sheetId, name: "Scale analysis", cards: typedBlock ? [card("histogram", 1, null), card("scatter", 1, 2)] : [] }], active: { workspace: typedBlock ? "charts" : "data", fileId: typedBlock ? null : fileId, sqlTabId: null, sheetId, selectedCards: {} } } };
  const runtime = { sources: [{ sourceId, documentId: input.documentId, sessionId: input.sessionId, columnIds: input.summary.columns.map((column) => column.name) }], results: [], blocks: typedBlock ? [{ blockId, fileSelection: { sourceId, selection: { rowStart: 0, rowEndExclusive: rows, columnIds: input.summary.columns.map((column) => column.name) } }, columnIds: input.summary.columns.map((column) => column.name), executionSources: [] }] : [] };
  return { workspace, runtime };
}
async function save(captured, destination, includeOriginal) {
  const operationId = uuid("scale-save");
  const capture = await measure(`capture ${path.basename(destination)}`, () => client.invoke("notebook_begin_capture", { request: { operationId, revision: 1, ...captured, options: { includeSourceIds: includeOriginal ? captured.workspace.sources.map((source) => source.id) : [], includeLastResults: true } } }), { archiveMemoryGate: true });
  try {
    const authorized = await client.choose("save", destination);
    const saved = await measure(`write ${path.basename(destination)}`, () => client.invoke("notebook_write", { request: { operationId, captureId: capture.captureId, target: { path: authorized, expected: null } } }), { archiveMemoryGate: true });
    const captureMeasurement = report.measurements.findLast((item) => item.name === `capture ${path.basename(destination)}`);
    const writeMeasurement = report.measurements.findLast((item) => item.name === `write ${path.basename(destination)}`);
    return { capture, saved, bytes: (await fs.stat(destination)).size, captureMs: captureMeasurement.elapsedMs, writeMs: writeMeasurement.elapsedMs, totalSaveMs: captureMeasurement.elapsedMs + writeMeasurement.elapsedMs };
  } finally { await client.invoke("notebook_release_capture", { captureId: capture.captureId }); }
}
async function open(destination, expectedRows) {
  const authorized = await client.choose("open", destination);
  const opened = await measure(`open ${path.basename(destination)}`, () => client.invoke("notebook_open", { operationId: uuid("scale-open"), path: authorized }), { archiveMemoryGate: true });
  await client.invoke("notebook_commit_open", { stageId: opened.stageId });
  if (expectedRows !== null) {
    assert.equal(opened.workspace.blocks[0].rowCount, expectedRows);
    const block = opened.runtime.blocks[0];
    const preview = await client.invoke("read_chart_block_preview", { blockId: block.runtimeBlockId, limit: 2, columns: block.columnIds });
    assert.equal(preview.rows[1][1].display, "9007199254740993", "Adjacent 64-bit integers must remain exact after large typed restoration");
  }
  await client.invoke("notebook_release_stage", { stageId: opened.stageId });
  return opened;
}
async function exportUi(kind, destination, modeName) {
  await client.page.getByRole("button", { name: "Notebook", exact: true }).click();
  await client.page.getByRole("menuitem", { name: kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook", exact: true }).click();
  const dialog = client.page.getByRole("dialog", { name: kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook", exact: true });
  if (modeName) await dialog.getByRole("combobox", { name: "Notebook analysis mode", exact: true }).selectOption(modeName);
  const started = Date.now();
  await dialog.getByRole("button", { name: "Export analysis", exact: true }).click();
  await client.choose(kind, destination, true);
  await poll(() => fs.stat(destination).then((stat) => stat.mtimeMs >= started && stat.size > 0, () => false), Boolean, 15 * 60_000);
  await check(client.page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
  const errors = await client.page.getByRole("alert").allTextContents(); assert.deepEqual(errors, []);
  return { outputBytes: (await fs.stat(destination)).size, includesNativePickerLatency: true };
}
async function typedCase(rows, exports) {
  return withCandidate(async () => {
    const inputPath = path.join(fixtureRoot, `scale-${rows}.parquet`), inputBytes = (await fs.stat(inputPath)).size;
    const input = await measure(`source open ${rows}`, () => client.invoke("open_data_file", { path: inputPath }));
    assert.equal(input.summary.rowCount, rows);
    const captured = await makeWorkspace(input, rows, true), destination = path.join(output, `typed-${rows}.dvnb`);
    const saved = await save(captured, destination, false); const opened = await open(destination, rows);
    if (exports) {
      // Reopen through the UI for real chart renderer/share commands. An IPC-only
      // text write is not reported as an HTML chart-export performance result.
      await client.stop(); await client.launch([destination]);
      await check(client.page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
      await check(client.page.locator(".chart-card[data-state='ready']")).toHaveCount(2);
      await measure("representative HTML (1M typed rows)", () => exportUi("html", path.join(output, "analysis-million.html")), { archiveMemoryGate: false });
      await measure("representative current-results Jupyter (1M typed rows)", () => exportUi("jupyter", path.join(output, "analysis-million-current.zip"), "currentResults"), { archiveMemoryGate: true });
      await measure("representative source-rerun Jupyter (1M typed rows)", () => exportUi("jupyter", path.join(output, "analysis-million-sources.zip"), "rerunSources"), { archiveMemoryGate: true });
    }
    return { rows, inputBytes, savedBytes: saved.bytes, captureMs: saved.captureMs, writeMs: saved.writeMs, totalSaveMs: saved.totalSaveMs, restoredRows: opened.workspace.blocks[0].rowCount, adjacentInt64Preserved: true, originalIncluded: false };
  });
}
async function originalCase() {
  return withCandidate(async () => {
    const inputPath = path.join(fixtureRoot, "large-original.csv"), inputBytes = (await fs.stat(inputPath)).size;
    assert(inputBytes >= 1024 ** 3);
    const input = await measure("source open 1GiB CSV", () => client.invoke("open_data_file", { path: inputPath }));
    const captured = await makeWorkspace(input, input.summary.rowCount ?? 0, false), destination = path.join(output, "large-original.dvnb");
    // Keep initial background source preparation separate from archive timings.
    // This does not turn partial exited-worker counters into measured zeroes.
    const settleStarted = performance.now(); let settledSamples = 0;
    await poll(async () => {
      const memory = await client.memory();
      settledSamples = memory.processes.some((process) => process.role === "worker") ? 0 : settledSamples + 1;
      return settledSamples;
    }, (samples) => samples >= 3, 60_000);
    const preCaptureBackgroundSettleMs = Math.round(performance.now() - settleStarted);
    const saved = await save(captured, destination, true); const opened = await open(destination, null);
    assert.equal(opened.workspace.sources[0].fingerprint.bytes, String(inputBytes));
    const golden = JSON.parse(await fs.readFile(path.join(fixtureRoot, "golden.json"), "utf8"));
    assert.equal(opened.workspace.sources[0].fingerprint.sha256, golden.files.find((item) => item.path === "large-original.csv").sha256);
    const entry = opened.workspace.sources[0].entry; assert(entry);
    // Cancel a second save while copying the included original, targeting the
    // existing valid notebook. A fast successful write is not a cancel PASS.
    const operationId = uuid("scale-cancel");
    const lease = await client.invoke("notebook_begin_capture", { request: { operationId, revision: 2, workspace: opened.workspace, runtime: opened.runtime, options: { includeSourceIds: opened.workspace.sources.map((source) => source.id), includeLastResults: true } } });
    const authorized = await client.choose("save", destination); const before = await digest(destination);
    let completion;
    const pending = client.invoke("notebook_write", { request: { operationId, captureId: lease.captureId, target: { path: authorized, expected: null } } }).then((value) => { completion = { succeeded: true, value }; }, (error) => { completion = { succeeded: false, error: String(error) }; });
    let cancellable = null;
    while (!completion) { const progress = await client.invoke("notebook_progress", { operationId }); if (progress.state === "running" && progress.stage === "write" && BigInt(progress.completedBytes) >= 8n * 1024n * 1024n) { cancellable = progress; break; } await pause(20); }
    let cancelLatencyMs = null;
    if (cancellable) {
      const start = performance.now(); await client.invoke("notebook_cancel", { operationId }); await pending; cancelLatencyMs = Math.round(performance.now() - start);
      assert.equal(completion.succeeded, false); assert.match(completion.error, /cancel/i); assert.equal(await digest(destination), before);
    } else {
      await pending; report.blockers.push("1GiB save completed before the cancellation checkpoint; cancel latency and target preservation are not measured.");
    }
    await client.invoke("notebook_release_capture", { captureId: lease.captureId });
    // Cancel a real staged extraction, not merely a preflight request. The
    // already committed source/page and its managed resources must survive.
    const liveSource = opened.runtime.sources[0];
    const pageRequest = { documentId: liveSource.documentId, sessionId: liveSource.sessionId, offset: 0, limit: 2, columns: liveSource.columnIds.slice(0, 2) };
    const beforePage = await client.invoke("read_page", { request: pageRequest });
    const openStorageBefore = await client.invoke("get_query_temp_usage");
    const openPath = await client.choose("open", destination), openOperationId = uuid("scale-open-cancel");
    let openCompletion;
    const pendingOpen = client.invoke("notebook_open", { operationId: openOperationId, path: openPath }).then((value) => { openCompletion = { succeeded: true, value }; }, (error) => { openCompletion = { succeeded: false, error: String(error) }; });
    let openCheckpoint = null, openProgressSeen = false; const openDeadline = Date.now() + 30_000;
    while (!openCompletion && Date.now() < openDeadline) {
      let progress;
      try { progress = await client.invoke("notebook_progress", { operationId: openOperationId }); }
      catch (error) {
        // The async native worker registers its operation after IPC admission.
        // Only that initial not-found race is retried; later errors stay errors.
        if (openProgressSeen || !String(error).includes("Notebook operation was not found.")) throw error;
        await pause(20); continue;
      }
      openProgressSeen = true;
      if (progress.state === "running" && progress.stage === "open" && BigInt(progress.completedBytes) >= 8n * 1024n * 1024n) { openCheckpoint = progress; break; }
      await pause(20);
    }
    let openCancelLatencyMs = null;
    if (openCheckpoint) {
      const start = performance.now(); await client.invoke("notebook_cancel", { operationId: openOperationId }); await pendingOpen;
      openCancelLatencyMs = Math.round(performance.now() - start);
      assert.equal(openCompletion.succeeded, false); assert.match(openCompletion.error, /cancel/i);
      assert.deepEqual(await client.invoke("read_page", { request: pageRequest }), beforePage);
      await poll(() => client.invoke("get_query_temp_usage"), (usage) => usage.activeQueries === openStorageBefore.activeQueries && usage.queryTempBytes === openStorageBefore.queryTempBytes, 30_000);
    } else {
      await client.invoke("notebook_cancel", { operationId: openOperationId }); await pendingOpen;
      if (openCompletion.succeeded) await client.invoke("notebook_release_stage", { stageId: openCompletion.value.stageId });
      report.blockers.push("1GiB open did not expose the extraction cancellation checkpoint; no native Open-cancel PASS.");
    }
    return { inputBytes, sourceOpenRowCountStatus: input.summary.rowCountStatus, preCaptureBackgroundSettleMs, savedBytes: saved.bytes, captureMs: saved.captureMs, writeMs: saved.writeMs, totalSaveMs: saved.totalSaveMs, embeddedEntry: entry, restoredSourceBytes: opened.workspace.sources[0].fingerprint.bytes, restoredSourceHashMatchesFixture: true, cancelLatencyMs, originalTargetHashPreserved: cancellable ? true : null, cancelCheckpoint: cancellable, openCheckpoint, openCancelLatencyMs, previousSourcePagePreserved: openCheckpoint ? true : null };
  });
}

await fs.mkdir(output, { recursive: true });
try {
  await fs.stat(client.binary); await fs.stat(path.join(fixtureRoot, "golden.json"));
  report.binary = { path: client.binary, sha256: await digest(client.binary), bytes: (await fs.stat(client.binary)).size };
  if (mode === "all" || mode === "typed") { await record("T-P26-040 one-million typed block", () => typedCase(1_000_000, mode === "all")); await record("T-P26-040 ten-million typed block", () => typedCase(10_000_000, false)); }
  if (mode === "exports") await record("T-P26-040 representative million-row exports", () => typedCase(1_000_000, true));
  if (mode === "all" || mode === "original") await record("T-P26-040 1GiB original and cancel", originalCase);
  report.state = report.blockers.length ? "requires-review" : "pass-measured-gates-only";
} catch (error) { report.state = error.code === "ENOENT" ? "blocked" : "fail"; report.error = error.stack ?? String(error); process.exitCode = 1; }
finally { await client.stop().catch((error) => { report.state = "fail"; report.cleanupError = String(error); process.exitCode = 1; }); report.finishedAt = new Date().toISOString(); report.launches = client.launches; report.dialogs = client.dialogs; await checkpoint(); console.log(JSON.stringify({ state: report.state, report: path.join(output, "native-results.json") })); }
