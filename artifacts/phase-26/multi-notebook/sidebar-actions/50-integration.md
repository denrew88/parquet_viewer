# Notebook row actions and chart card shell selection — integration

Bounded user-requested Phase26 follow-up. Preimplementation00-scope and Quality
WA01–12 plan approved before GO. Root owns ChartCard/common docs/checks/native;
UI owner owns Notebook product/units; Quality owns new E2E and independent review.
No Rust/DTO/persisted format/dependency/security/IO changes. Preserve prior dirty
work, formal176B5037 and all older candidates/retained user windows.

## Implementation

- Notebook row context pointer and ContextMenu/ShiftF10 activate that owner and
  reuse its exact6actions. Menu point is frontend-only, clamped in viewport.
  Visible row tabs anchor context menus even in40px rail; ⋯ keeps its own anchor.
  Shared menuAnchor guard rejects disconnected/disabled/hidden/inert/inactive
  owners and hidden rail options/Close. Layout transition/scroll/removal dismiss
  stale menus. No delayed focus observers or timers were introduced.
- Expanded row Close notebook button calls existing closeTab/unsaved guard and
  follows operationBusy??busy. Modal Cancel returns the original Close button;
  context Cancel/Escape returns visible row tab; options returns its own button.
- ChartCard previously excluded its entire plot frame from generic selection,
  including empty placeholder and noninteractive zoom hints. It now excludes
  actual plot/zoom surfaces and interactive controls, selecting/focusing shell,
  header/source support/footer/frame/placeholder/hint space once. Explicit title
  and Edit actions keep their own callbacks; zoom/image/drag/resize do not add
  generic selection. Workspace unit proves body selection→Delete affects only
  that card, without starting calculation for an unconfigured chart.

## Related convergence

- ChartCard3tests PASS06:14:31. New Workspace test initially omitted active=true;
  correction only fixes fixture visibility, all12Workspace tests PASS06:15:17.
- Full related147tests/20files PASS06:17:11. Static first found a test-only
  Testing Library unsupported exact option; removed it (string name is exact by
  default), final format/lint/app+node+E2E types PASS06:17:56.
- Initial new browser15:9PASS/6FAIL06:19:39. Independent classification:
  3directCloseCancel tests mistakenly expected context-row focus instead of the
  clicked Close button; 3empty-chart tests clicked placeholder center beneath
  its real status overlay. Tests now require actual Close focus, hit-test a real
  uncovered8,8placeholder point and separately click visible noninteractive
  notice. Selection/focus/Delete/context/owner/count assertions remain; no force
  clicks, sleeps, timeout changes or product workaround.
- Whole frontend1142/73files PASS06:23:32,95.73s, run without heavy competitors.
- Corrected failed6 plus previous modal9 browser preflight15/15PASS06:25:43,
  all3viewports. Other9new scenarios already passed. Quality opened all16actual
  screenshots (5wide/5compact/6minimum), including pointer/rail/last-row menu,
  directClose guard, shell selection and own controls; no visual/source blocker.

## Whole regression and native finding

Whole444browser06:27:27PASS:438 applicable/6scoped exclusions,23min. Final
static format/lint/app+node+E2E types06:37:57PASS. First actions build PASS,
Vite12.53s/Rust8m58s, normal ID/version0.26.0, target:
`src-tauri/target/release/candidates/phase-26-workspace-actions/data-viewer.exe`.
SHA91679c99751e79f8ec45e954066e7b0b45040ab9d08ec4f11a23f82295b46e55.

Actual native7a84dd62... passed CtrlS Cancel, two owned native Open pickers,
expanded inactive-row context6actions and clean direct Close. Rail context then
disappeared. Repeated identical-binary probe edc1be30... proved a real lifecycle
bug, not a browser-test waiver: menuA added5151.8ms; hidden oldB virtual-grid
owner2476157d... emits scroll5232.8/5233.3 while selectedA b270a1d5.../visible
anchor/stable rail/menu1; menu removed5236.7 and focusBODY. Existing global
capture-scroll handler closed for every scroll, including retained analysis.
Both failed owned processes were safely stopped; earlier user windows unchanged.

