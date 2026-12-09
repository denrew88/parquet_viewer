import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import {
  createEmptyNotebook,
  expectInsideViewport,
  expectNoHorizontalPageOverflow,
} from "./helpers";
import type {
  NotebookCaptureRequest,
  NotebookOpenResponse,
  NotebookRelinkResponse,
} from "../src/notebook/model";

// Browser integration only. Actual .dvnb dialog/OS association/restart, archive
// bytes, private extraction and source access have separate native/Rust gates.
const sidebar = (page: Page) => page.getByTestId("notebook-sidebar");
const notebook = (page: Page) =>
  sidebar(page)
    .getByRole("tab", { selected: true, includeHidden: true })
    .locator("..")
    .getByRole("button", { name: /^Notebook options /, includeHidden: true });
const notebookStatus = (page: Page) =>
  page.locator(".notebook-runtime:not([hidden])").getByLabel("Notebook status", { exact: true });
const workspace = (page: Page, name: "Data" | "SQL" | "Charts") =>
  page.getByRole("button", { name: `${name} workspace`, exact: true });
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
async function openNotebookMenu(page: Page) {
  await expandSidebar(page);
  await notebook(page).click();
}
async function closeNotebook(page: Page, label: string) {
  await expandSidebar(page);
  await sidebar(page)
    .getByRole("button", { name: `Notebook options ${label}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Close notebook", exact: true }).click();
}
const sql = (page: Page) => page.getByRole("region", { name: "SQL workspace", exact: true });
const editor = (page: Page) => sql(page).getByRole("textbox", { name: "SQL editor", exact: true });
const saveDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Save notebook options", exact: true });
const unsavedDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true });

interface NotebookUiProbe {
  writeMode: "normal" | "hold" | "error" | "conflict";
  openMode: "normal" | "missing" | "unresolved";
  cancelCalls: number;
  relinkCalls: number;
  rejectWrite?: () => void;
  capture?: NotebookCaptureRequest;
  candidate?: NotebookRelinkResponse;
}

async function installNotebookProbe(page: Page) {
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .find((name) => new URL(name).pathname === "/src/notebook/backend.ts");
    if (!url) throw new Error("Notebook browser backend did not load.");
    const module = (await (0, eval)(
      `import(${JSON.stringify(url)})`,
    )) as typeof import("../src/notebook/backend");
    const api = module.defaultNotebookBackend;
    if (!api.isMock) throw new Error("This probe may instrument the browser double only.");
    const probe: NotebookUiProbe = {
      writeMode: "normal",
      openMode: "normal",
      cancelCalls: 0,
      relinkCalls: 0,
    };
    Reflect.set(window, "__phase26UiProbe", probe);
    const originalCapture = api.beginCapture.bind(api);
    api.beginCapture = (request) => {
      probe.capture = structuredClone(request);
      return originalCapture(request);
    };
    const originalWrite = api.write.bind(api);
    api.write = async (request) => {
      if (probe.writeMode === "hold")
        await new Promise<void>((_resolve, reject) => {
          probe.rejectWrite = () => reject(new Error("Fixture write cancelled."));
        });
      if (probe.writeMode === "error")
        throw new Error(
          "Fixture write failed: disk allowance exhausted; the saved notebook was preserved.",
        );
      if (probe.writeMode === "conflict")
        throw new Error(
          "The destination was changed outside Data Viewer. Use Save as or reopen it before overwriting.",
        );
      return originalWrite(request);
    };
    const originalCancel = api.cancel.bind(api);
    api.cancel = async (operationId) => {
      probe.cancelCalls++;
      probe.rejectWrite?.();
      delete probe.rejectWrite;
      return originalCancel(operationId);
    };
    api.progress = async (operationId) => ({
      operationId,
      state: "running",
      stage: "write",
      completedBytes: "512",
      totalBytes: "1024",
      message: "Writing captured notebook · 50%",
    });
    const originalChoose = api.choosePath.bind(api);
    api.choosePath = (kind, defaultName) =>
      kind === "source"
        ? Promise.resolve("C:/fixture/located.csv")
        : originalChoose(kind, defaultName);
    const originalOpen = api.open.bind(api);
    api.open = async (operationId, path): Promise<NotebookOpenResponse> => {
      const opened = await originalOpen(operationId, path);
      if (probe.openMode === "normal") return opened;
      const saved = opened.workspace.sources[0];
      const runtime = opened.runtime.sources.find((item) => item.sourceId === saved.id);
      const ready = opened.sources.find((item) => item.sourceId === saved.id);
      if (!runtime || !ready?.summary || !ready.page || saved.columns.length < 2)
        throw new Error(
          "The explicit source-state fixture requires two saved source columns and a mock page.",
        );
      const changed = structuredClone(saved);
      changed.id = `${saved.id}-changed`;
      changed.path = "C:/fixture/located.csv";
      changed.columns[1].name = "renamed_customer_key";
      const summary = structuredClone(ready.summary);
      const previousKey = summary.columns[1].name;
      const nextKey = "fixture_current_column_2";
      summary.columns[1].name = nextKey;
      summary.columnLabels = { ...summary.columnLabels, [nextKey]: changed.columns[1].name };
      delete summary.columnLabels[previousKey];
      const page = structuredClone(ready.page);
      page.columns = page.columns.map((id) => (id === previousKey ? nextKey : id));
      const nextRuntime = {
        ...runtime,
        sourceId: changed.id,
        columnIds: summary.columns.map((column) => column.name),
      };
      const nextReady = {
        ...ready,
        sourceId: changed.id,
        state: "ready" as const,
        summary,
        page,
        table: null,
      };
      probe.candidate = {
        source: changed,
        runtime: nextRuntime,
        opened: nextReady,
        diagnostics: [],
      };
      if (probe.openMode === "missing") {
        opened.runtime.sources = opened.runtime.sources.filter(
          (item) => item.sourceId !== saved.id,
        );
        opened.sources = opened.sources.map((item) =>
          item.sourceId === saved.id
            ? { sourceId: saved.id, state: "missing", summary: null, page: null, table: null }
            : item,
        );
        opened.diagnostics = [
          {
            sourceId: saved.id,
            ownerId: null,
            code: "missing",
            message: "Fixture source is missing. Locate file to reconnect.",
          },
        ];
      } else {
        const data = opened.workspace.state.data.find((item) => item.sourceId === saved.id);
        if (!data) throw new Error("The saved-view fixture requires an open Data item.");
        const empty = { filters: [], search: null, sort: [], projection: [] };
        const previous = {
          draftPlan: {
            ...empty,
            sort: [{ columnId: "c1", direction: "ascending" as const, nullsLast: true as const }],
          },
          committedPlan: {
            ...empty,
            sort: [{ columnId: "c1", direction: "ascending" as const, nullsLast: true as const }],
          },
          grid: { order: ["c1"], hidden: [], widths: { c1: 130 } },
        };
        data.sourceId = changed.id;
        data.view = {
          draftPlan: { ...empty },
          committedPlan: { ...empty },
          grid: { order: [], hidden: [], widths: {} },
        };
        data.unresolvedView = {
          sourceId: saved.id,
          view: previous,
          reason: "Fixture source column was renamed; review the saved sorting and layout.",
        };
        opened.workspace.sources.push(changed);
        opened.runtime.sources = opened.runtime.sources.map((item) =>
          item.sourceId === saved.id ? nextRuntime : item,
        );
        opened.sources = opened.sources.map((item) =>
          item.sourceId === saved.id ? nextReady : item,
        );
        for (const tab of opened.workspace.state.sql) {
          tab.bindings = tab.bindings.map((binding) =>
            binding.sourceId === saved.id ? { ...binding, sourceId: changed.id } : binding,
          );
          if (tab.originSourceId === saved.id) tab.originSourceId = changed.id;
        }
        opened.diagnostics = [];
      }
      return opened;
    };
    api.relink = async (request) => {
      probe.relinkCalls++;
      if (!probe.candidate) throw new Error("No source-state fixture was prepared.");
      if (request.acceptContentChange) return structuredClone(probe.candidate);
      return {
        ...structuredClone(probe.candidate),
        runtime: null,
        opened: {
          ...structuredClone(probe.candidate.opened),
          sourceId: request.sourceId,
          state: "schemaChanged",
          page: null,
        },
        diagnostics: [
          {
            sourceId: request.sourceId,
            ownerId: null,
            code: "schemaChanged",
            message:
              "Fixture located source has renamed columns. Saved analysis needs explicit review.",
          },
        ],
      };
    };
  });
}

const configureProbe = (
  page: Page,
  patch: Pick<Partial<NotebookUiProbe>, "writeMode" | "openMode">,
) =>
  page.evaluate(
    (update) => Object.assign(Reflect.get(window, "__phase26UiProbe") as NotebookUiProbe, update),
    patch,
  );

async function saveNewNotebook(page: Page) {
  await menu(page, "Save");
  await saveDialog(page).getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect(saveDialog(page)).toBeHidden();
  await expect(notebookStatus(page)).not.toContainText("Unsaved changes");
}

async function reopenNotebook(page: Page) {
  const notebooks = page.getByRole("tablist", { name: "Notebooks", exact: true });
  const name = (await notebooks
    .getByRole("tab", { selected: true })
    .getAttribute("aria-label"))!.replace(/ · Unsaved changes$/u, "");
  await closeNotebook(page, name);
  await menu(page, "Open notebook");
  await expect(
    page.getByText("Notebook opened. Saved SQL has not been executed.", { exact: true }),
  ).toBeVisible();
}

async function configuredChart(page: Page) {
  await openFile(page);
  await clickWorkspace(page, "SQL");
  await editor(page).fill("SELECT region, amount FROM orders;");
  await sql(page).getByRole("button", { name: "Run", exact: true }).click();
  await expect(
    sql(page)
      .getByRole("tabpanel", { name: "Results", exact: true })
      .getByRole("grid", { name: "Data preview", exact: true }),
  ).toBeVisible();
  await expect(sql(page).getByRole("button", { name: "Run", exact: true })).toBeEnabled();
  await clickWorkspace(page, "Charts");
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
  const title = charts.getByRole("textbox", { name: "Chart title", exact: true });
  await title.fill("Privacy distribution");
  await title.blur();
  await expect(
    charts.getByRole("article", { name: "Privacy distribution", exact: true }),
  ).toHaveAttribute("data-state", "ready");
}

async function menu(page: Page, action: string) {
  if (["New notebook", "Open notebook"].includes(action)) {
    await sidebar(page).getByRole("button", { name: action, exact: true }).click();
    return;
  }
  await openNotebookMenu(page);
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

async function openFile(page: Page) {
  await page.goto("/?mock=sql22");
  await page.getByRole("button", { name: "Open file", exact: true }).click();
  await expect(page.getByRole("tablist", { name: "Open files", exact: true })).toBeVisible();
}

async function geometry(page: Page, info: TestInfo, state: string, landmarks: Locator[]) {
  await expectNoHorizontalPageOverflow(page);
  for (const landmark of landmarks) await expectInsideViewport(landmark);
  const measurements = await Promise.all(
    landmarks.map((landmark) =>
      landmark.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return {
          name: element.getAttribute("aria-label") || element.textContent,
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
        };
      }),
    ),
  );
  for (const measurement of measurements)
    expect(measurement.scrollWidth).toBeLessThanOrEqual(measurement.clientWidth + 1);
  const picture = info.outputPath(`phase26-${state}.png`);
  const metrics = info.outputPath(`phase26-${state}-geometry.json`);
  await page.screenshot({ path: picture });
  await writeFile(
    metrics,
    JSON.stringify({ viewport: page.viewportSize(), measurements }, null, 2),
  );
  await info.attach(`${state} screenshot`, { path: picture, contentType: "image/png" });
  await info.attach(`${state} geometry`, { path: metrics, contentType: "application/json" });
}

async function expectUnclippedText(label: Locator) {
  const measured = await label.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    let top = 0;
    let bottom = window.innerHeight;
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (/(hidden|clip|auto|scroll)/.test(getComputedStyle(parent).overflowY)) {
        const bounds = parent.getBoundingClientRect();
        top = Math.max(top, bounds.top);
        bottom = Math.min(bottom, bounds.bottom);
      }
    }
    return { y: rect.y, bottom: rect.bottom, clipTop: top, clipBottom: bottom };
  });
  expect(measured.y, JSON.stringify(measured)).toBeGreaterThanOrEqual(measured.clipTop - 1);
  expect(measured.bottom, JSON.stringify(measured)).toBeLessThanOrEqual(measured.clipBottom + 1);
}

test("T-P26-009/041 notebook menu exposes all analysis actions without layout overflow", async ({
  page,
}, info) => {
  await page.goto("/");
  await createEmptyNotebook(page);
  await openNotebookMenu(page);
  const actions = [
    "Save",
    "Save as",
    "Notebook sources",
    "Export sheet HTML",
    "Export Jupyter notebook",
    "Close notebook",
  ];
  for (const action of ["New notebook", "Open notebook"])
    await expect(sidebar(page).getByRole("button", { name: action, exact: true })).toBeVisible();
  for (const action of actions)
    await expect(page.getByRole("menuitem", { name: action, exact: true })).toBeVisible();
  await geometry(page, info, "menu", [notebook(page), page.getByRole("menu")]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(notebook(page)).toBeFocused();
});

test("T-P26-009/010/041 Ctrl+S opens source options and cancellation preserves the analysis", async ({
  page,
}, info) => {
  await openFile(page);
  await clickWorkspace(page, "SQL");
  await editor(page).fill("SELECT 'unsaved-editor' AS marker;");
  await page.keyboard.press("Control+s");
  const dialog = saveDialog(page);
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("checkbox", { name: "Include last successful SQL results", exact: true }),
  ).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: /^Include / }).first()).toBeVisible();
  await geometry(page, info, "save-options", [dialog]);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(editor(page)).toHaveText("SELECT 'unsaved-editor' AS marker;");
  await expect(notebookStatus(page)).toContainText("Unsaved changes");
});

test("T-P26-010/041 Close notebook honours Cancel and Discard without losing state early", async ({
  page,
}, info) => {
  await openFile(page);
  await clickWorkspace(page, "SQL");
  const draft = "SELECT 'preserve-on-cancel' AS marker;";
  await editor(page).fill(draft);
  const name = (await page
    .getByRole("tablist", { name: "Notebooks", exact: true })
    .getByRole("tab", { selected: true })
    .getAttribute("aria-label"))!.replace(/ · Unsaved changes$/u, "");
  await closeNotebook(page, name);
  const prompt = unsavedDialog(page);
  await expect(prompt).toBeVisible();
  await geometry(page, info, "unsaved", [prompt]);
  await prompt.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editor(page)).toHaveText(draft);
  await closeNotebook(page, name);
  await prompt.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(prompt).toBeHidden();
  await expect(
    page.getByRole("tablist", { name: "Notebooks", exact: true }).getByRole("tab"),
  ).toHaveCount(0);
  await expect(page.locator(".notebook-runtime")).toHaveCount(0);
  await expect(
    sidebar(page).getByRole("button", { name: "New notebook", exact: true }),
  ).toBeVisible();
});

test("T-P26-002/005 browser save/open preserves successful SQL A independently of editor B", async ({
  page,
}, info) => {
  await openFile(page);
  await clickWorkspace(page, "SQL");
  const successfulA = "SELECT region, amount FROM orders ORDER BY region;";
  const draftB = "SELECT 'editor-B-not-executed' AS marker;";
  await editor(page).fill(successfulA);
  await sql(page).getByRole("button", { name: "Run", exact: true }).click();
  const results = sql(page).getByRole("tabpanel", { name: "Results", exact: true });
  await expect(results.getByRole("grid", { name: "Data preview", exact: true })).toBeVisible();
  await expect(sql(page).getByRole("button", { name: "Run", exact: true })).toBeEnabled();
  await editor(page).fill(draftB);
  await menu(page, "Save");
  await saveDialog(page).getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect(saveDialog(page)).toBeHidden();
  await expect(notebookStatus(page)).not.toContainText("Unsaved changes");
  await reopenNotebook(page);
  await clickWorkspace(page, "SQL");
  await expect(editor(page)).toHaveText(draftB);
  await expect(
    sql(page)
      .getByText(/Saved result/)
      .first(),
  ).toBeVisible();
  await expect(results.getByRole("grid", { name: "Data preview", exact: true })).toBeVisible();
  const restoredGrid = results.getByRole("grid", { name: "Data preview", exact: true });
  const gridGeometry = await restoredGrid.evaluate((element) => {
    const grid = element as HTMLElement;
    const first = grid.querySelector<HTMLElement>('[data-grid-row="0"][data-grid-column="0"]');
    return {
      rect: grid.getBoundingClientRect().toJSON(),
      clientHeight: grid.clientHeight,
      bottomClearance: Number(grid.dataset.bottomClearance),
      firstRow: first?.getBoundingClientRect().toJSON() ?? null,
    };
  });
  expect(gridGeometry.firstRow, "A restored result must mount its first data row").not.toBeNull();
  expect(gridGeometry.firstRow!.bottom).toBeLessThanOrEqual(
    gridGeometry.rect.top + gridGeometry.clientHeight - gridGeometry.bottomClearance + 1,
  );
  const folder = `.tmp/phase-26/multi-notebook/ui/layout-regression/${info.project.name}`;
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/restored-result-A-draft-B.png` });
  await writeFile(
    `${folder}/restored-result-A-draft-B-geometry.json`,
    JSON.stringify(
      {
        viewport: page.viewportSize(),
        grid: gridGeometry,
        editor: await editor(page).boundingBox(),
        runButton: await sql(page).getByRole("button", { name: "Run", exact: true }).boundingBox(),
        savedNote: await results.locator(".notebook-saved-result").boundingBox(),
      },
      null,
      2,
    ),
  );
});

