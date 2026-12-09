export const SIDEBAR_DEFAULT_WIDTH = 220;
export const SIDEBAR_MIN_WIDTH = 160;
export const SIDEBAR_MAX_WIDTH = 320;
export const SIDEBAR_RAIL_WIDTH = 40;
export const SIDEBAR_BREAKPOINT = 1100;
export const SIDEBAR_SEPARATOR_WIDTH = 5;

export function sidebarMaximum(viewportWidth: number) {
  return viewportWidth <= SIDEBAR_BREAKPOINT
    ? SIDEBAR_MAX_WIDTH
    : Math.max(
        SIDEBAR_MIN_WIDTH,
        Math.min(SIDEBAR_MAX_WIDTH, viewportWidth - 800 - SIDEBAR_SEPARATOR_WIDTH),
      );
}
export function clampSidebarWidth(width: number, viewportWidth: number) {
  return Math.max(SIDEBAR_MIN_WIDTH, Math.min(sidebarMaximum(viewportWidth), width));
}
export function sidebarWidthForKey(key: string, width: number, viewportWidth: number) {
  if (key === "Home") return SIDEBAR_MIN_WIDTH;
  if (key === "End") return sidebarMaximum(viewportWidth);
  if (key === "ArrowLeft") return clampSidebarWidth(width - 10, viewportWidth);
  if (key === "ArrowRight") return clampSidebarWidth(width + 10, viewportWidth);
  return null;
}
