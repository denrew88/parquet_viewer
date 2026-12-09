# Phase 26 integration — draft, in progress

Phase 25 completed baseline and its uncommitted completion documents are preserved.
No formal artifacts or existing formal EXE have been replaced.

Implemented modules are the shared persistent-ID workspace model; versioned Stored
ZIP validation, bounded streaming and transactional target replacement; native
capture/staged restore/relink/dirty close and source grants; SQL/block/file typed
snapshot leases/import; frontend notebook controls and workspace/grid/zoom state;
shared pure ECharts/offline HTML rendering; Jupyter document generation and
explicit Python chart algorithms/relative data readers.

Capture-only chart computation, mandatory whole-column selection snapshots,
execution-time CSV/source provenance, bounded frontend journals and physical
Parquet column IDs are implemented. Native end-to-end verification is pending.

## Consolidated regression checkpoint — 2026-12-06

- Frontend full suite: 60 files, 1,015 tests PASS (`09-20-56` log). Later dynamic
  backend-delegation regression1, native wire97 and notebook32 focused tests PASS.
- Static final frontend format/lint/app+node+E2E TypeScript PASS (`11-56-50`).
- Browser full375: initial335 PASS,36 FAIL,4 existing skips. A backend spread-copy
  prevented post-mount instrumentation/fixture overrides. Dynamic delegation fixed
  the shared cause without relaxing assertions. Failed36 rerun PASS (`11-46-49`).
  Overall371 PASS/4 existing skips. Latest Phase26 three-viewport12 rerun PASS
  (`11-56-50`). Historical313 evidence files were preserved by the existing runner.
- Rust full550:530 PASS,1 FAIL,19 preexisting ignored (`11-48-43`). Failure was the
  old assertion that every installer association is a raw data format. Updated
  test explicitly distinguishes the new notebook association and checks its exact
  name/role/count. Narrow retry1 PASS (`11-54-34` association log), overall531 PASS
  with19 existing ignored. All new notebook security/lease/rollback,
  duplicate labels, shared-cursor and unused-original ZIP tests passed in this run.
- Clippy `-D warnings` PASS (`11-54-34`,17.16s); later test-only association change
  and synthetic historical summary path still require final compile/build.
- Fresh Python3.13 environment:18 native-calculation cases+6 view/order assertions
  PASS against the regenerated Rust oracle; IO4 PASS (`11-48-31`) including wide
  dictionary strings. Actual generated ipynb execution remains pending.
- Independent review found and owners fixed unused SQL binding source disclosure,
  pre-recursion Compact depth guard, and stale HTML counters after overview switch.
  Raw previous failures remain in logs. No native or final Phase verdict inferred.
- Later native-wire inspection found that FileSummary/DataPage omit sessionId in
  Rust. The Notebook boundary now composes the exact source/result runtime ID
  before the shared strict parsers. Unaccepted Locate candidates stay metadata-only.
  Native-shaped wire tests5 PASS (`12-02-33`). Saved logical SQL tables omit physical
  row-group capability and have a nonempty logical path descriptor. Draft rebuild
  must include these later changes before native acceptance.
- First draft build PASS (`11-59-12`,5m29s), but predates those final wire changes;
  it is not the accepted native candidate. The existing formal EXE remains intact.
- Updated candidate2 build PASS (`12-21-23`,5m10s native build). This candidate
  includes native wire mapping, prepared atomic frontend restore and visual fixes;
  it predates the later source-description filename redaction only. That later
  change passed actual two-ZIP Rust regression (`12-32-32`,1 test).
- Latest related notebook Rust run:41 PASS/1 new test-fixture failure (`12-16-09`),
  caused by comparing Windows extended canonical spelling to ordinary spelling.
  Correct canonical comparison and real cross-process interruption/recovery then
  passed in transaction5 (`12-21-23`). Injected storage-full copy preserved the
  previous target and verified1MiB maximum IO request. Clippy warnings0 passed.
- Extended browser states:initial9 PASS/3 focus failures (`12-09-22`). Independent
  visual review also found reserved-space and clipping issues. All fixed; updated
  additional12 PASS (`12-19-15`), static checks PASS and33 screenshots+33 geometry
  records actually examined by Quality. Browser-only T041 PASS; native remains
  separate. Added progress/conflict/Locate/review/privacy states do not count as IO.
