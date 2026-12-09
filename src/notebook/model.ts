// Phase 26 agreed wire proposal. JSON only; no runtime identity occurs in Workspace.
// Root moves the approved contract to src/notebook/model.ts before implementation.
import type { CsvHeaderMode, CsvParsingProfileWire, FileSummary, DataPage } from "../backend";
import type { QueryPlan } from "../query/model";
import type { ChartOptions } from "../chart-workspace/chartModel";
import type { ChartKind, ChartData } from "../chart-workspace/contract";
import type { PlotView } from "../chart-workspace/usePlotZoom";
import type { SqlStatus, SqlTableDescriptor } from "../sql-workspace/backend";

export type NotebookId = string; // UUID; generated independently from runtime IDs.
export type NotebookColumnMode = "name" | "ordinal";

export interface NotebookColumn {
  id: string; // Dataset-local stable physical key, c0/c1/...; not a label.
  ordinal: number;
  name: string; // Original label; duplicate and empty labels are allowed.
  logicalType: string; // Exact backend logical type, including decimal parameters.
  nullable: boolean;
  unit?: string;
  timezone?: string;
}

export interface NotebookFingerprint {
  bytes: string; // Canonical nonnegative decimal integer, never lossy JSON number.
  modifiedNs: string | null;
  sha256: string | null; // null means metadata-only comparison; never claim hash-verified.
}

export interface NotebookCsvSettings {
  headerMode: CsvHeaderMode;
  headerUsed: boolean;
  delimiter: string;
  profile: Omit<CsvParsingProfileWire, "generation">;
}

export interface NotebookSource {
  id: NotebookId; // Immutable source configuration/version descriptor.
  fileId: NotebookId; // Logical file identity across generations and reconnection.
  label: string;
  format: "csv" | "parquet" | "oefH5";
  path: string | null; // External hint, or original path for embedded source.
  csv: NotebookCsvSettings | null;
  columns: NotebookColumn[];
  rowCount: number | null;
  fingerprint: NotebookFingerprint | null;
  entry: string | null; // Included ORIGINAL format. sources/{file-id}/{safe-name}.
  // Descriptors with the same original bytes may share one entry despite different CSV profiles.
}

export interface NotebookTableBinding {
  sourceId: NotebookId; // Exact source configuration, not the current runtime document.
  alias: string;
  columnMode: NotebookColumnMode;
}

export interface NotebookSnapshot {
  entry: string; // snapshots/{persistent-id}.parquet; Stored ZIP entry.
  bytes: string | null; // Filled by backend before archive final validation.
  sha256: string | null; // Filled by backend; final manifest requires both non-null.
}

export interface NotebookResult {
  id: NotebookId;
  sql: string; // The SQL that produced this successful result (A).
  bindings: NotebookTableBinding[]; // Execution-time source configurations.
  referencedSourceIds: NotebookId[]; // Actual SQL dependencies; [] means a source-free query.
  columns: NotebookColumn[];
  rowCount: number;
  capturedAt: string; // UTC RFC3339.
  snapshot: NotebookSnapshot | null; // null => explicitly unavailable until user reruns.
}

export type NotebookOrigin =
  | { kind: "file"; sourceId: NotebookId; plan: QueryPlan | null }
  | { kind: "sql"; resultId: NotebookId; plan: QueryPlan | null };

export interface NotebookBlock {
  id: NotebookId;
  name: string;
  columns: NotebookColumn[];
  rowCount: number;
  snapshot: NotebookSnapshot; // Mandatory, including large SQL reference selections.
  capturedAt: string;
  origin: NotebookOrigin | null;
  selection: { rowStart: number; rowEndExclusive: number; columnIds: string[] } | null;
}

export interface NotebookGridView {
  order: string[];
  hidden: string[];
  widths: Record<string, number>;
}

export interface NotebookAnalysisView {
  draftPlan: QueryPlan;
  committedPlan: QueryPlan;
  grid: NotebookGridView;
}

export interface NotebookDataState {
  fileId: NotebookId;
  sourceId: NotebookId;
  activeTab: "data" | "schema" | "metadata";
  view: NotebookAnalysisView;
  unresolvedView?: { sourceId: NotebookId; view: NotebookAnalysisView; reason: string };
}

