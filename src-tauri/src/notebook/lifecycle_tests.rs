//! Focused G07/G08 lifecycle gaps. Reuses real service/leases and bounded IO.
//! No timing-based cancellation or fabricated native/UI success.
use super::*;
use crate::{
    copy::CopyRowReader,
    data::notebook_snapshot::{self, BatchVisitor, NotebookBatchSource},
    notebook::model::{Block, ResultDescriptor, Snapshot},
};
use std::{
    io::{Seek, SeekFrom, Write},
    sync::atomic::AtomicUsize,
    time::{Duration, Instant},
};

struct Harness {
    directory: tempfile::TempDir,
    documents: DocumentRegistry<DataSource>,
    query: Arc<QueryService>,
    charts: ChartStore,
    manager: Arc<NotebookManager>,
    document: String,
    session: String,
    source_path: PathBuf,
}
impl Harness {
    fn new() -> Self {
        let directory = tempfile::tempdir().unwrap();
        let source_path = directory.path().join("live.parquet");
        native_file(&source_path, &[7, 8]);
        let source = DataSource::open(&source_path).unwrap();
        let page = source.read_page_projected(0, 2, None).unwrap();
        let documents = DocumentRegistry::default();
        let staged = documents
            .stage_notebook_document(path_key(&source_path.canonicalize().unwrap()), source, page)
            .unwrap();
        let (document, session) = staged.identity().unwrap();
        documents.commit_notebook_documents(vec![staged]).unwrap();
        let query = Arc::new(
            QueryService::open(directory.path().join("managed"), 256 * 1024 * 1024).unwrap(),
        );
        Self {
            directory,
            documents,
            query,
            charts: ChartStore::default(),
            manager: Arc::new(NotebookManager::default()),
            document,
            session,
            source_path,
        }
    }
    fn context(&self) -> Context<'_> {
        Context {
            documents: &self.documents,
            query: &self.query,
            charts: &self.charts,
        }
    }
    fn complete(&self, run: &str, sql: &str) -> SqlStatus {
        self.query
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
                vec![],
                128 * 1024 * 1024,
            )
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            let status = self.query.sql_status(run).unwrap();
            if status.state == SqlState::Complete {
                return status;
            }
            assert!(
                !matches!(status.state, SqlState::Failed | SqlState::Cancelled),
                "{:?}",
                status.error
            );
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(5));
        }
    }
    fn assert_live(&self, old: &SqlStatus) {
        assert!(self
            .documents
            .with_source(&self.document, &self.session, |_| ())
            .is_ok());
        assert_eq!(
            self.query
                .read_sql_page(&SqlPageRequest {
                    run_id: old.run_id.clone(),
                    result_id: old.result_id.clone().unwrap(),
                    offset: 0,
                    limit: 1,
                    columns: vec!["r0".into()]
                })
                .unwrap()
                .rows[0][0]
                .display
                .as_deref(),
            Some("41")
        );
        assert_eq!(
            self.charts
                .preview_block("live-block", 1, &["c0".into()])
                .unwrap()
                .rows[0][0]
                .display
                .as_deref(),
            Some("41")
        );
    }
    fn live_graph(&self) -> SqlStatus {
        let old = self.complete("live-old", "SELECT 41::BIGINT AS n");
        let owner = Arc::new(
            self.query
                .chart_detail_temp()
                .allocate("lifecycle", "live-block")
                .unwrap(),
        );
        let path = owner.path().join("old.parquet");
        self.query
            .capture_notebook_sql(&old.run_id, old.result_id.as_deref().unwrap(), None)
            .unwrap()
            .write_parquet(
                &path,
                &["r0".into()],
                &columns(&result_columns(&old)),
                None,
                &AtomicBool::new(false),
                &mut |_| Ok(()),
            )
            .unwrap();
        let block = self
            .charts
            .stage_notebook_block(
                "live-block",
                &path,
                &columns(&result_columns(&old)),
                1,
                owner,
                &AtomicBool::new(false),
            )
            .unwrap();
        self.charts.publish_notebook_blocks(vec![block]).unwrap();
        old
    }
}
fn native_file(path: &Path, values: &[i64]) {
    let schema = Arc::new(arrow_schema::Schema::new(vec![arrow_schema::Field::new(
        "n",
        arrow_schema::DataType::Int64,
        true,
    )]));
    let batch = arrow_array::RecordBatch::try_new(
        Arc::clone(&schema),
        vec![Arc::new(arrow_array::Int64Array::from(values.to_vec()))],
    )
    .unwrap();
    let mut writer =
        parquet::arrow::ArrowWriter::try_new(File::create(path).unwrap(), schema, None).unwrap();
    writer.write(&batch).unwrap();
    writer.close().unwrap();
}
fn workspace() -> Workspace {
    serde_json::from_value(json!({"format":model::FORMAT,"formatVersion":1,"id":"workspace-lifecycle","createdAt":"2026-12-06T00:00:00Z","savedAt":"2026-12-06T00:00:00Z","sources":[],"results":[],"blocks":[],"state":{"data":[],"sql":[],"charts":[{"id":"sheet-lifecycle","name":"Lifecycle","cards":[]}],"active":{"workspace":"charts","fileId":null,"sqlTabId":null,"sheetId":"sheet-lifecycle","selectedCards":{}}}})).unwrap()
}
fn result_columns(status: &SqlStatus) -> Vec<Column> {
    status
        .columns
        .iter()
        .enumerate()
        .map(|(ordinal, c)| Column {
            id: format!("c{ordinal}"),
            ordinal,
            name: c.name.clone(),
            logical_type: c.logical_type.clone(),
            nullable: c.nullable,
            unit: None,
            timezone: None,
        })
        .collect()
}
fn descriptor(status: &SqlStatus, id: &str, sql: &str) -> ResultDescriptor {
    ResultDescriptor {
        id: id.into(),
        sql: sql.into(),
        bindings: vec![],
        referenced_source_ids: vec![],
        columns: result_columns(status),
        row_count: status.row_count.unwrap(),
        captured_at: "2026-12-06T00:00:00Z".into(),
        snapshot: Some(Snapshot {
            entry: format!("snapshots/{id}.parquet"),
            bytes: None,
            sha256: None,
        }),
    }
}
fn view() -> Value {
    json!({"draftPlan":{"filters":[],"search":null,"sort":[],"projection":[]},"committedPlan":{"filters":[],"search":null,"sort":[],"projection":[]},"grid":{"order":["c0"],"hidden":[],"widths":{"c0":123}}})
}
fn finalize_snapshot(snapshot: &mut Snapshot, path: &Path) {
    let digest = transaction::digest(path, &AtomicBool::new(false)).unwrap();
    snapshot.bytes = Some(digest.bytes);
    snapshot.sha256 = Some(digest.sha256);
}
fn archive_file(path: &Path, workspace: &Workspace, payloads: &HashMap<String, PathBuf>) {
    let mut output = File::create(path).unwrap();
    archive::write(
        &mut output,
        workspace,
        payloads,
        128 * 1024 * 1024,
        &AtomicBool::new(false),
        &mut |_| Ok(()),
    )
    .unwrap();
    output.sync_all().unwrap();
}

