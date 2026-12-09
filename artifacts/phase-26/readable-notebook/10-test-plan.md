# Phase 26 follow-up — readable editable Jupyter acceptance plan

Execution mode: preimplementation test design. Date:2026-12-07.
Scope is Root's confirmed user contract in this assignment: export generator and
its Python payload only, separate rebuilt candidate, no app UI layout/control
changes. This follows completed notebook work without reopening unrelated Phase
gates. Other workers and all existing user changes are preserved.

The user explicitly relaxes exact app sampling/KDE/chart-calculation parity.
Acceptance now requires visible editable statistical definitions, disclosed
differences and preserved input meaning/type/privacy/security, not equality to
the old proprietary `analysis_runtime.py` algorithm. A changed numerical chart
result is not automatically a failure; silent scope/type loss still is.

## Traceable tests

| ID | Requirement / fixture | Layer and expected result | Owner |
| --- | --- | --- | --- |
| T-P26-RN01 | Generated bundle dependency boundary, both modes | Actual ZIP/native generator unit + Python inspection: no `analysis_runtime.py` or equivalent chart-algorithm helper shipped/imported, no `calc_chart`/`figure_from_data` call or dynamic code hiding; IO/type/readonly-SQL helper remains permitted. Requirements pin actual pandas/numpy/Plotly/Arrow/SQL versions and instructions match them. | Root/Data unit; Q actual ZIP |
| T-P26-RN02 | Human-readable SQL and chart cells | Actual notebook cell inspection: successful SQL text is inline in an editable SQL assignment, not obtained solely from opaque RESULT_SPEC metadata. Each configured chart visibly contains data selection, filter/transform, statistics/aggregation and direct Plotly construction in ordinary cells. Original title, input scope and editable parameters are understandable without reading a helper. Root/Q manually inspect all6 generated chart sections. | Data generator; Q independent review |
| T-P26-RN03 | Fresh whole execution in both modes | Real exported ZIPs from native candidate, isolated documented Python environment. nbformat validates pristine `execution_count=null`, outputs=[]; documented runner executes every cell with0error outputs and owned kernel cleanup. No native IPC/CDN dependency inside exported notebook. Preserve exact ZIP SHA/environment/evidence, no fabricated execution history. | Platform native export; Root run; Q script |
| T-P26-RN04 | SQL editing / successful A vs editor B / pinned and selection | Standard composite native seed (A48/B draft, pinned result, follow result,16-row selected block, original file). SQL cell contains A, never B. Source mode runs inline A and can edit it to change an intentional row/value result then rerun whole notebook. Current mode starts from saved typed result and allows additional SQL without originals. Fixed/selection data is a captured snapshot; rerunning current-source SQL must not rewrite it. | Data/Platform fixtures; Q execution |
| T-P26-RN05 | Editing chart settings is effective | Edit visible cells in an acceptance copy, clean kernel whole rerun: scatter scale/filter/size; line aggregation; histogram bins/range; bar aggregation/orientation; box whisker/outlier; violin bandwidth/points. Assert changed parameters and corresponding figure/statistic output, not merely lack of exceptions. No need to match app calculation arrays. | Q independent integration |
| T-P26-RN06 | Scatter + line normal/error boundaries | Repeated X, category/string numeric rejection, NULL/invalid/empty, finite filter, log/log10/log1p domain restrictions, optional labels and explicit plot float conversion. Line raw/sum/mean and datetime bucket definitions visible; order/gaps documented. Empty/singleton groups produce explicit empty/one-point plots or actionable diagnostics, not hidden drop/failure. | Data unit; Q fixture notebook |
| T-P26-RN07 | Histogram + bar normal/error boundaries | Histogram numeric bins/count/width/fixed range and last-edge rule visible; count/probability/density is explicit. Bar categorical group count/sum/mean, sort/top-N and direction visible. Empty bins/groups and rare/small groups are not silently lost; any limit/summary is stated. Use hand-computable4–8row fixture and edit to alter computed statistics. | Data unit; Q fixture notebook |
| T-P26-RN08 | Box + violin normal/error boundaries | Grouping, quartile/whisker/outlier/points or direct Plotly statistical choices are visible with editable settings. Density/bandwidth definition is explained, not hidden in helper. Verify ordinary/singleton/constant/empty groups, NULLs/outliers and chosen finite/domain exclusions. App-versus-Plotly KDE/sampling/statistic differences explicitly disclosed. | Data unit; Q fixture notebook |
| T-P26-RN09 | Native type precision + duplicate labels/order | Existing typed8 fixture: signed/uint64/>2^53, HUGEINT decimal38/0, decimal38/18, ns timestamp/timezones/duration/date, NULL versus empty, duplicate/blank/Unicode names and permuted columns. Actual included Parquet and raw dataframe ArrowDtype retain exact values/schema/order; stable column IDs map to display labels. Only selected numeric plot coordinates are cast to float; raw data remains exact and plotting precision limitation is disclosed. Never use float casts to fix type-import errors. | Data storage/IO existing tests; Q export check |
| T-P26-RN10 | Sharing/privacy/selection limits | Both modes preserve selected-sheet/required-column/label/SQL/source/path options. SQL opt-out cannot leak inline SQL or old metadata; rerunSources still explicitly requires SQL/whole-original disclosure. Selection/pinned scope remains accurate; unsupported type/setting errors are explicit. Reuse existing privacy native ZIP tests, adapt assertions to visible cells and dependency removal without weakening scope. | Root/Data unit; Q actual ZIP |
| T-P26-RN11 | Untrusted SQL/title/labels/path contexts | Reuse real Rust-generated hostile-string corpus, including Python code-shaped text + U2028/U2029 and JS delimiters. Real generator creates notebook and data; documented+fresh-kernel execution leaves sentinel absent, raw SQL/title/source/path/labels/typed values exactly equal, Plotly text safely escaped. New inline SQL literals must escape newline/quotes/backslashes safely; no unsafe eval/exec or string interpolation from user labels. Readonly SQL/path guards remain. | Root/Data generation unit; Q hostile integration |
| T-P26-RN12 | Practical memory / predictable user limits | Existing1M result export fixture or actual representative native export: generation streams/copies with old limits unchanged. Notebook's pandas materialization/Plotly memory is explicitly separate from app budgets. Raw data uses ArrowDtype; numeric float plotting copies only chosen columns, no repeated full file reads per chart just to compute a small statistic. Keep timing/bundle size observation; do not demand full large GUI/performance suite for a Python-cell presentation change. | Data source audit; Root targeted measurement; Q review |
| T-P26-RN13 | Focused regression/build/actual export evidence | Generator/IO/security unit tests, Rust fmt/Clippy/related tests and affected Python tests; rebuild separate readable candidate. Actual native export both modes, inspect generated cells+ZIP, then execute and edit. Existing app UI unchanged so no new three-viewport layout suite; native export success still required, browser mocks insufficient. Existing formal/user process untouched; no artifact promotion implied. | Root fixed tasks; Platform native; Q final scope verdict |

