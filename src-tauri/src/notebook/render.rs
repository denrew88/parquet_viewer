//! Render from capture-owned native rows, never the mutable runtime registry.
use super::*;
use crate::{
    copy::CopyRowReader,
    data::notebook_snapshot,
    query::chart::{ChartDetail, ChartRequest},
};

fn valid_export_chart_request_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

struct CancelReader {
    inner: Arc<dyn CopyRowReader>,
    cancel: Arc<AtomicBool>,
}
impl CopyRowReader for CancelReader {
    fn column_headers(&self, columns: &[String]) -> Result<Vec<String>, DataError> {
        self.inner.column_headers(columns)
    }
    fn read_rows(
        &self,
        offset: u64,
        limit: usize,
        columns: &[String],
    ) -> Result<DataPage, DataError> {
        transaction::check(&self.cancel)?;
        let page = self.inner.read_rows(offset, limit, columns)?;
        transaction::check(&self.cancel)?;
        Ok(page)
    }
    fn validate_current(&self) -> Result<(), DataError> {
        transaction::check(&self.cancel)
    }
}

impl NotebookManager {
    pub fn compute_card(
        &self,
        context: &Context<'_>,
        capture_id: &str,
        card_id: &str,
        request_id: &str,
        extent: &str,
    ) -> Result<RenderedCard, DataError> {
        if !matches!(extent, "current" | "entire") {
            return Err(invalid("Choose current or entire chart export scope."));
        }
        let capture = self
            .captures
            .lock()
            .map_err(|_| unavailable())?
            .get(capture_id)
            .cloned()
            .ok_or_else(|| invalid("The export capture was released or expired."))?;
        if !valid_export_chart_request_id(request_id) {
            return Err(invalid("Invalid export chart request ID."));
        }
        transaction::check(&capture.cancel)?;
        {
            let mut jobs = capture.jobs.lock().map_err(|_| unavailable())?;
            if jobs.len() >= 288 || !jobs.insert(request_id.into()) {
                return Err(invalid("Too many or duplicate export chart requests."));
            }
        }
        let outcome = (|| {
            let _serial = capture.compute_serial.lock().map_err(|_| unavailable())?;
            transaction::check(&capture.cancel)?;
            let mut workspace = capture.workspace.clone();
            let sheets = workspace.state["charts"]
                .as_array_mut()
                .ok_or_else(|| invalid("Captured sheets are missing."))?;
            for sheet in sheets.iter_mut() {
                if let Some(cards) = sheet["cards"].as_array_mut() {
                    cards.retain(|card| card["id"].as_str() == Some(card_id));
                }
            }
            let used = super::jupyter_export::chart_dataset_columns(&mut workspace, true)?;
            let card = workspace.state["charts"]
                .as_array()
                .into_iter()
                .flatten()
                .flat_map(|sheet| sheet["cards"].as_array().into_iter().flatten())
                .find(|card| card["id"].as_str() == Some(card_id))
                .ok_or_else(|| invalid("Captured chart was not found."))?;
            let dataset_id = used
                .keys()
                .next()
                .ok_or_else(|| invalid("Captured chart has no data."))?;
            let (schema, runtime_ids) = if let Some(result) = capture
                .workspace
                .results
                .iter()
                .find(|result| result.id == *dataset_id)
            {
                let runtime = capture
                    .runtime
                    .results
                    .iter()
                    .find(|runtime| runtime.result_id == *dataset_id)
                    .ok_or_else(|| invalid("Captured SQL mapping is missing."))?;
                (&result.columns, runtime.column_ids.clone())
            } else if let Some(block) = capture
                .workspace
                .blocks
                .iter()
                .find(|block| block.id == *dataset_id)
            {
                let runtime = capture
                    .runtime
                    .blocks
                    .iter()
                    .find(|runtime| runtime.block_id == *dataset_id)
                    .ok_or_else(|| invalid("Captured block mapping is missing."))?;
                (
                    &block.columns,
                    if runtime.file_selection.is_some() {
                        block
                            .columns
                            .iter()
                            .map(|column| column.id.clone())
                            .collect()
                    } else {
                        runtime.column_ids.clone()
                    },
                )
            } else {
                let source = capture
                    .workspace
                    .sources
                    .iter()
                    .find(|source| source.id == *dataset_id)
                    .ok_or_else(|| invalid("Captured source is missing."))?;
                let runtime = capture
                    .runtime
                    .sources
                    .iter()
                    .find(|runtime| runtime.source_id == *dataset_id)
                    .ok_or_else(|| invalid("Captured source mapping is missing."))?;
                (&source.columns, runtime.column_ids.clone())
            };
            let runtime_column = |reference: &Value| -> Result<String, DataError> {
                let id = reference["columnId"]
                    .as_str()
                    .ok_or_else(|| invalid("Captured axis column is missing."))?;
                let ordinal = schema
                    .iter()
                    .position(|column| column.id == id)
                    .ok_or_else(|| invalid("Captured axis column is not in the source."))?;
                runtime_ids
                    .get(ordinal)
                    .cloned()
                    .ok_or_else(|| invalid("Captured axis column mapping is incomplete."))
            };
            let mut request = chart_request(card, request_id, &runtime_column)?;
            request.source = crate::query::chart::ChartSource::File {
                document_id: capture_id.into(),
                session_id: dataset_id.clone(),
                query_id: None,
            };
            let reader = if let Some(sql) = capture.sql.get(dataset_id) {
                Some(sql.chart_reader())
            } else if capture.blocks.contains_key(dataset_id) {
                None
            } else {
                let requested = used
                    .get(dataset_id)
                    .ok_or_else(|| invalid("Chart projection is missing."))?;
                // Share one frozen native projection across cards of this file.
                // This is private capture data; exported data still follows each
                // card's explicit disclosure projection.
                let mut combined = requested.clone();
                for other in capture.workspace.state["charts"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .flat_map(|sheet| sheet["cards"].as_array().into_iter().flatten())
                    .filter(|other| {
                        other["binding"]["kind"] == "file"
                            && other["binding"]["sourceId"].as_str() == Some(dataset_id.as_str())
                    })
                {
                    for reference in [
                        &other["x"],
                        &other["y"],
                        &other["filter"]["column"],
                        &other["options"]["scatterLabel"],
                    ] {
                        if reference["datasetId"].as_str() == Some(dataset_id.as_str()) {
                            if let Some(id) = reference["columnId"]
                                .as_str()
                                .filter(|id| schema.iter().any(|column| column.id == *id))
                            {
                                combined.insert(id.into());
                            }
                        }
                    }
                }
                let requested = if combined.len() <= 64 {
                    &combined
                } else {
                    requested
                };
                let indices = schema
                    .iter()
                    .enumerate()
                    .filter_map(|(i, column)| requested.contains(&column.id).then_some(i))
                    .collect::<Vec<_>>();
                let ids = indices
                    .iter()
                    .map(|i| runtime_ids[*i].clone())
                    .collect::<Vec<_>>();
                let metadata = indices
                    .iter()
                    .map(|i| schema[*i].clone())
                    .collect::<Vec<_>>();
                let key = serde_json::to_string(&(dataset_id, &ids))
                    .map_err(|_| invalid("Cannot identify frozen chart projection."))?;
                let source = {
                    let mut cache = capture
                        .file_chart_sources
                        .lock()
                        .map_err(|_| unavailable())?;
                    if let Some(source) = cache.get(&key) {
                        Arc::clone(source)
                    } else {
                        if cache.len() >= 288 {
                            return Err(invalid("Export projection cache is full."));
                        }
                        let runtime = capture
                            .runtime
                            .sources
                            .iter()
                            .find(|source| source.source_id == *dataset_id)
                            .ok_or_else(|| invalid("Captured source mapping is missing."))?;
                        let source = capture
                            .sources
                            .get(dataset_id)
                            .and_then(|(_, _, data)| data.clone())
                            .ok_or_else(|| invalid("Captured source is no longer available."))?;
                        let operation = self
                            .operations
                            .lock()
                            .map_err(|_| unavailable())?
                            .get(&capture.operation_id)
                            .cloned()
                            .ok_or_else(|| invalid("The export operation expired."))?;
                        let source = context.query.capture_notebook_file_with_plan(
                            &runtime.document_id,
                            &runtime.session_id,
                            source,
                            capture.file_plans.get(dataset_id),
                            &ids,
                            &columns(&metadata),
                            &capture.cancel,
                            &mut |status| {
                                operation.update(
                                    "export",
                                    status.source_read_bytes,
                                    &format!("Preparing chart data: {} rows", status.rows_scanned),
                                )
                            },
                        )?;
                        cache.insert(key, Arc::clone(&source));
                        source
                    }
                };
                Some(notebook_snapshot::chart_reader(source, &ids)?)
            };
            let reader = reader.map(|inner| {
                Arc::new(CancelReader {
                    inner,
                    cancel: Arc::clone(&capture.cancel),
                }) as Arc<dyn CopyRowReader>
            });
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
            let overview = loop {
                transaction::check(&capture.cancel)?;
                let result = if let Some(block) = capture.blocks.get(dataset_id) {
                    context.charts.compute_notebook_block(&request, block)
                } else {
                    context.charts.compute_notebook_reader(
                        &request,
                        reader
                            .clone()
                            .ok_or_else(|| invalid("Captured chart reader is unavailable."))?,
                    )
                };
                match result {
                    Err(error)
                        if error.message
                            == "Too many chart operations are running. Try again shortly."
                            && std::time::Instant::now() < deadline =>
                    {
                        std::thread::sleep(std::time::Duration::from_millis(25))
                    }
                    other => {
                        transaction::check(&capture.cancel)?;
                        break other?;
                    }
                }
            };
            let detail = if extent == "current" {
                saved_detail(card)?
            } else {
                None
            };
            if let Some(detail) = detail {
                let data = if let Some(block) = capture.blocks.get(dataset_id) {
                    context.charts.compute_notebook_block_detail(
                        &request,
                        block,
                        &detail,
                        Some(context.query.chart_detail_temp()),
                    )?
                } else {
                    context.charts.compute_notebook_reader_detail(
                        &request,
                        reader.ok_or_else(|| invalid("Captured chart reader is unavailable."))?,
                        &detail,
                        Some(context.query.chart_detail_temp()),
                    )?
                };
                transaction::check(&capture.cancel)?;
                Ok(RenderedCard {
                    data,
                    overview_data: Some(overview),
                })
            } else {
                Ok(RenderedCard {
                    data: overview,
                    overview_data: None,
                })
            }
        })();
        if let Ok(mut jobs) = capture.jobs.lock() {
            jobs.remove(request_id);
        }
        if capture.cancel.load(Ordering::Acquire) {
            invalidate_capture_details(context.charts, capture_id, &capture);
        }
        outcome
    }
}

fn saved_detail(card: &Value) -> Result<Option<ChartDetail>, DataError> {
    let Some(detail) = card.get("semanticDetail").filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    serde_json::from_value(detail.clone())
        .map(Some)
        .map_err(|_| invalid("Saved chart inspection range is invalid."))
}
fn numeric(kind: &str) -> bool {
    matches!(
        kind.to_ascii_lowercase()
            .split(['(', '<'])
            .next()
            .unwrap_or("")
            .trim(),
        "int8"
            | "int16"
            | "int32"
            | "int64"
            | "uint8"
            | "uint16"
            | "uint32"
            | "uint64"
            | "integer"
            | "bigint"
            | "ubigint"
            | "hugeint"
            | "smallint"
            | "tinyint"
            | "utinyint"
            | "usmallint"
            | "uinteger"
            | "float32"
            | "float64"
            | "float"
            | "double"
            | "real"
            | "decimal"
            | "decimal128"
            | "decimal256"
            | "numeric"
    )
}
fn chart_request(
    card: &Value,
    id: &str,
    column: &dyn Fn(&Value) -> Result<String, DataError>,
) -> Result<ChartRequest, DataError> {
    let kind = card["kind"]
        .as_str()
        .ok_or_else(|| invalid("Choose a chart type before exporting."))?;
    let options = &card["options"];
    let x = column(&card["x"])?;
    let y = if card["y"].is_null() {
        None
    } else {
        Some(column(&card["y"])?)
    };
    let mut request = json!({"requestId":id,"source":{"kind":"file","documentId":"notebook-export","sessionId":"notebook-export"},"kind":kind,"x":x,"y":y});
    let x_numeric = card["x"]["logicalType"].as_str().is_some_and(numeric);
    if (matches!(kind, "scatter" | "line") && x_numeric) || kind == "histogram" {
        if let Some(scale) = options.get("xScale") {
            request["xScale"] = scale.clone();
        }
    }
    if matches!(kind, "scatter" | "line" | "box" | "violin") {
        if let Some(scale) = options.get("yScale") {
            request["yScale"] = scale.clone();
        }
    }
    if !card["filter"].is_null() {
        request["filter"] = json!({"columnId":column(&card["filter"]["column"])?,"equals":card["filter"]["equals"]});
    }
    if kind == "histogram" {
        for key in ["histogram", "histogramRange"] {
            if let Some(value) = options.get(key) {
                request[key] = value.clone();
            }
        }
    }
    if kind == "violin" {
        if let Some(value) = options.get("violinBandwidth") {
            request["violinBandwidth"] = value.clone();
        }
    }
    if kind == "scatter" {
        if let Some(reference) = options.get("scatterLabel").filter(|value| !value.is_null()) {
            request["scatterLabel"] = json!(column(reference)?);
        }
    }
    if kind == "box" {
        request["whiskers"] = options.get("whiskers").cloned().unwrap_or(json!("iqr"));
    }
    if kind == "line" {
        if let Some(line) = options
            .get("line")
            .filter(|line| line["aggregate"] != "raw")
        {
            let mut line = line.clone();
            let bucketable = card["x"]["logicalType"].as_str().is_some_and(|kind| {
                ["date", "timestamp", "datetime", "duration"]
                    .iter()
                    .any(|prefix| kind.to_ascii_lowercase().starts_with(prefix))
            });
            if !bucketable {
                if let Some(fields) = line.as_object_mut() {
                    fields.remove("bucketSeconds");
                }
            }
            request["line"] = line;
        }
    }
    if kind == "bar" {
        request["bar"] = json!({"aggregate":options.pointer("/bar/aggregate").cloned().unwrap_or(json!(if card["y"].is_null(){"count"}else{"sum"})),"sort":options.pointer("/bar/sort").cloned().unwrap_or(json!("category")),"limit":options.pointer("/bar/limit").cloned().unwrap_or(json!(32))});
    }
    serde_json::from_value(request)
        .map_err(|error| invalid(format!("Captured chart settings are invalid: {error}")))
}

#[cfg(test)]
mod request_id_tests {
    use super::*;
    #[test]
    fn notebook_export_request_id_shared_wire_boundaries() {
        let bytes = std::fs::read(
            crate::notebook::tests::root().join("fixtures/phase-26/export-request-id-cases.json"),
        )
        .unwrap();
        let cases: Vec<Value> = serde_json::from_slice(&bytes).unwrap();
        for case in cases {
            assert_eq!(
                valid_export_chart_request_id(case["id"].as_str().unwrap()),
                case["accepted"].as_bool().unwrap(),
                "{}",
                case["name"]
            );
        }
    }
}
