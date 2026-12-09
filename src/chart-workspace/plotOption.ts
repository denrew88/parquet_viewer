import { format, type EChartsCoreOption } from "echarts/core";
import type { ChartData, ChartRequest, ChartScale, ChartExtent } from "./contract";
import {
  appearanceSettings,
  hasAppearance,
  chartScales,
  type ChartKind,
  type ChartOptions,
} from "./chartModel";
import { chartDataZoom } from "./plotZoomOptions";
import {
  extentTooltip,
  groupObservations,
  lineBucketSeries,
  scatterTileSeries,
  sparseBarSeries,
} from "./chartFidelitySeries";
import {
  BLUE,
  PURPLE,
  TEAL,
  barDisplay,
  categoryName,
  distributionOutliers,
  distributionTooltip,
  firstDatum,
  formatCoordinate,
  histogramSeries,
  lineCoordinates,
  pointTooltip,
  sortGroups,
  temporalTooltipFormatter,
  violinSeries,
} from "./chartSeries";
const numberFormat = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 15 });
const tickFormat = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 8 });
const MAX_FILLED_LINE_POINTS = 4_000;

function formatNumericTick(value: number) {
  const magnitude = Math.abs(value);
  return magnitude >= 1e10 || (magnitude > 0 && magnitude < 1e-4)
    ? value.toExponential(3)
    : tickFormat.format(value);
}

export interface PlotProps {
  data: ChartData;
  kind: ChartKind;
  x: string;
  y: string | null;
  xScale: ChartScale;
  yScale: ChartScale;
  markSize?: number;
  options?: ChartOptions;
  scatterLabel?: string;
  barAggregate?: NonNullable<ChartRequest["bar"]>["aggregate"];
}

export function withPlotDomain(
  option: EChartsCoreOption,
  extent: ChartExtent,
  refined = false,
): EChartsCoreOption {
  const axisDomain = (value: unknown, min: number, max: number) => {
    const axis = value as { axisLabel?: object };
    return {
      ...axis,
      min,
      max,
      ...(refined && {
        axisLabel: { ...axis.axisLabel, showMinLabel: false, showMaxLabel: false },
      }),
    };
  };
  return {
    ...option,
    xAxis: axisDomain(option.xAxis, extent[0], extent[1]),
    yAxis: axisDomain(option.yAxis, extent[2], extent[3]),
  };
}

function axisTitle(name: string, scale: ChartScale, origin?: string, unit?: string) {
  if (scale !== "linear") return `${name} · ${chartScales[scale]} scale`;
  if (!origin || unit === "days") return name;
  return `${name} · offset`;
}

function coordinateFormatter(
  scale: ChartScale,
  origin?: string,
  unit?: string,
): ((value: number) => string) | undefined {
  if (scale !== "linear") {
    const inverse =
      scale === "log" ? Math.exp : scale === "log10" ? (value: number) => 10 ** value : Math.expm1;
    return (value) => {
      const original = inverse(value);
      const domain = scale === "log1p" ? original > -1 : original > 0;
      return Number.isFinite(original) && domain
        ? formatCoordinate(original)
        : `${formatCoordinate(value)} (${chartScales[scale]})`;
    };
  }
  if (unit === "days" && origin) {
    const dayZero = Date.parse(`${origin}T00:00:00Z`);
    if (Number.isFinite(dayZero)) {
      return (value) => {
        const date = new Date(dayZero + 86_400_000 * value);
        return Number.isFinite(date.getTime())
          ? date.toISOString().slice(0, 10)
          : numberFormat.format(value);
      };
    }
  }
  if (unit === "ns") {
    const units: [number, string][] = [
      [86_400_000_000_000, "d"],
      [3_600_000_000_000, "h"],
      [60_000_000_000, "min"],
      [1_000_000_000, "s"],
      [1_000_000, "ms"],
      [1_000, "µs"],
      [1, "ns"],
    ];
    return (value) => {
      const [scale, suffix] = units.find(([scale]) => Math.abs(value) >= scale) ?? [1, "ns"];
      return `${numberFormat.format(value / scale)} ${suffix}`;
    };
  }
  return undefined;
}

