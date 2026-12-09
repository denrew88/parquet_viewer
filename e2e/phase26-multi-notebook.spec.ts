import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { expectInsideViewport, expectNoHorizontalPageOverflow } from "./helpers";
import type { NotebookCaptureRequest } from "../src/notebook/model";

// Browser integration is not native dialog/drop/IO/resource evidence.
interface MultiProbe {
  calls: { method: string; path?: string; owner?: string; sheetIds?: string[] }[];
  captures: NotebookCaptureRequest[];
  savePaths: string[];
  openPaths: string[];
  holdWrite: boolean;
  releaseWrite?: () => void;
}
const tabs = (page: Page) => page.getByRole("tablist", { name: "Notebooks", exact: true });
const runtime = (page: Page) => page.locator(".notebook-runtime:not([hidden])");
const fileTabs = (page: Page) =>
  runtime(page).getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab");
const fileIds = (page: Page) => fileTabs(page).evaluateAll((items) => items.map((item) => item.id));
const sidebar = (page: Page) => page.getByTestId("notebook-sidebar");
const notebook = (page: Page) =>
  sidebar(page)
    .getByRole("tab", { selected: true, includeHidden: true })
    .locator("..")
    .getByRole("button", { name: /^Notebook options /, includeHidden: true });
const workspace = (page: Page, name: "Data" | "SQL" | "Charts") =>
  page.getByRole("button", { name: `${name} workspace`, exact: true });
const editor = (page: Page) =>
  page
    .getByRole("region", { name: "SQL workspace", exact: true })
    .getByRole("textbox", { name: "SQL editor", exact: true });
const guard = (page: Page) =>
  page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true });
const cleanName = (label: string) => label.replace(/ · Unsaved changes$/u, "");

async function menu(page: Page, name: string) {
  if (["New notebook", "Open notebook"].includes(name)) {
    await sidebar(page).getByRole("button", { name, exact: true }).click();
    return;
  }
  await expandSidebar(page);
  await notebook(page).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}
