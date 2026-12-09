use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::domain::DataError;

pub const FORMAT: &str = "Data Viewer Notebook";
pub const VERSION: u32 = 1;
pub const MAX_MANIFEST_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_ENTRIES: usize = 4096;
pub const MAX_ENTRY_BYTES: u64 = 64 * 1024 * 1024 * 1024;
pub const MAX_TOTAL_BYTES: u64 = 128 * 1024 * 1024 * 1024;
const MAX_MODEL_NODES: usize = 1_000_000;

struct JsonBound<'a> {
    nodes: &'a mut usize,
    depth: usize,
}
impl<'de> serde::de::DeserializeSeed<'de> for JsonBound<'_> {
    type Value = ();
    fn deserialize<D: serde::Deserializer<'de>>(self, deserializer: D) -> Result<(), D::Error> {
        *self.nodes += 1;
        if *self.nodes > MAX_MODEL_NODES || self.depth > 96 {
            return Err(serde::de::Error::custom(
                "notebook metadata structure exceeds its node/depth budget",
            ));
        }
        deserializer.deserialize_any(self)
    }
}
impl<'de> serde::de::Visitor<'de> for JsonBound<'_> {
    type Value = ();
    fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("bounded notebook JSON")
    }
    fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<(), E> {
        Ok(())
    }
    fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<(), E> {
        Ok(())
    }
    fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<(), E> {
        Ok(())
    }
    fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<(), E> {
        Ok(())
    }
    fn visit_str<E: serde::de::Error>(self, _: &str) -> Result<(), E> {
        Ok(())
    }
    fn visit_string<E: serde::de::Error>(self, _: String) -> Result<(), E> {
        Ok(())
    }
    fn visit_unit<E: serde::de::Error>(self) -> Result<(), E> {
        Ok(())
    }
    fn visit_seq<A: serde::de::SeqAccess<'de>>(self, mut sequence: A) -> Result<(), A::Error> {
        while sequence
            .next_element_seed(JsonBound {
                nodes: &mut *self.nodes,
                depth: self.depth + 1,
            })?
            .is_some()
        {}
        Ok(())
    }
    fn visit_map<A: serde::de::MapAccess<'de>>(self, mut map: A) -> Result<(), A::Error> {
        let mut keys = HashSet::new();
        while let Some(key) = map.next_key::<String>()? {
            if !keys.insert(key) {
                return Err(serde::de::Error::custom("duplicate notebook JSON key"));
            }
            map.next_value_seed(JsonBound {
                nodes: &mut *self.nodes,
                depth: self.depth + 1,
            })?;
        }
        Ok(())
    }
}

