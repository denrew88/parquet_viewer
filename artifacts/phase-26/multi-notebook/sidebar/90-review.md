# Left Notebook navigator — independent review

Execution mode: independent verification, Phase26 bounded UI follow-up.
Current verdict: **PASS for the approved left Notebook sidebar scope**.
This does not change the overall Phase26 state or supersede its independent OS-drop,
association/DPI or formal-promotion requirements.

## Contract and source review

Root approved SB01–12 before implementation. Q owns the new sidebar E2E and the
narrowly superseded helpers/geometry in the previous three Notebook specs. Q has
not executed tests, builds, formatters, native windows or approval requests.

Source review confirms the intended division: Host retains existing keyed runtime
owners and passes the selected row's live anchor to that runtime's Controls;
NotebookSidebar contains session-only width/fold/overlay state; Controls provides
a fixed body popup and closes on inactive owner, rail/detached anchor or scrolling.
Sidebar key handling stops plain navigation/Delete/Backspace while preserving
Ctrl/Meta shortcuts. Width is the220px content panel plus a separate5px resizer,
not a225px panel. Narrow rail consumes40px; overlay does not reduce analysis width.
No notebook DTO/data/export/security changes are part of this review.

Root's review identified popup stacking and menu-open Ctrl+S dismissal before
freeze. The UI owner corrected both and added units. Q's browser scenario retains
an explicit Ctrl+S-with-popup check, Save dialog center hit-test and Cancel return
to the connected row options. These fixes are not considered verified by source
inspection alone.

Existing tests retain exact source/result/type/selection/capture owner/path/write
count and dirty/close guarantees. Only the superseded horizontal topbar trigger,
New/Open menu placement, close-X and topbar geometry are adapted. Narrow analysis
helpers explicitly fold overlays instead of force-clicking through the scrim.

## Current traceability

| ID | Current verdict | Evidence / remaining gate |
| --- | --- | --- |
| T-P26-SB01 | PASS | Vertical navigator, all3 browser bounds/images and final actual native Open2 |
| T-P26-SB02 | PASS | Exact owner/path/write assertions, delayed A/B state; real owner-A SaveAs+HTML Escape |
| T-P26-SB03 | PASS | All3 viewport focus/keys; final native CtrlS Cancel/dirty-close Cancel and safe navigation |
| T-P26-SB04 | PASS | Pointer/keyboard limits, Escape/reset, no capture/write/dirty; native clean resize/fold |
| T-P26-SB05 | PASS | Narrow overlay preserves984/760px analysis, popup hit-tests and dismissal focus |
| T-P26-SB06 | PASS | Data/SQL/Charts state/images and strict restored min first row520<=safe523 with18px clearance |
| T-P26-SB07 | PASS |13empty books create504>464px scroll; last popup/Home/End reachable; nonminimum N/A |
| T-P26-SB08 | PASS | Path/close-last/guard regression and reused unchanged native/global64-cap proofs |
| T-P26-SB09 | PASS | Clean Charts/dirty SQL controls fixed, accessible status; session-only width/fold |
| T-P26-SB10 | PASS |Final2d74... native5checkpoints, real dialogs, all4 actual images reviewed, preview hashes preserved |
| T-P26-SB11 | PASS |423 applicable browser instances covered; repaired/affected retries, unit union and final static |
| T-P26-SB12 | PASS bounded | Final separate candidate verified; no formal promotion or wholePhase26 completion |

## Planned evidence boundaries

New sidebar tests preserve JSON and PNG under `sidebar/ui/<project>/`. Viewports
are1440×900,1024×768,800×600. The scrolling test intentionally runs only at800×600,
adds at most16 empty books and stops at the first measured list overflow. Its two
other viewport instances are scoped skips, not evidence of a64-heavy-book claim.
No performance or peak-memory claim is inferred from that test.

Browser mock picker/write probes prove UI routing only. Actual native IO, original
hash preservation and actual Tauri appearance require Root's independent native
report. Images will be opened as image inputs before any visual PASS is recorded.

## First frozen-source browser evidence

