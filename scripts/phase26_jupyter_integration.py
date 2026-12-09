"""Execute actual native exports, then edit SQL/chart settings and execute again.

This is acceptance instrumentation, not shipped output or invented execution history.
"""
from pathlib import Path, PurePosixPath
import hashlib
import json
import os
import runpy
import subprocess
import sys
import time
import zipfile

import nbformat

ROOT = Path(__file__).resolve().parents[1]
NATIVE = ROOT / ".tmp/phase-26/native"
DESTINATION = ROOT / ".tmp/phase-26/jupyter-acceptance"
os.environ["PATH"] = str(Path(sys.executable).parent) + os.pathsep + os.environ.get("PATH", "")
os.environ["JUPYTER_PATH"] = str(Path(sys.prefix) / "share/jupyter")

PARITY = '''
def assert_saved_calculation(expected, actual, path="chart"):
    import math
    if isinstance(expected, dict):
        assert isinstance(actual, dict), path
        for key, value in expected.items():
            assert key in actual, (path, "missing", key)
            assert_saved_calculation(value, actual[key], path+"."+key)
    elif isinstance(expected, list):
        assert len(expected) == len(actual), (path, "length", len(expected), len(actual))
        for i, (a, b) in enumerate(zip(expected, actual)):
            assert_saved_calculation(a, b, f"{path}[{i}]")
    elif isinstance(expected, float):
        assert math.isclose(expected, actual, rel_tol=1e-9, abs_tol=1e-10), (path, expected, actual)
    else:
        assert expected == actual, (path, expected, actual)
'''


def unpack(source, target):
    target.mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(source) as archive:
        assert len(archive.infolist()) <= 4096
        names = set()
        for entry in archive.infolist():
            name = entry.filename
            parts = PurePosixPath(name).parts
            assert name and not name.startswith("/") and "\\" not in name and ":" not in name
            assert all(part not in (".", "..") for part in parts)
            assert name.casefold() not in names
            names.add(name.casefold())
            assert entry.file_size <= 1024**3
            destination = target / name
            assert destination.resolve().is_relative_to(target.resolve())
            if entry.is_dir():
                destination.mkdir(parents=True, exist_ok=True)
            else:
                destination.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(entry) as src, destination.open("xb") as dst:
                    while chunk := src.read(1024**2):
                        dst.write(chunk)


def execute(notebook, directory, filename):
    started = time.perf_counter()
    runpy.run_path(str(directory / "execute_notebook.py"))["execute_notebook"](notebook, directory)
    nbformat.write(notebook, directory / filename)
    assert all(cell.execution_count is not None for cell in notebook.cells if cell.cell_type == "code")
    assert not (directory / "DVNB_INJECTION_SENTINEL").exists()
    return round(time.perf_counter()-started, 3)


results = []
DESTINATION.mkdir(parents=True, exist_ok=True)
for mode, basename in (("currentResults", "analysis-current.zip"), ("rerunSources", "analysis-sources.zip")):
    source = NATIVE / basename
    digest = hashlib.file_digest(source.open("rb"), "sha256").hexdigest()
    directory = DESTINATION / f"{mode}-{digest[:12]}-{time.time_ns()}"
    unpack(source, directory)
    bundle = json.loads((directory / "analysis.json").read_text("utf8"))
    assert bundle["mode"] == mode
    notebook = nbformat.read(directory / "analysis.ipynb", as_version=4)
    nbformat.validate(notebook)
    assert all(cell.execution_count is None and cell.outputs == [] for cell in notebook.cells if cell.cell_type == "code")
    kinds = {card["kind"] for sheet in bundle["workspace"]["state"]["charts"] for card in sheet["cards"] if card["kind"]}
    assert kinds == {"scatter", "line", "histogram", "box", "violin", "bar"}, kinds
    pristine = nbformat.from_dict(notebook)
    started = time.perf_counter()
    documented = subprocess.run([sys.executable, "execute_notebook.py"], cwd=directory, check=True, capture_output=True, text=True, timeout=900)
    (directory / "documented-command.log").write_text(documented.stdout + documented.stderr, encoding="utf8")
    assert not documented.stderr, documented.stderr
    documented_seconds = round(time.perf_counter()-started, 3)
    documented_notebook = nbformat.read(directory / "analysis.executed.ipynb", as_version=4)
    assert all(cell.execution_count is not None for cell in documented_notebook.cells if cell.cell_type == "code")
    assert not (directory / "DVNB_INJECTION_SENTINEL").exists()
    # Add assertions to a separate acceptance copy; do not alter the exported notebook.
    instrumented = nbformat.from_dict(json.loads(json.dumps(pristine)))
    first = next(cell for cell in instrumented.cells if cell.cell_type == "code")
    first.source += "\n" + PARITY
    count = 0
    for cell in instrumented.cells:
        if cell.cell_type == "code" and "RECALCULATED = calc_chart(" in cell.source:
            cell.source += "\nassert_saved_calculation(SAVED['data'], RECALCULATED, CARD_ID)"
            count += 1
    assert count >= 6
    runtime = execute(instrumented, directory, "acceptance.executed.ipynb")
    # Execute from a clean kernel after editing existing code cells, not by
    # appending fabricated output. Keep result schemas so chart code can rerun.
    edited = nbformat.from_dict(json.loads(json.dumps(pristine)))
    sql_edits = chart_edits = 0
    for cell in edited.cells:
        if cell.cell_type != "code":
            continue
        if mode == "rerunSources" and "SQL = RESULT_SPEC['sql']" in cell.source:
            cell.source = cell.source.replace("SQL = RESULT_SPEC['sql']", "SQL = 'SELECT * FROM (' + RESULT_SPEC['sql'].strip().rstrip(';') + ') AS edited LIMIT 7'")
            sql_edits += 1
            cell.source += "\nif RESULT_ID in DATASETS:\n    assert DATASETS[RESULT_ID].num_rows <= 7"
        if "CARD = copy.deepcopy(" in cell.source:
            cell.source += "\nif CARD['kind'] == 'histogram':\n    CARD['options']['histogram'] = {'mode': 'count', 'count': 3}\n    CARD.pop('semanticDetail', None)\n    CARD['view'] = None"
            chart_edits += 1
        if "RECALCULATED = calc_chart(" in cell.source:
            cell.source += "\nif CARD['kind'] == 'histogram':\n    assert len(RECALCULATED.get('bins', [])) <= 3"
    assert chart_edits >= 6
    assert mode != "rerunSources" or sql_edits > 0
    edited.cells.append(nbformat.v4.new_code_cell("assert ADDITIONAL_RESULT.num_rows <= 10\nassert RECALCULATED['validRows'] >= 0\nprint('Edited SQL/chart cells executed successfully')"))
    edited_runtime = execute(edited, directory, "edited.executed.ipynb")
    results.append({"mode": mode, "zip": str(source), "sha256": digest, "directory": str(directory), "chartParityAssertions": count, "documentedCommandSeconds": documented_seconds, "executedSeconds": runtime, "editedSeconds": edited_runtime, "sqlEdits": sql_edits, "chartCellsEdited": chart_edits})

(DESTINATION / "results.json").write_text(json.dumps({"verdict": "PASS", "python": sys.version, "results": results}, indent=2), encoding="utf8")
print(json.dumps({"verdict": "PASS", "results": results}))