#[test]
fn notebook_lifecycle_capture_keeps_a_and_editor_b_after_rerun_delete_and_late_cancel() {
    let h = Harness::new();
    let a = h.complete("capture-a", "SELECT 11::BIGINT AS n");
    let mut saved = workspace();
    saved
        .results
        .push(descriptor(&a, "result-captured", "SELECT 11::BIGINT AS n"));
    saved.state["sql"] = json!([{"id":"tab-lifecycle","name":"Draft B","sql":"SELECT 22::BIGINT AS n","bindings":[],"originSourceId":null,"lastResultId":"result-captured","resultView":view()}]);
    saved.state["charts"][0]["cards"] = json!([{"id":"card-lifecycle","title":"A snapshot","kind":"histogram","binding":{"kind":"pinned","resultId":"result-captured"},"x":{"datasetId":"result-captured","columnId":"c0","ordinal":0,"name":"n","logicalType":a.columns[0].logical_type},"y":null,"filter":null,"options":{"histogram":{"mode":"count","count":3}},"width":50,"height":380,"view":null}]);
    h.manager.set_dirty(true, Some(5)).unwrap();
    let response = h
        .manager
        .capture(
            &h.context(),
            CaptureRequest {
                operation_id: "capture-a-b".into(),
                revision: 5,
                workspace: saved.clone(),
                runtime: RuntimeMap {
                    results: vec![ResultRuntime {
                        result_id: "result-captured".into(),
                        run_id: a.run_id.clone(),
                        runtime_result_id: a.result_id.clone().unwrap(),
                        column_ids: vec!["r0".into()],
                        execution_sources: vec![],
                    }],
                    ..RuntimeMap::default()
                },
                options: SaveOptions {
                    include_source_ids: vec![],
                    include_last_results: true,
                },
            },
        )
        .unwrap();
    // Mutate the caller's editor/card graph and rerun after the capture ACK.
    saved.state["sql"][0]["sql"] = json!("SELECT 33::BIGINT AS n");
    saved.state["charts"][0]["cards"] = json!([]);
    let c = h.complete("capture-c", "SELECT 33::BIGINT AS n");
    h.query
        .release_sql_result(&a.run_id, a.result_id.as_deref().unwrap())
        .unwrap();
    h.manager.set_dirty(true, Some(7)).unwrap();
    let destination = h.directory.path().join("capture.dvnb");
    let target = h.manager.grant("save", &destination).unwrap();
    let written = h
        .manager
        .write(
            &h.context(),
            WriteRequest {
                operation_id: "write-a-b".into(),
                capture_id: response.capture_id.clone(),
                target: WriteTarget {
                    path: target,
                    expected: None,
                },
            },
        )
        .unwrap();
    assert_eq!(written.revision, 5);
    assert_eq!(written.workspace.results[0].sql, "SELECT 11::BIGINT AS n");
    assert_eq!(
        written.workspace.state["sql"][0]["sql"],
        "SELECT 22::BIGINT AS n"
    );
    assert_eq!(
        written.workspace.state["charts"][0]["cards"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert!(h.manager.is_dirty());
    assert_eq!(h.manager.dirty_state.load(Ordering::Acquire) >> 1, 7);
    h.manager.cancel("write-a-b").unwrap();
    assert_eq!(h.manager.progress("write-a-b").unwrap().state, "complete");
    let mut archive =
        archive::ValidatedArchive::open(&destination, &AtomicBool::new(false)).unwrap();
    let owner = h
        .query
        .chart_detail_temp()
        .allocate_bounded(
            "lifecycle",
            "inspect-a",
            archive.total_bytes + 16 * 1024 * 1024,
        )
        .unwrap();
    let payloads = archive
        .extract(
            owner.path(),
            owner.allowance_bytes(),
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
    let source = notebook_snapshot::SnapshotFile::open(
        &payloads["snapshots/result-captured.parquet"],
        &columns(&written.workspace.results[0].columns),
        1,
        None,
    )
    .unwrap();
    assert_eq!(
        source.read_rows(0, 1, &["c0".into()]).unwrap().rows[0][0]
            .display
            .as_deref(),
        Some("11")
    );
    drop(source);
    drop(owner);
    h.manager
        .release_capture(&response.capture_id, &h.charts)
        .unwrap();
    assert!(h.manager.captures.lock().unwrap().is_empty());
    h.query
        .release_sql_result(&c.run_id, c.result_id.as_deref().unwrap())
        .unwrap();
    assert_eq!(h.query.usage().unwrap().active_queries, 0);
}

#[test]
fn notebook_lifecycle_late_bad_snapshot_open_preserves_graph_and_storage() {
    let h = Harness::new();
    let old = h.live_graph();
    let mut incoming = workspace();
    let fresh = h.complete("incoming-template", "SELECT 9::BIGINT AS n");
    let good = h.directory.path().join("good.parquet");
    h.query
        .capture_notebook_sql(&fresh.run_id, fresh.result_id.as_deref().unwrap(), None)
        .unwrap()
        .write_parquet(
            &good,
            &["r0".into()],
            &columns(&result_columns(&fresh)),
            None,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
    h.query
        .release_sql_result(&fresh.run_id, fresh.result_id.as_deref().unwrap())
        .unwrap();
    let bad = h.directory.path().join("bad.parquet");
    fs::write(&bad, b"PAR1valid-zip-but-invalid-parquetPAR1").unwrap();
    let summary = h
        .documents
        .pin_notebook_source(&h.document, &h.session)
        .unwrap()
        .summary();
    let fingerprint = transaction::digest(&h.source_path, &AtomicBool::new(false)).unwrap();
    incoming.sources.push(Source {
        id: "source-staged".into(),
        file_id: "file-staged".into(),
        label: "live.parquet".into(),
        format: "parquet".into(),
        path: Some(h.source_path.to_string_lossy().into_owned()),
        csv: None,
        columns: summary_columns(&summary),
        row_count: summary.row_count,
        fingerprint: Some(Fingerprint {
            bytes: fingerprint.bytes,
            modified_ns: fingerprint.modified_ns,
            sha256: Some(fingerprint.sha256),
        }),
        entry: None,
    });
    incoming.state["data"] = json!([{"fileId":"file-staged","sourceId":"source-staged","activeTab":"data","view":view()}]);
    let mut first = descriptor(&fresh, "result-first", "SELECT 9::BIGINT AS n");
    finalize_snapshot(first.snapshot.as_mut().unwrap(), &good);
    let mut second = descriptor(&fresh, "result-second", "SELECT 9::BIGINT AS n");
    finalize_snapshot(second.snapshot.as_mut().unwrap(), &bad);
    incoming.results = vec![first, second];
    let archive_path = h.directory.path().join("late-corrupt.dvnb");
    archive_file(
        &archive_path,
        &incoming,
        &HashMap::from([
            ("snapshots/result-first.parquet".into(), good),
            ("snapshots/result-second.parquet".into(), bad),
        ]),
    );
    assert!(archive::ValidatedArchive::open(&archive_path, &AtomicBool::new(false)).is_ok());
    let baseline = h.query.usage().unwrap().active_queries;
    let path = h.manager.grant("open", &archive_path).unwrap();
    let error = h
        .manager
        .open(&h.context(), "late-corrupt-open", &path)
        .unwrap_err();
    assert!(
        error.message.contains("footer length exceeds"),
        "{}",
        error.message
    );
    assert!(h.manager.stages.lock().unwrap().is_empty());
    assert_eq!(h.query.usage().unwrap().active_queries, baseline);
    h.assert_live(&old);
    assert_eq!(
        h.manager.progress("late-corrupt-open").unwrap().state,
        "failed"
    );
}

struct CancelAfterBatch {
    memory: notebook_snapshot::MemorySnapshot,
    manager: Arc<NotebookManager>,
    visited: Arc<AtomicUsize>,
}
impl NotebookBatchSource for CancelAfterBatch {
    fn schema(&self) -> Arc<arrow_schema::Schema> {
        Arc::clone(&self.memory.schema)
    }
    fn row_count(&self) -> u64 {
        self.memory.rows
    }
    fn visit(&self, cancel: &AtomicBool, visitor: &mut BatchVisitor<'_>) -> Result<(), DataError> {
        self.memory.visit(cancel, &mut |batch| {
            visitor(batch)?;
            self.visited.fetch_add(1, Ordering::AcqRel);
            self.manager.cancel("snapshot-cancel-write")?;
            Ok(())
        })
    }
}
#[test]
fn notebook_lifecycle_snapshot_cancel_occurs_after_data_and_cleans_real_write_caller() {
    let h = Harness::new();
    let old = h.live_graph();
    let metadata = vec![SnapshotColumn {
        id: "c0".into(),
        name: "n".into(),
        logical_type: "Int64".into(),
        nullable: true,
    }];
    let memory = notebook_snapshot::memory_snapshot(
        &metadata,
        &[
            vec![DataValue::displayed(ValueKind::Int, "1")],
            vec![DataValue::displayed(ValueKind::Int, "2")],
        ],
    )
    .unwrap();
    let visited = Arc::new(AtomicUsize::new(0));
    let lease = BlockNotebookLease::from_file_source(
        Arc::new(CancelAfterBatch {
            memory,
            manager: Arc::clone(&h.manager),
            visited: Arc::clone(&visited),
        }),
        &metadata,
        (0, 2),
        vec![],
    )
    .unwrap();
    let mut saved = workspace();
    saved.blocks.push(Block {
        id: "block-cancel".into(),
        name: "Two selected rows".into(),
        columns: vec![Column {
            id: "c0".into(),
            ordinal: 0,
            name: "n".into(),
            logical_type: "Int64".into(),
            nullable: true,
            unit: None,
            timezone: None,
        }],
        row_count: 2,
        snapshot: Snapshot {
            entry: "snapshots/block-cancel.parquet".into(),
            bytes: None,
            sha256: None,
        },
        captured_at: "2026-12-06T00:00:00Z".into(),
        origin: None,
        selection: Some(json!({"rowStart":0,"rowEndExclusive":2,"columnIds":["c0"]})),
    });
    h.manager.captures.lock().unwrap().insert(
        "capture-cancel".into(),
        Arc::new(Capture {
            operation_id: "snapshot-capture".into(),
            cancel: Arc::new(AtomicBool::new(false)),
            jobs: Mutex::new(HashSet::new()),
            compute_serial: Mutex::new(()),
            file_chart_sources: Mutex::new(HashMap::new()),
            file_plans: HashMap::new(),
            revision: 1,
            workspace: saved,
            runtime: RuntimeMap::default(),
            sources: HashMap::new(),
            sql: HashMap::new(),
            blocks: HashMap::from([("block-cancel".into(), lease)]),
        }),
    );
    let destination = h.directory.path().join("cancel.dvnb");
    fs::write(&destination, b"previous-complete-target").unwrap();
    let target = h.manager.grant("save", &destination).unwrap();
    let baseline = h.query.usage().unwrap().active_queries;
    let error = h
        .manager
        .write(
            &h.context(),
            WriteRequest {
                operation_id: "snapshot-cancel-write".into(),
                capture_id: "capture-cancel".into(),
                target: WriteTarget {
                    path: target,
                    expected: None,
                },
            },
        )
        .unwrap_err();
    assert_eq!(error.code, DataErrorCode::TaskCancelled);
    assert!(visited.load(Ordering::Acquire) > 0);
    assert_eq!(fs::read(&destination).unwrap(), b"previous-complete-target");
    assert_eq!(h.query.usage().unwrap().active_queries, baseline);
    assert_eq!(
        h.manager.progress("snapshot-cancel-write").unwrap().state,
        "cancelled"
    );
    h.assert_live(&old);
    assert!(!fs::read_dir(h.directory.path()).unwrap().any(|e| e
        .unwrap()
        .file_name()
        .to_string_lossy()
        .starts_with(".dvnb-partial-")));
    h.manager
        .release_capture("capture-cancel", &h.charts)
        .unwrap();
}

#[test]
fn notebook_lifecycle_hash_copy_and_extract_cancel_after_first_chunk_cleanup_managed_stage() {
    let h = Harness::new();
    let old = h.live_graph();
    let payload = h.directory.path().join("large-original.csv");
    let mut file = File::create(&payload).unwrap();
    for _ in 0..4 {
        file.write_all(&vec![b'x'; transaction::IO_BYTES]).unwrap();
    }
    drop(file);
    let digest = transaction::digest(&payload, &AtomicBool::new(false)).unwrap();
    let mut saved = workspace();
    saved.sources.push(Source {
        id: "source-large".into(),
        file_id: "file-large".into(),
        label: "large-original.csv".into(),
        format: "csv".into(),
        path: None,
        csv: None,
        columns: vec![Column {
            id: "c0".into(),
            ordinal: 0,
            name: "n".into(),
            logical_type: "Utf8".into(),
            nullable: true,
            unit: None,
            timezone: None,
        }],
        row_count: None,
        fingerprint: Some(Fingerprint {
            bytes: digest.bytes,
            modified_ns: digest.modified_ns,
            sha256: Some(digest.sha256),
        }),
        entry: Some("sources/large/original.csv".into()),
    });
    let paths = HashMap::from([("sources/large/original.csv".into(), payload)]);
    let destination = h.directory.path().join("hash-copy.dvnb");
    fs::write(&destination, b"old-target").unwrap();
    let baseline = h.query.usage().unwrap().active_queries;
    let cancel = AtomicBool::new(false);
    let mut written = 0;
    {
        let expected = transaction::digest(&destination, &cancel).unwrap();
        let mut transaction =
            transaction::Transaction::begin(&destination, Some(expected), &cancel).unwrap();
        let error = archive::write(
            transaction.file(),
            &saved,
            &paths,
            128 * 1024 * 1024,
            &cancel,
            &mut |bytes| {
                written = bytes;
                cancel.store(true, Ordering::Release);
                Ok(())
            },
        )
        .unwrap_err();
        assert_eq!(error.code, DataErrorCode::TaskCancelled);
    }
    assert!(written >= transaction::IO_BYTES as u64);
    assert_eq!(fs::read(&destination).unwrap(), b"old-target");
    // Mutate an already copied source byte at the progress barrier and restore
    // its timestamp. The trailing full hash, rather than size/mtime or the
    // streaming hash of bytes already consumed, must reject this generation.
    let source_path = &paths["sources/large/original.csv"];
    let before = transaction::digest(source_path, &AtomicBool::new(false)).unwrap();
    let modified = fs::metadata(source_path).unwrap().modified().unwrap();
    let cancel = AtomicBool::new(false);
    let mut mutated = false;
    {
        let expected = transaction::digest(&destination, &cancel).unwrap();
        let mut transaction =
            transaction::Transaction::begin(&destination, Some(expected), &cancel).unwrap();
        let error = archive::write(
            transaction.file(),
            &saved,
            &paths,
            128 * 1024 * 1024,
            &cancel,
            &mut |_| {
                if !mutated {
                    let mut change = OpenOptions::new().write(true).open(source_path).unwrap();
                    change.seek(SeekFrom::Start(0)).unwrap();
                    change.write_all(b"y").unwrap();
                    change
                        .set_times(fs::FileTimes::new().set_modified(modified))
                        .unwrap();
                    mutated = true;
                }
                Ok(())
            },
        )
        .unwrap_err();
        assert!(
            error
                .message
                .contains("source changed while notebook was saved"),
            "{}",
            error.message
        );
    }
    assert!(mutated);
    assert_eq!(fs::read(&destination).unwrap(), b"old-target");
    let changed = transaction::digest(source_path, &AtomicBool::new(false)).unwrap();
    assert_eq!(before.bytes, changed.bytes);
    assert_eq!(before.modified_ns, changed.modified_ns);
    assert_ne!(before.sha256, changed.sha256);
    let mut restored = OpenOptions::new().write(true).open(source_path).unwrap();
    restored.write_all(b"x").unwrap();
    restored
        .set_times(fs::FileTimes::new().set_modified(modified))
        .unwrap();
    drop(restored);
    let complete = h.directory.path().join("extract.dvnb");
    archive_file(&complete, &saved, &paths);
    let mut validated =
        archive::ValidatedArchive::open(&complete, &AtomicBool::new(false)).unwrap();
    let owner = h
        .query
        .chart_detail_temp()
        .allocate_bounded(
            "notebook",
            "cancel-extract",
            validated.total_bytes + 16 * 1024 * 1024,
        )
        .unwrap();
    let stage_path = owner.path().to_owned();
    let cancel = AtomicBool::new(false);
    let mut extracted = 0;
    let error = validated
        .extract(
            owner.path(),
            owner.allowance_bytes(),
            &cancel,
            &mut |bytes| {
                extracted = bytes;
                cancel.store(true, Ordering::Release);
                Ok(())
            },
        )
        .unwrap_err();
    assert_eq!(error.code, DataErrorCode::TaskCancelled);
    assert_eq!(extracted, transaction::IO_BYTES as u64);
    assert!(stage_path.join("sources/large/original.csv").is_file());
    drop(owner);
    assert!(!stage_path.exists());
    assert_eq!(h.query.usage().unwrap().active_queries, baseline);
    assert!(h.manager.stages.lock().unwrap().is_empty());
    h.assert_live(&old);
}

#[test]
fn notebook_lifecycle_same_metadata_changed_source_is_hash_changed_or_explicit_metadata_only() {
    let h = Harness::new();
    let data = h
        .documents
        .pin_notebook_source(&h.document, &h.session)
        .unwrap();
    let summary = data.summary();
    let mut saved = workspace();
    saved.sources.push(Source {
        id: "source-external".into(),
        file_id: "file-external".into(),
        label: "live.parquet".into(),
        format: "parquet".into(),
        path: Some(h.source_path.to_string_lossy().into_owned()),
        csv: None,
        columns: summary_columns(&summary),
        row_count: summary.row_count,
        fingerprint: None,
        entry: None,
    });
    saved.state["data"] = json!([{"fileId":"file-external","sourceId":"source-external","activeTab":"data","view":view()}]);
    let capture = h
        .manager
        .capture(
            &h.context(),
            CaptureRequest {
                operation_id: "identity-capture".into(),
                revision: 1,
                workspace: saved,
                runtime: RuntimeMap {
                    sources: vec![FileRuntime {
                        source_id: "source-external".into(),
                        document_id: h.document.clone(),
                        session_id: h.session.clone(),
                        column_ids: vec!["n".into()],
                        query_id: None,
                    }],
                    ..RuntimeMap::default()
                },
                options: SaveOptions {
                    include_source_ids: vec![],
                    include_last_results: true,
                },
            },
        )
        .unwrap();
    #[cfg(windows)]
    {
        let before = fs::read(&h.source_path).unwrap();
        assert!(OpenOptions::new().write(true).open(&h.source_path).is_err());
        assert_eq!(fs::read(&h.source_path).unwrap(), before);
    }
    let destination = h.directory.path().join("external.dvnb");
    let target = h.manager.grant("save", &destination).unwrap();
    let response = h
        .manager
        .write(
            &h.context(),
            WriteRequest {
                operation_id: "identity-write".into(),
                capture_id: capture.capture_id.clone(),
                target: WriteTarget {
                    path: target,
                    expected: None,
                },
            },
        )
        .unwrap();
    h.manager
        .release_capture(&capture.capture_id, &h.charts)
        .unwrap();
    drop(data);
    let before = transaction::digest(&h.source_path, &AtomicBool::new(false)).unwrap();
    let metadata = fs::metadata(&h.source_path).unwrap();
    let mut bytes = fs::read(&h.source_path).unwrap();
    bytes[4] ^= 1;
    fs::write(&h.source_path, &bytes).unwrap();
    File::options()
        .write(true)
        .open(&h.source_path)
        .unwrap()
        .set_times(fs::FileTimes::new().set_modified(metadata.modified().unwrap()))
        .unwrap();
    let after = transaction::digest(&h.source_path, &AtomicBool::new(false)).unwrap();
    assert_eq!(before.bytes, after.bytes);
    assert_eq!(before.modified_ns, after.modified_ns);
    assert_ne!(before.sha256, after.sha256);
    let granted = h.manager.grant("open", &destination).unwrap();
    let opened = h
        .manager
        .open(&h.context(), "identity-open", &granted)
        .unwrap();
    assert_eq!(opened.sources[0].state, "changed");
    assert!(opened
        .diagnostics
        .iter()
        .any(|d| d.code == "contentChanged"));
    assert!(opened.runtime.sources.is_empty());
    h.manager.release_stage(&opened.stage_id).unwrap();
    // Restore valid bytes of a changed value, then explicitly remove the old
    // content hash. Matching metadata is a warning, not content verification.
    bytes[4] ^= 1;
    fs::write(&h.source_path, &bytes).unwrap();
    File::options()
        .write(true)
        .open(&h.source_path)
        .unwrap()
        .set_times(fs::FileTimes::new().set_modified(metadata.modified().unwrap()))
        .unwrap();
    let mut metadata_only = response.workspace;
    metadata_only.sources[0]
        .fingerprint
        .as_mut()
        .unwrap()
        .sha256 = None;
    let path = h.directory.path().join("metadata-only.dvnb");
    archive_file(&path, &metadata_only, &HashMap::new());
    let granted = h.manager.grant("open", &path).unwrap();
    let opened = h
        .manager
        .open(&h.context(), "metadata-only-open", &granted)
        .unwrap();
    assert_eq!(opened.sources[0].state, "ready");
    assert!(opened.diagnostics.iter().any(|d| d.code == "metadataOnly"));
    assert!(!opened
        .diagnostics
        .iter()
        .any(|d| d.code == "contentChanged"));
    h.manager.release_stage(&opened.stage_id).unwrap();
    assert!(h
        .documents
        .with_source(&h.document, &h.session, |_| ())
        .is_ok());
}
