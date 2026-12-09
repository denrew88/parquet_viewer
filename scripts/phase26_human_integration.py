"""Independent acceptance of real human-analysis notebook exports.

Only acceptance copies get instrumentation. The shipped notebook is audited
and executed without its optional provenance file before any test additions.
"""
import ast
import copy
import contextlib
import hashlib
import html
import io
from importlib.metadata import version
import json
from pathlib import Path, PurePosixPath
import runpy
import shutil
import subprocess
import sys
import time
import zipfile

import nbformat

ROOT = Path(__file__).resolve().parents[1]
BOUND = ROOT / ".tmp/phase-26/human-notebook"
OUTPUT = BOUND / "integration"
FORBIDDEN_CALLS = {"calc_chart", "figure_from_data", "eval", "exec", "__import__"}
FORBIDDEN_NAMES = {"WORKSPACE", "FRAMES", "DATASETS", "REPLAY_RESULTS", "DATASET_LABELS", "COLUMN_LABELS", "CARD_ID", "RESULT_ID", "SOURCE_ID", "FRAME_KEY", "SAVED_ZOOM", "VIEW_UNITS_OK", "INITIAL_VIEW", "PLOT_DOMAIN", "CAPTURED_CATEGORY_ORDER", "UNAPPLIED_OPTIONS", "X_SCALE", "Y_SCALE", "AGGREGATE", "ORIENTATION", "WHISKERS"}
TRACES = {"scatter": {"Scatter", "Scattergl"}, "line": {"Scatter", "Scattergl"}, "histogram": {"Bar", "Histogram"}, "bar": {"Bar"}, "box": {"Box", "Scatter"}, "violin": {"Violin", "Scatter", "Scattergl"}}


def unpack(source, destination):
    destination.mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(source) as archive:
        entries = archive.infolist()
        assert len(entries) <= 4096 and sum(item.file_size for item in entries) <= 1024**3
        names = set()
        for item in entries:
            name = PurePosixPath(item.filename)
            assert not name.is_absolute() and all(part not in (".", "..") for part in name.parts)
            assert "\\" not in item.filename and ":" not in item.filename
            assert item.filename.casefold() not in names
            assert ((item.external_attr >> 16) & 0o170000) != 0o120000
            names.add(item.filename.casefold())
            target = destination / item.filename
            assert target.resolve().is_relative_to(destination.resolve())
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(item) as reader, target.open("xb") as writer:
                shutil.copyfileobj(reader, writer, 1024**2)
    assert not (destination / "analysis_runtime.py").exists()


def seed_expectations(source):
    with zipfile.ZipFile(source) as archive:
        info = archive.getinfo("workspace.json")
        assert info.file_size <= 16 * 1024**2
        workspace = json.loads(archive.read(info))
    identities, column_ids, original_names = set(), set(), set()
    def visit(value):
        if isinstance(value, dict):
            if {"id", "ordinal", "name"}.issubset(value):
                column_ids.add(value["id"])
                original_names.add(value["name"])
            else:
                for key in ["id", "fileId", "sourceId", "resultId", "blockId", "tabId", "lastResultId", "sheetId"]:
                    if isinstance(value.get(key), str):
                        identities.add(value[key])
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)
    visit(workspace)
    return {"workspace": workspace, "identities": identities, "syntheticColumns": column_ids - original_names,
            "successfulSql": {result["sql"] for result in workspace["results"]},
            "drafts": {tab["sql"] for tab in workspace["state"]["sql"]} - {result["sql"] for result in workspace["results"]}}


def meta(cell):
    return cell.metadata.get("data_viewer", cell.metadata)


def chart_sections(book):
    sections = {}
    active = None
    for index, cell in enumerate(book.cells):
        details = meta(cell)
        name = details.get("humanChartName")
        if name and (cell.cell_type == "markdown" or details.get("stage") == "chart_description"):
            active = None
        if cell.cell_type == "code" and name:
            if active is None:
                active, suffix = name, 2
                while active in sections:
                    active, suffix = f"{name} (occurrence {suffix})", suffix + 1
            item = sections.setdefault(active, {"kind": details["kind"], "input": details["input"], "title": name, "indices": []})
            assert item["kind"] == details["kind"] and item["input"] == details["input"]
            item["indices"].append(index)
    assert sections, "No explicit human chart sections in actual notebook"
    return sections


