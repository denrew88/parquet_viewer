use serde::Serialize;
use tauri::{Emitter, Manager};

mod commands;
mod copy;
mod data;
mod domain;
mod notebook;
mod platform;
mod query;
mod storage;

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct HealthCheckResponse {
    status: &'static str,
    app_version: &'static str,
}

#[tauri::command]
fn health_check() -> HealthCheckResponse {
    HealthCheckResponse {
        status: "ok",
        app_version: env!("CARGO_PKG_VERSION"),
    }
}

#[cfg(feature = "polars-csv-provider")]
pub fn try_run_polars_csv_worker_from_args() -> bool {
    data::csv_polars::try_run_worker_from_args()
}

#[cfg(not(feature = "polars-csv-provider"))]
pub fn try_run_polars_csv_worker_from_args() -> bool {
    false
}

pub fn try_run_sql_worker_from_args() -> Option<i32> {
    query::try_run_sql_worker_from_args()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(commands::AppState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let state = app.state::<commands::AppState>();
            state.initialize_query_temp(app.handle())?;
            if let Some(request) = platform::startup_request(state.next_request_id("startup")) {
                state.enqueue_open(request);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<commands::AppState>();
                if state.notebooks.is_dirty()
                    && !state
                        .notebooks
                        .allow_close
                        .swap(false, std::sync::atomic::Ordering::AcqRel)
                {
                    api.prevent_close();
                    let _ = window.emit("notebook-close-requested", ());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            health_check,
            commands::notebook::notebook_choose_path,
            commands::notebook::notebook_begin_capture,
            commands::notebook::notebook_write,
            commands::notebook::notebook_release_capture,
            commands::notebook::notebook_open,
            commands::notebook::notebook_commit_open,
            commands::notebook::notebook_release_stage,
            commands::notebook::notebook_relink,
            commands::notebook::notebook_cancel,
            commands::notebook::notebook_progress,
            commands::notebook::notebook_set_dirty,
            commands::notebook::notebook_close_window,
            commands::notebook::notebook_take_pending_open,
            commands::notebook::notebook_export_html,
            commands::notebook::notebook_export_jupyter,
            commands::notebook::notebook_compute_card,
            commands::list_supported_formats,
            commands::get_settings,
            commands::chart::compute_chart,
            commands::chart::capture_chart_selection,
            commands::chart::read_chart_block_preview,
            commands::chart::cancel_chart,
            commands::chart::release_chart_block,
            commands::chart::retain_chart_sql_result,
            commands::chart::release_chart_sql_result,
            commands::chart_image::copy_chart_image,
            commands::chart_image::save_chart_image,
            commands::sql_workspace::describe_sql_tables,
            commands::sql_workspace::start_sql_query,
            commands::sql_workspace::get_sql_query_status,
            commands::sql_workspace::cancel_sql_query,
            commands::sql_workspace::read_sql_query_page,
            commands::sql_workspace::read_sql_query_cell,
            commands::sql_workspace::find_sql_result_boundary,
            commands::sql_workspace::release_sql_result,
            commands::sql_workspace::start_sql_copy,
            commands::sql_workspace::export_sql_result,
            commands::sql_workspace::start_sql_result_view,
            commands::sql_workspace::get_sql_result_view_status,
            commands::sql_workspace::cancel_sql_result_view,
            commands::sql_workspace::release_sql_result_view,
            commands::sql_workspace::find_sql_result_view_match,
            commands::update_settings,
            commands::execute_query,
            commands::get_query_status,
            commands::read_query_page,
            commands::start_copy,
            commands::get_copy_status,
            commands::cancel_copy,
            commands::get_copy_history,
            commands::list_distinct_values,
            commands::column_values::start_column_values,
            commands::column_values::get_column_values_status,
            commands::column_values::read_column_values_page,
            commands::column_values::cancel_column_values,
            commands::column_values::release_column_values,
            commands::column_values::start_column_values_copy,
            commands::cache_migration::choose_csv_cache_location,
            commands::cache_migration::start_csv_cache_migration,
            commands::cache_migration::get_csv_cache_migration_status,
            commands::cache_migration::cancel_csv_cache_migration,
            commands::cancel_query,
            commands::find_query_match,
            commands::find_data_boundary,
            commands::cancel_data_boundary_navigation,
            commands::get_query_temp_usage,
            commands::storage_folders::get_storage_locations,
            commands::storage_folders::open_storage_folder,
            commands::clear_query_temp,
            commands::clear_csv_cache,
            commands::select_data_file,
            commands::select_data_file_paths,
            commands::open_data_file,
            commands::open_data_paths,
            commands::take_pending_open_requests,
            commands::read_page,
            commands::read_cell_value,
            commands::configure_csv,
            commands::get_csv_profile,
            commands::preview_csv_profile,
            commands::validate_csv_profile,
            commands::get_csv_profile_validation_status,
            commands::cancel_csv_profile_validation,
            commands::apply_csv_profile,
            commands::prepare_csv_session,
            commands::get_csv_preparation_status,
            commands::cancel_csv_preparation,
            commands::get_data_file_status,
            commands::cancel_data_file_task,
            commands::close_data_file,
            commands::close_document,
            commands::cancel_open_request,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_check_reports_ok_and_the_package_version() {
        let response = health_check();

        assert_eq!(response.status, "ok");
        assert_eq!(response.app_version, env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn health_check_serializes_with_camel_case_fields() {
        let value = serde_json::to_value(health_check()).expect("health response must serialize");

        assert_eq!(value["status"], "ok");
        assert_eq!(value["appVersion"], env!("CARGO_PKG_VERSION"));
        assert!(value.get("app_version").is_none());
    }
}
