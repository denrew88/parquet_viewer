"""Execute real multi-sheet native notebooks with independent scope oracles.

Reuse the completed human safety/type/execution helpers without editing their
old scripts or proofs. This wrapper adds selected-sheet and identity-count gates.
"""
import ast
import hashlib
import html
import importlib.util
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
BOUND = ROOT / ".tmp/phase-26/multi-notebook"
OUTPUT = BOUND / "integration"
spec = importlib.util.spec_from_file_location("phase26_completed_human_acceptance", ROOT / "scripts/phase26_human_integration.py")
human = importlib.util.module_from_spec(spec)
spec.loader.exec_module(human)
human.BOUND, human.OUTPUT = BOUND, OUTPUT
fixture = json.loads((BOUND / "fixtures/index.json").read_text("utf8"))
original_audit = human.audit


def markdown_plain(text):
    """Decode escaped plain labels, not render/execute arbitrary Markdown."""
    return re.sub(r"\\([\\`*_#!|{}()\[\]])", r"\1", html.unescape(text))


def audit(book, directory, expected, kinds):
    sections, result = original_audit(book, directory, expected, kinds)
    headings = [cell for cell in book.cells if cell.cell_type == "markdown" and cell.metadata.get("stage") == "sheet"]
    assert [cell.metadata["humanSheetName"] for cell in headings] == fixture["selectedSheetNames"]
    assert len(headings) == 2, "Duplicate visible sheet names must not merge sheets"
    for cell, name in zip(headings, fixture["selectedSheetNames"]):
        assert cell.source.startswith("## Sheet: ")
        assert markdown_plain(cell.source.splitlines()[0][10:]) == name
    descriptions = [cell for cell in book.cells if cell.cell_type == "markdown" and cell.metadata.get("stage") == "chart_description"]
    assert [cell.metadata["humanChartName"] for cell in descriptions] == fixture["selectedCardTitles"]
    assert [cell.metadata["kind"] for cell in descriptions] == fixture["expectedKinds"]
    for cell in descriptions:
        lines = cell.source.splitlines()
        assert lines[0].startswith("### ")
        assert markdown_plain(lines[0][4:]) == cell.metadata["humanChartName"]
        inputs = [line for line in lines if line.startswith("**Input:** ")]
        assert len(inputs) == 1 and cell.metadata["input"] in markdown_plain(inputs[0])
        assert "<script>" not in cell.source and "</script>" not in cell.source
    query_cells = [cell for cell in book.cells if cell.cell_type == "code" and cell.metadata.get("stage") in {"sql", "historical_sql"}]
    assert len(query_cells) == fixture["expectedDistinctSuccessfulResults"], "Reuse shared result IDs once; do not merge DISTINCT results by identical SQL text"
    statements = []
    registered_sales = []
    for cell in query_cells:
        tree = ast.parse(cell.source)
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id == "sql" for target in node.targets):
                statements.append(ast.literal_eval(node.value))
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "register" and node.args and isinstance(node.args[0], ast.Constant) and node.args[0].value == "sales":
                reader = node.args[1]
                assert isinstance(reader, ast.Call) and isinstance(reader.func, ast.Attribute) and isinstance(reader.func.value, ast.Name)
                registered_sales.append(reader.func.value.id)
    assert statements == [fixture["expectedSuccessfulSql"]] * fixture["expectedDistinctSuccessfulResults"]
    if query_cells[0].metadata["stage"] == "sql":
        assert len(registered_sales) == 2 and len(set(registered_sales)) == 2, "Same SQL with distinct historical bindings needs separate actual readers"
    provenance = json.loads((directory / "analysis.json").read_text("utf8"))
    records = provenance["data"]
    assert sum(record["kind"] == "result" for record in records) == 2
    assert sum(record["kind"] == "selection" for record in records) == 1
    expected_sources = 3 if provenance["mode"] == "rerunSources" else 1
    assert sum(record["kind"] == "source" for record in records) == expected_sources
    # Distinct configurations may reference one physical payload; names/settings
    # and logical input records still have to be distinct, not silently merged.
    assert len({record["variable"] for record in records}) == len(records)
    for path in directory.rglob("*"):
        if not path.is_file() or path.suffix not in {".ipynb", ".json", ".py", ".md", ".txt"}:
            continue
        text = path.read_text("utf8").casefold()
        for sentinel in fixture["excludedSentinels"]:
            assert sentinel.casefold() not in text, f"Unselected sheet dependency leaked: {sentinel}"
        assert "owner_a_live_draft" not in text and "notebook_a_draft_sentinel" not in text, "An editor draft replaced successful SQL provenance"
    result.update(selectedSheetNames=fixture["selectedSheetNames"], selectedCards=fixture["selectedCardTitles"], queryCells=len(query_cells), distinctHistoricalSalesReaders=registered_sales, originalInputs=expected_sources, uniqueLogicalInputRecords=len(records), excludedMiddleAbsent=True)
    return sections, result


def input_roles(expected, sections, _example):
    sheets = expected["workspace"]["state"]["charts"]
    cards = [card for position in fixture["selectedSheetPositions"] for card in sheets[position - 1]["cards"]]
    fixed, following = set(), set()
    for details in sections.values():
        matches = [card for card in cards if card["kind"] == details["kind"] and card["title"] == details["title"]]
        assert len(matches) == 1
        (following if matches[0]["binding"]["kind"] == "follow" else fixed).add(details["input"])
    assert fixed.isdisjoint(following)
    return fixed, following


human.audit, human.input_roles = audit, input_roles


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    index = json.loads((BOUND / "native/index.json").read_text("utf8"))
    assert index["state"] == "pass"
    native_report = json.loads(Path(index["report"]).read_text("utf8"))
    items = [item for item in index["exports"] if item["kind"] == "jupyter"]
    assert {item["mode"] for item in items} == {"currentResults", "rerunSources"} and len(items) == 2
    results = []
    try:
        for item in items:
            results.append(human.run_export({**item, "zip": item["path"], "example": "composite", "expectedKinds": fixture["expectedKinds"]}))
        report = {"verdict": "PASS", "candidateSha256": native_report["executableSha256"], "results": results, "scope": "Actual native selected sheets1+3, duplicate names, common identity dedup, distinct same-SQL bindings, types/privacy/fixed-following and full execution/edit"}
    except Exception as error:
        report = {"verdict": "FAIL", "completed": results, "error": repr(error)}
        (OUTPUT / "results.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")
        raise
    (OUTPUT / "results.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")
    print(json.dumps(report, ensure_ascii=True))


if __name__ == "__main__":
    main()
