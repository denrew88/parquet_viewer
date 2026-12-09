import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Maximize, RotateCcw, Undo2, X, ZoomIn, ZoomOut } from "lucide-react";
import { readNumericPlotGrid, usePlotZoom, type PlotView, type PlotZoomCache } from "./usePlotZoom";
import "./ChartZoom.css";
import { init, use as registerCharts, type EChartsType } from "echarts/core";
import { BarChart, BoxplotChart, CustomChart, LineChart, ScatterChart } from "echarts/charts";
import { DataZoomComponent, GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type {
  ChartBackend,
  ChartData,
  ChartDetailRequest,
  ChartExtent,
  ChartRequest,
} from "./contract";
import type { ChartImageSnapshot } from "./chartImageRender";
import { chartDetailRange } from "./chartFidelitySeries";
import { plotOption, withPlotDomain as withDomain, type PlotProps } from "./plotOption";
import { useChartDetail, type ChartDetailCache } from "./useChartDetail";
import type { ChartScheduler, RenderedChart } from "./useChartJob";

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

const numberFormat = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 15 });

interface ChartPlotProps extends PlotProps {
  title: string;
  zoomCache?: PlotZoomCache;
  cardId?: string;
  viewKey?: string;
  imageRequest: Omit<ChartRequest, "requestId">;
  overview: RenderedChart;
  backend: ChartBackend;
  scheduler: ChartScheduler;
  detailCache: ChartDetailCache;
  inspectRanges: boolean;
  captureImage?: RefObject<(() => ChartImageSnapshot) | null>;
  onCaptureReady?(ready: boolean): void;
  onExactScatterDetail?(visible: boolean): void;
}

