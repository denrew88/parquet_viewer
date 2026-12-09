// Real native exports for human-notebook acceptance, never overwrite old ZIPs.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import { Phase26NativeClient, poll } from "./phase26_native_client.mjs";

const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, ".tmp/phase-26/human-notebook/native");
const scratch = path.join(output, randomUUID());
const client = new Phase26NativeClient(root, path.join(scratch, "webview"), 9545);
client.binary = path.join(root, "src-tauri/target/release/candidates/phase-26-notebook-human/data-viewer.exe");
client.identifier = "com.denrew88.data-viewer";
const check = expect.configure({ timeout: 120_000 });
const examples = [
  { name: "composite", seed: path.join(root, ".tmp/phase-26/native/매출분석.dvnb"), sheet: "Analysis", kinds: ["scatter", "line", "histogram", "box", "violin", "bar"], rows: 48 },
  { name: "user-sum-violin", seed: path.join(root, ".tmp/phase-26/native/Untitled-sum-violin-fixed.dvnb"), kinds: ["violin"], rows: 11033 },
];
const report = { state: "running", startedAt: new Date().toISOString(), binary: client.binary, checks: [], exports: [] };
const sha = async (file) => createHash("sha256").update(await fs.readFile(file)).digest("hex");
async function checkpoint() { await fs.writeFile(path.join(scratch, "results.json"), JSON.stringify(report, null, 2) + "\n"); }
async function exported(example, mode) {
  const file = path.join(scratch, `${example.name}-${mode}.zip`);
  await client.page.getByRole("button", { name: "Notebook", exact: true }).click();
  await client.page.getByRole("menuitem", { name: "Export Jupyter notebook", exact: true }).click();
  const dialog = client.page.getByRole("dialog", { name: "Export Jupyter notebook", exact: true });
  if (example.sheet) await dialog.getByRole("combobox", { name: "Export sheet", exact: true }).selectOption({ label: example.sheet });
  else {
    // The user-created sheet name is deliberately not guessed. The current
    // selected chart sheet comes from the actual reopened notebook.
    const selected = await dialog.getByRole("combobox", { name: "Export sheet", exact: true }).inputValue();
    assert(selected, "The user notebook must offer its actual selected sheet");
  }
  await dialog.getByRole("combobox", { name: "Notebook analysis mode", exact: true }).selectOption(mode);
  const sql = dialog.getByRole("checkbox", { name: "Include executed SQL", exact: true });
  if (!await sql.isChecked()) await sql.check();
  await dialog.getByRole("checkbox", { name: "Include point labels", exact: true }).check();
  await dialog.getByRole("checkbox", { name: "Include original source paths", exact: true }).uncheck();
  await dialog.getByRole("button", { name: "Export analysis", exact: true }).click();
  await client.choose("jupyter", file, true);
  await poll(() => fs.stat(file).then((value) => value.size, () => 0), (size) => size > 0);
  await check(client.page.getByText("Analysis exported.", { exact: true })).toBeVisible();
  const item = { example: example.name, mode, zip: file, bytes: (await fs.stat(file)).size, sha256: await sha(file), seed: example.seed, expectedKinds: example.kinds, expectedRows: example.rows, method: "Actual reopened native UI and owned Windows destination picker" };
  report.exports.push(item); await checkpoint(); return item;
}
await fs.mkdir(scratch, { recursive: true });
await fs.writeFile(path.join(output, "index.json"), JSON.stringify({ state: "running", report: path.join(scratch, "results.json") }, null, 2) + "\n");
try {
  report.executableSha256 = await sha(client.binary);
  for (const example of examples) {
    const before = await sha(example.seed);
    await client.launch([example.seed]);
    await check(client.page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
    await client.page.getByRole("button", { name: "Charts workspace", exact: true }).click();
    const articles = client.page.getByRole("article");
    assert(await articles.count() >= example.kinds.length);
    for (const article of await articles.all()) { await article.scrollIntoViewIfNeeded(); await check(article).toHaveAttribute("data-state", "ready"); }
    for (const mode of ["currentResults", "rerunSources"]) await exported(example, mode);
    assert.equal(await sha(example.seed), before, "Export must not rewrite the original notebook");
    report.checks.push({ example: example.name, state: "pass", sourceSha256: before, twoModes: true });
    await client.stop(); await checkpoint();
  }
  report.state = "pass";
} catch (error) {
  report.state = error.code === "ENOENT" ? "blocked" : "fail"; report.error = error.stack ?? String(error); process.exitCode = 1;
  try { report.body = (await client.page.locator("body").innerText()).slice(0, 24_000); await client.page.screenshot({ path: path.join(scratch, "failure.png") }); } catch { /* Keep the first failure. */ }
} finally {
  await client.stop().catch((error) => { report.cleanupError = String(error); report.state = "fail"; process.exitCode = 1; });
  report.launches = client.launches; report.dialogs = client.dialogs; report.finishedAt = new Date().toISOString(); await checkpoint();
  // Publish acceptance only after owned process cleanup also succeeded.
  await fs.writeFile(path.join(output, "index.json"), JSON.stringify({ state: report.state, report: path.join(scratch, "results.json"), exports: report.exports }, null, 2) + "\n");
  console.log(JSON.stringify({ state: report.state, report: path.join(scratch, "results.json"), exports: report.exports }));
}
