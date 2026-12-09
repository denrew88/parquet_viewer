// Actual user CTE -> violin -> external-only save -> cold restore, on a copy.
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import { Phase26NativeClient } from "./phase26_native_client.mjs";
const root = path.resolve(import.meta.dirname, "..");
const scratch = path.join(root, ".tmp/phase-26/sum-violin", randomUUID());
const rejection = process.argv[2] === "--expect-rejection";
assert(process.argv.length === 2 || rejection);
const client = new Phase26NativeClient(root, scratch, 9542);
client.binary = path.join(root, `src-tauri/target/release/candidates/${rejection ? "phase-26-notebook-production" : "phase-26-notebook-production-sumfix"}/data-viewer.exe`);
client.identifier = "com.denrew88.data-viewer";
const check = expect.configure({ timeout: 120_000 });
const sql = `with order_info as (
select c.customer_id, c.customer_name, o.order_id, i.product_id, i.product_name,
  i.quantity
from customers c
join orders o on c.customer_id = o.customer_id
join order_items i on o.order_id = i.order_id
where 1=1
and o.ordered_at > timestamp '2026-06-01'
and i.quantity > 1
)
select o.customer_id, o.customer_name, sum(o.quantity) as total_quant
from order_info o
group by o.customer_id, o.customer_name
having total_quant > 10
order by total_quant desc
;`;
const original = path.join(root, ".tmp/phase-26/native/Untitled.dvnb");
const copy = path.join(scratch, "Untitled-working-copy.dvnb");
const destination = path.join(scratch, "Untitled-sum-violin.dvnb");
const sha = async (file) => createHash("sha256").update(await fs.readFile(file)).digest("hex");
const report = { state: "running", original, destination, rejection, sql, steps: [] };
const editor = () => client.page.getByRole("textbox", { name: "SQL editor", exact: true });
const resultGrid = () => client.page.getByRole("region", { name: "SQL workspace", exact: true }).getByRole("tabpanel", { name: "Results", exact: true }).getByRole("grid", { name: "Data preview", exact: true });
await fs.mkdir(scratch, { recursive: true });
try {
  report.originalHash = await sha(original); report.binaryHash = await sha(client.binary);
  await fs.copyFile(original, copy, 1);
  await client.launch([copy]);
  await check(client.page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
  await client.page.getByRole("button", { name: "SQL workspace", exact: true }).click();
  await editor().fill(sql);
  await client.page.getByRole("button", { name: "Run", exact: true }).click();
  await check(resultGrid()).toBeVisible();
  await check.poll(async () => Number(await resultGrid().getAttribute("aria-rowcount"))).toBeGreaterThan(0);
  report.resultRows = Number(await resultGrid().getAttribute("aria-rowcount"));
  report.firstCells = (await resultGrid().getByRole("gridcell").allTextContents()).slice(0, 9);
  report.steps.push("Exact supplied CTE executed on original Commerce sources");
  await client.page.getByRole("button", { name: "Send to chart", exact: true }).click();
  const add = client.page.getByRole("dialog", { name: "Add chart to sheet", exact: true });
  await add.getByRole("combobox", { name: "Destination sheet", exact: true }).selectOption("new");
  await add.getByRole("button", { name: "Add chart", exact: true }).click();
  const charts = client.page.getByRole("region", { name: "Charts workspace", exact: true });
  await charts.getByRole("combobox", { name: "Chart type", exact: true }).selectOption("violin");
  await charts.getByRole("combobox", { name: "Group", exact: true }).selectOption("r1");
  await charts.getByRole("combobox", { name: "Value", exact: true }).selectOption("r2");
  await check(charts.getByRole("article")).toHaveAttribute("data-state", "ready");
  report.steps.push("Violin rendered with customer_name / total_quant");
  await client.page.getByRole("button", { name: "Notebook", exact: true }).click();
  await client.page.getByRole("menuitem", { name: "Save as", exact: true }).click();
  const options = client.page.getByRole("dialog", { name: "Save notebook options", exact: true });
  for (const input of await options.locator("input[aria-label^='Include ']").all()) await input.uncheck();
  await options.getByRole("checkbox", { name: "Include last successful SQL results", exact: true }).check();
  await options.getByRole("button", { name: "Save notebook", exact: true }).click();
  await client.choose("save", destination, true);
  if (rejection) {
    await check(client.page.getByRole("alert")).toContainText("Notebook snapshot declared type differs from its native data.");
    assert.equal(await fs.stat(destination).then(() => true, () => false), false);
    report.steps.push("Original mismatch reproduced; failed save did not publish a partial target");
  } else {
    await check(client.page.getByText("Notebook saved.", { exact: true })).toBeVisible();
    report.steps.push("External-only .dvnb saved with actual SQL result and violin");
    await client.stop(); await client.launch([destination]);
    await check(client.page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
    await check(client.page.getByRole("article")).toHaveAttribute("data-state", "ready");
    await client.page.getByRole("button", { name: "SQL workspace", exact: true }).click();
    await check(resultGrid()).toHaveAttribute("aria-rowcount", String(report.resultRows));
    assert.deepEqual((await resultGrid().getByRole("gridcell").allTextContents()).slice(0, 9), report.firstCells);
    const restoredSql = await editor().evaluate((node) => [...node.querySelectorAll(":scope > .cm-line")].map((line) => line.textContent ?? "").join("\n"));
    assert.equal(restoredSql, sql);
    await client.page.getByRole("button", { name: "Notebook", exact: true }).click();
    await client.page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await check(client.page.getByText("Notebook saved.", { exact: true })).toBeVisible();
    report.steps.push("Cold result/violin/editor restore and second save succeeded without SQL rerun");
  }
  assert.equal(await sha(original), report.originalHash);
  report.state = "pass";
} catch (error) {
  report.state = "fail"; report.error = error.stack ?? String(error); process.exitCode = 1;
  try { report.body = (await client.page.locator("body").innerText()).slice(0, 16_000); await client.page.screenshot({ path: path.join(scratch, "failure.png") }); } catch {}
} finally {
  await client.stop(); await fs.writeFile(path.join(scratch, "results.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ state: report.state, report: path.join(scratch, "results.json"), resultRows: report.resultRows, steps: report.steps, error: report.error, destination }));
}
