export interface NotebookMenuPoint {
  x: number;
  y: number;
}

/** Sidebar buttons are outside the retained runtime, so owner and rail visibility
 * must be checked separately from a runtime's hidden/inert state. */
export function notebookAnchorAvailable(anchor: Element | null | undefined): anchor is HTMLElement {
  if (
    !(anchor instanceof HTMLElement) ||
    !anchor.isConnected ||
    anchor.matches(":disabled") ||
    anchor.closest("[hidden],[inert]")
  )
    return false;
  const row = anchor.closest("[data-notebook-row]");
  if (row && !row.querySelector("[role='tab'][aria-selected='true']")) return false;
  if (anchor.closest("[data-layout='rail']") && (!row || !anchor.matches("[role='tab']")))
    return false;
  for (let element: HTMLElement | null = anchor; element; element = element.parentElement) {
    const style = getComputedStyle(element);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse"
    )
      return false;
  }
  return true;
}

export const notebookAnchorLayout = (anchor: HTMLElement) =>
  anchor.closest("[data-layout]")?.getAttribute("data-layout") ?? null;