- Actual candidate2 native8 checkpoints PASS (`12-43-54`):composite SQLA48/draftB,
  selected16/six canvases/two sheets; owned Save/Open picker; save cancellation;
  dirty New/native close cancellation; complete fresh-process restore; corrupt
  notebook open preserves current editor; moved external file Locate; identical
  embedded notebook copied to another directory and opened in a new process with
  both original hints absent. Seed construction uses real Rust IPC, subsequent
  actions use actual UI/native dialogs. HTML export still fails before the picker;
  diagnostic collection pending. No HTML/Jupyter/scale or overall PASS inferred.
- Native harness fixes were separate from product defects:wait for CSV readiness,
  read ZIP64 using standard zipfile, recognize the actual owned Open filename
  control, and compare CodeMirror's exact complete line document rather than its
  concatenated DOM textContent. Previous failures remain in timestamped logs.
- Scale inputs ready:1M/10M rows and1GiB original CSV (`11:19` earlier fixture log).
  Performance harness prepared, not executed.

## Executed results to date

- Native current-EXE ZIP capability experiment passed its runner. Direct ZIP
  Parquet binding is unsupported under existing Arrow/DuckDB guards. Bounded
  extraction was selected; no extension/native runtime/security permission added.
- Nine small fixture files generated with PyArrow 26.0.0 and read-back oracle.
- Frontend module runs: initial Notebook 12 then expanded17 tests passed, App65
  passed; a later run found three regressions, fixed and their three-case retry
  passed. SQL 322 passed. These are development runs, not the final full suite.
- Current TS and E2E typecheck/lint passed. Generated `.tmp` dependencies were
  excluded from lint, matching existing generated artifacts exclusions.
- Browser Phase26: first12 had six passes and two repeated failures across three
  viewports; failed six then passed after fixes. Empty file-tab-list geometry
  expectation follows existing shell; mock SQL result restore is browser evidence.
- First Rust integration check passed before later additions. First focused Rust
  tests16 passed/one failed (fixture SQL decimal cast not allowed by existing SQL
  policy). Fixture changed to native typed Parquet without relaxing SQL policy.
  Later checks caught in-progress shared signature/include-path errors, corrected
  by owners. Latest integrated check/unit still pending.
- Exported Python IO focused tests3 passed in a new isolated Python3.13 environment:
  exact types/duplicate labels/null/empty, custom CSV settings/invalid sidecars,
  and read-only SQL/path escape. Chart numeric parity awaits fresh Rust oracle;
  initial attempt only found the oracle output under the wrong Cargo cwd.

## Outstanding mandatory gates

### 13:45 checkpoint superseding earlier pending notes

- Final candidate4 built successfully (`13-32-47-801Z-phase26-build`): related
  notebook48 Rust tests and Clippy PASS. Frontend format/lint/types PASS; latest
  notebook/chart-workspace102 focused tests PASS. Formal EXE was not replaced.
- Native typed/profile/view G05 PASS (`13-40-31-398Z`): complete eight-row typed
  snapshot/current-result bundle compared with PyArrow for all13 physical columns,
  signed/unsigned64, decimal38/18, ns timestamp with/without timezone, duration,
  date/time, null/empty, duplicate/blank labels, ordinal order; custom CSV profile,
  nondefault filter/sort/projection/order/hidden/width/zoom survived UI re-save.
- Native numeric chart oracle now40 cases plus6 view checks PASS (`13-40-42-388Z`).
- Candidate4 actual UI exports continued the same original portable six-chart
  analysis (`13-45-18-221Z`): saved SQL A48, editor B, selection16, both sheets.
  HTML643508B, current-result ZIP155849B, source-rerun ZIP163029B.
- Unmodified actual HTML SHA49e229a7f1bb2d178ab4b1be95b14e763f63b707f8dfbf74fa3219716bea478e
  PASS (`13-45-59-934Z`):6 kinds painted, tooltip/rectangle zoom/Shift pan/reset/full,
  offline file://, zero network/errors; hostile text present, sentinel unchanged.
  Quality independently viewed all8 actual images. Privacy opt-out/failure gates
  remain separate from this included-data success file.
- Actual candidate4 Jupyter ZIPs executed all cells through shipped command,
  strict six-chart parity copies, and edited SQL/settings from fresh kernels
  (`13-45-59-935Z`). Current SHA4204d994ba2be2dd28f9eef8dd05e257c26884ef95c90d49ba34a0b39be6e1a7;
  source SHA0d2011a2f8c9617ef3e9433d37ea8531db47c064afa881937790a11c69ceb0f0.
  A Windows parent nbclient loop shutdown warning/assertion was observed despite
  completed cells/exit0; it is under narrow lifecycle investigation, not hidden.
