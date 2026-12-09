"""Independent acceptance of real readable native notebook exports.

Root runs this through the fixed entry point, after native exports. Original ZIPs
and pristine notebooks are never edited. App-perfect chart parity is intentionally
not the oracle: visible code, editable behavior, data meaning and safety are.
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
BOUND = ROOT / ".tmp/phase-26/readable-notebook"
OUTPUT = BOUND / "integration"
FORBIDDEN = {"calc_chart", "figure_from_data", "eval", "exec", "__import__"}
TRACES = {"scatter": {"Scatter", "Scattergl"}, "line": {"Scatter", "Scattergl"},
          "histogram": {"Bar", "Histogram"}, "bar": {"Bar"},
          "box": {"Box", "Scatter"}, "violin": {"Violin", "Scatter"}}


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
            assert not ((item.external_attr >> 16) & 0o170000) == 0o120000
            names.add(item.filename.casefold())
            target = destination / item.filename
            assert target.resolve().is_relative_to(destination.resolve())
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(item) as reader, target.open("xb") as writer:
                shutil.copyfileobj(reader, writer, 1024**2)
    assert not (destination / "analysis_runtime.py").exists()


def assignments(source):
    values = {}
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Constant):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    values[target.id] = node.value.value
    return values


def chart_sections(book):
    sections = {}
    current = None
    for index, cell in enumerate(book.cells):
        if cell.cell_type != "code":
            continue
        meta = cell.metadata.get("data_viewer", {})
        identifier = meta.get("cardId") if meta.get("section") == "chart" else None
        identifier = identifier or assignments(cell.source).get("CARD_ID")
        if identifier:
            current = identifier
        if current:
            sections.setdefault(current, []).append(index)
    return sections


def audit(book, directory, bundle, kinds):
    nbformat.validate(book)
    code = [cell for cell in book.cells if cell.cell_type == "code"]
    assert all(cell.execution_count is None and cell.outputs == [] for cell in code)
    requirements = (directory / "requirements.txt").read_text("utf8")
    for package in ["pandas", "numpy", "plotly", "pyarrow", "duckdb"]:
        assert f"{package}=={version(package)}" in requirements, (package, "requirements differ from documented execution environment")
    readme = (directory / "README.md").read_text("utf8").lower()
    for term in ["float", "sampling", "density", "memory", "kernel", "stable"]:
        assert term in readme, f"Missing notebook limitation/instruction: {term}"
    inline_sql = []
    for cell in code:
        tree = ast.parse(cell.source)
        for node in ast.walk(tree):
            if isinstance(node, (ast.Import, ast.ImportFrom)):
                modules = [node.module or ""] if isinstance(node, ast.ImportFrom) else [item.name for item in node.names]
                assert not any("analysis_runtime" in name for name in modules)
            if isinstance(node, ast.Call):
                name = node.func.id if isinstance(node.func, ast.Name) else node.func.attr if isinstance(node.func, ast.Attribute) else ""
                assert name not in FORBIDDEN, f"Opaque/unsafe helper call: {name}"
        values = assignments(cell.source)
        if "SQL" in values:
            assert isinstance(values["SQL"], str)
            inline_sql.append(values["SQL"])
        if cell.metadata.get("data_viewer", {}).get("section") == "sql":
            assert "SQL" in values, "Successful SQL must be inline editable, not a metadata lookup"
    expected_sql = {item["sql"] for item in bundle["workspace"]["results"] if item.get("sql")}
    assert expected_sql.issubset(set(inline_sql)), "A successful SQL statement is hidden/missing"
    sections = chart_sections(book)
    cards = {card["id"]: card for sheet in bundle["workspace"]["state"]["charts"] for card in sheet["cards"] if card.get("kind")}
    assert set(sections) == set(cards)
    observed = set()
    for identifier, indices in sections.items():
        card = cards[identifier]
        source = "\n\n".join(book.cells[index].source for index in indices)
        tree = ast.parse(source)
        direct = {node.func.attr for node in ast.walk(tree) if isinstance(node, ast.Call)
                  and isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Name) and node.func.value.id == "go"}
        assert direct & TRACES[card["kind"]], f"{card['kind']} does not construct Plotly directly"
        assert "COLUMN_LABELS" in source and "df" in source and ".copy(" in source
        assert "analysis_runtime" not in source
        (directory / f"readable-{identifier}.py").write_text(source, encoding="utf8")
        observed.add(card["kind"])
    assert observed == set(kinds)
    return sections, cards, {"chartSections": len(sections), "kinds": sorted(observed), "inlineSqlStatements": len(inline_sql), "manualSourceFiles": [f"readable-{key}.py" for key in sections]}


def execute(book, directory, basename):
    started = time.perf_counter()
    runpy.run_path(str(directory / "execute_notebook.py"))["execute_notebook"](book, directory)
    assert all(cell.execution_count is not None for cell in book.cells if cell.cell_type == "code")
    assert not any(output.output_type == "error" for cell in book.cells if cell.cell_type == "code" for output in cell.outputs)
    assert not (directory / "DVNB_INJECTION_SENTINEL").exists()
    nbformat.write(book, directory / basename)
    return round(time.perf_counter() - started, 3)


def observed_copy(pristine, sections, cards):
    book = copy.deepcopy(pristine)
    first = next(cell for cell in book.cells if cell.cell_type == "code")
    first.source += "\nimport hashlib\n_QUALITY_FIGURES = {}\n"
    for identifier, indices in sections.items():
        names = []
        for index in indices:
            for node in ast.walk(ast.parse(book.cells[index].source)):
                if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call) and isinstance(node.value.func, ast.Attribute):
                    if isinstance(node.value.func.value, ast.Name) and node.value.func.value.id == "go" and node.value.func.attr == "Figure":
                        names += [target.id for target in node.targets if isinstance(target, ast.Name)]
        assert names, f"No visible figure variable for {identifier}"
        figure = names[-1]
        names = list(EDITS[cards[identifier]["kind"]])
        book.cells[indices[-1]].source += f"\n_QUALITY_FIGURES[{identifier!r}] = {{'kind': {cards[identifier]['kind']!r}, 'json': {figure}.to_json(), 'traces': len({figure}.data), 'params': {{name: repr(globals().get(name)) for name in {names!r}}}}}\n"
    book.cells.append(nbformat.v4.new_code_cell("""