fn required_optional<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Column {
    pub id: String,
    pub ordinal: usize,
    pub name: String,
    pub logical_type: String,
    pub nullable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timezone: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Fingerprint {
    pub bytes: String,
    #[serde(deserialize_with = "required_optional")]
    pub modified_ns: Option<String>,
    #[serde(deserialize_with = "required_optional")]
    pub sha256: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Source {
    pub id: String,
    pub file_id: String,
    pub label: String,
    pub format: String,
    #[serde(deserialize_with = "required_optional")]
    pub path: Option<String>,
    #[serde(deserialize_with = "required_optional")]
    pub csv: Option<Value>,
    pub columns: Vec<Column>,
    #[serde(deserialize_with = "required_optional")]
    pub row_count: Option<u64>,
    #[serde(deserialize_with = "required_optional")]
    pub fingerprint: Option<Fingerprint>,
    #[serde(deserialize_with = "required_optional")]
    pub entry: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Binding {
    pub source_id: String,
    pub alias: String,
    pub column_mode: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Snapshot {
    pub entry: String,
    #[serde(deserialize_with = "required_optional")]
    pub bytes: Option<String>,
    #[serde(deserialize_with = "required_optional")]
    pub sha256: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResultDescriptor {
    pub id: String,
    pub sql: String,
    pub bindings: Vec<Binding>,
    pub referenced_source_ids: Vec<String>,
    pub columns: Vec<Column>,
    pub row_count: u64,
    pub captured_at: String,
    #[serde(deserialize_with = "required_optional")]
    pub snapshot: Option<Snapshot>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Block {
    pub id: String,
    pub name: String,
    pub columns: Vec<Column>,
    pub row_count: u64,
    pub snapshot: Snapshot,
    pub captured_at: String,
    #[serde(deserialize_with = "required_optional")]
    pub origin: Option<Value>,
    #[serde(deserialize_with = "required_optional")]
    pub selection: Option<Value>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Workspace {
    pub format: String,
    pub format_version: u32,
    pub id: String,
    pub created_at: String,
    pub saved_at: String,
    pub sources: Vec<Source>,
    pub results: Vec<ResultDescriptor>,
    pub blocks: Vec<Block>,
    pub state: Value,
}

fn invalid(message: impl Into<String>) -> DataError {
    DataError::invalid_request(format!("Invalid Data Viewer Notebook: {}", message.into()))
}

pub fn integer(text: &str) -> Result<u64, DataError> {
    if text.is_empty()
        || (text.len() > 1 && text.starts_with('0'))
        || !text.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(invalid("non-canonical integer"));
    }
    text.parse()
        .map_err(|_| invalid("integer exceeds supported range"))
}

pub fn hash_valid(hash: &str) -> bool {
    hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit())
}

fn id_valid(id: &str) -> bool {
    (8..=128).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        && !matches!(
            id.to_ascii_lowercase().as_str(),
            "__proto__"
                | "prototype"
                | "constructor"
                | "tostring"
                | "valueof"
                | "hasownproperty"
                | "isprototypeof"
                | "propertyisenumerable"
                | "tolocalestring"
        )
}

fn bounded(text: &str, limit: usize) -> Result<(), DataError> {
    if text.len() > limit || text.contains('\0') {
        return Err(invalid("text exceeds limits or contains NUL"));
    }
    Ok(())
}

fn timestamp(text: &str) -> Result<(), DataError> {
    chrono::DateTime::parse_from_rfc3339(text)
        .map(|_| ())
        .map_err(|_| invalid("invalid timestamp"))
}

fn columns(columns: &[Column]) -> Result<(), DataError> {
    if columns.len() > 16_384 {
        return Err(invalid("too many columns"));
    }
    let mut ids = HashSet::new();
    for (ordinal, column) in columns.iter().enumerate() {
        if column.ordinal != ordinal
            || column.id != format!("c{ordinal}")
            || !ids.insert(&column.id)
        {
            return Err(invalid("invalid physical column identities"));
        }
        bounded(&column.id, 256)?;
        bounded(&column.name, 65_536)?;
        bounded(&column.logical_type, 4096)?;
    }
    Ok(())
}

fn array<'a>(value: &'a Value, key: &str, max: usize) -> Result<&'a Vec<Value>, DataError> {
    let values = value
        .get(key)
        .and_then(Value::as_array)
        .ok_or_else(|| invalid(format!("missing {key}")))?;
    if values.len() > max {
        return Err(invalid(format!("too many {key}")));
    }
    Ok(values)
}

fn text<'a>(value: &'a Value, key: &str) -> Result<&'a str, DataError> {
    value
        .get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| invalid(format!("missing {key}")))
}
fn nullable<'a>(value: &'a Value, key: &str) -> Result<Option<&'a Value>, DataError> {
    let value = value
        .get(key)
        .ok_or_else(|| invalid(format!("missing {key}")))?;
    Ok((!value.is_null()).then_some(value))
}
fn nullable_text<'a>(value: &'a Value, key: &str) -> Result<Option<&'a str>, DataError> {
    nullable(value, key)?
        .map(|v| v.as_str().ok_or_else(|| invalid(format!("invalid {key}"))))
        .transpose()
}

