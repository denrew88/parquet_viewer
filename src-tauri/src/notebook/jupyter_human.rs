//! Compile the app graph into ordinary files, names and executable analysis cells.
use super::{code, invalid, markdown, py_string, Workspace};
use crate::domain::DataError;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[derive(Default)]
struct Names(HashSet<String>);
impl Names {
    fn take(&mut self, preferred: &str) -> String {
        let base = stem(preferred);
        let mut candidate = base.clone();
        let mut suffix = 2;
        while !self.0.insert(candidate.to_ascii_lowercase()) {
            candidate = format!("{base}_{suffix}");
            suffix += 1;
        }
        candidate
    }
}
fn stem(text: &str) -> String {
    let mut name = String::new();
    for ch in text.chars().take(90) {
        if ch.is_ascii_alphanumeric() {
            name.push(ch.to_ascii_lowercase());
        } else if !name.ends_with('_') && !name.is_empty() {
            name.push('_');
        }
    }
    let name = name.trim_matches('_');
    let mut name = if name.is_empty() {
        "analysis_data".to_owned()
    } else {
        name.to_owned()
    };
    if name.as_bytes()[0].is_ascii_digit() {
        name = format!("data_{name}");
    }
    if matches!(
        name.as_str(),
        "con"
            | "prn"
            | "aux"
            | "nul"
            | "com1"
            | "com2"
            | "com3"
            | "com4"
            | "com5"
            | "com6"
            | "com7"
            | "com8"
            | "com9"
            | "lpt1"
            | "lpt2"
            | "lpt3"
            | "lpt4"
            | "lpt5"
            | "lpt6"
            | "lpt7"
            | "lpt8"
            | "lpt9"
            | "class"
            | "def"
            | "return"
            | "import"
            | "from"
            | "for"
            | "while"
            | "if"
            | "else"
            | "try"
            | "with"
            | "as"
            | "in"
            | "is"
            | "not"
            | "and"
            | "or"
            | "lambda"
            | "pass"
            | "yield"
            | "global"
            | "nonlocal"
            | "assert"
            | "raise"
            | "del"
            | "break"
            | "continue"
            | "finally"
            | "except"
            | "async"
            | "await"
            | "match"
            | "case"
            | "none"
            | "true"
            | "false"
    ) {
        name = format!("data_{name}");
    }
    name
}
fn literal(value: &Value) -> Result<String, DataError> {
    Ok(match value {
        Value::Null => "None".into(),
        Value::Bool(v) => if *v { "True" } else { "False" }.into(),
        Value::Number(v) => v.to_string(),
        Value::String(v) => py_string(v)?,
        Value::Array(v) => format!(
            "[{}]",
            v.iter()
                .map(literal)
                .collect::<Result<Vec<_>, _>>()?
                .join(", ")
        ),
        Value::Object(v) => format!(
            "{{{}}}",
            v.iter()
                .map(|(k, v)| Ok(format!("{}: {}", py_string(k)?, literal(v)?)))
                .collect::<Result<Vec<_>, DataError>>()?
                .join(", ")
        ),
    })
}
pub(super) fn multiline(sql: &str) -> String {
    let quote = if !sql.contains("\"\"\"") { '"' } else { '\'' };
    let delimiter = quote.to_string().repeat(3);
    let body = sql
        .replace('\\', "\\\\")
        .replace('\r', "\\r")
        .replace('\0', "\\x00")
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");
    let mut escaped = String::new();
    let mut run = 0;
    for ch in body.chars() {
        if ch == quote {
            run += 1;
            continue;
        }
        if run > 0 {
            escaped.push_str(&if run >= 3 {
                format!("\\{quote}").repeat(run)
            } else {
                quote.to_string().repeat(run)
            });
            run = 0;
        }
        escaped.push(ch);
    }
    if run > 0 {
        escaped.push_str(&format!("\\{quote}").repeat(run));
    }
    format!("sql = {delimiter}{escaped}{delimiter}\n")
}
fn basename(label: &str) -> &str {
    label.split(['/', '\\']).next_back().unwrap_or(label)
}
fn descriptor<'a>(workspace: &'a Value, id: &str) -> Option<(&'a Value, &'static str)> {
    for (key, kind) in [
        ("sources", "source"),
        ("results", "result"),
        ("blocks", "selection"),
    ] {
        if let Some(item) = workspace[key]
            .as_array()
            .into_iter()
            .flatten()
            .find(|v| v["id"].as_str() == Some(id))
        {
            return Some((item, kind));
        }
    }
    None
}
fn data_name(workspace: &Value, id: &str, descriptions: bool) -> String {
    let Some((item, kind)) = descriptor(workspace, id) else {
        return "analysis_data".into();
    };
    if kind == "source" {
        return if descriptions {
            let name = basename(item["label"].as_str().unwrap_or("source_data"));
            let base = name.rsplit_once('.').map(|(base, _)| base).unwrap_or(name);
            if base.chars().any(|ch| ch.is_ascii_alphabetic()) {
                base.to_owned()
            } else {
                format!("{base}_source")
            }
        } else {
            "source_data".into()
        };
    }
    if kind == "selection" {
        let label = item["name"].as_str().unwrap_or("Selected rows");
        return if label.eq_ignore_ascii_case("selection")
            || label.eq_ignore_ascii_case("selected rows")
        {
            "selected_rows".into()
        } else {
            format!("selected_{label}")
        };
    }
    if let Some(name) = workspace["state"]["sql"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|tab| tab["lastResultId"].as_str() == Some(id))
        .and_then(|tab| tab["name"].as_str())
    {
        let generic = name.to_ascii_lowercase();
        if !generic.starts_with("query ")
            && !generic.starts_with("sql ")
            && !generic.starts_with("query_")
        {
            return if name.chars().any(|ch| ch.is_ascii_alphabetic()) {
                name.to_owned()
            } else {
                format!("{name}_results")
            };
        }
    }
    let names = item["columns"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|c| c["name"].as_str())
        .filter(|s| !s.is_empty())
        .take(2)
        .collect::<Vec<_>>();
    if names.is_empty() {
        "query_results".into()
    } else {
        format!("{}_results", names.join("_"))
    }
}

