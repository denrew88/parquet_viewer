// End only the exact acceptance process recorded by the owned scale harness.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { Phase26NativeClient } from "./phase26_native_client.mjs";
const root = path.resolve(import.meta.dirname, "..");
const file = path.join(root, ".tmp/phase-26/scale/native-results.json");
assert((await fs.stat(file)).size <= 64 * 1024 * 1024);
const report = JSON.parse(await fs.readFile(file, "utf8"));
const client = new Phase26NativeClient(root, path.join(root, ".tmp/phase-26/scale"));
assert.equal(report.binary.path, client.binary);
const owners = report.measurements.at(-1).baselineProcesses.filter((item) => item.role === "candidate");
assert.equal(owners.length, 1);
client.owned = owners[0];
await client.stop();
console.log("Stopped only the recorded acceptance PID after path and birth-time verification.");
