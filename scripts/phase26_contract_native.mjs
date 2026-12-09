// Focused remaining contracts. Actual isolated Tauri/Windows only; never mock.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { expect } from "@playwright/test";
import { Phase26NativeClient, pause, poll, powershell } from "./phase26_native_client.mjs";
import { operateOwnedSaveDialog } from "./native_owned_save_dialog.mjs";

const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, ".tmp/phase-26/contract");
const scratch = path.join(output, randomUUID());
const client = new Phase26NativeClient(root, scratch, 9538);
const mode = process.env.P26_CONTRACT_MODE ?? "all";
assert(["all", "typed", "semantics", "tail", "close", "clean"].includes(mode));
const check = expect.configure({ timeout: 60_000 });
const runFile = promisify(execFile);
const python = path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe");
const seed = path.join(root, ".tmp/phase-26/native/매출분석.dvnb");
const expectedPath = path.join(root, ".tmp/phase-26/native/expected-analysis.json");
const report = { state: "running", mode, startedAt: new Date().toISOString(), binary: client.binary, checks: [], scope: "G05/G06/G04 tail and native close contracts. Composite setup may use actual Rust IPC; UI-specific records identify real UI operations separately. No earlier native PASS is overwritten or merged." };
const id = (prefix) => `${prefix}-${randomUUID()}`;
const identity = (value) => ({ documentId: value.documentId, sessionId: value.sessionId });
const columns = (summary) => summary.columns.map((column, ordinal) => ({ id: `c${ordinal}`, ordinal, name: summary.columnLabels?.[column.name] ?? column.name, logicalType: column.valueLogicalType || column.logicalType, nullable: column.nullable }));
const blankPlan = () => ({ filters: [], search: null, sort: [], projection: [] });
const blankView = (schema) => ({ draftPlan: blankPlan(), committedPlan: blankPlan(), grid: { order: schema.map((column) => column.id), hidden: [], widths: {} } });
const ref = (datasetId, schema, index) => ({ datasetId, columnId: schema[index].id, ordinal: index, name: schema[index].name, logicalType: schema[index].logicalType });
async function checkpoint() { const text = JSON.stringify(report, null, 2) + "\n"; await fs.writeFile(path.join(scratch, "results.json"), text); await fs.writeFile(path.join(output, "native-results.json"), text); }
async function record(testId, action) { const start = Date.now(), item = { testId, state: "pass" }; try { Object.assign(item, await action()); } catch (error) { item.state = "fail"; item.error = error.stack ?? String(error); if (error.contractDiagnostics) item.diagnostics = error.contractDiagnostics; else try { item.body = (await client.page.locator("body").innerText()).slice(0, 24_000); item.screenshot = path.join(scratch, `failure-${report.checks.length}.png`); await client.page.screenshot({ path: item.screenshot }); } catch {} throw error; } finally { item.elapsedMs = Date.now() - start; report.checks.push(item); await checkpoint(); console.log(JSON.stringify(item)); } }
async function fresh(action, operands = []) { await client.launch(operands); try { return await action(); } catch (error) { try { const diagnostic = { body: (await client.page.locator("body").innerText()).slice(0, 24_000), alerts: await client.page.getByRole("alert").allTextContents(), screenshot: path.join(scratch, `failure-${report.checks.length}.png`) }; await client.page.screenshot({ path: diagnostic.screenshot }); error.contractDiagnostics = diagnostic; } catch {} throw error; } finally { await client.stop(); } }
async function zipWorkspace(file) { const { stdout } = await runFile(python, ["-c", "import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n i=z.getinfo('workspace.json')\n assert i.file_size<=16*1024**2\n print(json.dumps(json.loads(z.read(i)),ensure_ascii=True))", file], { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 30_000 }); return JSON.parse(stdout); }
async function stageOpen(file) { const authorized = await client.choose("open", file); const opened = await client.invoke("notebook_open", { operationId: id("contract-open"), path: authorized }); await client.invoke("notebook_commit_open", { stageId: opened.stageId }); return opened; }
async function nativeSave(workspace, runtime, destination, options = { includeSourceIds: [], includeLastResults: true }) { const operationId = id("contract-save"); const capture = await client.invoke("notebook_begin_capture", { request: { operationId, revision: 31, workspace, runtime, options } }); try { const authorized = await client.choose("save", destination); return await client.invoke("notebook_write", { request: { operationId, captureId: capture.captureId, target: { path: authorized, expected: null } } }); } finally { await client.invoke("notebook_release_capture", { captureId: capture.captureId }); } }
async function waitOpened() { await check(client.page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible(); }
async function menu(name) { await client.page.getByRole("button", { name: "Notebook", exact: true }).click(); await client.page.getByRole("menuitem", { name, exact: true }).click(); }
const editor = () => client.page.getByRole("textbox", { name: "SQL editor", exact: true });
async function editorExact(expected) { await check.poll(() => editor().evaluate((node) => { if (node.querySelector(".cm-gap")) throw Error("Partial editor document"); return [...node.querySelectorAll(":scope > .cm-line")].map((line) => line.textContent ?? "").join("\n"); })).toBe(expected); }
async function readyCsv(input) { let active = input; const end = Date.now() + 120_000; while (Date.now() < end) { active = { ...active, ...await client.invoke("get_data_file_status", identity(active)) }; const state = active.summary.rowCountStatus; assert(!["failed", "cancelled"].includes(state.state), JSON.stringify(state)); let prepared = await client.invoke("get_csv_preparation_status", identity(active)); if (!prepared) prepared = await client.invoke("prepare_csv_session", identity(active)); assert(!["failed", "cancelled"].includes(prepared.state), JSON.stringify(prepared)); if (state.state === "complete" && prepared.state === "ready") return active; await pause(50); } throw Error("CSV preparation did not finish within 120 seconds"); }
async function sourceDescriptor(input, sourceId, fileId) { let csv = null; if (input.summary.format === "csv") { const profile = (await client.invoke("get_csv_profile", identity(input))).profile; delete profile.generation; const meta = input.summary.csvMetadata; csv = { headerMode: meta.headerMode, headerUsed: meta.headerUsed, delimiter: meta.delimiter, profile }; } return { id: sourceId, fileId, label: input.summary.fileName, format: input.summary.format, path: input.summary.path, csv, columns: columns(input.summary), rowCount: input.summary.rowCount, fingerprint: null, entry: null }; }
async function openUiCopy(file) { await client.stop(); await client.launch([file]); await waitOpened(); }
async function saveAsUi(file, includeOriginals) { await menu("Save as"); const dialog = client.page.getByRole("dialog", { name: "Save notebook options", exact: true }); if (!includeOriginals) for (const input of await dialog.locator("input[aria-label^='Include ']").all()) await input.uncheck(); await dialog.getByRole("button", { name: "Save notebook", exact: true }).click(); await client.choose("save", file, true); await check(client.page.getByText("Notebook saved.", { exact: true })).toBeVisible(); }
async function exportCurrent(file) { await menu("Export Jupyter notebook"); const dialog = client.page.getByRole("dialog", { name: "Export Jupyter notebook", exact: true }); await dialog.getByRole("combobox", { name: "Notebook analysis mode", exact: true }).selectOption("currentResults"); await dialog.getByRole("button", { name: "Export analysis", exact: true }).click(); await client.choose("jupyter", file, true); await check(client.page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled(); await poll(() => fs.stat(file).then((item) => item.size > 0, () => false), Boolean); }

async function typedContract() {
  return fresh(async () => {
    const original = path.join(root, ".tmp/phase-26/fixtures/typed-boundary.parquet");
    const boundary = await client.invoke("open_data_file", { path: original });
    assert.equal(boundary.summary.rowCount, 8);
    const csvPath = path.join(scratch, "profile.csv");
    await fs.writeFile(csvPath, 'id,amount,day,label\n001,"9.007.199.254.740.993,000000000000000001",31-12-2026,NULL\n002,invalid,01-01-2027,""\n');
    let custom = await client.invoke("open_data_file", { path: csvPath });
    const initialProfile = await client.invoke("get_csv_profile", identity(custom));
    report.csvSetup = { initial: { ...identity(custom), metadata: custom.summary.csvMetadata, columns: custom.summary.columns, profile: initialProfile.profile } };
    // Header detection is intentionally not part of this custom-settings gate.
    // The existing reader supports comma CSV. Quote the decimal-comma value;
    // decimal/thousand/date/null settings remain independently nondefault.
    custom = { ...custom, ...await client.invoke("configure_csv", { ...identity(custom), headerMode: "present" }) };
    assert.equal(custom.summary.csvMetadata.headerMode, "present");
    assert.equal(custom.summary.csvMetadata.headerUsed, true);
    assert.equal(custom.summary.csvMetadata.delimiter, ",");
    assert.equal(custom.summary.columnCount, 4);
    assert.deepEqual(custom.summary.columns.map((column) => column.name), ["id", "amount", "day", "label"]);
    const profile = (await client.invoke("get_csv_profile", identity(custom))).profile;
    report.csvSetup.configured = { ...identity(custom), metadata: custom.summary.csvMetadata, columns: custom.summary.columns, profile: structuredClone(profile) };
    assert.deepEqual(profile.columns.map((column) => column.sourceName), ["id", "amount", "day", "label"]);
    profile.mode = "custom"; profile.generation++;
    profile.columns = profile.columns.map((column, index) => ({ ...column, targetType: ["text", "decimal", "date", "text"][index], nullTokens: ["NULL"], failurePolicy: "preserveInvalid", ...(index === 1 ? { decimalSeparator: ",", thousandSeparator: "." } : {}), ...(index === 2 ? { temporalFormats: ["DD-MM-YYYY"] } : {}) }));
    custom = { ...custom, ...await client.invoke("apply_csv_profile", { request: { ...identity(custom), profile } }) };
    custom = await readyCsv(custom);
    report.csvSetup.applied = { ...identity(custom), metadata: custom.summary.csvMetadata, columns: custom.summary.columns, rowCount: custom.summary.rowCount, profile: (await client.invoke("get_csv_profile", identity(custom))).profile };
    assert.equal(custom.summary.rowCount, 2);
    const sources = [await sourceDescriptor(boundary, "source-boundary", "file-boundary"), await sourceDescriptor(custom, "source-profile", "file-profile")];
    const permutation = [11, 10, 0, 1, 2, 4, 5, 3, 6, 7, 8, 12, 9];
    const blocks = [], runtime = { sources: [], results: [], blocks: [] }, before = {}, cards = [];
    for (const [index, input] of [boundary, custom].entries()) {
      const source = sources[index], order = index ? [0, 1, 2, 3] : permutation, blockId = index ? "block-profile" : "block-boundary";
      const blockColumns = order.map((ordinal, index) => ({ ...source.columns[ordinal], id: `c${index}`, ordinal: index }));
      const nativeIds = order.map((ordinal) => input.summary.columns[ordinal].name);
      before[blockId] = (await client.invoke("read_page", { request: { ...identity(input), offset: 0, limit: 8, columns: nativeIds } })).page.rows;
      runtime.sources.push({ sourceId: source.id, ...identity(input), columnIds: input.summary.columns.map((column) => column.name) });
      runtime.blocks.push({ blockId, fileSelection: { sourceId: source.id, selection: { rowStart: 0, rowEndExclusive: index ? 2 : 8, columnIds: nativeIds } }, columnIds: nativeIds, executionSources: [] });
      blocks.push({ id: blockId, name: index ? "Custom CSV settings" : "Exact typed permutation", columns: blockColumns, rowCount: index ? 2 : 8, snapshot: { entry: `snapshots/${blockId}.parquet`, bytes: null, sha256: null }, capturedAt: new Date().toISOString(), origin: { kind: "file", sourceId: source.id, plan: null }, selection: { rowStart: 0, rowEndExclusive: index ? 2 : 8, columnIds: order.map((ordinal) => source.columns[ordinal].id) } });
      for (let ordinal = 0; ordinal < blockColumns.length; ordinal++) cards.push({ id: `card-contract-${index}-${ordinal}`, title: `Typed ordinal ${index}:${ordinal}`, kind: "bar", binding: { kind: "block", blockId }, x: ref(blockId, blockColumns, ordinal), y: null, filter: null, options: { bar: { aggregate: "count", sort: "category", limit: 32 }, barOrientation: "vertical", barShowValues: true }, width: 48, height: 230, view: null });
    }
    const scatter = { id: "card-contract-zoom", title: "Persisted zoom", kind: "scatter", binding: { kind: "block", blockId: blocks[0].id }, x: ref(blocks[0].id, blocks[0].columns, 1), y: ref(blocks[0].id, blocks[0].columns, 2), filter: null, options: { xScale: "log1p", yScale: "linear", showOutliers: true }, width: 48, height: 300, view: { x: { startValue: 1, endValue: 5 }, y: { start: 10, end: 90 } } };
    cards.unshift(scatter);
    const committed = { filters: [{ id: "filter-boundary", columnId: "c10", scalarType: "number", operator: "greaterThan", values: ["2"] }], search: null, sort: [{ columnId: "c0", direction: "descending", nullsLast: true }], projection: ["c10", "c0", "c9"] };
    const dataView = { draftPlan: structuredClone(committed), committedPlan: structuredClone(committed), grid: { order: ["c10", "c0", "c9"], hidden: ["c9"], widths: { c10: 193, c0: 241 } } };
    const now = new Date().toISOString();
    const workspace = { format: "Data Viewer Notebook", formatVersion: 1, id: "notebook-typed-contract", createdAt: now, savedAt: now, sources, results: [], blocks, state: { data: [{ fileId: sources[0].fileId, sourceId: sources[0].id, activeTab: "data", view: dataView }], sql: [], charts: [{ id: "sheet-typed-contract", name: "Typed analysis", cards }], active: { workspace: "data", fileId: sources[0].fileId, sqlTabId: null, sheetId: "sheet-typed-contract", selectedCards: { "sheet-typed-contract": scatter.id } } } };
    const file = path.join(scratch, "typed.dvnb");
    await nativeSave(workspace, runtime, file, { includeSourceIds: sources.map((source) => source.id), includeLastResults: true });
    const opened = await stageOpen(file);
    assert.deepEqual(opened.workspace.state.data[0].view, dataView);
    assert.deepEqual(opened.workspace.state.charts[0].cards[0].view, scatter.view);
    assert.deepEqual(opened.workspace.sources[1].csv.profile, sources[1].csv.profile);
    for (const block of opened.runtime.blocks) {
      // Public selection preview is intentionally bounded to six rows/eight
      // columns. Reassemble column batches; the raw Parquet oracle checks all
      // eight boundary rows, including the rows outside that preview contract.
      const restoredRows = Array.from({ length: Math.min(6, before[block.blockId].length) }, () => []);
      for (let start = 0; start < block.columnIds.length; start += 8) {
        const restored = await client.invoke("read_chart_block_preview", { blockId: block.runtimeBlockId, limit: Math.min(6, before[block.blockId].length), columns: block.columnIds.slice(start, start + 8) });
        restored.rows.forEach((row, index) => restoredRows[index].push(...row));
      }
      assert.deepEqual(restoredRows, before[block.blockId].slice(0, 6));
    }
    await client.invoke("notebook_release_stage", { stageId: opened.stageId });
    await openUiCopy(file);
    const grid = client.page.getByRole("grid", { name: "Data preview", exact: true }); await check(grid).toHaveAttribute("aria-rowcount", "5");
    const headerWidths = await grid.locator(".virtual-grid__column-header").evaluateAll((headers) => headers.map((header) => ({ key: header.getAttribute("data-column-id"), width: header.getBoundingClientRect().width })));
    assert(headerWidths.some((column) => Math.abs(column.width - 193) <= 1)); assert(headerWidths.some((column) => Math.abs(column.width - 241) <= 1));
    await client.page.getByRole("button", { name: "Charts workspace", exact: true }).click(); const plot = client.page.getByRole("article", { name: "Persisted zoom", exact: true }); await plot.scrollIntoViewIfNeeded(); await check(plot).toHaveAttribute("data-state", "ready");
    const echo = path.join(scratch, "typed-ui-echo.dvnb"); await saveAsUi(echo, true); const echoed = await zipWorkspace(echo);
    assert.deepEqual(echoed.state.data[0].view, dataView); assert.deepEqual(echoed.state.charts[0].cards[0].view, scatter.view); assert.deepEqual(echoed.state.charts[0].cards[0].options, scatter.options);
    const bundle = path.join(scratch, "typed-current.zip"); await exportCurrent(bundle);
    const oracle = String.raw`
import io,json,sys,zipfile
import pyarrow as pa
import pyarrow.parquet as pq
from decimal import Decimal
order=json.loads(sys.argv[4]); original=pq.ParquetFile(sys.argv[1]).read()
def values(array):
 t=array.type
 if pa.types.is_timestamp(t) or pa.types.is_duration(t) or pa.types.is_time(t): return array.cast(pa.int64()).to_pylist()
 if pa.types.is_date(t): return array.cast(pa.int32()).to_pylist()
 return [format(v,'f') if isinstance(v,Decimal) else v for v in array.to_pylist()]
def check_table(table):
 meta=json.loads(table.schema.metadata[b'data-viewer.notebook.columns.v1'])
 assert len(meta)==len(order)
 for index,source in enumerate(order):
  assert table.column(index).type==original.column(source).type,(index,str(table.column(index).type),str(original.column(source).type))
  assert values(table.column(index))==values(original.column(source)),index
  assert meta[index]['name']==original.schema.field(source).name,index
 return [str(table.column(i).type) for i in range(len(order))]
with zipfile.ZipFile(sys.argv[2]) as z:
 workspace=json.loads(z.read('workspace.json')); block=next(b for b in workspace['blocks'] if b['id']=='block-boundary')
 types=check_table(pq.read_table(io.BytesIO(z.read(block['snapshot']['entry']))))
with zipfile.ZipFile(sys.argv[3]) as z:
 analysis=json.loads(z.read('analysis.json')); asset=next(a for a in analysis['assets'] if a['datasetId']=='block-boundary')
 check_table(pq.read_table(io.BytesIO(z.read(asset['entry']))))
print(json.dumps({'nativeArchiveTypes':types,'rows':8,'ordinals':order,'rawEpochsExact':True,'decimalAndIntegersExact':True,'nullEmptyAndDuplicateBlankLabelsExact':True}))
`;
    const { stdout } = await runFile(python, ["-c", oracle, original, echo, bundle, JSON.stringify(permutation)], { windowsHide: true, timeout: 30_000, maxBuffer: 1024 * 1024 });
    return { seedMethod: "Actual native typed capture and CSV profile apply", restoredNativePreviewRowsCompared: 6, completeRawBoundaryRowsCompared: 8, dataView: echoed.state.data[0].view, zoom: scatter.view, headerWidths, oracle: JSON.parse(stdout), notebook: echo, currentBundle: bundle };
  });
}

async function optionalAndOrphanContract() {
  const optional = path.join(scratch, "optional-results-off.dvnb");
  await fresh(async () => {
    const opened = await stageOpen(seed), workspace = opened.workspace, runtime = opened.runtime;
    const tables = runtime.sources.map((source, index) => ({ ...identity(source), alias: `registered_${index}`, columnMode: "name" }));
    const runId = id("optional-query"), statement = "SELECT 777::BIGINT AS omitted_marker";
    await client.invoke("start_sql_query", { request: { runId, sql: statement, action: "execute", tables } });
    const status = await poll(() => client.invoke("get_sql_query_status", { runId }), (value) => ["complete", "failed", "cancelled"].includes(value.state)); assert.equal(status.state, "complete", JSON.stringify(status.error));
    const resultId = "result-contract-optional", schema = status.columns.map((column, ordinal) => ({ id: `c${ordinal}`, ordinal, name: column.name, logicalType: column.logicalType, nullable: column.nullable }));
    workspace.results.push({ id: resultId, sql: statement, bindings: workspace.state.sql[0].bindings, referencedSourceIds: [], columns: schema, rowCount: 1, capturedAt: new Date().toISOString(), snapshot: { entry: `snapshots/${resultId}.parquet`, bytes: null, sha256: null } });
    runtime.results.push({ resultId, runId, runtimeResultId: status.resultId, columnIds: status.columns.map((column) => column.id), executionSources: [] });
    workspace.state.sql.push({ id: "sql-contract-optional", name: "Omitted query", sql: "-- unexecuted optional draft\nSELECT 888;", bindings: workspace.state.sql[0].bindings, originSourceId: null, lastResultId: resultId, resultView: blankView(schema) });
    const saved = await nativeSave(workspace, runtime, optional, { includeSourceIds: [], includeLastResults: false });
    assert.equal(saved.workspace.results.find((result) => result.id === resultId).snapshot, null);
    assert(saved.workspace.results.find((result) => result.id === "result-native-actual-A").snapshot); assert.equal(saved.workspace.blocks[0].rowCount, 16); assert(saved.workspace.sources.every((source) => source.entry === null));
    for (const source of saved.workspace.sources) assert.equal(await fs.stat(source.path).then(() => true, () => false), false, "Original hints must really be absent in the optional-result test");
  });
  await fresh(async () => { await waitOpened(); await client.page.getByRole("button", { name: "SQL workspace", exact: true }).click(); await client.page.getByRole("tab", { name: "Omitted query", exact: true }).click(); await check(client.page.locator(".sql-empty").filter({ hasText: "Result not included — Run to calculate from current sources." })).toHaveText("Result not included — Run to calculate from current sources."); await client.page.getByRole("button", { name: "Charts workspace", exact: true }).click(); for (const [title, rows] of [["scatter analysis", 48], ["box analysis", 16]]) { const card = client.page.getByRole("article", { name: title, exact: true }); await card.scrollIntoViewIfNeeded(); await check(card).toHaveAttribute("data-state", "ready"); await check(card).toContainText(`${rows} valid rows`); } }, [optional]);
  const orphan = path.join(scratch, "orphan-provenance.dvnb");
  return fresh(async () => {
    await waitOpened(); await client.page.getByRole("button", { name: "SQL workspace", exact: true }).click();
    // Reuse the app-supported query and physical schema; parameterized DECIMAL
    // casts are outside the existing read-only SQL function allowlist.
    const newStatement = `${JSON.parse(await fs.readFile(expectedPath, "utf8")).statement} LIMIT 1`;
    await editor().fill(newStatement); await editorExact(newStatement); await client.page.getByRole("button", { name: "Run", exact: true }).click();
    const sqlRegion = client.page.getByRole("region", { name: "SQL workspace", exact: true }); await check(sqlRegion.getByRole("tabpanel", { name: "Results", exact: true }).getByRole("grid", { name: "Data preview", exact: true })).toHaveAttribute("aria-rowcount", "1");
    await client.page.getByRole("button", { name: "Charts workspace", exact: true }).click();
    for (const [title, rows] of [["line analysis", 1], ["scatter analysis", 48], ["box analysis", 16]]) { const card = client.page.getByRole("article", { name: title, exact: true }); await card.scrollIntoViewIfNeeded(); await check(card).toHaveAttribute("data-state", "ready"); await check(card).toContainText(`${rows} valid ${rows === 1 ? "row" : "rows"}`); }
    await client.page.getByRole("button", { name: "SQL workspace", exact: true }).click(); await client.page.getByRole("button", { name: "Close Revenue analysis", exact: true }).click();
    await client.page.getByRole("button", { name: "Data workspace", exact: true }).click();
    for (const name of ["sales.csv", "customers.csv"]) await client.page.getByRole("button", { name: `Close ${name}`, exact: true }).click();
    await client.page.getByRole("button", { name: "Charts workspace", exact: true }).click(); const pinned = client.page.getByRole("article", { name: "scatter analysis", exact: true }); await pinned.scrollIntoViewIfNeeded(); await check(pinned).toContainText("48 valid rows");
    await saveAsUi(orphan, false); const manifest = await zipWorkspace(orphan), expected = JSON.parse(await fs.readFile(expectedPath, "utf8"));
    assert.equal(manifest.results.find((result) => result.id === "result-native-actual-A").sql, expected.statement); assert.equal(manifest.results.find((result) => result.id === "result-native-actual-A").referencedSourceIds.length, 2); assert.equal(manifest.sources.length, 2); assert(manifest.sources.every((source) => source.csv.profile.mode === "auto")); assert.equal(manifest.state.data.length, 0); assert(!manifest.state.sql.some((tab) => tab.id === "sql-native-analysis")); assert(manifest.state.charts.flatMap((sheet) => sheet.cards).some((card) => card.binding?.kind === "unavailable"));
    return { omittedResultExplicitlyUnavailable: true, originalHintsAbsent: true, pinnedRows: 48, blockRows: 16, changedFollowRows: 1, historicalSql: expected.statement, orphanSources: 2, optionalNotebook: optional, orphanNotebook: orphan };
  }, [seed]);
}

async function schemaRelinkContract() {
  const external = path.join(root, ".tmp/phase-26/native/external.dvnb"), variant = path.join(scratch, "sales-renamed.csv");
  const extract = "import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n w=json.loads(z.read('workspace.json'));s=next(s for s in w['sources'] if s['label']=='sales.csv');i=z.getinfo(s['entry']);assert i.file_size<1024*1024\n data=z.read(i).decode('utf8');assert data.startswith('id,amount,category,customer_id\\n')\n open(sys.argv[2],'w',encoding='utf8',newline='').write(data.replace('id,amount,category,customer_id','id,revenue,category,customer_id',1))";
  await runFile(python, ["-c", extract, seed, variant], { windowsHide: true, timeout: 30_000 });
  return fresh(async () => {
    await waitOpened(); const before = await zipWorkspace(external); const old = before.sources.find((source) => source.label === "sales.csv");
    await menu("Notebook sources"); const panel = client.page.getByRole("dialog", { name: "Notebook sources", exact: true }); await panel.locator(".notebook-source-item").filter({ hasText: "sales.csv" }).getByRole("button", { name: "Locate file", exact: true }).click(); await client.choose("source", variant, true);
    const changed = client.page.getByRole("dialog", { name: "Source changed", exact: true }); await check(changed).toBeVisible(); await check(changed).toContainText(/removed|renamed|typed|columns/i); await changed.getByRole("button", { name: "Use changed source", exact: true }).click(); await check(client.page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
    await client.page.getByRole("button", { name: "Data workspace", exact: true }).click(); await client.page.getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab", { name: /sales/ }).click(); await check(client.page.getByRole("columnheader").filter({ hasText: "revenue" })).toBeVisible();
    await client.page.getByRole("button", { name: "Charts workspace", exact: true }).click(); const pinned = client.page.getByRole("article", { name: "scatter analysis", exact: true }); await pinned.scrollIntoViewIfNeeded(); await check(pinned).toContainText("48 valid rows");
    const target = path.join(scratch, "schema-relinked.dvnb"); await saveAsUi(target, false); const after = await zipWorkspace(target), current = after.sources.find((source) => source.fileId === old.fileId && source.id !== old.id);
    assert(current); assert(current.columns.some((column) => column.name === "revenue")); assert(after.sources.find((source) => source.id === old.id).columns.some((column) => column.name === "amount"));
    assert.equal(after.state.sql[0].bindings.find((binding) => binding.alias === "sales").sourceId, current.id); assert.equal(after.results.find((result) => result.id === "result-native-actual-A").bindings.find((binding) => binding.alias === "sales").sourceId, old.id);
    const fileCard = after.state.charts[0].cards.find((card) => card.kind === "histogram"); assert.equal(fileCard.binding.sourceId, current.id); assert.equal(fileCard.x.datasetId, old.id); assert.equal(fileCard.x.name, "amount");
    return { explicitAcceptance: true, oldSourceId: old.id, newSourceId: current.id, currentAliasUpdated: true, historicalResultAliasUnchanged: true, oldAxisPreservedForReview: true, pinnedRows: 48, notebook: target };
  }, [external]);
}

async function ownerReleaseTail() {
  return fresh(async () => {
    const baseline = await client.invoke("get_query_temp_usage"), opened = await stageOpen(seed), operationId = id("tail-capture");
    const capture = await client.invoke("notebook_begin_capture", { request: { operationId, revision: 55, workspace: opened.workspace, runtime: opened.runtime, options: { includeSourceIds: opened.workspace.sources.map((source) => source.id), includeLastResults: true } } });
    await client.invoke("notebook_release_stage", { stageId: opened.stageId });
    const ownerStorage = await client.invoke("get_query_temp_usage");
    for (const result of opened.runtime.results) { await client.invoke("release_sql_result", { runId: result.runId, resultId: result.runtimeResultId }); const pinnedCount = opened.workspace.state.charts.flatMap((sheet) => sheet.cards).filter((card) => card.binding?.kind === "pinned" && card.binding.resultId === result.resultId).length; for (let count = 0; count < pinnedCount; count++) await client.invoke("release_chart_sql_result", { runId: result.runId, resultId: result.runtimeResultId }); await assert.rejects(client.invoke("read_sql_query_page", { request: { runId: result.runId, resultId: result.runtimeResultId, offset: 0, limit: 1, columns: result.columnIds } }), /SQL (result|run) is no longer available/); }
    for (const block of opened.runtime.blocks) { await client.invoke("release_chart_block", { blockId: block.runtimeBlockId }); await assert.rejects(client.invoke("read_chart_block_preview", { blockId: block.runtimeBlockId, limit: 1, columns: block.columnIds }), /selected chart range is no longer available/); }
    for (const source of opened.runtime.sources) { await client.invoke("close_document", identity(source)); await assert.rejects(client.invoke("read_page", { request: { ...identity(source), offset: 0, limit: 1, columns: source.columnIds } }), /Document is closed|Document not found|no longer active/); }
    const captureOnlyStorage = await client.invoke("get_query_temp_usage"); assert(captureOnlyStorage.activeQueries > baseline.activeQueries);
    for (const card of opened.workspace.state.charts[0].cards) { const data = await client.invoke("notebook_compute_card", { captureId: capture.captureId, cardId: card.id, requestId: id("tail-compute"), extent: "entire" }); assert(data.data.validRows > 0); }
    const destination = path.join(scratch, "tail-after-owner-release.dvnb"), authorized = await client.choose("save", destination); const saved = await client.invoke("notebook_write", { request: { operationId, captureId: capture.captureId, target: { path: authorized, expected: null } } }); assert.equal(saved.revision, 55);
    await client.invoke("notebook_release_capture", { captureId: capture.captureId }); await assert.rejects(client.invoke("notebook_compute_card", { captureId: capture.captureId, cardId: opened.workspace.state.charts[0].cards[0].id, requestId: id("tail-released"), extent: "entire" }), /capture was released or expired/);
    const after = await poll(() => client.invoke("get_query_temp_usage"), (usage) => usage.activeQueries === baseline.activeQueries && usage.queryTempBytes === baseline.queryTempBytes, 30_000);
    return { baseline, ownerStorage, captureOnlyStorage, after, registryPageApisRejectedAfterOwnerRelease: true, frozenChartsComputed: 6, savedRevision: 55, lastCaptureReleaseRecoveredTemp: true, notebook: destination };
  });
}

async function wmClose() {
  await powershell(`$p=Get-Process -Id ([int]$env:P26_PID);if($p.StartTime.Ticks.ToString() -ne $env:P26_TICKS){throw 'Reused PID'}
if(-not [string]::Equals([IO.Path]::GetFullPath($p.Path),[IO.Path]::GetFullPath($env:P26_BINARY),[StringComparison]::OrdinalIgnoreCase)){throw 'Unowned PID'}
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class ContractClose { [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l); }'
if(-not [ContractClose]::PostMessage($p.MainWindowHandle,0x0010,[IntPtr]::Zero,[IntPtr]::Zero)){throw 'WM_CLOSE failed'}`, { P26_PID: String(client.owned.pid), P26_TICKS: client.owned.ticks, P26_BINARY: client.binary });
}
async function cleanRestoreContract() {
  const copy = path.join(scratch, "clean-restore.dvnb"); await fs.copyFile(seed, copy);
  return fresh(async () => {
    await waitOpened();
    await client.page.getByRole("button", { name: "Charts workspace", exact: true }).click();
    // Cards compute on visibility; visit every card before checking hydration.
    for (const title of ["scatter", "line", "histogram", "box", "violin", "bar"]) {
      const card = client.page.getByRole("article", { name: `${title} analysis`, exact: true });
      await card.scrollIntoViewIfNeeded(); await check(card).toHaveAttribute("data-state", "ready");
    }
    await check(client.page.locator(".chart-card[data-state='ready']")).toHaveCount(6);
    await pause(1500); // Includes the dirty observer interval after plot hydration.
    await check(client.page.getByLabel("Notebook status")).not.toContainText("Unsaved changes");
    await client.page.keyboard.press("Control+s");
    await check(client.page.getByText("Notebook saved.", { exact: true })).toBeVisible();
    await pause(1500);
    await check(client.page.getByLabel("Notebook status")).not.toContainText("Unsaved changes");
    const saved = await zipWorkspace(copy), expected = JSON.parse(await fs.readFile(expectedPath, "utf8"));
    assert.equal(saved.state.sql[0].sql, expected.draft); assert.equal(saved.results[0].sql, expected.statement);
    return { fullReadyCharts: 6, dirtyAfterHydration: false, dirtyAfterSave: false, draftAndSavedSqlPreserved: true, notebook: copy };
  }, [copy]);
}
async function alive() { return JSON.parse(await powershell(`$p=Get-Process -Id ([int]$env:P26_PID) -ErrorAction SilentlyContinue
if(-not $p){'false'}elseif($p.StartTime.Ticks.ToString() -ne $env:P26_TICKS){'false'}else{'true'}`, { P26_PID: String(client.owned.pid), P26_TICKS: client.owned.ticks })); }
async function closeCase(action) {
  const copy = path.join(scratch, `close-${action}.dvnb`); await fs.copyFile(seed, copy);
  let pickerCancellation = null;
  return fresh(async () => {
    if (action !== "picker-cancel") await waitOpened();
    await client.page.getByRole("button", { name: "SQL workspace", exact: true }).click();
    const draft = `-- close contract ${action}\nSELECT 4321;`; await editor().fill(draft); await editorExact(draft); await check(client.page.getByLabel("Notebook status")).toContainText("Unsaved changes");
    if (action === "error") await fs.writeFile(copy, "external change must survive failed close-save");
    const before = action === "picker-cancel" ? null : createHash("sha256").update(await fs.readFile(copy)).digest("hex");
    await wmClose(); const guard = client.page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true }); await check(guard).toBeVisible();
    if (action === "cancel") { await guard.getByRole("button", { name: "Cancel", exact: true }).click(); await editorExact(draft); assert(await alive()); }
    else if (action === "discard") { try { await guard.getByRole("button", { name: "Discard changes", exact: true }).click(); } catch (error) { if (await alive()) throw error; } await poll(alive, (exists) => !exists); assert.equal(createHash("sha256").update(await fs.readFile(copy)).digest("hex"), before); }
    else {
      try { await guard.getByRole("button", { name: "Save changes", exact: true }).click(); } catch (error) { if (action !== "save" || await alive()) throw error; }
      if (action === "picker-cancel") { const options = client.page.getByRole("dialog", { name: "Save notebook options", exact: true }); await options.getByRole("button", { name: "Save notebook", exact: true }).click(); pickerCancellation = await operateOwnedSaveDialog(powershell, { pid: client.owned.pid, title: "Save notebook", destination: "", kind: "save" }); await check(client.page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled(); await editorExact(draft); assert(await alive()); }
      else if (action === "error") { await check(client.page.getByRole("alert").filter({ hasText: /destination was changed outside Data Viewer/i })).toBeVisible(); assert(await alive()); await editorExact(draft); assert.equal(createHash("sha256").update(await fs.readFile(copy)).digest("hex"), before); }
      else { await poll(alive, (exists) => !exists); const saved = await zipWorkspace(copy); assert.equal(saved.state.sql[0].sql, draft); assert.equal(saved.results[0].sql, JSON.parse(await fs.readFile(expectedPath, "utf8")).statement); }
    }
    return { action, nativeWmClose: true, processExited: ["save", "discard"].includes(action), draftPreservedOrSaved: true, pickerCancellation, target: action === "picker-cancel" ? null : copy };
  }, action === "picker-cancel" ? [] : [copy]);
}

await fs.mkdir(scratch, { recursive: true });
try {
  await fs.stat(client.binary); await fs.stat(seed);
  report.executableSha256 = createHash("sha256").update(await fs.readFile(client.binary)).digest("hex");
  if (["all", "typed"].includes(mode)) await record("G05 actual native typed/profile/view roundtrip and current bundle", typedContract);
  if (["all", "semantics"].includes(mode)) await record("G06 optional results, follow rerun and closed-source/tab provenance", optionalAndOrphanContract);
  if (["all", "tail"].includes(mode)) { await record("G04 schema-change explicit acceptance and historical bindings", schemaRelinkContract); await record("G04 owner registry failure, frozen capture and last-owner temp recovery", ownerReleaseTail); }
  if (["all", "close"].includes(mode)) for (const action of ["cancel", "picker-cancel", "error", "discard", "save"]) await record(`G11 actual native close ${action}`, () => closeCase(action));
  if (["all", "clean"].includes(mode)) await record("G11 clean restore and save after actual chart hydration", cleanRestoreContract);
  report.state = "pass";
} catch (error) { report.state = error.code === "ENOENT" ? "blocked" : "fail"; report.error = error.stack ?? String(error); process.exitCode = 1; }
finally { await client.stop().catch((error) => { report.cleanupError = String(error); report.state = "fail"; process.exitCode = 1; }); report.launches = client.launches; report.dialogs = client.dialogs; report.finishedAt = new Date().toISOString(); await checkpoint(); console.log(JSON.stringify({ state: report.state, report: path.join(scratch, "results.json") })); }