Product edits were held until whole444 completed, avoiding mixed-source evidence.
Minimal correction closes for viewport/ownerDocument or anchor ancestors only;
unrelated analysis/menu scrolling keeps the menu. Owner/layout/removal guards
remain. Unit diagnostic06:59:52 additionally showed Vitest's event target is a
Window instance but not identical to its global WindowProxy/defaultView. A
semantic Window check preserves actual viewport dismissal across that boundary;
Document/list branches already passed. All temporary diagnostic logs removed.

Controls25/25PASS07:00:50; prior1142frontend whole run plus this new regression
cover1143 unique tests. New deterministic WA04 browser3/3PASS07:01:22: hiddenB,
activeA and popup scroll preserve A's6actions/focus; anchor-list/window/Document
scroll close. Native journal is real evidence; synthetic classification tests
are explicitly not used to substitute for corrective native acceptance. Q
opened all3 new PNGs and minimum JSON; no source/visual blocker.

Final format/lint/app+node+E2E types07:01:22PASS. Source frozen, all other
affected T-P26 browser tests07:02:06PASS:79applicable/2N/A,4.5min. Together with
the new3case regression and whole444baseline, all441 applicable cases are
covered without repeating the whole suite; four legacy exclusions and two
nonminimum list-scroll instances remain explicit. Corrective build07:02:06
PASS: Vite13.02s/Rust7m04s. New target:
`src-tauri/target/release/candidates/phase-26-workspace-actions-fixed/data-viewer.exe`.
Actual --actions-fixed07:09:39PASS, report
`native/9600d42f-50aa-4d72-8674-70ba2e360967/results.json`,6check groups/6PNGs.
It uses9573 with its own profile/process and bounded event journal, removed
before retaining the successful window. The same oldB virtual-grid scroll
actually recurred4543.0/4543.3ms (ownera306da97...), while selectedA87ff229c...
kept menu1/focusmenuitem. Subsequent Escape/ShiftF10 returns the visible rail tab.
Thus the original native cause is reproduced and corrected, not hidden by a wait.

Real owned Open2/Save1, inactive row context6actions, clean initial direct Close,
dirty B direct Close→Cancel/exact draft/both books, CtrlS optionsCancel and
HTML Escape, resize/fold/clean state and sidebar Delete safety pass. Real chart
hint/footer selection focuses its article; context Duplicate creates one
temporary clone, shell→Delete removes only that clone and preserves exact
original3IDs. Restoring original selection returns the book to clean state.
Original readable preview hashes match before/after; no original file is saved.

Final format/lint/app+node+E2E types07:09:39PASS. Candidate normal ID/version0.26.0,
65,748,992bytes, SHA256
`b05abefb4c7d247c0ddd305a37336a412e8f118cf3b6e952f3d8fe9c52965d5b`.
Retained owned PID20700/birth639324293804398849 on9573 is ready for user review.
Final read-only hashes confirm formal176B5037, previous sidebar2D74AB1F and first
actions91679C99 unchanged.12132/9571,22364/9570 and earlier windows are preserved.
No further source changes, extra tests or rebuilds are required absent a final
independent review finding.

## Acceptance

Quality opened all6 final native images and reviewed the actual report/journal,
final browser images, scoped source and unit/static/full-plus-affected evidence.
WA01–12 is PASS in90-review.md. Root accepts this bounded follow-up: both user
requests are implemented, independently verified and available in the retained
candidate window. WholePhase26/manual/installed/DPI/promotion remain separate;
no formal executable/artifacts or Git history/index were changed.

Rust577PASS/19existing ignored and type/security/math/export/storage proofs are
reused because those modules are unchanged. This bounded scope does not close
wholePhase26/manualOSdrop/installedassociation/additionalDPI/formalpromotion.
No formal executable/artifacts, Git index/history or user data are replaced.