- Real Windows junction reparse denial PASS (`13-03`), exact unchanged targets/
  live result/editor and no new destination. Lifecycle5 tests now PASS: immutable
  capture/rerun/delete/revision, late cancel, staged late bad snapshot rollback,
  source hash mutation and cancellable typed/copy/hash paths with cleanup.
- Remaining focused gates are optional/follow/orphan, native tail/close,
  representative scale, installed association/DPI, privacy/export-failure closure,
  final docs/independent review. Native semantics locator ambiguity was a harness
  issue; a subsequent fresh WebView launch timed out before any assertion and is
  retained as environmental evidence. These gates are not marked PASS.

### 14:30 convergence checkpoint

- G06 actual native optional-result/follow/pinned/block/orphan PASS (`13-53-07`):
  omitted ordinary data has explicit Run state with missing originals; changed
  SQL yields1 follow row while pinned48/block16 remain. Closed tabs/files retain
  actual A source descriptors and turn the closed-follow binding unavailable.
- Native close5 PASS (`13-57-44`): cancel, save-picker cancellation, conflict error,
  discard exit and successful save exit. A test cleanup initially treated expected
  missing PID as PowerShell failure; explicit successful cleanup exit fixed that
  harness issue without bypassing executable/birth-time checks.
- Actual export faults7 PASS (`14-20-38`): three owned picker cancellations,
  three actual grant→own target mutation→native IPC conflicts preserving external
  bytes plus successful UI retries, and SaveAs→Ctrl+S modifying only new path.
  Tauri invoke is nonwritable/nonconfigurable. No override bypass was attempted;
  conflict records honestly distinguish direct native IPC error from UI alert.
- A real G04 schema relink defect lost the current SQL sales binding when the
  inactive SQL tab's descriptions were stale. Current-source config now merges
  restored/relinked aliases with live edits; historic A bindings remain unchanged.
  Related alias/ordinal/history regressions PASS. Native G04 rerun pending rebuild.
- Actual usePlotZoom hydration reproduced false dirty state after clean open.
  Dirty comparison now normalizes full-percent/null and derived plot metadata,
  preserving authored settings/zoom/editor/layout and unchanged export captures.
  Targeted26 tests PASS; native clean-after-hydration/save check is prepared.
- Typed1M/10M performance scopes PASS on candidate5 (archive algorithms unchanged):
  capture+write411ms/3491ms, open94ms/627ms; outputs17,980,124/179,747,059B.
  All-observed-process IO/CPU counters complete for these scopes; observed write
  RSS increase2.39/12.00MiB, open0.68/0MiB, managed peaks17.26/171.53MiB.
  One-million-row HTML/current/source exports measured5924/6301/6421ms including
  native picker; chart computation is labeled separately from archive IO.
- 1GiB save3282ms passed, but open was stopped after598818ms: actual candidate
  scope sampled984,897,923,424 logical read bytes and597094ms CPU. Generic CSV
  profile validation reread from the beginning for each200-row page and ignored
  notebook cancellation. This is a product failure, not a completed scale gate.
  Original report retained under scale/history/7e3a1bff-...-failed-original-open.json.
  Notebook-only profile restore now validates preserveInvalid/asNull lazily and
  Fail profiles in one forward cancellable stream. Normal Apply is unchanged.
  Five regression tests PASS, final1GiB/native cancellation rerun pending.
- New crash test matrix kills actual child at buffered-write/preflush, flushed/
  presync, synced/precommit and returned postcommit points. Old/new complete bytes,
  lock and recorded partial cleanup PASS. This does not simulate power loss or
  every internal OS replace microstep.
- Latest frontend119 related tests PASS (`14-19-41`), final format/lint/all types
  PASS (`14-26-18`). Rust Clippy PASS and focused53 PASS plus installer association
  test1 PASS (`14-22-29`); final candidate-integrated native build in progress.
- Shared NSIS postinstall hook quotes only the existing three association commands
  for exact formal/acceptance IDs. Local standard template's missing EXE quotes
  is documented. No installation or registry/display changes have occurred.

### 14:44 final runtime checkpoint

- Final acceptance EXE v0.26.0,65,443,840B:
  `1114e177fa9b07e5cc836ef2163de99e47eeceaeccee18360114236285e203d7`.
  Formal EXE still SHA176B5037...F07E and was not replaced. A separately named
  production-ID draft will retain the normal application's settings namespace;
  acceptance-ID files are not silently promoted into the user's regular app.