test("T-P26-030/041 additional UI export privacy and source-mode disclosure remain readable", async ({
  page,
}, info) => {
  await configuredChart(page);
  await menu(page, "Export sheet HTML");
  const html = page.getByRole("dialog", { name: "Export sheet HTML", exact: true });
  await expect(
    html.getByRole("combobox", { name: "Export initial view", exact: true }),
  ).toHaveValue("current");
  await expect(html).toContainText("Starting at a zoomed-in view does not hide data outside it.");
  await expect(html.locator(".notebook-share-columns")).toContainText(
    "Privacy distribution: amount",
  );
  await expect(
    html.getByRole("checkbox", { name: "Include original source paths", exact: true }),
  ).not.toBeChecked();
  await html.getByRole("checkbox", { name: "Include executed SQL", exact: true }).uncheck();
  await html.getByRole("checkbox", { name: "Include point labels", exact: true }).uncheck();
  await html
    .getByRole("combobox", { name: "Export initial view", exact: true })
    .selectOption("entire");
  await geometry(page, info, "html-share", [html]);
  await page.keyboard.press("Escape");
  await expect(html).toBeHidden();
  await expect(notebook(page)).toBeFocused();

  await menu(page, "Export Jupyter notebook");
  const jupyter = page.getByRole("dialog", { name: "Export Jupyter notebook", exact: true });
  await expect(
    jupyter.getByRole("combobox", { name: "Notebook analysis mode", exact: true }),
  ).toHaveValue("currentResults");
  await expect(jupyter).toContainText(
    "All rows and the required chart columns are included, not just plotted points.",
  );
  await expect(
    jupyter.getByRole("combobox", { name: "Export initial view", exact: true }),
  ).toHaveCount(0);
  await expect(jupyter).toContainText("App zoom settings are not restored.");
  await jupyter.getByRole("checkbox", { name: "Include executed SQL", exact: true }).uncheck();
  await jupyter
    .getByRole("combobox", { name: "Notebook analysis mode", exact: true })
    .selectOption("rerunSources");
  const sqlFlag = jupyter.getByRole("checkbox", { name: "Include executed SQL", exact: true });
  await expect(sqlFlag).toBeChecked();
  await expect(sqlFlag).toBeDisabled();
  await expect(jupyter.getByRole("note")).toContainText("Original files are shared in full.");
  await expect(jupyter.getByRole("note")).toContainText(
    "Every row and column in these files is included",
  );
  await geometry(page, info, "jupyter-share", [jupyter]);
  await jupyter
    .getByRole("button", { name: "Export analysis", exact: true })
    .scrollIntoViewIfNeeded();
  await geometry(page, info, "jupyter-share-footer", [jupyter]);
  await jupyter.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(jupyter).toBeHidden();
});

