# Independent review — same-window notebooks / multi-sheet export

Execution mode: independent verification, current Phase26 follow-up. This is
draft evidence only; it does not complete Phase26 or approve promotion.

## Reviewed source and bounded findings

Read the locked `00-scope.md`, approved MN01–18 plan and integration draft.
Reviewed the owner-scoped native document/stage publication, process-global
document/query/storage admission, grant map, retained NotebookHost, path claims,
Controls capture/dirty/close decisions, synchronous SQL/App capture references,
chart disposal and window-global preference publication. Existing user/agent
changes and older human-notebook proofs were preserved.

Three concrete findings were returned to product owners before the final build:

1. **HIGH, close approval could discard an uncaptured background result.** A
   successful write returned true even when live state had changed since capture;
   aggregate close could also approve A before waiting on B and never recheck A.
   Latest Controls issues signature approval tokens and refuses changed saves;
   Host synchronously rechecks every token immediately before retirement. SQL
   draft/table/result and App document/query references update synchronously.
   Source re-review: resolved. Focused tests exist in NotebookControls and Host;
   final executed results remain to be linked.
2. **MEDIUM, grant capacity could revoke another notebook's pending capability.**
   At128 grants, pruning every non-save entry removed B's already-selected open
   authorization before its worker cloned the grant. Latest `reserve_grant_slot`
   rejects only a new129th key, preserving all existing kinds; repeated same-key
   grant remains allowed. The service boundary test preserves save/open/source
   authorizations at128 after a refused HTML destination. Source re-review:
   resolved; this is a documented process limit, not per-book multiplication.
3. **MEDIUM, Save As could free an old path before host state changed.** A delayed
   status could leave an orphan new-open path claim. Latest successful write
   commits current host tab path synchronously before old claims are released;
   delayed old status cannot restore that path. Host test reopens/focuses both
   old and new paths with delayed status. Source re-review: resolved.

No additional blocker found in this bounded source pass. This finding is not
native or suite execution evidence. In particular, disposal correctness and
scope/cap assumptions still require the planned executed gates.

`WindowSettingsStore` serializes preference writes and rejects stale metadata
publication, publishing only window-global settings. Notebook source profiles,
drafts and analysis views stay in their retained runtimes. Source review finds no
whole-result capture/import on tab switch; native counters and browser spies
must still confirm the actual transition path.

## Current traceability

| ID | Current verdict | Evidence / pending requirement |
| --- | --- | --- |
| MN01 | PENDING | Native Jupyter title/input artifact, escaping and manual cell reading |
| MN02 | PENDING | Multi-sheet unit/browser3/native controls, zero/default selection |
| MN03 | PENDING | Actual selected1+3 duplicate-name sheet/card ordering |
| MN04 | PENDING | Actual ZIP inventory and2 distinct same-SQL reader bindings; no excluded-middle dependency |
| MN05 | PENDING | Actual native HTML offline6-kind interaction/privacy/injection |
| MN06 | PENDING | Two actual multi-sheet modes, clean kernels, edits and exact Arrow types |
| MN07 | PENDING | Host64 pure state boundary and actual same-path/native two-book behavior |
| MN08 | PENDING | Browser and native retained Data/SQL/Charts and identical persistent ID fixture |
| MN09 | PENDING | Active Ctrl+S, Ctrl+Shift+W notebook / plain Ctrl+W file; unique DOM/focus |
| MN10 | PENDING | Pending-write owner, native file hashes and destination conflict |
| MN11 | PENDING | Scoped close, failed/cancelled work and last-tab fallback |
| MN12 | PENDING | Genuine native WM_CLOSE; A Discard then B Cancel retains both |
| MN13 | PENDING | Same CSV path Text/Int64 native sessions and other-owner page after close |
| MN14 | PENDING | Final deterministic async/token races and scoped busy-save browser case |
| MN15 | PENDING | Native picker plus actual human OS drop; synthetic browser events are only UI-layer evidence |
| MN16 | PENDING | Actual20-switch process/temp counters and close release; no heavy64-book claim |
| MN17 | PASS (browser) / PENDING (native) | Final affected51 PASS, strict18px row clearance at all3viewports; latest preserved actual images reviewed; native pending final candidate |
| MN18 | PENDING | Whole382 PASS plus failed-range19 PASS,4 old SKIP; supplemental affected cases/final candidate/native/export/drop remain |

