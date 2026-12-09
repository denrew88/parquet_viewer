# Notebook row actions / chart shell selection — quality plan

Execution mode: test design, bounded Phase26 follow-up. Input is Root's locked
`00-scope.md`; this plan precedes implementation GO. Previous sidebar SB01–12
and data/type/security/export/native proofs remain reusable. No product edits,
commands, formatters, builds, GUI or approval requests are performed by Quality.

Quality owns this plan/review and new `e2e/phase26-workspace-actions.spec.ts`.
Notebook UI owner owns row/menu/focus implementation and units; Root owns chart
implementation/units, common docs, fixed checks/build/native. Other workers'
and users' changes, source fixtures, candidates and retained windows are preserved.

Locked selectors: direct expanded Close is `Close notebook {name}`; options is
unchanged. Pointer/keyboard context actions use the visible role=tab anchor in
expanded rows and rail. Escape/Cancel returns that tab. Options-button menus keep
their own connected opener; direct Close Cancel returns its own Close button.
The actual plot/zoom surface and controls are excluded
from generic shell selection; noninteractive toolbar hints/blank placeholders are
included. Existing explicit title/Edit actions retain their own one callback.

| ID | Completion condition / exact expected result | Layer / fixture / owner |
| --- | --- | --- |
| T-P26-WA01 | Right-click inactive row A selects only A and opens exactly the same six existing actions as its options button. Prevent native browser context menu. Save/close/export callbacks retain A even if B becomes active later; no extra capture/write. | UI unit owner/closure tests; Q two distinct dirty drafts and held-save browser probe; Root actual native |
| T-P26-WA02 | Expanded row has explicit accessible direct Close. Clean target closes once; dirty inactive target activates its own guard. Cancel preserves both drafts/path/dirty state and returns valid target focus. Discard removes only that target; close-last creates usable empty workspace. | UI close/last/path units + Q A/B direct-close browser; existing aggregate-close/path/resource proofs reused |
| T-P26-WA03 | Folded40px rail's visible row supports pointer context menu and ContextMenu/Shift+F10 keyboard activation, despite hidden options/close. Escape/Cancel returns connected visible row, never hidden options or inactive book. CtrlS/CtrlShiftW/DataCtrlW unchanged. | UI keyboard/anchor units; Q rail/right-click/keyboard at narrow sizes and explicit fold at wide; Root native |
| T-P26-WA04 | Pointer popup anchors near requested coordinates, clamps every item inside viewport, remains hit-testable over overlay/list. Scroll/switch/fold/removal dismisses stale menu; no detached callback or stolen focus. | UI deterministic lifecycle/clamp units; Q lower/right-edge context and list/overlay geometry; no force clicks |
| T-P26-WA05 | Active operation disables direct close/options, context reentry cannot bypass existing busy guards. Dialog Cancel opener stays enabled as established operationBusy contract. A pending save, B navigation and late callbacks cannot change owners/paths or retire B. | UI held-operation/reentry units; Q existing async A/B probes + focused new direct-close/context assertions; no added backend state |
| T-P26-WA06 | Click noninteractive blank header/title-support space, body padding/border, footer, empty placeholder/frame and noninteractive zoom hint/toolbar blank selects that card exactly once and focuses its article. Click a different card changes only selected card. | Root ChartCard pure DOM callback-count unit cases; Q two ready uniquely named charts with `data-selected` and article focus |
| T-P26-WA07 | Actual plot canvas/SVG/zoom surface, zoom buttons, image/export controls, interactive fields, drag and resize handles keep existing behavior. Generic shell handler adds no selection/drag/zoom callbacks; title's own onSelect fires once, Edit's own onEdit selects/opens settings. | Root unit exclusion matrix/counts; Q actual plot zoom/reset plus settings/export and resize/reorder regression, no synthetic plot PASS |
| T-P26-WA08 | After shell click, Delete and chart context actions apply only selected card in active Notebook/sheet. Sidebar context/navigation/Delete does not delete a card. Chart right-click targets its own card and preserves unrelated source/result state. | Root ChartWorkspace unit; Q shell→Delete and shell→context Remove with other card/book intact; reuse existing chart/menu tests |
| T-P26-WA09 |1440×900,1024×768,800×600 maintain sidebar panel/rail/overlay widths, readable row text/dirty state/close target and unclipped popup. DataSQLCharts controls stay fixed at fixed host state; original strict SQL first row+18px and page overflow assertions remain. | Q interactions/DOM bounds/hit-tests + actual screenshots opened as images; existing strict layout/navigation suites unchanged |
| T-P26-WA10 | Changes are UI-only: no persisted field, native DTO/security/runtime dependency/data/chart computation change. Existing process-wide caps, source ownership, selection precision and cache bounds remain. | Root/Q narrow source/diff review; reuse accepted Rust/data/export proofs; no unsupported new performance claim |
| T-P26-WA11 | New separate candidate demonstrates real row right-click, direct Close→Cancel, visible connected focus, and ready-chart shell selection/Delete/context safety with actual source data. Original/preview hashes unchanged; no older process or artifact replaced. | Root owned real Tauri/pickers, report+screenshots; Q independent actual-image/report review; mocks cannot substitute |
| T-P26-WA12 | Final related units/static, one applicable whole frontend/browser after convergence,3viewport actual image review and real final native PASS; all scoped defects fixed and failed/affected retries documented. | Root fixed entrypoint and separate build; Q final WA01–12 trace table; no wholePhase26 completion/formal promotion |

