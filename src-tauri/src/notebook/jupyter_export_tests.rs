use super::*;
use std::io::Read;

#[test]
fn notebook_jupyter_original_view_requires_current_results_when_plan_is_not_serializable() {
    let runtime = RuntimeMap {
        sources: vec![FileRuntime {
            source_id: "source-view".into(),
            document_id: "document-view".into(),
            session_id: "session-view".into(),
            column_ids: vec!["value".into()],
            query_id: Some("filtered-sorted-view".into()),
        }],
        ..RuntimeMap::default()
    };
    let used = HashMap::from([("source-view".into(), HashSet::from(["c0".into()]))]);
    let error = validate_original_file_views(&runtime, &used).unwrap_err();
    assert!(error.message.contains("Current results"));
    assert!(error.message.contains("rows and order"));
    // A historical, unused source view must not block an unrelated export.
    validate_original_file_views(&runtime, &HashMap::new()).unwrap();
    let mut whole = runtime;
    whole.sources[0].query_id = None;
    validate_original_file_views(&whole, &used).unwrap();
}

#[test]
fn notebook_jupyter_zip_includes_only_actual_sql_dependencies_not_all_registered_bindings() {
    let directory = tempfile::tempdir().unwrap();
    let registry = DocumentRegistry::default();
    let query =
        Arc::new(QueryService::open(directory.path().join("managed"), 256 * 1024 * 1024).unwrap());
    let charts = ChartStore::default();
    let manager = NotebookManager::default();
    let context = Context {
        documents: &registry,
        query: &query,
        charts: &charts,
    };
    let mut descriptors = Vec::new();
    let mut runtime = RuntimeMap::default();
    let mut native_bindings = Vec::new();
    let mut specs = Vec::new();
    let mut execution_sources = Vec::new();
    let secret_marker = "UNUSED_SENSITIVE_ORIGINAL_BYTES_MUST_NOT_BE_SHARED";
    for (index, file_name) in ["public.parquet", "SENSITIVE_UNUSED_ORIGINAL.parquet"]
        .iter()
        .enumerate()
    {
        let path = directory.path().join(file_name);
        let batch = if index == 0 {
            arrow_array::RecordBatch::try_from_iter(vec![(
                "value",
                Arc::new(arrow_array::Int64Array::from(vec![1, 2, 3])) as arrow_array::ArrayRef,
            )])
            .unwrap()
        } else {
            arrow_array::RecordBatch::try_from_iter(vec![(
                "secret",
                Arc::new(arrow_array::StringArray::from(vec![secret_marker]))
                    as arrow_array::ArrayRef,
            )])
            .unwrap()
        };
        let mut writer = parquet::arrow::ArrowWriter::try_new(
            File::create(&path).unwrap(),
            batch.schema(),
            None,
        )
        .unwrap();
        writer.write(&batch).unwrap();
        writer.close().unwrap();
        let loaded = DataSource::open(&path).unwrap();
        let summary = loaded.summary();
        let page = loaded.read_page_projected(0, 3, None).unwrap();
        let spec = loaded.query_source_spec().unwrap();
        let staged = registry
            .stage_notebook_document(path_key(&path), loaded, page)
            .unwrap();
        let (document_id, session_id) = staged.identity().unwrap();
        let source_id = format!("source-dependency-{index}");
        // Stage first, then collect execution metadata from the committed source.
        registry.publish_notebook_source(staged, None).unwrap();
        if index == 0 {
            execution_sources.push(
                registry
                    .with_source(&document_id, &session_id, |source| {
                        crate::query::NotebookExecutionSource::capture(
                            &document_id,
                            &session_id,
                            source,
                        )
                    })
                    .unwrap()
                    .unwrap(),
            );
            specs.push(spec);
        }
        native_bindings.push(SqlTableBinding {
            document_id: document_id.clone(),
            session_id: session_id.clone(),
            alias: if index == 0 {
                "public_data"
            } else {
                "sensitive_unused"
            }
            .into(),
            column_mode: SqlColumnMode::Name,
        });
        runtime.sources.push(FileRuntime {
            source_id: source_id.clone(),
            document_id,
            session_id,
            column_ids: summary
                .columns
                .iter()
                .map(|column| column.name.clone())
                .collect(),
            query_id: None,
        });
        descriptors.push(Source {
            id: source_id,
            file_id: format!("file-dependency-{index}"),
            label: file_name.to_string(),
            format: "parquet".into(),
            path: Some(path.to_string_lossy().into_owned()),
            csv: None,
            columns: summary_columns(&summary),
            row_count: summary.row_count,
            fingerprint: None,
            entry: None,
        });
    }
    let statement = "SELECT value FROM public_data ORDER BY value";
    query
        .start_sql_with_notebook_sources(
            StartSqlRequest {
                run_id: "dependency-query".into(),
                sql: statement.into(),
                action: SqlAction::Execute,
                tables: native_bindings,
            },
            specs,
            DEFAULT_SQL_TEMP_LIMIT_BYTES,
            execution_sources,
        )
        .unwrap();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    let status = loop {
        let status = query.sql_status("dependency-query").unwrap();
        if matches!(
            status.state,
            SqlState::Complete | SqlState::Failed | SqlState::Cancelled
        ) {
            assert_eq!(status.state, SqlState::Complete, "{:?}", status.error);
            break status;
        }
        assert!(std::time::Instant::now() < deadline);
        std::thread::sleep(std::time::Duration::from_millis(5));
    };
    assert_eq!(status.referenced_sources.len(), 1);
    let chart_request: crate::query::chart::ChartRequest = serde_json::from_value(json!({"requestId":"dependency-histogram","source":{"kind":"sql","runId":status.run_id,"resultId":status.result_id},"kind":"histogram","x":status.columns[0].id,"histogram":{"mode":"count","count":3}})).unwrap();
    let chart_data = charts
        .compute(
            &chart_request,
            Some(
                query
                    .sql_chart_reader(&status.run_id, status.result_id.as_deref().unwrap(), None)
                    .unwrap(),
            ),
        )
        .unwrap();
    let result_columns = status
        .columns
        .iter()
        .enumerate()
        .map(|(ordinal, column)| Column {
            id: format!("c{ordinal}"),
            ordinal,
            name: column.name.clone(),
            logical_type: column.logical_type.clone(),
            nullable: column.nullable,
            unit: None,
            timezone: None,
        })
        .collect::<Vec<_>>();
    let bindings = descriptors
        .iter()
        .enumerate()
        .map(|(index, source)| model::Binding {
            source_id: source.id.clone(),
            alias: if index == 0 {
                "public_data"
            } else {
                "sensitive_unused"
            }
            .into(),
            column_mode: "name".into(),
        })
        .collect::<Vec<_>>();
    runtime.results.push(ResultRuntime {
        result_id: "result-dependency".into(),
        run_id: status.run_id.clone(),
        runtime_result_id: status.result_id.clone().unwrap(),
        column_ids: status
            .columns
            .iter()
            .map(|column| column.id.clone())
            .collect(),
        execution_sources: vec![ExecutionSourceRuntime {
            source_id: descriptors[0].id.clone(),
            document_id: runtime.sources[0].document_id.clone(),
            session_id: runtime.sources[0].session_id.clone(),
        }],
    });
    let now = chrono::Utc::now().to_rfc3339();
    let workspace = Workspace {
        format: model::FORMAT.into(),
        format_version: 1,
        id: "notebook-dependency".into(),
        created_at: now.clone(),
        saved_at: now.clone(),
        sources: descriptors,
        results: vec![model::ResultDescriptor {
            id: "result-dependency".into(),
            sql: statement.into(),
            bindings,
            referenced_source_ids: vec!["source-dependency-0".into()],
            columns: result_columns.clone(),
            row_count: 3,
            captured_at: now,
            snapshot: Some(model::Snapshot {
                entry: "snapshots/result-dependency.parquet".into(),
                bytes: None,
                sha256: None,
            }),
        }],
        blocks: vec![],
        state: json!({"data":[],"sql":[],"charts":[{"id":"sheet-dependency","name":"Dependency privacy","cards":[{"id":"card-dependency","title":"Only public data","kind":"histogram","binding":{"kind":"pinned","resultId":"result-dependency"},"x":{"datasetId":"result-dependency","columnId":"c0","ordinal":0,"name":result_columns[0].name,"logicalType":result_columns[0].logical_type},"y":null,"filter":null,"options":{"histogram":{"mode":"count","count":3}},"width":100,"height":300,"view":null}]}],"active":{"workspace":"charts","fileId":null,"sqlTabId":null,"sheetId":"sheet-dependency","selectedCards":{}}}),
    };
    workspace.validate(false).unwrap();
    let public_bytes = fs::read(directory.path().join("public.parquet")).unwrap();
    let unused_bytes =
        fs::read(directory.path().join("SENSITIVE_UNUSED_ORIGINAL.parquet")).unwrap();
    for include_source_descriptions in [true, false] {
        let destination = directory
            .path()
            .join(format!("analysis-{include_source_descriptions}.zip"));
        let authorized = manager.grant("jupyter", &destination).unwrap();
        // A visible original path explicitly discloses its basename. Turn paths
        // off with descriptions to exercise complete source-name anonymity.
        manager.export_jupyter(&context, JupyterRequest { operation_id: format!("dependency-export-{include_source_descriptions}"), workspace: workspace.clone(), runtime: runtime.clone(), cards: json!([{"cardId":"card-dependency","data":chart_data,"xLabel":"value","yLabel":null,"sourceDescription":"public.parquet","sql":statement,"capturedAt":chrono::Utc::now().to_rfc3339()}]), options: json!({"mode":"rerunSources","sheetIds":["sheet-dependency"],"extent":"entire","includeSql":true,"includePaths":include_source_descriptions,"includeLabels":false,"includeSourceDescriptions":include_source_descriptions}), capture_id: None }, &authorized).unwrap();
        let mut zip = zip::ZipArchive::new(File::open(destination).unwrap()).unwrap();
        let mut originals = Vec::new();
        for index in 0..zip.len() {
            let mut entry = zip.by_index(index).unwrap();
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            assert!(!bytes
                .windows(secret_marker.len())
                .any(|window| window == secret_marker.as_bytes()));
            assert!(!bytes
                .windows("SENSITIVE_UNUSED_ORIGINAL.parquet".len())
                .any(|window| window == b"SENSITIVE_UNUSED_ORIGINAL.parquet"));
            assert!(!bytes
                .windows("source-dependency-1".len())
                .any(|window| window == b"source-dependency-1"));
            if !include_source_descriptions {
                assert!(
                    !bytes
                        .windows("public.parquet".len())
                        .any(|window| window == b"public.parquet"),
                    "Source descriptions and paths were deselected; the filename leaked into {}",
                    entry.name()
                );
            }
            if entry.name().starts_with("data/")
                && entry.name().ends_with(".parquet")
                && bytes == public_bytes
            {
                originals.push(bytes);
            }
        }
        assert_eq!(originals, vec![public_bytes.clone()]);
        assert!(!originals.iter().any(|bytes| bytes == &unused_bytes));
    }
}
