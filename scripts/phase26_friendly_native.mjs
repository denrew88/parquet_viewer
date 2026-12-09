// Fixed, actual-candidate acceptance for the friendly copy / zero-notebook UI.
// No mock data, formal EXE fallback, old-window attachment or original rewrite.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { Phase26NativeClient, poll, powershell } from "./phase26_native_client.mjs";
import { operateOwnedSaveDialog } from "./native_owned_save_dialog.mjs";

const flags = new Set(process.argv.slice(2));
assert.equal(flags.size, process.argv.length - 2);
assert([...flags].every((flag) => ["--analysis", "--finish", "--final"].includes(flag)), "Use the fixed friendly native tasks without arbitrary paths.");
const analysisOnly = flags.has("--analysis"), finishOnly = flags.has("--finish"), finalCandidate = flags.has("--final");
assert(!(analysisOnly && finishOnly));
const root = path.resolve(import.meta.dirname, "..");
const bound = path.join(root, ".tmp/phase-26/multi-notebook/friendly-ui/native");
const runId = randomUUID(), output = path.join(bound, runId);
const preview = JSON.parse(await fs.readFile(path.join(root, ".tmp/phase-26/multi-notebook/preview/index.json"), "utf8"));
assert.equal(preview.state, "pass");
const fixture = JSON.parse(await fs.readFile(path.join(root, ".tmp/phase-26/multi-notebook/fixtures/index.json"), "utf8"));
const input = preview.books.find((book) => book.label === "A");
assert(input);
const client = new Phase26NativeClient(root, output, finalCandidate ? 9575 : 9574);
client.binary = path.join(root, "src-tauri/target/release/candidates", finalCandidate ? "phase-26-notebook-friendly-final" : "phase-26-notebook-friendly", "data-viewer.exe");
client.identifier = "com.denrew88.data-viewer";
client.readyButtonName = "Open file";
const python = path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe");
const runFile = promisify(execFile), check = expect.configure({ timeout: 120_000 });
const sha = async (file) => createHash("sha256").update(await fs.readFile(file)).digest("hex");
const report = { state: "running", runId, startedAt: new Date().toISOString(), binary: client.binary, checks: [], exports: [], screenshots: [], errors: [],
  scope: "Actual candidate and owned Windows dialogs; actual offline Chromium HTML copy/render smoke. Existing raw-type/statistics/kernel proofs are reused, not rerun or relabeled as this smoke. No OS-drop/association/DPI claim." };
