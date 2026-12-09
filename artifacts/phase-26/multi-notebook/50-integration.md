# Same-window Notebook tabs / multi-sheet export — integration draft

2026-12-08. Follow-up scope and MN01–18 preimplementation plan approved by Root
before implementation. Runtime-owner IPC and ownership are locked in00-scope.
Preserve the completed human-notebook follow-up, old seeds and all dirty edits.
No formal artifact/promotion, installer or unrelated cleanup is authorized.

## Implementation owners

- Platform: owner-scoped native document creation/commit and physical-path
  protection; stage ownership/quota/rollback, grants, exporter titles/sheets.
- UI: retained NotebookHost+per-notebook App runtime, active event/focus and
  dirty/close/target ownership, owner-bound adapters, multi-sheet controls/units.
- Quality: independent duplicated-identity fixtures, E2E/geometry/screenshots,
  real native, offline HTML/Jupyter acceptance and source/final review.
- Root: contracts, fixed checks, shared docs, build and integration.

## Executed development checks

| Gate | Actual status | Evidence |
| --- | --- | --- |
| Independent fixture generator | PASS, original seed hash preserved; A/B identical persistent IDs,3 sheets, six chart kinds, excluded-middle sentinels and tiny OS-drop file | `artifacts/dev-check/2026-12-08T13-09-42-820Z-phase26-multi-fixtures.log`, `fixtures/index.json` |
| Early Notebook unit group |101 passed /2 failed; new test DTO mistakes and cold offline runtime import in test collection returned to UI owner | `artifacts/dev-check/2026-12-08T13-12-35-896Z-phase26-multi-ui-unit.log` |
| Focused failed-file regression after fixes | PASS,28 tests in4 files; retained switching, routing, close cancellation, paths/cap, HTML/Jupyter selection and existing Controls tests | `artifacts/dev-check/2026-12-08T13-15-29-854Z-phase26-multi-ui-unit.log` |
| Static checks | Development failures reported, most recently mock source-free result optional referencedSources; awaiting final source freeze/check | `artifacts/dev-check/2026-12-08T13-15-29-832Z-phase26-types.log` |
| Final Rust format / Clippy | PASS after grant-cap isolation correction | `artifacts/dev-check/2026-12-08T13-39-00-200Z-phase26-rust-format.log`, `13-39-02-197Z-phase26-clippy.log` |
| Complete Rust library regression | PASS,577 passed /19 existing ignored /0 failed (596 total),96.30s test runtime | `artifacts/dev-check/2026-12-08T13-40-37-232Z-phase26-rust-test.log` |
| Notebook related Rust development group | PASS,86 tests (before final grant correction, subsequently covered by whole regression) | `artifacts/dev-check/2026-12-08T13-27-05-044Z-phase26-rust-unit.log` |
| Final complete frontend unit suite | PASS,1114 tests /68 files | `artifacts/dev-check/2026-12-08T13-56-46-323Z-phase26-multi-frontend-test.log` |
| Final frontend format/lint/app+node+E2E typechecks | PASS | `artifacts/dev-check/2026-12-08T13-58-31-682Z-*.log` |
| Native/Python/offline harness syntax | PASS | `artifacts/dev-check/2026-12-08T13-55-46-327Z-phase26-multi-*.log` |
| First independent browser run |9 PASS /9 test-fixture or locator failures, same3 cases across3 viewports; no product change for these corrections | `artifacts/dev-check/2026-12-08T13-59-05-076Z-phase26-e2e.log` |
| Test-source correction static checks | PASS app/E2E typecheck and zero-warning lint | `artifacts/dev-check/2026-12-08T14-08-22-126Z-phase26-*.log` |

## Independent review fixes before final regression

Quality found a close/save data-loss race, a SaveAs old-path claim orphan and
cross-notebook capability eviction at the128-grant boundary. The implementation
now revalidates authored-state approval tokens before any retirement, refuses
Save-and-close when newer work was not captured, commits host paths/claims
synchronously and rejects only a new unique grant at the existing128 cap.
Original grants survive; same-key refresh remains valid. UI state references
used by close validation update synchronously, not after a later React commit.

