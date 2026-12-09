import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import {
  createEmptyNotebook,
  expectInsideViewport,
  expectNoHorizontalPageOverflow,
} from "./helpers";

// Sidebar geometry/interaction is browser evidence; native IO has a separate gate.
const side = (page: Page) => page.getByTestId("notebook-sidebar");
const books = (page: Page) => side(page).getByRole("tablist", { name: "Notebooks", exact: true });
const active = (page: Page) => page.locator(".notebook-runtime:not([hidden])");
const popup = (page: Page) => page.getByRole("menu", { name: "Notebook", exact: true });
const sql = (page: Page) =>
  active(page).getByRole("region", { name: "SQL workspace", exact: true });
const editor = (page: Page) => sql(page).getByRole("textbox", { name: "SQL editor", exact: true });
const status = (page: Page) => active(page).getByLabel("Notebook status", { exact: true });
const guard = (page: Page) =>
  page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true });
interface SideProbe {
  writes: { path: string; owner?: string }[];
  captures: number;
  owners: Record<string, string | undefined>;
  paths: string[];
}
async function selectedName(page: Page) {
  return (await books(page)
    .getByRole("tab", { selected: true })
    .getAttribute("aria-label"))!.replace(/ · Unsaved changes$/u, "");
}
async function expand(page: Page) {
  if ((await side(page).getAttribute("data-layout")) === "rail")
    await side(page).getByRole("button", { name: "Expand notebook sidebar", exact: true }).click();
}
async function analysis(page: Page) {
  if ((await side(page).getAttribute("data-layout")) === "overlay")
    await side(page)
      .getByRole("button", { name: "Collapse notebook sidebar", exact: true })
      .click();
}
async function surface(page: Page, name: "Data" | "SQL" | "Charts") {
  await analysis(page);
  await active(page)
    .getByRole("button", { name: `${name} workspace`, exact: true })
    .click();
}
async function select(page: Page, label: string) {
  await expand(page);
  await books(page).getByRole("tab").filter({ hasText: label }).click();
  await expect(books(page).getByRole("tab", { selected: true })).toContainText(label);
}
async function rowMenu(page: Page, label: string) {
  await expand(page);
  await side(page)
    .getByRole("button", { name: `Notebook options ${label}`, exact: true })
    .click();
  await expect(popup(page)).toBeVisible();
}
async function installProbe(page: Page) {
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .map((item) => item.name)
      .find((url) => new URL(url).pathname === "/src/notebook/backend.ts");
    if (!url) throw Error("Notebook browser module missing");
    const { defaultNotebookBackend: api } = (await (0, eval)(
      `import(${JSON.stringify(url)})`,
    )) as typeof import("../src/notebook/backend");
    if (!api.isMock) throw Error("Browser-only fixture required");
    const probe: SideProbe = { writes: [], captures: 0, owners: {}, paths: [] };
    Reflect.set(window, "__sidebarProbe", probe);
    const choose = api.choosePath.bind(api);
    api.choosePath = (kind, name) =>
      kind === "save" && probe.paths.length
        ? Promise.resolve(probe.paths.shift()!)
        : choose(kind, name);
    const capture = api.beginCapture.bind(api);
    api.beginCapture = async (request) => {
      const owner = document.querySelector<HTMLElement>(".notebook-runtime:not([hidden])")?.dataset
        .ownerId;
      probe.captures++;
      const result = await capture(request);
      probe.owners[result.captureId] = owner;
      return result;
    };
    const write = api.write.bind(api);
    api.write = (request) => {
      probe.writes.push({ path: request.target.path, owner: probe.owners[request.captureId] });
      return write(request);
    };
  });
}
async function probe(page: Page) {
  return page.evaluate(() => structuredClone(Reflect.get(window, "__sidebarProbe") as SideProbe));
}
async function setup(page: Page) {
  await page.goto("/?mock=sql22");
  await expect(side(page)).toBeVisible();
  await createEmptyNotebook(page);
  await installProbe(page);
}
async function openData(page: Page) {
  await analysis(page);
  await active(page).getByRole("button", { name: "Open file", exact: true }).click();
  await expect(
    active(page).getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab"),
  ).not.toHaveCount(0);
}
async function pair(page: Page) {
  await setup(page);
  await openData(page);
  await surface(page, "SQL");
  await editor(page).fill("SELECT 'sidebar_A' AS marker;");
  const a = {
    label: await selectedName(page),
    owner: await active(page).getAttribute("data-owner-id"),
  };
  await side(page).getByRole("button", { name: "New notebook", exact: true }).click();
  await openData(page);
  await surface(page, "SQL");
  await editor(page).fill("SELECT 'sidebar_B' AS marker;");
  return {
    a,
    b: { label: await selectedName(page), owner: await active(page).getAttribute("data-owner-id") },
  };
}
async function geometry(page: Page, info: TestInfo, name: string, menu = false) {
  await expectNoHorizontalPageOverflow(page);
  await expectInsideViewport(side(page));
  const measure = await page.evaluate(() => {
    const sidebar = document.querySelector<HTMLElement>('[data-testid="notebook-sidebar"]')!;
    const runtime = document.querySelector<HTMLElement>(".notebook-runtime:not([hidden])")!;
    const ids = [...document.querySelectorAll<HTMLElement>("[id]")].map((node) => node.id);
    return {
      viewport: { width: innerWidth, height: innerHeight },
      layout: sidebar.dataset.layout,
      sidebar: sidebar.getBoundingClientRect().toJSON(),
      main: runtime.getBoundingClientRect().toJSON(),
      toolbar: runtime.querySelector(".app-toolbar")!.getBoundingClientRect().toJSON(),
      ids,
    };
  });
  expect(Math.abs(measure.main.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(measure.toolbar.top)).toBeLessThanOrEqual(1);
  expect(new Set(measure.ids).size).toBe(measure.ids.length);
  if (measure.layout === "docked") {
    expect(measure.sidebar.width).toBeGreaterThanOrEqual(160);
    expect(measure.sidebar.width).toBeLessThanOrEqual(320);
    expect(Math.abs(measure.main.left - measure.sidebar.right - 5)).toBeLessThanOrEqual(1);
  } else {
    expect(Math.abs(measure.main.left - 40)).toBeLessThanOrEqual(1);
    expect(Math.abs(measure.main.width - (measure.viewport.width - 40))).toBeLessThanOrEqual(1);
  }
  const items = [];
  if (menu) {
    await expectInsideViewport(popup(page));
    await expect(popup(page).getByRole("menuitem")).toHaveCount(6);
    for (const item of await popup(page).getByRole("menuitem").all()) {
      await expectInsideViewport(item);
      const hit = await item.evaluate((element) => {
        const rect = element.getBoundingClientRect(),
          top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return {
          label: element.textContent,
          rect: rect.toJSON(),
          hit: top !== null && element.contains(top),
        };
      });
      expect(hit.hit, hit.label ?? "menu item").toBe(true);
      items.push(hit);
    }
  }
  const folder = `.tmp/phase-26/multi-notebook/sidebar/ui/${info.project.name}`;
  await mkdir(folder, { recursive: true });
  const image = `${folder}/${name}.png`;
  await page.screenshot({ path: image });
  await writeFile(
    `${folder}/${name}.json`,
    JSON.stringify({ ...measure, items, probe: await probe(page) }, null, 2),
  );
  await info.attach(name, { path: image, contentType: "image/png" });
}

test("T-P26-SB01/004/005/009 sidebar resize/fold is bounded host UI and narrow expansion overlays analysis", async ({
  page,
}, info) => {
  await setup(page);
  const wide = page.viewportSize()!.width > 1100;
  await expect(books(page)).toHaveAttribute("aria-orientation", "vertical");
  await expect(side(page)).toHaveAttribute("data-layout", wide ? "docked" : "rail");
  await expect(status(page)).not.toContainText("Unsaved changes");
  const initial = (await active(page).boundingBox())!;
  if (wide) {
    expect(Math.abs((await side(page).boundingBox())!.width - 220)).toBeLessThanOrEqual(1);
    const splitter = page.getByRole("separator", { name: "Resize notebook sidebar", exact: true });
    const drag = async (delta: number, escape = false) => {
      const rect = (await splitter.boundingBox())!;
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.down();
      await page.mouse.move(rect.x + delta, rect.y + rect.height / 2, { steps: 8 });
      if (escape) await page.keyboard.press("Escape");
      await page.mouse.up();
    };
    await drag(-200);
    await expect(splitter).toHaveAttribute("aria-valuenow", "160");
    await drag(300);
    await expect(splitter).toHaveAttribute("aria-valuenow", "320");
    await drag(-80, true);
    await expect(splitter).toHaveAttribute("aria-valuenow", "320");
    await splitter.dblclick();
    await expect(splitter).toHaveAttribute("aria-valuenow", "220");
    await splitter.focus();
    await page.keyboard.press("Home");
    await expect(splitter).toHaveAttribute("aria-valuenow", "160");
    await page.keyboard.press("End");
    await expect(splitter).toHaveAttribute("aria-valuenow", "320");
    await page.keyboard.press("ArrowLeft");
    expect(Number(await splitter.getAttribute("aria-valuenow"))).toBeLessThan(320);
    await page.keyboard.press("ArrowRight");
    await expect(splitter).toHaveAttribute("aria-valuenow", "320");
    await splitter.dblclick();
    await expect(splitter).toHaveAttribute("aria-valuenow", "220");
    await side(page)
      .getByRole("button", { name: "Collapse notebook sidebar", exact: true })
      .click();
    await expect(side(page)).toHaveAttribute("data-layout", "rail");
    expect(Math.abs((await side(page).boundingBox())!.width - 40)).toBeLessThanOrEqual(1);
    await expand(page);
  } else {
    expect(Math.abs((await side(page).boundingBox())!.width - 40)).toBeLessThanOrEqual(1);
    await expand(page);
    await expect(side(page)).toHaveAttribute("data-layout", "overlay");
    expect(Math.abs((await side(page).boundingBox())!.width - 220)).toBeLessThanOrEqual(1);
    const expanded = (await active(page).boundingBox())!;
    expect(Math.abs(expanded.x - initial.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(expanded.width - initial.width)).toBeLessThanOrEqual(1);
  }
  await geometry(page, info, wide ? "docked-resize-reset" : "narrow-overlay");
  if (!wide) {
    await page
      .getByRole("button", { name: "Collapse notebook sidebar overlay", exact: true })
      .click();
    await expect(side(page)).toHaveAttribute("data-layout", "rail");
    await expect(
      side(page).getByRole("button", { name: "Expand notebook sidebar", exact: true }),
    ).toBeFocused();
  }
  await expect(status(page)).not.toContainText("Unsaved changes");
  expect((await probe(page)).captures).toBe(0);
  expect((await probe(page)).writes).toHaveLength(0);
  const data = active(page).getByRole("button", { name: "Data workspace", exact: true });
  await expectInsideViewport(data);
  await data.click();
});

test("T-P26-SB02/003/008 inactive row menu targets that notebook and dirty Cancel retains connected focus", async ({
  page,
}, info) => {
  const { a, b } = await pair(page);
  await rowMenu(page, a.label);
  expect(await selectedName(page)).toBe(a.label);
  await page.keyboard.press("Control+s");
  await expect(popup(page)).toHaveCount(0);
  const keyboardSave = page.getByRole("dialog", { name: "Save notebook options", exact: true });
  await expect(keyboardSave).toBeVisible();
  expect(
    await keyboardSave
      .getByRole("button", { name: "Save notebook", exact: true })
      .evaluate((button) => {
        const box = button.getBoundingClientRect(),
          hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return hit !== null && button.contains(hit);
      }),
  ).toBe(true);
  await keyboardSave.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    side(page).getByRole("button", { name: `Notebook options ${a.label}`, exact: true }),
  ).toBeFocused();
  await rowMenu(page, a.label);
  await geometry(page, info, "inactive-row-menu-owner-A", true);
  const target = "C:/notebooks/sidebar-owner-A.dvnb";
  await page.evaluate(
    (path) => (Reflect.get(window, "__sidebarProbe") as SideProbe).paths.push(path),
    target,
  );
  await popup(page).getByRole("menuitem", { name: "Save as", exact: true }).click();
  const options = page.getByRole("dialog", { name: "Save notebook options", exact: true });
  await options.getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect(status(page)).not.toContainText("Unsaved changes");
  expect((await probe(page)).writes).toEqual([{ path: target, owner: a.owner }]);
  await rowMenu(page, b.label);
  expect(await selectedName(page)).toBe(b.label);
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
  await expect(
    side(page).getByRole("button", { name: `Notebook options ${b.label}`, exact: true }),
  ).toBeFocused();
  await rowMenu(page, b.label);
  await popup(page).getByRole("menuitem", { name: "Close notebook", exact: true }).click();
  await expect(guard(page)).toContainText(b.label);
  await guard(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    side(page).getByRole("button", { name: `Notebook options ${b.label}`, exact: true }),
  ).toBeFocused();
  await analysis(page);
  await expect(editor(page)).toHaveText("SELECT 'sidebar_B' AS marker;");
  await select(page, "sidebar-owner-A.dvnb");
  await surface(page, "SQL");
  await expect(editor(page)).toHaveText("SELECT 'sidebar_A' AS marker;");
  await expect(books(page).getByRole("tab")).toHaveCount(2);
});

test("T-P26-SB03/006 sidebar plain keys never mutate table selections or delete selected chart cards", async ({
  page,
}, info) => {
  const { a, b } = await pair(page);
  await select(page, a.label);
  await surface(page, "Data");
  const data = active(page).getByRole("grid", { name: "Data preview", exact: true });
  await data.locator('[data-grid-row="1"][data-grid-column="1"]').click();
  const range = async (grid: typeof data) =>
    Promise.all(
      ["top", "bottom", "left", "right"].map((edge) => grid.getAttribute(`data-selection-${edge}`)),
    );
  const dataRange = await range(data);
  await geometry(page, info, "sidebar-data");
  await select(page, b.label);
  await surface(page, "SQL");
  await editor(page).fill("SELECT 1 AS amount;");
  await sql(page).getByRole("button", { name: "Run", exact: true }).click();
  const result = sql(page)
    .getByRole("tabpanel", { name: "Results", exact: true })
    .getByRole("grid", { name: "Data preview", exact: true });
  await expect(result).toHaveAttribute("aria-rowcount", "4");
  const first = result.locator('[data-grid-row="0"][data-grid-column="0"]');
  const clearance = await first.evaluate((cell) => {
    const grid = cell.closest<HTMLElement>('[role="grid"]')!;
    return {
      bottom: cell.getBoundingClientRect().bottom,
      safe:
        grid.getBoundingClientRect().top +
        grid.clientHeight -
        Number(grid.dataset.bottomClearance) +
        1,
    };
  });
  expect(clearance.bottom).toBeLessThanOrEqual(clearance.safe);
  await result.locator('[data-grid-row="1"][data-grid-column="0"]').click();
  const sqlRange = await range(result);
  await geometry(page, info, "sidebar-sql-first-row");
  await expand(page);
  await books(page).getByRole("tab", { selected: true }).focus();
  await page.keyboard.press("Home");
  await expect(books(page).getByRole("tab", { selected: true })).toContainText(a.label);
  await surface(page, "Data");
  expect(
    await range(active(page).getByRole("grid", { name: "Data preview", exact: true })),
  ).toEqual(dataRange);
  await expand(page);
  await books(page).getByRole("tab", { selected: true }).focus();
  await page.keyboard.press("End");
  await expect(books(page).getByRole("tab", { selected: true })).toContainText(b.label);
  await surface(page, "SQL");
  expect(await range(result)).toEqual(sqlRange);
  await surface(page, "Charts");
  const charts = active(page).getByRole("region", { name: "Charts workspace", exact: true });
  await charts.getByRole("button", { name: "Add chart", exact: true }).click();
  const cards = charts.getByRole("article");
  await expect(cards).toHaveCount(1);
  await expand(page);
  await books(page).getByRole("tab", { selected: true }).focus();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  await expect(cards).toHaveCount(1);
  await page.keyboard.press("ArrowUp");
  await expect(books(page).getByRole("tab", { selected: true })).toContainText(a.label);
  await page.keyboard.press("ArrowDown");
  await expect(books(page).getByRole("tab", { selected: true })).toContainText(b.label);
  await analysis(page);
  await expect(cards).toHaveCount(1);
  await geometry(page, info, "sidebar-charts-settings");
});

test("T-P26-SB07 bounded empty notebook list scroll keeps last row menu and Home/End reachable", async ({
  page,
}, info) => {
  test.skip(
    page.viewportSize()!.width !== 800,
    "Representative minimum-height list scrolling; not a64-heavy-workspace benchmark",
  );
  await setup(page);
  await expand(page);
  const list = books(page);
  let count = 1;
  while (
    count < 16 &&
    (await list.evaluate((node) => node.scrollHeight <= node.clientHeight + 1))
  ) {
    await side(page).getByRole("button", { name: "New notebook", exact: true }).click();
    count++;
    await expand(page);
    await expect(list.getByRole("tab")).toHaveCount(count);
  }
  const dimensions = await list.evaluate((node) => ({
    scrollHeight: node.scrollHeight,
    clientHeight: node.clientHeight,
  }));
  expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.clientHeight + 1);
  expect(count).toBeLessThanOrEqual(16);
  await list.getByRole("tab", { selected: true }).focus();
  await page.keyboard.press("Home");
  await expect(list.getByRole("tab").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(list.getByRole("tab").last()).toHaveAttribute("aria-selected", "true");
  const last = await selectedName(page);
  await expand(page);
  const option = side(page).getByRole("button", { name: `Notebook options ${last}`, exact: true });
  await option.scrollIntoViewIfNeeded();
  await option.click();
  await geometry(page, info, "last-row-popup-after-scroll", true);
  const folder = `.tmp/phase-26/multi-notebook/sidebar/ui/${info.project.name}`;
  await writeFile(
    `${folder}/list-scroll-fixture.json`,
    JSON.stringify({ count, ...dimensions }, null, 2),
  );
  expect((await probe(page)).captures).toBe(0);
  expect((await probe(page)).writes).toHaveLength(0);
});
