//! Persistence leases bypass mutable UI liveness after the capture boundary.
use super::*;
use crate::data::notebook_snapshot::{
    self, BatchVisitor, NotebookBatchSource, SnapshotColumn, SnapshotFile, SnapshotInfo,
    SnapshotProgress,
};
use arrow_schema::Schema;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NotebookExecutionSource {
    pub document_id: String,
    pub session_id: String,
    pub summary: crate::domain::FileSummary,
    pub profile: Option<crate::domain::CsvParsingProfile>,
    pub fingerprint: NotebookExecutionFingerprint,
}
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NotebookExecutionFingerprint {
    pub bytes: String,
    pub modified_ns: Option<String>,
    pub file_identity: String,
}
impl NotebookExecutionSource {
    pub(crate) fn capture(
        document_id: &str,
        session_id: &str,
        source: &crate::data::DataSource,
    ) -> Result<Self, DataError> {
        let summary = source.summary();
        crate::platform::notebook_paths::validate_local_file_path(Path::new(&summary.path))?;
        let fingerprint = source_fingerprint(Path::new(&summary.path))?;
        let profile = if summary.format == crate::domain::DataFormat::Csv {
            Some(source.active_csv_profile()?)
        } else {
            None
        };
        Ok(Self {
            document_id: document_id.to_owned(),
            session_id: session_id.to_owned(),
            summary,
            profile,
            fingerprint: NotebookExecutionFingerprint {
                bytes: fingerprint.bytes.to_string(),
                modified_ns: fingerprint.modified_nanos.map(|n| n.to_string()),
                file_identity: fingerprint.file_identity,
            },
        })
    }
    pub(crate) fn validate_current(&self) -> Result<(), DataError> {
        crate::platform::notebook_paths::validate_local_file_path(Path::new(&self.summary.path))?;
        let current = source_fingerprint(Path::new(&self.summary.path))?;
        if current.bytes.to_string() != self.fingerprint.bytes
            || current.modified_nanos.map(|n| n.to_string()) != self.fingerprint.modified_ns
            || current.file_identity != self.fingerprint.file_identity
        {
            return Err(invalid(
                "A saved execution source changed since its result was calculated.",
            ));
        }
        Ok(())
    }
}

