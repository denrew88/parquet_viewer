# Human notebook — independent review (draft evidence)

Execution mode: independent source review. Phase26 bounded follow-up,
2026-12-08. This file does not close overall Phase26 or authorize promotion.

Read `jupyter_human.rs`, compiler wiring in `jupyter.rs`, `python_io.py`,
and all six selected chart emitters in `jupyter_chart_cells.rs`.

Source findings returned in a batch before final build:

1. HIGH: human input names did not reserve all new chart locals. A source named
   data.parquet could make `data` both the immutable input and a projected
   chart copy, losing columns for later charts; title/x_column/etc also collide.
   Root/Platform are synchronizing the actual emitter locals and collision tests.
2. Exact-SQL risk: selecting single-quote triple delimiter, replacing an embedded
   delimiter and then escaping trailing quotes can double-escape a valid SQL
   comment ending in triple single quotes when triple double quotes also occur.
   Returned concrete `SELECT 1;\n-- """\n-- '''` roundtrip case to owner.
3. Include-paths behavior: compiler provenance initially omitted original source
   paths even when explicitly included. Human inert provenance is the proper
   context, never executable read paths. Returned to owner.
4. Duration line sum/mean allowed duration X but converted grouped timedeltas
   using float rather than seconds. Root additionally found temporal line-gap
   unit mismatch (UI seconds versus emitted ns/day). Both get real compiler
   variant runtime regression cases, expanding new math acceptance to23.

Tests are not yet executed by Quality. New fixed tasks are Root's responsibility.
New native harness preserves old seeds/output, publishes PASS index only after
owned process cleanup, and invalidates stale acceptance while running.
Python `--calculations-only` runs actual generated variants and new hostile ZIP
before EXE build. Full run separately requires four actual new-native ZIPs and
executes documented, instrumented and edited copies in fresh kernels.

Acceptance adds/reorders SQL output columns and compares original-name columns
with exact Arrow Table.equals, so compiling away IDs cannot leave a stale
positional projection. The edited query has an explicit deterministic outer
sort and LIMIT7; the complete before-result is independently Arrow-sorted to
the same keys before comparing dtype, NULLs, values and row order. Captured
data still requires its full exact Arrow hash unchanged.
The typed reader oracle uses ParquetFile physical reads, keyword positions/names
and exact Arrow types/values (duplicate physical labels are not name-resolved).
Repeated human chart titles are legal; test-only occurrence grouping respects
chart-description boundaries without demanding new app IDs in metadata.

No product code, Cargo, build, GUI or approval flow was changed/run by Quality.
Mandatory actual execution/source review remains PENDING.

## Frozen-source correction review

Read the formatted compiler/IO/chart corrections. The previously reported
`data`/`title`/axis-local collisions are reserved, multiline quoting now escapes
quote runs once, original paths are in optional human provenance, each input
gets distinct reader settings even when sharing physical payload bytes, and
duration grouped X plus temporal gap distances use seconds. These corrections
are confirmed at source-review layer only until generated execution completes.

One final same-class naming finding was returned: `isinstance`, `getattr` and
`statements` still needed reservations (called/assigned in actual emitted
histogram/filter/SQL cells). The latest source now reserves all3 and includes
them in the collision regression. No other new defect was found in this read.

The new test script parses every real compiler `sqlLiterals` fixture and checks
`ast.literal_eval` equals the exact input SQL, including both quote delimiters,
trailing quote runs, backslashes, CR and U+2028/U+2029. Actual values are not
executed as code by this check. The two new typed time regressions assert
duration sums plot X=[1,2] seconds/Y=[4,5] and a one-second timestamp gap splits
0.5→3 seconds exactly once. Planned calculation cases are23, preserving older
21-case evidence separately. `--calculations-only` does not read the native
index or claim any native export success.

## Executed pre-build evidence / partial verdict

Read `.tmp/phase-26/human-notebook/integration/calculation-results.json` and
`artifacts/dev-check/2026-12-08T01-09-06-584Z-phase26-human-calculations.log`:
23 independent actual-cell calculation cases PASS,8 actual generated multiline
SQL literal roundtrips PASS,17 real compiler variant notebooks, and the actual
hostile Rust-generated ZIP executed in a fresh kernel PASS (2.61s). Sentinel
absent; raw source/path/SQL/label values and escaped Plotly titles exact. The
hostile notebook also passed the executable/cell-metadata known-ID audit and
ran after optional analysis.json removal.

Manually read the actual generated code cells for scatter-linear, line-sum,
histogram-count, bar-sum, box and violin from variants/index.json. The code uses
ordinary named inputs and original labels, a short scatter section, intermediate
summary/histogram tables, direct go traces and visible statistical choices.
There are no app graph dictionaries, saved-view adapters, generic unselected
log branches or inactive filter branches in these linear/unfiltered cases.
The visible sampling, quartile and KDE formulas can be edited directly.
This is actual compiler output, not a proposed source sketch or absence-only
AST judgment. Final actual native user/source-mode examples still need review.

