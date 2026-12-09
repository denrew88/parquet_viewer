// Observe the real SQL worker's declared and native Arrow aggregate types.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Phase26NativeClient, poll, powershell } from "./phase26_native_client.mjs";
import { operateOwnedSaveDialog } from "./native_owned_save_dialog.mjs";
const root = path.resolve(import.meta.dirname, "..");
const scratch = path.join(root, ".tmp/phase-26/sum-snapshot", randomUUID());
await fs.mkdir(scratch, { recursive: true });
const client = new Phase26NativeClient(root, scratch, 9541);
client.binary = path.join(root, "src-tauri/target/release/candidates/phase-26-notebook-production/data-viewer.exe");
client.identifier = "com.denrew88.data-viewer";
const runFile = promisify(execFile);
const report = { state: "running", cases: [] };
try {
  await client.launch();
  const input = await client.invoke("open_data_file", { path: path.join(root, ".tmp/phase-26/fixtures/orders.parquet") });
  for (const sql of ["SELECT SUM(quantity) AS total_quant FROM items", "SELECT SUM(CAST(quantity AS UBIGINT)) AS total_quant FROM items"]) {
    const runId = `sum-${randomUUID()}`;
    await client.invoke("start_sql_query", { request: { runId, sql, action: "execute", tables: [{ documentId: input.documentId, sessionId: input.sessionId, alias: "items", columnMode: "name" }] } });
    const status = await poll(() => client.invoke("get_sql_query_status", { runId }), (value) => ["complete", "failed", "cancelled"].includes(value.state));
    assert.equal(status.state, "complete", JSON.stringify(status.error));
    const page = await client.invoke("read_sql_query_page", { request: { runId, resultId: status.resultId, offset: 0, limit: 2, columns: status.columns.map((column) => column.id) } });
    const destination = path.join(scratch, `${report.cases.length}.parquet`);
    const pending = client.invoke("export_sql_result", { request: { runId, resultId: status.resultId, format: "parquet" } });
    await operateOwnedSaveDialog(powershell, { pid: client.owned.pid, title: "Export SQL result as Parquet", kind: "save", destination });
    assert.equal(await pending, true);
    const { stdout } = await runFile(path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), ["-c", "import json,sys,pyarrow.parquet as p\nt=p.read_table(sys.argv[1]);print(json.dumps({'types':[str(f.type) for f in t.schema],'values':[[str(v) for v in c.to_pylist()] for c in t.columns]}))", destination], { windowsHide: true, timeout: 30_000 });
    report.cases.push({ sql, columns: status.columns, page, native: JSON.parse(stdout) });
    await client.invoke("release_sql_result", { runId, resultId: status.resultId });
  }
  report.state = "pass";
} catch (error) { report.state = "fail"; report.error = error.stack ?? String(error); process.exitCode = 1; }
finally { await client.stop(); await fs.writeFile(path.join(scratch, "results.json"), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ ...report, report: path.join(scratch, "results.json") })); }
