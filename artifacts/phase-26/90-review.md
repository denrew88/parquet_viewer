# Phase 26 independent review — in progress (draft)

Execution mode: integration-time preparation and partial independent review.
Date: 2026-12-06. **Overall verdict: NOT READY / mandatory gates pending.**
The preimplementation [43-ID plan](10-test-plan.md) remains the acceptance contract.
Root owns the final Phase decision and shared documentation. No formal artifacts
or formal EXE promotion has been performed by Quality.

## Evidence examined so far

- Read the current [integration draft](50-integration.md), common model/adapter,
  archive/transaction/staged native service, offline builder/runtime, and generated
  Python IO/analysis/notebook generation at their in-progress revisions.
- Root generated the small fixtures using PyArrow 26.0.0. Quality read the latest
  Phase 26 browser log `2026-12-06T11-56-50-944Z-phase26-e2e.log`:12/12 passed.
  The full browser regression is335 initial passes plus36 failed-case passes
  after the live-backend-delegation fix, with4 preexisting skipped instances.
  Quality did not duplicate these suite runs or treat mocks as native evidence.
- Independently opened all nine current screenshots: menu, save options and
  unsaved prompt in1440×900,1024×768,800×600. Independently read all nine geometry
  records. This bounded browser visual/geometry scope passes without overlap,
  clipping or unexpected overflow. [Detailed image/geometry review](ui/browser-review.md).
  SQL A/B restore passed assertions but has no separate fourth-state screenshot.
- No actual offline HTML, Jupyter notebook, native restart/dialog/association,
  archive failure injection or performance run was executed by Quality yet.
- Product source and Phase 25 completion changes were not edited by Quality.

## Findings returned to owners

| Finding | Severity | State and required verification |
| --- | --- | --- |
| Card width is percent, not pixels; height may be170px. Original model validator rejected valid resized cards(width50,height170). | HIGH | Addressed. Width0<value<=100 and height170..520 match UI units; resized archive roundtrip/boundary test passed in the full Rust log read by Quality. Native card roundtrip remains a separate gate. |
| `card.kind` numeric/bool/object/missing and nullable reference fields with wrong scalar types can bypass `as_str()`-only validation. Malformed dynamic state can reach frontend instead of a typed open error. | HIGH | Code fix re-reviewed: required nullable helpers validate types and required presence; duplicate-key/node/depth preflight precedes allocation. Independent fixture cases are wired through real Rust parsers. Final test results remain pending. |
| Untrusted external `source.path` is probed with `is_file()` and `digest()` before local-path validation. A crafted UNC source can cause OS network access before the local-only guard. Extended UNC casing/device namespaces also need rejection before filesystem calls. | HIGH | Code fix re-reviewed: all source paths are validated before extraction/probing, and saved SQL source protection shares the guard. Pure Windows spelling check admits only drive-root paths (including local verbatim form), then rejects remote mapped drives/reparse ancestors. No remote path was accessed by Quality. Final tests remain pending. |
| Staged open publishes SQL with chart owners, but failure in subsequent block/document publish calls only `release_sql_result`, which releases a tab owner and leaves pinned owners alive. | HIGH | Code fix re-reviewed: an unforgeable service/Arc-specific publication receipt supports full owner/view unpublish; commit removes failed stage and rolls back later publish failures. Tests cover original results and storage preservation. Final execution results remain pending. |
| Jupyter source-mode `required_originals` includes every configured SQL binding while preview and manifest use only `referencedSourceIds`. Unused sensitive originals may be copied into the ZIP without preview disclosure. | HIGH | Addressed at unit integration layer: the actual Jupyter ZIP dependency test passed in the full Rust log read by Quality. Actual native exported bundle remains pending. |
| Compact Protocol `value` checks nesting depth after recursive list/map traversal. A deeply nested LIST chain can overflow the stack before reaching the guard. | HIGH | Addressed. The early collection-depth rejection test passed in the full Rust log read by Quality; no unsafe stack-overflow execution was performed. |
| Offline Full included data changes the chart to overviewData but metadata counts remain rendered.data's detail values. | MEDIUM | Root reports counters now change with the shown variant. Real exported offline file/harness assertion is still pending. |
| Current/entire export describes initial viewport while including overview data, rather than clipping shared rows. | Clarification | Acceptable only with explicit pre-export and HTML disclosure: included dataset remains entire calculated overview, potentially sampled/aggregated; current initial view does not limit shared rows. Full included-data action must remain available separately from resetting saved initial view. |
| Export-modal Escape does not restore focus to Notebook after the opening menu item unmounts. | MEDIUM, resolved browser | Trigger-focus fix passes original assertions in latest12/12 run; test criterion retained. Native remains separate. |
| In800×600, missing-source diagnostics overlay part of the central Retry action. | MEDIUM, resolved browser | Reserved diagnostics row passes explicit bbox nonoverlap assertion and independent latest3-viewport image review. |
| Paused-view status first line is clipped below the Data header in compact/minimum. | MEDIUM, resolved browser | Auto-height banner passes overflow-ancestor clipping assertions before modal and after Cancel; all9 latest paused/review images independently reviewed. |

