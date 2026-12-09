import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import {
  createEmptyNotebook,
  expectInsideViewport,
  expectNoHorizontalPageOverflow,
} from "./helpers";

interface FriendlyProbe {
  captures: number;
  writes: string[];
  opens: number;
  paths: string[];
  dataSelects: number;
  cancelData: boolean;
}
const sidebar = (page: Page) => page.getByTestId("notebook-sidebar");
const welcome = (page: Page) => page.getByTestId("notebook-welcome");
const tabs = (page: Page) => sidebar(page).getByRole("tablist", { name: "Notebooks", exact: true });
const active = (page: Page) => page.locator(".notebook-runtime:not([hidden])");
const status = (page: Page) => active(page).getByLabel("Notebook status", { exact: true });
const editor = (page: Page) =>
  active(page).getByRole("textbox", { name: "SQL editor", exact: true });
const saveOptions = (page: Page) =>
  page.getByRole("dialog", { name: "Save notebook options", exact: true });
const guard = (page: Page) =>
  page.getByRole("dialog", { name: "Unsaved notebook changes", exact: true });
async function expand(page: Page) {
  if ((await sidebar(page).getAttribute("data-layout")) === "rail")
    await sidebar(page)
      .getByRole("button", { name: "Expand notebook sidebar", exact: true })
      .click();
}
async function analysis(page: Page) {
  if ((await sidebar(page).getAttribute("data-layout")) === "overlay")
    await sidebar(page)
      .getByRole("button", { name: "Collapse notebook sidebar", exact: true })
      .click();
}
async function surface(page: Page, name: "Data" | "SQL" | "Charts") {
  await analysis(page);
  await active(page)
    .getByRole("button", { name: `${name} workspace`, exact: true })
    .click();
}
async function menu(page: Page, action: string) {
  await expand(page);
  await tabs(page)
    .getByRole("tab", { selected: true })
    .locator("..")
    .getByRole("button", { name: /^Notebook options / })
    .click();
  await page
    .getByRole("menu", { name: "Notebook", exact: true })
    .getByRole("menuitem", { name: action, exact: true })
    .click();
}
async function close(page: Page, name: string) {
  await expand(page);
  await sidebar(page)
    .getByRole("button", { name: `Close notebook ${name}`, exact: true })
    .click();
}
async function labels(page: Page) {
  return tabs(page)
    .getByRole("tab")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("aria-label")!.replace(/ · Unsaved changes$/u, "")),
    );
}
async function zero(page: Page) {
  await expect(tabs(page).getByRole("tab")).toHaveCount(0);
  await expect(page.locator(".notebook-runtime")).toHaveCount(0);
  await expect(
    welcome(page).getByRole("heading", { name: "Welcome to Data Viewer", exact: true }),
  ).toBeVisible();
}
async function filesReady(page: Page) {
  await expect(
    active(page).getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab"),
  ).not.toHaveCount(0);
}
async function setup(page: Page) {
  await page.goto("/?mock=sql22");
  await zero(page);
  await page.evaluate(async () => {
    const resources = performance.getEntriesByType("resource").map((item) => item.name);
    const notebookUrl = resources.find(
        (url) => new URL(url).pathname === "/src/notebook/backend.ts",
      ),
      dataUrl = resources.find((url) => new URL(url).pathname === "/src/backend.ts");
    if (!notebookUrl || !dataUrl)
      throw Error("Browser modules are required before instrumentation");
    const { defaultNotebookBackend: api } = (await (0, eval)(
      `import(${JSON.stringify(notebookUrl)})`,
    )) as typeof import("../src/notebook/backend");
    const { browserMockBackend: data } = (await (0, eval)(
      `import(${JSON.stringify(dataUrl)})`,
    )) as typeof import("../src/backend");
    if (!api.isMock) throw Error("UI probe is browser only");
    const p: FriendlyProbe = {
      captures: 0,
      writes: [],
      opens: 0,
      paths: [],
      dataSelects: 0,
      cancelData: false,
    };
    Reflect.set(window, "__friendlyProbe", p);
    const choose = api.choosePath.bind(api);
    api.choosePath = (kind, name) => {
      if (kind === "open") p.opens++;
      return kind === "save" && p.paths.length
        ? Promise.resolve(p.paths.shift()!)
        : choose(kind, name);
    };
    const capture = api.beginCapture.bind(api);
    api.beginCapture = (request) => {
      p.captures++;
      return capture(request);
    };
    const write = api.write.bind(api);
    api.write = (request) => {
      p.writes.push(request.target.path);
      return write(request);
    };
    const select = data.selectDataFilePath.bind(data);
    data.selectDataFilePath = (requestId, owner) => {
      p.dataSelects++;
      return p.cancelData ? Promise.resolve(null) : select(requestId, owner);
    };
  });
}
async function probe(page: Page) {
  return page.evaluate(() =>
    structuredClone(Reflect.get(window, "__friendlyProbe") as FriendlyProbe),
  );
}
async function picture(page: Page, info: TestInfo, state: string) {
  await expectNoHorizontalPageOverflow(page);
  await expectInsideViewport(sidebar(page));
  const navigator = await sidebar(page).evaluate((node) => {
    const content = [
      ...node.querySelectorAll<HTMLElement>(
        ".notebook-sidebar-heading, .notebook-sidebar-actions, .notebook-sidebar-books, .notebook-tabs-list",
      ),
    ];
    const separator = node.querySelector<HTMLElement>(".notebook-sidebar-resizer");
    const main = document.querySelector<HTMLElement>(
      ".notebook-runtime:not([hidden]), [data-testid='notebook-welcome']",
    );
    return {
      layout: node.getAttribute("data-layout"),
      rect: node.getBoundingClientRect().toJSON(),
      separator: separator?.getBoundingClientRect().toJSON() ?? null,
      main: main?.getBoundingClientRect().toJSON() ?? null,
      content: content.map((item) => ({
        className: item.className,
        clientWidth: item.clientWidth,
        scrollWidth: item.scrollWidth,
        rect: item.getBoundingClientRect().toJSON(),
      })),
      buttons: [...node.querySelectorAll<HTMLButtonElement>("button")]
        .map((button) => button.getBoundingClientRect().toJSON())
        .filter((box) => box.width > 0 && box.height > 0),
    };
  });
  expect(navigator.rect.width).toBe(navigator.layout === "rail" ? 40 : 220);
  for (const content of navigator.content)
    expect(content.scrollWidth, content.className).toBeLessThanOrEqual(content.clientWidth + 1);
  for (const button of navigator.buttons) {
    expect(button.left).toBeGreaterThanOrEqual(navigator.rect.left);
    expect(button.right).toBeLessThanOrEqual(navigator.rect.right + 1);
  }
  if (navigator.layout === "rail") expect(navigator.separator).toBeNull();
  else {
    expect(navigator.separator).not.toBeNull();
    expect(navigator.separator!.width).toBe(5);
    expect(Math.abs(navigator.separator!.left - navigator.rect.right)).toBeLessThanOrEqual(1);
    expect(navigator.separator!.right).toBeLessThanOrEqual(page.viewportSize()!.width);
    if (navigator.layout === "docked")
      expect(Math.abs(navigator.main!.left - navigator.separator!.right)).toBeLessThanOrEqual(1);
  }
  if (navigator.layout !== "docked") expect(navigator.main!.left).toBe(40);
  const panels = [
    ...((await welcome(page).count()) ? [welcome(page)] : []),
    ...(await page.getByRole("dialog").all()),
  ];
  const bounds = [];
  const modalActions = [];
  for (const panel of panels) {
    await expectInsideViewport(panel);
    if ((await panel.getAttribute("role")) === "dialog") {
      const body = panel.locator(":scope > .notebook-modal-body");
      const footer = panel.locator(":scope > .notebook-modal-actions > footer");
      await expect(body).toHaveCount(1);
      await expect(footer).toHaveCount(1);
      const snapshot = () =>
        panel.evaluate((node) => {
          const heading = node.querySelector<HTMLElement>(":scope > h2")!,
            content = node.querySelector<HTMLElement>(":scope > .notebook-modal-body")!,
            actions = node.querySelector<HTMLElement>(":scope > .notebook-modal-actions > footer")!;
          return {
            heading: heading.getBoundingClientRect().toJSON(),
            body: content.getBoundingClientRect().toJSON(),
            footer: actions.getBoundingClientRect().toJSON(),
            scrollTop: content.scrollTop,
            maxScroll: content.scrollHeight - content.clientHeight,
            lastContent: content.lastElementChild?.getBoundingClientRect().toJSON() ?? null,
            buttons: [...actions.querySelectorAll<HTMLButtonElement>("button")].map((button) => {
              const box = button.getBoundingClientRect(),
                hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
              return {
                name: button.textContent,
                rect: box.toJSON(),
                hittable: hit !== null && button.contains(hit),
              };
            }),
          };
        });
      const initial = await snapshot();
      const checkActions = (value: typeof initial) => {
        expect(value.buttons.length).toBeGreaterThan(0);
        expect(value.body.top).toBeGreaterThanOrEqual(value.heading.bottom - 1);
        expect(value.body.bottom).toBeLessThanOrEqual(value.footer.top + 1);
        for (const button of value.buttons) {
          expect(button.rect.top, button.name ?? "footer button").toBeGreaterThanOrEqual(0);
          expect(button.rect.bottom).toBeLessThanOrEqual(page.viewportSize()!.height);
          expect(button.rect.left).toBeGreaterThanOrEqual(0);
          expect(button.rect.right).toBeLessThanOrEqual(page.viewportSize()!.width);
          expect(button.hittable, button.name ?? "footer button").toBe(true);
        }
      };
      // Footer hit testing deliberately precedes any scrolling: it detects the
      // minimum-height regression rather than auto-scrolling its action into view.
      checkActions(initial);
      if (initial.maxScroll > 0) {
        await body.hover({ position: { x: 2, y: 2 } });
        await page.mouse.wheel(0, initial.maxScroll + initial.body.height);
        await expect
          .poll(() =>
            body.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop),
          )
          .toBeLessThanOrEqual(1);
      }
      const bottom = await snapshot();
      checkActions(bottom);
      expect(bottom.heading).toEqual(initial.heading);
      expect(bottom.footer).toEqual(initial.footer);
      expect(bottom.lastContent).not.toBeNull();
      expect(bottom.lastContent!.bottom).toBeLessThanOrEqual(bottom.body.bottom + 1);
      if (initial.maxScroll > 0) {
        await body.hover({ position: { x: 2, y: 2 } });
        await page.mouse.wheel(0, -(initial.maxScroll + initial.body.height));
        await expect.poll(() => body.evaluate((node) => node.scrollTop)).toBe(0);
      }
      const restored = await snapshot();
      checkActions(restored);
      expect(restored.heading).toEqual(initial.heading);
      expect(restored.footer).toEqual(initial.footer);
      modalActions.push({
        name: await panel.getAttribute("aria-label"),
        initial,
        bottom,
        restored,
      });
    }
    bounds.push(
      await panel.evaluate((node) => ({
        name: node.getAttribute("aria-label") ?? node.getAttribute("data-testid"),
        rect: node.getBoundingClientRect().toJSON(),
        clientWidth: node.clientWidth,
        scrollWidth: node.scrollWidth,
      })),
    );
  }
  for (const box of bounds) expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1);
  const folder = `.tmp/phase-26/multi-notebook/friendly-ui/ui/${info.project.name}`;
  await mkdir(folder, { recursive: true });
  const path = `${folder}/${state}.png`;
  await page.screenshot({ path });
  await writeFile(
    `${folder}/${state}.json`,
    JSON.stringify(
      {
        viewport: page.viewportSize(),
        navigator,
        bounds,
        modalActions,
        names: await labels(page),
        probe: await probe(page),
      },
      null,
      2,
    ),
  );
  await info.attach(state, { path, contentType: "image/png" });
}