from pathlib import Path
import json
import pandas as pd
import pyarrow as pa
from analysis_io import frame as _quality_frame
_quality_report = {'figures': _QUALITY_FIGURES, 'frames': {}}
for key, value in FRAMES.items():
    assert all(isinstance(dtype, pd.ArrowDtype) for dtype in value.dtypes), (key, value.dtypes)
    assert len(value.columns) == len(set(value.columns)), key
    _table = pa.Table.from_pandas(value, preserve_index=False).replace_schema_metadata(None)
    _sink = pa.BufferOutputStream()
    with pa.ipc.new_stream(_sink, _table.schema) as _writer:
        _writer.write_table(_table)
    _quality_report['frames'][key] = {'rows': len(value), 'columns': list(value.columns), 'dtypes': [str(dtype) for dtype in value.dtypes], 'exactArrowSha256': hashlib.sha256(_sink.getvalue().to_pybytes()).hexdigest()}
assert not Path('DVNB_INJECTION_SENTINEL').exists()
(ROOT / 'quality-observed.json').write_text(json.dumps(_quality_report), encoding='utf8')
"""))
    return book


# Only visible authored parameter assignments are edited. Names are intentionally
# explicit; a missing parameter fails instead of quietly skipping edit coverage.
EDITS = {
    "scatter": {"POINT_SIZE": 11},
    "line": {"AGGREGATE": "sum", "LINE_WIDTH": 5},
    "histogram": {"BIN_MODE": "count", "BIN_COUNT": 3},
    "bar": {"AGGREGATE": "mean", "ORIENTATION": "horizontal"},
    "box": {"WHISKERS": "minmax", "SHOW_OUTLIERS": False},
    "violin": {"BANDWIDTH_FACTOR": 0.37, "SHOW_POINTS": False},
}


def edited_copy(observed, sections, cards, mode):
    book = copy.deepcopy(observed)
    changes = []
    sql_edits = 0
    for cell in book.cells:
        if cell.cell_type != "code":
            continue
        meta = cell.metadata.get("data_viewer", {})
        if mode == "rerunSources" and meta.get("section") == "sql":
            tree = ast.parse(cell.source)
            for node in ast.walk(tree):
                if isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id == "SQL" for target in node.targets):
                    assert isinstance(node.value, ast.Constant) and isinstance(node.value.value, str)
                    node.value = ast.Constant("SELECT * FROM (" + node.value.value.strip().rstrip(";") + ") AS edited LIMIT 7")
                    sql_edits += 1
            cell.source = ast.unparse(ast.fix_missing_locations(tree))
    for identifier, indices in sections.items():
        remaining = dict(EDITS[cards[identifier]["kind"]])
        for index in indices:
            tree = ast.parse(book.cells[index].source)
            for node in ast.walk(tree):
                if not isinstance(node, ast.Assign):
                    continue
                for target in node.targets:
                    if isinstance(target, ast.Name) and target.id in remaining:
                        new_value = remaining.pop(target.id)
                        node.value = ast.Constant(new_value)
                        changes.append({"cardId": identifier, "kind": cards[identifier]["kind"], "parameter": target.id, "value": new_value})
            book.cells[index].source = ast.unparse(ast.fix_missing_locations(tree))
        assert not remaining, f"Editable parameters not visible for {identifier}: {remaining}"
    assert mode != "rerunSources" or sql_edits > 0
    return book, changes, sql_edits


TYPED_PROBE = """
from decimal import Decimal
import pyarrow.parquet as pq
from analysis_io import frame as _quality_frame, stable_columns as _quality_columns
_original = pq.ParquetFile(ROOT / 'typed-boundary-original.parquet').read()
_metadata = [{'id': f'c{i}', 'ordinal': i, 'name': field.name, 'logicalType': str(field.type), 'nullable': field.nullable} for i, field in enumerate(_original.schema)]
_typed = _original.replace_schema_metadata({COLUMN_METADATA_KEY: json.dumps(_metadata).encode()})
_raw = _quality_frame(_typed)
assert list(_raw.columns) == [item['id'] for item in _metadata]
assert all(isinstance(dtype, pd.ArrowDtype) for dtype in _raw.dtypes)
def _quality_values(array):
    kind = array.type
    if pa.types.is_timestamp(kind) or pa.types.is_duration(kind) or pa.types.is_time(kind):
        return array.cast(pa.int64()).to_pylist()
    if pa.types.is_date(kind):
        return array.cast(pa.int32()).to_pylist()
    return array.to_pylist()
