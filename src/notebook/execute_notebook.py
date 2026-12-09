"""Run the exported notebook with an owned, fully closed kernel/event loop."""
from pathlib import Path
import asyncio
import os
import sys

import nbformat
from nbclient import NotebookClient


def execute_notebook(notebook, root):
    os.environ["PATH"] = str(Path(sys.executable).parent) + os.pathsep + os.environ.get("PATH", "")
    os.environ["JUPYTER_PATH"] = str(Path(sys.prefix) / "share" / "jupyter")
    client = NotebookClient(notebook, timeout=600, kernel_name="python3", shutdown_kernel="graceful", resources={"metadata": {"path": str(root)}})

    def loop_factory():
        loop = asyncio.SelectorEventLoop() if sys.platform == "win32" else asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        return loop

    try:
        with asyncio.Runner(loop_factory=loop_factory) as runner:
            runner.run(client.async_execute())
    finally:
        asyncio.set_event_loop(None)
    if client.km is not None or client.kc is not None:
        raise RuntimeError("Notebook execution did not release its owned kernel/channels.")
    return notebook


if __name__ == "__main__":
    root = Path(__file__).resolve().parent
    notebook = nbformat.read(root / "analysis.ipynb", as_version=4)
    nbformat.validate(notebook)
    execute_notebook(notebook, root)
    nbformat.write(notebook, root / "analysis.executed.ipynb")
    print("Executed all cells:", len(notebook.cells))