Root's fixed entrypoint produced10 PASS and2 intentionally not-applicable
nonminimum scrolling instances in
`artifacts/dev-check/2026-12-09T04-23-45-346Z-phase26-e2e.log`.
Related product193 tests/17 files passed04:20:26; Root reports full static checks
passed04:23:45. No Q command reran these checks.

Q opened all16 actual PNGs using the image-input tool: wide5, compact5 and
minimum6, under `sidebar/ui/`. States include reset docked layout, both narrow
overlays, inactive A's row popup, Data selection, SQL result selection and Charts
with settings, plus the last-row scrolled popup at minimum. No sidebar/popup
overlap or clipping blocker was found. The popup intentionally overlays analysis;
the narrow drawer scrim intentionally dims analysis and disappears before normal
analysis interaction. All toolbar actions remain legible in760px minimum analysis.
The Charts settings rail intentionally scrolls internally at600px height.

Measured panel/main bounds: wide panel220, main left225/width1215; compact
overlay220 or rail40 preserves main left40/width984; minimum preserves left40/
width760. Main and toolbar top0 in every capture. Four popup captures contain
six items each and all center hit-tests pass. Minimum scrolling stopped at13
empty books, list scrollHeight504/clientHeight464; last popup remains entirely
inside800×600. This is not a64-heavy-book performance claim.

The SQL image is captured after selecting result row1, which can intentionally
scroll row0 partly above the body. The test's first-row clearance runs before
that selection. The preexisting restored-result/navigation first-row+18px
expectations remain unchanged; their affected regression results are still
required before final SB06/SB11 PASS. The Data captures show the existing sql22
browser fixture's unsupported CSV-profile preparation notice; that mock behavior
does not establish a native CSV parser failure or success.

Browser-only SB01/02/03/04/05/07 interaction/geometry is provisionally PASS. Q
gave source/visual GO for the separate candidate build. Final SB06/08/09/10/11/12
remain pending their affected/full regression and actual native gates.

## Legacy regression classification / bounded repair

Root's75-instance affected run04:25:57 finished59 PASS,2 scoped scrolling skips
and14 FAIL. Q reviewed every failure entry, not only the first common symptom:

| Failure class | Exact instances | Classification and owner |
| --- | --- | --- |
| Font lineHeight expected16, actual computed `normal` parsedNaN | UI001, MN07/008/009/016/017, MN10/014/017, MN11/012/017 and MN02/003/004/017, each wide+compact:10 | Product typography regression; UI restored explicit16px line-height. Original assertion retained. |
| Busy row options expected disabled but enabled | Progress/cancel/conflict scenario wide+compact:2 | Product interaction regression; UI adds Host `disabled={tab.busy}` plus focused unit. Controls already rejected busy open, but enabled affordance still violated contract. Original disabled/cancel/write assertions retained. |
| Main diagnostics summary click intercepted by overlay scrim | Missing/changed-source scenario compact+minimum:2 | Superseded test navigation assumption. Q explicitly clicks the real Collapse notebook sidebar toggle after reopen before interacting with analysis. No force click or timeout increase. |

No other failure class appeared among all14 entries. Q's test-only change is
frozen. Root executes format/static and exact last-failed14; passing59 and prior
new sidebar cases remain evidence, while final full regression is still required.
Strict18px first-row,16px typography, disabled/busy, callback owner/path/write
counts, logical selection and source/schema choice criteria were not lowered.

## Actual new-candidate native review

Q read the actual report
`native/862ed3e0-52f9-4a52-babf-03f404f2a187/results.json` and opened all four PNGs
as image inputs: `sidebar-charts`, `sidebar-owner-menu`, `sidebar-sql-cancel` and
`sidebar-clean-preview`. This is real Tauri WebView evidence, not a browser mock
or injected CSS preview. All four native checkpoints PASS in Root's04:55:30 log.

