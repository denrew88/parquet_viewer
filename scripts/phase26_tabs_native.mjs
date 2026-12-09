// Bounded real WebView typography check; preserves earlier manual-drop process.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { expect } from "@playwright/test";
import { Phase26NativeClient } from "./phase26_native_client.mjs";

const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, ".tmp/phase-26/multi-notebook/tabs-style-native", randomUUID());
await fs.mkdir(output, { recursive: true });
const finalUi = process.argv[2] === "final";
const client = new Phase26NativeClient(root, output, finalUi ? 9562 : 9561);
client.binary = path.join(root, `src-tauri/target/release/candidates/${finalUi ? "phase-26-notebook-ui" : "phase-26-notebook-tabs"}/data-viewer.exe`);
client.identifier = "com.denrew88.data-viewer";
const report = { state: "running", binary: client.binary };
const preview = JSON.parse(await fs.readFile(path.join(root, ".tmp/phase-26/multi-notebook/preview/index.json"), "utf8"));
const keepOpen = process.argv[2] === "show";
assert(process.argv.length === (keepOpen || finalUi ? 3 : 2));
try {
  report.sha256 = createHash("sha256").update(await fs.readFile(client.binary)).digest("hex");
  for (const book of preview.books) assert.equal(createHash("sha256").update(await fs.readFile(book.path)).digest("hex"), book.sha256, "Preview edited since generation; preserve it and create a fresh separate fixture.");
  await client.launch();
  const page = client.page;
  const tabs = page.getByRole("tablist", { name: "Notebooks", exact: true });
  const topMenu = page.getByRole("navigation", { name: "Notebook controls", exact: true }).getByRole("button", { name: "Notebook", exact: true });
  await expect(topMenu).toBeVisible();
  if (finalUi) {
    report.actionButtons = await page.locator(".notebook-menu-host .notebook-menu-anchor > button, .notebook-add").evaluateAll((buttons) => buttons.map((button) => {
      const style = getComputedStyle(button);
      return { height: button.getBoundingClientRect().height, border: Number.parseFloat(style.borderTopWidth), radius: Number.parseFloat(style.borderTopLeftRadius) };
    }));
    assert.equal(report.actionButtons.length, 2);
    report.actionButtons.forEach((button) => { assert(button.height >= 24 && button.height <= 30); assert(button.border >= 1 && button.radius > 0); });
  }
  await expect(page.locator(".app-toolbar").getByRole("button", { name: "Notebook", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "New notebook tab", exact: true }).click();
  await expect(tabs.getByRole("tab")).toHaveCount(2);
  await page.getByRole("button", { name: "SQL workspace", exact: true }).click();
  await page.getByRole("textbox", { name: "SQL editor", exact: true }).fill("SELECT 'Typography check' AS label;");
  await expect(tabs.getByRole("tab", { selected: true })).toHaveAttribute("data-dirty", "true");
  await tabs.getByRole("tab", { selected: true }).click();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.getByRole("tab").first()).toHaveAttribute("aria-selected", "true");
  report.geometry = await page.evaluate(() => ({
    viewport: { width: innerWidth, height: innerHeight },
    height: document.querySelector(".notebook-tabs-bar").getBoundingClientRect().height,
    tabs: [...document.querySelectorAll(".notebook-tab-item > [role='tab']")].map((tab) => {
      const style = getComputedStyle(tab);
      return { size: style.fontSize, lineHeight: style.lineHeight, family: style.fontFamily, weight: style.fontWeight, selected: tab.getAttribute("aria-selected"), height: tab.getBoundingClientRect().height };
    }),
    rootFont: getComputedStyle(document.documentElement).fontFamily,
    dirtySize: getComputedStyle(document.querySelector(".notebook-tab-item span[aria-hidden='true']")).fontSize,
  }));
  assert.equal(report.geometry.height, 36);
  for (const tab of report.geometry.tabs) {
    assert.equal(tab.size, "12px"); assert.equal(tab.lineHeight, "16px");
    assert.equal(tab.family, report.geometry.rootFont);
    assert.equal(tab.weight, tab.selected === "true" ? "600" : "400");
    assert(tab.height >= 28);
  }
  assert.equal(report.geometry.dirtySize, "8px");
  report.screenshot = path.join(output, "notebook-tabs.png");
  await page.screenshot({ path: report.screenshot });
  // Exercise Cancel with a dirty book, then retire only this harness's empty books.
  const names = await tabs.getByRole("tab").evaluateAll((items) => items.map((item) => item.getAttribute("aria-label").replace(/ · Unsaved changes$/u, "")));
  await page.getByRole("button", { name: `Close notebook ${names[1]}`, exact: true }).click();
  const guard = page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true });
  await expect(guard).toBeVisible(); await guard.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(tabs.getByRole("tab")).toHaveCount(2);
  await page.getByRole("button", { name: `Close notebook ${names[1]}`, exact: true }).click();
  await guard.getByRole("button", { name: "Discard changes", exact: true }).click();
  // Real top-menu actions use the same owned native picker as the original proofs.
  for (const book of preview.books) {
    await topMenu.click();
    const menu = page.getByRole("menu", { name: "Notebook", exact: true });
    await expect(menu).toBeVisible();
    assert(await menu.getByRole("menuitem").evaluateAll((items) => items.every((item) => {
      const box = item.getBoundingClientRect();
      return item.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })));
    await menu.getByRole("menuitem", { name: "Open notebook", exact: true }).click();
    await client.choose("open", book.path, true);
    await expect(page.locator(".notebook-runtime:not([hidden])").getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: `Close notebook ${names[0]}`, exact: true }).click();
  await expect(tabs.getByRole("tab")).toHaveCount(2);
  const workspace = (name) => page.getByRole("button", { name: `${name} workspace`, exact: true });
  const buttonNames = ["Data workspace", "SQL workspace", "Charts workspace", "Files", "Settings", "Open file"];
  const positions = () => Promise.all(buttonNames.map(async (name) => ({ name, ...(await page.getByRole("button", { name, exact: true }).boundingBox()) })));
  await workspace("Charts").click();
  const baseline = await positions();
  for (const name of ["SQL", "Charts", "Data", "Charts"]) {
    await workspace(name).click();
    const status = page.locator(".notebook-runtime:not([hidden])").getByLabel("Notebook status", { exact: true });
    if (name === "Charts") await expect(status).not.toContainText("Unsaved changes");
    else await expect(status).toContainText("Unsaved changes");
    const current = await positions();
    current.forEach((box, index) => assert(Math.abs(box.x - baseline[index].x) <= 1, `${box.name} moved after ${name}`));
  }
  report.toolbar = baseline;
  await expect(page.locator(".notebook-runtime:not([hidden])").getByText("Revenue comparison", { exact: true }).first()).toBeVisible();
  assert(!(await page.locator("body").innerText()).includes("__MN_INJECTED__"));
  await topMenu.click();
  report.menuScreenshot = path.join(output, "top-notebook-menu.png");
  await page.screenshot({ path: report.menuScreenshot });
  await page.keyboard.press("Escape"); await expect(topMenu).toBeFocused();
  report.previewScreenshot = path.join(output, "clean-sales-preview.png");
  await page.screenshot({ path: report.previewScreenshot });
  for (const book of preview.books) assert.equal(createHash("sha256").update(await fs.readFile(book.path)).digest("hex"), book.sha256);
  report.state = "pass";
} catch (error) { report.state = "fail"; report.error = error.stack ?? String(error); process.exitCode = 1; }
finally {
  if (keepOpen && report.state === "pass") {
    report.retainedOwnedProcess = client.owned;
    await client.browser.close(); client.browser = null; client.owned = null;
  } else await client.stop();
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ state: report.state, report: path.join(output, "results.json"), screenshot: report.screenshot, error: report.error }));
}