test("T-P26-010/013/014/041 additional UI progress cancellation and write conflicts preserve the draft", async ({
  page,
}, info) => {
  await openFile(page);
  await installNotebookProbe(page);
  await saveNewNotebook(page);
  await clickWorkspace(page, "SQL");
  const draft = "SELECT 'keep-after-save-failure' AS marker;";
  await editor(page).fill(draft);
  await expect(notebookStatus(page)).toContainText("Unsaved changes");
  await configureProbe(page, { writeMode: "hold" });
  await page.keyboard.press("Control+s");
  const progress = page.locator(".notebook-progress");
  await expect(progress).toContainText("Writing captured notebook · 50%");
  await expect(notebook(page)).toBeDisabled();
  await geometry(page, info, "write-progress", [progress]);
  await progress.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(progress).toBeHidden();
  await expect(page.locator(".notebook-notice")).toContainText("Operation cancelled.");
  await expect(editor(page)).toHaveText(draft);
  await expect(notebookStatus(page)).toContainText("Unsaved changes");
  expect(
    await page.evaluate(
      () => (Reflect.get(window, "__phase26UiProbe") as NotebookUiProbe).cancelCalls,
    ),
  ).toBe(1);

  await page.getByRole("button", { name: "Dismiss notebook message", exact: true }).click();
  await configureProbe(page, { writeMode: "error" });
  await page.keyboard.press("Control+s");
  const error = page.locator(".notebook-notice[role='alert']");
  await expect(error).toContainText("Fixture write failed: disk allowance exhausted");
  await expect(editor(page)).toHaveText(draft);
  await expect(notebookStatus(page)).toContainText("Unsaved changes");
  await geometry(page, info, "write-error", [error]);

  await page.getByRole("button", { name: "Dismiss notebook message", exact: true }).click();
  await configureProbe(page, { writeMode: "conflict" });
  await page.keyboard.press("Control+s");
  await expect(error).toContainText("The destination was changed outside Data Viewer.");
  await expect(editor(page)).toHaveText(draft);
  await expect(notebookStatus(page)).toContainText("Unsaved changes");
  await geometry(page, info, "write-conflict", [error]);
  await configureProbe(page, { writeMode: "normal" });
  await page.keyboard.press("Control+s");
  await expect(notebookStatus(page)).not.toContainText("Unsaved changes");
});