export default function ChartPlot({
  data,
  kind,
  title,
  x,
  y,
  xScale,
  yScale,
  markSize,
  options,
  zoomCache,
  cardId,
  viewKey,
  scatterLabel,
  barAggregate,
  imageRequest,
  overview,
  backend,
  scheduler,
  detailCache,
  inspectRanges,
  captureImage,
  onCaptureReady,
  onExactScatterDetail,
}: ChartPlotProps) {
  const surface = useRef<HTMLDivElement>(null);
  const chart = useRef<EChartsType | null>(null);
  const exportTitle = useRef(title);
  const fullDomain = useRef<{ key: string; extent: ChartExtent } | null>(null);
  const [range, setRange] = useState<{
    key: string;
    value: Extract<ChartDetailRequest, { kind: "range" }>;
  } | null>(null);
  const [error, setError] = useState(false);
  const zoomKey = JSON.stringify([
    viewKey ?? kind,
    kind === "bar" ? (options?.barOrientation ?? "horizontal") : null,
    kind === "histogram" ? (options?.histogramNormalization ?? "count") : null,
    kind === "violin" || kind === "box" ? (options?.groupOrder ?? "label") : null,
  ]);
  const refine =
    inspectRanges &&
    (((kind === "scatter" || kind === "line") && data.sampled) ||
      (kind === "histogram" && imageRequest.histogram?.mode !== "width"));
  const onViewChange = useCallback(
    (view: PlotView | null) => {
      const domain = fullDomain.current;
      const value =
        view && domain?.key === zoomKey
          ? chartDetailRange(view, domain.extent, kind === "scatter")
          : null;
      const cached = cardId ? zoomCache?.get(cardId) : undefined;
      if (cached?.key === zoomKey) {
        const semanticDetail = refine ? (value ?? undefined) : undefined;
        const plotDomain = refine && domain?.key === zoomKey ? domain.extent : undefined;
        const changed =
          JSON.stringify([cached.semanticDetail, cached.plotDomain]) !==
          JSON.stringify([semanticDetail, plotDomain]);
        cached.semanticDetail = semanticDetail;
        cached.plotDomain = plotDomain;
        if (changed) zoomCache?.onChange?.();
      }
      setRange((old) => {
        if (!value) return null;
        if (old?.key === zoomKey && JSON.stringify(old.value) === JSON.stringify(value)) return old;
        return { key: zoomKey, value };
      });
    },
    [cardId, kind, refine, zoomCache, zoomKey],
  );
  const zoom = usePlotZoom(chart, zoomCache, cardId, zoomKey, onViewChange);
  const { onNativeZoom, restore, currentView } = zoom;
  const detail = useChartDetail({
    detail: refine && range?.key === zoomKey ? range.value : null,
    overview,
    active: refine,
    backend,
    scheduler,
    cache: detailCache,
  });
  const exactScatterDetail =
    kind === "scatter" && detail.data !== undefined && !detail.data.scatterTiles?.length;

  useEffect(() => {
    onExactScatterDetail?.(exactScatterDetail);
    return () => onExactScatterDetail?.(false);
  }, [exactScatterDetail, onExactScatterDetail]);

  useLayoutEffect(() => {
    exportTitle.current = title;
  }, [title]);

  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    try {
      const instance = init(element, undefined, { renderer: "canvas" });
      chart.current = instance;
      instance.on("datazoom", onNativeZoom);
      const observer = new ResizeObserver(() => {
        const { clientWidth: width, clientHeight: height } = element;
        if (
          width > 0 &&
          height > 0 &&
          (width !== instance.getWidth() || height !== instance.getHeight())
        )
          instance.resize({ width, height });
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        instance.dispose();
        chart.current = null;
      };
    } catch {
      chart.current?.dispose();
      chart.current = null;
      setError(true);
    }
  }, [onNativeZoom]);

  useEffect(() => {
    try {
      const instance = chart.current;
      if (!instance) return;
      const plot = (plotData: ChartData) =>
        plotOption({
          data: plotData,
          kind,
          x,
          y,
          xScale,
          yScale,
          markSize,
          options,
          scatterLabel,
          barAggregate,
        });
      let overviewOption = plot(data);
      let option = detail.data ? plot(detail.data) : overviewOption;
      const domain = fullDomain.current;
      if (refine && domain?.key === zoomKey) {
        option = withDomain(option, domain.extent, detail.data !== undefined);
        overviewOption = withDomain(overviewOption, domain.extent);
      }
      instance.setOption(option, { notMerge: true });
      if (refine && domain?.key !== zoomKey) {
        try {
          const remembered = cardId ? zoomCache?.get(cardId) : undefined;
          const extent =
            remembered?.key === "notebook-restore" && remembered.plotDomain
              ? remembered.plotDomain
              : readNumericPlotGrid(instance).extent;
          fullDomain.current = { key: zoomKey, extent };
          option = withDomain(option, extent, detail.data !== undefined);
          overviewOption = withDomain(overviewOption, extent);
          instance.setOption({ xAxis: option.xAxis, yAxis: option.yAxis });
        } catch {
          // A temporarily undersized plot can still render its overview.
        }
      }
      restore(instance);
      if (captureImage) {
        captureImage.current = () => {
          const width = instance.getWidth();
          const height = instance.getHeight();
          if (width <= 0 || height <= 0)
            throw new Error("The chart has no visible area to export.");
          const view = currentView();
          return {
            title: exportTitle.current,
            kind,
            request: imageRequest,
            width,
            height,
            totalRows: data.totalRows,
            option,
            overviewOption,
            view,
            scatterExtent: data.scatterExtent,
            scatterView:
              kind === "scatter" && view ? readNumericPlotGrid(instance).extent : undefined,
            radius: (markSize ?? 5) / 2,
          };
        };
        onCaptureReady?.(true);
      }
      return () => {
        if (captureImage) captureImage.current = null;
        onCaptureReady?.(false);
      };
    } catch {
      setError(true);
    }
  }, [
    data,
    kind,
    x,
    y,
    xScale,
    yScale,
    markSize,
    options,
    scatterLabel,
    barAggregate,
    restore,
    imageRequest,
    captureImage,
    onCaptureReady,
    currentView,
    detail.data,
    refine,
    zoomKey,
    cardId,
    zoomCache,
  ]);

  return (
    <div
      className="chart-zoom-layout"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !zoom.selection) return;
        event.preventDefault();
        event.stopPropagation();
        zoom.cancel();
      }}
    >
      <div className="chart-zoom-toolbar" role="group" aria-label="Chart zoom">
        {detail.status ? (
          <span className="chart-zoom-hint" role="status" title={detail.error}>
            {detail.status === "loading"
              ? "Preparing detail…"
              : detail.status === "cancelled"
                ? "Detail cancelled · Showing overview"
                : detail.status === "error"
                  ? "Detail unavailable · Showing overview"
                  : detail.data?.validRows === 0
                    ? "No observations in view"
                    : `${numberFormat.format(detail.data?.validRows ?? 0)} ${detail.data?.validRows === 1 ? "row" : "rows"} in view${detail.data?.sampled ? " · Aggregated" : ""}`}
          </span>
        ) : (
          <span className="chart-zoom-hint" title="Drag to zoom · Shift+drag to pan">
            Drag to zoom · Shift+drag to pan
          </span>
        )}
        {detail.status === "loading" && (
          <button
            type="button"
            aria-label="Cancel detail"
            title="Cancel detail"
            onClick={detail.cancel}
          >
            <X aria-hidden="true" />
          </button>
        )}
        {(detail.status === "cancelled" || detail.status === "error") && (
          <button
            type="button"
            aria-label="Retry detail"
            title="Retry detail"
            onClick={detail.retry}
          >
            <RotateCcw aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => zoom.zoomBy(0.75)}
        >
          <ZoomIn aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          title="Zoom out"
          disabled={!zoom.zoomed}
          onClick={() => zoom.zoomBy(1 / 0.75)}
        >
          <ZoomOut aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Undo zoom"
          title="Undo zoom"
          disabled={!zoom.canUndo}
          onClick={zoom.undo}
        >
          <Undo2 aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Reset zoom"
          title="Fit entire chart"
          disabled={!zoom.zoomed}
          onClick={zoom.reset}
        >
          <Maximize aria-hidden="true" />
        </button>
      </div>
      <div
        className="chart-zoom-surface"
        tabIndex={0}
        role="group"
        aria-label="Plot interaction"
        data-zoom-selecting={Boolean(zoom.selection)}
        onPointerDownCapture={zoom.onPointerDownCapture}
        onPointerMove={zoom.onPointerMove}
        onPointerUp={zoom.onPointerUp}
        onPointerCancel={zoom.onPointerCancel}
        onLostPointerCapture={zoom.onPointerCancel}
      >
        <div
          ref={surface}
          className="chart-plot"
          role="img"
          aria-label={`${title} plot`}
          data-x-scale={xScale}
          data-y-scale={yScale}
          data-mark-size={markSize}
        />
        {zoom.selection && (
          <div
            aria-hidden="true"
            data-zoom-selection
            className="chart-zoom-selection"
            style={{
              left: zoom.selection.left,
              top: zoom.selection.top,
              width: zoom.selection.right - zoom.selection.left,
              height: zoom.selection.bottom - zoom.selection.top,
            }}
          />
        )}
      </div>
      {error && (
        <span className="chart-plot-error" role="alert">
          The chart could not be rendered.
        </span>
      )}
    </div>
  );
}
