import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import {
  createEmptyNotebook,
  expectInsideViewport,
  expectNoHorizontalPageOverflow,
} from "./helpers";

// Browser UI evidence only. Native row actions and actual file IO have a separate gate.
interface ActionProbe {
  writes: { path: string; owner?: string }[];
  captureOwners: Record<string, string | undefined>;
  captures: number;
  paths: string[];
  holdPath?: string;
  release?: () => void;
}
const sidebar = (page: Page) => page.getByTestId("notebook-sidebar");
const books = (page: Page) =>
  sidebar(page).getByRole("tablist", { name: "Notebooks", exact: true });
const active = (page: Page) => page.locator(".notebook-runtime:not([hidden])");
const notebookMenu = (page: Page) => page.getByRole("menu", { name: "Notebook", exact: true });
const guard = (page: Page) =>
  page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true });
const saveOptions = (page: Page) =>
  page.getByRole("dialog", { name: "Save notebook options", exact: true });
const sql = (page: Page) =>
  active(page).getByRole("region", { name: "SQL workspace", exact: true });
const editor = (page: Page) => sql(page).getByRole("textbox", { name: "SQL editor", exact: true });
const charts = (page: Page) =>
  active(page).getByRole("region", { name: "Charts workspace", exact: true });
const chart = (page: Page, title: string) =>
  charts(page).getByRole("article", { name: title, exact: true });
const rowTab = (page: Page, label: string) =>
  books(page).getByRole("tab", {
    name: new RegExp(
      `^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?: · Unsaved changes)?$`,
      "u",
    ),
  });
const directClose = (page: Page, label: string, includeHidden = false) =>
  sidebar(page).getByRole("button", {
    name: `Close notebook ${label}`,
    exact: true,
    includeHidden,
  });
const selectedLabels = (page: Page) =>
  charts(page)
    .locator(".chart-card[data-selected='true']")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));

