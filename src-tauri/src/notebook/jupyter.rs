//! Jupyter documents contain unexecuted cells and relative data paths only.
use super::model::Workspace;
use crate::domain::DataError;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[path = "jupyter_chart_cells.rs"]
mod chart_cells;
#[path = "jupyter_human.rs"]
mod human;
pub(super) use human::rename_assets;

fn py_string(value: &str) -> Result<String, DataError> {
    serde_json::to_string(value)
        .map(|s| {
            s.replace('\u{2028}', "\\u2028")
                .replace('\u{2029}', "\\u2029")
        })
        .map_err(|e| invalid(e.to_string()))
}

fn card_dataset<'a>(card: &Value, manifest: &'a Value) -> Result<(&'a str, bool), DataError> {
    let binding = &card["binding"];
    let find = |key: &str| {
        binding[key]
            .as_str()
            .ok_or_else(|| invalid("A chart data binding is missing."))
    };
    // Return an identifier owned by the manifest rather than by the input card.
    let id = match binding["kind"].as_str() {
        Some("file") => find("sourceId")?,
        Some("pinned") => find("resultId")?,
        Some("block") => find("blockId")?,
        Some("follow") => manifest["state"]["sql"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|tab| tab["id"] == binding["tabId"])
            .and_then(|tab| tab["lastResultId"].as_str())
            .ok_or_else(|| invalid("The followed SQL result is unavailable."))?,
        _ => {
            return Err(invalid(
                "An unavailable chart cannot be exported to Jupyter.",
            ))
        }
    };
    let stored = ["sources", "results", "blocks"]
        .iter()
        .find_map(|key| {
            manifest[*key]
                .as_array()
                .into_iter()
                .flatten()
                .find(|item| item["id"].as_str() == Some(id))
                .and_then(|item| item["id"].as_str())
        })
        .ok_or_else(|| invalid("Chart data metadata is missing."))?;
    Ok((stored, binding["kind"] == "follow"))
}

fn registration_columns(
    source: &Value,
    ordinal: bool,
) -> Result<(Vec<String>, Vec<String>), DataError> {
    let columns = source["columns"]
        .as_array()
        .ok_or_else(|| invalid("SQL source columns are missing."))?;
    let visible = source
        .pointer("/csv/profile/columns")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter(|p| p["targetType"] != "skip")
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let mut ids = Vec::new();
    let mut names = Vec::new();
    for column in columns {
        let id = column["id"]
            .as_str()
            .ok_or_else(|| invalid("Missing SQL column ID."))?;
        ids.push(id.to_owned());
        if ordinal {
            let position: usize = id
                .strip_prefix('c')
                .and_then(|v| v.parse().ok())
                .ok_or_else(|| invalid("Invalid ordinal SQL column ID."))?;
            let physical = if visible.is_empty() {
                position
            } else {
                visible
                    .get(position)
                    .and_then(|p| p["sourceIndex"].as_u64())
                    .and_then(|n| usize::try_from(n).ok())
                    .ok_or_else(|| invalid("CSV ordinal mapping is missing."))?
            };
            names.push(format!("c{}", physical + 1));
        } else {
            names.push(
                column["name"]
                    .as_str()
                    .ok_or_else(|| invalid("SQL column label is missing."))?
                    .to_owned(),
            );
        }
    }
    let unique = names
        .iter()
        .map(|s| s.to_ascii_lowercase())
        .collect::<HashSet<_>>();
    if unique.len() != names.len() || names.iter().any(String::is_empty) {
        return Err(invalid(
            "Ambiguous or blank SQL source labels require ordinal column mode.",
        ));
    }
    Ok((ids, names))
}