## Fixtures and independent browser scenarios

Reuse browser sql22 fixtures and the real clean preview A/B files. Browser mock
probes only instrument the already exported mock backend. Preserve exact owner,
capture/write count/path and full SQL draft assertions. Two ready charts use
distinct titles and stable card IDs, not title substring matches. Do not clone
large datasets or regenerate original hostile fixtures for this UI scope.

1. Two dirty notebooks: right-click inactive A near its row; verify selected A,
   same six actions and each item center hit-test. Escape restores A row focus.
   Direct Close A→Cancel preserves A and B. Confirm direct close/Discard targets
   only A, then clean/last-close behavior and duplicate-path focusing via existing
   owner/path regressions. Boundaries use actual connected row identities.
2. Fold explicitly (or use narrow default rail), right-click visible row and
   invoke Shift+F10/ContextMenu. Popup visible over the narrow overlay/scrim,
   anchor owner exact and all items inside viewport. Right/bottom edge placement
   and scroll/removal cleanup use bounded fixtures; unit matrix covers all clamp
   corners without requiring heavy notebooks. Record menu/anchor rects.
3. Hold A's real mock write while B active. A close/options/reentrant context
   cannot bypass operation guard; B actions remain B-owned. Release A and retain
   exact owner/path/write counts. Modal Cancel/Escape focus contract is unchanged.
4. Two ready cards: click explicit blank header/support text, shell padding and
   footer on A while B selected. Assert A selection and article focus. Delete A
   leaves B. Repeat context Remove on a selected shell and preserve other book.
   Unit callback counts cover each shell and each interactive exclusion; browser
   plot/zoom/reset/settings/resize actions prove actual interactions still work.
5. Capture row-popup+guard and chart shell selected states at all3viewports.
   Preserve fixed toolbar and strict unscrolled SQL first-row+18px evidence from
   existing suites. No generic overflow exception, sleeps, force clicks or
   relaxed selected-owner/focus/count assertions.

## Evidence and closure

Draft PNG/JSON: `sidebar-actions/ui/<project>/`. Measure viewport, sidebar/main,
row/direct close target, popup/item bounds and hit-tests, article selected/focus,
plot/control bounds and unchanged toolbar positions. Q opens actual PNGs; file
existence alone does not count as visual review. Native evidence uses Root's
new candidate/process only, without resizing DPI or closing prior user windows.

Root runs related checks during implementation, then whole frontend/browser once
after source convergence and one separate final build/native capture. Failed or
affected cases alone are retried after bounded fixes. Browser skips/unsupported
native conditions are explicit, never silently PASS. All required scope gates
must close before WA12 PASS. Manual OS-drop, installed association, extra DPI,
wholePhase26 completion and formal promotion remain separate existing gates.
