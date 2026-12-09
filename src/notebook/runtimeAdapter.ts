import type { CsvParsingProfileWire, FileSummary } from "../backend";
import type { ChartColumn, ChartSource } from "../chart-workspace/contract";
import type { ChartCardModel, ColumnBinding } from "../chart-workspace/chartModel";
import { sourceIdentity } from "../chart-workspace/chartModel";
import type { QueryPlan } from "../query/model";
import { EMPTY_QUERY_PLAN } from "../query/model";
import type { SqlTableBinding } from "../sql-workspace/backend";
import type {
  NotebookAnalysisView,
  NotebookBlock,
  NotebookCard,
  NotebookChartBinding,
  NotebookColumn,
  NotebookColumnRef,
  NotebookDataState,
  NotebookGridView,
  NotebookOpenResponse,
  NotebookResult,
  NotebookRuntimeMap,
  NotebookSource,
  NotebookTableBinding,
  NotebookWorkspace,
} from "./model";
import {
  emptyGridView,
  type NotebookChartRuntime,
  type NotebookSqlRuntime,
  type NotebookSqlRuntimeState,
} from "./runtimeState";

export const notebookUuid = () => crypto.randomUUID();
const identity = (documentId: string, sessionId: string) => JSON.stringify([documentId, sessionId]);
const resultIdentity = (runId: string, resultId: string) => JSON.stringify([runId, resultId]);
const notebookFormat = (format: string): NotebookSource["format"] => {
  if (format === "csv" || format === "parquet") return format;
  if (format === "oesHdf5" || format === "oefH5") return "oefH5";
  throw new Error(`Data Viewer Notebook does not support source format '${format}'.`);
};
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const schema = (columns: ChartColumn[], nullable: readonly boolean[] = []): NotebookColumn[] =>
  columns.map((column, ordinal) => ({
    id: `c${ordinal}`,
    ordinal,
    name: column.name,
    logicalType: column.logicalType,
    nullable: nullable[ordinal] ?? true,
  }));
export function remapPlan(
  plan: QueryPlan,
  from: readonly string[],
  to: readonly string[],
): QueryPlan {
  const key = (id: string) => {
    const ordinal = from.indexOf(id);
    return ordinal < 0 ? id : (to[ordinal] ?? id);
  };
  return {
    filters: plan.filters.map((filter) => ({
      ...filter,
      columnId: key(filter.columnId),
      values: [...filter.values],
    })),
    search: plan.search
      ? { ...plan.search, targetColumnIds: plan.search.targetColumnIds.map(key) }
      : null,
    sort: plan.sort.map((sort) => ({ ...sort, columnId: key(sort.columnId) })),
    projection: plan.projection.map(key),
  };
}
export function remapGrid(
  view: NotebookGridView,
  from: readonly string[],
  to: readonly string[],
): NotebookGridView {
  const key = (id: string) => {
    const ordinal = from.indexOf(id);
    return ordinal < 0 ? id : (to[ordinal] ?? id);
  };
  return {
    order: view.order.map(key),
    hidden: view.hidden.map(key),
    widths: Object.fromEntries(Object.entries(view.widths).map(([id, width]) => [key(id), width])),
  };
}
const view = (
  draft: QueryPlan,
  committed: QueryPlan,
  grid: NotebookGridView,
  from: string[],
  to: string[],
): NotebookAnalysisView => ({
  draftPlan: remapPlan(draft, from, to),
  committedPlan: remapPlan(committed, from, to),
  grid: remapGrid(grid, from, to),
});

export interface NotebookLiveFile {
  id: string;
  documentId: string;
  sessionId: string;
  summary: FileSummary;
  activeTab: "data" | "schema" | "metadata";
  profile?: CsvParsingProfileWire;
  draftPlan?: QueryPlan;
  committedPlan?: QueryPlan;
  grid?: NotebookGridView;
  unresolvedView?: NotebookDataState["unresolvedView"];
}
interface SourceRecord {
  portable: NotebookSource;
  runtime: NotebookRuntimeMap["sources"][number];
  available: boolean;
  profileKnown: boolean;
}
interface ResultRecord {
  portable: NotebookResult;
  runtime: NotebookRuntimeMap["results"][number];
}