test("T-P26-020/021/041 additional UI missing source and changed-schema confirmation require user choice", async ({
  page,
}, info) => {
  await openFile(page);
  await installNotebookProbe(page);
  await saveNewNotebook(page);
  await configureProbe(page, { openMode: "missing" });
  await reopenNotebook(page);
  if ((await sidebar(page).getAttribute("data-layout")) === "overlay")
    await sidebar(page)
      .getByRole("button", { name: "Collapse notebook sidebar", exact: true })
      .click();
  const diagnostics = page.locator(".notebook-diagnostics");
  await diagnostics.locator("summary").click();
  await expect(diagnostics).toContainText("Fixture source is missing.");
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  if (await retry.isVisible()) {
    const [noticeBox, retryBox] = await Promise.all([
      diagnostics.boundingBox(),
      retry.boundingBox(),
    ]);
    expect(noticeBox).not.toBeNull();
    expect(retryBox).not.toBeNull();
    const overlapX =
      Math.min(noticeBox!.x + noticeBox!.width, retryBox!.x + retryBox!.width) -
      Math.max(noticeBox!.x, retryBox!.x);
    const overlapY =
      Math.min(noticeBox!.y + noticeBox!.height, retryBox!.y + retryBox!.height) -
      Math.max(noticeBox!.y, retryBox!.y);
    expect(
      Math.min(overlapX, overlapY),
      "The missing-source notices must not obscure Retry.",
    ).toBeLessThanOrEqual(0);
  }
  await geometry(page, info, "missing-source", [diagnostics]);
  await diagnostics.getByRole("button", { name: "Locate file", exact: true }).click();
  const changed = page.getByRole("dialog", { name: "Source changed", exact: true });
  await expect(changed).toContainText("Fixture located source has renamed columns");
  await expect(changed).toContainText(
    "Results already saved in the notebook stay unchanged and keep the SQL that produced them.",
  );
  await geometry(page, info, "changed-source", [changed]);
  await changed.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(changed).toBeHidden();
  await expect(diagnostics).toContainText("Fixture source is missing.");
  await diagnostics.getByRole("button", { name: "Locate file", exact: true }).click();
  await expect(changed).toBeVisible();
  await changed.getByRole("button", { name: "Use changed source", exact: true }).click();
  await expect(changed).toBeHidden();
  await expect(notebookStatus(page)).toContainText("Unsaved changes");
  await expect(
    page.getByText("Fixture source is missing. Locate file to reconnect.", { exact: true }),
  ).toBeHidden();
  expect(
    await page.evaluate(
      () => (Reflect.get(window, "__phase26UiProbe") as NotebookUiProbe).relinkCalls,
    ),
  ).toBe(3);
});

