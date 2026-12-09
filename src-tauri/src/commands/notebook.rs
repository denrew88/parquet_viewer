//! Thin native Notebook IPC. Storage and validation are independent Rust services.
use super::{AppState, DataError};
use crate::notebook::{service::Context, wire::*};
use std::{path::PathBuf, sync::atomic::Ordering};
use tauri::{AppHandle, Manager, State, Window};
use tauri_plugin_dialog::DialogExt;

fn worker_error() -> DataError {
    DataError::query_failed("The notebook worker did not finish.")
}

#[tauri::command]
pub async fn notebook_choose_path(
    kind: String,
    default_name: Option<String>,
    app: AppHandle,
    window: Window,
) -> Result<Option<String>, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let (title, extension, label) = match kind.as_str() {
            "open" => ("Open notebook", "dvnb", "Data Viewer Notebook"),
            "save" => ("Save notebook", "dvnb", "Data Viewer Notebook"),
            "source" => ("Locate source file", "", "Data files"),
            "html" => ("Export interactive HTML", "html", "Interactive HTML"),
            "jupyter" => (
                "Export Jupyter notebook bundle",
                "zip",
                "Jupyter notebook bundle",
            ),
            _ => return Err(DataError::invalid_request("Unknown notebook dialog kind.")),
        };
        let mut dialog = app.dialog().file().set_title(title);
        if kind == "source" {
            dialog = dialog.add_filter(label, &["csv", "parquet", "h5", "hdf5"]);
        } else {
            dialog = dialog.add_filter(label, &[extension]);
        }
        if let Some(name) = default_name.filter(|n| !n.contains(['/', '\\', ':']) && n.len() <= 255)
        {
            dialog = dialog.set_file_name(name);
        }
        #[cfg(desktop)]
        let dialog = dialog.set_parent(&window);
        let selected = if kind == "open" || kind == "source" {
            dialog.blocking_pick_file()
        } else {
            dialog.blocking_save_file()
        };
        let Some(selected) = selected else {
            return Ok(None);
        };
        let mut path = selected
            .into_path()
            .map_err(|_| DataError::invalid_request("Choose a local notebook file."))?;
        if !extension.is_empty() && kind != "open" && path.extension().is_none() {
            path.set_extension(extension);
        }
        app.state::<AppState>()
            .notebooks
            .grant(&kind, &path)
            .map(Some)
    })
    .await
    .map_err(|_| worker_error())?
}

