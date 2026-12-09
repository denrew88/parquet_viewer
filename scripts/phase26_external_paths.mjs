// Actual production-ID UI save/close/restore with durable external originals.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { expect } from "@playwright/test";
import { Phase26NativeClient } from "./phase26_native_client.mjs";
const root = path.resolve(import.meta.dirname, "..");
const scratch = path.join(root, ".tmp/phase-26/external-paths", randomUUID());
const client = new Phase26NativeClient(root, scratch, 9540);
client.binary = path.join(root, "src-tauri/target/release/candidates/phase-26-notebook-production/data-viewer.exe");
client.identifier = "com.denrew88.data-viewer";
const runFile = promisify(execFile);
const python = path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe");
const check = expect.configure({ timeout: 60_000 });
const report = { state: "running", binary: client.binary, cases: [] };
const digest = async (file) => createHash("sha256").update(await fs.readFile(file)).digest("hex");
async function manifest(file) {
  const { stdout } = await runFile(python, ["-c", "import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n i=z.getinfo('workspace.json');assert i.file_size<=16*1024**2\n print(json.dumps(json.loads(z.read(i)),ensure_ascii=True))", file], { windowsHide: true, timeout: 30_000 });
  return JSON.parse(stdout);
}
async function saveAs(destination, includeOriginals) {
  await client.page.getByRole("button", { name: "Notebook", exact: true }).click();
  await client.page.getByRole("menuitem", { name: "Save as", exact: true }).click();
  const dialog = client.page.getByRole("dialog", { name: "Save notebook options", exact: true });
  const originals = dialog.locator("input[aria-label^='Include ']");
  for (const checkbox of await originals.all()) await checkbox.setChecked(includeOriginals);
  await dialog.getByRole("button", { name: "Save notebook", exact: true }).click();
  await client.choose("save", destination, true);
  await check(client.page.getByText("Notebook saved.", { exact: true })).toBeVisible();
  return manifest(destination);
}
async function verifyOpened(file, label) {
  await client.launch([file]);
  await check(client.page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
  const notices = await client.page.locator(".notebook-diagnostics").allTextContents();
  assert(!notices.some((notice) => /source file is missing/i.test(notice)), JSON.stringify(notices));
  await client.page.getByRole("button", { name: "Data workspace", exact: true }).click();
  await check(client.page.getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab", { name: label, exact: true })).toBeVisible();
  await check(client.page.getByRole("grid", { name: "Data preview", exact: true })).toHaveAttribute("aria-rowcount", "48");
}
async function reconnectKnownExample() {
  const original = path.join(root, ".tmp/phase-26/native/external.dvnb");
  const destination = path.join(root, ".tmp/phase-26/native/external-reconnected.dvnb");
  assert.equal(await fs.stat(destination).then(() => true, () => false), false, "Do not replace an existing repaired copy");
  const originalHash = await digest(original), before = await manifest(original);
  const originals = path.join(root, ".tmp/phase-26/native/d7e16c05-cbd3-45c9-ae24-d0053fea838b");
  const moves = [{ label: "sales.csv", file: "sales-moved.csv", rows: 48 }, { label: "customers.csv", file: "customers-moved.csv", rows: 4 }];
  for (const move of moves) {
    const saved = before.sources.find((entry) => entry.label === move.label);
    assert(saved?.fingerprint?.sha256);
    assert.equal(await digest(path.join(originals, move.file)), saved.fingerprint.sha256);
  }
  await client.launch([original]);
  await check(client.page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
  for (const move of moves) {
    await client.page.getByRole("button", { name: "Notebook", exact: true }).click();
    await client.page.getByRole("menuitem", { name: "Notebook sources", exact: true }).click();
    const sources = client.page.getByRole("dialog", { name: "Notebook sources", exact: true });
    await sources.locator(".notebook-source-item").filter({ hasText: move.label }).getByRole("button", { name: "Locate file", exact: true }).click();
    await client.choose("source", path.join(originals, move.file), true);
    await check(client.page.getByRole("button", { name: "Notebook", exact: true })).toBeEnabled();
  }
  const after = await saveAs(destination, false);
  assert.equal(await digest(original), originalHash);
  for (const move of moves) {
    const saved = after.sources.find((entry) => entry.label === move.label);
    assert.equal(saved.id, before.sources.find((entry) => entry.label === move.label).id);
    assert.equal(saved.entry, null);
    assert.equal(await digest(saved.path), saved.fingerprint.sha256);
  }
  assert.deepEqual(after.state.sql.map((tab) => [tab.name, tab.sql, tab.bindings]), before.state.sql.map((tab) => [tab.name, tab.sql, tab.bindings]));
  assert.deepEqual(after.results.map((result) => [result.sql, result.rowCount]), before.results.map((result) => [result.sql, result.rowCount]));
  await client.stop();
  await verifyOpened(destination, "sales.csv");
  await client.page.getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab", { name: "customers.csv", exact: true }).click();
  await check(client.page.getByRole("grid", { name: "Data preview", exact: true })).toHaveAttribute("aria-rowcount", "4");
  assert.equal(await client.page.locator(".notebook-source-diagnostics").count(), 0);
  report.cases.push({ original, destination, originalPreserved: true, hashesMatched: true, sourceIdsAndAliasesPreserved: true, savedSqlAndDraftPreserved: true, sourceRows: [48, 4], coldRestoreVerified: true });
}
await fs.mkdir(scratch, { recursive: true });
try {
  report.sha256 = await digest(client.binary);
  assert(process.argv.length === 2 || process.argv[2] === "--reconnect-known-example");
  if (process.argv[2] === "--reconnect-known-example") await reconnectKnownExample();
  else for (const format of ["csv", "parquet"]) {
    const source = path.join(scratch, `원본 주문.${format}`);
    await fs.copyFile(path.join(root, `.tmp/phase-26/fixtures/orders.${format}`), source, 1);
    const originalHash = await digest(source), external = path.join(scratch, `외부 연결 ${format}.dvnb`);
    const record = { format, source, external, originalHash };
    report.cases.push(record);
    await client.launch([source]);
    await check(client.page.getByRole("grid", { name: "Data preview", exact: true })).toHaveAttribute("aria-rowcount", "48");
    record.savedSources = (await saveAs(external, false)).sources;
    assert(record.savedSources.every((entry) => entry.entry === null));
    await client.stop();
    await verifyOpened(external, path.basename(source));
    record.externalRestored = true;
    // Saving an embedded copy back to external-only must keep the durable hint.
    const embedded = path.join(scratch, `동봉 ${format}.dvnb`);
    await saveAs(embedded, true); await client.stop();
    await verifyOpened(embedded, path.basename(source));
    const externalAgain = path.join(scratch, `다시 외부 연결 ${format}.dvnb`);
    record.resavedSources = (await saveAs(externalAgain, false)).sources;
    await client.stop();
    await verifyOpened(externalAgain, path.basename(source));
    record.embeddedToExternalRestored = true;
    assert.equal(await digest(source), originalHash);
    await client.stop(); record.state = "pass";
  }
  report.state = "pass";
} catch (error) {
  report.state = "fail"; report.error = error.stack ?? String(error); process.exitCode = 1;
  try { report.body = (await client.page.locator("body").innerText()).slice(0, 20_000); await client.page.screenshot({ path: path.join(scratch, "failure.png") }); } catch {}
} finally {
  await client.stop(); report.launches = client.launches;
  await fs.writeFile(path.join(scratch, "results.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ state: report.state, report: path.join(scratch, "results.json"), error: report.error, cases: report.cases.map(({ format, externalRestored, embeddedToExternalRestored, destination, coldRestoreVerified }) => ({ format, externalRestored, embeddedToExternalRestored, destination, coldRestoreVerified })) }));
}