#[derive(Clone)]
pub(crate) struct SqlNotebookLease {
    service: Arc<QueryService>,
    result: Arc<SqlResult>,
    indexed: Option<Arc<QueryResult>>,
    schema: Arc<Schema>,
}
pub(crate) struct StagedNotebookSql {
    status: SqlStatus,
    result: Arc<SqlResult>,
}
/// Unforgeable in-process rollback capability for one newly published batch.
/// It deliberately has no Deserialize/Clone or public identity constructors.
pub(crate) struct NotebookSqlPublication {
    service: std::sync::Weak<QueryService>,
    statuses: Vec<SqlStatus>,
    entries: Vec<(String, Arc<SqlResult>)>,
}
impl NotebookSqlPublication {
    pub(crate) fn statuses(&self) -> &[SqlStatus] {
        &self.statuses
    }
}
impl StagedNotebookSql {
    pub(crate) fn status(&self) -> &SqlStatus {
        &self.status
    }
    pub(crate) fn initial_page(
        &self,
        limit: usize,
        columns: &[String],
    ) -> Result<DataPage, DataError> {
        if limit == 0 || limit > 200 || columns.is_empty() || columns.len() > 64 {
            return Err(invalid("Notebook initial SQL page exceeds its bounds."));
        }
        self.result.read(0, limit, columns, false)
    }
    pub(crate) fn set_owners(
        &mut self,
        tab_owned: bool,
        chart_owners: usize,
    ) -> Result<(), DataError> {
        if chart_owners > 128 {
            return Err(invalid("Notebook result has too many chart owners."));
        }
        self.result.tab_owned.store(tab_owned, Ordering::Release);
        self.result
            .chart_owners
            .store(chart_owners, Ordering::Release);
        Ok(())
    }
    pub(crate) fn protect_sources(&mut self, paths: &[PathBuf]) -> Result<(), DataError> {
        if paths.len() > SQL_MAX_SOURCES {
            return Err(invalid(
                "Notebook result source protection exceeds its source limit.",
            ));
        }
        let result = Arc::get_mut(&mut self.result)
            .ok_or_else(|| invalid("Notebook staged result already has shared ownership."))?;
        let mut fingerprints = Vec::new();
        let mut hints = Vec::new();
        for path in paths {
            crate::platform::notebook_paths::validate_local_file_path(path)?;
            match fs::metadata(path) {
                Ok(_) => fingerprints.push(source_fingerprint(path)?),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(io(path, e)),
            }
            hints.push(path.clone());
        }
        result.source_fingerprints = fingerprints;
        result.notebook_source_hints = hints;
        Ok(())
    }
}
impl SqlNotebookLease {
    pub(super) fn from_parts(
        service: Arc<QueryService>,
        result: Arc<SqlResult>,
        indexed: Option<Arc<QueryResult>>,
    ) -> Result<Self, DataError> {
        let schema = Arc::clone(export::reader_builder(&result, result.schema_file())?.schema());
        if schema.fields().len() != result.columns.len() {
            return Err(invalid("Notebook SQL schema is inconsistent."));
        }
        Ok(Self {
            service,
            result,
            indexed,
            schema,
        })
    }
    pub(crate) fn columns(&self) -> &[SqlResultColumn] {
        &self.result.columns
    }
    pub(crate) fn execution_sources(&self) -> &[NotebookExecutionSource] {
        &self.result.execution_sources
    }
    pub(crate) fn rows(&self) -> u64 {
        self.indexed
            .as_ref()
            .map_or(self.result.rows, |i| i.row_count)
    }
    pub(crate) fn chart_reader(&self) -> Arc<dyn CopyRowReader> {
        Arc::new(self.clone())
    }
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn write_parquet(
        &self,
        path: &Path,
        runtime_columns: &[String],
        columns: &[SnapshotColumn],
        range: Option<(u64, u64)>,
        cancel: &AtomicBool,
        progress: &mut SnapshotProgress<'_>,
    ) -> Result<SnapshotInfo, DataError> {
        let projection = runtime_columns
            .iter()
            .map(|id| {
                self.result
                    .columns
                    .iter()
                    .position(|c| c.id == *id)
                    .ok_or_else(|| invalid("Notebook SQL projection contains an unknown column."))
            })
            .collect::<Result<Vec<_>, _>>()?;
        notebook_snapshot::write_parquet(self, path, &projection, columns, range, cancel, progress)
    }
}
impl CopyRowReader for SqlNotebookLease {
    fn read_rows(
        &self,
        offset: u64,
        limit: usize,
        columns: &[String],
    ) -> Result<DataPage, DataError> {
        if limit == 0
            || limit > 4096
            || columns.is_empty()
            || columns.len() > 64
            || offset > self.rows()
        {
            return Err(invalid("Notebook chart page exceeds its bounds."));
        }
        if let Some(indexed) = &self.indexed {
            let projection = columns
                .iter()
                .map(|id| {
                    self.result
                        .columns
                        .iter()
                        .position(|c| c.id == *id)
                        .ok_or_else(|| invalid("Notebook chart column is unavailable."))
                })
                .collect::<Result<Vec<_>, _>>()?;
            let end = offset.saturating_add(limit as u64).min(self.rows());
            let mut rows = Vec::new();
            let mut bytes = 0usize;
            self.service.stream_sql_view_range(
                &self.result,
                indexed,
                Some((offset, end)),
                &mut |batch| {
                    for row in 0..batch.num_rows() {
                        let values = projection
                            .iter()
                            .map(|i| {
                                crate::data::value_format::full_value_at(
                                    batch.column(*i).as_ref(),
                                    row,
                                )
                            })
                            .collect::<Result<Vec<_>, _>>()?;
                        bytes += estimated_page_bytes(std::slice::from_ref(&values));
                        if bytes > PAGE_BYTES {
                            return Err(invalid("Notebook chart page exceeds 8 MiB."));
                        }
                        rows.push(values);
                    }
                    Ok(())
                },
            )?;
            Ok(DataPage {
                offset,
                limit,
                total_rows: Some(self.rows()),
                has_more: end < self.rows(),
                columns: columns.to_vec(),
                rows,
            })
        } else {
            self.result.read_notebook(offset, limit, columns, true)
        }
    }
}
impl NotebookBatchSource for SqlNotebookLease {
    fn execution_sources(&self) -> &[NotebookExecutionSource] {
        &self.result.execution_sources
    }
    fn schema(&self) -> Arc<Schema> {
        Arc::clone(&self.schema)
    }
    fn row_count(&self) -> u64 {
        self.rows()
    }
    fn visit(&self, cancel: &AtomicBool, visit: &mut BatchVisitor<'_>) -> Result<(), DataError> {
        self.visit_range((0, self.rows()), cancel, visit)
    }
    fn visit_range(
        &self,
        range: (u64, u64),
        cancel: &AtomicBool,
        visit: &mut BatchVisitor<'_>,
    ) -> Result<(), DataError> {
        notebook_snapshot::check(cancel)?;
        if range.0 > range.1 || range.1 > self.rows() {
            return Err(invalid("Notebook SQL range is invalid."));
        }
        match &self.indexed {
            Some(indexed) => self.service.stream_sql_view_range(
                &self.result,
                indexed,
                Some(range),
                &mut |batch| {
                    notebook_snapshot::check(cancel)?;
                    visit(batch)
                },
            ),
            None => {
                let mut rows = 0u64;
                for chunk in &self.result.chunks {
                    if chunk.offset >= range.1 || chunk.offset + chunk.rows <= range.0 {
                        continue;
                    }
                    let builder = export::reader_builder(&self.result, &chunk.file)?;
                    let batch_rows = notebook_snapshot::adaptive_batch_rows(&builder);
                    let start = range.0.saturating_sub(chunk.offset) as usize;
                    let end = (range.1 - chunk.offset).min(chunk.rows) as usize;
                    let selection =
                        parquet::arrow::arrow_reader::RowSelection::from_consecutive_ranges(
                            std::iter::once(start..end),
                            chunk.rows as usize,
                        );
                    let reader = builder
                        .with_row_selection(selection)
                        .with_batch_size(batch_rows)
                        .build()
                        .map_err(|e| error(e.to_string()))?;
                    for batch in reader {
                        notebook_snapshot::check(cancel)?;
                        let batch = batch.map_err(|e| error(e.to_string()))?;
                        if batch.get_array_memory_size() > notebook_snapshot::MAX_BATCH_BYTES {
                            return Err(invalid("Notebook SQL snapshot batch exceeds 8 MiB."));
                        }
                        rows += batch.num_rows() as u64;
                        visit(batch)?;
                    }
                }
                if rows != range.1 - range.0 {
                    return Err(invalid("Notebook SQL capture ended unexpectedly."));
                }
                Ok(())
            }
        }
    }
}
impl QueryService {
    pub(crate) fn capture_notebook_sql(
        self: &Arc<Self>,
        run: &str,
        id: &str,
        view: Option<&str>,
    ) -> Result<SqlNotebookLease, DataError> {
        let result = self.sql_result(run, id)?;
        let indexed = view
            .map(|id| {
                let view = result.view(id)?;
                result_view::check_view_current(&result, &view)?;
                self.sql_view_result(&view)
            })
            .transpose()?;
        SqlNotebookLease::from_parts(Arc::clone(self), result, indexed)
    }

