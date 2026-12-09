import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NotebookViewReview } from "./NotebookViewReview";
import { applyViewMapping, OMIT_COLUMN, suggestViewMapping } from "./viewRelink";
import type { NotebookAnalysisView, NotebookColumn } from "./model";

const columns: NotebookColumn[] = [
  { id: "c0", ordinal: 0, name: "category", logicalType: "Utf8", nullable: true },
  { id: "c1", ordinal: 1, name: "amount", logicalType: "Int64", nullable: true },
];
const view: NotebookAnalysisView = {
  draftPlan: {
    filters: [{ id: "f", columnId: "c0", scalarType: "text", operator: "equals", values: [""] }],
    sort: [],
    search: {
      text: "needle",
      mode: "filter",
      targetColumnIds: ["c0"],
      caseSensitive: true,
      exact: false,
    },
    projection: ["c1", "c0"],
  },
  committedPlan: {
    filters: [],
    sort: [{ columnId: "c1", direction: "descending", nullsLast: true }],
    search: null,
    projection: [],
  },
  grid: { order: ["c1", "c0"], hidden: ["c0"], widths: { c1: 222 } },
};
describe("notebook schema-change view recovery", () => {
  it("maps reordered physical fields only by unique name and exact logical type", () => {
    const current = [
      { ...columns[1], id: "c0", ordinal: 0 },
      { ...columns[0], id: "c1", ordinal: 1 },
    ];
    const mapping = suggestViewMapping(view, columns, current);
    expect(mapping).toEqual({ c0: "c1", c1: "c0" });
    const mapped = applyViewMapping(view, mapping, current);
    expect(mapped.draftPlan.filters[0]).toEqual({ ...view.draftPlan.filters[0], columnId: "c1" });
    expect(mapped.committedPlan.sort[0].columnId).toBe("c0");
    expect(mapped.grid).toEqual({ order: ["c0", "c1"], hidden: ["c1"], widths: { c0: 222 } });
  });
  it("never guesses renamed, changed-type or duplicate-name fields by their ordinal", () => {
    expect(
      suggestViewMapping(view, columns, [
        { ...columns[0], name: "renamed" },
        { ...columns[1], logicalType: "Utf8" },
      ]),
    ).toEqual({ c1: "", c0: "" });
    expect(
      suggestViewMapping(view, columns, [columns[0], { ...columns[1], name: "category" }]).c0,
    ).toBe("");
    expect(
      suggestViewMapping(view, [columns[0], { ...columns[1], name: "category" }], columns).c0,
    ).toBe("");
    expect(() => applyViewMapping(view, { c0: "", c1: "c1" }, columns)).toThrow(
      "Map each saved column",
    );
    expect(() => applyViewMapping(view, { c0: "c0", c1: "c0" }, columns)).toThrow(
      "different current column",
    );
  });
  it("only removes conditions after an explicit omission and never broadens a targeted search", () => {
    const mapped = applyViewMapping(view, { c0: OMIT_COLUMN, c1: "c1" }, columns);
    expect(mapped.draftPlan.filters).toEqual([]);
    expect(mapped.draftPlan.search).toBeNull();
    expect(mapped.committedPlan.sort).toEqual(view.committedPlan.sort);
    expect(view.draftPlan.filters).toHaveLength(1);
  });
  it("requires an explicit review choice before applying a renamed column", () => {
    const onApply = vi.fn();
    render(
      <NotebookViewReview
        view={view}
        oldColumns={columns}
        columns={[{ ...columns[0], name: "renamed" }, columns[1]]}
        onApply={onApply}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply saved view" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Map each saved column");
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "Map saved column 1" }), {
      target: { value: "c0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply saved view" }));
    expect(onApply).toHaveBeenCalledWith(view);
  });
});