Capture-only compute, whole-file selection materialization, execution provenance
and metadata journal lifetime were already identified as in-progress owner work;
this partial review does not reclassify them as completed or duplicate fixed findings.

## Acceptance tracking

`PARTIAL` means a subset has development evidence, not PASS for the complete ID.
All native and real exported-file gates remain independent from browser mocks.

| ID | Current status | Remaining evidence |
| --- | --- | --- |
| T-P26-001 | PASS | Native staging/fresh-ID/graph tests plus actual fresh-profile process restore and final candidate typed/semantics/tail mapping; old runtime registry owners explicitly fail after release |
| T-P26-002 | PASS | Actual native A48/B editor survives fresh process and portable reopening; executed A and capture time visible in actual HTML; lifecycle immutable-capture test saves A/B despite later C |
| T-P26-003 | PASS (representative native plus unit) | Actual typed native filter/sort/projection/order/hidden/widths and saved zoom/options roundtrip, native six-kind layout/settings and Rust resized-card tests; Python40+6 calculation/view comparisons |
| T-P26-004 | PASS | Final candidate G06 follow rerun/pinned/block/orphan provenance and G04 registry-release/frozen six-compute/storage baseline native records pass |
| T-P26-005 | PASS | Final native G06 optional ordinary result excluded with explicit Run state, mandatory pinned/block and unavailable originals preserved, follow/current-vs-fixed rerun verified |
| T-P26-006 | PASS | Actual native typed8 dvnb and current-result ZIP compared all13 physical columns/8rows: int/uint64, decimal38/18, exact ns UTC/Seoul/naive/time/duration/date, NULL/empty; six-row native preview verified separately |
| T-P26-007 | PASS | Actual typed8 permutation/duplicate/blank/Unicode labels preserved in dvnb and current ZIP; ordinal and exact row comparisons plus filtered/sorted native view |
| T-P26-008 | PASS | Independent malformed model/archive/pure-path corpus, native invalid-open editor preservation and late-valid/bad-snapshot rollback; version/error/migration policy documented. Exact resource caps are tracked separately by T018/T025 |
| T-P26-009 | PASS | Actual native Open/Save/Save-as cancellation, plus faults7 run Save as→new target→editor change→Ctrl+S changes new target only, active target title and old seed SHA/A result preserved |
| T-P26-010 | PASS | Final native five WM_CLOSE paths cancel/picker-cancel/conflict/discard/save pass plus browser New/Open guards; clean restore/six-card hydration and save remain clean after corrected lazy-card traversal |
| T-P26-011 | PASS | Lifecycle immutable A/B despite C/card deletion plus final native all-owner release, six frozen computes, saved revision55 and last-capture release recovers exact temp/active-query baseline |
| T-P26-012 | PASS | Windows pinned source rejects write; deterministic copy-barrier same-size/mtime mutation fails trailing full hash without target change; changed-vs-metadataOnly open diagnostics tested |
| T-P26-013 | PASS | Real write-caller typed cancellation, copy/extract callback cancellation and fault/ENOSPC/precommit tests plus final1GiB native running-write cancel8ms/running-extract cancel11ms preserve target SHA/current page and managed budget |
| T-P26-014 | PASS (transaction layer plus native guard) | Real child writer prevents competing parent writer; killed child recovered, external mutation conflict and same-process conflict preserve bytes; actual native junction existing/new targets rejected |
| T-P26-015 | PASS | Native malformed-open retains editor; real valid archive with first good/second corrupt snapshot rolls back stage/source/result/block/storage; cancelled extraction lease cleans owned directory, prior graph survives |
| T-P26-016 | PASS | Expanded actual-child test now kills at pre-buffer-flush, after flush/before sync, synced precommit and completed replace; exact PID/phase/path handshake, competing writer rejection, old/new complete target and recorded-stage recovery. Focused53 run includes it |
| T-P26-017 | PASS | Actual complete process/PID exit and separate fresh WebView profile restore; same saved A/B analysis then opened portable with original hints absent |
| T-P26-018 | PASS | Existing stale/cancel/operation epochs plus focused independent combined valid256-history-source/64-result/32-block/Data64/SQL8/sheet12/card24 graph accepted; separate+1 each fails correct count contract |
| T-P26-019 | PASS | Actual original-format include/external native archives, same portable bytes, one source per shared dependency, whole1GiB original declared size/SHA matches fixture; UI per-source include/estimates validated |
| T-P26-020 | PASS | Actual moved Locate plus final native changed-source explicit accept with source/alias/history preserved; contentChanged vs metadataOnly and missing-with-snapshot preservation covered |
| T-P26-021 | PASS | Native changed schema/current alias versus historical source graph verified; unique-name/type remapping and incompatible/ambiguous view review/omit tests cover deletion/type/duplicate cases; custom-profile restore native pass |
| T-P26-022 | PASS | Identical embedded archive copied to another directory and new process/profile opened while both original hint files absent; same analysis now actually exported |
| T-P26-023 | PASS | Actual current-stack ZIP probe unsupported without extension/security changes; bounded extraction chosen and final1GiB extraction/open1866ms, approximately1GiB managed temp measured |
| T-P26-024 | PASS | Independent archive/path corpus plus actual Windows junction source and existing/new destination IPC reject with exact early reparse error; raw result/editor/target hashes preserved, no new target files, link-only cleanup |
| T-P26-025 | PASS | Focused5 actual PASS: valid16MiB JSON/exact4096 headers progress to graph check, +1 rejected; actual NTFS sparse64GiB-entry/128GiB-total structurally accepted and +1 rejected at respective guard, physical allocation<=1MiB asserted, extract allowance0 rejects before payload IO; existing attack/depth guards pass |
| T-P26-026 | PASS | Strict graph/schema/count/hash/cell-state/duplicate JSON checks and full native stages pass; actual junction rejected before payload decode; late second-snapshot corruption rolls back current graph |
| T-P26-027 | PASS | Final native tail returns activeQueries0/queryTempBytes10 and identical managed baseline after all owners released; final1GiB open/cancel budget and old source page preservation pass; foreign directories never cleanup targets |
| T-P26-028 | PASS | Final native HTML5eefabe5… six kinds/custom renderer painted offline file://; all8 final screenshots independently opened, selected sheet layout/title/settings match |
| T-P26-029 | PASS (actual local interactions plus payload unit) | Real hover/rectangle drag/Shift pan/reset/full included action passed with0network/errors. Current/detail-vs-overview serialization unit passes; sampled/different-count scale behavior separate |
| T-P26-030 | PASS (layered privacy evidence) | Actual native export counts/times/A SQL/source/scope displayed, paths excluded in inspected JSON. Five exportHtml units verify serialized/built-HTML opt-outs, script escape and detail/overview. Actual file intentionally includes SQL/point labels |
| T-P26-031 | PASS | Actual hostile payload present, literal script string shown by real tooltip, sentinel remains absent, no injected unsafe elements or network/errors |
| T-P26-032 | PASS (layered native faults plus lifecycle/scale) | Faults7 actual picker cancellations, real picker grants/direct native conflict preserve external SHA, actual UI retries and capture-owner storage recovery; immutable native invoke cannot be wrapped, so UI conflict alert is explicitly not claimed. Lifecycle/transaction fault branches and final1GiB cancellation/resource gates pass |
| T-P26-033 | PASS | Final actual two ZIPs validate relative assets/packages/README/pristine code counts=null and outputs=[]; final owned runner documented command executes all cells, stderr empty |
| T-P26-034 | PASS | Final current-results ZIPf7be505a… documented/full parity6/edited6-chart fresh-kernel runs pass;15/16 code cells executed,0 error outputs |
| T-P26-035 | PASS | Final rerun ZIP7c5d03c1… documented/full parity6/edited SQL<=7rows and6chart fresh-kernel runs pass;15/16 code cells executed,0 error outputs |
| T-P26-036 | PASS | Python40 Rust-oracle+6 views and final native generated notebooks6 per-card calculations BOTH modes; final owned runner stderr empty |
| T-P26-037 | PASS | Final native follow/fixed/orphan/omitted-result semantics, typed13-column precision/order/current bundle and both executed modes; unsupported read settings/types explicit validation and privacy tests |
| T-P26-038 | PASS | Real Rust jupyter::text_files/ArrowWriter hostile ZIP, documented run and fresh-kernel8code-cell semantic assertions pass across SQL/title/source/path/point labels/typed data and escaped Plotly title; sentinel absent, stderr0; existing readonly SQL/path guards pass |
| T-P26-039 | PASS | Same A48/B/selection16/two-sheet/six-kind analysis survives native restart/Locate/portable missing hints and final candidate native export→actual offline6+hostile→fresh both Jupyter modes→changed SQL/settings whole rerun |
| T-P26-040 | PASS (measured scope, revision reuse explicit) | Final candidate1GiB capture441/write3814/open1866ms,8/11ms running write/open Cancel,7.46MiB observed open RSS/35.11MiB conservative,1027.77MiB temp; clean CPU/IO coverage. Reuse unchanged Parquet/archive1M/10M and1M exports measured in prior run; no invented decoded-batch measurement |
| T-P26-041 | PASS (browser scope) | Original12/12 and9 images reviewed; additional12/12 after fixes, all33 latest state screenshots and33 geometry files independently reviewed. Focus restoration, notice/Retry nonoverlap, paused-banner ancestor clipping, HTML/Jupyter privacy and scrollable footer pass at1440×900,1024×768,800×600. Native T042 remains pending |
| T-P26-042 | BLOCKED / permission-dependent | Native dialogs/CLI startup/WM_CLOSE pass. Actual installed registry association/OS double-click and DPI changes have not been authorized/executed; candidate installer build/audit is not an OS-install PASS |
| T-P26-043 | PARTIAL (remaining release integration) | Full frontend/Rust/browser plus focused53+5boundary/association/Clippy/Vite/candidate6 native build/latest12browser/final actual exports PASS. Production-ID candidate smoke, OS association/DPI and final evidence/docs closure pending; test-only changes do not require rebuilding accepted product EXE; formal SHA unchanged |