Candidate path is
`src-tauri/target/release/candidates/phase-26-notebook-sidebar/data-viewer.exe`,
SHA256 `0da8dea51d41c70fe966df58e9ee86396a585066c2dc48e5278c50b7a00df855`.
Native viewport1180×760 shows panel220, analysis x225/width955 and toolbar top0.
The six-item owner-A popup is wholly visible, correctly aligned beside A and
not clipped by the vertical list. Real charts and settings stay independently
scrollable and titles are the friendly preview titles. SQL after B Close→Cancel
retains the exact draft, saved-result distinction and visible result row. The
final clean Charts view has both notebooks and connected B options focus.
No blocking overlap, clipping or hierarchy issue was found in these images.

The native runner used two owned Open notebook dialogs plus Save notebook for
A's new target (30,479 bytes), verified the initiating owner and preserved both
preview hashes before/after. Dirty B Cancel keeps both books/draft; plain Delete
retains all3 cards, vertical navigation and Escape focus pass. Host-only width
limits/reset/fold preserve clean analysis. Q reviewed the runner's before/after
hash assertions instead of inferring source integrity from screenshots.

First native attempt86c08a27 was a harness-only readiness failure waiting for the
removed top Notebook button. The optional explicit ready-button parameter keeps
the older default unchanged and this sidebar probe waits for New notebook. It
does not alter app code, native permissions or acceptance criteria. Successful
process22364/port9570 is retained for the user; Q made no GUI or process calls.

Q also reopened the eight final-source wide/compact docked/overlay, Data, SQL and
Charts images. The explicit16px type refinement introduces no visual blocker.
The min final-source images and complete browser verdict await the running whole
suite. Root's unit union covers1130 unique frontend tests (1129 whole-run PASS
plus corrected ambiguous-test-only Host retry); final static04:53:59 PASS.

**SB10 actual native scope PASS. SB12 and the overall bounded verdict remain
PENDING until the whole browser suite and final minimum image review finish.**
WholePhase26 manual OS-drop, installed association/DPI and formal promotion are
not covered or advanced by this result.

## Whole-suite failures — verdict remains blocked

Earlier progress messages describing no observed FAIL were incomplete tail-only
observations, not an acceptance result. Root subsequently searched the whole
04:37:49 log and identified failures; Q read every then-existing error-context.
Native checkpoints above remain valid, but no final browser or bounded-scope
PASS is justified until these regressions are repaired and retried.

As of the first bounded failure review, six wide/compact instances fail connected
row-opener focus: SB02 Save-options Cancel, NUI01 dirty-Close Cancel and export
privacy HTML Escape. These are product failures, not obsolete helper expectations.
Concrete source interaction: Controls reports busy for dialogs/share/guards as
well as active operations; Host now disables the opener using that aggregate
busy. Modal mount/cleanup captures and restores document.activeElement while
the intended row button may be disabled. UI owner must repair focus without
weakening disabled-during-operation or connected-focus criteria.

Compact editor indentation/completion fails the final Enter completion assertion:
expected `SELECT * FROM orders`, actual `SELECT * FROM ord\n`. Existing editor
uses interactionDelay0; tooltip presence by itself may observe an old/disabled
completion during restart. This remains unclassified pending actual readiness
trace/retry evidence; no product or test semantics were changed by Q.

Two subsequent minimum Phase22 cases fail the same source-tab setup geometry:
`customers.parquet` right809.578125 exceeds viewport801 allowance. They are raw
header eligibility and failure/cancel-result retention scenarios; failure occurs
before their query contracts. The40px rail leaves760px analysis and exposes a
real source-tab viewport overflow. Root/UI were notified to fix bounded layout,
retaining the existing viewport threshold. Q made no product/test changes for
these new findings and did not rerun checks.

### Completion diagnosis from the unchanged isolated reproduction

Root reproduced the completion failure in an unchanged isolated3viewport run at
05:04:37 (wide failed, compact/minimum passed), so it is not compact-only. Q read
the wide `trace.zip` directly, including `0-trace.trace` DOM snapshots, without
executing the UI or a new test. Before Ctrl+Space at5173.022ms, the automatic
popup already contains selected `orders`. Ctrl+Space restarts completion; its
after snapshot5190.902ms has class `cm-tooltip-autocomplete-disabled`. The test's
visibility assertion5195–5200ms accepts that still-visible disabled popup. Before
Enter5206.390ms the class is still disabled. After Enter5304.058ms the document
contains a newline instead of a picked completion.