async function activeName(page: Page) {
  return cleanName(
    (await tabs(page).getByRole("tab", { selected: true }).getAttribute("aria-label"))!,
  );
}
async function selectBook(page: Page, name: string) {
  await expandSidebar(page);
  const candidate = tabs(page).getByRole("tab").filter({ hasText: name });
  await expect(candidate).toHaveCount(1);
  await candidate.click();
  await expect(candidate).toHaveAttribute("aria-selected", "true");
  await expect(runtime(page)).toHaveCount(1);
}
async function expandSidebar(page: Page) {
  if ((await sidebar(page).getAttribute("data-layout")) === "rail")
    await sidebar(page)
      .getByRole("button", { name: "Expand notebook sidebar", exact: true })
      .click();
}
async function clickWorkspace(page: Page, name: "Data" | "SQL" | "Charts") {
  if ((await sidebar(page).getAttribute("data-layout")) === "overlay")
    await sidebar(page)
      .getByRole("button", { name: "Collapse notebook sidebar", exact: true })
      .click();
  await workspace(page, name).click();
}
async function openFile(page: Page) {
  await page.getByRole("button", { name: "Open file", exact: true }).click();
  await expect(
    page.getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab"),
  ).not.toHaveCount(0);
}
async function installProbe(page: Page) {
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .find((name) => new URL(name).pathname === "/src/notebook/backend.ts");
    if (!url) throw new Error("Notebook mock module is missing.");
    const module = (await (0, eval)(
      `import(${JSON.stringify(url)})`,
    )) as typeof import("../src/notebook/backend");
    const api = module.defaultNotebookBackend;
    if (!api.isMock) throw new Error("Instrumentation is browser-double only.");
    const probe: MultiProbe = {
      calls: [],
      captures: [],
      savePaths: [],
      openPaths: [],
      holdWrite: false,
    };
    Reflect.set(window, "__phase26MultiProbe", probe);
    const owner = () =>
      document.querySelector<HTMLElement>(".notebook-runtime:not([hidden])")?.dataset.ownerId;
    const choose = api.choosePath.bind(api);
    api.choosePath = (kind, name) => {
      if (kind === "save" && probe.savePaths.length)
        return Promise.resolve(probe.savePaths.shift()!);
      if (kind === "open" && probe.openPaths.length)
        return Promise.resolve(probe.openPaths.shift()!);
      return choose(kind, name);
    };
    const capture = api.beginCapture.bind(api);
    api.beginCapture = (request) => {
      probe.captures.push(structuredClone(request));
      probe.calls.push({ method: "capture", owner: owner() });
      return capture(request);
    };
    const write = api.write.bind(api);
    api.write = async (request) => {
      probe.calls.push({ method: "write", owner: owner(), path: request.target.path });
      if (probe.holdWrite)
        await new Promise<void>((resolve) => {
          probe.releaseWrite = resolve;
        });
      return write(request);
    };
    const opened = api.open.bind(api);
    api.open = (operation, path, ownerId) => {
      probe.calls.push({ method: "open", path, owner: ownerId });
      return opened(operation, path, ownerId);
    };
    const commit = api.commitOpen.bind(api);
    api.commitOpen = (stage, ownerId) => {
      probe.calls.push({ method: "commit", owner: ownerId });
      return commit(stage, ownerId);
    };
    const close = api.closeWindow.bind(api);
    api.closeWindow = () => {
      probe.calls.push({ method: "closeWindow" });
      return close();
    };
    const jupyter = api.exportJupyter.bind(api);
    api.exportJupyter = (request, path) => {
      probe.calls.push({ method: "jupyter", path, sheetIds: [...request.options.sheetIds] });
      return jupyter(request, path);
    };
  });
}
async function calls(page: Page) {
  return page.evaluate(() => (Reflect.get(window, "__phase26MultiProbe") as MultiProbe).calls);
}
async function saveAs(page: Page, path: string) {
  await page.evaluate((path) => {
    (Reflect.get(window, "__phase26MultiProbe") as MultiProbe).savePaths.push(path);
  }, path);
  await menu(page, "Save as");
  const options = page.getByRole("dialog", { name: "Save notebook options", exact: true });
  await options.getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect(options).toBeHidden();
  await expect(runtime(page).getByLabel("Notebook status", { exact: true })).not.toContainText(
    "Unsaved changes",
  );
}
async function twoDirtyBooks(page: Page) {
  await page.goto("/?mock=sql22");
  await expect(tabs(page)).toBeVisible();
  await installProbe(page);
  await openFile(page);
  const aFiles = await fileIds(page);
  await clickWorkspace(page, "SQL");
  await editor(page).fill("SELECT 'NOTEBOOK_A_DRAFT_SENTINEL' AS marker;");
  const a = await activeName(page);
  await menu(page, "New notebook");
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  const b = await activeName(page);
  expect(a).not.toBe(b);
  await openFile(page);
  const bFiles = await fileIds(page);
  await clickWorkspace(page, "SQL");
  await editor(page).fill("SELECT 'NOTEBOOK_B_DRAFT_SENTINEL' AS marker;");
  return { a, b, aFiles, bFiles };
}
async function geometry(page: Page, info: TestInfo, state: string, landmarks: Locator[] = []) {
  await expectNoHorizontalPageOverflow(page);
  for (const element of [tabs(page), ...landmarks]) await expectInsideViewport(element);
  const values = await page.evaluate(() => {
    const navigator = document.querySelector<HTMLElement>('[data-testid="notebook-sidebar"]')!;
    const bounds = navigator.getBoundingClientRect();
    const active = document.querySelector<HTMLElement>(".notebook-runtime:not([hidden])")!;
    const main = active.getBoundingClientRect();
    const toolbar = active.querySelector(".app-toolbar")!.getBoundingClientRect();
    const actionStyles = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-testid="notebook-sidebar"] button[aria-label="New notebook"], [data-testid="notebook-sidebar"] button[aria-label="Open notebook"]',
      ),
    ].map((button) => {
      const style = getComputedStyle(button);
      return {
        height: button.getBoundingClientRect().height,
        border: Number.parseFloat(style.borderTopWidth),
        radius: Number.parseFloat(style.borderTopLeftRadius),
        background: style.backgroundColor,
      };
    });
    const typography = [
      ...document.querySelectorAll<HTMLElement>(
        '[role="tablist"][aria-label="Notebooks"] [role="tab"]',
      ),
    ].map((tab) => {
      const style = getComputedStyle(tab);
      return {
        fontSize: Number.parseFloat(style.fontSize),
        lineHeight: Number.parseFloat(style.lineHeight),
        fontFamily: style.fontFamily,
        selected: tab.getAttribute("aria-selected"),
        weight: style.fontWeight,
      };
    });
    const ids = [...document.querySelectorAll<HTMLElement>("[id]")].map((item) => item.id);
    return {
      sidebar: bounds.toJSON(),
      layout: navigator.dataset.layout,
      main: main.toJSON(),
      toolbar: { top: toolbar.top, bottom: toolbar.bottom },
      actionStyles,
      typography,
      appFontFamily: getComputedStyle(document.documentElement).fontFamily,
      ids,
      inactive: [...document.querySelectorAll<HTMLElement>(".notebook-runtime[hidden]")].map(
        (item) => ({
          hidden: item.hidden,
          inert: item.inert,
          ariaHidden: item.getAttribute("aria-hidden"),
          height: item.getBoundingClientRect().height,
        }),
      ),
    };
  });
  expect(values.sidebar.top).toBeGreaterThanOrEqual(0);
  expect(Math.abs(values.main.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(values.toolbar.top)).toBeLessThanOrEqual(1);
  if (values.layout === "docked")
    expect(values.main.left).toBeGreaterThanOrEqual(values.sidebar.right - 1);
  else expect(Math.abs(values.main.left - 40)).toBeLessThanOrEqual(1);
  expect(values.actionStyles).toHaveLength(2);
  for (const action of values.actionStyles) {
    expect(action.height).toBeGreaterThanOrEqual(24);
  }
  for (const tab of values.typography) {
    expect(tab.fontSize).toBe(12);
    expect(tab.lineHeight).toBe(16);
    expect(tab.fontFamily).toBe(values.appFontFamily);
    expect(tab.weight).toBe(tab.selected === "true" ? "600" : "400");
  }
  expect(new Set(values.ids).size, "All document IDs must be unique across mounted runtimes").toBe(
    values.ids.length,
  );
  for (const item of values.inactive) {
    expect(item.hidden && item.inert).toBe(true);
    expect(item.ariaHidden).toBe("true");
    expect(item.height).toBe(0);
  }
  const picture = info.outputPath(`multi-${state}.png`);
  const metrics = info.outputPath(`multi-${state}-geometry.json`);
  await page.screenshot({ path: picture });
  await writeFile(metrics, JSON.stringify({ viewport: page.viewportSize(), ...values }, null, 2));
  await info.attach(state, { path: picture, contentType: "image/png" });
  await info.attach(`${state} geometry`, { path: metrics, contentType: "application/json" });
}

