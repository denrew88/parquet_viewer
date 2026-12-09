"""Bounded independent fixtures for selected sheets and identical-ID notebooks.

The existing small native .dvnb supplies genuinely typed snapshots and originals.
No old fixture/output is overwritten. ZIP data is copied in bounded chunks.
"""
import copy
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path, PurePosixPath
import shutil
import uuid
import zipfile

ROOT = Path(__file__).resolve().parents[2]
BOUND = ROOT / ".tmp/phase-26/multi-notebook/fixtures"
SEED = ROOT / ".tmp/phase-26/native/매출분석.dvnb"
LIMIT = 64 * 1024**2
HOSTILE_TITLE = "Revenue </script><script>globalThis.__MN_INJECTED__=1</script>"


def digest(path):
    with path.open("rb") as reader:
        return hashlib.file_digest(reader, "sha256").hexdigest()


def safe(name):
    path = PurePosixPath(name)
    assert not path.is_absolute() and all(part not in (".", "..") for part in path.parts)
    assert "\\" not in name and ":" not in name


def reference(source, name):
    column = next(column for column in source["columns"] if column["name"] == name)
    return {"datasetId": source["id"], "columnId": column["id"], "ordinal": column["ordinal"], "name": name, "logicalType": column["logicalType"]}


def clone_result(model, original, result_id, tab_id, tab_name, source_remap):
    result = copy.deepcopy(original)
    result["id"] = result_id
    result["bindings"] = [{**binding, "sourceId": source_remap.get(binding["sourceId"], binding["sourceId"])} for binding in result["bindings"]]
    result["referencedSourceIds"] = [source_remap.get(source_id, source_id) for source_id in result["referencedSourceIds"]]
    model["results"].append(result)
    tab = copy.deepcopy(next(tab for tab in model["state"]["sql"] if tab["lastResultId"] == original["id"]))
    tab.update(id=tab_id, name=tab_name, lastResultId=result_id)
    tab["bindings"] = copy.deepcopy(result["bindings"])
    tab["sql"] = result["sql"] + "\n-- draft remains separate from this successful query"
    model["state"]["sql"].append(tab)
    return result


def rebinding(card, card_id, title, kind, key, identity):
    value = copy.deepcopy(card)
    old_dataset = (value.get("x") or {}).get("datasetId")
    value.update(id=card_id, title=title, binding={"kind": kind, key: identity})
    if kind == "file":
        value["binding"]["selection"] = None
    if kind != "follow":
        for ref in [value.get("x"), value.get("y"), (value.get("filter") or {}).get("column"), (value.get("options") or {}).get("scatterLabel")]:
            if ref and ref.get("datasetId") == old_dataset:
                ref["datasetId"] = identity
    return value


def write_archive(destination, model, archive, additions):
    with zipfile.ZipFile(destination, "x", compression=zipfile.ZIP_STORED, allowZip64=True) as output:
        manifest = json.dumps(model, ensure_ascii=False, separators=(",", ":")).encode("utf8")
        assert len(manifest) <= 16 * 1024**2
        output.writestr("workspace.json", manifest)
        for entry in archive.infolist():
            if entry.filename == "workspace.json":
                continue
            with archive.open(entry) as reader, output.open(entry.filename, "w", force_zip64=True) as writer:
                shutil.copyfileobj(reader, writer, 1024**2)
        existing = {entry.filename.casefold() for entry in archive.infolist()}
        for name, source in additions.items():
            safe(name)
            assert name.casefold() not in existing, "Never emit duplicate ZIP entries for shared source bytes"
            with source.open("rb") as reader, output.open(name, "w", force_zip64=True) as writer:
                shutil.copyfileobj(reader, writer, 1024**2)


