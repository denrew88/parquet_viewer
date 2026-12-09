import type { MutableRefObject } from "react";
import type { DataPage, FileSummary } from "../backend";
import type { QueryPlan } from "../query/model";
import type { SqlExecutionSnapshot } from "../sql-workspace/workspaceState";
import type { SqlSourceIdentity, SqlStatus, SqlTableBinding } from "../sql-workspace/backend";
import type { ChartSheet } from "../chart-workspace/chartModel";
import type { PlotView } from "../chart-workspace/usePlotZoom";
import type { RenderedChart } from "../chart-workspace/useChartJob";
import type { NotebookGridView } from "./model";

export const emptyGridView = (): NotebookGridView => ({ order: [], hidden: [], widths: {} });
export interface NotebookSqlRuntimeState {
  pendingExecution?: SqlExecutionSnapshot | null;
  sql: string;
  tables: SqlTableBinding[];
  result: {
    execution: SqlExecutionSnapshot;
    status: SqlStatus;
    summary: FileSummary;
    page: DataPage;
    savedAt?: string;
  } | null;
  omittedResult?: { sql: string; capturedAt: string };
  draftPlan: QueryPlan;
  committedPlan: QueryPlan;
  grid: NotebookGridView;
}
export interface NotebookSqlTabRuntime {
  id: string;
  name: string;
  origin?: SqlSourceIdentity;
  state: NotebookSqlRuntimeState;
}
export interface NotebookSqlRuntime {
  tabs: NotebookSqlTabRuntime[];
  activeId: string;
  history: NonNullable<NotebookSqlRuntimeState["result"]>[];
}
export interface NotebookChartRuntime {
  pendingResults?: import("../chart-workspace/contract").ChartSqlSource[];
  sheets: ChartSheet[];
  active: string;
  selected: Record<string, string | undefined>;
  views: Record<string, PlotView | null>;
  semanticDetails?: Record<string, { kind: "range"; x: [number, number]; y?: [number, number] }>;
  plotDomains?: Record<string, [number, number, number, number]>;
  viewSources?: Record<string, string>;
  rendered: Record<string, RenderedChart>;
}
export type NotebookStateHandle<T> = MutableRefObject<{
  capture(): T;
  pruneHistory?(runtimeResultIds: ReadonlySet<string>): void;
  retire?(): void;
  resume?(): void;
  dispose?(): Promise<void>;
} | null>;