## Evidence strategy / no duplicate broad work

- Q owns `scripts/phase26_readable_integration.py`, independent fixture/golden and
  this plan/review; no generator/product edits. Implementation owners write their
  own generator/statistic units before Root runs the focused checks.
- Reuse small composite, typed8, exact HUGEINT SUM, readonly/relative-path,
  optional/fixed/selection and hostile tests. Adapt only old expectations that
  explicitly demanded removed runtime helpers or app-perfect chart parity.
- Numeric oracles for the readable cells come from independent simple expected
  counts/sums/bin membership/ranks/domains, not importing the generated code as
  its own expected answer. Statistical defaults are accepted only when stated.
- The integration script must preserve originals, unpack actual native ZIPs in a
  new bounded local directory, inspect source/AST and metadata, execute the
  documented runner in a fresh kernel, append independent assertions, edit
  visible authored SQL/chart cells in a separate copy and rerun from clean kernel.
- Exact cell parameter variable names and per-chart metadata can be finalized
  with implementation owner after this plan, without lowering requirements.
  Cell grouping may use metadata for identification, but assertions also inspect
  and execute actual visible source; metadata alone is not readability proof.
- Root registers fixed dev-check tasks and runs Cargo/build/native exports. Q
  does not run Cargo, build, GUI, approval tools, installation or full Phase audit.
- Verdict is scoped PASS/FAIL/BLOCKED with exact output hashes and remaining
  limitations; the older overall Phase/OS gates remain a separate Root record.

## Risks to return before implementation

1. Replacing opaque function calls with one giant copied helper function would
   fail RN01/RN02 even if generated figures look correct.
2. Inline SQL escaping is a new serialization boundary; a direct triple-quoted
   interpolation without robust escaping can become executable Python.
3. pandas dtype inference and numpy statistics can coerce decimal/int64/timezone
   data. Preserve Arrow data first; make plot-only conversion explicit.
4. Plotly box/violin/bin defaults differ from app algorithms. User accepts the
   difference with visible definitions and editable parameters, not silent loss.
5. Source-rerun and current-results execution are different promises. Do not
   automatically rerun editor B or retroactively change pinned/selected datasets.
