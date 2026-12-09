# Phase 26 — Data Viewer Notebook

Status: Phase26 remains in progress until its required gates pass. Phase25 is completed.
Baseline includes the uncommitted Phase 25 completion documents. Preserve them.
Formal Phase26 records were authorized and incorporated on2026-12-09. The formal
EXE remains unchanged; executable replacement is a separate action. Current
integration/review history and follow-ups are indexed in [README](README.md).

## Unified delivery

One Phase includes common persistent model, `.dvnb` save/restore, optional original
source inclusion and reconnection, offline interactive sheet HTML, and executable
Jupyter `.ipynb` bundles. No KPI, explanation-card, or table-card work.
Implementation order follows that list; independent preparatory research is allowed.

## Common model contract

Format name is `Data Viewer Notebook`, extension `.dvnb`, ZIP container with
`workspace.json`, original `sources/` entries, and typed `snapshots/` Parquet.
Version 1 has explicit versions and strict, bounded validation. Future migrations
are explicit version-to-version transformations tested against original fixtures;
unknown/newer versions fail without modifying the current workspace.

Files, SQL tabs, successful results, selection blocks, sheets, and cards each have
unique persistent IDs. Runtime document/session/run/result/query/block IDs are
transport-only capture/restore maps and are never treated as persistent identity.
Persist SQL editor draft independently from last successful SQL and its complete
source bindings (including aliases and column modes). Preserve committed file and
SQL view plans, visible column IDs/order/widths, card order/dimensions/title,
settings and zoom. References distinguish file, follow-tab, pinned-result, block.

Pinned results and selection blocks always have snapshots. General last results
have a save option, default enabled. An omitted result keeps its SQL/provenance
and schema metadata but is explicitly unavailable until a user runs SQL. Restore
never executes SQL automatically. Historical snapshots are labeled as saved data,
distinct from successful reruns against the current sources.

Parquet snapshots retain typed values, null vs empty strings, physical ordinal
column identity (including duplicate labels), temporal units/timezones, decimals,
64-bit values and row order. JSON numeric values must not represent precise data
cells. Snapshot files are streamed with bounded batches, never IPC cell arrays.

## Transaction and ownership contract

Saving captures an immutable model revision and backend Arc/lease ownership of
all required generations/results/views/blocks before streaming. Further edits do
not change captured content, release dependencies or clear later dirty revisions.
Sources included as originals must pass unchanged-before/after checks and full
content hashing while copying; changes fail the transaction. A same-directory
temporary file is flushed and atomically replaces the target only after final
validation and cancellation/conflict checks. One operation per canonical target,
process-safe locking plus an expected target fingerprint prevent lost updates.
Partial ZIP update is excluded: full transactional rewrite makes recovery and
space reclamation deterministic. Never serialize the whole temporary cache.

Open validates into an isolated staged workspace; errors/cancellation leave current
documents untouched. UI commits only complete staged state and remaps all IDs.
Missing/changed external files remain reconnectable placeholders. Locate file
preserves IDs/aliases/cards; ambiguous, removed or differently typed columns are
shown as unresolved and never rebound by ordinal/name guessing.

Metadata size/mtime detects likely changes; SHA-256 verifies content independently.
Shared sources have one archive entry regardless of card count. Original CSV and
Parquet formats remain unchanged. Included entries use a private managed staging
directory subject to disk/free-space budget and lifecycle cleanup. Direct ZIP
Parquet access is an experiment gate before choosing the final implementation.

## Safety and resource contract

ZIP Stored is the initial supported method. Validate entry count <= 4096,
workspace.json <= 16 MiB, each entry <= 64 GiB, total payload <= 128 GiB and safe
free space / configured managed storage, whichever is smaller. Stream IO in <= 1 MiB
chunks and typed batches in existing <= 8 MiB adaptive budgets. Reject absolute,
drive, UNC, parent traversal, backslash, empty/path-alias, duplicate casefold names,
links, encryption, unsupported compression and unknown/unreferenced payloads.
Validate references and schema before publishing a restored state. Source file
access remains in Rust and no DuckDB extension/network access is enabled.
Long save/open/export runs report progress, support cancellation and release all
leases/staging on every terminal outcome.

## HTML and Jupyter

HTML exports selected sheet cards into one offline HTML, including ECharts and
the same pure option builders/custom renderer functions (not JSON stringification
of function-valued ECharts options). Payload safely serializes `</script>` and all
untrusted text. Controls include local zoom/pan/reset only; no Rust requery is
implied. Share dialog selects labels, SQL/source descriptions/paths and explicitly
states columns, extent, sampled/aggregated counts, data time and export time.
Current extent and whole included-data extent are separate export choices.

Jupyter produces `analysis.ipynb`, `data/`, pinned package information and README
with relative paths, exported as ZIP. Modes: start from typed current snapshots,
or rerun from included originals/profiles/aliases/column modes. Cells have null
execution_count and empty outputs. Six chart types use Plotly with explicit
calculations for filters, transforms, sampling, histogram edges, quantiles/KDE,
group order/aggregation. Do not rely on differing library defaults. Unsupported
reproduction is an explicit pre-export error/warning, never a silent omission.

## Ownership and gates

Root: common contract, archive/transaction and command boundary, export foundation,
shared manifests/dev-check/tasks/docs and integration. Data specialist: typed
capture/import/leases and source fingerprints. UX specialist: notebook UI/state
capture/restore/dirty guards and existing workspace integration. Quality: pre-code
trace plan then independent fixture/E2E/offline/Jupyter/native/performance review.
Agents are not alone and must preserve others' edits. Shared DTO changes are
sequentially agreed; no parallel manifest changes.

All requested end-to-end flows, precision/security/failure/concurrency cases,
three viewport interactions/geometry/visual review, actual Tauri OS routes,
offline HTML and a new documented Jupyter environment must pass before completion.
No browser mock can close a native gate. Full suites and final draft build happen
after code convergence. Formal promotion remains a separate explicit approval.
