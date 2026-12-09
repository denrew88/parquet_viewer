import { invoke, isTauri } from "@tauri-apps/api/core";
import type { ChartData } from "../chart-workspace/contract";
import type { FileSummary } from "../backend";
import { DataViewerError, parseDataPage, parseFileSummary } from "../backend";
import { assertNotebookChartRequestId } from "./requestId";
import type {
  NotebookCaptureRequest,
  NotebookCaptureResponse,
  NotebookOpenResponse,
  NotebookProgress,
  NotebookRelinkRequest,
  NotebookRelinkResponse,
  NotebookSaveResponse,
  NotebookWriteRequest,
  NotebookJupyterRequest,
} from "./model";

export type NotebookPathKind = "open" | "save" | "source" | "html" | "jupyter";
export interface NotebookBackend {
  readonly isMock?: boolean;
  choosePath(kind: NotebookPathKind, defaultName?: string): Promise<string | null>;
  beginCapture(request: NotebookCaptureRequest): Promise<NotebookCaptureResponse>;
  write(request: NotebookWriteRequest): Promise<NotebookSaveResponse>;
  releaseCapture(captureId: string): Promise<void>;
  open(operationId: string, path: string, ownerId?: string): Promise<NotebookOpenResponse>;
  commitOpen(stageId: string, ownerId?: string): Promise<void>;
  releaseStage(stageId: string): Promise<void>;
  relink(request: NotebookRelinkRequest): Promise<NotebookRelinkResponse>;
  cancel(operationId: string): Promise<void>;
  progress(operationId: string): Promise<NotebookProgress>;
  setDirty(dirty: boolean, revision?: number): Promise<void>;
  closeWindow(): Promise<void>;
  pendingOpen(): Promise<string | null>;
  exportHtml(operationId: string, html: string, path: string): Promise<boolean>;
  exportJupyter(request: NotebookJupyterRequest, path: string): Promise<boolean>;
  computeCard(
    captureId: string,
    cardId: string,
    requestId: string,
    extent: "current" | "entire",
  ): Promise<{ data: ChartData; overviewData?: ChartData }>;
}
export const nativeNotebookBackend: NotebookBackend = {
  choosePath: (kind, defaultName) => invoke("notebook_choose_path", { kind, defaultName }),
  beginCapture: (request) => invoke("notebook_begin_capture", { request }),
  write: (request) => invoke("notebook_write", { request }),
  releaseCapture: (captureId) => invoke("notebook_release_capture", { captureId }),
  open: async (operationId, path, ownerId) => {
    const opened = await invoke<NotebookOpenResponse>("notebook_open", {
      operationId,
      path,
      ...(ownerId ? { ownerId } : {}),
    });
    try {
      return {
        ...opened,
        sources: opened.sources.map((source) => {
          const runtime = opened.runtime.sources.find((item) => item.sourceId === source.sourceId);
          if (source.state === "ready" && !runtime)
            throw new DataViewerError(
              "InvalidResponse",
              "The notebook source is missing its runtime identity.",
            );
          return {
            ...source,
            summary:
              source.summary && runtime
                ? parseFileSummary({ ...source.summary, sessionId: runtime.sessionId })
                : null,
            page:
              source.page && runtime
                ? parseDataPage({ ...source.page, sessionId: runtime.sessionId })
                : null,
          };
        }),
        results: opened.results.map((result) => ({
          ...result,
          summary: parseFileSummary({ ...result.summary, sessionId: result.status.resultId }),
          page: parseDataPage({ ...result.page, sessionId: result.status.resultId }),
        })),
      };
    } catch (error) {
      await invoke("notebook_release_stage", { stageId: opened.stageId }).catch(() => {});
      throw error;
    }
  },
  commitOpen: (stageId, ownerId) =>
    invoke("notebook_commit_open", { stageId, ...(ownerId ? { ownerId } : {}) }),
  releaseStage: (stageId) => invoke("notebook_release_stage", { stageId }),
  relink: async (request) => {
    const response = await invoke<NotebookRelinkResponse>("notebook_relink", { request });
    if (response.opened.state === "ready" && !response.runtime)
      throw new DataViewerError(
        "InvalidResponse",
        "The notebook source is missing its runtime identity.",
      );
    return {
      ...response,
      opened: {
        ...response.opened,
        // A changed, unaccepted candidate has no live session. Keep it unavailable
        // until the user accepts it; never fabricate a runtime identity for it.
        summary:
          response.opened.summary && response.runtime
            ? parseFileSummary({
                ...response.opened.summary,
                sessionId: response.runtime.sessionId,
              })
            : null,
        page:
          response.opened.page && response.runtime
            ? parseDataPage({ ...response.opened.page, sessionId: response.runtime.sessionId })
            : null,
      },
    };
  },
  cancel: (operationId) => invoke("notebook_cancel", { operationId }),
  progress: (operationId) => invoke("notebook_progress", { operationId }),
  setDirty: (dirty, revision) => invoke("notebook_set_dirty", { dirty, revision }),
  closeWindow: () => invoke("notebook_close_window"),
  pendingOpen: () => invoke("notebook_take_pending_open"),
  exportHtml: (operationId, html, path) =>
    invoke("notebook_export_html", { operationId, html, path }),
  exportJupyter: (request, path) => invoke("notebook_export_jupyter", { request, path }),
  computeCard: async (captureId, cardId, requestId, extent) => {
    assertNotebookChartRequestId(requestId);
    return invoke("notebook_compute_card", { captureId, cardId, requestId, extent });
  },
};