for i, item in enumerate(_metadata):
    _actual = _raw[item['id']].array.__arrow_array__()
    assert _actual.type == _original.column(i).type
    assert _quality_values(_actual) == _quality_values(_original.column(i)), item
# Explicit HUGEINT representation, nullable integers/uint64, exact Decimal and
# non-sequential stable IDs over just two physical columns.
_special_meta = [{'id': 'c0', 'ordinal': 0, 'name': 'same', 'logicalType': 'HUGEINT', 'nullable': True}, {'id': 'c7', 'ordinal': 1, 'name': 'same', 'logicalType': 'Utf8', 'nullable': True}]
_special = pa.table({'physical0': pa.array([Decimal('18446744073709551616'), Decimal('-9007199254741004'), None], type=pa.decimal128(38, 0)), 'physical1': pa.array(['', None, 'x'])}).replace_schema_metadata({COLUMN_METADATA_KEY: json.dumps(_special_meta).encode()})
_projected = _quality_frame(_special, ['c7', 'c0'])
assert list(_projected.columns) == ['c7', 'c0']
assert _projected['c0'].array.__arrow_array__().type == pa.decimal128(38, 0)
assert _projected['c0'].array.__arrow_array__().to_pylist() == [Decimal('18446744073709551616'), Decimal('-9007199254741004'), None]
assert _projected['c7'].array.__arrow_array__().to_pylist() == ['', None, 'x']
assert [item['name'] for item in _quality_columns(_special)] == ['same', 'same']
(ROOT / 'quality-typed.json').write_text(json.dumps({'verdict': 'PASS', 'rows': _original.num_rows, 'columns': _original.num_columns, 'rawArrowDtypeExact': True, 'hugeint38_0Exact': True, 'nonSequentialProjectionExact': True, 'duplicateLabelsPreserved': True}), encoding='utf8')
"""


def run_hostile():
    bound = ROOT / ".tmp/phase-26/hostile-generated"
    index = json.loads((bound / "index.json").read_text("utf8"))
    archive, expected = Path(index["zip"]).resolve(), Path(index["expected"]).resolve()
    assert archive.is_relative_to(bound.resolve()) and expected.is_relative_to(archive.parent)
    directory = OUTPUT / f"hostile-context-{time.time_ns()}"
    unpack(archive, directory)
    shutil.copyfile(expected, directory / "expected.json")
    bundle = json.loads((directory / "analysis.json").read_text("utf8"))
    pristine = nbformat.read(directory / "analysis.ipynb", as_version=4)
    sections, cards, readability = audit(pristine, directory, bundle, ["scatter"])
    book = observed_copy(pristine, sections, cards)
    book.cells.append(nbformat.v4.new_code_cell("""