Retirement/disposal releases each chart pin once per card and each block once,
including acknowledged-but-unconsumed selection seeds and late retain results.
It cancels only the retiring notebook's requests, rejects later author changes,
handles real unmount versus StrictMode replay and resumes after native close
failure. Global AppSettings metadata is synchronized across retained runtimes;
per-file CSV profiles and analysis state remain independent. Plain Ctrl+W keeps
the existing Data-file behavior; Ctrl+Shift+W closes a Notebook.

These fixes have focused units and were reviewed before the final frontend
suite. No warnings were suppressed or precision/security criteria relaxed.

Whole browser regression ran once:382 passed,19 failed,4 existing skipped
(405 instances), log `2026-12-08T14-14-13-937Z-phase26-e2e-full.log`.
Q classified15 stale test assumptions (exact query/DOM identity and active-only
status locators) and4 actual800x600 result-grid regressions. The product layout
fix keeps at least104px of result rows even with a restored-result banner;
validation errors remain visible when redundant compact help is hidden. All19
failed instances passed their bounded retry without lowering geometry criteria,
log `2026-12-08T14-51-10-344Z-phase26-e2e-failed.log`. Combined regression evidence:
401 passed and4 pre-existing skipped.318 historical evidence files preserved.

Latest mock owner+canonical-path identity and compact splitter units:101 passed,
log `2026-12-08T14-51-10-335Z-phase26-multi-layout-unit.log`; static app/E2E/lint
passed at14-51-10. An additional final frontend format check found SqlWorkspace
formatting only, then the owned UI formatter corrected it; recheck in progress.

The first multi draft29A21D was built before the compact-height correction and
is being rebuilt at the same separate candidate location. Formal v0.25 SHA
176B5037FED2F67F8C518BB66B10988B43F07426FA8A61643CEC650B14F3F07E
and prior human draft D3D3E793D1EEC34FE7512EECF67690B643F575D10A14DAD1DEDF8F11459F4C53
remain unchanged. Final native/export acceptance remains pending. Native fixture
preflight rejected two invalid generated inputs safely; the corrected fixture
now opens both books, and a missing projection field in the acceptance harness
is being corrected. No mock opening or fixture generation substitutes native
PASS. Quality opened all
12 changed-state screenshots (4 states x3 viewports), finding no new overlap;
remaining execution and geometry gates stay explicit in90-review.md. Human
actual OS drop remains PENDING until a concrete candidate and human/native
evidence exist. Whole Phase26 completion/promotion gates remain unchanged.

## Additional independent findings after the retry — not waived

The supplemental browser54 instances passed (14-54-43 log), then all12 exact
layout-capture instances passed (14-58-54 log). Q opened actual minimum images:
fresh128px/restored104px grid, restored first-cell bottom520 within540 with18px
scroll clearance. Comparing ALL three viewport geometries then found an
additional compact1024x768 defect: restored grid43px and first cell clipped41px,
with a58px saved-result banner. Existing visibility assertions had not checked
complete-row clearance in that scenario. The stronger existing geometry oracle
is now applied there too; UI is fixing the actual layout, not reducing criteria.

Actual native opening also exposed a genuine per-tab restoration defect. A
valid workspace has4 original sources as the union of several SQL tabs and
historical bindings, but the first tab has exactly2 current bindings. Hydration
incorrectly auto-added the other2, changing aliases/configuration. The observed
dirty marker alone is not definitive because the harness first changes the
saved Charts surface to SQL, itself a persisted view change. Initial cleanliness
must be checked BEFORE that interaction; table-binding preservation is checked
after schema hydration independently. Keep saved bindings unchanged; UI is
fixing restored catalog versus genuinely new-file discovery, with exact clean
state and per-tab source-order tests. The current rebuild predates these two
findings and cannot be treated as the accepted final candidate.

Native MN16 is also extended with the existing immutable1M-row Parquet source
in BOTH owners. This supplements the48-row typed six-chart fixture for measured
switching/end-page/resource checks; it does not promise64 heavy workspaces or
convert endpoint memory samples into an observed peak claim.

## Final source correction / scoped regression

The source-scope fix distinguishes each restored SQL tab's exact saved inputs
from the restored historical catalog, preserves their order/alias/mode and
discovers only genuinely new documents. New SQL tabs keep full discovery.
Source re-review found no new blocker. Clean-after-hydration, differing three
saved-tab input sets, newly opened files, tab roundtrip and fresh-tab discovery
are covered without running SQL or forcing dirty state. Compact output keeps
the normal140px query minimum while reserving384px for results; the saved-result
notice is24px at all sizes. Short600px keeps the332/64 split constraints.

