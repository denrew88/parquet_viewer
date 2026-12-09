import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import {
  createEmptyNotebook,
  expectInsideViewport,
  expectNoHorizontalPageOverflow,
} from "./helpers";

// Browser-only portal/focus/routing evidence. Actual native IO is a separate gate.
interface UiProbe {
  calls: { method: "capture" | "write"; owner?: string; path?: string }[];
  captureOwners: Record<string, string | undefined>;
  paths: string[];
  holdPath?: string;
  release?: () => void;
}
const bar = (page: Page) => page.getByTestId("notebook-sidebar");
const tabs = (page: Page) => page.getByRole("tablist", { name: "Notebooks", exact: true });
const active = (page: Page) => page.locator(".notebook-runtime:not([hidden])");
const trigger = (page: Page) =>
  bar(page)
    .getByRole("tab", { selected: true, includeHidden: true })
    .locator("..")
    .getByRole("button", { name: /^Notebook options /, includeHidden: true });
const menu = (page: Page) => page.getByRole("menu", { name: "Notebook", exact: true });
const status = (page: Page) => active(page).getByLabel("Notebook status", { exact: true });
const sql = (page: Page) =>
  active(page).getByRole("region", { name: "SQL workspace", exact: true });
const editor = (page: Page) => sql(page).getByRole("textbox", { name: "SQL editor", exact: true });
const guard = (page: Page) =>
  page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true });
const saveOptions = (page: Page) =>
  page.getByRole("dialog", { name: "Save notebook options", exact: true });
const workspace = (page: Page, name: "Data" | "SQL" | "Charts") =>
  active(page).getByRole("button", { name: `${name} workspace`, exact: true });

