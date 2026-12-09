import { init, use as registerCharts, type EChartsType } from "echarts/core";
import { BarChart, BoxplotChart, CustomChart, LineChart, ScatterChart } from "echarts/charts";
import { DataZoomComponent, GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { plotOption, withPlotDomain } from "../chart-workspace/plotOption";
import type { PlotView } from "../chart-workspace/usePlotZoom";
import type { OfflinePayload } from "./exportHtml";

registerCharts([
  BarChart,
  BoxplotChart,
  CustomChart,
  LineChart,
  ScatterChart,
  DataZoomComponent,
  GridComponent,
  TooltipComponent,
  CanvasRenderer,
]);
const payload: OfflinePayload = JSON.parse(document.getElementById("dvnb-payload")!.textContent!);
const root = document.getElementById("notebook")!;
function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  parent: HTMLElement = root,
) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}
element("h1", "Data Viewer Notebook");
element(
  "p",
  `Exported ${payload.exportedAt} · Opens at: ${payload.extent === "current" ? "saved zoom" : "whole chart"}`,
);
element(
  "p",
  "This file works without the app or internet. Every chart includes a whole-chart view, which may use sampled points or summaries rather than every original row. Opening at a saved zoom does not hide data outside it. You can explore the included data, but cannot load more from the original files or search for other groups.",
).className = "notice";
element(
  "p",
  "Drag a rectangle to zoom. Shift + drag moves the view; Ctrl + mouse wheel zooms. Reset saved view (or double-click) returns to the opening view. Full included data shows the whole-chart view, not every row of the original file.",
);
const axes = ["x", "y"] as const;
const full: PlotView = { x: { start: 0, end: 100 }, y: { start: 0, end: 100 } };
function view(chart: EChartsType, next: PlotView) {
  chart.dispatchAction({
    type: "dataZoom",
    batch: axes.map((axis) => ({ dataZoomId: `offline-${axis}`, ...next[axis] })),
  });
}
for (const sheet of payload.sheets) {
  element("h2", sheet.name);
  const section = element("section");
  section.className = "sheet";
  for (const entry of sheet.cards) {
    const { card, rendered } = entry;
    if (!card.kind) continue;
    const article = element("article", undefined, section);
    article.dataset.cardId = card.id;
    const width = card.width ?? 50;
    article.style.width = `calc(${width}% - ${16 * (1 - width / 100)}px)`;
    element("h3", card.title, article);
    const toolbar = element("div", undefined, article);
    toolbar.className = "toolbar";
    const reset = element("button", "Reset saved view", toolbar);
    const fullButton = element("button", "Full included data", toolbar);
    const plot = element("div", undefined, article);
    plot.className = "plot";
    plot.style.height = `${card.height}px`;
    const chart = init(plot, undefined, { renderer: "canvas" });
    const info = element("div", undefined, article);
    info.className = "metadata";
    const counts = element("p", undefined, info);
    const representation = element("p", undefined, info);
    const updateMetadata = (data: typeof rendered.data) => {
      counts.textContent = `${data.validRows.toLocaleString()} valid · ${data.excludedRows.toLocaleString()} excluded · ${data.filteredRows.toLocaleString()} filtered · ${data.sampled ? "Sampled / aggregated representation" : "Exact included calculation"} · Data captured ${rendered.capturedAt}`;
      representation.textContent = `${data.points?.length ?? data.bins?.length ?? data.groups?.length ?? 0} displayed ${data.points ? "points" : data.bins ? "bins" : "groups"}${data.groupsTruncated ? ` · Other groups are not included (${data.groupCount ?? "unknown"} groups in source)` : ""}${data.scaleExcludedRows ? ` · ${data.scaleExcludedRows} outside scale domain` : ""}`;
    };
    const initial = card.view ?? full;
    const show = (saved: boolean) => {
      const data = saved ? rendered.data : (rendered.overviewData ?? rendered.data);
      let option = plotOption({
        data,
        kind: card.kind!,
        x: rendered.xLabel,
        y: rendered.yLabel,
        xScale: card.options.xScale ?? "linear",
        yScale: card.options.yScale ?? "linear",
        options: { ...card.options, scatterLabel: undefined },
        markSize:
          card.kind !== "violin" && card.kind !== "histogram"
            ? card.options.appearance?.[card.kind!]
            : undefined,
        barAggregate: card.options.bar?.aggregate,
      });
      if (saved && card.plotDomain) option = withPlotDomain(option, card.plotDomain, true);
      chart.setOption(
        {
          ...option,
          dataZoom: axes.map((axis) => ({
            id: `offline-${axis}`,
            type: "inside",
            ...(axis === "x" ? { xAxisIndex: 0 } : { yAxisIndex: 0 }),
            filterMode: "none",
            zoomOnMouseWheel: "ctrl",
            moveOnMouseMove: "shift",
            moveOnMouseWheel: false,
          })),
        },
        { notMerge: true },
      );
      view(chart, saved ? initial : full);
      updateMetadata(data);
    };
    show(true);
    reset.onclick = () => show(true);
    fullButton.onclick = () => show(false);
    plot.ondblclick = () => show(true);
    const outline = element("div", undefined, plot);
    outline.className = "selection";
    outline.hidden = true;
    let start: [number, number] | null = null;
    plot.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.shiftKey) return;
      const rect = plot.getBoundingClientRect();
      const at: [number, number] = [event.clientX - rect.left, event.clientY - rect.top];
      if (!chart.containPixel({ gridIndex: 0 }, at)) return;
      start = at;
      plot.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    plot.addEventListener("pointermove", (event) => {
      if (!start) return;
      const rect = plot.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      outline.hidden = false;
      outline.style.left = `${Math.min(start[0], x)}px`;
      outline.style.top = `${Math.min(start[1], y)}px`;
      outline.style.width = `${Math.abs(start[0] - x)}px`;
      outline.style.height = `${Math.abs(start[1] - y)}px`;
    });
    plot.addEventListener("pointerup", (event) => {
      if (!start) return;
      const rect = plot.getBoundingClientRect();
      const end: [number, number] = [event.clientX - rect.left, event.clientY - rect.top];
      const first = chart.convertFromPixel({ gridIndex: 0 }, start);
      const last = chart.convertFromPixel({ gridIndex: 0 }, end);
      if (
        Math.abs(start[0] - end[0]) > 4 &&
        Math.abs(start[1] - end[1]) > 4 &&
        Array.isArray(first) &&
        Array.isArray(last)
      )
        view(chart, {
          x: { startValue: Math.min(first[0], last[0]), endValue: Math.max(first[0], last[0]) },
          y: { startValue: Math.min(first[1], last[1]), endValue: Math.max(first[1], last[1]) },
        });
      start = null;
      outline.hidden = true;
    });
    plot.addEventListener("pointercancel", () => {
      start = null;
      outline.hidden = true;
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        start = null;
        outline.hidden = true;
      }
    });
    new ResizeObserver(() => chart.resize()).observe(plot);
    if (rendered.sourceDescription) element("p", rendered.sourceDescription, info);
    if (rendered.sql) {
      element("p", "SQL that produced the saved result", info);
      element("pre", rendered.sql, info);
    }
    const settings = element("details", undefined, info);
    element("summary", "Chart settings", settings);
    element(
      "pre",
      JSON.stringify(
        {
          kind: card.kind,
          x: card.x?.name,
          y: card.y?.name,
          filter: card.filter,
          options: card.options,
        },
        null,
        2,
      ),
      settings,
    );
  }
}