Fixture generator passed: `artifacts/dev-check/2026-12-08T13-09-42-820Z-phase26-multi-fixtures.log`.
The actual fixture has3/1/3 cards, selected positions1+3 include all6 kinds.
The immutable original seed SHA and all persistent IDs are preserved; A/B have
different drafts and later apply different native CSV profiles. Fixture
generation is not model/native opening acceptance.

Prepared independent harnesses (execution pending):

- `e2e/phase26-multi-notebook.spec.ts`:6 scenarios across3 viewports.
- `scripts/phase26_multi_native.mjs`: genuine native owner IDs/result pages,
  pickers, selected-sheet export, CSV profiles, saves, WM_CLOSE and cleanup.
- `scripts/phase26_multi_integration.py`: actual two-mode bundles, retained
  completed human type/edit/kernel oracles plus selected closure/order/input.
- `scripts/phase26_multi_offline.mjs`: only native index artifact, same-byte SHA,
  two sheets/all6 plots, actual tooltip/zoom/pan/reset and injection/privacy.

Actual OS drop requires a concrete candidate and one real human drag. Root has
confirmed supported automation cannot synthesize a valid cross-window OS drop;
prepare/verify modes keep it explicitly PENDING until human delivery and native
state verification. No browser wrapper or direct IPC substitutes for that gate.

## Frozen-source checks and first browser review

Root reports final Rust577 passed /19 existing ignored
(`13-40-37`), frontend1114 passed in68 files (`13-56-46`), frontend
format/lint/app+node+E2E types (`13-58-31`) and exact-case ID plus chart lifecycle
tests passed. These are Root-run suite evidence, not independent GUI evidence.

The first focused browser run `2026-12-08T13-59-05` completed9 passed /9 failed.
All three failed scenarios failed identically at each viewport due to test
fixture/locator assumptions: SQL22 opens3 source files rather than1; Ctrl+W
correctly closed only the selected one leaving2, and untouched A correctly kept
all3. The Save As helper matched hidden retained status spans. After the run
exited, Q changed only its own test: exact pre/post logical file-tab ID lists
replace hardcoded1/0 counts; status lookup is scoped to the active runtime.
This preserves the close-one-file and other-notebook-invariance requirements.
Failed9 instances await focused retry; no product change was required.

Q actually opened all12 meaningful images from that run: two-notebook SQL,
pending A save while B is active, later aggregate-close guard, and selected1+3
export dialog, each at1440×900,1024×768,800×600. Notebook row and toolbar are
separate, active/dirty state and close buttons are distinguishable, and the
guard identifies B with all three actions visible. The long export dialog
uses its existing internal scrolling at the two smaller viewports; subsequent
Export interaction passed. This is an intentional scroll surface, not page
overflow. Narrow SQL editor horizontal scrolling and title ellipsis are also
intentional. No new overlap or inaccessible action was observed. Geometry
records show strip0–35, toolbar36–92, unique DOM IDs and hidden/inert inactive
runtimes with zero layout height. MN17 browser visual is provisionally good;
final retry/regression and native remain pending.

Focused failed-range retry `2026-12-08T14-08-22-137Z-phase26-e2e-failed.log`
passed8 of9. The sole wide drop failure was traced to the SQL22 browser-double
factory: its one-file request reused owner+itemIndex0, overwriting B's existing
source0 instead of adding a fresh path. It also changed the old CSV fixture into
Parquet, explaining the old source's 'not CSV' preparation notice. Q now uses
the exported fixture factory with a fresh supported index100 for only the new
drop path and returns correct wire itemIndex0. The test additionally asserts
that every old B tab ID/order survives and that the new path appears exactly
once; A's complete ID list remains unchanged. This is deliberately a browser
double correction, not proof of OS drop or a change to product dedup semantics.
The last failed wide instance passed in
`2026-12-08T14-12-13-932Z-phase26-e2e-failed.log`; all18 focused scenario
instances therefore passed across bounded retries. The stronger corrected drop
fixture/assertions will additionally run in all3 projects in the complete E2E
regression. Final regression/candidate/native/export/drop gates remain pending.

