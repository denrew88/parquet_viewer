# Global left Notebook navigator — integration

2026-12-09. Bounded, user-approved UI replacement inside the still-in-progress
Phase26. Draft only; no formal artifact or executable replacement is authorized.

## Implementation

The global left NotebookSidebar replaces the36px top Notebook bar. New/Open
are direct actions, retained runtimes appear in a vertical list and each row's
six-item popup is routed through that runtime's existing Controls handle. An
inactive row is activated before its menu opens. Existing keyed owners, save
transactions, sources, exported data and process-wide limits are unchanged.

Panel220px plus separate5px splitter, adjustable160–320, rail40. At≤1100px the
initial rail expands as an overlay. Ordinary selection folds that overlay;
options and modalCancel retain it. Width/fold are host-session UI, outside
saved analysis. The fixed body popup closes on switch/fold/scroll/detached
anchor. Escape/Cancel restores connected focus. Sidebar plain navigation and
Delete/Backspace cannot change a grid selection or delete a chart. Global
Ctrl+S/Ctrl+Shift+W and Data Ctrl+W retain their contracts.

UI owns App/NotebookHost/Controls/Sidebar/layout and their unit tests. Quality
owns SB01–12, new sidebar E2E and narrowly superseded helpers in three previous
Notebook specs. Root alone runs checks/build/native and owns contracts/docs.
Other user/worker edits and previous candidates/windows/fixture copies remain.

## Development findings and corrections

- Root caught sidebar popup z-index above modals and Ctrl+S leaving it visible.
  Popup now stays below modals; shortcut/close paths dismiss it and retain the
  row opener for Cancel. New unit/browser assertions cover this behavior.
- Initial affected75-case browser run:59PASS/2N/A/14FAIL. Independent Quality
  classification:10 exact16px typography failures,2 genuinely enabled options
  during busy save,2 narrow diagnostics clicks blocked by the intended scrim.
  Product now explicitly uses12px/16px and disables only busy row options;
  imperative open already rejects busy. A focused Host unit preserves global
  New/Open and selection, verifies no busy callback and re-enabled owner routing.
  The two tests now explicitly fold the overlay before main diagnostics clicks.
  No force clicks, relaxed typography/busy/owner/data/geometry criteria or longer
  timeouts were introduced.

## Evidence

- Related units193/17files PASS:04:20:26 log. Full static PASS04:23:45.
- New sidebar browser10PASS/2N/A:04:23:45. Quality opened all16 actual PNGs
  across1440×900,1024×768,800×600; no visual blocker. Measured panel220,
  wide main x225/width1215; narrow rail/main x40 widths984/760. Popup items
  hit-test. Minimum actual scroll at13empty books:504>464; not a64large-book claim.
- Repaired-source formatter PASS04:35:51; full static PASS04:35:59.
- Whole frontend04:35:20:1129PASS/1new-test ambiguous locator FAIL,70files/1130.
  The test alone was corrected to scope New/Open to the global sidebar (mock
  runtime has same-named controls). Failed Host file10/10PASS04:39:24; all1130
  unique tests are covered by the whole run plus this focused retry. No app
  code changed. Final formatter04:53:50 changed only that test's line wrapping;
  product/E2E were unchanged. Final post-test static04:53:59PASS (format,
  zero-warning ESLint, app/node/E2E TypeScript).
- Separate candidate build PASS04:37:49, Vite17.70s/Rust15m13s, normal product
  ID/version0.26.0, no native source sync changes. Existing chunk-size advisory
  remains visible; no warning suppression or dependency change was introduced.
