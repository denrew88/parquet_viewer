"""Execute the real Rust-generated hostile-context ZIP in a fresh Python kernel.

Only the prepared fixed environment/task may run this acceptance script. It does
not generate expected Python literals from the malicious input.
"""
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
BOUND = ROOT / ".tmp/phase-26/hostile-generated"
index = json.loads((BOUND / "index.json").read_text("utf8"))
archive = Path(index["zip"]).resolve()
expected = Path(index["expected"]).resolve()
assert archive.is_relative_to(BOUND.resolve()) and expected.is_relative_to(archive.parent)
directory = archive.parent / f"executed-{time.time_ns()}"
directory.mkdir()
with zipfile.ZipFile(archive) as bundle:
    assert len(bundle.infolist()) <= 64
    assert sum(entry.file_size for entry in bundle.infolist()) <= 8 * 1024**2
    for entry in bundle.infolist():
        name = PurePosixPath(entry.filename)
        assert not name.is_absolute() and ".." not in name.parts
        assert "\\" not in entry.filename and ":" not in entry.filename
        target = directory / entry.filename
        assert target.resolve().is_relative_to(directory.resolve())
        target.parent.mkdir(parents=True, exist_ok=True)
        with bundle.open(entry) as source, target.open("xb") as destination:
            shutil.copyfileobj(source, destination, 1024**2)
shutil.copyfile(expected, directory / "expected.json")
original = nbformat.read(directory / "analysis.ipynb", as_version=4)
nbformat.validate(original)
assert all(cell.execution_count is None and cell.outputs == [] for cell in original.cells if cell.cell_type == "code")
run = subprocess.run([sys.executable, "execute_notebook.py"], cwd=directory, capture_output=True, text=True, timeout=120)
(directory / "documented-stdout.log").write_text(run.stdout, encoding="utf8")
(directory / "documented-stderr.log").write_text(run.stderr, encoding="utf8")
assert run.returncode == 0, run.stderr
assert not (directory / "DVNB_INJECTION_SENTINEL").exists()
checks = nbformat.from_dict(json.loads(json.dumps(original)))
checks.cells.append(nbformat.v4.new_code_cell("""
import html
EXPECTED = json.loads((ROOT / 'expected.json').read_text(encoding='utf8'))
HOSTILE = EXPECTED['payload']
assert WORKSPACE['sources'][0]['label'] == HOSTILE
assert WORKSPACE['sources'][0]['path'] == EXPECTED['sourcePath']
assert WORKSPACE['results'][0]['sql'] == EXPECTED['sql']
assert all(card['title'] == HOSTILE for sheet in WORKSPACE['state']['charts'] for card in sheet['cards'])
assert all(card['data']['pointDetails'][0]['label'] == HOSTILE for card in BUNDLE['chartData'])
assert len(DATASETS) == 2
for table in DATASETS.values():
    assert table.slice(0, 2).column(1).to_pylist() == [HOSTILE, 'ordinary']
for sheet in WORKSPACE['state']['charts']:
    for card in sheet['cards']:
        saved = next(item for item in BUNDLE['chartData'] if item['cardId'] == card['id'])
        assert figure_from_data(saved['data'], card).layout.title.text == html.escape(HOSTILE)
assert not Path('DVNB_INJECTION_SENTINEL').exists()
print('Hostile SQL/title/source/path/label stayed exact semantic data')
"""))
runpy.run_path(str(directory / "execute_notebook.py"))["execute_notebook"](checks, directory)
assert not (directory / "DVNB_INJECTION_SENTINEL").exists()
assert all(cell.execution_count is not None for cell in checks.cells if cell.cell_type == "code")
assert not any(output.output_type == "error" for cell in checks.cells if cell.cell_type == "code" for output in cell.outputs)
nbformat.write(checks, directory / "semantic-context.executed.ipynb")
result = {"verdict": "PASS", "zip": str(archive), "directory": str(directory), "generator": index["generator"], "freshKernelExecuted": True, "sentinelAbsent": True, "semanticEquality": ["SQL", "chart title", "source label", "source path", "point label", "typed dataset value", "Plotly title"], "documentedReturnCode": run.returncode, "documentedStderrBytes": len(run.stderr.encode()), "codeCellsExecuted": sum(cell.cell_type == "code" for cell in checks.cells)}
(directory / "results.json").write_text(json.dumps(result, indent=2), encoding="utf8")
print(json.dumps(result))