def audit(book, directory, expected, kinds):
    nbformat.validate(book)
    sections = chart_sections(book)
    code = [cell for cell in book.cells if cell.cell_type == "code"]
    assert all(cell.execution_count is None and cell.outputs == [] for cell in code)
    text = "\n".join(cell.source for cell in code)
    metadata = json.dumps([book.metadata, *[cell.metadata for cell in book.cells]], ensure_ascii=False)
    for identity in expected["identities"]:
        assert identity not in text and identity not in metadata, f"App identity leaked into executable notebook: {identity}"
    provenance = directory / "analysis.json"
    if provenance.exists():
        provenance_text = provenance.read_text("utf8")
        json.loads(provenance_text)
        for identity in expected["identities"]:
            assert identity not in provenance_text, "Optional provenance must also be free of app IDs"
    for draft in expected["drafts"]:
        assert draft not in text
    inline_sql = []
    for cell in code:
        tree = ast.parse(cell.source)
        for node in ast.walk(tree):
            if isinstance(node, ast.Name):
                assert node.id not in FORBIDDEN_NAMES, f"App state/generic option runtime remains: {node.id}"
            if isinstance(node, ast.Constant) and isinstance(node.value, str):
                assert node.value not in expected["syntheticColumns"], f"Synthetic column identity substituted for original name: {node.value}"
            if isinstance(node, (ast.Import, ast.ImportFrom)):
                modules = [node.module or ""] if isinstance(node, ast.ImportFrom) else [item.name for item in node.names]
                assert not any("analysis_runtime" in name for name in modules)
            if isinstance(node, ast.Call):
                name = node.func.id if isinstance(node.func, ast.Name) else node.func.attr if isinstance(node.func, ast.Attribute) else ""
                assert name not in FORBIDDEN_CALLS
            if isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id == "sql" for target in node.targets):
                assert isinstance(node.value, ast.Constant) and isinstance(node.value.value, str)
                inline_sql.append(node.value.value)
                assert 'sql = """' in cell.source or "sql = '''" in cell.source, "SQL must be naturally multiline"
    assert expected["successfulSql"].issubset(set(inline_sql)), "Successful SQL A must remain exact and visible"
    assert "analysis.json" not in text, "Provenance must not be a notebook execution dependency"
    io_source = (directory / "analysis_io.py").read_text("utf8")
    io_tree = ast.parse(io_source)
    old_adapters = {"load_bundle", "stable_columns", "column_reader", "frame"}
    for node in io_tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            assert node.name not in old_adapters, f"App restoration adapter still shipped: {node.name}"
    requirements = (directory / "requirements.txt").read_text("utf8")
    for package in ["pandas", "numpy", "plotly", "pyarrow", "duckdb"]:
        assert f"{package}=={version(package)}" in requirements
    observed = set()
    manual_files = []
    for number, (name, details) in enumerate(sections.items(), 1):
        source = "\n\n".join(book.cells[index].source for index in details["indices"])
        tree = ast.parse(source)
        direct = {node.func.attr for node in ast.walk(tree) if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Name) and node.func.value.id == "go"}
        assert direct & TRACES[details["kind"]]
        assert "plot_data" in source and ".copy(" in source and details["input"] in source
        assert all(word not in source for word in ["VIEW_UNITS_OK", "CAPTURED_CATEGORY_ORDER", "_categoryOrder", "REPLAY_RESULTS"])
        filename = f"human-{number:02d}-{details['kind']}.py"
        (directory / filename).write_text(source, encoding="utf8")
        manual_files.append({"name": name, "file": filename, "lines": len(source.splitlines())})
        observed.add(details["kind"])
    assert observed == set(kinds)
    for path in (directory / "data").rglob("*"):
        for identity in expected["identities"]:
            assert identity not in path.name, "Asset names must be meaningful, not app IDs"
    return sections, {"chartSections": len(sections), "kinds": sorted(observed), "inlineSqlStatements": len(inline_sql), "manualSourceFiles": manual_files}


def execute(book, directory, filename):
    started = time.perf_counter()
    runpy.run_path(str(directory / "execute_notebook.py"))["execute_notebook"](book, directory)
    assert all(cell.execution_count is not None for cell in book.cells if cell.cell_type == "code")
    assert not any(output.output_type == "error" for cell in book.cells if cell.cell_type == "code" for output in cell.outputs)
    assert not (directory / "DVNB_INJECTION_SENTINEL").exists()
    nbformat.write(book, directory / filename)
    return round(time.perf_counter() - started, 3)