All native/offline/integration harnesses are frozen and syntax checked. Native
preflight opens the two generated `.dvnb` files through actual pickers, checks
distinct owner/runtime/run/result IDs and equal saved data, and exercises actual
runtime IPC without replacing its returned DTOs. Shared CSV profiles check exact
Text/Int64 values and kinds; explicit per-column null tokens distinguish empty
Text from numeric NULL. Native window
close is the verified owned HWND's real WM_CLOSE. Manual drop preparation opens
A/B with B active and records both source-tab lists/drafts and process identity;
verification requires the real2-row marker in B only and unchanged A snapshot.

## First actual native preflight

Candidate `29a21d1562472589e2cb52eba2da0b4294bea26b9850693502c8940902e5ed2e`
rejected the first generated A before commit with explicit `invalid original
source entry`; the initial work remained unchanged. Evidence:
`native/68c3a461-3b34-4965-9e3c-3deaa572b72a/results.json`. This was a generator
mistake: added source entries used `originals/` instead of the required
`sources/` container prefix. Q changed only the generator to actual-writer form
`sources/<content SHA256>/original.<format>`, asserts saved bytes/hash match,
and reuses the existing ZIP entry once for identical content. The invalid
fixtures and failure report are retained. Fresh UUID fixture generation and
actual native opening must pass before any native gate is closed; no rebuild
was needed for this test-input correction.

The second actual open passed the original-entry boundary but rejected the
fixture's newly constructed file chart binding because required nullable
`selection` was absent. Q corrected that single generator field to explicit
null and compared all reconstructed binding kinds against the Rust validator.
`native/23efde7f-3493-4458-b22f-965b21e9a4fa/results.json` and bad inputs remain
preserved. This was another invalid fixture, not a notebook-owner implementation
failure or an excuse to relax native model validation.

## Whole-browser regression classification

Frozen-source whole E2E `2026-12-08T14-14-13-937Z-phase26-e2e-full.log` finished
382 passed /19 failed /4 existing skipped (405 instances). All19 failures were
read and classified; no blanket baseline approval was applied.

- 15 instances: obsolete test assumptions. Phase16 direct fallback and workspace
  CSV-ready tests each expected the old `frontend-query-` spelling (6); SQL tab
  rename expected a global unnamespaced ID (3); two old notebook source/view
  review tests globally located retained hidden status spans (6). Root approved
  Q changes in only phase16, workspace-ui, phase24-charts and phase26-notebook
  specs. Prefix checks now bind to the actual executed query ID, rename keeps
  exact original DOM ID/control linkage, and status locates the active runtime.
  All other assertions/call counts remain intact. Failed-range retry pending.
- 4 instances: **actual minimum-viewport UI regression**, returned to UI owner.
  Two SQL keyboard-navigation tests leave active cell bottom558 beyond grid
  client bottom540; the cell is visibly under the pager. Large SQL selection
  has only66px grid height versus its existing >80px requirement. Cold restored
  result adds a historical-result banner and collapses the grid to zero height.
  Q opened those actual failure images; no timeout/count/geometry criterion was
  reduced. The extra36px Notebook row reduced the old low-height SQL layout
  budget. Root/UI must fix its layout, then rerun these four unchanged tests.

Evidence: `test-results/phase24-sql-grid-navigatio-{9c202-ctional-selection-shortcuts,f6e7e-ary-with-bounded-page-reads}-desktop-minimum/`,
`phase25-sql-scale-Phase-25-d0012-eading-cells-during-capture-desktop-minimum/`,
`phase26-notebook-T-P26-002-3b68f-A-independently-of-editor-B-desktop-minimum/`.
The measured large-result geometry is also preserved in
`.tmp/phase-25/sql-scale/ui/result-ready-geometry-desktop-minimum.json`:
main442px, split404px (127+7+270), result heading48px, grid shell186px;
30px query/column/selection/pager strips leave only66px for actual rows.