- Actual Tauri04:55:30PASS:
  `native/862ed3e0-52f9-4a52-babf-03f404f2a187/results.json`. Real Open2 and
  SaveAsA native dialogs; inactive A owner preserved/B original hash unchanged;
  B dirty Close→Cancel preserves both books and exact draft; restore clean state,
  Delete does not delete any of3cards, Up/Down target the correct row and Escape
  returns connected options focus.220/160/320/reset/fold40 preserve clean state.
  Actual viewport1180×760, panel220, main x225/width955, toolbar top0. Four actual
  PNGs retained for independent review. Process22364/ticks639324213307457702 on
  debug-validation port9570 is retained for the user; older windows untouched.
- First native attempt86c08a27... was harness-only FAIL: reused launch helper
  waited for removed top Notebook button. The helper now permits explicit ready
  button name; default remains Notebook for older candidate probes, sidebar
  expects New notebook. Both scripts passed syntax04:55:26; retry above passed.
  No app code/binary change or rebuild was required. Failed owned process was
  safely stopped by the existing PID/birth/path-verified cleanup.
- Whole429 browser cases04:37:49 finished411PASS/12FAIL/6scoped skips,26.5min.
  Root's tail-only progress observations initially missed earlier failures;
  the full log and independent classification correct that observation.
  Nine failures across3viewports are real Cancel/Escape opener-focus failures:
  aggregate status.busy includes all modals, so Host disabled the external
  opener before synchronous modal focus restoration. Two minimum Source Data
  tests show final filename right809.578125>viewport801 because the40px rail
  reduces analysis width. These product failures block final acceptance.
- Approved repair: frontend-only optional operationBusy distinguishes actual
  work/menu disabling from existing aggregate busy (which keeps its semantics).
  No deferred focus observer; restore only connected/visible selected-owner row
  outside a folded rail. Source filename buttons may shrink to64px, preserve
  ellipsis/title/max190 and existing many-file horizontal scrolling. No grid,
  query engine, persisted DTO or vertical budget change.
- The remaining completion failure reproduced in an unchanged isolated3project
  run05:04:37 (wideFAIL/compact+minimumPASS), disproving a Cargo-only cause.
  Quality traced it to a visible but disabled previous completion popup:
  at5173ms selected orders already exists, Ctrl+Space5190 marks popup disabled,
  generic visibility5195–5200 passes, Enter5206 still sees disabled completion.
  Existing app deliberately rejects disabled completion; interactionDelay=0.
  Test now must wait for non-disabled popup and exact selected orders label;
  Enter and exact resulting SQL assertions remain unchanged, with no timeouts
  or app SQL editor changes. Trace/context/image are preserved under
  `completion-diagnostic-050437/`.
- Repairs frozen05:07:49. Related197 units05:07:55:192PASS/5FAIL; four App
  tests exceeded unchanged5s budgets, while the new hosted held-write test
  inspected the DOM before Controls→Host passive status propagation completed.
  Its disabled assertion now waits for the exact DOM state, and finally releases
  the held operation. New hosted2/2PASS05:12:32. All three modal return paths,
  imperative refusal, actual write disabling and stale owner/fold checks pass.
  Final format/lint/app+node+E2E types05:07:55PASS.
- App timeout investigation: isolated4tests05:10:55 gave2PASS/2timeouts, then
  stage-instrumented two05:14:26 showed IDs complete4612ms and CSV gating reach
  cancellation4678ms before final Filter check. No functional assertion failed.
  Expensive broad role queries were scoped to the active runtime/toolbar/Query
  tools/header/preparation banner. All backend counts, distinct IDs, global
  absence, selection/inert/focus and intentional hidden-grid assertions remain;
  final Filter is re-queried from the live restored header. No timeout/polling
  change. Quality independently reviewed these two test-only changes. Final
  solo2/2PASS05:29:46: native IDs2308ms/CSV gating1279ms, within unchanged5s
  budgets. Timing instrumentation was removed. All197 unique related tests are
  covered by the related run and focused retries; the previous whole1130
  frontend baseline is reused for unaffected modules.