fn keys(value: &Value, allowed: &[&str]) -> Result<(), DataError> {
    let object = value
        .as_object()
        .ok_or_else(|| invalid("expected an object"))?;
    if object.keys().any(|key| !allowed.contains(&key.as_str())) {
        return Err(invalid("unknown workspace field"));
    }
    Ok(())
}
fn view(value: &Value, schema: &[Column]) -> Result<(), DataError> {
    keys(value, &["draftPlan", "committedPlan", "grid"])?;
    let columns = schema
        .iter()
        .map(|c| crate::domain::ColumnSchema {
            name: c.id.clone(),
            logical_type: c.logical_type.clone(),
            value_logical_type: c.logical_type.clone(),
            nullable: c.nullable,
            physical_type: c.logical_type.clone(),
        })
        .collect::<Vec<_>>();
    for name in ["draftPlan", "committedPlan"] {
        let plan: crate::domain::QueryPlan = serde_json::from_value(
            value
                .get(name)
                .cloned()
                .ok_or_else(|| invalid("missing analysis view"))?,
        )
        .map_err(|e| invalid(e.to_string()))?;
        plan.validate(&columns)?;
    }
    let grid = value
        .get("grid")
        .ok_or_else(|| invalid("missing grid view"))?;
    keys(grid, &["order", "hidden", "widths"])?;
    let available: HashSet<_> = schema.iter().map(|c| c.id.as_str()).collect();
    for field in ["order", "hidden"] {
        let mut seen = HashSet::new();
        for id in array(grid, field, 16_384)? {
            let id = id
                .as_str()
                .ok_or_else(|| invalid("invalid grid column ID"))?;
            if !available.contains(id) || !seen.insert(id) {
                return Err(invalid("grid view contains unknown or duplicate columns"));
            }
        }
    }
    let widths = grid
        .get("widths")
        .and_then(Value::as_object)
        .ok_or_else(|| invalid("missing grid widths"))?;
    for (column, width) in widths {
        if !available.contains(column.as_str())
            || width
                .as_f64()
                .is_none_or(|v| !v.is_finite() || !(80.0..=800.0).contains(&v))
        {
            return Err(invalid("invalid saved column width"));
        }
    }
    Ok(())
}
fn zoom(value: &Value) -> Result<(), DataError> {
    if value.is_null() {
        return Ok(());
    }
    keys(value, &["x", "y"])?;
    for axis in ["x", "y"] {
        let range = value
            .get(axis)
            .ok_or_else(|| invalid("missing zoom axis"))?;
        let (low, high) = if range.get("start").is_some() {
            keys(range, &["start", "end"])?;
            (
                range.get("start").and_then(Value::as_f64),
                range.get("end").and_then(Value::as_f64),
            )
        } else {
            keys(range, &["startValue", "endValue"])?;
            (
                range.get("startValue").and_then(Value::as_f64),
                range.get("endValue").and_then(Value::as_f64),
            )
        };
        if !matches!((low,high),(Some(a),Some(b)) if a.is_finite()&&b.is_finite()&&a<b) {
            return Err(invalid("invalid zoom range"));
        }
        if range.get("start").is_some()
            && (low.is_some_and(|v| v < 0.0) || high.is_some_and(|v| v > 100.0))
        {
            return Err(invalid("invalid zoom percentage"));
        }
    }
    Ok(())
}
fn chart_options(options: &Value) -> Result<(), DataError> {
    for (field, kind) in [
        ("histogram", "histogram"),
        ("histogramRange", "histogram"),
        ("line", "line"),
        ("violinBandwidth", "violin"),
        ("whiskers", "box"),
        ("bar", "bar"),
    ] {
        let Some(value) = options.get(field) else {
            continue;
        };
        let mut request = serde_json::json!({"requestId":"notebook-validation","source":{"kind":"block","blockId":"notebook-validation"},"kind":kind,"x":"x"});
        let value = if field == "bar" {
            let mut bar = serde_json::json!({"aggregate":"count","sort":"category","limit":32});
            let object = value
                .as_object()
                .ok_or_else(|| invalid("invalid bar options"))?;
            keys(value, &["aggregate", "sort", "limit"])?;
            for (key, value) in object {
                bar[key] = value.clone();
            }
            bar
        } else {
            value.clone()
        };
        request[field] = value;
        let request: crate::query::chart::ChartRequest =
            serde_json::from_value(request).map_err(|e| invalid(e.to_string()))?;
        request.validate_options()?;
    }
    for (field, allowed) in [
        (
            "histogramNormalization",
            &["count", "percent", "density"][..],
        ),
        ("violinWidth", &["peak", "area", "count"][..]),
        ("groupOrder", &["label", "median", "count"][..]),
        ("categoryLabels", &["auto", "all"][..]),
        ("barOrientation", &["horizontal", "vertical"][..]),
    ] {
        if let Some(value) = options.get(field) {
            if value.as_str().is_none_or(|v| !allowed.contains(&v)) {
                return Err(invalid("unknown chart display option"));
            }
        }
    }
    for field in ["showOutliers", "barShowValues", "barShowShare"] {
        if options.get(field).is_some_and(|v| !v.is_boolean()) {
            return Err(invalid("invalid chart display flag"));
        }
    }
    if let Some(gap) = options.get("lineGap") {
        if gap.as_f64().is_none_or(|v| !v.is_finite() || v <= 0.0) {
            return Err(invalid("invalid line gap"));
        }
    }
    if let Some(appearance) = options.get("appearance") {
        keys(appearance, &["scatter", "line", "box", "bar"])?;
        for (field, min, max) in [
            ("scatter", 2.0, 14.0),
            ("line", 1.0, 8.0),
            ("box", 20.0, 85.0),
            ("bar", 20.0, 90.0),
        ] {
            if let Some(value) = appearance.get(field) {
                if value.as_f64().is_none_or(|v| !(min..=max).contains(&v)) {
                    return Err(invalid("invalid chart appearance"));
                }
            }
        }
    }
    Ok(())
}