/** A registry of provenance descriptors, independent of mounted tabs and chart ownership. */
export class NotebookRuntimeAdapter {
  sourceDescriptor(id: string) {
    return (
      [...this.sources.values()].find((record) => record.portable.id === id)?.portable ??
      this.restored?.sources.find((source) => source.id === id)
    );
  }
  private ids = new Map<string, string>();
  private sources = new Map<string, SourceRecord>();
  private results = new Map<string, ResultRecord>();
  private blocks = new Map<string, NotebookBlock>();
  private restored: NotebookWorkspace | null = null;
  private createdAt = new Date().toISOString();
  private metadataHolds = new Map<string, number>();
  readonly id: string;
  constructor(opened?: NotebookOpenResponse) {
    this.id = opened?.workspace.id ?? notebookUuid();
    if (!opened) return;
    this.restored = clone(opened.workspace);
    this.createdAt = opened.workspace.createdAt;
    for (const runtime of opened.runtime.sources) {
      const portable = opened.workspace.sources.find((source) => source.id === runtime.sourceId);
      if (portable) {
        this.sources.set(identity(runtime.documentId, runtime.sessionId), {
          portable,
          runtime,
          available: true,
          profileKnown: true,
        });
        if (portable.path) this.ids.set(`file:${portable.path}`, portable.fileId);
      }
    }
    for (const runtime of opened.runtime.results) {
      const portable = opened.workspace.results.find((result) => result.id === runtime.resultId);
      if (portable)
        this.results.set(resultIdentity(runtime.runId, runtime.runtimeResultId), {
          portable,
          runtime,
        });
    }
    for (const block of opened.workspace.blocks) this.blocks.set(block.id, block);
    for (const runtime of opened.runtime.blocks)
      if (runtime.runtimeBlockId) this.ids.set(`block:${runtime.runtimeBlockId}`, runtime.blockId);
    for (const tab of opened.workspace.state.sql) this.ids.set(`tab:${tab.id}`, tab.id);
    for (const sheet of opened.workspace.state.charts) {
      this.ids.set(`sheet:${sheet.id}`, sheet.id);
      for (const card of sheet.cards) {
        this.ids.set(`card:${card.id}`, card.id);
        if (card.binding?.kind === "unavailable")
          this.ids.set(`tab:${card.binding.sourceId}`, card.binding.sourceId);
      }
    }
  }
  stable(kind: string, key: string): string {
    const token = `${kind}:${key}`;
    let value = this.ids.get(token);
    if (!value) {
      value = notebookUuid();
      this.ids.set(token, value);
    }
    return value;
  }
  relinked(opened: NotebookOpenResponse): NotebookRuntimeAdapter {
    const next = new NotebookRuntimeAdapter(opened);
    for (const [key, value] of this.ids) next.ids.set(key, value);
    return next;
  }
  retainMetadata(workspace: NotebookWorkspace): () => void {
    const ids = [...workspace.sources, ...workspace.results, ...workspace.blocks].map(
      (item) => item.id,
    );
    for (const id of ids) this.metadataHolds.set(id, (this.metadataHolds.get(id) ?? 0) + 1);
    return () => {
      for (const id of ids) {
        const count = (this.metadataHolds.get(id) ?? 1) - 1;
        if (count) this.metadataHolds.set(id, count);
        else this.metadataHolds.delete(id);
      }
    };
  }
  metadataResultIds(): ReadonlySet<string> {
    return new Set([...this.results.values()].map((item) => item.runtime.runtimeResultId));
  }
  metadataSourceKeys(): ReadonlySet<string> {
    return new Set(this.sources.keys());
  }
  prune(
    workspace: NotebookWorkspace,
    pendingSources: ChartSource[],
    pendingExecutions: readonly (readonly SqlTableBinding[])[] = [],
  ) {
    const keepSources = new Set(workspace.sources.map((item) => item.id));
    const keepResults = new Set(workspace.results.map((item) => item.id));
    const keepBlocks = new Set(workspace.blocks.map((item) => item.id));
    const keepResult = (runId: string, resultId: string) => {
      const result = this.results.get(resultIdentity(runId, resultId));
      if (result) {
        keepResults.add(result.portable.id);
        result.portable.bindings.forEach((binding) => keepSources.add(binding.sourceId));
      }
    };
    for (const source of pendingSources) {
      if (source.kind === "sql") keepResult(source.runId, source.resultId);
      if (source.kind === "file") {
        const record = this.sources.get(identity(source.documentId, source.sessionId));
        if (record) keepSources.add(record.portable.id);
      }
    }
    for (const tables of pendingExecutions)
      for (const table of tables) {
        const record = this.sources.get(identity(table.documentId, table.sessionId));
        if (record) keepSources.add(record.portable.id);
      }
    for (const [key, record] of this.results)
      if (!keepResults.has(record.portable.id) && !this.metadataHolds.has(record.portable.id))
        this.results.delete(key);
    for (const [key, record] of this.sources)
      if (!keepSources.has(record.portable.id) && !this.metadataHolds.has(record.portable.id))
        this.sources.delete(key);
    for (const [key, record] of this.blocks)
      if (!keepBlocks.has(record.id) && !this.metadataHolds.has(record.id)) this.blocks.delete(key);
    const liveIds = new Set([
      workspace.id,
      ...keepSources,
      ...keepResults,
      ...keepBlocks,
      ...[...this.sources.values()].map((source) => source.portable.fileId),
      ...workspace.state.sql.map((tab) => tab.id),
      ...workspace.state.charts.flatMap((sheet) => [
        sheet.id,
        ...sheet.cards.flatMap((card) => [
          card.id,
          ...(card.binding?.kind === "unavailable" ? [card.binding.sourceId] : []),
        ]),
      ]),
      ...this.metadataHolds.keys(),
    ]);
    for (const [key, value] of this.ids) if (!liveIds.has(value)) this.ids.delete(key);
    this.restored = clone(workspace);
  }
  observeFile(file: NotebookLiveFile): SourceRecord {
    const token = identity(file.documentId, file.sessionId);
    const existing = this.sources.get(token);
    if (existing) {
      existing.available = true;
      if (file.profile) this.provideCsvProfile(file.documentId, file.sessionId, file.profile);
      return existing;
    }
    const columns = file.summary.columns.map((column, ordinal) => ({
      id: `c${ordinal}`,
      ordinal,
      name: file.summary.columnLabels?.[column.name] ?? column.name,
      logicalType: column.logicalType,
      nullable: column.nullable,
    }));
    const sourceId = this.stable("source", token);
    const previousGeneration = [...this.sources.values()].find(
      (record) => record.runtime.documentId === file.documentId,
    );
    for (const previous of this.sources.values())
      if (previous.runtime.documentId === file.documentId) previous.available = false;
    const portable: NotebookSource = {
      id: sourceId,
      fileId: previousGeneration?.portable.fileId ?? this.stable("file", file.summary.path),
      label: file.summary.fileName,
      format: notebookFormat(file.summary.format),
      path: previousGeneration?.portable.path ?? file.summary.path,
      columns,
      rowCount: file.summary.rowCount,
      fingerprint: { bytes: String(file.summary.fileSize), modifiedNs: null, sha256: null },
      entry: null,
      csv:
        file.summary.format === "csv"
          ? {
              headerMode: file.summary.csvMetadata?.headerMode ?? "auto",
              headerUsed: file.summary.csvMetadata?.headerUsed ?? true,
              delimiter: file.summary.csvMetadata?.delimiter ?? ",",
              profile: {
                mode: file.profile?.mode ?? "auto",
                columns: clone(file.profile?.columns ?? []),
              },
            }
          : null,
    };
    const record = {
      portable,
      runtime: {
        sourceId,
        documentId: file.documentId,
        sessionId: file.sessionId,
        columnIds: file.summary.columns.map((column) => column.name),
      },
      available: true,
      profileKnown: file.summary.format !== "csv" || Boolean(file.profile),
    };
    this.sources.set(token, record);
    return record;
  }
  retireFile(documentId: string, sessionId: string) {
    const record = this.sources.get(identity(documentId, sessionId));
    if (record) record.available = false;
  }
  provideCsvProfile(documentId: string, sessionId: string, profile: CsvParsingProfileWire) {
    const record = this.sources.get(identity(documentId, sessionId));
    if (record?.portable.csv) {
      record.portable.csv = {
        ...record.portable.csv,
        profile: { mode: profile.mode, columns: clone(profile.columns) },
      };
      record.profileKnown = true;
    }
  }
  sourceRuntime(sourceId: string) {
    return [...this.sources.values()].find((record) => record.portable.id === sourceId)?.runtime;
  }
  completeProfiles(workspace: NotebookWorkspace, allowProvisional = false): NotebookWorkspace {
    return {
      ...workspace,
      sources: workspace.sources.map((source) => {
        const record = [...this.sources.values()].find((item) => item.portable.id === source.id);
        if (!source.csv || !record) return source;
        if (!record.profileKnown && !allowProvisional)
          throw new Error(
            `The exact CSV reading settings for '${source.label}' are unavailable. Reopen the source before saving its analysis.`,
          );
        return { ...source, csv: clone(record.portable.csv) };
      }),
    };
  }
  private binding(table: SqlTableBinding): NotebookTableBinding {
    const record = this.sources.get(identity(table.documentId, table.sessionId));
    if (!record)
      throw new Error(
        "The execution-time source configuration is unavailable. Reopen the source or rerun the query before saving.",
      );
    return { sourceId: record.portable.id, alias: table.alias, columnMode: table.columnMode };
  }
  observeResult(result: NonNullable<NotebookSqlRuntimeState["result"]>): ResultRecord {
    const token = resultIdentity(result.status.runId, result.status.resultId!);
    const existing = this.results.get(token);
    if (existing) return existing;
    const id = this.stable("result", token);
    const portable: NotebookResult = {
      id,
      sql: result.execution.sql,
      bindings: result.execution.tables.map((table) => this.binding(table)),
      referencedSourceIds: [
        ...new Set(
          (result.status.referencedSources ?? result.execution.tables).map((source) => {
            const binding = result.execution.tables.find(
              (table) =>
                table.documentId === source.documentId && table.sessionId === source.sessionId,
            );
            if (!binding) throw new Error("SQL provenance contains an unknown referenced source.");
            return this.binding(binding).sourceId;
          }),
        ),
      ],
      columns: schema(
        result.status.columns,
        result.status.columns.map((column) => column.nullable),
      ),
      rowCount: result.status.rowCount ?? result.page.totalRows ?? 0,
      capturedAt: result.savedAt ?? new Date().toISOString(),
      snapshot: { entry: `snapshots/${id}.parquet`, bytes: null, sha256: null },
    };
    const runtime = {
      resultId: id,
      runId: result.status.runId,
      runtimeResultId: result.status.resultId!,
      columnIds: result.status.columns.map((column) => column.id),
      executionSources: result.execution.tables.map((table) => ({
        sourceId: this.binding(table).sourceId,
        documentId: table.documentId,
        sessionId: table.sessionId,
      })),
    };
    const record = { portable, runtime };
    this.results.set(token, record);
    return record;
  }
  recordBlockOrigin(
    runtimeBlockId: string,
    source: ChartSource,
    selection: NotebookBlock["selection"],
    plan: QueryPlan | null = null,
  ) {
    const id = this.stable("block", runtimeBlockId);
    const previous = this.blocks.get(id);
    let origin: NotebookBlock["origin"] = null;
    let columnIds: string[] | undefined;
    let persistentIds: string[] | undefined;
    if (source.kind === "file") {
      const record = this.sources.get(identity(source.documentId, source.sessionId));
      if (record) {
        columnIds = record.runtime.columnIds;
        persistentIds = record.portable.columns.map((column) => column.id);
        origin = {
          kind: "file",
          sourceId: record.portable.id,
          plan: plan ? remapPlan(plan, columnIds, persistentIds) : null,
        };
      }
    } else if (source.kind === "sql") {
      const record = this.results.get(resultIdentity(source.runId, source.resultId));
      if (record) {
        columnIds = record.runtime.columnIds;
        persistentIds = record.portable.columns.map((column) => column.id);
        origin = {
          kind: "sql",
          resultId: record.portable.id,
          plan: plan ? remapPlan(plan, columnIds, persistentIds) : null,
        };
      }
    }
    this.blocks.set(id, {
      id,
      name: previous?.name ?? "Selection",
      columns: previous?.columns ?? [],
      rowCount: previous?.rowCount ?? 0,
      snapshot: { entry: `snapshots/${id}.parquet`, bytes: null, sha256: null },
      capturedAt: new Date().toISOString(),
      origin,
      selection: selection
        ? {
            ...selection,
            columnIds: selection.columnIds.map(
              (id) => persistentIds?.[columnIds?.indexOf(id) ?? -1] ?? id,
            ),
          }
        : null,
    });
  }
  capture(input: {
    files: NotebookLiveFile[];
    openFileIds?: string[];
    sql?: NotebookSqlRuntime;
    charts?: NotebookChartRuntime;
    surface: "files" | "sql" | "charts";
    activeFile: string | null;
  }): { workspace: NotebookWorkspace; runtime: NotebookRuntimeMap } {
    input.files.forEach((file) => this.observeFile(file));
    input.sql?.history.forEach((result) => this.observeResult(result));
    input.sql?.tabs.forEach((tab) => {
      if (tab.state.result) this.observeResult(tab.state.result);
    });
    const datasets = new Map<string, { columns: NotebookColumn[]; runtimeColumns: string[] }>();
    for (const dataset of [
      ...(this.restored?.sources ?? []),
      ...(this.restored?.results ?? []),
      ...(this.restored?.blocks ?? []),
    ])
      datasets.set(dataset.id, {
        columns: dataset.columns,
        runtimeColumns: dataset.columns.map((column) => column.id),
      });
    for (const record of this.sources.values())
      datasets.set(record.portable.id, {
        columns: record.portable.columns,
        runtimeColumns: record.runtime.columnIds,
      });
    for (const record of this.results.values())
      datasets.set(record.portable.id, {
        columns: record.portable.columns,
        runtimeColumns: record.runtime.columnIds,
      });
    const blockRuntime: NotebookRuntimeMap["blocks"] = [];
    const data: NotebookDataState[] = input.files.map((file) => {
      const record = this.observeFile(file);
      return {
        fileId: record.portable.fileId,
        sourceId: record.portable.id,
        activeTab: file.activeTab,
        ...(file.unresolvedView ? { unresolvedView: clone(file.unresolvedView) } : {}),
        view: view(
          file.draftPlan ?? EMPTY_QUERY_PLAN,
          file.committedPlan ?? EMPTY_QUERY_PLAN,
          file.grid ?? emptyGridView(),
          record.runtime.columnIds,
          record.portable.columns.map((column) => column.id),
        ),
      };
    });
    for (const saved of this.restored?.state.data ?? []) {
      if (
        input.openFileIds?.includes(saved.fileId) &&
        !data.some((item) => item.fileId === saved.fileId)
      )
        data.push(saved);
    }
    const dataOrder = input.openFileIds?.map((id) => {
      const file = input.files.find((candidate) => candidate.id === id);
      return file ? this.observeFile(file).portable.fileId : id;
    });
    if (dataOrder) data.sort((a, b) => dataOrder.indexOf(a.fileId) - dataOrder.indexOf(b.fileId));
    const sql = (input.sql?.tabs ?? []).map((tab) => {
      const result = tab.state.result ? this.observeResult(tab.state.result) : undefined;
      const id = this.stable("tab", tab.id);
      const saved = this.restored?.state.sql.find((item) => item.id === id);
      const bindings = tab.state.tables.map((table) => this.binding(table));
      const registeredSourceIds = new Set(
        [...this.sources.values()].map((source) => source.portable.id),
      );
      for (const missing of saved?.bindings ?? []) {
        if (
          !registeredSourceIds.has(missing.sourceId) &&
          !bindings.some((binding) => binding.sourceId === missing.sourceId)
        )
          bindings.push(missing);
      }
      const from = result?.runtime.columnIds ?? saved?.resultView.grid.order ?? [];
      const to = result?.portable.columns.map((column) => column.id) ?? from;
      return {
        id,
        name: tab.name,
        sql: tab.state.sql,
        bindings: bindings.length ? bindings : (saved?.bindings ?? []),
        originSourceId: tab.origin
          ? (this.sources.get(identity(tab.origin.documentId, tab.origin.sessionId))?.portable.id ??
            null)
          : (saved?.originSourceId ?? null),
        lastResultId: result?.portable.id ?? saved?.lastResultId ?? null,
        resultView: view(tab.state.draftPlan, tab.state.committedPlan, tab.state.grid, from, to),
      };
    });
    const bindingFor = (
      card: ChartCardModel,
    ): { binding: NotebookChartBinding | null; dataset: string | null } => {
      const binding = card.binding;
      if (!binding) return { binding: null, dataset: null };
      if (binding.kind === "file") {
        const documentId = binding.sourceId.replace(/^file:/, "");
        const record = this.sources.get(identity(documentId, binding.sessionId));
        if (!record) {
          const saved = this.restored?.state.charts
            .flatMap((sheet) => sheet.cards)
            .find((item) => item.id === card.id)?.binding;
          if (saved?.kind === "file") return { binding: saved, dataset: saved.sourceId };
          throw new Error(`Source configuration for ${card.title} is unavailable.`);
        }
        if (binding.selection) {
          const selected = binding.selection.columnIds;
          const projected = selected.map(
            (id) => record.portable.columns[record.runtime.columnIds.indexOf(id)],
          );
          if (projected.some((column) => !column))
            throw new Error(`Selection columns for '${card.title}' are unavailable.`);
          const blockId = this.stable(
            "fileSelection",
            JSON.stringify([record.portable.id, selected, binding.selection.rowCount]),
          );
          const prior = this.blocks.get(blockId);
          const columns = projected.map((column, ordinal) => ({
            ...column,
            id: `c${ordinal}`,
            ordinal,
          }));
          const selection = {
            rowStart: 0,
            rowEndExclusive: binding.selection.rowCount,
            columnIds: projected.map((column) => column.id),
          };
          this.blocks.set(blockId, {
            id: blockId,
            name: binding.name,
            columns,
            rowCount: binding.selection.rowCount,
            capturedAt: prior?.capturedAt ?? new Date().toISOString(),
            snapshot: prior?.snapshot ?? {
              entry: `snapshots/${blockId}.parquet`,
              bytes: null,
              sha256: null,
            },
            origin: { kind: "file", sourceId: record.portable.id, plan: null },
            selection,
          });
          datasets.set(blockId, { columns, runtimeColumns: selected });
          if (!blockRuntime.some((item) => item.blockId === blockId))
            blockRuntime.push({
              blockId,
              columnIds: selected,
              fileSelection: {
                sourceId: record.portable.id,
                selection: { ...selection, columnIds: selected },
              },
              executionSources: [
                {
                  sourceId: record.portable.id,
                  documentId: record.runtime.documentId,
                  sessionId: record.runtime.sessionId,
                },
              ],
            });
          return { binding: { kind: "block", blockId }, dataset: blockId };
        }
        return {
          binding: { kind: "file", sourceId: record.portable.id, selection: null },
          dataset: record.portable.id,
        };
      }
      if (binding.kind === "follow") {
        const tabId = this.stable("tab", binding.sourceId.replace(/^sql:/, ""));
        if (!sql.some((tab) => tab.id === tabId))
          return {
            binding: {
              kind: "unavailable",
              sourceKind: "sql",
              sourceId: tabId,
              name: binding.name,
            },
            dataset: null,
          };
        return {
          binding: { kind: "follow", tabId },
          dataset: sql.find((tab) => tab.id === tabId)?.lastResultId ?? null,
        };
      }
      if (binding.kind === "pinned") {
        const record = this.results.get(
          resultIdentity(binding.source.runId, binding.source.resultId),
        );
        if (!record) throw new Error(`Execution provenance for ${card.title} is unavailable.`);
        return {
          binding: { kind: "pinned", resultId: record.portable.id },
          dataset: record.portable.id,
        };
      }
      const block = binding.block;
      const id = this.stable("block", block.blockId);
      const prior = this.blocks.get(id);
      this.blocks.set(id, {
        id,
        name: block.name,
        columns: schema(block.columns),
        rowCount: block.rowCount,
        snapshot: prior?.snapshot ?? {
          entry: `snapshots/${id}.parquet`,
          bytes: null,
          sha256: null,
        },
        capturedAt: prior?.capturedAt ?? new Date().toISOString(),
        origin: prior?.origin ?? null,
        selection: prior?.selection ?? null,
      });
      datasets.set(id, {
        columns: schema(block.columns),
        runtimeColumns: block.columns.map((column) => column.id),
      });
      if (!blockRuntime.some((item) => item.blockId === id)) {
        const origin = this.blocks.get(id)?.origin;
        const historicalResult =
          origin?.kind === "sql"
            ? [...this.results.values()].find((record) => record.portable.id === origin.resultId)
            : undefined;
        const historicalFile =
          origin?.kind === "file" ? this.sourceRuntime(origin.sourceId) : undefined;
        blockRuntime.push({
          blockId: id,
          runtimeBlockId: block.blockId,
          columnIds: block.columns.map((column) => column.id),
          executionSources:
            historicalResult?.runtime.executionSources ??
            (historicalFile
              ? [
                  {
                    sourceId: historicalFile.sourceId,
                    documentId: historicalFile.documentId,
                    sessionId: historicalFile.sessionId,
                  },
                ]
              : []),
        });
      }
      return { binding: { kind: "block", blockId: id }, dataset: id };
    };
    const reference = (
      column: ColumnBinding | null | undefined,
      datasetId: string | null,
      forceDataset = false,
    ): NotebookColumnRef | null => {
      if (!column) return null;
      if (!forceDataset) {
        let historicalId: string | undefined;
        if (column.generation.startsWith("notebook-saved:"))
          historicalId = column.generation.slice("notebook-saved:".length);
        else {
          try {
            const generation = JSON.parse(column.generation) as unknown[];
            if (generation[0] === "sql")
              historicalId = this.results.get(
                resultIdentity(String(generation[1]), String(generation[2])),
              )?.portable.id;
            if (generation[0] === "file")
              historicalId = this.sources.get(
                identity(String(generation[1]), String(generation[2])),
              )?.portable.id;
            if (generation[0] === "block")
              historicalId = this.ids.get(`block:${String(generation[1])}`);
          } catch {
            /* Legacy/invalid generations remain an explicit column diagnostic. */
          }
        }
        if (historicalId && datasets.has(historicalId)) datasetId = historicalId;
      }
      if (!datasetId) return null;
      const dataset = datasets.get(datasetId);
      if (dataset && dataset.runtimeColumns.filter((id) => id === column.column.id).length > 1)
        throw new Error(
          `Column '${column.column.name}' is ambiguous in this source. Use an SQL result with ordinal column mode before saving this chart.`,
        );
      const ordinal = dataset?.runtimeColumns.indexOf(column.column.id) ?? -1;
      if (ordinal < 0)
        throw new Error(
          `Column provenance for '${column.column.name}' is unavailable. Select this column again before saving.`,
        );
      return {
        datasetId,
        columnId: dataset!.columns[ordinal].id,
        ordinal,
        name: column.column.name,
        logicalType: column.column.logicalType,
      };
    };
    const charts = (input.charts?.sheets ?? []).map((sheet) => ({
      id: this.stable("sheet", sheet.id),
      name: sheet.name,
      cards: sheet.cards.map((card): NotebookCard => {
        const { binding, dataset } = bindingFor(card);
        const projectedSelection = card.binding?.kind === "file" && Boolean(card.binding.selection);
        const { scatterLabel, ...options } = card.options;
        const filterColumn = reference(card.filter?.column, dataset, projectedSelection);
        return {
          id: this.stable("card", card.id),
          title: card.title,
          kind: card.kind,
          binding,
          x: reference(card.x, dataset, projectedSelection),
          y: reference(card.y, dataset, projectedSelection),
          filter:
            card.filter && filterColumn
              ? { column: filterColumn, equals: card.filter.equals }
              : null,
          options: {
            ...options,
            ...(scatterLabel
              ? { scatterLabel: reference(scatterLabel, dataset, projectedSelection) }
              : {}),
          },
          width: card.width,
          height: card.height,
          view: input.charts?.views[card.id] ?? null,
          ...(input.charts?.semanticDetails?.[card.id]
            ? { semanticDetail: input.charts.semanticDetails[card.id] }
            : {}),
          ...(input.charts?.plotDomains?.[card.id]
            ? { plotDomain: input.charts.plotDomains[card.id] }
            : {}),
        };
      }),
    }));
    const neededResults = new Set(
      sql.flatMap((tab) => (tab.lastResultId ? [tab.lastResultId] : [])),
    );
    const neededSources = new Set(data.map((item) => item.sourceId));
    data.forEach((item) => {
      if (item.unresolvedView) neededSources.add(item.unresolvedView.sourceId);
    });
    sql.forEach((tab) => tab.bindings.forEach((binding) => neededSources.add(binding.sourceId)));
    sql.forEach((tab) => {
      if (tab.originSourceId) neededSources.add(tab.originSourceId);
    });
    const neededBlocks = new Set<string>();
    charts
      .flatMap((sheet) => sheet.cards)
      .forEach((card) => {
        if (card.binding?.kind === "pinned") neededResults.add(card.binding.resultId);
        if (card.binding?.kind === "file") neededSources.add(card.binding.sourceId);
        if (card.binding?.kind === "block") neededBlocks.add(card.binding.blockId);
      });
    const blocks = [...this.blocks.values()].filter((block) => neededBlocks.has(block.id));
    const dataResultIds = new Set(neededResults);
    charts
      .flatMap((sheet) => sheet.cards)
      .forEach((card) => {
        for (const ref of [card.x, card.y, card.filter?.column, card.options.scatterLabel]) {
          if (!ref) continue;
          if (
            [...this.sources.values()].some((record) => record.portable.id === ref.datasetId) ||
            this.restored?.sources.some((record) => record.id === ref.datasetId)
          )
            neededSources.add(ref.datasetId);
          if (
            [...this.results.values()].some((record) => record.portable.id === ref.datasetId) ||
            this.restored?.results.some((record) => record.id === ref.datasetId)
          )
            neededResults.add(ref.datasetId);
        }
      });
    blocks.forEach((block) => {
      if (block.origin?.kind === "sql") neededResults.add(block.origin.resultId);
      if (block.origin?.kind === "file") neededSources.add(block.origin.sourceId);
    });
    const resultRecords = [...this.results.values()].filter((record) =>
      neededResults.has(record.portable.id),
    );
    const results = resultRecords.map((record) =>
      dataResultIds.has(record.portable.id)
        ? record.portable
        : { ...record.portable, snapshot: null },
    );
    for (const id of neededResults)
      if (!results.some((result) => result.id === id)) {
        const saved = this.restored?.results.find((result) => result.id === id);
        if (saved) results.push(dataResultIds.has(saved.id) ? saved : { ...saved, snapshot: null });
      }
    results.forEach((result) =>
      result.bindings.forEach((binding) => neededSources.add(binding.sourceId)),
    );
    const sourceRecords = [...this.sources.values()].filter((record) =>
      neededSources.has(record.portable.id),
    );
    const sources = sourceRecords.map((record) => record.portable);
    for (const id of neededSources)
      if (!sources.some((source) => source.id === id)) {
        const saved = this.restored?.sources.find((source) => source.id === id);
        if (saved) sources.push(saved);
      }
    const activeFile = input.files.find((file) => file.id === input.activeFile);
    return clone({
      workspace: {
        format: "Data Viewer Notebook",
        formatVersion: 1,
        id: this.id,
        createdAt: this.createdAt,
        savedAt: new Date().toISOString(),
        sources,
        results,
        blocks,
        state: {
          data,
          sql,
          charts,
          active: {
            workspace: input.surface === "files" ? "data" : input.surface,
            fileId: activeFile
              ? this.observeFile(activeFile).portable.fileId
              : (data.find((item) => item.fileId === input.activeFile)?.fileId ?? null),
            sqlTabId: input.sql?.tabs.some((tab) => tab.id === input.sql?.activeId)
              ? this.stable("tab", input.sql.activeId)
              : (sql[0]?.id ?? null),
            sheetId: input.charts?.sheets.some((sheet) => sheet.id === input.charts?.active)
              ? this.stable("sheet", input.charts.active)
              : (charts[0]?.id ?? null),
            selectedCards: Object.fromEntries(
              Object.entries(input.charts?.selected ?? {}).flatMap(([sheetId, cardId]) =>
                cardId &&
                input.charts?.sheets
                  .find((sheet) => sheet.id === sheetId)
                  ?.cards.some((card) => card.id === cardId)
                  ? [[this.stable("sheet", sheetId), this.stable("card", cardId)]]
                  : [],
              ),
            ),
          },
        },
      },
      runtime: {
        sources: sourceRecords.filter((record) => record.available).map((record) => record.runtime),
        results: resultRecords
          .filter((record) => dataResultIds.has(record.portable.id))
          .map((record) => record.runtime),
        blocks: blockRuntime,
      },
    });
  }
}