test("T-P26-FU06/007/010 zero welcome remains empty through cancelled pickers and idle shortcuts", async ({
  page,
}, info) => {
  await setup(page);
  await picture(page, info, "zero-welcome");
  await expect(page.getByRole("button", { name: "Settings", exact: true })).toHaveCount(0);
  for (const key of ["Control+s", "Control+w", "Control+Shift+w"]) await page.keyboard.press(key);
  await zero(page);
  await sidebar(page).getByRole("button", { name: "Open notebook", exact: true }).click();
  await expect.poll(async () => (await probe(page)).opens).toBe(1);
  await zero(page);
  await page.evaluate(() => {
    (Reflect.get(window, "__friendlyProbe") as FriendlyProbe).cancelData = true;
  });
  await welcome(page).getByRole("button", { name: "Open file", exact: true }).click();
  await expect.poll(async () => (await probe(page)).dataSelects).toBe(1);
  await zero(page);
  await createEmptyNotebook(page);
  expect(await labels(page)).toEqual(["Untitled 1"]);
  const first = {
    id: await active(page).getAttribute("data-runtime-id"),
    owner: await active(page).getAttribute("data-owner-id"),
  };
  await close(page, "Untitled 1");
  await zero(page);
  await createEmptyNotebook(page);
  expect(await labels(page)).toEqual(["Untitled 1"]);
  expect(await active(page).getAttribute("data-runtime-id")).not.toBe(first.id);
  expect(await active(page).getAttribute("data-owner-id")).not.toBe(first.owner);
  expect((await probe(page)).captures).toBe(0);
  expect((await probe(page)).writes).toHaveLength(0);
});