CodeMirror `acceptCompletion` explicitly rejects `cState.open.disabled`, and the
app already configures interactionDelay0. The test therefore did not establish
the intended precondition that the requested current completion was ready. Q
proposed requiring a visible non-disabled popup and its selected label exactly
`orders` before the same Enter and exact SQL assertion. This is a state-based
readiness repair, not a fixed delay, changed expected result or app/editor fix.
Root approved this exact test-only repair; Q patched only
`e2e/phase22-editor-layout.spec.ts`. The failing isolated wide trace/error/image
are preserved by Root under `completion-diagnostic-050437/`. The same Enter and
exact `SELECT * FROM orders` expectation remain. No delay/timeout/product edit
was introduced; focused retry of all three viewport instances is pending.

### Frozen product repair batch review

Q reviewed the05:07:49 frozen source. Controls keeps aggregate `busy` (dialogs,
guards, gates and operations) for existing close/resource contracts and publishes
optional frontend-only `operationBusy` for the row affordance. Host uses
`operationBusy ?? busy`, preserving an explicit false for modal openers and the
legacy fallback, and preserves both flags in synchronous SaveAs path status.
Imperative `openMenuAt` rejects all active operations/gates/dialogs, so an enabled
modal opener does not allow reentrant menu actions. Modal cleanup synchronously
rejects detached/hidden/inert/rail or inactive-owner rows. No timers/observers or
native DTO changes were added. Hosted integration units exercise actual Host and
Controls for Save/Close/HTML focus, held-write disabled, inactive-owner and folded
row cleanup; this is materially stronger than a modal-only stub.

SQL source filename buttons now shrink between64px and190px, preserving ellipsis
and the existing horizontal scroller for many files. No vertical editor budget
or viewport expectation changed. Q finds no blocking issue in this narrow batch.
Root runs the critical18 viewport instances before the final separate candidate
and affected regression. New-source browser/native gates remain pending; the
earlier0da8... native PASS is retained as historical evidence, not silently
substituted for the repaired candidate.

### Critical repaired browser gates

Root's05:12:59 fixed run completed18/18 PASS: three connected-opener scenarios,
Source Data raw-header and failure/cancel setup geometry, and exact Enter-ready
completion behavior, each at all three viewports. Q read the complete log and
opened the three newly generated inactive-owner-menu images. All six items remain
visible/hittable; the800px image shows all three source filenames inside the
source pane. No visual blocker was found. Focus/type/result expectations were
unchanged; only the demonstrated stale disabled completion precondition was fixed.

Q also independently reviewed the two test-only App performance repairs. Queries
are scoped to the correct Notebook/sidebar/toolbar/Query tools or current CSV
surface/header/banner; final Filter lookup targets the live restored header.
No hidden:true was newly introduced (the intentionally inert blocked-grid query
already existed), and global absence, backend counts, selection, inert and focus
checks remain. No product/timeouts/poll criteria changed. Their solo execution
still determines PASS; code review alone does not close the two pending units.

The repaired candidate is built separately at
`candidates/phase-26-notebook-sidebar-final/`. Final scope verdict remains pending
those two App units, broader affected regression and its stronger actual native
Ctrl+S/HTML/dirty-close focus proof. No second whole429 run is requested.

## Browser gate closure after bounded retries

Whole04:37:49 ended411 PASS/12 FAIL/6 skips. The12 failures are all accounted for:
nine modal focus instances at all3 viewports, two minimum source-tab geometry
instances and one disabled-completion readiness instance. Critical18 at05:12:59
passes every failed condition and its other viewport counterparts. Remaining
affected69 at05:16:18 finished67 PASS/2 scoped N/A. This also covers SQL grid
directional/Shift/Ctrl navigation, original rows beyond1million, large SQL
selection without cell reads, successfulA/draftB restore, write cancel/conflict,
missing/schema-changed sources and saved-view review. No second whole run or
weakened criterion was needed. All423 applicable unique whole-suite instances
are covered; four legacy skips plus the two min-only scrolling N/A remain.