export interface NotebookSqlTab {
  id: NotebookId;
  name: string;
  sql: string; // Current editor draft (B), independent of Result.sql (A).
  bindings: NotebookTableBinding[]; // Current editor configuration.
  originSourceId: NotebookId | null;
  lastResultId: NotebookId | null;
  resultView: NotebookAnalysisView;
}

export type NotebookChartBinding =
  | { kind: "unavailable"; sourceKind: "sql"; sourceId: NotebookId; name: string }
  | {
      kind: "file";
      sourceId: NotebookId;
      selection: { columnIds: string[]; rowCount: number } | null;
    }
  | { kind: "follow"; tabId: NotebookId }
  | { kind: "pinned"; resultId: NotebookId }
  | { kind: "block"; blockId: NotebookId };

export interface NotebookColumnRef {
  datasetId: NotebookId; // Source/result/block ID.
  columnId: string;
  ordinal: number;
  name: string;
  logicalType: string;
}

export type NotebookChartOptions = Omit<ChartOptions, "scatterLabel"> & {
  scatterLabel?: NotebookColumnRef | null;
};

export interface NotebookCard {
  id: NotebookId;
  title: string;
  kind: ChartKind | null;
  binding: NotebookChartBinding | null;
  x: NotebookColumnRef | null;
  y: NotebookColumnRef | null;
  filter: { column: NotebookColumnRef; equals: string } | null;
  options: NotebookChartOptions;
  width: number | null;
  height: number;
  view: PlotView | null;
  semanticDetail?: { kind: "range"; x: [number, number]; y?: [number, number] };
  plotDomain?: [number, number, number, number];
}

export interface NotebookSheet {
  id: NotebookId;
  name: string;
  cards: NotebookCard[];
}

export interface NotebookWorkspace {
  format: "Data Viewer Notebook";
  formatVersion: 1;
  id: NotebookId;
  createdAt: string;
  savedAt: string;
  sources: NotebookSource[]; // Includes orphan execution/card descriptors.
  results: NotebookResult[]; // Includes results pinned after their SQL tab was closed.
  blocks: NotebookBlock[];
  state: {
    data: NotebookDataState[]; // Open file tab order; orphan sources are not opened as tabs.
    sql: NotebookSqlTab[];
    charts: NotebookSheet[];
    active: {
      workspace: "data" | "sql" | "charts";
      fileId: NotebookId | null;
      sqlTabId: NotebookId | null;
      sheetId: NotebookId | null;
      selectedCards: Record<NotebookId, NotebookId>;
    };
  };
}

// ---------- Transport only: NEVER serialize these inside workspace.json ----------

export interface NotebookFileRuntime {
  sourceId: NotebookId;
  documentId: string;
  sessionId: string;
  queryId?: string;
  columnIds: string[]; // Runtime physical column keys, ordered by manifest ordinal.
}
export interface NotebookResultRuntime {
  resultId: NotebookId;
  runId: string;
  runtimeResultId: string;
  columnIds: string[];
  executionSources?: NotebookExecutionSourceMap[];
}
export interface NotebookExecutionSourceMap {
  sourceId: NotebookId;
  documentId: string;
  sessionId: string;
}
export interface NotebookBlockRuntime {
  blockId: NotebookId;
  runtimeBlockId?: string;
  fileSelection?: {
    sourceId: NotebookId;
    selection: { rowStart: number; rowEndExclusive: number; columnIds: string[] };
  };
  columnIds: string[];
  executionSources?: NotebookExecutionSourceMap[];
}
export interface NotebookRuntimeMap {
  sources: NotebookFileRuntime[];
  results: NotebookResultRuntime[];
  blocks: NotebookBlockRuntime[];
}

export interface NotebookSaveOptions {
  includeSourceIds: NotebookId[]; // Deduplicated source descriptors; one entry/source.
  includeLastResults: boolean; // Defaults true. Pinned and block dependencies override false.
}