| ID | Confirmed layer | Remaining mandatory evidence |
| --- | --- | --- |
| HN01 | PASS source + hostile whole execution without provenance; no old app runtime adapters or known identities in that notebook | Four actual new native ZIP audits and provenance-free execution |
| HN02 | PASS actual six variant source manual review; aliases/compiler reservation fixes source-reviewed | Actual native composite and user SQL/violin manual review |
| HN03 | PASS exact literal8 including prior trailing-quote defect; inline successful A in hostile fixture | Actual source SQL edits, new/reordered columns and per-name value association |
| HN04 | PASS selected-op actual variant code and23 calculation cases; unused runtime adaptation removed | Final native emitted option/source audit |
| HN05 | PASS source role separation design reviewed | Actual native captured/following frame hashes across SQL edits |
| HN06 | PASS real selected calculations/source; emitted knob/operation edits implemented in acceptance script | Actual4 ZIP edit/rerun effects and all6 figure changes |
| HN07 | PASS23 actual generated-cell independent cases including duration sum and one-second gap regressions | Final integration reruns after final native exports as planned |
| HN08 | PASS source + Root IO11; physical/type-preserving duplicate-name probe ready | Exact13-column typed probe in final fresh-kernel integration |
| HN09 | PASS source/provenance/settings corrections and reported76 related unit tests | Final native ZIP required-input/column/privacy inspection |
| HN10 | PASS actual hostile fresh-kernel ZIP +8 literal boundaries; no observed injection or raw-text loss | Final full integration will repeat same gate |
| HN11 | Not yet executed | Separate final candidate,4 actual native exports and3 fresh executions each |
| HN12 | Source limits/disclosures reviewed; no new performance claim | Final checks/build/regression/timing review |

Whole human-notebook follow-up remains unfinished until the right-hand gates
are executed. The first calculation run failed solely in Quality's histogram
fixture injection: an irrelevant index yName tried to create pandas.array(None).
The one-line kind guard fixed the harness without changing product code,
mathematical expected values,23 cases or duplicate/type criteria. Failure log
`2026-12-08T01-08-31-147Z-phase26-human-calculations.log` remains preserved.

## Final native integration in progress

Actual native run `3630054f-0ec0-44c7-98a1-0dc659a4a955` exported the composite
and user's SUM/violin in both modes with owned Windows pickers; native index
is PASS. Candidate SHA256 is
`D3D3E793D1EEC34FE7512EECF67690B643F575D10A14DAD1DEDF8F11459F4C53`,
65665536 bytes. Formal, prior readable and prior SUM-fix candidates are retained.
Root reports final Rust567 passed with19 existing ignored; final integration
and independent verdict are still pending.

Manually read the actual native composite's six human-*.py sections and the
actual user source-mode example (14 cells,7 code cells,107 code lines).
The native output uses revenue_analysis/sales/selected... inputs and original
id/amount/segment/category labels. The user example visibly registers
customers/order_items/orders, presents the successful CTE/SUM as a natural
multiline SQL literal and builds total_quant violin statistics/Plotly directly.
The included README describes ordinary execution, optional provenance, typed
read settings, singleton distributions, sampling/KDE differences and kernel RAM.

Two further integration-harness issues are recorded rather than attributed to
product data loss. The initial input_roles oracle flattened unselected sheets;
it now selects the same Analysis/active fixture sheet as the actual export and
matches human title/kind. A later per-column serialized prefix hash differed
for segment. Such hashes depend on physical representation and cannot establish
a logical value error; the replacement oracle is exact typed Arrow equality
against an explicitly ordered baseline, without float/JSON conversion or
precision loss. It preserves before/after JSON, prefix and complete Arrow
files for diagnosis. No product error was established by that hash mismatch.

`--resume` reuses only already-completed PASS scopes after native ZIP SHA,
pristine notebook bytes, executed-code/error state, requirements/identity audit
and stderr are rechecked. Previous reports are preserved. Failed source-mode
scopes are rerun because their old before-state hashes were not sufficient
to recover exact logical comparisons. No new native build is needed for these
test-only corrections.

## Final verdict: HN01–HN12 scoped PASS

Read the final full report and log
`artifacts/dev-check/2026-12-08T01-33-09-910Z-phase26-human-integration-resume.log`.
Candidate SHA in the report matches the actual native export run above. All4
actual Windows-exported ZIPs passed documented, instrumented and edited clean
kernel executions. The already-completed composite current-results scope was
reused after the recorded SHA/pristine/execution/audit checks;9 other successful
executions completed in the final resumed run. This is12 successful real fresh
kernel executions overall, not a claim that all12 were repeated in the last
command. The preserved failed runs are additional diagnostic evidence.

