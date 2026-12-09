//! Compile saved selections into ordinary, independently editable Python analysis.
//! Identities and data-frame aliases have already been resolved by the exporter.
use crate::domain::DataError;
use serde_json::{json, Value};

fn invalid(message: impl Into<String>) -> DataError {
    DataError::invalid_request(message)
}
fn python(value: &Value) -> String {
    match value {
        Value::Null => "None".into(),
        Value::Bool(value) => if *value { "True" } else { "False" }.into(),
        Value::Number(value) => value.to_string(),
        Value::String(value) => serde_json::to_string(value)
            .expect("string serialization")
            .replace('\u{2028}', "\\u2028")
            .replace('\u{2029}', "\\u2029"),
        Value::Array(values) => format!(
            "[{}]",
            values.iter().map(python).collect::<Vec<_>>().join(", ")
        ),
        Value::Object(values) => format!(
            "{{{}}}",
            values
                .iter()
                .map(|(key, value)| format!("{}: {}", python(&json!(key)), python(value)))
                .collect::<Vec<_>>()
                .join(", ")
        ),
    }
}
fn assign(code: &mut String, name: &str, value: Value) {
    code.push_str(&format!("{name} = {}\n", python(&value)));
}
fn option(card: &Value, path: &str, default: Value) -> Value {
    card.pointer(&format!("/options/{path}"))
        .filter(|value| !value.is_null())
        .cloned()
        .unwrap_or(default)
}
fn choice(card: &Value, path: &str, default: &str, choices: &[&str]) -> Result<String, DataError> {
    let value = option(card, path, json!(default));
    let text = value
        .as_str()
        .filter(|text| choices.contains(text))
        .ok_or_else(|| invalid(format!("Unsupported {path} setting in Python export.")))?;
    Ok(text.into())
}
fn column(card: &Value, axis: &str) -> Result<String, DataError> {
    card[axis]["columnId"]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| invalid(format!("Choose a {axis} column before exporting Python.")))
}
fn temporal(reference: &Value) -> bool {
    let kind = reference["logicalType"]
        .as_str()
        .unwrap_or("")
        .to_ascii_lowercase();
    ["date", "timestamp", "datetime"]
        .iter()
        .any(|prefix| kind.starts_with(prefix))
}
fn duration(reference: &Value) -> bool {
    reference["logicalType"]
        .as_str()
        .unwrap_or("")
        .to_ascii_lowercase()
        .starts_with("duration")
}
fn numeric(reference: &Value) -> bool {
    let kind = reference["logicalType"]
        .as_str()
        .unwrap_or("")
        .to_ascii_lowercase();
    [
        "int", "float", "decimal", "numeric", "double", "real", "long", "short", "byte",
    ]
    .iter()
    .any(|part| kind.contains(part))
}
fn numeric_expression(reference: &Value, expression: &str) -> String {
    if temporal(reference) {
        format!("pd.to_datetime({expression}, utc=True, errors=\"coerce\")")
    } else if duration(reference) {
        format!("pd.to_timedelta({expression}, errors=\"coerce\").dt.total_seconds()")
    } else {
        format!("{expression}.to_numpy(dtype=float, na_value=np.nan)")
    }
}
fn transform(code: &mut String, card: &Value, axis: &str, field: &str) -> Result<(), DataError> {
    let scale = choice(
        card,
        &format!("{axis}Scale"),
        "linear",
        &["linear", "log", "log10", "log1p"],
    )?;
    if scale == "linear" {
        return Ok(());
    }
    if temporal(&card[axis])
        && !(axis == "y" && matches!(card["kind"].as_str(), Some("histogram" | "bar")))
    {
        return Err(invalid("Temporal Python axes require linear scale."));
    }
    let threshold = if scale == "log1p" { "-1" } else { "0" };
    code.push_str(&format!("plot_data = plot_data.loc[plot_data[{field:?}] > {threshold}].copy()\nplot_data[{field:?}] = np.{scale}(plot_data[{field:?}])\n"));
    Ok(())
}
fn known_options(card: &Value) -> Result<(), DataError> {
    for path in ["xScale", "yScale"] {
        choice(card, path, "linear", &["linear", "log", "log10", "log1p"])?;
    }
    let allowed = [
        "xScale",
        "yScale",
        "histogram",
        "histogramRange",
        "histogramNormalization",
        "scatterLabel",
        "line",
        "lineGap",
        "violinBandwidth",
        "violinWidth",
        "groupOrder",
        "categoryLabels",
        "showOutliers",
        "whiskers",
        "bar",
        "barOrientation",
        "barShowValues",
        "barShowShare",
        "appearance",
    ];
    if card["options"]
        .as_object()
        .is_some_and(|options| options.keys().any(|key| !allowed.contains(&key.as_str())))
    {
        return Err(invalid(
            "A saved chart option has no supported Python analysis. Remove it before export.",
        ));
    }
    for (name, allowed) in [
        ("histogram", &["mode", "count", "width"][..]),
        ("histogramRange", &["min", "max"][..]),
        ("line", &["aggregate", "bucketSeconds"][..]),
        ("bar", &["aggregate", "sort", "limit"][..]),
        ("appearance", &["scatter", "line", "box", "bar"][..]),
        (
            "scatterLabel",
            &["columnId", "name", "logicalType", "unit", "timezone"][..],
        ),
    ] {
        if card["options"][name]
            .as_object()
            .is_some_and(|object| object.keys().any(|key| !allowed.contains(&key.as_str())))
        {
            return Err(invalid(format!(
                "Unsupported saved {name} parameter in Python export."
            )));
        }
    }
    Ok(())
}

