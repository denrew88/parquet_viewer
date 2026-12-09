"""Independent tiny manifest/ZIP adversarial cases; no application imports.

Run through Root's fixed dev-check task. This generator does not judge the app.
"""
from argparse import ArgumentParser
from copy import deepcopy
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import json
import stat
import struct
import zipfile


ROOT = Path(__file__).resolve().parents[2]


def base_workspace():
    return {
        "format": "Data Viewer Notebook", "formatVersion": 1,
        "id": "workspace-quality01", "createdAt": "2026-12-06T00:00:00Z", "savedAt": "2026-12-06T00:00:00Z",
        "sources": [], "results": [], "blocks": [],
        "state": {
            "data": [], "sql": [],
            "charts": [{"id": "sheet-quality001", "name": "Quality sheet", "cards": [{
                "id": "card-quality0001", "title": "Unconfigured chart", "kind": None,
                "binding": None, "x": None, "y": None, "filter": None, "options": {},
                "width": None, "height": 380, "view": None,
            }]}],
            "active": {"workspace": "charts", "fileId": None, "sqlTabId": None,
                       "sheetId": "sheet-quality001", "selectedCards": {}},
        },
    }


def empty_view():
    plan = {"filters": [], "search": None, "sort": [], "projection": []}
    return {"draftPlan": deepcopy(plan), "committedPlan": deepcopy(plan), "grid": {"order": [], "hidden": [], "widths": {}}}


def model_cases():
    cases = []
    def add(name, accepted, change):
        workspace = base_workspace()
        change(workspace)
        cases.append({"name": name, "accepted": accepted, "workspace": workspace})
    def card(workspace): return workspace["state"]["charts"][0]["cards"][0]
    add("valid-empty", True, lambda workspace: None)
    add("valid-resized-percent-min-height", True, lambda workspace: card(workspace).update(width=50, height=170))
    add("valid-full-width-max-height", True, lambda workspace: card(workspace).update(width=100, height=520))
    for width in [0, -1, 100.0001, "50", True]:
        add(f"invalid-width-{str(width).lower()}", False, lambda workspace, value=width: card(workspace).update(width=value))
    for height in [169, 521, "380", True]:
        add(f"invalid-height-{str(height).lower()}", False, lambda workspace, value=height: card(workspace).update(height=value))
    for kind in [123, True, {}, [], "pie"]:
        add(f"invalid-kind-{type(kind).__name__}-{len(cases)}", False, lambda workspace, value=kind: card(workspace).update(kind=value))
    add("missing-kind", False, lambda workspace: card(workspace).pop("kind"))
    add("future-version", False, lambda workspace: workspace.update(formatVersion=2))
    add("wrong-format", False, lambda workspace: workspace.update(format="Jupyter Notebook"))
    add("unknown-manifest-field", False, lambda workspace: workspace.update(untrustedExtra="ignored?"))
    add("duplicate-sheet-card-id", False, lambda workspace: card(workspace).update(id="sheet-quality001"))
    for field in ["fileId", "sqlTabId", "sheetId"]:
        for value in [False, 123, []]:
            add(f"invalid-active-{field}-{type(value).__name__}", False,
                lambda workspace, key=field, candidate=value: workspace["state"]["active"].update({key: candidate}))
    for field in ["lastResultId", "originSourceId"]:
        def invalid_tab(workspace, key=field):
            tab = {"id": "sqltab-quality01", "name": "Query", "sql": "SELECT 1;", "bindings": [],
                   "originSourceId": None, "lastResultId": None, "resultView": empty_view()}
            tab[key] = 123
            workspace["state"]["sql"] = [tab]
        add(f"invalid-tab-{field}-number", False, invalid_tab)
    add("invalid-filter-missing-column", False, lambda workspace: card(workspace).update(filter={"equals": 123}))
    add("invalid-percent-zoom", False, lambda workspace: card(workspace).update(view={"x": {"start": -1, "end": 100}, "y": {"start": 0, "end": 100}}))
    add("invalid-zero-span-zoom", False, lambda workspace: card(workspace).update(view={"x": {"startValue": 2, "endValue": 2}, "y": {"start": 0, "end": 100}}))
    add("unknown-option", False, lambda workspace: card(workspace).update(options={"javascript": "alert(1)"}))
    add("invalid-log-scale", False, lambda workspace: card(workspace).update(options={"xScale": "log2"}))
    return cases


