//! Thin IPC boundary for the read-only SQL workspace.
use super::*;
use crate::data::QuerySourceSpec;
use crate::domain::{
    validate_sql_identity, QueryPlan, SqlExportFormat, SqlExportRequest, SqlPageRequest,
    SqlSourceIdentity, SqlStatus, SqlTableDescriptor, StartSqlRequest,
};
use tauri_plugin_dialog::DialogExt;

fn source_specs(
    state: &AppState,
    sources: &[SqlSourceIdentity],
) -> Result<Vec<(SqlSourceIdentity, QuerySourceSpec)>, DataError> {
    if sources.len() > 32 {
        return Err(DataError::invalid_request(
            "SQL supports at most 32 registered files.",
        ));
    }
    sources
        .iter()
        .map(|identity| {
            state
                .documents
                .with_source(&identity.document_id, &identity.session_id, |source| {
                    source.query_source_spec()
                })
                .map_err(document_error)?
                .map(|source| (identity.clone(), source))
        })
        .collect()
}

#[tauri::command]
pub async fn describe_sql_tables(
    sources: Vec<SqlSourceIdentity>,
    app: AppHandle,
) -> Result<Vec<SqlTableDescriptor>, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        let sources = source_specs(&state, &sources)?;
        state.query_service(&app)?.describe_sql_tables(sources)
    })
    .await
    .map_err(|_| DataError::query_failed("SQL source inspection did not finish."))?
}

#[tauri::command]
pub async fn start_sql_query(
    request: StartSqlRequest,
    app: AppHandle,
) -> Result<SqlStatus, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        // Inspect the parsed SQL before resolving sessions: an unrelated closed
        // tab must neither invalidate this run nor trigger CSV preparation.
        let identities = crate::query::QueryService::referenced_sql_sources(&request)?;
        let mut sources = Vec::with_capacity(identities.len());
        let mut notebook_sources = Vec::with_capacity(identities.len());
        for identity in &identities {
            let (source, provenance) = state
                .documents
                .with_source(&identity.document_id, &identity.session_id, |source| {
                    source.query_source_spec().and_then(|spec| {
                        crate::query::NotebookExecutionSource::capture(
                            &identity.document_id,
                            &identity.session_id,
                            source,
                        )
                        .map(|provenance| (spec, provenance))
                    })
                })
                .map_err(document_error)??;
            sources.push(source);
            notebook_sources.push(provenance);
        }
        let run_id = request.run_id.clone();
        let service = state.query_service(&app)?;
        let sql_limit = get_settings(app.clone())?.sql_temp_limit_bytes;
        let status = service.start_sql_with_notebook_sources(
            request,
            sources,
            sql_limit,
            notebook_sources,
        )?;
        // A close/profile replacement after source collection must not leave
        // a newly registered job running against a detached session.
        for identity in identities {
            if let Err(error) =
                state
                    .documents
                    .with_source(&identity.document_id, &identity.session_id, |_| ())
            {
                // The worker may already have finished before this failed
                // admission check. Reclaim only this undisclosed run/result.
                service.abandon_sql(&run_id)?;
                return Err(document_error(error));
            }
        }
        Ok(status)
    })
    .await
    .map_err(|_| DataError::query_failed("SQL execution could not be started."))?
}

