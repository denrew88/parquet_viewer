//! Native, bounded notebook snapshots. Physical keys are independent of labels.
use crate::{
    copy::CopyRowReader,
    domain::{DataError, DataPage, DataValue},
};
use arrow_array::{Array, ArrayRef, RecordBatch};
use arrow_schema::{DataType, Field, Schema};
use parquet::{
    arrow::{
        arrow_reader::{ParquetRecordBatchReaderBuilder, RowSelection},
        ArrowWriter, ProjectionMask,
    },
    basic::Compression,
    file::properties::WriterProperties,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File, OpenOptions},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, MutexGuard, TryLockError,
    },
};

pub(crate) const MAX_BATCH_BYTES: usize = 8 * 1024 * 1024;
pub(crate) const BATCH_ROWS: usize = 32768;
const COLUMNS_KEY: &str = "data-viewer.notebook.columns.v1";
const SIDECARS_KEY: &str = "data-viewer.notebook.cell-sidecars.v1";

// parquet's File ChunkReader uses try_clone + seek. Clones share an OS cursor;
// hold this lock throughout each decoder, including across notebook_source().
fn cursor_lock<'a>(
    cursor: &'a Mutex<()>,
    cancel: &AtomicBool,
) -> Result<MutexGuard<'a, ()>, DataError> {
    loop {
        check(cancel)?;
        match cursor.try_lock() {
            Ok(guard) => return Ok(guard),
            Err(TryLockError::Poisoned(_)) => {
                return Err(invalid("Notebook file reader is unavailable."))
            }
            Err(TryLockError::WouldBlock) => {
                std::thread::sleep(std::time::Duration::from_millis(10))
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct SnapshotColumn {
    pub id: String,
    pub name: String,
    pub logical_type: String,
    pub nullable: bool,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SnapshotInfo {
    pub rows: u64,
    pub bytes: u64,
    pub columns: Vec<SnapshotColumn>,
}
pub(crate) type BatchVisitor<'a> = dyn FnMut(RecordBatch) -> Result<(), DataError> + 'a;
pub(crate) type SnapshotProgress<'a> = dyn FnMut(u64) -> Result<(), DataError> + 'a;

pub(crate) trait NotebookBatchSource: Send + Sync {
    fn execution_sources(&self) -> &[crate::query::NotebookExecutionSource] {
        &[]
    }
    fn direct_chart_reader(&self, _column_ids: &[String]) -> Option<Arc<dyn CopyRowReader>> {
        None
    }
    fn schema(&self) -> Arc<Schema>;
    fn row_count(&self) -> u64;
    fn visit(&self, cancel: &AtomicBool, visit: &mut BatchVisitor<'_>) -> Result<(), DataError>;
    fn visit_range(
        &self,
        range: (u64, u64),
        cancel: &AtomicBool,
        visit: &mut BatchVisitor<'_>,
    ) -> Result<(), DataError> {
        let mut seen = 0u64;
        self.visit(cancel, &mut |batch| {
            let end = seen + batch.num_rows() as u64;
            if seen < range.1 && end > range.0 {
                let from = range.0.saturating_sub(seen) as usize;
                let until = range.1.min(end).saturating_sub(seen) as usize;
                visit(batch.slice(from, until - from))?;
            }
            seen = end;
            Ok(())
        })
    }
}

pub(crate) fn check(cancel: &AtomicBool) -> Result<(), DataError> {
    if cancel.load(Ordering::Acquire) {
        Err(DataError::task_cancelled())
    } else {
        Ok(())
    }
}
fn invalid(message: impl Into<String>) -> DataError {
    DataError::invalid_request(message)
}
fn failed(message: impl Into<String>) -> DataError {
    DataError::query_failed(message)
}
fn io(path: &Path, error: impl std::fmt::Display) -> DataError {
    DataError::io(path, error)
}

pub(crate) fn validate_columns(columns: &[SnapshotColumn]) -> Result<(), DataError> {
    if columns.is_empty() || columns.len() > 4096 {
        return Err(invalid("Notebook snapshots require 1..4096 columns."));
    }
    let mut ids = HashSet::new();
    let mut bytes = 0usize;
    for column in columns {
        bytes =
            bytes.saturating_add(column.id.len() + column.name.len() + column.logical_type.len());
        if column.id.is_empty()
            || column.id.len() > 128
            || column.id.contains('\0')
            || column.name.len() > 16384
            || column.name.contains('\0')
            || column.logical_type.is_empty()
            || column.logical_type.len() > 16384
            || !ids.insert(column.id.as_str())
            || bytes > 2 * 1024 * 1024
        {
            return Err(invalid(
                "Notebook snapshot columns contain invalid identities or exceed their bounds.",
            ));
        }
    }
    Ok(())
}
/// Choose a large native batch using footer uncompressed bytes plus Arrow
/// offset/validity overhead. Actual decoded arrays still have a hard check.
pub(crate) fn adaptive_batch_rows(builder: &ParquetRecordBatchReaderBuilder<File>) -> usize {
    // Dictionary encoding may make total_byte_size tiny while Arrow expands
    // every repeated string. SizeStatistics records the unencoded bytes; use
    // the widest row group rather than averaging narrow and wide groups.
    let per_row = builder
        .metadata()
        .row_groups()
        .iter()
        .map(|group| {
            let bytes = group
                .columns()
                .iter()
                .map(|column| {
                    column
                        .uncompressed_size()
                        .max(0)
                        .max(column.unencoded_byte_array_data_bytes().unwrap_or(0))
                        as u64
                })
                .fold(0u64, u64::saturating_add);
            bytes.div_ceil(group.num_rows().max(1) as u64)
        })
        .max()
        .unwrap_or(0)
        .saturating_mul(3)
        .saturating_add((builder.schema().fields().len() as u64).saturating_mul(24))
        .max(32);
    ((MAX_BATCH_BYTES as u64 / per_row).clamp(1, 262144)) as usize
}

/// Snapshot writes are new staging files. The archive owner handles target commit.
pub(crate) fn write_parquet(
    source: &dyn NotebookBatchSource,
    path: &Path,
    projection: &[usize],
    columns: &[SnapshotColumn],
    range: Option<(u64, u64)>,
    cancel: &AtomicBool,
    progress: &mut SnapshotProgress<'_>,
) -> Result<SnapshotInfo, DataError> {
    check(cancel)?;
    validate_columns(columns)?;
    let stored = source.schema();
    if projection.len() != columns.len()
        || projection.iter().any(|i| *i >= stored.fields().len())
        || projection.iter().collect::<HashSet<_>>().len() != projection.len()
    {
        return Err(invalid("Notebook snapshot projection is invalid."));
    }
    let (start, end) = range.unwrap_or((0, source.row_count()));
    if start > end || end > source.row_count() {
        return Err(invalid(
            "Notebook snapshot range is outside its captured data.",
        ));
    }
    let sidecars = stored
        .metadata()
        .get(SIDECARS_KEY)
        .is_some_and(|s| s == "true");
    for (column, index) in columns.iter().zip(projection) {
        if !logical_type_matches(stored.field(*index).data_type(), &column.logical_type) {
            return Err(invalid(
                "Notebook snapshot declared type differs from its native data.",
            ));
        }
    }
    let mut fields = Vec::with_capacity(columns.len() * if sidecars { 2 } else { 1 });
    for (ordinal, index) in projection.iter().enumerate() {
        fields.push(
            stored
                .field(*index)
                .clone()
                .with_name(format!("c{ordinal}")),
        );
    }
    if sidecars {
        for ordinal in 0..columns.len() {
            fields.push(Field::new(
                format!("_dvnb_cell_{ordinal}"),
                DataType::Utf8,
                false,
            ));
        }
    }
    let mut metadata = stored.metadata().clone();
    metadata.insert(
        COLUMNS_KEY.to_owned(),
        serde_json::to_string(columns).map_err(|e| failed(e.to_string()))?,
    );
    let schema = Arc::new(Schema::new_with_metadata(fields, metadata));
    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| io(path, e))?;
    let result = (|| {
        let properties = WriterProperties::builder()
            .set_compression(Compression::SNAPPY)
            .set_max_row_group_row_count(Some(BATCH_ROWS))
            .build();
        let mut writer = ArrowWriter::try_new(file, Arc::clone(&schema), Some(properties))
            .map_err(|e| failed(e.to_string()))?;
        let mut seen = 0u64;
        let mut written = 0u64;
        source.visit_range((start, end), cancel, &mut |batch| {
            check(cancel)?;
            let batch_end = seen
                .checked_add(batch.num_rows() as u64)
                .ok_or_else(|| invalid("Notebook row count overflow."))?;
            {
                let mut arrays = projection
                    .iter()
                    .map(|i| Arc::clone(batch.column(*i)))
                    .collect::<Vec<_>>();
                if sidecars {
                    for index in projection {
                        let sidecar = batch
                            .schema()
                            .index_of(&format!("_dvnb_cell_{index}"))
                            .map_err(|_| invalid("Notebook cell state sidecar is missing."))?;
                        arrays.push(Arc::clone(batch.column(sidecar)));
                    }
                }
                let output = RecordBatch::try_new(Arc::clone(&schema), arrays)
                    .map_err(|e| failed(e.to_string()))?;
                if output.get_array_memory_size() > MAX_BATCH_BYTES {
                    return Err(invalid(
                        "A notebook snapshot batch exceeds 8 MiB. Select fewer or smaller columns.",
                    ));
                }
                writer.write(&output).map_err(|e| failed(e.to_string()))?;
                written += output.num_rows() as u64;
                progress(written)?;
            }
            seen = batch_end;
            Ok(())
        })?;
        check(cancel)?;
        if seen != end - start || written != end - start {
            return Err(invalid(
                "Notebook snapshot ended before its captured rows were written.",
            ));
        }
        writer.close().map_err(|e| failed(e.to_string()))?;
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .open(path)
            .map_err(|e| io(path, e))?;
        file.sync_all().map_err(|e| io(path, e))?;
        check(cancel)?;
        Ok(SnapshotInfo {
            rows: written,
            bytes: file.metadata().map_err(|e| io(path, e))?.len(),
            columns: columns.to_vec(),
        })
    })();
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result
}

/// Bounded immutable disk-backed data. The supplied owner pins managed staging.
pub(crate) struct SnapshotFile {
    path: PathBuf,
    file: File,
    cursor: Arc<Mutex<()>>,
    schema: Arc<Schema>,
    rows: u64,
    columns: Vec<SnapshotColumn>,
    _owner: Option<Arc<dyn std::any::Any + Send + Sync>>,
}
impl SnapshotFile {
    #[cfg(test)]
    pub(crate) fn open(
        path: &Path,
        expected_columns: &[SnapshotColumn],
        expected_rows: u64,
        owner: Option<Arc<dyn std::any::Any + Send + Sync>>,
    ) -> Result<Self, DataError> {
        Self::open_checked(
            path,
            expected_columns,
            expected_rows,
            owner,
            &AtomicBool::new(false),
        )
    }
    pub(crate) fn open_checked(
        path: &Path,
        expected_columns: &[SnapshotColumn],
        expected_rows: u64,
        owner: Option<Arc<dyn std::any::Any + Send + Sync>>,
        cancel: &AtomicBool,
    ) -> Result<Self, DataError> {
        crate::notebook::parquet_guard::validate(path, cancel)?;
        validate_columns(expected_columns)?;
        let meta = fs::symlink_metadata(path).map_err(|e| io(path, e))?;
        if !meta.is_file() || meta.file_type().is_symlink() {
            return Err(invalid("Notebook snapshot must be a regular file."));
        }
        let file = File::open(path).map_err(|e| io(path, e))?;
        let builder =
            ParquetRecordBatchReaderBuilder::try_new(file.try_clone().map_err(|e| io(path, e))?)
                .map_err(|e| failed(format!("Notebook snapshot is invalid: {e}")))?;
        let rows = u64::try_from(builder.metadata().file_metadata().num_rows())
            .map_err(|_| invalid("Notebook snapshot has a negative row count."))?;
        if rows != expected_rows {
            return Err(invalid(
                "Notebook snapshot row count differs from its manifest.",
            ));
        }
        let schema = Arc::clone(builder.schema());
        let encoded = schema
            .metadata()
            .get(COLUMNS_KEY)
            .ok_or_else(|| invalid("Notebook snapshot column metadata is missing."))?;
        if encoded.len() > 2 * 1024 * 1024 {
            return Err(invalid("Notebook snapshot schema metadata exceeds 2 MiB."));
        }
        let columns: Vec<SnapshotColumn> = serde_json::from_str(encoded)
            .map_err(|e| invalid(format!("Notebook snapshot columns are invalid: {e}")))?;
        if columns != expected_columns {
            return Err(invalid(
                "Notebook snapshot column metadata differs from its manifest.",
            ));
        }
        let sidecars = schema
            .metadata()
            .get(SIDECARS_KEY)
            .is_some_and(|s| s == "true");
        let expected_fields = columns.len() * if sidecars { 2 } else { 1 };
        if schema.fields().len() != expected_fields {
            return Err(invalid("Notebook snapshot contains unexpected columns."));
        }
        for (index, column) in columns.iter().enumerate() {
            let field = schema.field(index);
            if field.name() != &format!("c{index}")
                || (!sidecars && !column.nullable && field.is_nullable())
                || !logical_type_matches(field.data_type(), &column.logical_type)
                || (sidecars
                    && (schema.field(columns.len() + index).name()
                        != &format!("_dvnb_cell_{index}")
                        || schema.field(columns.len() + index).data_type() != &DataType::Utf8))
            {
                return Err(invalid("Notebook snapshot physical schema is invalid."));
            }
        }
        Ok(Self {
            path: path.to_owned(),
            file,
            cursor: Arc::new(Mutex::new(())),
            schema,
            rows,
            columns,
            _owner: owner,
        })
    }
    pub(crate) fn has_sidecars(&self) -> bool {
        self.schema
            .metadata()
            .get(SIDECARS_KEY)
            .is_some_and(|s| s == "true")
    }
    fn builder(&self) -> Result<ParquetRecordBatchReaderBuilder<File>, DataError> {
        ParquetRecordBatchReaderBuilder::try_new(
            self.file.try_clone().map_err(|e| io(&self.path, e))?,
        )
        .map_err(|e| failed(e.to_string()))
    }
}
impl NotebookBatchSource for SnapshotFile {
    fn schema(&self) -> Arc<Schema> {
        Arc::clone(&self.schema)
    }
    fn row_count(&self) -> u64 {
        self.rows
    }
    fn visit(&self, cancel: &AtomicBool, visit: &mut BatchVisitor<'_>) -> Result<(), DataError> {
        self.visit_range((0, self.rows), cancel, visit)
    }
    fn visit_range(
        &self,
        range: (u64, u64),
        cancel: &AtomicBool,
        visit: &mut BatchVisitor<'_>,
    ) -> Result<(), DataError> {
        if range.0 > range.1 || range.1 > self.rows {
            return Err(invalid("Notebook snapshot range is invalid."));
        }
        let _cursor = cursor_lock(&self.cursor, cancel)?;
        let builder = self.builder()?;
        let batch_rows = adaptive_batch_rows(&builder);
        let selection = RowSelection::from_consecutive_ranges(
            std::iter::once(range.0 as usize..range.1 as usize),
            self.rows as usize,
        );
        let reader = builder
            .with_row_selection(selection)
            .with_batch_size(batch_rows)
            .build()
            .map_err(|e| failed(e.to_string()))?;
        let mut rows = 0u64;
        for batch in reader {
            check(cancel)?;
            let batch = batch.map_err(|e| failed(e.to_string()))?;
            if batch.get_array_memory_size() > MAX_BATCH_BYTES {
                return Err(invalid("Notebook snapshot decoded batch exceeds 8 MiB."));
            }
            if self.has_sidecars() {
                for index in 0..self.columns.len() {
                    let encoded = batch
                        .column(self.columns.len() + index)
                        .as_any()
                        .downcast_ref::<arrow_array::StringArray>()
                        .ok_or_else(|| invalid("Notebook cell state has an invalid type."))?;
                    let values = (0..batch.num_rows())
                        .map(|row| {
                            if encoded.is_null(row) {
                                return Err(invalid("Notebook cell state is null."));
                            }
                            parse_cell(encoded.value(row))
                        })
                        .collect::<Result<Vec<_>, _>>()?;
                    let reconstructed =
                        values_array(batch.column(index).data_type(), values.iter())?;
                    if reconstructed.as_ref() != batch.column(index).as_ref() {
                        return Err(invalid(
                            "Notebook typed values differ from their selected-cell state.",
                        ));
                    }
                }
            }
            rows += batch.num_rows() as u64;
            visit(batch)?;
        }
        check(cancel)?;
        if rows != range.1 - range.0 {
            return Err(invalid("Notebook snapshot ended unexpectedly."));
        }
        Ok(())
    }
}
impl CopyRowReader for SnapshotFile {
    fn notebook_source(&self) -> Option<Arc<dyn NotebookBatchSource>> {
        Some(Arc::new(Self {
            path: self.path.clone(),
            file: self.file.try_clone().ok()?,
            cursor: Arc::clone(&self.cursor),
            schema: Arc::clone(&self.schema),
            rows: self.rows,
            columns: self.columns.clone(),
            _owner: self._owner.clone(),
        }))
    }
    fn column_headers(&self, columns: &[String]) -> Result<Vec<String>, DataError> {
        columns
            .iter()
            .map(|id| {
                self.columns
                    .iter()
                    .find(|c| c.id == *id)
                    .map(|c| c.name.clone())
                    .ok_or_else(|| invalid("Notebook selected column is unavailable."))
            })
            .collect()
    }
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
            || offset > self.rows
        {
            return Err(invalid("Notebook page request exceeds its bounds."));
        }
        let _cursor = cursor_lock(&self.cursor, &AtomicBool::new(false))?;
        let indices = columns
            .iter()
            .map(|id| {
                self.columns
                    .iter()
                    .position(|c| c.id == *id)
                    .ok_or_else(|| invalid("Notebook selected column is unavailable."))
            })
            .collect::<Result<Vec<_>, _>>()?;
        let end = offset.saturating_add(limit as u64).min(self.rows);
        let mut selected = indices.clone();
        if self.has_sidecars() {
            selected.extend(indices.iter().map(|i| i + self.columns.len()));
        }
        selected.sort_unstable();
        selected.dedup();
        let builder = self.builder()?;
        let batch_rows = adaptive_batch_rows(&builder).min(limit);
        let mask = ProjectionMask::roots(builder.parquet_schema(), selected.clone());
        let selection = RowSelection::from_consecutive_ranges(
            std::iter::once(offset as usize..end as usize),
            self.rows as usize,
        );
        let reader = builder
            .with_projection(mask)
            .with_row_selection(selection)
            .with_batch_size(batch_rows)
            .build()
            .map_err(|e| failed(e.to_string()))?;
        let mut rows = Vec::new();
        let mut bytes = 0usize;
        for batch in reader {
            let batch = batch.map_err(|e| failed(e.to_string()))?;
            if batch.get_array_memory_size() > MAX_BATCH_BYTES {
                return Err(invalid("Notebook page decoded batch exceeds 8 MiB."));
            }
            for row in 0..batch.num_rows() {
                let mut output = Vec::with_capacity(indices.len());
                for index in &indices {
                    let position = selected
                        .iter()
                        .position(|i| i == index)
                        .ok_or_else(|| invalid("Notebook projection is invalid."))?;
                    let value = if self.has_sidecars() {
                        let sidecar_pos = selected
                            .iter()
                            .position(|i| *i == index + self.columns.len())
                            .ok_or_else(|| invalid("Notebook cell state is missing."))?;
                        let array = batch
                            .column(sidecar_pos)
                            .as_any()
                            .downcast_ref::<arrow_array::StringArray>()
                            .ok_or_else(|| invalid("Notebook cell state has an invalid type."))?;
                        if array.is_null(row) {
                            return Err(invalid("Notebook cell state is null."));
                        }
                        parse_cell(array.value(row))?
                    } else {
                        super::value_format::full_value_at(batch.column(position).as_ref(), row)?
                    };
                    bytes = bytes.saturating_add(
                        serde_json::to_vec(&value)
                            .map_err(|e| failed(e.to_string()))?
                            .len(),
                    );
                    if bytes > MAX_BATCH_BYTES {
                        return Err(invalid(
                            "Notebook page exceeds 8 MiB. Select fewer columns.",
                        ));
                    }
                    output.push(value);
                }
                rows.push(output);
            }
        }
        Ok(DataPage {
            offset,
            limit,
            total_rows: Some(self.rows),
            has_more: end < self.rows,
            columns: columns.to_vec(),
            rows,
        })
    }
}

pub(crate) fn parse_cell(text: &str) -> Result<DataValue, DataError> {
    if text.len() > 1024 * 1024 {
        return Err(invalid("Notebook cell state exceeds 1 MiB."));
    }
    // All fields are required: absence of state/raw/time metadata is corruption,
    // not permission to infer it from a formatted display string.
    let object: serde_json::Value = serde_json::from_str(text)
        .map_err(|e| invalid(format!("Notebook cell state is invalid: {e}")))?;
    let map = object
        .as_object()
        .ok_or_else(|| invalid("Notebook cell state must be an object."))?;
    let keys = [
        "kind",
        "display",
        "state",
        "sourceDisplay",
        "unit",
        "timezone",
        "rawDisplay",
        "diagnostic",
    ];
    if map.len() != keys.len() || keys.iter().any(|k| !map.contains_key(*k)) {
        return Err(invalid(
            "Notebook cell state contains missing or unknown fields.",
        ));
    }
    let value: DataValue = serde_json::from_value(object)
        .map_err(|e| invalid(format!("Notebook cell state is invalid: {e}")))?;
    use crate::domain::{DataValueState, ValueKind};
    if (value.state == DataValueState::Null
        && (value.kind != ValueKind::Null || value.display.is_some()))
        || (value.state == DataValueState::Empty
            && (value.kind != ValueKind::String || value.display.as_deref() != Some("")))
        || (value.state == DataValueState::Invalid
            && (value.raw_display.is_none() || value.diagnostic.is_none()))
        || (value.state == DataValueState::Valid
            && (value.kind == ValueKind::Null || value.display.is_none()))
    {
        return Err(invalid("Notebook cell state is inconsistent."));
    }
    Ok(value)
}

pub(crate) struct MemorySnapshot {
    pub schema: Arc<Schema>,
    pub batches: Vec<RecordBatch>,
    pub rows: u64,
}

/// Projected rows from a pinned provider (CSV or a committed file-query index).
/// Only one bounded conversion batch is held; this is never a cell cache.
pub(crate) struct RowsNotebookSource {
    reader: Arc<dyn CopyRowReader>,
    runtime_columns: Vec<String>,
    columns: Vec<SnapshotColumn>,
    schema: Arc<Schema>,
    types: Vec<DataType>,
    rows: u64,
    batch_rows: usize,
}
impl RowsNotebookSource {
    pub(crate) fn capture(
        reader: Arc<dyn CopyRowReader>,
        runtime_columns: &[String],
        columns: &[SnapshotColumn],
        rows: u64,
        cancel: &AtomicBool,
    ) -> Result<Self, DataError> {
        check(cancel)?;
        validate_columns(columns)?;
        if columns.len() > 64 || columns.len() != runtime_columns.len() {
            return Err(invalid(
                "Notebook file projection requires 1..64 matching columns.",
            ));
        }
        let batch_rows = (MAX_BATCH_BYTES / (columns.len() * 512)).clamp(1, 32768);
        let mut types = columns
            .iter()
            .map(|c| resolve_type(&c.logical_type, std::iter::empty()))
            .collect::<Result<Vec<_>, _>>()?;
        let decimals = columns
            .iter()
            .enumerate()
            .filter_map(|(i, c)| {
                matches!(c.logical_type.as_str(), "Decimal" | "DECIMAL").then_some(i)
            })
            .collect::<Vec<_>>();
        if !decimals.is_empty() {
            let mut offset = 0;
            while offset < rows {
                check(cancel)?;
                let page = reader.read_rows(
                    offset,
                    batch_rows.min((rows - offset) as usize),
                    runtime_columns,
                )?;
                validate_row_page(&page, offset, runtime_columns, rows)?;
                for index in &decimals {
                    let resolved = resolve_type("Decimal", page.rows.iter().map(|r| &r[*index]))?;
                    if let (DataType::Decimal128(_, current), DataType::Decimal128(_, scale)) =
                        (&mut types[*index], resolved)
                    {
                        *current = (*current).max(scale);
                    }
                }
                offset += page.rows.len() as u64;
            }
        }
        let mut fields = types
            .iter()
            .enumerate()
            .map(|(i, t)| Field::new(format!("c{i}"), t.clone(), true))
            .collect::<Vec<_>>();
        fields.extend(
            (0..columns.len())
                .map(|i| Field::new(format!("_dvnb_cell_{i}"), DataType::Utf8, false)),
        );
        let schema = Arc::new(Schema::new_with_metadata(
            fields,
            HashMap::from([(SIDECARS_KEY.into(), "true".into())]),
        ));
        check(cancel)?;
        Ok(Self {
            reader,
            runtime_columns: runtime_columns.to_vec(),
            columns: columns.to_vec(),
            schema,
            types,
            rows,
            batch_rows,
        })
    }
}
impl NotebookBatchSource for RowsNotebookSource {
    fn direct_chart_reader(&self, column_ids: &[String]) -> Option<Arc<dyn CopyRowReader>> {
        (column_ids.len() == self.runtime_columns.len()).then(|| {
            Arc::new(MappedChartReader {
                inner: Arc::clone(&self.reader),
                keys: column_ids.to_vec(),
                runtime: self.runtime_columns.clone(),
            }) as Arc<dyn CopyRowReader>
        })
    }
    fn schema(&self) -> Arc<Schema> {
        Arc::clone(&self.schema)
    }
    fn row_count(&self) -> u64 {
        self.rows
    }
    fn visit(&self, cancel: &AtomicBool, visit: &mut BatchVisitor<'_>) -> Result<(), DataError> {
        self.visit_range((0, self.rows), cancel, visit)
    }
    fn visit_range(
        &self,
        range: (u64, u64),
        cancel: &AtomicBool,
        visit: &mut BatchVisitor<'_>,
    ) -> Result<(), DataError> {
        if range.0 > range.1 || range.1 > self.rows {
            return Err(invalid("Notebook pinned source range is invalid."));
        }
        let mut offset = range.0;
        while offset < range.1 {
            check(cancel)?;
            let page = self.reader.read_rows(
                offset,
                self.batch_rows.min((range.1 - offset) as usize),
                &self.runtime_columns,
            )?;
            validate_row_page(&page, offset, &self.runtime_columns, self.rows)?;
            let mut arrays = self
                .types
                .iter()
                .enumerate()
                .map(|(i, t)| values_array(t, page.rows.iter().map(|r| &r[i])))
                .collect::<Result<Vec<_>, _>>()?;
            for i in 0..self.columns.len() {
                let encoded = page
                    .rows
                    .iter()
                    .map(|r| serde_json::to_string(&r[i]).map_err(|e| failed(e.to_string())))
                    .collect::<Result<Vec<_>, _>>()?;
                arrays.push(Arc::new(arrow_array::StringArray::from(encoded)));
            }
            let batch = RecordBatch::try_new(Arc::clone(&self.schema), arrays)
                .map_err(|e| failed(e.to_string()))?;
            if batch.get_array_memory_size() > MAX_BATCH_BYTES {
                return Err(invalid(
                    "Notebook file batch exceeds 8 MiB. Select fewer or smaller columns.",
                ));
            }
            offset += batch.num_rows() as u64;
            visit(batch)?;
        }
        check(cancel)
    }
}
fn validate_row_page(
    page: &DataPage,
    offset: u64,
    columns: &[String],
    total: u64,
) -> Result<(), DataError> {
    if page.offset != offset
        || page.columns != columns
        || page.rows.is_empty()
        || page.rows.iter().any(|r| r.len() != columns.len())
        || offset + page.rows.len() as u64 > total
    {
        return Err(invalid(
            "Notebook pinned source returned an invalid or incomplete row page.",
        ));
    }
    Ok(())
}

pub(crate) struct NativeFileSnapshot {
    file: File,
    cursor: Mutex<()>,
    schema: Arc<Schema>,
    projection: Vec<usize>,
    rows: u64,
    _owner: Arc<dyn std::any::Any + Send + Sync>,
}
impl NativeFileSnapshot {
    pub(crate) fn capture(
        path: &Path,
        projection: &[usize],
        owner: Arc<dyn std::any::Any + Send + Sync>,
        cancel: &AtomicBool,
    ) -> Result<Self, DataError> {
        crate::notebook::parquet_guard::validate(path, cancel)?;
        let file = File::open(path).map_err(|e| io(path, e))?;
        let builder =
            ParquetRecordBatchReaderBuilder::try_new(file.try_clone().map_err(|e| io(path, e))?)
                .map_err(|e| failed(e.to_string()))?;
        if projection.is_empty()
            || projection.len() > 64
            || projection
                .iter()
                .any(|i| *i >= builder.schema().fields().len())
            || projection.iter().collect::<HashSet<_>>().len() != projection.len()
        {
            return Err(invalid("Notebook native file projection is invalid."));
        }
        let schema = Arc::new(Schema::new(
            projection
                .iter()
                .enumerate()
                .map(|(i, index)| {
                    builder
                        .schema()
                        .field(*index)
                        .clone()
                        .with_name(format!("c{i}"))
                })
                .collect::<Vec<_>>(),
        ));
        let rows = builder
            .metadata()
            .file_metadata()
            .num_rows()
            .try_into()
            .map_err(|_| invalid("Notebook source row count is invalid."))?;
        Ok(Self {
            file,
            cursor: Mutex::new(()),
            schema,
            projection: projection.to_vec(),
            rows,
            _owner: owner,
        })
    }
}
impl NotebookBatchSource for NativeFileSnapshot {
    fn schema(&self) -> Arc<Schema> {
        Arc::clone(&self.schema)
    }
    fn row_count(&self) -> u64 {
        self.rows
    }
    fn visit(&self, cancel: &AtomicBool, visit: &mut BatchVisitor<'_>) -> Result<(), DataError> {
        self.visit_range((0, self.rows), cancel, visit)
    }
    fn visit_range(
        &self,
        range: (u64, u64),
        cancel: &AtomicBool,
        visit: &mut BatchVisitor<'_>,
    ) -> Result<(), DataError> {
        if range.0 > range.1 || range.1 > self.rows {
            return Err(invalid("Notebook native source range is invalid."));
        }
        let _cursor = cursor_lock(&self.cursor, cancel)?;
        let builder = ParquetRecordBatchReaderBuilder::try_new(
            self.file.try_clone().map_err(|e| failed(e.to_string()))?,
        )
        .map_err(|e| failed(e.to_string()))?;
        let mut sorted = self.projection.clone();
        sorted.sort_unstable();
        let mask = ProjectionMask::roots(builder.parquet_schema(), sorted.clone());
        let batch_rows = adaptive_batch_rows(&builder);
        let selection = RowSelection::from_consecutive_ranges(
            std::iter::once(range.0 as usize..range.1 as usize),
            self.rows as usize,
        );
        let reader = builder
            .with_projection(mask)
            .with_row_selection(selection)
            .with_batch_size(batch_rows)
            .build()
            .map_err(|e| failed(e.to_string()))?;
        let mut count = 0u64;
        for batch in reader {
            check(cancel)?;
            let batch = batch.map_err(|e| failed(e.to_string()))?;
            if batch.get_array_memory_size() > MAX_BATCH_BYTES {
                return Err(invalid(
                    "Notebook native source decoded batch exceeds 8 MiB.",
                ));
            }
            let arrays = self
                .projection
                .iter()
                .map(|i| {
                    sorted
                        .iter()
                        .position(|s| s == i)
                        .map(|p| Arc::clone(batch.column(p)))
                        .ok_or_else(|| invalid("Notebook native projection is inconsistent."))
                })
                .collect::<Result<Vec<_>, _>>()?;
            let output = RecordBatch::try_new(Arc::clone(&self.schema), arrays)
                .map_err(|e| failed(e.to_string()))?;
            count += output.num_rows() as u64;
            visit(output)?;
        }
        if count != range.1 - range.0 {
            return Err(invalid(
                "Notebook native source changed during its snapshot.",
            ));
        }
        check(cancel)
    }
}

pub(crate) fn chart_reader(
    source: Arc<dyn NotebookBatchSource>,
    column_ids: &[String],
) -> Result<Arc<dyn CopyRowReader>, DataError> {
    let schema = source.schema();
    let sidecars = schema
        .metadata()
        .get(SIDECARS_KEY)
        .is_some_and(|v| v == "true");
    let width = if sidecars {
        schema.fields().len() / 2
    } else {
        schema.fields().len()
    };
    if column_ids.len() != width
        || column_ids.is_empty()
        || column_ids.iter().collect::<HashSet<_>>().len() != column_ids.len()
    {
        return Err(invalid(
            "Notebook frozen chart columns do not match their native schema.",
        ));
    }
    if let Some(reader) = source.direct_chart_reader(column_ids) {
        return Ok(reader);
    }
    Ok(Arc::new(NativeChartReader {
        source,
        column_ids: column_ids.to_vec(),
        sidecars,
    }))
}
struct MappedChartReader {
    inner: Arc<dyn CopyRowReader>,
    keys: Vec<String>,
    runtime: Vec<String>,
}
impl CopyRowReader for MappedChartReader {
    fn read_rows(
        &self,
        offset: u64,
        limit: usize,
        columns: &[String],
    ) -> Result<DataPage, DataError> {
        let actual = columns
            .iter()
            .map(|id| {
                self.keys
                    .iter()
                    .position(|c| c == id)
                    .map(|i| self.runtime[i].clone())
                    .ok_or_else(|| invalid("Notebook chart column is unavailable."))
            })
            .collect::<Result<Vec<_>, _>>()?;
        let mut page = self.inner.read_rows(offset, limit, &actual)?;
        if page.columns != actual {
            return Err(invalid("Notebook chart source changed its projection."));
        }
        page.columns = columns.to_vec();
        Ok(page)
    }
}
struct NativeChartReader {
    source: Arc<dyn NotebookBatchSource>,
    column_ids: Vec<String>,
    sidecars: bool,
}
impl CopyRowReader for NativeChartReader {
    fn read_rows(
        &self,
        offset: u64,
        limit: usize,
        columns: &[String],
    ) -> Result<DataPage, DataError> {
        let total = self.source.row_count();
        if limit == 0 || limit > 4096 || columns.is_empty() || columns.len() > 64 || offset > total
        {
            return Err(invalid("Notebook frozen chart read exceeds its bounds."));
        }
        let projection = columns
            .iter()
            .map(|id| {
                self.column_ids
                    .iter()
                    .position(|c| c == id)
                    .ok_or_else(|| invalid("Notebook frozen chart column is unavailable."))
            })
            .collect::<Result<Vec<_>, _>>()?;
        let end = offset.saturating_add(limit as u64).min(total);
        let mut rows = Vec::new();
        let mut bytes = 0usize;
        self.source
            .visit_range((offset, end), &AtomicBool::new(false), &mut |batch| {
                for row in 0..batch.num_rows() {
                    let mut values = Vec::with_capacity(projection.len());
                    for index in &projection {
                        let value = if self.sidecars {
                            let sidecar = batch
                                .column(self.column_ids.len() + index)
                                .as_any()
                                .downcast_ref::<arrow_array::StringArray>()
                                .ok_or_else(|| {
                                    invalid("Notebook cell state has an invalid type.")
                                })?;
                            if sidecar.is_null(row) {
                                return Err(invalid("Notebook cell state is missing."));
                            }
                            parse_cell(sidecar.value(row))?
                        } else {
                            super::value_format::full_value_at(batch.column(*index).as_ref(), row)?
                        };
                        bytes += serde_json::to_vec(&value)
                            .map_err(|e| invalid(e.to_string()))?
                            .len();
                        if bytes > MAX_BATCH_BYTES {
                            return Err(invalid("Notebook frozen chart page exceeds 8 MiB."));
                        }
                        values.push(value);
                    }
                    rows.push(values);
                }
                Ok(())
            })?;
        Ok(DataPage {
            offset,
            limit,
            total_rows: Some(total),
            has_more: end < total,
            columns: columns.to_vec(),
            rows,
        })
    }
}
impl NotebookBatchSource for MemorySnapshot {
    fn schema(&self) -> Arc<Schema> {
        Arc::clone(&self.schema)
    }
    fn row_count(&self) -> u64 {
        self.rows
    }
    fn visit(&self, cancel: &AtomicBool, visit: &mut BatchVisitor<'_>) -> Result<(), DataError> {
        for batch in &self.batches {
            check(cancel)?;
            visit(batch.clone())?;
        }
        Ok(())
    }
}

pub(crate) fn memory_snapshot(
    columns: &[SnapshotColumn],
    rows: &[Vec<DataValue>],
) -> Result<MemorySnapshot, DataError> {
    validate_columns(columns)?;
    if columns.len() > 64
        || rows.len().saturating_mul(columns.len()) > 100_000
        || rows.iter().any(|r| r.len() != columns.len())
    {
        return Err(invalid(
            "Notebook memory selection exceeds its capture bounds.",
        ));
    }
    let types = columns
        .iter()
        .enumerate()
        .map(|(i, c)| resolve_type(&c.logical_type, rows.iter().map(|r| &r[i])))
        .collect::<Result<Vec<_>, _>>()?;
    let mut fields = columns
        .iter()
        .zip(&types)
        .enumerate()
        .map(|(i, (c, t))| {
            Field::new(
                format!("c{i}"),
                t.clone(),
                c.nullable
                    || rows.iter().any(|r| {
                        matches!(
                            r[i].state,
                            crate::domain::DataValueState::Null
                                | crate::domain::DataValueState::Invalid
                        )
                    }),
            )
        })
        .collect::<Vec<_>>();
    fields.extend(
        (0..columns.len()).map(|i| Field::new(format!("_dvnb_cell_{i}"), DataType::Utf8, false)),
    );
    let schema = Arc::new(Schema::new_with_metadata(
        fields,
        HashMap::from([(SIDECARS_KEY.to_owned(), "true".to_owned())]),
    ));
    let mut batches = Vec::new();
    let mut total_bytes = 0usize;
    for slice in rows.chunks(128) {
        let mut arrays = types
            .iter()
            .enumerate()
            .map(|(i, t)| values_array(t, slice.iter().map(|r| &r[i])))
            .collect::<Result<Vec<_>, _>>()?;
        for i in 0..columns.len() {
            let encoded = slice
                .iter()
                .map(|row| serde_json::to_string(&row[i]).map_err(|e| failed(e.to_string())))
                .collect::<Result<Vec<_>, _>>()?;
            arrays.push(Arc::new(arrow_array::StringArray::from(encoded)));
        }
        let batch =
            RecordBatch::try_new(Arc::clone(&schema), arrays).map_err(|e| failed(e.to_string()))?;
        total_bytes = total_bytes.saturating_add(batch.get_array_memory_size());
        if batch.get_array_memory_size() > MAX_BATCH_BYTES || total_bytes > 64 * 1024 * 1024 {
            return Err(invalid(
                "Notebook selection conversion exceeds its memory allowance.",
            ));
        }
        batches.push(batch);
    }
    Ok(MemorySnapshot {
        schema,
        batches,
        rows: rows.len() as u64,
    })
}

fn resolve_type<'a>(
    logical: &str,
    values: impl Iterator<Item = &'a DataValue>,
) -> Result<DataType, DataError> {
    match logical {
        // DuckDB's HUGEINT Arrow result representation (also used by SUM of
        // signed/unsigned 64-bit integers) is decimal128(38,0). Keep the exact
        // 128-bit coefficient; this is a representation alias, not a cast.
        "HUGEINT" => Ok(DataType::Decimal128(38, 0)),
        "String" | "Text" | "VARCHAR" => Ok(DataType::Utf8),
        "Decimal" | "DECIMAL" => {
            let mut scale = 0usize;
            for value in values { if let Some(text) = value.source_display.as_deref().filter(|_| value.state == crate::domain::DataValueState::Valid) { scale = scale.max(text.split_once('.').map_or(0, |(_,f)| f.len())); } }
            if scale > 38 { return Err(invalid("Notebook CSV decimal scale exceeds 38 digits.")); }
            Ok(DataType::Decimal128(38, scale as i8))
        }
        "Date" | "DATE" => Ok(DataType::Date32),
        "Timestamp" | "TIMESTAMP" | "TIMESTAMP_NS" => Ok(DataType::Timestamp(arrow_schema::TimeUnit::Nanosecond, None)),
        other => other.parse::<DataType>().map_err(|_| invalid(format!("Notebook cannot preserve selected logical type {other}; use the original source or a native result snapshot."))),
    }
}

fn logical_type_matches(actual: &DataType, declared: &str) -> bool {
    if declared.parse::<DataType>().is_ok_and(|t| &t == actual) {
        return true;
    }
    match declared {
        "String" | "Text" | "VARCHAR" => matches!(
            actual,
            DataType::Utf8 | DataType::LargeUtf8 | DataType::Utf8View
        ),
        "Decimal" | "DECIMAL" => {
            matches!(actual, DataType::Decimal128(..) | DataType::Decimal256(..))
        }
        "Date" | "DATE" => matches!(actual, DataType::Date32 | DataType::Date64),
        "Timestamp" => matches!(actual, DataType::Timestamp(..)),
        "BIGINT" => actual == &DataType::Int64,
        "HUGEINT" => actual == &DataType::Decimal128(38, 0),
        "UBIGINT" => actual == &DataType::UInt64,
        "INTEGER" => actual == &DataType::Int32,
        "UINTEGER" => actual == &DataType::UInt32,
        "SMALLINT" => actual == &DataType::Int16,
        "USMALLINT" => actual == &DataType::UInt16,
        "TINYINT" => actual == &DataType::Int8,
        "UTINYINT" => actual == &DataType::UInt8,
        "DOUBLE" => actual == &DataType::Float64,
        "FLOAT" => actual == &DataType::Float32,
        "BOOLEAN" => actual == &DataType::Boolean,
        "BLOB" => matches!(
            actual,
            DataType::Binary | DataType::LargeBinary | DataType::FixedSizeBinary(_)
        ),
        "TIMESTAMP_S" => matches!(
            actual,
            DataType::Timestamp(arrow_schema::TimeUnit::Second, None)
        ),
        "TIMESTAMP_MS" => matches!(
            actual,
            DataType::Timestamp(arrow_schema::TimeUnit::Millisecond, None)
        ),
        "TIMESTAMP" => matches!(
            actual,
            DataType::Timestamp(arrow_schema::TimeUnit::Microsecond, None)
        ),
        "TIMESTAMP_NS" => matches!(
            actual,
            DataType::Timestamp(arrow_schema::TimeUnit::Nanosecond, None)
        ),
        "TIMESTAMP WITH TIME ZONE" | "TIMESTAMPTZ" => matches!(
            actual,
            DataType::Timestamp(arrow_schema::TimeUnit::Microsecond, Some(_))
        ),
        other => {
            if let Some(body) = other
                .strip_prefix("DECIMAL(")
                .and_then(|s| s.strip_suffix(')'))
            {
                if let Some((p, s)) = body.split_once(',') {
                    return p.trim().parse::<u8>().ok().zip(s.trim().parse::<i8>().ok()).is_some_and(|(p,s)|matches!(actual,DataType::Decimal128(ap,as_)|DataType::Decimal256(ap,as_) if *ap==p&&*as_==s));
                }
            }
            false
        }
    }
}

fn values_array<'a>(
    ty: &DataType,
    values: impl Iterator<Item = &'a DataValue>,
) -> Result<ArrayRef, DataError> {
    use crate::domain::DataValueState;
    use arrow_array::*;
    let values = values.collect::<Vec<_>>();
    for value in &values {
        if matches!(value.state, DataValueState::Valid | DataValueState::Empty) {
            use crate::domain::ValueKind;
            let expected = match ty {
                DataType::Boolean => ValueKind::Boolean,
                DataType::Int8
                | DataType::Int16
                | DataType::Int32
                | DataType::Int64
                | DataType::UInt8
                | DataType::UInt16
                | DataType::UInt32
                | DataType::UInt64 => ValueKind::Int,
                DataType::Float32 | DataType::Float64 => ValueKind::Float,
                DataType::Decimal128(..) | DataType::Decimal256(..) => ValueKind::Decimal,
                DataType::Utf8 | DataType::LargeUtf8 | DataType::Utf8View => ValueKind::String,
                DataType::Timestamp(..) => ValueKind::Timestamp,
                DataType::Duration(..) => ValueKind::Duration,
                DataType::Date32 | DataType::Date64 => ValueKind::Date,
                _ => value.kind,
            };
            if value.kind != expected {
                return Err(invalid(
                    "Notebook selected-cell kind differs from its declared native type.",
                ));
            }
        }
    }
    fn text<'a>(v: &&'a DataValue) -> Option<&'a str> {
        if matches!(v.state, DataValueState::Null | DataValueState::Invalid) {
            None
        } else {
            v.source_display.as_deref().or(v.display.as_deref())
        }
    }
    macro_rules! primitive {
        ($array:ty, $native:ty) => {{
            let parsed = values
                .iter()
                .map(|v| {
                    text(v)
                        .map(|s| {
                            s.parse::<$native>().map_err(|_| {
                                invalid(format!("Notebook value is incompatible with {ty}."))
                            })
                        })
                        .transpose()
                })
                .collect::<Result<Vec<_>, _>>()?;
            Ok(Arc::new(<$array>::from(parsed)) as ArrayRef)
        }};
    }
    macro_rules! temporal {
        ($array:ty) => {{
            let parsed = values
                .iter()
                .map(|v| {
                    if text(v).is_none() {
                        Ok(None)
                    } else {
                        temporal_value(v, ty).map(Some)
                    }
                })
                .collect::<Result<Vec<_>, _>>()?;
            let a = <$array>::from(parsed);
            Ok(Arc::new(a) as ArrayRef)
        }};
    }
    match ty {
        DataType::Null => Ok(Arc::new(NullArray::new(values.len()))),
        DataType::Boolean => primitive!(BooleanArray,bool),
        DataType::Int8 => primitive!(Int8Array,i8), DataType::Int16 => primitive!(Int16Array,i16), DataType::Int32 => primitive!(Int32Array,i32), DataType::Int64 => primitive!(Int64Array,i64),
        DataType::UInt8 => primitive!(UInt8Array,u8), DataType::UInt16 => primitive!(UInt16Array,u16), DataType::UInt32 => primitive!(UInt32Array,u32), DataType::UInt64 => primitive!(UInt64Array,u64),
        DataType::Float32 => primitive!(Float32Array,f32), DataType::Float64 => primitive!(Float64Array,f64),
        DataType::Utf8 => Ok(Arc::new(StringArray::from(values.iter().map(text).collect::<Vec<_>>()))),
        DataType::LargeUtf8 => Ok(Arc::new(LargeStringArray::from(values.iter().map(text).collect::<Vec<_>>()))),
        DataType::Utf8View => Ok(Arc::new(StringViewArray::from(values.iter().map(text).collect::<Vec<_>>()))),
        DataType::Decimal128(precision,scale) => {
            let parsed = values.iter().map(|v| text(v).map(|s| decimal_integer(s,*scale).and_then(|s| s.parse::<i128>().map_err(|_| invalid("Notebook decimal exceeds 128 bits.")))).transpose()).collect::<Result<Vec<_>,_>>()?;
            Ok(Arc::new(Decimal128Array::from(parsed).with_precision_and_scale(*precision,*scale).map_err(|e| invalid(e.to_string()))?))
        }
        DataType::Decimal256(precision,scale) => {
            let parsed = values.iter().map(|v| text(v).map(|s| decimal_integer(s,*scale).and_then(|s| s.parse().map_err(|_| invalid("Notebook decimal exceeds 256 bits.")))).transpose()).collect::<Result<Vec<_>,_>>()?;
            Ok(Arc::new(Decimal256Array::from(parsed).with_precision_and_scale(*precision,*scale).map_err(|e| invalid(e.to_string()))?))
        }
        DataType::Timestamp(unit,tz) => {
            let parsed = values.iter().map(|v| if text(v).is_none() { Ok(None) } else { temporal_value(v,ty).map(Some) }).collect::<Result<Vec<_>,_>>()?;
            use arrow_schema::TimeUnit::*;
            Ok(match unit { Second => Arc::new(TimestampSecondArray::from(parsed).with_timezone_opt(tz.clone())) as ArrayRef, Millisecond => Arc::new(TimestampMillisecondArray::from(parsed).with_timezone_opt(tz.clone())), Microsecond => Arc::new(TimestampMicrosecondArray::from(parsed).with_timezone_opt(tz.clone())), Nanosecond => Arc::new(TimestampNanosecondArray::from(parsed).with_timezone_opt(tz.clone())) })
        }
        DataType::Duration(unit) => { use arrow_schema::TimeUnit::*; match unit { Second=>temporal!(DurationSecondArray), Millisecond=>temporal!(DurationMillisecondArray), Microsecond=>temporal!(DurationMicrosecondArray), Nanosecond=>temporal!(DurationNanosecondArray) } }
        DataType::Date32 => {
            let parsed = values.iter().map(|v| text(v).map(|s| chrono::NaiveDate::parse_from_str(s,"%Y-%m-%d").map(|date| (date - chrono::NaiveDate::from_ymd_opt(1970,1,1).expect("valid epoch")).num_days() as i32).map_err(|_| invalid("Notebook date is invalid."))).transpose()).collect::<Result<Vec<_>,_>>()?;
            Ok(Arc::new(Date32Array::from(parsed)))
        }
        _ => Err(invalid(format!("Notebook cannot reconstruct selected {ty} values from display cells; a native snapshot is required."))),
    }
}