pub(super) fn cells(card: &Value, input: &str) -> Result<Vec<(bool, String)>, DataError> {
    known_options(card)?;
    let kind = card["kind"]
        .as_str()
        .ok_or_else(|| invalid("Choose a chart kind before export."))?;
    if !["scatter", "line", "histogram", "bar", "box", "violin"].contains(&kind) {
        return Err(invalid("Unsupported Python chart kind."));
    }
    if input.is_empty()
        || !input.chars().enumerate().all(|(index, ch)| {
            ch == '_' || ch.is_ascii_alphabetic() || (index > 0 && ch.is_ascii_digit())
        })
    {
        return Err(invalid(
            "Python chart input must be a resolved dataframe name.",
        ));
    }
    let grouped = matches!(kind, "bar" | "box" | "violin");
    let count_bar = kind == "bar"
        && choice(
            card,
            "bar/aggregate",
            if card["y"].is_null() { "count" } else { "sum" },
            &["count", "sum", "mean"],
        )? == "count";
    let x = column(card, "x")?;
    let y = if kind != "histogram" && !count_bar {
        Some(column(card, "y")?)
    } else {
        None
    };
    if !grouped
        && !(numeric(&card["x"])
            || (kind != "histogram" && (temporal(&card["x"]) || duration(&card["x"]))))
    {
        return Err(invalid(
            "This Python chart requires a numeric or supported temporal X column.",
        ));
    }
    if y.is_some()
        && !(numeric(&card["y"])
            || (kind == "scatter" && (temporal(&card["y"]) || duration(&card["y"]))))
    {
        return Err(invalid("This Python chart requires a numeric Y column."));
    }
    let label = if kind == "scatter" {
        card.pointer("/options/scatterLabel/columnId")
            .and_then(Value::as_str)
    } else {
        None
    };
    let filter = card
        .pointer("/filter/column/columnId")
        .and_then(Value::as_str);
    let mut needed = vec![x.clone()];
    for name in [y.as_deref(), label, filter].into_iter().flatten() {
        if !needed.iter().any(|value| value == name) {
            needed.push(name.into());
        }
    }
    let mut code = String::new();
    assign(
        &mut code,
        "title",
        card.get("title").cloned().unwrap_or(json!(kind)),
    );
    assign(
        &mut code,
        if grouped { "group_column" } else { "x_column" },
        json!(x),
    );
    if let Some(y) = y {
        assign(
            &mut code,
            if grouped { "value_column" } else { "y_column" },
            json!(y),
        );
    }
    code.push_str(&format!(
        "data = {input}[{}].copy()\n",
        python(&json!(needed))
    ));
    if let Some(filter) = filter {
        code.push_str("import pyarrow as pa\n");
        assign(&mut code, "filter_column", json!(filter));
        assign(&mut code, "filter_value", card["filter"]["equals"].clone());
        // Only an actual filter needs a typed scalar. Keep raw precision and NULL semantics.
        code.push_str(
            "filter_type = getattr(data[filter_column].dtype, \"pyarrow_dtype\", None)\n",
        );
        let reference = &card["filter"]["column"];
        let numeric_literal = card["filter"]["equals"]
            .as_str()
            .is_some_and(|text| text.parse::<i64>().is_ok());
        if (temporal(reference) || duration(reference)) && numeric_literal {
            code.push_str("if filter_type is not None:\n    filter_value = pa.scalar(int(filter_value), type=pa.int64()).cast(filter_type).as_py()\n");
        } else {
            code.push_str("if filter_type is not None:\n    filter_value = pa.array([filter_value]).cast(filter_type, safe=True)[0].as_py()\n");
        }
        code.push_str(
            "data = data.loc[data[filter_column].eq(filter_value).fillna(False)].copy()\n",
        );
    }
    let mut note = "The raw dataframe stays unchanged. Only plotting/statistical coordinates become float64; very large integers or decimals can round there.".to_owned();
    if card.get("view").is_some_and(|value| !value.is_null())
        || card
            .get("semanticDetail")
            .is_some_and(|value| !value.is_null())
    {
        note.push_str(" Saved app zoom/detail is not reapplied; edit ordinary Plotly axis ranges below if needed.");
    }
    if duration(&card["x"]) || duration(&card["y"]) {
        note.push_str(" Duration plot coordinates use seconds.");
    }
    if kind == "bar"
        && option(card, "bar/aggregate", json!("sum")) == "mean"
        && option(card, "barShowShare", json!(false)) == true
    {
        note.push_str(" Share labels are omitted for means because those group means are not parts of one additive total.");
    }
    if kind == "violin" && option(card, "categoryLabels", json!("auto")) == "auto" {
        note.push_str(" Violin labels use explicit ticks for the included categories; Plotly spacing can differ from app automatic ticks.");
    }
    match kind {
        "scatter" => {
            note.push_str(" Scatter uses a bounded uniform sample, which can miss rare regions compared with app coverage sampling.");
            scatter(card, &mut code)?;
        }
        "line" => {
            note.push_str(" Line reduction uses a uniform sample and can miss local extrema.");
            line(card, &mut code)?;
        }
        "histogram" => histogram(card, &mut code)?,
        "bar" => {
            note.push_str(" NULL categories are excluded; empty-string categories remain. Category ordering uses Python lexical order.");
            bar(card, &mut code)?;
        }
        "box" | "violin" => {
            note.push_str(" Quartiles use NumPy linear interpolation on all valid plotted values. NULL categories are excluded; empty strings remain. A group with count 1 is one observation, not a distribution of underlying source rows.");
            if kind == "violin" {
                note.push_str(" Gaussian KDE uses at most 2,048 uniformly sampled observations per group and 80 grid positions. Singleton/constant groups are points; this density approximation differs from the app.");
            }
            distribution(card, kind, &mut code)?;
        }
        _ => unreachable!(),
    }
    Ok(vec![
        (
            true,
            format!(
                "### {}\n\n**Input:** {}\n\n{note}",
                super::human::safe_markdown(card["title"].as_str().unwrap_or(kind)),
                super::human::safe_markdown(
                    card["_humanInputDescription"].as_str().unwrap_or(input)
                )
            ),
        ),
        (false, code),
    ])
}

