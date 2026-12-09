import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useId,
  lazy,
  Suspense,
  type KeyboardEvent,
  type ReactNode,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChartNoAxesCombined,
  CircleCheck,
  Database,
  FileSpreadsheet,
  FileUp,
  Files,
  FolderOpen,
  LoaderCircle,
  PanelRight,
  RefreshCw,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Table2,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  createDefaultBackend,
  DataViewerError,
  type BackendAdapter,
  type CsvHeaderMode,
  type CsvParsingProfileWire,
  type CsvPreparationStatus,
  type CsvProfileMode,
  type CsvProfileResponse,
  type CsvValidationStatusWire,
  type DataPage,
  type DocumentSummaryResponse,
  type FileSummary,
  type FormatDescriptor,
  type FormatDetailsSection,
  type HealthCheckResponse,
  type QueryStatusResponse,
  type QueryTempUsage,
  type LegacyOpenedDataFile,
  type OpenDataResponse,
  type OpenDataRequest,
  type OpenedDataFile,
} from "./backend";
import {
  createDefaultDragDropAdapter,
  type DragDropAdapter,
  type FileDragDropEvent,
} from "./dragDrop";
import { CopySettingsDialog, type CopySettingsValue } from "./copy/CopySettingsDialog";
import type { CopyOptions, CopyPreset } from "./copy/model";
import { CsvProfileDialog } from "./csv-profile/CsvProfileDialog";
import {
  uiRequestToWireProfile,
  matchesCurrentGeneration,
  wirePreviewToUi,
  wireProfileToColumns,
  wireValidationToUi,
  type CsvColumnProfile,
  type CsvProfilePreview,
  type CsvProfileRequest,
  type CsvProfileValidation,
} from "./csv-profile/model";
import { AppSettingsDialog } from "./settings/AppSettingsDialog";
import {
  activeCopyOptions,
  defaultAppSettings,
  parseAppSettings,
  type AppSettings,
  type CopyLimits,
  type DisplayFormats,
} from "./settings/model";
import { VirtualDataGrid } from "./VirtualDataGrid";
import { EMPTY_QUERY_PLAN, resultKey, type QueryPlan } from "./query/model";
import { inferQueryScalarType } from "./query/scalarType";
import {
  createDocumentQueryState,
  documentQueryReducer,
  type DocumentQueryState,
  type QueryProgress,
} from "./query/state";
import type { DistinctValuesState } from "./query/ColumnFilterPopover";
import type { QueryToolbarStatus } from "./query/QueryToolbar";
import { moveId } from "./gridOrdering";
import { isInternalPointerReorderActive, usePointerReorder } from "./components/usePointerReorder";
import "./App.css";
import "./Workspaces.css";
import { RelatedWork } from "./components/RelatedWork";
import { LinkedCharts } from "./components/LinkedCharts";
import { WorkspaceFiles } from "./components/WorkspaceFiles";
import { WorkspaceReference } from "./components/WorkspaceReference";
import { SqlTabs } from "./sql-workspace/SqlTabs";
import { SqlSourceData } from "./sql-workspace/SqlSourceData";
import { SqlSourceDeck } from "./sql-workspace/SqlSourceDeck";
import type { SqlSourceIdentity } from "./sql-workspace/backend";
import type { ChartBinding, ResolvedSource } from "./chart-workspace/chartModel";
import type {
  ChartNavigationRequest,
  RelatedChart,
  SqlNavigationRequest,
} from "./workspaceNavigation";
import { createChartTransport } from "./chartTransport";
import {
  NotebookControls,
  type NotebookControlHandle,
  type NotebookControlStatus,
} from "./notebook/NotebookControls";
import { NotebookHost, type NotebookRuntimeHandle } from "./notebook/NotebookHost";
import { defaultNotebookBackend, type NotebookBackend } from "./notebook/backend";
import {
  NotebookRuntimeAdapter,
  remapGrid,
  remapPlan,
  restoreNotebookStates,
  type NotebookLiveFile,
} from "./notebook/runtimeAdapter";
import { NotebookLeaseBarrier } from "./notebook/leaseBarrier";
import { notebookChartRequestId } from "./notebook/requestId";
import { NotebookViewReview } from "./notebook/NotebookViewReview";
import { applyViewMapping, suggestViewMapping } from "./notebook/viewRelink";
import type {
  NotebookAnalysisView,
  NotebookDataState,
  NotebookGridView,
  NotebookOpenResponse,
  NotebookRelinkResponse,
  NotebookRenderedCard,
  NotebookRuntimeMap,
  NotebookWorkspace,
} from "./notebook/model";
import type { NotebookSqlRuntime, NotebookChartRuntime } from "./notebook/runtimeState";
import { MAX_CHART_BLOCK_CELLS, MAX_CHART_BLOCK_COLUMNS } from "./chart-workspace/contract";
import type {
  ChartColumn,
  ChartLiveSource,
  ChartSeed,
  ChartSelection,
  ChartSourceOption,
} from "./chart-workspace/contract";

const ChartWorkspace = lazy(() => import("./chart-workspace/ChartWorkspace"));
const fileChartId = (documentId: string) => `file:${documentId}`;
const sameFileSource = (source: SqlSourceIdentity, other: SqlSourceIdentity) =>
  source.documentId === other.documentId && source.sessionId === other.sessionId;
const chartColumns = (summary: FileSummary): ChartColumn[] =>
  summary.columns.map((column) => ({
    id: column.name,
    name: summary.columnLabels?.[column.name] ?? column.name,
    logicalType: column.valueLogicalType || column.logicalType,
  }));

const defaultBackend = createDefaultBackend();
const defaultDragDropAdapter = createDefaultDragDropAdapter();
const tabs = ["data", "schema", "metadata"] as const;
type WorkspaceTab = (typeof tabs)[number];

const tabLabels: Record<WorkspaceTab, string> = {
  data: "Data",
  schema: "Schema",
  metadata: "Metadata",
};

const emptyStateCopy: Record<WorkspaceTab, { title: string; detail: string }> = {
  data: { title: "No file open", detail: "Open a supported data file to view its data." },
  schema: { title: "No schema available", detail: "Schema details appear after a file is opened." },
  metadata: {
    title: "No metadata available",
    detail: "File details appear after a file is opened.",
  },
};

type BackendState =
  | { kind: "checking" }
  | { kind: "connected"; health: HealthCheckResponse }
  | { kind: "error"; message: string };

interface OpenFileError {
  code: string;
  message: string;
  retry: { kind: "open" } | { kind: "page"; offset: number };
}

export interface AppProps {
  notebookBackend?: NotebookBackend;
  backend?: BackendAdapter;
  dragDropAdapter?: DragDropAdapter;
}
export interface NotebookWorkspaceProps extends AppProps {
  runtimeId?: string;
  domNamespace?: string;
  runtimeActive?: boolean;
  notebookName?: string;
  notebookMenuHost?: HTMLElement | null;
  notebookSidebarMenu?: boolean;
  initialNotebookPath?: string;
  runtimeHandle?: MutableRefObject<NotebookRuntimeHandle | null>;
  onNotebookStatus?(status: NotebookControlStatus): void;
  onNewNotebook?(): void;
  onOpenNotebook?(): void;
  onCloseNotebook?(): void;
  onInitialOpenResult?(success: boolean, error?: string): void;
  subscribeAppSettings?(reader: (settings: AppSettings) => void): () => void;
}

interface DropTargetState {
  paths: string[];
}

function pathExtension(path: string): string {
  const fileName = fileNameFromPath(path);
  const dot = fileName.lastIndexOf(".");
  return dot < 0 ? "" : fileName.slice(dot + 1).toLocaleLowerCase();
}

function isSupportedDataPath(path: string, formats: readonly FormatDescriptor[]): boolean {
  const extension = pathExtension(path);
  return formats.some((format) => format.extensions.includes(extension));
}

function joinFormatNames(formats: readonly FormatDescriptor[], conjunction: "and" | "or"): string {
  const names = formats.map((format) => format.displayName);
  if (names.length === 0) return "supported data";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} ${conjunction} ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, ${conjunction} ${names[names.length - 1]}`;
}

function hasCapability(summary: FileSummary, capability: string): boolean {
  return summary.formatDescriptor?.capabilities.includes(capability) ?? false;
}

function formatDisplayName(summary: FileSummary): string {
  return summary.formatDescriptor?.displayName ?? summary.format;
}

function fileNameFromPath(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function canonicalPath(path: string): string {
  return path.replace(/\//g, "\\").replace(/\\+$/, "").toLocaleLowerCase();
}

function documentTabLabel(document: ViewerDocument, documents: ViewerDocument[]): string {
  const duplicates = documents.filter((candidate) => candidate.label === document.label);
  if (duplicates.length <= 1) return document.label;
  const parents = document.path
    .split(/[\\/]+/)
    .filter(Boolean)
    .slice(0, -1);
  const parentSuffix = (path: string, depth: number) =>
    path
      .split(/[\\/]+/)
      .filter(Boolean)
      .slice(0, -1)
      .slice(-depth)
      .join("\\");
  for (let depth = 1; depth <= parents.length; depth += 1) {
    const suffix = parentSuffix(document.path, depth);
    if (
      suffix &&
      duplicates.every(
        (candidate) => candidate === document || parentSuffix(candidate.path, depth) !== suffix,
      )
    ) {
      return `${document.label} (${suffix})`;
    }
  }
  return `${document.label} (${duplicates.indexOf(document) + 1})`;
}

function DropTarget({
  formats,
  state,
}: {
  formats: readonly FormatDescriptor[];
  state: DropTargetState;
}) {
  const unsupported =
    formats.length > 0 && state.paths.some((path) => !isSupportedDataPath(path, formats));
  const supported = state.paths.length > 0 && state.paths.length <= 32 && !unsupported;
  let title = "Drop data files";
  let detail = `Release ${joinFormatNames(formats, "or")} files to open them in tabs.`;
  let Icon = FileUp;
  if (state.paths.length > 32) {
    title = "Too many files";
    detail = "Open at most 32 files in one operation.";
    Icon = TriangleAlert;
  } else if (unsupported) {
    title = "Unsupported file type";
    detail = `Only ${joinFormatNames(formats, "and")} files can be opened.`;
    Icon = TriangleAlert;
  } else if (state.paths.length === 1) {
    title = `Open ${fileNameFromPath(state.paths[0])}`;
    detail = "Release to add this file as a tab.";
  } else if (state.paths.length > 1) {
    title = `Open ${state.paths.length} files`;
    detail = "Release to add these files as tabs in this window.";
    Icon = Files;
  }

  return (
    <div
      className={`drop-target drop-target--${supported ? "valid" : "invalid"}`}
      data-testid="drop-target"
      role="status"
      aria-live="polite"
    >
      <Icon aria-hidden="true" />
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  );
}

function toOpenFileError(
  error: unknown,
  retry: OpenFileError["retry"] = { kind: "open" },
): OpenFileError {
  if (error instanceof DataViewerError) return { code: error.code, message: error.message, retry };
  if (error instanceof Error && error.message.trim()) {
    return { code: "BackendError", message: error.message, retry };
  }
  return { code: "BackendError", message: "The file could not be opened.", retry };
}

function validateInitialPage(summary: FileSummary, page: DataPage): void {
  if (
    page.sessionId !== summary.sessionId ||
    page.offset !== 0 ||
    (summary.rowCount !== null && page.totalRows !== null && page.totalRows !== summary.rowCount)
  ) {
    throw new DataViewerError(
      "InvalidResponse",
      "The first data page does not match the opened file session and offset.",
    );
  }
}

function formatQueryToolbarStatus(state: QueryUiState): QueryToolbarStatus {
  if (state.status === "failed") {
    return {
      state: "error",
      message: state.errorCode
        ? `${state.errorCode}: ${state.error}`
        : (state.error ?? "Query failed"),
      matchCount: state.findMatchCount,
    };
  }
  if (state.status === "queued" || state.status === "running" || state.status === "cancelling") {
    const progress = state.progress;
    const message =
      state.status === "queued"
        ? "Query queued"
        : state.status === "cancelling"
          ? "Cancelling query"
          : progress?.totalRows
            ? `Scanning ${progress.rowsScanned.toLocaleString()} / ${progress.totalRows.toLocaleString()} rows`
            : `Scanning ${progress?.rowsScanned.toLocaleString() ?? 0} rows`;
    return { state: state.status, message, matchCount: state.findMatchCount };
  }
  return { state: "idle", message: "", matchCount: state.findMatchCount };
}

function BackendStatus({ state }: { state: BackendState }) {
  if (state.kind === "checking") {
    return (
      <>
        <LoaderCircle className="status-icon status-icon--loading" aria-hidden="true" />
        <span>Connecting to backend</span>
      </>
    );
  }
  if (state.kind === "error") {
    return (
      <>
        <TriangleAlert className="status-icon status-icon--error" aria-hidden="true" />
        <span className="status-message" title={state.message}>
          Backend unavailable: {state.message}
        </span>
      </>
    );
  }
  return (
    <>
      <CircleCheck className="status-icon status-icon--success" aria-hidden="true" />
      <span>Backend connected</span>
      <span className="status-version">v{state.health.appVersion}</span>
    </>
  );
}

function EmptyState({ formats, tab }: { formats: readonly FormatDescriptor[]; tab: WorkspaceTab }) {
  const titleId = useId();
  const content =
    tab === "data" && formats.length > 0
      ? {
          title: emptyStateCopy.data.title,
          detail: `Open a ${joinFormatNames(formats, "or")} file to view its data.`,
        }
      : emptyStateCopy[tab];
  return (
    <section className="empty-state" aria-labelledby={titleId}>
      <FileSpreadsheet className="empty-state__icon" aria-hidden="true" />
      <h2 id={titleId}>{content.title}</h2>
      <p>{content.detail}</p>
    </section>
  );
}

interface DataViewProps {
  notebookView?: NotebookGridView;
  onNotebookViewChange?(view: NotebookGridView): void;
  columnValuesBackend?: BackendAdapter;
  active?: boolean;
  cancelDataBoundaryNavigation: BackendAdapter["cancelDataBoundaryNavigation"];
  copyLimits: CopyLimits;
  copyOptions: CopyOptions;
  displayFormats: DisplayFormats;
  copyPresetError: string | null;
  copyPresetSaving: boolean;
  isLoading: boolean;
  isCancelling: boolean;
  onCancel(): void;
  onOpenCopySettings(): void;
  onChartSelection?(selection: ChartSelection, fileRowCount: number | null): void;
  onCopyPresetChange(preset: CopyPreset): void;
  onPageChange(offset: number): void;
  onReadError(error: unknown, offset: number): void;
  onCancelQuery(): void;
  onFindMatch(direction: "next" | "previous"): void;
  onOpenDistinctValues(columnId: string): void;
  onRetryQuery(): void;
  onQueryPlanChange(plan: QueryPlan): void;
  page: DataPage;
  queryState: QueryUiState | null;
  distinctValuesForColumn(columnId: string): DistinctValuesState | undefined;
  documentId: string;
  findDataBoundary: BackendAdapter["findDataBoundary"];
  startCopy: BackendAdapter["startCopy"];
  getCopyStatus: BackendAdapter["getCopyStatus"];
  cancelCopy: BackendAdapter["cancelCopy"];
  getCopyHistory: BackendAdapter["getCopyHistory"];
  csvPreparation: CsvPreparationUiState | null;
  onCancelCsvPreparation(): void;
  onRetryCsvPreparation(): void;
  onDismissCsvPreparation(): void;
  readPage(request: Parameters<BackendAdapter["readPage"]>[0]): Promise<DataPage>;
  readCellValue: BackendAdapter["readCellValue"];
  summary: FileSummary;
}

// Kept beside DataView so the gate predicate and its rendered boundary cannot drift.
// eslint-disable-next-line react-refresh/only-export-components
export function isCsvDataInteractionBlocked(
  documentId: string,
  summary: Pick<FileSummary, "format" | "sessionId">,
  csvPreparation: CsvPreparationUiState | null,
): boolean {
  return Boolean(
    summary.format === "csv" &&
    csvPreparation?.documentId === documentId &&
    csvPreparation.sessionId === summary.sessionId &&
    csvPreparation.status?.state === "preparing",
  );
}

function DataView({
  notebookView,
  onNotebookViewChange,
  active = true,
  cancelDataBoundaryNavigation,
  copyLimits,
  copyOptions,
  columnValuesBackend,
  displayFormats,
  copyPresetError,
  copyPresetSaving,
  isCancelling,
  isLoading,
  onCancel,
  onOpenCopySettings,
  onChartSelection,
  onCopyPresetChange,
  onPageChange,
  onReadError,
  onCancelQuery,
  onFindMatch,
  onOpenDistinctValues,
  onRetryQuery,
  onQueryPlanChange,
  page,
  queryState,
  distinctValuesForColumn,
  documentId,
  findDataBoundary,
  startCopy,
  getCopyStatus,
  cancelCopy,
  getCopyHistory,
  csvPreparation,
  onCancelCsvPreparation,
  onRetryCsvPreparation,
  onDismissCsvPreparation,
  readPage,
  readCellValue,
  summary,
}: DataViewProps) {
  const interactionSurfaceRef = useRef<HTMLDivElement>(null);
  const cancelPreparationRef = useRef<HTMLButtonElement>(null);
  const invalidValues = page.rows.flat().filter((value) => value.state === "invalid");
  const interactionBlocked = isCsvDataInteractionBlocked(documentId, summary, csvPreparation);
  const visibleCsvPreparation =
    csvPreparation &&
    !csvPreparation.dismissed &&
    (csvPreparation.status?.state === "preparing" ||
      csvPreparation.status?.state === "failed" ||
      csvPreparation.status?.state === "cancelled" ||
      csvPreparation.requestError)
      ? csvPreparation
      : null;
  const restoredRowCount =
    csvPreparation?.status?.state === "ready" &&
    csvPreparation.status.totalRows !== null &&
    csvPreparation.status.totalRows >= page.offset + page.rows.length
      ? csvPreparation.status.totalRows
      : null;
  const displayedSummary =
    restoredRowCount !== null && summary.rowCountStatus.state === "calculating"
      ? {
          ...summary,
          rowCount: restoredRowCount,
          rowCountStatus: {
            ...summary.rowCountStatus,
            state: "complete" as const,
            rowsScanned: restoredRowCount,
          },
        }
      : summary;
  const displayedPage =
    restoredRowCount !== null && page.totalRows === null
      ? {
          ...page,
          totalRows: restoredRowCount,
          hasMore: page.offset + page.rows.length < restoredRowCount,
        }
      : page;
  const preparationOwnsRowCount =
    summary.format === "csv" &&
    (csvPreparation === null ||
      csvPreparation.action === "starting" ||
      csvPreparation.status === null ||
      csvPreparation.status.state === "preparing" ||
      csvPreparation.status.state === "ready" ||
      !csvPreparation.dismissed);
  const showRowCountNotice =
    displayedSummary.rowCountStatus.state === "calculating" && !preparationOwnsRowCount;
  const hasNotices = showRowCountNotice || invalidValues.length > 0;
  useEffect(() => {
    if (!active || !interactionBlocked) return;
    const focused = document.activeElement;
    const focusIsOnAllowedChrome =
      focused instanceof Element &&
      Boolean(
        focused.closest(
          ".app-toolbar, .document-tabs, .workspace-tabs, .csv-preparation, [aria-modal='true']",
        ),
      );
    if (!focusIsOnAllowedChrome) cancelPreparationRef.current?.focus();
  }, [active, interactionBlocked]);

  const blockInteractionEvent = (event: { preventDefault(): void; stopPropagation(): void }) => {
    if (!interactionBlocked) return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className={`data-view${hasNotices ? " data-view--notices" : ""}`}>
      {hasNotices && (
        <div className="data-view__notices">
          {showRowCountNotice && (
            <div className="csv-progress" role="status" aria-live="polite">
              <LoaderCircle aria-hidden="true" />
              <div>
                <strong>Calculating CSV row count</strong>
                <span>
                  {formatBytes(displayedSummary.rowCountStatus.bytesScanned)} of{" "}
                  {formatBytes(displayedSummary.rowCountStatus.totalBytes)} scanned
                </span>
              </div>
              <progress
                aria-label="CSV scan progress"
                max={displayedSummary.rowCountStatus.totalBytes || 1}
                value={displayedSummary.rowCountStatus.bytesScanned}
              />
              <button disabled={isCancelling} onClick={onCancel} type="button">
                <X aria-hidden="true" />
                <span>{isCancelling ? "Cancelling..." : "Cancel scan"}</span>
              </button>
            </div>
          )}
          {invalidValues.length > 0 && (
            <div className="data-quality-strip" role="status">
              <TriangleAlert aria-hidden="true" />
              <span>
                {invalidValues.length.toLocaleString()} invalid value
                {invalidValues.length === 1 ? "" : "s"} shown as original text.
              </span>
              {invalidValues[0].diagnostic && (
                <span title={invalidValues[0].diagnostic.message}>
                  {invalidValues[0].diagnostic.message}
                </span>
              )}
            </div>
          )}
        </div>
      )}
      {visibleCsvPreparation && (
        <div
          className={`csv-preparation csv-preparation--${visibleCsvPreparation.status?.state ?? "failed"}`}
          role={
            visibleCsvPreparation.status?.state === "failed" || visibleCsvPreparation.requestError
              ? "alert"
              : "status"
          }
        >
          {visibleCsvPreparation.status?.state === "preparing" && (
            <LoaderCircle aria-hidden="true" />
          )}
          <div className="csv-preparation__body">
            <div className="csv-preparation__summary">
              <strong>
                {visibleCsvPreparation.status?.state === "preparing"
                  ? "Preparing CSV for fast queries"
                  : visibleCsvPreparation.status?.state === "cancelled"
                    ? "CSV preparation cancelled"
                    : "CSV preparation failed"}
              </strong>
              {visibleCsvPreparation.status?.state === "preparing" ? (
                <span>
                  {visibleCsvPreparation.status.rowsScanned.toLocaleString()}
                  {visibleCsvPreparation.status.totalRows === null
                    ? " rows"
                    : ` / ${visibleCsvPreparation.status.totalRows.toLocaleString()} rows`}
                  {` · ${formatBytes(visibleCsvPreparation.status.sourceReadBytes)} of ${formatBytes(visibleCsvPreparation.status.totalBytes)} · ${(visibleCsvPreparation.status.elapsedMs / 1_000).toFixed(1)}s`}
                </span>
              ) : (
                <span>
                  {visibleCsvPreparation.requestError ??
                    (visibleCsvPreparation.status?.error
                      ? `${visibleCsvPreparation.status.error.code}: ${visibleCsvPreparation.status.error.message}`
                      : null) ??
                    "The preparation task did not complete."}
                </span>
              )}
            </div>
            {visibleCsvPreparation.status?.state === "preparing" && (
              <progress
                aria-label="CSV preparation progress"
                max={visibleCsvPreparation.status.totalBytes || 1}
                value={Math.min(
                  visibleCsvPreparation.status.sourceReadBytes,
                  visibleCsvPreparation.status.totalBytes || 1,
                )}
              />
            )}
          </div>
          {visibleCsvPreparation.status?.state === "preparing" ? (
            <button
              disabled={visibleCsvPreparation.action === "cancelling"}
              onClick={onCancelCsvPreparation}
              ref={cancelPreparationRef}
              type="button"
            >
              {visibleCsvPreparation.action === "cancelling" ? "Cancelling..." : "Cancel"}
            </button>
          ) : (
            <div className="csv-preparation__actions">
              <button
                disabled={visibleCsvPreparation.action === "starting"}
                onClick={onRetryCsvPreparation}
                type="button"
              >
                {visibleCsvPreparation.action === "starting" ? "Retrying..." : "Retry"}
              </button>
              <button onClick={onDismissCsvPreparation} type="button">
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}
      <div className="csv-data-interaction-region">
        <div
          aria-disabled={interactionBlocked}
          className="csv-data-interaction-surface"
          data-testid="csv-data-interaction-surface"
          inert={interactionBlocked}
          onChangeCapture={blockInteractionEvent}
          onClickCapture={blockInteractionEvent}
          onContextMenuCapture={blockInteractionEvent}
          onInputCapture={blockInteractionEvent}
          onKeyDownCapture={blockInteractionEvent}
          onPointerDownCapture={blockInteractionEvent}
          onWheelCapture={blockInteractionEvent}
          ref={interactionSurfaceRef}
        >
          <VirtualDataGrid
            notebookView={notebookView}
            onNotebookViewChange={onNotebookViewChange}
            columnValuesBackend={columnValuesBackend}
            active={active && !interactionBlocked}
            cancelDataBoundaryNavigation={cancelDataBoundaryNavigation}
            copyLimits={copyLimits}
            copyOptions={copyOptions}
            displayFormats={displayFormats}
            copyPresetError={copyPresetError}
            copyPresetSaving={copyPresetSaving}
            distinctValuesForColumn={queryState ? distinctValuesForColumn : undefined}
            documentId={documentId}
            findDataBoundary={findDataBoundary}
            startCopy={startCopy}
            getCopyStatus={getCopyStatus}
            cancelCopyOperation={cancelCopy}
            getCopyHistory={getCopyHistory}
            findTarget={queryState?.findTarget ?? undefined}
            isLoading={isLoading}
            logicalColumnNames={queryState?.queryId ? queryState.resultColumns : undefined}
            onCancelQuery={queryState ? onCancelQuery : undefined}
            onFindNext={queryState ? () => onFindMatch("next") : undefined}
            onFindPrevious={queryState ? () => onFindMatch("previous") : undefined}
            onOpenDistinctValues={queryState ? onOpenDistinctValues : undefined}
            onRetryQuery={queryState ? onRetryQuery : undefined}
            onPageChange={onPageChange}
            onCopyPresetChange={onCopyPresetChange}
            onChartSelection={
              onChartSelection
                ? (selection) => onChartSelection(selection, displayedSummary.rowCount)
                : undefined
            }
            showChartSelectionAction
            onOpenCopySettings={onOpenCopySettings}
            onQueryPlanChange={queryState ? onQueryPlanChange : undefined}
            onReadError={onReadError}
            page={displayedPage}
            queryActive={Boolean(queryState?.queryId)}
            queryId={queryState?.queryId ?? undefined}
            queryPlan={queryState?.draftPlan}
            queryStatus={queryState ? formatQueryToolbarStatus(queryState) : undefined}
            readPage={readPage}
            readCellValue={(row, columnId) =>
              readCellValue({
                documentId,
                sessionId: summary.sessionId,
                ...(queryState?.queryId ? { queryId: queryState.queryId } : {}),
                row,
                columnId,
              })
            }
            resultKey={queryState ? resultKey(queryState.sessionId, queryState.queryId) : undefined}
            summary={displayedSummary}
          />
        </div>
        {interactionBlocked && (
          <div
            aria-hidden="true"
            className="csv-preparation-blocker"
            data-testid="csv-preparation-blocker"
          >
            <LoaderCircle aria-hidden="true" />
            <strong>Preparing CSV data</strong>
            <span>Data tools will be available when preparation finishes.</span>
          </div>
        )}
      </div>
    </div>
  );
}

function SchemaView({ summary }: { summary: FileSummary }) {
  return (
    <div className="detail-view">
      <header className="detail-heading">
        <h2>Schema</h2>
        <p>{summary.columnCount.toLocaleString()} columns</p>
      </header>
      <div className="detail-table-scroll">
        <table aria-label="File schema" className="detail-table">
          <thead>
            <tr>
              <th scope="col">Column</th>
              <th scope="col">Logical type</th>
              <th scope="col">Physical type</th>
              <th scope="col">Nullable</th>
            </tr>
          </thead>
          <tbody>
            {summary.columns.map((column) => (
              <tr key={column.name}>
                <th scope="row" title={summary.columnLabels?.[column.name] ?? column.name}>
                  {summary.columnLabels?.[column.name] ?? column.name}
                </th>
                <td>{column.logicalType}</td>
                <td>{column.physicalType}</td>
                <td>
                  <span
                    className={`nullable-label nullable-label--${column.nullable ? "yes" : "no"}`}
                  >
                    {column.nullable ? "Yes" : "No"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MetadataItem({
  label,
  children,
  title,
}: {
  label: string;
  children: ReactNode;
  title?: string;
}) {
  return (
    <div className="metadata-item">
      <dt>{label}</dt>
      <dd title={title}>{children}</dd>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1_024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(1)} KB`;
  if (bytes < 1_073_741_824) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  return `${(bytes / 1_073_741_824).toFixed(1)} GB`;
}

