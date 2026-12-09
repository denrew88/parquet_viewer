# Row actions / chart shell — independent review

Execution mode: independent verification, bounded Phase26 follow-up.
Current verdict: **PASS for the approved row-actions / chart-shell scope**.

Root approved WA01–12 before implementation. Q wrote the new independent
`e2e/phase26-workspace-actions.spec.ts`, five scenarios at each required viewport.
Q changed no product or old E2E helpers and ran no tests/formatter/build/GUI.

The test plan explicitly distinguishes visible row-tab context anchors from the
options-button opener, rail/overlay states, operation busy versus dialog focus,
and noninteractive shell versus plot/control handlers. Unit callback-count tests
belong to the product owners; browser tests measure actual rendered selection,
focus, zoom/export/resize/reorder and exact save owner/path counts.

| IDs | Current verdict | Required evidence |
| --- | --- | --- |
| WA01 | PASS | Exact inactive context owner/same6actions, A/B save owner/path checks and real native context/SaveAs |
| WA02 | PASS | Direct Close clean/dirtyCancel/Discard/last; exact Close-button focus and other-owner draft preserved |
| WA03 | PASS | Pointer/ContextMenu/ShiftF10 in40px rail, correct row focus and prior global shortcuts |
| WA04 | PASS | Clamp/list cleanup, real hiddenB-scroll defect fixed, deterministic3viewport matrix plus actual corrective native journal |
| WA05 | PASS | Held write disables direct/option actions, reentry rejected, B save ownership intact |
| WA06 | PASS | Exact-once units and ready hint/footer/support/empty placeholder/status selection + article focus |
| WA07 | PASS | Real plot/zoom/reset/export/resize/reorder behavior and selected-handler exclusion unit matrix |
| WA08 | PASS | Browser Delete/context exact card; actual temporary clone deleted with original3IDs/order restored |
| WA09 | PASS |3viewport geometry/hit-tests,16browser+3regression images and strict SQL row/stable-toolbar regressions |
| WA10 | PASS | UI-only source review; existing Rust/data/IO/security/cap/math proofs reused, no new performance claim |
| WA11 | PASS | Actual fixed candidate6checkpoints, all6native images opened, native dialogs and preview hashes preserved |
| WA12 | PASS bounded |441applicable unique browser cases +1143frontend unit union, finalstatic/build/native; no wholePhase26/promotion |

Existing final sidebar2d74... candidate and retained12132/9571, previous windows,
original fixtures and all source/export/security proofs are preserved. This record
does not change Phase state or imply prior independent OS-drop/association/DPI or
promotion gates passed.

## First focused browser triage

The06:19:39 fifteen-instance run is still in progress. Q inspected every emitted
failure context; the observed failures belong to two test-precondition classes:

1. Direct Close Cancel asserted row-tab focus, conflating two opener contracts.
   Pointer/keyboard context menus intentionally use visible row-tab anchors, but
   the clicked direct Close button is the valid modal opener. The real hosted
   unit explicitly preserves focus to that button. The expectation should be
   that exact visible connected Close button, not a different tab. No product
   focus relaxation or generic 'some element focused' expectation is proposed.
2. The empty placeholder center is physically covered by its noninteractive
   `Choose a chart type` status notice. Clicking the covered placeholder center
   correctly fails actionability. The intended blank-placeholder target is its
   actual uncovered8,8 point, checked with elementFromPoint before a real click.
   A separate real notice click can additionally prove the message remains a
   selectable non-plot shell. Exact article selected/focus/Delete assertions
   remain. No forced/synthetic click, delay or timeout change is proposed.

Root and Q independently reached these same classifications. E2E source edits
are held until the running baseline finishes to avoid mixed versions. Current
row-context/rail/keyboard/busy and plot/control exclusion scenarios have passed
their emitted instances; full final acceptance remains pending all gates.

Baseline completed9 PASS/6 FAIL, exactly the two classes above at all3viewports.
Root approved the specific test-only corrections after the runner stopped. Q now
expects direct Close's exact button focus and clicks the actual uncovered8,8
placeholder position with an explicit point-hit containment check; a separate
visible status-message click is also checked. Both preserve exact selected card,
article focus and Delete/context behavior. No product, force/synthetic click,
sleep/timeout or owner/path/write-count change was made. Corrected source is
frozen for Root format and last-failed6 retry.