| ID | Final verdict | Evidence / precise scope |
| --- | --- | --- |
| T-P26-HN01 | PASS | Actual4 ZIP audits contain no known app graph IDs in executable cells or cell/notebook metadata, no workspace restoration or old opaque chart helper. Each whole notebook executes after optional analysis.json removal. |
| T-P26-HN02 | PASS | Manual review of actual native6 sections and user14-cell/7-code/107-line example; named sources/results, readable relative assets, original columns and short visible calculations. No app-only dictionaries or saved-view compatibility loops. |
| T-P26-HN03 | PASS | Successful A is exact natural multiline SQL, B drafts excluded;8 literal edge roundtrips pass. Both source-mode queries accept an added column, reversed original projections, explicit deterministic ordering and LIMIT7. Actual names/order and exact typed values agree with independently sorted before-result. |
| T-P26-HN04 | PASS | Actual selected-operation source and17 real compiler variants: no unused linear/log/filter dispatch or reconstructed app view. Selected scales/filter/aggregate/bin/appearance operations are direct visible Python. |
| T-P26-HN05 | PASS | Composite captured result48, selection16 and file48 stay unchanged; source-mode saved_revenue_analysis and selected/file frames keep full exact Arrow hashes while following revenue_analysis is recomputed. User source result starts11033 and changes to7 rows without stale positions. |
| T-P26-HN06 | PASS | All6 real native figures change after emitted setting/operation edits. User singleton violin keeps an observation by design; editing direct observation-marker size proves visible style editing without demanding a fake within-group density. |
| T-P26-HN07 | PASS | Final run repeats23 independent small calculations on actual17 specialized compiler notebooks, including domains/filter/aggregates/bin boundary/quartiles/outliers/KDE/empty cases plus duration sum and timestamp gap fixes. |
| T-P26-HN08 | PASS | Fresh kernel typed probe8 rows/13 columns confirms raw Arrow type/value exactness, HUGEINT Decimal38/0, ns/timezone epochs, nonsequential physical projection and duplicate/blank physical labels. No float/JSON value oracle replaces exact Arrow comparisons. |
| T-P26-HN09 | PASS | Related unit/source review covers privacy/dependencies/name collisions/per-input settings/shared payloads/ordinal mappings. Actual4 selected-sheet ZIP audits and input inventories pass; whole-original source mode is disclosed. Captured and source scopes remain distinct. |
| T-P26-HN10 | PASS | Final actual Rust hostile ZIP fresh kernel PASS (2.05s), sentinel absent and raw/escaped contexts exact;8 generated SQL literals pass. Quotes, backslashes, triple delimiters, CR/U+2028/U+2029 do not become executable syntax. |
| T-P26-HN11 | PASS | Actual owned Windows pickers export both composite/user modes; original seed hashes and cleanup checks pass. Four pristine bundles remain unexecuted while separate acceptance copies execute and edit successfully. |
| T-P26-HN12 | PASS | Final Rust567 passed/19 existing ignored, related unit76/IO11 and fmt/Clippy evidence reviewed/reported by Root; separate normal-ID candidate built. Timings, bundle sizes and Python limitations below are explicit. No UI-layout suite or OS association/DPI success is inferred. |

Final ZIP sizes and SHA256 (native run3630054f-0ec0-44c7-98a1-0dc659a4a955):

| Analysis / mode | Bytes | SHA256 |
| --- | ---: | --- |
| Composite / current |62002|`69ce02751e7e4d3ad56b7e655f9efb850eeff8c0b3bc1d53e2f78d48df6b0484`|
| Composite / originals |73320|`3f3eac6684d844a9b5ae121bb3e238d0e883ab56a14875464ad4f8012ff60a2a`|
| User SUM violin / current |113560|`3fd47860404794b30185d31b31a100c80031e05554fc14a9f1d0806c96f4954b`|
| User SUM violin / originals |146246149|`19c523efad17e21e128bbb8fcce1df4a92a512ca10066c0036686ee63360e2ff`|

Typed proof is in the first composite current directory's `quality-typed.json`.
Final source-mode before/after JSON and complete/prefix typed Arrow files are
preserved under their integration directories. Exact logical equality with
deterministic SQL ordering passes; the earlier representation-dependent hash
mismatch did not establish product value corruption. Fixed captured row order
and values still require strict full hashes unchanged.

User timings (documented / observed / edited): current3.402/2.798/2.712s;
originals72.024/70.585/69.750s. Source replay parses whole included originals
through Python and is substantially slower than using the captured result.
These are this fixture's observations, not an app-equivalent performance claim.
Kernel dataframes/Plotly can require substantial RAM; app page-cache caps do not
bound Python. Float plotting/statistical copies may round exact raw values.
Uniform samples, quartiles/KDE, group ordering/limits and singleton distributions
have visible definitions and stated differences from app algorithms. Saved app
zoom is not reconstructed; use ordinary Plotly axes/zoom instead.

No requested human-notebook gate remains unexecuted in this scope, and no new
blocking source defect remains. The candidate stays at
`src-tauri/target/release/candidates/phase-26-notebook-human/data-viewer.exe`.
This is a bounded draft-only closure, not whole Phase26 completion, installed
association/DPI acceptance, formal artifact promotion or external publication.
