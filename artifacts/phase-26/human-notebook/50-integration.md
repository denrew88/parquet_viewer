# Human analysis notebook — integration draft

2026-12-08. Follow-up to the user's explicit request to remove app restoration
machinery from human-readable `.ipynb` exports. The `.dvnb` graph is unchanged.
No formal promotion, publishing, installer or unrelated cleanup is authorized.

## Design and ownership

- Root: scope, fixed check tasks, integration, shared docs and candidate build.
- Platform: export compiler, friendly asset remap, typed read-only IO and units.
- Chart specialist: exclusively `jupyter_chart_cells.rs`, selected-operation
  pandas/NumPy/Plotly cells for all six chart kinds.
- Quality: preimplementation HN01–HN12 plan, actual native/Python acceptance,
  independent calculation and security oracles, final source review.

The compiler resolves persistent source/result/block/card connections before
generating notebook cells. Runtime IDs and workspace restoration dictionaries
are not part of the notebook. Source replay registers fresh lazy readers;
captured/pinned data uses separate named frames. SQL uses the actual returned
Arrow schema. Unique source column labels stay intact; duplicate/blank labels
receive explicit noncolliding aliases. Only active chart calculations are
emitted. `analysis.json` is optional human provenance, never runtime state.

## Verification in progress

| Check | Actual result | Evidence |
| --- | --- | --- |
| Python IO precision, lazy batching, duplicate names, edited SQL schema, fresh readers and readonly/path safety | PASS, 11 tests | `artifacts/dev-check/2026-12-08T00-51-00-388Z-phase26-python-io.log` |
| Native harness / Python / IO syntax | PASS | `artifacts/dev-check/2026-12-08T00-51-46-014Z-phase26-human-*-syntax.log` |
| Final Python IO and syntax | PASS, 11 tests and both syntax steps | `artifacts/dev-check/2026-12-08T01-00-30-407Z-phase26-python-io.log`, `01-00-30-414Z-phase26-human-*-syntax.log` |
| Rust notebook regression | PASS, 76 tests | `artifacts/dev-check/2026-12-08T01-01-44-645Z-phase26-rust-unit.log` |
| Rust final format and Clippy | PASS after explicit type annotations and the final reserved-name additions | `artifacts/dev-check/2026-12-08T01-08-48-057Z-phase26-rust-format.log`, `01-08-50-102Z-phase26-clippy.log` |
| Actual generator calculation cells | PASS, 17 generated variants / 23 independent normal, empty, filter, transform, statistics and temporal cases | `artifacts/dev-check/2026-12-08T01-09-06-584Z-phase26-human-calculations.log` |
| SQL literal edge roundtrips / hostile whole notebook | PASS, 8 exact literal cases; real generated hostile ZIP executed in a fresh kernel, sentinel absent and raw/escaped contexts exact | `.tmp/phase-26/human-notebook/integration/calculation-results.json` |
| Final complete Rust library regression | PASS, 567 passed / 0 failed / 19 existing ignored, 586 total; runtime 94.07 s | `artifacts/dev-check/2026-12-08T01-09-17-510Z-phase26-rust-test.log` |
| Release candidate build | PASS, normal app identifier / v0.26.0, separate draft | `artifacts/dev-check/2026-12-08T01-17-06-655Z-phase26-human-build.log` |
| Actual native export, both modes / two analyses | PASS, four real Windows destination pickers, seed hashes unchanged and owned processes closed | `artifacts/dev-check/2026-12-08T01-25-06-070Z-phase26-human-native.log`, `native/3630054f-0ec0-44c7-98a1-0dc659a4a955/results.json` |
| Four actual ZIPs, documented / instrumented / edited fresh-kernel runs | PASS, all four; optional provenance removed before execution, pristine originals still unexecuted | `artifacts/dev-check/2026-12-08T01-33-09-910Z-phase26-human-integration-resume.log`, `integration/results.json` |
| SQL schema / named typed values / fixed captures | PASS, both source examples add a column, reverse output columns and explicitly sort/limit7; exact Arrow comparison preserves dtype/NULL/value/order; pinned48 and block16 unchanged | same full integration report and saved before/after typed Arrow files |
| Actual exported IO precision probe | PASS,8 rows /13 columns, duplicate physical names, exact ArrowDtype, nanosecond/TZ/decimal/int/NULL/empty values and HUGEINT38/0 | current composite `quality-typed.json` and observed executed notebook |