def archive(entries, compression=zipfile.ZIP_STORED):
    output = BytesIO()
    with zipfile.ZipFile(output, "w", compression=compression) as container:
        for name, payload in entries:
            container.writestr(name, payload)
    return output.getvalue()


def archive_cases(output):
    manifest = json.dumps(base_workspace(), separators=(",", ":")).encode()
    clean = archive([("workspace.json", manifest)])
    cases = []
    def write(name, data, accepted=False, category="archive"):
        path = output / f"{name}.dvnb"
        path.write_bytes(data)
        cases.append({"name": name, "path": path.name, "accepted": accepted, "category": category,
                      "bytes": len(data), "sha256": sha256(data).hexdigest()})
    write("valid-empty", clean, True)
    for index, name in enumerate([
        "../escape.csv", "/escape.csv", "C:/escape.csv", "//server/share.csv", "sources\\escape.csv",
        "sources//escape.csv", "sources/./escape.csv", "sources/../escape.csv", "sources/CON.csv",
        "sources/LPT1.csv", "sources/a:stream", "sources/a.", "sources/a ", "sources/é.csv",
    ]):
        write(f"unsafe-path-{index:02}", archive([("workspace.json", manifest), (name, b"not data")]))
    write("case-aliased-manifest", archive([("workspace.json", manifest), ("WORKSPACE.json", manifest)]))
    write("unreferenced-payload", archive([("workspace.json", manifest), ("sources/orphan/original.csv", b"id\n1\n")]))
    write("unsupported-deflate", archive([("workspace.json", manifest)], zipfile.ZIP_DEFLATED))
    symlink = zipfile.ZipInfo("sources/link/original.csv")
    symlink.create_system = 3
    symlink.external_attr = (stat.S_IFLNK | 0o777) << 16
    write("symlink-entry", archive([("workspace.json", manifest), (symlink, b"../../outside.csv")]))
    write("truncated-end", clean[:-9])
    bad = bytearray(clean)
    bad[30] = ord("x")
    write("local-central-name-mismatch", bad)
    bad = bytearray(clean)
    bad[30 + len("workspace.json") + 4] ^= 1
    write("manifest-crc-corruption", bad)
    bad = bytearray(clean)
    end = len(bad) - 22
    struct.pack_into("<H", bad, end + 8, 4097)
    struct.pack_into("<H", bad, end + 10, 4097)
    write("too-many-entries", bad)
    bad = bytearray(clean)
    central = bad.index(b"PK\x01\x02")
    struct.pack_into("<H", bad, central + 8, 1)
    struct.pack_into("<H", bad, 6, 1)
    write("encrypted-entry-flag", bad)
    bad = bytearray(clean)
    struct.pack_into("<I", bad, central + 24, 16 * 1024 * 1024 + 1)
    write("forged-manifest-size", bad)
    return cases


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / ".tmp" / "phase-26" / "quality-cases")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    manifests = model_cases()
    containers = archive_cases(args.output)
    (args.output / "model-cases.json").write_text(json.dumps(manifests, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (args.output / "archive-cases.json").write_text(json.dumps(containers, indent=2) + "\n", encoding="utf-8")
    paths = [
        {"path": "C:/analysis/orders.parquet", "accepted": True},
        {"path": "C:/분석 폴더/orders.parquet", "accepted": True},
        {"path": "\\\\?\\C:\\analysis\\orders.parquet", "accepted": True},
        {"path": "relative/orders.parquet", "accepted": False},
        {"path": "\\\\untrusted.invalid\\share\\orders.parquet", "accepted": False},
        {"path": "\\\\?\\UNC\\untrusted.invalid\\share\\orders.parquet", "accepted": False},
        {"path": "\\\\?\\unc\\untrusted.invalid\\share\\orders.parquet", "accepted": False},
        {"path": "\\\\.\\pipe\\dvnb-untrusted", "accepted": False},
        {"path": "\\\\?\\GLOBALROOT\\Device\\HarddiskVolume1\\orders.parquet", "accepted": False},
        {"path": "C:/analysis/orders.parquet:stream", "accepted": False},
        {"path": "C:/analysis/CON.parquet", "accepted": False},
        {"path": "C:/analysis/COM1.parquet", "accepted": False},
        {"path": "C:/analysis/LPT9.parquet", "accepted": False},
        {"path": "C:/analysis/orders.parquet.", "accepted": False},
    ]
    (args.output / "path-cases.json").write_text(json.dumps(paths, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"models": len(manifests), "archives": len(containers), "output": str(args.output)}))


if __name__ == "__main__":
    main()
