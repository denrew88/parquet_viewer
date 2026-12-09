// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
import {
  browserMockBackend,
  createDefaultBackend,
  DataViewerError,
  parseDataPage,
  parseDataValue,
  parseCsvParsingProfile,
  parseCsvProfilePreviewResponse,
  parseCsvValidationStatus,
  parseCsvPreparationStatus,
  parseFileSummary,
  parseFormatDescriptor,
  parseQueryPlan,
  parseQueryStatus,
  parseCopyOperationHistory,
  parseCopyOperationStatus,
  parseDistinctValuesResponse,
  parseFindQueryMatchResponse,
  parseFindBoundaryResponse,
  parseCsvCacheCleanupResult,
  parseQueryTempCleanupResult,
  parseQueryTempUsage,
  parseOpenDataRequest,
  parseOpenDataResponse,
  parseOpenFileResponse,
  parseOpenedDataFile,
  parseSupportedFormats,
  tauriBackend,
  type CsvParsingProfileWire,
  type StartCopyRequest,
} from "./backend";
import { defaultAppSettings } from "./settings/model";

describe("managed storage folder transport", () => {
  it("reads folder locations independently and invokes only the selected kind", async () => {
    invokeMock.mockReset();
    const locations = {
      csvCache: { path: "D:\\Cache\\한글, files", available: true },
      queryTemp: { path: "C:\\Local App\\query-temp", available: true },
    };
    invokeMock.mockResolvedValueOnce(locations).mockResolvedValueOnce(null);
    expect(await tauriBackend.storageFolders!.getLocations()).toEqual(locations);
    expect(invokeMock).toHaveBeenNthCalledWith(1, "get_storage_locations", undefined);
    await tauriBackend.storageFolders!.openFolder("queryTemp");
    expect(invokeMock).toHaveBeenNthCalledWith(2, "open_storage_folder", { kind: "queryTemp" });
  });

  it("rejects unknown kinds before IPC and malformed folder metadata", async () => {
    invokeMock.mockReset();
    await expect(
      tauriBackend.storageFolders!.openFolder("C:\\private" as "csvCache"),
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(invokeMock).not.toHaveBeenCalled();
    invokeMock.mockResolvedValueOnce({ csvCache: { path: "C:\\cache", available: true } });
    await expect(tauriBackend.storageFolders!.getLocations()).rejects.toMatchObject({
      code: "InvalidResponse",
    });
  });
});

const validSummary = {
  sessionId: "session-1",
  fileName: "fixture.parquet",
  path: "C:\\fixtures\\fixture.parquet",
  format: "parquet",
  formatDescriptor: {
    id: "parquet",
    displayName: "Parquet",
    extensions: ["parquet"],
    mimeTypes: ["application/vnd.apache.parquet"],
    capabilities: ["typedSchema", "columnProjection", "rowGroups"],
  },
  fileSize: 512,
  rowCount: 1,
  rowCountStatus: {
    state: "complete",
    rowsScanned: 1,
    bytesScanned: 512,
    totalBytes: 512,
    generation: 0,
    message: null,
  },
  columnCount: 1,
  rowGroupCount: 1,
  columns: [
    {
      name: "value",
      logicalType: "Utf8",
      valueLogicalType: "Utf8",
      nullable: true,
      physicalType: "BYTE_ARRAY",
    },
  ],
  rowGroups: [
    {
      index: 0,
      rowCount: 1,
      totalByteSize: 100,
      compressedSize: 64,
      compression: ["SNAPPY"],
      statisticsColumnCount: 1,
    },
  ],
  csvMetadata: null,
  formatDetails: [
    {
      id: "parquet-row-groups",
      title: "Row groups",
      kind: "table",
      columns: ["Index", "Rows"],
      rows: [["0", "1"]],
      truncated: false,
    },
  ],
};

const validPage = {
  sessionId: "session-1",
  offset: 0,
  limit: 200,
  totalRows: 1,
  hasMore: false,
  columns: ["value"],
  rows: [[{ kind: "string", display: "" }]],
};

const validCsvSummary = {
  sessionId: "csv-session",
  fileName: "quoted.csv",
  path: "C:\\fixtures\\quoted.csv",
  format: "csv",
  formatDescriptor: {
    id: "csv",
    displayName: "CSV",
    extensions: ["csv"],
    mimeTypes: ["text/csv"],
    capabilities: ["columnProjection", "backgroundRowCount"],
  },
  fileSize: 100,
  rowCount: null,
  rowCountStatus: {
    state: "calculating",
    rowsScanned: 2,
    bytesScanned: 50,
    totalBytes: 100,
    generation: 3,
    message: null,
  },
  columnCount: 3,
  rowGroupCount: 0,
  columns: ["name", "note", "empty"].map((name) => ({
    name,
    logicalType: "Utf8",
    valueLogicalType: "Utf8",
    nullable: false,
    physicalType: "UTF8",
  })),
  rowGroups: [],
  csvMetadata: {
    delimiter: ",",
    encoding: "utf-8",
    headerMode: "auto",
    suggestedHeader: true,
    headerUsed: true,
    structureIssueCount: 1,
    structureIssues: [{ row: 4, expectedColumns: 3, actualColumns: 2 }],
    rawHeaderCount: 3,
    rawHeaders: ["name", "note", "empty"],
    rawHeadersTruncated: false,
    headerIssueCount: 0,
    headerIssues: [],
  },
  formatDetails: [
    {
      id: "csv-parsing",
      title: "CSV parsing",
      kind: "keyValue",
      entries: [{ label: "Encoding", value: "utf-8" }],
    },
  ],
};

const validCsvProfile: CsvParsingProfileWire = {
  mode: "auto" as const,
  generation: 3,
  columns: ["name", "note", "empty"].map((sourceName, sourceIndex) => ({
    sourceIndex,
    sourceName,
    targetType: "auto" as const,
    trim: false,
    nullTokens: ["NULL", "N/A"],
    trueTokens: ["true", "TRUE", "1"],
    falseTokens: ["false", "FALSE", "0"],
    decimalSeparator: ".",
    thousandSeparator: null,
    temporalFormats: [],
    timezonePolicy: "preserve" as const,
    timezoneOffsetMinutes: null,
    durationUnit: null,
    durationInputFormat: null,
    failurePolicy: "preserveInvalid" as const,
  })),
};

function validCsvPreview(generation = validCsvProfile.generation) {
  const profile = { ...validCsvProfile, generation };
  return {
    documentId: "document-csv",
    sessionId: "csv-session",
    preview: {
      generation,
      stage: "leading" as const,
      profile,
      columns: profile.columns.map((column) => ({
        sourceIndex: column.sourceIndex,
        sourceName: column.sourceName,
        recommendedType: "text" as const,
        confidence: 0.98,
        targetType: "text" as const,
        successCount: 1,
        nullCount: 0,
        invalidCount: 0,
      })),
      rows: [
        {
          sourceRow: 0,
          cells: ["Kim", "note", ""].map((raw) => ({
            raw,
            converted: {
              kind: "string",
              display: raw,
              state: raw === "" ? "empty" : "valid",
              rawDisplay: raw,
              diagnostic: null,
            },
          })),
        },
      ],
    },
  };
}

function validCsvValidation(state: "queued" | "running" | "complete" = "queued") {
  return {
    taskId: "csv-task-1",
    documentId: "document-csv",
    sessionId: "csv-session",
    generation: validCsvProfile.generation,
    state,
    rowsScanned: state === "complete" ? 1 : 0,
    totalRows: 1,
    columns: validCsvProfile.columns.map((column) => ({
      sourceIndex: column.sourceIndex,
      sourceName: column.sourceName,
      successCount: state === "complete" ? 1 : 0,
      nullCount: 0,
      invalidCount: 0,
      firstErrorRow: null,
      errorSamples: [],
    })),
    error: null,
  };
}

const validQueryPlan = {
  filters: [
    {
      id: "filter:value",
      columnId: "value",
      scalarType: "text" as const,
      operator: "contains" as const,
      values: ["alpha"],
    },
  ],
  search: null,
  sort: [{ columnId: "value", direction: "ascending" as const, nullsLast: true as const }],
  projection: [],
};

function validQueryStatus(state: "queued" | "running" | "complete" = "queued") {
  return {
    documentId: "document-1",
    sessionId: "session-1",
    queryId: "query-1",
    taskId: "task-1",
    state,
    progress: {
      rowsScanned: state === "complete" ? 1 : 0,
      totalRows: 1,
      resultRows: state === "complete" ? 1 : 0,
    },
    columns: ["value"],
    elapsedMs: state === "complete" ? 25 : 0,
    findMatchCount: null,
    error: null,
  };
}

function validCopyRequest(): StartCopyRequest {
  return {
    operationId: "copy-1",
    documentId: "document-1",
    sessionId: "session-1",
    queryId: "query-1",
    selection: { rowStart: 3, rowEndExclusive: 5, columnIds: ["value"] },
    options: {
      delimiter: "\t",
      includeHeaders: false,
      quoteMode: "minimal",
      quoteCharacter: '"',
      escapeMode: "double",
      lineEnding: "crlf",
      nullRepresentation: "",
      emptyStringRepresentation: "empty",
      booleanRepresentation: "lowercase",
      dateTimeRepresentation: { mode: "display" },
      representation: "display",
    },
    maxCells: 1_000_000,
    maxBytes: 64 * 1024 * 1024,
  };
}

function validCopyStatus() {
  const request = validCopyRequest();
  return {
    operationId: request.operationId,
    startedAt: "2026-07-21T12:00:00.000Z",
    documentId: request.documentId,
    sessionId: request.sessionId,
    queryId: request.queryId,
    selection: request.selection,
    options: request.options,
    state: "complete",
    stage: "complete",
    progress: {
      rowsProcessed: 2,
      totalRows: 2,
      cellsProcessed: 2,
      bytesSerialized: 12,
    },
    failure: null,
  };
}

describe("backend adapters", () => {
  it("NAV-RPC-008 validates and invokes boundary find/cancel with exact identity", async () => {
    const request = {
      navigationId: "navigation-1",
      documentId: "document-1",
      sessionId: "session-1",
      queryId: "query-1",
      row: 12,
      columnId: "value",
      visibleColumnIds: ["name", "value"],
      direction: "down" as const,
      mode: "dataBoundary" as const,
    };
    const response = {
      navigationId: request.navigationId,
      documentId: request.documentId,
      sessionId: request.sessionId,
      queryId: request.queryId,
      targetRow: 99,
      targetColumnId: "value",
      resolvedRowCount: 100,
    };
    invokeMock.mockResolvedValueOnce(response).mockResolvedValueOnce(undefined);

    await expect(tauriBackend.findDataBoundary(request)).resolves.toEqual(response);
    expect(invokeMock).toHaveBeenLastCalledWith("find_data_boundary", { request });
    expect(parseFindBoundaryResponse(response)).toEqual(response);
    const cancellation = {
      navigationId: request.navigationId,
      documentId: request.documentId,
      sessionId: request.sessionId,
      queryId: request.queryId,
    };
    await tauriBackend.cancelDataBoundaryNavigation(cancellation);
    expect(invokeMock).toHaveBeenLastCalledWith("cancel_data_boundary_navigation", {
      request: cancellation,
    });

    expect(() => parseFindBoundaryResponse({ ...response, resolvedRowCount: undefined })).toThrow(
      DataViewerError,
    );
    invokeMock.mockResolvedValueOnce({ ...response, navigationId: "stale" });
    await expect(tauriBackend.findDataBoundary(request)).rejects.toThrow(DataViewerError);
  });
  it("uses the explicit browser mock outside a Tauri runtime", async () => {
    expect(createDefaultBackend()).toBe(browserMockBackend);
    await expect(browserMockBackend.healthCheck()).resolves.toEqual({
      status: "ok",
      appVersion: "browser-mock",
    });
    await expect(browserMockBackend.listSupportedFormats()).resolves.toEqual([
      expect.objectContaining({ id: "csv", extensions: ["csv"] }),
      expect.objectContaining({ id: "parquet", extensions: ["parquet"] }),
      expect.objectContaining({ id: "oesHdf5", extensions: ["h5", "hdf5"] }),
    ]);
  });

  it("keeps the 5.85M browser fixture schema and values after committing Find", async () => {
    const request = {
      taskId: "browser-large-find-task",
      documentId: "browser-large-find-document",
      sessionId: "browser-large-parquet-session",
      queryId: "browser-large-find-query",
      plan: {
        filters: [],
        search: {
          text: "label-4",
          mode: "find" as const,
          caseSensitive: false,
          exact: false,
          targetColumnIds: ["label"],
        },
        sort: [],
        projection: [],
      },
    };

    await browserMockBackend.executeQuery(request);
    const status = await browserMockBackend.getQueryStatus(
      request.documentId,
      request.sessionId,
      request.queryId,
      request.taskId,
    );
    expect(status).toMatchObject({
      state: "complete",
      progress: { totalRows: 5_850_000, resultRows: 5_850_000 },
    });
    expect(status.columns).toHaveLength(15);

    await expect(
      browserMockBackend.readQueryPage({
        documentId: request.documentId,
        sessionId: request.sessionId,
        queryId: request.queryId,
        offset: 0,
        limit: 200,
        columns: status.columns,
      }),
    ).resolves.toMatchObject({
      page: { totalRows: 5_850_000, columns: status.columns },
    });

    await expect(
      browserMockBackend.readQueryPage({
        documentId: request.documentId,
        sessionId: request.sessionId,
        queryId: request.queryId,
        offset: 4,
        limit: 1,
        columns: ["label", "group_id"],
      }),
    ).resolves.toMatchObject({
      page: {
        totalRows: 5_850_000,
        columns: ["label", "group_id"],
        rows: [
          [
            { kind: "string", display: "label-4" },
            { kind: "int", display: "404" },
          ],
        ],
      },
    });
  });

  it("FMT-007 validates the supported-format command response", async () => {
    const formats = [validCsvSummary.formatDescriptor, validSummary.formatDescriptor];
    invokeMock.mockResolvedValueOnce(formats);

    await expect(tauriBackend.listSupportedFormats()).resolves.toEqual(formats);
    expect(invokeMock).toHaveBeenLastCalledWith("list_supported_formats", undefined);
    expect(parseSupportedFormats(formats)).toEqual(formats);
  });

  it("strictly validates settings returned by the Tauri commands", async () => {
    const settings = {
      ...defaultAppSettings(),
      csvDefaultParsingMode: "allText" as const,
    };
    invokeMock.mockResolvedValueOnce(settings).mockResolvedValueOnce(settings);

    await expect(tauriBackend.getSettings()).resolves.toEqual(settings);
    expect(invokeMock).toHaveBeenLastCalledWith("get_settings", undefined);
    await expect(tauriBackend.updateSettings(settings)).resolves.toEqual(settings);
    expect(invokeMock).toHaveBeenLastCalledWith("update_settings", { settings });
  });

  it("CSV-001/012 sends exact CSV profile command arguments and validates identities", async () => {
    const previewRequest = {
      documentId: "document-csv",
      sessionId: "csv-session",
      generation: validCsvProfile.generation,
      profile: validCsvProfile,
    };
    const validationRequest = { ...previewRequest, taskId: "csv-task-1" };
    const appliedSummary = { ...validCsvSummary, sessionId: "csv-session-profile-3" };
    invokeMock
      .mockResolvedValueOnce({
        documentId: "document-csv",
        sessionId: "csv-session",
        profile: validCsvProfile,
      })
      .mockResolvedValueOnce(validCsvPreview())
      .mockResolvedValueOnce(validCsvValidation())
      .mockResolvedValueOnce(validCsvValidation("running"))
      .mockResolvedValueOnce({ ...validCsvValidation(), state: "cancelled" })
      .mockResolvedValueOnce({
        documentId: "document-csv",
        sessionId: "csv-session-profile-3",
        summary: appliedSummary,
      });

    await tauriBackend.getCsvProfile("document-csv", "csv-session");
    expect(invokeMock).toHaveBeenLastCalledWith("get_csv_profile", {
      documentId: "document-csv",
      sessionId: "csv-session",
    });
    await tauriBackend.previewCsvProfile(previewRequest);
    expect(invokeMock).toHaveBeenLastCalledWith("preview_csv_profile", {
      request: previewRequest,
    });
    await tauriBackend.validateCsvProfile(validationRequest);
    expect(invokeMock).toHaveBeenLastCalledWith("validate_csv_profile", {
      request: validationRequest,
    });
    await tauriBackend.getCsvProfileValidationStatus("document-csv", "csv-session", "csv-task-1");
    expect(invokeMock).toHaveBeenLastCalledWith("get_csv_profile_validation_status", {
      documentId: "document-csv",
      sessionId: "csv-session",
      taskId: "csv-task-1",
    });
    await tauriBackend.cancelCsvProfileValidation("document-csv", "csv-session", "csv-task-1");
    await expect(
      tauriBackend.applyCsvProfile({
        documentId: "document-csv",
        sessionId: "csv-session",
        profile: validCsvProfile,
      }),
    ).resolves.toMatchObject({ sessionId: "csv-session-profile-3" });
    expect(invokeMock).toHaveBeenLastCalledWith("apply_csv_profile", {
      request: {
        documentId: "document-csv",
        sessionId: "csv-session",
        profile: validCsvProfile,
      },
    });
  });

  it("CSV-003/014 rejects malformed profile, preview, cell-state, and validation DTOs", () => {
    expect(() =>
      parseCsvParsingProfile({
        ...validCsvProfile,
        columns: validCsvProfile.columns.map((column, index) =>
          index === 0 ? { ...column, timezoneOffsetMinutes: 60 } : column,
        ),
      }),
    ).toThrow(DataViewerError);
    const preview = validCsvPreview();
    expect(() =>
      parseCsvProfilePreviewResponse({
        ...preview,
        preview: {
          ...preview.preview,
          rows: [{ sourceRow: 0, cells: preview.preview.rows[0].cells.slice(1) }],
        },
      }),
    ).toThrow(DataViewerError);
    expect(
      parseDataValue({
        kind: "int",
        display: "bad",
        state: "invalid",
        rawDisplay: "bad",
        diagnostic: { code: "csvConversion", message: "Expected Int64" },
      }),
    ).toEqual(expect.objectContaining({ state: "invalid", rawDisplay: "bad" }));
    expect(
      parseDataValue({
        kind: "int",
        display: "bad",
        state: "invalid",
        rawDisplay: "bad",
        diagnostic: null,
      }),
    ).toBeNull();
    expect(() => parseCsvValidationStatus({ ...validCsvValidation(), taskId: "" })).toThrow(
      DataViewerError,
    );
  });

  it("accepts exact Duration metadata and rejects incomplete Duration cells", () => {
    expect(
      parseDataValue({
        kind: "duration",
        display: "1d 02:03:04.005006007",
        state: "valid",
        sourceDisplay: "93784005006007",
        unit: "ns",
        timezone: null,
        rawDisplay: "93784005006007 [unit=ns]",
        diagnostic: null,
      }),
    ).toEqual(expect.objectContaining({ kind: "duration", unit: "ns" }));
    expect(
      parseDataValue({
        kind: "duration",
        display: "00:00:01",
        state: "valid",
        sourceDisplay: "1",
        unit: null,
        timezone: null,
        rawDisplay: "1",
        diagnostic: null,
      }),
    ).toBeNull();
    expect(
      parseDataValue({
        kind: "duration",
        display: "not-a-duration",
        state: "invalid",
        sourceDisplay: "not-a-duration",
        unit: null,
        timezone: null,
        rawDisplay: "not-a-duration",
        diagnostic: { code: "csvConversionFailed", message: "Invalid Duration value." },
      }),
    ).toEqual(expect.objectContaining({ kind: "duration", state: "invalid" }));
  });

  it("validates CSV preparation identity, progress, and terminal error semantics", () => {
    const ready = {
      documentId: "document-csv",
      sessionId: "csv-session",
      state: "ready",
      rowsScanned: 5_850_000,
      totalRows: 5_850_000,
      sourceReadBytes: 512_000_000,
      totalBytes: 512_000_000,
      cacheOutputBytes: 640_000_000,
      navigationFrontierRow: 5_850_000,
      elapsedMs: 900,
      error: null,
    };
    expect(parseCsvPreparationStatus(ready)).toEqual(ready);
    expect(() => parseCsvPreparationStatus({ ...ready, rowsScanned: 5_850_001 })).toThrow(
      DataViewerError,
    );
    expect(() => parseCsvPreparationStatus({ ...ready, navigationFrontierRow: 5_850_001 })).toThrow(
      DataViewerError,
    );
    expect(() => parseCsvPreparationStatus({ ...ready, state: "failed" })).toThrow(DataViewerError);
    expect(
      parseCsvPreparationStatus({
        ...ready,
        state: "failed",
        error: { code: "QueryFailed", message: "Preparation failed." },
      }).state,
    ).toBe("failed");
  });

  it("accepts matching separators for integer profiles but rejects them for fractional profiles", () => {
    for (const targetType of ["auto", "int64", "uint64"] as const) {
      expect(() =>
        parseCsvParsingProfile({
          ...validCsvProfile,
          columns: validCsvProfile.columns.map((column, index) =>
            index === 0
              ? {
                  ...column,
                  targetType,
                  decimalSeparator: ".",
                  thousandSeparator: ".",
                }
              : column,
          ),
        }),
      ).not.toThrow();
    }

    for (const targetType of ["float64", "decimal"] as const) {
      expect(() =>
        parseCsvParsingProfile({
          ...validCsvProfile,
          columns: validCsvProfile.columns.map((column, index) =>
            index === 0
              ? {
                  ...column,
                  targetType,
                  decimalSeparator: ".",
                  thousandSeparator: ".",
                }
              : column,
          ),
        }),
      ).toThrow("invalid CSV profile");
    }
  });

  it("accepts the canonical Rust camelCase UInt64 preview spelling", () => {
    const response = validCsvPreview();
    const canonical = {
      ...response,
      preview: {
        ...response.preview,
        profile: {
          ...response.preview.profile,
          columns: response.preview.profile.columns.map((column, index) =>
            index === 0 ? { ...column, targetType: "uint64" as const } : column,
          ),
        },
        columns: response.preview.columns.map((column, index) =>
          index === 0
            ? {
                ...column,
                recommendedType: "uint64" as const,
                targetType: "uint64" as const,
              }
            : column,
        ),
      },
    };
    expect(parseCsvProfilePreviewResponse(canonical).preview.columns[0]).toMatchObject({
      recommendedType: "uint64",
      targetType: "uint64",
    });
    expect(() =>
      parseCsvProfilePreviewResponse({
        ...canonical,
        preview: {
          ...canonical.preview,
          columns: canonical.preview.columns.map((column, index) =>
            index === 0 ? { ...column, recommendedType: "uInt64" } : column,
          ),
        },
      }),
    ).toThrow(DataViewerError);
  });

  it("CSV-015 rejects valid-shaped responses belonging to another request", async () => {
    invokeMock
      .mockResolvedValueOnce({
        documentId: "another-document",
        sessionId: "csv-session",
        profile: validCsvProfile,
      })
      .mockResolvedValueOnce({
        ...validCsvPreview(validCsvProfile.generation + 1),
        documentId: "document-csv",
      })
      .mockResolvedValueOnce({ ...validCsvValidation(), taskId: "another-task" });

    await expect(tauriBackend.getCsvProfile("document-csv", "csv-session")).rejects.toThrow(
      "another document",
    );
    await expect(
      tauriBackend.previewCsvProfile({
        documentId: "document-csv",
        sessionId: "csv-session",
        generation: validCsvProfile.generation,
        profile: validCsvProfile,
      }),
    ).rejects.toThrow("another profile generation");
    await expect(
      tauriBackend.getCsvProfileValidationStatus("document-csv", "csv-session", "csv-task-1"),
    ).rejects.toThrow("another CSV validation task");
  });

  it("QRY-001 sends exact query, result, distinct, find, cancel, and temp commands", async () => {
    const executeRequest = {
      documentId: "document-1",
      sessionId: "session-1",
      queryId: "query-1",
      taskId: "task-1",
      plan: validQueryPlan,
    };
    const pageRequest = {
      documentId: "document-1",
      sessionId: "session-1",
      queryId: "query-1",
      offset: 0,
      limit: 200,
      columns: ["value"],
    };
    const distinctRequest = {
      documentId: "document-1",
      sessionId: "session-1",
      queryId: "query-1",
      columnId: "value",
      search: null,
      offset: 0,
      limit: 100,
    };
    const findRequest = {
      documentId: "document-1",
      sessionId: "session-1",
      queryId: "query-1",
      fromResultOffset: 0,
      fromMatchIndex: null,
      direction: "next" as const,
      wrap: true,
    };
    invokeMock
      .mockResolvedValueOnce(validQueryStatus())
      .mockResolvedValueOnce(validQueryStatus("running"))
      .mockResolvedValueOnce({
        documentId: "document-1",
        sessionId: "session-1",
        queryId: "query-1",
        page: Object.fromEntries(Object.entries(validPage).filter(([key]) => key !== "sessionId")),
      })
      .mockResolvedValueOnce({
        documentId: "document-1",
        sessionId: "session-1",
        queryId: "query-1",
        columnId: "value",
        values: [{ value: "alpha", isNull: false, isInvalid: false, count: 1 }],
        hasMore: false,
      })
      .mockResolvedValueOnce({
        documentId: "document-1",
        sessionId: "session-1",
        queryId: "query-1",
        match: {
          rowOffset: 0,
          columnId: "value",
          matchIndex: 0,
          totalMatches: 1,
          wrapped: false,
        },
      })
      .mockResolvedValueOnce({ ...validQueryStatus(), state: "cancelled" })
      .mockResolvedValueOnce({
        processBytes: 10,
        queryTempBytes: 6,
        csvCacheBytes: 4,
        csvCacheEntries: 1,
        csvCachePath: "C:\\cache",
        csvCacheLimitBytes: 1000,
        csvCacheEffectiveLimitBytes: 1000,
        csvCacheActiveBytes: 0,
        csvCacheActiveEntries: 0,
        csvCacheAvailableBytes: 1000,
        limitBytes: 1_000,
        availableBytes: 20_000,
        activeQueries: 0,
        estimatedTempBytes: null,
        safetyReserveBytes: 5_000,
        hardCapBytes: 10_000,
        freeBytes: 20_000,
      })
      .mockResolvedValueOnce({
        deletedBytes: 10,
        orphanFailureCount: 0,
        cleanupFailures: [],
        remainingUsage: {
          processBytes: 0,
          queryTempBytes: 0,
          csvCacheBytes: 0,
          csvCacheEntries: 0,
          csvCachePath: "C:\\cache",
          csvCacheLimitBytes: 1000,
          csvCacheEffectiveLimitBytes: 1000,
          csvCacheActiveBytes: 0,
          csvCacheActiveEntries: 0,
          csvCacheAvailableBytes: 1000,
          limitBytes: 1_000,
          availableBytes: 20_010,
          activeQueries: 0,
          estimatedTempBytes: null,
          safetyReserveBytes: 5_000,
          hardCapBytes: 10_000,
          freeBytes: 20_010,
        },
      })
      .mockResolvedValueOnce({
        deletedBytes: 4,
        deletedEntries: 1,
        skippedActiveBytes: 0,
        skippedActiveEntries: 0,
        cleanupFailures: [],
        remainingCacheBytes: 0,
        remainingCacheEntries: 0,
      });

    await tauriBackend.executeQuery(executeRequest);
    expect(invokeMock).toHaveBeenLastCalledWith("execute_query", { request: executeRequest });
    await tauriBackend.getQueryStatus("document-1", "session-1", "query-1", "task-1");
    await expect(tauriBackend.readQueryPage(pageRequest)).resolves.toMatchObject({
      page: { sessionId: "session-1" },
    });
    expect(invokeMock).toHaveBeenLastCalledWith("read_query_page", { request: pageRequest });
    await tauriBackend.listDistinctValues(distinctRequest);
    expect(invokeMock).toHaveBeenLastCalledWith("list_distinct_values", {
      request: distinctRequest,
    });
    await tauriBackend.findQueryMatch(findRequest);
    expect(invokeMock).toHaveBeenLastCalledWith("find_query_match", { request: findRequest });
    await tauriBackend.cancelQuery("document-1", "session-1", "query-1", "task-1");
    expect(invokeMock).toHaveBeenLastCalledWith("cancel_query", {
      documentId: "document-1",
      sessionId: "session-1",
      queryId: "query-1",
      taskId: "task-1",
    });
    await tauriBackend.getQueryTempUsage();
    expect(invokeMock).toHaveBeenLastCalledWith("get_query_temp_usage", undefined);
    await tauriBackend.clearQueryTemp();
    expect(invokeMock).toHaveBeenLastCalledWith("clear_query_temp", undefined);
    await tauriBackend.clearCsvCache();
    expect(invokeMock).toHaveBeenLastCalledWith("clear_csv_cache", undefined);
  });

  it("PAGE-002 rejects missing, empty, duplicate, and oversized query projections", async () => {
    const callsBefore = invokeMock.mock.calls.length;
    const base = {
      documentId: "document-1",
      sessionId: "session-1",
      queryId: "query-1",
      offset: 0,
      limit: 200,
    };
    const invalidColumns = [
      undefined,
      [],
      [""],
      ["value", "value"],
      Array.from({ length: 65 }, (_, index) => `column-${index}`),
    ];

    for (const columns of invalidColumns) {
      await expect(tauriBackend.readQueryPage({ ...base, columns } as never)).rejects.toMatchObject(
        { code: "InvalidRequest" },
      );
    }
    expect(invokeMock).toHaveBeenCalledTimes(callsBefore);
  });

  it("COPY12 validates the copy snapshot and preserves operation identity on IPC", async () => {
    invokeMock.mockReset();
    const request = validCopyRequest();
    invokeMock.mockResolvedValueOnce(validCopyStatus());

    await expect(tauriBackend.startCopy!(request)).resolves.toMatchObject({
      operationId: request.operationId,
      state: "complete",
    });
    expect(invokeMock).toHaveBeenLastCalledWith("start_copy", { request });

    const callsBefore = invokeMock.mock.calls.length;
    await expect(
      tauriBackend.startCopy!({ ...request, operationId: "copy/path" }),
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(
      tauriBackend.startCopy!({
        ...request,
        selection: { ...request.selection, columnIds: ["value", "value"] },
      }),
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(invokeMock).toHaveBeenCalledTimes(callsBefore);
  });

  it("COPY12 rejects malformed terminal reasons and bounds previous history to five", () => {
    expect(parseCopyOperationStatus(validCopyStatus())).toMatchObject({ state: "complete" });
    expect(() =>
      parseCopyOperationStatus({
        ...validCopyStatus(),
        state: "failed",
        failure: { reason: "unknown", message: "failed" },
      }),
    ).toThrow(DataViewerError);
    expect(() =>
      parseCopyOperationHistory({
        current: validCopyStatus(),
        previous: Array.from({ length: 6 }, validCopyStatus),
      }),
    ).toThrow(DataViewerError);
  });

  it("QRY-002 rejects malformed query DTOs and cross-task responses", async () => {
    expect(() => parseQueryPlan({ ...validQueryPlan, projection: ["value", "value"] })).toThrow(
      DataViewerError,
    );
    expect(() =>
      parseQueryStatus({
        ...validQueryStatus(),
        progress: { rowsScanned: 2, totalRows: 1, resultRows: 0 },
      }),
    ).toThrow(DataViewerError);
    expect(() =>
      parseDistinctValuesResponse({
        documentId: "document-1",
        sessionId: "session-1",
        queryId: null,
        columnId: "value",
        values: [{ value: "not-null", isNull: true, isInvalid: false, count: 1 }],
        hasMore: false,
      }),
    ).toThrow(DataViewerError);
    expect(() =>
      parseFindQueryMatchResponse({
        documentId: "document-1",
        sessionId: "session-1",
        queryId: "query-1",
        match: { rowOffset: 0, columnId: "value", matchIndex: 1, totalMatches: 1, wrapped: false },
      }),
    ).toThrow(DataViewerError);
    expect(() => parseQueryTempUsage({ processBytes: -1 })).toThrow(DataViewerError);
    expect(() =>
      parseCsvCacheCleanupResult({
        deletedBytes: 10,
        deletedEntries: 1,
        skippedActiveBytes: 0,
        skippedActiveEntries: 0,
        cleanupFailures: [],
        remainingCacheBytes: -1,
        remainingCacheEntries: 0,
      }),
    ).toThrow(DataViewerError);
    expect(() =>
      parseQueryTempCleanupResult({
        deletedBytes: 10,
        orphanFailureCount: 1,
        cleanupFailures: [],
        remainingUsage: {
          processBytes: 0,
          limitBytes: 1_000,
          availableBytes: 20_010,
          activeQueries: 0,
        },
      }),
    ).toThrow(DataViewerError);

    invokeMock.mockResolvedValueOnce({ ...validQueryStatus(), taskId: "another-task" });
    await expect(
      tauriBackend.executeQuery({
        documentId: "document-1",
        sessionId: "session-1",
        queryId: "query-1",
        taskId: "task-1",
        plan: validQueryPlan,
      }),
    ).rejects.toThrow("another task");
  });

  it("rejects invalid settings before invoking an atomic update", async () => {
    const callCount = invokeMock.mock.calls.length;
    const invalid = { ...defaultAppSettings(), queryTempLimitBytes: -1 };

    await expect(
      tauriBackend.updateSettings(invalid as unknown as ReturnType<typeof defaultAppSettings>),
    ).rejects.toThrow("queryTempLimitBytes");
    expect(invokeMock).toHaveBeenCalledTimes(callCount);
  });

  it("keeps the browser mock's last valid settings after a rejected write", async () => {
    const original = await browserMockBackend.getSettings();
    const changed = {
      ...original,
      csvDefaultParsingMode: "askEveryTime" as const,
      queryTempLimitBytes: 512 * 1024 * 1024,
      sqlTempLimitBytes: 322122547,
    };
    try {
      await expect(browserMockBackend.updateSettings(changed)).resolves.toEqual(changed);
      await expect(browserMockBackend.getSettings()).resolves.toEqual(changed);
      await expect(
        browserMockBackend.updateSettings({ ...changed, sqlTempLimitBytes: 67108863 }),
      ).rejects.toThrow("sqlTempLimitBytes");
      await expect(browserMockBackend.getSettings()).resolves.toEqual(changed);
      await expect(
        browserMockBackend.updateSettings({
          ...changed,
          queryTempLimitBytes: 0,
        } as unknown as ReturnType<typeof defaultAppSettings>),
      ).rejects.toThrow("queryTempLimitBytes");
      await expect(browserMockBackend.getSettings()).resolves.toEqual(changed);
    } finally {
      await browserMockBackend.updateSettings(original);
    }
  });

  it.each([
    ["empty id", { ...validSummary.formatDescriptor, id: "" }],
    ["dotted extension", { ...validSummary.formatDescriptor, extensions: [".parquet"] }],
    ["uppercase extension", { ...validSummary.formatDescriptor, extensions: ["PARQUET"] }],
    [
      "duplicate extension",
      { ...validSummary.formatDescriptor, extensions: ["parquet", "parquet"] },
    ],
    ["blank capability", { ...validSummary.formatDescriptor, capabilities: [""] }],
  ])("rejects malformed format descriptors: %s", (_name, descriptor) => {
    expect(() => parseFormatDescriptor(descriptor)).toThrow(DataViewerError);
  });

  it("rejects catalogs with an extension claimed by multiple descriptors", () => {
    expect(() =>
      parseSupportedFormats([
        validSummary.formatDescriptor,
        { ...validCsvSummary.formatDescriptor, extensions: ["parquet"] },
      ]),
    ).toThrow(DataViewerError);
  });

  it("accepts a generic format summary without adding a format-id parser branch", () => {
    const parsed = parseFileSummary({
      ...validSummary,
      format: "test-table",
      formatDescriptor: {
        id: "test-table",
        displayName: "Test Table",
        extensions: ["table"],
        mimeTypes: ["application/x-test-table"],
        capabilities: ["columnProjection", "futureCapability"],
      },
      rowGroupCount: 0,
      rowGroups: [],
      formatDetails: [
        {
          id: "test-details",
          title: "Test details",
          kind: "keyValue",
          entries: [{ label: "Version", value: "1" }],
        },
      ],
    });

    expect(parsed.formatDescriptor?.capabilities).toContain("futureCapability");
    expect(parsed.formatDetails?.[0]).toEqual(
      expect.objectContaining({ id: "test-details", kind: "keyValue" }),
    );
  });

  it("rejects malformed generic table details", () => {
    expect(() =>
      parseFileSummary({
        ...validSummary,
        formatDetails: [
          {
            id: "broken-table",
            title: "Broken table",
            kind: "table",
            columns: ["A", "B"],
            rows: [["one cell"]],
            truncated: false,
          },
        ],
      }),
    ).toThrow(DataViewerError);
  });

  it("forwards open cancellation to the Tauri request command", async () => {
    invokeMock.mockResolvedValueOnce(undefined);

    await tauriBackend.cancelOpenRequest("frontend-dragDrop-9");

    expect(invokeMock).toHaveBeenCalledWith("cancel_open_request", {
      requestId: "frontend-dragDrop-9",
    });
  });

  it("cancels a browser mock open request as one batch", async () => {
    const request = parseOpenDataRequest({
      requestId: "browser-cancel-batch",
      origin: "dragDrop",
      paths: ["C:\\alpha.csv", "C:\\beta.parquet"],
    });
    const opening = browserMockBackend.openDataFile(request);
    await browserMockBackend.cancelOpenRequest(request.requestId);
    const response = await opening;
    if (!("opened" in response)) throw new Error("Expected a batch open response.");

    expect(response.opened).toHaveLength(0);
    expect(response.failures).toHaveLength(2);
    expect(
      response.failures.every((failure) => failure.error.code === "OpenRequestCancelled"),
    ).toBe(true);
  });

  it("accepts a complete summary and page while preserving empty strings", () => {
    expect(parseFileSummary(validSummary)).toEqual(validSummary);
    expect(parseDataPage(validPage)).toEqual(validPage);
  });
  it("preserves original duplicate and blank column labels without renaming runtime keys", () => {
    const columns = ["_dv_col_0", "_dv_col_1", "_dv_col_2"].map((name) => ({
      ...validSummary.columns[0],
      name,
    }));
    const parsed = parseFileSummary({
      ...validSummary,
      columnCount: 3,
      columns,
      columnLabels: { _dv_col_0: "amount", _dv_col_1: "amount", _dv_col_2: "" },
    });
    expect(parsed.columns.map((column) => column.name)).toEqual([
      "_dv_col_0",
      "_dv_col_1",
      "_dv_col_2",
    ]);
    expect(parsed.columnLabels).toEqual({
      _dv_col_0: "amount",
      _dv_col_1: "amount",
      _dv_col_2: "",
    });
    expect(Object.getPrototypeOf(parsed.columnLabels)).toBeNull();
  });
  it.each([
    ["null", null],
    ["array", ["label"]],
    ["unknown runtime key", { missing: "label" }],
    ["non-string label", { value: 42 }],
    ["inherited map", Object.create({ value: "label" })],
    ["symbol key", { [Symbol("value")]: "label" }],
    ["accessor", Object.defineProperty({}, "value", { enumerable: true, get: () => "label" })],
  ])("rejects malformed column label maps: %s", (_name, columnLabels) => {
    expect(() => parseFileSummary({ ...validSummary, columnLabels })).toThrow(DataViewerError);
  });
  it("copies reserved runtime names into a prototype-safe label map", () => {
    const names = ["__proto__", "constructor", "toString"];
    const columnLabels = JSON.parse(
      '{"__proto__":"original prototype label","constructor":"","toString":"label"}',
    ) as unknown;
    const parsed = parseFileSummary({
      ...validSummary,
      columnCount: 3,
      columns: names.map((name) => ({ ...validSummary.columns[0], name })),
      columnLabels,
    });
    expect(Object.getPrototypeOf(parsed.columnLabels)).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(parsed.columnLabels, "__proto__")).toBe(true);
    expect(parsed.columnLabels?.__proto__).toBe("original prototype label");
    expect(parsed.columnLabels?.constructor).toBe("");
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it("accepts a calculating CSV summary and an unknown-total preview page", () => {
    expect(parseFileSummary(validCsvSummary)).toEqual(validCsvSummary);
    expect(
      parseDataPage({
        ...validPage,
        sessionId: "csv-session",
        totalRows: null,
        hasMore: true,
        columns: ["name", "note", "empty"],
        rows: [
          [
            { kind: "string", display: "Kim, Mina" },
            { kind: "string", display: "line one\nline two" },
            { kind: "string", display: "" },
          ],
        ],
      }).rows[0],
    ).toEqual([
      { kind: "string", display: "Kim, Mina" },
      { kind: "string", display: "line one\nline two" },
      { kind: "string", display: "" },
    ]);
  });

  it.each([
    ["missing CSV metadata", { ...validCsvSummary, csvMetadata: null }],
    [
      "invalid delimiter",
      { ...validCsvSummary, csvMetadata: { ...validCsvSummary.csvMetadata, delimiter: ";" } },
    ],
    [
      "invalid header mode",
      { ...validCsvSummary, csvMetadata: { ...validCsvSummary.csvMetadata, headerMode: "guess" } },
    ],
    [
      "issue count underflow",
      {
        ...validCsvSummary,
        csvMetadata: { ...validCsvSummary.csvMetadata, structureIssueCount: 0 },
      },
    ],
    [
      "raw header truncation mismatch",
      {
        ...validCsvSummary,
        csvMetadata: { ...validCsvSummary.csvMetadata, rawHeadersTruncated: true },
      },
    ],
    [
      "invalid header issue column",
      {
        ...validCsvSummary,
        csvMetadata: {
          ...validCsvSummary.csvMetadata,
          headerIssueCount: 1,
          headerIssues: [
            { columnIndex: 3, rawName: "name", resolvedName: "name_2", reason: "duplicate" },
          ],
        },
      },
    ],
    [
      "invalid progress",
      {
        ...validCsvSummary,
        rowCountStatus: { ...validCsvSummary.rowCountStatus, bytesScanned: 101 },
      },
    ],
    [
      "complete without row count",
      {
        ...validCsvSummary,
        rowCountStatus: { ...validCsvSummary.rowCountStatus, state: "complete" },
      },
    ],
    ["CSV row groups", { ...validCsvSummary, rowGroupCount: 1, rowGroups: validSummary.rowGroups }],
  ])("rejects malformed CSV summaries: %s", (_name, value) => {
    expect(() => parseFileSummary(value)).toThrowError(DataViewerError);
  });

  it("requires hasMore while the CSV total is unknown", () => {
    expect(() => parseDataPage({ ...validPage, totalRows: null, hasMore: undefined })).toThrowError(
      DataViewerError,
    );
  });

  it.each([
    ["int", "9223372036854775807"],
    ["decimal", "1234567890.123456789"],
    ["date", "1969-12-31"],
    ["timestamp", "2026-07-14T12:34:56.123456789+09:00"],
    ["binary", "base64:AAECAwQ= (5 bytes)"],
    ["list", "[1,null,9223372036854775807]"],
    ["struct", '{"id":1,"nested":{"active":true}}'],
    ["map", '{"key":18446744073709551615}'],
    ["unsupported", "Duration(Millisecond)"],
  ])("accepts exact string display for %s values", (kind, display) => {
    const parsed = parseDataPage({
      ...validPage,
      rows: [[{ kind, display }]],
    });
    expect(parsed.rows[0][0]).toEqual({ kind, display });
  });

  it("accepts a normal empty page at and beyond EOF", () => {
    expect(parseDataPage({ ...validPage, offset: 1, rows: [] }).rows).toEqual([]);
    expect(parseDataPage({ ...validPage, offset: 99, rows: [] }).offset).toBe(99);
  });

  it.each([
    ["missing session", { ...validSummary, sessionId: "" }],
    ["fractional row count", { ...validSummary, rowCount: 1.5 }],
    ["column count mismatch", { ...validSummary, columnCount: 2 }],
    ["malformed column", { ...validSummary, columns: [{ name: "value" }] }],
    [
      "missing column value logical type",
      {
        ...validSummary,
        columns: [{ ...validSummary.columns[0], valueLogicalType: undefined }],
      },
    ],
    [
      "non-string column value logical type",
      {
        ...validSummary,
        columns: [{ ...validSummary.columns[0], valueLogicalType: 8 }],
      },
    ],
    ["missing row groups", { ...validSummary, rowGroups: undefined }],
    ["row group count mismatch", { ...validSummary, rowGroupCount: 2 }],
    [
      "row group index mismatch",
      { ...validSummary, rowGroups: [{ ...validSummary.rowGroups[0], index: 1 }] },
    ],
    [
      "row group rows mismatch",
      { ...validSummary, rowGroups: [{ ...validSummary.rowGroups[0], rowCount: 2 }] },
    ],
    [
      "invalid compression",
      { ...validSummary, rowGroups: [{ ...validSummary.rowGroups[0], compression: [""] }] },
    ],
    [
      "statistics exceed columns",
      { ...validSummary, rowGroups: [{ ...validSummary.rowGroups[0], statisticsColumnCount: 2 }] },
    ],
  ])("rejects malformed summary DTOs: %s", (_name, value) => {
    expect(() => parseFileSummary(value)).toThrowError(DataViewerError);
    expect(() => parseFileSummary(value)).toThrowError("invalid file summary");
  });

  it.each([
    ["zero limit", { ...validPage, limit: 0 }],
    ["limit over cap", { ...validPage, limit: 201 }],
    ["row width mismatch", { ...validPage, rows: [[]] }],
    ["premature empty page", { ...validPage, rows: [] }],
    ["invalid null representation", { ...validPage, rows: [[{ kind: "null", display: "null" }]] }],
    [
      "precision sent as a number",
      { ...validPage, rows: [[{ kind: "int", display: 9_007_199_254_740_992 }]] },
    ],
    ["page beyond total", { ...validPage, rows: [validPage.rows[0], validPage.rows[0]] }],
  ])("rejects malformed page DTOs: %s", (_name, value) => {
    expect(() => parseDataPage(value)).toThrowError(DataViewerError);
    expect(() => parseDataPage(value)).toThrowError("invalid data page");
  });

  it("parses a platform open request and merges its session into the result DTOs", () => {
    const request = parseOpenDataRequest({
      requestId: "startup-1",
      origin: "startupArg",
      paths: ["C:\\fixtures\\fixture.parquet"],
    });
    const summaryWithoutSession = { ...validSummary, sessionId: undefined };
    const pageWithoutSession = { ...validPage, sessionId: undefined };

    expect(
      parseOpenedDataFile(
        {
          requestId: request.requestId,
          origin: request.origin,
          sessionId: "session-1",
          summary: summaryWithoutSession,
          initialPage: pageWithoutSession,
        },
        request,
      ),
    ).toEqual({
      requestId: "startup-1",
      origin: "startupArg",
      summary: validSummary,
      initialPage: validPage,
    });
  });

  it("parses ordered batch open results with partial failures and document identities", () => {
    const request = parseOpenDataRequest({
      requestId: "drop-batch-1",
      origin: "dragDrop",
      paths: ["C:\\fixtures\\fixture.parquet", "C:\\fixtures\\broken.csv"],
    });
    const response = parseOpenDataResponse(
      {
        requestId: request.requestId,
        origin: request.origin,
        opened: [
          {
            itemIndex: 0,
            path: request.paths[0],
            disposition: "opened",
            documentId: "document-1",
            sessionId: "session-1",
            summary: { ...validSummary, sessionId: undefined },
            initialPage: { ...validPage, sessionId: undefined },
          },
        ],
        failures: [
          {
            itemIndex: 1,
            path: request.paths[1],
            error: { code: "InvalidCsv", message: "Malformed row." },
          },
        ],
        activeDocumentId: "document-1",
      },
      request,
    );

    expect(response.opened[0]).toMatchObject({
      documentId: "document-1",
      sessionId: "session-1",
      disposition: "opened",
    });
    expect(response.opened[0].summary.sessionId).toBe("session-1");
    expect(response.failures[0].error.code).toBe("InvalidCsv");
    expect(response.activeDocumentId).toBe("document-1");
  });

  it.each([
    [
      "drive device prefix",
      "C:\\fixtures\\fixture.parquet",
      "\\\\?\\C:\\fixtures\\fixture.parquet",
    ],
    [
      "UNC device prefix",
      "\\\\server\\share\\fixture.parquet",
      "\\\\?\\UNC\\SERVER\\SHARE\\fixture.parquet",
    ],
    [
      "slash, drive case, and trailing separator",
      "c:/fixtures/fixture.parquet/",
      "C:\\fixtures\\fixture.parquet",
    ],
  ])(
    "matches requested Windows paths after normalizing %s",
    (_name, requestedPath, responsePath) => {
      const request = parseOpenDataRequest({
        requestId: "windows-canonical-path",
        origin: "dragDrop",
        paths: [requestedPath],
      });
      const response = parseOpenDataResponse(
        {
          requestId: request.requestId,
          origin: request.origin,
          opened: [
            {
              itemIndex: 0,
              path: responsePath,
              disposition: "opened",
              documentId: "document-1",
              sessionId: "session-1",
              summary: { ...validSummary, sessionId: undefined },
              initialPage: { ...validPage, sessionId: undefined },
            },
          ],
          failures: [],
          activeDocumentId: "document-1",
        },
        request,
      );

      expect(response.opened[0].path).toBe(responsePath);
    },
  );

  it.each([
    [
      "duplicate item indexes",
      {
        opened: [
          {
            itemIndex: 0,
            path: "C:\\fixtures\\fixture.parquet",
            disposition: "opened",
            documentId: "document-1",
            sessionId: "session-1",
            summary: { ...validSummary, sessionId: undefined },
            initialPage: { ...validPage, sessionId: undefined },
          },
        ],
        failures: [
          {
            itemIndex: 0,
            path: "C:\\fixtures\\broken.csv",
            error: { code: "InvalidCsv", message: "Malformed row." },
          },
        ],
        activeDocumentId: "document-1",
      },
    ],
    [
      "mismatched request path",
      {
        opened: [
          {
            itemIndex: 0,
            path: "C:\\fixtures\\other.parquet",
            disposition: "opened",
            documentId: "document-1",
            sessionId: "session-1",
            summary: { ...validSummary, sessionId: undefined },
            initialPage: { ...validPage, sessionId: undefined },
          },
        ],
        failures: [
          {
            itemIndex: 1,
            path: "C:\\fixtures\\broken.csv",
            error: { code: "InvalidCsv", message: "Malformed row." },
          },
        ],
        activeDocumentId: "document-1",
      },
    ],
    [
      "unknown active document",
      {
        opened: [
          {
            itemIndex: 0,
            path: "C:\\fixtures\\fixture.parquet",
            disposition: "opened",
            documentId: "document-1",
            sessionId: "session-1",
            summary: { ...validSummary, sessionId: undefined },
            initialPage: { ...validPage, sessionId: undefined },
          },
        ],
        failures: [
          {
            itemIndex: 1,
            path: "C:\\fixtures\\broken.csv",
            error: { code: "InvalidCsv", message: "Malformed row." },
          },
        ],
        activeDocumentId: "document-unknown",
      },
    ],
  ])("rejects a batch open response with %s", (_name, result) => {
    const request = parseOpenDataRequest({
      requestId: "drop-batch-invalid",
      origin: "dragDrop",
      paths: ["C:\\fixtures\\fixture.parquet", "C:\\fixtures\\broken.csv"],
    });
    expect(() =>
      parseOpenDataResponse(
        { requestId: request.requestId, origin: request.origin, ...result },
        request,
      ),
    ).toThrowError(DataViewerError);
  });

  it("parses the document-scoped select_data_file response before exposing its summary", () => {
    const response = parseOpenFileResponse({
      documentId: "document-selected-1",
      sessionId: "session-1",
      summary: { ...validSummary, sessionId: undefined },
      initialPage: { ...validPage, sessionId: undefined },
    });

    expect(response).toEqual({
      documentId: "document-selected-1",
      sessionId: "session-1",
      summary: validSummary,
      initialPage: validPage,
    });
  });

  it("rejects a selected file response whose first page does not match the summary", () => {
    expect(() =>
      parseOpenFileResponse({
        documentId: "document-selected-1",
        sessionId: "session-1",
        summary: { ...validSummary, sessionId: undefined },
        initialPage: {
          ...validPage,
          sessionId: undefined,
          totalRows: validPage.totalRows! + 1,
          hasMore: true,
        },
      }),
    ).toThrowError("does not match its summary");
  });

  it("keeps browser mock CSV configuration isolated by session", async () => {
    const request = parseOpenDataRequest({
      requestId: "browser-two-csv",
      origin: "dragDrop",
      paths: ["C:\\alpha\\same.csv", "C:\\beta\\same.csv"],
    });
    const response = await browserMockBackend.openDataFile(request);
    if (!("opened" in response)) throw new Error("Expected a batch open response.");
    const [first, second] = response.opened;

    const configured = await browserMockBackend.configureCsv(
      first.documentId,
      first.sessionId,
      "absent",
    );
    const firstStatus = await browserMockBackend.getDataFileStatus(
      first.documentId,
      first.sessionId,
    );
    const secondStatus = await browserMockBackend.getDataFileStatus(
      second.documentId,
      second.sessionId,
    );
    const configuredSummary = "summary" in configured ? configured.summary : configured;
    const firstSummary = "summary" in firstStatus ? firstStatus.summary : firstStatus;
    const secondSummary = "summary" in secondStatus ? secondStatus.summary : secondStatus;

    expect(configuredSummary.csvMetadata?.headerMode).toBe("absent");
    expect(firstSummary.csvMetadata?.headerMode).toBe("absent");
    expect(firstSummary.rowCountStatus.generation).toBe(2);
    expect(secondSummary.csvMetadata?.headerMode).toBe("auto");
    expect(secondSummary.rowCountStatus.generation).toBe(1);
  });
  it("keys retained-owner files by canonical path across separate requests and keeps CSV settings independent", async () => {
    const owner = crypto.randomUUID(),
      other = crypto.randomUUID();
    const open = async (path: string, ownerId = owner) => {
      const response = await browserMockBackend.openDataFile(
        { requestId: crypto.randomUUID(), origin: "dialog", paths: [path] },
        ownerId,
      );
      if (!("opened" in response)) throw new Error("Expected a batch open response.");
      return response.opened[0];
    };
    const first = await open("C:/alpha/same.csv"),
      second = await open("C:/beta/same.csv");
    expect(first.documentId).not.toBe(second.documentId);
    expect(first.sessionId).not.toBe(second.sessionId);
    await browserMockBackend.configureCsv(first.documentId, first.sessionId, "absent");
    const reopened = await open("c:\\ALPHA\\same.csv");
    expect(reopened.documentId).toBe(first.documentId);
    expect(reopened.sessionId).toBe(first.sessionId);
    expect(reopened.summary.csvMetadata?.headerMode).toBe("absent");
    const independent = await open("C:/alpha/same.csv", other);
    expect(independent.documentId).not.toBe(first.documentId);
    expect(independent.sessionId).not.toBe(first.sessionId);
    expect(independent.summary.csvMetadata?.headerMode).toBe("auto");
    const untouched = await browserMockBackend.getDataFileStatus(
      second.documentId,
      second.sessionId,
    );
    expect(("summary" in untouched ? untouched.summary : untouched).csvMetadata?.headerMode).toBe(
      "auto",
    );
  });
  it("retains the SQL fixture schemas when one owner opens each saved source in its own request", async () => {
    const previous = window.location.href;
    window.history.replaceState(null, "", "/?mock=sql22");
    try {
      const owner = crypto.randomUUID(),
        opened = [];
      for (const path of [
        "C:\\sales\\orders.csv",
        "D:\\archive\\orders.csv",
        "D:\\reference\\customers.parquet",
      ]) {
        const response = await browserMockBackend.openDataFile(
          { requestId: crypto.randomUUID(), origin: "dialog", paths: [path] },
          owner,
        );
        if (!("opened" in response)) throw new Error("Expected a batch open response.");
        opened.push(response.opened[0]);
      }
      expect(new Set(opened.map((file) => file.documentId)).size).toBe(3);
      expect(new Set(opened.map((file) => file.sessionId)).size).toBe(3);
      const tables = await browserMockBackend.sqlWorkspace!.describeTables(
        opened.map(({ documentId, sessionId }) => ({ documentId, sessionId })),
      );
      expect(tables.map((table) => table.fileName)).toEqual([
        "orders.csv",
        "orders.csv",
        "customers.parquet",
      ]);
      expect(tables.map((table) => table.columns.length)).toEqual([38, 38, 5]);
      expect(tables.map((table) => table.nameModeAllowed)).toEqual([true, false, true]);
      for (const file of opened)
        await expect(
          browserMockBackend.readPage({
            documentId: file.documentId,
            sessionId: file.sessionId,
            offset: 0,
            limit: 1,
            columns: [file.initialPage.columns[0]],
          }),
        ).resolves.toMatchObject({ sessionId: file.sessionId });
    } finally {
      window.history.replaceState(null, "", previous);
    }
  });

  it.each([
    ["empty request id", { requestId: "", origin: "dragDrop", paths: ["a.csv"] }],
    ["unknown origin", { requestId: "1", origin: "drop", paths: ["a.csv"] }],
    ["empty path", { requestId: "1", origin: "dragDrop", paths: [""] }],
    ["non-array paths", { requestId: "1", origin: "dragDrop", paths: "a.csv" }],
  ])("rejects malformed platform requests: %s", (_name, request) => {
    expect(() => parseOpenDataRequest(request)).toThrowError(DataViewerError);
  });

  it("preserves typed platform errors and rejects mismatched response identities", () => {
    const request = parseOpenDataRequest({
      requestId: "drop-1",
      origin: "dragDrop",
      paths: ["C:\\fixtures\\fixture.parquet"],
    });
    expect(() =>
      parseOpenedDataFile(
        {
          requestId: "drop-1",
          origin: "dragDrop",
          error: { code: "MultipleFilesNotSupported", message: "Open one file." },
        },
        request,
      ),
    ).toThrowError("Open one file.");
    expect(() =>
      parseOpenedDataFile(
        {
          requestId: "drop-2",
          origin: "dragDrop",
          error: { code: "InvalidParquet", message: "Damaged." },
        },
        request,
      ),
    ).toThrowError("does not match");
  });
});