test("T-P26-FU08 smallest unused names reuse gaps and treat a saved dvnb basename distinctly", async ({
  page,
}, info) => {
  await setup(page);
  for (let i = 0; i < 3; i++) await createEmptyNotebook(page);
  expect(await labels(page)).toEqual(["Untitled 1", "Untitled 2", "Untitled 3"]);
  const oldTwo = await tabs(page)
    .getByRole("tab", { name: "Untitled 2", exact: true })
    .getAttribute("aria-controls");
  await close(page, "Untitled 2");
  await createEmptyNotebook(page);
  expect(await labels(page)).toEqual(["Untitled 1", "Untitled 3", "Untitled 2"]);
  expect(await active(page).getAttribute("id")).not.toBe(oldTwo);
  await close(page, "Untitled 1");
  await createEmptyNotebook(page);
  expect((await labels(page)).at(-1)).toBe("Untitled 1");
  await page.evaluate(() =>
    (Reflect.get(window, "__friendlyProbe") as FriendlyProbe).paths.push(
      "C:/notebooks/Untitled 1.dvnb",
    ),
  );
  await menu(page, "Save as");
  await saveOptions(page).getByRole("button", { name: "Save notebook", exact: true }).click();
  await expect(status(page)).not.toContainText("Unsaved changes");
  expect((await labels(page)).at(-1)).toBe("Untitled 1.dvnb");
  await createEmptyNotebook(page);
  expect(await labels(page)).toEqual(["Untitled 3", "Untitled 2", "Untitled 1.dvnb", "Untitled 1"]);
  await picture(page, info, "smallest-unused-name");
  expect((await probe(page)).writes).toEqual(["C:/notebooks/Untitled 1.dvnb"]);
});