def observed_copy(pristine, sections):
    book = copy.deepcopy(pristine)
    first = next(cell for cell in book.cells if cell.cell_type == "code")
    first.source += "\nimport hashlib\nimport json\nimport pyarrow as pa\nfrom pathlib import Path\n_quality_figures = {}\n"
    inputs = sorted({details["input"] for details in sections.values()})
    for name, details in sections.items():
        book.cells[details["indices"][-1]].source += f"\n_quality_figures[{name!r}] = {{'kind': {details['kind']!r}, 'json': fig.to_json(), 'traces': len(fig.data)}}\n"
    book.cells.append(nbformat.v4.new_code_cell(f"""
_quality_report = {{'figures': _quality_figures, 'frames': {{}}}}
for name in {inputs!r}:
    value = globals()[name]
    assert all(isinstance(dtype, pd.ArrowDtype) for dtype in value.dtypes), (name, value.dtypes)
    assert len(value.columns) == len(set(value.columns)), name
    table = pa.Table.from_pandas(value, preserve_index=False).replace_schema_metadata(None)
    sink = pa.BufferOutputStream()
    with pa.ipc.new_stream(sink, table.schema) as writer:
        writer.write_table(table)
    full_file = f'quality-frame-{{name}}.arrow'
    (Path.cwd() / full_file).write_bytes(sink.getvalue().to_pybytes())
    head = pa.Table.from_pandas(value.head(7), preserve_index=False).replace_schema_metadata(None)
    head_file = f'quality-prefix-{{name}}.arrow'
    with pa.OSFile(str(Path.cwd() / head_file), 'wb') as head_sink:
        with pa.ipc.new_stream(head_sink, head.schema) as writer:
            writer.write_table(head)
    _quality_report['frames'][name] = {{'rows': len(value), 'columns': list(value.columns), 'dtypes': [str(dtype) for dtype in value.dtypes], 'exactArrowSha256': hashlib.sha256(sink.getvalue().to_pybytes()).hexdigest(), 'firstSevenArrowFile': head_file, 'fullArrowFile': full_file}}
(Path.cwd() / 'quality-observed.json').write_text(json.dumps(_quality_report), encoding='utf8')
"""))
    return book


EDITS = {"scatter": {"point_size": 11}, "line": {"line_width": 5}, "histogram": {"bin_count": 3},
         "bar": {"top_n": 2}, "box": {"iqr_multiplier": 0.25}, "violin": {"bandwidth_factor": 0.37, "show_points": False}}


def edited_copy(observed, sections, mode, expected):
    book = copy.deepcopy(observed)
    changes, sql_edits = [], 0
    for cell in book.cells:
        if cell.cell_type != "code":
            continue
        tree = ast.parse(cell.source)
        if mode == "rerunSources":
            for node in ast.walk(tree):
                if isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id == "sql" for target in node.targets):
                    assert isinstance(node.value, ast.Constant) and isinstance(node.value.value, str)
                    original = node.value.value
                    result = next(result for result in expected["workspace"]["results"] if result["sql"] == original)
                    labels = [column["name"] for column in result["columns"]]
                    assert len(set(labels)) == len(labels) and all(labels), "Schema-reorder acceptance fixture needs unique original result labels"
                    assert "__quality_added_column" not in labels
                    projection = ["424242 AS __quality_added_column"] + ['edited."' + label.replace('"', '""') + '"' for label in reversed(labels)]
                    # Explicit outer ordering avoids assuming stable order for
                    # ties in a historical ORDER BY or an unordered subquery.
                    ordering = 'edited."id" ASC' if "id" in labels else 'edited."total_quant" DESC, edited."customer_id" ASC'
                    assert "id" in labels or {"total_quant", "customer_id"}.issubset(labels)
                    node.value = ast.Constant("SELECT " + ", ".join(projection) + " FROM (" + original.strip().rstrip(";") + ") AS edited ORDER BY " + ordering + " LIMIT 7")
                    sql_edits += 1
            cell.source = ast.unparse(ast.fix_missing_locations(tree))
    for name, details in sections.items():
        remaining = dict(EDITS[details["kind"]])
        observation_marker_edited = False
        for index in details["indices"]:
            tree = ast.parse(book.cells[index].source)
            for node in ast.walk(tree):
                if isinstance(node, ast.Assign):
                    for target in node.targets:
                        if isinstance(target, ast.Name) and target.id in remaining:
                            value = remaining.pop(target.id)
                            node.value = ast.Constant(value)
                            changes.append({"name": name, "kind": details["kind"], "parameter": target.id, "value": value})
                if details["kind"] == "violin" and isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "Scattergl":
                    for keyword in node.keywords:
                        if keyword.arg == "marker" and isinstance(keyword.value, ast.Dict):
                            for key, value in zip(keyword.value.keys, keyword.value.values):
                                if isinstance(key, ast.Constant) and key.value == "size" and isinstance(value, ast.Constant) and value.value == 4:
                                    value.value = 9
                                    observation_marker_edited = True
                                    changes.append({"name": name, "kind": "violin", "operation": "observation marker size literal", "value": 9})
            book.cells[index].source = ast.unparse(ast.fix_missing_locations(tree))
        assert not remaining, f"Actual editable parameters missing: {name}: {remaining}"
        if details["kind"] == "violin":
            assert observation_marker_edited, "Direct Plotly observation style must remain editable even for singleton groups"
    assert mode != "rerunSources" or sql_edits > 0
    return book, changes, sql_edits