- Actual final native nine contracts PASS (`14-35-21`): typed/profile/view,
  optional/follow/pinned/block/orphans, explicit changed-schema alias/history,
  all-public-owner release plus six frozen computes/save and last-capture temp
  return, and five actual close paths. The clean check initially waited for six
  lazy offscreen cards without scrolling; corrected visibility setup, then clean
  restore/save after all six hydrated PASS (`14-37-35`). No product change needed.
- Final1GiB actual PASS (`14-34-03`):441ms capture+3814ms write,1866ms open;
  observed additional open RSS7.46MiB, managed peak1027.77MiB. Native extraction
  requires the full included original's disk space; it is not a zero-copy ZIP view.
  Source-background settling4080ms is separately recorded, not hidden in archive
  timings. All observed owned PID/birth CPU/IO counters complete; logical open
  reads3,247,525,060B and writes1,074,481,954B include validation/extraction/IPC,
  not unique physical disk traffic. Actual write cancelled at20,974,199B in8ms,
  actual extraction cancelled at41,943,040B in11ms; old target SHA/live source
  page/storage preserved. Initial admission race in the new progress probe was
  fixed by retrying only the first operation-not-found before registration.
- Same original portable analysis actual UI exports PASS (`14-37-50`): HTML643508B,
  current ZIP156637B, source ZIP163820B. Final offline HTML5eefabe5cf6d2039 PASS
  (`14-38-07`), all8 images independently viewed; zero network/errors and hostile
  literal tooltip/sentinel checks passed. Final browser12 and9 images/geometry
  PASS (`14-32-06`); Quality examined latest images plus prior additional33.
- Final Jupyter current SHAf7be505a17d62b9d27972181a2ca9cd03c9a471389c957701a297fb628dd1789,
  source SHA7c5d03c14eeba0fadecd4fbefddee34648145e8e86a5404039bdd03b36285549:
  both documented command, fresh-kernel six-calculation assertions and edited
  SQL/settings all-cell execution PASS (`14-38-07`) with empty stderr. Owned
  asyncio.Runner closes kernel/channels/selector loop; prior teardown errors are
  retained as resolved historical failures rather than filtered from logs.
- Isolated NSIS built and audited, not installed (`14-44-03`). Setup SHA3f35c40b...772de;
  payload SHAbc55e87f...08086 differs ONLY by the three bundle-marker bytes UNK→NSS.
  Original candidate and embedded app ID are unchanged. Quoted existing three
  ProgID commands and compile-time disabled WebView2 install/update verified.

### Final authorized-work checkpoint — 2026-12-07 KST

- Focused independent boundary5 PASS (`14-52-36`): a combined exact-limit valid
  graph and each over-limit count;16MiB exact/+1 manifest;4096/4097 directory
  entries; actual NTFS sparse ZIP64 entry64GiB and total128GiB exact/+1. Sparse
  payload physical allocation is capped at1MiB and extraction allowance0 rejects
  before payload IO; no128GiB scan/allocation and no residual temporary file.
- Actual Rust-generated hostile notebook passed the shipped runner and a fresh
  kernel with seven SQL/title/source/path/label/typed-value/display contexts,
  eight executed cells, sentinel absent and stderr0 (`14-57-32`). Raw data fields
  retain exact equality; Plotly's markup title specifically equals html.escape
  of the original string. Quality independently approved that distinction.
- Latest Clippy PASS, Rust format PASS (`15-02-59`). Normal-app-ID production
  draft build PASS (`14-52-36` final stage),65,443,840B, SHA256
  `5f0118a2e57cc2ff6c67348e38cda1aa09a1b22f0fc3a27600967fe4da0b8174`:
  `src-tauri/target/release/candidates/phase-26-notebook-production/data-viewer.exe`.
  Acceptance1114... and formal176B... unchanged. Production draft execution is
  still pending, not inferred from the differently identified acceptance EXE.
- Exact bounded pre-install registry snapshot saved (`15-00-46`), no registry
  writes. Installer is audited but remains uninstalled; display scale unchanged.

### 2026-12-07 — external-only missing-source report

User supplied `.tmp/phase-26/native/external.dvnb`. Read-only manifest inspection
identified the original21:43 test fixture: its sales.csv/customers.csv hints point
to run d7e16c05... paths deliberately renamed by the prior moved/missing-source
acceptance test. Both old paths really are absent; the moved originals exist and
match both recorded SHA256 values. This file is not the user's newer Commerce
analysis in Untitled.dvnb. No product persistence defect is inferred from this
expected missing-source fixture.