test("T-P26-FU01/004/007 last dirty close and save explanations preserve the authored draft", async ({
  page,
}, info) => {
  await setup(page);
  await welcome(page).getByRole("button", { name: "Open file", exact: true }).click();
  await filesReady(page);
  await surface(page, "SQL");
  const draft = "SELECT 'friendly-draft-not-run' AS marker;";
  await editor(page).fill(draft);
  await expect(status(page)).toContainText("Unsaved changes");
  await close(page, "Untitled 1");
  await expect(guard(page)).toContainText("Untitled 1");
  await picture(page, info, "last-dirty-guard");
  await guard(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    sidebar(page).getByRole("button", { name: "Close notebook Untitled 1", exact: true }),
  ).toBeFocused();
  await expect(editor(page)).toHaveText(draft);
  await page.keyboard.press("Control+s");
  await expect(saveOptions(page)).toContainText(
    "Your SQL drafts are saved separately from the SQL that produced each result.",
  );
  await expect(saveOptions(page)).toContainText(
    "Selected data blocks and results pinned to charts are always included",
  );
  await expect(saveOptions(page)).toContainText("Known size of selected original files:");
  await picture(page, info, "friendly-save-options");
  await saveOptions(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editor(page)).toHaveText(draft);
  expect((await probe(page)).writes).toHaveLength(0);
  await close(page, "Untitled 1");
  await guard(page).getByRole("button", { name: "Discard changes", exact: true }).click();
  await zero(page);
});