Therefore the earlier12 changed-state image review remains valid within its
captured states, but MN17 and MN18 are currently **FAIL** for these newly exposed
result-grid states until fixed and verified. The382 passing instances are kept
as evidence; only19 failed instances need retry after the bounded corrections.

Latest resource-source re-review confirms retire cancels queued/current SQL
work, late unpublished native result disposal remains attached to that run,
pending unaccepted chart selection seed is released separately, and accepted
block/pin ownership is disposed by ChartWorkspace exactly through its owner.
No new source blocker found; actual resource/page acceptance is still pending.

## Corrected layout / native request follow-up

All19 failed instances passed after their bounded corrections in
`2026-12-08T14-51-10-344Z-phase26-e2e-failed.log`, retaining the original
minimum-height/cell visibility criteria. The browser regression union is now
401 passed with4 existing skips; the earlier recorded FAIL is resolved at the
interaction/geometry layer and final image review remains pending. UI fixes
compact the short-window query area, keep Run/editor visible, preserve the
error note and Examples/help control, and bound the saved-result banner to24px
with its full title available. The retained large-result image/geometry now
shows128px grid (was66), a complete first data row and visible Run controls.
Q opened that actual image.

The four target success captures are explicitly written under
`ui/layout-regression/<project>/`, so later E2E output cleanup cannot erase them
before independent review. Capture-only additions leave all existing thresholds
unchanged. Final12 targeted capture instances pending.

The third native attempt opened A and B successfully with distinct owner/runtime
IDs. It then stopped at a test request missing required SQL projection columns,
before any claim of SQL page acceptance. Q audited every direct invoke against
native/TS DTOs and fixed that request to use actual mounted result column IDs;
other direct DTOs match. Evidence `native/ad2faf26-4568-4246-97f6-b188d34d33f7/`.

## Preserved success images and newly detected compact state

`2026-12-08T14-58-54-486Z-phase26-e2e.log` passed all12 target cases. Q opened
the actual4 minimum-viewport images and read geometry: fresh/large grid128px;
restored grid104px; restored first row472–520 within grid436–540 leaves20px,
meeting18px clearance. Editor25px and Run28px remain visible and usable, and
the saved note is24px with full title. Navigation selection and unloaded-tail
rows are entirely above the pager. The transient open notice covers pager
space in the immediate screenshot; persistent row geometry remains separate.

Independent comparison of the compact1024×768 restored capture found a further
real defect despite its earlier `visible` assertion passing: grid655–698 is
only43px; first row691–739 is mostly clipped under the pager. The saved note is
58px and the <=700px short-layout rule does not apply at768px viewport height.
Actual image and JSON are preserved at
`ui/layout-regression/desktop-compact/restored-result-A-draft-B.*`. Q returned
this to UI owner and added the approved strict first-row plus18px clearance
assertion to the existing A/B restoration test at all3 viewports. No criterion
is waived; MN17 remains FAIL until corrected captures pass and are reviewed.

Native source-table review also found a real restored-current-configuration
change: per-tab saved bindings2 (sales/customers) were reconciled with the union
of historical sources4, adding original_3/4. The valid multi-tab fixture needs
different bindings per tab; populating every tab with all4 would hide the bug.
UI owner is correcting this. The native harness now checks clean state before
any explicit workspace navigation, then exactly the saved two aliases after SQL
schema loading. A dirty marker after switching Charts→SQL is not itself treated
as false-positive evidence because active.workspace is persisted authored state.

## Representative MN16 cost coverage

The48-row saved composite alone is not representative cost evidence. The frozen
native harness therefore adds the existing immutable1,000,000-row Parquet
(17,972,839 bytes) through real pickers to both owners after export. It checks
distinct document/session IDs, bounded first/tail4-row reads including exact
9007199254740993 and the last rare value,20 retained Data switches, elapsed
time and owned-process/storage endpoints, unchanged query count and source SHA.
Closing A must preserve B's same million-row pages. This copies no million-row
result into another notebook; raw source bytes are shared read-only. Endpoints
are explicitly not an observed memory peak, nor a64-heavy-book performance
promise. Execution remains pending until the product restoration fix/build.

