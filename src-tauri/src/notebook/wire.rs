use super::{
    model::{Source, Workspace},
    transaction::TargetFingerprint,
};
use crate::domain::{DataPage, FileSummary, SqlStatus, SqlTableDescriptor};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RuntimeMap {
    pub sources: Vec<FileRuntime>,
    pub results: Vec<ResultRuntime>,
    pub blocks: Vec<BlockRuntime>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileRuntime {
    pub source_id: String,
    pub document_id: String,
    pub session_id: String,
    pub column_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub query_id: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExecutionSourceRuntime {
    pub source_id: String,
    pub document_id: String,
    pub session_id: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResultRuntime {
    pub result_id: String,
    pub run_id: String,
    pub runtime_result_id: String,
    pub column_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub execution_sources: Vec<ExecutionSourceRuntime>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BlockRuntime {
    pub block_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runtime_block_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_selection: Option<FileSelectionRuntime>,
    pub column_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub execution_sources: Vec<ExecutionSourceRuntime>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileSelectionRuntime {
    pub source_id: String,
    pub selection: crate::domain::CopySelectionSnapshot,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveOptions {
    pub include_source_ids: Vec<String>,
    pub include_last_results: bool,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CaptureRequest {
    pub operation_id: String,
    pub revision: u64,
    pub workspace: Workspace,
    pub runtime: RuntimeMap,
    pub options: SaveOptions,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureResponse {
    pub capture_id: String,
    pub revision: u64,
    pub estimated_bytes: String,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WriteTarget {
    pub path: String,
    pub expected: Option<TargetFingerprint>,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WriteRequest {
    pub operation_id: String,
    pub capture_id: String,
    pub target: WriteTarget,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedTarget {
    pub path: String,
    pub fingerprint: TargetFingerprint,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveResponse {
    pub revision: u64,
    pub workspace: Workspace,
    pub target: SavedTarget,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub operation_id: String,
    pub state: String,
    pub stage: String,
    pub completed_bytes: String,
    pub total_bytes: Option<String>,
    pub message: String,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub source_id: Option<String>,
    pub owner_id: Option<String>,
    pub code: String,
    pub message: String,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedSource {
    pub source_id: String,
    pub state: String,
    pub summary: Option<FileSummary>,
    pub page: Option<DataPage>,
    pub table: Option<SqlTableDescriptor>,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedResult {
    pub result_id: String,
    pub status: SqlStatus,
    pub summary: FileSummary,
    pub page: DataPage,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenResponse {
    pub stage_id: String,
    pub workspace: Workspace,
    pub runtime: RuntimeMap,
    pub sources: Vec<OpenedSource>,
    pub results: Vec<OpenedResult>,
    pub diagnostics: Vec<Diagnostic>,
    pub target: SavedTarget,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RelinkRequest {
    pub operation_id: String,
    pub stage_id: String,
    pub source_id: String,
    pub path: String,
    pub accept_content_change: bool,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelinkResponse {
    pub source: Source,
    pub runtime: Option<FileRuntime>,
    pub opened: OpenedSource,
    pub diagnostics: Vec<Diagnostic>,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct JupyterRequest {
    pub operation_id: String,
    pub workspace: Workspace,
    pub runtime: RuntimeMap,
    pub cards: serde_json::Value,
    pub options: serde_json::Value,
    pub capture_id: Option<String>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedCard {
    pub data: crate::query::chart::ChartData,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overview_data: Option<crate::query::chart::ChartData>,
}
