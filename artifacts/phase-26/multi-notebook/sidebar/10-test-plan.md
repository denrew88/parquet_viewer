# Left Notebook navigator — preimplementation quality plan

Execution mode: test design, current Phase26 follow-up. User explicitly approved
implementation of the left-sidebar structure. Root's locked contract is the
input; product implementation GO follows this plan. The previous top-menu UI
was accepted, and its behavior/data/native/export proofs remain reusable.
This design intentionally replaces its36px top bar, not merely adds a sidebar.

## Scope / ownership

Global left Notebook navigator, right retained Data/SQL/Charts runtimes. Default
expanded width220px; adjustable160–320px, folded40px rail. At≤1100px initially
folded; user expansion is overlay so the analysis viewport does not shrink.
New/Open are explicit global actions; vertical Notebooks tablist keeps stable
identities, dirty state and row-bound menus. Per-runtime Controls handle actions
and shortcuts. Popup uses a body/fixed portal and connected anchor. Width/fold
are host session UI, not notebook analysis or native DTO state.

Q owns this plan/review, new `e2e/phase26-notebook-sidebar.spec.ts`, and narrowly
affected helpers/geometry in phase26-notebook, multi-notebook and notebook-ui
specs. UI owner owns all product TSX/CSS/state/units; Root owns shared docs,
fixed checks/build/native harness. No concurrent worker/user edits are reverted.
Preserve old5473... candidate, live21144 and old manual windows, original
fixtures and prior proofs. Q starts no command/test/GUI/formatter or extra agent.

## Traceability before implementation

| ID | Completion condition / precise oracle | Layer / fixture / owner |
| --- | --- | --- |
| T-P26-SB01 | Top Notebook bar is gone. Exactly one global navigator and vertical Notebooks tablist, explicit New/Open, selected/dirty rows and row options. Existing Data/SQL/Charts remain independent per notebook. | UI component/unit + Q browser3 viewport/native image; two distinct drafts and same-persistent-ID native fixtures reused |
| T-P26-SB02 | Inactive row's options activate that book and expose only its owner-bound Save/Save as/Sources/HTML/Jupyter/Close. Switching during delayed work never changes capture owner/path or closes another book; one visible popup and no stale detached-anchor callbacks. | UI deterministic race/lifecycle units; Q held A write/B edit and actual native targeted menu action |
| T-P26-SB03 | Active Ctrl+S dispatches once; Ctrl+Shift+W closes Notebook and plain Ctrl+W still closes active Data file. Vertical tabs support Up/Down/Home/End and correct focus/aria orientation; navigation/Delete/Backspace cannot mutate Data/SQL selection or delete an active Chart card. Escape/outside/menu dismissal returns connected valid row/anchor. | UI key/focus units incl Chart global-key guard; Q actual keyboard/close-Cancel browser; existing native source/guard proofs reused |
| T-P26-SB04 | Expanded width220, splitter pointer and keyboard respect160/320 limits; Escape restores pre-drag width and double-click resets220. Fold to40 does not lose state. Changes affect host UI only and do not dirty/save/capture notebook data. | Pure width reducer + interaction units; Q pointer drag/keyboard geometry and capture/write counters |
| T-P26-SB05 | At≤1100 default40px rail. Expanding overlays the analysis instead of shrinking it; no invisible hit-blocking region, dropdown clipped by list/overlay, or actions behind scrim. Closing via toggle/Escape/outside restores correct focus. | Q1024×768/800×600 bounds/hit tests; UI responsive/overlay units; actual native viewport observation without DPI/window changes |
| T-P26-SB06 | Data/SQL/Charts analysis controls and logical state survive fold/resize/switch. Existing SQL Tables/Source Data panes and Charts settings rails do not cause page overflow. SQL first row remains fully visible with existing18px clearance at all3 viewports. | Existing strict SQL navigation/large selection/restoration tests unchanged in meaning; Q focused sidebar3surface geometry and images |
| T-P26-SB07 | Many notebook rows scroll inside list, not the entire page. Last row/menu and New/Open/fold controls stay reachable; fixed popup stays inside viewport and all actual items hit-test despite list scroll. Long Unicode names ellipsize with full accessible name/tooltip. | Q minimum800×600 only, up to16 empty books stopping at actual list overflow, plus UI long-name layout units; no64-heavy-book performance claim |
| T-P26-SB08 | Exact64/65 cap remains defensive and non-evicting; close-last gives usable empty book. Same saved path focuses existing row; one row's save/close/cancel preserves others and owned resources. | Existing caps/path/close native and unit proofs reused; Q sidebar entry/focus/close-last browser; Root native targeted Close/Cancel |
| T-P26-SB09 | Clean Charts versus dirty SQL and filename changes do not shift workspace buttons unexpectedly. No duplicate global menu/status UI; accessible per-runtime status and visible row dirty indicator remain. Width/fold are not serialized or dirty-signature changes. | UI authored-signature/session state units; Q saved-clean restoration, stable rects at fixed width, menu/fold no capture/write |
| T-P26-SB10 | Real native Open/Save and unsaved Cancel use the row's intended owner with clean preview. Body popup, typography and analysis layout are inspected on the real new candidate; all original/copy hashes unchanged. | Root actual owned native pickers/WebView; Q image/report review; browser mocks cannot substitute |
| T-P26-SB11 | Old tests adapt only superseded navigation/geometry contracts, preserving all data, precision, selection, callback, save/restore/export and dirty/focus checks. No drop of behavior coverage to obtain green tests. | Q existing3spec helper/geometry patch review; UI unit suite + Root whole E2E once after freeze |
| T-P26-SB12 | Final static/unit/applicable full regression,3viewport interaction/geometry/actual image review and native smoke pass. New separate phase26-notebook-sidebar candidate only; overallPhase26 OS-drop/association/DPI/promotion remain separate. | Root fixed checks/build/native; Q final ID table; no PASS for unexecuted gates |

