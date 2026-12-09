# Friendly explanations and zero-notebook lifecycle — integration

Status: implementation frozen; final browser/native/image gates running. This is
a bounded Phase26 follow-up, not whole-Phase completion or executable promotion.

## Changes

- Save/restore/source/relink and saved-column review explain consequences and next actions in English. Required blocks/pinned data, optional last SQL results, editor drafts versus the SQL that produced a result, included originals and external paths remain distinct.
- HTML explains offline included-data interaction, sampled/summary limits, captured zoom detail and that initial zoom does not remove outside-range overview data. Exported HTML has the same explanation plus mouse instructions.
- Jupyter explains editable Python setup, current tables versus complete necessary originals, saved blocks/pins, Plotly/statistical differences and no restored app zoom. The inapplicable HTML Initial view control is hidden for Jupyter. Data scopes/calculations/export formats are unchanged.
- Fresh start and final close contain no runtime or implicit Untitled notebook. Welcome supports explicit New/Open/Open file and existing native data/notebook routes. Picker Cancel leaves zero; typed errors offer Try again; already-opened picker responses are handed to one owner once, with late/unconsumed leases released.
- Names use the smallest unused exact open display name `Untitled N`, with synchronous reservation and fresh IDs; saved `Untitled N.dvnb` is distinct. Dirty guards, active/inactive isolation and aggregate window-close validation remain.
- Welcome drop highlight clears on leave/drop/Escape. Existing backend handles all supported formats; no new extension allowlist restricts HDF5 or future registered formats.

## Verification so far

- Controls25 and SQL workspace19 related tests PASS before full convergence.
- Host19 PASS; new coverage includes true zero, no phantom keyboard operations, picker cancellation/retry, response handoff, late lease cleanup, gaps/rapid naming, failed open and supported-format routing.
- Full frontend `2026-12-09T12-48-33-853Z-phase26-multi-frontend-test.log`: 73files/1151tests;1150PASS/1unchanged Settings initial-focus timing failure. The same unmodified Settings50tests passed alone in `2026-12-09T12-50-50-003Z-frontend-test.log`.1151 unique tests validated across these executions; do not report the original whole run as all-green. App70 and all Notebook tests pass. Criteria/timeouts were not relaxed.
- Format/lint/app+node+E2E types PASS12:51:49. Native harness syntax PASS12:54:37.
- New three-viewport browser preflight15uniquePASS:12:51:25 first5PASS/10false-geometryFAIL,12:54:19 corrected10PASS. The new oracle initially treated the intentional external5px sidebar separator as overflowing content. It now separately checks exact sidebar/separator/analysis geometry and actual content widths, retaining strict dialog/welcome bounds.
- The initial filename passed to the title-grep wrapper12:51:10 selected no tests; retry used the actual `T-P26-FU` titles. No coverage claim for the zero-test invocation.
- Whole browser12:55:14 running. Actual release/native/offline proof and independent images pending.

## Records authorization

On2026-12-09 the user explicitly requested formal Phase26 artifacts. Root curated
29existing planning/integration/review documents plus a new index into
`artifacts/phase-26`, preserving historical failures and raw `.tmp` evidence.
Development-plan links now point to the formal records. Screenshots/intermediate
JSON remain excluded; no Git index/history or existing executable was replaced.
This follow-up's final reviewed summary will be included there as well.

## Final candidate and native continuation

One frozen production frontend/native build12:58:17PASS; release compilation7m18s.
Native runtime sync updated0common Rust modules. No Rust/source math/format/storage
change requires repeating the existing577PASS/19oldignored Rust proof here.

- Candidate: `src-tauri/target/release/candidates/phase-26-notebook-friendly/data-viewer.exe`, normal app ID, version0.26.0,65,751,552bytes.
- SHA256: `867ce983448a2999f21cd3c49d283468c37a9884ead745dd04aee534cd0d83bc`.
- First native report `native/a41832e2-3c8f-492e-9e7c-b449b3d36525/results.json`: first3groups PASS — actual fresh zero, idle shortcuts, native notebook Cancel/invalid Open rollback, last clean close, fresh Untitled1 owners, dirty exact SQL Cancel/Discard, actual localized Windows data picker cancellation and3-row open. Then a new harness locator matched all3retained SQL tabs rather than the visible result banner; strict failure preserved.
- Corrected only the harness to scope `:visible`, preserving count/provenance criteria. `phase26-friendly-native-analysis` resumed the failed/later groups with identical executable hash and explicit references to the3passed groups. `native/ca5a4412-f210-439d-b428-8817ad35b23c/results.json` has5additional PASS groups: real resultA/editedB and48-row SQL result native4-row page; actual Save as picker/archiveA/B+block verification; actual HTML and two Jupyter ZIP pickers/disclosures,6chart kinds and unexecuted cell structure.
- Offline launch then exposed a harness environment error: missing default Chromium cache. No install or product change; fixed task env points to the existing `.tmp/playwright-browsers` used by E2E. `phase26-friendly-native-finish` resumes only offline+restart, validating identical EXE and prior saved/export file hashes.
- Final `native/fbcc2c44-8740-4290-9535-1538e4f7004e/results.json` PASS13:10:18. Actual file-backed offline HTML renders6kinds, count/full/reset controls and a real scatter hover, with network0/errors0. A completely fresh native process opens the saved notebook from startup args, restoring exact draftB/resultA, clean state and original source/block data. Supplied preview/original hashes remain unchanged.
- Final candidate process14288/birth639324510204490041 onCDP9574 is retained for user review. Prior user windows and formal/older candidate binaries are preserved.