## Independent acceptance assets prepared

- `fixtures/phase-26/generate.py`: small typed/source variants and optional scale.
  Root generated/read back the small fixtures; Quality did not duplicate the run.
- `fixtures/phase-26/security_cases.py`: pure-Python minimal manifest boundaries and
  hostile Stored ZIP cases, plus pure path validation cases. Never probe the
  hostile network/device paths using OS IO; test string rejection first.
  Generated files stay local. Task registration and
  actual parser acceptance/rejection are still pending.
- `e2e/phase26-notebook.spec.ts`: browser contract tests. UX/Root corrected existing
  empty file-tab-shell expectation to zero tabs plus No files open, preserving
  product behavior; browser result fixture captures native-independent metadata.
- `scripts/phase26_offline_html.mjs`: accepts one real exported HTML path and opens
  it with Chromium offline over file://. Checks all six kinds paint, local pointer
  tooltip/rectangle zoom/Shift pan/reset/full included view, metadata, zero network
  attempts/errors and injection sentinel. It writes only local screenshots/raw
  JSON. A normal payload without hostile text does not prove injection coverage;
  that fact is recorded explicitly for a separate hostile export fixture.

Final review must record exact commands, hashes/revisions, meaningful assertions,
all required screenshots actually viewed, native OS input versus direct IPC,
and limitations. No pending/partial item can be silently promoted to PASS.

