# Notebook top-bar menu — preimplementation quality plan

Execution mode: test design, current Phase26 UI follow-up. Root's bounded
contract is the input: move the active Notebook menu into the left of the
36px Notebook bar. Keep per-runtime Controls, hotkeys, save/guard state and
native ownership; render only the active runtime's trigger/menu through a
host-owned portal slot. This plan precedes implementation GO for that move.

Root already owns font polish and fixed status-width/UI001 work. Reuse its
three-viewport evidence and test their geometry during the move, without
changing those controls or reopening analysis/export implementation. The
duplicate toolbar Notebook status becomes visually hidden while its accessible
status remains. Visible dirty state remains on the Notebook tab. Never sanitize
or rewrite a real user's title: Root's clean preview is a separate copied
fixture, preserving the security fixtures and retained manual window.

Q ownership: only `e2e/phase26-notebook-ui.spec.ts` and this draft plan/review.
UI owner: portal lifecycle, focus and unit tests. Root: CSS, clean preview,
shared docs, fixed checks/build/native harness. Other edits are preserved.
No Cargo, formatter, GUI or extra agent is started by Quality.

## Traceable completion conditions

| ID | Completion condition / exact oracle | Layer and fixture | Owner |
| --- | --- | --- | --- |
| T-P26-NUI01 | Exactly one visible `Notebook` trigger at the LEFT of the Notebook bar, followed by Notebook tabs. None in active lower app toolbar. Row remains36px; label, close controls and plus remain usable. | Component placement/lifecycle unit; browser3 viewports with2 retained books and long Unicode saved name; real native WebView | UI unit; Q browser/image; Root native |
| T-P26-NUI02 | Menu always acts on its initiating active notebook. Save/Save as/export/source callbacks cannot jump to another book while async work is pending; Ctrl+S remains active-only and is dispatched once. | Existing owner/save native proofs reused; new browser delayed-write probe using defaultNotebookBackend, two distinct drafts and target paths; unit active portal change | UI unit; Q E2E |
| T-P26-NUI03 | Hidden retained runtimes have no visible trigger, menu, modal or focus target in the top slot. Switching books closes an old menu and removes stale menu callbacks. DOM IDs remain unique. | Two retained books; switch while menu open, repeated A/B switches; old runtime hidden/inert; browser visible menu/trigger counts plus callback counts | UI unit; Q E2E |
| T-P26-NUI04 | Dropdown escapes scroll/overflow clipping of the35/36px bar. Every item has usable geometry inside viewport and is hit-testable. Opening menu does not resize/shift the bar, lower toolbar or workspace switch. | Browser1440×900,1024×768,800×600; bounding boxes and elementFromPoint checks on actual menu items, no timeout-only checks | Q E2E; UI fix |
| T-P26-NUI05 | Keyboard Enter/Arrow/Escape, outside click, tab switching and dirty-close dialogs preserve correct focus. Escape returns to connected active top trigger; closing/cancelling a notebook cannot focus an inactive/unmounted trigger. Plain Ctrl+W Data-file and Ctrl+Shift+W Notebook contracts stay intact. | Focus/lifecycle units; browser keyboard actions and Cancel on dirty notebook close; existing full shortcut/native close proofs reused | UI unit; Q E2E |
| T-P26-NUI06 | Data/SQL/Charts button positions are stable across restored-clean Charts and dirty SQL, including long notebook name/status changes. Lower duplicate status is visually hidden but accessible in active runtime; tab dirty marker remains visible. | Reuse UI001 fixture/strict geometry baseline; browser compare same control rects within1px after restoring clean Charts and authored SQL edit; no page overflow | Root fixture/CSS; Q E2E |
| T-P26-NUI07 | Menu actions and unsaved guards remain functional after repeated switches and a pending save. New/Open add notebooks; one book's Close/Cancel preserves the other draft and menu routing. | Browser two-book state and delayed mock write, exact one callback/capture/write; related Controls/Host units and prior actual native owner acceptance reused | UI unit; Q E2E |
| T-P26-NUI08 | Clean preview contains readable example titles, while original security fixture SHA and literal-title behavior remain unchanged. Preview must not replace current manual work/window. No product auto-title filtering. | Root copy generator/report before/after hashes and preview titles; Q read-only evidence review; existing hostile-title export/browser proof reused | Root generator/native; Q review |
| T-P26-NUI09 | Final visual/native/regression gate: all applicable source static/unit checks, bounded new3-viewport interactions and screenshots, actual candidate menu/save/close/native picker smoke. Keep actual OS-drop and overallPhase26 gates separate. | UI_VALIDATION/PLAYWRIGHT contract; Root fixed task execution; Q actual images and evidence review | Root run/build; Q verdict |

## Fixtures, expected states and independent assertions

- Browser SQL22 is an explicit test double. Two notebooks have independent
  SQL drafts and dirty state. Save backend instrumentation uses a held promise
  and records initiating runtime/path. Reuse the completed owner routing fixture
  pattern; do not invoke its generic colliding-index open path for a new file.
- Current clean Charts restoration must be a genuine saved browser fixture,
  not a test that directly forces `data-dirty=false`. Await actual saved-clean
  status before measuring; then change authored SQL and remeasure the same
  Data/SQL/Charts buttons. Callback expectations must preserve saved SQL A
  versus draft B and retain source/chart states.
- Use active-runtime-scoped accessible status lookups. `getByLabel` sees hidden
  retained status spans, so it is not a global uniqueness oracle. Visible top
  trigger/menu count and document ID uniqueness are separate assertions.
- Menu item hit testing uses its center and verifies the actual item/descendant
  is topmost. Items below the bar must remain exposed; bounding only the trigger
  would miss clipped dropdowns. Keep explicit internal list scroll when needed.
- Test Escape from menu, outside dismissal, switching via tab click, and Cancel
  from unsaved close. Preserve exact other-book draft and active ownership.
- Geometry includes bar, top trigger, tablist, lower toolbar, workspace buttons,
  menu and guard. Record before/after rects and no horizontal page overflow.
  Intentional tab scrolling/title ellipsis are named exceptions, not blanket
  clipping waivers. Viewports stay1440×900,1024×768,800×600.

## Required visual and native evidence

Capture at each viewport only meaningful states: top menu open with2 books;
second active/dirty book after switch with stable workspace controls; and
dirty-close Cancel/focus state. Save JSON geometry/callback results alongside
screenshots. Q opens actual image files to inspect hierarchy, font scale,
selection/dirty distinction, dropdown hit area, clipping and focus visibility.
Store independent evidence under this draft `ui-followup/` directory or named
test-results paths, preserving older12 layout and native/export proofs.

Root's real native evidence must show the new top trigger and open dropdown,
execute a menu Save/Save as or Open action using its owned native picker, and
confirm active-only routing/dirty Cancel. Browser mock cannot prove native
pickers/OS drop/file association. No window/DPI changes or existing manual
process shutdown are authorized by this plan. New candidate/preview path must
preserve originals and prior formal binaries.

## Before-code risk / completion policy

Portal focus cleanup must run before the old trigger detaches; a stale closure
may otherwise act on B from A's menu. Root-level bar overflow cannot clip the
dropdown. Visually hiding status must not leave toolbar layout width or hide
the only visible dirty indicator. CSS should not accidentally hide the menu's
top trigger or modal ancestors. Tests must not pass by removing an accessible
status or forcing clean state. No test is PASS at this planning stage; final
NUI09 stays pending until native evidence and independent image review exist.