fn invalid(message: impl Into<String>) -> DataError {
    DataError::invalid_request(message)
}
fn json_bytes(value: &Value) -> Result<Vec<u8>, DataError> {
    serde_json::to_vec_pretty(value).map_err(|e| invalid(e.to_string()))
}
fn code(source: impl Into<String>, id: usize) -> Value {
    json!({"id":format!("dvnb-{id}"),"cell_type":"code","metadata":{},"source":source.into(),"execution_count":null,"outputs":[]})
}
fn markdown(source: impl Into<String>, id: usize) -> Value {
    json!({"id":format!("dvnb-{id}"),"cell_type":"markdown","metadata":{},"source":source.into()})
}

fn validate_csv_replay(source: &super::model::Source) -> Result<(), DataError> {
    let unsupported = || {
        invalid(format!("CSV '{}' has parsing settings or a logical type that cannot be reproduced exactly in Python. Choose Current results export.",source.label))
    };
    let csv = source.csv.as_ref().ok_or_else(unsupported)?;
    if !csv.get("headerUsed").is_some_and(Value::is_boolean) {
        return Err(unsupported());
    }
    for profile in csv
        .pointer("/profile/columns")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        for format in profile
            .get("temporalFormats")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            if !matches!(
                format.as_str(),
                Some(
                    "YYYY-MM-DD"
                        | "YYYY/MM/DD"
                        | "DD-MM-YYYY"
                        | "YYYY-MM-DDTHH:mm:ss"
                        | "YYYY-MM-DD HH:mm:ss"
                        | "YYYY-MM-DDTHH:mm:ssZ"
                        | "YYYY-MM-DD HH:mm:ssZ"
                )
            ) {
                return Err(unsupported());
            }
        }
    }
    for column in &source.columns {
        let kind = column.logical_type.to_ascii_lowercase().replace(' ', "");
        if !matches!(
            kind.as_str(),
            "utf8"
                | "largeutf8"
                | "string"
                | "text"
                | "varchar"
                | "boolean"
                | "bool"
                | "int64"
                | "bigint"
                | "integer"
                | "uint64"
                | "ubigint"
                | "float64"
                | "float"
                | "double"
                | "decimal"
                | "date"
                | "date32"
                | "date32(day)"
        ) && !kind.starts_with("decimal(")
            && !kind.starts_with("decimal128(")
            && !kind.starts_with("timestamp")
            && !kind.starts_with("duration")
        {
            return Err(unsupported());
        }
    }
    Ok(())
}