test("T-P26-FU02/003 HTML zoom is not redaction and Jupyter modes explain their distinct data scope", async ({
  page,
}, info) => {
  await setup(page);
  await welcome(page).getByRole("button", { name: "Open file", exact: true }).click();
  await filesReady(page);
  await surface(page, "SQL");
  await editor(page).fill("SELECT region, amount FROM orders;");
  await active(page).getByRole("button", { name: "Run", exact: true }).click();
  await expect(
    active(page)
      .getByRole("tabpanel", { name: "Results", exact: true })
      .getByRole("grid", { name: "Data preview", exact: true }),
  ).toHaveAttribute("aria-rowcount", "4");
  await surface(page, "Charts");
  const charts = active(page).getByRole("region", { name: "Charts workspace", exact: true });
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
  await expect(charts.getByRole("article")).toHaveAttribute("data-state", "ready");
  await menu(page, "Export sheet HTML");
  const html = page.getByRole("dialog", { name: "Export sheet HTML", exact: true });
  await expect(html).toContainText("Starting at a zoomed-in view does not hide data outside it.");
  await expect(html).toContainText("cannot load more from the original files");
  await expect(html).toContainText(
    "they do not remove private text already present in data or SQL",
  );
  await expect(
    html.getByRole("combobox", { name: "Export initial view", exact: true }),
  ).toHaveValue("current");
  await expect(html.getByRole("option", { name: "Saved zoom", exact: true })).toHaveCount(1);
  await expect(html.getByRole("option", { name: "Whole chart", exact: true })).toHaveCount(1);
  await picture(page, info, "friendly-html-scope");
  await page.keyboard.press("Escape");
  await menu(page, "Export Jupyter notebook");
  const jupyter = page.getByRole("dialog", { name: "Export Jupyter notebook", exact: true });
  await expect(
    jupyter.getByRole("combobox", { name: "Export initial view", exact: true }),
  ).toHaveCount(0);
  await expect(jupyter).toContainText("App zoom settings are not restored.");
  await expect(jupyter).toContainText(
    "All rows and the required chart columns are included, not just plotted points.",
  );
  await expect(jupyter).toContainText(
    "Selected blocks contain only their selected rows and columns.",
  );
  await jupyter
    .getByRole("combobox", { name: "Notebook analysis mode", exact: true })
    .selectOption("rerunSources");
  await expect(
    jupyter.getByRole("checkbox", { name: "Include executed SQL", exact: true }),
  ).toBeChecked();
  await expect(
    jupyter.getByRole("checkbox", { name: "Include executed SQL", exact: true }),
  ).toBeDisabled();
  await expect(jupyter.getByRole("note")).toContainText(
    "Every row and column in these files is included",
  );
  await expect(jupyter).toContainText("Selected blocks and pinned results keep their saved data.");
  await picture(page, info, "friendly-jupyter-full-originals");
  await jupyter.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("T-P26-FU09 incoming data-open batch from zero creates one owner and remains independent after name reuse", async ({
  page,
}) => {
  await setup(page);
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .map((item) => item.name)
      .find((url) => new URL(url).pathname === "/src/backend.ts")!;
    const { emitBrowserOpenDataRequest } = (await (0, eval)(
      `import(${JSON.stringify(url)})`,
    )) as typeof import("../src/backend");
    emitBrowserOpenDataRequest({
      requestId: "friendly-zero-association",
      origin: "fileAssociation",
      paths: ["C:/Drop/dropped.parquet", "C:/Drop/dropped.csv"],
    });
  });
  await expect(tabs(page).getByRole("tab")).toHaveCount(1);
  await expect(
    active(page).getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab"),
  ).toHaveCount(2);
  const owner = await active(page).getAttribute("data-owner-id");
  expect(await labels(page)).toEqual(["Untitled 1"]);
  await close(page, "Untitled 1");
  await expect
    .poll(async () => (await guard(page).count()) > 0 || (await active(page).count()) === 0)
    .toBe(true);
  if (await guard(page).count())
    await guard(page).getByRole("button", { name: "Discard changes", exact: true }).click();
  await zero(page);
  await createEmptyNotebook(page);
  expect(await active(page).getAttribute("data-owner-id")).not.toBe(owner);
  await expect(
    active(page).getByRole("tablist", { name: "Open files", exact: true }).getByRole("tab"),
  ).toHaveCount(0);
});