## Source and first meaningful visual review

Q reviewed the frozen production handlers and actual16 PNGs across1440×900,
1024×768,800×600 (five wide, five compact, six minimum). They include inactive
owner pointer menus, dirty direct-Close guard, rail context popup, selected chart
shell and controls after real zoom/export/resize/reorder. Minimum also shows the
bottom-clamped popup after13empty books (scroll504/client464). All six items are
inside viewport and hit-test in the saved geometry; selected card border and
settings match, and minimum chart canvas/settings scrolling is intentional. No
clipping/hierarchy blocker was found. These are actual browser images, not mock
designs or native screenshots.

Source review confirms exact owner plus operationBusy guard, visible rail-tab
anchor eligibility, popup layout-transition dismissal and connected opener checks.
Chart generic click allows noninteractive hint/placeholder/footer while excluding
actual plot/zoom surface, controls and defaultPrevented events. Explicit title and
Edit callbacks retain their own behavior. No Rust/DTO/storage/math/dependency or
permission change is introduced.

Root's full frontend1142/73 files PASS06:23:32 and static06:17:56 are reported.
The corrected six new cases and nine prior critical modal cases are currently in
the06:25:43 preflight15. Q gives build/full-regression GO conditional on all15
passing; it is not final acceptance. Old owners/data/strict18px row/stable toolbar
criteria remain. Whole browser and actual final native WA11/12 are still pending.

## First actual-native rail failure — unresolved pending event evidence

Actual candidate91679c... report
`native/7a84dd62-6b2b-4a8a-9060-a3de05fb4125/results.json` passes CtrlS options
Cancel, real Open2, expanded inactive-row context and initial direct Close, then
fails rail context: A activates but expected menu6 is0. Q read the report,
runner's strict owner/restore synchronization and source, and opened its actual
failure PNG (real ChartsA active with40px rail, menu absent). This is not silently
classified as a harness issue or waived using the passing browser SQL fixtures.

Controls currently closes menu on every captured window scroll. A's restored
Charts activation or viewport change can cause unrelated chart/settings scroll,
while Host also scrollIntoView on active row. Root/UI are investigating. Q proposed
a bounded event journal of scroll/focus/context/pointer/resize and menu-presence
transitions with target class/role/runtime owner and selected row/layout. It must
be installed before the failing interaction, retained on failure and cleaned up;
no retries/sleeps/forced clicks or product changes establish PASS. WA11/12 remain
blocked until the actual cause and repaired final native result are verified.

### Actual native journal proves an unrelated-scroll lifecycle defect

Root's diagnostic report
`native/edc1be30-0125-4715-924c-f6147a9c63ac/results.json` retains actual event
evidence: A menu added5151.8ms, old B virtual-grid scroll5232.8/5233.3ms with A
selected/visible anchor/unchanged rail/menu1, then menu removed5236.7ms and focus
BODY. This confirms the unconditional captured-scroll handler is a real product
bug, not a readiness workaround. Q read the report/journal. Browser SQL fixtures
had not produced the delayed hidden grid scroll and cannot override this failure.

Root authorized a minimal handler boundary: viewport/Document or anchor-ancestor
scroll dismisses; unrelated analysis descendants and menu internal scroll do not.
Owner/layout/removal and actual sidebar-list dismissal remain. Product/E2E edits
wait for the running whole444 baseline to finish. Q's deterministic regression
will dispatch bounded nonbubbling scroll on exact hidden B grid while A context
is open (menu6/owner/focus stay), also active A grid/menu (stay), then separate
sidebar-list/window/Document events (dismiss). Existing minimum actual list scroll
remains. Synthetic event classification is explicitly browser-only; corrective
actual native on the new binary is required before closing WA04/11/12.

Whole444 baseline now finished438 PASS/6 scoped-existing skips before any repair
source edits. Root approved Q's new deterministic WA04 case after runner exit.
It is frozen: exact hidden/inert B owner grid, active A grid and menu-panel events
preserve6 items/first-item focus/selected owner; separate anchor tablist/window/
Document events dismiss. New3viewport screenshots and JSON explicitly distinguish
this synthetic event-classification regression from actual native race evidence.
Root will execute related/affected tests and one corrective candidate build at
`phase-26-workspace-actions-fixed`/port9573. No repeat whole444, assertion waiver,
delay/force or unrelated data/security change is requested.