Prebuild source review corrected variable collisions with chart locals/builtins,
trailing SQL quote escaping, explicitly included original-path provenance,
shared original payloads with distinct per-input CSV settings, duration aggregate
coordinates and temporal line-gap units. These changes preserve the raw frame
and do not reintroduce a runtime app graph. The initial calculation run exposed
a test-injection error supplying a histogram Y array; Quality corrected only the
harness and the unchanged independent expectations then passed.

## Candidate and examples

Draft EXE: `src-tauri/target/release/candidates/phase-26-notebook-human/data-viewer.exe`.
65,665,536 bytes; SHA256
`D3D3E793D1EEC34FE7512EECF67690B643F575D10A14DAD1DEDF8F11459F4C53`.
Formal v0.25, prior SUM-fix and prior readable candidates retain their recorded
SHA256 values. No formal artifact or installer was replaced.

Native ZIP sizes: composite current62,002 / originals73,320 bytes;
user SUM/violin current113,560 / originals146,246,149 bytes. These are Stored
ZIPs; originals mode includes the complete required originals.

The complete pristine user originals-mode example is extracted to
`.tmp/phase-26/human-notebook/example/`. `analysis.ipynb` has14 cells /7 code
cells /107 code lines and is10,474 bytes (previous readable example317 code
lines). Root manually read its actual CTE, reader registrations, returned-schema
frame and selected violin calculation. Keep its `data/`, reader settings and
helper alongside the notebook; this is a local PC example, not a mobile
download or published site.

## Final execution cost and scope

| Actual ZIP | Documented runner | Instrumented | Edited |
| --- | --- | --- | --- |
| Composite current |3.033 s|2.669 s|2.333 s|
| Composite originals |2.982 s|2.633 s|2.270 s|
| User SUM/violin current |3.402 s|2.798 s|2.712 s|
| User SUM/violin originals |72.024 s|70.585 s|69.750 s|

Originals mode parses the complete included CSV sources in Python and executes
SQL; these timings are not app cache or Rust chart timings. Typed query outputs
and plotting arrays use kernel RAM; no new app memory/performance claim is made.
Native payload bounds/transaction/security behavior is unchanged; previous
large-file storage/cancel evidence remains applicable. No app UI/layout change
was made, so the previous browser/geometry/viewport evidence is reused rather
than claiming new screenshot or installer/DPI validation.

Final integration repeats23 actual-cell math cases and8 SQL literal roundtrips,
plus the final Rust-generated hostile archive in a fresh kernel (2.05 s,
sentinel absent, exact raw and escaped contexts). All are PASS.

Two acceptance-only problems were corrected without product changes: the role
oracle initially included other sheets; the prefix IPC-byte hash was unsuitable
for exact logical comparison across SQL projections. Tests now use the selected
sheet and actual title/kind, persist before/after typed Arrow files, impose an
explicit sort in the edited SQL, and compare original-named columns using
Arrow `Table.equals`. Fixed captures retain strict complete-frame hash checks.
Previous failing logs/reports remain; the already-passed composite current ZIP
was reused only after identical SHA, pristine bytes, executed notebooks, empty
stderr and metadata/requirements audit were rechecked. Remaining scopes were
executed afresh. This does not suppress or relax a product failure.

All implementation/execution gates for this bounded human-notebook follow-up
are satisfied. Independent final review HN01–HN12 is PASS in `90-review.md`.
Of twelve four-bundle executions, the three completed composite-current runs
were reused only under the documented strict identical-ZIP audit; nine were
executed afresh after the test-only corrections. Whole Phase26
remains in progress, with its separate installed association/additional Windows
scale gates and formal-promotion approval unchanged.