async function expand(page: Page) {
  if ((await sidebar(page).getAttribute("data-layout")) === "rail")
    await sidebar(page)
      .getByRole("button", { name: "Expand notebook sidebar", exact: true })
      .click();
}
async function collapse(page: Page) {
  if ((await sidebar(page).getAttribute("data-layout")) !== "rail")
    await sidebar(page)
      .getByRole("button", { name: "Collapse notebook sidebar", exact: true })
      .click();
}
async function surface(page: Page, name: "Data" | "SQL" | "Charts") {
  if ((await sidebar(page).getAttribute("data-layout")) === "overlay") await collapse(page);
  await active(page)
    .getByRole("button", { name: `${name} workspace`, exact: true })
    .click();
}
async function name(page: Page) {
  return (await books(page)
    .getByRole("tab", { selected: true })
    .getAttribute("aria-label"))!.replace(/ · Unsaved changes$/u, "");
}
async function selectBook(page: Page, label: string) {
  await rowTab(page, label).click();
  await expect(rowTab(page, label)).toHaveAttribute("aria-selected", "true");
}
async function contextRow(page: Page, label: string) {
  await rowTab(page, label).click({ button: "right" });
  await expect(rowTab(page, label)).toHaveAttribute("aria-selected", "true");
  await expect(notebookMenu(page)).toBeVisible();
}
async function installProbe(page: Page) {
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .find((url) => new URL(url).pathname === "/src/notebook/backend.ts");
    if (!url) throw Error("Loaded browser Notebook backend is required");
    const { defaultNotebookBackend: api } = (await (0, eval)(
      `import(${JSON.stringify(url)})`,
    )) as typeof import("../src/notebook/backend");
    if (!api.isMock) throw Error("This probe must not instrument native IO");
    const probe: ActionProbe = { writes: [], captures: 0, captureOwners: {}, paths: [] };
    Reflect.set(window, "__workspaceActionProbe", probe);
    const choose = api.choosePath.bind(api);
    api.choosePath = (kind, fallback) =>
      kind === "save" && probe.paths.length
        ? Promise.resolve(probe.paths.shift()!)
        : choose(kind, fallback);
    const capture = api.beginCapture.bind(api);
    api.beginCapture = async (request) => {
      const owner = document.querySelector<HTMLElement>(".notebook-runtime:not([hidden])")?.dataset
        .ownerId;
      probe.captures++;
      const result = await capture(request);
      probe.captureOwners[result.captureId] = owner;
      return result;
    };
    const write = api.write.bind(api);
    api.write = async (request) => {
      probe.writes.push({
        path: request.target.path,
        owner: probe.captureOwners[request.captureId],
      });
      if (request.target.path === probe.holdPath)
        await new Promise<void>((resolve) => {
          probe.release = resolve;
        });
      return write(request);
    };
  });
}
async function probe(page: Page) {
  return page.evaluate(() => {
    const value = Reflect.get(window, "__workspaceActionProbe") as ActionProbe;
    return { writes: value.writes, captures: value.captures, held: Boolean(value.release) };
  });
}
async function queueSave(page: Page, path: string, hold = false) {
  await page.evaluate(
    ({ path, hold }) => {
      const value = Reflect.get(window, "__workspaceActionProbe") as ActionProbe;
      value.paths.push(path);
      if (hold) value.holdPath = path;
    },
    { path, hold },
  );
}
async function setup(page: Page) {
  await page.goto("/?mock=sql22");
  await expect(sidebar(page)).toBeVisible();
  await createEmptyNotebook(page);
  await installProbe(page);
}
async function openData(page: Page) {
  await surface(page, "Data");
  await active(page).getByRole("button", { name: "Open file", exact: true }).click();
  await expect(
    active(page).getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab"),
  ).not.toHaveCount(0);
}
async function twoBooks(page: Page) {
  await setup(page);
  await openData(page);
  await surface(page, "SQL");
  await editor(page).fill("SELECT 'row_actions_A' AS marker;");
  const a = { name: await name(page), owner: await active(page).getAttribute("data-owner-id") };
  await sidebar(page).getByRole("button", { name: "New notebook", exact: true }).click();
  await openData(page);
  await surface(page, "SQL");
  await editor(page).fill("SELECT 'row_actions_B' AS marker;");
  return {
    a,
    b: { name: await name(page), owner: await active(page).getAttribute("data-owner-id") },
  };
}
async function menuGeometry(page: Page, info: TestInfo, state: string, extra: unknown = null) {
  await expectNoHorizontalPageOverflow(page);
  await expectInsideViewport(sidebar(page));
  await expectInsideViewport(notebookMenu(page));
  const items = notebookMenu(page).getByRole("menuitem");
  expect(await items.allTextContents()).toEqual([
    "Save",
    "Save as",
    "Notebook sources",
    "Export sheet HTML",
    "Export Jupyter notebook",
    "Close notebook",
  ]);
  const measurements = [];
  for (const item of await items.all()) {
    await expectInsideViewport(item);
    const value = await item.evaluate((node) => {
      const box = node.getBoundingClientRect(),
        hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return {
        label: node.textContent,
        box: box.toJSON(),
        hit: hit !== null && node.contains(hit),
      };
    });
    expect(value.hit, value.label ?? "menuitem").toBe(true);
    measurements.push(value);
  }
  await picture(page, info, state, {
    menu: await notebookMenu(page).boundingBox(),
    items: measurements,
    extra,
  });
}
async function picture(page: Page, info: TestInfo, state: string, extra: unknown = null) {
  await expectNoHorizontalPageOverflow(page);
  const geometry = await page.evaluate(() => {
    const side = document.querySelector<HTMLElement>('[data-testid="notebook-sidebar"]')!,
      runtime = document.querySelector<HTMLElement>(".notebook-runtime:not([hidden])")!;
    return {
      viewport: { width: innerWidth, height: innerHeight },
      sidebar: side.getBoundingClientRect().toJSON(),
      layout: side.dataset.layout,
      main: runtime.getBoundingClientRect().toJSON(),
      toolbar: runtime.querySelector(".app-toolbar")!.getBoundingClientRect().toJSON(),
      selected: [...runtime.querySelectorAll<HTMLElement>(".chart-card[data-selected='true']")].map(
        (card) => card.getAttribute("aria-label"),
      ),
      focus: document.activeElement?.getAttribute("aria-label"),
    };
  });
  const folder = `.tmp/phase-26/multi-notebook/sidebar-actions/ui/${info.project.name}`;
  await mkdir(folder, { recursive: true });
  const path = `${folder}/${state}.png`;
  await page.screenshot({ path });
  await writeFile(
    `${folder}/${state}.json`,
    JSON.stringify({ ...geometry, extra, probe: await probe(page) }, null, 2),
  );
  await info.attach(state, { path, contentType: "image/png" });
}