- Critical failed/affected browser18/18PASS05:12:59,1.3min: three modal focus
  paths, source header geometry/failure preservation and completion readiness,
  each at all3viewports. Quality opened final row-menu PNGs all3; no blocker.
  Broader affected69 cases05:16:18:67PASS/2N/A,4.9min, no failures. These exclude
  the18already rechecked and cover other Notebook flows, saved-path races,
  toolbar stability, sidebar3surface/scroll/key geometry, SQL navigation, full
  original-source browsing and large SQL selections. Whole-suite411PASS plus
  all12corrected cases (within critical18) and this affected regression complete
  the browser gate without repeating the whole429. Six whole-suite skips are
  four existing exclusions and two intentionally nonminimum list-scroll cases.
- Final format/lint/app+node+E2E types05:30:00PASS after test-only optimization.
  Formatter05:29:44 changed only App.test.tsx line wrapping; product/E2E assets
  remained unchanged, so no rebuild was required for test cleanup.
- Final native05:32:01PASS with5 check groups and4 actual PNGs:
  `native/d5e6b4c5-b22d-4487-be32-4f3c90023a41/results.json`. Real menu-open
  CtrlS→optionsCancel, A SaveAs→HTML Escape, and B dirty Close→Cancel all restore
  the correct connected row. Exact A owner, B draft/bothbooks/3cards, keyboard
  navigation,220/160/320/reset/fold40/clean state and preview hashes are verified.
  Native Open2/Save1 used process-owned native pickers. Actual1180×760 panel220,
  main x225/width955/toolbar top0; no browser mock substitutes for this proof.
- First final-native attempt74d4322f... failed the harness's stale open-complete
  wait after passing native CtrlS Cancel: it accepted A's old success notice
  while B was still being installed. Quality independently confirmed it. The
  harness now waits for each exact requested tab, its aria-controls runtime,
  that runtime's success/busy=false and exact active owner before proceeding.
  Syntax05:32:00PASS and retry above passed with the identical EXE. No sleeps,
  force clicks, weaker ownership checks, product changes or extra rebuild.

Previous Rust577PASS/19existing ignored and typed/security/export/native ownership
proofs are reused: this scope does not change Rust, DTO, storage or chart math.
WholePhase26 OS-drop, installed association, additional WindowsDPI and formal
promotion are separate remaining gates; none is inferred from browser mocks.

First candidate (historical, before final focus correction):
`src-tauri/target/release/candidates/phase-26-notebook-sidebar/data-viewer.exe`.
Candidate SHA256:
`0da8dea51d41c70fe966df58e9ee86396a585066c2dc48e5278c50b7a00df855`.
Final read-only file hashes confirm formal176B5037, humanD3D3E793,
multi97627C7B, tabs2C5FB08C and UI5473DAE0 are unchanged. Native harness verifies
both readable preview file hashes before/after; original hostile fixtures and
live previews are preserved. No Git index/history or formal records were changed.

Final-source build05:16:18PASS, Vite26.03s/Rust12m25s, target
`src-tauri/target/release/candidates/phase-26-notebook-sidebar-final/data-viewer.exe`.
Normal ID/version0.26.0,65,748,480bytes, SHA256
`2d74ab1f69e2a401d820b685ba9fdbc4d92601e5bafa4419be3a1a6eca87cbad`.
Its own native proof uses9571, retained PID12132/birth639324235219155238, preserving
the first sidebar22364/9570 and earlier live windows. Final formal176B5037 and
first-sidebar0DA8DEA5 file hashes are unchanged. No formal promotion is performed.

## Acceptance

Quality independently reviewed all4 final native PNGs/report, final16 browser
images and strict minimum-row evidence, static checks and focused unit retries.
`90-review.md` records SB01–12PASS. Root accepts this bounded sidebar follow-up;
no required sidebar work remains. WholePhase26 and its separate manual/installed/
DPI/promotion gates remain in progress. The retained final candidate is ready
for user review; no existing formal executable or records were replaced.