Root requested this partial review turn stop so the Data owner can resume the
rollback fixes within the concurrency limit. Findings have been returned to the
owners; no final verdict or additional suite/native/performance run was made.

Review resumed at Root's request after owner turns completed. New model fields
`referencedSourceIds`, unresolved-view state, unavailable SQL bindings, semantic
detail and plot domain were inspected along with separate runtime `columnLabels`.
Stable physical keys are kept separate from duplicate/blank display names in the
grid, schema and source comparison paths. This code review is not a replacement
for the required typed/native roundtrip.

Offline harness was aligned with the deliberate contract: `Reset saved view`,
`Full included data`, current initial viewport with included overview/detail data,
and SQL's direct metadata pre element rather than the settings pre element.
No exported HTML exists yet at this review point; it has not been run.

The additional browser coverage was subsequently approved and executed by Root.
[First additional review](ui/additional-review.md) records all21 actually viewed
images, the9/3 result and the grouped product findings. No actual native result
or offline/Jupyter execution has been accepted by Quality yet.

## Latest additional UI retry — independent result

`artifacts/dev-check/2026-12-06T12-19-15-362Z-phase26-e2e.log` records12/12
passed with original focus criteria and new explicit nonoverlap/text-clipping
assertions. Quality ran no additional E2E and made no product changes.
All33 latest PNGs were actually opened and all33 geometry JSONs examined.
66 local evidence files are preserved under
`ui/additional-2026-12-06T12-19-15/`.

T-P26-041 now passes its browser scope. Details, measured dimensions and the
remaining nonblocking copy observation are in [additional review](ui/additional-review.md).
The first additional run and its findings remain as historical evidence. This
supersedes their pending-retry status only at browser interaction/geometry/visual
layers. Native dialogs, actual save/open/source restoration, installed file
association, real offline exports, fresh-environment notebook execution and scale
performance remain separate mandatory gates. Overall Phase verdict remains NOT READY.

## Focused remaining gates and Windows reparse preparation

[91-remaining-gates.md](91-remaining-gates.md) groups remaining exact acceptance
work into12 execution bundles while retaining all43 original IDs. It reuses
passed suites/native checkpoints and differentiates real child-crash/lock tests
from still-unexecuted atomic checkpoint branches. In particular the export-resume
branch skips the original native schema-change and captured-owner-release tail;
those must not disappear from final tracking.

