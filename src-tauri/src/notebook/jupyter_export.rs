//! Project only disclosed analysis columns, then stream a portable Jupyter ZIP.
use super::*;
use crate::data::notebook_snapshot::{self, SnapshotFile};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

#[cfg(test)]
#[path = "jupyter_export_tests.rs"]
mod tests;

impl NotebookManager {
    pub fn export_jupyter(
        &self,
        context: &Context<'_>,
        request: JupyterRequest,
        path: &str,
    ) -> Result<bool, DataError> {
        let operation = self.begin(&request.operation_id)?;
        let mut capture_id = None;
        let outcome = (|| {
            let grant = self.authorized(path, "jupyter")?;
            protect_destination(context, &grant.path)?;
            if grant
                .path
                .extension()
                .is_none_or(|e| !e.eq_ignore_ascii_case("zip"))
            {
                return Err(invalid("Use a .zip destination for the Jupyter bundle."));
            }
            let mode = request.options["mode"]
                .as_str()
                .filter(|mode| matches!(*mode, "currentResults" | "rerunSources"))
                .ok_or_else(|| invalid("Choose a Jupyter export mode."))?;
            let cards = request
                .cards
                .as_array()
                .ok_or_else(|| invalid("Jupyter chart data must be a bounded array."))?;
            if cards.len() > 288
                || serde_json::to_vec(&request.cards)
                    .map_err(|_| invalid("Cannot serialize exported chart data."))?
                    .len()
                    > 32 * 1024 * 1024
            {
                return Err(invalid(
                    "Jupyter chart data exceeds the 32 MiB export allowance.",
                ));
            }
            let selected = request.options["sheetIds"]
                .as_array()
                .ok_or_else(|| invalid("Choose at least one sheet to export."))?
                .iter()
                .filter_map(Value::as_str)
                .collect::<HashSet<_>>();
            if selected.is_empty() || selected.len() > 12 {
                return Err(invalid("Choose 1..12 sheets to export."));
            }
            let existing_capture = request
                .capture_id
                .as_ref()
                .map(|id| {
                    self.captures
                        .lock()
                        .map_err(|_| unavailable())?
                        .get(id)
                        .cloned()
                        .ok_or_else(|| invalid("The export capture was released or expired."))
                })
                .transpose()?;
            if existing_capture.as_ref().is_some_and(|capture| {
                capture.workspace.id != request.workspace.id
                    || capture.operation_id != request.operation_id
            }) {
                return Err(invalid(
                    "Export capture does not match this notebook operation.",
                ));
            }
            if let Some(capture) = &existing_capture {
                transaction::check(&capture.cancel)?;
            }
            let mut workspace = existing_capture
                .as_ref()
                .map(|capture| capture.workspace.clone())
                .unwrap_or(request.workspace);
            let sheets = workspace
                .state
                .get_mut("charts")
                .and_then(Value::as_array_mut)
                .ok_or_else(|| invalid("Notebook sheet data is missing."))?;
            sheets.retain(|sheet| sheet["id"].as_str().is_some_and(|id| selected.contains(id)));
            let first_sheet = sheets
                .first()
                .and_then(|sheet| sheet["id"].as_str())
                .map(str::to_owned);
            workspace.state["active"]["sheetId"] = json!(first_sheet);
            if let Some(cards) = workspace.state["active"]["selectedCards"].as_object_mut() {
                cards.retain(|id, _| selected.contains(id.as_str()));
            }
            let used = chart_dataset_columns(
                &mut workspace,
                request.options["includeLabels"].as_bool().unwrap_or(false),
            )?;
            let dataset_ids: HashSet<_> = used.keys().cloned().collect();
            workspace
                .blocks
                .retain(|block| dataset_ids.contains(&block.id));
            for result in &mut workspace.results {
                if !dataset_ids.contains(&result.id) {
                    result.snapshot = None;
                }
            }
            let originals = if mode == "rerunSources" {
                required_originals(&workspace, &dataset_ids)
            } else {
                HashSet::new()
            };
            if workspace
                .sources
                .iter()
                .any(|source| originals.contains(&source.id) && source.format == "oefH5")
            {
                return Err(invalid(
                    "Jupyter source rerun does not support OEF H5. Export current results instead.",
                ));
            }
            let capture = if let Some(capture) = existing_capture {
                capture
            } else {
                let response = self.capture_inner(
                    context,
                    CaptureRequest {
                        operation_id: request.operation_id.clone(),
                        revision: 0,
                        workspace: workspace.clone(),
                        runtime: request.runtime,
                        options: SaveOptions {
                            include_source_ids: originals.iter().cloned().collect(),
                            include_last_results: true,
                        },
                    },
                    &operation,
                )?;
                capture_id = Some(response.capture_id.clone());
                let capture = self
                    .captures
                    .lock()
                    .map_err(|_| unavailable())?
                    .get(&response.capture_id)
                    .cloned()
                    .ok_or_else(|| invalid("Jupyter capture is unavailable."))?;
                workspace = capture.workspace.clone();
                capture
            };
            let lease = Arc::new(context.query.chart_detail_temp().allocate_bounded(
                "notebook-jupyter",
                &self.next("export"),
                NOTEBOOK_TEMP_CAP,
            )?);
            if mode == "rerunSources" {
                validate_original_file_views(&capture.runtime, &used)?;
            }
            let allowance = lease.allowance_bytes();
            lease.commit_usage();
            let mut used_bytes = 0u64;
            if mode == "rerunSources" {
                for source in &mut workspace.sources {
                    if originals.contains(&source.id) {
                        let extension = match source.format.as_str() {
                            "csv" => "csv",
                            "parquet" => "parquet",
                            _ => {
                                return Err(invalid(
                                    "This original format cannot be rerun by Jupyter.",
                                ))
                            }
                        };
                        let hash = source
                            .fingerprint
                            .as_ref()
                            .and_then(|fingerprint| fingerprint.sha256.as_ref())
                            .ok_or_else(|| {
                                invalid("A required original was not captured with a content hash.")
                            })?;
                        source.entry = Some(format!("sources/{hash}/original.{extension}"));
                    }
                }
            }
            let mut payloads = HashMap::new();
            let mut assets = Vec::new();
            for (dataset_id, requested) in &used {
                operation.update(
                    "snapshot",
                    used_bytes,
                    "Preparing disclosed typed Jupyter data",
                )?;
                let output = lease.path().join(format!("{dataset_id}.parquet"));
                let check_budget = &mut |_| {
                    lease.commit_usage();
                    context
                        .query
                        .chart_detail_temp()
                        .budget_violation()?
                        .map_or(Ok(()), |message| Err(invalid(message)))?;
                    let current = fs::metadata(&output).map_or(0, |m| m.len());
                    if used_bytes.saturating_add(current) > allowance {
                        return Err(invalid("Jupyter snapshot storage allowance exceeded."));
                    }
                    operation.update(
                        "snapshot",
                        used_bytes.saturating_add(current),
                        "Preparing disclosed typed Jupyter data",
                    )
                };
                let (original_columns, rows, kind) =
                    if let Some(result) = capture
                        .workspace
                        .results
                        .iter()
                        .find(|r| r.id == *dataset_id)
                    {
                        let runtime = capture
                            .runtime
                            .results
                            .iter()
                            .find(|r| r.result_id == *dataset_id)
                            .ok_or_else(|| invalid("A chart result is no longer available."))?;
                        let projection = projection(&result.columns, requested)?;
                        let metadata = projection
                            .iter()
                            .map(|i| result.columns[*i].clone())
                            .collect::<Vec<_>>();
                        let runtime_columns =
                            projection
                                .iter()
                                .map(|i| {
                                    runtime.column_ids.get(*i).cloned().ok_or_else(|| {
                                        invalid("Result projection mapping changed.")
                                    })
                                })
                                .collect::<Result<Vec<_>, _>>()?;
                        capture
                            .sql
                            .get(dataset_id)
                            .ok_or_else(|| invalid("A chart result was not captured."))?
                            .write_parquet(
                                &output,
                                &runtime_columns,
                                &columns(&metadata),
                                None,
                                &operation.cancel,
                                check_budget,
                            )?;
                        (metadata, result.row_count, "snapshot")
                    } else if let Some(block) = capture
                        .workspace
                        .blocks
                        .iter()
                        .find(|b| b.id == *dataset_id)
                    {
                        let base = lease.path().join(format!("{dataset_id}-base.parquet"));
                        capture
                            .blocks
                            .get(dataset_id)
                            .ok_or_else(|| invalid("A chart selection was not captured."))?
                            .write_parquet(&base, &operation.cancel, &mut |_| {
                                lease.commit_usage();
                                context
                                    .query
                                    .chart_detail_temp()
                                    .budget_violation()?
                                    .map_or(Ok(()), |message| Err(invalid(message)))
                            })?;
                        let source = SnapshotFile::open_checked(
                            &base,
                            &columns(&block.columns),
                            block.row_count,
                            Some(lease.clone()),
                            &operation.cancel,
                        )?;
                        let projection = projection(&block.columns, requested)?;
                        let metadata = projection
                            .iter()
                            .map(|i| block.columns[*i].clone())
                            .collect::<Vec<_>>();
                        notebook_snapshot::write_parquet(
                            &source,
                            &output,
                            &projection,
                            &columns(&metadata),
                            None,
                            &operation.cancel,
                            check_budget,
                        )?;
                        drop(source);
                        fs::remove_file(&base).map_err(|e| transaction::io(&base, e))?;
                        (metadata, block.row_count, "snapshot")
                    } else {
                        let source = capture
                            .workspace
                            .sources
                            .iter()
                            .find(|s| s.id == *dataset_id)
                            .ok_or_else(|| invalid("Chart source metadata is missing."))?;
                        if mode == "rerunSources" {
                            continue;
                        }
                        let runtime = capture
                            .runtime
                            .sources
                            .iter()
                            .find(|s| s.source_id == *dataset_id)
                            .ok_or_else(|| {
                                invalid("Locate the chart source before exporting current results.")
                            })?;
                        let data = capture
                            .sources
                            .get(dataset_id)
                            .and_then(|(_, _, data)| data.clone())
                            .ok_or_else(|| invalid("The chart source could not be pinned."))?;
                        let projection = projection(&source.columns, requested)?;
                        let metadata = projection
                            .iter()
                            .map(|i| source.columns[*i].clone())
                            .collect::<Vec<_>>();
                        let runtime_columns =
                            projection
                                .iter()
                                .map(|i| {
                                    runtime.column_ids.get(*i).cloned().ok_or_else(|| {
                                        invalid("Source projection mapping changed.")
                                    })
                                })
                                .collect::<Result<Vec<_>, _>>()?;
                        let source = context.query.capture_notebook_file_with_plan(
                            &runtime.document_id,
                            &runtime.session_id,
                            data,
                            capture.file_plans.get(dataset_id),
                            &runtime_columns,
                            &columns(&metadata),
                            &operation.cancel,
                            &mut |status| {
                                operation.update(
                                    "export",
                                    status.source_read_bytes,
                                    &format!("Preparing chart data: {} rows", status.rows_scanned),
                                )
                            },
                        )?;
                        let rows = source.row_count();
                        let indices = (0..metadata.len()).collect::<Vec<_>>();
                        notebook_snapshot::write_parquet(
                            source.as_ref(),
                            &output,
                            &indices,
                            &columns(&metadata),
                            None,
                            &operation.cancel,
                            check_budget,
                        )?;
                        (metadata, rows, "snapshot")
                    };
                let fingerprint = transaction::digest(&output, &operation.cancel)?;
                used_bytes = used_bytes.saturating_add(model::integer(&fingerprint.bytes)?);
                let entry = format!("data/snapshots/{dataset_id}.parquet");
                let mut projected = original_columns;
                for (i, column) in projected.iter_mut().enumerate() {
                    column.ordinal = i;
                }
                replace_dataset_columns(&mut workspace, dataset_id, &projected);
                if let Some(result) = workspace
                    .results
                    .iter_mut()
                    .find(|result| result.id == *dataset_id)
                {
                    if let Some(snapshot) = &mut result.snapshot {
                        snapshot.bytes = Some(fingerprint.bytes.clone());
                        snapshot.sha256 = Some(fingerprint.sha256.clone());
                    }
                }
                if let Some(block) = workspace
                    .blocks
                    .iter_mut()
                    .find(|block| block.id == *dataset_id)
                {
                    block.snapshot.bytes = Some(fingerprint.bytes.clone());
                    block.snapshot.sha256 = Some(fingerprint.sha256.clone());
                }
                let record = json!({"datasetId":dataset_id,"entry":entry,"columns":projected,"kind":kind,"rowCount":rows,"bytes":fingerprint.bytes,"sha256":fingerprint.sha256});
                assets.push(record);
                payloads.insert(entry, (output, fingerprint));
            }
            if mode == "rerunSources" {
                for source in &workspace.sources {
                    if !originals.contains(&source.id) {
                        continue;
                    }
                    let entry = source.entry.as_ref().ok_or_else(|| {
                        invalid(
                            "A required original source is missing. Locate it before exporting.",
                        )
                    })?;
                    let (path, _file, _owner) = capture
                        .sources
                        .get(&source.id)
                        .ok_or_else(|| invalid("A required original source was not captured."))?;
                    let fingerprint = transaction::digest(path, &operation.cancel)?;
                    if source.fingerprint.as_ref().and_then(|f| f.sha256.as_ref())
                        != Some(&fingerprint.sha256)
                    {
                        return Err(invalid("Original source changed during Jupyter export."));
                    }
                    let entry = format!("data/{entry}");
                    assets.push(json!({"datasetId":source.id,"entry":entry,"columns":source.columns,"kind":"original","rowCount":source.row_count}));
                    payloads
                        .entry(entry)
                        .or_insert_with(|| (path.clone(), fingerprint));
                }
            }
            sanitize_shared_model(&mut workspace, &request.options, &used, mode);
            let renamed =
                super::super::jupyter::rename_assets(&workspace, &request.options, &mut assets)?;
            let mut human_payloads = HashMap::new();
            for (entry, payload) in payloads {
                let name = renamed
                    .get(&entry)
                    .ok_or_else(|| invalid("Included notebook data has no readable filename."))?;
                if human_payloads.insert(name.clone(), payload).is_some() {
                    return Err(invalid("Readable notebook filenames collided."));
                }
            }
            let payloads = human_payloads;
            let mut options = request.options;
            options["_assets"] = Value::Array(assets);
            transaction::check(&capture.cancel)?;
            let text_files =
                super::super::jupyter::text_files(&workspace, &request.cards, &options)?;
            if text_files.values().map(Vec::len).sum::<usize>() > 48 * 1024 * 1024 {
                return Err(invalid(
                    "Jupyter text metadata exceeds the 48 MiB export allowance.",
                ));
            }
            let mut transaction =
                transaction::Transaction::begin(&grant.path, grant.expected, &operation.cancel)?;
            let mut zip = ZipWriter::new(transaction.file());
            let file_options = SimpleFileOptions::default()
                .compression_method(CompressionMethod::Stored)
                .large_file(true)
                .unix_permissions(0o600);
            let free = fs2::available_space(
                grant
                    .path
                    .parent()
                    .ok_or_else(|| invalid("Invalid Jupyter destination."))?,
            )
            .map_err(|e| transaction::io(&grant.path, e))?
            .saturating_sub(crate::storage::QUERY_TEMP_SAFETY_RESERVE_BYTES);
            let mut bytes = 0u64;
            for (name, text) in text_files {
                archive::safe_entry(&name)?;
                zip.start_file(name, file_options)
                    .map_err(|e| invalid(e.to_string()))?;
                for chunk in text.chunks(transaction::IO_BYTES) {
                    transaction::check(&operation.cancel)?;
                    bytes = bytes.saturating_add(chunk.len() as u64);
                    if bytes > free {
                        return Err(invalid(
                            "Not enough free disk space for the Jupyter bundle.",
                        ));
                    }
                    zip.write_all(chunk)
                        .map_err(|e| transaction::io(&grant.path, e))?;
                    operation.update("export", bytes, "Writing Jupyter notebook bundle")?;
                }
            }
            for (name, (path, expected)) in payloads {
                archive::safe_entry(&name)?;
                transaction::check(&operation.cancel)?;
                if transaction::digest(&path, &operation.cancel)? != expected {
                    return Err(invalid("Jupyter data changed before bundle publication."));
                }
                zip.start_file(name, file_options)
                    .map_err(|e| invalid(e.to_string()))?;
                let mut input = File::open(&path).map_err(|e| transaction::io(&path, e))?;
                let (written, hash) = transaction::copy_bounded(
                    &mut input,
                    &mut zip,
                    model::integer(&expected.bytes)?.min(free.saturating_sub(bytes)),
                    &operation.cancel,
                    &mut |current| {
                        operation.update(
                            "export",
                            bytes.saturating_add(current),
                            "Writing Jupyter notebook data",
                        )
                    },
                )?;
                if hash != expected.sha256
                    || transaction::digest(&path, &operation.cancel)? != expected
                {
                    return Err(invalid(
                        "Jupyter data changed while the bundle was being written.",
                    ));
                }
                bytes = bytes.saturating_add(written);
            }
            zip.finish().map_err(|e| invalid(e.to_string()))?;
            protect_destination(context, &grant.path)?;
            operation.update("commit", bytes, "Publishing Jupyter notebook bundle")?;
            transaction.commit(&operation.cancel)?;
            Ok(true)
        })();
        if let Some(id) = capture_id {
            let _ = self.release_capture(&id, context.charts);
        }
        operation.finish(&outcome.as_ref().map(|_| ()).map_err(Clone::clone));
        outcome
    }
}

