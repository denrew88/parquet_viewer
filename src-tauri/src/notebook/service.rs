//! Notebook operation lifetimes, grants and immutable capture. No UI state lives here.
#[path = "jupyter_export.rs"]
mod jupyter_export;
#[path = "render.rs"]
mod render;
use super::{
    archive,
    model::{self, Column, Fingerprint, Source, Workspace},
    transaction::{self, TargetFingerprint},
    wire::*,
};
use crate::{
    data::{notebook_snapshot::SnapshotColumn, DataSource},
    domain::*,
    platform::{DocumentRegistry, StagedDocument},
    query::{
        chart::{BlockNotebookLease, ChartStore, StagedNotebookBlock},
        QueryService, SqlNotebookLease, StagedNotebookSql,
    },
    storage::QueryTempLease,
};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
};

const MAX_OPERATIONS: usize = 64;
const CAPTURE_COUNT: usize = 2;
const NOTEBOOK_TEMP_CAP: u64 = 10 * 1024 * 1024 * 1024;

pub struct Context<'a> {
    pub documents: &'a DocumentRegistry<DataSource>,
    pub query: &'a Arc<QueryService>,
    pub charts: &'a ChartStore,
}
pub struct Operation {
    pub cancel: Arc<AtomicBool>,
    progress: Mutex<Progress>,
}
impl Operation {
    fn update(&self, stage: &str, bytes: u64, message: &str) -> Result<(), DataError> {
        transaction::check(&self.cancel)?;
        let mut p = self.progress.lock().map_err(|_| unavailable())?;
        p.stage = stage.to_owned();
        p.completed_bytes = bytes.to_string();
        p.message = message.to_owned();
        Ok(())
    }
    fn finish(&self, result: &Result<(), DataError>) {
        if let Ok(mut p) = self.progress.lock() {
            p.state = match result {
                Ok(()) => "complete",
                Err(e) if e.code == DataErrorCode::TaskCancelled => "cancelled",
                Err(_) => "failed",
            }
            .to_owned();
            if let Err(e) = result {
                p.message = e.message.clone();
            }
        }
    }
}
struct Capture {
    operation_id: String,
    cancel: Arc<AtomicBool>,
    jobs: Mutex<HashSet<String>>,
    compute_serial: Mutex<()>,
    file_chart_sources:
        Mutex<HashMap<String, Arc<dyn crate::data::notebook_snapshot::NotebookBatchSource>>>,
    file_plans: HashMap<String, crate::query::NotebookFilePlanLease>,
    revision: u64,
    workspace: Workspace,
    runtime: RuntimeMap,
    sources: HashMap<String, (PathBuf, File, Option<Arc<DataSource>>)>,
    sql: HashMap<String, SqlNotebookLease>,
    blocks: HashMap<String, BlockNotebookLease>,
}
struct Stage {
    owner_id: String,
    explicit_owner: bool,
    response: OpenResponse,
    documents: Vec<StagedDocument<DataSource>>,
    sql: Vec<StagedNotebookSql>,
    blocks: Vec<StagedNotebookBlock>,
    _lease: Arc<QueryTempLease>,
    committed: bool,
}
#[derive(Clone)]
struct Grant {
    kind: String,
    path: PathBuf,
    expected: Option<TargetFingerprint>,
}

#[derive(Default)]
pub struct NotebookManager {
    captures: Mutex<HashMap<String, Arc<Capture>>>,
    stages: Mutex<HashMap<String, Stage>>,
    grants: Mutex<HashMap<(String, String), Grant>>,
    operations: Mutex<HashMap<String, Arc<Operation>>>,
    sequence: AtomicU64,
    pending: Mutex<Vec<Result<String, DataError>>>,
    dirty_state: AtomicU64,
    explicit_owner_seen: AtomicBool,
    pub allow_close: AtomicBool,
}
fn unavailable() -> DataError {
    DataError::invalid_request("The notebook operation registry is unavailable.")
}
fn invalid(message: impl Into<String>) -> DataError {
    DataError::invalid_request(message)
}
pub(crate) fn normalize_owner(owner_id: Option<&str>) -> Result<String, DataError> {
    let owner = owner_id.unwrap_or("default");
    if owner.is_empty()
        || owner.len() > 128
        || !owner
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    {
        return Err(invalid("Invalid notebook owner identity."));
    }
    Ok(owner.into())
}
fn grant_key(kind: &str, path: &Path) -> (String, String) {
    (kind.into(), path_key(path))
}
fn reserve_grant_slot(
    grants: &HashMap<(String, String), Grant>,
    kind: &str,
    path: &Path,
) -> Result<(), DataError> {
    if !grants.contains_key(&grant_key(kind, path)) && grants.len() >= 128 {
        // Existing dialog capabilities may be waiting for a native worker.
        // Refuse only the new destination; never revoke another operation.
        return Err(invalid("The process has reached its 128 file-dialog destination limit. Existing destinations remain available; restart before choosing another new destination."));
    }
    Ok(())
}
fn path_key(path: &Path) -> String {
    #[cfg(windows)]
    {
        path.to_string_lossy().replace('/', "\\").to_lowercase()
    }
    #[cfg(not(windows))]
    {
        path.to_string_lossy().into_owned()
    }
}
fn columns(columns: &[Column]) -> Vec<SnapshotColumn> {
    columns
        .iter()
        .map(|c| SnapshotColumn {
            id: c.id.clone(),
            name: c.name.clone(),
            logical_type: c.logical_type.clone(),
            nullable: c.nullable,
        })
        .collect()
}