export interface NotebookTargetFingerprint {
  bytes: string;
  modifiedNs: string | null;
  sha256: string;
}
export interface NotebookSaveRequest {
  operationId: string;
  revision: number;
  workspace: NotebookWorkspace;
  runtime: NotebookRuntimeMap;
  options: NotebookSaveOptions;
  target: { path: string; expected: NotebookTargetFingerprint | null };
}

// Preferred two-step save: synchronously capture UI; briefly gate destructive edits until
// beginCapture acknowledges backend leases, then allow all editing while write streams.
// Card removal/rerun may otherwise win the race against an unacknowledged invoke.
export interface NotebookCaptureRequest {
  operationId: string;
  revision: number;
  workspace: NotebookWorkspace;
  runtime: NotebookRuntimeMap;
  options: NotebookSaveOptions;
}
export interface NotebookCaptureResponse {
  captureId: string;
  revision: number;
  estimatedBytes: string;
}
export interface NotebookWriteRequest {
  operationId: string;
  captureId: string;
  target: { path: string; expected: NotebookTargetFingerprint | null };
}

export interface NotebookProgress {
  operationId: string;
  state: "running" | "complete" | "cancelled" | "failed";
  stage:
    | "capture"
    | "validate"
    | "source"
    | "snapshot"
    | "copy"
    | "write"
    | "commit"
    | "open"
    | "export";
  completedBytes: string;
  totalBytes: string | null;
  message: string;
}
export interface NotebookDiagnostic {
  sourceId: NotebookId | null;
  ownerId: NotebookId | null;
  code:
    | "missing"
    | "metadataChanged"
    | "metadataOnly"
    | "contentChanged"
    | "schemaChanged"
    | "resultOmitted"
    | "unresolvedColumn";
  message: string;
}
export interface NotebookOpenedSource {
  sourceId: NotebookId;
  state: "ready" | "missing" | "changed" | "schemaChanged";
  summary: FileSummary | null;
  page: DataPage | null;
  table: SqlTableDescriptor | null;
}
export interface NotebookOpenedResult {
  resultId: NotebookId;
  status: SqlStatus;
  summary: FileSummary;
  page: DataPage;
}
export interface NotebookOpenResponse {
  stageId: string; // Backend staged lifetime token, not an archive identity.
  workspace: NotebookWorkspace;
  runtime: NotebookRuntimeMap;
  sources: NotebookOpenedSource[];
  results: NotebookOpenedResult[];
  diagnostics: NotebookDiagnostic[];
  target: { path: string; fingerprint: NotebookTargetFingerprint };
}
export interface NotebookSaveResponse {
  revision: number;
  workspace: NotebookWorkspace; // Hashes/snapshot descriptors finalized by backend.
  target: { path: string; fingerprint: NotebookTargetFingerprint };
}

export interface NotebookRelinkRequest {
  operationId: string;
  stageId: string;
  sourceId: NotebookId;
  path: string;
  acceptContentChange: boolean;
}
export interface NotebookRelinkResponse {
  source: NotebookSource;
  runtime: NotebookFileRuntime | null;
  opened: NotebookOpenedSource;
  diagnostics: NotebookDiagnostic[];
}

// Common inputs to Root's exporters. No ECharts option functions cross IPC.
export interface NotebookRenderedCard {
  cardId: NotebookId;
  data: ChartData;
  overviewData?: ChartData;
  categoryOrder?: string[];
  xLabel: string;
  yLabel: string | null;
  sourceDescription: string;
  sql: string | null;
  capturedAt: string;
}
export interface NotebookShareOptions {
  sheetIds: NotebookId[];
  extent: "current" | "entire";
  includeLabels: boolean;
  includeSql: boolean;
  includePaths: boolean;
  includeSourceDescriptions: boolean;
}
export interface NotebookHtmlRequest {
  operationId: string;
  workspace: NotebookWorkspace;
  cards: NotebookRenderedCard[];
  options: NotebookShareOptions;
}
export interface NotebookJupyterRequest {
  captureId?: string;
  operationId: string;
  workspace: NotebookWorkspace;
  runtime: NotebookRuntimeMap;
  cards: NotebookRenderedCard[];
  options: NotebookShareOptions & { mode: "currentResults" | "rerunSources" };
}
