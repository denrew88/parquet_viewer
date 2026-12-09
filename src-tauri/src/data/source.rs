use std::{
    fmt::Debug,
    path::Path,
    sync::{atomic::AtomicBool, Arc},
};

use duckdb::Connection;

use crate::domain::{
    BoundarySearchRequest, BoundarySearchResult, ColumnSchema, CsvColumnValidation,
    CsvParsingProfile, CsvProfilePreview, DataError, DataPage, FileSummary, FormatDescriptor,
    HeaderMode,
};

#[derive(Debug, Clone)]
pub struct QuerySourceSpec {
    pub path: std::path::PathBuf,
    pub columns: Vec<ColumnSchema>,
    pub total_rows: Option<u64>,
    pub provider: Arc<dyn QueryInputProvider>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SqlInputColumn {
    pub source_index: usize,
    pub original_name: String,
    pub sql_type: String,
    pub nullable: bool,
    /// Trusted provider expression over a physical Parquet relation named p.
    pub expression: String,
    pub warning: Option<String>,
}

pub struct QueryExactValues {
    pub columns: Vec<String>,
    pub rows: Vec<Vec<crate::domain::DataValue>>,
}

#[derive(Debug, Clone)]
pub struct CsvQuerySpec {
    pub header_used: bool,
    pub profile: CsvParsingProfile,
}

pub type QueryPrepareProgress<'a> = dyn FnMut(u64) -> Result<(), DataError> + 'a;

pub struct QueryPrepareContext<'a> {
    pub connection: &'a Connection,
    pub source: &'a QuerySourceSpec,
    /// Stable handle used by reusable CSV preparation. Providers that do not
    /// scan a local source directly receive `None`.
    pub source_file: Option<&'a std::fs::File>,
    pub artifact_directory: &'a Path,
    pub cancel: &'a AtomicBool,
    pub progress: &'a mut QueryPrepareProgress<'a>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct QueryPreparationMetrics {
    /// Selected CSV artifact builder. Kept internal to backend diagnostics;
    /// frontend DTOs do not depend on provider implementation details.
    pub csv_preparation_provider: Option<&'static str>,
    /// Stable classifier reason when the Rust path is selected before any
    /// Polars work or partial artifact is started.
    pub csv_classifier_reason: Option<&'static str>,
    /// Bytes consumed by this provider's preparation reader. It is not a
    /// process-wide or source-lifetime I/O counter.
    pub source_read_bytes: u64,
    pub cache_output_bytes: u64,
    pub navigation_frontier_row: u64,
    pub state_bitmap_bytes: u64,
    pub peak_decoded_batch_bytes: u64,
    pub record_batches_accepted: u64,
    pub max_accepted_batch_rows: u64,
    pub adaptive_batch_growths: u64,
    pub adaptive_batch_shrinks: u64,
    pub parquet_close_budget_checks: u64,
    #[cfg(test)]
    pub profile_total_ns: u64,
    #[cfg(test)]
    pub profile_csv_read_ns: u64,
    #[cfg(test)]
    pub profile_convert_ns: u64,
    #[cfg(test)]
    pub profile_state_ns: u64,
    #[cfg(test)]
    pub profile_batch_append_ns: u64,
    #[cfg(test)]
    pub profile_batch_finish_ns: u64,
    #[cfg(test)]
    pub profile_parquet_write_ns: u64,
    #[cfg(test)]
    pub profile_parquet_close_ns: u64,
    #[cfg(test)]
    pub profile_parquet_sync_ns: u64,
    #[cfg(test)]
    pub profile_state_file_ns: u64,
    #[cfg(test)]
    pub profile_offset_file_ns: u64,
    #[cfg(test)]
    pub profile_duckdb_view_ns: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CsvPreparedPhysicalColumn {
    pub source_index: usize,
    pub field: String,
    pub physical_kind: String,
}

pub trait QueryInputProvider: Debug + Send + Sync {
    fn prepare(&self, context: QueryPrepareContext<'_>) -> Result<(), DataError>;

    fn sql_input_columns(
        &self,
        source: &QuerySourceSpec,
    ) -> Result<Vec<SqlInputColumn>, DataError> {
        Ok(source
            .columns
            .iter()
            .enumerate()
            .map(|(index, column)| SqlInputColumn {
                source_index: index,
                original_name: column.name.clone(),
                sql_type: column.logical_type.clone(),
                nullable: column.nullable,
                expression: format!(
                    "p.{}",
                    query_quote_identifier(&format!("__sql_pos_{index}"))
                ),
                warning: column.logical_type.starts_with("Duration").then(|| {
                    format!(
                        "{}: SQL exposes duration as BIGINT in its original {} unit, not INTERVAL.",
                        column.name, column.logical_type
                    )
                }),
            })
            .collect())
    }

    fn sql_name_mode_issue(&self, source: &QuerySourceSpec) -> Option<String> {
        let mut names = std::collections::HashSet::new();
        for column in &source.columns {
            if crate::domain::sql_text_is_blank(&column.name) {
                return Some("An original column name is blank.".to_owned());
            }
            if !names.insert(column.name.to_ascii_lowercase()) {
                return Some(format!("Duplicate original column name: {}", column.name));
            }
        }
        None
    }

    /// Whether the visible columns in `dv_source` retain their native logical
    /// types. CSV deliberately stores converted display values as VARCHAR and
    /// therefore still needs typed casts in predicates and ordering.
    fn native_query_types(&self) -> bool {
        false
    }

    /// Stable identity for a session-owned reusable query artifact. Providers
    /// returning `None` always use the direct prepare path.
    fn reusable_source_identity(&self) -> Option<String> {
        None
    }

    /// Resolved physical value columns for a prepared CSV artifact. This is
    /// deliberately structured so cache validation never reparses an opaque
    /// identity string or guesses an Auto target from a Parquet primitive.
    fn csv_prepared_physical_columns(&self) -> Vec<CsvPreparedPhysicalColumn> {
        Vec::new()
    }

    fn csv_source_column_count(&self) -> Option<usize> {
        None
    }

    /// Extra read-only database path required by a reusable provider wrapper.
    fn prepared_artifact_path(&self) -> Option<&Path> {
        None
    }

    /// Restores source-specific display formatting after a reusable artifact
    /// returns the canonical value used by predicates and ordering. The
    /// default is intentionally an identity transform for non-CSV sources.
    fn format_prepared_display(&self, _column_index: usize, normalized: &str) -> String {
        normalized.to_owned()
    }

    /// Builds the compatibility view exposed to the query engine for a
    /// prepared Parquet artifact. Providers may keep a compact physical
    /// layout while preserving the stable `dv_source` SQL contract.
    fn prepared_view_sql(&self, parquet_literal: &str) -> String {
        format!("SELECT * FROM read_parquet({parquet_literal})")
    }

    /// Source-order navigation accelerated by a provider-owned state index.
    /// Returning `None` delegates to the generic bounded page reader.
    fn source_boundary(
        &self,
        _request: &BoundarySearchRequest,
        _cancel: &AtomicBool,
    ) -> Result<Option<BoundarySearchResult>, DataError> {
        Ok(None)
    }

    fn preparation_metrics(&self) -> QueryPreparationMetrics {
        QueryPreparationMetrics::default()
    }

    /// Restores provider-owned background metadata work when preparation could
    /// not start (for example, temp lease allocation failed).
    fn preparation_aborted(&self) {}

    fn restore_prepared_state(
        &self,
        _states_path: &Path,
        _rows: u64,
        _columns: usize,
    ) -> Result<(), DataError> {
        Err(DataError::query_failed(
            "The query source cannot restore a persistent preparation state.",
        ))
    }

    fn sparse_query_values(
        &self,
        _row_ids: &[u64],
        _columns: &[String],
    ) -> Result<QueryExactValues, DataError> {
        Err(DataError::query_failed(
            "The query source does not support sparse projected reads.",
        ))
    }

    fn occupancy_states(&self, row_ids: &[u64], column: &str) -> Result<Vec<bool>, DataError> {
        let values = self.sparse_query_values(row_ids, &[column.to_owned()])?;
        if values.rows.len() != row_ids.len() || values.rows.iter().any(|row| row.len() != 1) {
            return Err(DataError::query_failed(
                "A source occupancy read returned a mismatched shape.",
            ));
        }
        Ok(values
            .rows
            .into_iter()
            .map(|row| {
                matches!(
                    row[0].state,
                    crate::domain::DataValueState::Valid | crate::domain::DataValueState::Invalid
                )
            })
            .collect())
    }

    /// Returns a source-wide occupancy invariant when metadata can prove that
    /// every value in a column is either occupied (`true`) or empty (`false`).
    /// A filtered/sorted query preserves that invariant, so boundary navigation
    /// can jump to the result edge without reading every source row.
    fn uniform_occupancy(&self, _column: &str) -> Option<bool> {
        None
    }

    fn copy_query_values(
        &self,
        row_ids: &[u64],
        columns: &[String],
    ) -> Result<QueryExactValues, DataError> {
        self.sparse_query_values(row_ids, columns)
    }

    /// Reads a contiguous source-row range without materialising an `IN (...)`
    /// identity list. Providers with an indexed, reusable artifact can override
    /// this for page and source-order copy workloads.
    fn contiguous_query_values(
        &self,
        _offset: u64,
        _limit: usize,
        _columns: &[String],
    ) -> Result<Option<QueryExactValues>, DataError> {
        Ok(None)
    }
}

pub(crate) fn query_quote_identifier(value: &str) -> String {
    format!("\"{}\"", value.replace('"', "\"\""))
}

pub(crate) fn query_quote_literal(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

pub(crate) fn query_raw_name(index: usize) -> String {
    query_quote_identifier(&format!("__dv_raw_{index}"))
}

pub(crate) fn query_invalid_name(index: usize) -> String {
    query_quote_identifier(&format!("__dv_invalid_{index}"))
}

pub type CsvValidationProgress<'a> = dyn FnMut(u64, Option<u64>, &[CsvColumnValidation]) + 'a;

pub trait CsvHeaderConfigurable: Send + Sync {
    fn prepare_header(&self, mode: HeaderMode)
        -> Result<Option<Box<dyn TabularSource>>, DataError>;
}

pub trait CsvProfileConfigurable: Send + Sync {
    fn active_profile(&self) -> CsvParsingProfile;

    fn preview_profile(
        &self,
        profile: &CsvParsingProfile,
        generation: u64,
        cancel: &AtomicBool,
    ) -> Result<CsvProfilePreview, DataError>;

    fn validate_profile(
        &self,
        profile: &CsvParsingProfile,
        cancel: &AtomicBool,
        progress: &mut CsvValidationProgress<'_>,
    ) -> Result<Vec<CsvColumnValidation>, DataError>;

    fn prepare_profile(
        &self,
        profile: &CsvParsingProfile,
    ) -> Result<Box<dyn TabularSource>, DataError>;

    /// Notebook restoration validates the saved settings immediately. Deferred
    /// conversion policies validate each value on read; Fail requires a
    /// cancellable forward scan before the staged source can be published.
    fn prepare_notebook_profile(
        &self,
        profile: &CsvParsingProfile,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(u64, u64) -> Result<(), DataError>,
    ) -> Result<Box<dyn TabularSource>, DataError>;
}

pub trait TabularSource: Debug + Send + Sync {
    fn descriptor(&self) -> &'static FormatDescriptor;

    fn summary(&self) -> FileSummary;

    fn read_page_projected(
        &self,
        offset: u64,
        limit: usize,
        columns: Option<&[String]>,
    ) -> Result<DataPage, DataError>;

    fn read_copy_projected(
        &self,
        _offset: u64,
        _limit: usize,
        _columns: &[String],
    ) -> Result<DataPage, DataError> {
        Err(DataError::invalid_request(
            "This source does not support bulk projected copy reads.",
        ))
    }

    fn read_cell_value(
        &self,
        row: u64,
        column: &str,
    ) -> Result<crate::domain::DataValue, DataError> {
        let columns = [column.to_owned()];
        let page = self.read_page_projected(row, 1, Some(&columns))?;
        page.rows
            .into_iter()
            .next()
            .and_then(|mut values| values.pop())
            .ok_or_else(|| {
                DataError::invalid_request("The requested cell is outside the data table.")
            })
    }

    fn find_boundary(
        &self,
        request: &BoundarySearchRequest,
        cancel: &AtomicBool,
    ) -> Result<BoundarySearchResult, DataError> {
        let summary = self.summary();
        super::boundary::find_boundary(
            &summary.columns,
            summary.row_count,
            request,
            cancel,
            |offset, limit, columns| self.read_page_projected(offset, limit, Some(columns)),
        )
    }

    fn query_source_spec(&self) -> Result<QuerySourceSpec, DataError> {
        Err(DataError::invalid_request(
            "This tabular source does not support query execution.",
        ))
    }

    fn cancel_task(&self, _generation: u64) -> Result<FileSummary, DataError> {
        Err(DataError::invalid_request(format!(
            "{} files do not have a cancellable background task.",
            self.descriptor().display_name
        )))
    }

    fn csv_header_configurable(&self) -> Option<&dyn CsvHeaderConfigurable> {
        None
    }

    fn csv_profile_configurable(&self) -> Option<&dyn CsvProfileConfigurable> {
        None
    }
}

pub trait FormatHandler: Debug + Send + Sync {
    fn descriptor(&self) -> &'static FormatDescriptor;

    fn open(&self, path: &Path) -> Result<Box<dyn TabularSource>, DataError>;
}

#[derive(Debug)]
pub struct DataSource {
    inner: Box<dyn TabularSource>,
    notebook_owner: Option<Arc<crate::storage::QueryTempLease>>,
    notebook_header_mode: Option<HeaderMode>,
}

impl DataSource {
    pub(crate) fn from_source(source: Box<dyn TabularSource>) -> Self {
        Self {
            inner: source,
            notebook_owner: None,
            notebook_header_mode: None,
        }
    }

    pub(crate) fn with_notebook_owner(
        mut self,
        owner: Arc<crate::storage::QueryTempLease>,
    ) -> Self {
        self.notebook_owner = Some(owner);
        self
    }

    pub(crate) fn with_notebook_header_mode(mut self, mode: HeaderMode) -> Self {
        self.notebook_header_mode = Some(mode);
        self
    }

    pub fn open(path: impl AsRef<Path>) -> Result<Self, DataError> {
        super::registry::builtin_format_registry().open(path.as_ref())
    }

    pub fn summary(&self) -> FileSummary {
        let mut summary = self.inner.summary();
        if let (Some(mode), Some(metadata)) =
            (self.notebook_header_mode, summary.csv_metadata.as_mut())
        {
            metadata.header_mode = mode;
        }
        summary
    }

    pub fn read_page_projected(
        &self,
        offset: u64,
        limit: usize,
        columns: Option<&[String]>,
    ) -> Result<DataPage, DataError> {
        self.inner.read_page_projected(offset, limit, columns)
    }

    pub(crate) fn read_copy_projected(
        &self,
        offset: u64,
        limit: usize,
        columns: &[String],
    ) -> Result<DataPage, DataError> {
        self.inner.read_copy_projected(offset, limit, columns)
    }

    pub fn read_cell_value(
        &self,
        row: u64,
        column: &str,
    ) -> Result<crate::domain::DataValue, DataError> {
        self.inner.read_cell_value(row, column)
    }

    pub fn query_source_spec(&self) -> Result<QuerySourceSpec, DataError> {
        self.inner.query_source_spec()
    }

    pub fn find_boundary(
        &self,
        request: &BoundarySearchRequest,
        cancel: &AtomicBool,
    ) -> Result<BoundarySearchResult, DataError> {
        self.inner.find_boundary(request, cancel)
    }

    pub fn cancel_task(&self, generation: u64) -> Result<FileSummary, DataError> {
        self.inner.cancel_task(generation)
    }

    #[cfg(test)]
    pub fn configure_csv(&mut self, mode: HeaderMode) -> Result<FileSummary, DataError> {
        if let Some(replacement) = self.prepare_configured_csv(mode)? {
            *self = replacement;
        }
        Ok(self.summary())
    }

    pub fn prepare_configured_csv(&self, mode: HeaderMode) -> Result<Option<Self>, DataError> {
        let configurable = self.inner.csv_header_configurable().ok_or_else(|| {
            DataError::invalid_request("Header mode can only be configured for CSV files.")
        })?;
        configurable.prepare_header(mode).map(|source| {
            source.map(|source| Self {
                inner: source,
                notebook_owner: self.notebook_owner.clone(),
                notebook_header_mode: None,
            })
        })
    }

    fn csv_profile_configurable(&self) -> Result<&dyn CsvProfileConfigurable, DataError> {
        self.inner.csv_profile_configurable().ok_or_else(|| {
            DataError::invalid_request("CSV parsing profiles are only available for CSV files.")
        })
    }

    pub fn active_csv_profile(&self) -> Result<CsvParsingProfile, DataError> {
        Ok(self.csv_profile_configurable()?.active_profile())
    }

    pub fn preview_csv_profile(
        &self,
        profile: &CsvParsingProfile,
        generation: u64,
        cancel: &AtomicBool,
    ) -> Result<CsvProfilePreview, DataError> {
        self.csv_profile_configurable()?
            .preview_profile(profile, generation, cancel)
    }

    pub fn validate_csv_profile(
        &self,
        profile: &CsvParsingProfile,
        cancel: &AtomicBool,
        progress: &mut CsvValidationProgress<'_>,
    ) -> Result<Vec<CsvColumnValidation>, DataError> {
        self.csv_profile_configurable()?
            .validate_profile(profile, cancel, progress)
    }

    pub fn prepare_csv_profile(&self, profile: &CsvParsingProfile) -> Result<Self, DataError> {
        self.csv_profile_configurable()?
            .prepare_profile(profile)
            .map(|source| Self {
                inner: source,
                notebook_owner: self.notebook_owner.clone(),
                notebook_header_mode: self.notebook_header_mode,
            })
    }

    pub(crate) fn prepare_notebook_csv_profile(
        &self,
        profile: &CsvParsingProfile,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(u64, u64) -> Result<(), DataError>,
    ) -> Result<Self, DataError> {
        self.csv_profile_configurable()?
            .prepare_notebook_profile(profile, cancel, progress)
            .map(|source| Self {
                inner: source,
                notebook_owner: self.notebook_owner.clone(),
                notebook_header_mode: self.notebook_header_mode,
            })
    }
}
