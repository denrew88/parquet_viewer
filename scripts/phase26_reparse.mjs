// Fixed local-only Windows junction acceptance. Root registers dev-check tasks.
// Preparation is not a native PASS; --native uses only the isolated draft EXE.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { Phase26NativeClient } from "./phase26_native_client.mjs";

const root = path.resolve(import.meta.dirname, "..");
const bound = path.join(root, ".tmp/phase-26/reparse");
const execute = promisify(execFile);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
function owned(candidate) {
  const relative = path.relative(bound, path.resolve(candidate));
  assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative), "Fixture path escaped its bound");
  return path.resolve(candidate);
}
export async function prepareReparseFixture() {
  assert.equal(process.platform, "win32", "Real Windows junction evidence requires Windows");
  await fs.mkdir(bound, { recursive: true });
  const run = owned(path.join(bound, randomUUID()));
  await fs.mkdir(run); // Exclusive new UUID directory, never reuse another fixture.
  const target = owned(path.join(run, "target"));
  const link = owned(path.join(run, "link"));
  await fs.mkdir(target);
  const poison = Buffer.from([0xff, 0xfe, 0, 0x22, 0x0a]);
  await fs.writeFile(path.join(target, "poison.csv"), poison, { flag: "wx" });
  await fs.writeFile(path.join(target, "existing.dvnb"), "OWNED EXISTING TARGET MUST SURVIVE\n", { flag: "wx" });
  let linked = false;
  try {
    await fs.symlink(target, link, "junction"); // No Developer Mode needed for a directory junction.
    linked = true;
    assert((await fs.lstat(link)).isSymbolicLink(), "Expected a real junction/reparse point");
    assert.equal((await fs.realpath(link)).toLowerCase(), (await fs.realpath(target)).toLowerCase());
    const archive = path.join(run, "source-junction.dvnb");
    const { stdout } = await execute("C:/ProgramData/miniforge3/python.exe", [path.join(root, "fixtures/phase-26/reparse_archive.py"), archive], { windowsHide: true, timeout: 30_000 });
    const patched = JSON.parse(stdout);
    assert.equal(path.resolve(patched.archive), archive);
    return { run, target, link, archive, poisonSha256: digest(poison), patched, cleanup: "rmdir verified own junction only; target and all evidence retained" };
  } catch (error) {
    if (linked) await unlinkOwnJunction({ run, target, link });
    throw error; // Permission failure is BLOCKED for Root, never an approval request here.
  }
}
export async function unlinkOwnJunction(fixture) {
  const link = owned(fixture.link), target = owned(fixture.target);
  assert.equal(path.dirname(link), owned(fixture.run));
  assert.equal(path.dirname(target), owned(fixture.run));
  const metadata = await fs.lstat(link);
  assert(metadata.isSymbolicLink(), "Cleanup refused a replaced non-link");
  assert.equal((await fs.realpath(link)).toLowerCase(), (await fs.realpath(target)).toLowerCase(), "Cleanup refused a replaced target");
  // On Windows rmdir on a verified directory junction removes the junction only.
  // Never recursive; no enumeration or deletion through the link.
  await fs.rmdir(link);
  assert((await fs.stat(target)).isDirectory(), "Target directory must remain");
}
async function expectedReparse(client, command, args) {
  let rejection;
  try { await client.invoke(command, args); } catch (error) { rejection = String(error); }
  assert(rejection, `${command} unexpectedly accepted the junction`);
  assert.match(rejection, /reparse points/i, "Must reject at path validation, not a later parsing, grant or capture failure");
  return rejection;
}
export async function verifyReparseIpc(client, fixture, preserved) {
  // `preserved` supplies a valid capture and an actual currently published source/result.
  assert(preserved.captureId && preserved.assertCurrent, "Caller must provide live baseline and capture");
  const beforeNames = (await fs.readdir(fixture.target)).sort();
  const before = Object.fromEntries(await Promise.all(beforeNames.map(async (name) => [name, digest(await fs.readFile(path.join(fixture.target, name)))])));
  await preserved.assertCurrent();
  const authorized = await client.choose("open", fixture.archive);
  const checks = [{ kind: "manifest-source-junction", error: await expectedReparse(client, "notebook_open", { operationId: `reparse-open-${randomUUID()}`, path: authorized }) }];
  await preserved.assertCurrent();
  for (const name of ["existing.dvnb", "new.dvnb"]) {
    const destination = path.join(fixture.link, name);
    checks.push({ kind: `destination-${name}`, error: await expectedReparse(client, "notebook_write", { request: { operationId: `reparse-write-${randomUUID()}`, captureId: preserved.captureId, target: { path: destination, expected: null } } }) });
    await preserved.assertCurrent();
  }
  assert.deepEqual((await fs.readdir(fixture.target)).sort(), beforeNames, "No destination lock/stage/new file may be created");
  for (const [name, sha] of Object.entries(before)) assert.equal(digest(await fs.readFile(path.join(fixture.target, name))), sha, `Target changed: ${name}`);
  return { checks, preservedTargets: before, baselinePreserved: true, noNewTargetFiles: true,
    evidenceLimit: "Exact early reparse error plus code-order review proves guard route; this does not claim OS file-read tracing or a TOCTOU-race proof." };
}
async function main() {
  const mode = process.argv[2] ?? "--prepare";
  assert(["--prepare", "--native"].includes(mode), "Use a fixed prepare/native task");
  const fixture = await prepareReparseFixture();
  const report = { mode, testId: "T-P26-024", state: "prepared-only", startedAt: new Date().toISOString(), fixture };
  let client, capture;
  try {
    if (mode === "--native") {
      client = new Phase26NativeClient(root, path.join(fixture.run, "webview"), 9537);
      await client.launch();
      const good = await client.choose("open", path.join(root, ".tmp/phase-26/native/매출분석.dvnb"));
      const opened = await client.invoke("notebook_open", { operationId: `reparse-baseline-${randomUUID()}`, path: good });
      await client.invoke("notebook_commit_open", { stageId: opened.stageId });
      await client.invoke("notebook_release_stage", { stageId: opened.stageId });
      const operationId = `reparse-capture-${randomUUID()}`;
      capture = await client.invoke("notebook_begin_capture", { request: { operationId, revision: 1, workspace: opened.workspace, runtime: opened.runtime, options: { includeSourceIds: [], includeLastResults: true } } });
      await client.page.getByRole("button", { name: "SQL workspace", exact: true }).click();
      const editor = client.page.locator(".cm-content[contenteditable=true]").first();
      const sentinel = "SELECT 'reparse-preserve-current-editor' AS marker;";
      await editor.fill(sentinel);
      const sql = opened.runtime.results[0];
      assert(sql, "Baseline must publish a real SQL result");
      const saved = opened.results.find((result) => result.resultId === sql.resultId);
      assert(saved, "The baseline open response must describe this saved result");
      assert.equal(saved.status.state, "complete");
      const pageRequest = { runId: sql.runId, resultId: sql.runtimeResultId, offset: 0, limit: 4, columns: sql.columnIds };
      // Imported saved results have a live result owner but are not execution-queue
      // jobs. Read the real raw typed page rather than querying live job status.
      const originalPage = await client.invoke("read_sql_query_page", { request: pageRequest });
      assert.equal(originalPage.totalRows, saved.status.rowCount);
      assert(originalPage.rows.length > 0, "Published saved result must be readable before the attempted open");
      assert.deepEqual(originalPage.columns, sql.columnIds);
      const assertCurrent = async () => {
        assert.equal(await editor.innerText(), sentinel);
        const currentPage = await client.invoke("read_sql_query_page", { request: pageRequest });
        assert.deepEqual(currentPage, originalPage, "Existing result identity, raw typed values, order and row count must survive rejected operations");
      };
      report.actualIpc = await verifyReparseIpc(client, fixture, { captureId: capture.captureId, assertCurrent });
      report.baselineResult = { resultId: sql.resultId, runtimeResultId: sql.runtimeResultId, rowCount: originalPage.totalRows, comparedRows: originalPage.rows.length, comparedColumns: originalPage.columns.length, comparison: "Exact raw DataPage equality before/after every rejected open/write; no live-job status lookup" };
      report.state = "pass";
    }
  } catch (error) { report.state = "fail"; report.error = error.stack ?? String(error); process.exitCode = 1; }
  finally {
    if (capture && client) await client.invoke("notebook_release_capture", { captureId: capture.captureId }).catch((error) => { report.releaseError = String(error); process.exitCode = 1; });
    await client?.stop();
    try { await unlinkOwnJunction(fixture); report.linkRemovedOnly = true; }
    catch (error) { report.cleanupError = String(error); process.exitCode = 1; }
    await fs.writeFile(path.join(fixture.run, "results.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
    console.log(JSON.stringify(report));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