impl NotebookManager {
    pub fn is_dirty(&self) -> bool {
        self.dirty_state.load(Ordering::Acquire) & 1 == 1
    }
    pub fn set_dirty(&self, dirty: bool, revision: Option<u64>) -> Result<(), DataError> {
        if revision.is_some_and(|r| r > 9_007_199_254_740_991) {
            return Err(invalid("Invalid notebook dirty-state sequence."));
        }
        let _ = self
            .dirty_state
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |previous| {
                let next = revision.unwrap_or_else(|| (previous >> 1) + 1);
                (next > previous >> 1).then_some((next << 1) | u64::from(dirty))
            });
        Ok(())
    }
    fn next(&self, prefix: &str) -> String {
        format!(
            "{prefix}-{}-{}",
            std::process::id(),
            self.sequence.fetch_add(1, Ordering::Relaxed)
        )
    }
    fn begin(&self, id: &str) -> Result<Arc<Operation>, DataError> {
        if id.is_empty()
            || id.len() > 128
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        {
            return Err(invalid("Invalid notebook operation identity."));
        }
        let mut operations = self.operations.lock().map_err(|_| unavailable())?;
        if operations
            .get(id)
            .is_some_and(|op| op.progress.lock().is_ok_and(|p| p.state == "running"))
        {
            return Err(invalid("This notebook operation is already running."));
        }
        if operations.len() >= MAX_OPERATIONS {
            operations.retain(|_, op| op.progress.lock().is_ok_and(|p| p.state == "running"));
        }
        if operations.len() >= MAX_OPERATIONS {
            return Err(invalid("Too many notebook operations."));
        }
        let operation = Arc::new(Operation {
            cancel: Arc::new(AtomicBool::new(false)),
            progress: Mutex::new(Progress {
                operation_id: id.to_owned(),
                state: "running".into(),
                stage: "capture".into(),
                completed_bytes: "0".into(),
                total_bytes: None,
                message: "Preparing notebook".into(),
            }),
        });
        operations.insert(id.to_owned(), Arc::clone(&operation));
        Ok(operation)
    }
    pub fn cancel(&self, id: &str) -> Result<(), DataError> {
        if let Some(operation) = self.operations.lock().map_err(|_| unavailable())?.get(id) {
            operation.cancel.store(true, Ordering::Release);
        }
        for capture in self
            .captures
            .lock()
            .map_err(|_| unavailable())?
            .values()
            .filter(|capture| capture.operation_id == id)
        {
            capture.cancel.store(true, Ordering::Release);
        }
        Ok(())
    }
    pub fn cancel_chart_jobs(&self, charts: &ChartStore, id: &str) -> Result<(), DataError> {
        for capture in self
            .captures
            .lock()
            .map_err(|_| unavailable())?
            .values()
            .filter(|capture| capture.operation_id == id)
        {
            for request in capture.jobs.lock().map_err(|_| unavailable())?.iter() {
                charts.cancel(request)?;
            }
        }
        Ok(())
    }
    pub fn progress(&self, id: &str) -> Result<Progress, DataError> {
        self.operations
            .lock()
            .map_err(|_| unavailable())?
            .get(id)
            .ok_or_else(|| invalid("Notebook operation was not found."))?
            .progress
            .lock()
            .map(|p| p.clone())
            .map_err(|_| unavailable())
    }
    pub fn grant(&self, kind: &str, path: &Path) -> Result<String, DataError> {
        let canonical = canonical_destination(path)?;
        let cancel = AtomicBool::new(false);
        let expected = if matches!(kind, "save" | "html" | "jupyter") && canonical.exists() {
            Some(transaction::digest(&canonical, &cancel)?)
        } else {
            None
        };
        let key = grant_key(kind, &canonical);
        let mut grants = self.grants.lock().map_err(|_| unavailable())?;
        reserve_grant_slot(&grants, kind, &canonical)?;
        grants.insert(
            key,
            Grant {
                kind: kind.to_owned(),
                path: canonical.clone(),
                expected,
            },
        );
        Ok(canonical.to_string_lossy().into_owned())
    }
    fn authorized(&self, path: &str, kind: &str) -> Result<Grant, DataError> {
        let canonical = canonical_destination(Path::new(path))?;
        let grants = self.grants.lock().map_err(|_| unavailable())?;
        grants
            .get(&grant_key(kind, &canonical))
            .or_else(|| {
                (kind == "open")
                    .then(|| grants.get(&grant_key("save", &canonical)))
                    .flatten()
            })
            .filter(|g| g.kind == kind || (kind == "open" && g.kind == "save"))
            .cloned()
            .ok_or_else(|| invalid("Choose this destination using the notebook file dialog first."))
    }
    pub fn enqueue_path(&self, path: &Path) {
        if path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("dvnb"))
        {
            if let Ok(mut pending) = self.pending.lock() {
                if pending.len() < 8 {
                    pending.push(Ok(path.to_string_lossy().into_owned()));
                }
            }
        }
    }
    pub fn enqueue_error(&self, error: DataError) {
        if let Ok(mut pending) = self.pending.lock() {
            if pending.len() < 8 {
                pending.push(Err(error));
            }
        }
    }
    pub fn take_pending(&self) -> Result<Option<String>, DataError> {
        let mut pending = self.pending.lock().map_err(|_| unavailable())?;
        if pending.is_empty() {
            return Ok(None);
        }
        let path = pending.remove(0)?;
        drop(pending);
        self.grant("open", Path::new(&path)).map(Some)
    }
    pub fn cancel_all(&self) {
        if let Ok(operations) = self.operations.lock() {
            for operation in operations.values() {
                operation.cancel.store(true, Ordering::Release);
            }
        }
        if let Ok(captures) = self.captures.lock() {
            for capture in captures.values() {
                capture.cancel.store(true, Ordering::Release);
            }
        }
    }
    pub fn release_capture(&self, id: &str, charts: &ChartStore) -> Result<(), DataError> {
        let capture = self.captures.lock().map_err(|_| unavailable())?.remove(id);
        if let Some(capture) = capture {
            capture.cancel.store(true, Ordering::Release);
            for job in capture.jobs.lock().map_err(|_| unavailable())?.iter() {
                charts.cancel(job)?;
            }
            invalidate_capture_details(charts, id, &capture);
        }
        Ok(())
    }
    pub fn release_stage(&self, id: &str) -> Result<(), DataError> {
        let stage = self.stages.lock().map_err(|_| unavailable())?.remove(id);
        drop(stage);
        Ok(())
    }

    pub fn capture(
        &self,
        context: &Context<'_>,
        request: CaptureRequest,
    ) -> Result<CaptureResponse, DataError> {
        let operation = self.begin(&request.operation_id)?;
        let outcome = self.capture_inner(context, request, &operation);
        operation.finish(&outcome.as_ref().map(|_| ()).map_err(Clone::clone));
        outcome
    }
    fn capture_inner(
        &self,
        context: &Context<'_>,
        request: CaptureRequest,
        operation: &Operation,
    ) -> Result<CaptureResponse, DataError> {
        let mut workspace = request.workspace;
        workspace.validate(false)?;
        let workspace_id = workspace.id.clone();
        if request.options.include_source_ids.len() > 256 {
            return Err(invalid("Too many included notebook sources."));
        }
        let includes: HashSet<_> = request.options.include_source_ids.iter().cloned().collect();
        let mut file_plans = HashMap::new();
        let mut runtime_ids = HashSet::new();
        if request.runtime.sources.len() > 256 {
            return Err(invalid(
                "Notebook source runtime mappings exceed their bound.",
            ));
        }
        for runtime in &request.runtime.sources {
            if !runtime_ids.insert(&runtime.source_id)
                || !workspace
                    .sources
                    .iter()
                    .any(|source| source.id == runtime.source_id)
            {
                return Err(invalid(
                    "Notebook source runtime mapping is duplicated or has no saved source.",
                ));
            }
            if let Some(query_id) = &runtime.query_id {
                file_plans.insert(
                    runtime.source_id.clone(),
                    context.query.capture_notebook_file_plan(
                        &runtime.document_id,
                        &runtime.session_id,
                        query_id,
                    )?,
                );
            }
        }
        let mandatory: HashSet<_> = workspace.state["charts"]
            .as_array()
            .into_iter()
            .flatten()
            .flat_map(|sheet| sheet["cards"].as_array().into_iter().flatten())
            .filter_map(|card| {
                if card["binding"]["kind"] == "pinned" {
                    card["binding"]["resultId"].as_str().map(str::to_owned)
                } else {
                    None
                }
            })
            .collect();
        let mut sql = HashMap::new();
        let mut blocks = HashMap::new();
        let mut sources = HashMap::new();
        let mut estimated = 0u64;
        let mut estimated_entries = HashSet::new();
        let mut block_files = Vec::new();
        let mut provenance = HashMap::new();
        for result in &mut workspace.results {
            let metadata_runtime = request
                .runtime
                .results
                .iter()
                .find(|runtime| runtime.result_id == result.id);
            let metadata_lease = metadata_runtime
                .map(|runtime| {
                    context.query.capture_notebook_sql(
                        &runtime.run_id,
                        &runtime.runtime_result_id,
                        None,
                    )
                })
                .transpose()?;
            if let (Some(runtime), Some(lease)) = (metadata_runtime, metadata_lease.as_ref()) {
                collect_provenance(
                    &mut provenance,
                    &runtime.execution_sources,
                    lease.execution_sources(),
                )?;
            }
            if !request.options.include_last_results && !mandatory.contains(&result.id) {
                result.snapshot = None;
                continue;
            }
            let Some(snapshot) = result.snapshot.as_mut() else {
                if mandatory.contains(&result.id) {
                    return Err(invalid("A pinned SQL result must be included."));
                }
                continue;
            };
            let runtime = request
                .runtime
                .results
                .iter()
                .find(|r| r.result_id == result.id)
                .ok_or_else(|| invalid("A result selected for saving is no longer available."))?;
            let lease = metadata_lease
                .ok_or_else(|| invalid("A result selected for saving is no longer available."))?;
            if lease.rows() != result.row_count || runtime.column_ids.len() != result.columns.len()
            {
                return Err(invalid("Result metadata changed before notebook capture."));
            }
            for (id, column) in runtime.column_ids.iter().zip(&result.columns) {
                if !lease.columns().iter().any(|actual| {
                    actual.id == *id
                        && actual.name == column.name
                        && actual.logical_type == column.logical_type
                        && actual.nullable == column.nullable
                }) {
                    return Err(invalid(
                        "Result column identity changed before notebook capture.",
                    ));
                }
            }
            snapshot.entry = format!("snapshots/{}.parquet", result.id);
            snapshot.bytes = None;
            snapshot.sha256 = None;
            sql.insert(result.id.clone(), lease);
        }
        for block in &mut workspace.blocks {
            let runtime = request
                .runtime
                .blocks
                .iter()
                .find(|r| r.block_id == block.id)
                .ok_or_else(|| invalid("A selected block is no longer available."))?;
            let lease = if let Some(file) = &runtime.file_selection {
                let source=request.runtime.sources.iter().find(|source|source.source_id==file.source_id).ok_or_else(||invalid("The selected file is no longer available. Reconnect it before saving this selection."))?;
                let data = context
                    .documents
                    .pin_notebook_source(&source.document_id, &source.session_id)
                    .map_err(|_| invalid("The selected file changed before notebook capture."))?;
                block_files.push(open_pinned(Path::new(&data.summary().path))?);
                let provenance = crate::query::NotebookExecutionSource::capture(
                    &source.document_id,
                    &source.session_id,
                    &data,
                )?;
                let selected = context.query.capture_notebook_file_with_plan(
                    &source.document_id,
                    &source.session_id,
                    data,
                    file_plans.get(&source.source_id),
                    &file.selection.column_ids,
                    &columns(&block.columns),
                    &operation.cancel,
                    &mut |status| {
                        operation.update(
                            "capture",
                            status.source_read_bytes,
                            &format!("Preparing selected data: {} rows", status.rows_scanned),
                        )
                    },
                )?;
                BlockNotebookLease::from_file_source(
                    selected,
                    &columns(&block.columns),
                    (file.selection.row_start, file.selection.row_end_exclusive),
                    vec![provenance],
                )?
            } else {
                context.charts.capture_notebook_block(
                    runtime
                        .runtime_block_id
                        .as_deref()
                        .ok_or_else(|| invalid("Selected block runtime identity is missing."))?,
                    &columns(&block.columns),
                )?
            };
            if lease.rows() != block.row_count {
                return Err(invalid(
                    "Selection metadata changed before notebook capture.",
                ));
            }
            collect_provenance(
                &mut provenance,
                &runtime.execution_sources,
                lease.execution_sources(),
            )?;
            if let Some(selection) = &block.selection {
                let start = selection["rowStart"]
                    .as_u64()
                    .ok_or_else(|| invalid("Selection origin row is invalid."))?;
                let end = selection["rowEndExclusive"]
                    .as_u64()
                    .ok_or_else(|| invalid("Selection end row is invalid."))?;
                if start != lease.origin_row_start() || end.checked_sub(start) != Some(lease.rows())
                {
                    return Err(invalid("Selection origin changed before notebook capture."));
                }
            }
            block.snapshot.entry = format!("snapshots/{}.parquet", block.id);
            block.snapshot.bytes = None;
            block.snapshot.sha256 = None;
            blocks.insert(block.id.clone(), lease);
        }
        apply_provenance(&mut workspace, &provenance)?;
        for source in &mut workspace.sources {
            operation.update("capture", estimated, "Verifying source content")?;
            let runtime = request
                .runtime
                .sources
                .iter()
                .find(|r| r.source_id == source.id);
            if let Some(execution) = provenance.get(&source.id) {
                if execution.validate_current().is_err() {
                    if includes.contains(&source.id) {
                        return Err(invalid("A historical source changed or is missing. Its saved result can be kept, but its current file cannot be included as the original execution input."));
                    }
                    source.entry = None;
                    continue;
                }
            }
            let data = runtime
                .map(|r| {
                    context
                        .documents
                        .pin_notebook_source(&r.document_id, &r.session_id)
                        .map_err(|_| invalid("Source changed before notebook capture."))
                })
                .transpose()?;
            if data
                .as_ref()
                .is_some_and(|data| !same_schema(source, &data.summary()))
            {
                return Err(invalid("Source schema changed before notebook capture."));
            }
            if let Some(data) = &data {
                if let Some(metadata) = data.summary().csv_metadata {
                    let mut profile = serde_json::to_value(data.active_csv_profile()?)
                        .map_err(|_| invalid("Cannot capture CSV reading settings."))?;
                    if let Some(fields) = profile.as_object_mut() {
                        fields.remove("generation");
                    }
                    let actual = json!({"headerMode":metadata.header_mode,"headerUsed":metadata.header_used,"delimiter":metadata.delimiter,"profile":profile});
                    source.csv = Some(actual);
                }
            }
            let path = if let Some(data) = &data {
                data.summary().path
            } else if includes.contains(&source.id) {
                let embedded = source
                    .entry
                    .as_ref()
                    .and_then(|entry| {
                        self.stages.lock().ok().and_then(|stages| {
                            stages
                                .values()
                                .find(|stage| {
                                    stage.committed
                                        && stage.response.workspace.id == workspace_id
                                        && stage
                                            .response
                                            .workspace
                                            .sources
                                            .iter()
                                            .any(|saved| saved.id == source.id)
                                })
                                .map(|stage| stage._lease.path().join(entry))
                        })
                    })
                    .filter(|path| path.is_file());
                embedded
                    .map(|path| path.to_string_lossy().into_owned())
                    .or_else(|| source.path.clone())
                    .ok_or_else(|| {
                        invalid("An included source is missing; locate it before saving.")
                    })?
            } else {
                source.entry = None;
                continue;
            };
            let path = PathBuf::from(path);
            let pinned = open_pinned(&path)?;
            let fingerprint = transaction::digest(&path, &operation.cancel)?;
            if source
                .fingerprint
                .as_ref()
                .and_then(|saved| saved.sha256.as_ref())
                .is_some_and(|saved| !saved.eq_ignore_ascii_case(&fingerprint.sha256))
            {
                return Err(invalid("Source content changed. Locate the changed source explicitly before saving; historical results keep their original source version."));
            }
            if data
                .as_ref()
                .is_some_and(|data| data.summary().file_size.to_string() != fingerprint.bytes)
            {
                return Err(invalid("The source file changed after it was opened. Reopen or locate it before saving."));
            }
            let content_hash = fingerprint.sha256.clone();
            source.fingerprint = Some(Fingerprint {
                bytes: fingerprint.bytes.clone(),
                modified_ns: fingerprint.modified_ns.clone(),
                sha256: Some(fingerprint.sha256),
            });
            if includes.contains(&source.id) {
                let extension = match source.format.as_str() {
                    "csv" => "csv",
                    "parquet" => "parquet",
                    _ => "h5",
                };
                let entry = format!("sources/{content_hash}/original.{extension}");
                if estimated_entries.insert(entry.clone()) {
                    estimated = estimated.saturating_add(model::integer(&fingerprint.bytes)?);
                }
                source.entry = Some(entry);
            } else {
                source.entry = None;
            }
            sources.insert(source.id.clone(), (path, pinned, data));
        }
        let id = self.next("notebook-capture");
        let revision = request.revision;
        workspace.validate(false)?;
        let capture = Arc::new(Capture {
            operation_id: request.operation_id,
            cancel: Arc::clone(&operation.cancel),
            jobs: Mutex::new(HashSet::new()),
            compute_serial: Mutex::new(()),
            file_chart_sources: Mutex::new(HashMap::new()),
            file_plans,
            revision,
            workspace,
            runtime: request.runtime,
            sources,
            sql,
            blocks,
        });
        let mut captures = self.captures.lock().map_err(|_| unavailable())?;
        if captures.len() >= CAPTURE_COUNT {
            return Err(invalid(
                "Finish or cancel the existing notebook save first.",
            ));
        }
        captures.insert(id.clone(), capture);
        Ok(CaptureResponse {
            capture_id: id,
            revision,
            estimated_bytes: estimated.to_string(),
        })
    }

    pub fn write(
        &self,
        context: &Context<'_>,
        request: WriteRequest,
    ) -> Result<SaveResponse, DataError> {
        let operation = self.begin(&request.operation_id)?;
        let outcome = (|| {
            let grant = self.authorized(&request.target.path, "save")?;
            protect_destination(context, &grant.path)?;
            if grant
                .path
                .extension()
                .is_none_or(|extension| !extension.eq_ignore_ascii_case("dvnb"))
            {
                return Err(invalid(
                    "Save a Data Viewer Notebook with the .dvnb extension.",
                ));
            }
            let capture = self
                .captures
                .lock()
                .map_err(|_| unavailable())?
                .get(&request.capture_id)
                .cloned()
                .ok_or_else(|| invalid("Notebook capture was released or expired."))?;
            let expected = request.target.expected.or(grant.expected);
            let mut transaction =
                transaction::Transaction::begin(&grant.path, expected, &operation.cancel)?;
            let lease = Arc::new(context.query.chart_detail_temp().allocate_bounded(
                "notebook",
                &self.next("save"),
                NOTEBOOK_TEMP_CAP,
            )?);
            let (workspace, payloads) = materialize(context, &capture, &lease, &operation)?;
            let payload_bytes = payloads.values().try_fold(0u64, |total, path| {
                fs::metadata(path)
                    .map_err(|error| transaction::io(path, error))
                    .and_then(|metadata| {
                        total
                            .checked_add(metadata.len())
                            .ok_or_else(|| invalid("Notebook payload size overflow."))
                    })
            })?;
            let result_bytes = workspace
                .results
                .iter()
                .filter_map(|result| result.snapshot.as_ref())
                .try_fold(0u64, |total, snapshot| {
                    model::integer(
                        snapshot
                            .bytes
                            .as_deref()
                            .ok_or_else(|| invalid("Saved result size is missing."))?,
                    )
                    .and_then(|bytes| {
                        total
                            .checked_add(bytes.saturating_add(16 * 1024 * 1024))
                            .ok_or_else(|| invalid("Notebook restore size overflow."))
                    })
                })?;
            if payload_bytes.saturating_add(result_bytes)
                > context.query.chart_detail_temp().configured_limit()
            {
                return Err(invalid("Estimated restoration storage exceeds the configured managed-storage limit. Keep originals as external references or omit optional SQL results before saving."));
            }
            let available = fs2::available_space(
                grant
                    .path
                    .parent()
                    .ok_or_else(|| invalid("Invalid save destination."))?,
            )
            .map_err(|e| transaction::io(&grant.path, e))?
            .saturating_sub(crate::storage::QUERY_TEMP_SAFETY_RESERVE_BYTES);
            operation.update("write", 0, "Writing notebook archive")?;
            archive::write(
                transaction.file(),
                &workspace,
                &payloads,
                available,
                &operation.cancel,
                &mut |bytes| operation.update("write", bytes, "Writing notebook archive"),
            )?;
            archive::ValidatedArchive::open(transaction.path(), &operation.cancel)?;
            operation.update("commit", 0, "Publishing complete notebook")?;
            let mut grants = self.grants.lock().map_err(|_| unavailable())?;
            let fingerprint = transaction.commit(&operation.cancel)?;
            grants.insert(
                grant_key("save", &grant.path),
                Grant {
                    kind: "save".into(),
                    path: grant.path.clone(),
                    expected: Some(fingerprint.clone()),
                },
            );
            Ok(SaveResponse {
                revision: capture.revision,
                workspace,
                target: SavedTarget {
                    path: grant.path.to_string_lossy().into_owned(),
                    fingerprint,
                },
            })
        })();
        operation.finish(&outcome.as_ref().map(|_| ()).map_err(Clone::clone));
        outcome
    }

    pub fn open(
        &self,
        context: &Context<'_>,
        operation_id: &str,
        path: &str,
    ) -> Result<OpenResponse, DataError> {
        self.open_owned(context, operation_id, path, None)
    }
    pub fn open_owned(
        &self,
        context: &Context<'_>,
        operation_id: &str,
        path: &str,
        owner_id: Option<&str>,
    ) -> Result<OpenResponse, DataError> {
        let owner = normalize_owner(owner_id)?;
        if owner_id.is_some() {
            // Serialize the sticky mode transition with commit admission.
            let _stages = self.stages.lock().map_err(|_| unavailable())?;
            self.explicit_owner_seen.store(true, Ordering::Release);
        }
        let operation = self.begin(operation_id)?;
        let outcome = self.open_inner(context, path, &operation, &owner, owner_id.is_some());
        operation.finish(&outcome.as_ref().map(|_| ()).map_err(Clone::clone));
        outcome
    }
    fn open_inner(
        &self,
        context: &Context<'_>,
        path: &str,
        operation: &Operation,
        owner_id: &str,
        explicit_owner: bool,
    ) -> Result<OpenResponse, DataError> {
        let grant = self.authorized(path, "open")?;
        if grant
            .path
            .extension()
            .is_none_or(|e| !e.eq_ignore_ascii_case("dvnb"))
        {
            return Err(invalid(
                "Open a Data Viewer Notebook with the .dvnb extension.",
            ));
        }
        operation.update("validate", 0, "Validating notebook archive")?;
        let fingerprint = transaction::digest(&grant.path, &operation.cancel)?;
        let mut archive = archive::ValidatedArchive::open(&grant.path, &operation.cancel)?;
        for source in &archive.workspace.sources {
            if let Some(path) = &source.path {
                crate::platform::notebook_paths::validate_local_file_path(Path::new(path))?;
            }
        }
        let id = self.next("notebook-stage");
        let lease = Arc::new(
            context.query.chart_detail_temp().allocate_bounded(
                "notebook",
                &id,
                archive
                    .total_bytes
                    .saturating_add(16 * 1024 * 1024)
                    .min(NOTEBOOK_TEMP_CAP),
            )?,
        );
        let payloads = archive.extract(
            lease.path(),
            lease.allowance_bytes(),
            &operation.cancel,
            &mut |bytes| {
                operation.update("open", bytes, "Verifying and extracting notebook payloads")
            },
        )?;
        lease.commit_usage();
        let workspace = archive.workspace;
        let mut runtime = RuntimeMap::default();
        let mut sources = Vec::new();
        let mut results = Vec::new();
        let mut diagnostics = Vec::new();
        let mut documents = Vec::new();
        let mut staged_sql = Vec::new();
        let mut staged_blocks = Vec::new();
        let used = active_source_ids(&workspace);
        for source in &workspace.sources {
            transaction::check(&operation.cancel)?;
            if !used.contains(&source.id) {
                continue;
            }
            let path = source
                .entry
                .as_ref()
                .and_then(|entry| payloads.get(entry))
                .cloned()
                .or_else(|| source.path.as_ref().map(PathBuf::from));
            if let Some(path) = &path {
                crate::platform::notebook_paths::validate_local_file_path(path)?;
            }
            let Some(path) = path.filter(|p| p.is_file()) else {
                sources.push(unavailable_source(source, "missing"));
                diagnostics.push(diagnostic(
                    source,
                    "missing",
                    "Source file is missing. Use Locate file to reconnect.",
                ));
                continue;
            };
            let _source_pin = open_pinned(&path)?;
            if source.entry.is_none() {
                let actual = transaction::digest(&path, &operation.cancel)?;
                if let Some(expected) = &source.fingerprint {
                    if expected
                        .sha256
                        .as_ref()
                        .is_some_and(|hash| !hash.eq_ignore_ascii_case(&actual.sha256))
                    {
                        sources.push(unavailable_source(source, "changed"));
                        diagnostics.push(diagnostic(source,"contentChanged","Source content changed. Locate it and explicitly accept the new content to reconnect."));
                        continue;
                    }
                    if expected.bytes != actual.bytes || expected.modified_ns != actual.modified_ns
                    {
                        diagnostics.push(diagnostic(source,"metadataChanged","Source metadata changed; SHA-256 verification determines content identity."));
                        if expected.sha256.is_none() {
                            sources.push(unavailable_source(source, "changed"));
                            continue;
                        }
                    }
                    if expected.sha256.is_none() {
                        diagnostics.push(diagnostic(source,"metadataOnly","Source metadata matches, but no historical content hash was recorded. The saved execution input is not hash-verified."));
                    }
                }
            }
            let loaded = load_source(
                source,
                &path,
                Some(Arc::clone(&lease)),
                &operation.cancel,
                false,
                &mut |rows, bytes| {
                    operation.update(
                        "source",
                        bytes,
                        &format!("Restoring CSV settings: {rows} rows validated"),
                    )
                },
            )?;
            let summary = loaded.summary();
            if !same_schema(source, &summary) {
                sources.push(OpenedSource {
                    summary: Some(summary),
                    ..unavailable_source(source, "schemaChanged")
                });
                diagnostics.push(diagnostic(source,"schemaChanged","Saved columns no longer match this source. Axes and filters require explicit selection."));
                continue;
            }
            let projection: Vec<_> = summary
                .columns
                .iter()
                .take(64)
                .map(|c| c.name.clone())
                .collect();
            let page = loaded.read_page_projected(0, 200, Some(&projection))?;
            let query_spec = loaded.query_source_spec().ok();
            let canonical = path_key(&path.canonicalize().map_err(|e| transaction::io(&path, e))?);
            let staged = if owner_id == "default" {
                context
                    .documents
                    .stage_notebook_document(canonical, loaded, page.clone())
            } else {
                context.documents.stage_notebook_document_owned(
                    owner_id,
                    canonical,
                    loaded,
                    page.clone(),
                )
            }
            .map_err(|_| unavailable())?;
            let (document_id, session_id) = staged.identity().map_err(|_| unavailable())?;
            let table = query_spec
                .and_then(|spec| {
                    context
                        .query
                        .describe_sql_tables(vec![(
                            SqlSourceIdentity {
                                document_id: document_id.clone(),
                                session_id: session_id.clone(),
                            },
                            spec,
                        )])
                        .ok()
                })
                .and_then(|mut tables| tables.pop());
            runtime.sources.push(FileRuntime {
                source_id: source.id.clone(),
                document_id,
                session_id,
                column_ids: summary.columns.iter().map(|c| c.name.clone()).collect(),
                query_id: None,
            });
            sources.push(OpenedSource {
                source_id: source.id.clone(),
                state: "ready".into(),
                summary: Some(summary),
                page: Some(page),
                table,
            });
            documents.push(staged);
        }
        for result in &workspace.results {
            let Some(snapshot) = &result.snapshot else {
                diagnostics.push(Diagnostic {
                    source_id: None,
                    owner_id: Some(result.id.clone()),
                    code: "resultOmitted".into(),
                    message: "Result not included — Run to calculate from current sources.".into(),
                });
                continue;
            };
            operation.update("open", 0, "Validating saved SQL results")?;
            let path = payloads
                .get(&snapshot.entry)
                .ok_or_else(|| invalid("A saved result payload is missing."))?;
            let mut staged = context.query.stage_notebook_sql(
                path,
                &columns(&result.columns),
                result.row_count,
                &operation.cancel,
            )?;
            let protected = result
                .bindings
                .iter()
                .filter_map(|binding| {
                    workspace
                        .sources
                        .iter()
                        .find(|source| source.id == binding.source_id)
                })
                .filter_map(|source| source.path.as_ref())
                .map(PathBuf::from)
                .collect::<Vec<_>>();
            staged.protect_sources(&protected)?;
            let status = staged.status().clone();
            let projection: Vec<_> = status
                .columns
                .iter()
                .take(64)
                .map(|c| c.id.clone())
                .collect();
            let page = if projection.is_empty() {
                DataPage {
                    offset: 0,
                    limit: 200,
                    total_rows: status.row_count,
                    columns: Vec::new(),
                    rows: Vec::new(),
                    has_more: false,
                }
            } else {
                staged.initial_page(200, &projection)?
            };
            runtime.results.push(ResultRuntime {
                result_id: result.id.clone(),
                run_id: status.run_id.clone(),
                runtime_result_id: status
                    .result_id
                    .clone()
                    .ok_or_else(|| invalid("Saved result has no runtime identity."))?,
                column_ids: status.columns.iter().map(|c| c.id.clone()).collect(),
                execution_sources: Vec::new(),
            });
            let summary = result_summary(&status);
            results.push(OpenedResult {
                result_id: result.id.clone(),
                status,
                summary,
                page,
            });
            staged_sql.push(staged);
        }
        for block in &workspace.blocks {
            operation.update("open", 0, "Validating saved selections")?;
            let path = payloads
                .get(&block.snapshot.entry)
                .ok_or_else(|| invalid("A selection payload is missing."))?;
            let runtime_id = self.next("notebook-block");
            let mut staged = context.charts.stage_notebook_block(
                &runtime_id,
                path,
                &columns(&block.columns),
                block.row_count,
                Arc::clone(&lease),
                &operation.cancel,
            )?;
            if let Some(start) = block
                .selection
                .as_ref()
                .and_then(|selection| selection["rowStart"].as_u64())
            {
                staged.set_origin_row_start(start)?;
            }
            runtime.blocks.push(BlockRuntime {
                block_id: block.id.clone(),
                runtime_block_id: Some(runtime_id),
                file_selection: None,
                column_ids: block.columns.iter().map(|c| c.id.clone()).collect(),
                execution_sources: Vec::new(),
            });
            staged_blocks.push(staged);
        }
        transaction::check(&operation.cancel)?;
        if transaction::digest(&grant.path, &operation.cancel)? != fingerprint {
            return Err(invalid("Notebook file changed while it was being opened."));
        }
        let response = OpenResponse {
            stage_id: id.clone(),
            workspace,
            runtime,
            sources,
            results,
            diagnostics,
            target: SavedTarget {
                path: grant.path.to_string_lossy().into_owned(),
                fingerprint,
            },
        };
        let mut stages = self.stages.lock().map_err(|_| unavailable())?;
        if stages.len() >= 67 || stages.values().filter(|stage| !stage.committed).count() >= 3 {
            return Err(invalid(
                "Close the previous staged notebook before opening another.",
            ));
        }
        stages.insert(
            id,
            Stage {
                owner_id: owner_id.into(),
                explicit_owner,
                response: response.clone(),
                documents,
                sql: staged_sql,
                blocks: staged_blocks,
                _lease: lease,
                committed: false,
            },
        );
        Ok(response)
    }

    pub fn commit_open(&self, context: &Context<'_>, stage_id: &str) -> Result<(), DataError> {
        self.commit_open_owned(context, stage_id, None)
    }
    pub fn commit_open_owned(
        &self,
        context: &Context<'_>,
        stage_id: &str,
        owner_id: Option<&str>,
    ) -> Result<(), DataError> {
        let owner = normalize_owner(owner_id)?;
        let mut stages = self.stages.lock().map_err(|_| unavailable())?;
        let staged = stages
            .get(stage_id)
            .ok_or_else(|| invalid("The staged notebook expired. Open it again."))?;
        if staged.owner_id != owner {
            return Err(invalid(
                "This staged notebook belongs to another notebook tab.",
            ));
        }
        if !staged.committed && stages.values().filter(|stage| stage.committed).count() >= 64 {
            return Err(invalid(
                "At most 64 notebooks may remain open. Close one before opening another.",
            ));
        }
        let mut stage = stages.remove(stage_id).ok_or_else(|| {
            invalid("The staged notebook expired or a previous commit failed. Open it again.")
        })?;
        if stage.committed {
            stages.insert(stage_id.into(), stage);
            return Ok(());
        }
        let visible: HashSet<_> = stage.response.workspace.state["sql"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|tab| tab["lastResultId"].as_str())
            .collect();
        let mut expected_results = HashSet::new();
        for sql in &mut stage.sql {
            let runtime_id = sql
                .status()
                .result_id
                .as_deref()
                .ok_or_else(|| invalid("Staged result has no identity."))?;
            let persistent_id = stage
                .response
                .runtime
                .results
                .iter()
                .find(|r| r.runtime_result_id == runtime_id)
                .map(|r| r.result_id.as_str())
                .ok_or_else(|| invalid("Staged result mapping is missing."))?;
            let owners = stage.response.workspace.state["charts"]
                .as_array()
                .into_iter()
                .flatten()
                .flat_map(|sheet| sheet["cards"].as_array().into_iter().flatten())
                .filter(|card| {
                    card["binding"]["kind"] == "pinned"
                        && card["binding"]["resultId"].as_str() == Some(persistent_id)
                })
                .count();
            if visible.contains(persistent_id) || owners > 0 {
                expected_results.insert(runtime_id.to_owned());
            }
            sql.set_owners(visible.contains(persistent_id), owners)?;
        }
        let mut grants = self.grants.lock().map_err(|_| unavailable())?;
        let path = PathBuf::from(&stage.response.target.path);
        reserve_grant_slot(&grants, "save", &path)?;
        let overlap = !stage.explicit_owner
            && owner_id.is_none()
            && !self.explicit_owner_seen.load(Ordering::Acquire);
        let publication = if overlap {
            context
                .query
                .publish_notebook_sql(std::mem::take(&mut stage.sql))
        } else {
            context
                .query
                .publish_notebook_sql_scoped(std::mem::take(&mut stage.sql), false)
        }?;
        if publication
            .statuses()
            .iter()
            .filter_map(|status| status.result_id.clone())
            .collect::<HashSet<_>>()
            != expected_results
        {
            context.query.unpublish_notebook_results(publication)?;
            return Err(invalid(
                "Published notebook results do not match their staged owners.",
            ));
        }
        let blocks = if overlap {
            context
                .charts
                .publish_notebook_blocks(std::mem::take(&mut stage.blocks))
        } else {
            context
                .charts
                .publish_notebook_blocks_scoped(std::mem::take(&mut stage.blocks), false)
        };
        if let Err(error) = blocks {
            context.query.unpublish_notebook_results(publication)?;
            return Err(error);
        }
        let documents = if owner == "default" {
            context
                .documents
                .commit_notebook_documents(std::mem::take(&mut stage.documents))
        } else {
            context
                .documents
                .commit_notebook_documents_owned(&owner, std::mem::take(&mut stage.documents))
        };
        if documents.is_err() {
            context.query.unpublish_notebook_results(publication)?;
            for block in &stage.response.runtime.blocks {
                if let Some(id) = &block.runtime_block_id {
                    let _ = context.charts.release(id);
                }
            }
            return Err(unavailable());
        }
        stage.committed = true;
        grants.insert(
            grant_key("save", &path),
            Grant {
                kind: "save".into(),
                path,
                expected: Some(stage.response.target.fingerprint.clone()),
            },
        );
        stages.insert(stage_id.into(), stage);
        Ok(())
    }

    pub fn relink(
        &self,
        context: &Context<'_>,
        request: RelinkRequest,
    ) -> Result<RelinkResponse, DataError> {
        let operation = self.begin(&request.operation_id)?;
        let outcome = (|| {
            let grant = self.authorized(&request.path, "source")?;
            let (saved, old_runtime, owner) = {
                let stages = self.stages.lock().map_err(|_| unavailable())?;
                let stage = stages
                    .get(&request.stage_id)
                    .filter(|s| s.committed)
                    .ok_or_else(|| invalid("Open this notebook before reconnecting a source."))?;
                let source = stage
                    .response
                    .workspace
                    .sources
                    .iter()
                    .find(|s| s.id == request.source_id)
                    .cloned()
                    .ok_or_else(|| invalid("Notebook source was not found."))?;
                let runtime = stage
                    .response
                    .runtime
                    .sources
                    .iter()
                    .find(|r| r.source_id == request.source_id)
                    .cloned();
                (source, runtime, stage.owner_id.clone())
            };
            operation.update("validate", 0, "Verifying located source")?;
            let _source_pin = open_pinned(&grant.path)?;
            let actual = transaction::digest(&grant.path, &operation.cancel)?;
            let changed = saved
                .fingerprint
                .as_ref()
                .and_then(|f| f.sha256.as_ref())
                .is_none_or(|hash| !hash.eq_ignore_ascii_case(&actual.sha256));
            let mut source = saved.clone();
            source.path = Some(grant.path.to_string_lossy().into_owned());
            source.entry = None;
            source.fingerprint = Some(Fingerprint {
                bytes: actual.bytes,
                modified_ns: actual.modified_ns,
                sha256: Some(actual.sha256),
            });
            let loaded = load_source(
                &source,
                &grant.path,
                None,
                &operation.cancel,
                true,
                &mut |rows, bytes| {
                    operation.update(
                        "source",
                        bytes,
                        &format!("Restoring located CSV settings: {rows} rows validated"),
                    )
                },
            )?;
            let summary = loaded.summary();
            if let Some(metadata) = &summary.csv_metadata {
                let mut profile = serde_json::to_value(loaded.active_csv_profile()?)
                    .map_err(|_| invalid("Cannot serialize located CSV reading settings."))?;
                if let Some(fields) = profile.as_object_mut() {
                    fields.remove("generation");
                }
                source.csv = Some(
                    json!({"headerMode":metadata.header_mode,"headerUsed":metadata.header_used,"delimiter":metadata.delimiter,"profile":profile}),
                );
            }
            let schema_changed = !same_schema(&saved, &summary);
            if schema_changed && !request.accept_content_change {
                return Ok(RelinkResponse{source,runtime:None,opened:OpenedSource{summary:Some(summary),..unavailable_source(&saved,"schemaChanged")},diagnostics:vec![diagnostic(&saved,"schemaChanged","Located file has removed, renamed, ambiguous or differently typed columns. Choose Use changed source to connect it; incompatible axes and saved view conditions will require review.")]});
            }
            if changed && !request.accept_content_change {
                let message = if saved
                    .fingerprint
                    .as_ref()
                    .and_then(|f| f.sha256.as_ref())
                    .is_none()
                {
                    "No historical content hash is available to verify this file. Accept it as the current source; saved historical results remain unchanged."
                } else {
                    "This file has different content. Choose Use changed source to connect current analysis to it; saved historical results remain unchanged."
                };
                return Ok(RelinkResponse {
                    source,
                    runtime: None,
                    opened: OpenedSource {
                        summary: Some(summary),
                        ..unavailable_source(&saved, "changed")
                    },
                    diagnostics: vec![diagnostic(&saved, "contentChanged", message)],
                });
            }
            if changed || schema_changed {
                source.id = self.next("notebook-source");
            }
            source.row_count = summary.row_count;
            if schema_changed {
                source.columns = summary_columns(&summary);
            }
            let projection: Vec<_> = summary
                .columns
                .iter()
                .take(64)
                .map(|c| c.name.clone())
                .collect();
            let page = loaded.read_page_projected(0, 200, Some(&projection))?;
            let spec = loaded.query_source_spec().ok();
            let staged = if owner == "default" {
                context.documents.stage_notebook_document(
                    path_key(&grant.path),
                    loaded,
                    page.clone(),
                )
            } else {
                context.documents.stage_notebook_document_owned(
                    &owner,
                    path_key(&grant.path),
                    loaded,
                    page.clone(),
                )
            }
            .map_err(|_| unavailable())?;
            let (document_id, session_id) = staged.identity().map_err(|_| unavailable())?;
            let table = spec
                .and_then(|spec| {
                    context
                        .query
                        .describe_sql_tables(vec![(
                            SqlSourceIdentity {
                                document_id: document_id.clone(),
                                session_id: session_id.clone(),
                            },
                            spec,
                        )])
                        .ok()
                })
                .and_then(|mut tables| tables.pop());
            transaction::check(&operation.cancel)?;
            let mut stages = self.stages.lock().map_err(|_| unavailable())?;
            let stage = stages
                .get_mut(&request.stage_id)
                .filter(|stage| stage.committed)
                .ok_or_else(|| invalid("Notebook was replaced during source reconnection."))?;
            if !stage.response.workspace.sources.iter().any(|candidate| {
                candidate.id == saved.id
                    && candidate.path == saved.path
                    && candidate
                        .fingerprint
                        .as_ref()
                        .map(|f| (&f.bytes, &f.modified_ns, &f.sha256))
                        == saved
                            .fingerprint
                            .as_ref()
                            .map(|f| (&f.bytes, &f.modified_ns, &f.sha256))
            }) {
                return Err(invalid(
                    "The source changed during reconnection. Locate it again.",
                ));
            }
            context.documents.publish_notebook_source(staged,old_runtime.as_ref().map(|r|(r.document_id.as_str(),r.session_id.as_str()))).map_err(|_|invalid("The located file is already open with another configuration. Close that file tab before reconnecting."))?;
            let runtime = FileRuntime {
                source_id: source.id.clone(),
                document_id,
                session_id,
                column_ids: summary.columns.iter().map(|c| c.name.clone()).collect(),
                query_id: None,
            };
            let opened = OpenedSource {
                source_id: source.id.clone(),
                state: "ready".into(),
                summary: Some(summary),
                page: Some(page),
                table,
            };
            if changed || schema_changed {
                stage.response.workspace.sources.push(source.clone());
            } else if let Some(old) = stage
                .response
                .workspace
                .sources
                .iter_mut()
                .find(|s| s.id == request.source_id)
            {
                *old = source.clone();
            }
            stage
                .response
                .runtime
                .sources
                .retain(|r| r.source_id != request.source_id);
            stage.response.runtime.sources.push(runtime.clone());
            let diagnostics = if schema_changed {
                vec![diagnostic(&source,"schemaChanged","Connected the changed source. Only uniquely named columns with the same type may reconnect; incompatible axes and saved view conditions require review. Historical results keep their original source configuration.")]
            } else {
                Vec::new()
            };
            Ok(RelinkResponse {
                source,
                runtime: Some(runtime),
                opened,
                diagnostics,
            })
        })();
        operation.finish(&outcome.as_ref().map(|_| ()).map_err(Clone::clone));
        outcome
    }

    pub fn export_html(
        &self,
        context: &Context<'_>,
        operation_id: &str,
        html: &str,
        path: &str,
    ) -> Result<bool, DataError> {
        let operation = self.begin(operation_id)?;
        let outcome = (|| {
            if html.len() > 64 * 1024 * 1024 {
                return Err(invalid("Offline HTML exceeds the 64 MiB export allowance."));
            }
            let grant = self.authorized(path, "html")?;
            protect_destination(context, &grant.path)?;
            if grant
                .path
                .extension()
                .is_none_or(|e| !e.eq_ignore_ascii_case("html"))
            {
                return Err(invalid("Use an .html destination for interactive HTML."));
            }
            let mut transaction =
                transaction::Transaction::begin(&grant.path, grant.expected, &operation.cancel)?;
            for chunk in html.as_bytes().chunks(transaction::IO_BYTES) {
                transaction::check(&operation.cancel)?;
                transaction
                    .file()
                    .write_all(chunk)
                    .map_err(|e| transaction::io(&grant.path, e))?;
                operation.update("export", chunk.len() as u64, "Writing offline HTML")?;
            }
            protect_destination(context, &grant.path)?;
            transaction.commit(&operation.cancel)?;
            Ok(true)
        })();
        operation.finish(&outcome.as_ref().map(|_| ()).map_err(Clone::clone));
        outcome
    }
}