Quality prepared `scripts/phase26_reparse.mjs` and bounded fixture helper
`fixtures/phase-26/reparse_archive.py`. Actual Windows junction source/destination
IPC remains PENDING until Root registers/runs fixed tasks. No junction or native
process was created by this preparation turn, no external/UNC IO or product code
change occurred, and nothing has been promoted to formal artifacts.

### Reparse gate first execution and harness correction

Root fixed tasks: syntax PASS and actual junction preparation PASS (`12-59-19`).
First native run (`12-59-57`) failed at its baseline `get_sql_query_status`, because
an imported saved result is a live published result but is not a live execution
queue job. This is a harness API mismatch, not evidence of product data loss.
The failure occurs before `verifyReparseIpc`; no native guard assertions from that
run are counted as PASS. Its report confirms `linkRemovedOnly=true`; original
UUID88eec406-c821-4be0-ae20-6df33ad57498 evidence and target remain preserved.

Quality corrected the baseline to use actual `read_sql_query_page` with the
restored runtime run/result IDs, compares the initial saved status/count and
schema, and then compares the exact raw typed DataPage before/after each rejected
operation. Current editor sentinel, strict reparse error, existing target hash,
new destination0 and cleanup assertions are retained. No execution was performed
by Quality; Root syntax/retry remains pending.

## Actual final-candidate export, precision and lifecycle reconciliation

Quality independently examined the actual exported HTML SHA256
`49e229a7f1bb2d178ab4b1be95b14e763f63b707f8dfbf74fa3219716bea478e`,
its offline execution report and all8 screenshot images. See
[actual native HTML review](ui/actual-html-review.md). This supersedes the earlier
HTML-pre-picker failure as final export behavior; previous failures remain saved.
No new GUI/build/test execution was done by Quality.

The actual final native typed report
`contract/403d29dc-56af-4dab-9e7c-2e3cbe7cfb21/results.json` is PASS on executable
`a35f0b8529f28ea9422060544aae064cbc8758f8bcb7554da974a73f22901ef2`.
Quality inspected the native harness and actual embedded oracle: complete8-row,
13-column Parquet comparisons use Arrow types and raw integer temporal epochs,
exact decimal text and original ordinal labels for BOTH saved dvnb and current
result bundle. The intentionally bounded native preview compares6 rows by column
batches; it is not mislabeled as the complete raw oracle. Nondefault committed
filter/sort/projection, hidden/order/width193/241 and log1p saved zoom are checked
against actual restored UI and a UI-saved echo notebook. A custom CSV parsing
profile uses decimal comma/thousands dot and DD-MM-YYYY date with explicit null
policy, saved/restored profile equality and native page/selection verification.
These close G05 and precision/order acceptance at their required layers; they do
not execute the exported typed-current.ipynb in Jupyter.

Expanded parity `2026-12-06T13-40-42-388Z-phase26-python-parity.log` is40 calculated
comparisons plus6 view checks against Rust ChartStore, covering all six kinds,
filter/label,log/log10/log1p, histogram boundaries/empty groups, repeated-X raw/
sum/mean, minmax/IQR, density bandwidth extremes, truncated group directories,
negative and nanosecond UTC buckets/date-day buckets and decimal log1p domains.
Do not add it to the earlier18 as58 unique tests;40 supersedes that oracle set.

Quality inspected all5 `lifecycle_tests.rs` bodies and their PASS entries in
`2026-12-06T13-32-47-801Z-phase26-rust-unit.log` (48 total focused tests PASS).
They prove A-success/B-editor immutable revision despite later C/card deletion/
UI-result release; late Cancel cannot reverse complete. The real service write
caller is cancelled after a typed data batch and leaves old target/current graph
and no partial. A valid archive with a good first result and corrupt second
snapshot fails after actual staging without publishing or changing prior graph.
Archive copy and managed extraction cancel after1MiB, with lease-directory
cleanup; mutation at the copy progress barrier changes bytes with equal size and
mtime and is rejected by the trailing full hash. Windows live pinned source write
is denied; post-release matching metadata with changed content gets contentChanged,
while absent hash gets the explicit metadataOnly diagnostic. These close the
source mutation and deterministic immutable-lifecycle subgates, without pretending
the extraction primitive callback is a native user Open-cancel interaction.

Root's actual reparse retry `2026-12-06T13-03-23-837Z` report was independently read:
`reparse/ef239d60-532d-43d0-8f43-fbb126b5071f/results.json`. All3 exact guard errors,
48-row result's4×4 raw page/editor preservation, target hashes/new files0 and
linkRemovedOnly=true pass. This is early guard-route evidence, not OS read tracing
or proof against adversarial path-swap TOCTOU races.

