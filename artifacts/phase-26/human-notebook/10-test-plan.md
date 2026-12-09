# Human analysis notebook — preimplementation quality plan

Execution mode: test design. Phase26 bounded follow-up, 2026-12-08.
Contract: `00-scope.md`. Product owner: Platform (single generator/IO/export
implementer); Root owns integration/docs/checks/build; Quality owns this plan,
independent acceptance scripts and test-only evidence. Other workers and user
changes are preserved. No app UI redesign, .dvnb redesign, installer/DPI work or
formal promotion is included. Earlier whole-Phase gates remain separate.

## Traceability

| ID | Requirement and fixture | Layer / expected result | Owner |
| --- | --- | --- | --- |
| T-P26-HN01 | Compile app graph away; composite all6 with known source/result/block/card IDs | Actual exported ipynb code and cell/notebook metadata contain none of the fixture's internal IDs and no runtime WORKSPACE/FRAMES/DATASETS/REPLAY_RESULTS restoration dictionaries. No analysis.json/workspace loading is an execution dependency. Remove provenance file in an acceptance copy and run whole notebook successfully. Legitimate original cN labels and ordinal SQL names are allowed; test against saved identities rather than indiscriminate cN/UUID regex. | Platform unit; Q actual AST/text/execution |
| T-P26-HN02 | Understandable names, asset paths and narrative | Manually read all6 actual generated chart sections and user SQL/violin example. Sources, results and per-chart intermediates use meaningful deterministic collision-safe names and readable relative data paths. No UUIDs in asset basenames, generic numbered keys presented as meaningful labels, or opaque state adapter hidden in an IO helper. Main story is imports/read → actual SQL → preview → chart-specific visible preparation/calculation/direct Plotly. | Platform compiler; Q source review |
| T-P26-HN03 | Actual successful A, draft B, natural multiline SQL | Inspect actual notebooks in both modes and parse SQL assignment to exact A bytes. No editor B. SQL is a human-readable multiline literal, not per-line adjacent quoted backslash-n soup or metadata lookup. Current-results SQL is explanatory; rerunSources directly registers readable aliases and executes the visible SQL. Edit source SQL to LIMIT7 and rerun all cells; following data changes. | Platform unit; Q native/Python |
| T-P26-HN04 | Selected operation specialization | Actual linear/unfiltered all6 sources contain no unused generic log branches/filter dispatch/saved-view compatibility or app-role adaptation loops. Selected filters/scales/bin/aggregate/style operations are visible and executed; inactive options are absent. Unknown settings fail or disclose explicitly. Compatible saved ranges may be plain Plotly literals; unsupported saved view is stated once, without runtime reconstruction. Source simplicity is reviewed semantically, not only forbidden-name matching. | Platform unit; Q static+manual |
| T-P26-HN05 | Preserve captured/pinned/selection vs recomputation | Composite original48, A48, draftB, selected16 and fixed snapshot. Both native modes include necessary data only. After SQL/chart edits, captured named dataframe Arrow IPC hashes stay identical while following recomputed frame becomes≤7 rows. An analysis graph is not reconstructed in Python merely to preserve these semantics. | Platform unit; Q fresh execution |
| T-P26-HN06 | Editable six chart calculations | Actual native six-kind export has ordinary pandas/NumPy selection, selected transform/filter, short statistics/aggregation and direct go traces, no chart helper import/call. Edit actual emitted params/operations (scatter size, line calculation or width, histogram bins, bar group limit or literal orientation, box IQR multiplier, violin bandwidth/points) and clean-kernel rerun; all affected figures/statistics change. Generic AGGREGATE/ORIENTATION/WHISKERS dispatch must not be reintroduced to make edits easy. Alternative aggregations/scales are verified in real generated variants under HN07. Generated cells are initially unexecuted. | Platform generator units; Q inspection/execution |
| T-P26-HN07 | Independent normal/empty/domain calculations | Adapt prior independent small-oracle cases to actual specialized cells. Cover linear/log/log10/log1p domain behavior, selected typed filter, repeated-key sum/mean, final inclusive histogram edge and count/percent/density, categorical count/sum/mean with NULL-vs-empty groups, box quartiles/fences/outlier100, violin singleton/constant/finite KDE, all6 empty inputs. Preserve the earlier21-case baseline evidence separately. Human calculation plan has23: old20 math cases plus selected numeric filter replace obsolete app-zoom regression, then duration grouped-sum and timestamp one-second gap regressions found during review. Emit specialized variants via real generator test fixtures if the native all6 sample does not exercise these options. | Platform variant-generation tests; Q Python independent oracle |
| T-P26-HN08 | Exact raw types and unambiguous labels | Reuse typed8/13 columns, >2^53 signed/uint64, Decimal38/0 HUGEINT, Decimal38/18, ns/TZ/duration/date/time, NULL/empty; duplicate/blank/Unicode/keyword/colliding names. Raw Arrow-backed dataframe values/types and row order equal physical input, only numeric plot copies convert to float. Unique original labels stay unchanged. Duplicate/blank collisions get deterministic explicit aliases and visible mapping, never silent merge. Projection reorders correctly without cN-as-identity in code. | Platform IO/compiler units; Q typed actual helpers/fixtures |
| T-P26-HN09 | Privacy, scope and safe paths | Unit and actual ZIP inspection preserve selected sheet/needed columns, label/SQL/path/source opt-outs and source-mode whole-original disclosure. No unused registered sources or draft SQL leaked by readable names/provenance. Asset names are safe relative paths and collision-safe for Unicode, reserved Windows names and same-basename sources. Source/current reader semantics and ordinal skipped-CSV registration remain correct. | Platform native unit; Q ZIP/source review |
| T-P26-HN10 | Literal and display injection / readonly | Actual Rust-generated hostile bundle with Python code-shaped text, triple single/double quotes, backslashes, U2028/U2029 and HTML/JS delimiters. Fresh whole execution leaves sentinel absent; actual SQL/raw names/title/source/data exactly match expected text, rendered Plotly text safely escaped. Untrusted labels/filenames/aliases cannot become executable identifier/source syntax. IO helper retains bounded typed readers, relative-path checks and readonly SQL restrictions. | Platform malicious-generation unit; Q hostile fresh kernel |
| T-P26-HN11 | Actual native export + documented environment | New normal-ID `phase-26-notebook-human` candidate exports composite and user's11033-row SUM/violin in both modes through real Windows picker. Preserve seed/formal/earlier candidate hashes. For4 actual ZIPs validate pristine nbformat, pinned requirements and instructions, documented runner then instrumented and edited copies in new kernels; errors/stderr/owned-kernel cleanup recorded. No native PASS from browser mocks. | Root candidate/fixed tasks; Q harness/native results |
| T-P26-HN12 | Cost, disclosure and scoped closure | Reuse existing native payload/type/security performance evidence when implementation unchanged; record actual4 ZIP sizes and Python timings, selected-frame materialization/copies and declared kernel RAM limits. Do not claim Python replay matches app performance. Root runs fmt/Clippy/related Rust/IO/security and applicable final regression once; Q reviews code and actual results, gives ID-level PASS/FAIL/BLOCKED. No app-layout changes means no new three-viewport suite; no whole-Phase completion or promotion implied. | Root checks; Q independent verdict |

