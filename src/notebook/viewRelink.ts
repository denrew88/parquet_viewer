import type { NotebookAnalysisView, NotebookColumn } from "./model";

export const OMIT_COLUMN = "__dvnb_omit_column__";
export function viewColumnIds(view: NotebookAnalysisView): string[] {
  const ids = new Set([...view.grid.order, ...view.grid.hidden, ...Object.keys(view.grid.widths)]);
  for (const plan of [view.draftPlan, view.committedPlan]) {
    plan.filters.forEach((filter) => ids.add(filter.columnId));
    plan.sort.forEach((sort) => ids.add(sort.columnId));
    plan.projection.forEach((id) => ids.add(id));
    plan.search?.targetColumnIds.forEach((id) => ids.add(id));
  }
  return [...ids];
}
export function suggestViewMapping(
  view: NotebookAnalysisView,
  oldColumns: readonly NotebookColumn[],
  newColumns: readonly NotebookColumn[],
): Record<string, string> {
  return Object.fromEntries(
    viewColumnIds(view).map((id) => {
      const previous = oldColumns.find((column) => column.id === id);
      const named = previous ? newColumns.filter((column) => column.name === previous.name) : [];
      const oldNamed = previous ? oldColumns.filter((column) => column.name === previous.name) : [];
      return [
        id,
        oldNamed.length === 1 &&
        named.length === 1 &&
        named[0].logicalType === previous?.logicalType
          ? named[0].id
          : "",
      ];
    }),
  );
}
export function applyViewMapping(
  view: NotebookAnalysisView,
  mapping: Readonly<Record<string, string>>,
  newColumns: readonly NotebookColumn[],
): NotebookAnalysisView {
  const seen = new Set<string>();
  for (const id of viewColumnIds(view)) {
    const target = mapping[id];
    if (!target)
      throw new Error("Map each saved column or explicitly omit it before applying the view.");
    if (target === OMIT_COLUMN) continue;
    if (!newColumns.some((column) => column.id === target) || seen.has(target))
      throw new Error("Each saved column must map to a different current column.");
    seen.add(target);
  }
  const column = (id: string) => (mapping[id] === OMIT_COLUMN ? null : mapping[id]);
  const plan = (value: NotebookAnalysisView["draftPlan"]) => ({
    filters: value.filters.flatMap((filter) =>
      column(filter.columnId)
        ? [{ ...filter, columnId: column(filter.columnId)!, values: [...filter.values] }]
        : [],
    ),
    sort: value.sort.flatMap((sort) =>
      column(sort.columnId) ? [{ ...sort, columnId: column(sort.columnId)! }] : [],
    ),
    projection: value.projection.flatMap((id) => column(id) ?? []),
    search:
      value.search &&
      !(
        value.search.targetColumnIds.length > 0 &&
        value.search.targetColumnIds.every((id) => !column(id))
      )
        ? {
            ...value.search,
            targetColumnIds: value.search.targetColumnIds.flatMap((id) => column(id) ?? []),
          }
        : null,
  });
  return {
    draftPlan: plan(view.draftPlan),
    committedPlan: plan(view.committedPlan),
    grid: {
      order: view.grid.order.flatMap((id) => column(id) ?? []),
      hidden: view.grid.hidden.flatMap((id) => column(id) ?? []),
      widths: Object.fromEntries(
        Object.entries(view.grid.widths).flatMap(([id, width]) =>
          column(id) ? [[column(id)!, width]] : [],
        ),
      ),
    },
  };
}