test("T-P26-UI001 workspace buttons stay fixed when returning to the saved Charts view clears dirty state", async ({
  page,
}, info) => {
  await twoDirtyBooks(page);
  await clickWorkspace(page, "Charts");
  await expect(
    page
      .getByRole("region", { name: "Charts workspace", exact: true })
      .getByRole("button", { name: "Add chart", exact: true }),
  ).toBeVisible();
  await saveAs(page, "/workspaces/Notebook B.dvnb");
  await clickWorkspace(page, "Charts");
  const labels = [
    "Data workspace",
    "SQL workspace",
    "Charts workspace",
    "Files",
    "Settings",
    "Open file",
  ];
  const positions = async () =>
    Promise.all(
      labels.map(async (name) => {
        const box = await page.getByRole("button", { name, exact: true }).boundingBox();
        expect(box).not.toBeNull();
        return { name, x: box!.x, width: box!.width };
      }),
    );
  const savedPositions = await positions();
  for (const name of ["SQL", "Charts", "Data", "Charts"] as const) {
    await clickWorkspace(page, name);
    const status = runtime(page).getByLabel("Notebook status", { exact: true });
    if (name === "Charts") await expect(status).not.toContainText("Unsaved changes");
    else await expect(status).toContainText("Unsaved changes");
    const current = await positions();
    for (let index = 0; index < current.length; index++) {
      expect(
        Math.abs(current[index].x - savedPositions[index].x),
        `${current[index].name} x after ${name}`,
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(current[index].width - savedPositions[index].width)).toBeLessThanOrEqual(1);
    }
  }
  await geometry(page, info, "stable-workspace-toolbar");
});

