// Read-only diagnostics for the currently owned contract-test WebView.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "@playwright/test";
const browser = await chromium.connectOverCDP("http://127.0.0.1:9538", { timeout: 5000 });
try {
  const page = browser.contexts().flatMap((context) => context.pages()).find((item) => item.url().includes("tauri.localhost"));
  assert(page);
  assert.equal(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("plugin:app|identifier")), "com.denrew88.data-viewer-phase26-acceptance");
  const body = await page.locator("body").innerText();
  await fs.writeFile(".tmp/phase-26/contract/current-probe.txt", body);
  await page.screenshot({ path: ".tmp/phase-26/contract/current-probe.png" });
  console.log(body);
} finally { await browser.close(); }