impl Workspace {
    pub fn parse(bytes: &[u8], finalized: bool) -> Result<Self, DataError> {
        if bytes.len() > MAX_MANIFEST_BYTES {
            return Err(invalid("manifest exceeds 16 MiB"));
        }
        use serde::de::DeserializeSeed;
        let mut nodes = 0;
        let mut bounded = serde_json::Deserializer::from_slice(bytes);
        JsonBound {
            nodes: &mut nodes,
            depth: 0,
        }
        .deserialize(&mut bounded)
        .map_err(|e| invalid(e.to_string()))?;
        bounded.end().map_err(|e| invalid(e.to_string()))?;
        let workspace: Self = serde_json::from_slice(bytes).map_err(|e| invalid(e.to_string()))?;
        workspace.validate(finalized)?;
        Ok(workspace)
    }

    pub fn payload_entries(&self) -> Result<HashSet<String>, DataError> {
        let mut entries = HashSet::new();
        for entry in self
            .sources
            .iter()
            .filter_map(|source| source.entry.as_ref())
            .chain(
                self.results
                    .iter()
                    .filter_map(|result| result.snapshot.as_ref().map(|s| &s.entry)),
            )
            .chain(self.blocks.iter().map(|block| &block.snapshot.entry))
        {
            super::archive::safe_entry(entry)?;
            entries.insert(entry.clone());
        }
        Ok(entries)
    }