test("T-P26-MN07/008/009/016/017 same-window notebooks retain independent drafts without switch capture", async ({
  page,
}, info) => {
  const { a, b, aFiles } = await twoDirtyBooks(page);
  const owners = await page
    .locator(".notebook-runtime")
    .evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.ownerId));
  expect(new Set(owners).size).toBe(2);
  for (let index = 0; index < 10; index++) {
    await selectBook(page, a);
    await expect(editor(page)).toHaveText("SELECT 'NOTEBOOK_A_DRAFT_SENTINEL' AS marker;");
    await selectBook(page, b);
    await expect(editor(page)).toHaveText("SELECT 'NOTEBOOK_B_DRAFT_SENTINEL' AS marker;");
  }
  expect(
    (await calls(page)).filter((call) =>
      ["capture", "write", "open", "commit"].includes(call.method),
    ),
  ).toHaveLength(0);
  await geometry(page, info, "two-notebooks", [editor(page)]);
  await page.keyboard.press("Control+Shift+w");
  await expect(guard(page)).toContainText(b);
  await guard(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  await expect(editor(page)).toHaveText("SELECT 'NOTEBOOK_B_DRAFT_SENTINEL' AS marker;");
  await clickWorkspace(page, "Data");
  const beforeClose = await fileIds(page);
  const closedId = await runtime(page)
    .getByRole("tablist", { name: "Open files", exact: true })
    .getByRole("tab", { selected: true })
    .getAttribute("id");
  expect(closedId).toBeTruthy();
  await page.keyboard.press("Control+w");
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  await expect(fileTabs(page)).toHaveCount(beforeClose.length - 1);
  expect(await fileIds(page)).toEqual(beforeClose.filter((id) => id !== closedId));
  await selectBook(page, a);
  await clickWorkspace(page, "Data");
  expect(await fileIds(page)).toEqual(aFiles);
});

test("T-P26-MN10/014/017 a delayed save completes only its initiating notebook", async ({
  page,
}, info) => {
  const { a, b } = await twoDirtyBooks(page);
  await selectBook(page, a);
  await page.evaluate(() => {
    const probe = Reflect.get(window, "__phase26MultiProbe") as MultiProbe;
    probe.holdWrite = true;
    probe.savePaths.push("C:/fixture/Notebook A with a long readable name 매출분석.dvnb");
  });
  await page.keyboard.press("Control+s");
  const options = page.getByRole("dialog", { name: "Save notebook options", exact: true });
  await options.getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect
    .poll(async () => (await calls(page)).filter((call) => call.method === "write").length)
    .toBe(1);
  await selectBook(page, b);
  await expect(editor(page)).toHaveText("SELECT 'NOTEBOOK_B_DRAFT_SENTINEL' AS marker;");
  await geometry(page, info, "save-in-other-notebook", [editor(page)]);
  await page.evaluate(() => {
    const probe = Reflect.get(window, "__phase26MultiProbe") as MultiProbe;
    probe.holdWrite = false;
    probe.releaseWrite?.();
  });
  await expect(
    tabs(page)
      .getByRole("tab")
      .filter({ hasText: "Notebook A with a long readable name 매출분석.dvnb" }),
  ).toHaveAttribute("data-dirty", "false");
  await expect(tabs(page).getByRole("tab").filter({ hasText: b })).toHaveAttribute(
    "data-dirty",
    "true",
  );
  expect(await activeName(page)).toBe(b);
  expect((await calls(page)).filter((call) => call.method === "write")).toHaveLength(1);
});