#[tauri::command]
pub fn get_sql_query_status(
    run_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SqlStatus, DataError> {
    state.query_service(&app)?.sql_status(&run_id)
}

#[tauri::command]
pub fn cancel_sql_query(
    run_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SqlStatus, DataError> {
    state.query_service(&app)?.cancel_sql(&run_id)
}

#[tauri::command]
pub async fn read_sql_query_page(
    request: SqlPageRequest,
    view_id: Option<String>,
    app: AppHandle,
) -> Result<DataPage, DataError> {
    let service = app.state::<AppState>().query_service(&app)?;
    tauri::async_runtime::spawn_blocking(move || match view_id {
        Some(view_id) => service.read_sql_result_view_page(&request, &view_id),
        None => service.read_sql_page(&request),
    })
    .await
    .map_err(|_| DataError::query_failed("SQL result page could not be read."))?
}

#[tauri::command]
pub async fn read_sql_query_cell(
    run_id: String,
    result_id: String,
    row: u64,
    column_id: String,
    view_id: Option<String>,
    app: AppHandle,
) -> Result<DataValue, DataError> {
    let service = app.state::<AppState>().query_service(&app)?;
    tauri::async_runtime::spawn_blocking(move || match view_id {
        Some(view_id) => {
            service.read_sql_result_view_cell(&run_id, &result_id, &view_id, row, &column_id)
        }
        None => service.read_sql_cell(&run_id, &result_id, row, &column_id),
    })
    .await
    .map_err(|_| DataError::query_failed("SQL result value could not be read."))?
}

fn validate_sql_boundary_request(
    run_id: &str,
    result_id: &str,
    view_id: Option<&str>,
    request: &FindBoundaryRequest,
) -> Result<(), DataError> {
    validate_boundary_request(request)?;
    validate_sql_identity(run_id)?;
    validate_sql_identity(result_id)?;
    if let Some(view_id) = view_id {
        validate_sql_identity(view_id)?;
    }
    if request.document_id != SQL_WORKSPACE_DOCUMENT_ID
        || request.session_id != result_id
        || request.query_id.as_deref() != Some(view_id.unwrap_or(run_id))
    {
        return Err(DataError::invalid_request(
            "SQL boundary result identity does not match.",
        ));
    }
    Ok(())
}

#[tauri::command]
pub async fn find_sql_result_boundary(
    run_id: String,
    result_id: String,
    view_id: Option<String>,
    request: FindBoundaryRequest,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<FindBoundaryResponse, DataError> {
    validate_sql_boundary_request(&run_id, &result_id, view_id.as_deref(), &request)?;
    let cancel = state.begin_boundary_navigation(&request)?;
    let search = BoundarySearchRequest {
        row: request.row as u64,
        column_id: request.column_id.clone(),
        visible_column_ids: request.visible_column_ids.clone(),
        direction: request.direction,
        mode: request.mode,
    };
    let worker_cancel = Arc::clone(&cancel);
    let resolved = tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        state.query_service(&app)?.find_sql_result_boundary(
            &run_id,
            &result_id,
            view_id.as_deref(),
            &search,
            &worker_cancel,
        )
    })
    .await
    .map_err(|error| DataError {
        code: DataErrorCode::Io,
        message: format!("The SQL result boundary-navigation worker failed: {error}"),
    });
    state.finish_boundary_navigation(&request, &cancel);
    let resolved = resolved??;
    if cancel.load(Ordering::Acquire) {
        return Err(DataError::task_cancelled());
    }
    Ok(FindBoundaryResponse {
        navigation_id: request.navigation_id,
        document_id: request.document_id,
        session_id: request.session_id,
        query_id: request.query_id,
        target_row: resolved.target_row,
        target_column_id: resolved.target_column_id,
        resolved_row_count: resolved.resolved_row_count,
    })
}

#[tauri::command]
pub async fn release_sql_result(
    run_id: String,
    result_id: String,
    app: AppHandle,
) -> Result<(), DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state
            .copy_manager
            .cancel_session(SQL_WORKSPACE_DOCUMENT_ID, &result_id, true);
        let service = state.query_service(&app)?;
        service.release_sql_result(&run_id, &result_id)?;
        let pinned = service.sql_chart_reader(&run_id, &result_id, None).is_ok();
        state
            .charts
            .invalidate_sql_detail(&run_id, &result_id, None, pinned);
        Ok(())
    })
    .await
    .map_err(|_| DataError::query_failed("SQL result could not be released."))?
}