fn projection(columns: &[Column], wanted: &HashSet<String>) -> Result<Vec<usize>, DataError> {
    let projection = columns
        .iter()
        .enumerate()
        .filter_map(|(i, c)| wanted.contains(&c.id).then_some(i))
        .collect::<Vec<_>>();
    if projection.is_empty() || projection.len() != wanted.len() || projection.len() > 64 {
        return Err(invalid(
            "The disclosed chart projection is invalid or exceeds 64 columns.",
        ));
    }
    Ok(projection)
}
fn replace_dataset_columns(workspace: &mut Workspace, id: &str, columns: &[Column]) {
    if let Some(source) = workspace.sources.iter_mut().find(|s| s.id == id) {
        source.columns = columns.to_vec();
    }
    if let Some(result) = workspace.results.iter_mut().find(|s| s.id == id) {
        result.columns = columns.to_vec();
    }
    if let Some(block) = workspace.blocks.iter_mut().find(|s| s.id == id) {
        block.columns = columns.to_vec();
    }
}
fn validate_original_file_views(
    runtime: &RuntimeMap,
    used: &HashMap<String, HashSet<String>>,
) -> Result<(), DataError> {
    if runtime
        .sources
        .iter()
        .any(|source| used.contains_key(&source.source_id) && source.query_id.is_some())
    {
        return Err(invalid("This file chart uses a filtered/sorted source view whose plan is not included for original-source replay. Choose Current results to preserve its captured rows and order."));
    }
    Ok(())
}
pub(super) fn chart_dataset_columns(
    workspace: &mut Workspace,
    include_labels: bool,
) -> Result<HashMap<String, HashSet<String>>, DataError> {
    let mut used: HashMap<String, HashSet<String>> = HashMap::new();
    let tabs = workspace.state["sql"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let schemas: HashMap<_, _> = workspace
        .sources
        .iter()
        .map(|s| (s.id.clone(), s.columns.clone()))
        .chain(
            workspace
                .results
                .iter()
                .map(|s| (s.id.clone(), s.columns.clone())),
        )
        .chain(
            workspace
                .blocks
                .iter()
                .map(|s| (s.id.clone(), s.columns.clone())),
        )
        .collect();
    for sheet in workspace.state["charts"]
        .as_array_mut()
        .into_iter()
        .flatten()
    {
        for card in sheet["cards"].as_array_mut().into_iter().flatten() {
            if card["kind"].is_null() {
                continue;
            }
            let binding = &card["binding"];
            let id = match binding["kind"].as_str() {
                Some("file") => binding["sourceId"].as_str(),
                Some("pinned") => binding["resultId"].as_str(),
                Some("block") => binding["blockId"].as_str(),
                Some("follow") => tabs
                    .iter()
                    .find(|tab| tab["id"] == binding["tabId"])
                    .and_then(|tab| tab["lastResultId"].as_str()),
                _ => None,
            }
            .ok_or_else(|| invalid("A configured chart has no available data source."))?
            .to_owned();
            let schema = schemas
                .get(&id)
                .ok_or_else(|| invalid("Chart source schema is missing."))?;
            let kind = card["kind"].as_str().unwrap_or("");
            let count_bar = kind == "bar"
                && card
                    .pointer("/options/bar/aggregate")
                    .and_then(Value::as_str)
                    .unwrap_or(if card["y"].is_null() { "count" } else { "sum" })
                    == "count";
            let no_y = kind == "histogram" || count_bar;
            let no_label = kind != "scatter" || !include_labels;
            if no_y {
                card["y"] = Value::Null;
            }
            if no_label {
                if let Some(options) = card["options"].as_object_mut() {
                    options.remove("scatterLabel");
                }
            }
            for pointer in ["/x", "/y", "/filter/column", "/options/scatterLabel"] {
                let Some(reference) = card.pointer_mut(pointer).filter(|value| !value.is_null())
                else {
                    continue;
                };
                let matches = schema
                    .iter()
                    .filter(|column| {
                        Some(column.name.as_str()) == reference["name"].as_str()
                            && Some(column.logical_type.as_str())
                                == reference["logicalType"].as_str()
                    })
                    .collect::<Vec<_>>();
                let column=if reference["datasetId"].as_str()==Some(&id){schema.iter().find(|column|Some(column.id.as_str())==reference["columnId"].as_str()&&Some(column.name.as_str())==reference["name"].as_str()&&Some(column.logical_type.as_str())==reference["logicalType"].as_str())}else if matches.len()==1{matches.first().copied()}else{None}.ok_or_else(||invalid("A chart column is missing, ambiguous or differently typed. Select it before exporting."))?;
                reference["datasetId"] = json!(id);
                reference["columnId"] = json!(column.id);
                reference["ordinal"] = json!(column.ordinal);
                used.entry(id.clone())
                    .or_default()
                    .insert(column.id.clone());
            }
        }
    }
    if used.is_empty() {
        return Err(invalid(
            "Choose a sheet with at least one configured chart.",
        ));
    }
    Ok(used)
}
fn required_originals(workspace: &Workspace, used: &HashSet<String>) -> HashSet<String> {
    let mut originals = workspace
        .sources
        .iter()
        .filter(|source| used.contains(&source.id))
        .map(|source| source.id.clone())
        .collect::<HashSet<_>>();
    let mut results = workspace
        .results
        .iter()
        .filter(|result| used.contains(&result.id))
        .map(|result| result.id.clone())
        .collect::<HashSet<_>>();
    for block in workspace
        .blocks
        .iter()
        .filter(|block| used.contains(&block.id))
    {
        if let Some(origin) = &block.origin {
            if origin["kind"] == "file" {
                if let Some(id) = origin["sourceId"].as_str() {
                    originals.insert(id.to_owned());
                }
            } else if let Some(id) = origin["resultId"].as_str() {
                results.insert(id.to_owned());
            }
        }
    }
    for result in workspace
        .results
        .iter()
        .filter(|result| results.contains(&result.id))
    {
        for source_id in &result.referenced_source_ids {
            originals.insert(source_id.clone());
        }
    }
    originals
}
fn sanitize_shared_model(
    workspace: &mut Workspace,
    options: &Value,
    used: &HashMap<String, HashSet<String>>,
    mode: &str,
) {
    let schemas: HashMap<_, _> = workspace
        .sources
        .iter()
        .map(|s| (s.id.clone(), s.columns.clone()))
        .chain(
            workspace
                .results
                .iter()
                .map(|s| (s.id.clone(), s.columns.clone())),
        )
        .chain(
            workspace
                .blocks
                .iter()
                .map(|s| (s.id.clone(), s.columns.clone())),
        )
        .collect();
    for source in &mut workspace.sources {
        if !options["includePaths"].as_bool().unwrap_or(false) {
            source.path = None;
        }
        if mode == "currentResults" {
            source.csv = None;
            if !used.contains_key(&source.id) {
                source.columns.clear();
            }
        }
        if !options["includeSourceDescriptions"]
            .as_bool()
            .unwrap_or(false)
        {
            source.label = "Data source".into();
        }
    }
    for result in &mut workspace.results {
        if !options["includeSql"].as_bool().unwrap_or(false) {
            result.sql.clear();
        }
        if !used.contains_key(&result.id) {
            result.columns.clear();
            result.snapshot = None;
        }
    }
    if let Some(data) = workspace.state["data"].as_array_mut() {
        data.clear();
    }
    workspace.state["active"]["fileId"] = Value::Null;
    workspace.state["active"]["workspace"] = json!("charts");
    if mode == "currentResults" {
        for block in &mut workspace.blocks {
            if let Some(origin) = &mut block.origin {
                origin["plan"] = Value::Null;
            }
            if let Some(selection) = &mut block.selection {
                selection["columnIds"] = json!(block
                    .columns
                    .iter()
                    .map(|column| &column.id)
                    .collect::<Vec<_>>());
            }
        }
    }
    for tab in workspace.state["sql"].as_array_mut().into_iter().flatten() {
        tab["sql"] = if options["includeSql"].as_bool().unwrap_or(false) {
            tab["lastResultId"]
                .as_str()
                .and_then(|id| workspace.results.iter().find(|result| result.id == id))
                .map(|r| json!(r.sql))
                .unwrap_or(json!(""))
        } else {
            json!("")
        };
        tab["resultView"] = json!({"draftPlan":{"filters":[],"search":null,"sort":[],"projection":[]},"committedPlan":{"filters":[],"search":null,"sort":[],"projection":[]},"grid":{"order":[],"hidden":[],"widths":{}}});
    }
    for sheet in workspace.state["charts"]
        .as_array_mut()
        .into_iter()
        .flatten()
    {
        for card in sheet["cards"].as_array_mut().into_iter().flatten() {
            for pointer in ["/x", "/y", "/filter/column", "/options/scatterLabel"] {
                if let Some(reference) = card.pointer_mut(pointer).filter(|r| !r.is_null()) {
                    if let Some(schema) = reference["datasetId"]
                        .as_str()
                        .and_then(|id| schemas.get(id))
                    {
                        if let Some(column) = schema
                            .iter()
                            .find(|c| Some(c.id.as_str()) == reference["columnId"].as_str())
                        {
                            reference["ordinal"] = json!(column.ordinal);
                        }
                    }
                }
            }
        }
    }
}