test("T-P26-MN11/012/017 cancelling a later aggregate close never discards an earlier notebook", async ({
  page,
}, info) => {
  const { a, b } = await twoDirtyBooks(page);
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .find((name) => new URL(name).pathname === "/src/notebook/browserEvents.ts");
    if (!url) throw new Error("Notebook host did not load.");
    const module = (await (0, eval)(
      `import(${JSON.stringify(url)})`,
    )) as typeof import("../src/notebook/browserEvents");
    module.emitBrowserNotebookCloseRequest();
  });
  await expect(guard(page)).toContainText(a);
  await guard(page).getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(guard(page)).toContainText(b);
  await geometry(page, info, "aggregate-close-later-cancel", [guard(page)]);
  await guard(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  await selectBook(page, a);
  await expect(editor(page)).toHaveText("SELECT 'NOTEBOOK_A_DRAFT_SENTINEL' AS marker;");
  await expect(tabs(page).getByRole("tab").filter({ hasText: a })).toHaveAttribute(
    "data-dirty",
    "true",
  );
  await selectBook(page, b);
  await expect(editor(page)).toHaveText("SELECT 'NOTEBOOK_B_DRAFT_SENTINEL' AS marker;");
  expect((await calls(page)).filter((call) => call.method === "closeWindow")).toHaveLength(0);
});

test("T-P26-MN07/010 reopening the same saved path focuses one tab and SaveAs cannot steal another target", async ({
  page,
}) => {
  const { a, b } = await twoDirtyBooks(page);
  await selectBook(page, a);
  await saveAs(page, "C:/fixture/Notebook A.dvnb");
  const savedA = await activeName(page);
  await selectBook(page, b);
  await saveAs(page, "C:/fixture/Notebook B.dvnb");
  const savedB = await activeName(page);
  await page.evaluate(() => {
    (Reflect.get(window, "__phase26MultiProbe") as MultiProbe).openPaths.push(
      "C:/fixture/Notebook A.dvnb",
    );
  });
  const beforeOpen = (await calls(page)).filter((call) => call.method === "open").length;
  await menu(page, "Open notebook");
  expect(await activeName(page)).toBe(savedA);
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  expect((await calls(page)).filter((call) => call.method === "open")).toHaveLength(beforeOpen);
  await editor(page).fill("SELECT 'A_UNSAVED_TARGET_CLAIM' AS marker;");
  const beforeWrite = (await calls(page)).filter((call) => call.method === "write").length;
  await page.evaluate(() => {
    (Reflect.get(window, "__phase26MultiProbe") as MultiProbe).savePaths.push(
      "C:/fixture/Notebook B.dvnb",
    );
  });
  await menu(page, "Save as");
  const options = page.getByRole("dialog", { name: "Save notebook options", exact: true });
  await options.getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(/already|another|open|reserved/iu);
  expect((await calls(page)).filter((call) => call.method === "write")).toHaveLength(beforeWrite);
  await selectBook(page, savedB);
  await expect(editor(page)).toHaveText("SELECT 'NOTEBOOK_B_DRAFT_SENTINEL' AS marker;");
});

