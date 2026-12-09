import { describe, expect, it } from "vitest";
import type { DataPage, FileSummary } from "../backend";
import { parseFileSummary } from "../backend";
import type { NotebookOpenResponse } from "./model";
import {
  NotebookRuntimeAdapter,
  remapGrid,
  remapPlan,
  restoreNotebookStates,
} from "./runtimeAdapter";
import { emptyGridView, type NotebookSqlRuntime } from "./runtimeState";
import { EMPTY_QUERY_PLAN } from "../query/model";
import { notebookSqlBindings } from "./sqlBindings";

const summary: FileSummary = {
  sessionId: "runtime-source-session",
  fileName: "sales.parquet",
  path: "C:/sales.parquet",
  format: "parquet",
  fileSize: 1024,
  rowCount: 2,
  rowCountStatus: {
    state: "complete",
    rowsScanned: 2,
    bytesScanned: 1024,
    totalBytes: 1024,
    generation: 1,
    message: null,
  },
  columnCount: 2,
  rowGroupCount: 1,
  columns: ["value", "value"].map((name) => ({
    name,
    logicalType: "Int64",
    valueLogicalType: "Int64",
    nullable: true,
    physicalType: "INT64",
  })),
  rowGroups: [],
  csvMetadata: null,
};
const page: DataPage = {
  sessionId: "runtime-result",
  offset: 0,
  limit: 100,
  totalRows: 2,
  hasMore: false,
  columns: ["sql0", "sql1"],
  rows: [
    [
      { kind: "int", display: "9007199254740993" },
      { kind: "null", display: null },
    ],
    [
      { kind: "int", display: "9223372036854775807" },
      { kind: "string", display: "" },
    ],
  ],
};
const source = {
  id: "ui-file",
  documentId: "runtime-source-document",
  sessionId: summary.sessionId,
  summary,
  activeTab: "data" as const,
};
const result = {
  execution: {
    runId: "runtime-run",
    sql: "SELECT * FROM sales -- A",
    editorSql: "SELECT * FROM sales -- A",
    tables: [
      {
        documentId: source.documentId,
        sessionId: source.sessionId,
        alias: "sales",
        columnMode: "ordinal" as const,
      },
    ],
  },
  status: {
    runId: "runtime-run",
    state: "complete" as const,
    phase: "complete",
    elapsedMs: 1,
    rowsProduced: 2,
    resultId: "runtime-result",
    columns: [
      { id: "sql0", name: "duplicate", logicalType: "Int64", nullable: true },
      { id: "sql1", name: "duplicate", logicalType: "Utf8", nullable: true },
    ],
    rowCount: 2,
    planText: null,
    planJson: null,
    warnings: [],
    error: null,
  },
  summary: {
    ...summary,
    sessionId: "runtime-result",
    columns: [
      { ...summary.columns[0], name: "sql0" },
      { ...summary.columns[1], name: "sql1" },
    ],
  },
  page,
};
const sql: NotebookSqlRuntime = {
  tabs: [
    {
      id: "ui-query",
      name: "Revenue",
      state: {
        sql: "SELECT 42 -- B",
        tables: [
          {
            documentId: source.documentId,
            sessionId: source.sessionId,
            alias: "renamed",
            columnMode: "name",
          },
        ],
        result,
        draftPlan: EMPTY_QUERY_PLAN,
        committedPlan: EMPTY_QUERY_PLAN,
        grid: emptyGridView(),
      },
    },
  ],
  activeId: "ui-query",
  history: [result],
};