Normal-app-ID candidate SHA5f0118a2... was actually launched on fresh WebView
profiles. Native UI original-excluded SaveAs→full process stop→restore and
embedded→external-only SaveAs→full stop→restore both passed for CSV and Parquet
with Unicode/spaced paths and unchanged original hashes (`2026-12-07T05-09-25`).
This closes the formerly pending production-ID smoke at the exercised layer.

Used real Notebook sources/Locate pickers for both moved files, preserved source
IDs, SQL aliases, editor draft and successful SQL/result counts, then saved a NEW
external-only `.tmp/phase-26/native/external-reconnected.dvnb`. Original external
archive hash unchanged. Fresh process restored sales48/customers4 and both source
hashes matched (`2026-12-07T05-21-58`). No product code or EXE changed/rebuilt.
Regression/repair harness: scripts/phase26_external_paths.mjs; raw evidence stays
in .tmp/phase-26/external-paths/. Existing missing-source fixture remains intact.

Current mandatory remainder: installed `.dvnb` OS routing and actual second
Windows scaling with exact restoration; then final43-ID
independent closure. These are not PASS. Formal artifacts promotion and existing
formal EXE replacement require the separate final approval.

### 2026-12-07 — actual Commerce SUM/violin snapshot regression

User supplied the CTE/grouped SUM(quantity) query against Untitled.dvnb. Actual
normal-ID EXE produced11,033 rows and a customer_name/total_quant violin, then
failed SaveAs with the reported declared/native type mismatch (`05-39-54`).
Source Untitled.dvnb was copied, never overwritten; failed save published no target.
Native SQL+Parquet probe (`05-33-18`) proved DESCRIBE HUGEINT is physically
Decimal128(38,0), including SUM of UBIGINT input. Snapshot's strict compatibility
table omitted this exact representation alias.

Only HUGEINT↔Decimal128(38,0) is added to snapshot write/open and the legacy
selected-cell resolver. No integer narrowing or float conversion. Other decimal
precision/scale, Int64/UInt64/Float64/Decimal256 and unverified UHUGEINT still reject.
Data-owner native regressions verify signed/unsigned sums, NULL/empty results,
duplicate labels, reverse projection and exact values beyond2^53/2^64 through
save→stage→publish→resave→restage. Independent code review passed.

Rust fmt and Clippy PASS; focused notebook61 PASS (`05-38-57`). No frontend source
or dependency/capability changed. New normal-ID candidate build PASS,65,444,352B,
SHAedc8a439c1c87277354863cb78fad5e2653a7dafc52ed1b2312014066e0e5725:
src-tauri/target/release/candidates/phase-26-notebook-production-sumfix/data-viewer.exe.
Existing production candidate and formal EXE remain unchanged.

Actual fixed-EXE user flow PASS (`05-50-50`): exact SQL11,033 rows→native violin→
external-only notebook including the result→full process stop/new profile→
saved result first9 visible cells/count/editor/violin restored→second save without
rerunning SQL. Original Untitled hash unchanged. Report:
sum-violin/2a13dbdc-5e16-4a26-9102-25dab6412558/results.json.
User-friendly hash-identical analysis copy: native/Untitled-sum-violin-fixed.dvnb.
The previously audited installer contains the earlier EXE; it is not relabeled as
this SUM fix. Whole Phase and formal-promotion gates remain as stated above.

Raw logs/screenshots/JSON/environments stay local. The final 90-review must track
all43 IDs from 10-test-plan and distinguish native input from browser mocks.

### 2026-12-07 — readable Jupyter follow-up

User prefers visible editable analysis cells over a separate opaque Python chart
runtime, with explicit app-versus-Python differences. Implemented inline successful
SQL/direct DuckDB and all6 pandas/NumPy/Plotly chart pipelines; IO adapters only.
New normal-ID draft: candidates/phase-26-notebook-readable/data-viewer.exe,
65,545,216 B, SHA45081F894B0C1FD282D01A37FF698CF981A0C19F0306459655FF0879C29DBB73.
Actual native4ZIPs, every notebook fresh execution and edited rerun,21 calculation
cases, raw types/duplicate labels and generated hostile notebook PASS. Independent
RN01–RN13 scoped PASS; complete evidence and limits:
[readable integration](readable-notebook/50-integration.md) and
[readable independent review](readable-notebook/90-review.md).
Formal v0.25 EXE and prior SUM-fix candidate remain unchanged. Overall Phase26,
OS-association/additional-DPI and formal approval gates remain open.