Focused unclosed items as of this review: generated native notebook full execution
and modified SQL/chart rerun; native optional-result/follow/pinned/orphan semantics;
post-ACK all-owner-release six-compute/storage tail and native changed-schema
explicit acceptance; native Save as target state/export-cancel/error/close-save/
discard completion; large1M/10M/1GiB resource/cancel/cleanup; installed association/
OS route and DPI; final candidate/revision/docs/43-ID closure. Reuse already passed
transaction child-crash/fault/branch tests rather than rerunning unrelated suites.
Final G08 matrix must explicitly distinguish the tested killed synced precommit
writer from unexecuted kills at every flush/replace checkpoint; atomic successful
commit and late-cancel tests provide separate evidence. Overall remains NOT READY.

## Narrow final-build correctness/security review, 14:22 source

Quality independently read `CsvSource::prepare_notebook_profile`, its configurable
source-trait adapter, notebook `load_source` callback wiring, all5 new restore tests,
`dirtySignature.ts`/tests, the SQL bindings merge/capture regression and the shared
NSIS postinstall hook. No product source changes, GUI, build or heavy tests were
performed during this review. No new HIGH/MEDIUM defect was found in these changes.

- CSV restore no longer calls generic page-based full profile validation. Saved
  preserveInvalid/asNull are validated structurally/resolved before returning a
  replacement and converted by the existing read/query path. Fail uses one forward
  CSV reader, validates decoded width, converts only Fail columns and checks Cancel
  each record; progress at1MiB or32768rows gives bounded cancellation points. Its
  bootstrap remains bounded by existing10k records/8MiB inference settings, not a
  full-file read. The original UI Apply path is unchanged. All5 new cases pass in
  `2026-12-06T14-22-29-585Z-phase26-rust-unit.log` (53 focused tests total PASS).
  Large actual restore time/IO/cancel still requires its native retry; unit success
  does not erase the measured old917GiB logical reads/597sCPU failure.
- Dirty signature canonicalizes object key order, ignores derived plotDomain and
  null/full-percent hydration, while preserving authored SQL/axes/options/view/
  title/order/size. semanticDetail is currently a derived range from an explicit
  view, and remains significant without a corresponding authored view. It does not
  mutate the saved/export model. Real native clean-state recheck remains separate.
- SQL capture merges restored per-source alias/mode with available current binding
  state, current state wins, and current source identities filter stale descriptors.
  The adapter test verifies Locate's new source keeps alias/mode while successful
  result A retains old source/schema and editor B stays separate. Native alias-tail
  regression remains assigned to Platform.
- Transaction crash test now uses4 real child checkpoints with phase+PID+partial
  path handshake: before BufWriter flush, after flush/before sync, synced precommit,
  committed after replace. Parent kills exact child without Drop, verifies lock
  behavior/old-or-new complete target and only recorded partial recovery. The latest
  focused53 log includes this expanded test PASS; it supersedes the earlier one-
  checkpoint scope note, not an invented additional4 Rust test count.
- Installer hook only quotes the existing3 CSV/Parquet/dvnb open-command values in
  the same SHCTX and branches on exact formal/acceptance bundle identifiers; config
  ProgID names match the respective branch. Both executable and %1 are quoted. It
  does not expand capabilities or replace extension defaults itself. Actual
  registration/OS association/DPI still not approved/executed at this review point.

## Actual Jupyter and export-fault results accepted at their recorded revision

Quality read `2026-12-06T13-45-59-935Z-phase26-jupyter-integration.log`, its persisted
results, documented command logs and actual pristine/executed/edited notebooks.
Current bundle SHA4204d994ba2be2dd28f9eef8dd05e257c26884ef95c90d49ba34a0b39be6e1a7;
source bundle SHA0d2011a2f8c9617ef3e9433d37ea8531db47c064afa881937790a11c69ceb0f0.
Pristine code cells remain unexecuted; documented execution and each acceptance
copy execute all15 code cells, edited copies all16, with0 notebook error outputs.
Each mode checks6 generated chart recalculations against saved app calculations;
current-results changes6 chart cells, source-rerun changes1 SQL cell (<=7rows) and
6 chart cells, and edited full runs complete. The isolated environment is Python
3.13.13. Documented-command stdout reports24 cells including Markdown.

The actual logs contain a Windows pyzmq Proactor/add_reader compatibility warning
and signaler teardown stderr (`Connection reset by peer10054` / interrupted call
10004); these are retained rather than hidden. Documented process returned success,
all required notebook outputs/counts and edited checks exist with no error outputs.
Final candidate's runner changes and regenerated exports are expected to be
executed again, and may improve cleanup behavior. Do not present prior bundle
hashes as final-source output hashes.