async function name(page: Page) {
  return (await tabs(page)
    .getByRole("tab", { selected: true })
    .getAttribute("aria-label"))!.replace(/ · Unsaved changes$/u, "");
}
async function chooseBook(page: Page, label: string) {
  await expandSidebar(page);
  const tab = tabs(page).getByRole("tab").filter({ hasText: label });
  await expect(tab).toHaveCount(1);
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}
async function action(page: Page, label: string) {
  if (["New notebook", "Open notebook"].includes(label)) {
    await bar(page).getByRole("button", { name: label, exact: true }).click();
    return;
  }
  await openMenu(page);
  await menu(page).getByRole("menuitem", { name: label, exact: true }).click();
}
async function expandSidebar(page: Page) {
  if ((await bar(page).getAttribute("data-layout")) === "rail")
    await bar(page).getByRole("button", { name: "Expand notebook sidebar", exact: true }).click();
}
async function openMenu(page: Page) {
  await expandSidebar(page);
  await trigger(page).click();
}
async function clickWorkspace(page: Page, name: "Data" | "SQL" | "Charts") {
  if ((await bar(page).getAttribute("data-layout")) === "overlay")
    await bar(page).getByRole("button", { name: "Collapse notebook sidebar", exact: true }).click();
  await workspace(page, name).click();
}
async function installProbe(page: Page) {
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .find((url) => new URL(url).pathname === "/src/notebook/backend.ts");
    if (!url) throw new Error("Loaded notebook backend module is required.");
    const { defaultNotebookBackend: api } = (await (0, eval)(
      `import(${JSON.stringify(url)})`,
    )) as typeof import("../src/notebook/backend");
    if (!api.isMock) throw new Error("Browser fixture instrumentation must not touch native IO.");
    const probe: UiProbe = { calls: [], captureOwners: {}, paths: [] };
    Reflect.set(window, "__notebookUiProbe", probe);
    const choose = api.choosePath.bind(api);
    api.choosePath = (kind, fallback) =>
      kind === "save" && probe.paths.length
        ? Promise.resolve(probe.paths.shift()!)
        : choose(kind, fallback);
    const capture = api.beginCapture.bind(api);
    api.beginCapture = async (request) => {
      const owner = document.querySelector<HTMLElement>(".notebook-runtime:not([hidden])")?.dataset
        .ownerId;
      probe.calls.push({ method: "capture", owner });
      const result = await capture(request);
      probe.captureOwners[result.captureId] = owner;
      return result;
    };
    const write = api.write.bind(api);
    api.write = async (request) => {
      probe.calls.push({
        method: "write",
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
    const probe = Reflect.get(window, "__notebookUiProbe") as UiProbe;
    return { calls: probe.calls, held: Boolean(probe.release) };
  });
}
async function twoBooks(page: Page) {
  await page.goto("/?mock=sql22");
  await expect(bar(page)).toBeVisible();
  await createEmptyNotebook(page);
  await installProbe(page);
  const setup = async (draft: string) => {
    await active(page).getByRole("button", { name: "Open file", exact: true }).click();
    await expect(
      active(page).getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab"),
    ).not.toHaveCount(0);
    await clickWorkspace(page, "SQL");
    await editor(page).fill(draft);
    return { label: await name(page), owner: await active(page).getAttribute("data-owner-id") };
  };
  const a = await setup("SELECT 'top_menu_A' AS marker;");
  await action(page, "New notebook");
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  const b = await setup("SELECT 'top_menu_B' AS marker;");
  expect(a.owner).not.toBe(b.owner);
  return { a, b };
}
async function queuePath(page: Page, path: string, hold = false) {
  await page.evaluate(
    ({ path, hold }) => {
      const probe = Reflect.get(window, "__notebookUiProbe") as UiProbe;
      probe.paths.push(path);
      if (hold) probe.holdPath = path;
    },
    { path, hold },
  );
}
async function saveAs(page: Page, path: string) {
  await queuePath(page, path);
  await action(page, "Save as");
  await saveOptions(page).getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect(saveOptions(page)).toBeHidden();
  await expect(status(page)).not.toContainText("Unsaved changes");
}
async function recordGeometry(page: Page, info: TestInfo, state: string, checkItems = false) {
  await expectNoHorizontalPageOverflow(page);
  await expectInsideViewport(bar(page));
  if (checkItems) await expectInsideViewport(trigger(page));
  await expect(page.getByRole("button", { name: "Notebook", exact: true })).toHaveCount(0);
  await expect(
    active(page).locator(".app-toolbar").getByRole("button", { name: "Notebook", exact: true }),
  ).toHaveCount(0);
  const geometry = await page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('[aria-label="Notebook controls"]')!;
    const tabs = document.querySelector<HTMLElement>('[role="tablist"][aria-label="Notebooks"]')!;
    const runtime = document.querySelector<HTMLElement>(".notebook-runtime:not([hidden])")!;
    const toolbar = runtime.querySelector<HTMLElement>(".app-toolbar")!;
    const ids = [...document.querySelectorAll<HTMLElement>("[id]")].map((node) => node.id);
    return {
      viewport: { width: innerWidth, height: innerHeight },
      bar: bar.getBoundingClientRect().toJSON(),
      layout: bar.dataset.layout,
      tabs: tabs.getBoundingClientRect().toJSON(),
      toolbar: toolbar.getBoundingClientRect().toJSON(),
      ids,
      font: getComputedStyle(tabs.querySelector<HTMLElement>('[role="tab"]')!).fontSize,
    };
  });
  expect(Math.abs(geometry.bar.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.toolbar.top)).toBeLessThanOrEqual(1);
  await expect(tabs(page)).toHaveAttribute("aria-orientation", "vertical");
  expect(new Set(geometry.ids).size).toBe(geometry.ids.length);
  const items = [];
  if (checkItems) {
    await expect(menu(page)).toHaveCount(1);
    await expectInsideViewport(menu(page));
    for (const item of await menu(page).getByRole("menuitem").all()) {
      await expectInsideViewport(item);
      const geometry = await item.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return {
          label: node.textContent,
          box: box.toJSON(),
          hit: hit !== null && node.contains(hit),
        };
      });
      expect(geometry.hit, `${geometry.label} must not be clipped below the Notebook bar`).toBe(
        true,
      );
      items.push(geometry);
    }
    expect(items.length).toBe(6);
  }
  const folder = `.tmp/phase-26/multi-notebook/ui-followup/ui/${info.project.name}`;
  await mkdir(folder, { recursive: true });
  const screenshot = `${folder}/${state}.png`;
  await page.screenshot({ path: screenshot });
  await writeFile(
    `${folder}/${state}.json`,
    JSON.stringify({ ...geometry, items, probe: await probe(page) }, null, 2),
  );
  await info.attach(state, { path: screenshot, contentType: "image/png" });
}