export function plotOption({
  data,
  kind,
  x,
  y,
  xScale,
  yScale,
  markSize,
  options = {},
  scatterLabel,
  barAggregate,
}: PlotProps): EChartsCoreOption {
  markSize ??= hasAppearance(kind)
    ? (options?.appearance?.[kind] ?? appearanceSettings[kind].initial)
    : undefined;
  const groups = data.groups ?? [];
  const xTitle = axisTitle(x, xScale, data.xOrigin, data.xUnit);
  const yTitle = axisTitle(y ?? "Rows", yScale, data.yOrigin, data.yUnit);
  const xFormatter = coordinateFormatter(xScale, data.xOrigin, data.xUnit);
  const yFormatter = coordinateFormatter(yScale, data.yOrigin, data.yUnit);
  const xFormat = xFormatter ?? formatCoordinate;
  const yFormat = yFormatter ?? formatCoordinate;
  const axis = (name: string) => ({
    name,
    nameLocation: "middle",
    nameGap: 24,
    nameTruncate: { maxWidth: 160 },
    nameTextStyle: { color: "#455b64", fontSize: 10 },
    axisLabel: { hideOverlap: true, color: "#455b64", fontSize: 10 },
    axisLine: { lineStyle: { color: "#bccace" } },
    axisTick: { show: false },
    splitLine: { show: true, lineStyle: { color: "#e7eef0" } },
  });
  const valueAxis = (name: string, formatter?: (value: number) => string, unit?: string) => ({
    ...axis(name),
    type: "value",
    scale: true,
    minInterval: unit === "days" || unit === "ns" ? 1 : undefined,
    axisLabel: { ...axis(name).axisLabel, formatter: formatter ?? formatNumericTick },
  });
  const categoryAxis = (name: string, labels: string[], onY = false) => {
    const all = options.categoryLabels === "all" || labels.length <= 8;
    const long = labels.some((label) => Array.from(label).length > 11);
    const rotate = onY ? 0 : labels.length > 16 ? 50 : long || labels.length > 8 ? 35 : 0;
    return {
      ...axis(name),
      nameGap: onY ? 83 : rotate ? 50 : 24,
      type: "category",
      boundaryGap: true,
      data: labels,
      axisLabel: {
        ...axis(name).axisLabel,
        interval: all ? 0 : "auto",
        hideOverlap: !all,
        rotate,
        width: onY ? 76 : rotate ? 61 : labels.length <= 4 ? 90 : 54,
        overflow: "truncate",
        formatter: categoryName,
      },
      splitLine: { show: false },
    };
  };
  const grid = { left: 61, top: 13, right: 20, bottom: 47 };
  function categoryLayout(category: ReturnType<typeof categoryAxis>) {
    const { data: labels, axisLabel, nameGap } = category;
    const bottom = axisLabel.rotate ? 71 : grid.bottom;
    const widest = Math.max(
      1,
      ...labels.map((label) =>
        Array.from(label).reduce((width, char) => width + (char.codePointAt(0)! > 255 ? 10 : 6), 0),
      ),
    );
    const neededWidth =
      grid.left + grid.right + (Math.min(widest, axisLabel.width) + 9) * labels.length;
    if (axisLabel.rotate || labels.length < 2) return { grid: { ...grid, bottom } };
    return {
      grid: { ...grid, bottom },
      media: [
        {
          query: { maxWidth: neededWidth },
          option: {
            xAxis: { nameGap: 48, axisLabel: { rotate: 40, width: 52 } },
            grid: { bottom: 69 },
          },
        },
        {
          option: {
            xAxis: { nameGap, axisLabel: { rotate: axisLabel.rotate, width: axisLabel.width } },
            grid: { bottom },
          },
        },
      ],
    };
  }
  const tooltip = { renderMode: "richText", confine: true, textStyle: { fontSize: 11 } };
  const base = { animation: false, grid, tooltip, dataZoom: chartDataZoom };
  const lineTime =
    kind === "line" ? temporalTooltipFormatter(data.xOrigin, data.xUnit, xFormat) : undefined;
  const exactPoints = kind === "scatter" && Boolean(data.pointDetails?.length);
  const formatPoint = pointTooltip({
    x: exactPoints || lineTime || xScale !== "linear" ? x : xTitle,
    y: exactPoints || yScale !== "linear" ? (y ?? "Value") : yTitle,
    xFormat: lineTime ?? xFormat,
    yFormat,
    label: scatterLabel,
    details: kind === "scatter" ? data.pointDetails : undefined,
  });
  if (kind === "scatter" || kind === "line") {
    const evidence = kind === "scatter" ? data.scatterTiles : data.lineBuckets;
    const bucketGaps = kind === "line" && data.sampled ? data.lineBuckets : undefined;
    const evidenceSeries = evidence?.length
      ? kind === "scatter"
        ? scatterTileSeries(evidence)
        : lineBucketSeries(evidence)
      : null;
    return {
      ...base,
      xAxis: valueAxis(xTitle, xFormatter, data.xUnit),
      yAxis: valueAxis(yTitle, yFormatter, data.yUnit),
      tooltip: {
        ...tooltip,
        ...(kind === "scatter"
          ? {
              renderMode: "html",
              className: "chart-point-tooltip",
              backgroundColor: "rgba(255, 255, 255, 0.85)",
              enterable: false,
              extraCssText:
                "z-index:2;white-space:pre-line;max-width:calc(100% - 16px);overflow-wrap:anywhere",
            }
          : {}),
        trigger: kind === "line" ? "axis" : "item",
        formatter: (params: Parameters<typeof formatPoint>[0]) => {
          const items = Array.isArray(params) ? params : [params];
          const mark = items.find((item) => item.seriesIndex === 1);
          const point = items.find((item) => item.seriesIndex === 0);
          const content = evidenceSeries
            ? [
                point ? formatPoint(point) : "",
                mark ? extentTooltip(evidence?.[mark.dataIndex], xFormat, yFormat) : "",
              ]
                .filter(Boolean)
                .join("\n")
            : formatPoint(params);
          return kind === "scatter" ? format.encodeHTML(content) : content;
        },
      },
      series: [
        kind === "scatter"
          ? {
              type: "scatter",
              name: y ?? "Value",
              dimensions: [xTitle, yTitle],
              data: data.points ?? [],
              symbolSize: markSize,
              itemStyle: { color: TEAL, opacity: 0.64 },
              large: false,
              progressive: 1600,
              progressiveThreshold: 4000,
              progressiveChunkMode: "mod",
              emphasis: { disabled: true },
              z: 3,
            }
          : {
              type: "line",
              name: y ?? "Value",
              dimensions: [xTitle, yTitle],
              data: lineCoordinates(data.points ?? [], options.lineGap, data.xUnit, bucketGaps),
              connectNulls: false,
              showSymbol: (data.points?.length ?? 0) < 80,
              symbolSize: 4,
              lineStyle: { color: BLUE, width: markSize },
              itemStyle: { color: BLUE },
              // Dense, jagged lines make a costly filled polygon. Keep every
              // point and gap in the stroke and exact hover data.
              ...((data.points?.length ?? 0) <= MAX_FILLED_LINE_POINTS
                ? { areaStyle: { color: "#e8f0f6" } }
                : {}),
            },
        ...(evidenceSeries ? [evidenceSeries] : []),
      ],
    };
  }
  if (kind === "histogram") {
    const histogram = histogramSeries(
      data.bins ?? [],
      options.histogramNormalization ?? "count",
      xFormat,
    );
    return {
      ...base,
      xAxis: valueAxis(xTitle, xFormatter, data.xUnit),
      yAxis: {
        ...valueAxis(histogram.name),
        scale: false,
        minInterval: histogram.name === "Count" ? 1 : undefined,
        axisLabel: {
          ...axis(histogram.name).axisLabel,
          formatter: histogram.name === "Percent" ? "{value}%" : undefined,
        },
      },
      tooltip: { ...tooltip, formatter: histogram.tooltip },
      series: [histogram.series],
    };
  }
  if (kind === "bar") {
    const aggregate = barAggregate ?? (y ? "sum" : "count");
    const measure =
      aggregate === "count"
        ? "Count"
        : `${aggregate === "sum" ? "Sum" : "Mean"} of ${y ?? "Value"}`;
    const vertical = options.barOrientation === "vertical";
    const category = categoryAxis(
      xTitle,
      groups.map((group) => group.label),
      !vertical,
    );
    const value = {
      ...valueAxis(measure),
      scale: false,
      minInterval: aggregate === "count" ? 1 : undefined,
    };
    const showValues = options.barShowValues ?? false;
    const showShare = (options.barShowShare ?? false) && aggregate !== "mean";
    const bars = barDisplay(groups, aggregate, data.barTotal, showValues, showShare);
    const layout = categoryLayout(category);
    return {
      ...base,
      ...(vertical ? layout : {}),
      grid: vertical
        ? { ...layout.grid, top: showValues || showShare ? 24 : grid.top }
        : { ...grid, left: 110, right: showValues || showShare ? 76 : grid.right },
      xAxis: vertical ? category : value,
      yAxis: vertical ? value : { ...category, inverse: true },
      tooltip: { ...tooltip, formatter: bars.tooltip },
      series: [
        {
          type: "bar",
          name: measure,
          barWidth: `${markSize ?? 60}%`,
          data: bars.values,
          itemStyle: { color: TEAL },
          label: {
            show: showValues || showShare,
            position: vertical ? "top" : "right",
            formatter: bars.label,
            fontSize: 10,
          },
        },
        sparseBarSeries(bars.values, vertical),
      ],
    };
  }
  const ordered = sortGroups(groups, options.groupOrder);
  const outliers = distributionOutliers(ordered);
  const showOutliers = options.showOutliers ?? true;
  const observations = groupObservations(ordered);
  const outlierSeries = showOutliers && outliers.values.length > 0;
  const category = categoryAxis(
    xTitle,
    ordered.map((group) => group.label),
  );
  const tooltipDistribution = distributionTooltip(
    ordered,
    outliers.values,
    yFormat,
    showOutliers,
    kind === "box" ? (options.whiskers ?? "iqr") : "iqr",
  );
  return {
    ...base,
    ...categoryLayout(category),
    xAxis: category,
    yAxis: valueAxis(yTitle, yFormatter, data.yUnit),
    tooltip: {
      ...tooltip,
      formatter: (params: Parameters<typeof tooltipDistribution>[0]) => {
        const item = firstDatum(params);
        if (item?.seriesIndex === (outlierSeries ? 2 : 1) && observations.values.length)
          return observations.tooltip(item.dataIndex, yFormat);
        return tooltipDistribution(params);
      },
    },
    series: [
      kind === "violin"
        ? violinSeries(ordered, yTitle, options.violinWidth)
        : {
            type: "boxplot",
            name: yTitle,
            boxWidth: [`${markSize ?? 55}%`, `${markSize ?? 55}%`],
            data: ordered.map((group) => {
              if (!group.summary) return [];
              const [min, q1, median, q3, max] = group.summary;
              return [group.whiskers?.[0] ?? min, q1, median, q3, group.whiskers?.[1] ?? max];
            }),
            itemStyle: { color: "#e6ddef", borderColor: PURPLE },
          },
      ...(outlierSeries ? [outliers.series] : []),
      ...(observations.values.length ? [observations.series] : []),
    ],
  };
}
