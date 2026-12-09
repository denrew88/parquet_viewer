// Independent, file-backed acceptance of an exported single-file HTML.
// Invoke only through the fixed dev-check task registered by Root.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, expect } from "@playwright/test";

assert.equal(process.argv.length, 2, "This fixed acceptance reads only the native export index.");
const bound = path.resolve(".tmp/phase-26/multi-notebook");
const fixture = JSON.parse(await fs.readFile(path.join(bound, "fixtures/index.json"), "utf8"));
const native = JSON.parse(await fs.readFile(path.join(bound, "native/index.json"), "utf8"));
assert.equal(native.state, "pass", "Actual native acceptance must precede offline checking.");
const exported = native.exports.filter((entry) => entry.kind === "html");
assert.equal(exported.length, 1);
const filename = path.resolve(exported[0].path);
const relative = path.relative(path.join(bound, "native"), filename);
assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative), "Read only this acceptance's actual native artifact.");
assert(path.extname(filename).toLowerCase() === ".html", "Input must be an actual .html export.");
const html = await fs.readFile(filename, "utf8");
const digest = createHash("sha256").update(html).digest("hex");
assert.equal(digest, exported[0].sha256, "The native-produced HTML bytes must be unchanged.");
const output = path.join(bound, "offline-html", digest.slice(0, 16));
await fs.mkdir(output, { recursive: true });
const fileUrl = pathToFileURL(filename).href;
const failures = [];
const attemptedNetwork = [];
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true });
const page = await context.newPage();
page.on("pageerror", (error) => failures.push(error.message));
page.on("console", (message) => { if (message.type() === "error") failures.push(message.text()); });
page.on("request", (request) => {
  if (/^https?:/i.test(request.url())) attemptedNetwork.push(request.url());
});
await context.route(/^https?:\/\//i, async (route) => {
  attemptedNetwork.push(route.request().url());
  await route.abort("internetdisconnected");
});
const result = { filename, sha256: digest, offline: true, network: attemptedNetwork, errors: failures, cards: [] };

function hash(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
async function plotHash(plot) {
  await page.mouse.move(0, 0);
  const tooltip = plot.locator(".chart-point-tooltip");
  if (await tooltip.count()) await expect(tooltip).toBeHidden();
  return hash(await plot.screenshot());
}
async function drag(plot, shift = false) {
  await plot.scrollIntoViewIfNeeded();
  const bounds = await plot.boundingBox();
  assert(bounds && bounds.width >= 200 && bounds.height >= 140, "A plot must have usable geometry.");
  // Existing shared builder's value-grid has left=61,right=20,top=13,bottom=47.
  const left = bounds.x + 68;
  const top = bounds.y + 20;
  const width = Math.max(40, bounds.width - 96);
  const height = Math.max(40, bounds.height - 80);
  const start = { x: left + width * (shift ? 0.48 : 0.2), y: top + height * 0.2 };
  const end = { x: left + width * (shift ? 0.62 : 0.78), y: top + height * 0.75 };
  if (shift) await page.keyboard.down("Shift");
  try {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 12 });
    await page.mouse.up();
  } finally { if (shift) await page.keyboard.up("Shift"); }
  await page.mouse.move(0, 0);
}

