# Readable notebook follow-up — independent review

Execution mode: independent source review, 2026-12-07. This is the bounded
native-generator follow-up, not a verdict on the wider Phase 26 OS gates.

## Pre-build source review

Reviewed `jupyter.rs` (literal generation, successful-SQL orchestration,
dataset roles, required-column unions and sharing reductions),
`jupyter_chart_cells.rs` (all six visible analysis/Plotly sections), and
`python_io.py` (stable-ID physical projection and ArrowDtype frames).

One correctness finding was returned to Root/Data: Decimal saved-view
compatibility examined only the first non-null value's digit count. A short
first Decimal does not prove that subsequent values, scales or app relative
coordinates match raw Python floats. Recommendation: skip saved Decimal zoom
conservatively and keep the existing incompatible-coordinate diagnostic.
This finding does not affect raw-data precision, but can display the wrong
initial axis range. Root changed all Decimal saved-view units to incompatible.
Quality read that correction in the actual native-exported scatter source;
the integration script additionally checks first-value-small/later-value-wide
Decimal128(38,0) against the actual setup. That executed regression passed.

No additional HIGH issue was found in this scoped source review. In particular:

- SQL and metadata strings use JSON quoting with explicit U+2028/U+2029 escapes.
  The actual successful statement is an adjacent-literal `SQL` assignment.
  User text is not interpolated as Python syntax. Raw metadata stays unchanged;
  Plotly titles/labels/hover strings use display-context `html.escape`.
- Source reruns populate `REPLAY_RESULTS`; pinned and selection frames use
  captured datasets. Required columns are unioned once per dataset role.
  Stable IDs are resolved through metadata physical positions, not ID suffixes.
- Raw pandas columns use ArrowDtype; numeric plot columns are explicit copies.
  Exact Fraction sums avoid fixed-width overflow or Decimal context rounding.
- Unknown settings fail explicitly. Known settings irrelevant to the chosen
  chart are printed in `UNAPPLIED_OPTIONS` (including bar category-label mode).
  Sampling, KDE, group limits, float coordinates, collation and Python-kernel
  RAM differences are disclosed. This accepts the user's relaxed algorithm
  parity requirement without claiming app-identical statistics.

## Acceptance readiness / no inferred PASS

Quality scripts are `scripts/phase26_readable_native.mjs` and
`scripts/phase26_readable_integration.py`. Root runs the fixed
`phase26-readable-native` / `phase26-readable-integration` tasks after the
separate readable candidate is built. The scripts preserve seed hashes and
original ZIPs, request actual native exports of the composite six-chart and
user SUM/violin analyses in both modes, audit pristine cells and direct Plotly,
execute fresh kernels, edit SQL/chart parameters, compare fixed-frame exact
Arrow hashes, probe typed/duplicate-label projection and hostile contexts.

RN06–RN08 are not passed by AST inspection. The integration script includes
21 actual-visible-cell calculations using independent small expected values:
four scatter domains, two repeated-key line aggregates, three histogram
normalizations/final-edge checks, three categorical aggregates, two grouped
distribution/outlier/KDE cases, six all-empty chart cases and the Decimal
saved-view compatibility regression. Exact ArrowDtype,
HUGEINT/Decimal38, temporal epoch and stable-ID probes are additional checks.

The generated-artifact executions, edits, actual native exports and final
manual reading below are now complete.
No GUI, Cargo, build or suite was run by Quality during this review.

## Interruption recovery evidence review

Read the one-time `phase26_rust_resume.mjs` and its actual results record.
The current binary lists580 tests. The helper derives completed tests from
anchored prior `ok`/`ignored` lines and, only after the fixed task's successful
updated notebook unit step, marks the current notebook names completed. Its
skip compression checks substring matching against the entire real list and
asserts every excluded name is completed. It excludes398 and executes182;
the report records exitCode0. Root records70 updated notebook tests passed,
then169 resumed passed and13 ignored; prior completed ignored6 account for
the existing19 ignored in the580-test union. This is an interrupted-run union,
not a claim that the interrupted original log alone completed the full suite.

## Final scoped verdict: PASS