Quality executed only Root's permitted fixed `phase26-export-faults` task during
its prior debugging assignment. Latest7/7 PASS:
`2026-12-06T14-20-38-355Z-phase26-export-faults.log`,
`export-faults/bee57ab1-d6f4-4ad8-8c68-be52841d3324/results.json`.
Real Tauri invoke descriptor is writable=false/configurable=false/no setter;
no descriptor redefinition/security bypass was attempted. Thus3 actual owned
picker Cancel cases plus workspace/hash preservation are observed; writer call
counts cannot be instrumented and are explicitly not claimed. Each of3 conflict
cases uses a real native picker grant, mutates only its UUID-owned valid export
copy, calls the original actual native command and verifies the typed destination
conflict plus exact external SHA preservation. Jupyter's request is built by real
open/commit/capture/six-card compute in a second blank isolated process, so the
preserved UI registry is untouched; all its result/chart/block/document/capture
owners return activeQueries0/queryTempBytes10 to baseline. Each original UI still
shows B,48rows and6ready charts, performs a successful native UI retry at a new
owned path and retains activeQueries4. UI conflict-alert display is not claimed
for the direct-IPC conflict layer. Finally actual Save as and focused Ctrl+S update
only the new active notebook, preserve old seed SHA and executed SQL A, and save
the changed editor text. All owned processes stopped. Earlier failed harness
reports remain preserved: immutable-wrapper and same-process registry replacement
were harness faults, not product data loss or weakened native safety checks.

## Final candidate6 audit — executed evidence and remaining scope

Direct read of the candidate confirms65443840 bytes and SHA256
`1114e177fa9b07e5cc836ef2163de99e47eeceaeccee18360114236285e203d7`.
The existing formal EXE remains SHA256
`176b5037fed2f67f8c518bb66b10988b43f07426fa8a61643cec650b14f3f07e`.
Quality did not rebuild, launch GUI, rerun suites, install or promote artifacts in
this closure-review turn.

Final native contract report `contract/1659d8cf-58fd-4c43-aebd-015192a2794c/results.json`
has9 actual PASS records: typed/profile/view, optional/follow/orphan, current-source
schema/alias versus historical result, release/frozen-compute/storage, and5 native
close decisions. Its last clean-state test failed because the harness required6
lazy cards ready without scrolling; the corrected narrow actual run
`contract/6f340c38-2729-4069-9ba5-d6545bba8ac6/results.json` is PASS after visiting6
cards, with dirtyAfterHydration=false and dirtyAfterSave=false. The previous failed
report is retained. Tail storage returns exactly activeQueries0/queryTempBytes10
and identical managed baseline; registry reads fail after runtime owner release,
while the retained capture still computes6 cards before last release.

Final native UI exports at14:37:50 carry the same saved A/B analysis. Final HTML
SHA `5eefabe5cf6d2039305f490027f94bf222e24cd930dfc5349158d492fc137d4e`
passes actual offline pointer/tooltip/zoom/Shift-pan/reset/full and hostile-text
checks at14:38:07, with0network/errors. Quality actually opened all8 final PNGs
(six cards, whole sheet, literal hostile tooltip), not merely prior49e229… images.
All6 paint and their48/16 counts, dates, SQL A and scope disclosure remain correct.

Final Jupyter native ZIPs:
- current `f7be505a17d62b9d27972181a2ca9cd03c9a471389c957701a297fb628dd1789`;
- rerun `7c5d03c14eeba0fadecd4fbefddee34648145e8e86a5404039bdd03b36285549`.
Actual final reports and notebooks were read. Pristine15 code cells retain null
counts/empty outputs, documented and acceptance copies execute15, edited copies16,
all0 error outputs. Both modes assert6 recalculated chart parity; source mode
edits1SQL and both modes6chart cells. Documented stdout reports24 total cells,
including Markdown; final log and both documented-command logs have no warning or
stderr text. These final hashes supersede earlier candidate4 bundle hashes for
current-source closure without deleting historical results.

Latest browser12/12 (`14-32-06`) and its9 images/9 geometry were independently
examined again. Menu210×252, Save dialog620×463.20(451.20 minimum), unsaved620×166
(154 minimum) fit1440×900,1024×768,800×600 without overlap/unexpected overflow.
The18 files are locally preserved in `ui/browser-final-2026-12-06T14-32-06/`.
Previously reviewed33 additional states remain applicable: later changes alter
model/signature/CSV restoration/bindings, not those surfaces' geometry. Native
clean/alias acceptance supplies behavior evidence for those later changes.

Final1GiB performance report is `scale/native-results.json`, run
`47cb85d3-00b3-42d1-9f28-64acf6ddd5b7` on candidate1114…:
input1073742788B, archive1073745919B; capture441ms,write3814ms,open1866ms;
write Cancel8ms after20974199 bytes, open Cancel11ms after41943040 extracted
bytes, target SHA/current source page and budget preserved. Observed open RSS
increase7827456B(7.46MiB), conservative envelope36818944B(35.11MiB), managed peak
1077691000B(1027.77MiB), CPU1921.875ms; all observed owned process counters complete.
Native process logical IO is measured, not unique physical disk traffic. The
observed open process reads sum to3247525060B, approximately3.02GiB, including
hash/extraction/metadata work. The earlier598818ms/917GiB read failure is retained
in history as a fixed defect; it is not discarded or mislabeled environmental.