/// Shared with the native ZIP writer: only disclosed labels influence filenames.
pub(crate) fn rename_assets(
    workspace: &Workspace,
    options: &Value,
    assets: &mut [Value],
) -> Result<HashMap<String, String>, DataError> {
    let model = serde_json::to_value(workspace).map_err(|e| invalid(e.to_string()))?;
    rename_value_assets(&model, options, assets)
}
fn rename_value_assets(
    workspace: &Value,
    options: &Value,
    assets: &mut [Value],
) -> Result<HashMap<String, String>, DataError> {
    let descriptions = options["includeSourceDescriptions"]
        .as_bool()
        .unwrap_or(false);
    let mut ranks = HashMap::new();
    for key in ["sources", "results", "blocks"] {
        for item in workspace[key].as_array().into_iter().flatten() {
            if let Some(id) = item["id"].as_str() {
                let rank = ranks.len();
                ranks.insert(id.to_owned(), rank);
            }
        }
    }
    assets.sort_by_key(|asset| {
        asset["datasetId"]
            .as_str()
            .and_then(|id| ranks.get(id))
            .copied()
            .unwrap_or(usize::MAX)
    });
    let mut names = Names::default();
    let mut remap = HashMap::<String, String>::new();
    for asset in assets {
        let old = asset["entry"]
            .as_str()
            .ok_or_else(|| invalid("Missing included data file."))?
            .to_owned();
        let id = asset["datasetId"]
            .as_str()
            .ok_or_else(|| invalid("Missing included data."))?;
        let new = if let Some(existing) = remap.get(&old) {
            existing.clone()
        } else {
            let extension = if asset["kind"] == "original" {
                descriptor(workspace, id)
                    .and_then(|(v, _)| v["format"].as_str())
                    .unwrap_or("parquet")
            } else {
                "parquet"
            };
            if !matches!(extension, "csv" | "parquet") {
                return Err(invalid("Unsupported original notebook data format."));
            }
            let candidate = format!(
                "data/{}.{}",
                names.take(&data_name(workspace, id, descriptions)),
                extension
            );
            super::super::archive::safe_entry(&candidate)?;
            remap.insert(old, candidate.clone());
            candidate
        };
        asset["entry"] = json!(new);
    }
    Ok(remap)
}

#[derive(Clone)]
struct Input {
    id: String,
    path: String,
    settings: String,
    input: String,
    frame: String,
    label: String,
    kind: String,
    columns: Vec<Value>,
    names: Vec<String>,
    config: Value,
    original_path: Value,
    captured_at: Value,
}
fn column_names(columns: &[Value]) -> Vec<String> {
    let labels = columns
        .iter()
        .map(|c| c["name"].as_str().unwrap_or(""))
        .collect::<Vec<_>>();
    let mut used = labels
        .iter()
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect::<HashSet<_>>();
    let mut occurrences = HashMap::<&str, usize>::new();
    labels
        .iter()
        .map(|label| {
            let count = labels.iter().filter(|other| *other == label).count();
            if !label.is_empty() && count == 1 {
                return (*label).to_owned();
            }
            let number = occurrences.entry(label).or_default();
            *number += 1;
            let base = if label.is_empty() {
                "unnamed_column"
            } else {
                label
            };
            let mut alias = format!("{base}__{number}");
            let mut collision = 2;
            while !used.insert(alias.clone()) {
                alias = format!("{base}__{number}_{collision}");
                collision += 1;
            }
            alias
        })
        .collect()
}
fn needed_ids(manifest: &Value) -> HashMap<String, HashSet<String>> {
    let mut needed = HashMap::<String, HashSet<String>>::new();
    for sheet in manifest["state"]["charts"].as_array().into_iter().flatten() {
        for card in sheet["cards"].as_array().into_iter().flatten() {
            if let Ok((id, _)) = super::card_dataset(card, manifest) {
                let values = needed.entry(id.to_owned()).or_default();
                for column in [
                    card.get("x"),
                    card.get("y"),
                    card.pointer("/filter/column"),
                    card.pointer("/options/scatterLabel"),
                ]
                .into_iter()
                .flatten()
                {
                    if let Some(name) = column["columnId"].as_str() {
                        values.insert(name.to_owned());
                    }
                }
            }
        }
    }
    needed
}
fn cell(cells: &mut Vec<Value>, source: String, stage: &str, input: Option<&str>) {
    let mut value = code(source, cells.len());
    value["metadata"] = json!({"stage":stage});
    if let Some(input) = input {
        value["metadata"]["input"] = json!(input);
    }
    cells.push(value);
}
fn md(cells: &mut Vec<Value>, text: impl Into<String>) {
    cells.push(markdown(text, cells.len()));
}
pub(super) fn safe_markdown(text: &str) -> String {
    let mut escaped = String::new();
    for ch in text.chars() {
        match ch {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '\n' => escaped.push_str("&#10;"),
            '\r' => escaped.push_str("&#13;"),
            '\u{2028}' => escaped.push_str("&#8232;"),
            '\u{2029}' => escaped.push_str("&#8233;"),
            '\\' | '`' | '*' | '_' | '#' | '!' | '|' | '{' | '}' | '(' | ')' | '[' | ']' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            _ => escaped.push(ch),
        }
    }
    escaped
}