## Implementation tests versus independent tests

Platform writes compiler units covering meaningful name collision/duplicates,
multiline SQL exact literal escaping, graph removal from cells/metadata,
specialized selected operations, privacy, necessary source/column closure,
CSV ordinal mapping and readonly/path/type adapters. Variant fixtures must use
the real exporter/compiler; do not create test-only hand-copied algorithms.

Quality owns `scripts/phase26_human_native.mjs` and
`scripts/phase26_human_integration.py`, adapting proven four-export flow and
independent raw-type/hostile/math oracles. Instrumentation lives only in copied
acceptance notebooks. Original exported notebooks remain unexecuted and
unchanged. AST discovery may identify meaningful visible assignments without
requiring app IDs or proprietary cell metadata. An independently saved test
index can link fixture expectations to human names; the notebook cannot depend
on it. No product code is modified by Quality.

The final source review must inspect real actual native output for all6 kinds
and the user example. Passing AST/absence checks is insufficient for HN02/HN04:
large unused template branches, renamed restoration dictionaries or code dumps
would still fail readability even when numerically executable.

## Environment, evidence and risks

Use existing pinned Python environment (pandas/NumPy/Plotly/Arrow/DuckDB) and
owned runner; Root registers fixed `dev-check.mjs` tasks and runs Cargo/build,
native exports and Python acceptance sequentially. Q performs no Cargo, build,
GUI, dependency installation or approval requests. Actual ZIPs/logs and review
stay under `.tmp/phase-26/human-notebook/`; no formal artifact replacement.

Main risks: misleading aliases for duplicate names; SQL triple-quote injection
or changed bytes; accidental merging of fixed/following frames after removing
IDs; asset/variable name collisions exposing wrong dataset; specializing away
a needed selected operation; provenance or helper reintroducing hidden state;
pandas inference rounding raw types; excessive complexity merely renamed.
Report concrete defects in one source-review batch before final build, then
retest only affected failures. Mandatory execution or safety failures remain
blocking; relaxed app-statistical parity is not a waiver of input meaning.