fn decimal_integer(text: &str, scale: i8) -> Result<String, DataError> {
    let negative = text.starts_with('-');
    let unsigned = text.trim_start_matches(['-', '+']);
    let (whole, fraction) = unsigned.split_once('.').unwrap_or((unsigned, ""));
    if whole.is_empty()
        || !whole
            .bytes()
            .chain(fraction.bytes())
            .all(|b| b.is_ascii_digit())
    {
        return Err(invalid("Notebook decimal is invalid."));
    }
    let mut digits = format!("{whole}{fraction}");
    let adjustment = i32::from(scale) - fraction.len() as i32;
    if adjustment >= 0 {
        digits.push_str(&"0".repeat(adjustment as usize));
    } else {
        let remove = (-adjustment) as usize;
        if digits.len() < remove || !digits[digits.len() - remove..].bytes().all(|b| b == b'0') {
            return Err(invalid(
                "Notebook decimal cannot be represented at its declared scale.",
            ));
        }
        digits.truncate(digits.len() - remove);
    }
    if digits.is_empty() {
        digits.push('0');
    }
    Ok(if negative {
        format!("-{digits}")
    } else {
        digits
    })
}
fn temporal_value(value: &DataValue, ty: &DataType) -> Result<i64, DataError> {
    if let DataType::Timestamp(unit, _) | DataType::Duration(unit) = ty {
        let expected = match unit {
            arrow_schema::TimeUnit::Second => "s",
            arrow_schema::TimeUnit::Millisecond => "ms",
            arrow_schema::TimeUnit::Microsecond => "us",
            arrow_schema::TimeUnit::Nanosecond => "ns",
        };
        if value.unit.as_deref().is_some_and(|u| u != expected) {
            return Err(invalid(
                "Notebook temporal ticks disagree with their declared unit.",
            ));
        }
        if let DataType::Timestamp(_, timezone) = ty {
            if value.unit.is_some() && value.timezone.as_deref() != timezone.as_deref() {
                return Err(invalid(
                    "Notebook temporal timezone disagrees with its declared schema.",
                ));
            }
        }
    }
    let text = value
        .source_display
        .as_deref()
        .or(value.display.as_deref())
        .ok_or_else(|| invalid("Notebook temporal value is missing."))?;
    if let Ok(raw) = text.parse::<i64>() {
        return Ok(raw);
    }
    let parsed = chrono::DateTime::parse_from_rfc3339(text)
        .map(|v| v.naive_utc())
        .or_else(|_| chrono::NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M:%S%.f"))
        .or_else(|_| chrono::NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S%.f"))
        .map_err(|_| invalid("Notebook timestamp is invalid."))?
        .and_utc();
    let (raw, remainder) = match ty {
        DataType::Timestamp(arrow_schema::TimeUnit::Second, _) => {
            (parsed.timestamp(), parsed.timestamp_subsec_nanos())
        }
        DataType::Timestamp(arrow_schema::TimeUnit::Millisecond, _) => (
            parsed.timestamp_millis(),
            parsed.timestamp_subsec_nanos() % 1_000_000,
        ),
        DataType::Timestamp(arrow_schema::TimeUnit::Microsecond, _) => (
            parsed.timestamp_micros(),
            parsed.timestamp_subsec_nanos() % 1_000,
        ),
        DataType::Timestamp(arrow_schema::TimeUnit::Nanosecond, _) => (
            parsed
                .timestamp_nanos_opt()
                .ok_or_else(|| invalid("Notebook timestamp is outside nanosecond range."))?,
            0,
        ),
        _ => return Err(invalid("Notebook duration requires exact raw ticks.")),
    };
    if remainder != 0 {
        return Err(invalid(
            "Notebook timestamp loses precision at its declared unit.",
        ));
    }
    Ok(raw)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{DataValueState, ValueKind};
    fn column(id: &str, name: &str, logical: &str) -> SnapshotColumn {
        SnapshotColumn {
            id: id.into(),
            name: name.into(),
            logical_type: logical.into(),
            nullable: true,
        }
    }
    #[test]
    fn notebook_native_ordinals_preserve_duplicate_original_labels_without_name_guessing() {
        let directory = tempfile::tempdir().unwrap();
        let original = directory.path().join("duplicates.parquet");
        let schema = Arc::new(Schema::new(vec![
            Field::new("dup", DataType::Int64, true),
            Field::new("dup", DataType::Int64, true),
            Field::new("", DataType::Utf8, true),
            Field::new("_dv_col_0", DataType::Int64, true),
        ]));
        let batch = RecordBatch::try_new(
            Arc::clone(&schema),
            vec![
                Arc::new(arrow_array::Int64Array::from(vec![11, 12])) as ArrayRef,
                Arc::new(arrow_array::Int64Array::from(vec![21, 22])),
                Arc::new(arrow_array::StringArray::from(vec![Some(""), None])),
                Arc::new(arrow_array::Int64Array::from(vec![31, 32])),
            ],
        )
        .unwrap();
        let mut writer =
            ArrowWriter::try_new(File::create(&original).unwrap(), schema, None).unwrap();
        writer.write(&batch).unwrap();
        writer.close().unwrap();
        let source = crate::data::DataSource::open(&original).unwrap();
        let summary = source.summary();
        assert_eq!(
            summary
                .columns
                .iter()
                .map(|column| column.name.as_str())
                .collect::<Vec<_>>(),
            ["_dv_col_0", "_dv_col_1", "_dv_col_2", "_dv_col_3"]
        );
        let labels = summary.column_labels.as_ref().unwrap();
        assert_eq!(labels.get("_dv_col_0").map(String::as_str), Some("dup"));
        assert_eq!(labels.get("_dv_col_1").map(String::as_str), Some("dup"));
        assert_eq!(labels.get("_dv_col_2").map(String::as_str), Some(""));
        assert_eq!(
            labels.get("_dv_col_3").map(String::as_str),
            Some("_dv_col_0")
        );
        let page = source
            .read_page_projected(
                0,
                2,
                Some(&[
                    "_dv_col_1".into(),
                    "_dv_col_0".into(),
                    "_dv_col_2".into(),
                    "_dv_col_3".into(),
                ]),
            )
            .unwrap();
        assert_eq!(page.rows[0][0].display.as_deref(), Some("21"));
        assert_eq!(page.rows[0][1].display.as_deref(), Some("11"));
        assert_eq!(page.rows[0][3].display.as_deref(), Some("31"));
        let spec = source.query_source_spec().unwrap();
        assert!(spec
            .provider
            .sql_name_mode_issue(&spec)
            .unwrap()
            .contains("Duplicate"));
        assert_eq!(
            spec.provider
                .sql_input_columns(&spec)
                .unwrap()
                .iter()
                .map(|column| column.original_name.as_str())
                .collect::<Vec<_>>(),
            ["dup", "dup", "", "_dv_col_0"]
        );
        let connection = duckdb::Connection::open_in_memory().unwrap();
        spec.provider
            .prepare(crate::data::QueryPrepareContext {
                connection: &connection,
                source: &spec,
                source_file: None,
                artifact_directory: directory.path(),
                cancel: &AtomicBool::new(false),
                progress: &mut |_| Ok(()),
            })
            .unwrap();
        let projected: Vec<(i64, i64, i64)> = connection
            .prepare("SELECT _dv_col_0,_dv_col_1,_dv_col_3 FROM dv_source ORDER BY _dv_col_1 DESC")
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .collect::<duckdb::Result<_>>()
            .unwrap();
        assert_eq!(projected, [(12, 22, 32), (11, 21, 31)]);
        let captured = NativeFileSnapshot::capture(
            &original,
            &[1, 0, 2],
            Arc::new(()),
            &AtomicBool::new(false),
        )
        .unwrap();
        let columns = vec![
            column("c1", "dup", "Int64"),
            column("c0", "dup", "Int64"),
            column("c2", "", "Utf8"),
        ];
        let saved = directory.path().join("portable.parquet");
        write_parquet(
            &captured,
            &saved,
            &[0, 1, 2],
            &columns,
            None,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        let restored = SnapshotFile::open(&saved, &columns, 2, None).unwrap();
        let page = restored
            .read_rows(0, 2, &["c1".into(), "c0".into(), "c2".into()])
            .unwrap();
        assert_eq!(page.rows[0][0].display.as_deref(), Some("21"));
        assert_eq!(page.rows[0][1].display.as_deref(), Some("11"));
        assert_eq!(page.rows[0][2].state, DataValueState::Empty);
        assert_eq!(page.rows[1][2].state, DataValueState::Null);
    }
    #[test]
    fn notebook_snapshot_clones_serialize_shared_file_cursors_and_cancel_waiters() {
        let directory = tempfile::tempdir().unwrap();
        let columns = vec![column("c0", "n", "Int64")];
        let rows = (0..12000)
            .map(|i| vec![DataValue::displayed(ValueKind::Int, i.to_string())])
            .collect::<Vec<_>>();
        let memory = memory_snapshot(&columns, &rows).unwrap();
        let path = directory.path().join("concurrent.parquet");
        write_parquet(
            &memory,
            &path,
            &[0],
            &columns,
            None,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        let source = Arc::new(SnapshotFile::open(&path, &columns, 12000, None).unwrap());
        let clone = source.notebook_source().unwrap();
        let hold = source.cursor.lock().unwrap();
        let cancelled = AtomicBool::new(true);
        assert_eq!(
            clone
                .visit_range((0, 1), &cancelled, &mut |_| Ok(()))
                .unwrap_err()
                .code,
            crate::domain::DataErrorCode::TaskCancelled
        );
        drop(hold);
        std::thread::scope(|scope| {
            for worker in 0..4 {
                let source = Arc::clone(&source);
                let native = source.notebook_source().unwrap();
                scope.spawn(move || {
                    for n in 0..16 {
                        let offset = ((worker * 2111 + n * 347) % 11000) as u64;
                        if n % 2 == 0 {
                            let page = source.read_rows(offset, 127, &["c0".into()]).unwrap();
                            assert_eq!(
                                page.rows[0][0].display.as_deref(),
                                Some(offset.to_string().as_str())
                            );
                            assert_eq!(
                                page.rows.last().unwrap()[0].display.as_deref(),
                                Some((offset + 126).to_string().as_str())
                            );
                        } else {
                            let mut values = Vec::new();
                            native
                                .visit_range(
                                    (offset, offset + 127),
                                    &AtomicBool::new(false),
                                    &mut |batch| {
                                        let array = batch
                                            .column(0)
                                            .as_any()
                                            .downcast_ref::<arrow_array::Int64Array>()
                                            .unwrap();
                                        values.extend(array.values().iter().copied());
                                        Ok(())
                                    },
                                )
                                .unwrap();
                            assert_eq!(
                                values,
                                (offset as i64..offset as i64 + 127).collect::<Vec<_>>()
                            );
                        }
                    }
                });
            }
        });
    }
    #[test]
    fn notebook_typed_selection_roundtrip_keeps_precision_states_and_duplicate_names() {
        let dir = tempfile::tempdir().unwrap();
        let columns = vec![
            column("c0", "same", "UInt64"),
            column("c1", "same", "Decimal128(38, 18)"),
            column("c2", "clock", "Timestamp(Nanosecond, Some(\"Asia/Seoul\"))"),
            column("c3", "", "Utf8"),
        ];
        let timestamp = DataValue::converted(
            ValueKind::Timestamp,
            "ignored formatted date",
            "9223372036854775806 [unit=ns, timezone=Asia/Seoul]",
        )
        .with_source("9223372036854775806")
        .with_temporal_metadata("ns", Some("Asia/Seoul"));
        let rows = vec![
            vec![
                DataValue::displayed(ValueKind::Int, u64::MAX.to_string()),
                DataValue::displayed(
                    ValueKind::Decimal,
                    "-12345678901234567890.123456789012345678",
                ),
                timestamp,
                DataValue::empty(""),
            ],
            vec![
                DataValue::null(),
                DataValue::converted_null("NULL"),
                DataValue::null(),
                DataValue::invalid(ValueKind::String, "bad", "parse", "Bad input"),
            ],
        ];
        let source = memory_snapshot(&columns, &rows).unwrap();
        let path = dir.path().join("snapshot.parquet");
        let info = write_parquet(
            &source,
            &path,
            &[0, 1, 2, 3],
            &columns,
            None,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        assert_eq!(info.rows, 2);
        let restored = SnapshotFile::open(&path, &columns, 2, None).unwrap();
        restored
            .visit(&AtomicBool::new(false), &mut |_| Ok(()))
            .unwrap();
        let page = restored
            .read_rows(
                0,
                2,
                &columns.iter().map(|c| c.id.clone()).collect::<Vec<_>>(),
            )
            .unwrap();
        assert_eq!(page.rows, rows);
        assert_eq!(page.rows[0][3].state, DataValueState::Empty);
        assert_eq!(restored.schema().field(0).data_type(), &DataType::UInt64);
        assert_eq!(
            restored.schema().field(1).data_type(),
            &DataType::Decimal128(38, 18)
        );
        assert_eq!(
            restored.schema().field(2).data_type(),
            &DataType::Timestamp(
                arrow_schema::TimeUnit::Nanosecond,
                Some("Asia/Seoul".into())
            )
        );
    }
    #[test]
    fn notebook_rejects_wrong_types_missing_cell_fields_and_invalid_states() {
        let value = DataValue::displayed(ValueKind::Int, "1");
        let encoded = serde_json::to_value(&value).unwrap();
        for key in ["state", "rawDisplay", "timezone", "diagnostic"] {
            let mut bad = encoded.clone();
            bad.as_object_mut().unwrap().remove(key);
            assert!(parse_cell(&serde_json::to_string(&bad).unwrap()).is_err());
        }
        let mut bad = encoded.clone();
        bad["state"] = serde_json::json!("empty");
        assert!(parse_cell(&bad.to_string()).is_err());
        let bad = DataValue::invalid(ValueKind::Int, "bad", "parse", "message");
        let mut json = serde_json::to_value(bad).unwrap();
        json["diagnostic"]["extra"] = serde_json::json!(true);
        assert!(parse_cell(&json.to_string()).is_err());
        assert!(!logical_type_matches(&DataType::UInt64, "Int64"));
        assert!(logical_type_matches(
            &DataType::Decimal128(38, 0),
            "HUGEINT"
        ));
        for actual in [
            DataType::Int64,
            DataType::UInt64,
            DataType::Float64,
            DataType::Decimal128(37, 0),
            DataType::Decimal128(38, 1),
            DataType::Decimal256(38, 0),
        ] {
            assert!(!logical_type_matches(&actual, "HUGEINT"), "{actual}");
        }
        assert!(!logical_type_matches(
            &DataType::Decimal128(38, 0),
            "UHUGEINT"
        ));
        assert!(decimal_integer("1.001", 2).is_err());
        assert_eq!(decimal_integer("1200", -2).unwrap(), "12");
    }
    #[test]
    fn notebook_hugeint_selected_cells_keep_exact_native_coefficient() {
        let directory = tempfile::tempdir().unwrap();
        let columns = vec![column("c0", "total_quant", "HUGEINT")];
        let rows = vec![
            vec![DataValue::displayed(
                ValueKind::Decimal,
                "18446744073709551616",
            )],
            vec![DataValue::displayed(
                ValueKind::Decimal,
                "-9007199254741004",
            )],
            vec![DataValue::null()],
        ];
        let source = memory_snapshot(&columns, &rows).unwrap();
        assert_eq!(
            source.schema.field(0).data_type(),
            &DataType::Decimal128(38, 0)
        );
        let path = directory.path().join("hugeint-selection.parquet");
        write_parquet(
            &source,
            &path,
            &[0],
            &columns,
            None,
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        let restored = SnapshotFile::open(&path, &columns, 3, None).unwrap();
        assert_eq!(restored.read_rows(0, 3, &["c0".into()]).unwrap().rows, rows);
    }
    #[test]
    fn notebook_cancel_removes_staging_and_rejects_manifest_schema_mismatch() {
        let dir = tempfile::tempdir().unwrap();
        let columns = vec![column("c0", "a", "Int64")];
        let rows = (0..300)
            .map(|i| vec![DataValue::displayed(ValueKind::Int, i.to_string())])
            .collect::<Vec<_>>();
        let source = memory_snapshot(&columns, &rows).unwrap();
        let cancel = AtomicBool::new(false);
        let path = dir.path().join("cancel.parquet");
        assert!(
            write_parquet(&source, &path, &[0], &columns, None, &cancel, &mut |_| {
                cancel.store(true, Ordering::Release);
                Ok(())
            })
            .is_err()
        );
        assert!(!path.exists());
        let path = dir.path().join("valid.parquet");
        write_parquet(
            &source,
            &path,
            &[0],
            &columns,
            Some((2, 5)),
            &AtomicBool::new(false),
            &mut |_| Ok(()),
        )
        .unwrap();
        assert!(SnapshotFile::open(&path, &columns, 300, None).is_err());
        let mut changed = columns.clone();
        changed[0].name = "renamed".into();
        assert!(SnapshotFile::open(&path, &changed, 3, None).is_err());
        let restored = SnapshotFile::open(&path, &columns, 3, None).unwrap();
        assert_eq!(
            restored
                .read_rows(0, 3, &["c0".into()])
                .unwrap()
                .rows
                .iter()
                .map(|r| r[0].display.clone().unwrap())
                .collect::<Vec<_>>(),
            ["2", "3", "4"]
        );
    }
}