### 2026-12-08 — human analysis notebook follow-up

User approved compiling away app IDs, runtime restoration and unselected option
branches from `.ipynb`, while retaining the common `.dvnb` model. The export
compiler emits readable files/variables, original unique labels, exact multiline
successful SQL and only the selected pandas/NumPy/Plotly calculations. Source
SQL uses actual output schema and fresh readers; captured inputs remain fixed.
Optional `analysis.json` is inert human provenance and may be removed before
execution. Typed read-only IO remains separate from visible analysis math.

Normal-ID draft: `candidates/phase-26-notebook-human/data-viewer.exe`,65,665,536 B,
SHA256 `D3D3E793D1EEC34FE7512EECF67690B643F575D10A14DAD1DEDF8F11459F4C53`.
Actual native4 ZIPs and documented/instrumented/edited fresh-kernel execution,
schema reorder/add-column typed value checks, pinned/selection integrity,
typed8x13/HUGEINT,23 calculations,8 SQL literals and hostile whole notebook PASS.
Rust567 pass/19 existing ignored (586 total), notebook76, Clippy and IO11 PASS.
User example107 code lines, previously317. Source replay CSV parsing takes
72.024 s in the documented user example; current snapshot mode3.402 s.
See [integration](human-notebook/50-integration.md) and
[independent review](human-notebook/90-review.md) for actual evidence, scoped
acceptance-harness corrections/resume and memory/sampling/statistics limits.
Friendly complete local example: `human-notebook/example/analysis.ipynb` with
adjacent readers, settings and data. No mobile download or publishing is claimed.
Formal v0.25 and earlier candidate hashes remain unchanged. This follow-up does
not close the whole Phase26 association/DPI/promotion gates.

### 2026-12-08 — same-window notebooks and multi-sheet export follow-up

User selected retained Notebook tabs within one window, with independent
Data/SQL/Charts per notebook. New/Open adds work; same canonical target focuses
the existing book; active Save, per-book close and transactional aggregate-close
preserve each book. Runtime owner scoping keeps shared global memory/storage
budgets and physical-path source protection. Existing Data Ctrl+W remains;
Notebook close is Ctrl+Shift+W. Multi-sheet HTML/Jupyter shares one selection UI,
retains workspace order and displays real sheet/card names and human inputs.
No .dvnb version change. Draft candidate location is
`candidates/phase-26-notebook-multi/data-viewer.exe`.

The preimplementation MN01–18 plan, exact ownership contract, independent source
findings/fixes, whole regression and native/export results are tracked separately
in [scope](multi-notebook/00-scope.md), [plan](multi-notebook/10-test-plan.md),
[integration](multi-notebook/50-integration.md) and
[review](multi-notebook/90-review.md). Final native8 scenarios, offlineHTML6 kinds
with no external requests/errors, and both Jupyter modes' documented/observed/
edited fresh-kernel execution PASS. Current candidate65,746,432 B SHA256
97627C7B49C085C01C3616850D35D80BE2545872C05B7855C9173FCEE3D5C0D0.
Native1M source20 retained switches2,009.64ms; query count/temp unchanged, all
imported query owners released after closing both. A valid restored tab's source
subset mutation and compact result clipping were fixed and independently checked.
Actual human OS-drop evidence remains pending with an owned candidate prepared;
this pointer does not assert follow-up completion, whole Phase26 completion or
formal promotion. Formal v0.25 and previous human candidate hashes unchanged.

## 2026-12-09 — User-authorized local EXE promotion

After the bounded verification above, the user explicitly requested promotion to
`src-tauri/target/release/data-viewer.exe`. Root copied the already verified final
candidate without rebuilding, atomically replaced the formal EXE, and confirmed
SHA256 `76BA75700ECBB93D52D064304BAF874BEFD4B9E7A50A1BB7049D1F4CF9649967`,
version0.26.0 and65,751,552bytes. The previous176B5037... v0.25 binary is preserved
in `src-tauri/target/release/rollback/phase-25-176b5037/data-viewer.exe`.
`artifacts/phase-26/release-promotion.json` is the authoritative receipt.
The running review candidate is retained; no user windows were closed. Prior
validation statements that the formal EXE was unchanged describe the earlier
verification stage. Promotion reuses its identical-byte evidence, adds no test
claims, and does not close the broader Phase26 manual gates or publish externally.