- Affected E2E:51/51 PASS across all3 viewports, including strict restored
  first-row plus18px clearance, `2026-12-08T15-10-31-836Z-phase26-e2e.log`.
  All four final capture scenarios are preserved outside test-results for Q.
- Full frontend rerun:1110 passed /10 failed out of1120 in68 files,
  `2026-12-08T15-10-13-965Z-phase26-multi-frontend-test.log`. Nine were existing
  App tests timing out at the unchanged5-second limit while full unit/E2E/release
  compilation contended for CPU. The other was the new unit immediately reading
  the later dirty-effect UI after a synchronous accepted-state update.
- The new unit now asserts changed authored signature synchronously, then waits
  for the existing dirty UI effect; initial exact clean signature is unchanged.
  All3 restored-SQL tests PASS, log `15-14-32-861Z-phase26-multi-ui-unit.log`.
- ONLY the9 timed-out App names reran after E2E completion:9 PASS /61 unselected,
  log `15-14-44-717Z-phase25-app-test.log`, same5-second limit,1.5–3.8s cases.
  Combined final unit evidence is1120 PASS; the61 unselected retry cases were
  covered by the full run, not counted as newly skipped regression tests.
- Testing Library's3 unsupported `exact` options were removed from the new test
  only (string accessible names already exact); final app/E2E types and lint
  PASS at15-11-43. Test-only dirty-wait formatting/static recheck at15-15-58.

Final product source is frozen; only test assertions changed afterward. The
15-11-20 multi candidate rebuild includes both product corrections and is
pending. Native opening/exports must run against that new binary, not the
interim RED4C51A3E6. Formal and prior human candidates remain protected.

Final multi draft build PASS (`15-11-20-429Z-phase26-multi-build.log`),10m07s
native compile after the Vite build. Candidate65,746,432 B, SHA256
`97627C7B49C085C01C3616850D35D80BE2545872C05B7855C9173FCEE3D5C0D0`.
It contains both the saved-source-scope and compact-height fixes. Formal v0.25
176B5037 and previous human D3D3E793 hashes rechecked unchanged. Native and actual
exports will be evaluated against this exact binary. Vite reports its existing
large-chunk warning; the threshold is unchanged and no warning was suppressed.

First final-binary native attempt `native/1bb1415e-4aca-436b-a14c-be039f47e72a/`
passed initial clean restore/exact2 current aliases, independent saved SQL native
IDs/pages and20 switches, then actual selected1+3 Jupyter both modes and HTML
export (69,078/89,796/643,331 B). It stopped only because the new Data-picker
driver expected `Open` while the owned Windows dialog caption is `열기`.
The2 Data driver calls were corrected to that observed caption; explicit English
notebook/export titles and all ownership checks remain unchanged. Retest needs
a fresh owned process because the failed attempt cleans its native resources;
no source, executable, fixture or validation threshold changed.

The next native attempt `6dfe8e35-2ef6-4032-9a40-3457421f8cb6` passed the
same restore/export gates, the new1M source first/tail pages and20 switches, and
active Ctrl+S/SaveAs target-collision hash protection. The million-row scenario
took6,948ms including opening both sources; the old harness field inadvertently
overwrote the switch-only timer, corrected to `switchElapsedMs` for the next run.
Observed owned-process-tree RSS endpoints856,985,600→865,603,584 B; query count
12→12 and query temp1,128,817 B unchanged. These are endpoints, not peak values.

That attempt then exposed a wrong CSV-test assumption: native default NULL
tokens are `NULL`,`N/A`, so an empty field is preserved as Empty/string even
under numeric target type, rather than implicitly NULL. Quality checked the
converter/default contract and changed the fixture interaction to explicitly
configure Text without an empty NULL token and Int64 WITH the empty NULL token.
Both actual saved profile type/tokens and exact Empty-versus-NULL values are
verified;001/002 raw/display/kind checks remain. No product behavior changed.
Close/cleanup and whole export execution remain pending the fresh-process retry.