fn coordinates(card: &Value, code: &mut String, include_y: bool) -> Result<(), DataError> {
    code.push_str(&format!(
        "plot_data = pd.DataFrame({{\"x\": {}",
        numeric_expression(&card["x"], "data[x_column]")
    ));
    if include_y {
        code.push_str(&format!(
            ", \"y\": {}",
            numeric_expression(&card["y"], "data[y_column]")
        ));
    }
    code.push_str("}, index=data.index)\n");
    for axis in if include_y {
        &["x", "y"][..]
    } else {
        &["x"][..]
    } {
        if temporal(&card[*axis]) {
            code.push_str(&format!(
                "plot_data = plot_data.loc[plot_data[{axis:?}].notna()].copy()\n"
            ));
        } else {
            code.push_str(&format!(
                "plot_data = plot_data.loc[np.isfinite(plot_data[{axis:?}])].copy()\n"
            ));
        }
        transform(code, card, axis, axis)?;
    }
    Ok(())
}
fn layout(code: &mut String, x: &str, y: &str) {
    code.push_str(&format!("fig.update_layout(title=html.escape(title), xaxis_title={x}, yaxis_title={y}, template=\"plotly_white\", showlegend=False)\nfig.show()\n"));
}
fn scatter(card: &Value, code: &mut String) -> Result<(), DataError> {
    assign(
        code,
        "point_size",
        option(card, "appearance/scatter", json!(5)),
    );
    code.push_str("max_points = 20000\n");
    coordinates(card, code, true)?;
    code.push_str("print(\"Valid rows:\", len(plot_data), \"of\", len(data))\nplot_data = plot_data.sample(n=max_points, random_state=0).sort_index() if len(plot_data) > max_points else plot_data\ndisplay(plot_data.head(10))\n");
    if let Some(label) = card
        .pointer("/options/scatterLabel/columnId")
        .and_then(Value::as_str)
    {
        assign(code, "label_column", json!(label));
        code.push_str("labels = data.loc[plot_data.index, label_column].map(lambda value: html.escape(str(value)))\n");
    }
    let text = if card
        .pointer("/options/scatterLabel/columnId")
        .and_then(Value::as_str)
        .is_some()
    {
        ", text=labels"
    } else {
        ""
    };
    code.push_str(&format!("fig = go.Figure(go.Scattergl(x=plot_data[\"x\"], y=plot_data[\"y\"], mode=\"markers\", marker={{\"size\": point_size}}{text}))\n"));
    layout(code, "html.escape(x_column)", "html.escape(y_column)");
    Ok(())
}