import html
_expected = json.loads((ROOT / 'expected.json').read_text(encoding='utf8'))
_hostile = _expected['payload']
assert WORKSPACE['sources'][0]['label'] == _hostile
assert WORKSPACE['sources'][0]['path'] == _expected['sourcePath']
assert WORKSPACE['results'][0]['sql'] == _expected['sql']
assert all(card['title'] == _hostile for sheet in WORKSPACE['state']['charts'] for card in sheet['cards'])
for frame_key, raw_frame in FRAMES.items():
    assert raw_frame['c1'].array.__arrow_array__().to_pylist() == [_hostile, 'ordinary'], frame_key
for saved in _QUALITY_FIGURES.values():
    assert json.loads(saved['json'])['layout']['title']['text'] == html.escape(_hostile)
assert not Path('DVNB_INJECTION_SENTINEL').exists()
print('Hostile text remained exact raw data and escaped display text')
"""))
    seconds = execute(book, directory, "hostile-context.executed.ipynb")
    return {"verdict": "PASS", "zip": str(archive), "directory": str(directory), "seconds": seconds, "readability": readability, "sentinelAbsent": True, "rawAndEscapedContextsExact": True}


def run_boundaries(pristine, sections, cards):
    """Run actual generated visible cells against small independent oracles.

    This is a Python calculation layer, not claimed to be native/browser evidence.
    Only show() is suppressed here; the original notebook already rendered every
    direct Plotly figure in a real fresh kernel.
    """
    import math
    import numpy as np
    import pandas as pd
    import pyarrow as pa
    import plotly.graph_objects as go
    old_show = go.Figure.show
    checks = []

    def case(kind, xs, ys=None, parameters=None, x_type=None):
        identifier = next(key for key, card in cards.items() if card["kind"] == kind)
        card = cards[identifier]
        x = card["x"]["columnId"]
        y = (card.get("y") or {}).get("columnId")
        refs = [card.get("x"), card.get("y"), (card.get("filter") or {}).get("column"), (card.get("options") or {}).get("scatterLabel")]
        raw = {ref["columnId"]: pd.array([f"row-{i}" for i in range(len(xs))], dtype=pd.ArrowDtype(pa.string())) for ref in refs if ref}
        raw[x] = pd.array(xs, dtype=pd.ArrowDtype(x_type if x_type is not None else pa.string() if kind in {"bar", "box", "violin"} else pa.float64()))
        if y is not None and ys is not None:
            raw[y] = pd.array(ys, dtype=pd.ArrowDtype(pa.float64()))
        fixture = pd.DataFrame(raw)
        ns = {"pd": pd, "np": np, "pa": pa, "go": go, "math": math, "html": html, "json": json,
              "display": lambda *_args, **_kwargs: None, "COLUMN_LABELS": {key: key for key in raw}, "_FIXTURE": fixture}
        overrides = {"FILTER_COLUMN": None, "FILTER_EQUALS": None, "X_SCALE": "linear", "Y_SCALE": "linear", "SAVED_ZOOM": {"view": None, "detail": None}, **(parameters or {})}
        started = False
        for index in sections[identifier]:
            tree = ast.parse(pristine.cells[index].source)
            for node in ast.walk(tree):
                if isinstance(node, ast.Assign):
                    targets = [target.id for target in node.targets if isinstance(target, ast.Name)]
                    if "df" in targets and any(isinstance(value, ast.Name) and value.id == "FRAMES" for value in ast.walk(node.value)):
                        node.value = ast.parse("_FIXTURE.copy()", mode="eval").body
                        started = True
                    for target in targets:
                        if target in overrides:
                            node.value = ast.parse(repr(overrides[target]), mode="eval").body
            if started:
                with contextlib.redirect_stdout(io.StringIO()):
                    exec(compile(ast.fix_missing_locations(tree), f"actual-visible-{kind}-cell-{index}", "exec"), ns)
        assert started
        assert list(fixture.columns) == list(raw), "Visible plotting must not mutate the raw included fixture"
        checks.append({"kind": kind, "rows": len(xs), "parameters": parameters or {}, "verdict": "PASS"})
        return ns

    go.Figure.show = lambda *_args, **_kwargs: None
    try:
        for scale, expected in [("linear", 4), ("log", 2), ("log10", 2), ("log1p", 3)]:
            ns = case("scatter", [-1, 0, 1, 2, None, 4], [1, 2, 3, 4, 5, float("nan")], {"X_SCALE": scale})
            assert ns["VALID_ROWS"] == expected
        from decimal import Decimal
        decimal_values = [Decimal("1"), Decimal("12345678901234567890123456789012345678")]
        ns = case("scatter", decimal_values, [1, 2], x_type=pa.decimal128(38, 0))
        assert ns["VIEW_UNITS_OK"]["x"] is False, "A short first Decimal must not authorize saved zoom for later wide values"
        x = next(card["x"]["columnId"] for card in cards.values() if card["kind"] == "scatter")
        assert ns["_FIXTURE"][x].array.__arrow_array__().to_pylist() == decimal_values
        for aggregate, expected in [("sum", [4, 6, 8]), ("mean", [2, 3, 4])]:
            ns = case("line", [1, 1, 2, 2, 3, 3], [1, 3, 2, 4, 3, 5], {"AGGREGATE": aggregate, "BUCKET_SECONDS": None, "LINE_GAP": None})
            assert [float(value) for value in ns["stats"]["_line_value"]] == expected
        for normalization, expected in [("count", [2, 3]), ("percent", [40, 60]), ("density", [0.2, 0.3])]:
            ns = case("histogram", [0, 1, 2, 3, 4, None], parameters={"BIN_MODE": "count", "BIN_COUNT": 2, "HIST_RANGE": {"min": 0, "max": 4}, "NORMALIZATION": normalization})
            assert ns["histogram"]["count"].tolist() == [2, 3], "Final right bin edge must be included"
            assert np.allclose(ns["histogram"]["height"], expected)
        groups, values = ["A", "A", "B", "", "C", None], [1, 3, 5, 7, None, 9]
        for aggregate, expected in [("sum", {"A": 4, "B": 5, "": 7}), ("mean", {"A": 2, "B": 5, "": 7}), ("count", {"A": 2, "B": 1, "": 1, "C": 1})]:
            ns = case("bar", groups, values, {"AGGREGATE": aggregate, "TOP_N": 32, "BAR_SORT": "category", "ORIENTATION": "vertical"})
            actual = {str(row["_group"]): float(row["value"]) for _, row in ns["stats"].iterrows()}
            assert actual == expected
        for kind in ["box", "violin"]:
            ns = case(kind, ["A"] * 5 + ["solo", "constant", "constant", None, ""], [1, 2, 3, 4, 100, 5, 7, 7, 9, 8], {"WHISKERS": "iqr", "MAX_GROUPS": 32, "GROUP_ORDER": "label"})
            rows = {row["group"]: row for _, row in ns["stats"].iterrows()}
            assert set(rows) == {"A", "solo", "constant", ""}
            assert [rows["A"][key] for key in ["q1", "median", "q3", "low", "high"]] == [2, 3, 4, 1, 4]
            assert list(rows["A"]["outliers"]) == [100]
            assert rows["solo"]["median"] == 5 and rows["constant"]["median"] == 7
            if kind == "violin":
                assert all(np.isfinite(grid).all() and np.isfinite(density).all() for grid, density, _area in ns["curves"])
        for kind in ["scatter", "line", "histogram", "bar", "box", "violin"]:
            grouped = kind in {"bar", "box", "violin"}
            ns = case(kind, [None, None] if grouped else [None, None], [None, None] if kind != "histogram" else None)
            assert ns["VALID_ROWS"] == 0, f"Empty {kind} must remain an explicit empty result"
    finally:
        go.Figure.show = old_show
    return checks


def run_export(item):
    archive = Path(item["zip"]).resolve()
    assert archive.is_relative_to((BOUND / "native").resolve())
    digest = hashlib.file_digest(archive.open("rb"), "sha256").hexdigest()
    assert digest == item["sha256"]
    directory = OUTPUT / f"{item['example']}-{item['mode']}-{digest[:12]}-{time.time_ns()}"
    unpack(archive, directory)
    bundle = json.loads((directory / "analysis.json").read_text("utf8"))
    assert bundle["mode"] == item["mode"]
    pristine = nbformat.read(directory / "analysis.ipynb", as_version=4)
    sections, cards, readability = audit(pristine, directory, bundle, item["expectedKinds"])
    started = time.perf_counter()
    documented = subprocess.run([sys.executable, "execute_notebook.py"], cwd=directory, capture_output=True, text=True, timeout=900)
    (directory / "documented-stdout.log").write_text(documented.stdout, encoding="utf8")
    (directory / "documented-stderr.log").write_text(documented.stderr, encoding="utf8")
    assert documented.returncode == 0 and not documented.stderr, documented.stderr
    observed = observed_copy(pristine, sections, cards)
    if item["example"] == "composite" and item["mode"] == "currentResults":
        shutil.copyfile(ROOT / ".tmp/phase-26/fixtures/typed-boundary.parquet", directory / "typed-boundary-original.parquet")
        observed.cells.append(nbformat.v4.new_code_cell(TYPED_PROBE))
    observed_seconds = execute(observed, directory, "observed.executed.ipynb")
    before = json.loads((directory / "quality-observed.json").read_text("utf8"))
    boundaries = run_boundaries(pristine, sections, cards) if item["example"] == "composite" and item["mode"] == "currentResults" else []
    edited, changes, sql_edits = edited_copy(observed, sections, cards, item["mode"])
    edited_seconds = execute(edited, directory, "edited.executed.ipynb")
    after = json.loads((directory / "quality-observed.json").read_text("utf8"))
    for key, frame in before["frames"].items():
        if key.startswith("captured:"):
            assert after["frames"][key] == frame, f"SQL/chart edit changed fixed captured data: {key}"
    if item["mode"] == "rerunSources":
        replayed = [frame for key, frame in after["frames"].items() if key.startswith("replayed:")]
        assert replayed and all(frame["rows"] <= 7 for frame in replayed)
    for identifier in cards:
        assert before["figures"][identifier]["traces"] >= 1
        assert after["figures"][identifier]["traces"] >= 1
        assert before["figures"][identifier]["json"] != after["figures"][identifier]["json"], f"Visible parameter edits did not alter the {cards[identifier]['kind']} figure"
        plot = json.loads(after["figures"][identifier]["json"])
        kind = cards[identifier]["kind"]
        if kind == "scatter":
            assert plot["data"][0]["marker"]["size"] == 11
        elif kind == "line":
            assert plot["data"][0]["line"]["width"] == 5
        elif kind == "bar":
            assert plot["data"][0]["orientation"] == "h"
    return {"verdict": "PASS", "example": item["example"], "mode": item["mode"], "sha256": digest,
            "directory": str(directory), "readability": readability, "visibleEdits": changes, "sqlEdits": sql_edits,
            "documentedSeconds": round(time.perf_counter() - started - observed_seconds - edited_seconds, 3),
            "observedSeconds": observed_seconds, "editedSeconds": edited_seconds,
            "fixedFramesPreserved": True, "boundaryCases": boundaries, "frameRows": {key: value["rows"] for key, value in before["frames"].items()}}


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    index = json.loads((BOUND / "native/index.json").read_text("utf8"))
    assert index["state"] == "pass" and len(index["exports"]) == 4
    results = []
    try:
        for item in index["exports"]:
            results.append(run_export(item))
        hostile = run_hostile()
        report = {"verdict": "PASS", "results": results, "hostile": hostile}
    except Exception as error:
        report = {"verdict": "FAIL", "completed": results, "error": repr(error)}
        (OUTPUT / "results.json").write_text(json.dumps(report, indent=2), encoding="utf8")
        raise
    (OUTPUT / "results.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print(json.dumps(report))


if __name__ == "__main__":
    main()