## Corrective source and deterministic browser review

The frozen minimal handler dismisses only viewport Window, anchor ownerDocument/
defaultView, or an Element containing the anchor. Semantic Window detection also
handles the Vitest Window alias; no native/platform permission change is involved.
Unrelated active/retained grids and popup internal scroll no longer dismiss it.
Existing owner/layout/removal/anchor-visibility cleanup is unchanged. Q reviewed
the unit matrix: hidden-grid/menu preserve; Window/Document/anchor list dismiss.
Controls25/25 PASS07:00:50 is reported by Root.

Q read the07:01:22 WA04 result3/3 PASS and opened all three actual new regression
images. JSON records the exact hidden B grid owner and active A owner, menu6 with
all center hit-tests, and capture/write0. No visual blocker. These deterministic
DOM events remain browser-layer evidence; the real delayed native scroll must
also pass on the corrective binary. Q gives source/visual build GO conditional
on Root's final static PASS. Broader affected tests and actual WA11/12 remain
pending; no wholePhase26 or promotion conclusion is made.

## Final corrective native and scoped acceptance — PASS

Q read final actual report
`native/9600d42f-50aa-4d72-8674-70ba2e360967/results.json` and event journal, and
opened all6 actual native PNGs as image inputs: rail context, Charts, owner menu,
dirty SQL Cancel, clean preview and chart-shell selection. All6 checkpoints PASS
07:09:39. At1180×760 the six-action rail popup is visible/hittable; expanded row
options/direct Close remain clear, and ready chart hint/footer selection matches
its selected border/settings. No blocking overlap, clipping or hierarchy defect.

The real journal contains delayed old B virtual-grid scroll4543/4543.3ms while A
is selected, rail anchor visible, menu1 and focus menuitem. The next focus change
is to A tab4544.4ms and menu removal4544.8ms after the harness's explicit Escape;
the earlier scroll-induced focusBODY loss is gone. Pointer and ShiftF10 both pass
Escape's exact row-focus assertion. This is actual native race evidence in
addition to the deterministic browser event matrix, not a mock substitution.

Real Open2 and inactive-owner context/direct Close succeed. A's real SaveAs
creates30,479-byte output with correct owner, HTML Escape and CtrlS Save Cancel
restore the appropriate opener; B dirty direct Close Cancel retains its exact
draft and both books. Ready chart hint/footer select/focus its article. Context
Duplicate creates a temporary clone; shell→Delete removes only it, restoring
the original ordered IDs `card-multi-pinned`, `card-multi-follow`,
`card-multi-histogram`. The runner reselects the original first card and asserts
clean state. Both source preview hashes are checked before/after. Q reviewed
these assertions in the native runner as well as the result and images.

Final separate executable:
`src-tauri/target/release/candidates/phase-26-workspace-actions-fixed/data-viewer.exe`
SHA256 `b05abefb4c7d247c0ddd305a37336a412e8f118cf3b6e952f3d8fe9c52965d5b`.
Normal product ID/version0.26.0; corrective build07:02:06 passed7m04s. Process
20700/port9573 is retained; previous91679 candidate and12132/9571,22364/9570 and
older windows remain. Q made no process/GUI calls or formal artifact replacement.

Final verification coverage is whole444 baseline438 PASS/6 skips plus the new
3viewport scroll regression PASS07:01:22 and all affected81 instances79 PASS/
2N/A07:02:06. This covers441 applicable unique browser cases without a second
whole run; four legacy exclusions and two nonminimum scrolling N/A are explicit.
Fullfrontend1142 PASS plus the new Controls regression (25/25 related PASS)
covers1143 unique unit cases. Final format/lint/app+node+E2E types PASS07:09:39.
No outstanding scoped defect or unexecuted mandatory UI gate remains.

**WA01–12 bounded PASS.** Earlier pending/failure notes are retained diagnosis
history. This does not close manual OS-drop, installed association, additional
WindowsDPI, wholePhase26 or formal-promotion approval. No64-heavy-workspace,
native chart computation or backend performance claim is added.