Read actual `native/index.json`, `integration/results.json`, the70-test updated
unit log, build/native logs, exact typed-probe report and the generated source
from the final successful run. Manually read all six per-chart `.py` files in
`integration/composite-currentResults-9cea44ee3913-1796649239948774000` (common
setup plus each chart's calculation/render cells), and the user's successful
CTE/SUM SQL and violin source in
`integration/user-sum-violin-rerunSources-fcb12bea7b20-1796649268673830600`.
The code exposes stable column IDs/labels, editable named parameters, ordinary
pandas/NumPy calculations, statistics previews and direct `go` construction.
The SQL cell visibly contains the actual CTE with joins, timestamp predicate,
SUM, grouping, HAVING and ordering; SQL registration and execution are inline.

| Test ID | Scoped verdict | Actual evidence and limits |
| --- | --- | --- |
| T-P26-RN01 | PASS | Four actual native ZIPs audit no shipped/imported analysis_runtime or calc_chart/figure_from_data; actual pinned environment matches requirements. IO/type adapters remain visible imports. |
| T-P26-RN02 | PASS | Manual actual six source sections plus user SQL/violin; source AST audit confirms direct Plotly. Named parameters and input/filter/statistics/render order are editable ordinary cells. |
| T-P26-RN03 | PASS | Composite and user analyses, both modes: documented runner, instrumented fresh-kernel run and edited fresh-kernel run each succeeded. Pristine cells were unexecuted. Native picker/export success is recorded separately from Python. |
| T-P26-RN04 | PASS | Composite A48/B-draft provenance retained; captured selection16 rows, fixed result48 rows. Source SQL LIMIT7 edit changes replayed frames in both examples; captured Arrow hashes remain identical. User source rerun yields11033 rows before edits. |
| T-P26-RN05 | PASS | All six figures change after visible parameter edits, including explicit size11, line width5 and horizontal bar checks; box whiskers/outliers and violin bandwidth/point settings edited. |
| T-P26-RN06 | PASS | Actual-cell domain/repeated-key/empty checks and Decimal first1/later38-digit regression passed. Source review confirms explicit dtype errors, finite/domain filtering, time-bucket/gap code and documented sampling. Not an exhaustive execution of every user parameter combination. |
| T-P26-RN07 | PASS | Independent fixed-bin final-edge/count/percent/density and categorical sum/mean/count/NULL/empty-group cases passed. Actual histogram/bar editable source manually checked, including positive width/count bounds, sort/top-N and orientation. |
| T-P26-RN08 | PASS | Actual visible box/violin calculation yields expected quartiles, whiskers and outlier100; singleton/constant/empty groups and finite KDE checks passed. Actual KDE and direct silhouette/median/point traces manually read. |
| T-P26-RN09 | PASS | Actual typed probe8 rows/13 columns confirms exact Arrow types/raw values including temporal epochs; HUGEINT Decimal38/0, nonsequential c7/c0 projection, duplicate labels, NULL/empty checks passed. Captured frames use exact Arrow IPC hashes across edits. Plot coordinates may round by disclosed float conversion. |
| T-P26-RN10 | PASS | New generator opt-out/alias/dependency/privacy units passed; four actual ZIPs use selected scope. Source review confirms source/path/SQL/label reductions retained; source mode requires SQL. This is not a new all-options native privacy matrix. |
| T-P26-RN11 | PASS | Actual Rust-generated hostile ZIP executed in fresh kernel: SQL/title/source/path/raw label contexts remain exact, Plotly title uses HTML escaping, sentinel absent. Source literal quoting and readonly registration reviewed. |
| T-P26-RN12 | PASS | Input materialization is unioned per dataset role; raw Arrow frame is retained and each chart makes explicit plotting copies. Actual user bundle current mode148707B vs source mode146276204B; Python RAM/streaming limits and timings below disclosed, no app-equivalent performance claim. |
| T-P26-RN13 | PASS | Related70 unit tests and interrupted/full580-test union accounted (19 existing ignored), Clippy/fmt reported by Root, separate native candidate built; actual four exports and Python integration pass. No app UI layout changes and no new screenshot/DPI assertion implied. |

Primary final execution evidence:

- `artifacts/dev-check/2026-12-07T13-13-59-653Z-phase26-readable-integration.log`
  and `.tmp/phase-26/readable-notebook/integration/results.json`:4 actual ZIPs,
  21 independent small calculations, typed exactness and hostile contexts PASS.
- `artifacts/dev-check/2026-12-07T13-10-59-897Z-phase26-readable-native.log`
  and native run `2c84eaf5-87f3-40a3-9596-75a2a7a7d15e/results.json`:
  actual reopened Tauri workspaces and owned Windows destination pickers.
- Actual ZIP SHA256 values: composite current `9cea44ee39134e51cd4649bc7dc833ea13e92db574bf50a2157eccefccbb14e4`,
  composite sources `5ca810cfac9bc4af8e2fd70f8827a20dffccd6acbf943d50189b54f87b327961`,
  user current `6d4b68a61c2637f905ee01ea6291bf4c73a09216633621dd1fbeb370357d762b`,
  user sources `fcb12bea7b205776f39e6033163c33c74d41b46b138c8aa58333dc2e5c8e4b5a`.
- Root final candidate: `src-tauri/target/release/candidates/phase-26-notebook-readable/data-viewer.exe`,
  SHA256 `45081F894B0C1FD282D01A37FF698CF981A0C19F0306459655FF0879C29DBB73`,
  65545216 bytes. Existing formal and SUM-fix outputs remain unchanged.

## Remaining limitations / unchanged broader gates

The exported analysis is readable Python, not a bit-for-bit replica of app
sampling/KDE/collation/axis display. Uniform point reduction can omit rare
regions; group limits and sampled observations are explicit and editable.
Raw values retain Arrow types; float plot/statistic arrays can round large
integers/decimals. Incompatible Decimal/temporal saved zoom is skipped with a
diagnostic; Plotly zoom remains available. Unsupported unrelated options are
printed rather than silently presented as applied.

Python kernels materialize required dataframes and can use substantial RAM;
the app's paging/cache cap does not apply. For this real11033-row user result,
documented current-results execution was3.761s while original-source execution
was44.221s (observed/edited source runs42.488/41.737s). Whole CSV replay is much
slower than opening the captured result; these measurements do not assert app
performance parity or a general RAM bound. Source bundles also share whole
required originals and are correspondingly larger.

The initial integration failure was in Quality's typed oracle:
`pq.read_table` performs name resolution and rejected duplicate physical
labels. Replaced only that reader with `pq.ParquetFile(...).read()`; exact raw
values/types/duplicate checks remain unchanged, and the final run passed.

This closes only readable-notebook RN01–RN13. It does not mark all Phase26
complete, approve formal promotion, or close earlier OS association/DPI gates.