def input_roles(expected, sections, example):
    """Fixture binding oracle stays outside the exported notebook."""
    state = expected["workspace"]["state"]
    sheets = [sheet for sheet in state["charts"] if (sheet["name"] == "Analysis" if example == "composite" else sheet["id"] == state["active"]["sheetId"])]
    assert len(sheets) == 1, "Use the same fixture sheet selected by the actual native export"
    cards = [card for card in sheets[0]["cards"] if card.get("kind")]
    fixed, following = set(), set()
    for details in sections.values():
        matches = [card for card in cards if card["kind"] == details["kind"] and card["title"] == details["title"]]
        assert len(matches) == 1, "Acceptance fixture must have one configured chart per kind"
        (following if matches[0]["binding"]["kind"] == "follow" else fixed).add(details["input"])
    assert fixed.isdisjoint(following), "Pinned and following inputs cannot share a mutable dataframe"
    return fixed, following


def run_export(item):
    archive = Path(item["zip"]).resolve()
    assert archive.is_relative_to((BOUND / "native").resolve())
    with archive.open("rb") as reader:
        digest = hashlib.file_digest(reader, "sha256").hexdigest()
    assert digest == item["sha256"]
    expected = seed_expectations(item["seed"])
    directory = OUTPUT / f"{item['example']}-{item['mode']}-{digest[:12]}-{time.time_ns()}"
    unpack(archive, directory)
    pristine = nbformat.read(directory / "analysis.ipynb", as_version=4)
    sections, readability = audit(pristine, directory, expected, item["expectedKinds"])
    # Human provenance is not part of the executable analysis contract.
    provenance = directory / "analysis.json"
    if provenance.exists():
        provenance.rename(directory / "quality-provenance.json")
    started = time.perf_counter()
    documented = subprocess.run([sys.executable, "execute_notebook.py"], cwd=directory, capture_output=True, text=True, timeout=900)
    documented_seconds = round(time.perf_counter() - started, 3)
    (directory / "documented-stdout.log").write_text(documented.stdout, encoding="utf8")
    (directory / "documented-stderr.log").write_text(documented.stderr, encoding="utf8")
    assert documented.returncode == 0 and not documented.stderr, documented.stderr
    observed = observed_copy(pristine, sections)
    if item["example"] == "composite" and item["mode"] == "currentResults":
        shutil.copyfile(ROOT / ".tmp/phase-26/fixtures/typed-boundary.parquet", directory / "typed-boundary-original.parquet")
        observed.cells.append(nbformat.v4.new_code_cell(TYPED_PROBE))
    observed_seconds = execute(observed, directory, "observed.executed.ipynb")
    before = json.loads((directory / "quality-observed.json").read_text("utf8"))
    (directory / "quality-before.json").write_text(json.dumps(before, indent=2), encoding="utf8")
    before_prefixes = {}
    before_full = {}
    for name, frame in before["frames"].items():
        target = directory / f"quality-before-{name}.arrow"
        shutil.copyfile(directory / frame["firstSevenArrowFile"], target)
        before_prefixes[name] = target
        full_target = directory / f"quality-before-full-{name}.arrow"
        shutil.copyfile(directory / frame["fullArrowFile"], full_target)
        before_full[name] = full_target
    edited, changes, sql_edits = edited_copy(observed, sections, item["mode"], expected)
    edited_seconds = execute(edited, directory, "edited.executed.ipynb")
    after = json.loads((directory / "quality-observed.json").read_text("utf8"))
    (directory / "quality-after.json").write_text(json.dumps(after, indent=2), encoding="utf8")
    after_prefixes = {}
    after_full = {}
    for name, frame in after["frames"].items():
        target = directory / f"quality-after-{name}.arrow"
        shutil.copyfile(directory / frame["firstSevenArrowFile"], target)
        after_prefixes[name] = target
        full_target = directory / f"quality-after-full-{name}.arrow"
        shutil.copyfile(directory / frame["fullArrowFile"], full_target)
        after_full[name] = full_target
    fixed, following = input_roles(expected, sections, item["example"]) if item["mode"] == "rerunSources" else (set(before["frames"]), set())
    for name in fixed:
        assert after["frames"][name] == before["frames"][name], f"Editing SQL/chart changed a captured/fixed input: {name}"
    for name in following:
        assert after["frames"][name]["rows"] <= 7, "Following input must use the edited SQL result"
        assert after["frames"][name]["columns"][0] == "__quality_added_column", "New SQL schema must be derived from actual output, not saved ordinals"
        assert after["frames"][name]["columns"][1:] == list(reversed(before["frames"][name]["columns"])), "Reordered SQL output must keep its current original names"
        import pyarrow as pa
        import pyarrow.compute as pc
        first = pa.ipc.open_stream(before_full[name].read_bytes()).read_all()
        second = pa.ipc.open_stream(after_full[name].read_bytes()).read_all()
        sort_keys = [("id", "ascending")] if item["example"] == "composite" else [("total_quant", "descending"), ("customer_id", "ascending")]
        first = first.take(pc.sort_indices(first, sort_keys=sort_keys)).slice(0, 7)
        for column in before["frames"][name]["columns"]:
            # Compare exact logical Arrow dtype/null/value/order, independent of
            # irrelevant backing-buffer bytes, chunking and serialization padding.
            assert first.select([column]).equals(second.select([column]), check_metadata=False), f"SQL reorder changed the exact Arrow values/types associated with original label {column}"
    for name, details in sections.items():
        first, second = before["figures"][name], after["figures"][name]
        assert first["traces"] >= 1 and second["traces"] >= 1
        assert first["json"] != second["json"], f"Actual emitted operation edit did not alter {details['kind']} figure"
        figure = json.loads(second["json"])
        if details["kind"] == "scatter":
            assert figure["data"][0]["marker"]["size"] == 11
        if details["kind"] == "line":
            assert figure["data"][0]["line"]["width"] == 5
    return {"verdict": "PASS", "example": item["example"], "mode": item["mode"], "sha256": digest, "directory": str(directory),
            "readability": readability, "visibleEdits": changes, "sqlEdits": sql_edits, "provenanceRemovedBeforeExecution": True,
            "fixedInputsUnchanged": sorted(fixed), "followingInputsEdited": sorted(following), "actualSqlSchemaReorderAndAddedColumnVerified": bool(following), "reorderedValuesOracle": "Exact Arrow Table.equals by original column name against explicitly sorted full before-result top7; includes dtype/null/value/order",
            "frameRows": {name: value["rows"] for name, value in before["frames"].items()},
            "documentedSeconds": documented_seconds, "observedSeconds": observed_seconds, "editedSeconds": edited_seconds}


