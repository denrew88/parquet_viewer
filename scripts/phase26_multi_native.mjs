// Actual same-window native acceptance. Browser adapters never prove OS drop.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium, expect } from "@playwright/test";
import { Phase26NativeClient, poll, powershell } from "./phase26_native_client.mjs";
import { operateOwnedSaveDialog } from "./native_owned_save_dialog.mjs";

const root = path.resolve(import.meta.dirname, "..");
const bound = path.join(root, ".tmp/phase-26/multi-notebook");
const output = path.join(bound, "native");
const mode = process.argv[2] ?? "all";
assert(["all", "prepare-drop", "verify-drop"].includes(mode));
const fixture = JSON.parse(await fs.readFile(path.join(bound, "fixtures/index.json"), "utf8"));
const scratch = path.join(output, randomUUID());
await fs.mkdir(scratch, { recursive: true });
const client = new Phase26NativeClient(root, path.join(scratch, "webview"), 9554);
client.binary = path.join(root, "src-tauri/target/release/candidates/phase-26-notebook-multi/data-viewer.exe");
client.identifier = "com.denrew88.data-viewer";
const check = expect.configure({ timeout: 120_000 });
const sha = async (file) => createHash("sha256").update(await fs.readFile(file)).digest("hex");
const report = { state: "running", mode, startedAt: new Date().toISOString(), binary: client.binary, checks: [], exports: [], screenshots: [], osDrop: { state: "PENDING", reason: "Actual human OS drag delivery required; no synthetic event is acceptance." } };
const tablist = () => client.page.getByRole("tablist", { name: "Notebooks", exact: true });
const active = () => client.page.locator(".notebook-runtime:not([hidden])");
const files = () => client.page.getByRole("tablist", { name: "Open files", exact: true });
const editor = () => client.page.getByRole("textbox", { name: "SQL editor", exact: true });
const guard = () => client.page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true });
const clean = (name) => name.replace(/ · Unsaved changes$/u, "");
async function checkpoint() { await fs.writeFile(path.join(scratch, "results.json"), JSON.stringify(report, null, 2)); await fs.writeFile(path.join(output, "native-results.json"), JSON.stringify(report, null, 2)); }
async function record(testId, action) { const started = Date.now(); const item = { testId, state: "pass" }; try { Object.assign(item, await action()); } catch (error) { item.state = "fail"; item.error = error.stack ?? String(error); throw error; } finally { item.elapsedMs = Date.now() - started; report.checks.push(item); await checkpoint(); } }
async function nativeScreenshot(name) {
  const filename = path.join(scratch, `${name}.png`);
  await client.page.screenshot({ path: filename });
  report.screenshots.push({ name, path: filename, surface: "Actual candidate Tauri WebView through CDP; HWND and viewport not resized; no DPI claim", viewport: await client.page.evaluate(() => ({ width: innerWidth, height: innerHeight })) });
  await checkpoint();
}
async function menu(name) { await client.page.getByRole("button", { name: "Notebook", exact: true }).click(); await client.page.getByRole("menuitem", { name, exact: true }).click(); }
async function workspace(name) { await client.page.getByRole("button", { name: `${name} workspace`, exact: true }).click(); }
async function selectedName() { return clean(await tablist().getByRole("tab", { selected: true }).getAttribute("aria-label")); }
async function wmClose() {
  // Reuse the existing contract harness's owned-PID/birth/path verified WM_CLOSE.
  await powershell(`$p=Get-Process -Id ([int]$env:P26_PID);if($p.StartTime.Ticks.ToString() -ne $env:P26_TICKS){throw 'Reused PID'}
if(-not [string]::Equals([IO.Path]::GetFullPath($p.Path),[IO.Path]::GetFullPath($env:P26_BINARY),[StringComparison]::OrdinalIgnoreCase)){throw 'Unowned PID'}
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class MultiNotebookClose { [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l); }'
if(-not [MultiNotebookClose]::PostMessage($p.MainWindowHandle,0x0010,[IntPtr]::Zero,[IntPtr]::Zero)){throw 'WM_CLOSE failed'}`, { P26_PID: String(client.owned.pid), P26_TICKS: client.owned.ticks, P26_BINARY: client.binary });
}
async function selectBook(name) { const target = tablist().getByRole("tab").filter({ hasText: name }); await check(target).toHaveCount(1); await target.click(); await check(target).toHaveAttribute("aria-selected", "true"); }
async function openBook(book) {
  await menu("Open notebook"); await client.choose("open", book.path, true);
  await check(active().getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
  await check(tablist().getByRole("tab").filter({ hasText: path.basename(book.path) })).toHaveAttribute("aria-selected", "true");
  await check(active()).toHaveAttribute("data-dirty", "false");
  // This explicit navigation may itself change persisted active.workspace.
  // Keep the clean assertion above it, and independently validate saved aliases.
  await workspace("SQL");
  const tables = active().getByRole("complementary", { name: "SQL tables and columns", exact: true });
  await check(tables.locator(".sql-table__select")).toHaveCount(2);
  await check(tables.getByText("Loading SQL schemas…", { exact: true })).toHaveCount(0);
  assert.deepEqual(await tables.locator(".sql-table__select").evaluateAll((items) => items.map((item) => item.getAttribute("aria-label"))), ["sales", "customers"]);
  return { name: await selectedName(), ownerId: await active().getAttribute("data-owner-id"), runtimeId: await active().getAttribute("data-runtime-id") };
}
async function editorText() { return editor().evaluate((element) => { if (element.querySelector(".cm-gap")) throw Error("The acceptance query must not be virtualized"); return [...element.querySelectorAll(":scope > .cm-line")].map((line) => line.textContent ?? "").join("\n"); }); }
async function pageIdentity() { const grid = client.page.getByRole("grid", { name: "Data preview", exact: true }); await check(grid).toBeVisible(); return { documentId: await grid.getAttribute("data-document-id"), sessionId: await grid.getAttribute("data-session-id") }; }
async function savedSqlPage(book) {
  await selectBook(book.name); await workspace("SQL");
  const grid = active().getByRole("region", { name: "SQL workspace", exact: true }).getByRole("tabpanel", { name: "Results", exact: true }).getByRole("grid", { name: "Data preview", exact: true });
  await check(grid).toBeVisible();
  const columns = await grid.locator("[data-column-id]").evaluateAll((items) => [...new Set(items.map((item) => item.getAttribute("data-column-id")))]);
  assert(columns.length > 0 && columns.length <= 64 && columns.every((id) => typeof id === "string" && id.length > 0), "Use the actual mounted SQL column identities for the required native projection.");
  const request = { runId: await grid.getAttribute("data-query-id"), resultId: await grid.getAttribute("data-session-id"), offset: 0, limit: 4, columns };
  assert(request.runId && request.resultId, "Saved SQL must expose its own restored runtime page identity.");
  return { request, page: await client.invoke("read_sql_query_page", { request }) };
}
async function ownerSnapshot(book) { await selectBook(book.name); await workspace("Data"); const names = await files().getByRole("tab").allTextContents(); await workspace("SQL"); return { ownerId: await active().getAttribute("data-owner-id"), runtimeId: await active().getAttribute("data-runtime-id"), names, sql: await editorText() }; }
async function openCsvAndApply(book, type) {
  await selectBook(book.name); await workspace("Data");
  await client.page.getByRole("button", { name: "Open file", exact: true }).click();
  const dialog = await operateOwnedSaveDialog(powershell, { pid: client.owned.pid, title: "열기", destination: fixture.sharedCsv, kind: "open" });
  client.dialogs.push({ kind: "data", destination: fixture.sharedCsv, ownerId: book.ownerId, ...dialog });
  await check(files().getByRole("tab").filter({ hasText: "shared-profiles.csv" })).toBeVisible();
  const button = client.page.getByRole("button", { name: "CSV Parsing Profile", exact: true });
  await check(button).toBeEnabled(); await button.click();
  const profile = client.page.getByRole("dialog", { name: "CSV Parsing Profile", exact: true });
  await profile.getByRole("checkbox", { name: "Select amount", exact: true }).click();
  await profile.getByRole("combobox", { name: "Type for selected columns", exact: true }).selectOption({ label: type });
  const nullTokens = type === "Text" ? ["NULL", "N/A"] : ["", "NULL", "N/A"];
  const tokensField = profile.getByRole("textbox", { name: "Null tokens for selected columns", exact: true });
  await tokensField.fill(nullTokens.map((token) => token || "(empty)").join(" | "));
  await tokensField.blur();
  await profile.getByRole("button", { name: "Apply", exact: true }).click(); await check(profile).toBeHidden();
  const identity = await pageIdentity();
  const nativeProfile = await client.invoke("get_csv_profile", identity);
  const amount = nativeProfile.profile.columns.findIndex((column) => column.sourceName === "amount");
  const response = await client.invoke("read_page", { request: { ...identity, offset: 0, limit: 3 } });
  const page = response.page ?? response;
  const columnProfile = nativeProfile.profile.columns[amount] ?? null;
  const values = amount >= 0 ? page.rows.map((row) => row[amount]) : [];
  report.csvProfileProbes ??= [];
  report.csvProfileProbes.push({ type, ownerId: book.ownerId, ...identity, amount, columnProfile, values });
  await checkpoint();
  assert(amount >= 0);
  assert.equal(columnProfile.targetType, type === "Text" ? "text" : "int64");
  assert.deepEqual(columnProfile.nullTokens, nullTokens);
  if (type === "Text") assert.deepEqual(values.slice(0, 2).map((cell) => cell.display), ["001", "002"]);
  assert.deepEqual(values.slice(0, 2).map((cell) => cell.kind), type === "Text" ? ["string", "string"] : ["int", "int"]);
  assert.deepEqual(values.slice(0, 2).map((cell) => cell.rawDisplay ?? cell.sourceDisplay ?? cell.display), ["001", "002"]);
  assert.deepEqual(values.slice(0, 2).map((cell) => cell.state), ["valid", "valid"]);
  if (type === "Int64") {
    assert.deepEqual(values.slice(0, 2).map((cell) => BigInt(cell.display)), [1n, 2n]);
    assert.deepEqual(values.slice(0, 2).map((cell) => BigInt(cell.sourceDisplay)), [1n, 2n]);
  }
  assert.equal(values[2].kind, type === "Text" ? "string" : "null");
  assert.equal(values[2].state, type === "Text" ? "empty" : "null");
  assert.equal(values[2].display, type === "Text" ? "" : null);
  assert.equal(values[2].rawDisplay ?? values[2].sourceDisplay ?? values[2].display, "");
  return { ...identity, type, amount, values, columnProfile, generation: nativeProfile.profile.generation };
}
async function openMillionSource(book, sourcePath) {
  await selectBook(book.name); await workspace("Data");
  await client.page.getByRole("button", { name: "Open file", exact: true }).click();
  const dialog = await operateOwnedSaveDialog(powershell, { pid: client.owned.pid, title: "열기", destination: sourcePath, kind: "open" });
  client.dialogs.push({ kind: "million-row-data", destination: sourcePath, ownerId: book.ownerId, ...dialog });
  await check(files().getByRole("tab").filter({ hasText: "scale-1000000.parquet" })).toHaveCount(1);
  const grid = client.page.getByRole("grid", { name: "Data preview", exact: true });
  await check(grid).toHaveAttribute("aria-rowcount", "1000000");
  const identity = await pageIdentity();
  const request = { ...identity, offset: 0, limit: 4 };
  const first = await client.invoke("read_page", { request });
  const tail = await client.invoke("read_page", { request: { ...request, offset: 999_996 } });
  const firstRows = (first.page ?? first).rows, lastRows = (tail.page ?? tail).rows;
  assert.equal(firstRows.length, 4); assert.equal(lastRows.length, 4);
  assert.equal(firstRows[0][0].display, "0");
  assert.equal(firstRows[1][1].display, "9007199254740993");
  assert.equal(lastRows[3][0].display, "999999");
  assert.equal(lastRows[3][3].display, "rare");
  return { ...identity, request, first, tail };
}
async function saveAs(book, destination) {
  await selectBook(book.name); await menu("Save as");
  const options = client.page.getByRole("dialog", { name: "Save notebook options", exact: true });
  await options.getByRole("button", { name: "Save notebook", exact: true }).click();
  await client.choose("save", destination, true);
  await check(active().getByText("Notebook saved.", { exact: true })).toBeVisible();
  book.name = await selectedName(); book.savedPath = destination;
}
async function exportSelected(kind, modeName) {
  await workspace("Charts");
  await menu(kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook");
  const dialog = client.page.getByRole("dialog", { name: kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook", exact: true });
  await dialog.getByRole("button", { name: "Clear all", exact: true }).click();
  await check(dialog.getByRole("button", { name: "Export analysis", exact: true })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Export sheet 3: Sales / 매출", exact: true }).check();
  await dialog.getByRole("checkbox", { name: "Export sheet 1: Sales / 매출", exact: true }).check();
  await check(dialog.getByRole("checkbox", { name: "Export sheet 2: Private sheet", exact: true })).not.toBeChecked();
  if (kind === "jupyter") await dialog.getByRole("combobox", { name: "Notebook analysis mode", exact: true }).selectOption(modeName);
  if (kind === "html") await dialog.getByRole("combobox", { name: "Export initial view", exact: true }).selectOption(modeName);
  for (const name of ["Include executed SQL", "Include point labels", "Include source descriptions"]) { const input = dialog.getByRole("checkbox", { name, exact: true }); if (!await input.isChecked()) await input.check(); }
  await dialog.getByRole("checkbox", { name: "Include original source paths", exact: true }).uncheck();
  if (kind === "jupyter" && modeName === "currentResults") {
    await dialog.getByRole("group", { name: "Sheets", exact: true }).scrollIntoViewIfNeeded();
    await nativeScreenshot("native-selected-sheets-1-and-3");
  }
  const destination = path.join(scratch, kind === "html" ? "selected-sheets.html" : `selected-sheets-${modeName}.zip`);
  await dialog.getByRole("button", { name: "Export analysis", exact: true }).click(); await client.choose(kind, destination, true);
  await poll(() => fs.stat(destination).then((value) => value.size, () => 0), (size) => size > 0);
  await check(active().getByText("Analysis exported.", { exact: true })).toBeVisible();
  const item = { kind, mode: modeName, path: destination, sha256: await sha(destination), bytes: (await fs.stat(destination)).size, selectedSheetPositions: [1, 3], seed: fixture.books[0].path };
  report.exports.push(item); await checkpoint(); return item;
}
async function preparePair() {
  await client.launch();
  const original = await selectedName();
  const a = await openBook(fixture.books[0]);
  const initialTab = tablist().getByRole("tab").filter({ hasText: original });
  if (await initialTab.count()) { await client.page.getByRole("button", { name: `Close notebook ${original}`, exact: true }).click(); await check(initialTab).toHaveCount(0); }
  const b = await openBook(fixture.books[1]);
  assert.notEqual(a.ownerId, b.ownerId); assert.notEqual(a.runtimeId, b.runtimeId);
  await check(tablist().getByRole("tab")).toHaveCount(2);
  return { a, b };
}

let keepAlive = false;
try {
  report.executableSha256 = await sha(client.binary);
  if (mode === "verify-drop") {
    const stage = JSON.parse(await fs.readFile(path.join(output, "manual-drop.json"), "utf8"));
    assert.equal(stage.executableSha256, report.executableSha256);
    client.owned = stage.owned;
    await client.memory(); // Verifies PID birth ticks and exact candidate path before attaching.
    client.browser = await chromium.connectOverCDP(`http://127.0.0.1:${client.port}`);
    client.page = client.browser.contexts().flatMap((context) => context.pages()).find((page) => page.url().includes("tauri.localhost"));
    assert(client.page);
    assert.equal(await active().getAttribute("data-owner-id"), stage.b.ownerId);
    await workspace("Data");
    await check(files().getByRole("tab").filter({ hasText: "os-drop-active-only.csv" })).toHaveCount(1);
    assert.equal(await files().getByRole("tab").count(), stage.beforeB.names.length + 1);
    const grid = client.page.getByRole("grid", { name: "Data preview", exact: true }); await check(grid).toHaveAttribute("aria-rowcount", "2");
    await check(grid).toContainText("DROP_ROUTE_B_ONLY");
    const afterA = await ownerSnapshot(stage.a);
    assert.deepEqual(afterA, stage.beforeA);
    report.osDrop = { state: "PASS", method: "Root requested this step only after human confirmed real OS drag; actual native B-only document/marker and A snapshot verified", stage: path.join(output, "manual-drop.json") };
  } else {
    const { a, b } = await preparePair(); report.pair = { a, b };
    if (mode === "prepare-drop") {
      const beforeA = await ownerSnapshot(a), beforeB = await ownerSnapshot(b);
      await selectBook(b.name); await workspace("Data");
      const stage = { owned: client.owned, executableSha256: report.executableSha256, port: client.port, a, b, beforeA, beforeB, csv: fixture.osDropCsv, expectedMarker: "DROP_ROUTE_B_ONLY" };
      await fs.writeFile(path.join(output, "manual-drop.json"), JSON.stringify(stage, null, 2));
      report.osDrop = { state: "PENDING", csv: fixture.osDropCsv, activeNotebook: b.name, reason: "Await one actual human OS drag onto this candidate; then run verify-drop" };
      keepAlive = true;
    } else {
      await record("MN07/08/09 identical persistent IDs preserve independent live drafts", async () => {
        const before = { memory: await client.memory(), storage: await client.invoke("get_query_temp_usage") };
        const sqlA = await savedSqlPage(a), sqlB = await savedSqlPage(b);
        assert.notEqual(sqlA.request.runId, sqlB.request.runId);
        assert.notEqual(sqlA.request.resultId, sqlB.request.resultId);
        assert.deepEqual(sqlA.page, sqlB.page, "Identical saved rows must remain equal behind DISTINCT runtime IDs.");
        report.savedSql = { a: sqlA, b: sqlB };
        await selectBook(a.name); await workspace("SQL"); assert((await editorText()).includes("NOTEBOOK_A_DRAFT_SENTINEL"));
        await editor().fill("SELECT 'OWNER_A_LIVE_DRAFT' AS marker;");
        await selectBook(b.name); await workspace("SQL"); assert((await editorText()).includes("NOTEBOOK_B_DRAFT_SENTINEL"));
        await editor().fill("SELECT 'OWNER_B_LIVE_DRAFT' AS marker;");
        for (let index = 0; index < 10; index++) { await selectBook(a.name); assert.equal(await editorText(), "SELECT 'OWNER_A_LIVE_DRAFT' AS marker;"); await selectBook(b.name); assert.equal(await editorText(), "SELECT 'OWNER_B_LIVE_DRAFT' AS marker;"); }
        const duplicates = await client.page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((node) => node.id); return ids.filter((id, index) => ids.indexOf(id) !== index); }); assert.deepEqual(duplicates, []);
        const after = { memory: await client.memory(), storage: await client.invoke("get_query_temp_usage") };
        assert.equal(after.storage.activeQueries, before.storage.activeQueries, "Switching must not import another set of SQL results.");
        await nativeScreenshot("native-independent-notebook-sql");
        return { ownerA: a.ownerId, ownerB: b.ownerId, switches: 20, duplicateDomIds: duplicates, before, after };
      });
      await record("MN01–06 multi-sheet actual native export", async () => {
        await selectBook(a.name);
        for (const modeName of ["currentResults", "rerunSources"]) await exportSelected("jupyter", modeName);
        await exportSelected("html", "entire");
        return { exports: report.exports.length, method: "Actual selected-sheet UI and owned native Windows pickers" };
      });
      await record("MN16 bounded million-row source state survives twenty notebook switches", async () => {
        const sourcePath = path.join(root, ".tmp/phase-26/scale-fixtures/scale-1000000.parquet");
        const sourceHash = await sha(sourcePath), sourceBytes = (await fs.stat(sourcePath)).size;
        assert.equal(sourceBytes, 17_972_839, "Reuse the existing measured immutable one-million-row fixture.");
        const first = await openMillionSource(a, sourcePath), second = await openMillionSource(b, sourcePath);
        assert.notEqual(first.documentId, second.documentId); assert.notEqual(first.sessionId, second.sessionId);
        assert.deepEqual(first.first.page, second.first.page); assert.deepEqual(first.tail.page, second.tail.page);
        const baseline = { memory: await client.memory(), storage: await client.invoke("get_query_temp_usage") };
        const started = performance.now();
        for (let index = 0; index < 10; index++) {
          for (const [book, source] of [[a, first], [b, second]]) {
            await selectBook(book.name);
            const grid = client.page.getByRole("grid", { name: "Data preview", exact: true });
            await check(grid).toHaveAttribute("data-session-id", source.sessionId);
            await check(grid).toHaveAttribute("aria-rowcount", "1000000");
          }
        }
        const switchElapsedMs = performance.now() - started;
        const after = { memory: await client.memory(), storage: await client.invoke("get_query_temp_usage") };
        assert.equal(after.storage.activeQueries, baseline.storage.activeQueries);
        assert.equal(await sha(sourcePath), sourceHash);
        report.millionSource = { path: sourcePath, sha256: sourceHash, bytes: sourceBytes, a: first, b: second };
        return { sourceBytes, sourceRows: 1_000_000, switches: 20, switchElapsedMs, baseline, after, memoryMeaning: "Endpoint process-tree RSS/CPU/IO readings; not an observed peak or a64-heavy-notebook claim", scope: "One immutable raw Parquet opened under two document owners; no duplicated million-row result/block capture" };
      });
      await record("MN10 active Ctrl+S and SaveAs target claims protect the other notebook", async () => {
        await saveAs(a, path.join(scratch, "Saved Notebook A.dvnb"));
        await saveAs(b, path.join(scratch, "Saved Notebook B.dvnb"));
        const oldA = await sha(a.savedPath), oldB = await sha(b.savedPath);
        await selectBook(a.name); await workspace("SQL");
        await editor().fill("SELECT 'OWNER_A_CTRLS_ONLY' AS marker;");
        await client.page.keyboard.press("Control+s");
        await poll(() => sha(a.savedPath), (value) => value !== oldA);
        assert.equal(await sha(b.savedPath), oldB);
        await menu("Save as");
        const options = client.page.getByRole("dialog", { name: "Save notebook options", exact: true });
        await options.getByRole("button", { name: "Save notebook", exact: true }).click();
        await client.choose("save", b.savedPath, true);
        await check(active().getByRole("alert")).toContainText(/another notebook|already open|being saved/i);
        assert.equal(await sha(b.savedPath), oldB);
        assert.equal(await selectedName(), a.name);
        return { savedA: a.savedPath, savedB: b.savedPath, otherHashUnchanged: oldB, conflictWasVisible: true };
      });
      await record("MN13 shared canonical CSV has independent profiles and pages", async () => {
        const first = await openCsvAndApply(a, "Text"), second = await openCsvAndApply(b, "Int64");
        assert.notEqual(first.documentId, second.documentId); assert.notEqual(first.sessionId, second.sessionId);
        const again = await client.invoke("read_page", { request: { documentId: first.documentId, sessionId: first.sessionId, offset: 0, limit: 3 } });
        assert.deepEqual((again.page ?? again).rows.map((row) => row[first.amount]), first.values);
        report.sharedProfiles = { a: first, b: second }; return report.sharedProfiles;
      });
      await record("MN11/12 actual native CloseRequested later Cancel preserves both dirty books", async () => {
        await wmClose();
        await check(guard()).toContainText(a.name); await guard().getByRole("button", { name: "Discard changes", exact: true }).click();
        await check(guard()).toContainText(b.name); await guard().getByRole("button", { name: "Cancel", exact: true }).click();
        await check(tablist().getByRole("tab")).toHaveCount(2);
        await selectBook(a.name); await workspace("SQL"); assert.equal(await editorText(), "SELECT 'OWNER_A_CTRLS_ONLY' AS marker;");
        await selectBook(b.name); await workspace("SQL"); assert.equal(await editorText(), "SELECT 'OWNER_B_LIVE_DRAFT' AS marker;");
        return { method: "Owned PID/birth/executable verified actual WM_CLOSE generated native CloseRequested, not allow-close IPC or browser synthetic event" };
      });
      await record("MN11/13 closing A preserves B native source page", async () => {
        await client.page.getByRole("button", { name: `Close notebook ${a.name}`, exact: true }).click();
        await check(guard()).toBeVisible(); await guard().getByRole("button", { name: "Discard changes", exact: true }).click();
        await check(tablist().getByRole("tab")).toHaveCount(1);
        const second = report.sharedProfiles.b;
        const page = await client.invoke("read_page", { request: { documentId: second.documentId, sessionId: second.sessionId, offset: 0, limit: 3 } });
        assert.deepEqual((page.page ?? page).rows.map((row) => row[second.amount]), second.values);
        const sql = report.savedSql.b;
        assert.deepEqual(await client.invoke("read_sql_query_page", { request: sql.request }), sql.page);
        const million = report.millionSource.b;
        assert.deepEqual(await client.invoke("read_page", { request: million.request }), million.first);
        assert.deepEqual(await client.invoke("read_page", { request: { ...million.request, offset: 999_996 } }), million.tail);
        return { survivingOwner: b.ownerId, pageAfterOtherClose: (page.page ?? page).rows, savedSqlAfterOtherClose: sql.request };
      });
      await record("MN16 closing all notebooks releases imported results", async () => {
        await client.page.getByRole("button", { name: `Close notebook ${b.name}`, exact: true }).click();
        await check(guard()).toBeVisible(); await guard().getByRole("button", { name: "Discard changes", exact: true }).click();
        await poll(() => client.invoke("get_query_temp_usage"), (usage) => usage.activeQueries === 0, 15_000);
        const usage = await client.invoke("get_query_temp_usage");
        await check(files().getByRole("tab")).toHaveCount(0);
        return { usage, memory: await client.memory(), activeImportedQueries: 0, explanation: "Reusable inactive CSV cache bytes may remain within the existing shared cache budget" };
      });
      for (const book of fixture.books) assert.equal(await sha(book.path), book.sha256, "Acceptance may not overwrite the seed");
    }
  }
  report.state = "pass";
} catch (error) {
  report.state = "fail"; report.error = error.stack ?? String(error); process.exitCode = 1;
  try { report.body = (await client.page.locator("body").innerText()).slice(0, 30_000); await client.page.screenshot({ path: path.join(scratch, "failure.png") }); } catch { /* Preserve first error. */ }
} finally {
  if (keepAlive && report.state === "pass") { await client.browser?.close(); client.browser = null; report.retainedOwnedProcess = client.owned; client.owned = null; }
  else await client.stop().catch((error) => { report.cleanupError = String(error); report.state = "fail"; process.exitCode = 1; });
  report.launches = client.launches; report.dialogs = client.dialogs; report.finishedAt = new Date().toISOString(); await checkpoint();
  if (mode === "all") await fs.writeFile(path.join(output, "index.json"), JSON.stringify({ state: report.state, report: path.join(scratch, "results.json"), exports: report.exports, fixture: path.join(bound, "fixtures/index.json") }, null, 2));
  console.log(JSON.stringify({ state: report.state, mode, report: path.join(scratch, "results.json"), osDrop: report.osDrop, exports: report.exports }));
}