The explicit interim native RED test (`15-06-37`,
`native/cb78eb46-bbfa-46cf-bd32-fdab63a83573/results.json`) confirmed the
binding defect against interim SHA
`4c51a3e60e7e5a1cbd6436e1aae232e274d80c117851336a80944da4ec745845`.
Initial Charts clean assertion passed; only after explicit SQL activation did
the exact2 aliases become4. This distinguishes a real saved-bindings mutation
from the legitimate dirty change caused by active.workspace navigation. No
acceptance build or native PASS is claimed for this interim candidate.

## Final frozen-source browser/layout review

Final affected51 instances passed in
`2026-12-08T15-10-31-836Z-phase26-e2e.log`, including strict restored first-row
plus18px clearance at all3 viewports. Q read all12 preserved geometry records,
opened the latest4 minimum images,4 compact images and the wide restored image.
Editor and Run controls remain visible, saved note is24px with full text in its
title, active data rows stay above the pager, and no cross-notebook panel or
duplicate status was exposed. Source-data sidebar and editor drafts are intact.
The transient dismissible open notice is distinguished from persistent layout;
it occupies pager area in immediate screenshots and is not used as row geometry.

| Viewport | Fresh/large grid | Restored grid | Restored first-row bottom | Grid bottom minus18px (+1px tolerance) | Editor / Run / note height |
| --- | ---: | ---: | ---: | ---: | --- |
|1440×900 |188px |164px |750 |813 |188 /28 /24px |
|1024×768 |146px |122px |660 |681 |75.5 /28 /24px |
|800×600 |128px |104px |520 |523 |25 /28 /24px |

Minimum and compact navigation/tail active rows also fit their client viewport
with18px bottom space. The prior compact43px collapse is resolved without
reducing a geometry threshold. Current browser interaction/geometry/visual gate
is PASS; native GUI/export/drop and representative native cost gates remain
pending final executable execution.

Final source helper keeps restored per-tab inputs/order, admits truly new file
documents and leaves new tabs' default full catalog intact. Independent source
review found no new blocker; Root's current unit evidence additionally checks
exact dirty-signature equality after hydration and different tabs, no SQL
auto-run, then real dirty state when a new source is intentionally opened.
The one new unit's timing correction waits for the actual final dirty state;
it retains exact signature/data assertions rather than relaxing expectations.
Full frontend1120 ran with1110 passes and10 failures under concurrent load;
the corrected restore file passed3 and exact9 timed-out App cases passed at
unchanged timeout in `15-14-44-717Z-phase25-app-test.log` (61 already-covered
cases skipped only by the narrow retry filter). This accounts for the original
1120 without turning filtered skips into a new full-suite skip claim.

## Final candidate initial actual acceptance

Candidate SHA
`97627c7b49c085c01c3616850d35d80be2545872c05b7855c9173fcee3d5c0d0`
actually passed initial restored clean state, exact2 current SQL aliases,
independent runtime SQL identities/real pages and20 state switches. It produced
both multi-sheet Jupyter bundles and HTML through actual owned native pickers.
Evidence `native/1bb1415e-4aca-436b-a14c-be039f47e72a/results.json`.

Q opened its two actual successful Tauri WebView images. The SQL view shows both
Notebook tabs, B's independent draft, retained historical result and exactly
sales/customers inputs; current result/source columns and Run are visible. The
export view shows duplicate-name sheets1/3 checked and private2 unchecked,
privacy options and required data descriptions, with explicit internal scrolling.
Hostile title remains literal text. These are actual candidate WebView captures
at1180×760; no HWND/viewport resizing or extra DPI validation was performed.

That process run stopped only because the test driver expected the data-file
picker caption `Open`, whereas this OS uses `열기`. Platform data pickers do not
set custom titles; notebook/export dialogs explicitly use their English titles.
Q corrected only those two data-picker harness titles. Owned PID/birth/path
restrictions and native helper security remain unchanged. Full native state,
million-row/cancellation/resource gates are not yet PASS; workflow retry is
required without a product rebuild.

