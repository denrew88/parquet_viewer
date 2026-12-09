import { describe, expect, it } from "vitest";
import { notebookDirtySignature } from "./dirtySignature";
import { NotebookRuntimeAdapter } from "./runtimeAdapter";
import { EMPTY_QUERY_PLAN } from "../query/model";
import type { NotebookWorkspace } from "./model";

function workspace(): NotebookWorkspace {
  const value = new NotebookRuntimeAdapter().capture({
    files: [],
    surface: "charts",
    activeFile: null,
  }).workspace;
  value.sources.push({
    id: "source-analysis",
    fileId: "file-analysis",
    label: "data.parquet",
    format: "parquet",
    path: "C:/data.parquet",
    csv: null,
    columns: ["value", "other"].map((name, ordinal) => ({
      id: `c${ordinal}`,
      ordinal,
      name,
      logicalType: "Double",
      nullable: true,
    })),
    rowCount: 10,
    fingerprint: null,
    entry: null,
  });
  const column = {
    datasetId: "source-analysis",
    columnId: "c0",
    ordinal: 0,
    name: "value",
    logicalType: "Double",
  };
  const card = {
    id: "card-analysis",
    title: "Histogram",
    kind: "histogram" as const,
    binding: { kind: "file" as const, sourceId: "source-analysis", selection: null },
    x: column,
    y: null,
    filter: null,
    options: {},
    width: null,
    height: 270,
    view: null,
  };
  value.state.charts.push({
    id: "sheet-analysis",
    name: "Analysis",
    cards: [card, { ...card, id: "card-secondary", title: "Other chart" }],
  });
  value.state.sql.push({
    id: "sql-analysis",
    name: "Analysis query",
    sql: "SELECT * FROM data;",
    bindings: [{ sourceId: "source-analysis", alias: "data", columnMode: "name" }],
    originSourceId: null,
    lastResultId: null,
    resultView: {
      draftPlan: EMPTY_QUERY_PLAN,
      committedPlan: EMPTY_QUERY_PLAN,
      grid: { order: [], hidden: [], widths: {} },
    },
  });
  return value;
}
const copy = (value: NotebookWorkspace): NotebookWorkspace =>
  JSON.parse(JSON.stringify(value)) as NotebookWorkspace;
describe("notebook semantic dirty signature", () => {
  it("equates default full-percent hydration with a null view without changing captured export state", () => {
    const before = workspace(),
      after = copy(before),
      card = after.state.charts[0].cards[0];
    card.view = { x: { start: 0, end: 100 }, y: { start: 0, end: 100 } };
    card.plotDomain = [0, 10, 0, 20];
    const captured = JSON.stringify(after);
    expect(notebookDirtySignature(after)).toBe(notebookDirtySignature(before));
    expect(JSON.stringify(after)).toBe(captured);
  });
  it("ignores only recalculated viewport metadata when the authored non-full view is unchanged", () => {
    const before = workspace();
    before.state.charts[0].cards[0].view = { x: { start: 20, end: 60 }, y: { start: 0, end: 100 } };
    const after = copy(before),
      card = after.state.charts[0].cards[0];
    card.plotDomain = [0, 10, 0, 20];
    card.semanticDetail = { kind: "range", x: [2, 6] };
    expect(notebookDirtySignature(after)).toBe(notebookDirtySignature(before));
  });
  it("does not discard an explicit semantic range when there is no authored viewport to explain it", () => {
    const before = workspace(),
      after = copy(before);
    after.state.charts[0].cards[0].semanticDetail = { kind: "range", x: [2, 6] };
    expect(notebookDirtySignature(after)).not.toBe(notebookDirtySignature(before));
  });
  it("canonicalizes object property order while preserving array order and values", () => {
    const before = workspace();
    before.state.charts[0].cards[0].options = { xScale: "linear", yScale: "log1p" };
    const after = copy(before);
    after.state.charts[0].cards[0].options = { yScale: "log1p", xScale: "linear" };
    after.savedAt = new Date().toISOString();
    expect(notebookDirtySignature(after)).toBe(notebookDirtySignature(before));
  });
  const edits: { name: string; apply(value: NotebookWorkspace): void }[] = [
    {
      name: "SQL editor text",
      apply: (value) => {
        value.state.sql[0].sql = "SELECT 42;";
      },
    },
    {
      name: "axis",
      apply: (value) => {
        value.state.charts[0].cards[0].x = {
          datasetId: "source-analysis",
          columnId: "c1",
          ordinal: 1,
          name: "other",
          logicalType: "Double",
        };
      },
    },
    {
      name: "chart option",
      apply: (value) => {
        value.state.charts[0].cards[0].options.xScale = "log10";
      },
    },
    {
      name: "percent zoom",
      apply: (value) => {
        value.state.charts[0].cards[0].view = {
          x: { start: 10, end: 70 },
          y: { start: 0, end: 100 },
        };
      },
    },
    {
      name: "explicit value bounds",
      apply: (value) => {
        value.state.charts[0].cards[0].view = {
          x: { startValue: 0, endValue: 10 },
          y: { startValue: 0, endValue: 20 },
        };
      },
    },
    {
      name: "card move",
      apply: (value) => {
        value.state.charts[0].cards.reverse();
      },
    },
    {
      name: "card size",
      apply: (value) => {
        value.state.charts[0].cards[0].width = 420;
      },
    },
    {
      name: "card title",
      apply: (value) => {
        value.state.charts[0].cards[0].title = "Edited chart";
      },
    },
  ];
  it.each(edits)("keeps $name changes dirty", ({ apply }) => {
    const before = workspace(),
      after = copy(before);
    apply(after);
    expect(notebookDirtySignature(after)).not.toBe(notebookDirtySignature(before));
  });
});