The prior `scale/history/7e3a1bff-9003-4253-a89b-486b4dbff89a-failed-original-open.json`
contains independently successful1M/10M typed and1M exports before its separate
CSV restore failure. Reuse is scoped: typed/Parquet snapshot/archive algorithms
were unchanged by the later CSV-profile/dirty-signature/SQL-alias/owned-runner
fixes, and final typed/native/module tests cover their interfaces.1M save411ms,
open94ms;10M save3491ms,open627ms; actual1M HTML5924ms/current ZIP6301ms/rerun ZIP
6421ms. These records have complete observed CPU/IO counters, clean sample errors,
managed storage within cap and conservative archive RSS below256MiB. HTML compute
was recorded separately, not falsely declared archive-only allocation. Decoded
8MiB/32768-row and1MiB IO bounds come from source audit/dictionary/batch guard
units; the harness intentionally has no invented decoded-batch-peak telemetry.

During full43-ID reconciliation, Quality identified3 exact-test gaps rather than
promoting them on source inspection alone. Root assigned test-only work under
existing cfg(test): combined maximum counts/+1,16MiB/4096 and actual NTFS sparse
64GiB/128GiB exact/+1, plus actual real-generator Python-context hostile notebook
with semantic equality/sentinel execution. Those tests are prepared but still
PENDING at this note. Installed registry association/OS double-click and DPI remain
permission-dependent T042 BLOCKED; installer construction/audit alone is not that
PASS. T043 remains contingent on focused test results and final evidence/docs.
No other new correctness/security defect was found in the reviewed scope. The
Phase must remain incomplete until these exact remaining mandatory gates close.

## Exact boundary and Python semantic-context gaps closed

Independent review accepted `2026-12-06T14-52-36-903Z-phase26-boundary.log`:5 tests
PASS,0failed/ignored,563filtered,0.42s execution after3m40 compile. The combined
valid maximum graph and each of7 independent +1 changes verify runtime/history
counts with meaningful references.16MiB legal JSON including whitespace is accepted
and byte+1 rejected.4096 structurally valid entry headers pass preflight and reach
the expected unreferenced-payload rejection;4097 is rejected by entry-count guard,
so the test never accepts an invalid extra-payload archive. Actual NTFS sparse
ZIP64 files cover exact64GiB entry and128GiB total (including manifest) and respective
+1. Sparse enablement and<=1MiB physical allocation are asserted before/after
logical growth, no allocation fallback exists. Exact cases structurally open but
zero extraction allowance rejects before output/payload IO; fake payload CRC/hash
are intentionally not claimed verified. Owned temp paths disappear on close.
The focused test-only Clippy follow-up passed; production modules were unchanged.

The real Rust generator emits a valid unexecuted notebook ZIP with Python-looking
SQL metadata/chart titles/source label/path/point label/actual typed Parquet data
containing `');__import__('pathlib').Path('DVNB_INJECTION_SENTINEL')...` and Unicode
U+2028/U+2029. The actual first Python run (`14-57-08`) preserved all raw contexts
and sentinel safety, but its Plotly-title expectation incorrectly required the
unescaped input in Plotly's display field. Source review confirms existing
`python_analysis.py:1044` intentionally calls `html.escape(card.title)` before
Plotly receives markup-capable display text.

Root corrected ONLY that display-field expectation to `html.escape(HOSTILE)`.
This is a semantically correct escaping expectation, not a lower privacy/data
criterion: workspace title, SQL, source/path, point labels and typed data continue
to require exact original string equality, while the display field must contain
exactly its reversible HTML-escaped representation. Python code is never executed
from that string. No product behavior was changed to make the test pass.

Independent review accepted actual retry
`2026-12-06T14-57-32-527Z-phase26-python-hostile.log` and persisted result under
`hostile-generated/1796568993285010300/executed-1796569052806619400/`:
8 code cells executed in a fresh owned kernel,7 semantic contexts pass, sentinel
absent, documented command exit0/stderr0. The earlier failed run remains retained.
T018/T025/T038 are therefore closed, with no extra GUI/build/suite rerun by Quality.

Remaining mandatory scope is now T042 installed OS association/actual OS route/DPI,
and the separately built normal-application-ID candidate smoke plus T043 final
release evidence/document reconciliation. Acceptance EXE1114… and formal176B…
remain unchanged. Local NSIS build/audit, test completion and ordinary candidate
validation do not authorize installation/registry/display modification or formal
artifact promotion. Overall remains NOT READY until those remaining gates close.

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