// Emit exact selected arithmetic, rather than asking pandas to sum fixed-width Arrow values.
fn aggregate(card: &Value, code: &mut String, key: &str, value: &str, operation: &str) {
    let kind = card["y"]["logicalType"]
        .as_str()
        .unwrap_or("")
        .to_ascii_lowercase();
    let decimal = kind.contains("decimal");
    let integer = !decimal
        && (kind.contains("int")
            || kind.contains("long")
            || kind.contains("short")
            || kind.contains("byte"));
    if decimal {
        code.push_str("from decimal import localcontext\n");
    }
    if integer && operation == "mean" {
        code.push_str("from fractions import Fraction\n");
    }
    code.push_str(&format!("rows = []\nfor group, observations in data.groupby({key}, sort=True, dropna=True):\n    values = observations[{value}].dropna().tolist()\n    if not values:\n        continue\n"));
    let indent = if decimal {
        code.push_str("    with localcontext() as context:\n        context.prec = 80\n");
        "        "
    } else {
        "    "
    };
    code.push_str(&format!(
        "{indent}total = sum({})\n",
        if integer {
            "int(value) for value in values"
        } else {
            "values"
        }
    ));
    code.push_str(&format!(
        "{indent}value = {}\n",
        if operation == "mean" {
            if integer {
                "Fraction(total, len(values))"
            } else {
                "total / len(values)"
            }
        } else {
            "total"
        }
    ));
    code.push_str("    rows.append((group, value, len(values)))\nsummary = pd.DataFrame(rows, columns=[\"group\", \"value\", \"count\"], dtype=object)\n");
}
fn line(card: &Value, code: &mut String) -> Result<(), DataError> {
    let operation = choice(card, "line/aggregate", "raw", &["raw", "sum", "mean"])?;
    assign(
        code,
        "line_width",
        option(card, "appearance/line", json!(2)),
    );
    code.push_str("max_points = 20000\ndata = data.loc[data[x_column].notna() & data[y_column].notna()].copy()\n");
    // Exclude non-finite raw values without changing their exact aggregation representation.
    code.push_str("data = data.loc[np.isfinite(data[y_column].to_numpy(dtype=float, na_value=np.nan))].copy()\n");
    let bucket = card
        .pointer("/options/line/bucketSeconds")
        .filter(|value| !value.is_null());
    if let Some(bucket) = bucket {
        if operation == "raw" || !temporal(&card["x"]) {
            return Err(invalid(
                "Time buckets require temporal X and sum/mean analysis.",
            ));
        }
        assign(code, "bucket_seconds", bucket.clone());
        code.push_str("data[x_column] = pd.to_datetime(data[x_column], utc=True).dt.floor(pd.to_timedelta(bucket_seconds, unit=\"s\"))\n");
    }
    if operation == "raw" {
        code.push_str(&format!(
            "plot_data = pd.DataFrame({{\"x\": {}, \"y\": {}}}, index=data.index)\n",
            numeric_expression(&card["x"], "data[x_column]"),
            numeric_expression(&card["y"], "data[y_column]")
        ));
    } else {
        aggregate(card, code, "x_column", "y_column", &operation);
        code.push_str("display(summary.head(20))\n");
        let x = if temporal(&card["x"]) {
            "pd.to_datetime(summary[\"group\"], utc=True)"
        } else if duration(&card["x"]) {
            "pd.to_timedelta(summary[\"group\"]).dt.total_seconds()"
        } else {
            "np.array([float(value) for value in summary[\"group\"]])"
        };
        code.push_str(&format!("plot_data = pd.DataFrame({{\"x\": {x}, \"y\": np.array([float(value) for value in summary[\"value\"]])}})\n"));
    }
    for axis in ["x", "y"] {
        code.push_str(&format!(
            "plot_data = plot_data.loc[{}].copy()\n",
            if temporal(&card[axis]) {
                format!("plot_data[{axis:?}].notna()")
            } else {
                format!("np.isfinite(plot_data[{axis:?}])")
            }
        ));
        transform(code, card, axis, axis)?;
    }
    code.push_str("plot_data = plot_data.sort_values(\"x\", kind=\"stable\")\nprint(\"Line points before sampling:\", len(plot_data))\nplot_data = plot_data.sample(n=max_points, random_state=0).sort_values(\"x\", kind=\"stable\") if len(plot_data) > max_points else plot_data\n");
    if let Some(gap) = card
        .pointer("/options/lineGap")
        .filter(|value| !value.is_null())
    {
        assign(code, "line_gap", gap.clone());
        code.push_str("xs, ys, previous = [], [], None\nfor x, y in zip(plot_data[\"x\"], plot_data[\"y\"]):\n");
        let distance: &str = if temporal(&card["x"]) {
            "(x - previous).total_seconds()"
        } else {
            "x - previous"
        };
        code.push_str(&format!("    if previous is not None and {distance} > line_gap:\n        xs.append(None); ys.append(None)\n    xs.append(x); ys.append(y); previous = x\n"));
        code.push_str("fig = go.Figure(go.Scatter(x=xs, y=ys, mode=\"lines\", connectgaps=False, line={\"width\": line_width}))\n");
    } else {
        code.push_str("fig = go.Figure(go.Scatter(x=plot_data[\"x\"], y=plot_data[\"y\"], mode=\"lines\", line={\"width\": line_width}))\n");
    }
    layout(code, "html.escape(x_column)", "html.escape(y_column)");
    Ok(())
}