function GenericFormatDetails({ sections }: { sections: readonly FormatDetailsSection[] }) {
  const id = useId();
  return (
    <>
      {sections.map((section) => (
        <section
          aria-labelledby={`${id}-format-details-${section.id}`}
          className="format-details"
          key={section.id}
        >
          <div className="row-groups__heading">
            <h3 id={`${id}-format-details-${section.id}`}>{section.title}</h3>
            {section.kind === "table" && section.truncated && <span>Preview truncated</span>}
          </div>
          {section.kind === "keyValue" ? (
            <dl className="metadata-grid format-details__grid">
              {section.entries.map((entry, index) => (
                <MetadataItem
                  key={`${entry.label}-${index}`}
                  label={entry.label}
                  title={entry.value}
                >
                  {entry.value}
                </MetadataItem>
              ))}
            </dl>
          ) : (
            <div className="row-groups__scroll">
              <table aria-label={section.title} className="detail-table format-details__table">
                <thead>
                  <tr>
                    {section.columns.map((column) => (
                      <th key={column} scope="col">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {section.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, columnIndex) =>
                        columnIndex === 0 ? (
                          <th key={columnIndex} scope="row" title={cell}>
                            {cell}
                          </th>
                        ) : (
                          <td key={columnIndex} title={cell}>
                            {cell}
                          </td>
                        ),
                      )}
                    </tr>
                  ))}
                  {section.rows.length === 0 && (
                    <tr>
                      <td
                        className="row-groups__empty"
                        colSpan={Math.max(1, section.columns.length)}
                      >
                        No details
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </>
  );
}

function MetadataView({
  isConfiguring,
  onHeaderModeChange,
  summary,
}: {
  isConfiguring: boolean;
  onHeaderModeChange(mode: CsvHeaderMode): void;
  summary: FileSummary;
}) {
  const metadataId = useId();
  const csv = summary.csvMetadata;
  const showRowGroups = hasCapability(summary, "rowGroups");
  const genericSections = (summary.formatDetails ?? []).filter(
    (section) =>
      !(section.id === "csv-parsing" && csv) &&
      !(section.id === "parquet-row-groups" && showRowGroups),
  );
  return (
    <div className="detail-view metadata-view">
      <header className="detail-heading">
        <h2>Metadata</h2>
        <p>File and {formatDisplayName(summary)} details</p>
      </header>
      <div className="metadata-content">
        <dl className="metadata-grid">
          <MetadataItem label="File name" title={summary.fileName}>
            {summary.fileName}
          </MetadataItem>
          <MetadataItem label="Path" title={summary.path}>
            {summary.path}
          </MetadataItem>
          <MetadataItem label="Format">{formatDisplayName(summary)}</MetadataItem>
          <MetadataItem label="File size">{formatBytes(summary.fileSize)}</MetadataItem>
          <MetadataItem label="Rows">
            {summary.rowCount === null ? "Calculating..." : summary.rowCount.toLocaleString()}
          </MetadataItem>
          <MetadataItem label="Columns">{summary.columnCount.toLocaleString()}</MetadataItem>
          {showRowGroups && (
            <MetadataItem label="Row groups">{summary.rowGroupCount.toLocaleString()}</MetadataItem>
          )}
        </dl>
        {csv && (
          <section className="csv-metadata" aria-labelledby={`${metadataId}-csv-metadata-heading`}>
            <div className="row-groups__heading">
              <h3 id={`${metadataId}-csv-metadata-heading`}>CSV parsing</h3>
              <span>{summary.rowCountStatus.state}</span>
            </div>
            <dl className="metadata-grid csv-metadata__grid">
              <MetadataItem label="Delimiter">Comma (,)</MetadataItem>
              <MetadataItem label="Encoding">{csv.encoding}</MetadataItem>
              <MetadataItem label="Header suggestion">
                {csv.suggestedHeader === null
                  ? "Undetermined"
                  : csv.suggestedHeader
                    ? "Header likely"
                    : "No header likely"}
              </MetadataItem>
              <MetadataItem label="Header used">{csv.headerUsed ? "Yes" : "No"}</MetadataItem>
              <MetadataItem label="Rows scanned">
                {summary.rowCountStatus.rowsScanned.toLocaleString()}
              </MetadataItem>
              <MetadataItem label="Structure issues">
                {csv.structureIssueCount.toLocaleString()}
              </MetadataItem>
              <MetadataItem label="Raw headers">
                {csv.rawHeaderCount.toLocaleString()}
                {csv.rawHeadersTruncated ? " (preview truncated)" : ""}
              </MetadataItem>
              <MetadataItem label="Header issues">
                {csv.headerIssueCount.toLocaleString()}
              </MetadataItem>
            </dl>
            <fieldset className="header-mode" disabled={isConfiguring}>
              <legend>Header mode</legend>
              <div className="segmented-control">
                {(["auto", "present", "absent"] as const).map((mode) => (
                  <button
                    aria-pressed={csv.headerMode === mode}
                    key={mode}
                    onClick={() => onHeaderModeChange(mode)}
                    type="button"
                  >
                    {mode === "auto" ? "Auto" : mode === "present" ? "Present" : "Absent"}
                  </button>
                ))}
              </div>
              {isConfiguring && (
                <span className="header-mode__pending" role="status">
                  <LoaderCircle aria-hidden="true" /> Updating header mode
                </span>
              )}
            </fieldset>
            {csv.structureIssues.length > 0 && (
              <table aria-label="CSV structure issues" className="detail-table structure-table">
                <thead>
                  <tr>
                    <th scope="col">Record</th>
                    <th scope="col">Expected</th>
                    <th scope="col">Actual</th>
                  </tr>
                </thead>
                <tbody>
                  {csv.structureIssues.map((issue, index) => (
                    <tr key={`${issue.row}-${index}`}>
                      <th scope="row">{issue.row.toLocaleString()}</th>
                      <td>{issue.expectedColumns.toLocaleString()}</td>
                      <td>{issue.actualColumns.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {csv.headerIssues.length > 0 && (
              <table aria-label="CSV header issues" className="detail-table structure-table">
                <thead>
                  <tr>
                    <th scope="col">Column</th>
                    <th scope="col">Raw header</th>
                    <th scope="col">Resolved header</th>
                    <th scope="col">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {csv.headerIssues.map((issue) => (
                    <tr key={`${issue.columnIndex}-${issue.resolvedName}`}>
                      <th scope="row">{issue.columnIndex + 1}</th>
                      <td title={issue.rawName}>{issue.rawName || "(blank)"}</td>
                      <td title={issue.resolvedName}>{issue.resolvedName}</td>
                      <td>{issue.reason === "blank" ? "Blank" : "Duplicate"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}
        {showRowGroups && (
          <section className="row-groups" aria-labelledby={`${metadataId}-row-groups-heading`}>
            <div className="row-groups__heading">
              <h3 id={`${metadataId}-row-groups-heading`}>Row groups</h3>
              <span>{summary.rowGroupCount.toLocaleString()} groups</span>
            </div>
            <div className="row-groups__scroll">
              <table aria-label="Parquet row groups" className="detail-table row-groups__table">
                <thead>
                  <tr>
                    <th scope="col">Group</th>
                    <th scope="col">Rows</th>
                    <th scope="col">Compressed</th>
                    <th scope="col">Uncompressed</th>
                    <th scope="col">Compression</th>
                    <th scope="col">Statistics</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.rowGroups.map((rowGroup) => (
                    <tr key={rowGroup.index}>
                      <th scope="row">{rowGroup.index + 1}</th>
                      <td>{rowGroup.rowCount.toLocaleString()}</td>
                      <td>{formatBytes(rowGroup.compressedSize)}</td>
                      <td>{formatBytes(rowGroup.totalByteSize)}</td>
                      <td title={rowGroup.compression.join(", ")}>
                        {rowGroup.compression.join(", ") || "None"}
                      </td>
                      <td>
                        {rowGroup.statisticsColumnCount.toLocaleString()} /{" "}
                        {summary.columnCount.toLocaleString()} columns
                      </td>
                    </tr>
                  ))}
                  {summary.rowGroups.length === 0 && (
                    <tr>
                      <td className="row-groups__empty" colSpan={6}>
                        No row groups
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <GenericFormatDetails sections={genericSections} />
      </div>
    </div>
  );
}

function PageStatus({ page }: { page: DataPage }) {
  if (page.totalRows === 0) return <span className="page-status">No rows</span>;
  if (page.rows.length === 0) {
    return <span className="page-status">No rows at offset {page.offset.toLocaleString()}</span>;
  }

  if (page.totalRows === null) {
    return (
      <span className="page-status">
        Showing rows {page.offset + 1}-{page.offset + page.rows.length}; total calculating
      </span>
    );
  }
  return (
    <span className="page-status">
      Showing rows {page.offset + 1}-{page.offset + page.rows.length} of{" "}
      {page.totalRows.toLocaleString()}
    </span>
  );
}

type DocumentStatus = "loading" | "ready" | "error";

interface ViewerDocument {
  id: string;
  openRequestId: string | null;
  documentId: string | null;
  sessionId: string | null;
  path: string;
  label: string;
  status: DocumentStatus;
  summary: FileSummary | null;
  page: DataPage | null;
  activeTab: WorkspaceTab;
  isPageLoading: boolean;
  isConfiguringCsv: boolean;
  isCancellingCsv: boolean;
  error: OpenFileError | null;
}

interface CsvProfileUiState {
  identity: { documentId: string; sessionId: string };
  wireProfile: CsvParsingProfileWire;
  columns: readonly CsvColumnProfile[];
  preview: CsvProfilePreview | null;
  validation: CsvProfileValidation | null;
  validationWire: CsvValidationStatusWire | null;
  isApplying: boolean;
  error: string | null;
  structuralError: string | null;
}

interface QueryDistinctState {
  values: { value: string; count: number | null }[];
  search: string;
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  requestId: number;
}

interface QueryUiState extends DocumentQueryState {
  pendingQueryId: string | null;
  errorCode: string | null;
  resultColumns: string[];
  findMatchCount: number | null;
  findTarget: { row: number; columnId: string; matchIndex: number; key: string } | null;
  distinct: Record<string, QueryDistinctState>;
}

interface CsvPreparationUiState {
  documentId: string;
  sessionId: string;
  status: CsvPreparationStatus | null;
  action: "starting" | "cancelling" | null;
  requestError: string | null;
  dismissed: boolean;
}

function createQueryUiState(documentId: string, sessionId: string): QueryUiState {
  return {
    ...createDocumentQueryState(documentId, sessionId),
    pendingQueryId: null,
    errorCode: null,
    resultColumns: [],
    findMatchCount: null,
    findTarget: null,
    distinct: {},
  };
}

function queryPageProjection(primary: readonly string[], fallback: readonly string[]): string[] {
  const requested = primary.length > 0 ? primary : fallback;
  const unique = [...new Set(requested.filter((column) => column.length > 0))];
  if (unique.length === 0) {
    throw new Error("The query result does not contain a readable column.");
  }
  return unique.slice(0, 64);
}

function compatibleQueryPlan(
  plan: QueryPlan,
  summary: FileSummary,
): { plan: QueryPlan; adjustmentReason: string | null } {
  const columnTypes = new Map(
    summary.columns.map((column) => [column.name, inferQueryScalarType(summary, column.name)]),
  );
  const removed: string[] = [];
  const filters = plan.filters.filter((filter) => {
    const compatible = columnTypes.get(filter.columnId) === filter.scalarType;
    if (!compatible) removed.push(`filter on ${filter.columnId}`);
    return compatible;
  });
  const sort = plan.sort.filter((entry) => {
    const compatible = columnTypes.has(entry.columnId);
    if (!compatible) removed.push(`sort on ${entry.columnId}`);
    return compatible;
  });
  const projection = plan.projection.filter((columnId) => {
    const compatible = columnTypes.has(columnId);
    if (!compatible) removed.push(`projection ${columnId}`);
    return compatible;
  });
  let search = plan.search;
  if (search) {
    const targetColumnIds = search.targetColumnIds.filter(
      (columnId) => columnTypes.has(columnId) && columnTypes.get(columnId) !== "other",
    );
    const removedTargets = search.targetColumnIds.filter(
      (columnId) => !targetColumnIds.includes(columnId),
    );
    removed.push(...removedTargets.map((columnId) => `search target ${columnId}`));
    if (search.targetColumnIds.length > 0 && targetColumnIds.length === 0) {
      search = null;
    } else if (
      search.targetColumnIds.length === 0 &&
      ![...columnTypes.values()].some((type) => type !== "other")
    ) {
      removed.push("search across all columns");
      search = null;
    } else {
      search = { ...search, targetColumnIds };
    }
  }
  return {
    plan: { filters, search, sort, projection },
    adjustmentReason:
      removed.length > 0
        ? `Removed incompatible query conditions after the CSV profile changed: ${removed.join(", ")}.`
        : null,
  };
}

function queryPlanHasWork(plan: QueryPlan): boolean {
  return Boolean(
    plan.filters.length > 0 ||
    plan.search?.text.trim() ||
    plan.sort.length > 0 ||
    plan.projection.length > 0,
  );
}

function replaceQueryUiSession(
  state: QueryUiState | undefined,
  documentId: string,
  sessionId: string,
  compatiblePlan: QueryPlan,
): QueryUiState {
  const current = state ?? createQueryUiState(documentId, sessionId);
  const replaced = documentQueryReducer(current, {
    type: "replaceSession",
    sessionId,
    compatiblePlan,
  });
  return { ...createQueryUiState(documentId, sessionId), ...replaced };
}

function normalizedOpenResponse(value: OpenDataResponse | LegacyOpenedDataFile): OpenDataResponse {
  if ("opened" in value) return value;
  const documentId = `legacy-${value.summary.sessionId}`;
  return {
    requestId: value.requestId,
    origin: value.origin,
    opened: [
      {
        itemIndex: 0,
        path: value.summary.path,
        disposition: "opened",
        documentId,
        sessionId: value.summary.sessionId,
        summary: value.summary,
        initialPage: value.initialPage,
      },
    ],
    failures: [],
    activeDocumentId: documentId,
  };
}

function normalizedSummaryResponse(
  value: DocumentSummaryResponse | FileSummary,
  documentId: string,
): DocumentSummaryResponse {
  return "summary" in value ? value : { documentId, sessionId: value.sessionId, summary: value };
}

function notebookBackendOverlay<T extends object>(source: T, overrides: Partial<T>): T {
  // Preserve live adapter delegation for instrumentation and generation-specific
  // behavior instead of copying every method reference at mount time.
  return Object.assign(Object.create(source) as T, overrides);
}

export function NotebookWorkspace({
  backend: rawBackend = defaultBackend,
  dragDropAdapter = defaultDragDropAdapter,
  notebookBackend = defaultNotebookBackend,
  runtimeId = "standalone",
  domNamespace = "",
  runtimeActive = true,
  notebookName,
  notebookMenuHost,
  notebookSidebarMenu,
  initialNotebookPath,
  runtimeHandle,
  onNotebookStatus,
  onNewNotebook,
  onOpenNotebook,
  onCloseNotebook,
  onInitialOpenResult,
  subscribeAppSettings,
}: NotebookWorkspaceProps) {
  const domId = useCallback(
    (id: string) => (domNamespace ? `${domNamespace}-${id}` : id),
    [domNamespace],
  );
  const notebookControls = useRef<NotebookControlHandle | null>(null);
  const runtimeDisposed = useRef(false);
  const runtimeRoot = useRef<HTMLDivElement>(null);
  const activeOpenRequests = useRef(new Set<string>());
  const [notebookLeaseBarrier] = useState(() => new NotebookLeaseBarrier());
  const notebookCsvSources = useRef(new Set<string>());
  const notebookCsvProfiles = useRef(new Map<string, CsvParsingProfileWire>());
  const notebookCsvPending = useRef(new Map<string, Promise<CsvProfileResponse>>());
  const notebookProfileReader = useRef<
    (documentId: string, sessionId: string) => Promise<CsvProfileResponse>
  >(async () => {
    throw new Error("CSV profile reader is not ready.");
  });
  const notebookFetchProfile = useRef<(documentId: string, sessionId: string) => Promise<void>>(
    async () => {},
  );
  const backend = useMemo<BackendAdapter>(
    () =>
      notebookBackendOverlay(rawBackend, {
        getCsvProfile: (documentId, sessionId) =>
          notebookProfileReader.current(documentId, sessionId),
        closeDataFile: async (documentId, sessionId) => {
          await notebookFetchProfile.current(documentId, sessionId).catch(() => {});
          await notebookLeaseBarrier.wait();
          await rawBackend.closeDataFile(documentId, sessionId);
        },
        configureCsv: async (documentId, sessionId, headerMode) => {
          await notebookFetchProfile.current(documentId, sessionId).catch(() => {});
          await notebookLeaseBarrier.wait();
          return rawBackend.configureCsv(documentId, sessionId, headerMode);
        },
        applyCsvProfile: async (request) => {
          await notebookFetchProfile.current(request.documentId, request.sessionId).catch(() => {});
          await notebookLeaseBarrier.wait();
          return rawBackend.applyCsvProfile(request);
        },
        sqlWorkspace: rawBackend.sqlWorkspace
          ? notebookBackendOverlay(rawBackend.sqlWorkspace, {
              releaseResult: async (runId, resultId) => {
                await notebookLeaseBarrier.wait();
                await rawBackend.sqlWorkspace!.releaseResult(runId, resultId);
              },
            })
          : undefined,
      }),
    [rawBackend, notebookLeaseBarrier],
  );
  const [notebookEpoch, setNotebookEpoch] = useState(0);
  const [notebookDiagnosticsHost, setNotebookDiagnosticsHost] = useState<HTMLDivElement | null>(
    null,
  );
  const [notebookRevision, setNotebookRevision] = useState(0);
  const notebookChanged = useCallback(() => {
    if (!runtimeDisposed.current) setNotebookRevision((value) => value + 1);
  }, []);
  const notebookAdapter = useRef<NotebookRuntimeAdapter | null>(null);
  if (!notebookAdapter.current) notebookAdapter.current = new NotebookRuntimeAdapter();
  const notebookSql = useRef<{
    capture(): NotebookSqlRuntime;
    pruneHistory?(ids: ReadonlySet<string>): void;
    retire?(): void;
    resume?(): void;
  } | null>(null);
  const notebookCharts = useRef<{
    capture(): NotebookChartRuntime;
    retire?(): void;
    resume?(): void;
    dispose?(): Promise<void>;
  } | null>(null);
  const [notebookInitial, setNotebookInitial] = useState<ReturnType<
    typeof restoreNotebookStates
  > | null>(null);
  const [notebookViewReview, setNotebookViewReview] = useState<string | null>(null);
  const [notebookDataEpochs, setNotebookDataEpochs] = useState<Record<string, number>>({});
  const notebookGridViews = useRef<Record<string, NotebookGridView>>({});
  const notebookUnresolvedViews = useRef<
    Record<string, NonNullable<NotebookDataState["unresolvedView"]>>
  >({});
  const [notebookReferenceFiles, setNotebookReferenceFiles] = useState<ViewerDocument[]>([]);
  const notebookReferenceFilesRef = useRef<ViewerDocument[]>([]);
  const notebookDataDrafts = useRef(new Map<string, QueryPlan>());
  const notebookExportTasks = useRef(new Map<string, Set<string>>());
  const notebookExportCancelled = useRef(new Set<string>());
  const [surface, setSurface] = useState<"files" | "sql" | "charts">("files");
  const sqlWorkspaceActive = runtimeActive && surface === "sql";
  const chartActive = runtimeActive && surface === "charts";
  const nonFileWorkspace = surface !== "files";
  const [chartsOpened, setChartsOpened] = useState(false);
  const [sqlChartSources, setSqlChartSources] = useState<ChartSourceOption[]>([]);
  const [sqlNavigation, setSqlNavigation] = useState<SqlNavigationRequest | null>(null);
  const [chartNavigation, setChartNavigation] = useState<ChartNavigationRequest | null>(null);
  const [canAddSqlTab, setCanAddSqlTab] = useState(true);
  const [relatedCharts, setRelatedCharts] = useState<RelatedChart[]>([]);
  const [relatedWorkOpen, setRelatedWorkOpen] = useState(true);
  const [filePickerOpen, setFilePickerOpen] = useState(false);
  const workspaceNavigationSequence = useRef(0);
  const [chartSeed, setChartSeedState] = useState<ChartSeed | null>(null);
  const chartSeedRef = useRef(chartSeed);
  const setChartSeed = useCallback((next: ChartSeed | null) => {
    chartSeedRef.current = next;
    setChartSeedState(next);
  }, []);
  const [chartCaptureStatus, setChartCaptureStatus] = useState<{
    busy: boolean;
    message: string;
  } | null>(null);
  const capturingChart = useRef<{
    id: string;
    cancelled: boolean;
    source?: ChartLiveSource;
  } | null>(null);
  const chartSequence = useRef(0);
  const chartTransport = useMemo(() => {
    const transport = createChartTransport(backend);
    return {
      ...transport,
      releaseBlock: async (id: string) => {
        await notebookLeaseBarrier.wait();
        await transport.releaseBlock(id);
      },
      releaseResult: async (source: Parameters<typeof transport.releaseResult>[0]) => {
        await notebookLeaseBarrier.wait();
        await transport.releaseResult(source);
      },
    };
  }, [backend, notebookLeaseBarrier]);
  const [backendState, setBackendState] = useState<BackendState>({ kind: "checking" });
  const [formatCatalog, setFormatCatalog] = useState<FormatDescriptor[]>([]);
  const [emptyActiveTab, setEmptyActiveTab] = useState<WorkspaceTab>("data");
  const [documents, setDocumentsState] = useState<ViewerDocument[]>([]);
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [openingCount, setOpeningCount] = useState(0);
  const [globalError, setGlobalError] = useState<OpenFileError | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings>(() => defaultAppSettings());
  useEffect(() => subscribeAppSettings?.(setAppSettings), [subscribeAppSettings]);
  const [settingsWarning, setSettingsWarning] = useState<string | null>(null);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [copySettingsOpen, setCopySettingsOpen] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSaveError, setSettingsSaveError] = useState<string | null>(null);
  const [copyPresetSaveError, setCopyPresetSaveError] = useState<string | null>(null);
  const [copyPresetSaving, setCopyPresetSaving] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [csvProfiles, setCsvProfiles] = useState<Record<string, CsvProfileUiState>>({});
  const [csvProfileDialogDocumentId, setCsvProfileDialogDocumentId] = useState<string | null>(null);
  const [csvProfileLoadingDocumentId, setCsvProfileLoadingDocumentId] = useState<string | null>(
    null,
  );
  const [csvProfileModes, setCsvProfileModes] = useState<Record<string, CsvProfileMode>>({});
  const [queryStates, setQueryStatesState] = useState<Record<string, QueryUiState>>({});
  const [csvPreparationStates, setCsvPreparationStates] = useState<
    Record<string, CsvPreparationUiState>
  >({});
  const [queryTempUsage, setQueryTempUsage] = useState<QueryTempUsage | null>(null);
  const [queryTempLoading, setQueryTempLoading] = useState(false);
  const [queryTempClearing, setQueryTempClearing] = useState(false);
  const [csvCacheClearing, setCsvCacheClearing] = useState(false);
  const [queryTempError, setQueryTempError] = useState<string | null>(null);
  const [queryTempClearMessage, setQueryTempClearMessage] = useState<string | null>(null);
  const [csvCacheClearMessage, setCsvCacheClearMessage] = useState<string | null>(null);
  const documentsRef = useRef(documents);
  const queryStatesRef = useRef(queryStates);
  const setDocuments = useCallback((update: SetStateAction<ViewerDocument[]>) => {
    const next = typeof update === "function" ? update(documentsRef.current) : update;
    documentsRef.current = next;
    setDocumentsState(next);
  }, []);
  const setQueryStates = useCallback((update: SetStateAction<Record<string, QueryUiState>>) => {
    const next = typeof update === "function" ? update(queryStatesRef.current) : update;
    queryStatesRef.current = next;
    setQueryStatesState(next);
  }, []);
  const pathRequestSequence = useRef(0);
  const consumedPathRequestIds = useRef(new Set<string>());
  const pageRequests = useRef(new Map<string, number>());
  const statusRequests = useRef(new Map<string, number>());
  const pollRequests = useRef(new Map<string, number>());
  const closedPendingIds = useRef(new Set<string>());
  const cancelledOpeningRequestIds = useRef(new Set<string>());
  const pathCloseBarriers = useRef(new Map<string, Promise<void>>());
  const deferredOpenedByPath = useRef(
    new Map<string, { ownerRequestId: string; opened: OpenedDataFile }>(),
  );
  const cleanedOpenedIdentities = useRef(new Set<string>());
  const focusAfterClose = useRef(false);
  const tabStripRef = useRef<HTMLDivElement>(null);
  const externalDragSession = useRef(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const csvProfileButtonRef = useRef<HTMLButtonElement>(null);
  const appSettingsRef = useRef(appSettings);
  useEffect(() => {
    if (runtimeActive) return;
    setFilePickerOpen(false);
    setSettingsDialogOpen(false);
    setCopySettingsOpen(false);
    setCsvProfileDialogDocumentId(null);
    setNotebookViewReview(null);
  }, [runtimeActive]);
  const settingsSavingRef = useRef(false);
  appSettingsRef.current = appSettings;
  const csvProfileRequests = useRef(new Map<string, number>());
  const csvValidationPolls = useRef(new Map<string, number>());
  const csvPreparationTokens = useRef(new Map<string, number>());
  const csvPreparationTimers = useRef(new Map<string, number>());
  const csvPreparationIdentities = useRef(new Map<string, string>());
  const csvDefaultsHandled = useRef(new Set<string>());
  const queryRequests = useRef(new Map<string, number>());
  const findRequests = useRef(new Map<string, number>());
  const executeDocumentQueryRef = useRef<
    (document: ViewerDocument, plan: QueryPlan, skipPreviousCancel?: boolean) => void
  >(() => undefined);

  const activeDocument = documents.find((document) => document.id === activeDocumentId) ?? null;
  const notebookFileKey = JSON.stringify(
    documents.map((document) => [
      document.id,
      document.documentId,
      document.sessionId,
      document.activeTab,
      document.status,
    ]),
  );
  const notebookQueryKey = JSON.stringify(
    Object.entries(queryStates).map(([id, query]) => [id, query.draftPlan, query.committedPlan]),
  );
  useEffect(() => {
    notebookChanged();
  }, [notebookFileKey, notebookQueryKey, surface, activeDocumentId, notebookChanged]);
  const activeSource =
    activeDocument?.status === "ready" && activeDocument.documentId && activeDocument.sessionId
      ? { documentId: activeDocument.documentId, sessionId: activeDocument.sessionId }
      : null;
  const relatedQueries = activeSource
    ? sqlChartSources.filter(({ sqlReference, source }) =>
        source
          ? sqlReference?.referencedSources.some((file) => sameFileSource(file, activeSource))
          : sqlReference?.origin && sameFileSource(sqlReference.origin, activeSource),
      )
    : [];
  const linkedCharts = activeSource
    ? relatedCharts.filter(
        ({ file, referencedFiles }) =>
          (file && sameFileSource(file, activeSource)) ||
          referencedFiles?.some((source) => sameFileSource(source, activeSource)),
      )
    : [];
  const hasRelatedWork = Boolean(relatedQueries.length || linkedCharts.length);
  const chartSources = useMemo(
    () => [
      ...[...documents, ...notebookReferenceFiles].flatMap((document): ChartSourceOption[] =>
        document.status === "ready" && document.documentId && document.sessionId && document.summary
          ? [
              {
                id: fileChartId(document.documentId),
                name: documentTabLabel(document, documents),
                kind: "file",
                source: {
                  kind: "file",
                  documentId: document.documentId,
                  sessionId: document.sessionId,
                },
                columns: chartColumns(document.summary),
              },
            ]
          : [],
      ),
      ...sqlChartSources,
    ],
    [documents, notebookReferenceFiles, sqlChartSources],
  );
  const summary = activeDocument?.summary ?? null;
  const page = activeDocument?.page ?? null;
  const activeTab = activeDocument?.activeTab ?? emptyActiveTab;
  const csvProfileDocument =
    documents.find((document) => document.id === csvProfileDialogDocumentId) ?? null;
  const activeCsvProfile = csvProfileDialogDocumentId
    ? (csvProfiles[csvProfileDialogDocumentId] ?? null)
    : null;
  const activeDataInteractionBlocked = Boolean(
    activeDocument?.documentId &&
    activeDocument.summary &&
    isCsvDataInteractionBlocked(
      activeDocument.documentId,
      activeDocument.summary,
      csvPreparationStates[activeDocument.id] ?? null,
    ),
  );

  const updateDocument = useCallback(
    (id: string, update: (document: ViewerDocument) => ViewerDocument) => {
      if (runtimeDisposed.current) return;
      setDocuments((current) =>
        current.map((document) => (document.id === id ? update(document) : document)),
      );
    },
    [setDocuments],
  );

  function applyDocumentOrder(nextIds: readonly string[]): void {
    setDocuments((current) => {
      const byId = new Map(current.map((document) => [document.id, document]));
      const ordered = nextIds.flatMap((id) => {
        const document = byId.get(id);
        if (!document) return [];
        byId.delete(id);
        return [document];
      });
      return [...ordered, ...byId.values()];
    });
  }

  const documentReorder = usePointerReorder({
    ids: documents.map((document) => document.id),
    containerRef: tabStripRef,
    orientation: "horizontal",
    onCommit: applyDocumentOrder,
  });

  function moveDocument(documentId: string, direction: -1 | 1): void {
    applyDocumentOrder(
      moveId(
        documentsRef.current.map((document) => document.id),
        documentId,
        direction,
      ),
    );
    window.requestAnimationFrame(() =>
      document.getElementById(domId(`document-tab-${documentId}`))?.focus(),
    );
  }

  const clearCsvPreparationTask = useCallback((viewerDocumentId: string) => {
    const timer = csvPreparationTimers.current.get(viewerDocumentId);
    if (timer !== undefined) window.clearTimeout(timer);
    csvPreparationTimers.current.delete(viewerDocumentId);
    csvPreparationTokens.current.set(
      viewerDocumentId,
      (csvPreparationTokens.current.get(viewerDocumentId) ?? 0) + 1,
    );
  }, []);

  const startCsvPreparation = useCallback(
    (viewerDocumentId: string, documentId: string, sessionId: string) => {
      clearCsvPreparationTask(viewerDocumentId);
      const token = csvPreparationTokens.current.get(viewerDocumentId) ?? 0;
      const identity = `${documentId}\u0000${sessionId}`;
      csvPreparationIdentities.current.set(viewerDocumentId, identity);
      setCsvPreparationStates((current) => ({
        ...current,
        [viewerDocumentId]: {
          documentId,
          sessionId,
          status:
            current[viewerDocumentId]?.sessionId === sessionId
              ? current[viewerDocumentId].status
              : null,
          action: "starting",
          requestError: null,
          dismissed: false,
        },
      }));

      const isCurrent = () => {
        const document = documentsRef.current.find(
          (candidate) => candidate.id === viewerDocumentId,
        );
        return (
          csvPreparationTokens.current.get(viewerDocumentId) === token &&
          csvPreparationIdentities.current.get(viewerDocumentId) === identity &&
          document?.documentId === documentId &&
          document.sessionId === sessionId
        );
      };

      const fail = (error: unknown) => {
        if (!isCurrent()) return;
        setCsvPreparationStates((current) => ({
          ...current,
          [viewerDocumentId]: {
            documentId,
            sessionId,
            status: current[viewerDocumentId]?.status ?? null,
            action: null,
            requestError:
              error instanceof Error ? error.message : "CSV preparation status is unavailable.",
            dismissed: false,
          },
        }));
      };

      const accept = (status: CsvPreparationStatus | null): boolean => {
        if (
          !isCurrent() ||
          !status ||
          status.documentId !== documentId ||
          status.sessionId !== sessionId
        )
          return false;
        setCsvPreparationStates((current) => ({
          ...current,
          [viewerDocumentId]: {
            documentId,
            sessionId,
            status,
            action: null,
            requestError: null,
            dismissed: false,
          },
        }));
        if (status.state === "ready") {
          void backend.getDataFileStatus(documentId, sessionId).then(
            (raw) => {
              if (!isCurrent()) return;
              const response = normalizedSummaryResponse(raw, documentId);
              if (
                response.documentId !== documentId ||
                response.sessionId !== sessionId ||
                response.summary.sessionId !== sessionId
              )
                return;
              updateDocument(viewerDocumentId, (current) => ({
                ...current,
                summary: response.summary,
                page:
                  current.page && response.summary.rowCount !== null
                    ? {
                        ...current.page,
                        totalRows: response.summary.rowCount,
                        hasMore:
                          current.page.offset + current.page.rows.length <
                          response.summary.rowCount,
                      }
                    : current.page,
              }));
            },
            () => undefined,
          );
        }
        return true;
      };

      const poll = () => {
        if (!isCurrent()) return;
        void backend.getCsvPreparationStatus(documentId, sessionId).then((status) => {
          if (!accept(status)) return;
          if (status?.state === "preparing") {
            csvPreparationTimers.current.set(viewerDocumentId, window.setTimeout(poll, 750));
          }
        }, fail);
      };

      void backend.prepareCsvSession(documentId, sessionId).then((status) => {
        if (!accept(status)) return;
        if (status.state === "preparing") {
          csvPreparationTimers.current.set(viewerDocumentId, window.setTimeout(poll, 750));
        }
      }, fail);
    },
    [backend, clearCsvPreparationTask, updateDocument],
  );

  const csvPreparationIdentityKey = documents
    .filter(
      (document) =>
        document.status === "ready" &&
        document.summary?.format === "csv" &&
        document.documentId &&
        document.sessionId,
    )
    .map((document) => `${document.id}\u0000${document.documentId}\u0000${document.sessionId}`)
    .join("\u0001");

  useEffect(() => {
    const eligible = new Map(
      documentsRef.current
        .filter(
          (document) =>
            document.status === "ready" &&
            document.summary?.format === "csv" &&
            document.documentId &&
            document.sessionId,
        )
        .map((document) => [document.id, `${document.documentId!}\u0000${document.sessionId!}`]),
    );
    for (const [viewerDocumentId, identity] of csvPreparationIdentities.current) {
      if (eligible.get(viewerDocumentId) === identity) continue;
      clearCsvPreparationTask(viewerDocumentId);
      csvPreparationIdentities.current.delete(viewerDocumentId);
    }
    setCsvPreparationStates((current) =>
      Object.fromEntries(
        Object.entries(current).filter(
          ([viewerDocumentId, state]) =>
            eligible.get(viewerDocumentId) === `${state.documentId}\u0000${state.sessionId}`,
        ),
      ),
    );
    for (const document of documentsRef.current) {
      if (
        document.status !== "ready" ||
        document.summary?.format !== "csv" ||
        !document.documentId ||
        !document.sessionId
      )
        continue;
      const identity = `${document.documentId}\u0000${document.sessionId}`;
      if (csvPreparationIdentities.current.get(document.id) !== identity) {
        startCsvPreparation(document.id, document.documentId, document.sessionId);
      }
    }
  }, [clearCsvPreparationTask, csvPreparationIdentityKey, startCsvPreparation]);

  useEffect(
    () => () => {
      for (const timer of csvPreparationTimers.current.values()) window.clearTimeout(timer);
      csvPreparationTimers.current.clear();
      csvPreparationTokens.current.clear();
      csvPreparationIdentities.current.clear();
    },
    [],
  );

  useEffect(() => {
    setQueryStates((current) => {
      const next: Record<string, QueryUiState> = {};
      for (const document of documents) {
        if (
          document.status !== "ready" ||
          !document.documentId ||
          !document.sessionId ||
          !document.summary ||
          !hasCapability(document.summary, "queryProvider")
        )
          continue;
        const existing = current[document.id];
        next[document.id] =
          existing?.documentId === document.documentId && existing.sessionId === document.sessionId
            ? existing
            : createQueryUiState(document.documentId, document.sessionId);
      }
      return next;
    });
  }, [documents, setQueryStates]);

  function nextRequest(counter: React.MutableRefObject<Map<string, number>>, id: string): number {
    const next = (counter.current.get(id) ?? 0) + 1;
    counter.current.set(id, next);
    return next;
  }

  const registerPathClose = useCallback((path: string, operation: Promise<unknown>) => {
    const key = canonicalPath(path);
    const previous = pathCloseBarriers.current.get(key) ?? Promise.resolve();
    const barrier = Promise.all([previous, operation.catch(() => undefined)]).then(() => undefined);
    pathCloseBarriers.current.set(key, barrier);
    void barrier.finally(() => {
      if (pathCloseBarriers.current.get(key) === barrier) pathCloseBarriers.current.delete(key);
    });
  }, []);

  const finishPendingClose = useCallback((pendingId: string) => {
    closedPendingIds.current.delete(pendingId);
  }, []);

  const cleanupOpenedFile = useCallback(
    (opened: OpenedDataFile) => {
      const identity = `${opened.documentId}\u0000${opened.sessionId}`;
      if (cleanedOpenedIdentities.current.has(identity)) return;
      cleanedOpenedIdentities.current.add(identity);
      const cleanup = backend.closeDataFile(opened.documentId, opened.sessionId);
      registerPathClose(opened.path, cleanup);
      void cleanup
        .finally(() => cleanedOpenedIdentities.current.delete(identity))
        .catch(() => undefined);
    },
    [backend, registerPathClose],
  );

  const resolveDeferredOpened = useCallback(
    (path: string, ownerRequestId: string, retained?: OpenedDataFile) => {
      const key = canonicalPath(path);
      const deferred = deferredOpenedByPath.current.get(key);
      if (!deferred || deferred.ownerRequestId !== ownerRequestId) return;
      deferredOpenedByPath.current.delete(key);
      if (
        !retained ||
        deferred.opened.documentId !== retained.documentId ||
        deferred.opened.sessionId !== retained.sessionId
      ) {
        cleanupOpenedFile(deferred.opened);
      }
    },
    [cleanupOpenedFile],
  );

  useEffect(() => {
    let active = true;
    Promise.all([backend.healthCheck(), backend.listSupportedFormats()]).then(
      ([health, formats]) => {
        if (!active) return;
        setFormatCatalog(formats);
        setBackendState({ kind: "connected", health });
      },
      (error: unknown) =>
        active && setBackendState({ kind: "error", message: toOpenFileError(error).message }),
    );
    backend.getSettings().then(
      (settings) => {
        if (!active) return;
        setAppSettings(settings);
        setSettingsWarning(null);
        setSettingsLoaded(true);
      },
      (error: unknown) => {
        if (!active) return;
        setAppSettings(defaultAppSettings());
        setSettingsWarning(
          `Settings could not be loaded. Defaults are in use. ${toOpenFileError(error).message}`,
        );
        setSettingsLoaded(true);
      },
    );
    return () => {
      active = false;
    };
  }, [backend]);

  useEffect(
    () => () => {
      documentsRef.current.forEach((document) => {
        if (document.documentId && document.sessionId) {
          void backend
            .closeDataFile(document.documentId, document.sessionId)
            .catch(() => undefined);
        }
      });
      deferredOpenedByPath.current.forEach(({ opened }) => {
        void backend.closeDataFile(opened.documentId, opened.sessionId).catch(() => undefined);
      });
      deferredOpenedByPath.current.clear();
    },
    [backend],
  );

  useEffect(() => {
    const timers = documents.flatMap((document) => {
      const currentSummary = document.summary;
      const preparation = csvPreparationStates[document.id];
      const currentPreparation =
        preparation?.documentId === document.documentId &&
        preparation.sessionId === document.sessionId
          ? preparation
          : null;
      const preparationOwnsRowCount =
        currentSummary?.format === "csv" &&
        (currentPreparation === null ||
          currentPreparation.action === "starting" ||
          currentPreparation.status === null ||
          currentPreparation.status.state === "preparing" ||
          currentPreparation.status.state === "ready" ||
          !currentPreparation.dismissed);
      if (
        !document.documentId ||
        !document.sessionId ||
        !currentSummary ||
        !hasCapability(currentSummary, "backgroundRowCount") ||
        document.isConfiguringCsv ||
        document.isCancellingCsv ||
        currentSummary.rowCountStatus.state !== "calculating" ||
        preparationOwnsRowCount
      )
        return [];
      const generation = currentSummary.rowCountStatus.generation;
      const requestId = nextRequest(pollRequests, document.id);
      return [
        window.setTimeout(() => {
          void backend.getDataFileStatus(document.documentId!, document.sessionId!).then(
            (raw) => {
              const response = normalizedSummaryResponse(raw, document.documentId!);
              const nextSummary = response.summary;
              if (
                pollRequests.current.get(document.id) === requestId &&
                response.documentId === document.documentId &&
                response.sessionId === document.sessionId &&
                nextSummary.rowCountStatus.generation === generation
              )
                updateDocument(document.id, (current) => ({ ...current, summary: nextSummary }));
            },
            (error: unknown) => {
              if (pollRequests.current.get(document.id) === requestId) {
                updateDocument(document.id, (current) => ({
                  ...current,
                  error: toOpenFileError(error),
                }));
              }
            },
          );
        }, 250),
      ];
    });
    return () => timers.forEach(window.clearTimeout);
  }, [backend, csvPreparationStates, documents, updateDocument]);

  const applyOpenResponse = useCallback(
    (response: OpenDataResponse, request: OpenDataRequest) => {
      if (runtimeDisposed.current) {
        for (const opened of response.opened)
          void backend.closeDataFile(opened.documentId, opened.sessionId).catch(() => {});
        return;
      }
      if (response.requestId !== request.requestId || response.origin !== request.origin) {
        throw new DataViewerError(
          "InvalidResponse",
          "The open response does not match its request.",
        );
      }
      response.opened.forEach((opened) => validateInitialPage(opened.summary, opened.initialPage));
      const pendingPrefix = `pending:${request.requestId}:`;
      const acceptedOpened = response.opened.filter(
        (opened) => !closedPendingIds.current.has(`${pendingPrefix}${opened.itemIndex}`),
      );
      const discardedFailureIds = new Set(
        response.failures
          .map((failure) => `${pendingPrefix}${failure.itemIndex}`)
          .filter((pendingId) => closedPendingIds.current.has(pendingId)),
      );
      acceptedOpened.forEach((opened) =>
        resolveDeferredOpened(opened.path, request.requestId, opened),
      );
      response.failures.forEach((failure) => {
        if (!discardedFailureIds.has(`${pendingPrefix}${failure.itemIndex}`)) {
          resolveDeferredOpened(failure.path, request.requestId);
        }
      });
      response.opened
        .filter((opened) => closedPendingIds.current.has(`${pendingPrefix}${opened.itemIndex}`))
        .forEach((opened) => {
          const pendingId = `${pendingPrefix}${opened.itemIndex}`;
          const retained = documentsRef.current.some(
            (document) =>
              document.documentId === opened.documentId && document.sessionId === opened.sessionId,
          );
          if (retained) {
            finishPendingClose(pendingId);
            return;
          }
          const reopenOwner = documentsRef.current.find(
            (document) =>
              document.status === "loading" &&
              document.openRequestId !== null &&
              document.openRequestId !== request.requestId &&
              canonicalPath(document.path) === canonicalPath(opened.path),
          );
          if (reopenOwner?.openRequestId) {
            const key = canonicalPath(opened.path);
            const previous = deferredOpenedByPath.current.get(key);
            if (
              previous &&
              (previous.opened.documentId !== opened.documentId ||
                previous.opened.sessionId !== opened.sessionId)
            ) {
              cleanupOpenedFile(previous.opened);
            }
            deferredOpenedByPath.current.set(key, {
              ownerRequestId: reopenOwner.openRequestId,
              opened,
            });
          } else {
            cleanupOpenedFile(opened);
          }
          finishPendingClose(pendingId);
        });
      response.failures.forEach((failure) => {
        const pendingId = `${pendingPrefix}${failure.itemIndex}`;
        if (discardedFailureIds.has(pendingId)) finishPendingClose(pendingId);
      });
      setDocuments((current) => {
        let next = current;
        for (const opened of acceptedOpened) {
          const pendingId = `${pendingPrefix}${opened.itemIndex}`;
          const existing = next.find((document) => document.documentId === opened.documentId);
          if (existing) {
            next = next.filter((document) => document.id !== pendingId);
            continue;
          }
          const ready: ViewerDocument = {
            id: opened.documentId,
            openRequestId: null,
            documentId: opened.documentId,
            sessionId: opened.sessionId,
            path: opened.path,
            label: opened.summary.fileName,
            status: "ready",
            summary: opened.summary,
            page: opened.initialPage,
            activeTab: "data",
            isPageLoading: false,
            isConfiguringCsv: false,
            isCancellingCsv: false,
            error: null,
          };
          const pendingIndex = next.findIndex((document) => document.id === pendingId);
          next =
            pendingIndex >= 0
              ? next.map((document, index) => (index === pendingIndex ? ready : document))
              : [...next, ready];
        }
        for (const failure of response.failures) {
          const pendingId = `${pendingPrefix}${failure.itemIndex}`;
          if (discardedFailureIds.has(pendingId)) continue;
          const failed: ViewerDocument = {
            id: pendingId,
            openRequestId: request.requestId,
            documentId: null,
            sessionId: null,
            path: failure.path,
            label: fileNameFromPath(failure.path),
            status: "error",
            summary: null,
            page: null,
            activeTab: "data",
            isPageLoading: false,
            isConfiguringCsv: false,
            isCancellingCsv: false,
            error: { ...failure.error, retry: { kind: "open" } },
          };
          const pendingIndex = next.findIndex((document) => document.id === pendingId);
          next =
            pendingIndex >= 0
              ? next.map((document, index) => (index === pendingIndex ? failed : document))
              : [...next, failed];
        }
        return next;
      });
      const requestedTarget = acceptedOpened.find(
        (opened) => opened.documentId === response.activeDocumentId,
      );
      const target = requestedTarget?.documentId ?? acceptedOpened[0]?.documentId;
      if (target) setActiveDocumentId(target);
      else if (response.failures.length > 0) {
        const firstVisibleFailure = response.failures.find(
          (failure) => !discardedFailureIds.has(`${pendingPrefix}${failure.itemIndex}`),
        );
        if (firstVisibleFailure)
          setActiveDocumentId(
            (current) => current ?? `${pendingPrefix}${firstVisibleFailure.itemIndex}`,
          );
      }
    },
    [backend, cleanupOpenedFile, finishPendingClose, resolveDeferredOpened, setDocuments],
  );

  const openPaths = useCallback(
    async (request: OpenDataRequest) => {
      if (runtimeDisposed.current) return;
      if (consumedPathRequestIds.current.has(request.requestId)) return;
      consumedPathRequestIds.current.add(request.requestId);
      activeOpenRequests.current.add(request.requestId);
      if (request.paths.length > 0) {
        const placeholders = request.paths.map<ViewerDocument>((path, itemIndex) => ({
          id: `pending:${request.requestId}:${itemIndex}`,
          openRequestId: request.requestId,
          documentId: null,
          sessionId: null,
          path,
          label: fileNameFromPath(path),
          status: "loading",
          summary: null,
          page: null,
          activeTab: "data",
          isPageLoading: false,
          isConfiguringCsv: false,
          isCancellingCsv: false,
          error: null,
        }));
        setDocuments((current) => [...current, ...placeholders]);
        setActiveDocumentId((current) => current ?? placeholders[0]?.id ?? null);
      }
      setOpeningCount((count) => count + 1);
      setGlobalError(null);
      try {
        const closeBarriers = request.paths.flatMap((path) => {
          const barrier = pathCloseBarriers.current.get(canonicalPath(path));
          return barrier ? [barrier] : [];
        });
        if (closeBarriers.length > 0) await Promise.all(closeBarriers);
        const raw = await backend.openDataFile(request);
        const response = normalizedOpenResponse(raw);
        try {
          applyOpenResponse(response, request);
        } catch (error) {
          response.opened.forEach(
            (opened) =>
              void backend
                .closeDataFile(opened.documentId, opened.sessionId)
                .catch(() => undefined),
          );
          throw error;
        }
      } catch (error) {
        const nextError = toOpenFileError(error);
        request.paths.forEach((path, itemIndex) => {
          resolveDeferredOpened(path, request.requestId);
          const pendingId = `pending:${request.requestId}:${itemIndex}`;
          if (closedPendingIds.current.has(pendingId)) finishPendingClose(pendingId);
        });
        if (request.paths.length > 0) {
          setDocuments((current) =>
            current.map((document) =>
              document.id.startsWith(`pending:${request.requestId}:`)
                ? { ...document, status: "error", error: nextError }
                : document,
            ),
          );
        } else {
          setGlobalError(nextError);
        }
      } finally {
        activeOpenRequests.current.delete(request.requestId);
        if (!cancelledOpeningRequestIds.current.delete(request.requestId)) {
          setOpeningCount((count) => Math.max(0, count - 1));
        }
      }
    },
    [applyOpenResponse, backend, finishPendingClose, resolveDeferredOpened, setDocuments],
  );

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;
    const reportAdapterError = (error: DataViewerError) => {
      if (active) setGlobalError(toOpenFileError(error));
    };
    const subscription = backend.onOpenDataRequest((request) => {
      if (active) void openPaths(request);
    }, reportAdapterError);
    void subscription.then(
      (nextUnlisten) => {
        if (active) unlisten = nextUnlisten;
        else nextUnlisten();
      },
      (error: unknown) => {
        if (active) setGlobalError(toOpenFileError(error));
      },
    );
    queueMicrotask(() => {
      if (!active) return;
      void backend.takePendingOpenRequests().then(
        (requests) => {
          if (!active) return;
          requests.forEach((request) => void openPaths(request));
        },
        (error: unknown) => {
          if (active) setGlobalError(toOpenFileError(error));
        },
      );
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [backend, openPaths]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;
    void dragDropAdapter
      .onDragDropEvent((event: FileDragDropEvent) => {
        if (!active) return;
        if (isInternalPointerReorderActive()) return;
        if (event.type === "enter") {
          if (event.paths.length === 0) return;
          externalDragSession.current = true;
          setDropTarget({ paths: event.paths });
        } else if (event.type === "over") {
          return;
        } else if (event.type === "leave") {
          externalDragSession.current = false;
          setDropTarget(null);
        } else {
          const shouldOpen = event.paths.length > 0;
          externalDragSession.current = false;
          setDropTarget(null);
          if (shouldOpen) {
            void openPaths({
              requestId: `frontend-dragDrop-${runtimeId}-${++pathRequestSequence.current}`,
              origin: "dragDrop",
              paths: event.paths,
            });
          }
        }
      })
      .then(
        (nextUnlisten) => {
          if (active) unlisten = nextUnlisten;
          else nextUnlisten();
        },
        (error: unknown) => {
          if (active) setGlobalError(toOpenFileError(error));
        },
      );
    return () => {
      active = false;
      unlisten?.();
    };
  }, [dragDropAdapter, openPaths, runtimeId]);

  useEffect(() => {
    if (!dropTarget) return;
    const dismissDropTarget = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setDropTarget(null);
    };
    window.addEventListener("keydown", dismissDropTarget);
    return () => window.removeEventListener("keydown", dismissDropTarget);
  }, [dropTarget]);

  async function openFile() {
    const requestId = `frontend-dialog-${runtimeId}-${++pathRequestSequence.current}`;
    const request: OpenDataRequest = { requestId, origin: "dialog", paths: [] };
    activeOpenRequests.current.add(requestId);
    setOpeningCount((count) => count + 1);
    setGlobalError(null);
    try {
      const raw = await backend.selectDataFilePath(requestId);
      if (raw !== null) {
        const response = normalizedOpenResponse(raw);
        try {
          applyOpenResponse(response, request);
        } catch (error) {
          response.opened.forEach(
            (opened) =>
              void backend
                .closeDataFile(opened.documentId, opened.sessionId)
                .catch(() => undefined),
          );
          throw error;
        }
      }
    } catch (error) {
      setGlobalError(toOpenFileError(error));
    } finally {
      activeOpenRequests.current.delete(requestId);
      setOpeningCount((count) => Math.max(0, count - 1));
    }
  }

  async function loadPage(document: ViewerDocument, offset: number) {
    if (
      !document.documentId ||
      !document.sessionId ||
      !document.summary ||
      !document.page ||
      offset < 0 ||
      offset === document.page.offset
    )
      return;
    const requestId = nextRequest(pageRequests, document.id);
    const query = queryStates[document.id];
    updateDocument(document.id, (current) => ({ ...current, isPageLoading: true, error: null }));
    try {
      const nextPage = query?.queryId
        ? (
            await backend.readQueryPage({
              documentId: document.documentId,
              sessionId: document.sessionId,
              queryId: query.queryId,
              offset,
              limit: document.page.limit,
              columns: queryPageProjection(document.page.columns, query.resultColumns),
            })
          ).page
        : await backend.readPage({
            documentId: document.documentId,
            sessionId: document.sessionId,
            offset,
            limit: document.page.limit,
          });
      if (pageRequests.current.get(document.id) !== requestId) return;
      if (
        nextPage.sessionId !== document.sessionId ||
        nextPage.offset !== offset ||
        (!query?.queryId &&
          document.summary.rowCount !== null &&
          nextPage.totalRows !== null &&
          nextPage.totalRows !== document.summary.rowCount)
      ) {
        throw new DataViewerError("InvalidResponse", "The page does not match its document.");
      }
      updateDocument(document.id, (current) => ({ ...current, page: nextPage }));
    } catch (error) {
      if (pageRequests.current.get(document.id) === requestId)
        updateDocument(document.id, (current) => ({
          ...current,
          error: toOpenFileError(error, { kind: "page", offset }),
        }));
    } finally {
      if (pageRequests.current.get(document.id) === requestId)
        updateDocument(document.id, (current) => ({ ...current, isPageLoading: false }));
    }
  }

  async function configureCsv(document: ViewerDocument, headerMode: CsvHeaderMode) {
    if (
      !document.documentId ||
      !document.sessionId ||
      !document.summary ||
      !document.summary.csvMetadata ||
      document.summary.csvMetadata?.headerMode === headerMode
    )
      return;
    const requestId = nextRequest(statusRequests, document.id);
    nextRequest(pageRequests, document.id);
    nextRequest(queryRequests, document.id);
    updateDocument(document.id, (current) => ({ ...current, isConfiguringCsv: true, error: null }));
    try {
      const raw = await backend.configureCsv(document.documentId, document.sessionId, headerMode);
      const response = normalizedSummaryResponse(raw, document.documentId);
      const nextSummary = response.summary;
      if (statusRequests.current.get(document.id) !== requestId) return;
      if (
        response.documentId !== document.documentId ||
        nextSummary.sessionId !== response.sessionId ||
        !nextSummary.csvMetadata ||
        nextSummary.csvMetadata.headerMode !== headerMode
      )
        throw new DataViewerError(
          "InvalidResponse",
          "The CSV configuration does not match its document.",
        );
      updateDocument(document.id, (current) => ({ ...current, sessionId: response.sessionId }));
      const nextPage = await backend.readPage({
        documentId: document.documentId,
        sessionId: response.sessionId,
        offset: 0,
        limit: document.page?.limit ?? 200,
      });
      if (statusRequests.current.get(document.id) !== requestId) return;
      updateDocument(document.id, (current) => ({
        ...current,
        sessionId: response.sessionId,
        summary: nextSummary,
        page: nextPage,
      }));
    } catch (error) {
      if (statusRequests.current.get(document.id) === requestId)
        updateDocument(document.id, (current) => ({ ...current, error: toOpenFileError(error) }));
    } finally {
      if (statusRequests.current.get(document.id) === requestId)
        updateDocument(document.id, (current) => ({ ...current, isConfiguringCsv: false }));
    }
  }

  function csvStructuralError(summary: FileSummary): string | null {
    const count = summary.csvMetadata?.structureIssueCount ?? 0;
    return count > 0
      ? `${count.toLocaleString()} structural CSV row issue${count === 1 ? "" : "s"} must be resolved before applying a typed profile.`
      : null;
  }

  async function openCsvProfile(document: ViewerDocument) {
    if (
      !document.documentId ||
      !document.sessionId ||
      !document.summary ||
      !hasCapability(document.summary, "parsingProfile") ||
      isCsvDataInteractionBlocked(
        document.documentId,
        document.summary,
        csvPreparationStates[document.id] ?? null,
      )
    )
      return;
    const requestId = nextRequest(csvProfileRequests, `load:${document.id}`);
    setCsvProfileDialogDocumentId(document.id);
    setCsvProfileLoadingDocumentId(document.id);
    try {
      const response = await backend.getCsvProfile(document.documentId, document.sessionId);
      if (
        csvProfileRequests.current.get(`load:${document.id}`) !== requestId ||
        response.documentId !== document.documentId ||
        response.sessionId !== document.sessionId
      )
        return;
      setCsvProfileModes((current) => ({ ...current, [document.id]: response.profile.mode }));
      setCsvProfiles((current) => ({
        ...current,
        [document.id]: {
          identity: { documentId: response.documentId, sessionId: response.sessionId },
          wireProfile: response.profile,
          columns: wireProfileToColumns(response.profile),
          preview: null,
          validation: null,
          validationWire: null,
          isApplying: false,
          error: null,
          structuralError: csvStructuralError(document.summary!),
        },
      }));
    } catch (error) {
      if (csvProfileRequests.current.get(`load:${document.id}`) === requestId) {
        setCsvProfileDialogDocumentId(null);
        updateDocument(document.id, (current) => ({ ...current, error: toOpenFileError(error) }));
      }
    } finally {
      if (csvProfileRequests.current.get(`load:${document.id}`) === requestId) {
        setCsvProfileLoadingDocumentId(null);
      }
    }
  }

  function closeCsvProfile(documentId: string) {
    csvProfileRequests.current.set(
      `preview:${documentId}`,
      (csvProfileRequests.current.get(`preview:${documentId}`) ?? 0) + 1,
    );
    csvValidationPolls.current.set(
      documentId,
      (csvValidationPolls.current.get(documentId) ?? 0) + 1,
    );
    const profile = csvProfiles[documentId];
    if (
      profile?.validationWire &&
      (profile.validationWire.state === "queued" || profile.validationWire.state === "running")
    ) {
      void backend
        .cancelCsvProfileValidation(
          profile.identity.documentId,
          profile.identity.sessionId,
          profile.validationWire.taskId,
        )
        .catch(() => undefined);
    }
    setCsvProfileDialogDocumentId(null);
    setCsvProfileLoadingDocumentId(null);
    setCsvProfiles((current) => {
      const next = { ...current };
      delete next[documentId];
      return next;
    });
  }

  async function previewCsvProfile(documentId: string, request: CsvProfileRequest) {
    const state = csvProfiles[documentId];
    if (!state || request.sessionId !== state.identity.sessionId) return;
    const requestId = nextRequest(csvProfileRequests, `preview:${documentId}`);
    try {
      const response = await backend.previewCsvProfile({
        documentId: state.identity.documentId,
        sessionId: state.identity.sessionId,
        generation: request.generation,
        profile: uiRequestToWireProfile(request, state.wireProfile),
      });
      if (
        csvProfileRequests.current.get(`preview:${documentId}`) !== requestId ||
        csvProfileDialogDocumentId !== documentId ||
        response.documentId !== state.identity.documentId ||
        response.sessionId !== state.identity.sessionId ||
        response.preview.generation !== request.generation
      )
        return;
      setCsvProfiles((current) => {
        const active = current[documentId];
        if (!active || active.identity.sessionId !== response.sessionId) return current;
        return {
          ...current,
          [documentId]: {
            ...active,
            preview: wirePreviewToUi(response),
            error: null,
          },
        };
      });
    } catch (error) {
      if (csvProfileRequests.current.get(`preview:${documentId}`) === requestId) {
        setCsvProfiles((current) =>
          current[documentId]
            ? {
                ...current,
                [documentId]: {
                  ...current[documentId],
                  error: toOpenFileError(error).message,
                },
              }
            : current,
        );
      }
    }
  }

  function scheduleCsvValidationPoll(
    documentId: string,
    identity: { documentId: string; sessionId: string },
    taskId: string,
    generation: number,
    token: number,
  ) {
    window.setTimeout(() => {
      if (csvValidationPolls.current.get(documentId) !== token) return;
      void backend
        .getCsvProfileValidationStatus(identity.documentId, identity.sessionId, taskId)
        .then(
          (status) => {
            if (
              csvValidationPolls.current.get(documentId) !== token ||
              status.documentId !== identity.documentId ||
              status.sessionId !== identity.sessionId ||
              status.generation !== generation
            )
              return;
            setCsvProfiles((current) =>
              current[documentId]
                ? {
                    ...current,
                    [documentId]: {
                      ...current[documentId],
                      validation: wireValidationToUi(status),
                      validationWire: status,
                    },
                  }
                : current,
            );
            if (status.state === "queued" || status.state === "running") {
              scheduleCsvValidationPoll(documentId, identity, taskId, generation, token);
            }
          },
          (error: unknown) => {
            if (csvValidationPolls.current.get(documentId) !== token) return;
            setCsvProfiles((current) =>
              current[documentId]
                ? {
                    ...current,
                    [documentId]: {
                      ...current[documentId],
                      error: toOpenFileError(error).message,
                    },
                  }
                : current,
            );
          },
        );
    }, 150);
  }

  async function validateCsvProfile(documentId: string, request: CsvProfileRequest) {
    const state = csvProfiles[documentId];
    if (!state || request.sessionId !== state.identity.sessionId) return;
    const taskId = `csv-validation-${crypto.randomUUID()}`;
    const token = (csvValidationPolls.current.get(documentId) ?? 0) + 1;
    csvValidationPolls.current.set(documentId, token);
    try {
      const status = await backend.validateCsvProfile({
        taskId,
        documentId: state.identity.documentId,
        sessionId: state.identity.sessionId,
        generation: request.generation,
        profile: uiRequestToWireProfile(request, state.wireProfile),
      });
      if (csvValidationPolls.current.get(documentId) !== token) return;
      setCsvProfiles((current) =>
        current[documentId]
          ? {
              ...current,
              [documentId]: {
                ...current[documentId],
                validation: wireValidationToUi(status),
                validationWire: status,
                error: null,
              },
            }
          : current,
      );
      if (status.state === "queued" || status.state === "running") {
        scheduleCsvValidationPoll(documentId, state.identity, taskId, request.generation, token);
      }
    } catch (error) {
      setCsvProfiles((current) =>
        current[documentId]
          ? {
              ...current,
              [documentId]: { ...current[documentId], error: toOpenFileError(error).message },
            }
          : current,
      );
    }
  }

  async function cancelCsvProfileValidation(documentId: string) {
    const state = csvProfiles[documentId];
    const status = state?.validationWire;
    if (!state || !status) return;
    csvValidationPolls.current.set(
      documentId,
      (csvValidationPolls.current.get(documentId) ?? 0) + 1,
    );
    try {
      const cancelled = await backend.cancelCsvProfileValidation(
        state.identity.documentId,
        state.identity.sessionId,
        status.taskId,
      );
      setCsvProfiles((current) =>
        current[documentId]
          ? {
              ...current,
              [documentId]: {
                ...current[documentId],
                validation: wireValidationToUi(cancelled),
                validationWire: cancelled,
              },
            }
          : current,
      );
    } catch (error) {
      setCsvProfiles((current) =>
        current[documentId]
          ? {
              ...current,
              [documentId]: { ...current[documentId], error: toOpenFileError(error).message },
            }
          : current,
      );
    }
  }

  async function commitCsvProfile(
    document: ViewerDocument,
    wireProfile: CsvParsingProfileWire,
    mode: CsvProfileMode,
  ) {
    if (!document.documentId || !document.sessionId) return;
    const previousQuery = queryStatesRef.current[document.id];
    const requestId = nextRequest(statusRequests, document.id);
    nextRequest(pageRequests, document.id);
    nextRequest(queryRequests, document.id);
    setCsvProfiles((current) =>
      current[document.id]
        ? {
            ...current,
            [document.id]: { ...current[document.id], isApplying: true, error: null },
          }
        : current,
    );
    try {
      const response = await backend.applyCsvProfile({
        documentId: document.documentId,
        sessionId: document.sessionId,
        profile: wireProfile,
      });
      if (
        statusRequests.current.get(document.id) !== requestId ||
        response.documentId !== document.documentId ||
        response.sessionId === document.sessionId
      )
        return;
      const nextPage = await backend.readPage({
        documentId: response.documentId,
        sessionId: response.sessionId,
        offset: 0,
        limit: document.page?.limit ?? 200,
      });
      if (statusRequests.current.get(document.id) !== requestId) return;
      validateInitialPage(response.summary, nextPage);
      const compatibility = compatibleQueryPlan(
        previousQuery?.draftPlan ?? EMPTY_QUERY_PLAN,
        response.summary,
      );
      const nextDocument: ViewerDocument = {
        ...document,
        sessionId: response.sessionId,
        summary: response.summary,
        page: nextPage,
        error: compatibility.adjustmentReason
          ? {
              code: "QueryPlanAdjusted",
              message: compatibility.adjustmentReason,
              retry: { kind: "open" },
            }
          : null,
      };
      setQueryStates((current) => ({
        ...current,
        [document.id]: replaceQueryUiSession(
          current[document.id] ?? previousQuery,
          response.documentId,
          response.sessionId,
          compatibility.plan,
        ),
      }));
      updateDocument(document.id, (current) => ({
        ...current,
        sessionId: response.sessionId,
        summary: response.summary,
        page: nextPage,
        error: nextDocument.error,
      }));
      setCsvProfileModes((current) => ({ ...current, [document.id]: mode }));
      setCsvProfileDialogDocumentId(null);
      setCsvProfiles((current) => {
        const next = { ...current };
        delete next[document.id];
        return next;
      });
      if (previousQuery && queryPlanHasWork(compatibility.plan)) {
        window.setTimeout(() => executeDocumentQuery(nextDocument, compatibility.plan, true), 0);
      }
    } catch (error) {
      if (statusRequests.current.get(document.id) === requestId) {
        setCsvProfiles((current) =>
          current[document.id]
            ? {
                ...current,
                [document.id]: {
                  ...current[document.id],
                  isApplying: false,
                  error: toOpenFileError(error).message,
                },
              }
            : current,
        );
        updateDocument(document.id, (current) => ({ ...current, error: toOpenFileError(error) }));
      }
    }
  }

  function applyCsvProfile(document: ViewerDocument, request: CsvProfileRequest) {
    const state = csvProfiles[document.id];
    if (!state) return;
    const validation = state.validation;
    if (
      matchesCurrentGeneration(validation, state.identity, request.generation) &&
      (validation!.state === "running" ||
        (validation!.invalid > 0 && !request.validationAcknowledged))
    ) {
      setCsvProfiles((current) => ({
        ...current,
        [document.id]: {
          ...current[document.id],
          error:
            validation!.state === "running"
              ? "Wait for full-file validation to finish before applying."
              : "Review and acknowledge the full-file validation failures before applying.",
        },
      }));
      return;
    }
    void commitCsvProfile(document, uiRequestToWireProfile(request, state.wireProfile), "custom");
  }

  useEffect(() => {
    if (!settingsLoaded) return;
    for (const document of documents) {
      if (
        document.status !== "ready" ||
        !document.documentId ||
        !document.sessionId ||
        !document.summary ||
        !hasCapability(document.summary, "parsingProfile") ||
        csvDefaultsHandled.current.has(document.id)
      )
        continue;
      csvDefaultsHandled.current.add(document.id);
      const mode = appSettingsRef.current.csvDefaultParsingMode;
      if (mode === "auto") {
        setCsvProfileModes((current) => ({ ...current, [document.id]: "auto" }));
        continue;
      }
      const requestId = nextRequest(statusRequests, document.id);
      if (mode === "askEveryTime") {
        setCsvProfileDialogDocumentId(document.id);
        setCsvProfileLoadingDocumentId(document.id);
        void backend.getCsvProfile(document.documentId, document.sessionId).then(
          (response) => {
            if (
              statusRequests.current.get(document.id) !== requestId ||
              response.documentId !== document.documentId ||
              response.sessionId !== document.sessionId
            )
              return;
            setCsvProfileModes((current) => ({ ...current, [document.id]: "auto" }));
            setCsvProfiles((current) => ({
              ...current,
              [document.id]: {
                identity: { documentId: response.documentId, sessionId: response.sessionId },
                wireProfile: response.profile,
                columns: wireProfileToColumns(response.profile),
                preview: null,
                validation: null,
                validationWire: null,
                isApplying: false,
                error: null,
                structuralError: csvStructuralError(document.summary!),
              },
            }));
            setCsvProfileLoadingDocumentId(null);
          },
          (error: unknown) => {
            if (statusRequests.current.get(document.id) !== requestId) return;
            setCsvProfileDialogDocumentId(null);
            setCsvProfileLoadingDocumentId(null);
            updateDocument(document.id, (current) => ({
              ...current,
              error: toOpenFileError(error),
            }));
          },
        );
        continue;
      }
      nextRequest(pageRequests, document.id);
      void backend
        .getCsvProfile(document.documentId, document.sessionId)
        .then(
          async (response) => {
            if (
              statusRequests.current.get(document.id) !== requestId ||
              response.documentId !== document.documentId ||
              response.sessionId !== document.sessionId
            )
              return;
            const profile: CsvParsingProfileWire = {
              ...response.profile,
              mode: "allText",
              generation: response.profile.generation + 1,
              columns: response.profile.columns.map((column) => ({
                ...column,
                targetType: "text",
              })),
            };
            const applied = await backend.applyCsvProfile({
              documentId: response.documentId,
              sessionId: response.sessionId,
              profile,
            });
            if (
              statusRequests.current.get(document.id) !== requestId ||
              applied.documentId !== document.documentId ||
              applied.sessionId === document.sessionId
            )
              return;
            const nextPage = await backend.readPage({
              documentId: applied.documentId,
              sessionId: applied.sessionId,
              offset: 0,
              limit: document.page?.limit ?? 200,
            });
            if (statusRequests.current.get(document.id) !== requestId) return;
            validateInitialPage(applied.summary, nextPage);
            const previousQuery = queryStatesRef.current[document.id];
            nextRequest(queryRequests, document.id);
            const compatibility = compatibleQueryPlan(
              previousQuery?.draftPlan ?? EMPTY_QUERY_PLAN,
              applied.summary,
            );
            const nextDocument: ViewerDocument = {
              ...document,
              sessionId: applied.sessionId,
              summary: applied.summary,
              page: nextPage,
              error: compatibility.adjustmentReason
                ? {
                    code: "QueryPlanAdjusted",
                    message: compatibility.adjustmentReason,
                    retry: { kind: "open" },
                  }
                : null,
            };
            setQueryStates((current) => ({
              ...current,
              [document.id]: replaceQueryUiSession(
                current[document.id] ?? previousQuery,
                applied.documentId,
                applied.sessionId,
                compatibility.plan,
              ),
            }));
            updateDocument(document.id, (current) => ({
              ...current,
              sessionId: applied.sessionId,
              summary: applied.summary,
              page: nextPage,
              error: nextDocument.error,
            }));
            setCsvProfileModes((current) => ({ ...current, [document.id]: "allText" }));
            if (previousQuery && queryPlanHasWork(compatibility.plan)) {
              window.setTimeout(
                () => executeDocumentQueryRef.current(nextDocument, compatibility.plan, true),
                0,
              );
            }
          },
          (error: unknown) => {
            if (statusRequests.current.get(document.id) === requestId) {
              updateDocument(document.id, (current) => ({
                ...current,
                error: toOpenFileError(error),
              }));
            }
          },
        )
        .catch((error: unknown) => {
          if (statusRequests.current.get(document.id) === requestId) {
            updateDocument(document.id, (current) => ({
              ...current,
              error: toOpenFileError(error),
            }));
          }
        });
    }
  }, [backend, documents, settingsLoaded, updateDocument, setQueryStates]);

  function updateQueryState(documentId: string, update: (state: QueryUiState) => QueryUiState) {
    if (runtimeDisposed.current) return;
    setQueryStates((current) =>
      current[documentId] ? { ...current, [documentId]: update(current[documentId]) } : current,
    );
  }

  function queryProgress(status: QueryStatusResponse): QueryProgress {
    return { ...status.progress };
  }

  function queryResponseIsCurrent(
    documentId: string,
    token: number,
    identity: { documentId: string; sessionId: string },
  ): boolean {
    const document = documentsRef.current.find((candidate) => candidate.id === documentId);
    return Boolean(
      queryRequests.current.get(documentId) === token &&
      document?.documentId === identity.documentId &&
      document.sessionId === identity.sessionId,
    );
  }

  async function handleQueryStatus(
    document: ViewerDocument,
    plan: QueryPlan,
    queryId: string,
    taskId: string,
    token: number,
    status: QueryStatusResponse,
  ) {
    const identity = { documentId: document.documentId!, sessionId: document.sessionId! };
    if (
      !queryResponseIsCurrent(document.id, token, identity) ||
      status.documentId !== identity.documentId ||
      status.sessionId !== identity.sessionId ||
      status.queryId !== queryId ||
      status.taskId !== taskId
    )
      return;
    if (status.state === "queued" || status.state === "running" || status.state === "cancelling") {
      updateQueryState(document.id, (current) => ({
        ...current,
        status:
          status.state === "queued"
            ? "queued"
            : status.state === "cancelling"
              ? "cancelling"
              : "running",
        progress: queryProgress(status),
      }));
      window.setTimeout(() => {
        if (!queryResponseIsCurrent(document.id, token, identity)) return;
        void backend.getQueryStatus(identity.documentId, identity.sessionId, queryId, taskId).then(
          (next) => void handleQueryStatus(document, plan, queryId, taskId, token, next),
          (error: unknown) => {
            if (!queryResponseIsCurrent(document.id, token, identity)) return;
            const normalized = toOpenFileError(error);
            updateQueryState(document.id, (current) => ({
              ...current,
              taskId: null,
              pendingQueryId: null,
              status: "failed",
              progress: null,
              errorCode: normalized.code,
              error: normalized.message,
            }));
          },
        );
      }, 150);
      return;
    }
    if (status.state === "complete") {
      try {
        const response = await backend.readQueryPage({
          ...identity,
          queryId,
          offset: 0,
          limit: document.page?.limit ?? 200,
          columns: queryPageProjection(status.columns, []),
        });
        if (!queryResponseIsCurrent(document.id, token, identity)) return;
        updateDocument(document.id, (current) => ({
          ...current,
          page: response.page,
          error: current.error?.code === "QueryPlanAdjusted" ? current.error : null,
        }));
        const notebookDraft = notebookDataDrafts.current.get(document.id);
        updateQueryState(document.id, (current) => ({
          ...current,
          draftPlan: notebookDraft ?? plan,
          committedPlan: plan,
          queryId,
          pendingQueryId: null,
          taskId: null,
          status: "idle",
          progress: null,
          error: null,
          errorCode: null,
          resultColumns: [...status.columns],
          findMatchCount: status.findMatchCount,
          findTarget: null,
          distinct: {},
        }));
        notebookDataDrafts.current.delete(document.id);
      } catch (error) {
        if (!queryResponseIsCurrent(document.id, token, identity)) return;
        const normalized = toOpenFileError(error);
        updateQueryState(document.id, (current) => ({
          ...current,
          taskId: null,
          pendingQueryId: null,
          status: "failed",
          progress: null,
          errorCode: normalized.code,
          error: normalized.message,
        }));
      }
      return;
    }
    if (status.state === "failed") {
      updateQueryState(document.id, (current) => ({
        ...current,
        taskId: null,
        pendingQueryId: null,
        status: "failed",
        progress: null,
        errorCode: status.error?.code ?? "QueryFailed",
        error: status.error?.message ?? "The query failed.",
      }));
      return;
    }
    updateQueryState(document.id, (current) => ({
      ...current,
      taskId: null,
      pendingQueryId: null,
      status: "idle",
      progress: null,
      error: null,
      errorCode: null,
    }));
  }

  function executeDocumentQuery(
    document: ViewerDocument,
    plan: QueryPlan,
    skipPreviousCancel = false,
  ) {
    if (!document.documentId || !document.sessionId || !document.summary) return;
    const current = queryStatesRef.current[document.id];
    if (!current && !skipPreviousCancel) return;
    if (!skipPreviousCancel && current.taskId && current.pendingQueryId) {
      void backend
        .cancelQuery(current.documentId, current.sessionId, current.pendingQueryId, current.taskId)
        .catch(() => undefined);
    }
    const queryId = `query-${crypto.randomUUID()}`;
    const taskId = `query-task-${crypto.randomUUID()}`;
    const token = nextRequest(queryRequests, document.id);
    updateQueryState(document.id, (state) => ({
      ...state,
      draftPlan: plan,
      pendingQueryId: queryId,
      taskId,
      status: "queued",
      progress: null,
      error: null,
      errorCode: null,
      findTarget: null,
    }));
    void backend
      .executeQuery({
        documentId: document.documentId,
        sessionId: document.sessionId,
        queryId,
        taskId,
        plan,
      })
      .then(
        (status) => void handleQueryStatus(document, plan, queryId, taskId, token, status),
        (error: unknown) => {
          const identity = { documentId: document.documentId!, sessionId: document.sessionId! };
          if (!queryResponseIsCurrent(document.id, token, identity)) return;
          const normalized = toOpenFileError(error);
          updateQueryState(document.id, (state) => ({
            ...state,
            taskId: null,
            pendingQueryId: null,
            status: "failed",
            progress: null,
            errorCode: normalized.code,
            error: normalized.message,
          }));
        },
      );
  }

  executeDocumentQueryRef.current = executeDocumentQuery;

  function cancelDocumentQuery(document: ViewerDocument) {
    const state = queryStates[document.id];
    if (!state?.taskId || !state.pendingQueryId) return;
    const token = queryRequests.current.get(document.id) ?? 0;
    updateQueryState(document.id, (current) => ({ ...current, status: "cancelling" }));
    void backend
      .cancelQuery(state.documentId, state.sessionId, state.pendingQueryId, state.taskId)
      .then(
        (status) =>
          void handleQueryStatus(
            document,
            state.draftPlan,
            state.pendingQueryId!,
            state.taskId!,
            token,
            status,
          ),
        (error: unknown) => {
          const normalized = toOpenFileError(error);
          updateQueryState(document.id, (current) => ({
            ...current,
            status: "failed",
            taskId: null,
            pendingQueryId: null,
            errorCode: normalized.code,
            error: normalized.message,
          }));
        },
      );
  }

  function loadDistinctValues(
    document: ViewerDocument,
    columnId: string,
    search: string,
    append: boolean,
  ) {
    const state = queryStates[document.id];
    if (!state) return;
    const existing = state.distinct[columnId];
    const offset = append && existing?.search === search ? existing.values.length : 0;
    const requestId = (existing?.requestId ?? 0) + 1;
    updateQueryState(document.id, (current) => ({
      ...current,
      distinct: {
        ...current.distinct,
        [columnId]: {
          values: append && existing?.search === search ? existing.values : [],
          search,
          loading: true,
          error: null,
          hasMore: existing?.hasMore ?? false,
          requestId,
        },
      },
    }));
    void backend
      .listDistinctValues({
        documentId: state.documentId,
        sessionId: state.sessionId,
        queryId: state.queryId,
        columnId,
        search: search.trim() || null,
        offset,
        limit: 100,
      })
      .then(
        (response) => {
          updateQueryState(document.id, (current) => {
            const active = current.distinct[columnId];
            if (
              !active ||
              active.requestId !== requestId ||
              current.sessionId !== response.sessionId ||
              current.queryId !== response.queryId
            )
              return current;
            const nextValues = response.values
              .filter((value) => !value.isNull && !value.isInvalid && value.value !== null)
              .map((value) => ({ value: value.value!, count: value.count }));
            return {
              ...current,
              distinct: {
                ...current.distinct,
                [columnId]: {
                  ...active,
                  values: append ? [...active.values, ...nextValues] : nextValues,
                  loading: false,
                  hasMore: response.hasMore,
                },
              },
            };
          });
        },
        (error: unknown) =>
          updateQueryState(document.id, (current) => {
            const active = current.distinct[columnId];
            return !active || active.requestId !== requestId
              ? current
              : {
                  ...current,
                  distinct: {
                    ...current.distinct,
                    [columnId]: {
                      ...active,
                      loading: false,
                      error: toOpenFileError(error).message,
                    },
                  },
                };
          }),
      );
  }

  function distinctValuesState(document: ViewerDocument, columnId: string): DistinctValuesState {
    const current = queryStates[document.id]?.distinct[columnId];
    return {
      values: current?.values ?? [],
      loading: current?.loading ?? false,
      error: current?.error ?? null,
      hasMore: current?.hasMore ?? false,
      onSearch: (search) => loadDistinctValues(document, columnId, search, false),
      onLoadMore: () => loadDistinctValues(document, columnId, current?.search ?? "", true),
    };
  }

  function findDocumentMatch(document: ViewerDocument, direction: "next" | "previous") {
    const state = queryStates[document.id];
    if (!state?.queryId || state.committedPlan.search?.mode !== "find" || !document.page) return;
    const fromResultOffset = state.findTarget?.row ?? document.page.offset;
    const fromMatchIndex = state.findTarget?.matchIndex ?? null;
    const token = queryRequests.current.get(document.id) ?? 0;
    const findToken = nextRequest(findRequests, document.id);
    const isCurrent = () =>
      queryRequests.current.get(document.id) === token &&
      findRequests.current.get(document.id) === findToken;
    void backend
      .findQueryMatch({
        documentId: state.documentId,
        sessionId: state.sessionId,
        queryId: state.queryId,
        fromResultOffset,
        fromMatchIndex,
        direction,
        wrap: true,
      })
      .then(async (response) => {
        if (!response.match || !isCurrent()) return;
        const offset =
          Math.floor(response.match.rowOffset / document.page!.limit) * document.page!.limit;
        const pageResponse = await backend.readQueryPage({
          documentId: state.documentId,
          sessionId: state.sessionId,
          queryId: state.queryId!,
          offset,
          limit: document.page!.limit,
          columns: queryPageProjection(
            [response.match.columnId, ...document.page!.columns],
            state.resultColumns,
          ),
        });
        if (!isCurrent()) return;
        updateDocument(document.id, (current) => ({ ...current, page: pageResponse.page }));
        updateQueryState(document.id, (current) => ({
          ...current,
          findTarget: {
            row: response.match!.rowOffset,
            columnId: response.match!.columnId,
            matchIndex: response.match!.matchIndex,
            key: `${state.queryId}:${response.match!.matchIndex}:${Date.now()}`,
          },
          findMatchCount: response.match!.totalMatches,
        }));
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return;
        const normalized = toOpenFileError(error);
        updateQueryState(document.id, (current) => ({
          ...current,
          status: "failed",
          errorCode: normalized.code,
          error: normalized.message,
        }));
      });
  }

  function cancelPreparedCsv(document: ViewerDocument): void {
    if (!document.documentId || !document.sessionId) return;
    const documentId = document.documentId;
    const sessionId = document.sessionId;
    clearCsvPreparationTask(document.id);
    const token = csvPreparationTokens.current.get(document.id) ?? 0;
    csvPreparationIdentities.current.set(document.id, `${documentId}\u0000${sessionId}`);
    setCsvPreparationStates((current) => {
      const state = current[document.id];
      if (!state || state.documentId !== documentId || state.sessionId !== sessionId)
        return current;
      return { ...current, [document.id]: { ...state, action: "cancelling" } };
    });

    const isCurrent = () => {
      const latest = documentsRef.current.find((candidate) => candidate.id === document.id);
      return (
        csvPreparationTokens.current.get(document.id) === token &&
        csvPreparationIdentities.current.get(document.id) === `${documentId}\u0000${sessionId}` &&
        latest?.documentId === documentId &&
        latest.sessionId === sessionId
      );
    };

    const fail = (error: unknown) => {
      if (!isCurrent()) return;
      setCsvPreparationStates((current) => {
        const previous = current[document.id];
        if (!previous || previous.sessionId !== sessionId) return current;
        return {
          ...current,
          [document.id]: {
            ...previous,
            action: null,
            requestError:
              error instanceof Error ? error.message : "CSV preparation cancellation failed.",
          },
        };
      });
    };

    const accept = (status: CsvPreparationStatus | null) => {
      if (
        !isCurrent() ||
        (status && (status.documentId !== documentId || status.sessionId !== sessionId))
      )
        return;
      const nextStatus =
        status ??
        ({
          documentId,
          sessionId,
          state: "cancelled",
          rowsScanned: 0,
          totalRows: null,
          sourceReadBytes: 0,
          totalBytes: 0,
          cacheOutputBytes: 0,
          navigationFrontierRow: 0,
          elapsedMs: 0,
          error: {
            code: "Cancelled",
            message: "CSV preparation was cancelled.",
          },
        } satisfies CsvPreparationStatus);
      setCsvPreparationStates((current) => {
        const previous = current[document.id];
        if (!previous || previous.sessionId !== sessionId) return current;
        return {
          ...current,
          [document.id]: {
            ...previous,
            status: nextStatus,
            action: nextStatus.state === "preparing" ? "cancelling" : null,
            requestError: null,
            dismissed: false,
          },
        };
      });
      if (nextStatus.state === "preparing") {
        csvPreparationTimers.current.set(
          document.id,
          window.setTimeout(() => {
            if (!isCurrent()) return;
            void backend.getCsvPreparationStatus(documentId, sessionId).then(accept, fail);
          }, 100),
        );
      }
    };

    void backend.cancelCsvPreparation(documentId, sessionId).then(accept, fail);
  }

  function retryPreparedCsv(document: ViewerDocument): void {
    if (document.documentId && document.sessionId) {
      startCsvPreparation(document.id, document.documentId, document.sessionId);
    }
  }

  function dismissPreparedCsv(document: ViewerDocument): void {
    setCsvPreparationStates((current) => {
      const state = current[document.id];
      if (!state || state.sessionId !== document.sessionId) return current;
      return { ...current, [document.id]: { ...state, dismissed: true } };
    });
  }

  async function cancelCsvScan(document: ViewerDocument) {
    if (
      !document.documentId ||
      !document.sessionId ||
      !document.summary ||
      !hasCapability(document.summary, "backgroundRowCount") ||
      document.summary.rowCountStatus.state !== "calculating"
    )
      return;
    const { generation } = document.summary.rowCountStatus;
    const requestId = nextRequest(statusRequests, document.id);
    updateDocument(document.id, (current) => ({ ...current, isCancellingCsv: true, error: null }));
    try {
      const raw = await backend.cancelDataFileTask(
        document.documentId,
        document.sessionId,
        generation,
      );
      const response = normalizedSummaryResponse(raw, document.documentId);
      if (
        statusRequests.current.get(document.id) === requestId &&
        response.documentId === document.documentId &&
        response.sessionId === document.sessionId
      )
        updateDocument(document.id, (current) => ({ ...current, summary: response.summary }));
    } catch (error) {
      if (statusRequests.current.get(document.id) === requestId)
        updateDocument(document.id, (current) => ({ ...current, error: toOpenFileError(error) }));
    } finally {
      if (statusRequests.current.get(document.id) === requestId)
        updateDocument(document.id, (current) => ({ ...current, isCancellingCsv: false }));
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentTab: WorkspaceTab) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const nextTab = tabs[(tabs.indexOf(currentTab) + direction + tabs.length) % tabs.length];
    if (activeDocument)
      updateDocument(activeDocument.id, (document) => ({ ...document, activeTab: nextTab }));
    else setEmptyActiveTab(nextTab);
    document.getElementById(domId(`tab-${nextTab}`))?.focus();
  }

  const closeDocument = useCallback(
    (id: string) => {
      const current = documentsRef.current;
      const index = current.findIndex((document) => document.id === id);
      if (index < 0) return;
      const closing = current[index];
      const closingDocuments =
        closing.status === "loading" && closing.openRequestId
          ? current.filter(
              (document) =>
                document.status === "loading" && document.openRequestId === closing.openRequestId,
            )
          : [closing];
      const closingIds = new Set(closingDocuments.map((document) => document.id));
      closingIds.forEach((documentId) => {
        clearCsvPreparationTask(documentId);
        csvPreparationIdentities.current.delete(documentId);
        csvDefaultsHandled.current.delete(documentId);
        csvValidationPolls.current.set(
          documentId,
          (csvValidationPolls.current.get(documentId) ?? 0) + 1,
        );
      });
      setCsvProfiles((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => !closingIds.has(id))),
      );
      setCsvProfileModes((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => !closingIds.has(id))),
      );
      setQueryStates((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => !closingIds.has(id))),
      );
      setCsvPreparationStates((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => !closingIds.has(id))),
      );
      setCsvProfileDialogDocumentId((current) =>
        current && closingIds.has(current) ? null : current,
      );
      for (const document of closingDocuments) {
        pageRequests.current.set(document.id, (pageRequests.current.get(document.id) ?? 0) + 1);
        statusRequests.current.set(document.id, (statusRequests.current.get(document.id) ?? 0) + 1);
        pollRequests.current.set(document.id, (pollRequests.current.get(document.id) ?? 0) + 1);
        queryRequests.current.set(document.id, (queryRequests.current.get(document.id) ?? 0) + 1);
        if (document.status === "loading") closedPendingIds.current.add(document.id);
      }
      if (closing.status === "loading" && closing.openRequestId) {
        let cancellation: Promise<void>;
        try {
          cancellation = backend.cancelOpenRequest(closing.openRequestId);
        } catch (error) {
          cancellation = Promise.reject(error);
        }
        cancelledOpeningRequestIds.current.add(closing.openRequestId);
        setOpeningCount((count) => Math.max(0, count - 1));
        closingDocuments.forEach((document) => {
          resolveDeferredOpened(document.path, closing.openRequestId!);
          registerPathClose(document.path, cancellation);
        });
        void cancellation.catch((error) => setGlobalError(toOpenFileError(error)));
      }
      const remaining = current.filter((document) => !closingIds.has(document.id));
      setDocuments((documents) => documents.filter((document) => !closingIds.has(document.id)));
      if (activeDocumentId !== null && closingIds.has(activeDocumentId)) {
        focusAfterClose.current = true;
        setActiveDocumentId(remaining[Math.min(index, remaining.length - 1)]?.id ?? null);
      }
      if (closing.documentId && closing.sessionId) {
        notebookAdapter.current?.retireFile(closing.documentId, closing.sessionId);
        const cleanup = backend.closeDataFile(closing.documentId, closing.sessionId);
        registerPathClose(closing.path, cleanup);
        void cleanup.catch((error) => setGlobalError(toOpenFileError(error)));
      }
    },
    [
      activeDocumentId,
      backend,
      clearCsvPreparationTask,
      registerPathClose,
      resolveDeferredOpened,
      setDocuments,
      setQueryStates,
    ],
  );

  const switchDocument = useCallback(
    (direction: number) => {
      const current = documentsRef.current;
      if (current.length === 0) return;
      const index = Math.max(
        0,
        current.findIndex((document) => document.id === activeDocumentId),
      );
      setActiveDocumentId(current[(index + direction + current.length) % current.length].id);
    },
    [activeDocumentId],
  );

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!runtimeActive) return;
      if (nonFileWorkspace || filePickerOpen) return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key === "Tab") {
        event.preventDefault();
        switchDocument(event.shiftKey ? -1 : 1);
      } else if (event.key.toLocaleLowerCase() === "w" && activeDocumentId) {
        event.preventDefault();
        closeDocument(activeDocumentId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeDocumentId,
    closeDocument,
    switchDocument,
    nonFileWorkspace,
    filePickerOpen,
    runtimeActive,
  ]);

  useEffect(() => {
    if (!runtimeActive) return;
    document.title = nonFileWorkspace
      ? `${sqlWorkspaceActive ? "SQL" : "Charts"} - Data Viewer`
      : summary
        ? `${summary.fileName} - Data Viewer`
        : "Data Viewer";
    if (nonFileWorkspace) return;
    const activeTabElement = document.getElementById(domId(`document-tab-${activeDocumentId}`));
    activeTabElement?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeDocumentId, nonFileWorkspace, sqlWorkspaceActive, summary, runtimeActive, domId]);

  useEffect(() => {
    if (!runtimeActive || !focusAfterClose.current) return;
    focusAfterClose.current = false;
    window.requestAnimationFrame(() => {
      const nextTab = document.getElementById(domId(`document-tab-${activeDocumentId}`));
      if (nextTab instanceof HTMLElement) nextTab.focus();
      else openButtonRef.current?.focus();
    });
  }, [activeDocumentId, documents.length, runtimeActive, domId]);

  function handleDocumentTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey) {
      const direction = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : null;
      if (direction !== null) {
        event.preventDefault();
        moveDocument(documents[index].id, direction);
      }
      return;
    }
    let next = index;
    if (event.key === "ArrowLeft") next = (index - 1 + documents.length) % documents.length;
    else if (event.key === "ArrowRight") next = (index + 1) % documents.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = documents.length - 1;
    else return;
    event.preventDefault();
    const target = documents[next];
    setActiveDocumentId(target.id);
    document.getElementById(domId(`document-tab-${target.id}`))?.focus();
  }

  async function applySettings(nextSettings: AppSettings, source: "app" | "copy" | "preset") {
    if (settingsSavingRef.current) {
      if (source === "preset") {
        setCopyPresetSaveError("Another settings change is still being saved.");
      }
      return;
    }
    settingsSavingRef.current = true;
    setSettingsSaving(true);
    if (source === "preset") {
      setCopyPresetSaving(true);
      setCopyPresetSaveError(null);
    } else {
      setSettingsSaveError(null);
    }
    try {
      const saved = await backend.updateSettings(parseAppSettings(nextSettings));
      setAppSettings(saved);
      setCopyPresetSaveError(null);
      if (source === "app") setSettingsDialogOpen(false);
      else if (source === "copy") setCopySettingsOpen(false);
    } catch (error) {
      const message = toOpenFileError(error).message;
      if (source === "preset") {
        setCopyPresetSaveError(`Copy preset was not changed. ${message}`);
      } else {
        setSettingsSaveError(message);
      }
    } finally {
      settingsSavingRef.current = false;
      setSettingsSaving(false);
      if (source === "preset") setCopyPresetSaving(false);
    }
  }

  function applyCopySettings(value: CopySettingsValue) {
    void applySettings(
      parseAppSettings({
        ...appSettings,
        copyPreset: value.preset,
        copyCustomOptions: value.customOptions,
      }),
      "copy",
    );
  }

  function selectCopyPreset(preset: CopyPreset) {
    void applySettings(
      parseAppSettings({
        ...appSettings,
        copyPreset: preset,
      }),
      "preset",
    );
  }

  function openApplicationSettings() {
    setSettingsSaveError(null);
    setQueryTempLoading(true);
    setQueryTempError(null);
    setQueryTempClearMessage(null);
    setCsvCacheClearMessage(null);
    void backend.getQueryTempUsage().then(
      (usage) => {
        setQueryTempUsage(usage);
        setQueryTempLoading(false);
      },
      (error: unknown) => {
        setQueryTempError(toOpenFileError(error).message);
        setQueryTempLoading(false);
      },
    );
    setSettingsDialogOpen(true);
  }

  function clearQueryTemp() {
    if (queryTempLoading || queryTempClearing || csvCacheClearing) return;
    setQueryTempClearing(true);
    setQueryTempError(null);
    setQueryTempClearMessage(null);
    void backend.clearQueryTemp().then(
      (result) => {
        setQueryTempClearMessage(
          `Inactive query data cleared. ${result.deletedBytes.toLocaleString()} bytes deleted; ${result.remainingUsage.queryTempBytes.toLocaleString()} query temporary bytes remain in use. Reusable CSV cache was kept.`,
        );
        if (result.orphanFailureCount > 0) {
          setQueryTempError(
            `${result.orphanFailureCount.toLocaleString()} inactive item${result.orphanFailureCount === 1 ? "" : "s"} could not be removed. ${result.cleanupFailures.join(" ")}`,
          );
        }
        void backend.getQueryTempUsage().then(
          (usage) => {
            setQueryTempUsage(usage);
            setQueryTempClearing(false);
          },
          (error: unknown) => {
            setQueryTempError(toOpenFileError(error).message);
            setQueryTempClearing(false);
          },
        );
      },
      (error: unknown) => {
        setQueryTempError(toOpenFileError(error).message);
        setQueryTempClearing(false);
      },
    );
  }

  function clearCsvCache() {
    if (queryTempLoading || queryTempClearing || csvCacheClearing) return;
    setCsvCacheClearing(true);
    setQueryTempError(null);
    setCsvCacheClearMessage(null);
    void backend.clearCsvCache().then(
      (result) => {
        const failures = result.cleanupFailures.length;
        setCsvCacheClearMessage(
          `CSV cache clear finished. ${result.deletedBytes.toLocaleString()} bytes in ${result.deletedEntries.toLocaleString()} ${result.deletedEntries === 1 ? "item" : "items"} deleted; ${result.skippedActiveBytes.toLocaleString()} bytes in ${result.skippedActiveEntries.toLocaleString()} active ${result.skippedActiveEntries === 1 ? "item was" : "items were"} skipped; ${result.remainingCacheBytes.toLocaleString()} bytes in ${result.remainingCacheEntries.toLocaleString()} ${result.remainingCacheEntries === 1 ? "item" : "items"} remain. Source CSV files were not changed.${failures > 0 ? ` ${failures.toLocaleString()} cleanup ${failures === 1 ? "failure" : "failures"}: ${result.cleanupFailures.join(" ")}` : ""}`,
        );
        if (failures > 0) {
          setQueryTempError(
            `${failures.toLocaleString()} CSV cache ${failures === 1 ? "item could" : "items could"} not be removed.`,
          );
        }
        void backend.getQueryTempUsage().then(
          (usage) => {
            setQueryTempUsage(usage);
            setCsvCacheClearing(false);
          },
          (error: unknown) => {
            setQueryTempError(toOpenFileError(error).message);
            setCsvCacheClearing(false);
          },
        );
      },
      (error: unknown) => {
        setQueryTempError(toOpenFileError(error).message);
        setCsvCacheClearing(false);
      },
    );
  }

  function openCopySettings() {
    setSettingsSaveError(null);
    setCopySettingsOpen(true);
  }

  function showCharts() {
    setChartsOpened(true);
    setSurface("charts");
  }

  function openDataSource(source: SqlSourceIdentity) {
    const document = [...documents, ...notebookReferenceFiles].find(
      (file) =>
        file.status === "ready" &&
        file.documentId === source.documentId &&
        file.sessionId === source.sessionId,
    );
    if (!document) return;
    if (
      !documents.some(
        (file) => file.documentId === source.documentId && file.sessionId === source.sessionId,
      )
    ) {
      if (documents.some((file) => file.id === document.id)) {
        setGlobalError(
          toOpenFileError(
            new Error(
              "A different version of this file is already open. Inspect this version in Source reference.",
            ),
          ),
        );
        return;
      }
      if (documents.length >= 64) {
        setGlobalError(
          toOpenFileError(new Error("Close a data file before opening another source in Data.")),
        );
        return;
      }
      void backend
        .readPage({
          documentId: source.documentId,
          sessionId: source.sessionId,
          offset: 0,
          limit: 256,
        })
        .then((page) => {
          if (
            !notebookReferenceFilesRef.current.some(
              (file) =>
                file.documentId === source.documentId && file.sessionId === source.sessionId,
            )
          )
            return;
          const next = { ...document, page };
          if (!documentsRef.current.some((file) => file.id === next.id)) {
            documentsRef.current = [...documentsRef.current, next];
            setDocuments(documentsRef.current);
          }
          notebookReferenceFilesRef.current = notebookReferenceFilesRef.current.filter(
            (file) => file.documentId !== source.documentId || file.sessionId !== source.sessionId,
          );
          setNotebookReferenceFiles(notebookReferenceFilesRef.current);
          setActiveDocumentId(next.id);
          setSurface("files");
          notebookChanged();
        })
        .catch((error) => setGlobalError(toOpenFileError(error)));
      return;
    }
    setActiveDocumentId(document.id);
    setSurface("files");
  }

  function openSqlTab(tabId: string) {
    setSqlNavigation({ id: ++workspaceNavigationSequence.current, kind: "tab", tabId });
    setSurface("sql");
  }

  function openFileInNewSqlTab(source: SqlSourceIdentity) {
    if (!canAddSqlTab) return;
    setSqlNavigation({ id: ++workspaceNavigationSequence.current, kind: "new", source });
    setSurface("sql");
  }

  const finishSqlNavigation = useCallback((id: number) => {
    setSqlNavigation((pending) => (pending?.id === id ? null : pending));
  }, []);
  const finishChartNavigation = useCallback((id: number) => {
    setChartNavigation((pending) => (pending?.id === id ? null : pending));
  }, []);

  function openRelatedChart(chart: RelatedChart) {
    setChartNavigation({
      id: ++workspaceNavigationSequence.current,
      sheetId: chart.sheetId,
      cardId: chart.cardId,
    });
    showCharts();
  }

  function renderFileReference(
    source: SqlSourceIdentity,
    active: boolean,
    columns?: readonly ChartColumn[],
    sqlTabId?: string,
    chartColumnIds?: readonly string[],
  ) {
    if (sqlTabId !== undefined)
      return (
        <SqlSourceDeck
          source={source}
          active={runtimeActive && active}
          renderSource={(retained, visible) => renderSqlSourceData(retained, visible, sqlTabId)}
        />
      );
    const document = [...documents, ...notebookReferenceFiles].find(
      (file) =>
        file.status === "ready" &&
        file.documentId === source.documentId &&
        file.sessionId === source.sessionId,
    );
    if (!document?.summary) return <p role="status">This file is no longer open.</p>;
    const blocked = isCsvDataInteractionBlocked(
      source.documentId,
      document.summary,
      csvPreparationStates[document.id] ?? null,
    );
    return (
      <WorkspaceReference
        active={runtimeActive && active}
        key={JSON.stringify([
          source.documentId,
          source.sessionId,
          columns?.map(({ id }) => id),
          blocked,
          chartColumnIds,
        ])}
        name={documentTabLabel(document, documents)}
        kind="file"
        columns={columns ?? chartColumns(document.summary)}
        chartColumnIds={chartColumnIds}
        rowCount={document.summary.rowCount}
        label={blocked ? "Preparing CSV data…" : undefined}
        readPreview={
          blocked
            ? undefined
            : (limit, projection) =>
                backend.readPage({
                  documentId: source.documentId,
                  sessionId: source.sessionId,
                  offset: 0,
                  limit,
                  columns: projection,
                })
        }
        open={{ label: "Open in Data", run: () => openDataSource(source) }}
        linkedCharts={
          sqlTabId && (
            <LinkedCharts
              charts={relatedCharts.filter(({ sqlSourceId }) => sqlSourceId === `sql:${sqlTabId}`)}
              onOpen={openRelatedChart}
            />
          )
        }
      />
    );
  }

  function renderSqlSourceData(source: SqlSourceIdentity, active: boolean, sqlTabId: string) {
    const document = [...documents, ...notebookReferenceFiles].find(
      (file) =>
        file.status === "ready" &&
        file.documentId === source.documentId &&
        file.sessionId === source.sessionId,
    );
    if (!document?.summary) return <p role="status">This file is no longer open.</p>;
    return (
      <SqlSourceData
        source={{ documentId: source.documentId, sessionId: source.sessionId }}
        summary={document.summary}
        backend={backend}
        settings={appSettings}
        active={runtimeActive && active}
        blocked={isCsvDataInteractionBlocked(
          source.documentId,
          document.summary,
          csvPreparationStates[document.id] ?? null,
        )}
        onOpenCopySettings={openCopySettings}
        onOpenData={() => openDataSource(source)}
        linkedCharts={
          <LinkedCharts
            charts={relatedCharts.filter(({ sqlSourceId }) => sqlSourceId === `sql:${sqlTabId}`)}
            onOpen={openRelatedChart}
          />
        }
      />
    );
  }

  function renderChartReference(
    binding: ChartBinding,
    resolved: ResolvedSource,
    active: boolean,
    chartColumnIds: readonly string[],
  ) {
    if (resolved.status !== "ready") {
      return (
        <p role="status">
          {resolved.status === "waiting"
            ? "Run the query to preview its result."
            : "This source is disconnected."}
        </p>
      );
    }
    const { source, columns } = resolved;
    if (source.kind === "file")
      return renderFileReference(source, active, columns, undefined, chartColumnIds);
    if (binding.kind === "block") {
      const origin = binding.block.origin;
      const originalFile =
        origin?.kind === "file" &&
        documents.some(
          ({ documentId, sessionId }) =>
            documentId === origin.documentId && sessionId === origin.sessionId,
        );
      const originalSql =
        origin?.kind === "sql" &&
        sqlChartSources.find(
          ({ source }) =>
            source?.kind === "sql" &&
            source.resultId === origin.resultId &&
            source.runId === origin.runId,
        );
      return (
        <WorkspaceReference
          active={runtimeActive && active}
          key={JSON.stringify([binding.block.blockId, chartColumnIds])}
          name={binding.block.name}
          kind="selection"
          columns={columns}
          chartColumnIds={chartColumnIds}
          rowCount={binding.block.rowCount}
          label={
            origin?.kind === "sql" ? "Pinned SQL result selection" : "Snapshot of selected cells"
          }
          readPreview={(limit, projection) =>
            chartTransport.readBlockPreview(binding.block.blockId, limit, projection)
          }
          open={
            originalFile && origin.kind === "file"
              ? { label: "Open Original File", run: () => openDataSource(origin) }
              : originalSql
                ? { label: "Open Original SQL Tab", run: () => openSqlTab(originalSql.id.slice(4)) }
                : undefined
          }
        />
      );
    }
    if (source.kind !== "sql") return null;
    const tab =
      binding.kind === "follow" || binding.kind === "pinned"
        ? sqlChartSources.find(({ id }) => id === binding.sourceId)
        : undefined;
    const currentResult =
      tab?.source?.kind === "sql" &&
      tab.source.runId === source.runId &&
      tab.source.resultId === source.resultId;
    const sqlReference = binding.kind === "pinned" ? binding.sqlReference : tab?.sqlReference;
    const sqlApi = backend.sqlWorkspace;
    return (
      <WorkspaceReference
        active={runtimeActive && active}
        key={JSON.stringify([source.runId, source.resultId, source.viewId, chartColumnIds])}
        name={resolved.name}
        kind="sql"
        columns={columns}
        chartColumnIds={chartColumnIds}
        label={binding.kind === "pinned" ? "Pinned result" : "Latest result"}
        statement={sqlReference?.statement}
        readPreview={
          sqlApi
            ? (limit, projection) =>
                sqlApi.readPage({
                  runId: source.runId,
                  resultId: source.resultId,
                  offset: 0,
                  limit,
                  columns: projection,
                  ...(source.viewId ? { viewId: source.viewId } : {}),
                })
            : undefined
        }
        open={
          currentResult && tab
            ? { label: "Open in SQL", run: () => openSqlTab(tab.id.slice(4)) }
            : undefined
        }
      />
    );
  }

  function sendToCharts(sourceId: string) {
    if (capturingChart.current) return;
    if (chartSeed) {
      showCharts();
      return;
    }
    setChartSeed({ id: `chart-seed-${++chartSequence.current}`, sourceId });
    showCharts();
  }

  async function captureChartSelection(
    source: ChartLiveSource,
    selection: ChartSelection,
    columns: ChartColumn[],
    label: string,
    totalFileRows?: number | null,
  ) {
    if (capturingChart.current) return;
    if (chartSeed) {
      setChartCaptureStatus({ busy: false, message: "Finish the current chart selection first." });
      return;
    }
    const selected = selection.columnIds.flatMap(
      (id) => columns.find((column) => column.id === id) ?? [],
    );
    if (!selected.length || selected.length !== selection.columnIds.length) return;
    const rowCount = selection.rowEndExclusive - selection.rowStart;
    const cellCount = rowCount * selected.length;
    if (
      (source.kind !== "sql" && cellCount > MAX_CHART_BLOCK_CELLS) ||
      selected.length > MAX_CHART_BLOCK_COLUMNS
    ) {
      if (
        source.kind === "file" &&
        !source.queryId &&
        selection.rowStart === 0 &&
        rowCount === totalFileRows &&
        selected.length <= MAX_CHART_BLOCK_COLUMNS
      ) {
        setChartSeed({
          id: `chart-seed-${++chartSequence.current}`,
          sourceId: fileChartId(source.documentId),
          fileSelection: {
            sessionId: source.sessionId,
            columnIds: selection.columnIds,
            rowCount,
          },
        });
        setChartCaptureStatus(null);
        showCharts();
        return;
      }
      setChartCaptureStatus({
        busy: false,
        message: `Selected ${cellCount.toLocaleString()} cells across ${selected.length.toLocaleString()} columns. A fixed chart selection supports up to ${MAX_CHART_BLOCK_CELLS.toLocaleString()} cells and ${MAX_CHART_BLOCK_COLUMNS} columns. Select a smaller range or send the entire source to Charts.`,
      });
      return;
    }
    const id = `chart-block-${crypto.randomUUID()}`;
    const sqlSelection =
      source.kind === "sql"
        ? notebookSql.current
            ?.capture()
            .tabs.find(
              (tab) =>
                tab.state.result?.status.runId === source.runId &&
                tab.state.result.status.resultId === source.resultId,
            )?.state
        : undefined;
    if (sqlSelection?.result) notebookAdapter.current?.observeResult(sqlSelection.result);
    const selectionPlan =
      source.kind === "file"
        ? (Object.values(queryStatesRef.current).find(
            (query) =>
              query.documentId === source.documentId && query.sessionId === source.sessionId,
          )?.committedPlan ?? null)
        : (sqlSelection?.committedPlan ?? null);
    const capturedSelectionPlan = selectionPlan ? structuredClone(selectionPlan) : null;
    const capture = { id, cancelled: false, source };
    capturingChart.current = capture;
    setChartCaptureStatus({
      busy: true,
      message: source.kind === "sql" ? "Linking selected result rows…" : "Capturing selected rows…",
    });
    try {
      await chartTransport.capture({ requestId: id, source, selection });
      notebookAdapter.current?.recordBlockOrigin(id, source, selection, capturedSelectionPlan);
      if (capture.cancelled) {
        await chartTransport.releaseBlock(id);
        return;
      }
      setChartSeed({
        id,
        block: {
          blockId: id,
          name: label,
          columns: selected,
          rowCount,
          origin: source,
        },
      });
      showCharts();
      setChartCaptureStatus(null);
    } catch (cause) {
      if (!capture.cancelled)
        setChartCaptureStatus({
          busy: false,
          message: cause instanceof Error ? cause.message : String(cause),
        });
    } finally {
      capturingChart.current = null;
    }
  }

  function notebookFiles(): NotebookLiveFile[] {
    return documentsRef.current.flatMap((document) =>
      document.status === "ready" && document.documentId && document.sessionId && document.summary
        ? [
            {
              id: document.id,
              documentId: document.documentId,
              sessionId: document.sessionId,
              summary: document.summary,
              activeTab: document.activeTab,
              profile: notebookCsvProfiles.current.get(
                JSON.stringify([document.documentId, document.sessionId]),
              ),
              draftPlan: queryStatesRef.current[document.id]?.draftPlan,
              committedPlan: queryStatesRef.current[document.id]?.committedPlan,
              grid: notebookGridViews.current[document.id],
              unresolvedView: notebookUnresolvedViews.current[document.id],
            },
          ]
        : [],
    );
  }
  for (const file of notebookFiles())
    if (
      file.summary.sessionId === file.sessionId &&
      ["csv", "parquet", "oesHdf5", "oefH5"].includes(file.summary.format)
    ) {
      if (file.summary.format === "csv")
        notebookCsvSources.current.add(JSON.stringify([file.documentId, file.sessionId]));
      notebookAdapter.current.observeFile(file);
    }
  for (const file of notebookReferenceFiles)
    if (file.documentId && file.sessionId && file.summary) {
      if (file.summary.format === "csv")
        notebookCsvSources.current.add(JSON.stringify([file.documentId, file.sessionId]));
      notebookAdapter.current.observeFile({
        id: file.id,
        documentId: file.documentId,
        sessionId: file.sessionId,
        summary: file.summary,
        activeTab: file.activeTab,
      });
    }
  notebookProfileReader.current = (documentId, sessionId) => {
    const token = JSON.stringify([documentId, sessionId]);
    const cached = notebookCsvProfiles.current.get(token);
    if (cached) return Promise.resolve({ documentId, sessionId, profile: cached });
    const previous = notebookCsvPending.current.get(token);
    if (previous) return previous;
    const pending = Promise.resolve()
      .then(() => rawBackend.getCsvProfile(documentId, sessionId))
      .then((response) => {
        if (!response || response.documentId !== documentId || response.sessionId !== sessionId)
          throw new Error("CSV settings belong to a different source generation.");
        notebookCsvProfiles.current.set(token, response.profile);
        notebookAdapter.current?.provideCsvProfile(documentId, sessionId, response.profile);
        notebookChanged();
        return response;
      })
      .finally(() => {
        notebookCsvPending.current.delete(token);
      });
    notebookCsvPending.current.set(token, pending);
    return pending;
  };
  notebookFetchProfile.current = async (documentId, sessionId) => {
    if (notebookCsvSources.current.has(JSON.stringify([documentId, sessionId])))
      await notebookProfileReader.current(documentId, sessionId);
  };
  const notebookPreparationKey = JSON.stringify(
    Object.entries(csvPreparationStates).map(([id, state]) => [id, state.status?.state]),
  );
  useEffect(() => {
    for (const file of notebookFiles())
      if (file.summary.format === "csv" && csvPreparationStates[file.id]?.status?.state === "ready")
        void notebookFetchProfile.current(file.documentId, file.sessionId).catch(() => {});
    // Session metadata is cached independently from the editable CSV profile dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notebookFileKey, notebookPreparationKey]);
  function captureNotebook() {
    if (documentsRef.current.some((document) => document.status === "loading"))
      throw new Error("Finish opening files before saving the notebook.");
    if (documentsRef.current.some((document) => document.isConfiguringCsv))
      throw new Error("Finish applying CSV settings before saving the notebook.");
    if (backend.sqlWorkspace && !notebookSql.current)
      throw new Error("The SQL workspace is loading. Try saving when it is ready.");
    if (chartsOpened && !notebookCharts.current)
      throw new Error("Charts are loading. Try saving when they are ready.");
    const sql = notebookSql.current?.capture(),
      charts = notebookCharts.current?.capture();
    const adapter = notebookAdapter.current!;
    const captured = adapter.capture({
      files: notebookFiles(),
      openFileIds: documentsRef.current.map((document) => document.id),
      sql,
      charts,
      surface,
      activeFile: activeDocumentId,
    });
    const pendingSources: ChartLiveSource[] = [
      ...(charts?.pendingResults ?? []),
      ...(capturingChart.current?.source ? [capturingChart.current.source] : []),
      ...(chartSeed?.block?.origin ? [chartSeed.block.origin] : []),
      ...(chartSeed?.fileSelection && chartSeed.sourceId?.startsWith("file:")
        ? [
            {
              kind: "file" as const,
              documentId: chartSeed.sourceId.slice(5),
              sessionId: chartSeed.fileSelection.sessionId,
            },
          ]
        : []),
    ];
    adapter.prune(
      captured.workspace,
      pendingSources,
      sql?.tabs.flatMap((tab) =>
        tab.state.pendingExecution ? [tab.state.pendingExecution.tables] : [],
      ) ?? [],
    );
    notebookSql.current?.pruneHistory?.(adapter.metadataResultIds());
    const sourceKeys = adapter.metadataSourceKeys();
    const retainedReferences = notebookReferenceFilesRef.current.filter((file) =>
      sourceKeys.has(JSON.stringify([file.documentId, file.sessionId])),
    );
    if (retainedReferences.length !== notebookReferenceFilesRef.current.length) {
      const removed = notebookReferenceFilesRef.current.filter(
        (file) => !retainedReferences.includes(file),
      );
      notebookReferenceFilesRef.current = retainedReferences;
      setNotebookReferenceFiles(retainedReferences);
      for (const file of removed)
        if (file.documentId && file.sessionId)
          void backend.closeDataFile(file.documentId, file.sessionId).catch(() => {});
    }
    for (const token of notebookCsvProfiles.current.keys())
      if (!sourceKeys.has(token)) notebookCsvProfiles.current.delete(token);
    for (const token of notebookCsvSources.current)
      if (!sourceKeys.has(token)) notebookCsvSources.current.delete(token);
    return captured;
  }
  async function clearNotebook(replacing = false) {
    const pendingSeed = chartSeedRef.current?.block;
    const seedAccepted =
      pendingSeed &&
      notebookCharts.current
        ?.capture()
        .sheets.some((sheet) =>
          sheet.cards.some(
            (card) =>
              card.binding?.kind === "block" && card.binding.block.blockId === pendingSeed.blockId,
          ),
        );
    const seedCleanup =
      pendingSeed && !seedAccepted
        ? chartTransport.releaseBlock(pendingSeed.blockId)
        : Promise.resolve();
    const chartCleanup = notebookCharts.current?.dispose?.() ?? Promise.resolve();
    notebookSql.current?.retire?.();
    const capture = capturingChart.current;
    if (capture) {
      capture.cancelled = true;
      void chartTransport.cancel(capture.id).catch(() => {});
    }
    const previous = [...documentsRef.current, ...notebookReferenceFilesRef.current];
    for (const document of previous) {
      clearCsvPreparationTask(document.id);
      pageRequests.current.set(document.id, (pageRequests.current.get(document.id) ?? 0) + 1);
      statusRequests.current.set(document.id, (statusRequests.current.get(document.id) ?? 0) + 1);
      pollRequests.current.set(document.id, (pollRequests.current.get(document.id) ?? 0) + 1);
      queryRequests.current.set(document.id, (queryRequests.current.get(document.id) ?? 0) + 1);
      if (document.openRequestId) {
        closedPendingIds.current.add(document.id);
        void Promise.resolve()
          .then(() => backend.cancelOpenRequest(document.openRequestId!))
          .catch(() => {});
      }
    }
    documentsRef.current = [];
    queryStatesRef.current = {};
    setDocuments([]);
    setActiveDocumentId(null);
    setQueryStates({});
    setCsvProfiles({});
    setCsvProfileModes({});
    setCsvPreparationStates({});
    setChartSeed(null);
    setSqlChartSources([]);
    setRelatedCharts([]);
    setSqlNavigation(null);
    setChartNavigation(null);
    setGlobalError(null);
    setOpeningCount(0);
    setSurface("files");
    notebookSql.current = null;
    notebookCharts.current = null;
    notebookGridViews.current = {};
    notebookDataDrafts.current.clear();
    notebookUnresolvedViews.current = {};
    setNotebookViewReview(null);
    setNotebookDataEpochs({});
    notebookReferenceFilesRef.current = [];
    setNotebookReferenceFiles([]);
    if (!replacing) notebookAdapter.current = new NotebookRuntimeAdapter();
    setNotebookInitial(null);
    setChartsOpened(false);
    setNotebookEpoch((epoch) => epoch + 1);
    await Promise.all([
      seedCleanup,
      chartCleanup,
      ...previous
        .filter((document) => document.documentId && document.sessionId)
        .map((document) =>
          Promise.resolve()
            .then(() => backend.closeDataFile(document.documentId!, document.sessionId!))
            .catch(() => {}),
        ),
    ]);
    notebookChanged();
  }
  function prepareRestoreNotebook(opened: NotebookOpenResponse) {
    const adapter = new NotebookRuntimeAdapter(opened);
    const initial = restoreNotebookStates(opened);
    const gridViews: Record<string, NotebookGridView> = {};
    const unresolvedViews: Record<string, NonNullable<NotebookDataState["unresolvedView"]>> = {};
    const csvDefaultFiles: string[] = [];
    const drafts = new Map<string, QueryPlan>();
    const queries: { document: ViewerDocument; plan: QueryPlan }[] = [];
    const next: ViewerDocument[] = opened.workspace.state.data.map((data) => {
      const source = opened.workspace.sources.find((item) => item.id === data.sourceId);
      if (!source) throw new Error("The notebook data view references a missing source.");
      const imported = opened.sources.find((item) => item.sourceId === source.id);
      const runtime = opened.runtime.sources.find((item) => item.sourceId === source.id);
      const ready = imported?.state === "ready" && imported.summary && imported.page && runtime;
      if (source.csv) csvDefaultFiles.push(data.fileId);
      const view = data.view;
      if (data.unresolvedView) unresolvedViews[data.fileId] = data.unresolvedView;
      gridViews[data.fileId] = remapGrid(
        view.grid,
        source.columns.map((column) => column.id),
        runtime?.columnIds ?? source.columns.map((column) => column.id),
      );
      return {
        id: data.fileId,
        documentId: runtime?.documentId ?? null,
        sessionId: runtime?.sessionId ?? null,
        openRequestId: null,
        path: imported?.summary?.path ?? source.path ?? source.label,
        label: source.label,
        status: ready ? "ready" : "error",
        summary: imported?.summary ?? null,
        page: imported?.page ?? null,
        activeTab: data.activeTab,
        isPageLoading: false,
        isConfiguringCsv: false,
        isCancellingCsv: false,
        error: ready
          ? null
          : {
              code: "NotebookSourceUnavailable",
              message: `${source.label}: ${imported?.state === "changed" ? "the file has changed since this notebook was saved" : imported?.state === "schemaChanged" ? "the file's columns have changed" : "the source file could not be found"}. Use Locate file to reconnect it. Any results included in the notebook remain available.`,
              retry: { kind: "open" },
            },
      };
    });
    const referenceFiles = opened.runtime.sources.flatMap((runtime) => {
      if (
        next.some(
          (file) => file.documentId === runtime.documentId && file.sessionId === runtime.sessionId,
        )
      )
        return [];
      const source = opened.workspace.sources.find((item) => item.id === runtime.sourceId);
      const imported = opened.sources.find((item) => item.sourceId === runtime.sourceId);
      return source && imported?.summary && imported.state === "ready"
        ? [
            {
              id: source.fileId,
              documentId: runtime.documentId,
              sessionId: runtime.sessionId,
              summary: imported.summary,
              page: null,
              path: imported.summary.path,
              label: source.label,
              openRequestId: null,
              status: "ready" as const,
              activeTab: "data" as const,
              isPageLoading: false,
              isConfiguringCsv: false,
              isCancellingCsv: false,
              error: null,
            },
          ]
        : [];
    });
    const queryRestore: Record<string, QueryUiState> = {};
    for (const document of next) {
      const data = opened.workspace.state.data.find((item) => item.fileId === document.id)!;
      const source = opened.workspace.sources.find((item) => item.id === data.sourceId)!;
      const runtime = opened.runtime.sources.find((item) => item.sourceId === source.id);
      if (!runtime || !document.summary) continue;
      const from = source.columns.map((column) => column.id),
        to = runtime.columnIds;
      const committed = remapPlan(data.view.committedPlan, from, to);
      queryRestore[document.id] = {
        ...createQueryUiState(runtime.documentId, runtime.sessionId),
        draftPlan: remapPlan(data.view.draftPlan, from, to),
        committedPlan: committed,
      };
      if (
        committed.filters.length ||
        committed.sort.length ||
        committed.search ||
        committed.projection.length
      ) {
        drafts.set(document.id, remapPlan(data.view.draftPlan, from, to));
        queries.push({ document, plan: committed });
      }
    }
    const activeFile = opened.workspace.state.active.fileId ?? next[0]?.id ?? null;
    const restoredSurface =
      opened.workspace.state.active.workspace === "data"
        ? "files"
        : opened.workspace.state.active.workspace;
    return async () => {
      // All transformations above completed before native commit. Cleanup is
      // best effort; publish only the already prepared state in this task.
      const cleanup = clearNotebook(true).catch(() => {});
      notebookAdapter.current = adapter;
      notebookGridViews.current = gridViews;
      notebookUnresolvedViews.current = unresolvedViews;
      notebookDataDrafts.current = drafts;
      csvDefaultFiles.forEach((id) => csvDefaultsHandled.current.add(id));
      documentsRef.current = next;
      setDocuments(next);
      setActiveDocumentId(activeFile);
      notebookReferenceFilesRef.current = referenceFiles;
      setNotebookReferenceFiles(referenceFiles);
      setNotebookInitial(initial);
      setChartsOpened(initial.charts.sheets.length > 0);
      setSurface(restoredSurface);
      queryStatesRef.current = queryRestore;
      setQueryStates(queryRestore);
      setNotebookEpoch((epoch) => epoch + 1);
      notebookChanged();
      for (const query of queries)
        window.setTimeout(() => executeDocumentQueryRef.current(query.document, query.plan), 0);
      await cleanup;
    };
  }
  async function restoreNotebook(opened: NotebookOpenResponse) {
    await prepareRestoreNotebook(opened)();
  }
  async function relinkNotebook(previousSourceId: string, response: NotebookRelinkResponse) {
    const runtime = response.runtime;
    if (
      !runtime ||
      response.opened.state !== "ready" ||
      !response.opened.summary ||
      !response.opened.page
    )
      return;
    const captured = captureNotebook();
    const source = captured.workspace.sources.find((item) => item.id === previousSourceId);
    if (!source) return;
    const oldRuntime = captured.runtime.sources.find((item) => item.sourceId === source.id);
    const currentData = captured.workspace.state.data.find((data) => data.sourceId === source.id);
    const currentDocument = documentsRef.current.find(
      (document) =>
        document.id === currentData?.fileId ||
        (oldRuntime &&
          document.documentId === oldRuntime.documentId &&
          document.sessionId === oldRuntime.sessionId),
    );
    if (currentDocument) {
      queryRequests.current.set(
        currentDocument.id,
        (queryRequests.current.get(currentDocument.id) ?? 0) + 1,
      );
      pageRequests.current.set(
        currentDocument.id,
        (pageRequests.current.get(currentDocument.id) ?? 0) + 1,
      );
      const document: ViewerDocument = {
        ...currentDocument,
        path: response.opened.summary.path,
        documentId: runtime.documentId,
        sessionId: runtime.sessionId,
        summary: response.opened.summary,
        page: response.opened.page,
        status: "ready",
        error: null,
      };
      documentsRef.current = documentsRef.current.map((item) =>
        item.id === currentDocument.id ? document : item,
      );
      setDocuments(documentsRef.current);
    } else {
      const linked: ViewerDocument = {
        id: response.source.fileId,
        path: response.opened.summary.path,
        label: response.source.label,
        documentId: runtime.documentId,
        sessionId: runtime.sessionId,
        summary: response.opened.summary,
        page: null,
        status: "ready",
        activeTab: "data",
        error: null,
        openRequestId: null,
        isPageLoading: false,
        isConfiguringCsv: false,
        isCancellingCsv: false,
      };
      notebookReferenceFilesRef.current = [
        ...notebookReferenceFilesRef.current.filter(
          (file) =>
            file.documentId !== oldRuntime?.documentId || file.sessionId !== oldRuntime?.sessionId,
        ),
        linked,
      ];
      setNotebookReferenceFiles(notebookReferenceFilesRef.current);
    }
    // A full semantic remap preserves editor drafts, aliases and every card's persistent ID.
    const sqlRuntime = notebookSql.current?.capture();
    const chartRuntime = notebookCharts.current?.capture();
    const previousAdapter = notebookAdapter.current!;
    const currentResults = (sqlRuntime?.history ?? []).flatMap((result) => {
      const mapping = captured.runtime.results.find(
        (item) =>
          item.runId === result.status.runId && item.runtimeResultId === result.status.resultId,
      );
      return mapping
        ? [
            {
              resultId: mapping.resultId,
              status: result.status,
              summary: result.summary,
              page: result.page,
            },
          ]
        : [];
    });
    const changedId = source.id !== response.source.id;
    const notebookWorkspace = captured.workspace;
    if (changedId) {
      notebookWorkspace.state.data = notebookWorkspace.state.data.map((item) => {
        if (item.sourceId !== source.id) return item;
        const mapping = suggestViewMapping(item.view, source.columns, response.source.columns);
        const resolved = Object.values(mapping).every(Boolean);
        const view = resolved
          ? applyViewMapping(item.view, mapping, response.source.columns)
          : {
              draftPlan: EMPTY_QUERY_PLAN,
              committedPlan: EMPTY_QUERY_PLAN,
              grid: { order: [], hidden: [], widths: {} },
            };
        const unresolvedView =
          item.unresolvedView ??
          (!resolved
            ? {
                sourceId: source.id,
                view: item.view,
                reason:
                  "The source schema changed. Saved filters, sorting and column layout need review.",
              }
            : undefined);
        return {
          ...item,
          sourceId: response.source.id,
          view,
          ...(unresolvedView ? { unresolvedView } : {}),
        };
      });
      notebookWorkspace.state.sql = notebookWorkspace.state.sql.map((tab) => ({
        ...tab,
        bindings: tab.bindings.map((binding) =>
          binding.sourceId === source.id ? { ...binding, sourceId: response.source.id } : binding,
        ),
      }));
      notebookWorkspace.state.charts = notebookWorkspace.state.charts.map((sheet) => ({
        ...sheet,
        cards: sheet.cards.map((card) =>
          card.binding?.kind === "file" && card.binding.sourceId === source.id
            ? {
                ...card,
                binding: { ...card.binding, sourceId: response.source.id },
                view: null,
                semanticDetail: undefined,
                plotDomain: undefined,
              }
            : card,
        ),
      }));
    }
    const pseudo: NotebookOpenResponse = {
      stageId: "relink",
      workspace: {
        ...notebookWorkspace,
        sources: changedId
          ? [...notebookWorkspace.sources, response.source]
          : notebookWorkspace.sources.map((item) =>
              item.id === source.id ? response.source : item,
            ),
      },
      runtime: {
        ...captured.runtime,
        sources: [
          ...captured.runtime.sources.filter((item) => item.sourceId !== source.id),
          runtime,
        ],
      },
      sources: captured.workspace.sources.map((item) => {
        if (item.id === source.id) return response.opened;
        const mapped = captured.runtime.sources.find((entry) => entry.sourceId === item.id);
        const document = documentsRef.current.find(
          (entry) =>
            entry.documentId === mapped?.documentId && entry.sessionId === mapped?.sessionId,
        );
        return {
          sourceId: item.id,
          state: document ? ("ready" as const) : ("missing" as const),
          summary: document?.summary ?? null,
          page: document?.page ?? null,
          table: null,
        };
      }),
      results: currentResults,
      diagnostics: response.diagnostics,
      target: { path: "", fingerprint: { bytes: "0", modifiedNs: null, sha256: "" } },
    };
    const relinkedState = restoreNotebookStates(pseudo);
    const liveTabIds = new Map(
      (sqlRuntime?.tabs ?? []).map((tab) => [previousAdapter.stable("tab", tab.id), tab.id]),
    );
    relinkedState.sql.tabs = relinkedState.sql.tabs.map((tab) => ({
      ...tab,
      id: liveTabIds.get(tab.id) ?? tab.id,
    }));
    relinkedState.sql.activeId =
      liveTabIds.get(relinkedState.sql.activeId) ?? relinkedState.sql.activeId;
    const liveSheetIds = new Map(
      (chartRuntime?.sheets ?? []).map((sheet) => [
        previousAdapter.stable("sheet", sheet.id),
        sheet.id,
      ]),
    );
    const liveCardIds = new Map(
      (chartRuntime?.sheets.flatMap((sheet) => sheet.cards) ?? []).map((card) => [
        previousAdapter.stable("card", card.id),
        card.id,
      ]),
    );
    relinkedState.charts.sheets = relinkedState.charts.sheets.map((sheet) => ({
      ...sheet,
      id: liveSheetIds.get(sheet.id) ?? sheet.id,
      cards: sheet.cards.map((card) => ({
        ...card,
        id: liveCardIds.get(card.id) ?? card.id,
        binding:
          card.binding?.kind === "follow"
            ? {
                ...card.binding,
                sourceId: `sql:${liveTabIds.get(card.binding.sourceId.slice(4)) ?? card.binding.sourceId.slice(4)}`,
              }
            : card.binding,
      })),
    }));
    relinkedState.charts.active =
      liveSheetIds.get(relinkedState.charts.active) ?? relinkedState.charts.active;
    relinkedState.charts.selected = Object.fromEntries(
      Object.entries(relinkedState.charts.selected).map(([id, value]) => [
        liveSheetIds.get(id) ?? id,
        value ? (liveCardIds.get(value) ?? value) : undefined,
      ]),
    );
    const remapCardRecord = <T,>(record: Record<string, T> | undefined): Record<string, T> =>
      Object.fromEntries(
        Object.entries(record ?? {}).map(([id, value]) => [liveCardIds.get(id) ?? id, value]),
      );
    relinkedState.charts.views = remapCardRecord(relinkedState.charts.views);
    relinkedState.charts.semanticDetails = remapCardRecord(relinkedState.charts.semanticDetails);
    relinkedState.charts.plotDomains = remapCardRecord(relinkedState.charts.plotDomains);
    relinkedState.charts.viewSources = remapCardRecord(relinkedState.charts.viewSources);
    notebookAdapter.current = previousAdapter.relinked(pseudo);
    if (currentDocument) {
      const data = notebookWorkspace.state.data.find((item) => item.fileId === currentDocument.id);
      if (data) {
        if (data.unresolvedView) notebookUnresolvedViews.current[data.fileId] = data.unresolvedView;
        else delete notebookUnresolvedViews.current[data.fileId];
        const from = response.source.columns.map((column) => column.id);
        const draft = remapPlan(data.view.draftPlan, from, runtime.columnIds);
        const committed = remapPlan(data.view.committedPlan, from, runtime.columnIds);
        notebookGridViews.current[data.fileId] = remapGrid(data.view.grid, from, runtime.columnIds);
        const nextState = {
          ...queryStatesRef.current,
          [data.fileId]: {
            ...createQueryUiState(runtime.documentId, runtime.sessionId),
            draftPlan: draft,
            committedPlan: committed,
          },
        };
        queryStatesRef.current = nextState;
        setQueryStates(nextState);
        setNotebookDataEpochs((epochs) => ({
          ...epochs,
          [data.fileId]: (epochs[data.fileId] ?? 0) + 1,
        }));
        if (
          committed.filters.length ||
          committed.sort.length ||
          committed.search ||
          committed.projection.length
        ) {
          notebookDataDrafts.current.set(data.fileId, draft);
          const document = documentsRef.current.find((item) => item.id === data.fileId)!;
          window.setTimeout(() => executeDocumentQueryRef.current(document, committed), 0);
        }
      }
    }
    setNotebookInitial(relinkedState);
    notebookChanged();
  }
  function applyNotebookView(fileId: string, view?: NotebookAnalysisView) {
    const document = documentsRef.current.find((item) => item.id === fileId);
    if (!document?.documentId || !document.sessionId || !document.summary) return;
    const previous = queryStatesRef.current[fileId];
    if (previous?.pendingQueryId && previous.taskId)
      void backend
        .cancelQuery(
          previous.documentId,
          previous.sessionId,
          previous.pendingQueryId,
          previous.taskId,
        )
        .catch(() => {});
    queryRequests.current.set(fileId, (queryRequests.current.get(fileId) ?? 0) + 1);
    const source = notebookAdapter.current!.observeFile(
      notebookFiles().find((item) => item.id === fileId)!,
    ).portable;
    const runtime = notebookAdapter.current!.sourceRuntime(source.id)!;
    const active = view ?? {
      draftPlan: EMPTY_QUERY_PLAN,
      committedPlan: EMPTY_QUERY_PLAN,
      grid: { order: [], hidden: [], widths: {} },
    };
    const from = source.columns.map((column) => column.id);
    const draft = remapPlan(active.draftPlan, from, runtime.columnIds),
      committed = remapPlan(active.committedPlan, from, runtime.columnIds);
    delete notebookUnresolvedViews.current[fileId];
    notebookGridViews.current[fileId] = remapGrid(active.grid, from, runtime.columnIds);
    const next = {
      ...queryStatesRef.current,
      [fileId]: {
        ...createQueryUiState(runtime.documentId, runtime.sessionId),
        draftPlan: draft,
        committedPlan: committed,
      },
    };
    queryStatesRef.current = next;
    setQueryStates(next);
    setNotebookViewReview(null);
    setNotebookDataEpochs((epochs) => ({ ...epochs, [fileId]: (epochs[fileId] ?? 0) + 1 }));
    notebookChanged();
    if (
      committed.filters.length ||
      committed.sort.length ||
      committed.search ||
      committed.projection.length
    ) {
      notebookDataDrafts.current.set(fileId, draft);
      executeDocumentQueryRef.current(document, committed);
    } else {
      const token = nextRequest(pageRequests, fileId);
      updateDocument(fileId, (current) => ({ ...current, isPageLoading: true }));
      void backend
        .readPage({
          documentId: runtime.documentId,
          sessionId: runtime.sessionId,
          offset: 0,
          limit: 256,
        })
        .then((page) => {
          if (
            pageRequests.current.get(fileId) !== token ||
            !documentsRef.current.some(
              (file) =>
                file.id === fileId &&
                file.documentId === runtime.documentId &&
                file.sessionId === runtime.sessionId,
            )
          )
            return;
          validateInitialPage(document.summary!, page);
          updateDocument(fileId, (current) => ({ ...current, page, isPageLoading: false }));
        })
        .catch((error) => {
          if (pageRequests.current.get(fileId) === token)
            updateDocument(fileId, (current) => ({
              ...current,
              isPageLoading: false,
              error: toOpenFileError(error),
            }));
        });
    }
  }
  async function renderNotebookCards(
    workspace: NotebookWorkspace,
    _runtime: NotebookRuntimeMap,
    sheetIds: string[],
    operationId: string,
    captureId: string,
    extent: "current" | "entire",
  ): Promise<NotebookRenderedCard[]> {
    const rendered: NotebookRenderedCard[] = [];
    const tasks = new Set<string>();
    notebookExportTasks.current.set(operationId, tasks);
    try {
      for (const sheet of workspace.state.charts) {
        if (!sheetIds.includes(sheet.id)) continue;
        for (const card of sheet.cards) {
          if (notebookExportCancelled.current.has(operationId))
            throw new Error("Export cancelled.");
          const cardId = card.id;
          if (!card.kind)
            throw new Error(`Choose a chart type for ${card.title} before exporting.`);
          const requestId = notebookChartRequestId(operationId);
          tasks.add(requestId);
          const { data, overviewData } = await notebookBackend.computeCard(
            captureId,
            cardId,
            requestId,
            extent,
          );
          tasks.delete(requestId);
          if (notebookExportCancelled.current.has(operationId))
            throw new Error("Export cancelled.");
          const savedBinding = card.binding;
          const block =
            savedBinding?.kind === "block"
              ? workspace.blocks.find((item) => item.id === savedBinding.blockId)
              : undefined;
          const resultId =
            savedBinding?.kind === "pinned"
              ? savedBinding.resultId
              : savedBinding?.kind === "follow"
                ? workspace.state.sql.find((tab) => tab.id === savedBinding.tabId)?.lastResultId
                : block?.origin?.kind === "sql"
                  ? block.origin.resultId
                  : null;
          const result = workspace.results.find((item) => item.id === resultId);
          const blockOrigin = block?.origin;
          const source =
            savedBinding?.kind === "file"
              ? workspace.sources.find((item) => item.id === savedBinding.sourceId)
              : blockOrigin?.kind === "file"
                ? workspace.sources.find((item) => item.id === blockOrigin.sourceId)
                : undefined;
          const categoryOrder =
            data.groups && ["bar", "violin", "box"].includes(card.kind)
              ? (card.kind === "bar"
                  ? data.groups
                  : (await import("./chart-workspace/chartSeries")).sortGroups(
                      data.groups,
                      card.options.groupOrder,
                    )
                ).map((group) => group.label)
              : undefined;
          rendered.push({
            cardId,
            data,
            ...(overviewData ? { overviewData } : {}),
            ...(categoryOrder ? { categoryOrder } : {}),
            xLabel: card.x?.name ?? "",
            yLabel: card.y?.name ?? null,
            sourceDescription: source?.label ?? block?.name ?? "SQL result",
            sql: result?.sql ?? null,
            capturedAt: result?.capturedAt ?? block?.capturedAt ?? workspace.savedAt,
          });
        }
      }
      return rendered;
    } finally {
      notebookExportTasks.current.delete(operationId);
      notebookExportCancelled.current.delete(operationId);
    }
  }

  if (runtimeHandle)
    runtimeHandle.current = {
      get controls() {
        return notebookControls.current;
      },
      retire: () => {
        runtimeDisposed.current = true;
        if (runtimeRoot.current) runtimeRoot.current.inert = true;
        notebookSql.current?.retire?.();
        notebookCharts.current?.retire?.();
        for (const requestId of activeOpenRequests.current)
          void backend.cancelOpenRequest(requestId).catch(() => {});
        const capture = capturingChart.current;
        if (capture) {
          capture.cancelled = true;
          void chartTransport.cancel(capture.id).catch(() => {});
        }
      },
      resume: () => {
        runtimeDisposed.current = false;
        if (runtimeRoot.current) runtimeRoot.current.inert = false;
        notebookSql.current?.resume?.();
        notebookCharts.current?.resume?.();
      },
      dispose: async () => {
        runtimeDisposed.current = true;
        for (const requestId of activeOpenRequests.current)
          void backend.cancelOpenRequest(requestId).catch(() => {});
        await clearNotebook();
        await notebookControls.current?.dispose();
      },
    };
  return (
    <div
      ref={runtimeRoot}
      className={`app-shell${nonFileWorkspace ? " app-shell--workspace" : ""}`}
    >
      {runtimeActive &&
        notebookViewReview &&
        notebookUnresolvedViews.current[notebookViewReview] &&
        (() => {
          const unresolved = notebookUnresolvedViews.current[notebookViewReview];
          const file = notebookFiles().find((item) => item.id === notebookViewReview);
          const current = file && notebookAdapter.current!.observeFile(file).portable;
          const previous = notebookAdapter.current!.sourceDescriptor(unresolved.sourceId);
          return current && previous ? (
            <NotebookViewReview
              key={notebookViewReview}
              view={unresolved.view}
              oldColumns={previous.columns}
              columns={current.columns}
              onClose={() => setNotebookViewReview(null)}
              onApply={(view) => applyNotebookView(notebookViewReview, view)}
            />
          ) : null;
        })()}
      <header className="app-toolbar" data-testid="toolbar">
        <div className="app-brand">
          <FileSpreadsheet className="app-brand__icon" aria-hidden="true" />
          <h1>Data Viewer</h1>
        </div>
        <nav className="workspace-switcher" aria-label="Workspaces">
          <button
            aria-label="Data workspace"
            aria-pressed={!nonFileWorkspace}
            onClick={() => setSurface("files")}
            type="button"
          >
            <Table2 aria-hidden="true" /> Data
          </button>
          {backend.sqlWorkspace && (
            <button
              aria-label="SQL workspace"
              aria-pressed={sqlWorkspaceActive}
              onClick={() => setSurface("sql")}
              type="button"
            >
              <Database aria-hidden="true" /> SQL
            </button>
          )}
          <button
            aria-label="Charts workspace"
            aria-pressed={chartActive}
            onClick={showCharts}
            type="button"
          >
            <ChartNoAxesCombined aria-hidden="true" /> Charts
          </button>
        </nav>
        <div className="app-toolbar__actions">
          <NotebookControls
            menuHost={notebookMenuHost}
            sidebarMenu={notebookSidebarMenu}
            active={runtimeActive}
            managed={Boolean(runtimeHandle)}
            notebookName={notebookName}
            initialPath={initialNotebookPath}
            controlHandle={notebookControls}
            onStatusChange={onNotebookStatus}
            onNewNotebook={onNewNotebook}
            onOpenNotebook={onOpenNotebook}
            onCloseNotebook={onCloseNotebook}
            onInitialOpenResult={onInitialOpenResult}
            diagnosticsHost={notebookDiagnosticsHost}
            backend={notebookBackend}
            revision={notebookRevision}
            capture={captureNotebook}
            prepareCapture={async (captured) => {
              const adapter = notebookAdapter.current!;
              const releaseMetadata = adapter.retainMetadata(captured.workspace);
              try {
                await Promise.all(
                  captured.workspace.sources
                    .filter((source) => source.csv)
                    .map(async (source) => {
                      const runtime = adapter.sourceRuntime(source.id);
                      if (runtime)
                        await notebookFetchProfile
                          .current(runtime.documentId, runtime.sessionId)
                          .catch((error) => {
                            if (!notebookBackend.isMock) throw error;
                          });
                    }),
                );
                return {
                  ...captured,
                  workspace: adapter.completeProfiles(captured.workspace, notebookBackend.isMock),
                };
              } finally {
                releaseMetadata();
              }
            }}
            restore={restoreNotebook}
            prepareRestore={prepareRestoreNotebook}
            reset={clearNotebook}
            relink={relinkNotebook}
            renderCards={renderNotebookCards}
            onCaptureGate={(gated) => {
              if (gated) notebookLeaseBarrier.hold();
              else notebookLeaseBarrier.unlock();
            }}
            cancelRendering={(operationId) => {
              notebookExportCancelled.current.add(operationId);
              for (const requestId of notebookExportTasks.current.get(operationId) ?? [])
                void notebookBackend.cancel(requestId).catch(() => {});
            }}
          />
          <button
            aria-label="Files"
            aria-description={`${documents.length} open files`}
            aria-haspopup="dialog"
            aria-expanded={filePickerOpen}
            className="workspace-files-button"
            onClick={() => setFilePickerOpen(true)}
            type="button"
          >
            <Files aria-hidden="true" /> Files <span aria-hidden="true">{documents.length}</span>
          </button>
          <button
            aria-label="Settings"
            className="toolbar-icon-button"
            onClick={openApplicationSettings}
            ref={settingsButtonRef}
            title="Settings"
            type="button"
          >
            <SettingsIcon aria-hidden="true" />
          </button>
          <button
            className="open-file-button"
            ref={openButtonRef}
            type="button"
            onClick={() => void openFile()}
            disabled={openingCount > 0}
          >
            {openingCount > 0 ? (
              <LoaderCircle className="button-spinner" aria-hidden="true" />
            ) : (
              <FolderOpen aria-hidden="true" />
            )}
            <span>{openingCount > 0 ? "Opening..." : "Open file"}</span>
          </button>
        </div>
      </header>

      <div className="notebook-diagnostics-host" ref={setNotebookDiagnosticsHost} />
      <nav className="document-tabs" aria-label="Open files" hidden={nonFileWorkspace}>
        <button
          aria-label="Scroll file tabs left"
          className="document-tabs__scroll"
          disabled={documents.length === 0}
          onClick={() => tabStripRef.current?.scrollBy({ left: -240, behavior: "smooth" })}
          type="button"
        >
          <ChevronLeft aria-hidden="true" />
        </button>
        <div
          className="document-tabs__strip"
          ref={tabStripRef}
          role="tablist"
          aria-label="Open files"
        >
          {documents.map((document, index) => {
            const tabLabel = documentTabLabel(document, documents);
            return (
              <div
                className={`document-tab-shell${documentReorder.state.movingId === document.id ? " is-reordering" : ""}${documentReorder.state.targetId === document.id ? ` is-insert-${documentReorder.state.side}` : ""}`}
                key={document.id}
              >
                <button
                  {...documentReorder.getItemProps(document.id)}
                  aria-controls={domId(`document-panel-${document.id}`)}
                  aria-selected={activeDocumentId === document.id}
                  className="document-tab"
                  id={domId(`document-tab-${document.id}`)}
                  onClick={() => {
                    if (!documentReorder.consumeSuppressedClick(document.id)) {
                      setSurface("files");
                      setActiveDocumentId(document.id);
                    }
                  }}
                  onKeyDown={(event) => handleDocumentTabKey(event, index)}
                  role="tab"
                  tabIndex={activeDocumentId === document.id ? 0 : -1}
                  title={document.path}
                  type="button"
                >
                  {document.status === "loading" && <LoaderCircle aria-hidden="true" />}
                  {document.status === "error" && <TriangleAlert aria-hidden="true" />}
                  <span>{tabLabel}</span>
                </button>
                <button
                  aria-label={`Close ${tabLabel}`}
                  className="document-tab__close"
                  onClick={() => closeDocument(document.id)}
                  title={`Close ${tabLabel}`}
                  type="button"
                >
                  <X aria-hidden="true" />
                </button>
              </div>
            );
          })}
          {documents.length === 0 && <span className="document-tabs__empty">No files open</span>}
        </div>
        <button
          aria-label="Scroll file tabs right"
          className="document-tabs__scroll"
          disabled={documents.length === 0}
          onClick={() => tabStripRef.current?.scrollBy({ left: 240, behavior: "smooth" })}
          type="button"
        >
          <ChevronRight aria-hidden="true" />
        </button>
      </nav>

      <nav className="workspace-tabs" aria-label="Viewer sections" hidden={nonFileWorkspace}>
        <div role="tablist" aria-label="File views">
          {tabs.map((tab) => (
            <button
              aria-controls={domId("viewer-panel")}
              aria-selected={activeTab === tab}
              className="workspace-tab"
              id={domId(`tab-${tab}`)}
              key={tab}
              disabled={Boolean(activeDocument && activeDocument.status !== "ready")}
              onClick={() =>
                activeDocument
                  ? updateDocument(activeDocument.id, (document) => ({
                      ...document,
                      activeTab: tab,
                    }))
                  : setEmptyActiveTab(tab)
              }
              onKeyDown={(event) => handleTabKeyDown(event, tab)}
              role="tab"
              tabIndex={activeTab === tab ? 0 : -1}
              type="button"
            >
              {tabLabels[tab]}
            </button>
          ))}
        </div>
        {summary && (
          <div className="file-summary" aria-label="Current file summary">
            <span>{formatDisplayName(summary)}</span>
            <span>
              {summary.rowCount === null
                ? `${summary.rowCountStatus.rowsScanned.toLocaleString()}+ rows`
                : `${summary.rowCount.toLocaleString()} rows`}
            </span>
            <span className="file-summary__columns">
              {summary.columnCount.toLocaleString()} columns
            </span>
            {backend.sqlWorkspace &&
              activeSource &&
              ["csv", "parquet"].includes(summary.format) && (
                <button
                  className="workspace-chart-button workspace-new-sql"
                  disabled={!canAddSqlTab || activeDataInteractionBlocked}
                  onClick={() => openFileInNewSqlTab(activeSource)}
                  title={canAddSqlTab ? "Open in New SQL Tab" : "Close a SQL tab to open another."}
                  type="button"
                >
                  <Database aria-hidden="true" /> Open in New SQL Tab
                </button>
              )}
            {activeTab === "data" && activeDocument?.documentId && (
              <button
                type="button"
                className="workspace-chart-button"
                aria-label="Send file to chart"
                disabled={activeDataInteractionBlocked}
                onClick={() => sendToCharts(fileChartId(activeDocument.documentId!))}
              >
                <ChartNoAxesCombined aria-hidden="true" />
                Chart
              </button>
            )}
            {hasRelatedWork && (
              <button
                aria-label="Related Work"
                aria-controls={relatedWorkOpen ? domId("file-related-work") : undefined}
                aria-expanded={relatedWorkOpen}
                className="workspace-chart-button"
                onClick={() => setRelatedWorkOpen((open) => !open)}
                title="Related Work"
                type="button"
              >
                <PanelRight aria-hidden="true" />
              </button>
            )}
            {activeDocument && hasCapability(summary, "parsingProfile") && (
              <>
                <span className="csv-profile-mode">
                  CSV:{" "}
                  {csvProfileModes[activeDocument.id] === "allText"
                    ? "All Text"
                    : csvProfileModes[activeDocument.id] === "custom"
                      ? "Custom"
                      : "Auto"}
                  {csvProfileDialogDocumentId === activeDocument.id &&
                  appSettings.csvDefaultParsingMode === "askEveryTime"
                    ? " (choice pending)"
                    : ""}
                </span>
                <button
                  aria-description={
                    activeDataInteractionBlocked
                      ? "CSV parsing profile is unavailable while CSV data is preparing."
                      : undefined
                  }
                  className="csv-profile-command"
                  disabled={
                    csvProfileLoadingDocumentId === activeDocument.id ||
                    activeDataInteractionBlocked
                  }
                  onClick={() => void openCsvProfile(activeDocument)}
                  ref={csvProfileButtonRef}
                  title={
                    activeDataInteractionBlocked
                      ? "CSV Parsing Profile is unavailable while CSV data is preparing."
                      : "Open CSV Parsing Profile"
                  }
                  type="button"
                >
                  <SlidersHorizontal aria-hidden="true" />
                  CSV Parsing Profile
                </button>
              </>
            )}
          </div>
        )}
      </nav>

      <main
        aria-labelledby={nonFileWorkspace ? undefined : domId(`tab-${activeTab}`)}
        aria-label={
          sqlWorkspaceActive
            ? "SQL workspace panel"
            : chartActive
              ? "Charts workspace panel"
              : undefined
        }
        aria-busy={
          openingCount > 0 ||
          (!nonFileWorkspace &&
            (activeDocument?.isPageLoading ||
              activeDocument?.isConfiguringCsv ||
              activeCsvProfile?.isApplying))
        }
        className={`workspace${!nonFileWorkspace && hasRelatedWork && relatedWorkOpen ? " workspace--related" : ""}${dropTarget ? " workspace--drop-active" : ""}`}
        data-testid="workspace"
        id={domId("viewer-panel")}
        role="tabpanel"
        tabIndex={0}
      >
        {backend.sqlWorkspace && (
          <SqlTabs
            runtimeId={runtimeId}
            key={`notebook-sql-${notebookEpoch}`}
            notebookHandle={notebookSql}
            notebookInitial={notebookInitial?.sql}
            onNotebookChange={notebookChanged}
            active={sqlWorkspaceActive}
            backend={backend}
            sources={[
              ...documents,
              ...notebookReferenceFiles.filter((file) =>
                notebookInitial?.sql.tabs.some((tab) =>
                  tab.state.tables.some(
                    (table) =>
                      table.documentId === file.documentId && table.sessionId === file.sessionId,
                  ),
                ),
              ),
            ].flatMap((document) =>
              document.status === "ready" &&
              document.documentId &&
              document.sessionId &&
              document.summary &&
              ["csv", "parquet"].includes(document.summary.format)
                ? [{ documentId: document.documentId, sessionId: document.sessionId }]
                : [],
            )}
            settings={appSettings}
            navigation={sqlNavigation}
            onNavigationHandled={finishSqlNavigation}
            onTabCapacityChange={setCanAddSqlTab}
            renderFileReference={(source, tabId, active) =>
              renderFileReference(source, active, undefined, tabId)
            }
            onOpenCopySettings={openCopySettings}
            onSourcesChange={setSqlChartSources}
            onSendChart={sendToCharts}
            onChartSelection={(source, selection, columns, label) =>
              void captureChartSelection(source, selection, columns, label)
            }
            onOpenSource={openDataSource}
          />
        )}
        {chartsOpened && (
          <Suspense fallback={chartActive && <p role="status">Loading charts…</p>}>
            <ChartWorkspace
              runtimeId={runtimeId}
              key={`notebook-charts-${notebookEpoch}`}
              notebookHandle={notebookCharts}
              notebookInitial={notebookInitial?.charts}
              onNotebookChange={notebookChanged}
              active={chartActive}
              sources={chartSources}
              seed={chartSeed}
              backend={chartTransport}
              navigation={chartNavigation}
              onNavigationHandled={finishChartNavigation}
              onRelatedChartsChange={setRelatedCharts}
              renderChartReference={renderChartReference}
              onSeedHandled={() => setChartSeed(null)}
            />
          </Suspense>
        )}
        {chartCaptureStatus && (
          <div className="chart-capture-banner" role={chartCaptureStatus.busy ? "status" : "alert"}>
            <span>{chartCaptureStatus.message}</span>
            <button
              type="button"
              onClick={() => {
                const capture = capturingChart.current;
                if (capture) {
                  capture.cancelled = true;
                  void chartTransport.cancel(capture.id).catch(() => {});
                }
                setChartCaptureStatus(null);
              }}
            >
              {chartCaptureStatus.busy ? "Cancel capture" : "Dismiss"}
            </button>
          </div>
        )}
        {settingsWarning && (
          <div className="settings-warning" role="status">
            <TriangleAlert aria-hidden="true" />
            <span>{settingsWarning}</span>
            <button
              aria-label="Dismiss settings warning"
              className="icon-button"
              onClick={() => setSettingsWarning(null)}
              title="Dismiss settings warning"
              type="button"
            >
              <X aria-hidden="true" />
            </button>
          </div>
        )}
        {globalError && (
          <div className="error-banner" role="alert">
            <TriangleAlert aria-hidden="true" />
            <div className="error-banner__content">
              <strong>{globalError.code}</strong>
              <span>{globalError.message}</span>
            </div>
            <button type="button" className="error-action" onClick={() => void openFile()}>
              <RefreshCw aria-hidden="true" />
              <span>Try again</span>
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Dismiss error"
              onClick={() => setGlobalError(null)}
              title="Dismiss error"
            >
              <X aria-hidden="true" />
            </button>
          </div>
        )}
        {documents.length === 0 && !nonFileWorkspace && (
          <EmptyState formats={formatCatalog} tab={emptyActiveTab} />
        )}
        {openingCount > 0 && (
          <span className="opening-announcement" role="status" aria-live="polite">
            Opening data file
          </span>
        )}
        {documents.map((document) => (
          <section
            aria-labelledby={domId(`document-tab-${document.id}`)}
            className="document-panel"
            hidden={nonFileWorkspace || activeDocumentId !== document.id}
            id={domId(`document-panel-${document.id}`)}
            key={document.id}
            role="tabpanel"
          >
            {document.status === "loading" && (
              <div className="document-state" role="status">
                <LoaderCircle aria-hidden="true" />
                <strong>Opening {document.label}</strong>
                <span>Reading schema and first page...</span>
              </div>
            )}
            {document.status === "error" && document.error && (
              <div className="document-state document-state--error" role="alert">
                <TriangleAlert aria-hidden="true" />
                <strong>
                  {document.error.code === "NotebookSourceUnavailable"
                    ? "Source file unavailable"
                    : document.error.code}
                </strong>
                <span>{document.error.message}</span>
                <button
                  onClick={() => {
                    closeDocument(document.id);
                    void openPaths({
                      requestId: `frontend-retry-${crypto.randomUUID()}`,
                      origin: "dialog",
                      paths: [document.path],
                    });
                  }}
                  type="button"
                >
                  <RefreshCw aria-hidden="true" /> Retry
                </button>
              </div>
            )}
            {document.status === "ready" && document.summary && document.page && (
              <>
                {document.error && (
                  <div className="error-banner" role="alert">
                    <TriangleAlert aria-hidden="true" />
                    <div className="error-banner__content">
                      <strong>{document.error.code}</strong>
                      <span>{document.error.message}</span>
                    </div>
                    <button
                      className="icon-button"
                      aria-label="Dismiss error"
                      onClick={() =>
                        updateDocument(document.id, (current) => ({ ...current, error: null }))
                      }
                      type="button"
                    >
                      <X aria-hidden="true" />
                    </button>
                  </div>
                )}
                <div
                  className={`document-view${notebookUnresolvedViews.current[document.id] ? " document-view--notebook-paused" : ""}`}
                  hidden={document.activeTab !== "data"}
                >
                  {notebookUnresolvedViews.current[document.id] && (
                    <div className="notebook-saved-result" role="status">
                      <strong>Saved view paused. The new source starts unfiltered.</strong>{" "}
                      {notebookUnresolvedViews.current[document.id].reason}
                      <button type="button" onClick={() => setNotebookViewReview(document.id)}>
                        Review saved view
                      </button>
                      <button type="button" onClick={() => applyNotebookView(document.id)}>
                        Discard saved view
                      </button>
                    </div>
                  )}
                  <DataView
                    key={`notebook-data-${notebookEpoch}-${notebookDataEpochs[document.id] ?? 0}`}
                    notebookView={notebookGridViews.current[document.id]}
                    onNotebookViewChange={(view) => {
                      if (runtimeDisposed.current) return;
                      if (
                        JSON.stringify(notebookGridViews.current[document.id]) ===
                        JSON.stringify(view)
                      )
                        return;
                      notebookGridViews.current[document.id] = view;
                      notebookChanged();
                    }}
                    columnValuesBackend={backend}
                    active={
                      runtimeActive &&
                      !nonFileWorkspace &&
                      activeDocumentId === document.id &&
                      document.activeTab === "data"
                    }
                    cancelDataBoundaryNavigation={backend.cancelDataBoundaryNavigation}
                    copyLimits={appSettings.copyLimits}
                    copyOptions={activeCopyOptions(appSettings)}
                    displayFormats={appSettings.displayFormats}
                    copyPresetError={copyPresetSaveError}
                    copyPresetSaving={copyPresetSaving}
                    distinctValuesForColumn={(columnId) => distinctValuesState(document, columnId)}
                    documentId={document.documentId!}
                    findDataBoundary={backend.findDataBoundary}
                    startCopy={backend.startCopy}
                    getCopyStatus={backend.getCopyStatus}
                    cancelCopy={backend.cancelCopy}
                    getCopyHistory={backend.getCopyHistory}
                    csvPreparation={csvPreparationStates[document.id] ?? null}
                    onCancelCsvPreparation={() => cancelPreparedCsv(document)}
                    onRetryCsvPreparation={() => retryPreparedCsv(document)}
                    onDismissCsvPreparation={() => dismissPreparedCsv(document)}
                    isCancelling={document.isCancellingCsv}
                    isLoading={document.isPageLoading}
                    onCancel={() => void cancelCsvScan(document)}
                    onCancelQuery={() => cancelDocumentQuery(document)}
                    onFindMatch={(direction) => findDocumentMatch(document, direction)}
                    onOpenDistinctValues={(columnId) =>
                      loadDistinctValues(document, columnId, "", false)
                    }
                    onRetryQuery={() => {
                      const state = queryStates[document.id];
                      if (state) executeDocumentQuery(document, state.draftPlan);
                    }}
                    onPageChange={(offset) => void loadPage(document, offset)}
                    onCopyPresetChange={selectCopyPreset}
                    onOpenCopySettings={openCopySettings}
                    onChartSelection={(selection, fileRowCount) => {
                      const queryId = queryStates[document.id]?.queryId;
                      void captureChartSelection(
                        {
                          kind: "file",
                          documentId: document.documentId!,
                          sessionId: document.sessionId!,
                          ...(queryId ? { queryId } : {}),
                        },
                        selection,
                        chartColumns(document.summary!),
                        document.summary!.fileName,
                        fileRowCount,
                      );
                    }}
                    onQueryPlanChange={(plan) => executeDocumentQuery(document, plan)}
                    onReadError={(error, offset) =>
                      updateDocument(document.id, (current) => ({
                        ...current,
                        error: toOpenFileError(error, { kind: "page", offset }),
                      }))
                    }
                    page={document.page}
                    queryState={queryStates[document.id] ?? null}
                    readPage={(request) => {
                      const query = queryStates[document.id];
                      return query?.queryId
                        ? backend
                            .readQueryPage({
                              documentId: document.documentId!,
                              sessionId: document.sessionId!,
                              queryId: query.queryId,
                              offset: request.offset,
                              limit: request.limit,
                              columns: queryPageProjection(
                                request.columns ?? [],
                                query.resultColumns,
                              ),
                            })
                            .then((response) => response.page)
                        : backend.readPage({
                            ...request,
                            documentId: document.documentId!,
                          });
                    }}
                    readCellValue={backend.readCellValue}
                    summary={document.summary}
                  />
                </div>
                <div className="document-view" hidden={document.activeTab !== "schema"}>
                  <SchemaView summary={document.summary} />
                </div>
                <div className="document-view" hidden={document.activeTab !== "metadata"}>
                  <MetadataView
                    isConfiguring={document.isConfiguringCsv}
                    onHeaderModeChange={(mode) => void configureCsv(document, mode)}
                    summary={document.summary}
                  />
                </div>
              </>
            )}
          </section>
        ))}
        {!nonFileWorkspace && hasRelatedWork && relatedWorkOpen && (
          <RelatedWork
            id={domId("file-related-work")}
            queries={relatedQueries}
            charts={linkedCharts}
            onOpenQuery={(id) => openSqlTab(id.slice(4))}
            onOpenChart={openRelatedChart}
          />
        )}
        {dropTarget && <DropTarget formats={formatCatalog} state={dropTarget} />}
      </main>

      <footer
        aria-live="polite"
        className={`status-bar status-bar--${backendState.kind}`}
        data-testid="status-bar"
        role="status"
      >
        <BackendStatus state={backendState} />
        {summary && page && activeTab !== "data" && <PageStatus page={page} />}
      </footer>

      {runtimeActive && filePickerOpen && (
        <WorkspaceFiles
          activeId={activeDocumentId}
          files={documents.map((file) => ({
            id: file.id,
            path: file.path,
            status: file.status,
            label: documentTabLabel(file, documents),
          }))}
          onClose={() => setFilePickerOpen(false)}
          onOpen={(id) => {
            setActiveDocumentId(id);
            setSurface("files");
            setFilePickerOpen(false);
          }}
        />
      )}

      {runtimeActive &&
        csvProfileDialogDocumentId &&
        csvProfileLoadingDocumentId === csvProfileDialogDocumentId && (
          <div className="dialog-backdrop">
            <div className="csv-profile-loading" role="status">
              <LoaderCircle aria-hidden="true" />
              <strong>Loading CSV parsing profile</strong>
            </div>
          </div>
        )}
      {runtimeActive &&
        csvProfileDialogDocumentId &&
        csvProfileDocument &&
        activeCsvProfile &&
        csvProfileLoadingDocumentId !== csvProfileDialogDocumentId && (
          <div className="dialog-backdrop dialog-backdrop--profile">
            <CsvProfileDialog
              columns={activeCsvProfile.columns}
              identity={activeCsvProfile.identity}
              initialGeneration={activeCsvProfile.wireProfile.generation}
              isApplying={activeCsvProfile.isApplying}
              onApply={(request) => applyCsvProfile(csvProfileDocument, request)}
              onCancel={() => closeCsvProfile(csvProfileDialogDocumentId)}
              onCancelValidation={() => void cancelCsvProfileValidation(csvProfileDialogDocumentId)}
              onPreviewRequest={(request) =>
                void previewCsvProfile(csvProfileDialogDocumentId, request)
              }
              onValidate={(request) => void validateCsvProfile(csvProfileDialogDocumentId, request)}
              preview={activeCsvProfile.preview}
              requestError={activeCsvProfile.error}
              restoreFocusTo={csvProfileButtonRef.current}
              structuralError={activeCsvProfile.structuralError}
              validation={activeCsvProfile.validation}
            />
          </div>
        )}

      {runtimeActive && settingsDialogOpen && (
        <AppSettingsDialog
          cacheBackend={backend}
          storageFolders={backend.storageFolders}
          openDocumentCount={documents.length}
          onCacheLocationChanged={async () => {
            const [settings, usage] = await Promise.all([
              backend.getSettings(),
              backend.getQueryTempUsage(),
            ]);
            setAppSettings(settings);
            setQueryTempUsage(usage);
          }}
          initialSettings={appSettings}
          isObscured={copySettingsOpen}
          isSaving={settingsSaving}
          onApply={(nextSettings) => void applySettings(nextSettings, "app")}
          onCancel={() => {
            setSettingsDialogOpen(false);
            setSettingsSaveError(null);
          }}
          onOpenCopySettings={openCopySettings}
          saveError={settingsSaveError}
          tempUsage={queryTempUsage}
          tempUsageError={queryTempError}
          queryTempClearMessage={queryTempClearMessage}
          csvCacheClearMessage={csvCacheClearMessage}
          tempUsageLoading={queryTempLoading}
          queryTempClearing={queryTempClearing}
          csvCacheClearing={csvCacheClearing}
          onClearTemp={clearQueryTemp}
          onClearCsvCache={clearCsvCache}
        />
      )}
      {runtimeActive && copySettingsOpen && (
        <CopySettingsDialog
          applyError={settingsSaveError}
          headers={page?.columns}
          initialCustomOptions={appSettings.copyCustomOptions}
          initialPreset={appSettings.copyPreset}
          isApplying={settingsSaving}
          onApply={applyCopySettings}
          onCancel={() => {
            setCopySettingsOpen(false);
            setSettingsSaveError(null);
          }}
          sampleRows={page?.rows ?? []}
        />
      )}
    </div>
  );
}

function App(props: AppProps) {
  return <NotebookHost {...props} Workspace={NotebookWorkspace} />;
}
export default App;