fn collect_provenance(
    destination: &mut HashMap<String, crate::query::NotebookExecutionSource>,
    mapping: &[ExecutionSourceRuntime],
    actual: &[crate::query::NotebookExecutionSource],
) -> Result<(), DataError> {
    if mapping.len() > 32 {
        return Err(invalid("Execution source mapping exceeds its limit."));
    }
    for reference in mapping {
        let Some(source) = actual.iter().find(|source| {
            source.document_id == reference.document_id && source.session_id == reference.session_id
        }) else {
            continue;
        };
        if let Some(previous) = destination.get(&reference.source_id) {
            if previous.fingerprint.bytes != source.fingerprint.bytes
                || previous.fingerprint.modified_ns != source.fingerprint.modified_ns
                || previous.fingerprint.file_identity != source.fingerprint.file_identity
                || previous.profile != source.profile
            {
                return Err(invalid("Two executions refer to different source versions under the same source identity. Reopen or reconnect the changed source before saving."));
            }
        }
        destination.insert(reference.source_id.clone(), source.clone());
    }
    Ok(())
}
fn apply_provenance(
    workspace: &mut Workspace,
    provenance: &HashMap<String, crate::query::NotebookExecutionSource>,
) -> Result<(), DataError> {
    for (id, actual) in provenance {
        let source = workspace
            .sources
            .iter_mut()
            .find(|source| source.id == *id)
            .ok_or_else(|| {
                invalid("Execution provenance references an unknown notebook source.")
            })?;
        source.columns = summary_columns(&actual.summary);
        if actual.summary.row_count.is_some() {
            source.row_count = actual.summary.row_count;
        }
        if let Some(metadata) = &actual.summary.csv_metadata {
            let profile = actual
                .profile
                .as_ref()
                .ok_or_else(|| invalid("The execution's CSV reading settings are unavailable."))?;
            let mut profile = serde_json::to_value(profile)
                .map_err(|_| invalid("Cannot serialize execution reading settings."))?;
            if let Some(fields) = profile.as_object_mut() {
                fields.remove("generation");
            }
            source.csv = Some(
                json!({"headerMode":metadata.header_mode,"headerUsed":metadata.header_used,"delimiter":metadata.delimiter,"profile":profile}),
            );
        }
        let existing = source.fingerprint.as_ref();
        let hash = existing
            .filter(|old| {
                old.bytes == actual.fingerprint.bytes
                    && old.modified_ns == actual.fingerprint.modified_ns
            })
            .and_then(|old| old.sha256.clone());
        source.fingerprint = Some(Fingerprint {
            bytes: actual.fingerprint.bytes.clone(),
            modified_ns: actual.fingerprint.modified_ns.clone(),
            sha256: hash,
        });
    }
    Ok(())
}

