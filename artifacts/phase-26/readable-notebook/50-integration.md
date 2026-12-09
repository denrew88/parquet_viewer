# Phase26 readable notebook follow-up — integration

2026-12-07. User wants to follow/edit the app analysis in ordinary notebook cells; exact app statistics/sampling parity is secondary. Overall Phase26 stays in progress, formal promotion is not authorized by this follow-up.

## Implementation

`jupyter.rs` emits inline successful SQL (A, never draft B), explicit read-only DuckDB registration/execution, immutable captured datasets and separate replay results. Following charts read replay; pinned results/blocks remain captured. Raw typed pandas frames materialize the union of needed columns once per role. `analysis_io.py` contains IO/type adapters only; the ZIP no longer contains/imports `analysis_runtime.py` or opaque chart calculators.

`jupyter_chart_cells.rs` emits per-kind ordinary cells: parameters/data/filter, missing/finite/scale checks, statistics or aggregation, direct Plotly traces. All6 kinds covered. Standard NumPy/Pandas calculations and visible Gaussian KDE/sample methods disclose differences. Fraction totals prevent fixed-width integer wrap/decimal-context rounding before explicit plot floats. Bar count retains rows with missing Y. Duplicate labels use stable IDs and a printed label map. Safe compatible saved ranges apply as view only; decimal/relative/time/changed-category cases disclose limits. Unsupported axis types/settings error explicitly, unapplied display settings are printed.

Packages: Python3.13, pandas3.1.2, NumPy2.5.0, PyArrow26.0.0, DuckDB1.5.4, Plotly7.2.0. requirements pins all packages; pip check passes. App stack/native dependencies/capabilities unchanged. No frontend controls/layout changed.

## Verification

- IO9 PASS; syntax/dependency check PASS (12-43-12); Rust fmt/Clippy PASS (final13-00-12/16).
- Initial full Rust execution (12-48-21) compiled and ran until a tool transport update terminated its session. The new privacy assertion falsely searched all output bytes for ordinary English `never`; changed to a unique secret sentinel without weakening SQL/draft checks. Independent review also found the decimal zoom first-value heuristic; all decimal saved zoom is now conservatively incompatible, with Rust and actual generated-cell regressions.
- Updated Notebook70 PASS, then resumed unfinished182:169 PASS/13 existing ignored (13-00-44). The safe resume helper checked the current real580-test list against prior completed names and compressed skips only when every substring match was completed. Union accounts for580 cases,561 passed and19 existing ignored. Original interrupted log alone is NOT a full PASS. Read-only exact test-process check confirmed no old owned process remained before recovery. One-time helper archived byte-identically as `rust-resume/recovery-harness.mjs` SHA A9C915A8CCEA36CA027C8128784C52113BEAA2D494C3A3946D44A20B9285C8B0; temporary permanent entry removed after recovery.
- Final normal-ID draft build PASS13-05-43 (5m05s). No formal EXE/previous candidate replacement.
- Actual native UI + owned Windows destination pickers:4 ZIPs PASS13-10-59. Composite all6 kinds both modes; supplied SQL+violin11,033 rows both modes. Original seeds SHA unchanged. Native report `native/2c84eaf5-87f3-40a3-9596-75a2a7a7d15e/results.json`.
- Integration initial13-11-26 failure was the acceptance oracle using PyArrow Dataset name lookup on deliberately duplicated `dup` labels. Switched only the oracle to `ParquetFile.read()` positional reading, retaining exact/duplicate assertions. Native exporter already uses positional batches; no EXE rebuild for this test-only fix.
- Integration13-13-59 PASS: pristine/unexecuted nbformat, documented runner in fresh kernel, instrumented fresh run, edited fresh run for each of4 actual ZIPs. All6 chart edits affect figures; both source SQL edits limit follow outputs to7 while captured48-row result/16-row block remain unchanged. Exact ArrowDtype8×13 + projected duplicate IDs, decimal38/0, uint64/large integers, NULL/empty and ns/timezones PASS. Actual generated cells on21 independent small cases PASS (logs, line sums/means, histogram boundaries/count/percent/density, count vs missing Y, distributions/outliers/singletons/constant/empty, decimal zoom). Real Rust-generated hostile SQL/title/source/path/point label notebook executes safely with raw values exact, escaped Plotly titles and no sentinel file. No stderr/errors; owned kernels close normally.

## Concrete outputs

Candidate: `src-tauri/target/release/candidates/phase-26-notebook-readable/data-viewer.exe`,65,545,216 B, SHA45081F894B0C1FD282D01A37FF698CF981A0C19F0306459655FF0879C29DBB73.

Formal v0.25 EXE SHA176B5037FED2F67F8C518BB66B10988B43F07426FA8A61643CEC650B14F3F07E and prior SUM-fix candidate SHAEDC8A439C1C87277354863CB78FAD5E2653A7DAFC52ED1B2312014066E0E5725 remain unchanged.

Native ZIPs live in `native/2c84eaf5-87f3-40a3-9596-75a2a7a7d15e/`:

| Example | Mode | Bytes | SHA256 |
|---|---|---:|---|
| composite | currentResults |176773|9cea44ee39134e51cd4649bc7dc833ea13e92db574bf50a2157eccefccbb14e4|
| composite | rerunSources |186694|5ca810cfac9bc4af8e2fd70f8827a20dffccd6acbf943d50189b54f87b327961|
| user-sum-violin | currentResults |148707|6d4b68a61c2637f905ee01ea6291bf4c73a09216633621dd1fbeb370357d762b|
| user-sum-violin | rerunSources |146276204|fcb12bea7b205776f39e6033163c33c74d41b46b138c8aa58333dc2e5c8e4b5a|

Executed copies and detailed results are in `integration/results.json` with per-ZIP isolated subdirectories. Originals remain unexecuted and unchanged. User example documented whole execution: current results3.761s, source replay44.221s; instrumented source42.488s and edited source41.737s. This is external Python CSV/SQL/Plotly timing, not app performance. Notebook RAM belongs to its Python kernel, source mode includes whole originals, and different sampling/KDE/zoom/unsupported types are stated limitations. Prior application export batching/cache/storage bounds are unchanged; no new large-scale native performance claim.

## Delivery boundary

Manual independent actual-source/report review belongs to `90-review.md`; this integration record does not close overall Phase26. Existing pending OS-association/additional Windows DPI gates and formal promotion approval remain separate. No install/registry/display change, commit, push or external release occurred.