Q opened the final16 sidebar PNGs again (5wide/5compact/6minimum) from critical
and broader runs and the final minimum restored-result image. No new blocker.
Minimum restored result JSON confirms grid y436/height104,18px bottom clearance,
48px first row472..520 (safe end523); editor61px and Run28px remain visible.
Final source tabs fit inside the760px analysis. The post-selection sidebar SQL
capture intentionally scrolls row0; restored unscrolled first-row evidence is
separate and strict. Scrolling remains13empty books504/464, no large-book claim.

Browser SB01–09/SB11 are PASS. The current overall bounded verdict stays BLOCKED
solely for final two optimized App units/static and repaired-candidate native
proof; this browser closure does not override the independent wholePhase26 gates.

## Final-native first attempt / synchronization diagnosis

Repaired-candidate first attempt
`native/74d4322f-92a8-44e0-ac9c-035a6cade4cf/results.json` passes real menu-open
Ctrl+S Save-options Cancel with connected focus. It then fails opening the
initial book's options after both real Open dialogs; final failure body shows
B active. Q read this actual report and the runner/Host/Controls open flow.

The picker helper returns when native selection finishes. Host still awaits its
choosePath and adds/restores the target asynchronously. The old loop waited only
for active runtime's generic success text, so A's existing identical notice could
satisfy the B step before B's addition/restoration. Selecting initial Untitled
then races late B activation. This is a harness readiness defect, not evidence
that finished user work was switched incorrectly. Q approves the strict repair:
after each picker wait for the exact basename tab selected, its aria-controls
matching the active runtime, and that runtime's busy=false plus opened notice.
This strengthens requested-owner identity and preserves real IO; no delay,
force, app source change or rebuild is required. Final native verdict remains
pending the synchronized retry.

Root reports final two optimized App cases PASS05:29:46 under the unchanged5s
limit (native IDs2308ms, CSV gating1279ms). Their test-only scope changes were
independently reviewed above. Final static collection and native retry remain.

## Final bounded acceptance — PASS

Q read final actual native report
`native/d5e6b4c5-b22d-4487-be32-4f3c90023a41/results.json`, all five checkpoints
PASS05:32:01, and opened all four actual PNGs as image inputs. The viewport is
1180×760, panel220, main x225/width955, toolbar top0. Native Open2 targets the
exact requested row/runtime and waits for that owner's restore completion. Real
menu-open Ctrl+S Save-options Cancel returns connected Untitled row focus; A
SaveAs retains A owner, creates30,476-byte notebook and HTML Escape restores A
row focus; B dirty Close→Cancel keeps its exact draft/both books, then all3
cards, navigation and clean-state row focus remain. All six popup items hit-test
and no clipping/hierarchy blocker appears in the four final images.

Final executable:
`src-tauri/target/release/candidates/phase-26-notebook-sidebar-final/data-viewer.exe`
SHA256 `2d74ab1f69e2a401d820b685ba9fdbc4d92601e5bafa4419be3a1a6eca87cbad`.
It is the separately built normal-ID/version0.26.0 candidate, not a promoted
artifact. The runner checks both preview SHA values before/after; older/formal
executables and existing user windows remain unchanged. Successful process12132/
port9571 is retained; Q made no GUI/process calls.

Q read the final two-App-case log05:29:46: native-ID test2308ms and CSV gate
test1279ms PASS under the original5s limit. Its68 unselected tests are filtered
retry exclusions, not new regression skips. Root accounts for197 related unique
tests using192 base PASS plus each failed-case retry (the other two App cases
and hosted-focus cases); the prior whole1130 coverage is retained. Final format,
zero-warning lint and app/node/E2E TypeScript PASS05:30:00. Source code did not
change after the frozen repair batch. No unresolved scoped failure remains.

The preceding chronological PENDING/BLOCKED notes describe earlier checkpoints;
the current table and this final verdict supersede them. **SB01–12 bounded PASS**
does not claim64-heavy-book performance, rail context-menu shortcuts, installed
association, extra WindowsDPI, manual OS-drop or wholePhase26 completion. Those
independent prior gates and the formal-promotion approval remain separate.