## Concrete browser scenarios / geometry

1. Two dirty notebooks. Open inactive A row options while B active; assert A
   becomes selected, menu target/callback/capture owner stays A, and B draft is
   unchanged. Hold A Save As while B becomes active and saves once with Ctrl+S;
   preserve exact owner/path/write-count assertions from accepted menu tests.
2. Vertical keyboard movement, Escape, outside click and dirty Close→Cancel.
   Row popup is not a global active-book menu with a stale target. Closing a
   popup after its row or runtime is removed must not steal focus into hidden
   content. Inactive retained analysis remains hidden/inert and DOM IDs unique.
   Focus the current notebook row while a chart card is selected and press
   Delete/Backspace; the card and selection must remain. Repeat arrow/Home/End
   with Data/SQL selections and verify those logical ranges remain unchanged.
   Do not block the separately established global save/file-close shortcuts.
3. At wide viewport, measure220 initial expanded width, drag below160/above320,
   Escape rollback, keyboard boundaries and double-click220. Fold/reopen and
   switch analysis surfaces. At narrow sizes, initial40 rail and expanded
   overlay must leave analysis x/width unchanged within1px. Test overlay menu
   center hit targets and dismissal; no blank invisible blocker after collapse.
4. Only at800×600 create empty books until actual list scrollHeight exceeds
   clientHeight, with a defensive maximum16. Record actual count and dimensions;
   scroll to last row, use its popup and keyboard Home/End. Reuse long Unicode
   name layout/unit proofs. This is not a64-heavy workload or data/model clone.
5. Reuse real browser save/close/open for clean Charts; then dirty SQL at fixed
   navigator state. Compare workspace control rects within1px, and maintain the
   already strict first-data-row+18px SQL clearance. Splitter/rail state changes
   alone must not call capture/write or mark clean notebooks dirty.

Required viewports1440×900,1024×768,800×600. Record sidebar/rail/overlay, analysis,
splitter, popup items, toolbar and first-row bounds. Hit-test each actual menu
item and active overlay controls; no blanket overflow exception. Intentional
list/pane scrolling and title ellipsis are explicit. Sidebar resizing consumes
analysis width only in wide docked mode; narrow overlay is not a smaller grid.
At800px, the40px folded rail leaves760px analysis width: every toolbar button
must remain reachable/readable and the existing SQL row+18px clearance still
passes. Do not grant generic horizontal overflow or hide controls to make the
sidebar fit. Host width/fold are session-only UI; neither AppSettings nor .dvnb
persistence is claimed or required.

Capture meaningful states at each viewport: navigator+Data, SQL with row menu,
Charts with existing settings rail, and narrow overlay / wide splitter after
resize. Preserve JSON and PNG under draft `sidebar/ui/<project>/`; Q opens
actual images. Existing12 toolbar/layout and native/export/type proofs remain
untouched. Browser result cannot mark native picker or actual OS drop PASS.

## Implementation-unit obligations and closure policy

UI owner writes width/fold reducer limits, breakpoint initial-state behavior,
splitter pointer/cancel/double-click/keyboard, row targeting/race, portal anchor
detach/switch cleanup and focus tests. Explicitly test that host UI state is
outside saved analysis and no dirty forcing is used. Existing global64 document,
17 SQL result,8 pinned result,32 block/storage limits remain process-wide.

Root registers fixed tasks and runs related checks first, then full source
regression and one final native build after freeze. Q reports product defects
to UI/Root rather than changing product files. Fix/retry only failed/affected
cases; never reduce row visibility or source/capture ownership expectations.
No completion, formal promotion or unrelated cleanup is authorized by this plan.