fn protect_destination(context: &Context<'_>, path: &Path) -> Result<(), DataError> {
    let canonical = if path.exists() {
        path.canonicalize().map_err(|e| transaction::io(path, e))?
    } else {
        path.to_owned()
    };
    if context
        .documents
        .has_open_or_reserved_path(&path_key(&canonical))
        .map_err(|_| unavailable())?
    {
        return Err(invalid(
            "An open source file cannot be overwritten by a notebook or export.",
        ));
    }
    Ok(())
}

fn active_source_ids(workspace: &Workspace) -> HashSet<String> {
    let mut ids = HashSet::new();
    for file in workspace.state["data"].as_array().into_iter().flatten() {
        if let Some(id) = file["sourceId"].as_str() {
            ids.insert(id.to_owned());
        }
    }
    for tab in workspace.state["sql"].as_array().into_iter().flatten() {
        for binding in tab["bindings"].as_array().into_iter().flatten() {
            if let Some(id) = binding["sourceId"].as_str() {
                ids.insert(id.to_owned());
            }
        }
    }
    for sheet in workspace.state["charts"].as_array().into_iter().flatten() {
        for card in sheet["cards"].as_array().into_iter().flatten() {
            if card["binding"]["kind"] == "file" {
                if let Some(id) = card["binding"]["sourceId"].as_str() {
                    ids.insert(id.to_owned());
                }
            }
        }
    }
    ids
}
fn diagnostic(source: &Source, code: &str, message: &str) -> Diagnostic {
    Diagnostic {
        source_id: Some(source.id.clone()),
        owner_id: None,
        code: code.into(),
        message: message.into(),
    }
}
fn invalidate_capture_details(charts: &ChartStore, id: &str, capture: &Capture) {
    for dataset in capture
        .workspace
        .sources
        .iter()
        .map(|source| source.id.as_str())
        .chain(
            capture
                .workspace
                .results
                .iter()
                .map(|result| result.id.as_str()),
        )
        .chain(
            capture
                .workspace
                .blocks
                .iter()
                .map(|block| block.id.as_str()),
        )
    {
        charts.invalidate_file_detail(id, dataset);
    }
}
fn unavailable_source(source: &Source, state: &str) -> OpenedSource {
    OpenedSource {
        source_id: source.id.clone(),
        state: state.into(),
        summary: None,
        page: None,
        table: None,
    }
}
fn same_schema(source: &Source, summary: &FileSummary) -> bool {
    source.columns.len() == summary.columns.len()
        && source
            .columns
            .iter()
            .zip(&summary.columns)
            .all(|(old, new)| {
                old.name
                    == summary
                        .column_labels
                        .as_ref()
                        .and_then(|labels| labels.get(&new.name))
                        .unwrap_or(&new.name)
                        .as_str()
                    && old.logical_type
                        == if new.value_logical_type.is_empty() {
                            new.logical_type.as_str()
                        } else {
                            new.value_logical_type.as_str()
                        }
                    && old.nullable == new.nullable
            })
}
fn summary_columns(summary: &FileSummary) -> Vec<Column> {
    summary
        .columns
        .iter()
        .enumerate()
        .map(|(ordinal, column)| Column {
            id: format!("c{ordinal}"),
            ordinal,
            name: summary
                .column_labels
                .as_ref()
                .and_then(|labels| labels.get(&column.name))
                .unwrap_or(&column.name)
                .clone(),
            logical_type: if column.value_logical_type.is_empty() {
                column.logical_type.clone()
            } else {
                column.value_logical_type.clone()
            },
            nullable: column.nullable,
            unit: None,
            timezone: None,
        })
        .collect()
}
fn load_source(
    descriptor: &Source,
    path: &Path,
    owner: Option<Arc<QueryTempLease>>,
    cancel: &AtomicBool,
    adapt_csv_schema: bool,
    progress: &mut dyn FnMut(u64, u64) -> Result<(), DataError>,
) -> Result<DataSource, DataError> {
    let path = canonical_destination(path)?;
    if descriptor.format == "parquet"
        || path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("parquet"))
    {
        super::parquet_guard::validate(&path, cancel)?;
    }
    let mut source = DataSource::open(&path)?;
    let actual = source.summary().format.as_str();
    let expected = if descriptor.format == "oefH5" {
        "oesHdf5"
    } else {
        descriptor.format.as_str()
    };
    if actual != expected {
        return Err(invalid("Located source has a different data format."));
    }
    if let Some(csv) = &descriptor.csv {
        let header: HeaderMode = serde_json::from_value(
            csv.get("headerMode")
                .cloned()
                .ok_or_else(|| invalid("Saved CSV header mode is missing."))?,
        )
        .map_err(|_| invalid("Saved CSV header mode is invalid."))?;
        let used = csv
            .get("headerUsed")
            .and_then(Value::as_bool)
            .ok_or_else(|| invalid("Saved CSV header decision is missing."))?;
        let effective = if header == HeaderMode::Auto {
            if used {
                HeaderMode::Present
            } else {
                HeaderMode::Absent
            }
        } else {
            header
        };
        if let Some(configured) = source.prepare_configured_csv(effective)? {
            source = configured;
        }
        let mut profile = csv
            .get("profile")
            .cloned()
            .ok_or_else(|| invalid("Saved CSV reading profile is missing."))?;
        profile["generation"] = json!(1);
        let mut profile: CsvParsingProfile = serde_json::from_value(profile)
            .map_err(|_| invalid("Saved CSV reading profile is invalid."))?;
        if adapt_csv_schema {
            profile = relink_csv_profile(&profile, &source.active_csv_profile()?);
        }
        source = source
            .prepare_notebook_csv_profile(&profile, cancel, progress)?
            .with_notebook_header_mode(header);
        if let Some(delimiter) = csv.get("delimiter").and_then(Value::as_str) {
            if source
                .summary()
                .csv_metadata
                .as_ref()
                .is_some_and(|m| m.delimiter != delimiter)
            {
                return Err(invalid("Saved CSV delimiter no longer matches the source."));
            }
        }
    }
    Ok(match owner {
        Some(owner) => source.with_notebook_owner(owner),
        None => source,
    })
}

