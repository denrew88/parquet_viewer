import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useCallback, useRef, useState } from "react";
import { expect, it, vi } from "vitest";
import { SqlWorkspace } from "../sql-workspace/SqlWorkspace";
import { browserMockBackend, type FileSummary } from "../backend";
import { defaultAppSettings } from "../settings/model";
import { EMPTY_QUERY_PLAN } from "../query/model";
import type {
  NotebookSqlRuntimeState,
  NotebookSqlRuntime,
  NotebookStateHandle,
} from "./runtimeState";
import { installEditorTestLayout } from "../sql-workspace/editorTestUtils";
import type { SqlTableDescriptor, SqlSourceIdentity } from "../sql-workspace/backend";
import { SqlTabs } from "../sql-workspace/SqlTabs";
import { NotebookControls, type NotebookCapture } from "./NotebookControls";
import { createNotebookMock } from "./backend";
import { NotebookRuntimeAdapter, type NotebookLiveFile } from "./runtimeAdapter";
import { notebookDirtySignature } from "./dirtySignature";

installEditorTestLayout();
vi.mock("../VirtualDataGrid", () => ({ VirtualDataGrid: () => <div>Saved data grid</div> }));

it("keeps restored per-tab bindings and a clean saved signature through schema hydration, then discovers newly opened files", async () => {
  const bindings = ["sales", "customers", "Alternate", "Middle", "Fresh"].map((alias) => ({
    documentId: `${alias}-doc`,
    sessionId: `${alias}-session`,
    alias,
    columnMode: alias === "Alternate" ? ("ordinal" as const) : ("name" as const),
  }));
  const files: NotebookLiveFile[] = bindings.map((binding) => ({
    id: `file-${binding.documentId}`,
    documentId: binding.documentId,
    sessionId: binding.sessionId,
    activeTab: "data",
    summary: {
      sessionId: binding.sessionId,
      fileName: binding.alias === "Fresh" ? "Fresh.parquet" : "original.parquet",
      path: `C:/${binding.alias}/original.parquet`,
      format: "parquet",
      fileSize: 1,
      rowCount: 1,
      rowCountStatus: {
        state: "complete",
        rowsScanned: 1,
        bytesScanned: 1,
        totalBytes: 1,
        generation: 1,
        message: null,
      },
      columnCount: 1,
      columns: [
        {
          name: "amount",
          logicalType: "BIGINT",
          valueLogicalType: "BIGINT",
          physicalType: "INT64",
          nullable: false,
        },
      ],
      rowGroupCount: 0,
      rowGroups: [],
      csvMetadata: null,
    },
  }));
  const subsets = [
    [bindings[0], bindings[1]],
    [bindings[2], bindings[1]],
    [bindings[3], bindings[1]],
  ];
  const initial: NotebookSqlRuntime = {
    tabs: subsets.map((tables, index) => ({
      id: `query-${index + 1}`,
      name: ["Sales query", "Alternate query", "Middle query"][index],
      state: {
        sql: `SELECT * FROM ${tables[0].alias}; -- saved draft`,
        tables,
        result: null,
        draftPlan: EMPTY_QUERY_PLAN,
        committedPlan: EMPTY_QUERY_PLAN,
        grid: { order: [], hidden: [], widths: {} },
      },
    })),
    activeId: "query-1",
    history: [],
  };
  const api = {
    ...browserMockBackend.sqlWorkspace!,
    describeTables: vi.fn(async (sources: SqlSourceIdentity[]) =>
      sources.map((source): SqlTableDescriptor => {
        const file = files.find((item) => item.documentId === source.documentId)!;
        return {
          ...source,
          fileName: file.summary.fileName,
          path: file.summary.path,
          defaultColumnMode: "name",
          nameModeAllowed: true,
          nameModeReason: null,
          columns: [
            {
              id: "s0",
              sourceIndex: 0,
              originalName: "amount",
              sqlType: "BIGINT",
              nullable: false,
            },
          ],
        };
      }),
    ),
    startQuery: vi.fn(),
  } satisfies typeof browserMockBackend.sqlWorkspace;
  const backend = { ...browserMockBackend, sqlWorkspace: api },
    notebook = createNotebookMock();
  let readSql!: () => NotebookSqlRuntime, capture!: () => NotebookCapture;
  const ignore = () => {};
  function Harness({ fresh = false }: { fresh?: boolean }) {
    const handle: NotebookStateHandle<NotebookSqlRuntime> = useRef(null);
    const [adapter] = useState(() => new NotebookRuntimeAdapter());
    const [revision, setRevision] = useState(0);
    const changed = useCallback(() => setRevision((value) => value + 1), []);
    const currentFiles = fresh ? files : files.slice(0, 4);
    readSql = () => handle.current!.capture();
    capture = () =>
      adapter.capture({
        files: currentFiles,
        sql: handle.current?.capture() ?? initial,
        surface: "sql",
        activeFile: files[0].id,
      });
    return (
      <>
        <NotebookControls
          managed
          backend={notebook}
          revision={revision}
          capture={capture}
          renderCards={async () => []}
          restore={async () => {}}
          reset={async () => {}}
          relink={async () => {}}
        />
        <SqlTabs
          active
          backend={backend}
          sources={currentFiles.map(({ documentId, sessionId }) => ({ documentId, sessionId }))}
          settings={defaultAppSettings()}
          onOpenCopySettings={ignore}
          onOpenSource={ignore}
          onSourcesChange={ignore}
          onSendChart={ignore}
          onChartSelection={ignore}
          notebookInitial={initial}
          notebookHandle={handle}
          onNotebookChange={changed}
        />
      </>
    );
  }
  const view = render(<Harness />);
  const saved = notebookDirtySignature(capture().workspace);
  await screen.findByRole("button", { name: "sales" });
  for (const name of ["Alternate query", "Middle query", "Sales query"]) {
    fireEvent.click(screen.getByRole("tab", { name }));
    await screen.findByRole("button", {
      name: name.split(" ")[0] === "Sales" ? "sales" : name.split(" ")[0],
    });
  }
  await waitFor(() => expect(readSql().tabs.map((tab) => tab.state.tables)).toEqual(subsets));
  await waitFor(() =>
    expect(screen.getByLabelText("Notebook status")).not.toHaveTextContent("Unsaved changes"),
  );
  expect(notebookDirtySignature(capture().workspace)).toBe(saved);
  expect(api.startQuery).not.toHaveBeenCalled();
  view.rerender(<Harness fresh />);
  await waitFor(() =>
    expect(readSql().tabs.map((tab) => tab.state.tables)).toEqual(
      subsets.map((subset) => [...subset, bindings[4]]),
    ),
  );
  expect(readSql().tabs.map((tab) => tab.state.sql)).toEqual(
    initial.tabs.map((tab) => tab.state.sql),
  );
  expect(notebookDirtySignature(capture().workspace)).not.toBe(saved);
  await waitFor(() =>
    expect(screen.getByLabelText("Notebook status")).toHaveTextContent("Unsaved changes"),
  );
  fireEvent.click(screen.getByRole("button", { name: "New SQL tab" }));
  await waitFor(() => {
    const tabs = readSql().tabs;
    expect(tabs[tabs.length - 1]?.state.tables).toHaveLength(5);
  });
  expect(api.startQuery).not.toHaveBeenCalled();
});