    pub fn validate(&self, finalized: bool) -> Result<(), DataError> {
        if self.format != FORMAT || self.format_version != VERSION {
            return Err(invalid(
                "unsupported format version; update Data Viewer to open this notebook",
            ));
        }
        timestamp(&self.created_at)?;
        timestamp(&self.saved_at)?;
        let mut ids = HashSet::new();
        let mut insert = |id: &str| -> Result<(), DataError> {
            if !id_valid(id) || !ids.insert(id.to_owned()) {
                return Err(invalid("invalid or duplicate persistent ID"));
            }
            Ok(())
        };
        insert(&self.id)?;
        if self.sources.len() > 256 || self.results.len() > 64 || self.blocks.len() > 32 {
            return Err(invalid("dataset count exceeds limits"));
        }
        let source_ids: HashSet<_> = self.sources.iter().map(|s| s.id.as_str()).collect();
        let result_ids: HashSet<_> = self.results.iter().map(|r| r.id.as_str()).collect();
        let block_ids: HashSet<_> = self.blocks.iter().map(|b| b.id.as_str()).collect();
        let schema: HashMap<_, _> = self
            .sources
            .iter()
            .map(|s| (s.id.as_str(), &s.columns))
            .chain(self.results.iter().map(|s| (s.id.as_str(), &s.columns)))
            .chain(self.blocks.iter().map(|s| (s.id.as_str(), &s.columns)))
            .collect();
        let mut logical_files = HashSet::new();
        for source in &self.sources {
            insert(&source.id)?;
            if logical_files.insert(source.file_id.as_str()) {
                insert(&source.file_id)?;
            }
            if !id_valid(&source.file_id)
                || !matches!(source.format.as_str(), "csv" | "parquet" | "oefH5")
            {
                return Err(invalid("invalid source descriptor"));
            }
            bounded(&source.label, 4096)?;
            columns(&source.columns)?;
            if source
                .row_count
                .is_some_and(|rows| rows > 9_007_199_254_740_991)
            {
                return Err(invalid("source row count exceeds exact coordinates"));
            }
            if let Some(csv) = &source.csv {
                keys(csv, &["headerMode", "headerUsed", "delimiter", "profile"])?;
                if !matches!(text(csv, "headerMode")?, "auto" | "present" | "absent")
                    || csv.get("headerUsed").and_then(Value::as_bool).is_none()
                    || text(csv, "delimiter")?.len() != 1
                {
                    return Err(invalid("invalid CSV read settings"));
                }
                let profile = csv
                    .get("profile")
                    .ok_or_else(|| invalid("missing CSV profile"))?;
                keys(profile, &["mode", "columns"])?;
                for column in array(profile, "columns", 16_384)? {
                    keys(
                        column,
                        &[
                            "sourceIndex",
                            "sourceName",
                            "targetType",
                            "trim",
                            "nullTokens",
                            "trueTokens",
                            "falseTokens",
                            "decimalSeparator",
                            "thousandSeparator",
                            "temporalFormats",
                            "timezonePolicy",
                            "timezoneOffsetMinutes",
                            "durationUnit",
                            "durationInputFormat",
                            "failurePolicy",
                        ],
                    )?;
                    for field in ["nullTokens", "trueTokens", "falseTokens", "temporalFormats"] {
                        for value in array(column, field, 256)? {
                            bounded(
                                value.as_str().ok_or_else(|| invalid("invalid CSV token"))?,
                                16_384,
                            )?;
                        }
                    }
                }
                let mut wire = profile.clone();
                wire["generation"] = Value::from(1);
                let _: crate::domain::CsvParsingProfile = serde_json::from_value(wire)
                    .map_err(|e| invalid(format!("invalid CSV profile: {e}")))?;
            }
            if let Some(path) = &source.path {
                bounded(path, 32_768)?;
            }
            if let Some(fingerprint) = &source.fingerprint {
                integer(&fingerprint.bytes)?;
                if let Some(hash) = &fingerprint.sha256 {
                    if !hash_valid(hash) {
                        return Err(invalid("invalid source digest"));
                    }
                }
                if let Some(ns) = &fingerprint.modified_ns {
                    integer(ns)?;
                }
            }
            if source.entry.is_some()
                && finalized
                && source
                    .fingerprint
                    .as_ref()
                    .and_then(|f| f.sha256.as_ref())
                    .is_none()
            {
                return Err(invalid("included source has no content digest"));
            }
            if let Some(entry) = &source.entry {
                if !entry.starts_with("sources/") {
                    return Err(invalid("invalid original source entry"));
                }
            }
        }
        let check_bindings = |bindings: &[Binding]| -> Result<(), DataError> {
            if bindings.len() > 64 {
                return Err(invalid("too many SQL table bindings"));
            }
            let mut aliases = HashSet::new();
            for binding in bindings {
                if !source_ids.contains(binding.source_id.as_str())
                    || !matches!(binding.column_mode.as_str(), "name" | "ordinal")
                    || binding.alias.is_empty()
                    || !aliases.insert(binding.alias.to_lowercase())
                {
                    return Err(invalid("invalid SQL table binding"));
                }
                bounded(&binding.alias, 4096)?;
            }
            Ok(())
        };
        let check_snapshot = |snapshot: &Snapshot| -> Result<(), DataError> {
            if !snapshot.entry.starts_with("snapshots/") || !snapshot.entry.ends_with(".parquet") {
                return Err(invalid("invalid snapshot entry"));
            }
            if let Some(bytes) = &snapshot.bytes {
                if integer(bytes)? > MAX_ENTRY_BYTES {
                    return Err(invalid("snapshot exceeds entry limit"));
                }
            }
            if let Some(hash) = &snapshot.sha256 {
                if !hash_valid(hash) {
                    return Err(invalid("invalid snapshot digest"));
                }
            }
            if finalized && (snapshot.bytes.is_none() || snapshot.sha256.is_none()) {
                return Err(invalid("snapshot digest is missing"));
            }
            Ok(())
        };
        for result in &self.results {
            insert(&result.id)?;
            bounded(&result.sql, 1_048_576)?;
            timestamp(&result.captured_at)?;
            columns(&result.columns)?;
            check_bindings(&result.bindings)?;
            let mut referenced = HashSet::new();
            for id in &result.referenced_source_ids {
                if !referenced.insert(id)
                    || !result
                        .bindings
                        .iter()
                        .any(|binding| binding.source_id == *id)
                {
                    return Err(invalid("invalid actual SQL source references"));
                }
            }
            if result.row_count > 9_007_199_254_740_991 {
                return Err(invalid("row count exceeds exact coordinate limit"));
            }
            if let Some(snapshot) = &result.snapshot {
                check_snapshot(snapshot)?;
            }
        }
        for block in &self.blocks {
            insert(&block.id)?;
            columns(&block.columns)?;
            timestamp(&block.captured_at)?;
            check_snapshot(&block.snapshot)?;
            if block.columns.len() > 64 || block.row_count > 9_007_199_254_740_991 {
                return Err(invalid("selection limits exceeded"));
            }
            if let Some(origin) = &block.origin {
                let ok = match text(origin, "kind")? {
                    "file" => {
                        keys(origin, &["kind", "sourceId", "plan"])?;
                        source_ids.contains(text(origin, "sourceId")?)
                    }
                    "sql" => {
                        keys(origin, &["kind", "resultId", "plan"])?;
                        result_ids.contains(text(origin, "resultId")?)
                    }
                    _ => false,
                };
                if !ok {
                    return Err(invalid("invalid selection origin"));
                }
                if let Some(plan) = nullable(origin, "plan")? {
                    let _: crate::domain::QueryPlan =
                        serde_json::from_value(plan.clone()).map_err(|e| invalid(e.to_string()))?;
                }
            }
            if let Some(selection) = &block.selection {
                keys(selection, &["rowStart", "rowEndExclusive", "columnIds"])?;
                let start = selection
                    .get("rowStart")
                    .and_then(Value::as_u64)
                    .ok_or_else(|| invalid("invalid selection row"))?;
                let end = selection
                    .get("rowEndExclusive")
                    .and_then(Value::as_u64)
                    .ok_or_else(|| invalid("invalid selection row"))?;
                if end.checked_sub(start) != Some(block.row_count) || end > 9_007_199_254_740_991 {
                    return Err(invalid("selection row range does not match snapshot"));
                }
                let mut ids = HashSet::new();
                for column in array(selection, "columnIds", 64)? {
                    let id = column
                        .as_str()
                        .ok_or_else(|| invalid("invalid selection column"))?;
                    if !ids.insert(id) {
                        return Err(invalid("duplicate selection column"));
                    }
                }
            }
        }
        let data = array(&self.state, "data", 64)?;
        keys(&self.state, &["data", "sql", "charts", "active"])?;
        let tabs = array(&self.state, "sql", 8)?;
        let sheets = array(&self.state, "charts", 12)?;
        let mut files = HashSet::new();
        for file in data {
            keys(
                file,
                &["fileId", "sourceId", "activeTab", "view", "unresolvedView"],
            )?;
            let file_id = text(file, "fileId")?;
            if !files.insert(file_id) || !source_ids.contains(text(file, "sourceId")?) {
                return Err(invalid("invalid Data document reference"));
            }
            let source = self
                .sources
                .iter()
                .find(|s| s.id == text(file, "sourceId").unwrap_or(""))
                .ok_or_else(|| invalid("missing source"))?;
            if source.file_id != file_id
                || !matches!(text(file, "activeTab")?, "data" | "schema" | "metadata")
            {
                return Err(invalid("invalid Data view"));
            }
            view(
                file.get("view")
                    .ok_or_else(|| invalid("missing Data view"))?,
                &source.columns,
            )?;
            if let Some(unresolved) = file.get("unresolvedView") {
                keys(unresolved, &["sourceId", "view", "reason"])?;
                let previous = self
                    .sources
                    .iter()
                    .find(|s| s.id == text(unresolved, "sourceId").unwrap_or(""))
                    .ok_or_else(|| invalid("missing unresolved view source"))?;
                bounded(text(unresolved, "reason")?, 4096)?;
                view(
                    unresolved
                        .get("view")
                        .ok_or_else(|| invalid("missing unresolved view"))?,
                    &previous.columns,
                )?;
            }
        }
        let mut tab_ids = HashSet::new();
        for tab in tabs {
            keys(
                tab,
                &[
                    "id",
                    "name",
                    "sql",
                    "bindings",
                    "originSourceId",
                    "lastResultId",
                    "resultView",
                ],
            )?;
            let tab_id = text(tab, "id")?;
            insert(tab_id)?;
            tab_ids.insert(tab_id);
            bounded(text(tab, "name")?, 4096)?;
            bounded(text(tab, "sql")?, 1_048_576)?;
            let bindings: Vec<Binding> = serde_json::from_value(
                tab.get("bindings")
                    .cloned()
                    .ok_or_else(|| invalid("missing SQL bindings"))?,
            )
            .map_err(|e| invalid(e.to_string()))?;
            check_bindings(&bindings)?;
            if let Some(id) = nullable_text(tab, "lastResultId")? {
                if !result_ids.contains(id) {
                    return Err(invalid("dangling last result"));
                }
            }
            if let Some(id) = nullable_text(tab, "originSourceId")? {
                if !source_ids.contains(id) {
                    return Err(invalid("dangling SQL origin"));
                }
            }
            let result_schema = tab
                .get("lastResultId")
                .and_then(Value::as_str)
                .and_then(|id| schema.get(id))
                .map_or(&[][..], |s| s.as_slice());
            view(
                tab.get("resultView")
                    .ok_or_else(|| invalid("missing SQL result view"))?,
                result_schema,
            )?;
        }
        let mut sheet_ids = HashSet::new();
        for sheet in sheets {
            keys(sheet, &["id", "name", "cards"])?;
            let sheet_id = text(sheet, "id")?;
            insert(sheet_id)?;
            sheet_ids.insert(sheet_id);
            bounded(text(sheet, "name")?, 4096)?;
            for card in array(sheet, "cards", 24)? {
                keys(
                    card,
                    &[
                        "id",
                        "title",
                        "kind",
                        "binding",
                        "x",
                        "y",
                        "filter",
                        "options",
                        "width",
                        "height",
                        "view",
                        "semanticDetail",
                        "plotDomain",
                    ],
                )?;
                insert(text(card, "id")?)?;
                bounded(text(card, "title")?, 4096)?;
                let height = card
                    .get("height")
                    .and_then(Value::as_f64)
                    .ok_or_else(|| invalid("missing chart height"))?;
                if !(170.0..=520.0).contains(&height) {
                    return Err(invalid("invalid chart height"));
                }
                if let Some(width) = nullable(card, "width")? {
                    if width
                        .as_f64()
                        .is_none_or(|v| !v.is_finite() || v <= 0.0 || v > 100.0)
                    {
                        return Err(invalid("invalid chart width percentage"));
                    }
                }
                zoom(
                    card.get("view")
                        .ok_or_else(|| invalid("missing chart view"))?,
                )?;
                if let Some(detail) = card.get("semanticDetail") {
                    keys(detail, &["kind", "x", "y"])?;
                    if text(detail, "kind")? != "range"
                        || !matches!(
                            nullable_text(card, "kind")?,
                            Some("scatter" | "line" | "histogram")
                        )
                    {
                        return Err(invalid("invalid semantic detail kind"));
                    }
                    for axis in ["x", "y"] {
                        if axis == "y" && detail.get(axis).is_none() {
                            continue;
                        }
                        let pair = array(detail, axis, 2)?;
                        if pair.len() != 2
                            || pair[0]
                                .as_f64()
                                .zip(pair[1].as_f64())
                                .is_none_or(|(a, b)| !a.is_finite() || !b.is_finite() || a >= b)
                        {
                            return Err(invalid("invalid semantic detail bounds"));
                        }
                    }
                }
                if let Some(domain) = card.get("plotDomain") {
                    let values = domain
                        .as_array()
                        .filter(|v| v.len() == 4)
                        .ok_or_else(|| invalid("invalid plot domain"))?;
                    let numbers = values
                        .iter()
                        .map(|v| {
                            v.as_f64()
                                .filter(|n| n.is_finite())
                                .ok_or_else(|| invalid("invalid plot domain value"))
                        })
                        .collect::<Result<Vec<_>, _>>()?;
                    if numbers[0] >= numbers[1] || numbers[2] >= numbers[3] {
                        return Err(invalid("invalid plot domain extent"));
                    }
                }
                let options = card
                    .get("options")
                    .ok_or_else(|| invalid("missing chart options"))?;
                keys(
                    options,
                    &[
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
                    ],
                )?;
                for field in ["xScale", "yScale"] {
                    if let Some(scale) = options.get(field) {
                        if !matches!(scale.as_str(), Some("linear" | "log" | "log10" | "log1p")) {
                            return Err(invalid("unknown chart scale"));
                        }
                    }
                }
                chart_options(options)?;
                if let Some(kind) = nullable_text(card, "kind")? {
                    if !matches!(
                        kind,
                        "scatter" | "line" | "histogram" | "box" | "violin" | "bar"
                    ) {
                        return Err(invalid("unknown chart kind"));
                    }
                }
                if let Some(binding) = nullable(card, "binding")? {
                    let valid = match text(binding, "kind")? {
                        "file" => {
                            keys(binding, &["kind", "sourceId", "selection"])?;
                            let id = text(binding, "sourceId")?;
                            if let Some(selection) = nullable(binding, "selection")? {
                                keys(selection, &["columnIds", "rowCount"])?;
                                let columns = array(selection, "columnIds", 64)?;
                                if columns.is_empty()
                                    || selection
                                        .get("rowCount")
                                        .and_then(Value::as_u64)
                                        .is_none_or(|n| n > 9_007_199_254_740_991)
                                {
                                    return Err(invalid("invalid file selection"));
                                }
                                let mut seen = HashSet::new();
                                for column in columns {
                                    let column = column
                                        .as_str()
                                        .ok_or_else(|| invalid("invalid file selection column"))?;
                                    if !seen.insert(column)
                                        || !schema
                                            .get(id)
                                            .is_some_and(|s| s.iter().any(|c| c.id == column))
                                    {
                                        return Err(invalid("invalid file selection projection"));
                                    }
                                }
                                if finalized
                                    && !self.sources.iter().any(|s| s.id == id && s.entry.is_some())
                                {
                                    return Err(invalid("a saved file selection requires a snapshot or included original"));
                                }
                            }
                            source_ids.contains(id)
                        }
                        "follow" => {
                            keys(binding, &["kind", "tabId"])?;
                            tab_ids.contains(text(binding, "tabId")?)
                        }
                        "pinned" => {
                            keys(binding, &["kind", "resultId"])?;
                            let id = text(binding, "resultId")?;
                            self.results
                                .iter()
                                .any(|r| r.id == id && r.snapshot.is_some())
                        }
                        "block" => {
                            keys(binding, &["kind", "blockId"])?;
                            block_ids.contains(text(binding, "blockId")?)
                        }
                        "unavailable" => {
                            keys(binding, &["kind", "sourceKind", "sourceId", "name"])?;
                            bounded(text(binding, "name")?, 4096)?;
                            text(binding, "sourceKind")? == "sql"
                                && id_valid(text(binding, "sourceId")?)
                        }
                        _ => false,
                    };
                    if !valid {
                        return Err(invalid("dangling or unsaved chart binding"));
                    }
                }
                nullable(card, "x")?;
                nullable(card, "y")?;
                if let Some(filter) = nullable(card, "filter")? {
                    keys(filter, &["column", "equals"])?;
                    bounded(text(filter, "equals")?, 4096)?;
                    if filter.get("column").is_none_or(|v| v.is_null()) {
                        return Err(invalid("missing chart filter column"));
                    }
                }
                for column_ref in [
                    card.get("x"),
                    card.get("y"),
                    card.pointer("/filter/column"),
                    card.pointer("/options/scatterLabel"),
                ]
                .into_iter()
                .flatten()
                .filter(|v| !v.is_null())
                {
                    keys(
                        column_ref,
                        &["datasetId", "columnId", "ordinal", "name", "logicalType"],
                    )?;
                    let dataset = text(column_ref, "datasetId")?;
                    let column = text(column_ref, "columnId")?;
                    if !schema.get(dataset).is_some_and(|cols| {
                        cols.iter().any(|c| {
                            c.id == column
                                && Some(c.ordinal as u64)
                                    == column_ref.get("ordinal").and_then(Value::as_u64)
                                && Some(c.name.as_str())
                                    == column_ref.get("name").and_then(Value::as_str)
                                && Some(c.logical_type.as_str())
                                    == column_ref.get("logicalType").and_then(Value::as_str)
                        })
                    }) {
                        return Err(invalid("invalid chart column reference"));
                    }
                }
            }
        }
        let active = self
            .state
            .get("active")
            .ok_or_else(|| invalid("missing active workspace"))?;
        keys(
            active,
            &[
                "workspace",
                "fileId",
                "sqlTabId",
                "sheetId",
                "selectedCards",
            ],
        )?;
        if !matches!(text(active, "workspace")?, "data" | "sql" | "charts") {
            return Err(invalid("unknown active workspace"));
        }
        for (field, set) in [
            ("fileId", &files),
            ("sqlTabId", &tab_ids),
            ("sheetId", &sheet_ids),
        ] {
            if let Some(id) = nullable_text(active, field)? {
                if !set.contains(id) {
                    return Err(invalid("dangling active item"));
                }
            }
        }
        let selected = active
            .get("selectedCards")
            .and_then(Value::as_object)
            .ok_or_else(|| invalid("missing selected cards"))?;
        for (sheet_id, card_id) in selected {
            if !sheets.iter().any(|sheet| {
                sheet.get("id").and_then(Value::as_str) == Some(sheet_id.as_str())
                    && sheet
                        .get("cards")
                        .and_then(Value::as_array)
                        .is_some_and(|cards| {
                            cards.iter().any(|card| card.get("id") == Some(card_id))
                        })
            }) {
                return Err(invalid("dangling selected chart"));
            }
        }
        self.payload_entries()?;
        Ok(())
    }
}
