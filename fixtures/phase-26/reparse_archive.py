"""Copy the known local native fixture, changing only one source path.

Acceptance-only helper. Payloads stream in 1 MiB chunks; no archive extraction.
Do not pass arbitrary user archives or network paths to this script.
"""

import json
from pathlib import Path
import shutil
import sys
import zipfile


def main():
    root = Path(__file__).resolve().parents[2]
    source = root / ".tmp/phase-26/native/external.dvnb"
    output = Path(sys.argv[1]).resolve()
    bound = (root / ".tmp/phase-26/reparse").resolve()
    if not output.is_relative_to(bound) or output.name != "source-junction.dvnb":
        raise ValueError("Output must be a new owned reparse fixture")
    link_path = output.parent / "link" / "poison.csv"
    if output.exists():
        raise ValueError("Never overwrite an existing archive")
    with zipfile.ZipFile(source) as original:
        entries = original.infolist()
        if len(entries) > 4096 or sum(e.file_size for e in entries) > 128 * 1024**2:
            raise ValueError("Native acceptance fixture exceeds preparation bounds")
        manifest = [e for e in entries if e.filename == "workspace.json"]
        if len(manifest) != 1 or manifest[0].file_size > 16 * 1024**2:
            raise ValueError("Expected exactly one bounded workspace.json")
        workspace = json.loads(original.read(manifest[0]))
        if not workspace["sources"] or workspace["sources"][0]["entry"] is not None:
            raise ValueError("Expected the ordinary external-source native fixture")
        workspace["sources"][0]["path"] = str(link_path)
        with zipfile.ZipFile(output, "x", compression=zipfile.ZIP_STORED, allowZip64=True) as copied:
            for entry in entries:
                if entry.filename == "workspace.json":
                    copied.writestr(entry.filename, json.dumps(workspace, ensure_ascii=False).encode())
                else:
                    with original.open(entry) as reader, copied.open(entry.filename, "w", force_zip64=True) as writer:
                        shutil.copyfileobj(reader, writer, length=1024**2)
    print(json.dumps({"archive": str(output), "sourcePath": str(link_path), "entries": len(entries)}))


if __name__ == "__main__":
    main()