pub fn text_files(
    workspace: &Workspace,
    cards: &Value,
    options: &Value,
) -> Result<HashMap<String, Vec<u8>>, DataError> {
    let mode = options
        .get("mode")
        .and_then(Value::as_str)
        .ok_or_else(|| invalid("Choose a Jupyter export mode."))?;
    if !matches!(mode, "currentResults" | "rerunSources") {
        return Err(invalid("Unsupported Jupyter export mode."));
    }
    let include_sql = options.get("includeSql").and_then(Value::as_bool) == Some(true);
    if mode == "rerunSources" && !include_sql {
        return Err(invalid("Rerunning from sources requires sharing the executed SQL. Enable Include SQL or export current results."));
    }
    let selected: HashSet<_> = options
        .get("sheetIds")
        .and_then(Value::as_array)
        .ok_or_else(|| invalid("Choose a sheet to export."))?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let mut manifest = serde_json::to_value(workspace).map_err(|e| invalid(e.to_string()))?;
    let mut wanted = HashSet::new();
    let mut tabs = HashSet::new();
    let sheets = manifest
        .pointer_mut("/state/charts")
        .and_then(Value::as_array_mut)
        .ok_or_else(|| invalid("Notebook charts are missing."))?;
    sheets.retain(|s| {
        s.get("id")
            .and_then(Value::as_str)
            .is_some_and(|id| selected.contains(id))
    });
    let mut card_ids = HashSet::new();
    for sheet in sheets.iter() {
        for card in sheet
            .get("cards")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            if card.get("kind").is_none_or(Value::is_null) {
                continue;
            }
            let id = card
                .get("id")
                .and_then(Value::as_str)
                .ok_or_else(|| invalid("Chart ID is missing."))?;
            card_ids.insert(id.to_owned());
            if let Some(binding) = card.get("binding") {
                match binding.get("kind").and_then(Value::as_str) {
                    Some("file") => {
                        if let Some(id) = binding.get("sourceId").and_then(Value::as_str) {
                            wanted.insert(id.to_owned());
                        }
                    }
                    Some("pinned") => {
                        if let Some(id) = binding.get("resultId").and_then(Value::as_str) {
                            wanted.insert(id.to_owned());
                        }
                    }
                    Some("block") => {
                        if let Some(id) = binding.get("blockId").and_then(Value::as_str) {
                            wanted.insert(id.to_owned());
                        }
                    }
                    Some("follow") => {
                        if let Some(id) = binding.get("tabId").and_then(Value::as_str) {
                            tabs.insert(id.to_owned());
                        }
                    }
                    _ => {}
                }
            }
        }
    }
    if card_ids.is_empty() {
        return Err(invalid("Select a sheet with a configured chart."));
    }
    for tab in workspace
        .state
        .get("sql")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if tab
            .get("id")
            .and_then(Value::as_str)
            .is_some_and(|id| tabs.contains(id))
        {
            if let Some(id) = tab.get("lastResultId").and_then(Value::as_str) {
                wanted.insert(id.to_owned());
            }
        }
    }
    for block in &workspace.blocks {
        if wanted.contains(&block.id) {
            if let Some(origin) = &block.origin {
                if let Some(id) = origin.get("resultId").and_then(Value::as_str) {
                    wanted.insert(id.to_owned());
                }
            }
        }
    }
    if mode == "rerunSources" {
        for result in &workspace.results {
            if wanted.contains(&result.id) {
                for source_id in &result.referenced_source_ids {
                    wanted.insert(source_id.clone());
                }
            }
        }
        for block in &workspace.blocks {
            if wanted.contains(&block.id) {
                if let Some(origin) = &block.origin {
                    if let Some(id) = origin.get("sourceId").and_then(Value::as_str) {
                        wanted.insert(id.to_owned());
                    }
                }
            }
        }
        for source in &workspace.sources {
            if wanted.contains(&source.id) && source.format == "csv" {
                validate_csv_replay(source)?;
            }
        }
    }
    for key in ["sources", "results", "blocks"] {
        if let Some(values) = manifest.get_mut(key).and_then(Value::as_array_mut) {
            values.retain(|item| {
                item.get("id")
                    .and_then(Value::as_str)
                    .is_some_and(|id| wanted.contains(id))
            });
        }
    }
    for (source_index, source) in manifest
        .get_mut("sources")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
        .enumerate()
    {
        if options.get("includePaths").and_then(Value::as_bool) != Some(true) {
            source["path"] = Value::Null;
        }
        if options
            .get("includeSourceDescriptions")
            .and_then(Value::as_bool)
            != Some(true)
        {
            source["label"] = json!(format!("Source {}", source_index + 1));
        } else if let Some(label) = source.get("label").and_then(Value::as_str) {
            source["label"] = json!(label.split(['\\', '/']).next_back().unwrap_or(label));
        }
    }
    if let Some(sql) = manifest
        .pointer_mut("/state/sql")
        .and_then(Value::as_array_mut)
    {
        sql.retain(|tab| {
            tab.get("id")
                .and_then(Value::as_str)
                .is_some_and(|id| tabs.contains(id))
        });
        for tab in sql {
            tab["sql"] = json!("");
            tab["bindings"] = json!([]);
        }
    }
    manifest["state"]["data"] = json!([]);
    if !include_sql {
        for result in manifest
            .get_mut("results")
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            result["sql"] = json!("");
            result["bindings"] = json!([]);
        }
    } else {
        for result in manifest
            .get_mut("results")
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            let actual = result
                .get("referencedSourceIds")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            if let Some(bindings) = result.get_mut("bindings").and_then(Value::as_array_mut) {
                bindings
                    .retain(|binding| actual.iter().any(|id| Some(id) == binding.get("sourceId")));
            }
        }
    }
    let include_labels = options.get("includeLabels").and_then(Value::as_bool) == Some(true);
    for sheet in manifest
        .pointer_mut("/state/charts")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        for card in sheet
            .get_mut("cards")
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            if options.get("extent").and_then(Value::as_str) == Some("entire") {
                card["view"] = Value::Null;
                if let Some(object) = card.as_object_mut() {
                    object.remove("semanticDetail");
                    object.remove("plotDomain");
                }
            }
            if !include_labels {
                if let Some(settings) = card.get_mut("options").and_then(Value::as_object_mut) {
                    settings.remove("scatterLabel");
                }
            }
        }
    }
    if mode == "currentResults" {
        for source in manifest
            .get_mut("sources")
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            source["csv"] = Value::Null;
        }
    }
    let mut rendered = cards
        .as_array()
        .ok_or_else(|| invalid("Captured chart data is missing."))?
        .iter()
        .filter(|c| {
            c.get("cardId")
                .and_then(Value::as_str)
                .is_some_and(|id| card_ids.contains(id))
        })
        .cloned()
        .collect::<Vec<_>>();
    if rendered.len() != card_ids.len() {
        return Err(invalid("Some charts have no captured calculation data."));
    }
    for card in &mut rendered {
        if options.get("extent").and_then(Value::as_str) == Some("entire") {
            if let Some(overview) = card.get("overviewData").cloned() {
                card["data"] = overview;
            }
            if let Some(object) = card.as_object_mut() {
                object.remove("overviewData");
            }
        }
        if !include_sql {
            card["sql"] = Value::Null;
        }
        if options
            .get("includeSourceDescriptions")
            .and_then(Value::as_bool)
            != Some(true)
        {
            card["sourceDescription"] = json!("");
        } else if options.get("includePaths").and_then(Value::as_bool) != Some(true) {
            card["sourceDescription"] = json!("Included data");
        }
        if !include_labels {
            for key in ["data", "overviewData"] {
                for point in card
                    .get_mut(key)
                    .and_then(|data| data.get_mut("pointDetails"))
                    .and_then(Value::as_array_mut)
                    .into_iter()
                    .flatten()
                {
                    if let Some(object) = point.as_object_mut() {
                        object.remove("label");
                    }
                }
            }
        }
    }
    let assets = options
        .get("_assets")
        .and_then(Value::as_array)
        .ok_or_else(|| invalid("Jupyter data assets were not materialized."))?;
    for asset in assets {
        let entry = asset
            .get("entry")
            .and_then(Value::as_str)
            .ok_or_else(|| invalid("Jupyter data path is missing."))?;
        super::archive::safe_entry(entry)?;
        if !entry.starts_with("data/") {
            return Err(invalid("Jupyter data paths must be relative to data/."));
        }
    }
    let mut assets = assets.clone();
    human::rename_assets(workspace, options, &mut assets)?;
    let bundle = json!({"mode":mode,"workspace":manifest,"assets":assets,"chartData":rendered,"descriptions":options["includeSourceDescriptions"],"exportedAt":chrono::Utc::now().to_rfc3339(),"scope":options.get("extent").cloned().unwrap_or(json!("entire"))});
    let compiled = human::compile(&bundle, include_sql)?;
    let cells = compiled.cells;
    let notebook = json!({"nbformat":4,"nbformat_minor":5,"metadata":{"kernelspec":{"name":"python3","display_name":"Python 3","language":"python"},"language_info":{"name":"python","version":"3.13"},"data_viewer":{"formatVersion":1,"mode":mode,"notExecuted":true}},"cells":cells});
    let readme =
        include_str!("../../../src/notebook/python-human-readme.md").replace("{{MODE}}", mode);
    let mut files = HashMap::from([
        ("analysis.ipynb".into(), json_bytes(&notebook)?),
        ("analysis.json".into(), json_bytes(&compiled.provenance)?),
        (
            "analysis_io.py".into(),
            include_bytes!("../../../src/notebook/python_io.py").to_vec(),
        ),
        (
            "requirements.txt".into(),
            include_str!("../../../src/notebook/python-requirements.txt")
                .trim_start_matches('\u{feff}')
                .as_bytes()
                .to_vec(),
        ),
        ("README.md".into(), readme.into_bytes()),
        (
            "execute_notebook.py".into(),
            include_bytes!("../../../src/notebook/execute_notebook.py").to_vec(),
        ),
    ]);
    files.extend(compiled.readers);
    Ok(files)
}