    /// Import is staged into a new bounded lease, then atomically published.
    /// SQL is never executed and the return value explicitly identifies saved data.
    pub(crate) fn stage_notebook_sql(
        &self,
        path: &Path,
        columns: &[SnapshotColumn],
        expected_rows: u64,
        cancel: &AtomicBool,
    ) -> Result<StagedNotebookSql, DataError> {
        notebook_snapshot::check(cancel)?;
        if expected_rows > SQL_MAX_SAFE_ROWS {
            return Err(invalid(
                "Notebook SQL result row count exceeds exact coordinates.",
            ));
        }
        let source = SnapshotFile::open_checked(path, columns, expected_rows, None, cancel)?;
        if source.has_sidecars() {
            return Err(invalid(
                "SQL result snapshot unexpectedly contains selected-cell state.",
            ));
        }
        let nonce = self.next_distinct_id.fetch_add(1, Ordering::Relaxed);
        let run_id = format!("notebook-run-{nonce}");
        let result_id = format!("notebook-result-{nonce}");
        let lease = Arc::new(self.temp.allocate_bounded(
            "notebook-sql",
            &run_id,
            self.temp.configured_limit(),
        )?);
        let stored = source.schema();
        let schema = Arc::new(Schema::new_with_metadata(
            stored
                .fields()
                .iter()
                .take(columns.len())
                .enumerate()
                .map(|(i, field)| field.as_ref().clone().with_name(format!("r{i}")))
                .collect::<Vec<_>>(),
            HashMap::new(),
        ));
        let result_columns = columns
            .iter()
            .enumerate()
            .map(|(i, c)| SqlResultColumn {
                id: format!("r{i}"),
                name: c.name.clone(),
                logical_type: c.logical_type.clone(),
                nullable: c.nullable,
            })
            .collect::<Vec<_>>();
        let mut chunks = Vec::new();
        let mut current: Option<(ArrowWriter<File>, String, u64, usize)> = None;
        let mut row_count = 0u64;
        source.visit(cancel, &mut |batch| {
            notebook_snapshot::check(cancel)?;
            if current.as_ref().is_some_and(|(_, _, rows, bytes)| {
                *rows + batch.num_rows() as u64 > 32768
                    || *bytes + batch.get_array_memory_size() > MAX_BATCH_BYTES
            }) {
                finish_import_chunk(&mut current, &mut chunks, lease.path(), row_count)?;
            }
            if current.is_none() {
                let name = format!("chunk-{:06}.parquet", chunks.len());
                let output = lease.path().join(&name);
                let writer = ArrowWriter::try_new(
                    File::create(&output).map_err(|e| io(&output, e))?,
                    Arc::clone(&schema),
                    Some(
                        WriterProperties::builder()
                            .set_compression(Compression::SNAPPY)
                            .set_max_row_group_row_count(Some(2048))
                            .build(),
                    ),
                )
                .map_err(|e| error(e.to_string()))?;
                current = Some((writer, name, 0, 0));
            }
            let output = RecordBatch::try_new(Arc::clone(&schema), batch.columns().to_vec())
                .map_err(|e| error(e.to_string()))?;
            let (writer, _, rows, bytes) = current
                .as_mut()
                .ok_or_else(|| invalid("Notebook SQL import lost its writer."))?;
            writer.write(&output).map_err(|e| error(e.to_string()))?;
            *rows += output.num_rows() as u64;
            *bytes += output.get_array_memory_size();
            row_count += output.num_rows() as u64;
            check_import_budget(&self.temp, &lease)?;
            Ok(())
        })?;
        finish_import_chunk(&mut current, &mut chunks, lease.path(), row_count)?;
        if expected_rows == 0 {
            let output = lease.path().join("schema.parquet");
            ArrowWriter::try_new(
                File::create(&output).map_err(|e| io(&output, e))?,
                schema,
                None,
            )
            .and_then(ArrowWriter::close)
            .map_err(|e| error(e.to_string()))?;
        }
        notebook_snapshot::check(cancel)?;
        check_import_budget(&self.temp, &lease)?;
        if row_count != expected_rows {
            return Err(invalid("Notebook SQL imported row count differs."));
        }
        let result = Arc::new(SqlResult {
            run_id: run_id.clone(),
            source_fingerprints: vec![],
            notebook_source_hints: vec![],
            execution_sources: vec![],
            columns: result_columns.clone(),
            chunks,
            rows: row_count,
            alive: AtomicBool::new(true),
            tab_owned: AtomicBool::new(true),
            chart_owners: std::sync::atomic::AtomicUsize::new(0),
            #[cfg(test)]
            read_count: std::sync::atomic::AtomicUsize::new(0),
            views: Mutex::new(HashMap::new()),
            _lease: Arc::clone(&lease),
        });
        if self.shutting_down.load(Ordering::Acquire) || cancel.load(Ordering::Acquire) {
            return Err(DataError::task_cancelled());
        }
        lease.commit_usage();
        Ok(StagedNotebookSql {
            result,
            status: SqlStatus {
                run_id,
                referenced_sources: vec![],
                state: SqlState::Complete,
                phase: "savedResult".to_owned(),
                elapsed_ms: 0,
                rows_produced: row_count,
                result_id: Some(result_id),
                columns: result_columns,
                row_count: Some(row_count),
                plan_text: None,
                plan_json: None,
                warnings: vec![
                    "Saved result; stored SQL has not been executed in this session.".to_owned(),
                ],
                error: None,
            },
        })
    }
    pub(crate) fn publish_notebook_sql(
        self: &Arc<Self>,
        staged: Vec<StagedNotebookSql>,
    ) -> Result<NotebookSqlPublication, DataError> {
        self.publish_notebook_sql_scoped(staged, true)
    }
    pub(crate) fn publish_notebook_sql_scoped(
        self: &Arc<Self>,
        staged: Vec<StagedNotebookSql>,
        allow_replace_overlap: bool,
    ) -> Result<NotebookSqlPublication, DataError> {
        // Match normal SQL admission's tasks -> results lock order. An active
        // worker owns a future result slot, so additive import must not race it.
        let (_admission, pending_results) = if allow_replace_overlap {
            (None, 0)
        } else {
            let tasks = self
                .sql_workspace
                .tasks
                .lock()
                .map_err(|_| registry_error())?;
            let pending = tasks
                .values()
                .filter(|task| {
                    task.status
                        .lock()
                        .map(|status| !terminal(status.state))
                        .unwrap_or(true)
                })
                .count();
            (Some(tasks), pending)
        };
        let mut results = self
            .sql_workspace
            .results
            .lock()
            .map_err(|_| registry_error())?;
        if self.shutting_down.load(Ordering::Acquire) {
            return Err(DataError::task_cancelled());
        }
        let multiplier = if allow_replace_overlap { 2 } else { 1 };
        let published_count = staged
            .iter()
            .filter(|item| {
                item.result.tab_owned.load(Ordering::Acquire)
                    || item.result.chart_owners.load(Ordering::Acquire) > 0
            })
            .count();
        if staged.len() > MAX_RESULTS
            || results
                .len()
                .saturating_add(published_count)
                .saturating_add(pending_results)
                > MAX_RESULTS * multiplier
        {
            return Err(invalid(
                "Opening this notebook exceeds the shared SQL result limit; close unused SQL results or another notebook first.",
            ));
        }
        let old_pinned = results
            .values()
            .filter(|r| r.chart_owners.load(Ordering::Acquire) > 0)
            .count();
        let new_pinned = staged
            .iter()
            .filter(|s| s.result.chart_owners.load(Ordering::Acquire) > 0)
            .count();
        if new_pinned > MAX_PINNED_CHART_RESULTS
            || old_pinned + new_pinned > MAX_PINNED_CHART_RESULTS * multiplier
        {
            return Err(invalid(
                "Opening this notebook exceeds the shared pinned SQL result limit; close unused pinned charts first.",
            ));
        }
        let mut ids = std::collections::HashSet::new();
        for item in &staged {
            let id = item
                .status
                .result_id
                .as_ref()
                .ok_or_else(|| invalid("Notebook staged result has no identity."))?;
            if results.contains_key(id) || !ids.insert(id.clone()) {
                return Err(invalid("Notebook staged SQL identities conflict."));
            }
        }
        let mut statuses = Vec::with_capacity(staged.len());
        let mut entries = Vec::with_capacity(staged.len());
        for item in staged {
            if item.result.tab_owned.load(Ordering::Acquire)
                || item.result.chart_owners.load(Ordering::Acquire) > 0
            {
                let id = item
                    .status
                    .result_id
                    .clone()
                    .ok_or_else(|| invalid("Notebook staged result has no identity."))?;
                entries.push((id.clone(), Arc::clone(&item.result)));
                results.insert(id, item.result);
                statuses.push(item.status);
            }
        }
        Ok(NotebookSqlPublication {
            service: Arc::downgrade(self),
            statuses,
            entries,
        })
    }
    pub(crate) fn unpublish_notebook_results(
        &self,
        publication: NotebookSqlPublication,
    ) -> Result<(), DataError> {
        let owner = publication
            .service
            .upgrade()
            .ok_or_else(|| invalid("Notebook rollback service has expired."))?;
        if !std::ptr::eq(self, owner.as_ref()) {
            return Err(invalid(
                "Notebook rollback capability belongs to a different service.",
            ));
        }
        {
            let mut results = self
                .sql_workspace
                .results
                .lock()
                .map_err(|_| registry_error())?;
            // Validate the entire capability before removing any entry. An ID
            // alone is never authority to discard a preexisting live result.
            for (id, result) in &publication.entries {
                if results
                    .get(id)
                    .is_some_and(|current| !Arc::ptr_eq(current, result))
                {
                    return Err(invalid(
                        "Notebook rollback capability belongs to different result storage.",
                    ));
                }
            }
            for (id, result) in &publication.entries {
                results.remove(id);
                result.tab_owned.store(false, Ordering::Release);
                result.chart_owners.store(0, Ordering::Release);
                result.alive.store(false, Ordering::Release);
            }
        }
        let mut outcome = Ok(());
        for (_, result) in &publication.entries {
            let closed = self.force_close_notebook_result_views(result);
            if outcome.is_ok() {
                outcome = closed;
            }
        }
        outcome
    }
}
fn check_import_budget(temp: &QueryTempManager, lease: &QueryTempLease) -> Result<(), DataError> {
    if directory_bytes(lease.path())? > lease.allowance_bytes() {
        return Err(DataError::query_temp_limit(
            "Notebook SQL import exceeded its storage allowance.",
        ));
    }
    if let Some(message) = temp.budget_violation()? {
        return Err(DataError::query_temp_limit(message));
    }
    Ok(())
}
fn finish_import_chunk(
    current: &mut Option<(ArrowWriter<File>, String, u64, usize)>,
    chunks: &mut Vec<ResultChunk>,
    directory: &Path,
    total: u64,
) -> Result<(), DataError> {
    if let Some((writer, file, rows, _)) = current.take() {
        writer.close().map_err(|e| error(e.to_string()))?;
        fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(directory.join(&file))
            .and_then(|f| f.sync_all())
            .map_err(|e| io(directory, e))?;
        chunks.push(ResultChunk {
            file,
            offset: total - rows,
            rows,
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn complete(service: &Arc<QueryService>, run: &str, sql: &str) -> SqlStatus {
        complete_sources(service, run, sql, vec![])
    }
    fn complete_sources(
        service: &Arc<QueryService>,
        run: &str,
        sql: &str,
        sources: Vec<QuerySourceSpec>,
    ) -> SqlStatus {
        service
            .start_sql(
                StartSqlRequest {
                    run_id: run.into(),
                    sql: sql.into(),
                    action: SqlAction::Execute,
                    tables: vec![SqlTableBinding {
                        document_id: "unused".into(),
                        session_id: "unused".into(),
                        alias: "unused".into(),
                        column_mode: SqlColumnMode::Name,
                    }],
                },
                sources,
                DEFAULT_SQL_TEMP_LIMIT_BYTES,
            )
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            let status = service.sql_status(run).unwrap();
            if terminal(status.state) {
                assert_eq!(status.state, SqlState::Complete, "{:?}", status.error);
                return status;
            }
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(5));
        }
    }
    fn columns(status: &SqlStatus) -> Vec<SnapshotColumn> {
        status
            .columns
            .iter()
            .enumerate()
            .map(|(i, c)| SnapshotColumn {
                id: format!("c{i}"),
                name: c.name.clone(),
                logical_type: c.logical_type.clone(),
                nullable: c.nullable,
            })
            .collect()
    }
    #[test]
    fn notebook_additive_sql_import_obeys_global_results_and_pinned_caps_without_partial_publish() {
        let directory = tempfile::tempdir().unwrap();
        let service = Arc::new(
            QueryService::open(
                directory.path().join("managed"),
                DEFAULT_SQL_TEMP_LIMIT_BYTES,
            )
            .unwrap(),
        );
        let status = complete(&service, "owner-cap-input", "SELECT 9::BIGINT AS n");
        let metadata = columns(&status);
        let path = directory.path().join("input.parquet");
        let lease = service
            .capture_notebook_sql(&status.run_id, status.result_id.as_deref().unwrap(), None)
            .unwrap();
        lease
            .write_parquet(
                &path,
                &[status.columns[0].id.clone()],
                &metadata,
                None,
                &AtomicBool::new(false),
                &mut |_| Ok(()),
            )
            .unwrap();
        drop(lease);
        service
            .release_sql_result(&status.run_id, status.result_id.as_deref().unwrap())
            .unwrap();
        let stages = (0..MAX_RESULTS)
            .map(|_| {
                service
                    .stage_notebook_sql(&path, &metadata, 1, &AtomicBool::new(false))
                    .unwrap()
            })
            .collect();
        let publication = service.publish_notebook_sql_scoped(stages, false).unwrap();
        let kept = publication.statuses()[0].clone();
        let before = service.usage().unwrap();
        let extra = service
            .stage_notebook_sql(&path, &metadata, 1, &AtomicBool::new(false))
            .unwrap();
        assert!(service
            .publish_notebook_sql_scoped(vec![extra], false)
            .is_err());
        assert_eq!(
            service.sql_workspace.results.lock().unwrap().len(),
            MAX_RESULTS
        );
        assert_eq!(
            service.usage().unwrap().active_queries,
            before.active_queries
        );
        let page = service
            .read_sql_page(&SqlPageRequest {
                run_id: kept.run_id,
                result_id: kept.result_id.unwrap(),
                offset: 0,
                limit: 1,
                columns: vec![kept.columns[0].id.clone()],
            })
            .unwrap();
        assert_eq!(page.rows[0][0].display.as_deref(), Some("9"));
        service.unpublish_notebook_results(publication).unwrap();
        let pinned = (0..MAX_PINNED_CHART_RESULTS)
            .map(|_| {
                let mut stage = service
                    .stage_notebook_sql(&path, &metadata, 1, &AtomicBool::new(false))
                    .unwrap();
                stage.set_owners(false, 1).unwrap();
                stage
            })
            .collect();
        let publication = service.publish_notebook_sql_scoped(pinned, false).unwrap();
        let mut extra = service
            .stage_notebook_sql(&path, &metadata, 1, &AtomicBool::new(false))
            .unwrap();
        extra.set_owners(false, 1).unwrap();
        assert!(service
            .publish_notebook_sql_scoped(vec![extra], false)
            .is_err());
        assert_eq!(
            service.sql_workspace.results.lock().unwrap().len(),
            MAX_PINNED_CHART_RESULTS
        );
        service.unpublish_notebook_results(publication).unwrap();
        assert!(service.sql_workspace.results.lock().unwrap().is_empty());
    }
    #[test]
    fn notebook_sql_sum_hugeint_roundtrip_keeps_signed_unsigned_nulls_projection_and_resave() {
        let directory = tempfile::tempdir().unwrap();
        let service =
            Arc::new(QueryService::open(directory.path(), DEFAULT_SQL_TEMP_LIMIT_BYTES).unwrap());
        let sql="WITH input_values AS (SELECT * FROM (VALUES ('positive',9007199254740993::BIGINT,18446744073709551615::UBIGINT),('positive',7::BIGINT,1::UBIGINT),('negative',-9007199254740993::BIGINT,2::UBIGINT),('negative',-11::BIGINT,3::UBIGINT),('null',NULL::BIGINT,NULL::UBIGINT)) t(g,s,u)) SELECT g,SUM(s) AS total,SUM(u) AS total FROM input_values GROUP BY g ORDER BY g";
        let status = complete(&service, "hugeint-sum", sql);
        assert_eq!(status.columns[1].logical_type, "HUGEINT");
        assert_eq!(status.columns[2].logical_type, "HUGEINT");
        assert!(status.columns[1].nullable && status.columns[2].nullable);
        let ids = vec!["r2".into(), "r0".into(), "r1".into()];
        let before = service
            .read_sql_page(&SqlPageRequest {
                run_id: status.run_id.clone(),
                result_id: status.result_id.clone().unwrap(),
                offset: 0,
                limit: 3,
                columns: ids.clone(),
            })
            .unwrap();
        assert_eq!(
            before.rows[0][2].display.as_deref(),
            Some("-9007199254741004")
        );
        assert_eq!(before.rows[1][0].state, crate::domain::DataValueState::Null);
        assert_eq!(before.rows[1][2].state, crate::domain::DataValueState::Null);
        assert_eq!(
            before.rows[2][0].display.as_deref(),
            Some("18446744073709551616")
        );
        assert_eq!(
            before.rows[2][2].display.as_deref(),
            Some("9007199254741000")
        );
        let all = columns(&status);
        let metadata = vec![all[2].clone(), all[0].clone(), all[1].clone()];
        let lease = service
            .capture_notebook_sql(&status.run_id, status.result_id.as_deref().unwrap(), None)
            .unwrap();
        service
            .release_sql_result(&status.run_id, status.result_id.as_deref().unwrap())
            .unwrap();
        let path = directory.path().join("sum.parquet");
        lease
            .write_parquet(
                &path,
                &ids,
                &metadata,
                None,
                &AtomicBool::new(false),
                &mut |_| Ok(()),
            )
            .unwrap();
        let snapshot = SnapshotFile::open(&path, &metadata, 3, None).unwrap();
        assert_eq!(
            snapshot.schema().field(0).data_type(),
            &arrow_schema::DataType::Decimal128(38, 0)
        );
        assert_eq!(
            snapshot.schema().field(2).data_type(),
            &arrow_schema::DataType::Decimal128(38, 0)
        );
        assert_eq!(
            crate::copy::CopyRowReader::read_rows(
                &snapshot,
                0,
                3,
                &["c2".into(), "c0".into(), "c1".into()]
            )
            .unwrap()
            .rows,
            before.rows
        );
        drop(snapshot);
        let staged = service
            .stage_notebook_sql(&path, &metadata, 3, &AtomicBool::new(false))
            .unwrap();
        let restored = staged.status().clone();
        let restored_ids = vec!["r0".into(), "r1".into(), "r2".into()];
        assert_eq!(
            staged.initial_page(3, &restored_ids).unwrap().rows,
            before.rows
        );
        assert_eq!(restored.columns[0].logical_type, "HUGEINT");
        assert_eq!(restored.columns[2].logical_type, "HUGEINT");
        let publication = service.publish_notebook_sql(vec![staged]).unwrap();
        let next = service
            .capture_notebook_sql(
                &restored.run_id,
                restored.result_id.as_deref().unwrap(),
                None,
            )
            .unwrap();
        let again = directory.path().join("sum-again.parquet");
        next.write_parquet(
            &again,
            &restored_ids,
            &metadata,
            None,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        let second = service
            .stage_notebook_sql(&again, &metadata, 3, &AtomicBool::new(false))
            .unwrap();
        assert_eq!(
            second.initial_page(3, &restored_ids).unwrap().rows,
            before.rows
        );
        drop(second);
        drop(next);
        service.unpublish_notebook_results(publication).unwrap();
    }
    #[test]
    fn notebook_sql_empty_sum_hugeint_schema_and_null_aggregate_are_preserved() {
        let directory = tempfile::tempdir().unwrap();
        let service =
            Arc::new(QueryService::open(directory.path(), DEFAULT_SQL_TEMP_LIMIT_BYTES).unwrap());
        for (index,sql,rows) in [(0,"SELECT SUM(s) AS total,SUM(u) AS total FROM (VALUES (1::BIGINT,1::UBIGINT)) t(s,u) WHERE false",1),(1,"SELECT SUM(s) AS total,SUM(u) AS total FROM (VALUES (1::BIGINT,1::UBIGINT)) t(s,u) WHERE false GROUP BY s",0)]{
            let status=complete(&service,&format!("empty-sum-{index}"),sql);assert!(status.columns.iter().all(|column|column.logical_type=="HUGEINT"));assert_eq!(status.row_count,Some(rows));let metadata=columns(&status);let lease=service.capture_notebook_sql(&status.run_id,status.result_id.as_deref().unwrap(),None).unwrap();let path=directory.path().join(format!("empty-{index}.parquet"));lease.write_parquet(&path,&["r0".into(),"r1".into()],&metadata,None,&AtomicBool::new(false),&mut |_|Ok(())).unwrap();let staged=service.stage_notebook_sql(&path,&metadata,rows,&AtomicBool::new(false)).unwrap();let page=staged.initial_page(1,&["r0".into(),"r1".into()]).unwrap();assert_eq!(page.rows.len(),rows as usize);if rows==1{assert!(page.rows[0].iter().all(|value|value.state==crate::domain::DataValueState::Null));}let reader=SnapshotFile::open(&path,&metadata,rows,None).unwrap();assert!(reader.schema().fields().iter().all(|field|field.data_type()==&arrow_schema::DataType::Decimal128(38,0)));
        }
    }
    #[test]
    fn notebook_sql_capture_survives_ui_release_and_staged_import_keeps_exact_values() {
        let dir = tempfile::tempdir().unwrap();
        let service =
            Arc::new(QueryService::open(dir.path(), DEFAULT_SQL_TEMP_LIMIT_BYTES).unwrap());
        let input = dir.path().join("typed-input.parquet");
        let decimal = arrow_array::Decimal128Array::from(vec![Some(
            -12345678901234567890123456789012345678_i128,
        )])
        .with_precision_and_scale(38, 18)
        .unwrap();
        let batch = RecordBatch::try_from_iter(vec![(
            "amount",
            Arc::new(decimal) as arrow_array::ArrayRef,
        )])
        .unwrap();
        let mut writer =
            ArrowWriter::try_new(File::create(&input).unwrap(), batch.schema(), None).unwrap();
        writer.write(&batch).unwrap();
        writer.close().unwrap();
        let source = crate::data::DataSource::open(&input)
            .unwrap()
            .query_source_spec()
            .unwrap();
        let status = complete_sources(
            &service,
            "notebook-old",
            r#"SELECT 18446744073709551615::UBIGINT AS same, 9007199254740993::BIGINT AS same, amount, '2024-07-26T12:20:29.123456789'::TIMESTAMP_NS AS clock, ''::VARCHAR AS empty, NULL::VARCHAR AS missing FROM unused"#,
            vec![source],
        );
        let ids = status
            .columns
            .iter()
            .map(|c| c.id.clone())
            .collect::<Vec<_>>();
        let result = status.result_id.as_ref().unwrap();
        let before = service
            .read_sql_page(&SqlPageRequest {
                run_id: status.run_id.clone(),
                result_id: result.clone(),
                offset: 0,
                limit: 1,
                columns: ids.clone(),
            })
            .unwrap();
        let lease = service
            .capture_notebook_sql(&status.run_id, result, None)
            .unwrap();
        service.release_sql_result(&status.run_id, result).unwrap();
        let path = dir.path().join("saved.parquet");
        let columns = columns(&status);
        lease
            .write_parquet(
                &path,
                &ids,
                &columns,
                None,
                &AtomicBool::new(false),
                &mut |_| Ok(()),
            )
            .unwrap();
        let staged = service
            .stage_notebook_sql(&path, &columns, 1, &AtomicBool::new(false))
            .unwrap();
        let new_status = staged.status().clone();
        let new_result = new_status.result_id.clone().unwrap();
        assert!(service.sql_result(&new_status.run_id, &new_result).is_err());
        assert_eq!(staged.initial_page(1, &ids).unwrap().rows, before.rows);
        let published = service.publish_notebook_sql(vec![staged]).unwrap();
        assert_eq!(published.statuses()[0].phase, "savedResult");
        let page = service
            .read_sql_page(&SqlPageRequest {
                run_id: new_status.run_id.clone(),
                result_id: new_result.clone(),
                offset: 0,
                limit: 1,
                columns: ids,
            })
            .unwrap();
        assert_eq!(page.rows, before.rows);
        assert_ne!(new_status.run_id, status.run_id);
        assert_ne!(&new_result, result);
        service
            .release_sql_result(&new_status.run_id, &new_result)
            .unwrap();
        assert!(service.sql_result(&new_status.run_id, &new_result).is_err());
    }
    #[test]
    fn notebook_sql_empty_schema_and_cancelled_stage_do_not_publish() {
        let dir = tempfile::tempdir().unwrap();
        let service =
            Arc::new(QueryService::open(dir.path(), DEFAULT_SQL_TEMP_LIMIT_BYTES).unwrap());
        let status = complete(
            &service,
            "empty-notebook",
            "SELECT 1::BIGINT AS exact WHERE false",
        );
        let result = status.result_id.as_ref().unwrap();
        let columns = columns(&status);
        let lease = service
            .capture_notebook_sql(&status.run_id, result, None)
            .unwrap();
        let path = dir.path().join("empty.parquet");
        lease
            .write_parquet(
                &path,
                &["r0".into()],
                &columns,
                None,
                &AtomicBool::new(false),
                &mut |_| Ok(()),
            )
            .unwrap();
        assert!(service
            .stage_notebook_sql(&path, &columns, 0, &AtomicBool::new(true))
            .is_err());
        let staged = service
            .stage_notebook_sql(&path, &columns, 0, &AtomicBool::new(false))
            .unwrap();
        assert!(staged
            .initial_page(1, &["r0".into()])
            .unwrap()
            .rows
            .is_empty());
        let id = staged.status().result_id.clone().unwrap();
        drop(staged);
        assert!(!service
            .sql_workspace
            .results
            .lock()
            .unwrap()
            .contains_key(&id));
    }
    #[test]
    fn notebook_unpublish_reclaims_initial_chart_owners_views_and_storage_without_touching_old_results(
    ) {
        let dir = tempfile::tempdir().unwrap();
        let service =
            Arc::new(QueryService::open(dir.path(), DEFAULT_SQL_TEMP_LIMIT_BYTES).unwrap());
        let old = complete(
            &service,
            "rollback-old",
            "SELECT * FROM (VALUES (1::BIGINT),(2::BIGINT)) t(n)",
        );
        let old_id = old.result_id.as_deref().unwrap();
        let lease = service
            .capture_notebook_sql(&old.run_id, old_id, None)
            .unwrap();
        let path = dir.path().join("rollback.parquet");
        let cols = columns(&old);
        lease
            .write_parquet(
                &path,
                &["r0".into()],
                &cols,
                None,
                &AtomicBool::new(false),
                &mut |_| Ok(()),
            )
            .unwrap();
        let mut staged = service
            .stage_notebook_sql(&path, &cols, 2, &AtomicBool::new(false))
            .unwrap();
        staged.set_owners(false, 3).unwrap();
        let publication = service.publish_notebook_sql(vec![staged]).unwrap();
        let imported = publication.statuses()[0].clone();
        let id = imported.result_id.as_deref().unwrap();
        let result = service.sql_result(&imported.run_id, id).unwrap();
        let stored = result._lease.path().to_path_buf();
        service
            .start_sql_result_view(
                &imported.run_id,
                id,
                "rollback-view",
                QueryPlan {
                    filters: vec![],
                    search: None,
                    sort: vec![],
                    projection: vec![],
                },
            )
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            let view = service
                .sql_result_view_status(&imported.run_id, id, "rollback-view")
                .unwrap();
            if view.state == QueryTaskState::Complete {
                break;
            }
            assert!(
                !matches!(
                    view.state,
                    QueryTaskState::Failed | QueryTaskState::Cancelled
                ),
                "{:?}",
                view.error
            );
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(result.chart_owners.load(Ordering::Acquire), 3);
        assert!(!service.results.lock().unwrap().is_empty());
        service.unpublish_notebook_results(publication).unwrap();
        assert!(service.sql_result(&imported.run_id, id).is_err());
        assert!(!result.alive.load(Ordering::Acquire));
        assert_eq!(result.chart_owners.load(Ordering::Acquire), 0);
        assert!(!result.tab_owned.load(Ordering::Acquire));
        assert!(result.views.lock().unwrap().is_empty());
        assert!(service.results.lock().unwrap().is_empty());
        drop(result);
        assert!(!stored.exists());
        assert!(service.sql_result(&old.run_id, old_id).is_ok());
        let page = service
            .read_sql_page(&SqlPageRequest {
                run_id: old.run_id.clone(),
                result_id: old_id.into(),
                offset: 0,
                limit: 2,
                columns: vec!["r0".into()],
            })
            .unwrap();
        assert_eq!(page.rows.len(), 2);
        assert_eq!(service.sql_workspace.results.lock().unwrap().len(), 1);
    }
    #[test]
    fn notebook_unpublish_rejects_a_different_service_capability() {
        let dir = tempfile::tempdir().unwrap();
        let service = Arc::new(
            QueryService::open(dir.path().join("first"), DEFAULT_SQL_TEMP_LIMIT_BYTES).unwrap(),
        );
        let other = Arc::new(
            QueryService::open(dir.path().join("other"), DEFAULT_SQL_TEMP_LIMIT_BYTES).unwrap(),
        );
        let old = complete(&service, "cap-old", "SELECT 1::BIGINT AS n");
        let old_id = old.result_id.as_deref().unwrap();
        let lease = service
            .capture_notebook_sql(&old.run_id, old_id, None)
            .unwrap();
        let path = dir.path().join("cap.parquet");
        let cols = columns(&old);
        lease
            .write_parquet(
                &path,
                &["r0".into()],
                &cols,
                None,
                &AtomicBool::new(false),
                &mut |_| Ok(()),
            )
            .unwrap();
        let stage = service
            .stage_notebook_sql(&path, &cols, 1, &AtomicBool::new(false))
            .unwrap();
        let publication = service.publish_notebook_sql(vec![stage]).unwrap();
        let imported = publication.statuses()[0].clone();
        assert!(other.unpublish_notebook_results(publication).is_err());
        assert!(service
            .sql_result(&imported.run_id, imported.result_id.as_deref().unwrap())
            .is_ok());
        assert!(service.sql_result(&old.run_id, old_id).is_ok());
        assert!(other.sql_workspace.results.lock().unwrap().is_empty());
        service
            .release_sql_result(&imported.run_id, imported.result_id.as_deref().unwrap())
            .unwrap();
    }
    #[test]
    fn notebook_frozen_sql_chart_matches_live_after_last_owner_release_and_cancels() {
        let directory = tempfile::tempdir().unwrap();
        let service =
            Arc::new(QueryService::open(directory.path(), DEFAULT_SQL_TEMP_LIMIT_BYTES).unwrap());
        let status = complete(
            &service,
            "frozen-compute",
            "SELECT * FROM (VALUES (1::BIGINT,3::BIGINT),(2::BIGINT,4::BIGINT)) t(x,y)",
        );
        let id = status.result_id.as_deref().unwrap();
        let lease = service
            .capture_notebook_sql(&status.run_id, id, None)
            .unwrap();
        let store = crate::query::chart::ChartStore::default();
        let mut request:crate::query::chart::ChartRequest=serde_json::from_value(serde_json::json!({"requestId":"before-release","source":{"kind":"sql","runId":status.run_id,"resultId":id},"kind":"scatter","x":"r0","y":"r1"})).unwrap();
        let live = store
            .compute(
                &request,
                Some(service.sql_chart_reader(&status.run_id, id, None).unwrap()),
            )
            .unwrap();
        service.release_sql_result(&status.run_id, id).unwrap();
        assert!(service.sql_result(&status.run_id, id).is_err());
        request.request_id = "after-release".into();
        let frozen = store
            .compute_notebook_reader(&request, lease.chart_reader())
            .unwrap();
        assert_eq!(live, frozen);
        request.request_id = "cancelled-frozen".into();
        store.cancel(&request.request_id).unwrap();
        assert_eq!(
            store
                .compute_notebook_reader(&request, lease.chart_reader())
                .unwrap_err()
                .code,
            DataErrorCode::TaskCancelled
        );
    }
    #[test]
    fn notebook_sql_selection_snapshot_is_native_and_survives_card_deletion() {
        let dir = tempfile::tempdir().unwrap();
        let service =
            Arc::new(QueryService::open(dir.path(), DEFAULT_SQL_TEMP_LIMIT_BYTES).unwrap());
        let status = complete(
            &service,
            "selected-notebook",
            "SELECT * FROM (VALUES (3::BIGINT,'c'),(2::BIGINT,'b'),(1::BIGINT,'a')) t(n,label)",
        );
        let result = status.result_id.as_ref().unwrap();
        let selection = CopySelectionSnapshot {
            row_start: 1,
            row_end_exclusive: 3,
            column_ids: vec!["r1".into(), "r0".into()],
        };
        let reader = service
            .sql_selection_chart_reader(&status.run_id, result, None, &selection)
            .unwrap();
        let store = crate::query::chart::ChartStore::default();
        store
            .capture_reference("selected-block", reader, &selection)
            .unwrap();
        let source_columns = columns(&status);
        let columns = vec![
            SnapshotColumn {
                id: "c0".into(),
                ..source_columns[1].clone()
            },
            SnapshotColumn {
                id: "c1".into(),
                ..source_columns[0].clone()
            },
        ];
        let lease = store
            .capture_notebook_block("selected-block", &columns)
            .unwrap();
        store.release("selected-block").unwrap();
        service.release_sql_result(&status.run_id, result).unwrap();
        let path = dir.path().join("selected.parquet");
        lease
            .write_parquet(&path, &AtomicBool::new(false), &mut |_| Ok(()))
            .unwrap();
        let saved = SnapshotFile::open(&path, &columns, 2, None).unwrap();
        let page = crate::copy::CopyRowReader::read_rows(&saved, 0, 2, &["c0".into(), "c1".into()])
            .unwrap();
        assert_eq!(page.rows[0][0].display.as_deref(), Some("b"));
        assert_eq!(page.rows[1][1].display.as_deref(), Some("1"));
        assert!(!saved.has_sidecars());
    }
    #[test]
    fn notebook_execution_sources_keep_actual_csv_profile_after_source_close() {
        let dir = tempfile::tempdir().unwrap();
        let service =
            Arc::new(QueryService::open(dir.path(), DEFAULT_SQL_TEMP_LIMIT_BYTES).unwrap());
        let path = dir.path().join("source.csv");
        fs::write(&path, "id,amount\n001,1.20\n").unwrap();
        let initial = crate::data::DataSource::open(&path).unwrap();
        let mut profile = initial.active_csv_profile().unwrap();
        profile.mode = crate::domain::CsvProfileMode::AllText;
        let source = initial.prepare_csv_profile(&profile).unwrap();
        let actual_profile = source.active_csv_profile().unwrap();
        let spec = source.query_source_spec().unwrap();
        service
            .prepare_csv_session("unused", "unused", spec.clone())
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            let status = service
                .csv_preparation_status("unused", "unused")
                .unwrap()
                .unwrap();
            if status.state == CsvPreparationState::Ready {
                break;
            }
            assert_ne!(
                status.state,
                CsvPreparationState::Failed,
                "{:?}",
                status.error
            );
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(5));
        }
        let provenance = NotebookExecutionSource::capture("unused", "unused", &source).unwrap();
        service
            .start_sql_with_notebook_sources(
                StartSqlRequest {
                    run_id: "profile-A".into(),
                    sql: "SELECT id, amount FROM unused".into(),
                    action: SqlAction::Execute,
                    tables: vec![SqlTableBinding {
                        document_id: "unused".into(),
                        session_id: "unused".into(),
                        alias: "unused".into(),
                        column_mode: SqlColumnMode::Name,
                    }],
                },
                vec![spec],
                DEFAULT_SQL_TEMP_LIMIT_BYTES,
                vec![provenance],
            )
            .unwrap();
        let status = loop {
            let s = service.sql_status("profile-A").unwrap();
            if terminal(s.state) {
                assert_eq!(s.state, SqlState::Complete, "{:?}", s.error);
                break s;
            }
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(5));
        };
        drop(source);
        drop(initial);
        let lease = service
            .capture_notebook_sql("profile-A", status.result_id.as_deref().unwrap(), None)
            .unwrap();
        assert_eq!(lease.execution_sources().len(), 1);
        assert_eq!(
            lease.execution_sources()[0].profile.as_ref().unwrap(),
            &actual_profile
        );
        assert!(
            lease.execution_sources()[0]
                .summary
                .csv_metadata
                .as_ref()
                .unwrap()
                .header_used
        );
        let store = crate::query::chart::ChartStore::default();
        let selection = CopySelectionSnapshot {
            row_start: 0,
            row_end_exclusive: 1,
            column_ids: vec!["r0".into()],
        };
        let reader = service
            .sql_selection_chart_reader(
                "profile-A",
                status.result_id.as_deref().unwrap(),
                None,
                &selection,
            )
            .unwrap();
        store
            .capture_reference("profile-block", reader, &selection)
            .unwrap();
        service
            .release_sql_result("profile-A", status.result_id.as_deref().unwrap())
            .unwrap();
        let column = SnapshotColumn {
            id: "c0".into(),
            name: "id".into(),
            logical_type: status.columns[0].logical_type.clone(),
            nullable: status.columns[0].nullable,
        };
        let captured = store
            .capture_notebook_block("profile-block", &[column])
            .unwrap();
        assert_eq!(
            captured.execution_sources()[0].profile.as_ref().unwrap(),
            &actual_profile
        );
    }
}