def reuse_completed(item, completed, prior_report):
    """Reuse only fully passed gates for byte-identical native exports."""
    matches = [saved for saved in completed if saved.get("verdict") == "PASS" and saved.get("example") == item["example"] and saved.get("mode") == item["mode"] and saved.get("sha256") == item["sha256"]]
    if not matches:
        return None
    assert len(matches) == 1
    saved = copy.deepcopy(matches[0])
    archive, directory = Path(item["zip"]).resolve(), Path(saved["directory"]).resolve()
    assert archive.is_relative_to((BOUND / "native").resolve()) and directory.is_relative_to(OUTPUT.resolve())
    with archive.open("rb") as reader:
        assert hashlib.file_digest(reader, "sha256").hexdigest() == item["sha256"]
    with zipfile.ZipFile(archive) as zipped:
        assert zipped.read("analysis.ipynb") == (directory / "analysis.ipynb").read_bytes()
    pristine = nbformat.read(directory / "analysis.ipynb", as_version=4)
    audit(pristine, directory, seed_expectations(item["seed"]), item["expectedKinds"])
    assert saved["provenanceRemovedBeforeExecution"] and not (directory / "analysis.json").exists()
    for filename in ["analysis.executed.ipynb", "observed.executed.ipynb", "edited.executed.ipynb"]:
        book = nbformat.read(directory / filename, as_version=4)
        assert all(cell.execution_count is not None for cell in book.cells if cell.cell_type == "code")
        assert not any(output.output_type == "error" for cell in book.cells if cell.cell_type == "code" for output in cell.outputs)
    assert not (directory / "documented-stderr.log").read_text("utf8")
    saved["executionReused"] = True
    saved["reuseEvidence"] = str(prior_report)
    saved["reuseReason"] = "All gates previously passed for the identical native ZIP SHA; pristine bytes, executed notebooks, requirements and metadata audit rechecked"
    return saved