fn histogram(card: &Value, code: &mut String) -> Result<(), DataError> {
    code.push_str("import math\n");
    let mode = choice(card, "histogram/mode", "auto", &["auto", "count", "width"])?;
    let normalization = choice(
        card,
        "histogramNormalization",
        "count",
        &["count", "percent", "density"],
    )?;
    coordinates(card, code, false)?;
    code.push_str("values = plot_data[\"x\"].to_numpy(dtype=float)\n");
    let fixed_range = card
        .pointer("/options/histogramRange")
        .filter(|value| !value.is_null());
    if let Some(range) = fixed_range {
        assign(code, "range_min", range["min"].clone());
        assign(code, "range_max", range["max"].clone());
        code.push_str("lo, hi = float(range_min), float(range_max)\nvalues = values[(values >= lo) & (values <= hi)]\n");
    } else {
        code.push_str("lo, hi = (float(values.min()), float(values.max())) if len(values) else (0.0, 1.0)\nif lo == hi:\n    padding = max(0.5, abs(lo) * 1e-12)\n    lo, hi = lo - padding, hi + padding\n");
    }
    code.push_str("if not math.isfinite(lo) or not math.isfinite(hi) or lo >= hi:\n    raise ValueError(\"Bin edges need finite min < max; edit the range or offset large coordinates\")\n");
    match mode.as_str() {
        "width" => {
            assign(code, "bin_width", option(card, "histogram/width", json!(1)));
            code.push_str("if not math.isfinite(bin_width) or bin_width <= 0:\n    raise ValueError(\"bin_width must be finite and positive\")\nbin_count = max(1, math.ceil((hi - lo) / bin_width))\nif bin_count > 48:\n    raise ValueError(\"Increase bin_width to use at most 48 bins\")\nedges = lo + np.arange(bin_count + 1) * bin_width\n");
            if fixed_range.is_some() {
                code.push_str("edges[-1] = hi\n");
            }
        }
        _ => {
            if mode == "auto" {
                code.push_str("bin_count = min(48, max(1, math.ceil(math.sqrt(len(values)))))\n");
            } else {
                assign(
                    code,
                    "bin_count",
                    option(card, "histogram/count", json!(16)),
                );
            }
            code.push_str("if not isinstance(bin_count, int) or not 1 <= bin_count <= 48:\n    raise ValueError(\"bin_count must be 1..48\")\nedges = np.linspace(lo, hi, bin_count + 1)\n");
        }
    }
    code.push_str("# The last bin includes its right edge; earlier bins are [left, right).\ncounts, edges = np.histogram(values, bins=edges)\nheights = counts.astype(float)\n");
    if normalization == "percent" {
        code.push_str("heights = heights / max(1, counts.sum()) * 100\n");
    }
    if normalization == "density" {
        code.push_str("heights = heights / max(1, counts.sum()) / np.diff(edges)\n");
    }
    code.push_str("histogram = pd.DataFrame({\"left\": edges[:-1], \"right\": edges[1:], \"count\": counts, \"height\": heights})\ndisplay(histogram)\nplot_data = histogram.copy() if len(values) else histogram.iloc[:0].copy()\nplot_data[\"y\"] = plot_data[\"height\"]\n");
    transform(code, card, "y", "y")?;
    code.push_str("fig = go.Figure(go.Bar(x=(plot_data[\"left\"] + plot_data[\"right\"]) / 2, y=plot_data[\"y\"], width=plot_data[\"right\"] - plot_data[\"left\"], customdata=plot_data[[\"left\", \"right\", \"count\"]], hovertemplate=\"[%{customdata[0]}, %{customdata[1]}]<br>Count %{customdata[2]}<extra></extra>\"))\nfig.update_layout(bargap=0)\n");
    layout(
        code,
        "html.escape(x_column)",
        &python(&json!(normalization)),
    );
    Ok(())
}