/** Browser-only integration double. Native IO/precision is verified against the Rust service. */
export function createNotebookMock(): NotebookBackend {
  const captures = new Map<string, NotebookCaptureRequest>();
  const saved = new Map<string, NotebookCaptureRequest>();
  type Preview = Pick<NotebookOpenResponse, "sources" | "results">;
  const previews = new Map<string, Preview>();
  const savedPreviews = new Map<string, Preview>();
  let sequence = 0;
  const target = (path: string) => ({
    path,
    fingerprint: { bytes: "1", modifiedNs: "1", sha256: "0".repeat(64) },
  });
  return {
    isMock: true,
    choosePath: async (kind, defaultName) =>
      kind === "open"
        ? ([...saved.keys()].slice(-1)[0] ?? null)
        : kind === "source"
          ? null
          : `C:/notebooks/${defaultName ?? `analysis.${kind === "html" ? "html" : kind === "jupyter" ? "zip" : "dvnb"}`}`,
    beginCapture: async (request) => {
      const captureId = `mock-capture-${++sequence}`;
      captures.set(captureId, structuredClone(request));
      const { browserMockBackend } = await import("../backend");
      const sourcePages = await Promise.all(
        request.runtime.sources.map(async (runtime): Promise<Preview["sources"][number] | null> => {
          try {
            const response = await browserMockBackend.getDataFileStatus(
              runtime.documentId,
              runtime.sessionId,
            );
            const summary = "summary" in response ? response.summary : response;
            const page = await browserMockBackend.readPage({
              documentId: runtime.documentId,
              sessionId: runtime.sessionId,
              offset: 0,
              limit: 100,
            });
            return { sourceId: runtime.sourceId, state: "ready", summary, page, table: null };
          } catch {
            return null;
          }
        }),
      );
      const resultPages = await Promise.all(
        request.runtime.results.map(async (runtime): Promise<Preview["results"][number] | null> => {
          try {
            const api = browserMockBackend.sqlWorkspace!;
            const status = await api.getStatus(runtime.runId);
            const page = await api.readPage({
              runId: runtime.runId,
              resultId: runtime.runtimeResultId,
              offset: 0,
              limit: 100,
              columns: runtime.columnIds.slice(0, 64),
            });
            const summary: FileSummary = {
              sessionId: runtime.runtimeResultId,
              fileName: "SQL result",
              path: "",
              format: "sql",
              fileSize: 0,
              rowCount: status.rowCount,
              rowCountStatus: {
                state: "complete",
                rowsScanned: status.rowCount ?? 0,
                bytesScanned: 0,
                totalBytes: 0,
                generation: 1,
                message: null,
              },
              columnCount: status.columns.length,
              rowGroupCount: 0,
              columns: status.columns.map((column) => ({
                name: column.id,
                logicalType: column.logicalType,
                valueLogicalType: column.logicalType,
                physicalType: column.logicalType,
                nullable: column.nullable,
              })),
              rowGroups: [],
              csvMetadata: null,
            };
            return { resultId: runtime.resultId, status, summary, page };
          } catch {
            return null;
          }
        }),
      );
      previews.set(captureId, {
        sources: sourcePages.flatMap((source) => source ?? []),
        results: resultPages.flatMap((result) => result ?? []),
      });
      return { captureId, revision: request.revision, estimatedBytes: "1024" };
    },
    write: async (request) => {
      const capture = captures.get(request.captureId);
      if (!capture) throw new Error("Notebook capture is unavailable.");
      const record = structuredClone(capture);
      for (const result of record.workspace.results)
        if (result.snapshot) {
          result.snapshot.bytes = "1";
          result.snapshot.sha256 = "0".repeat(64);
        }
      for (const block of record.workspace.blocks) {
        block.snapshot.bytes = "1";
        block.snapshot.sha256 = "0".repeat(64);
      }
      saved.set(request.target.path, record);
      savedPreviews.set(
        request.target.path,
        structuredClone(previews.get(request.captureId) ?? { sources: [], results: [] }),
      );
      return {
        revision: capture.revision,
        workspace: record.workspace,
        target: target(request.target.path),
      };
    },
    releaseCapture: async (id) => {
      captures.delete(id);
      previews.delete(id);
    },
    open: async (_operationId, path, ownerId) => {
      const capture = saved.get(path);
      if (!capture) throw new Error("The notebook could not be found.");
      const runtime = structuredClone(capture.runtime);
      const preview = structuredClone(savedPreviews.get(path) ?? { sources: [], results: [] });
      if (ownerId) {
        const { browserMockBackend } = await import("../backend");
        for (const source of runtime.sources) {
          const imported = preview.sources.find((item) => item.sourceId === source.sourceId);
          if (!imported?.summary) continue;
          const response = await browserMockBackend.openDataFile(
            {
              requestId: `notebook-${crypto.randomUUID()}`,
              origin: "startupArg",
              paths: [imported.summary.path],
            },
            ownerId,
          );
          if (!("opened" in response) || !response.opened[0]) continue;
          const opened = response.opened[0];
          const oldDocument = source.documentId,
            oldSession = source.sessionId;
          source.documentId = opened.documentId;
          source.sessionId = opened.sessionId;
          imported.summary = opened.summary;
          imported.page = opened.initialPage;
          imported.table = null;
          for (const result of preview.results)
            if (result.status.referencedSources)
              result.status.referencedSources = result.status.referencedSources.map((item) =>
                item.documentId === oldDocument && item.sessionId === oldSession
                  ? { ...item, documentId: source.documentId, sessionId: source.sessionId }
                  : item,
              );
          for (const item of [...runtime.results, ...runtime.blocks])
            for (const binding of item.executionSources ?? [])
              if (binding.documentId === oldDocument && binding.sessionId === oldSession) {
                binding.documentId = source.documentId;
                binding.sessionId = source.sessionId;
              }
        }
        if (browserMockBackend.sqlWorkspace) {
          const { importNotebookMockResult } = await import("../sql-workspace/mock");
          for (const result of preview.results) {
            result.status = importNotebookMockResult(
              browserMockBackend.sqlWorkspace,
              result.status,
            );
            const item = runtime.results.find((item) => item.resultId === result.resultId);
            if (item) {
              item.runId = result.status.runId;
              item.runtimeResultId = result.status.resultId!;
            }
            result.summary.sessionId = result.status.resultId!;
            result.page.sessionId = result.status.resultId!;
          }
        }
      }
      return {
        stageId: `mock-stage-${++sequence}`,
        workspace: structuredClone(capture.workspace),
        runtime,
        ...preview,
        diagnostics: [],
        target: target(path),
      };
    },
    commitOpen: async () => {},
    releaseStage: async () => {},
    relink: async () => {
      throw new Error("Native source reconnection is unavailable in the browser double.");
    },
    cancel: async () => {},
    progress: async (operationId) => ({
      operationId,
      state: "running",
      stage: "write",
      completedBytes: "0",
      totalBytes: null,
      message: "Writing notebook…",
    }),
    setDirty: async () => {},
    closeWindow: async () => {},
    pendingOpen: async () => null,
    exportHtml: async () => true,
    exportJupyter: async () => true,
    computeCard: async (captureId, cardId, requestId) => {
      assertNotebookChartRequestId(requestId);
      const captured = captures.get(captureId);
      const card = captured?.workspace.state.charts
        .flatMap((sheet) => sheet.cards)
        .find((item) => item.id === cardId);
      if (!card) throw new Error("Captured chart is unavailable.");
      // Deterministic browser fixture only; real charts use the Rust capture service.
      return {
        data: {
          totalRows: 2,
          validRows: 2,
          excludedRows: 0,
          filteredRows: 0,
          sampled: false,
          groupsTruncated: false,
          points: [
            [1, 2],
            [2, 3],
          ],
          bins: [{ start: 1, end: 2, count: 2 }],
          groups: [
            {
              label: "Mock group",
              count: 2,
              value: 2,
              summary: [1, 1.25, 1.5, 1.75, 2],
              density: [
                [1, 0.5],
                [2, 0.5],
              ],
              sampleCount: 2,
              whiskers: [1, 2],
              observations: [1, 2],
            },
          ],
        },
      };
    },
  };
}
export const defaultNotebookBackend = isTauri() ? nativeNotebookBackend : createNotebookMock();