Native retry `native/6dfe8e35-2ef6-4032-9a40-3457421f8cb6/results.json` passed million-row identity/first-tail
pages/20 switches and active Save/Save As target protection before stopping at
the harness's incorrect empty-field assumption. Native `CsvColumnProfile::new`
uses NULL/N/A tokens without empty string; `convert_value` therefore preserves
empty Text. Q had confused a frontend standalone draft default with the native
wire configuration. The corrected native scenario explicitly configures Text
tokens NULL/N/A and Int64 tokens empty/NULL/N/A through the real profile UI,
then compares actual wire target/tokens and exact Empty-vs-NULL page states.
The existing001/002 display/kind/raw checks remain unchanged. This strengthens
configuration evidence and agrees with the fixture's typed expectations rather
than silently accepting whichever value appears.

The million-row scope's measured endpoint process-tree working set was
856,985,600→865,603,584 bytes; active queries12→12 and managed process bytes
1,128,817 unchanged. These are endpoints, not observed peaks or overall memory
limits. The first run's record helper overwrote the20-switch duration with
whole-step elapsed6948ms (including pickers); Q renamed the inner field to
`switchElapsedMs` for retry and does not report6948ms as switch-only timing.
Close/cleanup and final full workflow remain pending.

Further native probes are preserved before assertion in
`native/e183d92c-b82f-4277-ba4a-63abadb769ff/results.json`. Actual Text values
are string/valid, display/source/raw001 and002, then string/empty/empty display.
Actual prepared Int64 values are int/valid, display/source1 and2 with raw001
and002, then null/null/null display with empty raw lexeme. Both wire profiles
and exact configured null tokens match the intended different settings.

The earlier direct converter path can keep001 as its numeric display string;
the prepared path parses that string into i64 and later formats1. Their logical
values and source lexemes are equal. The final oracle therefore keeps exact
Text display, numeric kind/state/target/tokens, compares both numeric display and
sourceDisplay using exact BigInt against1n/2n, and checks source lexemes001/002
through rawDisplay→sourceDisplay→display. Dropping a redundant optional raw field
is permitted only if the exact lexeme remains available; losing it still fails.
This avoids inventing a canonical numeric display-mode contract. No product
code or integer precision condition was changed; full close/resource acceptance
still requires a complete successful native retry.

## Final independent verdict — automated scope passed; actual OS drop pending

This final table supersedes the intermediate pending/failure entries above.
Read-only closure used exactly the final native, offline and integration
summaries. No additional test, GUI action, process shutdown, source change or
formal promotion was performed during closure. The prepared manual process is
retained for the user's real drop; no human reply is recorded yet.

Final native evidence **N**:
`native/551dcff5-dcf3-4b15-966b-c7f26e961837/results.json`,8 passed checks,
candidate SHA `97627c7b49c085c01c3616850d35d80be2545872c05b7855c9173fcee3d5c0d0`.
Final HTML evidence **H**:
`offline-html/6b1570afac731ec7/results.json`, same actual export SHA
`6b1570afac731ec7115c5d9fdcb7956b2490d5343546ca30a24d0955b1a14af3`.
Final Jupyter evidence **J**: `integration/results.json`, both actual native ZIP
SHAs matched, documented/instrumented/edited fresh executions passed.
Browser/source/unit evidence **B** is the frozen-source checks, whole+failed
range union, affected51, preserved12 layout records and actual image reviews
described above. Earlier human math/type/injection proofs remain explicitly
reused where their implementations did not change.