fn bar(card: &Value, code: &mut String) -> Result<(), DataError> {
    let operation = choice(
        card,
        "bar/aggregate",
        if card["y"].is_null() { "count" } else { "sum" },
        &["count", "sum", "mean"],
    )?;
    let sort = choice(card, "bar/sort", "category", &["category", "asc", "desc"])?;
    let orientation = choice(
        card,
        "barOrientation",
        "horizontal",
        &["horizontal", "vertical"],
    )?;
    assign(code, "top_n", option(card, "bar/limit", json!(32)));
    assign(code, "bar_width", option(card, "appearance/bar", json!(60)));
    code.push_str("data = data.loc[data[group_column].notna()].copy()\ngroup_keys = data[group_column].astype(\"string\")\n");
    if operation == "count" {
        code.push_str("summary = data.groupby(group_keys, sort=True).size().rename(\"value\").reset_index()\nsummary.columns = [\"group\", \"value\"]\n");
    } else {
        code.push_str("data = data.loc[np.isfinite(data[value_column].to_numpy(dtype=float, na_value=np.nan))].copy()\n");
        aggregate(card, code, "group_keys", "value_column", &operation);
    }
    match sort.as_str() {
        "category" => code.push_str("summary = summary.sort_values(\"group\", kind=\"stable\")\n"),
        _ => code.push_str(&format!("summary = summary.sort_values([\"value\", \"group\"], ascending=[{}, True], kind=\"stable\")\n", if sort == "asc" { "True" } else { "False" })),
    }
    code.push_str("if not isinstance(top_n, int) or not 1 <= top_n <= 32:\n    raise ValueError(\"top_n must be 1..32\")\ndisplay(summary.head(32))\nplot_data = summary.head(top_n).copy()\nplot_data[\"y\"] = np.array([float(value) for value in plot_data[\"value\"]])\nplot_data = plot_data.loc[np.isfinite(plot_data[\"y\"])].copy()\n");
    transform(code, card, "y", "y")?;
    code.push_str("labels = plot_data[\"group\"].map(lambda value: html.escape(str(value)))\n");
    let show_values = option(card, "barShowValues", json!(false)) == true;
    let show_share = option(card, "barShowShare", json!(false)) == true && operation != "mean";
    if show_values {
        code.push_str("text = plot_data[\"value\"].map(str).tolist()\n");
    }
    if show_share {
        // Fractions avoid overflow and Decimal context rounding in the displayed ratio.
        code.push_str("from fractions import Fraction\ntotal = sum((Fraction(value) for value in summary[\"value\"]), Fraction(0))\nshares = [f\"{float(Fraction(value) / total) * 100:.2f}%\" if total else \"0%\" for value in plot_data[\"value\"]]\n");
        code.push_str(if show_values {
            "text = [value + \" | \" + share for value, share in zip(text, shares)]\n"
        } else {
            "text = shares\n"
        });
    }
    let text = if show_values || show_share {
        ", text=text, textposition=\"auto\""
    } else {
        ""
    };
    if orientation == "horizontal" {
        code.push_str(&format!("fig = go.Figure(go.Bar(x=plot_data[\"y\"], y=labels, orientation=\"h\", width=bar_width / 100{text}))\nfig.update_yaxes(autorange=\"reversed\")\n"));
        layout(
            code,
            if operation == "count" {
                "\"Rows\""
            } else {
                "html.escape(value_column)"
            },
            "html.escape(group_column)",
        );
    } else {
        code.push_str(&format!("fig = go.Figure(go.Bar(x=labels, y=plot_data[\"y\"], orientation=\"v\", width=bar_width / 100{text}))\n"));
        layout(
            code,
            "html.escape(group_column)",
            if operation == "count" {
                "\"Rows\""
            } else {
                "html.escape(value_column)"
            },
        );
    }
    Ok(())
}

