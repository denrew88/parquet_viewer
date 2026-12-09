// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChartCard } from "./ChartCard";
import { configureChartKind, newChart, type ResolvedSource } from "./chartModel";
import type { ChartBackend } from "./contract";
import { ChartScheduler } from "./useChartJob";

const actions = vi.hoisted(() => ({ zoom: vi.fn(), image: vi.fn() }));
vi.mock("./ChartPlot", () => ({
  default: ({ title }: { title: string }) => (
    <div className="chart-zoom-layout">
      <div className="chart-zoom-toolbar" role="group" aria-label="Chart zoom">
        <span className="chart-zoom-hint">Drag to zoom</span>
        <button onClick={actions.zoom}>Zoom in</button>
      </div>
      <div className="chart-zoom-surface" role="group" aria-label="Plot interaction">
        <div className="chart-plot" role="img" aria-label={`${title} plot`}>
          <canvas />
          <svg aria-hidden="true">
            <circle />
          </svg>
        </div>
      </div>
    </div>
  ),
}));
vi.mock("./ChartImageControls", () => ({
  ChartImageControls: () => <button onClick={actions.image}>Export image</button>,
}));

function setup(ready = true) {
  const source: ResolvedSource = {
    status: "ready",
    name: "Orders",
    source: { kind: "sql", runId: "run", resultId: "result" },
    columns: [
      { id: "x", name: "x", logicalType: "DOUBLE" },
      { id: "y", name: "y", logicalType: "DOUBLE" },
    ],
  };
  const blank = {
    ...newChart("revenue", { kind: "follow", sourceId: "orders", name: "Orders" }),
    title: "Revenue",
  };
  const card = ready ? configureChartKind(blank, "scatter", source) : blank;
  const backend: ChartBackend = {
    compute: vi.fn().mockResolvedValue({
      totalRows: 10,
      validRows: 10,
      excludedRows: 0,
      filteredRows: 0,
      sampled: false,
      groupsTruncated: false,
    }),
    cancel: vi.fn().mockResolvedValue(undefined),
    retainResult: vi.fn().mockResolvedValue(undefined),
    releaseResult: vi.fn().mockResolvedValue(undefined),
    releaseBlock: vi.fn().mockResolvedValue(undefined),
    copyImage: vi.fn().mockResolvedValue(undefined),
    saveImage: vi.fn().mockResolvedValue(true),
  };
  const events = {
    onSelect: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onContextMenu: vi.fn(),
    onMove: vi.fn(),
    onDrop: vi.fn(),
    onResize: vi.fn(),
  };
  render(
    <>
      <button>Outside card</button>
      <ChartCard
        card={card}
        source={source}
        selected={false}
        referenceOpen={false}
        settingsOpen={false}
        active
        backend={backend}
        scheduler={new ChartScheduler()}
        cache={new Map()}
        detailCache={new Map()}
        zoomCache={new Map()}
        {...events}
      />
    </>,
  );
  return {
    article: screen.getByRole("article", { name: "Revenue" }),
    events,
    backend,
    model: card,
  };
}

describe("chart card shell selection", () => {
  it("selects and focuses exactly once from blank shell, source text, footer, and non-plot toolbar space", async () => {
    const { article, events } = setup();
    await screen.findByRole("img", { name: "Revenue plot" });
    const outside = screen.getByRole("button", { name: "Outside card" });
    for (const selector of [
      null,
      ".chart-card-heading",
      ".chart-card-title p",
      ".chart-card-footer",
      ".chart-metrics span",
      ".chart-plot-frame",
      ".chart-zoom-layout",
      ".chart-zoom-toolbar",
      ".chart-zoom-hint",
    ]) {
      events.onSelect.mockClear();
      outside.focus();
      const target = selector ? article.querySelector(selector) : article;
      expect(target).not.toBeNull();
      fireEvent.click(target!);
      expect(events.onSelect).toHaveBeenCalledOnce();
      expect(article).toHaveFocus();
      expect(events.onResize).not.toHaveBeenCalled();
      expect(events.onMove).not.toHaveBeenCalled();
    }
  });

  it("selects an empty plot placeholder instead of reserving the entire plot frame for interactions", () => {
    const { article, events, backend } = setup(false);
    fireEvent.click(article.querySelector(".chart-plot-placeholder")!);
    expect(events.onSelect).toHaveBeenCalledOnce();
    expect(article).toHaveFocus();
    expect(backend.compute).not.toHaveBeenCalled();
  });

  it("keeps actual plot targets and controls on their own actions, with one explicit title selection", async () => {
    const { article, events, model } = setup();
    await screen.findByRole("img", { name: "Revenue plot" });
    for (const selector of [
      ".chart-zoom-surface",
      ".chart-plot",
      "canvas",
      "circle",
      ".chart-resize-handle",
    ]) {
      fireEvent.click(article.querySelector(selector)!);
      expect(events.onSelect).not.toHaveBeenCalled();
    }
    actions.zoom.mockClear();
    fireEvent.click(within(article).getByRole("button", { name: "Zoom in" }));
    expect(actions.zoom).toHaveBeenCalledOnce();
    fireEvent.click(within(article).getByRole("button", { name: "Edit Revenue" }));
    expect(events.onEdit).toHaveBeenCalledOnce();
    actions.image.mockClear();
    fireEvent.click(within(article).getByRole("button", { name: "Export image" }));
    expect(actions.image).toHaveBeenCalledOnce();
    fireEvent.click(within(article).getByRole("button", { name: "Move Revenue" }));
    expect(events.onSelect).not.toHaveBeenCalled();
    fireEvent.keyDown(within(article).getByRole("separator", { name: "Resize Revenue" }), {
      key: "ArrowDown",
    });
    expect(events.onResize).toHaveBeenCalledWith(model.width, model.height + 30);
    expect(events.onSelect).not.toHaveBeenCalled();
    fireEvent.click(within(article).getByRole("button", { name: "Revenue" }));
    expect(events.onSelect).toHaveBeenCalledOnce();
  });
});