| ID | Final verdict | Concrete evidence and scope |
| --- | --- | --- |
| MN01 | PASS | J:6 actual card titles and readable input descriptions, duplicate hostile title retained safely; compiler tests/source review preserve human code contract |
| MN02 | PASS | B: default current sheet, zero-disabled/error and positional duplicate-name controls; N: real selected1+3 dialog/pickers and actual WebView image |
| MN03 | PASS | J/H: exactly2 duplicate-name sheet sections in saved order and6 cards in original order; selection click order does not reorder output |
| MN04 | PASS | J: current4 logical records; original6 logical records with3 source inputs, shared identity reused,2 distinct same-SQL results/readers retained; excluded-middle sentinels absent |
| MN05 | PASS | H:6 painted chart types, actual offline tooltip/rectangle zoom/Shift pan/reset/full included view; network0/errors0; hostile title retained, sentinel unchanged; selected sheets/order/privacy verified |
| MN06 | PASS | J: both modes fully executed3 times, provenance not required at runtime, all6 chart edits effective; original2 SQL edits reorder/add actual columns and compare Arrow types/nulls/values/order exactly; fixed/selection inputs unchanged |
| MN07 | PASS | B: New/Open independent retained tabs, same-path focus and pure64/65 defensive boundary; N: two same-persistent-ID notebooks actually open with distinct runtimes; no64-heavy-book performance claim |
| MN08 | PASS | B/N: drafts/history/configuration retained; initial clean before navigation and exact original2 SQL aliases after hydration; independent pages and source state survive switches |
| MN09 | PASS | B/N: active Ctrl+S, Ctrl+Shift+W Notebook versus plain Ctrl+W Data-file behavior, hidden/inert inactive runtimes and unique DOM IDs; real native independent SQL screenshot |
| MN10 | PASS | B: delayed A save while B active; N: active save changes only A and Save As cannot overwrite B's open target; other target hash/data retained |
| MN11 | PASS | B/N: close/cancel/discard scoped to target; A close preserves B SQL/source/million-row pages; last close produces usable empty notebook |
| MN12 | PASS | N: owned actual WM_CLOSE triggers native CloseRequested, A Discard then B Cancel leaves both live drafts; B adds token-revalidation race tests before retirement |
| MN13 | PASS | N: same canonical CSV under distinct owners has explicit Text versus Int64/null-token settings, typed values and exact original lexemes; B source/SQL pages survive A close; B/Rust global quotas and ownership tests |
| MN14 | PASS | B: deterministic late/open/page/query/retain/save/token races and busy-save UI; runtime IDs globally unique; N demonstrates retained owner/result identities and scoped lifetime. No synthetic event is labelled native IO |
| MN15 | BLOCKED (actual OS drop) | Native pickers and browser routing pass; required real human CSV drop has not yet been delivered/verified. Prepared final candidate keeps B active and A baseline; browser/direct IPC cannot replace this gate |
| MN16 | PASS (bounded scope) | N: same immutable1M Parquet opened in both owners, bounded first/tail4-row pages, exact9007199254740993 and rare tail;20 switches and stable shared counters; close A preserves B pages and close all releases imported queries |
| MN17 | PASS | B: interaction/geometry3 viewports, strict first-row+18px clearance; actual image review12 states plus final min/compact layouts. N:2 real successful WebView images. No extra-DPI claim |
| MN18 | BLOCKED (closure) | Rust577/19 old ignored; frontend1120 union PASS; whole E2E401 PASS/4 old skips plus affected51 and focused follow-ups PASS; final native/HTML/Jupyter PASS. Closure waits solely on MN15's real human drop. Overall Phase26 and formal promotion remain uncompleted |

Final Jupyter documented/observed/edited times are9.527/2.818/2.392s for current
results and3.630/2.998/2.356s for original replay. These are this small composite
fixture's Python execution timings, not app performance claims. Both formats
include the selected1+3 sheets only; CSV original replay still shares complete
selected original files according to its visible privacy disclosure.

Native cost report separates20-switch duration **2009.64ms** from whole large
source step **6633ms** (which includes both pickers/reads). Endpoint owned process
working set **803,889,152→800,813,056 bytes**, shared active queries **12→12**.
Query temporary bytes **1,128,826→1,128,826**; total process-managed storage
**43,710,242→43,710,242**. After all notebook closes, active queries are **0**
and query temporary bytes **10**. Reusable CSV cache remains **42,581,416 bytes**
(process-managed total42,581,426; final cache sample still reports1 active cache
entry). This is not a claim that all cache bytes or OS handles reached zero.
Existing cache budget remains10GiB; endpoint values are not observed peak RSS,
and neither64 heavy notebooks nor large duplicated SQL results were measured.

**Overall follow-up verdict: BLOCKED solely on required actual OS-drop
acceptance awaiting the user's action. Automated implementation/verification
scope: PASS.** Retained manual process must remain open. Formal/previous
artifacts were not promoted or replaced; installed association/extra-DPI and
whole Phase26 status are separate gates outside this follow-up closure.