TYPED_PROBE = """
from decimal import Decimal
import pyarrow.parquet as pq
from analysis_io import open_parquet
_quality_path = Path.cwd() / 'typed-boundary-original.parquet'
_quality_original = pq.ParquetFile(_quality_path).read()
_quality_names, _quality_used = [], set()
for position, field in enumerate(_quality_original.schema):
    label = field.name or f'column_{position + 1}'
    candidate, suffix = label, 2
    while candidate in _quality_used:
        candidate, suffix = f'{label}_{suffix}', suffix + 1
    _quality_names.append(candidate)
    _quality_used.add(candidate)
_quality_raw = open_parquet(_quality_path, positions=list(range(_quality_original.num_columns)), names=_quality_names).frame()
assert list(_quality_raw.columns) == _quality_names
assert all(isinstance(dtype, pd.ArrowDtype) for dtype in _quality_raw.dtypes)
def _quality_values(array):
    kind = array.type
    if pa.types.is_timestamp(kind) or pa.types.is_duration(kind) or pa.types.is_time(kind):
        return array.cast(pa.int64()).to_pylist()
    if pa.types.is_date(kind):
        return array.cast(pa.int32()).to_pylist()
    return array.to_pylist()
for position, label in enumerate(_quality_names):
    actual = _quality_raw[label].array.__arrow_array__()
    assert actual.type == _quality_original.column(position).type
    assert _quality_values(actual) == _quality_values(_quality_original.column(position)), label
_quality_positions = [11, 0, 9]
_quality_projected = open_parquet(_quality_path, positions=_quality_positions, names=['second_duplicate', 'signed_id', 'original_text']).frame()
assert list(_quality_projected.columns) == ['second_duplicate', 'signed_id', 'original_text']
for column, position in zip(_quality_projected.columns, _quality_positions):
    actual = _quality_projected[column].array.__arrow_array__()
    assert actual.type == _quality_original.column(position).type
    assert _quality_values(actual) == _quality_values(_quality_original.column(position))
_quality_special = pa.table({'physical0': pa.array([Decimal('18446744073709551616'), Decimal('-9007199254741004'), None], type=pa.decimal128(38, 0)), 'physical1': pa.array(['', None, 'x'])})
_quality_special_path = Path.cwd() / 'quality-hugeint.parquet'
pq.write_table(_quality_special, _quality_special_path)
_quality_exact = open_parquet(_quality_special_path, positions=[1, 0], names=['customer_note', 'total_quantity']).frame()
assert list(_quality_exact.columns) == ['customer_note', 'total_quantity']
assert _quality_exact['total_quantity'].array.__arrow_array__().to_pylist() == [Decimal('18446744073709551616'), Decimal('-9007199254741004'), None]
assert _quality_exact['customer_note'].array.__arrow_array__().to_pylist() == ['', None, 'x']
(Path.cwd() / 'quality-typed.json').write_text(json.dumps({'verdict': 'PASS', 'rows': _quality_original.num_rows, 'columns': _quality_original.num_columns, 'rawArrowDtypeExact': True, 'hugeint38_0Exact': True, 'physicalProjectionExact': True, 'duplicatePhysicalLabelsPreserved': True}), encoding='utf8')
"""


def run_hostile():
    bound = ROOT / ".tmp/phase-26/hostile-generated"
    index = json.loads((bound / "index.json").read_text("utf8"))
    archive, expected_path = Path(index["zip"]).resolve(), Path(index["expected"]).resolve()
    assert archive.is_relative_to(bound.resolve()) and expected_path.is_relative_to(archive.parent)
    directory = OUTPUT / f"hostile-context-{time.time_ns()}"
    unpack(archive, directory)
    expected = json.loads(expected_path.read_text("utf8"))
    shutil.copyfile(expected_path, directory / "expected.json")
    expectations = {"identities": set(expected.get("knownAppIds", [])), "syntheticColumns": set(), "successfulSql": {expected["sql"]}, "drafts": set()}
    pristine = nbformat.read(directory / "analysis.ipynb", as_version=4)
    sections, readability = audit(pristine, directory, expectations, ["scatter"])
    # Optional provenance is inspected as inert JSON, never imported by cells.
    provenance = json.loads((directory / "analysis.json").read_text("utf8"))
    def strings(value):
        if isinstance(value, str):
            yield value
        elif isinstance(value, dict):
            for key, child in value.items():
                yield key
                yield from strings(child)
        elif isinstance(value, list):
            for child in value:
                yield from strings(child)
    texts = list(strings(provenance))
    assert expected["payload"] in texts and expected["sourcePath"] in texts and expected["sql"] in texts
    (directory / "analysis.json").rename(directory / "quality-provenance.json")
    book = observed_copy(pristine, sections)
    inputs = sorted({details["input"] for details in sections.values()})
    book.cells.append(nbformat.v4.new_code_cell(f"""
_quality_expected = json.loads((Path.cwd() / 'expected.json').read_text(encoding='utf8'))
_quality_hostile = _quality_expected['payload']
_quality_matches = 0
for name in {inputs!r}:
    for column in globals()[name].columns:
        values = globals()[name][column].array.__arrow_array__().to_pylist()
        if values == [_quality_hostile, 'ordinary']:
            _quality_matches += 1
assert _quality_matches >= 1, 'Hostile raw source/label values were changed or lost'
for figure in _quality_figures.values():
    assert json.loads(figure['json'])['layout']['title']['text'] == html.escape(_quality_hostile)
assert not Path('DVNB_INJECTION_SENTINEL').exists()
print('Exact hostile SQL, source/path, raw data and escaped Plotly title contexts passed')
"""))
    seconds = execute(book, directory, "hostile-context.executed.ipynb")
    return {"verdict": "PASS", "zip": str(archive), "directory": str(directory), "seconds": seconds,
            "readability": readability, "sentinelAbsent": True, "rawAndEscapedContextsExact": True}


