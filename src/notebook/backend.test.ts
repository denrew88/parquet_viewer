import { beforeEach, describe, expect, it, vi } from "vitest";
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => false }));
import { createNotebookMock, nativeNotebookBackend } from "./backend";
import { notebookChartRequestId } from "./requestId";
import { NotebookRuntimeAdapter } from "./runtimeAdapter";
import type { NotebookRelinkRequest } from "./model";

const summary = {
  fileName: "labels.parquet",
  path: "C:/labels.parquet",
  format: "parquet",
  formatDescriptor: {
    id: "parquet",
    displayName: "Parquet",
    extensions: ["parquet"],
    mimeTypes: ["application/vnd.apache.parquet"],
    capabilities: ["typedSchema", "columnProjection"],
  },
  fileSize: 100,
  rowCount: 0,
  rowCountStatus: {
    state: "complete",
    rowsScanned: 0,
    bytesScanned: 100,
    totalBytes: 100,
    generation: 1,
    message: null,
  },
  columnCount: 2,
  columns: ["_dv_col_0", "_dv_col_1"].map((name) => ({
    name,
    logicalType: "Utf8",
    valueLogicalType: "Utf8",
    physicalType: "BYTE_ARRAY",
    nullable: true,
  })),
  columnLabels: { _dv_col_0: "", _dv_col_1: "value" },
  rowGroupCount: 0,
  rowGroups: [],
  csvMetadata: null,
  formatDetails: [],
};
const request: NotebookRelinkRequest = {
  operationId: "locate",
  stageId: "stage",
  sourceId: "source",
  path: "C:/new.parquet",
  acceptContentChange: false,
};
const captured = new NotebookRuntimeAdapter().capture({
  files: [],
  surface: "files",
  activeFile: null,
});
const page = {
  offset: 0,
  limit: 200,
  totalRows: 0,
  hasMore: false,
  columns: ["_dv_col_0", "_dv_col_1"],
  rows: [],
};
const resultRows = [
  ["alpha", "beta"],
  ["gamma", "delta"],
].map((row) =>
  row.map((display) => ({
    kind: "string",
    display,
    state: "valid",
    sourceDisplay: null,
    unit: null,
    timezone: null,
    rawDisplay: null,
    diagnostic: null,
  })),
);
function opened() {
  return {
    ...captured,
    runtime: {
      sources: [
        {
          sourceId: "source",
          documentId: "document",
          sessionId: "source-session",
          columnIds: ["_dv_col_0", "_dv_col_1"],
        },
      ],
      results: [
        {
          resultId: "result",
          runId: "saved-run",
          runtimeResultId: "saved-result-session",
          columnIds: ["_dv_col_0", "_dv_col_1"],
        },
      ],
      blocks: [],
    },
    stageId: "stage",
    sources: [{ sourceId: "source", state: "ready", summary, page, table: null }],
    results: [
      {
        resultId: "result",
        status: { runId: "saved-run", resultId: "saved-result-session" },
        summary: {
          ...summary,
          fileName: "Saved SQL result",
          path: "Saved SQL result",
          rowCount: 2,
          rowCountStatus: { ...summary.rowCountStatus, rowsScanned: 2 },
          formatDescriptor: {
            ...summary.formatDescriptor,
            capabilities: ["typedSchema", "columnProjection", "queryProvider"],
          },
        },
        page: { ...page, totalRows: 2, rows: resultRows },
      },
    ],
    diagnostics: [],
    target: {
      path: "C:/analysis.dvnb",
      fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
    },
  };
}
beforeEach(() => invoke.mockReset());
describe("notebook export chart request transport", () => {
  it("forwards a valid UUID-pair request unchanged and rejects the old colon delimiter before IPC", async () => {
    const operationId = crypto.randomUUID(),
      cardId = "c".repeat(128);
    const requestId = notebookChartRequestId(operationId);
    const computed = {
      data: {
        totalRows: 0,
        validRows: 0,
        excludedRows: 0,
        filteredRows: 0,
        groupsTruncated: false,
        sampled: false,
      },
    };
    invoke.mockResolvedValueOnce(computed);
    await expect(
      nativeNotebookBackend.computeCard("capture", cardId, requestId, "current"),
    ).resolves.toEqual(computed);
    expect(invoke).toHaveBeenCalledWith("notebook_compute_card", {
      captureId: "capture",
      cardId,
      requestId,
      extent: "current",
    });
    await expect(
      nativeNotebookBackend.computeCard("capture", cardId, `${operationId}:${cardId}`, "current"),
    ).rejects.toThrow("Invalid export chart request ID.");
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it("applies the same ID contract in the browser double", async () => {
    const operationId = crypto.randomUUID(),
      cardId = crypto.randomUUID();
    await expect(
      createNotebookMock().computeCard("capture", cardId, `${operationId}:${cardId}`, "current"),
    ).rejects.toThrow("Invalid export chart request ID.");
  });
});
describe("native notebook FileSummary transport", () => {
  it("parses source and result label maps on open without changing physical keys", async () => {
    invoke.mockResolvedValueOnce(opened());
    const response = await nativeNotebookBackend.open("open", "C:/analysis.dvnb");
    expect(Object.prototype.hasOwnProperty.call(summary, "sessionId")).toBe(false);
    expect(response.sources[0].summary?.sessionId).toBe("source-session");
    expect(response.results[0].summary.sessionId).toBe("saved-result-session");
    expect(response.results[0].summary.rowCount).toBe(2);
    expect(Object.prototype.hasOwnProperty.call(page, "sessionId")).toBe(false);
    expect(response.sources[0].page?.sessionId).toBe("source-session");
    expect(response.results[0].page.sessionId).toBe("saved-result-session");
    expect(response.results[0].page.rows).toEqual(resultRows);
    for (const value of [response.sources[0].summary!, response.results[0].summary]) {
      expect(value.columnLabels).toEqual({ _dv_col_0: "", _dv_col_1: "value" });
      expect(Object.getPrototypeOf(value.columnLabels)).toBeNull();
      expect(value.columns.map((column) => column.name)).toEqual(["_dv_col_0", "_dv_col_1"]);
    }
  });
  it("disposes an uncommitted open stage when a malformed label map is rejected", async () => {
    const value = opened();
    value.sources[0].summary = {
      ...summary,
      columnLabels: { unexpected: "label" },
    } as unknown as typeof summary;
    invoke.mockResolvedValueOnce(value).mockResolvedValueOnce(undefined);
    await expect(nativeNotebookBackend.open("open", "C:/analysis.dvnb")).rejects.toThrow(
      "column labels",
    );
    expect(invoke).toHaveBeenLastCalledWith("notebook_release_stage", { stageId: "stage" });
  });
  it("uses the same summary guard for Locate responses", async () => {
    const value = opened();
    invoke.mockResolvedValueOnce({
      source: {},
      runtime: value.runtime.sources[0],
      opened: value.sources[0],
      diagnostics: [],
    });
    const response = await nativeNotebookBackend.relink(request);
    expect(response.opened.summary?.columnLabels).toEqual(summary.columnLabels);
    expect(Object.getPrototypeOf(response.opened.summary?.columnLabels)).toBeNull();
    expect(response.opened.summary?.sessionId).toBe("source-session");
    expect(response.opened.page?.sessionId).toBe("source-session");
  });
  it("does not attach an unaccepted Locate candidate to a fabricated session", async () => {
    const value = opened();
    invoke.mockResolvedValueOnce({
      source: {},
      runtime: null,
      opened: { ...value.sources[0], state: "schemaChanged" },
      diagnostics: [],
    });
    const response = await nativeNotebookBackend.relink(request);
    expect(response.runtime).toBeNull();
    expect(response.opened.summary).toBeNull();
    expect(response.opened.page).toBeNull();
  });
  it("refuses a ready source without a matching native runtime", async () => {
    const value = opened();
    value.runtime.sources = [];
    invoke.mockResolvedValueOnce(value).mockResolvedValueOnce(undefined);
    await expect(nativeNotebookBackend.open("open", "C:/analysis.dvnb")).rejects.toThrow(
      "runtime identity",
    );
    expect(invoke).toHaveBeenLastCalledWith("notebook_release_stage", { stageId: "stage" });
  });
});