fn distribution(card: &Value, kind: &str, code: &mut String) -> Result<(), DataError> {
    let whiskers = choice(card, "whiskers", "iqr", &["iqr", "minmax"])?;
    let order = choice(card, "groupOrder", "label", &["label", "count", "median"])?;
    let ticks = choice(card, "categoryLabels", "auto", &["auto", "all"])?;
    let outliers = option(card, "showOutliers", json!(true)) == true;
    if whiskers == "iqr" {
        code.push_str("iqr_multiplier = 1.5\n");
    }
    code.push_str("plot_data = pd.DataFrame({\"group\": data[group_column].astype(\"string\"), \"y\": data[value_column].to_numpy(dtype=float, na_value=np.nan)}, index=data.index)\nplot_data = plot_data.loc[plot_data[\"group\"].notna() & np.isfinite(plot_data[\"y\"])].copy()\n");
    transform(code, card, "y", "y")?;
    code.push_str("rows, observations = [], {}\nfor group, frame in plot_data.groupby(\"group\", sort=True):\n    values = frame[\"y\"].to_numpy(dtype=float)\n    q1, median, q3 = np.quantile(values, [0.25, 0.5, 0.75], method=\"linear\")\n");
    if whiskers == "iqr" {
        code.push_str("    iqr = q3 - q1\n    inside = values[(values >= q1 - iqr_multiplier * iqr) & (values <= q3 + iqr_multiplier * iqr)]\n    inside = inside if len(inside) else np.array([median])\n");
    } else {
        code.push_str("    inside = values\n");
    }
    code.push_str("    low, high = float(inside.min()), float(inside.max())\n    observations[str(group)] = values\n    rows.append((str(group), len(values), q1, median, q3, low, high, values[(values < low) | (values > high)]))\nsummary = pd.DataFrame(rows, columns=[\"group\", \"count\", \"q1\", \"median\", \"q3\", \"low\", \"high\", \"outliers\"])\n");
    match order.as_str() {
        "count" => code.push_str("summary = summary.sort_values([\"count\", \"group\"], ascending=[False, True], kind=\"stable\")\n"),
        "median" => code.push_str("summary = summary.sort_values([\"median\", \"group\"], kind=\"stable\")\n"),
        _ => {}
    }
    code.push_str("print(\"Groups shown:\", min(32, len(summary)), \"of\", len(summary))\ndisplay(summary.head(32))\nsummary = summary.head(32).reset_index(drop=True)\nlabels = summary[\"group\"].map(html.escape)\n");
    if kind == "box" {
        assign(code, "box_width", option(card, "appearance/box", json!(55)));
        code.push_str("fig = go.Figure(go.Box(x=labels, q1=summary[\"q1\"], median=summary[\"median\"], q3=summary[\"q3\"], lowerfence=summary[\"low\"], upperfence=summary[\"high\"], boxpoints=False, width=box_width / 100))\n");
        if outliers {
            code.push_str("for row in summary.itertuples():\n    fig.add_trace(go.Scatter(x=[html.escape(row.group)] * len(row.outliers), y=row.outliers, mode=\"markers\", marker={\"symbol\": \"circle-open\", \"size\": 5}))\n");
        }
        if ticks == "all" {
            code.push_str(
                "fig.update_xaxes(tickmode=\"array\", tickvals=labels, ticktext=labels)\n",
            );
        }
    } else {
        violin(card, code, outliers)?;
        code.push_str("fig.update_xaxes(tickmode=\"array\", tickvals=list(range(len(summary))), ticktext=labels)\n");
    }
    layout(
        code,
        "html.escape(group_column)",
        "html.escape(value_column)",
    );
    Ok(())
}
fn violin(card: &Value, code: &mut String, outliers: bool) -> Result<(), DataError> {
    code.push_str("import math\n");
    let width = choice(card, "violinWidth", "peak", &["peak", "area", "count"])?;
    assign(
        code,
        "bandwidth_factor",
        option(card, "violinBandwidth", json!(1)),
    );
    code.push_str("show_points = True\nif not 0.25 <= bandwidth_factor <= 4:\n    raise ValueError(\"bandwidth_factor must be .25..4\")\ncurves = []\nfor row in summary.itertuples():\n    values = observations[row.group]\n    sample = np.random.default_rng(0).choice(values, size=2048, replace=False) if len(values) > 2048 else values\n    grid = np.linspace(float(values.min()), float(values.max()), 80)\n    density = np.zeros(len(grid))\n    if len(sample) > 1 and values.min() != values.max():\n        bandwidth = max(1.06 * np.std(sample, ddof=1) * len(sample) ** (-0.2) * bandwidth_factor, np.finfo(float).eps)\n        density = np.exp(-0.5 * ((grid[:, None] - sample[None, :]) / bandwidth) ** 2).mean(axis=1) / (bandwidth * math.sqrt(2 * math.pi))\n        density = density / max(float(density.max()), np.finfo(float).tiny)\n    curves.append((grid, density, float(np.trapezoid(density, grid))))\n");
    if width == "count" {
        code.push_str("maximum_count = max(summary[\"count\"], default=1)\n");
    }
    if width == "area" {
        code.push_str(
            "minimum_area = min((area for _, _, area in curves if area > 0), default=1)\n",
        );
    }
    code.push_str("fig = go.Figure()\nfor index, row in enumerate(summary.itertuples()):\n    grid, density, area = curves[index]\n    width = 0.42\n");
    if width == "count" {
        code.push_str("    width *= row.count / maximum_count\n");
    }
    if width == "area" {
        code.push_str("    width *= minimum_area / area if area > 0 else 1\n");
    }
    code.push_str("    label = html.escape(row.group)\n    if grid[0] != grid[-1]:\n        fig.add_trace(go.Scatter(x=np.r_[index - width * density, index + width * density[::-1]], y=np.r_[grid, grid[::-1]], fill=\"toself\", mode=\"lines\", name=label))\n    fig.add_trace(go.Scatter(x=[index - .1, index + .1], y=[row.median, row.median], mode=\"lines\", name=label + \" median\"))\n    if show_points or grid[0] == grid[-1]:\n        points = observations[row.group]\n        points = np.random.default_rng(0).choice(points, size=min(128, len(points)), replace=False)\n        fig.add_trace(go.Scattergl(x=np.full(len(points), index), y=points, mode=\"markers\", marker={\"size\": 4, \"opacity\": .5}, name=label + \" observations\"))\n");
    if outliers {
        code.push_str("    fig.add_trace(go.Scattergl(x=np.full(len(row.outliers), index), y=row.outliers, mode=\"markers\", marker={\"symbol\": \"circle-open\", \"size\": 5}, name=label + \" outliers\"))\n");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn card(kind: &str) -> Value {
        json!({"kind":kind,"title":"Revenue","x":{"columnId":"customer","name":"customer","logicalType":"Int64"},"y":{"columnId":"revenue","name":"revenue","logicalType":"Decimal(38,2)"},"options":{},"filter":null,"view":null})
    }
    fn source(card: &Value) -> String {
        cells(card, "customer_totals")
            .unwrap()
            .into_iter()
            .filter(|(markdown, _)| !markdown)
            .map(|(_, code)| code)
            .collect::<Vec<_>>()
            .join("\n")
    }
    #[test]
    fn human_notebook_all_six_have_selected_visible_math_and_no_restoration() {
        for kind in ["scatter", "line", "histogram", "bar", "box", "violin"] {
            let code = source(&card(kind));
            assert!(code.contains("data = customer_totals["));
            assert!(code.contains("fig = go.Figure") && code.contains("fig.show()"));
            for absent in [
                "CARD_ID",
                "WORKSPACE",
                "FRAMES",
                "SAVED_ZOOM",
                "FILTER_EQUALS",
                "X_SCALE",
                "AGGREGATE",
                "WHISKERS",
                "np.log",
                "filter_value",
                "dtype is not None",
            ] {
                assert!(!code.contains(absent), "{kind}: {absent}");
            }
        }
    }
    #[test]
    fn human_notebook_parameters_and_selected_scales_are_direct() {
        let mut input = card("scatter");
        input["options"] = json!({"xScale":"log10","appearance":{"scatter":9}});
        let code = source(&input);
        assert!(
            code.contains("point_size = 9")
                && code.contains("np.log10(plot_data[\"x\"])")
                && code.contains("plot_data[\"x\"] > 0")
        );
        assert!(!code.contains("np.log1p") && !code.contains("elif"));
        input = card("histogram");
        input["options"] =
            json!({"histogram":{"mode":"width","width":2.5},"histogramNormalization":"density"});
        let code = source(&input);
        assert!(code.contains("bin_width = 2.5") && code.contains("/ np.diff(edges)"));
        assert!(!code.contains("sqrt(len(values))") && !code.contains("NORMALIZATION"));
    }
    #[test]
    fn human_notebook_exact_selected_aggregates_and_distribution_columns() {
        let mut input = card("bar");
        let code = source(&input);
        assert!(code.contains("context.prec = 80") && code.contains("total = sum(values)"));
        input["y"]["logicalType"] = json!("UInt64");
        input["options"] =
            json!({"bar":{"aggregate":"mean","sort":"desc","limit":7},"barOrientation":"vertical"});
        let code = source(&input);
        assert!(
            code.contains("sum(int(value) for value in values)")
                && code.contains("value = Fraction(total, len(values))")
        );
        assert!(code.contains("top_n = 7") && code.contains("orientation=\"v\""));
        assert!(!code.contains("localcontext") && !code.contains("orientation=\"h\""));
        let code = source(&card("box"));
        assert!(
            code.contains("iqr_multiplier = 1.5")
                && code.contains("\"low\", \"high\", \"outliers\"")
        );
        assert!(source(&card("violin")).contains("bandwidth_factor = 1"));
    }
    #[test]
    fn human_notebook_literals_empty_paths_and_unknown_settings() {
        let mut input = card("histogram");
        input["title"] = json!("\"\n'''\"\"\"\u{2028}\u{2029}</script>");
        let code = source(&input);
        assert!(
            code.contains("title = \"\\\"\\n")
                && code.contains("\\u2028\\u2029")
                && code.contains("html.escape(title)")
        );
        assert!(code.contains("if len(values) else (0.0, 1.0)"));
        input["options"] = json!({"futureSetting":true});
        assert!(cells(&input, "customer_totals").is_err());
        input["options"] = json!({"bar":{"futureSetting":true}});
        assert!(cells(&input, "customer_totals").is_err());
        assert!(cells(&card("scatter"), "bad[0]").is_err());
        input = card("scatter");
        input["y"] = Value::Null;
        assert!(cells(&input, "customer_totals").is_err());
    }
    #[test]
    fn human_notebook_count_and_unused_view_do_not_create_runtime_branches() {
        let mut input = card("bar");
        input["options"] = json!({"bar":{"aggregate":"count"}});
        input["view"] = json!({"x":{"start":0,"end":2}});
        let generated = cells(&input, "customer_totals").unwrap();
        assert!(generated[0]
            .1
            .contains("Saved app zoom/detail is not reapplied"));
        let code = source(&input);
        assert!(
            !code.contains("value_column")
                && !code.contains("localcontext")
                && !code.contains("view")
        );
        assert!(code.contains("data = customer_totals[[\"customer\"]].copy()"));
    }
    #[test]
    fn human_notebook_selected_filter_and_temporal_axes_preserve_raw_types() {
        let mut input = card("scatter");
        input["x"]["logicalType"] = json!("Timestamp(Nanosecond, UTC)");
        input["filter"] = json!({"column":{"columnId":"revenue","logicalType":"Decimal(38,2)"},"equals":"9007199254740993.25"});
        let code = source(&input);
        assert!(code.contains("filter_value = \"9007199254740993.25\""));
        assert!(code.contains(".cast(filter_type, safe=True)"));
        assert!(code.contains("pd.to_datetime(data[x_column], utc=True"));
        assert!(!code.contains("np.log") && !code.contains("to_numeric"));
        input["options"] = json!({"xScale":"log"});
        assert!(cells(&input, "customer_totals").is_err());
        input = card("histogram");
        input["x"]["logicalType"] = json!("Utf8");
        assert!(cells(&input, "customer_totals").is_err());
    }
    #[test]
    fn human_notebook_duration_aggregates_and_temporal_gaps_use_seconds() {
        for operation in ["sum", "mean"] {
            let mut input = card("line");
            input["x"]["logicalType"] = json!("Duration(Nanosecond)");
            input["options"] = json!({"line":{"aggregate":operation},"lineGap":2.5});
            let code = source(&input);
            assert!(code.contains("pd.to_timedelta(summary[\"group\"]).dt.total_seconds()"));
            assert!(!code.contains("float(value) for value in summary[\"group\"]"));
            assert!(code.contains("x - previous > line_gap"));
        }
        for logical_type in ["Timestamp(Nanosecond, UTC)", "Date32"] {
            let mut input = card("line");
            input["x"]["logicalType"] = json!(logical_type);
            input["options"] = json!({"lineGap":2.5});
            let code = source(&input);
            assert!(code.contains("(x - previous).total_seconds() > line_gap"));
            assert!(!code.contains("(x - previous).value") && !code.contains("86_400_000_000_000"));
        }
    }
}