describe("Data Viewer Notebook runtime adapter", () => {
  it("saves a relinked current sales alias and ordinal mode while successful A still names the old source", () => {
    const adapter = new NotebookRuntimeAdapter();
    const sales = {
      ...source,
      summary: {
        ...summary,
        columns: summary.columns.map((column, index) => ({
          ...column,
          name: index ? "amount" : "id",
        })),
      },
    };
    const customer = {
      ...source,
      id: "customer-tab",
      documentId: "customer-doc",
      sessionId: "customer-session",
      summary: {
        ...summary,
        sessionId: "customer-session",
        fileName: "customers.parquet",
        path: "C:/customers.parquet",
      },
    };
    const salesBinding = {
      documentId: sales.documentId,
      sessionId: sales.sessionId,
      alias: "sales",
      columnMode: "ordinal" as const,
    };
    const customerBinding = {
      documentId: customer.documentId,
      sessionId: customer.sessionId,
      alias: "customers",
      columnMode: "name" as const,
    };
    const success = {
      ...result,
      execution: { ...result.execution, tables: [salesBinding, customerBinding] },
    };
    const liveSql: NotebookSqlRuntime = {
      ...sql,
      tabs: [
        {
          ...sql.tabs[0],
          state: { ...sql.tabs[0].state, tables: [salesBinding, customerBinding], result: success },
        },
      ],
      history: [success],
    };
    const initial = adapter.capture({
      files: [sales, customer],
      sql: liveSql,
      surface: "charts",
      activeFile: sales.id,
    });
    const oldSource = initial.workspace.sources.find((item) => item.label === "sales.parquet")!;
    const replacement = {
      ...oldSource,
      id: crypto.randomUUID(),
      columns: oldSource.columns.map((column) =>
        column.name === "amount" ? { ...column, name: "revenue" } : column,
      ),
    };
    const workspace = {
      ...initial.workspace,
      sources: [...initial.workspace.sources, replacement],
      state: {
        ...initial.workspace.state,
        data: initial.workspace.state.data.map((data) =>
          data.sourceId === oldSource.id ? { ...data, sourceId: replacement.id } : data,
        ),
        sql: initial.workspace.state.sql.map((tab) => ({
          ...tab,
          bindings: tab.bindings.map((binding) =>
            binding.sourceId === oldSource.id ? { ...binding, sourceId: replacement.id } : binding,
          ),
        })),
      },
    };
    const newSales = {
      ...sales,
      documentId: "new-sales-doc",
      sessionId: "new-sales-session",
      summary: {
        ...sales.summary,
        sessionId: "new-sales-session",
        columns: sales.summary.columns.map((column) =>
          column.name === "amount" ? { ...column, name: "revenue" } : column,
        ),
      },
    };
    const runtime = {
      ...initial.runtime,
      sources: initial.runtime.sources.map((item) =>
        item.sourceId === oldSource.id
          ? {
              ...item,
              sourceId: replacement.id,
              documentId: newSales.documentId,
              sessionId: newSales.sessionId,
              columnIds: ["id", "revenue"],
            }
          : item,
      ),
    };
    const opened: NotebookOpenResponse = {
      workspace,
      runtime,
      stageId: "stage",
      sources: [],
      results: [
        {
          resultId: workspace.results[0].id,
          status: success.status,
          summary: success.summary,
          page: success.page,
        },
      ],
      diagnostics: [],
      target: {
        path: "C:/analysis.dvnb",
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    };
    const restored = restoreNotebookStates(opened);
    const currentSales = {
      ...salesBinding,
      documentId: newSales.documentId,
      sessionId: newSales.sessionId,
    };
    restored.sql.tabs[0].state.tables = notebookSqlBindings(
      [customerBinding],
      restored.sql.tabs[0].state.tables,
      [currentSales, customerBinding],
    );
    const saved = adapter.relinked(opened).capture({
      files: [newSales, customer],
      sql: restored.sql,
      surface: "charts",
      activeFile: sales.id,
    }).workspace;
    expect(saved.state.sql[0].bindings.find((binding) => binding.alias === "sales")).toEqual({
      sourceId: replacement.id,
      alias: "sales",
      columnMode: "ordinal",
    });
    expect(
      saved.state.sql[0].bindings.find((binding) => binding.alias === "customers")?.columnMode,
    ).toBe("name");
    expect(saved.results[0].bindings.find((binding) => binding.alias === "sales")).toEqual({
      sourceId: oldSource.id,
      alias: "sales",
      columnMode: "ordinal",
    });
    expect(saved.results[0].sql).toContain("-- A");
    expect(saved.state.sql[0].sql).toContain("-- B");
    expect(saved.sources.find((item) => item.id === oldSource.id)?.columns[1].name).toBe("amount");
    expect(saved.sources.find((item) => item.id === replacement.id)?.columns[1].name).toBe(
      "revenue",
    );
  });
  it("keeps successful SQL A and its aliases separately from editor B and uses independent permanent IDs", () => {
    const adapter = new NotebookRuntimeAdapter();
    const first = adapter.capture({ files: [source], sql, surface: "sql", activeFile: source.id });
    const second = adapter.capture({ files: [source], sql, surface: "sql", activeFile: source.id });
    expect(first.workspace.results[0].sql).toContain("-- A");
    expect(first.workspace.results[0].bindings[0].alias).toBe("sales");
    expect(first.workspace.state.sql[0].sql).toContain("-- B");
    expect(first.workspace.state.sql[0].bindings[0].alias).toBe("renamed");
    expect(first.workspace.sources[0].id).toBe(second.workspace.sources[0].id);
    expect(first.workspace.state.sql[0].id).toBe(second.workspace.state.sql[0].id);
    expect(JSON.stringify(first.workspace)).not.toContain("runtime-");
    expect(first.runtime.results[0].runtimeResultId).toBe("runtime-result");
    // Cells, including values beyond Number precision, stay in typed backend snapshots.
    expect(JSON.stringify(first.workspace)).not.toContain("9007199254740993");
  });
  it("keeps a pinned result and its orphan source when the original tab/file has been closed", () => {
    const adapter = new NotebookRuntimeAdapter();
    adapter.observeFile(source);
    adapter.observeResult(result);
    adapter.retireFile(source.documentId, source.sessionId);
    const captured = adapter.capture({
      files: [],
      surface: "charts",
      activeFile: null,
      charts: {
        sheets: [
          {
            id: "ui-sheet",
            name: "Historical",
            cards: [
              {
                id: "ui-card",
                title: "Pinned",
                kind: "scatter",
                binding: {
                  kind: "pinned",
                  sourceId: "sql:ui-query",
                  name: "Revenue",
                  source: {
                    kind: "sql",
                    runId: result.status.runId,
                    resultId: result.status.resultId,
                  },
                  columns: result.status.columns,
                },
                x: null,
                y: null,
                filter: null,
                options: {},
                width: 50,
                height: 270,
              },
            ],
          },
        ],
        active: "ui-sheet",
        selected: {},
        views: {},
        rendered: {},
      },
    });
    expect(captured.workspace.state.data).toHaveLength(0);
    expect(captured.workspace.state.sql).toHaveLength(0);
    expect(captured.workspace.results).toHaveLength(1);
    expect(captured.workspace.sources).toHaveLength(1);
    expect(captured.runtime.sources).toHaveLength(0);
    expect(captured.workspace.state.charts[0].cards[0].binding?.kind).toBe("pinned");
  });
  it("preserves duplicate labels with distinct physical column IDs", () => {
    const capture = new NotebookRuntimeAdapter().capture({
      files: [source],
      sql,
      surface: "files",
      activeFile: source.id,
    });
    expect(capture.workspace.results[0].columns.map((column) => column.name)).toEqual([
      "duplicate",
      "duplicate",
    ]);
    expect(capture.workspace.results[0].columns.map((column) => column.id)).toEqual(["c0", "c1"]);
  });
  it("uses original duplicate or blank Parquet labels while retaining distinct physical runtime keys", () => {
    const labeledFile = {
      ...source,
      summary: parseFileSummary({
        ...summary,
        formatDescriptor: {
          id: "parquet",
          displayName: "Parquet",
          extensions: ["parquet"],
          mimeTypes: ["application/vnd.apache.parquet"],
          capabilities: ["typedSchema", "columnProjection"],
        },
        formatDetails: [],
        columnCount: 3,
        rowGroupCount: 0,
        columns: ["_dv_col_0", "_dv_col_1", "_dv_col_2"].map((name) => ({
          ...summary.columns[0],
          name,
        })),
        columnLabels: { _dv_col_0: "amount", _dv_col_1: "amount", _dv_col_2: "" },
      }),
    };
    const captured = new NotebookRuntimeAdapter().capture({
      files: [labeledFile],
      surface: "files",
      activeFile: source.id,
    });
    expect(captured.workspace.sources[0].columns.map((column) => column.name)).toEqual([
      "amount",
      "amount",
      "",
    ]);
    expect(captured.workspace.sources[0].columns.map((column) => column.id)).toEqual([
      "c0",
      "c1",
      "c2",
    ]);
    expect(captured.runtime.sources[0].columnIds).toEqual(["_dv_col_0", "_dv_col_1", "_dv_col_2"]);
  });
  it("remaps result view column identity by physical order, preserving filter literals and row-order instructions", () => {
    const plan = {
      filters: [
        {
          id: "f",
          columnId: "sql1",
          scalarType: "text" as const,
          operator: "equals" as const,
          values: [""],
        },
      ],
      search: null,
      sort: [{ columnId: "sql0", direction: "descending" as const, nullsLast: true as const }],
      projection: ["sql1", "sql0"],
    };
    expect(remapPlan(plan, ["sql0", "sql1"], ["c0", "c1"])).toEqual({
      ...plan,
      filters: [{ ...plan.filters[0], columnId: "c1" }],
      sort: [{ ...plan.sort[0], columnId: "c0" }],
      projection: ["c1", "c0"],
    });
    expect(
      remapGrid(
        { order: ["sql1", "sql0"], hidden: ["sql0"], widths: { sql1: 330 } },
        ["sql0", "sql1"],
        ["c0", "c1"],
      ),
    ).toEqual({ order: ["c1", "c0"], hidden: ["c0"], widths: { c1: 330 } });
  });
  it("restores omitted results as unavailable and never fabricates an executed query", () => {
    const captured = new NotebookRuntimeAdapter().capture({
      files: [source],
      sql,
      surface: "sql",
      activeFile: source.id,
    });
    captured.workspace.results[0].snapshot = null;
    const opened: NotebookOpenResponse = {
      ...captured,
      runtime: { ...captured.runtime, results: [] },
      stageId: "stage",
      sources: [],
      results: [],
      diagnostics: [],
      target: {
        path: "C:/analysis.dvnb",
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    };
    const restored = restoreNotebookStates(opened);
    expect(restored.sql.tabs[0].state.sql).toContain("-- B");
    expect(restored.sql.tabs[0].state.result).toBeNull();
    expect(restored.sql.tabs[0].state.omittedResult?.sql).toContain("-- A");
  });
  it("completes session-specific CSV settings even after its file tab is closed", () => {
    const adapter = new NotebookRuntimeAdapter();
    const csvFile = { ...source, summary: { ...summary, format: "csv" } };
    const record = adapter.observeFile(csvFile);
    const sourceId = record.portable.id;
    adapter.retireFile(source.documentId, source.sessionId);
    adapter.provideCsvProfile(source.documentId, source.sessionId, {
      generation: 5,
      mode: "allText",
      columns: [],
    });
    adapter.observeResult(result);
    const captured = adapter.capture({ files: [], sql, surface: "sql", activeFile: null });
    const completed = adapter.completeProfiles(captured.workspace);
    expect(completed.sources[0].id).toBe(sourceId);
    expect(completed.sources[0].csv?.profile.mode).toBe("allText");
    expect(captured.runtime.sources).toHaveLength(0);
    expect(captured.runtime.results[0].executionSources).toEqual([
      { sourceId, documentId: source.documentId, sessionId: source.sessionId },
    ]);
  });
  it("turns a large whole-file column selection into one mandatory projected snapshot shared by duplicate cards", () => {
    const adapter = new NotebookRuntimeAdapter();
    const selectedFile = {
      ...source,
      summary: {
        ...summary,
        rowCount: 1_000_001,
        columns: summary.columns.map((column, ordinal) => ({
          ...column,
          name: ordinal === 0 ? "a" : "b",
        })),
      },
    };
    const binding = {
      kind: "file" as const,
      sourceId: `file:${source.documentId}`,
      sessionId: source.sessionId,
      name: "Large selection",
      selection: { sessionId: source.sessionId, columnIds: ["b", "a"], rowCount: 1_000_001 },
    };
    const column = (id: string) => ({
      column: { id, name: id, logicalType: "Int64" },
      generation: JSON.stringify(["file", source.documentId, source.sessionId, null]),
    });
    const card = {
      id: "selection-card",
      title: "Selected columns",
      kind: "scatter" as const,
      binding,
      x: column("a"),
      y: column("b"),
      filter: null,
      options: {},
      width: 50,
      height: 270,
    };
    const capture = adapter.capture({
      files: [selectedFile],
      surface: "charts",
      activeFile: source.id,
      charts: {
        sheets: [{ id: "sheet", name: "Sheet", cards: [card, { ...card, id: "copy-card" }] }],
        active: "sheet",
        selected: {},
        views: {},
        rendered: {},
      },
    });
    expect(capture.workspace.blocks).toHaveLength(1);
    expect(capture.workspace.blocks[0].snapshot.entry).toMatch(/^snapshots\//);
    expect(capture.workspace.blocks[0].columns.map((column) => column.name)).toEqual(["b", "a"]);
    expect(capture.workspace.blocks[0].selection?.columnIds).toEqual(["c1", "c0"]);
    expect(capture.runtime.blocks).toHaveLength(1);
    expect(capture.runtime.blocks[0].runtimeBlockId).toBeUndefined();
    expect(capture.runtime.blocks[0].fileSelection?.selection.columnIds).toEqual(["b", "a"]);
    expect(capture.workspace.state.charts[0].cards.map((item) => item.binding)).toEqual([
      { kind: "block", blockId: capture.workspace.blocks[0].id },
      { kind: "block", blockId: capture.workspace.blocks[0].id },
    ]);
    expect(capture.workspace.state.charts[0].cards[0].x?.columnId).toBe("c1");
    expect(capture.workspace.state.charts[0].cards[0].y?.columnId).toBe("c0");
  });
  it("keeps a follow axis's previous schema as metadata only and prunes it after rebinding", () => {
    const adapter = new NotebookRuntimeAdapter();
    const second = {
      ...result,
      execution: { ...result.execution, runId: "run-B", sql: "SELECT 2;" },
      status: {
        ...result.status,
        runId: "run-B",
        resultId: "result-B",
        columns: [{ ...result.status.columns[0], name: "current_value" }, result.status.columns[1]],
      },
    };
    const current = {
      ...sql,
      history: [result, second],
      tabs: sql.tabs.map((tab) => ({ ...tab, state: { ...tab.state, result: second } })),
    };
    const card = {
      id: "follow-card",
      title: "Follow",
      kind: "histogram" as const,
      binding: { kind: "follow" as const, sourceId: "sql:ui-query", name: "Revenue" },
      x: {
        column: result.status.columns[0],
        generation: JSON.stringify(["sql", result.status.runId, result.status.resultId, null]),
      },
      y: null,
      filter: null,
      options: {},
      width: null,
      height: 270,
    };
    const charts = {
      sheets: [{ id: "sheet", name: "Sheet", cards: [card] }],
      active: "sheet",
      selected: {},
      views: {},
      rendered: {},
    };
    const first = adapter.capture({
      files: [source],
      sql: current,
      charts,
      surface: "charts",
      activeFile: source.id,
    });
    const old = first.workspace.results.find((item) => item.sql === result.execution.sql)!;
    expect(first.workspace.state.charts[0].cards[0].x?.datasetId).toBe(old.id);
    expect(old.snapshot).toBeNull();
    expect(first.runtime.results.map((item) => item.runtimeResultId)).toEqual(["result-B"]);
    adapter.prune(first.workspace, []);
    expect(adapter.metadataResultIds()).toEqual(new Set(["runtime-result", "result-B"]));
    charts.sheets[0].cards[0] = {
      ...card,
      x: {
        column: second.status.columns[0],
        generation: JSON.stringify(["sql", "run-B", "result-B", null]),
      },
    };
    const rebound = adapter.capture({
      files: [source],
      sql: current,
      charts,
      surface: "charts",
      activeFile: source.id,
    });
    adapter.prune(rebound.workspace, []);
    expect(rebound.workspace.results).toHaveLength(1);
    expect(adapter.metadataResultIds()).toEqual(new Set(["result-B"]));
  });
  it("protects metadata during a pending capture and removes unreferenced history afterwards", () => {
    const adapter = new NotebookRuntimeAdapter();
    const captured = adapter.capture({
      files: [source],
      sql,
      surface: "sql",
      activeFile: source.id,
    });
    const release = adapter.retainMetadata(captured.workspace);
    const empty = adapter.capture({ files: [], surface: "files", activeFile: null });
    adapter.prune(empty.workspace, []);
    expect(adapter.metadataResultIds()).toEqual(new Set(["runtime-result"]));
    release();
    adapter.prune(empty.workspace, []);
    expect(adapter.metadataResultIds().size).toBe(0);
    expect(adapter.metadataSourceKeys().size).toBe(0);
    expect(captured.workspace.results[0].sql).toContain("-- A");
  });
  it("saves a closed follow tab as explicitly unavailable while retaining its old axis schema", () => {
    const adapter = new NotebookRuntimeAdapter();
    adapter.capture({ files: [source], sql, surface: "sql", activeFile: source.id });
    const card = {
      id: "follow-card",
      title: "Disconnected",
      kind: "histogram" as const,
      binding: { kind: "follow" as const, sourceId: "sql:ui-query", name: "Revenue" },
      x: {
        column: result.status.columns[0],
        generation: JSON.stringify(["sql", result.status.runId, result.status.resultId, null]),
      },
      y: null,
      filter: null,
      options: {},
      width: null,
      height: 270,
    };
    const captured = adapter.capture({
      files: [],
      charts: {
        sheets: [{ id: "sheet", name: "Sheet", cards: [card] }],
        active: "sheet",
        selected: {},
        views: {},
        rendered: {},
      },
      surface: "charts",
      activeFile: null,
    });
    expect(captured.workspace.state.sql).toHaveLength(0);
    expect(captured.workspace.state.charts[0].cards[0].binding).toMatchObject({
      kind: "unavailable",
      sourceKind: "sql",
      name: "Revenue",
    });
    expect(captured.workspace.results).toHaveLength(1);
    expect(captured.workspace.results[0].snapshot).toBeNull();
    expect(captured.runtime.results).toHaveLength(0);
  });
  it("retains a paused view's historical schema and permanent IDs after source relinking", () => {
    const adapter = new NotebookRuntimeAdapter();
    const initial = adapter.capture({
      files: [source],
      sql,
      surface: "sql",
      activeFile: source.id,
    });
    const nextFile = {
      ...source,
      sessionId: "new-session",
      summary: {
        ...summary,
        sessionId: "new-session",
        columns: [{ ...summary.columns[0], name: "changed" }],
      },
    };
    const oldSource = initial.workspace.sources[0];
    const paused = {
      sourceId: oldSource.id,
      view: initial.workspace.state.data[0].view,
      reason: "Schema changed",
    };
    const changed = adapter.capture({
      files: [{ ...nextFile, unresolvedView: paused }],
      sql,
      surface: "files",
      activeFile: source.id,
    });
    expect(changed.workspace.state.data[0].unresolvedView).toEqual(paused);
    adapter.prune(changed.workspace, []);
    expect(adapter.sourceDescriptor(oldSource.id)?.columns).toEqual(oldSource.columns);
    const opened: NotebookOpenResponse = {
      ...changed,
      stageId: "stage",
      sources: [],
      results: [],
      diagnostics: [],
      target: {
        path: "C:/analysis.dvnb",
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    };
    expect(adapter.relinked(opened).stable("tab", "ui-query")).toBe(
      initial.workspace.state.sql[0].id,
    );
  });
  it("round-trips semantic zoom detail and the original plot domain independently of runtime IDs", () => {
    const adapter = new NotebookRuntimeAdapter();
    const chart = {
      id: "hist-card",
      title: "Detail",
      kind: "histogram" as const,
      binding: {
        kind: "file" as const,
        sourceId: `file:${source.documentId}`,
        sessionId: source.sessionId,
        name: "Sales",
      },
      x: {
        column: { id: "value", name: "value", logicalType: "Int64" },
        generation: JSON.stringify(["file", source.documentId, source.sessionId, null]),
      },
      y: null,
      filter: null,
      options: {},
      width: null,
      height: 270,
    };
    // Duplicate names require ordinal SQL columns for actual axes; omit the axis here to isolate view provenance.
    const captured = adapter.capture({
      files: [source],
      surface: "charts",
      activeFile: source.id,
      charts: {
        sheets: [{ id: "sheet", name: "Detail", cards: [{ ...chart, x: null }] }],
        active: "sheet",
        selected: {},
        views: { "hist-card": { x: { start: 12, end: 18 }, y: { start: 0, end: 100 } } },
        semanticDetails: { "hist-card": { kind: "range", x: [24, 36] } },
        plotDomains: { "hist-card": [0, 200, 0, 20] },
        rendered: {},
      },
    });
    const card = captured.workspace.state.charts[0].cards[0];
    const restored = restoreNotebookStates({
      ...captured,
      stageId: "stage",
      sources: [],
      results: [],
      diagnostics: [],
      target: {
        path: "C:/analysis.dvnb",
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    });
    expect(restored.charts.semanticDetails?.[card.id]).toEqual({ kind: "range", x: [24, 36] });
    expect(restored.charts.plotDomains?.[card.id]).toEqual([0, 200, 0, 20]);
  });
});