fn relink_csv_profile(saved: &CsvParsingProfile, current: &CsvParsingProfile) -> CsvParsingProfile {
    if saved.columns.len() == current.columns.len()
        && saved
            .columns
            .iter()
            .zip(&current.columns)
            .all(|(old, new)| {
                old.source_index == new.source_index && old.source_name == new.source_name
            })
    {
        let mut exact = saved.clone();
        exact.generation = current.generation;
        return exact;
    }
    let mut adapted = current.clone();
    adapted.mode = saved.mode;
    for (index, column) in adapted.columns.iter_mut().enumerate() {
        let matching = saved
            .columns
            .iter()
            .filter(|old| old.source_name == column.source_name)
            .collect::<Vec<_>>();
        if matching.len() == 1
            && current
                .columns
                .iter()
                .filter(|candidate| candidate.source_name == column.source_name)
                .count()
                == 1
        {
            let mut old = matching[0].clone();
            old.source_index = index;
            *column = old;
        }
    }
    adapted
}

fn materialize(
    context: &Context<'_>,
    capture: &Capture,
    lease: &Arc<QueryTempLease>,
    operation: &Operation,
) -> Result<(Workspace, HashMap<String, PathBuf>), DataError> {
    let mut workspace = capture.workspace.clone();
    let mut payloads = HashMap::new();
    let mut used = 0u64;
    let allowance = lease.allowance_bytes();
    // Snapshot bytes are charged as they are written. Do not reserve every free
    // byte for the entire save, which would reject unrelated SQL reruns.
    lease.commit_usage();
    for result in &mut workspace.results {
        let Some(snapshot) = result.snapshot.as_mut() else {
            continue;
        };
        let path = lease.path().join(format!("{}.parquet", result.id));
        let runtime = capture
            .runtime
            .results
            .iter()
            .find(|r| r.result_id == result.id)
            .ok_or_else(|| invalid("Captured result identity is missing."))?;
        let sql = capture
            .sql
            .get(&result.id)
            .ok_or_else(|| invalid("Captured result was released."))?;
        sql.write_parquet(
            &path,
            &runtime.column_ids,
            &columns(&result.columns),
            None,
            &operation.cancel,
            &mut |_| {
                lease.commit_usage();
                context
                    .query
                    .chart_detail_temp()
                    .budget_violation()?
                    .map_or(Ok(()), |message| Err(invalid(message)))?;
                let bytes = fs::metadata(&path).map_or(0, |m| m.len());
                if used.saturating_add(bytes) > allowance {
                    return Err(invalid("Notebook snapshot storage allowance exceeded."));
                }
                operation.update(
                    "snapshot",
                    used.saturating_add(bytes),
                    "Saving typed SQL result",
                )
            },
        )?;
        let fingerprint = transaction::digest(&path, &operation.cancel)?;
        used = used.saturating_add(model::integer(&fingerprint.bytes)?);
        snapshot.bytes = Some(fingerprint.bytes);
        snapshot.sha256 = Some(fingerprint.sha256);
        payloads.insert(snapshot.entry.clone(), path);
    }
    for block in &mut workspace.blocks {
        let path = lease.path().join(format!("{}.parquet", block.id));
        let captured = capture
            .blocks
            .get(&block.id)
            .ok_or_else(|| invalid("Captured block was released."))?;
        captured.write_parquet(&path, &operation.cancel, &mut |_| {
            lease.commit_usage();
            context
                .query
                .chart_detail_temp()
                .budget_violation()?
                .map_or(Ok(()), |message| Err(invalid(message)))?;
            let bytes = fs::metadata(&path).map_or(0, |m| m.len());
            if used.saturating_add(bytes) > allowance {
                return Err(invalid("Notebook snapshot storage allowance exceeded."));
            }
            operation.update(
                "snapshot",
                used.saturating_add(bytes),
                "Saving typed selection",
            )
        })?;
        let fingerprint = transaction::digest(&path, &operation.cancel)?;
        used = used.saturating_add(model::integer(&fingerprint.bytes)?);
        block.snapshot.bytes = Some(fingerprint.bytes);
        block.snapshot.sha256 = Some(fingerprint.sha256);
        payloads.insert(block.snapshot.entry.clone(), path);
    }
    lease.commit_usage();
    if used > allowance {
        return Err(invalid(
            "Notebook snapshots exceed their storage allowance.",
        ));
    }
    for source in &workspace.sources {
        if let Some(entry) = &source.entry {
            let (path, _handle, _source_owner) = capture
                .sources
                .get(&source.id)
                .ok_or_else(|| invalid("Captured original source is missing."))?;
            let actual = transaction::digest(path, &operation.cancel)?;
            if source.fingerprint.as_ref().and_then(|f| f.sha256.as_ref()) != Some(&actual.sha256) {
                return Err(invalid("Source content changed during notebook save."));
            }
            payloads.insert(entry.clone(), path.clone());
        }
    }
    workspace.saved_at = chrono::Utc::now().to_rfc3339();
    workspace.validate(true)?;
    Ok((workspace, payloads))
}