test("T-P26-MN13/015 browser drop delivery calls one owner only and preserves the other notebook", async ({
  page,
}) => {
  const { a, b, aFiles } = await twoDirtyBooks(page);
  const activeOwner = await runtime(page).getAttribute("data-owner-id");
  await clickWorkspace(page, "Data");
  const beforeB = await fileIds(page);
  await page.evaluate(async () => {
    const resources = performance.getEntriesByType("resource").map((entry) => entry.name);
    const dataUrl = resources.find((name) => new URL(name).pathname === "/src/backend.ts");
    const dropUrl = resources.find((name) => new URL(name).pathname === "/src/dragDrop.ts");
    const fixtureUrl = resources.find(
      (name) => new URL(name).pathname === "/src/sql-workspace/mock.ts",
    );
    if (!dataUrl || !dropUrl || !fixtureUrl)
      throw new Error("Explicit browser drop/data fixtures are missing.");
    const data = (await (0, eval)(
      `import(${JSON.stringify(dataUrl)})`,
    )) as typeof import("../src/backend");
    const drop = (await (0, eval)(
      `import(${JSON.stringify(dropUrl)})`,
    )) as typeof import("../src/dragDrop");
    const { PhysicalPosition } = (await (0, eval)(
      'import("/node_modules/@tauri-apps/api/dpi.js")',
    )) as typeof import("@tauri-apps/api/dpi");
    const { sqlMockOpened } = (await (0, eval)(
      `import(${JSON.stringify(fixtureUrl)})`,
    )) as typeof import("../src/sql-workspace/mock");
    const original = data.browserMockBackend.openDataFile.bind(data.browserMockBackend);
    data.browserMockBackend.openDataFile = async (request, ownerId) => {
      (Reflect.get(window, "__phase26MultiProbe") as MultiProbe).calls.push({
        method: "dataOpen",
        owner: ownerId,
        path: request.paths.join(";"),
      });
      if (request.paths.length === 1 && request.paths[0] === "C:/fixture/route-b-only.parquet") {
        // SQL22's generic factory keys sessions by itemIndex, so a one-file
        // request would overwrite its existing source0. A supported fixture
        // index owns a fresh runtime identity; wire itemIndex still refers to
        // the actual request's item0. This is a browser double, not native IO.
        const opened = { ...sqlMockOpened(request.paths[0], 100, ownerId), itemIndex: 0 };
        return {
          requestId: request.requestId,
          origin: request.origin,
          opened: [opened],
          failures: [],
          activeDocumentId: opened.documentId,
        };
      }
      return original(request, ownerId);
    };
    // This tests dispatch logic only. It is explicitly not an OS/OLE drop.
    drop.emitBrowserDragDropEvent({
      type: "drop",
      paths: ["C:/fixture/route-b-only.parquet"],
      position: new PhysicalPosition(150, 200),
    });
  });
  await expect
    .poll(async () => (await calls(page)).filter((call) => call.method === "dataOpen").length)
    .toBe(1);
  const opened = (await calls(page)).filter((call) => call.method === "dataOpen");
  expect(opened[0].owner).toBe(activeOwner);
  await expect(
    page.getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab"),
  ).toHaveCount(beforeB.length + 1);
  const afterB = await fileIds(page);
  expect(afterB.filter((id) => beforeB.includes(id))).toEqual(beforeB);
  await expect(fileTabs(page).filter({ hasText: "route-b-only.parquet" })).toHaveCount(1);
  expect(await activeName(page)).toBe(b);
  await selectBook(page, a);
  await clickWorkspace(page, "Data");
  expect(await fileIds(page)).toEqual(aFiles);
  await clickWorkspace(page, "SQL");
  await expect(editor(page)).toHaveText("SELECT 'NOTEBOOK_A_DRAFT_SENTINEL' AS marker;");
});