def run_variants():
    """Execute actual specialized compiler cells against independent literals.

    These are calculation-layer checks, separate from four real native exports
    and fresh-kernel runs. The fixture index is test evidence, never a notebook
    dependency. No chart algorithm is copied into an expected-value helper.
    """
    import math
    from fractions import Fraction
    import numpy as np
    import pandas as pd
    import pyarrow as pa
    import plotly.graph_objects as go
    bound = BOUND / "variants"
    index = json.loads((bound / "index.json").read_text("utf8"))
    literal_cases = index["sqlLiterals"]
    assert literal_cases, "Real compiler SQL literal edge fixtures are mandatory"
    for item in literal_cases:
        assignments = [node for node in ast.parse(item["source"]).body if isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id == "sql" for target in node.targets)]
        assert len(assignments) == 1
        assert ast.literal_eval(assignments[0].value) == item["sql"], "Natural multiline SQL changed its exact original bytes"
    variants = {item["caseName"]: item for item in index["variants"]}
    old_show, checks = go.Figure.show, []

    def case(case_name, xs, ys=None, x_type=None):
        item = variants[case_name]
        book_path = Path(item["notebook"]).resolve()
        assert book_path.is_relative_to(bound.resolve())
        book = nbformat.read(book_path, as_version=4)
        sections = chart_sections(book)
        assert len(sections) == 1
        details = next(iter(sections.values()))
        kind, x, y = details["kind"], item["xName"], item.get("yName")
        grouped = kind in {"bar", "box", "violin"}
        arrow_x = x_type if x_type is not None else pa.string() if grouped else pa.float64()
        x_values = pa.array(xs, type=pa.int64()).cast(arrow_x) if x_type is not None and (pa.types.is_timestamp(x_type) or pa.types.is_duration(x_type)) else xs
        raw = {x: pd.array(x_values, dtype=pd.ArrowDtype(arrow_x))}
        if y is not None and kind != "histogram":
            raw[y] = pd.array(ys, dtype=pd.ArrowDtype(pa.float64()))
        fixture = pd.DataFrame(raw)
        displays = []
        ns = {"pd": pd, "np": np, "pa": pa, "go": go, "math": math, "html": html, "json": json, "Fraction": Fraction,
              "display": lambda value, *_args, **_kwargs: displays.append(value.copy() if hasattr(value, "copy") else value),
              details["input"]: fixture.copy()}
        before = fixture.copy()
        with contextlib.redirect_stdout(io.StringIO()):
            for cell_index in details["indices"]:
                exec(compile(book.cells[cell_index].source, f"real-specialized-{case_name}-{cell_index}", "exec"), ns)
        pd.testing.assert_frame_equal(ns[details["input"]], before)
        assert isinstance(ns["fig"], go.Figure)
        checks.append({"caseName": case_name, "kind": kind, "rows": len(xs), "verdict": "PASS"})
        return ns, displays

    go.Figure.show = lambda *_args, **_kwargs: None
    try:
        for scale, expected in [("linear", 4), ("log", 2), ("log10", 2), ("log1p", 3)]:
            ns, _ = case(f"scatter-{scale}", [-1, 0, 1, 2, None, 4], [1, 2, 3, 4, 5, float("nan")])
            assert len(ns["fig"].data[0].x) == expected
        ns, _ = case("scatter-filter", [-1, 0, 1, 2, None, 4], [1, 2, 3, 4, 5, float("nan")])
        assert len(ns["fig"].data[0].x) == 1 and float(ns["fig"].data[0].x[0]) == 1
        for aggregate, expected in [("sum", [4, 6, 8]), ("mean", [2, 3, 4])]:
            ns, _ = case(f"line-{aggregate}", [1, 1, 2, 2, 3, 3], [1, 3, 2, 4, 3, 5])
            assert np.allclose(np.asarray(ns["fig"].data[0].y, dtype=float), expected)
        ns, _ = case("line-duration-sum", [1_000_000_000, 1_000_000_000, 2_000_000_000], [1, 3, 5], x_type=pa.duration("ns"))
        assert np.allclose(np.asarray(ns["fig"].data[0].x, dtype=float), [1, 2])
        assert np.allclose(np.asarray(ns["fig"].data[0].y, dtype=float), [4, 5])
        ns, _ = case("line-temporal-gap", [0, 500_000_000, 3_000_000_000], [1, 2, 3], x_type=pa.timestamp("ns", tz="UTC"))
        assert list(ns["fig"].data[0].y) == [1, 2, None, 3], "A one-second gap splits 0.5→3 seconds, not 0→0.5 seconds"
        for normalization, expected in [("count", [2, 3]), ("percent", [40, 60]), ("density", [0.2, 0.3])]:
            ns, _ = case(f"histogram-{normalization}", [0, 1, 2, 3, 4, None])
            assert np.allclose(np.asarray(ns["fig"].data[0].y, dtype=float), expected)
        groups, values = ["A", "A", "B", "", "C", None], [1, 3, 5, 7, None, 9]
        for aggregate, expected in [("sum", {"A": 4, "B": 5, "": 7}), ("mean", {"A": 2, "B": 5, "": 7}), ("count", {"A": 2, "B": 1, "": 1, "C": 1})]:
            ns, _ = case(f"bar-{aggregate}", groups, values)
            trace = ns["fig"].data[0]
            labels, numbers = (trace.y, trace.x) if trace.orientation == "h" else (trace.x, trace.y)
            assert dict(zip(labels, map(float, numbers))) == expected
        for kind in ["box", "violin"]:
            ns, displays = case(kind, ["A"] * 5 + ["solo", "constant", "constant", None, ""], [1, 2, 3, 4, 100, 5, 7, 7, 9, 8])
            summaries = [value for value in displays if isinstance(value, pd.DataFrame) and {"q1", "median", "q3"}.issubset(value.columns)]
            assert summaries, "Distribution statistics must be a visible short table"
            summary = summaries[-1]
            label_column = next(column for column in summary.columns if any(isinstance(value, str) and value == "A" for value in summary[column].tolist()))
            rows = {row[label_column]: row for _, row in summary.iterrows()}
            assert set(rows) == {"A", "solo", "constant", ""}
            assert [rows["A"][key] for key in ["q1", "median", "q3"]] == [2, 3, 4]
            assert rows["solo"]["median"] == 5 and rows["constant"]["median"] == 7
            all_y = [float(value) for trace in ns["fig"].data for value in (trace.y if trace.y is not None else []) if value is not None]
            assert 100 in all_y, "The known outlier must be shown as an observation/outlier point"
            assert np.isfinite(all_y).all()
        empty_cases = {"scatter": "scatter-linear", "line": "line-sum", "histogram": "histogram-count", "bar": "bar-sum", "box": "box", "violin": "violin"}
        for kind, name in empty_cases.items():
            ns, _ = case(name, [None, None], None if kind == "histogram" else [None, None])
            assert len(ns["plot_data"]) == 0, f"{kind} must expose empty input after exclusions"
    finally:
        go.Figure.show = old_show
    assert len(checks) == 23
    return {"cases": checks, "sqlLiteralRoundtrips": len(literal_cases), "realCompilerVariants": len(variants)}


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    assert sys.argv[1:] in ([], ["--calculations-only"], ["--resume"]), "Only bounded calculations-only or resume modes are accepted"
    if sys.argv[1:] == ["--calculations-only"]:
        try:
            variants = run_variants()
            report = {"verdict": "PASS", "layer": "real-compiler calculation cells and hostile fresh kernel, not native export", "variantCases": variants["cases"], "sqlLiteralRoundtrips": variants["sqlLiteralRoundtrips"], "realCompilerVariants": variants["realCompilerVariants"], "hostile": run_hostile()}
        except Exception as error:
            report = {"verdict": "FAIL", "layer": "calculations-only", "error": repr(error)}
            (OUTPUT / "calculation-results.json").write_text(json.dumps(report, indent=2), encoding="utf8")
            raise
        (OUTPUT / "calculation-results.json").write_text(json.dumps(report, indent=2), encoding="utf8")
        print(json.dumps(report))
        return
    index = json.loads((BOUND / "native/index.json").read_text("utf8"))
    assert index["state"] == "pass" and len(index["exports"]) == 4
    native_report = json.loads(Path(index["report"]).read_text("utf8"))
    completed, prior_report = [], None
    if sys.argv[1:] == ["--resume"]:
        current_report = OUTPUT / "results.json"
        previous = json.loads(current_report.read_text("utf8"))
        if previous.get("candidateSha256") is not None:
            assert previous["candidateSha256"] == native_report["executableSha256"], "Resume cannot mix native candidates"
        completed = previous.get("completed", previous.get("results", []))
        prior_report = OUTPUT / f"resume-source-{time.time_ns()}.json"
        shutil.copyfile(current_report, prior_report)
    results = []
    try:
        for item in index["exports"]:
            reused = reuse_completed(item, completed, prior_report) if prior_report is not None else None
            results.append(reused if reused is not None else run_export(item))
            (OUTPUT / "results.json").write_text(json.dumps({"verdict": "RUNNING", "candidateSha256": native_report["executableSha256"], "completed": results}, indent=2), encoding="utf8")
        variants = run_variants()
        hostile = run_hostile()
        report = {"verdict": "PASS", "candidateSha256": native_report["executableSha256"], "results": results, "variantCases": variants["cases"], "sqlLiteralRoundtrips": variants["sqlLiteralRoundtrips"], "realCompilerVariants": variants["realCompilerVariants"], "hostile": hostile}
    except Exception as error:
        report = {"verdict": "FAIL", "candidateSha256": native_report["executableSha256"], "completed": results, "error": repr(error)}
        (OUTPUT / "results.json").write_text(json.dumps(report, indent=2), encoding="utf8")
        raise
    (OUTPUT / "results.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print(json.dumps(report))


if __name__ == "__main__":
    main()
