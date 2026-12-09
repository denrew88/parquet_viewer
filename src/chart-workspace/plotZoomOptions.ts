/** Pure options shared by the desktop and standalone offline renderer. */
export const chartDataZoom = (["x", "y"] as const).map((axis) => ({
  id: `chart-${axis}`,
  type: "inside",
  ...(axis === "x" ? { xAxisIndex: 0 } : { yAxisIndex: 0 }),
  filterMode: "none",
  zoomOnMouseWheel: "ctrl",
  moveOnMouseMove: "shift",
  moveOnMouseWheel: false,
  cursorGrab: "crosshair",
}));
