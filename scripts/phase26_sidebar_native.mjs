// Actual owned Tauri proof; never attaches to or closes older user previews.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { Phase26NativeClient } from "./phase26_native_client.mjs";

const root = path.resolve(import.meta.dirname, "..");
const actionsFixed = process.argv.includes("--actions-fixed");
const actions = actionsFixed || process.argv.includes("--actions");
const bound = path.join(root, ".tmp/phase-26/multi-notebook", actions ? "sidebar-actions" : "sidebar");
const output = path.join(bound, "native", randomUUID());
await fs.mkdir(output, { recursive: true });
const final = actions || process.argv.includes("--final");
const client = new Phase26NativeClient(root, output, actionsFixed ? 9573 : actions ? 9572 : final ? 9571 : 9570);
client.binary = path.join(root, "src-tauri/target/release/candidates", actionsFixed ? "phase-26-workspace-actions-fixed" : actions ? "phase-26-workspace-actions" : final ? "phase-26-notebook-sidebar-final" : "phase-26-notebook-sidebar", "data-viewer.exe");
client.identifier = "com.denrew88.data-viewer";
client.readyButtonName = "New notebook";
const preview = JSON.parse(await fs.readFile(path.join(root, ".tmp/phase-26/multi-notebook/preview/index.json"), "utf8"));
const sha = async (filename) => createHash("sha256").update(await fs.readFile(filename)).digest("hex");
const report = { state: "running", binary: client.binary, checks: [], screenshots: [] };
const saveReport = () => fs.writeFile(path.join(output, "results.json"), JSON.stringify(report, null, 2));
async function check(name, run) { const start = Date.now(); try { const data = await run(); report.checks.push({ name, state: "pass", elapsedMs: Date.now() - start, ...data }); } catch (error) { report.checks.push({ name, state: "fail", error: error.stack ?? String(error) }); throw error; } finally { await saveReport(); } }
let retain = false;
try {
  report.sha256 = await sha(client.binary);
  for (const book of preview.books) assert.equal(await sha(book.path), book.sha256, "Readable copy was edited; preserve it and generate another separate fixture.");
  await client.launch();
  const page = client.page;
  const sidebar = page.getByTestId("notebook-sidebar");
  const tabs = page.getByRole("tablist", { name: "Notebooks", exact: true });
  const active = () => page.locator(".notebook-runtime:not([hidden])");
  const menu = () => page.getByRole("menu", { name: "Notebook", exact: true });
  const currentName = async () => (await tabs.getByRole("tab", { selected: true }).getAttribute("aria-label")).replace(/ · Unsaved changes$/u, "");
  const expand = async () => { if (await sidebar.getAttribute("data-layout") === "rail") await page.getByRole("button", { name: "Expand notebook sidebar", exact: true }).click(); };
  const bookTab = (name) => tabs.getByRole("tab").filter({ hasText: name });
  const rowFor = async (name) => page.locator(`[data-notebook-row="${await bookTab(name).getAttribute("data-notebook-id")}"]`);
  const options = async (name) => {
    if (await menu().count()) await page.keyboard.press("Escape");
    await expand();
    await (await rowFor(name)).getByRole("button", { name: `Notebook options ${name}`, exact: true }).click();
    await expect(bookTab(name)).toHaveAttribute("aria-selected", "true");
    await expect(menu()).toBeVisible();
  };
  const workspace = async (name) => active().getByRole("button", { name: `${name} workspace`, exact: true }).click();
  const editor = () => active().getByRole("textbox", { name: "SQL editor", exact: true });
  const editorText = () => editor().evaluate((element) => {
    if (element.querySelector(".cm-gap")) throw Error("Native acceptance SQL is intentionally small.");
    return [...element.querySelectorAll(":scope > .cm-line")].map((line) => line.textContent ?? "").join("\n");
  });
  const picture = async (name) => { const filename = path.join(output, `${name}.png`); await page.screenshot({ path: filename }); report.screenshots.push(filename); };
  const initial = await currentName();
  if (final) await check("SB03 real menu-open CtrlS options Cancel restores connected row focus", async () => {
    await options(initial); await page.keyboard.press("Control+s");
    await expect(menu()).toHaveCount(0);
    const dialog = page.getByRole("dialog", { name: "Save notebook options", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect((await rowFor(initial)).getByRole("button", { name: `Notebook options ${initial}`, exact: true })).toBeFocused();
    return { current: await currentName() };
  });
  await check("SB01 vertical global navigator and real Open notebook pickers", async () => {
    await expect(tabs).toHaveAttribute("aria-orientation", "vertical");
    await expect(page.locator(".notebook-tabs-bar")).toHaveCount(0);
    for (const book of preview.books) {
      await expand(); await sidebar.getByRole("button", { name: "Open notebook", exact: true }).click();
      await client.choose("open", book.path, true);
      const openedTab = bookTab(path.basename(book.path));
      await expect(openedTab).toHaveAttribute("aria-selected", "true");
      const panelId = await openedTab.getAttribute("aria-controls");
      assert(panelId);
      const openedRuntime = page.locator(`[id="${panelId}"]`);
      await expect(openedRuntime.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true })).toBeVisible();
      await expect(openedRuntime).toHaveAttribute("data-busy", "false");
      await expect(active()).toHaveAttribute("id", panelId);
      await expect(openedTab).toHaveAttribute("aria-selected", "true");
    }
    if (actions) {
      await bookTab(initial).click({ button: "right" });
      await expect(bookTab(initial)).toHaveAttribute("aria-selected", "true");
      await expect(menu().getByRole("menuitem")).toHaveCount(6);
      await page.keyboard.press("Escape"); await expect(bookTab(initial)).toBeFocused();
      await (await rowFor(initial)).getByRole("button", { name: `Close notebook ${initial}`, exact: true }).click();
    } else {
      await options(initial); await menu().getByRole("menuitem", { name: "Close notebook", exact: true }).click();
    }
    await expect(tabs.getByRole("tab")).toHaveCount(2);
    return { books: await tabs.getByRole("tab").allTextContents(), viewport: await page.evaluate(() => ({ width: innerWidth, height: innerHeight })) };
  });
  const a = path.basename(preview.books[0].path), b = path.basename(preview.books[1].path);
  await bookTab(b).click(); await workspace("Charts");
  await check("SB04 host-only fold and resize preserve clean work", async () => {
    const before = await sidebar.boundingBox();
    if (await sidebar.getAttribute("data-layout") === "docked") {
      assert.equal(before.width, 220);
      const separator = page.getByRole("separator", { name: "Resize notebook sidebar", exact: true });
      await separator.focus(); await page.keyboard.press("Home"); await expect(separator).toHaveAttribute("aria-valuenow", "160");
      await page.keyboard.press("End"); await expect(separator).toHaveAttribute("aria-valuenow", "320");
      await separator.dblclick(); await expect(separator).toHaveAttribute("aria-valuenow", "220");
      await expect(active()).toHaveAttribute("data-dirty", "false");
      await page.getByRole("button", { name: "Collapse notebook sidebar", exact: true }).click();
    }
    await expect(sidebar).toHaveAttribute("data-layout", "rail");
    assert.equal((await sidebar.boundingBox()).width, 40);
    if (actions) {
      await page.evaluate(() => {
        const entries = [];
        Reflect.set(window, "__notebookActionJournal", entries);
        const record = (kind, target) => {
          const row = document.querySelector('[role="tablist"][aria-label="Notebooks"] [aria-selected="true"]');
          const element = target instanceof Element ? target : null;
          entries.push({ t: performance.now(), kind,
            target: element ? { tag: element.tagName, id: element.id, class: element.getAttribute("class"), role: element.getAttribute("role"), owner: element.closest("[data-runtime-id]")?.getAttribute("data-runtime-id"), top: element.scrollTop, left: element.scrollLeft } : String(target),
            selected: row?.getAttribute("data-notebook-id"),
            anchor: row ? { display: getComputedStyle(row).display, visibility: getComputedStyle(row).visibility, hidden: Boolean(row.closest("[hidden],[inert]")) } : null,
            layout: document.querySelector(".notebook-sidebar")?.getAttribute("data-layout"),
            menus: document.querySelectorAll('[role="menu"][aria-label="Notebook"]').length,
            focus: document.activeElement?.getAttribute("role") ?? document.activeElement?.tagName });
          if (entries.length > 256) entries.shift();
        };
        const listeners = ["scroll", "focusin", "contextmenu", "pointerdown", "resize"].map((type) => {
          const listener = (event) => record(type, event.target);
          window.addEventListener(type, listener, true);
          return [type, listener];
        });
        const observer = new MutationObserver((records) => {
          for (const item of records) for (const [kind, nodes] of [["menu-added", item.addedNodes], ["menu-removed", item.removedNodes]])
            for (const node of nodes) if (node instanceof Element && (node.matches('[role="menu"][aria-label="Notebook"]') || node.querySelector('[role="menu"][aria-label="Notebook"]'))) record(kind, node);
        });
        observer.observe(document.body, { childList: true, subtree: true });
        Reflect.set(window, "__stopNotebookActionJournal", () => {
          listeners.forEach(([type, listener]) => window.removeEventListener(type, listener, true));
          observer.disconnect();
        });
        record("probe-start", document.querySelector(".notebook-sidebar"));
      });
      await bookTab(a).click({ button: "right" });
      await expect(bookTab(a)).toHaveAttribute("aria-selected", "true");
      await expect(menu().getByRole("menuitem")).toHaveCount(6);
      await picture("workspace-actions-rail-context");
      await page.keyboard.press("Escape"); await expect(bookTab(a)).toBeFocused();
      await page.keyboard.press("Shift+F10"); await expect(menu()).toBeVisible();
      await page.keyboard.press("Escape"); await expect(bookTab(a)).toBeFocused();
    }
    await expand(); await expect(active()).toHaveAttribute("data-dirty", "false");
    await picture("sidebar-charts"); return { panelBefore: before, panelAfter: await sidebar.boundingBox() };
  });
  if (actions) await bookTab(b).click();
  await check("SB02 target row Save as and popup hit testing", async () => {
    await options(a);
    const owner = await active().getAttribute("data-owner-id");
    const items = menu().getByRole("menuitem"); await expect(items).toHaveCount(6);
    assert(await items.evaluateAll((elements) => elements.every((element) => { const box = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)); })));
    await picture("sidebar-owner-menu");
    await menu().getByRole("menuitem", { name: "Save as", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Save notebook options", exact: true });
    await dialog.getByRole("button", { name: "Save notebook", exact: true }).click();
    const destination = path.join(output, a); await client.choose("save", destination, true);
    await expect(active().getByText("Notebook saved.", { exact: true })).toBeVisible();
    assert.equal(await active().getAttribute("data-owner-id"), owner);
    assert.equal(await sha(preview.books[1].path), preview.books[1].sha256);
    if (final) {
      await options(a); await menu().getByRole("menuitem", { name: "Export sheet HTML", exact: true }).click();
      const share = page.getByRole("dialog", { name: "Export sheet HTML", exact: true });
      await expect(share.getByRole("combobox", { name: "Export initial view", exact: true })).toBeVisible();
      await page.keyboard.press("Escape"); await expect(share).toBeHidden();
      await expect((await rowFor(a)).getByRole("button", { name: `Notebook options ${a}`, exact: true })).toBeFocused();
    }
    return { owner, target: destination, bytes: (await fs.stat(destination)).size };
  });
  await check("SB03 dirty Close Cancel, navigation focus and chart safety", async () => {
    await bookTab(b).click(); await workspace("SQL");
    const sql = await editorText(); await editor().fill("SELECT 'sidebar guard B' AS marker;");
    if (actions) await (await rowFor(b)).getByRole("button", { name: `Close notebook ${b}`, exact: true }).click();
    else { await options(b); await menu().getByRole("menuitem", { name: "Close notebook", exact: true }).click(); }
    const guard = page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true });
    await expect(guard).toBeVisible(); await guard.getByRole("button", { name: "Cancel", exact: true }).click();
    if (final) await expect((await rowFor(b)).getByRole("button", { name: actions ? `Close notebook ${b}` : `Notebook options ${b}`, exact: true })).toBeFocused();
    await expect(tabs.getByRole("tab")).toHaveCount(2); assert.equal(await currentName(), b);
    assert.equal(await editorText(), "SELECT 'sidebar guard B' AS marker;");
    await picture("sidebar-sql-cancel");
    await editor().fill(sql); await workspace("Charts");
    const cards = await active().locator(".chart-card").count(); assert(cards > 0);
    await bookTab(b).focus(); await page.keyboard.press("Delete");
    assert.equal(await active().locator(".chart-card").count(), cards);
    await page.keyboard.press("ArrowUp"); await expect(bookTab(a)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown"); await expect(bookTab(b)).toHaveAttribute("aria-selected", "true");
    await workspace("Charts"); await expect(active()).toHaveAttribute("data-dirty", "false");
    await options(b); await page.keyboard.press("Escape");
    await expect((await rowFor(b)).getByRole("button", { name: `Notebook options ${b}`, exact: true })).toBeFocused();
    await picture("sidebar-clean-preview");
    return { cardsRetained: cards, sidebar: await sidebar.boundingBox(), analysis: await page.locator(".notebook-runtime-container").boundingBox(), toolbar: await active().locator(".app-toolbar").boundingBox() };
  });
  if (actions) await check("WA actual chart shell selection, own context and Delete target", async () => {
    await bookTab(b).click(); await workspace("Charts");
    const cards = active().locator(".chart-card");
    const originalIds = await cards.evaluateAll((items) => items.map((item) => item.getAttribute("data-card-id")));
    assert(originalIds.length >= 2);
    const second = cards.nth(1);
    await second.locator(".chart-zoom-hint").click();
    await expect(second).toHaveAttribute("data-selected", "true"); await expect(second).toBeFocused();
    await second.locator(".chart-card-footer").click(); await expect(second).toBeFocused();
    await picture("workspace-actions-chart-shell");
    await second.locator(".chart-card-title p").click({ button: "right" });
    const chartMenu = page.getByRole("menu", { name: "Chart actions", exact: true });
    await chartMenu.getByRole("menuitem", { name: "Duplicate Chart", exact: true }).click();
    await expect(cards).toHaveCount(originalIds.length + 1);
    const cloneId = (await cards.evaluateAll((items) => items.map((item) => item.getAttribute("data-card-id")))).find((id) => !originalIds.includes(id));
    assert(cloneId);
    const clone = active().locator(`.chart-card[data-card-id="${cloneId}"]`);
    await clone.locator(".chart-card-footer").click();
    await expect(clone).toBeFocused(); await expect(clone).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("Delete"); await expect(cards).toHaveCount(originalIds.length);
    assert.deepEqual(await cards.evaluateAll((items) => items.map((item) => item.getAttribute("data-card-id"))), originalIds);
    await cards.first().locator(".chart-card-title p").click();
    await expect(cards.first()).toHaveAttribute("data-selected", "true");
    await expect(active()).toHaveAttribute("data-dirty", "false");
    return { originalIds, removedTemporaryClone: cloneId, activeNotebook: await currentName() };
  });
  for (const book of preview.books) assert.equal(await sha(book.path), book.sha256);
  report.state = "pass"; retain = true;
} catch (error) {
  report.state = "fail"; report.error = error.stack ?? String(error); process.exitCode = 1;
  try { report.body = (await client.page.locator("body").innerText()).slice(0, 12_000); await client.page.screenshot({ path: path.join(output, "failure.png") }); } catch { /* Preserve original error. */ }
} finally {
  if (actions) try { report.nativeEvents = await client.page.evaluate(() => {
    const events = Reflect.get(window, "__notebookActionJournal") ?? [];
    Reflect.get(window, "__stopNotebookActionJournal")?.();
    Reflect.deleteProperty(window, "__stopNotebookActionJournal");
    Reflect.deleteProperty(window, "__notebookActionJournal");
    return events;
  }); } catch { /* Diagnostics never mask the operation error. */ }
  if (retain) { report.retainedOwnedProcess = client.owned; await client.browser.close(); client.browser = null; client.owned = null; }
  else await client.stop();
  report.dialogs = client.dialogs; await saveReport();
  console.log(JSON.stringify({ state: report.state, report: path.join(output, "results.json"), error: report.error, retained: retain }));
}