test("T-P26-021/041 additional UI saved view review exposes ordinal names and explicit omission", async ({
  page,
}, info) => {
  await openFile(page);
  await installNotebookProbe(page);
  await saveNewNotebook(page);
  await configureProbe(page, { openMode: "unresolved" });
  await reopenNotebook(page);
  await clickWorkspace(page, "Data");
  const paused = page.getByText("Saved view paused. The new source starts unfiltered.", {
    exact: true,
  });
  await expect(paused).toBeVisible();
  await geometry(page, info, "paused-view", [paused]);
  await expectUnclippedText(paused);
  await page.getByRole("button", { name: "Review saved view", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Review saved view", exact: true });
  const column = review.getByRole("combobox", { name: "Map saved column 2", exact: true });
  await expect(column).toBeVisible();
  await expect(review).toContainText("column 2");
  await expect(column).toHaveValue("");
  await expect(column.getByRole("option", { name: /renamed_customer_key.*column 2/ })).toHaveCount(
    1,
  );
  await expect(
    column.getByRole("option", { name: "Omit this column and its conditions", exact: true }),
  ).toHaveCount(1);
  await geometry(page, info, "review-view", [review]);
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(paused).toBeVisible();
  await geometry(page, info, "paused-view-after-cancel", [paused]);
  await expectUnclippedText(paused);
  await page.getByRole("button", { name: "Review saved view", exact: true }).click();
  await column.selectOption({ label: "Omit this column and its conditions" });
  await review.getByRole("button", { name: "Apply saved view", exact: true }).click();
  await expect(review).toBeHidden();
  await expect(paused).toBeHidden();
  await expect(notebookStatus(page)).toContainText("Unsaved changes");
});