def main():
    before = digest(SEED)
    directory = BOUND / str(uuid.uuid4())
    directory.mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(SEED) as archive:
        entries = archive.infolist()
        assert len(entries) <= 4096 and sum(entry.file_size for entry in entries) <= LIMIT
        assert len({entry.filename.casefold() for entry in entries}) == len(entries)
        for entry in entries:
            safe(entry.filename)
        model = json.loads(archive.read("workspace.json"))
        analysis_sheet = next(sheet for sheet in model["state"]["charts"] if sheet["name"] == "Analysis")
        original_cards = {card["kind"]: card for card in analysis_sheet["cards"] if card.get("kind")}
        assert set(original_cards) >= {"scatter", "line", "histogram", "bar", "box", "violin"}
        original_result = next(result for result in model["results"] if result["id"] == original_cards["scatter"]["binding"]["resultId"])
        original_tab = next(tab for tab in model["state"]["sql"] if tab["lastResultId"] == original_result["id"])
        sales_id = next(binding["sourceId"] for binding in original_result["bindings"] if binding["alias"] == "sales")
        sales = next(source for source in model["sources"] if source["id"] == sales_id)
        assert sales["format"] in {"csv", "parquet"}, "Clone the original native source and its exact saved reading settings"
        additions = {}
        cloned_sources = []
        extension = sales["format"]
        for tag, stem in [("alternate", "Alternate sales"), ("middle", "PRIVATE_SCOPE_SOURCE_SENTINEL")]:
            label = f"{stem}.{extension}"
            source = copy.deepcopy(sales)
            source.update(id=f"source-multi-{tag}", fileId=f"file-multi-{tag}", label=label)
            local = directory / label
            if sales.get("entry"):
                with archive.open(sales["entry"]) as reader, local.open("xb") as writer:
                    shutil.copyfileobj(reader, writer, 1024**2)
            else:
                path = Path(sales["path"]).resolve()
                assert path.is_relative_to(ROOT.resolve()) and path.stat().st_size <= LIMIT
                shutil.copyfile(path, local)
            content_hash = digest(local)
            source["entry"] = f"sources/{content_hash}/original.{extension}"
            assert content_hash == source["fingerprint"]["sha256"]
            assert local.stat().st_size == int(source["fingerprint"]["bytes"])
            source["path"] = str(local)
            # Distinct logical sources/configurations deliberately share their
            # identical physical bytes, just as the actual writer does.
            if source["entry"] not in archive.namelist():
                additions.setdefault(source["entry"], local)
            cloned_sources.append(source)
            model["sources"].append(source)
        alternate, middle = cloned_sources
        secondary = clone_result(model, original_result, "result-multi-secondary", "sql-multi-secondary", "Secondary revenue", {sales_id: alternate["id"]})
        private = clone_result(model, original_result, "result-multi-private", "sql-multi-private", "PRIVATE_SCOPE_QUERY_SENTINEL", {sales_id: middle["id"]})
        first_id, middle_id, third_id = "sheet-multi-first", "sheet-multi-middle", "sheet-multi-third"
        first = [
            rebinding(original_cards["scatter"], "card-multi-pinned", HOSTILE_TITLE, "pinned", "resultId", original_result["id"]),
            rebinding(original_cards["line"], "card-multi-follow", "Revenue trend", "follow", "tabId", original_tab["id"]),
            rebinding(original_cards["histogram"], "card-multi-histogram", "Order amount distribution", "file", "sourceId", sales_id),
        ]
        hidden = [rebinding(original_cards["bar"], "card-multi-private", "PRIVATE_SCOPE_CARD_SENTINEL", "follow", "tabId", "sql-multi-private")]
        third = [
            rebinding(original_cards["box"], "card-multi-block", HOSTILE_TITLE, "block", "blockId", original_cards["box"]["binding"]["blockId"]),
            rebinding(original_cards["violin"], "card-multi-violin", "Customer revenue distribution", "follow", "tabId", "sql-multi-secondary"),
            rebinding(original_cards["bar"], "card-multi-bar", "Sales by segment", "follow", "tabId", original_tab["id"]),
        ]
        # A copied follow axis still describes the historical result for its tab.
        for card in [third[1], hidden[0]]:
            target = secondary["id"] if card is third[1] else private["id"]
            for ref in [card.get("x"), card.get("y"), (card.get("filter") or {}).get("column")]:
                if ref:
                    ref["datasetId"] = target
        model["state"]["charts"] = [{"id": first_id, "name": "Sales / 매출", "cards": first}, {"id": middle_id, "name": "Private sheet", "cards": hidden}, {"id": third_id, "name": "Sales / 매출", "cards": third}]
        model["state"]["active"].update(workspace="charts", sheetId=first_id, selectedCards={first_id: first[0]["id"], middle_id: hidden[0]["id"], third_id: third[0]["id"]})
        books = []
        for label in ["A", "B"]:
            variant = copy.deepcopy(model)
            variant["state"]["sql"][0]["sql"] += f"\n-- NOTEBOOK_{label}_DRAFT_SENTINEL"
            variant["savedAt"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            destination = directory / f"Notebook {label}.dvnb"
            write_archive(destination, variant, archive, additions)
            books.append({"label": label, "path": str(destination), "sha256": digest(destination)})
    assert digest(SEED) == before
    shared = directory / "shared-profiles.csv"
    shared.write_text("id,amount,label\n1,001,small\n2,002,medium\n3,,empty\n", encoding="utf8", newline="")
    drop = directory / "os-drop-active-only.csv"
    drop.write_text("marker,value\nDROP_ROUTE_B_ONLY,17\nDROP_ROUTE_B_ONLY,29\n", encoding="utf8", newline="")
    result = {"state": "pass", "directory": str(directory), "seed": str(SEED), "seedSha256": before, "books": books,
              "sharedCsv": str(shared), "osDropCsv": str(drop), "selectedSheetPositions": [1, 3],
              "selectedSheetNames": ["Sales / 매출", "Sales / 매출"], "selectedCardTitles": [card["title"] for card in first + third],
              "expectedKinds": [card["kind"] for card in first + third], "expectedSuccessfulSql": original_result["sql"],
              "expectedDistinctSuccessfulResults": 2, "excludedSentinels": ["PRIVATE_SCOPE_SOURCE_SENTINEL", "PRIVATE_SCOPE_QUERY_SENTINEL", "PRIVATE_SCOPE_CARD_SENTINEL"],
              "identicalPersistentWorkspaceId": model["id"], "sharedCsvExpectedText": ["001", "002", ""], "sharedCsvExpectedNumber": [1, 2, None]}
    (directory / "index.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf8")
    (BOUND / "index.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf8")
    print(json.dumps(result, ensure_ascii=True))


if __name__ == "__main__":
    main()