Further profile probes preserve every actual3-cell DTO before assertions. The
direct CSV converter may retain numeric lexemes001/002 while native typed-page
formatting returns1/2; both are Int/Valid with exact numeric values and preserved
raw lexemes. Test assertions must check Text exact lexemes, numeric BigInt value
from BOTH display/sourceDisplay, exact kind/state/profile and lossless original
lexeme using rawDisplay→sourceDisplay→display. Requiring one numeric spelling was
an unsupported harness assumption, not an isolation or precision failure.
The actual `e183d92c-b82f-4277-ba4a-63abadb769ff` probes explicitly show Text
001/002/Empty versus Int641/2/NULL with originals001/002/empty intact. No formatter
or existing native CSV behavior is changed by this Notebook follow-up.

## Final actual automation acceptance — PASS; human OS drop pending

Final executable SHA97627C7B49C085C01C3616850D35D80BE2545872C05B7855C9173FCEE3D5C0D0
passed ALL8 native scenarios in `native/551dcff5-dcf3-4b15-966b-c7f26e961837/results.json`,
log `2026-12-08T15-33-32-276Z-phase26-multi-native.log`.

- Initial clean state and each restored tab's exact current aliases; separate
  runtime IDs/native result pages with identical persistent IDs; no duplicate DOM
  IDs, retained drafts, owner-specific source settings and state.
- Actual multi-sheet export; active Ctrl+S; SaveAs to the other open target
  refused with unchanged other-book bytes. Explicit Text/Int64 profile/tokens,
  exact numeric values and original lexemes, Empty/NULL distinction; A remains
  readable after B's differing profile.
- Actual owned-HWND WM_CLOSE, discard A then cancel B leaves BOTH workspaces
  intact. Closing A keeps B's saved SQL, CSV and million-row first/tail pages.
  Closing both returns active queries to0 and query temp10 B; reusable CSV
  caches and existing leases are not deleted. Process-managed bytes42,581,426 B
  include42,581,416 B of CSV cache; the sampled shared cache has1 active entry.
  This is not a claim that every cache/handle or total managed storage is zero.
- Million-row source1,000,000 rows /17,972,839 B opened in each owner;20 switches
 2,009.639ms, entire setup+check6,633ms. RSS endpoints803,889,152→800,813,056 B;
  active queries12→12; query temp1,128,826→1,128,826 B. Source SHA unchanged.
  Endpoint readings are not peak memory, pure archive allocation or a64-heavy
  notebook performance promise. Both scoped runtime first/tail pages verified.

Actual HTML `6b1570afac731ec7...`643,331 B, selected sheets1+3/all6 kinds:
offline browser PASS,0 network/0 console or page errors, tooltip/zoom/pan/reset,
custom renderers, safe hostile text and excluded-middle privacy. Evidence
`offline-html/6b1570afac731ec7/`, log `15-34-20-803Z-phase26-multi-offline.log`.

Actual ZIPs `3a2defd1d3bb...`69,078 B currentResults and `4cc674aac908...`89,796 B
rerunSources passed documented, instrumented and edited fresh-kernel execution.
Each has2 original named sheet sections,6 titled/input-described chart sections,
two distinct same-text successful SQL identities and no excluded-middle content.
The original mode uses2 different historical sales readers and checks SQL output
column reorder/addition by exact Arrow types/nulls/values/order; pinned/selection
remain fixed. All6 visible chart calculations/settings were edited and rerun.
Optional analysis.json was removed before execution. Times (seconds):
current9.527/2.818/2.392; originals3.630/2.998/2.356, respectively documented /
instrumented /edited. These are tiny48-row acceptance data, not large Python
memory/performance promises. Existing typed8x13,23 calculations and8 SQL-literal
oracles from the human follow-up are reused unchanged; no new broad rerun claim.
Evidence `integration/results.json`, log `15-34-20-810Z-phase26-multi-integration.log`.

Manual actual OS drop prepared against the same exact binary, report
`native/d5aeb035-a9d9-465b-abb7-92c522c246c0/results.json`, retained owned process
details in `native/manual-drop.json`. B Data is active; Root asked the user to
drag the tiny2-row marker file from Explorer. No human reply or native marker
verification yet. MN15's actual drop and therefore MN18 closure remain BLOCKED
pending that evidence. Browser synthetic drop, prepare-mode PASS and automated
other-native gates do not substitute this test. Keep the owned window available
for the requested action; do not touch unrelated user Viewer processes.

No formal artifact, installer, release EXE, Git index/history or external
deployment was changed. Candidate usage and limits are in USER_GUIDE and
NOTEBOOK_FORMAT; whole Phase26 association/additional-DPI/promotion gates remain.