it("captures a newly located source's alias and mode while table descriptions are still pending on an inactive tab", async () => {
  const customer = {
    documentId: "customer-doc",
    sessionId: "customer-session",
    alias: "customers",
    columnMode: "name" as const,
  };
  const sales = {
    documentId: "new-sales-doc",
    sessionId: "new-sales-session",
    alias: "sales",
    columnMode: "ordinal" as const,
  };
  const descriptor = (
    binding: typeof customer | typeof sales,
    fileName: string,
  ): SqlTableDescriptor => ({
    documentId: binding.documentId,
    sessionId: binding.sessionId,
    fileName,
    path: `C:/${fileName}`,
    defaultColumnMode: "name",
    nameModeAllowed: true,
    nameModeReason: null,
    columns: [
      { id: "s0", sourceIndex: 0, originalName: "revenue", sqlType: "BIGINT", nullable: false },
    ],
  });
  let finish!: (tables: SqlTableDescriptor[]) => void;
  const api = {
    ...browserMockBackend.sqlWorkspace!,
    describeTables: vi
      .fn()
      .mockResolvedValueOnce([descriptor(customer, "customers.csv")])
      .mockImplementationOnce(
        () =>
          new Promise<SqlTableDescriptor[]>((resolve) => {
            finish = resolve;
          }),
      ),
    startQuery: vi.fn(),
  };
  const initial: NotebookSqlRuntimeState = {
    sql: "SELECT * FROM sales -- draft B",
    tables: [customer],
    result: null,
    draftPlan: EMPTY_QUERY_PLAN,
    committedPlan: EMPTY_QUERY_PLAN,
    grid: { order: [], hidden: [], widths: {} },
  };
  const handle: { current: { capture(): NotebookSqlRuntimeState } | null } = { current: null };
  const props = {
    backend: { ...browserMockBackend, sqlWorkspace: api },
    sources: [customer],
    settings: defaultAppSettings(),
    onOpenCopySettings: () => {},
    onOpenSource: () => {},
    notebookInitial: initial,
    notebookHandle: handle,
  };
  const view = render(<SqlWorkspace {...props} active />);
  await screen.findByRole("button", { name: "customers" });
  const relinked = { ...initial, tables: [sales, customer] };
  view.rerender(
    <SqlWorkspace
      {...props}
      active={false}
      sources={[sales, customer]}
      notebookInitial={relinked}
    />,
  );
  await waitFor(() => expect(finish).toBeDefined());
  expect(handle.current!.capture().tables).toEqual([sales, customer]);
  expect(handle.current!.capture().sql).toBe(initial.sql);
  await act(async () =>
    finish([descriptor(sales, "sales-renamed.csv"), descriptor(customer, "customers.csv")]),
  );
  expect(handle.current!.capture().tables).toEqual([sales, customer]);
  expect(api.startQuery).not.toHaveBeenCalled();
});

