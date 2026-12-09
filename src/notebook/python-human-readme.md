# Analysis notebook

Mode: {{MODE}}. Use Python 3.13 and keep the complete exported directory together.

Windows PowerShell:

    py -3.13 -m venv .venv
    .\.venv\Scripts\Activate.ps1
    python -m pip install -r requirements.txt
    python execute_notebook.py

Linux/macOS:

    python3.13 -m venv .venv
    . .venv/bin/activate
    python -m pip install -r requirements.txt
    python execute_notebook.py

Open analysis.ipynb in Jupyter or VS Code with this environment. Run from the top:
read the named input files, inspect the successful SQL/result, then select columns,
filter, calculate statistics and construct each Plotly figure. Edit the actual SQL,
column names, data operations and displayed chart parameters. Generated cells are
unexecuted (execution_count=null, outputs=[]); the runner writes a separate
analysis.executed.ipynb.

Current-results mode starts from named captured Parquet files. Historical SQL is
explanatory in this mode; modify the captured pandas dataframe or chart code.
Source mode streams included CSV/Parquet into DuckDB, shows the actual successful
SQL inline and executes it directly. Each SQL registration creates a fresh reader,
so the SQL cell can be rerun without rerunning the input cells. Edited SQL output
uses its actual column names and order. Update a chart's visible selected columns
if you rename or remove a column. Following charts use the new result, while
separately named captured results and selection blocks stay fixed.

Original files remain read-only. DuckDB permits one SELECT/WITH statement, with
external file access and extension loading disabled. Files are read only through
relative paths inside this directory. CSV header, source-column positions,
conversion, null tokens and precise logical types are in each human-readable
data/*.read.json file; these settings files are required input, not analysis state.
analysis.json is optional human provenance and is never loaded by the notebook.

Original unique column names are unchanged. Duplicate and empty names get explicit
noncolliding aliases, with the original-to-notebook mapping displayed when needed.
Raw pandas ArrowDtype values preserve int64/uint64, decimal, nanosecond/timezone
timestamps, NULL versus empty strings and row order. Sidecar cell states stay in
the snapshots and do not become chart columns. Only the visible plotting copies
are converted to floating-point values, which can round large integers/decimals.

Calculations use ordinary pandas/NumPy/Plotly, with selected operations shown in
the cells. Sampling, KDE, quartiles, group order and display can differ from the
desktop app. Explicit limits disclose omitted display points/groups. A group
containing one already-aggregated observation has no within-group distribution:
use unaggregated data or a broader category for a meaningful violin. Saved app
zoom/detail is not reconstructed; the chart description notes this when needed.
Use Plotly zoom/reset or edit ordinary axis ranges directly.

Memory belongs to the Python kernel. Lazy SQL readers do not pre-load original
files into pandas, but query output, named chart frames and plotting/statistics
arrays can use substantial RAM. They are not the app's bounded page cache. Each
needed input frame is reused across its charts. Reduce data with SQL or select a
smaller block in the desktop app before exporting when necessary.

Source mode includes whole required originals; current-results mode includes only
disclosed captured columns. Data filenames and provenance honor sharing options.
SQL can contain user-written path text. Keep this entire bundle together when
sharing it; a standalone ipynb does not include the data and type-reader settings.
