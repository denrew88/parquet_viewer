// Apply only a known CSS proposal to the verified, already-owned UI preview.
// No source data, notebook state, application settings or unrelated window edits.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { chromium } from "@playwright/test";
import { Phase26NativeClient } from "./phase26_native_client.mjs";

const root = path.resolve(import.meta.dirname, "..");
const nativeFolder = path.join(root, ".tmp/phase-26/multi-notebook/tabs-style-native/2fd5b58b-5f09-4919-ada7-97b0dc61e654");
const original = JSON.parse(await fs.readFile(path.join(nativeFolder, "results.json"), "utf8"));
const output = path.join(root, ".tmp/phase-26/multi-notebook/ui-followup");
const binary = path.join(root, "src-tauri/target/release/candidates/phase-26-notebook-tabs/data-viewer.exe");
assert.equal(path.resolve(original.binary), binary);
assert.equal(original.state, "pass");
assert.equal(createHash("sha256").update(await fs.readFile(binary)).digest("hex"), original.sha256);
const client = new Phase26NativeClient(root, nativeFolder, 9561);
client.binary = binary;
client.owned = original.retainedOwnedProcess;
await client.memory(); // Refuse exited/reused PID or a different executable.
const browser = await chromium.connectOverCDP("http://127.0.0.1:9561");
try {
  const page = browser.contexts().flatMap((context) => context.pages()).find((tab) => tab.url().includes("tauri.localhost"));
  assert(page);
  const css = `.notebook-menu-host .notebook-menu-anchor > button {
  align-self: center; min-height: 27px; height: 27px; margin: 4px 6px;
  padding: 0 9px; border: 1px solid #bdc8cd; border-radius: 5px;
  background: #fff; color: #29434b; font-weight: 600; cursor: pointer;
}
.notebook-add {
  flex: 0 0 27px; align-self: center; width: 27px; height: 27px; margin: 0 6px;
  padding: 0; border: 1px solid #bdc8cd; border-radius: 5px; background: #fff;
}
.notebook-menu-host .notebook-menu-anchor > button:hover,
.notebook-menu-host .notebook-menu-anchor > button[aria-expanded="true"],
.notebook-add:hover { background: #eaf4f2; border-color: #7ea6a0; color: #225b55; }
.notebook-menu-host .notebook-menu-anchor > button:disabled,
.notebook-add:disabled { opacity: .55; cursor: default; }`;
  await page.evaluate((css) => {
    let element = document.getElementById("notebook-action-style-preview");
    if (!element) { element = document.createElement("style"); element.id = "notebook-action-style-preview"; document.head.append(element); }
    element.textContent = css;
  }, css);
  await fs.writeFile(path.join(output, "menu-action-proposal.css"), css + "\n");
  const picture = path.join(output, "menu-action-live-preview.png");
  await page.screenshot({ path: picture });
  console.log(JSON.stringify({ state: "pass", mode: "live CSS preview only; not final binary verification", screenshot: picture, owned: original.retainedOwnedProcess }));
} finally { await browser.close(); }