Native reports explicitly link passed partial runs rather than calling their failed
overall attempts PASS. No native bridge wrapping or unsupported pending-IPC0 claim
is used. Prior real Jupyter kernel/math/type/security proofs are reused because the
generator is unchanged; these new ZIP structure checks are not a new kernel run.
Whole browser final gates and final independent review remain pending.

## Whole-browser finding and required modal repair

Whole browser12:55:14 completed462cases in25.3m:448PASS/8FAIL/6existing skips.
Six failures were two legacy Settings-before-workspace setups across3projects;
explicit New preconditions were corrected without changing assertions. One
compact identifier-completion test clicked an old disabled CodeMirror popup;
the trace shows disabled cleared only after the click. The helper now waits for
an enabled popup/desired selected option, retaining exact SQL/Undo/no-backend-call
criteria with no sleeps or timeout increase.

The eighth failure is a **real regression introduced by the longer copy**:
unchanged minimum SB02's initial Save-button center hit-test was false. The
initial visual review accepted vertical scroll reachability but missed this
stronger existing criterion. No scroll-before-test waiver or criterion relaxation
was applied. The867ce983 candidate above is now superseded; its retained window
is preserved rather than overwritten.

- Repair: NotebookModal separates fixed title, `.notebook-modal-body` scrollport
  and persistent supplied footer in `.notebook-modal-actions`. No sticky overlay;
  focus trap, callbacks, disabled-control skipping and connected opener return remain.
- Notebook142tests/18files PASS13:23:43, including1new long-body/footer/focus unit;
 1152 unique frontend tests have current full-plus-affected evidence.
- Strengthened FU+originalSB preflight18/18PASS13:24:13. All dialog buttons are
  initially visible and center-hit-testable before any scrolling. Real body wheel
  reaches the last paragraph/columns, title/footer rectangles stay identical,
  and body returns to0before each actual initial screenshot.
- Quality independently reopened18images and12modal geometry records. Minimum
  Save/HTML/Jupyter buttons are y530.5..566, body y73..517.5; scroll max104/208/384
  respectively. No overlap/hidden actions; old SB's exact criterion now passes.
- Format/lint/app+node+E2E types PASS13:24:55. Native syntax PASS13:25:21.
- Final affected browser run13:25:45 includes all T-P26 cases plus Settings and
  affected completion cases. The full462suite is not repeated for a scoped
  NotebookModal repair. New separate friendly-final candidate build13:26:01 and
  fresh actual native/offline proof are pending; no previous-SHA native PASS is
  reused as evidence for the new executable.

## Final verification — repaired candidate

Times in this record refer to UTC log filenames; all runs took place on2026-12-09KST.

- Affected browser13:25:45:117cases,115PASS/2existing nonminimum scroll N/A skips,
 5.9minutes. This covers all T-P26 cases and the6Settings/12completion cases.
  All8earlier whole-run failures are resolved; full-plus-affected union is456
  unique applicable PASS and6existing skips, not a relabeled green whole run.
- Related notebook142tests include the one added modal regression unit; with the
  prior full/failed-range tests this is1152unique frontend tests validated.
- Final format/lint/app+node+E2E types13:24:55PASS. Native harness syntax13:25:21PASS.
- Frozen corrected build13:26:01PASS (release6m54s). No backend module updated.
- Final candidate: `src-tauri/target/release/candidates/phase-26-notebook-friendly-final/data-viewer.exe`.
  Normal app ID, version0.26.0,65,751,552bytes, SHA256
  `76ba75700ecbb93d52d064304baf874befd4b9e7a50a1bb7049d1f4cf9649967`.
- Actual native13:33:21 one complete fresh run PASS:
  `native/3ff60fb7-cdde-4c2a-ac8d-8eee507c24c7/results.json`,9PASSgroups,9success
  PNGs and4native modal geometry records. Every action button is initially
  inside the viewport with a true center hit, and title/body/footer are separate.
  No earlier binary's PASS is reused for this new SHA.
- Fresh native zero/shortcuts, Cancel/invalid Open rollback, last clean close,
  same Untitled1 with fresh owner, dirty exact SQL Cancel/Discard, actual localized
  native data picker Cancel/open3rows, notebook Open, successfulSQLA/48rowresult
  with native4rowpage and unexecuted editorB, real Save as and block/SQL/archive
  verification, actual HTML and both Jupyter ZIP pickers all PASS.
- Actual exported HTML offline renders6kinds, real scatter tooltip, count/full/
  reset actions,0network attempts and0errors. The generated notebooks remain
  unexecuted and contain6kinds; existing real kernel/math/type proofs are reused
  because the generator was not changed, not claimed as a new kernel run.
- Completely stopped/restarted native process opens the new `.dvnb` via startup
  args, restores exact editorB and savedA/clean state. Original preview/source
  hashes remain unchanged. User review process6880/birth639324524239862934 on9575
  is retained; all previous user/candidate windows remain.
- Final read-only hashes confirm formal176B5037..., previousB05ABEFB... and
  initial friendly867CE983... unchanged. No formal executable replacement,
  Git index/history change, user-data cleanup or new dependency/permission.

Quality independently opened all9 new success images, read the4native modal
geometries and final report, and marked FU01–12 PASS in90-review.md. Root accepts
the bounded request as complete. Whole Phase26's real OS-drop/manual-installed-
association/DPI requirements remain separate. Formal Markdown records have user
authorization; the final integration/review is incorporated into
`artifacts/phase-26`. Existing formal EXE, prior candidates/windows and user data
remain unchanged. No additional tests, rebuilds or cleanup are required for this
completed scope without a new finding/request.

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