#[cfg(test)]
mod readable_tests {
    use super::*;

    pub(super) fn workspace() -> Workspace {
        let columns =
            json!([{"id":"c7","ordinal":0,"name":"dup","logicalType":"Int64","nullable":true}]);
        let axis = json!({"datasetId":"result-readable","columnId":"c7","ordinal":0,"name":"dup","logicalType":"Int64"});
        serde_json::from_value(json!({
            "format":"Data Viewer Notebook","formatVersion":1,"id":"notebook-readable",
            "createdAt":"2026-12-07T00:00:00Z","savedAt":"2026-12-07T00:00:00Z",
            "sources":[],"blocks":[],"results":[{
                "id":"result-readable","sql":"SELECT 7 AS dup\n-- successful A, not draft B\n",
                "bindings":[],"referencedSourceIds":[],"columns":columns,"rowCount":2,
                "capturedAt":"2026-12-07T00:00:00Z","snapshot":{"entry":"snapshots/result-readable.parquet","bytes":null,"sha256":null}
            }],
            "state":{"data":[],"sql":[{"id":"tab-readable","name":"Revenue","sql":"DRAFT_B_MUST_NOT_LEAK","bindings":[],"lastResultId":"result-readable"}],
                "charts":[{"id":"sheet-readable","name":"Visible analysis","cards":[
                    {"id":"card-pinned","title":"Pinned","kind":"histogram","binding":{"kind":"pinned","resultId":"result-readable"},"x":axis,"y":null,"filter":null,"options":{"histogram":{"mode":"count","count":3}},"view":null},
                    {"id":"card-follow","title":"Follow","kind":"histogram","binding":{"kind":"follow","tabId":"tab-readable"},"x":axis,"y":null,"filter":null,"options":{"histogram":{"mode":"count","count":3}},"view":null}
                ]}]}
        })).unwrap()
    }