#[tauri::command]
pub async fn export_sql_result(
    request: SqlExportRequest,
    app: AppHandle,
    window: tauri::Window,
) -> Result<bool, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_sql_identity(&request.run_id)?;
        validate_sql_identity(&request.result_id)?;
        if let Some(view_id) = &request.view_id {
            validate_sql_identity(view_id)?;
        }
        let (label, extension) = match request.format {
            SqlExportFormat::Csv => ("CSV", "csv"),
            SqlExportFormat::Tsv => ("TSV", "tsv"),
            SqlExportFormat::Parquet => ("Parquet", "parquet"),
        };
        let dialog = app
            .dialog()
            .file()
            .set_title(format!("Export SQL result as {label}"))
            .set_file_name(format!("query-result.{extension}"))
            .add_filter(label, &[extension]);
        #[cfg(desktop)]
        let dialog = dialog.set_parent(&window);
        let Some(selected) = dialog.blocking_save_file() else {
            return Ok(false);
        };
        let path = selected
            .into_path()
            .map_err(|_| DataError::invalid_request("Choose a local file for the SQL export."))?;
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        match std::fs::canonicalize(&path) {
            Ok(target) => {
                if state
                    .documents
                    .has_open_or_reserved_path(&canonical_path_key(&target))
                    .map_err(document_error)?
                {
                    return Err(DataError::invalid_request(
                        "An open source file cannot be replaced by a SQL export.",
                    ));
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => return Err(DataError::io(&path, err)),
        }
        let service = state.query_service(&app)?;
        match request.view_id {
            Some(view_id) => service.export_sql_result_view(
                &request.run_id,
                &request.result_id,
                &view_id,
                request.format,
                &path,
            ),
            None => service.export_sql_result(
                &request.run_id,
                &request.result_id,
                request.format,
                &path,
            ),
        }?;
        Ok(true)
    })
    .await
    .map_err(|_| DataError::query_failed("SQL result export did not finish."))?
}

#[tauri::command]
pub async fn start_sql_copy(
    run_id: String,
    result_id: String,
    request: StartCopyRequest,
    view_id: Option<String>,
    app: AppHandle,
) -> Result<CopyOperationStatus, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        request.validate()?;
        if request.document_id != SQL_WORKSPACE_DOCUMENT_ID
            || request.session_id != result_id
            || request.query_id.as_deref() != Some(view_id.as_deref().unwrap_or(&run_id))
        {
            return Err(DataError::invalid_request(
                "SQL copy result identity does not match.",
            ));
        }
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        let settings = get_settings(app.clone())?;
        if request.max_cells > settings.copy_limits.max_cells
            || request.max_bytes > settings.copy_limits.max_bytes
        {
            return Err(DataError::invalid_request(
                "Copy limits exceed the active settings.",
            ));
        }
        let service = state.query_service(&app)?;
        let (reader, staging_directory) = match view_id {
            Some(view_id) => service.sql_result_view_copy_context(
                &run_id,
                &result_id,
                &view_id,
                &request.operation_id,
                request.max_bytes,
            ),
            None => service.sql_copy_context(
                &run_id,
                &result_id,
                &request.operation_id,
                request.max_bytes,
            ),
        }?;
        state.copy_manager.start_with_display_formats(
            request,
            reader,
            Arc::new(TauriClipboardWriter::new(app.clone())),
            staging_directory,
            settings.display_formats,
        )
    })
    .await
    .map_err(|_| DataError::query_failed("SQL result copy could not be started."))?
}

#[tauri::command]
pub async fn start_sql_result_view(
    run_id: String,
    result_id: String,
    view_id: String,
    plan: QueryPlan,
    app: AppHandle,
) -> Result<QueryStatus, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        state
            .query_service(&app)?
            .start_sql_result_view(&run_id, &result_id, &view_id, plan)
    })
    .await
    .map_err(|_| DataError::query_failed("SQL result view could not be started."))?
}