#[tauri::command]
pub async fn notebook_begin_capture(
    request: CaptureRequest,
    app: AppHandle,
) -> Result<CaptureResponse, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        let query = state.query_service(&app)?;
        state.notebooks.capture(
            &Context {
                documents: &state.documents,
                query: &query,
                charts: &state.charts,
            },
            request,
        )
    })
    .await
    .map_err(|_| worker_error())?
}
#[tauri::command]
pub async fn notebook_write(
    request: WriteRequest,
    app: AppHandle,
) -> Result<SaveResponse, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        let query = state.query_service(&app)?;
        state.notebooks.write(
            &Context {
                documents: &state.documents,
                query: &query,
                charts: &state.charts,
            },
            request,
        )
    })
    .await
    .map_err(|_| worker_error())?
}
#[tauri::command]
pub async fn notebook_release_capture(capture_id: String, app: AppHandle) -> Result<(), DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state.notebooks.release_capture(&capture_id, &state.charts)
    })
    .await
    .map_err(|_| worker_error())?
}
#[tauri::command]
pub async fn notebook_open(
    operation_id: String,
    path: String,
    owner_id: Option<String>,
    app: AppHandle,
) -> Result<OpenResponse, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        let query = state.query_service(&app)?;
        let context = Context {
            documents: &state.documents,
            query: &query,
            charts: &state.charts,
        };
        if let Some(owner) = owner_id {
            state
                .notebooks
                .open_owned(&context, &operation_id, &path, Some(&owner))
        } else {
            state.notebooks.open(&context, &operation_id, &path)
        }
    })
    .await
    .map_err(|_| worker_error())?
}
#[tauri::command]
pub async fn notebook_commit_open(
    stage_id: String,
    owner_id: Option<String>,
    app: AppHandle,
) -> Result<(), DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let query = state.query_service(&app)?;
        let context = Context {
            documents: &state.documents,
            query: &query,
            charts: &state.charts,
        };
        if let Some(owner) = owner_id {
            state
                .notebooks
                .commit_open_owned(&context, &stage_id, Some(&owner))
        } else {
            state.notebooks.commit_open(&context, &stage_id)
        }
    })
    .await
    .map_err(|_| worker_error())?
}
#[tauri::command]
pub async fn notebook_release_stage(stage_id: String, app: AppHandle) -> Result<(), DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<AppState>().notebooks.release_stage(&stage_id)
    })
    .await
    .map_err(|_| worker_error())?
}
#[tauri::command]
pub async fn notebook_relink(
    request: RelinkRequest,
    app: AppHandle,
) -> Result<RelinkResponse, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        let query = state.query_service(&app)?;
        state.notebooks.relink(
            &Context {
                documents: &state.documents,
                query: &query,
                charts: &state.charts,
            },
            request,
        )
    })
    .await
    .map_err(|_| worker_error())?
}
#[tauri::command]
pub fn notebook_cancel(operation_id: String, state: State<'_, AppState>) -> Result<(), DataError> {
    state.notebooks.cancel(&operation_id)?;
    state
        .notebooks
        .cancel_chart_jobs(&state.charts, &operation_id)
}
#[tauri::command]
pub fn notebook_progress(
    operation_id: String,
    state: State<'_, AppState>,
) -> Result<Progress, DataError> {
    state.notebooks.progress(&operation_id)
}
#[tauri::command]
pub fn notebook_set_dirty(
    dirty: bool,
    revision: Option<u64>,
    state: State<'_, AppState>,
) -> Result<(), DataError> {
    state.notebooks.set_dirty(dirty, revision)
}
#[tauri::command]
pub fn notebook_close_window(window: Window, state: State<'_, AppState>) -> Result<(), DataError> {
    state.notebooks.allow_close.store(true, Ordering::Release);
    window.close().map_err(|error| {
        state.notebooks.allow_close.store(false, Ordering::Release);
        DataError::query_failed(format!("Could not close the notebook window: {error}"))
    })
}
#[tauri::command]
pub fn notebook_take_pending_open(state: State<'_, AppState>) -> Result<Option<String>, DataError> {
    state.notebooks.take_pending()
}
#[tauri::command]
pub async fn notebook_export_html(
    operation_id: String,
    html: String,
    path: String,
    app: AppHandle,
) -> Result<bool, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let query = state.query_service(&app)?;
        state.notebooks.export_html(
            &Context {
                documents: &state.documents,
                query: &query,
                charts: &state.charts,
            },
            &operation_id,
            &html,
            &path,
        )
    })
    .await
    .map_err(|_| worker_error())?
}
#[tauri::command]
pub async fn notebook_export_jupyter(
    request: JupyterRequest,
    path: String,
    app: AppHandle,
) -> Result<bool, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _admission = state.cache_migration.enter()?;
        let query = state.query_service(&app)?;
        state.notebooks.export_jupyter(
            &Context {
                documents: &state.documents,
                query: &query,
                charts: &state.charts,
            },
            request,
            &path,
        )
    })
    .await
    .map_err(|_| worker_error())?
}
#[tauri::command]
pub async fn notebook_compute_card(
    capture_id: String,
    card_id: String,
    request_id: String,
    extent: String,
    app: AppHandle,
) -> Result<RenderedCard, DataError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let query = state.query_service(&app)?;
        state.notebooks.compute_card(
            &Context {
                documents: &state.documents,
                query: &query,
                charts: &state.charts,
            },
            &capture_id,
            &card_id,
            &request_id,
            &extent,
        )
    })
    .await
    .map_err(|_| worker_error())?
}

pub(crate) fn enqueue_notebooks(state: &AppState, paths: &mut Vec<PathBuf>) {
    match crate::platform::take_notebook_paths(paths) {
        Ok(paths) => {
            for path in paths {
                state.notebooks.enqueue_path(&path);
            }
        }
        Err(error) => state.notebooks.enqueue_error(error),
    }
}