    pub(super) fn options(mode: &str, include_sql: bool) -> Value {
        json!({"mode":mode,"sheetIds":["sheet-readable"],"extent":"entire","includeSql":include_sql,
            "includePaths":false,"includeLabels":false,"includeSourceDescriptions":false,
            "_assets":[{"datasetId":"result-readable","entry":"data/snapshots/result-readable.parquet","kind":"snapshot","columns":[{"id":"c7","ordinal":0,"name":"dup","logicalType":"Int64","nullable":true}]}]})
    }

    pub(super) fn rendered() -> Value {
        json!([{"cardId":"card-pinned","data":{}},{"cardId":"card-follow","data":{}}])
    }

    #[test]
    fn notebook_readable_cells_show_sql_and_direct_plotly_without_runtime_or_execution_history() {
        for mode in ["currentResults", "rerunSources"] {
            let files = text_files(&workspace(), &rendered(), &options(mode, true)).unwrap();
            assert!(!files.contains_key("analysis_runtime.py"));
            let notebook: Value = serde_json::from_slice(&files["analysis.ipynb"]).unwrap();
            let cells = notebook["cells"].as_array().unwrap();
            let source = cells
                .iter()
                .filter_map(|cell| cell["source"].as_str())
                .collect::<Vec<_>>()
                .join("\n");
            for hidden in [
                "calc_chart(",
                "figure_from_data(",
                "run_saved_sql",
                "current_result_sql",
                "analysis_runtime",
                "RESULT_SPEC",
            ] {
                assert!(!source.contains(hidden), "Opaque dependency {hidden}");
                assert!(!String::from_utf8_lossy(&files["analysis_io.py"]).contains(hidden));
            }
            assert!(source.contains("sql = \"\"\"SELECT 7 AS dup\n"));
            assert!(!source.contains("DRAFT_B_MUST_NOT_LEAK"));
            assert!(source.contains("go.Figure("));
            for internal in [
                "WORKSPACE",
                "DATASETS",
                "FRAMES",
                "REPLAY_RESULTS",
                "result-readable",
                "tab-readable",
                "card-pinned",
                "card-follow",
                "c7",
            ] {
                assert!(
                    !String::from_utf8_lossy(&files["analysis.ipynb"]).contains(internal),
                    "Internal state leaked: {internal}"
                );
                assert!(
                    !String::from_utf8_lossy(&files["analysis.json"]).contains(internal),
                    "Internal provenance leaked: {internal}"
                );
            }
            assert!(!source.contains("analysis.json"));
            if mode == "rerunSources" {
                assert!(source.contains("connection.extract_statements(sql)"));
                assert!(source.contains("connection.execute(sql).to_arrow_table()"));
                assert!(source.contains("revenue = to_frame("));
                let inputs = cells
                    .iter()
                    .filter(|cell| cell["metadata"]["stage"] == "chart")
                    .filter_map(|cell| cell["metadata"]["input"].as_str())
                    .collect::<HashSet<_>>();
                assert!(inputs.contains("saved_revenue"));
                assert!(inputs.contains("revenue"));
            }
            for cell in cells.iter().filter(|cell| cell["cell_type"] == "code") {
                assert!(cell["execution_count"].is_null());
                assert!(cell["outputs"].as_array().unwrap().is_empty());
            }
        }
    }