fn result_summary(status: &SqlStatus) -> FileSummary {
    let descriptor = crate::data::builtin_format_registry()
        .descriptors()
        .into_iter()
        .find(|d| d.id == DataFormat::Parquet)
        .expect("Parquet is a built-in format");
    let descriptor = crate::domain::FormatDescriptor {
        capabilities: &[
            crate::domain::SourceCapability::TypedSchema,
            crate::domain::SourceCapability::ColumnProjection,
            crate::domain::SourceCapability::QueryProvider,
        ],
        ..descriptor
    };
    FileSummary {
        file_name: "Saved SQL result".into(),
        path: "Saved SQL result".into(),
        format: DataFormat::Parquet,
        format_descriptor: descriptor,
        file_size: 0,
        row_count: status.row_count,
        row_count_status: RowCountStatus {
            state: RowCountState::Complete,
            rows_scanned: status.row_count.unwrap_or(0),
            bytes_scanned: 0,
            total_bytes: 0,
            generation: 1,
            message: Some("Historical result saved in this notebook".into()),
        },
        column_count: status.columns.len(),
        column_labels: Some(
            status
                .columns
                .iter()
                .map(|column| (column.id.clone(), column.name.clone()))
                .collect(),
        ),
        row_group_count: 0,
        columns: status
            .columns
            .iter()
            .map(|c| ColumnSchema {
                name: c.id.clone(),
                logical_type: c.logical_type.clone(),
                value_logical_type: c.logical_type.clone(),
                nullable: c.nullable,
                physical_type: c.logical_type.clone(),
            })
            .collect(),
        row_groups: Vec::new(),
        csv_metadata: None,
        format_details: Vec::new(),
    }
}