async function addHistogram(page: Page, title: string) {
  const charts = page.getByRole("region", { name: "Charts workspace", exact: true });
  await charts.getByRole("button", { name: "Add chart", exact: true }).click();
  await charts
    .getByRole("combobox", { name: "Data source", exact: true })
    .selectOption({ label: "SQL · Query 1" });
  await charts
    .getByRole("combobox", { name: "Chart type", exact: true })
    .selectOption({ label: "Histogram" });
  await charts
    .getByRole("combobox", { name: "Value", exact: true })
    .selectOption({ label: "amount" });
  const field = charts.getByRole("textbox", { name: "Chart title", exact: true });
  await field.fill(title);
  await field.blur();
  await expect(charts.getByRole("article", { name: title, exact: true })).toHaveAttribute(
    "data-state",
    "ready",
  );
}
async function renameSheet(page: Page, name: string) {
  const charts = page.getByRole("region", { name: "Charts workspace", exact: true });
  await charts.getByRole("button", { name: "Rename sheet", exact: true }).click();
  await charts.getByRole("textbox", { name: "Sheet name", exact: true }).fill(name);
  await charts.getByRole("textbox", { name: "Sheet name", exact: true }).press("Enter");
}
test("T-P26-MN02/003/004/017 export chooses duplicate-named sheets by position and refuses zero sheets", async ({
  page,
}, info) => {
  await page.goto("/?mock=sql22");
  await installProbe(page);
  await openFile(page);
  await clickWorkspace(page, "SQL");
  await editor(page).fill("SELECT region, amount FROM orders;");
  await page
    .getByRole("region", { name: "SQL workspace", exact: true })
    .getByRole("button", { name: "Run", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "SQL workspace", exact: true })
      .getByRole("button", { name: "Run", exact: true }),
  ).toBeEnabled();
  await clickWorkspace(page, "Charts");
  await renameSheet(page, "Sales / 매출");
  await addHistogram(page, "First selected distribution");
  const charts = page.getByRole("region", { name: "Charts workspace", exact: true });
  await charts.getByRole("button", { name: "New sheet", exact: true }).click();
  await renameSheet(page, "PRIVATE MIDDLE");
  await addHistogram(page, "Excluded distribution");
  await charts.getByRole("button", { name: "New sheet", exact: true }).click();
  await renameSheet(page, "Sales / 매출");
  await addHistogram(page, "Third selected distribution");
  await menu(page, "Export Jupyter notebook");
  const dialog = page.getByRole("dialog", { name: "Export Jupyter notebook", exact: true });
  const first = dialog.getByRole("checkbox", { name: "Export sheet 1: Sales / 매출", exact: true });
  const middle = dialog.getByRole("checkbox", {
    name: "Export sheet 2: PRIVATE MIDDLE",
    exact: true,
  });
  const third = dialog.getByRole("checkbox", { name: "Export sheet 3: Sales / 매출", exact: true });
  await expect(first).not.toBeChecked();
  await expect(middle).not.toBeChecked();
  await expect(third).toBeChecked();
  await dialog.getByRole("button", { name: "Clear all", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Export analysis", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("alert")).toContainText(/at least|select|sheet/iu);
  await third.check();
  await first.check();
  await expect(middle).not.toBeChecked();
  await geometry(page, info, "selected-sheets-1-and-3", [dialog]);
  await dialog.getByRole("button", { name: "Export analysis", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(async () => (await calls(page)).filter((call) => call.method === "jupyter").length)
    .toBe(1);
  const captured = await page.evaluate(() => {
    const probe = Reflect.get(window, "__phase26MultiProbe") as MultiProbe;
    return {
      request: probe.calls.find((call) => call.method === "jupyter")!,
      workspace: probe.captures.at(-1)!.workspace,
    };
  });
  const sheets = captured.workspace.state.charts;
  expect(new Set(captured.request.sheetIds)).toEqual(new Set([sheets[0].id, sheets[2].id]));
});