#[tauri::command]
pub fn get_sql_result_view_status(
    run_id: String,
    result_id: String,
    view_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<QueryStatus, DataError> {
    state
        .query_service(&app)?
        .sql_result_view_status(&run_id, &result_id, &view_id)
}

#[tauri::command]
pub fn cancel_sql_result_view(
    run_id: String,
    result_id: String,
    view_id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<QueryStatus, DataError> {
    state
        .query_service(&app)?
        .cancel_sql_result_view(&run_id, &result_id, &view_id)
}

#[tauri::command]
pub async fn release_sql_result_view(
    run_id: String,
    result_id: String,
    view_id: String,
    app: AppHandle,
) -> Result<(), DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state
            .query_service(&app)?
            .release_sql_result_view(&run_id, &result_id, &view_id)?;
        state
            .charts
            .invalidate_sql_detail(&run_id, &result_id, Some(&view_id), true);
        Ok(())
    })
    .await
    .map_err(|_| DataError::query_failed("SQL result view could not be released."))?
}

#[tauri::command]
pub async fn find_sql_result_view_match(
    run_id: String,
    result_id: String,
    view_id: String,
    request: FindQueryMatchRequest,
    app: AppHandle,
) -> Result<FindQueryMatchResponse, DataError> {
    let service = app.state::<AppState>().query_service(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        service.find_sql_result_view_match(&run_id, &result_id, &view_id, request)
    })
    .await
    .map_err(|_| DataError::query_failed("SQL result search could not be read."))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{DataBoundaryDirection, DataBoundaryMode};

    fn request(query_id: &str) -> FindBoundaryRequest {
        FindBoundaryRequest {
            navigation_id: "boundary-1".to_owned(),
            document_id: SQL_WORKSPACE_DOCUMENT_ID.to_owned(),
            session_id: "result-1".to_owned(),
            query_id: Some(query_id.to_owned()),
            row: 0,
            column_id: "result-column-1".to_owned(),
            visible_column_ids: vec!["result-column-1".to_owned()],
            direction: DataBoundaryDirection::Down,
            mode: DataBoundaryMode::DataBoundary,
        }
    }

    #[test]
    fn boundary_request_requires_the_exact_result_and_view_identity() {
        let mut base = request("run-1");
        assert!(validate_sql_boundary_request("run-1", "result-1", None, &base).is_ok());
        assert!(validate_sql_boundary_request("run-1", "result-2", None, &base).is_err());
        assert!(validate_sql_boundary_request("run-2", "result-1", None, &base).is_err());
        assert!(validate_sql_boundary_request("run-1", "result-1", Some("view-1"), &base).is_err());

        let view = request("view-1");
        assert!(validate_sql_boundary_request("run-1", "result-1", Some("view-1"), &view).is_ok());
        assert!(validate_sql_boundary_request("run-1", "result-1", None, &view).is_err());
        base.document_id = "document-1".to_owned();
        assert!(validate_sql_boundary_request("run-1", "result-1", None, &base).is_err());
    }

    #[test]
    fn shared_boundary_cancellation_cancels_only_the_matching_sql_view() {
        let state = AppState::default();
        let request = request("view-1");
        let flag = state.begin_boundary_navigation(&request).unwrap();
        let mut cancel = CancelDataBoundaryNavigationRequest {
            navigation_id: request.navigation_id.clone(),
            document_id: request.document_id.clone(),
            session_id: request.session_id.clone(),
            query_id: Some("view-2".to_owned()),
        };
        assert!(state.cancel_boundary_navigation(&cancel).is_err());
        assert!(!flag.load(Ordering::Acquire));
        cancel.query_id = request.query_id.clone();
        state.cancel_boundary_navigation(&cancel).unwrap();
        assert!(flag.load(Ordering::Acquire));
        state.finish_boundary_navigation(&request, &flag);
        assert!(state.begin_boundary_navigation(&request).is_ok());
    }
}