it("restores editor B beside saved successful A without executing either SQL", async () => {
  const startQuery = vi.fn();
  const api = {
    ...browserMockBackend.sqlWorkspace!,
    describeTables: vi.fn(async () => []),
    startQuery,
    resultView: undefined,
  };
  const summary: FileSummary = {
    sessionId: "new-result",
    fileName: "SQL result",
    path: "",
    format: "sql",
    fileSize: 0,
    rowCount: 1,
    rowCountStatus: {
      state: "complete",
      rowsScanned: 1,
      bytesScanned: 0,
      totalBytes: 0,
      generation: 1,
      message: null,
    },
    columnCount: 1,
    rowGroupCount: 0,
    columns: [
      {
        name: "r0",
        logicalType: "Int64",
        valueLogicalType: "Int64",
        physicalType: "Int64",
        nullable: false,
      },
    ],
    rowGroups: [],
    csvMetadata: null,
  };
  const initial: NotebookSqlRuntimeState = {
    sql: "SELECT 2 AS editor_b;",
    tables: [],
    draftPlan: EMPTY_QUERY_PLAN,
    committedPlan: EMPTY_QUERY_PLAN,
    grid: { order: ["r0"], hidden: [], widths: { r0: 250 } },
    result: {
      execution: {
        runId: "new-run",
        sql: "SELECT 1 AS result_a;",
        editorSql: "SELECT 1 AS result_a;",
        tables: [],
      },
      status: {
        runId: "new-run",
        state: "complete",
        phase: "restored",
        elapsedMs: 0,
        rowsProduced: 1,
        resultId: "new-result",
        columns: [{ id: "r0", name: "result_a", logicalType: "Int64", nullable: false }],
        rowCount: 1,
        planText: null,
        planJson: null,
        warnings: [],
        error: null,
      },
      summary,
      page: {
        sessionId: "new-result",
        offset: 0,
        limit: 100,
        totalRows: 1,
        hasMore: false,
        columns: ["r0"],
        rows: [[{ kind: "int", display: "1" }]],
      },
      savedAt: "2026-12-06T00:00:00Z",
    },
  };
  const handle: { current: { capture(): NotebookSqlRuntimeState } | null } = { current: null };
  render(
    <SqlWorkspace
      active
      backend={{ ...browserMockBackend, sqlWorkspace: api }}
      sources={[]}
      settings={defaultAppSettings()}
      onOpenCopySettings={() => {}}
      onOpenSource={() => {}}
      notebookInitial={initial}
      notebookHandle={handle}
    />,
  );
  expect(await screen.findByText(/Saved result · 2026-12-06/)).toBeVisible();
  await waitFor(() => expect(handle.current?.capture().sql).toBe("SELECT 2 AS editor_b;"));
  expect(handle.current?.capture().result?.execution.sql).toBe("SELECT 1 AS result_a;");
  expect(screen.getByLabelText("Result context")).toHaveTextContent(
    "SQL changed · previous result",
  );
  expect(startQuery).not.toHaveBeenCalled();
});