    #[test]
    fn notebook_readable_sql_quoting_and_opt_out_preserve_safe_unexecuted_source() {
        let sql = "SELECT '\"; __import__(\"pathlib\").Path(\"SQL_PRIVATE_PAYLOAD_8d1f6c09\").touch(); #\u{2028}' AS dup\n-- slash \\ and newline\n";
        let assignment = human::multiline(sql);
        assert!(assignment.starts_with("sql = \"\"\"SELECT"));
        assert!(assignment.contains("\\u2028"));
        let quoted = py_string(sql).unwrap();
        assert_eq!(serde_json::from_str::<String>(&quoted).unwrap(), sql);
        let mut model = workspace();
        model.results[0].sql = sql.into();
        let files = text_files(&model, &rendered(), &options("currentResults", false)).unwrap();
        for bytes in files.values() {
            assert!(!String::from_utf8_lossy(bytes).contains("SQL_PRIVATE_PAYLOAD_8d1f6c09"));
            assert!(!String::from_utf8_lossy(bytes).contains("DRAFT_B_MUST_NOT_LEAK"));
        }
    }

    #[test]
    fn notebook_readable_sql_aliases_keep_original_csv_skip_ordinals_and_reject_ambiguous_names() {
        let source = json!({"columns":[{"id":"c0","name":""},{"id":"c1","name":""}],"csv":{"profile":{"columns":[{"sourceIndex":0,"targetType":"skip"},{"sourceIndex":1,"targetType":"text"},{"sourceIndex":4,"targetType":"text"}]}}});
        let (ids, names) = registration_columns(&source, true).unwrap();
        assert_eq!(ids, ["c0", "c1"]);
        assert_eq!(names, ["c2", "c5"]);
        assert!(registration_columns(&source, false)
            .unwrap_err()
            .message
            .contains("ordinal"));
    }
}