test("T-P26-NUI01/003/004/005 owner-bound row menu stays singular, unclipped and keyboard reachable", async ({
  page,
}, info) => {
  const { a, b } = await twoBooks(page);
  await expandSidebar(page);
  await expect(trigger(page)).toHaveCount(1);
  await expect(
    page.locator(".notebook-runtime[hidden]").getByRole("menu", { includeHidden: true }),
  ).toHaveCount(0);
  await trigger(page).focus();
  await page.keyboard.press("Enter");
  const items = menu(page).getByRole("menuitem");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await recordGeometry(page, info, "top-menu-open", true);
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await expect(trigger(page)).toBeFocused();
  await openMenu(page);
  await chooseBook(page, a.label);
  await expect(menu(page)).toHaveCount(0);
  await expect(trigger(page)).toHaveCount(1);
  await expect(editor(page)).toHaveText("SELECT 'top_menu_A' AS marker;");
  await openMenu(page);
  await bar(page).getByText("Notebooks", { exact: true }).click();
  await expect(menu(page)).toHaveCount(0);
  for (let index = 0; index < 3; index++) {
    await chooseBook(page, b.label);
    await chooseBook(page, a.label);
  }
  await chooseBook(page, b.label);
  await expandSidebar(page);
  const close = trigger(page);
  await close.click();
  await menu(page).getByRole("menuitem", { name: "Close notebook", exact: true }).click();
  await expect(guard(page)).toContainText(b.label);
  await expectInsideViewport(guard(page));
  await recordGeometry(page, info, "top-menu-dirty-close");
  await guard(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(guard(page)).toHaveCount(0);
  await expect(close).toBeFocused();
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  await expect(editor(page)).toHaveText("SELECT 'top_menu_B' AS marker;");
  expect((await probe(page)).calls).toHaveLength(0);
});

test("T-P26-NUI02/007 pending top-menu Save stays owned while active Ctrl+S saves the other notebook once", async ({
  page,
}, info) => {
  const { a, b } = await twoBooks(page);
  const pathA = "C:/notebooks/Notebook A top menu.dvnb",
    pathB = "C:/notebooks/Notebook B top menu.dvnb";
  await chooseBook(page, a.label);
  await queuePath(page, pathA, true);
  await action(page, "Save as");
  await saveOptions(page).getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect.poll(async () => (await probe(page)).held).toBe(true);
  await chooseBook(page, b.label);
  await expect(trigger(page)).toBeEnabled();
  await expect(editor(page)).toHaveText("SELECT 'top_menu_B' AS marker;");
  await recordGeometry(page, info, "top-menu-pending-save-other-book");
  await queuePath(page, pathB);
  await page.keyboard.press("Control+s");
  await saveOptions(page).getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect(status(page)).not.toContainText("Unsaved changes");
  const savedB = await name(page);
  await page.evaluate(() => (Reflect.get(window, "__notebookUiProbe") as UiProbe).release?.());
  await expect
    .poll(async () =>
      tabs(page).getByRole("tab").filter({ hasText: "Notebook A top menu.dvnb" }).count(),
    )
    .toBe(1);
  const writes = (await probe(page)).calls.filter((call) => call.method === "write");
  expect(writes).toEqual([
    { method: "write", path: pathA, owner: a.owner },
    { method: "write", path: pathB, owner: b.owner },
  ]);
  expect((await probe(page)).calls.filter((call) => call.method === "capture")).toHaveLength(2);
  expect(await name(page)).toBe(savedB);
  await expect(editor(page)).toHaveText("SELECT 'top_menu_B' AS marker;");
  await chooseBook(page, "Notebook A top menu.dvnb");
  await expect(status(page)).not.toContainText("Unsaved changes");
  await expect(editor(page)).toHaveText("SELECT 'top_menu_A' AS marker;");
});

test("T-P26-NUI01/006/009 restored clean Charts and dirty SQL keep the workspace toolbar fixed", async ({
  page,
}, info) => {
  await twoBooks(page);
  await clickWorkspace(page, "Charts");
  await saveAs(page, "C:/notebooks/매출 분석 — 아주 긴 Notebook 이름으로 도구모음 고정 확인.dvnb");
  await openMenu(page);
  await menu(page).getByRole("menuitem", { name: "Close notebook", exact: true }).click();
  await action(page, "Open notebook");
  await expect(
    active(page).getByText("Notebook opened. Saved SQL has not been executed.", { exact: true }),
  ).toBeVisible();
  await expect(workspace(page, "Charts")).toHaveAttribute("aria-pressed", "true");
  await expect(status(page)).not.toContainText("Unsaved changes");
  const labels = ["Data", "SQL", "Charts"] as const;
  const positions = async () =>
    Promise.all(
      labels.map(async (label) => ({ label, box: await workspace(page, label).boundingBox() })),
    );
  const before = await positions();
  await clickWorkspace(page, "SQL");
  await expect(status(page)).toContainText("Unsaved changes");
  await editor(page).fill("SELECT 'authored_after_restore' AS marker;");
  const after = await positions();
  for (let index = 0; index < before.length; index++) {
    expect(before[index].box).not.toBeNull();
    expect(after[index].box).not.toBeNull();
    for (const edge of ["x", "y", "width", "height"] as const)
      expect(Math.abs(after[index].box![edge] - before[index].box![edge])).toBeLessThanOrEqual(1);
  }
  const statusAccessibility = await status(page).evaluate((node) => {
    const chain: HTMLElement[] = [];
    for (let element = node as HTMLElement | null; element; element = element.parentElement)
      chain.push(element);
    return {
      excluded: chain.some(
        (element) =>
          element.hidden ||
          element.inert ||
          element.getAttribute("aria-hidden") === "true" ||
          getComputedStyle(element).display === "none" ||
          getComputedStyle(element).visibility === "hidden",
      ),
      clipped: chain.some((element) => {
        const box = element.getBoundingClientRect(),
          css = getComputedStyle(element);
        return (
          css.clip !== "auto" ||
          css.clipPath !== "none" ||
          (css.display !== "contents" &&
            box.width <= 2 &&
            box.height <= 2 &&
            [css.overflow, css.overflowX, css.overflowY].some((value) =>
              ["hidden", "clip"].includes(value),
            )) ||
          box.right < 0
        );
      }),
    };
  });
  expect(statusAccessibility).toEqual({ excluded: false, clipped: true });
  await openMenu(page);
  await recordGeometry(page, info, "top-menu-restored-long-name-dirty-sql", true);
  await page.keyboard.press("Escape");
  await expect(trigger(page)).toBeFocused();
});