await fs.mkdir(output, { recursive: true });
const saveReport = () => fs.writeFile(path.join(output, "results.json"), JSON.stringify(report, null, 2) + "\n");
const tabs = () => client.page.getByRole("tablist", { name: "Notebooks", exact: true });
const active = () => client.page.locator(".notebook-runtime:not([hidden])");
const sidebar = () => client.page.getByTestId("notebook-sidebar");
const welcome = () => client.page.getByTestId("notebook-welcome");
const guard = () => client.page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true });
const editor = () => active().getByRole("textbox", { name: "SQL editor", exact: true });
const selectedName = async () => (await tabs().getByRole("tab", { selected: true }).getAttribute("aria-label")).replace(/ · Unsaved changes$/u, "");
const currentOwner = () => active().getAttribute("data-owner-id");
async function editorText() { return editor().evaluate((node) => { if (node.querySelector(".cm-gap")) throw Error("Small exact SQL fixture unexpectedly virtualized."); return [...node.querySelectorAll(":scope > .cm-line")].map((line) => line.textContent ?? "").join("\n"); }); }
async function picture(name) {
  for (const dialog of await client.page.locator(".notebook-modal:visible").all()) {
    const geometry = await dialog.evaluate((node) => {
      const body = node.querySelector(".notebook-modal-body"), footer = node.querySelector(".notebook-modal-actions > footer"), title = node.querySelector(":scope > h2");
      if (!body || !footer || !title) throw Error("Notebook dialog must keep its body and actions in separate regions.");
      const rect = (element) => element.getBoundingClientRect().toJSON();
      const buttons = [...footer.querySelectorAll("button")].map((button) => {
        const box = button.getBoundingClientRect(), hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return { text: button.textContent, rect: box.toJSON(), hit: Boolean(hit && button.contains(hit)), inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight };
      });
      return { name: node.getAttribute("aria-label"), body: rect(body), footer: rect(footer), title: rect(title), buttons };
    });
    assert(geometry.buttons.length > 0 && geometry.buttons.every((button) => button.hit && button.inside), "Native dialog actions must be visible and clickable without scrolling.");
    assert(geometry.body.bottom <= geometry.footer.top && geometry.title.bottom <= geometry.body.top, "Native title/body/footer must not overlap.");
    (report.modalGeometry ??= []).push({ screenshot: name, ...geometry });
  }
  const file = path.join(output, `${name}.png`); await client.page.screenshot({ path: file }); report.screenshots.push(file);
}
async function record(testId, action) { const at = Date.now(), item = { testId, state: "pass" }; try { Object.assign(item, await action()); } catch (error) { item.state = "fail"; item.error = error.stack ?? String(error); throw error; } finally { item.elapsedMs = Date.now() - at; report.checks.push(item); await saveReport(); console.log(JSON.stringify(item)); } }
async function launch(paths = []) {
  await client.launch(paths);
  client.page.on("pageerror", (error) => report.errors.push(error.stack ?? error.message));
  // Native invoke can be immutable. Observe the UI and owned OS dialogs without
  // replacing the bridge or claiming an unavailable pending-IPC measurement.
}
async function zero() {
  await client.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await check(welcome()).toBeVisible(); await check(tabs().getByRole("tab")).toHaveCount(0);
  await check(welcome().getByRole("button",{name:"Open file",exact:true})).toBeEnabled();
  await check(client.page.locator(".notebook-runtime")).toHaveCount(0);
  await check(client.page.getByRole("button", { name: /^(Data|SQL|Charts) workspace$/ })).toHaveCount(0);
  await check(client.page.getByRole("menu", { name: "Notebook", exact: true })).toHaveCount(0);
}
async function expand() { if (await sidebar().getAttribute("data-layout") === "rail") await client.page.getByRole("button", { name: "Expand notebook sidebar", exact: true }).click(); }
async function newBook() { await expand(); await sidebar().getByRole("button", { name: "New notebook", exact: true }).click(); await check(active()).toHaveCount(1); await check(active()).toHaveAttribute("data-busy", "false"); }
async function closeBook(name) { await expand(); await client.page.getByRole("button", { name: `Close notebook ${name}`, exact: true }).click(); }
async function workspace(name) { await active().getByRole("button", { name: `${name} workspace`, exact: true }).click(); }
async function menu(name) {
  await expand(); await client.page.getByRole("button", { name: `Notebook options ${await selectedName()}`, exact: true }).click();
  await client.page.getByRole("menu", { name: "Notebook", exact: true }).getByRole("menuitem", { name, exact: true }).click();
}
async function opened(filename) {
  const tab = tabs().getByRole("tab").filter({ hasText: path.basename(filename) });
  await check(tab).toHaveAttribute("aria-selected", "true");
  const panelId = await tab.getAttribute("aria-controls"); assert(panelId);
  const panel = client.page.locator(`[id="${panelId}"]`);
  await check(panel.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
  await check(panel).toHaveAttribute("data-busy", "false"); await check(panel).toHaveAttribute("data-dirty", "false");
  await check(active()).toHaveAttribute("id", panelId); return panel;
}
async function openBook(filename) { await expand(); await sidebar().getByRole("button", { name: "Open notebook", exact: true }).click(); await client.choose("open", filename, true); return opened(filename); }
async function chooseData(destination = "") {
  // Discover the OS-localized title only within the verified candidate threads.
  // Never search unrelated desktop windows or assume the user's Windows language.
  const observed=JSON.parse(await powershell(`
$p=Get-Process -Id ([int]$env:P26_PID) -ErrorAction Stop
if($p.StartTime.Ticks.ToString() -ne $env:P26_TICKS){throw 'Reused candidate PID'}
if(-not [string]::Equals([IO.Path]::GetFullPath($p.Path),[IO.Path]::GetFullPath($env:P26_BINARY),[StringComparison]::OrdinalIgnoreCase)){throw 'Unowned candidate binary'}
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class FriendlyOwnedPicker {
  private delegate bool Enumerate(IntPtr h,IntPtr p);
  [DllImport("user32.dll")] private static extern bool EnumThreadWindows(uint thread,Enumerate callback,IntPtr p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr h,StringBuilder text,int size);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr h,StringBuilder text,int size);
  public static IntPtr[] Windows(uint thread){var list=new List<IntPtr>();EnumThreadWindows(thread,(h,p)=>{list.Add(h);return true;},IntPtr.Zero);return list.ToArray();}
  public static string Title(IntPtr h){var text=new StringBuilder(512);GetWindowText(h,text,text.Capacity);return text.ToString();}
  public static string Class(IntPtr h){var text=new StringBuilder(128);GetClassName(h,text,text.Capacity);return text.ToString();}
}
'@
$deadline=[DateTime]::UtcNow.AddSeconds(12)
do {
  $dialogs=@();$p.Refresh()
  foreach($thread in $p.Threads){foreach($h in [FriendlyOwnedPicker]::Windows([uint32]$thread.Id)){
    [uint32]$owner=0;[void][FriendlyOwnedPicker]::GetWindowThreadProcessId($h,[ref]$owner)
    if($owner -eq [uint32]$env:P26_PID -and [FriendlyOwnedPicker]::IsWindowVisible($h) -and [FriendlyOwnedPicker]::Class($h) -eq '#32770'){
      $title=[FriendlyOwnedPicker]::Title($h);if($title){$dialogs+=[pscustomobject]@{title=$title;class='#32770';ownerPid=$owner}}
    }
  }}
  if($dialogs.Count -eq 1){$dialogs[0]|ConvertTo-Json -Compress;exit 0}
  if($dialogs.Count -gt 1){throw 'More than one owned native file dialog; do not select ambiguously'}
  Start-Sleep -Milliseconds 100
}while([DateTime]::UtcNow -lt $deadline)
throw 'No owned localized native Open file dialog appeared'
`, {P26_PID:String(client.owned.pid),P26_TICKS:client.owned.ticks,P26_BINARY:client.binary}));
  const dialog=await operateOwnedSaveDialog(powershell,{pid:client.owned.pid,title:observed.title,kind:"open",destination});
  client.dialogs.push({kind:"data",destination:destination||null,discovery:observed,...dialog});return dialog;
}
async function readWorkspace(filename) {
  const { stdout } = await runFile(python, ["-c", "import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n i=z.getinfo('workspace.json');assert i.file_size<=16*1024**2\n print(json.dumps(json.loads(z.read(i)),ensure_ascii=True))", filename], { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 30_000 });
  return JSON.parse(stdout);
}
async function inspectJupyter(filename) {
  const { stdout } = await runFile(python, ["-c", "import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n names=z.namelist();assert len(names)<=4096 and len(names)==len(set(names));assert sum(i.file_size for i in z.infolist())<=64*1024**2\n for n in names: assert not n.startswith(('/', '\\\\')) and '..' not in n.split('/')\n n=json.loads(z.read('analysis.ipynb'));assert n['nbformat']==4\n codes=[c for c in n['cells'] if c['cell_type']=='code'];assert all(c['execution_count'] is None and c['outputs']==[] for c in codes)\n print(json.dumps({'entries':names,'cells':len(n['cells']),'chartKinds':sorted(set(c.get('metadata',{}).get('kind') for c in codes if c.get('metadata',{}).get('stage')=='chart')),'mode':n['metadata']['data_viewer']['mode'],'notExecuted':n['metadata']['data_viewer']['notExecuted']},ensure_ascii=True))", filename], { windowsHide: true, maxBuffer: 1024 * 1024, timeout: 30_000 });
  return JSON.parse(stdout);
}
async function saveAs(destination) {
  await menu("Save as"); const dialog = client.page.getByRole("dialog", { name: "Save notebook options", exact: true });
  await check(dialog).toContainText("Your SQL drafts are saved separately from the SQL that produced each result.");
  await check(dialog).toContainText("Opening a notebook does not run its SQL.");
  await check(dialog).toContainText("Selected data blocks and results pinned to charts are always included");
  await check(dialog).toContainText("Known size of selected original files:");
  await check(dialog).toContainText("The notebook will also contain your analysis settings and included results.");
  await check(dialog.getByRole("checkbox", { name: "Include last successful SQL results", exact: true })).toBeChecked();
  await picture("save-options-copy"); await dialog.getByRole("button", { name: "Save notebook", exact: true }).click();
  await client.choose("save", destination, true); await check(active().getByText("Notebook saved.", { exact: true })).toBeVisible();
  await check(active()).toHaveAttribute("data-busy", "false"); await check(active()).toHaveAttribute("data-dirty", "false");
}
const selectedSheetIndices = [0, 2];
async function exportAnalysis(kind, mode) {
  await workspace("Charts"); await menu(kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook");
  const dialog = client.page.getByRole("dialog", { name: kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook", exact: true });
  await dialog.getByRole("button", { name: "Clear all", exact: true }).click(); await check(dialog.getByRole("button", { name: "Export analysis", exact: true })).toBeDisabled();
  for (const index of selectedSheetIndices) await dialog.getByRole("checkbox", { name: new RegExp(`^Export sheet ${index + 1}:`) }).check();
  await check(dialog).toContainText("they do not remove private text already present in data or SQL");
  await check(dialog).toContainText("Chart values are always included.");
  if (kind === "html") {
    await dialog.getByRole("combobox", { name: "Export initial view", exact: true }).selectOption("current");
    await check(dialog).toContainText("Both choices include a whole-chart view"); await check(dialog).toContainText("sampled points or summaries");
    await check(dialog).toContainText("Starting at a zoomed-in view does not hide data outside it.");
    await check(dialog).toContainText("cannot load more from the original files.");
    assert(!/\bRust\b/.test(await dialog.innerText()), "Share instructions must not expose the Rust implementation.");
  } else {
    await check(dialog.getByRole("combobox", { name: "Export initial view", exact: true })).toHaveCount(0);
    await check(dialog).toContainText("Nothing is run during export.");
    await check(dialog).toContainText("Charts are rebuilt with Plotly."); await check(dialog).toContainText("App zoom settings are not restored.");
    await dialog.getByRole("combobox", { name: "Notebook analysis mode", exact: true }).selectOption(mode);
    if (mode === "currentResults") { await check(dialog).toContainText("All rows and the required chart columns are included, not just plotted points."); await check(dialog).toContainText("Selected blocks contain only their selected rows and columns."); }
    else { await check(dialog).toContainText("Original files are shared in full."); await check(dialog).toContainText("Every row and column in these files is included"); await check(dialog.getByRole("checkbox", { name: "Include executed SQL", exact: true })).toBeChecked(); await check(dialog.getByRole("checkbox", { name: "Include executed SQL", exact: true })).toBeDisabled(); }
  }
  await dialog.getByRole("checkbox", { name: "Include original source paths", exact: true }).uncheck();
  await dialog.getByRole("checkbox", { name: "Include source descriptions", exact: true }).check();
  const sqlDisclosure=dialog.getByRole("checkbox", { name: "Include executed SQL", exact: true });
  if (!await sqlDisclosure.isChecked()) await sqlDisclosure.check();
  await picture(`share-${kind}-${mode}`);
  const destination = path.join(output, kind === "html" ? "analysis.html" : `analysis-${mode}.zip`);
  await dialog.getByRole("button", { name: "Export analysis", exact: true }).click(); await client.choose(kind, destination, true);
  await poll(() => fs.stat(destination).then((stat) => stat.size, () => 0), (size) => size > 0);
  await check(active().getByText("Analysis exported.", { exact: true })).toBeVisible(); await check(active()).toHaveAttribute("data-busy", "false");
  const entry = { kind, mode, path: destination, sha256: await sha(destination), bytes: (await fs.stat(destination)).size, selectedSheetIndices };
  if (kind === "jupyter") { entry.structure = await inspectJupyter(destination); assert.equal(entry.structure.mode, mode); assert.equal(entry.structure.notExecuted, true); assert.deepEqual(entry.structure.chartKinds, ["bar", "box", "histogram", "line", "scatter", "violin"]); }
  report.exports.push(entry); return entry;
}
async function offlineHtml(entry, expectedSheets) {
  const browser = await chromium.launch({ headless: true }); const network = [], errors = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true });
  await context.route(/^https?:\/\//i, async (route) => { network.push(route.request().url()); await route.abort("internetdisconnected"); });
  const page = await context.newPage(); page.on("pageerror", (error) => errors.push(error.message)); page.on("request", (request) => { if (/^https?:/i.test(request.url())) network.push(request.url()); });
  try {
    await page.goto(pathToFileURL(entry.path).href, { waitUntil: "load" });
    const payload = await page.locator("script#dvnb-payload").evaluate((node) => JSON.parse(node.textContent));
    assert.deepEqual(payload.sheets.map((sheet) => sheet.name), expectedSheets.map((sheet) => sheet.name));
    assert.deepEqual(payload.sheets.flatMap((sheet) => sheet.cards.map((item) => item.card.title)), expectedSheets.flatMap((sheet) => sheet.cards.map((card) => card.title)));
    await check(page.locator(".notice")).toContainText("Opening at a saved zoom does not hide data outside it."); await check(page.locator(".notice")).toContainText("cannot load more from the original files");
    assert(!/\bRust\b/.test(await page.locator("body").innerText()));
    const cards = payload.sheets.flatMap((sheet) => sheet.cards); assert.equal(cards.length, 6);
    for (let index = 0; index < cards.length; index++) {
      const card = cards[index], article = page.locator("article[data-card-id]").nth(index); await article.scrollIntoViewIfNeeded();
      await check(article.locator("h3")).toHaveText(card.card.title); await check(article.locator("canvas").first()).toBeVisible();
      await check(article.locator(".metadata")).toContainText(`${card.rendered.data.validRows.toLocaleString("en-US")} valid`);
      await check(article.locator(".metadata")).toContainText(`${card.rendered.data.excludedRows.toLocaleString("en-US")} excluded`);
      await article.getByRole("button", { name: "Full included data", exact: true }).click(); await article.getByRole("button", { name: "Reset saved view", exact: true }).click();
    }
    const scatterIndex = cards.findIndex((item) => item.card.kind === "scatter"); assert(scatterIndex >= 0);
    const scatter = page.locator("article[data-card-id]").nth(scatterIndex), plot = scatter.locator(".plot"); await plot.scrollIntoViewIfNeeded();
    const pixels = await plot.evaluate((node) => { const candidates = []; const box = node.getBoundingClientRect(); for (const canvas of node.querySelectorAll("canvas")) { const ctx = canvas.getContext("2d"); if (!ctx) continue; const rect = canvas.getBoundingClientRect(), data = ctx.getImageData(0, 0, canvas.width, canvas.height).data; for (let y = 0; y < canvas.height; y += 2) for (let x = 0; x < canvas.width; x += 2) { const at = (y * canvas.width + x) * 4; if (data[at + 3] > 50 && Math.abs(data[at] - 8) < 7 && Math.abs(data[at + 1] - 127) < 7 && Math.abs(data[at + 2] - 120) < 7) candidates.push([rect.x - box.x + x * rect.width / canvas.width, rect.y - box.y + y * rect.height / canvas.height]); } } return candidates; });
    const box = await plot.boundingBox(); assert(box && pixels.length); let tooltip = "";
    for (let i = 0; i < Math.min(150, pixels.length); i++) { const point = pixels[Math.floor(i * pixels.length / Math.min(150, pixels.length))]; await page.mouse.move(box.x + point[0], box.y + point[1]); const target = scatter.locator(".chart-point-tooltip"); if (await target.isVisible()) { tooltip = await target.innerText(); if (tooltip) break; } }
    assert(tooltip, "Hover a real included scatter mark; do not synthesize a tooltip.");
    const file = path.join(output, "offline-html-tooltip.png"); await page.screenshot({ path: file }); report.screenshots.push(file);
    assert.deepEqual(network, []); assert.deepEqual(errors, []); assert.equal(await sha(entry.path), entry.sha256);
    return { path: entry.path, offline: true, internetAttempts: network, errors, kinds: cards.map((item) => item.card.kind), tooltip, controls: true };
  } finally { await context.close(); await browser.close(); }
}

let retained = false;
try {
  report.sha256 = await sha(client.binary); assert.equal(await sha(input.path), input.sha256);
  const original = await readWorkspace(input.path); const sqlTab = original.state.sql.find((tab) => tab.lastResultId); assert(sqlTab);
  const resultA = original.results.find((result) => result.id === sqlTab.lastResultId); assert(resultA);
  const draftB="SELECT 'friendly-draft-B-not-executed' AS marker;\n-- The visible saved result still belongs to successful SQL A.";
  assert.notEqual(draftB,resultA.sql);
  let resumedAnalysis;
  if (analysisOnly || finishOnly) {
    const previousIndex = JSON.parse(await fs.readFile(path.join(bound, "index.json"), "utf8"));
    const previous = JSON.parse(await fs.readFile(previousIndex.report, "utf8"));
    const source = previous.reusedFrom ?? previousIndex.report;
    const earlier = JSON.parse(await fs.readFile(source, "utf8"));
    assert.equal(earlier.sha256, report.sha256, "Reuse requires the identical candidate executable.");
    assert.equal(earlier.checks.slice(0,3).filter((item) => item.state === "pass").length, 3);
    report.reusedFrom = source;
    report.reusedChecks = earlier.checks.slice(0,3).map(({testId,state}) => ({testId,state}));
    if (finishOnly) {
      const analysisPath = previous.reusedAnalysisFrom ?? previousIndex.report;
      resumedAnalysis = JSON.parse(await fs.readFile(analysisPath, "utf8"));
      assert.equal(resumedAnalysis.sha256, report.sha256);
      assert.equal(resumedAnalysis.exports.length, 3);
      for (const entry of resumedAnalysis.exports) assert.equal(await sha(entry.path), entry.sha256);
      assert.equal(resumedAnalysis.checks.filter((item) => item.state === "pass").length, 5);
      report.reusedAnalysisFrom = analysisPath;
      report.reusedChecks.push(...resumedAnalysis.checks.filter((item) => item.state === "pass").map(({testId,state}) => ({testId,state})));
      report.exports = resumedAnalysis.exports;
    }
  } else {
  await launch();
  await record("FU06/09/10 actual fresh zero welcome and cancelled/failed Open", async () => {
    await zero(); for (const key of ["Control+s", "Control+w", "Control+Shift+w"]) { await client.page.keyboard.press(key); await zero(); }
    await expand(); await sidebar().getByRole("button", { name: "Open notebook", exact: true }).click(); await client.choose("open", "", true); await zero();
    const corrupt = path.join(output, "invalid.dvnb"); await fs.writeFile(corrupt, "Invalid acceptance archive\n");
    await sidebar().getByRole("button", { name: "Open notebook", exact: true }).click(); await client.choose("open", corrupt, true); await zero();
    await check(client.page.getByRole("alert")).toBeVisible(); await picture("zero-welcome");
    const dismiss = client.page.getByRole("button", { name: "Dismiss notebook tab message", exact: true }); if (await dismiss.count()) await dismiss.click();
    return { notebooks: 0, runtimes: 0, cancelledPicker: true, failedProvisionalRemoved: true };
  });
  await record("FU07/08 last clean close, reused Untitled 1 fresh owner, dirty Cancel/Discard", async () => {
    await newBook(); assert.equal(await selectedName(), "Untitled 1"); const first = await currentOwner();
    await closeBook("Untitled 1"); await zero(); await newBook(); assert.equal(await selectedName(), "Untitled 1"); const second = await currentOwner(); assert.notEqual(first, second);
    await workspace("SQL"); const draft = "SELECT 'friendly-close-exact' AS marker;\n-- Unexecuted final draft"; await editor().fill(draft);
    await closeBook("Untitled 1"); await check(guard()).toBeVisible(); await guard().getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await editorText(), draft); assert.equal(await currentOwner(), second); await picture("dirty-final-cancel");
    await closeBook("Untitled 1"); await guard().getByRole("button", { name: "Discard changes", exact: true }).click(); await zero();
    return { firstOwner: first, replacementOwner: second, exactDraft: draft, cancelRetained: true, discardReturnedZero: true };
  });
  await client.stop();
  await record("FU09 actual native Open file cancellation and data handoff from zero", async () => {
    const before = await sha(fixture.sharedCsv); await launch(); await zero();
    await welcome().getByRole("button",{name:"Open file",exact:true}).click();await chooseData();await zero();
    await welcome().getByRole("button",{name:"Open file",exact:true}).click();await chooseData(fixture.sharedCsv);
    await check(tabs().getByRole("tab")).toHaveCount(1); await check(active()).toHaveAttribute("data-busy", "false");
    await check(active().getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab")).toHaveCount(1);
    const grid = active().getByRole("grid", { name: "Data preview", exact: true }); await check(grid).toBeVisible(); await check(grid).toHaveAttribute("aria-rowcount", "3");
    assert.equal(await sha(fixture.sharedCsv), before); const owner = await currentOwner(); await client.stop(); return { method: "Actual welcome Open file, verified candidate-owned localized Windows picker", cancellationRetainedZero:true, owner, rows: 3, sourceHashUnchanged: true };
  });
  }
  let saved, html;
  if (!finishOnly) {
  await launch();
  await record("FU04 actual native Open keeps saved result A; edit exact unexecuted draft B", async () => {
    await zero(); await openBook(input.path); await workspace("SQL"); assert.equal(await editorText(), sqlTab.sql);
    await check(active().locator(".notebook-saved-result:visible")).toContainText("Loaded from this notebook. Run the SQL in this tab to replace it with a new result.");
    const grid = active().getByRole("tabpanel", { name: "Results", exact: true }).getByRole("grid", { name: "Data preview", exact: true });
    await check(grid).toHaveAttribute("aria-rowcount", String(resultA.rowCount));
    const columns = await grid.locator("[data-column-id]").evaluateAll((nodes) => [...new Set(nodes.map((node) => node.getAttribute("data-column-id")))]); assert(columns.length > 0);
    const request = { runId: await grid.getAttribute("data-query-id"), resultId: await grid.getAttribute("data-session-id"), offset: 0, limit: 4, columns };
    const native = await client.invoke("read_sql_query_page", { request }); assert.equal(native.totalRows, resultA.rowCount); assert.equal(native.rows.length, 4);
    await editor().fill(draftB);assert.equal(await editorText(),draftB);
    await picture("saved-result-a-draft-b"); return { owner: await currentOwner(), draft: draftB, successfulSql: resultA.sql, rowCount: resultA.rowCount, nativePage: native };
  });
  saved = path.join(output, "Sales analysis friendly.dvnb");
  await record("FU01/04 actual Save as copy and notebook provenance", async () => {
    await saveAs(saved); const written = await readWorkspace(saved); const tab = written.state.sql.find((item) => item.id === sqlTab.id); assert.equal(tab.sql, draftB);
    assert.equal(written.results.find((item) => item.id === tab.lastResultId).sql, resultA.sql); assert.equal(written.results.find((item) => item.id === tab.lastResultId).rowCount, resultA.rowCount);
    assert.deepEqual(written.blocks.map((block)=>({id:block.id,rows:block.rowCount,columns:block.columns})),original.blocks.map((block)=>({id:block.id,rows:block.rowCount,columns:block.columns})));
    return { path: saved, sha256: await sha(saved), bytes: (await fs.stat(saved)).size, successfulSqlAndDraftRemainSeparate: true };
  });
  await record("FU01/02 actual HTML picker and faithful included-data explanations", async () => (html = await exportAnalysis("html", "current")));
  await record("FU03 actual editable Jupyter current-results ZIP", () => exportAnalysis("jupyter", "currentResults"));
  await record("FU03 actual full-original Jupyter ZIP disclosure and forced successful SQL", () => exportAnalysis("jupyter", "rerunSources"));
  } else {
    const savedRecord = resumedAnalysis.checks.find((item) => item.testId === "FU01/04 actual Save as copy and notebook provenance");
    assert(savedRecord?.state === "pass"); saved = savedRecord.path;
    assert.equal(await sha(saved), savedRecord.sha256);
    html = report.exports.find((entry) => entry.kind === "html"); assert(html);
  }
  await record("FU02/12 actual offline HTML copy, six renderers, counts, controls and hover", () => offlineHtml(html, selectedSheetIndices.map((index) => original.state.charts[index])));
  await client.stop(); await launch([saved]); await opened(saved);
  await check(editor()).toBeVisible();assert.equal(await editorText(),draftB);
  await check(active().locator(".notebook-saved-result:visible")).toContainText("Loaded from this notebook.");
  await check(active()).toHaveAttribute("data-dirty", "false"); await picture("retained-clean-preview");
  for (const book of preview.books) {
    assert.equal(await sha(book.path), book.sha256, "Do not alter the supplied preview notebooks.");
    assert.equal(await sha(book.original),book.originalSha256,"Do not alter their original fixture notebooks.");
  }
  assert.equal(await sha(client.binary), report.sha256); assert.deepEqual(report.errors, []);
  report.state = "pass"; retained = true;
} catch (error) {
  report.state = "fail"; report.error = error.stack ?? String(error); process.exitCode = 1;
  try { report.body = (await client.page.locator("body").innerText()).slice(0, 24_000); await picture("failure"); } catch { /* Preserve the first failure. */ }
} finally {
  report.launches = client.launches; report.dialogs = client.dialogs;
  if (retained) { report.retainedOwnedProcess = { ...client.owned }; await client.browser.close(); client.browser = null; client.owned = null; }
  else await client.stop();
  report.finishedAt = new Date().toISOString(); await saveReport();
  await fs.writeFile(path.join(bound, "index.json"), JSON.stringify({ state: report.state, report: path.join(output, "results.json"), exports: report.exports, retainedOwnedProcess: report.retainedOwnedProcess ?? null }, null, 2) + "\n");
  console.log(JSON.stringify({ state: report.state, report: path.join(output, "results.json"), retained, error: report.error }));
}
