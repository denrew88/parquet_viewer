import type { NotebookWorkspace } from "./model";
import type { PlotView } from "../chart-workspace/usePlotZoom";

function fullPercentView(view: PlotView | null): boolean {
  return (
    view !== null &&
    (["x", "y"] as const).every((axis) => {
      const range = view[axis];
      return (
        "start" in range &&
        range.start === 0 &&
        range.end === 100 &&
        Object.keys(range).every((key) => key === "start" || key === "end")
      );
    })
  );
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  const result = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(value).sort()) {
    const member = (value as Record<string, unknown>)[key];
    if (member !== undefined) result[key] = canonical(member);
  }
  return result;
}

/** Compare authored analysis state, without mutating the captured export model. */
export function notebookDirtySignature(workspace: NotebookWorkspace): string {
  const charts = workspace.state.charts.map((sheet) => ({
    ...sheet,
    cards: sheet.cards.map((card) => {
      const normalized = { ...card, view: fullPercentView(card.view) ? null : card.view };
      // ECharts records these as it hydrates/recalculates. The authored view,
      // source, axes and settings remain in the signature and detect real edits.
      delete normalized.plotDomain;
      if (normalized.view !== null) delete normalized.semanticDetail;
      return normalized;
    }),
  }));
  return JSON.stringify(
    canonical({ ...workspace, savedAt: "", state: { ...workspace.state, charts } }),
  );
}