try {
  await page.goto(fileUrl, { waitUntil: "load" });
  const payload = await page.locator("script#dvnb-payload[type='application/json']").evaluate((node) => JSON.parse(node.textContent));
  assert.equal(payload.format, "Data Viewer Notebook HTML");
  assert(Number.isFinite(Date.parse(payload.exportedAt)), "Export time is explicit.");
  assert(["current", "entire"].includes(payload.extent));
  assert.equal(payload.extent, "entire");
  assert.deepEqual(payload.sheets.map((sheet) => sheet.name), fixture.selectedSheetNames);
  const expected = payload.sheets.flatMap((sheet) => sheet.cards);
  assert.deepEqual(expected.map(({ card }) => card.kind), fixture.expectedKinds);
  assert.deepEqual(expected.map(({ card }) => card.title), fixture.selectedCardTitles);
  assert.deepEqual(await page.locator("#notebook > h2").allTextContents(), fixture.selectedSheetNames);
  const sections = page.locator("#notebook > section.sheet");
  await expect(sections).toHaveCount(2);
  for (let index = 0; index < payload.sheets.length; index++) {
    assert.deepEqual(await sections.nth(index).locator("article > h3").allTextContents(), payload.sheets[index].cards.map(({ card }) => card.title));
  }
  for (const forbidden of fixture.excludedSentinels) {
    assert(!JSON.stringify(payload).toLowerCase().includes(forbidden.toLowerCase()), `Unselected dependency ${forbidden} must not enter payload.`);
    assert(!(await page.locator("body").innerText()).toLowerCase().includes(forbidden.toLowerCase()));
  }
  result.selectedSheets = payload.sheets.map((sheet) => ({ name: sheet.name, kinds: sheet.cards.map(({ card }) => card.kind) }));
  const kinds = new Set(expected.map(({ card }) => card.kind));
  for (const kind of ["scatter", "line", "histogram", "box", "violin", "bar"])
    assert(kinds.has(kind), `A six-kind acceptance export must include ${kind}.`);
  assert.equal(await page.locator("article[data-card-id]").count(), expected.length);
  await expect(page.locator(".notice")).toContainText(/included data/i);
  await expect(page.locator(".notice")).toContainText(/unavailable|cannot/i);

  for (const { card, rendered } of expected) {
    // Persistent IDs are bounded ASCII; use exact attribute lookup without label interpolation.
    const owner = page.locator(`article[data-card-id="${card.id}"]`);
    await expect(owner).toHaveCount(1);
    await expect(owner.locator("h3")).toHaveText(card.title);
    const plot = owner.locator(".plot");
    await plot.scrollIntoViewIfNeeded();
    await expect(plot.locator("canvas").first()).toBeVisible();
    const painted = await plot.evaluate((node) => Array.from(node.querySelectorAll("canvas")).some((canvas) => {
      const context = canvas.getContext("2d");
      if (!context) return false;
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let ink = 0;
      for (let index = 0; index < data.length; index += 16)
        if (data[index + 3] > 20 && [[8, 127, 120], [53, 111, 165], [119, 89, 156]].some((color) =>
          color.every((channel, offset) => Math.abs(data[index + offset] - channel) < 8))) ink++;
      return ink > 4;
    }));
    assert(painted, `${card.kind} must paint real chart content, including custom renderers.`);
    await expect(owner.locator(".metadata")).toContainText(`${rendered.data.validRows.toLocaleString("en-US")} valid`);
    await expect(owner.locator(".metadata")).toContainText(`${rendered.data.excludedRows.toLocaleString("en-US")} excluded`);
    if (rendered.sql) await expect(owner.locator(".metadata > pre")).toHaveText(rendered.sql);
    assert(rendered.sourceDescription, "The selected source-description privacy option must produce input context.");
    await expect(owner.locator(".metadata")).toContainText(rendered.sourceDescription);
    await owner.screenshot({ path: path.join(output, `${card.kind}-${card.id}.png`) });
    result.cards.push({ id: card.id, kind: card.kind, painted, valid: rendered.data.validRows, excluded: rendered.data.excludedRows, sampled: rendered.data.sampled });
  }

  const scatter = expected.find(({ card }) => card.kind === "scatter");
  const owner = page.locator(`article[data-card-id="${scatter.card.id}"]`);
  const plot = owner.locator(".plot");
  await plot.scrollIntoViewIfNeeded();
  const points = await plot.evaluate((node) => {
    const positions = [];
    const bounds = node.getBoundingClientRect();
    for (const canvas of node.querySelectorAll("canvas")) {
      const context = canvas.getContext("2d");
      if (!context) continue;
      const box = canvas.getBoundingClientRect();
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let y = 0; y < canvas.height; y += 2) {
        for (let x = 0; x < canvas.width; x += 2) {
          const at = (y * canvas.width + x) * 4;
          if (pixels[at + 3] > 50 && Math.abs(pixels[at] - 8) < 7 && Math.abs(pixels[at + 1] - 127) < 7 && Math.abs(pixels[at + 2] - 120) < 7) {
            positions.push([box.x - bounds.x + x * box.width / canvas.width, box.y - bounds.y + y * box.height / canvas.height]);
            if (positions.length >= 1000) return positions;
          }
        }
      }
    }
    return positions;
  });
  const bounds = await plot.boundingBox();
  let tooltip = "";
  for (let index = 0; index < Math.min(150, points.length); index++) {
    const point = points[Math.floor(index * points.length / Math.min(150, points.length))];
    await page.mouse.move(bounds.x + point[0], bounds.y + point[1]);
    const target = owner.locator(".chart-point-tooltip");
    if (await target.isVisible()) { tooltip = await target.innerText(); if (tooltip) break; }
  }
  assert(tooltip, "An actual scatter mark hover must display a nonempty formatter tooltip.");
  result.tooltip = tooltip;
  await page.screenshot({ path: path.join(output, "scatter-tooltip.png") });
  await page.mouse.move(0, 0);
  const initial = await plotHash(plot);
  await drag(plot);
  await expect.poll(() => plotHash(plot)).not.toBe(initial);
  const zoomed = await plotHash(plot);
  await drag(plot, true);
  await expect.poll(() => plotHash(plot)).not.toBe(zoomed);
  await owner.getByRole("button", { name: "Reset saved view", exact: true }).click();
  await expect.poll(() => plotHash(plot)).toBe(initial);
  result.interaction = { tooltip: true, rectangleZoom: true, shiftPan: true, resetInitial: true };

  const full = owner.getByRole("button", { name: "Full included data", exact: true });
  await expect(full).toBeVisible();
  await full.click();
  const overview = scatter.rendered.overviewData ?? scatter.rendered.data;
  await expect(owner.locator(".metadata")).toContainText(`${overview.validRows.toLocaleString("en-US")} valid`);
  await expect(owner.locator(".metadata")).toContainText(`${overview.excludedRows.toLocaleString("en-US")} excluded`);
  result.interaction.fullIncluded = true;
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "__DVNB_INJECTED__") ?? null), null);
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "__MN_INJECTED__") ?? null), null);
  assert.equal(await page.locator("img[onerror],script[src],iframe,object,embed").count(), 0);
  result.injection = {
    sentinelUnchanged: true,
    hostilePayloadPresent: JSON.stringify(payload).includes("__MN_INJECTED__"),
  };
  assert(result.injection.hostilePayloadPresent, "Actual hostile chart-title bytes must remain represented as safe text.");
  assert.equal(attemptedNetwork.length, 0, "Offline export must not attempt network access.");
  assert.deepEqual(failures, [], "Export must run without script/render/console errors.");
  await page.screenshot({ path: path.join(output, "offline-sheet.png"), fullPage: true });
  result.verdict = "PASS";
} catch (error) {
  result.verdict = "FAIL";
  result.failure = error.stack || String(error);
  await page.screenshot({ path: path.join(output, "failure.png"), fullPage: true }).catch(() => {});
  throw error;
} finally {
  await fs.writeFile(path.join(output, "results.json"), JSON.stringify(result, null, 2));
  await context.close();
  await browser.close();
  console.log(JSON.stringify({ verdict: result.verdict, output, cards: result.cards.length, network: attemptedNetwork.length, errors: failures.length }));
}
