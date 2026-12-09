"""Readable copies of the bounded multi-notebook test data; originals unchanged."""
import hashlib
import json
from pathlib import Path
import shutil
import uuid
import zipfile

ROOT = Path(__file__).resolve().parents[2]
BOUND = ROOT / ".tmp/phase-26/multi-notebook"


def digest(filename):
    with filename.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    fixtures = json.loads((BOUND / "fixtures/index.json").read_text("utf8"))
    directory = BOUND / "preview" / str(uuid.uuid4())
    directory.mkdir(parents=True)
    titles = {"scatter": "Revenue comparison", "line": "Revenue trend", "histogram": "Order amount distribution", "box": "Revenue distribution", "violin": "Customer revenue distribution", "bar": "Sales by segment"}
    books = []
    for book in fixtures["books"]:
        source = Path(book["path"]).resolve()
        assert source.is_relative_to((BOUND / "fixtures").resolve())
        before = digest(source)
        assert before == book["sha256"]
        destination = directory / f"Sales analysis {book['label']}.dvnb"
        with zipfile.ZipFile(source) as archive, zipfile.ZipFile(destination, "x", compression=zipfile.ZIP_STORED, allowZip64=True) as output:
            assert archive.getinfo("workspace.json").file_size <= 16 * 1024**2
            model = json.loads(archive.read("workspace.json"))
            for sheet, name in zip(model["state"]["charts"], ["Sales overview", "Segment analysis", "Customer analysis"]):
                sheet["name"] = name
                for card in sheet["cards"]:
                    card["title"] = titles[card["kind"]]
            results = {result["id"]: result for result in model["results"]}
            for tab, name in zip(model["state"]["sql"], ["Revenue analysis", "Alternate scenario", "Segment analysis"]):
                tab["name"] = name
                if tab["lastResultId"] in results:
                    tab["sql"] = results[tab["lastResultId"]]["sql"]
            output.writestr("workspace.json", json.dumps(model, ensure_ascii=False, separators=(",", ":")).encode("utf8"))
            for entry in archive.infolist():
                if entry.filename == "workspace.json":
                    continue
                with archive.open(entry) as reader, output.open(entry.filename, "w", force_zip64=True) as writer:
                    shutil.copyfileobj(reader, writer, 1024**2)
        assert digest(source) == before
        books.append({"label": book["label"], "path": str(destination), "sha256": digest(destination), "original": str(source), "originalSha256": before})
    report = {"state": "pass", "books": books, "scope": "Separate human-readable preview; no original/user notebook edits"}
    (BOUND / "preview/index.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")
    print(json.dumps(report, ensure_ascii=True))


if __name__ == "__main__":
    main()