test("T-P26-WA01/002 inactive row context SaveAs and direct Close preserve notebook owners and Cancel focus", async ({
  page,
}, info) => {
  const { a, b } = await twoBooks(page);
  await expand(page);
  await contextRow(page, a.name);
  await expect(active(page)).toHaveAttribute("data-owner-id", a.owner!);
  await menuGeometry(page, info, "inactive-A-context");
  const path = "C:/notebooks/Row action saved A.dvnb";
  await queueSave(page, path);
  await notebookMenu(page).getByRole("menuitem", { name: "Save as", exact: true }).click();
  await saveOptions(page).getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect(active(page).getByLabel("Notebook status", { exact: true })).not.toContainText(
    "Unsaved changes",
  );
  expect((await probe(page)).writes).toEqual([{ path, owner: a.owner }]);
  const savedA = await name(page);
  await expand(page);
  await directClose(page, b.name).click();
  await expect(guard(page)).toContainText(b.name);
  await expectInsideViewport(guard(page));
  await picture(page, info, "direct-close-B-cancel-guard");
  await guard(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(directClose(page, b.name)).toBeFocused();
  await expect(books(page).getByRole("tab")).toHaveCount(2);
  await surface(page, "SQL");
  await expect(editor(page)).toHaveText("SELECT 'row_actions_B' AS marker;");
  await expand(page);
  await directClose(page, savedA).click();
  await expect(books(page).getByRole("tab")).toHaveCount(1);
  await expect(rowTab(page, b.name)).toHaveAttribute("aria-selected", "true");
  await expect(guard(page)).toHaveCount(0);
  await expand(page);
  await directClose(page, b.name).click();
  await guard(page).getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(books(page).getByRole("tab")).toHaveCount(0);
  await expect(active(page)).toHaveCount(0);
  await expect(
    sidebar(page).getByRole("button", { name: "New notebook", exact: true }),
  ).toBeVisible();
  expect((await probe(page)).writes).toEqual([{ path, owner: a.owner }]);
});

test("T-P26-WA03/004 rail pointer and keyboard context menus stay visible and return focus to their row", async ({
  page,
}, info) => {
  const { a, b } = await twoBooks(page);
  await collapse(page);
  await expect(sidebar(page)).toHaveAttribute("data-layout", "rail");
  await expect(directClose(page, a.name, true)).toBeHidden();
  await contextRow(page, a.name);
  await menuGeometry(page, info, "rail-row-context");
  await page.keyboard.press("Escape");
  await expect(notebookMenu(page)).toHaveCount(0);
  await expect(rowTab(page, a.name)).toBeFocused();
  await rowTab(page, a.name).press("Shift+F10");
  await expect(notebookMenu(page)).toBeVisible();
  await expect(notebookMenu(page).getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(notebookMenu(page).getByRole("menuitem").last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(rowTab(page, a.name)).toBeFocused();
  await rowTab(page, a.name).press("ContextMenu");
  await expect(notebookMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await selectBook(page, b.name);
  await expect(notebookMenu(page)).toHaveCount(0);
  await surface(page, "SQL");
  await expect(editor(page)).toHaveText("SELECT 'row_actions_B' AS marker;");
  if (page.viewportSize()!.width === 800) {
    await expand(page);
    const list = books(page);
    let count = 2;
    while (
      count < 16 &&
      (await list.evaluate((node) => node.scrollHeight <= node.clientHeight + 1))
    ) {
      await sidebar(page).getByRole("button", { name: "New notebook", exact: true }).click();
      count++;
      await expand(page);
      await expect(list.getByRole("tab")).toHaveCount(count);
    }
    const dimensions = await list.evaluate((node) => ({
      scrollHeight: node.scrollHeight,
      clientHeight: node.clientHeight,
    }));
    expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.clientHeight + 1);
    const last = await name(page);
    await rowTab(page, last).scrollIntoViewIfNeeded();
    await contextRow(page, last);
    await menuGeometry(page, info, "bottom-row-clamped-context", { count, ...dimensions });
    await list.evaluate((node) => {
      node.scrollTop = 0;
    });
    await expect(notebookMenu(page)).toHaveCount(0);
  }
  expect((await probe(page)).captures).toBe(0);
  expect((await probe(page)).writes).toHaveLength(0);
});

test("T-P26-WA04 unrelated retained analysis and menu scroll keep the context owner while anchor and viewport scroll dismiss", async ({
  page,
}, info) => {
  const { a, b } = await twoBooks(page);
  await collapse(page);
  await contextRow(page, a.name);
  const items = notebookMenu(page).getByRole("menuitem");
  const preserved = async () => {
    await expect(items).toHaveCount(6);
    await expect(items.first()).toBeFocused();
    await expect(rowTab(page, a.name)).toHaveAttribute("aria-selected", "true");
    await expect(active(page)).toHaveAttribute("data-owner-id", a.owner!);
  };
  const hiddenB = page.locator(`.notebook-runtime[data-owner-id="${b.owner}"]`);
  await expect(hiddenB).toHaveAttribute("hidden", "");
  await expect(hiddenB).toHaveAttribute("inert", "");
  const oldGrid = hiddenB.locator(".virtual-grid").first();
  const oldTarget = await oldGrid.evaluate((node) => {
    const runtime = node.closest<HTMLElement>(".notebook-runtime")!;
    const target = {
      owner: runtime.dataset.ownerId,
      hidden: runtime.hidden,
      role: node.getAttribute("role"),
      className: node.className,
    };
    node.dispatchEvent(new Event("scroll", { bubbles: false }));
    return target;
  });
  expect(oldTarget.owner).toBe(b.owner);
  expect(oldTarget.hidden).toBe(true);
  await preserved();
  const activeTarget = await active(page)
    .locator(".virtual-grid")
    .first()
    .evaluate((node) => {
      const owner = node.closest<HTMLElement>(".notebook-runtime")!.dataset.ownerId;
      node.dispatchEvent(new Event("scroll", { bubbles: false }));
      return owner;
    });
  expect(activeTarget).toBe(a.owner);
  await preserved();
  await notebookMenu(page).evaluate((node) =>
    node.dispatchEvent(new Event("scroll", { bubbles: false })),
  );
  await preserved();
  await menuGeometry(page, info, "context-kept-across-unrelated-scroll", {
    oldTarget,
    activeTarget,
    layer: "deterministic DOM event classification; actual native race has a separate gate",
  });
  await books(page).evaluate((node) => node.dispatchEvent(new Event("scroll", { bubbles: false })));
  await expect(notebookMenu(page)).toHaveCount(0);
  await contextRow(page, a.name);
  await page.evaluate(() => window.dispatchEvent(new Event("scroll")));
  await expect(notebookMenu(page)).toHaveCount(0);
  await contextRow(page, a.name);
  await page.evaluate(() => document.dispatchEvent(new Event("scroll")));
  await expect(notebookMenu(page)).toHaveCount(0);
  await expect(rowTab(page, a.name)).toHaveAttribute("aria-selected", "true");
  expect((await probe(page)).captures).toBe(0);
  expect((await probe(page)).writes).toHaveLength(0);
});

test("T-P26-WA05 pending row save blocks reentrant context and direct close without changing the other owner", async ({
  page,
}) => {
  const { a, b } = await twoBooks(page);
  await expand(page);
  await contextRow(page, a.name);
  const pathA = "C:/notebooks/Held row A.dvnb",
    pathB = "C:/notebooks/Active row B.dvnb";
  await queueSave(page, pathA, true);
  await notebookMenu(page).getByRole("menuitem", { name: "Save as", exact: true }).click();
  await saveOptions(page).getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect.poll(async () => (await probe(page)).held).toBe(true);
  await expect(directClose(page, a.name, true)).toBeDisabled();
  await expect(
    sidebar(page).getByRole("button", {
      name: `Notebook options ${a.name}`,
      exact: true,
      includeHidden: true,
    }),
  ).toBeDisabled();
  await rowTab(page, a.name).click({ button: "right" });
  await expect(notebookMenu(page)).toHaveCount(0);
  await expect(guard(page)).toHaveCount(0);
  await selectBook(page, b.name);
  await surface(page, "SQL");
  await expect(editor(page)).toHaveText("SELECT 'row_actions_B' AS marker;");
  await queueSave(page, pathB);
  await page.keyboard.press("Control+s");
  await saveOptions(page).getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect(active(page).getByLabel("Notebook status", { exact: true })).not.toContainText(
    "Unsaved changes",
  );
  await page.evaluate(() =>
    (Reflect.get(window, "__workspaceActionProbe") as ActionProbe).release?.(),
  );
  await expect(rowTab(page, "Held row A.dvnb")).toHaveAttribute("data-dirty", "false");
  expect((await probe(page)).writes).toEqual([
    { path: pathA, owner: a.owner },
    { path: pathB, owner: b.owner },
  ]);
  expect((await probe(page)).captures).toBe(2);
  expect(await name(page)).toBe("Active row B.dvnb");
});

async function chartFixture(page: Page) {
  await setup(page);
  await openData(page);
  await surface(page, "SQL");
  await editor(page).fill("SELECT region, amount FROM orders;");
  await sql(page).getByRole("button", { name: "Run", exact: true }).click();
  await expect(sql(page).getByRole("button", { name: "Run", exact: true })).toBeEnabled();
  await expect(
    sql(page)
      .getByRole("tabpanel", { name: "Results", exact: true })
      .getByRole("grid", { name: "Data preview", exact: true }),
  ).toHaveAttribute("aria-rowcount", "4");
  await surface(page, "Charts");
  for (const title of ["Sales distribution A", "Sales distribution B"]) {
    await charts(page).getByRole("button", { name: "Add chart", exact: true }).click();
    await charts(page)
      .getByRole("combobox", { name: "Data source", exact: true })
      .selectOption({ label: "SQL · Query 1" });
    await charts(page)
      .getByRole("combobox", { name: "Chart type", exact: true })
      .selectOption({ label: "Histogram" });
    await charts(page)
      .getByRole("combobox", { name: "Value", exact: true })
      .selectOption({ label: "amount" });
    const input = charts(page).getByRole("textbox", { name: "Chart title", exact: true });
    await input.fill(title);
    await input.blur();
    await expect(chart(page, title)).toHaveAttribute("data-state", "ready");
    await expect(
      chart(page, title).getByRole("button", { name: "Zoom in", exact: true }),
    ).toBeVisible();
  }
  return { a: chart(page, "Sales distribution A"), b: chart(page, "Sales distribution B") };
}
async function selectTitle(card: Locator, title: string) {
  await card.getByRole("button", { name: title, exact: true }).click();
  await expect(card).toHaveAttribute("data-selected", "true");
}
async function selectedShell(
  page: Page,
  card: Locator,
  target: Locator,
  position?: { x: number; y: number },
) {
  await target.scrollIntoViewIfNeeded();
  if (position)
    expect(
      await target.evaluate((node, point) => {
        const box = node.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + point.x, box.top + point.y);
        return hit !== null && node.contains(hit);
      }, position),
    ).toBe(true);
  await target.click(position ? { position } : undefined);
  await expect(card).toHaveAttribute("data-selected", "true");
  await expect(card).toBeFocused();
  expect(await selectedLabels(page)).toEqual([await card.getAttribute("aria-label")]);
}

test("T-P26-WA06/008 nonplot card shell selects and focuses the exact card for Delete and context actions", async ({
  page,
}, info) => {
  const { a, b } = await chartFixture(page);
  await selectTitle(b, "Sales distribution B");
  await selectedShell(page, a, a.locator(".chart-card-footer .chart-metrics"));
  await selectTitle(b, "Sales distribution B");
  await selectedShell(page, a, a.locator(".chart-zoom-hint"));
  await selectTitle(b, "Sales distribution B");
  await selectedShell(page, a, a.locator(".chart-card-title > p"));
  await picture(page, info, "card-shell-selected-A");
  await charts(page).getByRole("button", { name: "Add chart", exact: true }).click();
  const title = charts(page).getByRole("textbox", { name: "Chart title", exact: true });
  await title.fill("Unconfigured selection draft");
  await title.blur();
  const draft = chart(page, "Unconfigured selection draft");
  await selectTitle(b, "Sales distribution B");
  await selectedShell(page, draft, draft.locator(".chart-plot-placeholder"), { x: 8, y: 8 });
  await selectTitle(b, "Sales distribution B");
  await selectedShell(page, draft, draft.getByRole("status"));
  await page.keyboard.press("Delete");
  await expect(draft).toHaveCount(0);
  await expect(a).toHaveCount(1);
  await expect(b).toHaveCount(1);
  await selectedShell(page, a, a.locator(".chart-card-footer .chart-metrics"));
  await page.keyboard.press("Shift+F10");
  const actions = page.getByRole("menu", { name: "Chart actions", exact: true });
  await expect(actions).toBeVisible();
  await actions.getByRole("menuitem", { name: "Delete Chart", exact: true }).click();
  await expect(a).toHaveCount(0);
  await expect(b).toHaveCount(1);
  await expect(charts(page).getByRole("article")).toHaveCount(1);
});

test("T-P26-WA07/009 plot and interactive card controls keep their own zoom export resize and reorder behavior", async ({
  page,
}, info) => {
  const { a, b } = await chartFixture(page);
  await selectTitle(b, "Sales distribution B");
  await a.getByRole("group", { name: "Plot interaction", exact: true }).click();
  expect(await selectedLabels(page)).toEqual(["Sales distribution B"]);
  await a.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(a.getByRole("button", { name: "Reset zoom", exact: true })).toBeEnabled();
  expect(await selectedLabels(page)).toEqual(["Sales distribution B"]);
  await a.getByRole("button", { name: "Reset zoom", exact: true }).click();
  await expect(a.getByRole("button", { name: "Reset zoom", exact: true })).toBeDisabled();
  const exporter = a.getByRole("button", { name: "Export chart image", exact: true });
  await expect(exporter).toBeEnabled();
  await exporter.click();
  const imageDialog = page.getByRole("dialog", { name: "Export chart image", exact: true });
  await expect(imageDialog).toBeVisible();
  expect(await selectedLabels(page)).toEqual(["Sales distribution B"]);
  await page.keyboard.press("Escape");
  await expect(imageDialog).toBeHidden();
  const resize = a.getByRole("separator", { name: "Resize Sales distribution A", exact: true });
  const oldHeight = Number(await resize.getAttribute("aria-valuenow"));
  await resize.focus();
  await page.keyboard.press("ArrowDown");
  await expect(resize).toHaveAttribute("aria-valuenow", String(Math.min(520, oldHeight + 30)));
  expect(await selectedLabels(page)).toEqual(["Sales distribution B"]);
  await a.getByRole("button", { name: "Move Sales distribution A", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  expect(
    await charts(page)
      .getByRole("article")
      .evaluateAll((cards) => cards.map((card) => card.getAttribute("aria-label"))),
  ).toEqual(["Sales distribution B", "Sales distribution A"]);
  expect(await selectedLabels(page)).toEqual(["Sales distribution B"]);
  await a.getByRole("button", { name: "Edit Sales distribution A", exact: true }).click();
  await expect(a).toHaveAttribute("data-selected", "true");
  await expect(charts(page).getByRole("textbox", { name: "Chart title", exact: true })).toHaveValue(
    "Sales distribution A",
  );
  await picture(page, info, "card-controls-after-zoom-export-resize");
});