export function restoreNotebookStates(opened: NotebookOpenResponse): {
  sql: NotebookSqlRuntime;
  charts: NotebookChartRuntime;
} {
  const { workspace, runtime } = opened;
  const bindings = (list: NotebookTableBinding[]) =>
    list.flatMap((binding) => {
      const source = runtime.sources.find((item) => item.sourceId === binding.sourceId);
      return source
        ? [
            {
              documentId: source.documentId,
              sessionId: source.sessionId,
              alias: binding.alias,
              columnMode: binding.columnMode,
            },
          ]
        : [];
    });
  const columnsFor = (id: string) =>
    workspace.sources.find((item) => item.id === id)?.columns ??
    workspace.results.find((item) => item.id === id)?.columns ??
    workspace.blocks.find((item) => item.id === id)?.columns ??
    [];
  const sourceFor = (id: string): ChartSource | null => {
    const source = runtime.sources.find((item) => item.sourceId === id);
    if (source) return { kind: "file", documentId: source.documentId, sessionId: source.sessionId };
    const result = runtime.results.find((item) => item.resultId === id);
    if (result) return { kind: "sql", runId: result.runId, resultId: result.runtimeResultId };
    const block = runtime.blocks.find((item) => item.blockId === id);
    if (block?.runtimeBlockId) return { kind: "block", blockId: block.runtimeBlockId };
    const file = runtime.sources.find((item) => item.sourceId === block?.fileSelection?.sourceId);
    return file ? { kind: "file", documentId: file.documentId, sessionId: file.sessionId } : null;
  };
  const keysFor = (id: string) =>
    runtime.sources.find((item) => item.sourceId === id)?.columnIds ??
    runtime.results.find((item) => item.resultId === id)?.columnIds ??
    runtime.blocks.find((item) => item.blockId === id)?.columnIds ??
    columnsFor(id).map((column) => column.id);
  const column = (ref: NotebookColumnRef | null): ColumnBinding | null => {
    if (!ref) return null;
    const source = sourceFor(ref.datasetId);
    const generation =
      source?.kind === "file"
        ? JSON.stringify(["file", source.documentId, source.sessionId, undefined])
        : source?.kind === "sql"
          ? JSON.stringify(["sql", source.runId, source.resultId, undefined])
          : source
            ? JSON.stringify(["block", source.blockId])
            : `notebook-saved:${ref.datasetId}`;
    return {
      column: {
        id: keysFor(ref.datasetId)[ref.ordinal] ?? ref.columnId,
        name: ref.name,
        logicalType: ref.logicalType,
      },
      generation,
    };
  };
  const resultState = (id: string | null): NotebookSqlRuntimeState["result"] => {
    const portable = workspace.results.find((item) => item.id === id);
    const imported = opened.results.find((item) => item.resultId === id);
    return portable && imported
      ? {
          ...imported,
          status: {
            ...imported.status,
            referencedSources: bindings(
              portable.bindings.filter((binding) =>
                portable.referencedSourceIds.includes(binding.sourceId),
              ),
            ).map(({ documentId, sessionId }) => ({ documentId, sessionId })),
          },
          execution: {
            runId: imported.status.runId,
            sql: portable.sql,
            editorSql: portable.sql,
            tables: bindings(portable.bindings),
          },
          savedAt: portable.capturedAt,
        }
      : null;
  };
  const tabs = workspace.state.sql.map((tab) => {
    const result = resultState(tab.lastResultId);
    const portable = workspace.results.find((item) => item.id === tab.lastResultId);
    const from = portable?.columns.map((column) => column.id) ?? [];
    const to = tab.lastResultId ? keysFor(tab.lastResultId) : from;
    const origin = runtime.sources.find((item) => item.sourceId === tab.originSourceId);
    return {
      id: tab.id,
      name: tab.name,
      ...(origin ? { origin: { documentId: origin.documentId, sessionId: origin.sessionId } } : {}),
      state: {
        sql: tab.sql,
        tables: bindings(tab.bindings),
        result,
        ...(portable && !result
          ? { omittedResult: { sql: portable.sql, capturedAt: portable.capturedAt } }
          : {}),
        draftPlan: remapPlan(tab.resultView.draftPlan, from, to),
        committedPlan: remapPlan(tab.resultView.committedPlan, from, to),
        grid: remapGrid(tab.resultView.grid, from, to),
      },
    };
  });
  return {
    sql: {
      tabs,
      activeId: workspace.state.active.sqlTabId ?? tabs[0]?.id ?? "query-1",
      history: workspace.results.flatMap((item) => resultState(item.id) ?? []),
    },
    charts: {
      sheets: workspace.state.charts.map((sheet) => ({
        ...sheet,
        cards: sheet.cards.map((card): ChartCardModel => {
          const saved = card.binding;
          let binding: ChartCardModel["binding"] = null;
          if (saved?.kind === "unavailable")
            binding = { kind: "follow", sourceId: `sql:${saved.sourceId}`, name: saved.name };
          if (saved?.kind === "follow")
            binding = {
              kind: "follow",
              sourceId: `sql:${saved.tabId}`,
              name: workspace.state.sql.find((tab) => tab.id === saved.tabId)?.name ?? "SQL",
            };
          if (saved?.kind === "file") {
            const source = runtime.sources.find((item) => item.sourceId === saved.sourceId);
            binding = {
              kind: "file",
              sourceId: `file:${source?.documentId ?? saved.sourceId}`,
              sessionId: source?.sessionId ?? "notebook-disconnected",
              name:
                workspace.sources.find((item) => item.id === saved.sourceId)?.label ??
                "Missing source",
              ...(source && saved.selection
                ? {
                    selection: {
                      sessionId: source.sessionId,
                      rowCount: saved.selection.rowCount,
                      columnIds: saved.selection.columnIds.map(
                        (id) =>
                          source.columnIds[
                            columnsFor(saved.sourceId).findIndex((column) => column.id === id)
                          ] ?? id,
                      ),
                    },
                  }
                : {}),
            };
          }
          if (saved?.kind === "pinned") {
            const source = sourceFor(saved.resultId);
            const portable = workspace.results.find((item) => item.id === saved.resultId);
            if (source?.kind === "sql")
              binding = {
                kind: "pinned",
                sourceId: `saved:${saved.resultId}`,
                name: "Saved result",
                source,
                columns: columnsFor(saved.resultId).map((column, ordinal) => ({
                  id: keysFor(saved.resultId)[ordinal],
                  name: column.name,
                  logicalType: column.logicalType,
                })),
                sqlReference: {
                  statement: portable?.sql ?? "",
                  referencedSources: bindings(portable?.bindings ?? []),
                },
              };
          }
          if (saved?.kind === "block") {
            const source = sourceFor(saved.blockId);
            const portable = workspace.blocks.find((item) => item.id === saved.blockId);
            if (source?.kind === "block" && portable)
              binding = {
                kind: "block",
                block: {
                  blockId: source.blockId,
                  name: portable.name,
                  rowCount: portable.rowCount,
                  columns: portable.columns.map((column, ordinal) => ({
                    id: keysFor(saved.blockId)[ordinal],
                    name: column.name,
                    logicalType: column.logicalType,
                  })),
                },
              };
            const raw = runtime.blocks.find((item) => item.blockId === saved.blockId);
            if (source?.kind === "file" && raw?.fileSelection && portable)
              binding = {
                kind: "file",
                sourceId: `file:${source.documentId}`,
                sessionId: source.sessionId,
                name: portable.name,
                selection: {
                  sessionId: source.sessionId,
                  columnIds: raw.fileSelection.selection.columnIds,
                  rowCount: portable.rowCount,
                },
              };
          }
          return {
            id: card.id,
            title: card.title,
            kind: card.kind,
            binding,
            x: column(card.x),
            y: column(card.y),
            filter: card.filter
              ? { column: column(card.filter.column)!, equals: card.filter.equals }
              : null,
            options: { ...card.options, scatterLabel: column(card.options.scatterLabel ?? null) },
            width: card.width,
            height: card.height,
          };
        }),
      })),
      active: workspace.state.active.sheetId ?? workspace.state.charts[0]?.id ?? "sheet-1",
      selected: workspace.state.active.selectedCards,
      views: Object.fromEntries(
        workspace.state.charts.flatMap((sheet) => sheet.cards.map((card) => [card.id, card.view])),
      ),
      rendered: {},
      semanticDetails: Object.fromEntries(
        workspace.state.charts.flatMap((sheet) =>
          sheet.cards.flatMap((card) =>
            card.semanticDetail ? [[card.id, card.semanticDetail]] : [],
          ),
        ),
      ),
      plotDomains: Object.fromEntries(
        workspace.state.charts.flatMap((sheet) =>
          sheet.cards.flatMap((card) => (card.plotDomain ? [[card.id, card.plotDomain]] : [])),
        ),
      ),
      viewSources: Object.fromEntries(
        workspace.state.charts.flatMap((sheet) =>
          sheet.cards.flatMap((card) => {
            const binding = card.binding;
            const datasetId =
              binding?.kind === "file"
                ? binding.sourceId
                : binding?.kind === "pinned"
                  ? binding.resultId
                  : binding?.kind === "block"
                    ? binding.blockId
                    : binding?.kind === "follow"
                      ? workspace.state.sql.find((tab) => tab.id === binding.tabId)?.lastResultId
                      : null;
            const source = datasetId && sourceFor(datasetId);
            return source ? [[card.id, sourceIdentity(source)]] : [];
          }),
        ),
      ),
    },
  };
}
