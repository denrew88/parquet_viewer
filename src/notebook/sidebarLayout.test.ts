import { describe, expect, it } from "vitest";
import { clampSidebarWidth, sidebarMaximum, sidebarWidthForKey } from "./sidebarLayout";

describe("Notebook sidebar session layout", () => {
  it("clamps preference and preserves 800px analysis plus separator when docked", () => {
    expect(clampSidebarWidth(0, 1440)).toBe(160);
    expect(clampSidebarWidth(900, 1440)).toBe(320);
    expect(sidebarMaximum(1101)).toBe(296);
    expect(1101 - clampSidebarWidth(320, 1101) - 5).toBe(800);
    expect(clampSidebarWidth(320, 800)).toBe(320);
  });
  it("bounds keyboard resizing without changing authored notebook state", () => {
    expect(sidebarWidthForKey("Home", 220, 1440)).toBe(160);
    expect(sidebarWidthForKey("End", 220, 1101)).toBe(296);
    expect(sidebarWidthForKey("ArrowLeft", 160, 1440)).toBe(160);
    expect(sidebarWidthForKey("ArrowRight", 320, 1440)).toBe(320);
    expect(sidebarWidthForKey("Delete", 220, 1440)).toBeNull();
  });
});