pub(super) struct Compiled {
    pub cells: Vec<Value>,
    pub provenance: Value,
    pub readers: HashMap<String, Vec<u8>>,
}
pub(super) fn compile(bundle: &Value, include_sql: bool) -> Result<Compiled, DataError> {
    let mode = bundle["mode"]
        .as_str()
        .ok_or_else(|| invalid("Missing analysis mode."))?;
    let original = mode == "rerunSources";
    let model = &bundle["workspace"];
    let assets = bundle["assets"]
        .as_array()
        .ok_or_else(|| invalid("Included data is missing."))?;
    let needed = needed_ids(model);
    let mut variables = Names::default();
    for reserved in [
        "pd",
        "np",
        "pa",
        "go",
        "duckdb",
        "html",
        "math",
        "json",
        "path",
        "decimal",
        "fraction",
        "connection",
        "sql",
        "plot_data",
        "summary",
        "histogram",
        "fig",
        "values",
        "counts",
        "edges",
        "display",
        "open_parquet",
        "open_csv",
        "to_frame",
        "df",
        "groups",
        "stats",
        "group_column",
        "value_column",
        "lo",
        "hi",
        "shown",
        "labels",
        "point_size",
        "line_width",
        "bin_count",
        "bin_width",
        "top_n",
        "iqr_multiplier",
        "bandwidth_factor",
        "show_points",
        "filter_value",
        "len",
        "print",
        "min",
        "max",
        "float",
        "int",
        "str",
        "sum",
        "list",
        "dict",
        "enumerate",
        "range",
        "set",
        "zip",
        "bool",
        "valueerror",
        "keyerror",
        "typeerror",
    ] {
        variables.0.insert(reserved.into());
    }
    for reserved in [
        "isinstance",
        "getattr",
        "statements",
        "data",
        "title",
        "x_column",
        "y_column",
        "filter_column",
        "filter_type",
        "max_points",
        "label_column",
        "bucket_seconds",
        "rows",
        "group",
        "observations",
        "total",
        "value",
        "context",
        "xs",
        "ys",
        "previous",
        "x",
        "y",
        "line_gap",
        "padding",
        "range_min",
        "range_max",
        "heights",
        "bar_width",
        "group_keys",
        "text",
        "shares",
        "share",
        "frame",
        "q1",
        "median",
        "q3",
        "iqr",
        "inside",
        "low",
        "high",
        "box_width",
        "row",
        "curves",
        "sample",
        "grid",
        "density",
        "bandwidth",
        "maximum_count",
        "minimum_area",
        "index",
        "area",
        "width",
        "label",
        "points",
        "localcontext",
    ] {
        variables.0.insert(reserved.into());
    }
    let mut inputs = Vec::new();
    let mut readers = HashMap::new();
    for asset in assets {
        let id = asset["datasetId"]
            .as_str()
            .ok_or_else(|| invalid("Missing input identity."))?;
        let (description, kind) = descriptor(model, id)
            .ok_or_else(|| invalid("Included data description is unavailable."))?;
        let path = asset["entry"]
            .as_str()
            .ok_or_else(|| invalid("Missing included file path."))?
            .to_owned();
        let columns = asset["columns"]
            .as_array()
            .ok_or_else(|| invalid("Input columns are missing."))?
            .clone();
        let names = column_names(&columns);
        let base = data_name(model, id, bundle["descriptions"].as_bool().unwrap_or(false));
        let frame = variables.take(&if original && kind == "result" {
            format!("saved_{base}")
        } else {
            base.clone()
        });
        let input = variables.take(&format!("{frame}_input"));
        let original_file = asset["kind"] == "original";
        let positions = columns
            .iter()
            .enumerate()
            .map(|(index, column)| {
                if original_file {
                    column["id"]
                        .as_str()
                        .and_then(|id| id.strip_prefix('c'))
                        .and_then(|v| v.parse().ok())
                        .ok_or_else(|| invalid("Original column position is missing."))
                } else {
                    Ok(index)
                }
            })
            .collect::<Result<Vec<usize>, DataError>>()?;
        let source_csv = original_file && description["format"] == "csv";
        let config = if source_csv {
            let csv = &description["csv"];
            let profiles = csv
                .pointer("/profile/columns")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let visible = profiles
                .iter()
                .filter(|p| p["targetType"] != "skip")
                .collect::<Vec<_>>();
            let mapped=columns.iter().zip(&names).zip(&positions).map(|((column,name),position)|{
                let profile=visible.get(*position).copied().cloned().unwrap_or(json!({"sourceIndex":position}));
                let physical=profile["sourceIndex"].as_u64().unwrap_or(*position as u64);
                json!({"position":physical,"name":name,"originalName":column["name"],"logicalType":column["logicalType"],"unit":column.get("unit"),"timezone":column.get("timezone"),"parsing":profile})
            }).collect::<Vec<_>>();
            json!({"format":"csv","header":csv["headerUsed"],"delimiter":csv["delimiter"],"rows":asset["rowCount"],"columns":mapped})
        } else {
            json!({"format":"parquet","columns":columns.iter().zip(&names).zip(&positions).map(|((column,name),position)|json!({"position":position,"name":name,"originalName":column["name"],"logicalType":column["logicalType"],"unit":column.get("unit"),"timezone":column.get("timezone")})).collect::<Vec<_>>()})
        };
        // Data bytes can be shared by distinct CSV parsing configurations.
        // The per-input symbol is unique even when its physical payload is shared.
        let settings = format!("data/{frame}.read.json");
        readers.insert(
            settings.clone(),
            serde_json::to_vec_pretty(&config).map_err(|e| invalid(e.to_string()))?,
        );
        let label = match kind {
            "source" => description["label"].as_str(),
            "selection" => description["name"].as_str(),
            _ => Some(base.as_str()),
        }
        .unwrap_or("Analysis data")
        .to_owned();
        inputs.push(Input {
            id: id.into(),
            path,
            settings,
            input,
            frame,
            label,
            kind: kind.into(),
            columns,
            names,
            config,
            original_path: description.get("path").cloned().unwrap_or(Value::Null),
            captured_at: description
                .get("capturedAt")
                .cloned()
                .unwrap_or(Value::Null),
        });
    }
    let mut cells = Vec::new();
    md(&mut cells,"# Analysis notebook\n\nRead the included data, run the successful SQL, and edit the chart's visible calculations. These cells have not been executed. Original and captured data are distinct; pandas/Plotly statistics may differ from the desktop app.");
    let mut imports = String::from(
        "import pandas as pd\nimport numpy as np\nimport plotly.graph_objects as go\nimport html\n",
    );
    if original {
        imports.push_str("import duckdb\n");
    }
    let mut helpers = Vec::new();
    if inputs
        .iter()
        .any(|input| input.config["format"] == "parquet")
    {
        helpers.push("open_parquet");
    }
    if inputs.iter().any(|input| input.config["format"] == "csv") {
        helpers.push("open_csv");
    }
    if original {
        helpers.push("to_frame");
    }
    imports.push_str(&format!("from analysis_io import {}", helpers.join(", ")));
    cell(&mut cells, imports, "imports", None);
    for input in &inputs {
        md(
            &mut cells,
            format!(
                "## {}\n\n{}",
                safe_markdown(&input.label),
                if input.kind == "result" {
                    "Captured successful result; it stays fixed when the SQL below is rerun."
                } else if input.kind == "selection" {
                    "Captured selection; row order and values stay fixed when SQL is rerun."
                } else if original {
                    "Original source, read with its exported parsing settings."
                } else {
                    "Captured file data; any selected file view was already applied before export."
                }
            ),
        );
        let function = if input.config["format"] == "csv" {
            "open_csv"
        } else {
            "open_parquet"
        };
        let mut source = format!(
            "{} = {}({}, settings={})\n",
            input.input,
            function,
            py_string(&input.path)?,
            py_string(&input.settings)?
        );
        if input
            .names
            .iter()
            .zip(&input.columns)
            .any(|(name, column)| column["name"].as_str() != Some(name))
        {
            source.push_str(&format!("# Duplicate or blank labels have explicit, noncolliding aliases.\ndisplay({}.column_mapping())\n",input.input));
        }
        let mut materialized = false;
        if !original || input.kind != "source" || needed.contains_key(&input.id) {
            let ids = needed.get(&input.id);
            let names = input
                .names
                .iter()
                .zip(&input.columns)
                .filter(|(_, column)| {
                    ids.is_none_or(|ids| column["id"].as_str().is_some_and(|id| ids.contains(id)))
                })
                .map(|(name, _)| name.clone())
                .collect::<Vec<_>>();
            if !names.is_empty() {
                source.push_str(&format!("{} = {}.frame(columns={})\nprint('Included rows:', len({}))\ndisplay({}.head(10))",input.frame,input.input,literal(&json!(names))?,input.frame,input.frame));
                materialized = true;
            }
        }
        cell(
            &mut cells,
            source,
            "read",
            if materialized {
                Some(&input.frame)
            } else {
                None
            },
        );
    }
    let mut replay = HashMap::<String, String>::new();
    for result in model["results"].as_array().into_iter().flatten() {
        if !include_sql {
            continue;
        }
        let id = result["id"]
            .as_str()
            .ok_or_else(|| invalid("Missing successful query."))?;
        let name = data_name(model, id, bundle["descriptions"].as_bool().unwrap_or(false));
        let variable = variables.take(&if original {
            name.clone()
        } else {
            format!("recalculated_{name}")
        });
        let arrow = variables.take(&format!("{variable}_arrow"));
        md(
            &mut cells,
            format!(
                "## Successful SQL: {}\n\n{}",
                safe_markdown(&name),
                if original {
                    "Edit this SQL and rerun this cell. Each registration creates a fresh lazy reader. Following charts use this new result; captured selections and pinned results above remain unchanged."
                } else {
                    "This SQL documents the successful query that produced the captured result. It is not executed without originals; edit the named captured dataframe directly for further analysis."
                }
            ),
        );
        let mut source = multiline(result["sql"].as_str().unwrap_or(""));
        if original {
            source.push_str("connection = duckdb.connect(config={\n    'enable_external_access': 'false',\n    'autoload_known_extensions': 'false', 'autoinstall_known_extensions': 'false',\n    'allow_unsigned_extensions': 'false', 'memory_limit': '256MiB', 'threads': '2',\n})\ntry:\n");
            for binding in result["bindings"].as_array().into_iter().flatten() {
                let source_id = binding["sourceId"]
                    .as_str()
                    .ok_or_else(|| invalid("Missing SQL table source."))?;
                let input = inputs
                    .iter()
                    .find(|input| input.id == source_id)
                    .ok_or_else(|| invalid("SQL original was not included."))?;
                let alias = py_string(
                    binding["alias"]
                        .as_str()
                        .ok_or_else(|| invalid("Missing SQL alias."))?,
                )?;
                let descriptor = descriptor(model, source_id)
                    .map(|(item, _)| item)
                    .ok_or_else(|| invalid("Missing SQL table description."))?;
                let (_, sql_names) =
                    super::registration_columns(descriptor, binding["columnMode"] == "ordinal")?;
                let reader = if sql_names == input.names {
                    format!("{}.reader()", input.input)
                } else {
                    format!(
                        "{}.reader(names={})",
                        input.input,
                        literal(&json!(sql_names))?
                    )
                };
                source.push_str(&format!("    connection.register({alias}, {reader})\n"));
            }
            source.push_str("    statements = connection.extract_statements(sql)\n    if len(statements) != 1 or str(statements[0].type).split('.')[-1] != 'SELECT':\n        raise ValueError('Execute one read-only SELECT/WITH statement.')\n");
            source.push_str(&format!("    {arrow} = connection.execute(sql).to_arrow_table()\nfinally:\n    connection.close()\n"));
            let columns = result["columns"].as_array().cloned().unwrap_or_default();
            if columns.is_empty() {
                source.push_str(&format!("print('Recalculated rows:', {arrow}.num_rows)\ndisplay({arrow}.slice(0, 10))\n"));
            } else {
                source.push_str(&format!("# Names come from the actual edited SQL output, not a saved schema.\n{variable} = to_frame({arrow})\nprint('Recalculated rows:', len({variable}))\ndisplay({variable}.head(10))\n"));
                replay.insert(id.into(), variable.clone());
            }
        }
        cell(
            &mut cells,
            source,
            if original { "sql" } else { "historical_sql" },
            if replay.contains_key(id) {
                Some(&variable)
            } else {
                None
            },
        );
    }
    let mut chart_provenance = Vec::new();
    for sheet in model["state"]["charts"].as_array().into_iter().flatten() {
        let sheet_name = sheet["name"].as_str().unwrap_or("Chart sheet");
        let mut heading = markdown(
            format!("## Sheet: {}", safe_markdown(sheet_name)),
            cells.len(),
        );
        heading["metadata"] = json!({"stage":"sheet","humanSheetName":sheet_name});
        cells.push(heading);
        for card in sheet["cards"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|card| card["kind"].is_string())
        {
            let (id, follows) = super::card_dataset(card, model)?;
            let input = inputs.iter().find(|input| input.id == id);
            let (columns, names, frame) = if original && follows {
                let result = &model["results"]
                    .as_array()
                    .ok_or_else(|| invalid("Missing SQL result."))?
                    .iter()
                    .find(|r| r["id"].as_str() == Some(id))
                    .ok_or_else(|| invalid("Missing followed query."))?;
                let columns = result["columns"].as_array().cloned().unwrap_or_default();
                let names = column_names(&columns);
                (
                    columns,
                    names,
                    replay.get(id).cloned().ok_or_else(|| {
                        invalid("Following query has no replayable output columns.")
                    })?,
                )
            } else {
                let input = input.ok_or_else(|| invalid("Captured chart input is unavailable."))?;
                (
                    input.columns.clone(),
                    input.names.clone(),
                    input.frame.clone(),
                )
            };
            let mut resolved = card.clone();
            for pointer in ["/x", "/y", "/filter/column", "/options/scatterLabel"] {
                if let Some(reference) = resolved.pointer_mut(pointer).filter(|v| !v.is_null()) {
                    let position = columns
                        .iter()
                        .position(|column| column["id"] == reference["columnId"])
                        .ok_or_else(|| invalid("A chart column was not included."))?;
                    reference["columnId"] = json!(names[position]);
                    reference["name"] = json!(names[position]);
                    if let Some(object) = reference.as_object_mut() {
                        object.remove("datasetId");
                        object.remove("ordinal");
                    }
                }
            }
            if let Some(object) = resolved.as_object_mut() {
                object.remove("id");
                object.remove("binding");
            }
            let disclose = bundle["descriptions"].as_bool().unwrap_or(false);
            let role = match card["binding"]["kind"].as_str() {
                Some("follow") => {
                    if original {
                        "Query result, recalculated from included originals"
                    } else {
                        "Captured query result"
                    }
                }
                Some("pinned") => "Pinned query result, fixed capture",
                Some("block") => "Captured selection, fixed rows and order",
                _ => {
                    if original {
                        "Original file"
                    } else {
                        "Captured file data"
                    }
                }
            };
            let label = if disclose {
                input
                    .map(|input| input.label.clone())
                    .unwrap_or_else(|| data_name(model, id, true))
            } else {
                String::new()
            };
            let description = if label.is_empty() {
                format!("{role}; dataframe {frame}")
            } else {
                format!("{role}: {label}; dataframe {frame}")
            };
            resolved["_humanInputDescription"] = json!(description);
            let title = resolved["title"]
                .as_str()
                .unwrap_or("Analysis chart")
                .to_owned();
            let kind = resolved["kind"].as_str().unwrap_or("").to_owned();
            let rendered = bundle["chartData"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|rendered| rendered["cardId"] == card["id"]);
            if let Some(rendered) = rendered {
                resolved["_counts"] = json!({"total":rendered["data"]["totalRows"],"valid":rendered["data"]["validRows"]});
            }
            for (is_markdown, source) in super::chart_cells::cells(&resolved, &frame)? {
                let mut value = if is_markdown {
                    markdown(source, cells.len())
                } else {
                    code(source, cells.len())
                };
                value["metadata"] = json!({"humanChartName":title,"humanSheetName":sheet_name,"kind":kind,"input":frame,"stage":if is_markdown{"chart_description"}else{"chart"}});
                cells.push(value);
            }
            let mut settings = resolved["options"].clone();
            if let Some(label) = settings.get_mut("scatterLabel") {
                *label = label.get("name").cloned().unwrap_or(Value::Null);
            }
            let filter = if resolved["filter"].is_null() {
                Value::Null
            } else {
                json!({"column":resolved["filter"]["column"]["name"],"equals":resolved["filter"]["equals"]})
            };
            chart_provenance.push(json!({"name":title,"sheet":sheet_name,"kind":kind,"input":frame,"description":description,"x":resolved["x"]["name"],"y":resolved["y"]["name"],"filter":filter,"settings":settings}));
        }
    }
    let data=inputs.iter().map(|input|json!({"name":input.label,"file":input.path,"variable":input.frame,"kind":input.kind,"columns":input.config["columns"],"originalPath":input.original_path,"capturedAt":input.captured_at})).collect::<Vec<_>>();
    let queries=model["results"].as_array().into_iter().flatten().map(|result|json!({"name":data_name(model,result["id"].as_str().unwrap_or(""),bundle["descriptions"].as_bool().unwrap_or(false)),"sql":if include_sql{result["sql"].clone()}else{Value::Null},"capturedAt":result["capturedAt"]})).collect::<Vec<_>>();
    Ok(Compiled {
        cells,
        provenance: json!({"format":"Data Viewer human analysis","mode":mode,"exportedAt":bundle["exportedAt"],"data":data,"queries":queries,"charts":chart_provenance}),
        readers,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, sync::Arc};

    fn project() -> std::path::PathBuf {
        std::env::var_os("DATA_VIEWER_P26_ROOT")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| {
                std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                    .parent()
                    .unwrap()
                    .to_owned()
            })
    }

    #[test]
    fn notebook_human_multi_sheet_headings_keep_workspace_order_and_reuse_results_by_identity() {
        let mut workspace = super::super::readable_tests::workspace();
        let original = serde_json::to_value(&workspace.results[0]).unwrap();
        for (id, sql) in [
            ("result-independent", original["sql"].as_str().unwrap()),
            (
                "result-private-middle",
                "SELECT 51 AS PRIVATE_MIDDLE_SQL_SENTINEL",
            ),
        ] {
            let mut result = original.clone();
            result["id"] = json!(id);
            result["sql"] = json!(sql);
            result["snapshot"]["entry"] = json!(format!("snapshots/{id}.parquet"));
            workspace
                .results
                .push(serde_json::from_value(result).unwrap());
        }
        workspace.state["sql"].as_array_mut().unwrap().extend([
            json!({"id":"tab-independent","name":"Independent query","sql":"PRIVATE_DRAFT_C","bindings":[],"lastResultId":"result-independent"}),
            json!({"id":"tab-private-middle","name":"PRIVATE_MIDDLE_QUERY","sql":"PRIVATE_MIDDLE_DRAFT","bindings":[],"lastResultId":"result-private-middle"})
        ]);
        let mut independent = workspace.state["charts"][0]["cards"][1].clone();
        independent["id"] = json!("card-independent");
        independent["title"] = json!("Independent chart");
        independent["binding"]["tabId"] = json!("tab-independent");
        independent["x"]["datasetId"] = json!("result-independent");
        let mut private = independent.clone();
        private["id"] = json!("card-private-middle");
        private["title"] = json!("PRIVATE_MIDDLE_CHART");
        private["binding"]["tabId"] = json!("tab-private-middle");
        private["x"]["datasetId"] = json!("result-private-middle");
        let first = workspace.state["charts"][0]["cards"][0].clone();
        let following = workspace.state["charts"][0]["cards"][1].clone();
        workspace.state["charts"] = json!([
            {"id":"sheet-first","name":"Repeated name","cards":[first]},
            {"id":"sheet-private-middle","name":"PRIVATE_MIDDLE_SHEET","cards":[private]},
            {"id":"sheet-last","name":"Repeated name","cards":[following,independent]}
        ]);
        for mode in ["currentResults", "rerunSources"] {
            let mut options = super::super::readable_tests::options(mode, true);
            options["sheetIds"] = json!(["sheet-last", "sheet-first"]);
            options["includeSourceDescriptions"] = json!(true);
            let mut assets = options["_assets"].as_array().unwrap().clone();
            let mut independent_asset = assets[0].clone();
            independent_asset["datasetId"] = json!("result-independent");
            independent_asset["entry"] = json!("data/snapshots/result-independent.parquet");
            assets.push(independent_asset);
            options["_assets"] = json!(assets);
            let files=super::super::text_files(&workspace,&json!([{"cardId":"card-pinned","data":{}},{"cardId":"card-follow","data":{}},{"cardId":"card-independent","data":{}}]),&options).unwrap();
            let notebook: Value = serde_json::from_slice(&files["analysis.ipynb"]).unwrap();
            let cells = notebook["cells"].as_array().unwrap();
            let sheets = cells
                .iter()
                .filter(|cell| cell["metadata"]["stage"] == "sheet")
                .map(|cell| cell["metadata"]["humanSheetName"].as_str().unwrap())
                .collect::<Vec<_>>();
            assert_eq!(sheets, ["Repeated name", "Repeated name"]);
            let descriptions = cells
                .iter()
                .filter(|cell| cell["metadata"]["stage"] == "chart_description")
                .collect::<Vec<_>>();
            assert_eq!(
                descriptions
                    .iter()
                    .map(|cell| cell["metadata"]["humanChartName"].as_str().unwrap())
                    .collect::<Vec<_>>(),
                ["Pinned", "Follow", "Independent chart"]
            );
            assert!(descriptions[0]["source"]
                .as_str()
                .unwrap()
                .starts_with("### Pinned\n"));
            assert!(descriptions[0]["source"]
                .as_str()
                .unwrap()
                .contains("Pinned query result, fixed capture: Revenue"));
            assert!(descriptions[1]["source"]
                .as_str()
                .unwrap()
                .contains("Revenue"));
            assert!(descriptions[2]["source"]
                .as_str()
                .unwrap()
                .contains("Independent query"));
            assert_eq!(
                cells
                    .iter()
                    .filter(|cell| cell["metadata"]["stage"] == "read")
                    .count(),
                2
            );
            assert_eq!(
                cells
                    .iter()
                    .filter(|cell| cell["metadata"]["stage"]
                        == if mode == "rerunSources" {
                            "sql"
                        } else {
                            "historical_sql"
                        })
                    .count(),
                2
            );
            let provenance: Value = serde_json::from_slice(&files["analysis.json"]).unwrap();
            assert_eq!(provenance["data"].as_array().unwrap().len(), 2);
            assert_eq!(provenance["queries"].as_array().unwrap().len(), 2);
            let first_chart = cells
                .iter()
                .position(|cell| cell["metadata"]["stage"] == "sheet")
                .unwrap();
            assert!(cells
                .iter()
                .enumerate()
                .filter(|(_, cell)| matches!(
                    cell["metadata"]["stage"].as_str(),
                    Some("read" | "sql" | "historical_sql")
                ))
                .all(|(position, _)| position < first_chart));
            for bytes in files.values() {
                let text = String::from_utf8_lossy(bytes);
                assert!(!text.contains("PRIVATE_MIDDLE"));
                assert!(!text.contains("PRIVATE_DRAFT_C"));
                assert!(!text.contains("DRAFT_B_MUST_NOT_LEAK"));
            }
        }
    }

    #[test]
    fn notebook_human_titles_inputs_and_sheet_names_are_markdown_safe_and_privacy_aware() {
        let mut workspace = super::super::readable_tests::workspace();
        let title = "<img src=x onerror=alert(1)>\n# forged title [click](javascript:alert(1))";
        let input = "PRIVATE_QUERY_LABEL_<script>alert(2)</script>\n## forged source";
        let sheet = "Sheet </script><script>alert(3)</script>\n# forged sheet";
        workspace.state["charts"][0]["name"] = json!(sheet);
        workspace.state["charts"][0]["cards"][0]["title"] = json!(title);
        workspace.state["sql"][0]["name"] = json!(input);
        for descriptions in [false, true] {
            let mut options = super::super::readable_tests::options("currentResults", false);
            options["includeSourceDescriptions"] = json!(descriptions);
            let files = super::super::text_files(
                &workspace,
                &super::super::readable_tests::rendered(),
                &options,
            )
            .unwrap();
            let notebook: Value = serde_json::from_slice(&files["analysis.ipynb"]).unwrap();
            let cells = notebook["cells"].as_array().unwrap();
            let heading = cells
                .iter()
                .find(|cell| cell["metadata"]["stage"] == "sheet")
                .unwrap();
            assert_eq!(heading["metadata"]["humanSheetName"], sheet);
            assert_eq!(
                heading["source"],
                format!("## Sheet: {}", safe_markdown(sheet))
            );
            let chart = cells
                .iter()
                .find(|cell| cell["metadata"]["stage"] == "chart_description")
                .unwrap();
            assert_eq!(chart["metadata"]["humanChartName"], title);
            assert!(chart["source"]
                .as_str()
                .unwrap()
                .starts_with(&format!("### {}\n", safe_markdown(title))));
            let markdown = cells
                .iter()
                .filter(|cell| cell["cell_type"] == "markdown")
                .map(|cell| cell["source"].as_str().unwrap())
                .collect::<Vec<_>>()
                .join("\n");
            for executable in ["<script>", "<img ", "\n# forged", "[click](javascript:"] {
                assert!(!markdown.contains(executable));
            }
            if descriptions {
                assert!(chart["source"]
                    .as_str()
                    .unwrap()
                    .contains(&safe_markdown(input)));
            } else {
                assert!(!chart["source"]
                    .as_str()
                    .unwrap()
                    .contains(&safe_markdown(input)));
                assert!(chart["source"]
                    .as_str()
                    .unwrap()
                    .contains("Pinned query result, fixed capture; dataframe"));
            }
            for code in cells.iter().filter(|cell| cell["cell_type"] == "code") {
                assert!(code["execution_count"].is_null());
                assert!(code["outputs"].as_array().unwrap().is_empty());
            }
        }
    }

    #[test]
    fn notebook_human_names_preserve_unique_labels_and_reserve_emitter_symbols() {
        let columns = json!([{"name":"same"},{"name":"same"},{"name":"same__1"},{"name":""},{"name":"unnamed_column__1"},{"name":"고객명"},{"name":"class"}]);
        assert_eq!(
            column_names(columns.as_array().unwrap()),
            [
                "same__1_2",
                "same__2",
                "same__1",
                "unnamed_column__1_2",
                "unnamed_column__1",
                "고객명",
                "class"
            ]
        );
        for name in [
            "isinstance",
            "getattr",
            "statements",
            "data",
            "title",
            "np",
            "fig",
            "open_parquet",
            "connection",
            "sum",
            "summary",
            "x_column",
        ] {
            let mut workspace = super::super::readable_tests::workspace();
            workspace.state["sql"][0]["name"] = json!(name);
            let files = super::super::text_files(
                &workspace,
                &super::super::readable_tests::rendered(),
                &super::super::readable_tests::options("currentResults", true),
            )
            .unwrap();
            let book: Value = serde_json::from_slice(&files["analysis.ipynb"]).unwrap();
            let input = book["cells"]
                .as_array()
                .unwrap()
                .iter()
                .find(|cell| cell["metadata"]["stage"] == "chart")
                .and_then(|cell| cell["metadata"]["input"].as_str())
                .unwrap();
            assert_ne!(input, name, "A raw dataframe would shadow {name}");
        }
    }

    #[test]
    fn notebook_human_asset_names_are_safe_private_collision_free_and_deduplicated() {
        let mut workspace = super::super::readable_tests::workspace();
        let base = json!({"id":"source-name","fileId":"file-name","label":"orders.parquet","format":"parquet","path":"C:\\private\\orders.parquet","csv":null,"columns":[],"rowCount":2,"fingerprint":null,"entry":null});
        workspace.sources = [
            "orders.parquet",
            "Orders.parquet",
            "CON.parquet",
            "매출.parquet",
            "매입.parquet",
        ]
        .iter()
        .enumerate()
        .map(|(i, label)| {
            let mut source = base.clone();
            source["id"] = json!(format!("source-name-{i}"));
            source["fileId"] = json!(format!("file-name-{i}"));
            source["label"] = json!(label);
            serde_json::from_value(source).unwrap()
        })
        .collect();
        let original=workspace.sources.iter().enumerate().map(|(i,s)|json!({"datasetId":s.id,"entry":format!("data/original_{i}.parquet"),"kind":"original"})).collect::<Vec<_>>();
        let mut assets = original.clone();
        let remap = rename_assets(
            &workspace,
            &json!({"includeSourceDescriptions":true}),
            &mut assets,
        )
        .unwrap();
        assert_eq!(remap.len(), 5);
        let names = assets
            .iter()
            .map(|a| a["entry"].as_str().unwrap())
            .collect::<HashSet<_>>();
        assert_eq!(names.len(), 5);
        assert!(names.contains("data/orders.parquet"));
        assert!(names.contains("data/orders_2.parquet"));
        assert!(names.contains("data/data_con.parquet"));
        for asset in &assets {
            super::super::super::archive::safe_entry(asset["entry"].as_str().unwrap()).unwrap();
        }
        let mut private = original;
        rename_assets(
            &workspace,
            &json!({"includeSourceDescriptions":false}),
            &mut private,
        )
        .unwrap();
        for asset in private {
            let path = asset["entry"].as_str().unwrap();
            assert!(!path.to_ascii_lowercase().contains("orders"));
            assert!(!path.contains("private"));
            assert!(!path.contains("source-name"));
        }
        assets[1]["entry"] = assets[0]["entry"].clone();
        rename_assets(
            &workspace,
            &json!({"includeSourceDescriptions":true}),
            &mut assets,
        )
        .unwrap();
        assert_eq!(assets[0]["entry"], assets[1]["entry"]);
    }

    #[test]
    fn notebook_human_shared_csv_payload_keeps_distinct_reader_configurations() {
        let mut workspace = super::super::readable_tests::workspace();
        let columns =
            json!([{"id":"c0","ordinal":0,"name":"amount","logicalType":"Int64","nullable":true}]);
        workspace.sources=(0..2).map(|index|serde_json::from_value(json!({
            "id":format!("source-csv-{index}"),"fileId":"same-file","label":"PRIVATE_ORDERS.csv","format":"csv","path":"C:/private/PRIVATE_ORDERS.csv",
            "columns":columns,"rowCount":2,"fingerprint":null,"entry":null,
            "csv":{"headerUsed":true,"delimiter":",","profile":{"mode":"custom","columns":[{"sourceIndex":0,"targetType":"integer","trim":index==0}]}}
        })).unwrap()).collect();
        workspace.state["charts"][0]["cards"]=json!((0..2).map(|index|json!({
            "id":format!("card-csv-{index}"),"title":format!("Amount view {}",index+1),"kind":"histogram",
            "binding":{"kind":"file","sourceId":format!("source-csv-{index}"),"selection":null},
            "x":{"datasetId":format!("source-csv-{index}"),"columnId":"c0","ordinal":0,"name":"amount","logicalType":"Int64"},
            "y":null,"filter":null,"options":{},"view":null
        })).collect::<Vec<_>>());
        let assets=(0..2).map(|index|json!({"datasetId":format!("source-csv-{index}"),"entry":"data/shared.csv","kind":"original","columns":columns,"rowCount":2})).collect::<Vec<_>>();
        let rendered = json!([{"cardId":"card-csv-0","data":{}},{"cardId":"card-csv-1","data":{}}]);
        let mut options = super::super::readable_tests::options("rerunSources", true);
        options["_assets"] = json!(assets);
        let files = super::super::text_files(&workspace, &rendered, &options).unwrap();
        let mut configs = files
            .iter()
            .filter(|(name, _)| name.ends_with(".read.json"))
            .map(|(name, bytes)| (name, serde_json::from_slice::<Value>(bytes).unwrap()))
            .collect::<Vec<_>>();
        configs.sort_by(|a, b| a.0.cmp(b.0));
        assert_eq!(configs.len(), 2);
        assert_ne!(configs[0].0, configs[1].0);
        assert_ne!(
            configs[0].1["columns"][0]["parsing"]["trim"],
            configs[1].1["columns"][0]["parsing"]["trim"]
        );
        let provenance: Value = serde_json::from_slice(&files["analysis.json"]).unwrap();
        assert_eq!(provenance["data"][0]["file"], provenance["data"][1]["file"]);
        let notebook = String::from_utf8_lossy(&files["analysis.ipynb"]);
        assert!(notebook.contains(configs[0].0));
        assert!(notebook.contains(configs[1].0));
        for bytes in files.values() {
            let text = String::from_utf8_lossy(bytes);
            assert!(!text.contains("source-csv-"));
            assert!(!text.contains("PRIVATE_ORDERS"));
        }
    }

    #[test]
    fn notebook_human_generate_independent_variants_and_multiline_literal_edges() {
        let directory = project().join(".tmp/phase-26/human-notebook/variants");
        fs::create_dir_all(&directory).unwrap();
        let cases = [
            ("scatter-linear", "scatter", json!({})),
            (
                "scatter-log",
                "scatter",
                json!({"xScale":"log","yScale":"log"}),
            ),
            (
                "scatter-log10",
                "scatter",
                json!({"xScale":"log10","yScale":"log10"}),
            ),
            (
                "scatter-log1p",
                "scatter",
                json!({"xScale":"log1p","yScale":"log1p"}),
            ),
            ("scatter-filter", "scatter", json!({})),
            ("line-sum", "line", json!({"line":{"aggregate":"sum"}})),
            ("line-mean", "line", json!({"line":{"aggregate":"mean"}})),
            (
                "line-duration-sum",
                "line",
                json!({"line":{"aggregate":"sum"}}),
            ),
            (
                "line-temporal-gap",
                "line",
                json!({"line":{"aggregate":"raw"},"lineGap":1}),
            ),
            (
                "histogram-count",
                "histogram",
                json!({"histogram":{"mode":"count","count":2},"histogramRange":{"min":0,"max":4},"histogramNormalization":"count"}),
            ),
            (
                "histogram-percent",
                "histogram",
                json!({"histogram":{"mode":"count","count":2},"histogramRange":{"min":0,"max":4},"histogramNormalization":"percent"}),
            ),
            (
                "histogram-density",
                "histogram",
                json!({"histogram":{"mode":"count","count":2},"histogramRange":{"min":0,"max":4},"histogramNormalization":"density"}),
            ),
            (
                "bar-sum",
                "bar",
                json!({"bar":{"aggregate":"sum","limit":8},"barOrientation":"vertical"}),
            ),
            (
                "bar-mean",
                "bar",
                json!({"bar":{"aggregate":"mean","limit":8},"barOrientation":"vertical"}),
            ),
            (
                "bar-count",
                "bar",
                json!({"bar":{"aggregate":"count","limit":8},"barOrientation":"vertical"}),
            ),
            ("box", "box", json!({"whiskers":"iqr","showOutliers":true})),
            (
                "violin",
                "violin",
                json!({"whiskers":"iqr","showOutliers":true}),
            ),
        ];
        let mut index = Vec::new();
        for (name, kind, settings) in cases {
            let grouped = ["bar", "box", "violin"].contains(&kind);
            let x_name = if name == "line-duration-sum" {
                "elapsed"
            } else if name == "line-temporal-gap" {
                "time"
            } else if grouped {
                "group"
            } else {
                "x"
            };
            let x_type = if name == "line-duration-sum" {
                "Duration(Nanosecond)"
            } else if name == "line-temporal-gap" {
                "Timestamp(Nanosecond, UTC)"
            } else if grouped {
                "Utf8"
            } else {
                "Float64"
            };
            let columns = json!([{"id":"c0","ordinal":0,"name":x_name,"logicalType":x_type,"nullable":true},{"id":"c1","ordinal":1,"name":"value","logicalType":"Float64","nullable":true}]);
            let mut workspace = super::super::readable_tests::workspace();
            workspace.results[0].columns = serde_json::from_value(columns.clone()).unwrap();
            workspace.state["sql"][0]["name"] = json!("Oracle data");
            let axis = |id: &str, label: &str, ty: &str| json!({"datasetId":"result-readable","columnId":id,"ordinal":if id=="c0"{0}else{1},"name":label,"logicalType":ty});
            workspace.state["charts"][0]["cards"] = json!([{"id":"card-variant","title":name,"kind":kind,"binding":{"kind":"pinned","resultId":"result-readable"},"x":axis("c0",x_name,x_type),"y":if kind=="histogram"{Value::Null}else{axis("c1","value","Float64")},"filter":if name=="scatter-filter"{json!({"column":axis("c0",x_name,"Float64"),"equals":"1"})}else{Value::Null},"options":settings,"view":null}]);
            let mut options = super::super::readable_tests::options("currentResults", false);
            options["_assets"][0]["columns"] = columns;
            let files = super::super::text_files(
                &workspace,
                &json!([{"cardId":"card-variant","data":{"totalRows":4,"validRows":4}}]),
                &options,
            )
            .unwrap();
            let folder = directory.join(name);
            fs::create_dir_all(&folder).unwrap();
            for (file, bytes) in &files {
                let target = folder.join(file);
                fs::create_dir_all(target.parent().unwrap()).unwrap();
                fs::write(target, bytes).unwrap();
            }
            let provenance: Value = serde_json::from_slice(&files["analysis.json"]).unwrap();
            let path = folder.join(provenance["data"][0]["file"].as_str().unwrap());
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            let x: arrow_array::ArrayRef = if name == "line-duration-sum" {
                Arc::new(arrow_array::DurationNanosecondArray::from(vec![
                    1_000_000_000,
                    1_000_000_000,
                    2_000_000_000,
                    4_000_000_000,
                ]))
            } else if name == "line-temporal-gap" {
                Arc::new(
                    arrow_array::TimestampNanosecondArray::from(vec![
                        0,
                        1_000_000_000,
                        3_000_000_000,
                        4_000_000_000,
                    ])
                    .with_timezone("UTC"),
                )
            } else if grouped {
                Arc::new(arrow_array::StringArray::from(vec!["A", "A", "B", "B"]))
            } else {
                Arc::new(arrow_array::Float64Array::from(vec![0., 1., 2., 4.]))
            };
            let batch = arrow_array::RecordBatch::try_from_iter(vec![
                ("c0", x),
                (
                    "c1",
                    Arc::new(arrow_array::Float64Array::from(vec![1., 2., 3., 100.]))
                        as arrow_array::ArrayRef,
                ),
            ])
            .unwrap();
            let mut writer = parquet::arrow::ArrowWriter::try_new(
                fs::File::create(path).unwrap(),
                batch.schema(),
                None,
            )
            .unwrap();
            writer.write(&batch).unwrap();
            writer.close().unwrap();
            let notebook: Value = serde_json::from_slice(&files["analysis.ipynb"]).unwrap();
            let input = notebook["cells"]
                .as_array()
                .unwrap()
                .iter()
                .find(|c| c["metadata"]["stage"] == "chart")
                .and_then(|c| c["metadata"]["input"].as_str())
                .unwrap();
            index.push(json!({"caseName":name,"kind":kind,"notebook":folder.join("analysis.ipynb"),"xName":x_name,"yName":"value","input":input}));
        }
        let sql = [
            "SELECT 1;\n-- \"\"\"\n-- '''",
            "SELECT '\"quoted\"' AS text;\r\n-- backslash \\",
            "SELECT 1;\n-- '''' \"\"\"\"",
            "SELECT '한글\u{2028}\u{2029}'",
            "SELECT 'end'",
            "\"",
            "'",
            "SELECT 1;\n-- \\\"\"\" '''\\",
        ];
        let literals = sql
            .iter()
            .map(|sql| json!({"sql":sql,"source":multiline(sql)}))
            .collect::<Vec<_>>();
        fs::write(directory.join("index.json"),serde_json::to_vec_pretty(&json!({"variants":index,"sqlLiterals":literals,"generator":"real Jupyter export compiler; pristine unexecuted cells"})).unwrap()).unwrap();
        assert_eq!(index.len(), 17);
    }
}