fn canonical_destination(path: &Path) -> Result<PathBuf, DataError> {
    crate::platform::notebook_paths::validate_local_file_path(path)?;
    let spelling = path.to_string_lossy();
    let network = spelling.starts_with("\\\\") && !spelling.starts_with("\\\\?\\");
    if !path.is_absolute()
        || path.as_os_str().is_empty()
        || network
        || spelling.starts_with("\\\\?\\UNC\\")
    {
        return Err(invalid("Notebook files must be local regular files."));
    }
    let file = path
        .file_name()
        .ok_or_else(|| invalid("Invalid notebook path."))?;
    let name = file.to_string_lossy();
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    if name.contains(':')
        || name.ends_with(' ')
        || name.ends_with('.')
        || matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
    {
        return Err(invalid("Invalid notebook file name."));
    }
    let parent = path
        .parent()
        .ok_or_else(|| invalid("Notebook path must be absolute."))?
        .canonicalize()
        .map_err(|e| transaction::io(path, e))?;
    if let Ok(metadata) = fs::symlink_metadata(path) {
        if !metadata.is_file() || metadata.file_type().is_symlink() {
            return Err(invalid(
                "Notebook paths cannot refer to directories or links.",
            ));
        }
    }
    Ok(parent.join(file))
}
fn open_pinned(path: &Path) -> Result<File, DataError> {
    crate::platform::notebook_paths::validate_local_file_path(path)?;
    if fs::symlink_metadata(path)
        .map_err(|e| transaction::io(path, e))?
        .file_type()
        .is_symlink()
    {
        return Err(invalid("Notebook sources cannot be symbolic links."));
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1);
    }
    options.open(path).map_err(|e| transaction::io(path, e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notebook_grant_kinds_and_registry_boundary_keep_existing_save_capabilities() {
        let directory = tempfile::tempdir().unwrap();
        let manager = NotebookManager::default();
        let mut paths = Vec::new();
        for index in 0..64 {
            let path = directory.path().join(format!("saved-{index}.dvnb"));
            fs::write(&path, b"existing").unwrap();
            let canonical = manager.grant("save", &path).unwrap();
            if index < 63 {
                manager.grant("open", &path).unwrap();
            }
            paths.push(canonical);
        }
        let located = directory.path().join("located.csv");
        fs::write(&located, b"n\n1\n").unwrap();
        let located = manager.grant("source", &located).unwrap();
        assert_eq!(manager.grants.lock().unwrap().len(), 128);
        let rejected = directory.path().join("new-analysis.html");
        assert!(manager
            .grant("html", &rejected)
            .unwrap_err()
            .message
            .contains("128"));
        assert!(manager.authorized(&located, "source").is_ok());
        for (index, path) in paths.iter().enumerate() {
            assert!(manager.authorized(path, "save").is_ok());
            if index < 63 {
                assert!(manager.authorized(path, "open").is_ok());
            }
        }
        manager.grant("open", Path::new(&paths[0])).unwrap();
        manager.grant("save", Path::new(&paths[0])).unwrap();
        manager.grant("source", Path::new(&located)).unwrap();
        assert!(manager.authorized(&paths[0], "open").is_ok());
        assert!(manager.authorized(&paths[0], "save").is_ok());
        assert!(manager.authorized(&located, "source").is_ok());
        assert_eq!(manager.grants.lock().unwrap().len(), 128);
    }

    #[test]
    fn notebook_owner_stage_limits_and_commit_binding_are_bounded_and_non_destructive() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("empty.dvnb");
        let now = chrono::Utc::now().to_rfc3339();
        let workspace = Workspace {
            format: model::FORMAT.into(),
            format_version: 1,
            id: "notebook-owner-limits".into(),
            created_at: now.clone(),
            saved_at: now,
            sources: vec![],
            results: vec![],
            blocks: vec![],
            state: json!({"data":[],"sql":[],"charts":[{"id":"sheet-empty","name":"Empty","cards":[]}],"active":{"workspace":"charts","fileId":null,"sqlTabId":null,"sheetId":"sheet-empty","selectedCards":{}}}),
        };
        workspace.validate(false).unwrap();
        let mut file = File::create(&path).unwrap();
        archive::write(
            &mut file,
            &workspace,
            &HashMap::new(),
            16 * 1024 * 1024,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        drop(file);
        let registry = DocumentRegistry::default();
        let query = Arc::new(
            QueryService::open(directory.path().join("managed"), 256 * 1024 * 1024).unwrap(),
        );
        let charts = ChartStore::default();
        let context = Context {
            documents: &registry,
            query: &query,
            charts: &charts,
        };
        let manager = NotebookManager::default();
        let path = manager.grant("open", &path).unwrap();
        let mut pending = Vec::new();
        for index in 0..3 {
            pending.push(
                manager
                    .open_owned(
                        &context,
                        &format!("pending-{index}"),
                        &path,
                        Some(&format!("owner-{index}")),
                    )
                    .unwrap(),
            );
        }
        assert!(manager
            .open_owned(&context, "pending-overflow", &path, Some("owner-overflow"))
            .is_err());
        assert!(manager
            .commit_open_owned(&context, &pending[0].stage_id, Some("wrong-owner"))
            .is_err());
        assert_eq!(manager.stages.lock().unwrap().len(), 3);
        for stage in pending {
            manager.release_stage(&stage.stage_id).unwrap();
        }
        for index in 0..64 {
            let owner = format!("owner-{index}");
            let opened = manager
                .open_owned(&context, &format!("committed-{index}"), &path, Some(&owner))
                .unwrap();
            manager
                .commit_open_owned(&context, &opened.stage_id, Some(&owner))
                .unwrap();
        }
        let opened = manager
            .open_owned(
                &context,
                "committed-overflow",
                &path,
                Some("owner-overflow"),
            )
            .unwrap();
        assert!(manager
            .commit_open_owned(&context, &opened.stage_id, Some("owner-overflow"))
            .is_err());
        manager.release_stage(&opened.stage_id).unwrap();
        assert_eq!(
            manager
                .stages
                .lock()
                .unwrap()
                .values()
                .filter(|stage| stage.committed)
                .count(),
            64
        );
        assert!(manager.explicit_owner_seen.load(Ordering::Acquire));
        assert_eq!(normalize_owner(None).unwrap(), "default");
        assert!(normalize_owner(Some("bad\nowner")).is_err());
    }

    #[test]
    fn notebook_dirty_sequence_is_atomic_and_ignores_stale_updates() {
        let manager = NotebookManager::default();
        manager.set_dirty(true, Some(10)).unwrap();
        assert!(manager.is_dirty());
        manager.set_dirty(false, Some(9)).unwrap();
        assert!(manager.is_dirty());
        manager.set_dirty(false, Some(11)).unwrap();
        assert!(!manager.is_dirty());
        manager.set_dirty(true, Some(10)).unwrap();
        assert!(!manager.is_dirty());
        assert!(manager.set_dirty(true, Some(u64::MAX)).is_err());
    }

    #[test]
    fn notebook_locate_remaps_csv_settings_only_for_unique_names_and_preserves_history() {
        let saved = CsvParsingProfile {
            mode: CsvProfileMode::Custom,
            generation: 1,
            columns: vec![
                CsvColumnProfile::new(0, "amount".into(), CsvTargetType::Decimal),
                CsvColumnProfile::new(1, "duplicate".into(), CsvTargetType::Boolean),
                CsvColumnProfile::new(2, "duplicate".into(), CsvTargetType::Int64),
            ],
        };
        let current = CsvParsingProfile {
            mode: CsvProfileMode::Auto,
            generation: 2,
            columns: vec![
                CsvColumnProfile::new(0, "new".into(), CsvTargetType::Auto),
                CsvColumnProfile::new(1, "amount".into(), CsvTargetType::Auto),
                CsvColumnProfile::new(2, "duplicate".into(), CsvTargetType::Auto),
            ],
        };
        let adapted = relink_csv_profile(&saved, &current);
        assert_eq!(adapted.mode, CsvProfileMode::Custom);
        assert_eq!(adapted.columns[1].source_index, 1);
        assert_eq!(adapted.columns[1].target_type, CsvTargetType::Decimal);
        assert_eq!(adapted.columns[2].target_type, CsvTargetType::Auto);
        assert_eq!(adapted.columns[0].target_type, CsvTargetType::Auto);
        assert_eq!(saved.columns[0].source_index, 0);
        assert_eq!(saved.columns[2].target_type, CsvTargetType::Int64);
    }

    #[test]
    fn notebook_paths_require_a_native_grant_and_do_not_accept_relative_paths() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("매출분석.dvnb");
        let manager = NotebookManager::default();
        assert!(manager.authorized(&path.to_string_lossy(), "save").is_err());
        assert!(canonical_destination(Path::new("relative.dvnb")).is_err());
        let granted = manager.grant("save", &path).unwrap();
        assert!(manager.authorized(&granted, "save").is_ok());
        assert!(manager
            .grant("save", &directory.path().join("bad.dvnb:stream"))
            .is_err());
    }

    #[test]
    fn notebook_commit_block_conflict_rolls_back_pinned_sql_and_preserves_current_workspace() {
        use crate::data::notebook_snapshot;
        let directory = tempfile::tempdir().unwrap();
        let registry = DocumentRegistry::default();
        let path = directory.path().join("old.csv");
        fs::write(&path, "n\n7\n").unwrap();
        let old = DataSource::open(&path).unwrap();
        let page = old.read_page_projected(0, 1, None).unwrap();
        let document = registry
            .stage_notebook_document(path_key(&path), old, page)
            .unwrap();
        let (old_doc, old_session) = document.identity().unwrap();
        registry.commit_notebook_documents(vec![document]).unwrap();
        let peer = DataSource::open(&path).unwrap();
        let peer_page = peer.read_page_projected(0, 1, None).unwrap();
        let peer = registry
            .stage_notebook_document_owned("other-notebook", path_key(&path), peer, peer_page)
            .unwrap();
        let (peer_doc, peer_session) = peer.identity().unwrap();
        registry
            .commit_notebook_documents_owned("other-notebook", vec![peer])
            .unwrap();
        let query = Arc::new(
            QueryService::open(directory.path().join("managed"), 256 * 1024 * 1024).unwrap(),
        );
        let charts = ChartStore::default();
        let context = Context {
            documents: &registry,
            query: &query,
            charts: &charts,
        };
        let manager = NotebookManager::default();
        let owner = Arc::new(
            query
                .chart_detail_temp()
                .allocate("rollback-test", "input")
                .unwrap(),
        );
        let payload = owner.path().join("snapshot.parquet");
        let metadata = vec![SnapshotColumn {
            id: "c0".into(),
            name: "n".into(),
            logical_type: "Int64".into(),
            nullable: true,
        }];
        let schema = Arc::new(arrow_schema::Schema::new(vec![arrow_schema::Field::new(
            "c0",
            arrow_schema::DataType::Int64,
            true,
        )]));
        let batch = arrow_array::RecordBatch::try_new(
            Arc::clone(&schema),
            vec![Arc::new(arrow_array::Int64Array::from(vec![9_i64]))],
        )
        .unwrap();
        let source = notebook_snapshot::MemorySnapshot {
            schema,
            batches: vec![batch],
            rows: 1,
        };
        notebook_snapshot::write_parquet(
            &source,
            &payload,
            &[0],
            &metadata,
            None,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        let existing = charts
            .stage_notebook_block(
                "conflicting-block",
                &payload,
                &metadata,
                1,
                Arc::clone(&owner),
                &AtomicBool::new(false),
            )
            .unwrap();
        charts.publish_notebook_blocks(vec![existing]).unwrap();
        let block = charts
            .stage_notebook_block(
                "conflicting-block",
                &payload,
                &metadata,
                1,
                Arc::clone(&owner),
                &AtomicBool::new(false),
            )
            .unwrap();
        let sql = query
            .stage_notebook_sql(&payload, &metadata, 1, &AtomicBool::new(false))
            .unwrap();
        let status = sql.status().clone();
        let imported_id = status.result_id.clone().unwrap();
        let workspace = Workspace {
            format: model::FORMAT.into(),
            format_version: 1,
            id: "rollback-workspace".into(),
            created_at: chrono::Utc::now().to_rfc3339(),
            saved_at: chrono::Utc::now().to_rfc3339(),
            sources: Vec::new(),
            results: Vec::new(),
            blocks: Vec::new(),
            state: json!({"sql":[],"charts":[{"cards":[{"binding":{"kind":"pinned","resultId":"persistent-result"}}]}]}),
        };
        let response = OpenResponse {
            stage_id: "rollback-stage".into(),
            workspace,
            runtime: RuntimeMap {
                results: vec![ResultRuntime {
                    result_id: "persistent-result".into(),
                    run_id: status.run_id.clone(),
                    runtime_result_id: imported_id.clone(),
                    column_ids: vec!["r0".into()],
                    execution_sources: vec![],
                }],
                ..RuntimeMap::default()
            },
            sources: vec![],
            results: vec![],
            diagnostics: vec![],
            target: SavedTarget {
                path: directory
                    .path()
                    .join("test.dvnb")
                    .to_string_lossy()
                    .into_owned(),
                fingerprint: TargetFingerprint {
                    bytes: "0".into(),
                    modified_ns: None,
                    sha256: "0".repeat(64),
                },
            },
        };
        manager.stages.lock().unwrap().insert(
            "rollback-stage".into(),
            Stage {
                owner_id: "default".into(),
                explicit_owner: true,
                response,
                documents: vec![],
                sql: vec![sql],
                blocks: vec![block],
                _lease: Arc::clone(&owner),
                committed: false,
            },
        );
        let baseline = query.usage().unwrap().active_queries;
        assert!(manager
            .commit_open_owned(&context, "rollback-stage", Some("default"))
            .is_err());
        assert!(query
            .read_sql_page(&SqlPageRequest {
                run_id: status.run_id,
                result_id: imported_id,
                offset: 0,
                limit: 1,
                columns: vec!["r0".into()]
            })
            .is_err());
        assert!(query.usage().unwrap().active_queries < baseline);
        assert!(registry.with_source(&old_doc, &old_session, |_| ()).is_ok());
        assert!(registry
            .with_source(&peer_doc, &peer_session, |_| ())
            .is_ok());
        assert!(charts
            .preview_block("conflicting-block", 1, &["c0".into()])
            .is_ok());
        assert!(manager
            .commit_open_owned(&context, "rollback-stage", Some("default"))
            .is_err());
        assert!(registry.with_source(&old_doc, &old_session, |_| ()).is_ok());
        assert!(registry
            .with_source(&peer_doc, &peer_session, |_| ())
            .is_ok());
    }

    #[test]
    fn notebook_source_roundtrip_is_staged_and_keeps_embedded_data_after_stage_release() {
        let directory = tempfile::tempdir().unwrap();
        let source_path = directory.path().join("input.csv");
        fs::write(&source_path, b"id,group\n1,rare\n2,common\n").unwrap();
        let canonical = source_path.canonicalize().unwrap();
        let loaded = DataSource::open(&canonical).unwrap();
        let summary = loaded.summary();
        let page = loaded.read_page_projected(0, 200, None).unwrap();
        let registry = DocumentRegistry::default();
        let staged = registry
            .stage_notebook_document(path_key(&canonical), loaded, page)
            .unwrap();
        let (old_document, old_session) = staged.identity().unwrap();
        registry.commit_notebook_documents(vec![staged]).unwrap();
        let query = Arc::new(
            QueryService::open(directory.path().join("managed"), 256 * 1024 * 1024).unwrap(),
        );
        let charts = ChartStore::default();
        let context = Context {
            documents: &registry,
            query: &query,
            charts: &charts,
        };
        let manager = NotebookManager::default();
        let now = chrono::Utc::now().to_rfc3339();
        let plan = json!({"filters":[],"search":null,"sort":[],"projection":[]});
        let view = json!({"draftPlan":plan,"committedPlan":plan,"grid":{"order":["c0","c1"],"hidden":[],"widths":{}}});
        let workspace:Workspace=serde_json::from_value(json!({"format":"Data Viewer Notebook","formatVersion":1,"id":"notebook-000001","createdAt":now,"savedAt":now,"sources":[{"id":"source-000001","fileId":"file-000001","label":"input.csv","format":"csv","path":canonical.to_string_lossy(),"csv":null,"columns":summary.columns.iter().enumerate().map(|(i,c)|json!({"id":format!("c{i}"),"ordinal":i,"name":c.name,"logicalType":if c.value_logical_type.is_empty(){&c.logical_type}else{&c.value_logical_type},"nullable":c.nullable})).collect::<Vec<_>>(),"rowCount":summary.row_count,"fingerprint":null,"entry":null}],"results":[],"blocks":[],"state":{"data":[{"fileId":"file-000001","sourceId":"source-000001","activeTab":"data","view":view}],"sql":[],"charts":[{"id":"sheet-000001","name":"Sheet 1","cards":[]}],"active":{"workspace":"data","fileId":"file-000001","sqlTabId":null,"sheetId":"sheet-000001","selectedCards":{}}}})).unwrap();
        let runtime = RuntimeMap {
            sources: vec![FileRuntime {
                source_id: "source-000001".into(),
                document_id: old_document.clone(),
                session_id: old_session.clone(),
                column_ids: summary.columns.iter().map(|c| c.name.clone()).collect(),
                query_id: None,
            }],
            ..RuntimeMap::default()
        };
        let capture = manager
            .capture(
                &context,
                CaptureRequest {
                    operation_id: "roundtrip-capture".into(),
                    revision: 5,
                    workspace,
                    runtime,
                    options: SaveOptions {
                        include_source_ids: vec!["source-000001".into()],
                        include_last_results: true,
                    },
                },
            )
            .unwrap();
        let target_path = directory.path().join("매출분석.dvnb");
        let target = manager.grant("save", &target_path).unwrap();
        let saved = manager
            .write(
                &context,
                WriteRequest {
                    operation_id: "roundtrip-write".into(),
                    capture_id: capture.capture_id.clone(),
                    target: WriteTarget {
                        path: target.clone(),
                        expected: None,
                    },
                },
            )
            .unwrap();
        assert_eq!(saved.revision, 5);
        manager
            .release_capture(&capture.capture_id, &charts)
            .unwrap();
        fs::rename(&canonical, directory.path().join("moved.csv")).unwrap();
        let opened = manager.open(&context, "roundtrip-open", &target).unwrap();
        assert_eq!(opened.sources[0].state, "ready");
        assert_eq!(
            registry
                .with_source(&old_document, &old_session, |_| ())
                .unwrap(),
            ()
        );
        let new_runtime = opened.runtime.sources[0].clone();
        assert_ne!(old_document, new_runtime.document_id);
        assert_ne!(old_session, new_runtime.session_id);
        manager.commit_open(&context, &opened.stage_id).unwrap();
        manager.release_stage(&opened.stage_id).unwrap();
        let restored = registry
            .with_source(&new_runtime.document_id, &new_runtime.session_id, |data| {
                data.read_page_projected(0, 200, None)
            })
            .unwrap()
            .unwrap();
        assert_eq!(restored.rows[0][0].display.as_deref(), Some("1"));
        assert!(registry
            .with_source(&old_document, &old_session, |_| ())
            .is_err());
    }
}

#[cfg(test)]
#[path = "lifecycle_tests.rs"]
mod lifecycle_tests;
