import { describe, expect, it } from "vitest";
import { clampQueryPane, QUERY_SEPARATOR_PX } from "./useVerticalSplitter";
import { GRID_HEADER_HEIGHT, GRID_ROW_HEIGHT, GRID_BOTTOM_CLEARANCE } from "../gridSizing";

describe("SQL Query and output split", () => {
  it("has a usable range at the minimum workspace height", () => {
    expect(clampQueryPane(438, null)).toEqual({ min: 64, max: 99, top: 99 });
    expect(clampQueryPane(438, 10000).top).toBe(99);
    const minimum = clampQueryPane(404, 10000);
    expect(minimum.top).toBeGreaterThanOrEqual(64);
    const output = 404 - minimum.top - QUERY_SEPARATOR_PX;
    // Measured minimum layout: output tabs36, saved notice24, heading48,
    // three toolbars30 each and pager30 must leave one full data row visible.
    const grid = output - 36 - 24 - 48 - 3 * 30 - 30;
    expect(grid).toBeGreaterThanOrEqual(
      GRID_HEADER_HEIGHT + GRID_ROW_HEIGHT + GRID_BOTTOM_CLEARANCE,
    );
  });

  it("clamps a stored preference against the measured space", () => {
    expect(clampQueryPane(810, 370).top).toBe(370);
    expect(clampQueryPane(438, 370).top).toBe(99);
    expect(clampQueryPane(0, 370)).toEqual({ min: 0, max: 0, top: 0 });
  });
  it("keeps a complete saved result row at compact 768px without using the minimum-window editor budget", () => {
    const total = 572;
    const compact = clampQueryPane(total, 10000);
    expect(compact.min).toBe(140);
    expect(compact.top).toBeGreaterThanOrEqual(140);
    const output = total - compact.top - QUERY_SEPARATOR_PX;
    // Compact uses the normal larger tools: tabs36, notice24, heading48,
    // query/column38, selection40 and paging40.
    const grid = output - 36 - 24 - 48 - 38 - 38 - 40 - 40;
    expect(grid).toBeGreaterThanOrEqual(
      GRID_HEADER_HEIGHT + GRID_ROW_HEIGHT + GRID_BOTTOM_CLEARANCE,
    );
  });
});
