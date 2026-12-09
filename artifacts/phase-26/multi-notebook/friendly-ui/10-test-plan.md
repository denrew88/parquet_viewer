# Friendly English explanations / optional Notebook — quality plan

Execution mode: **test design before implementation GO**, bounded Phase26 UI
follow-up. Passed sidebar/actions is the baseline. Root's locked `00-scope.md`
is the input. No product/old-test/shared
script/docs changes or commands/tests/build/format/GUI are performed by Quality.

Root owns scope/common docs/fixed execution/build/native coordination. Product
owners own UI/Host/Controls/ViewReview/offline/result copy and relevant units.
Quality owns a new independent E2E and this plan/review/evidence only. Preserve
all prior dirty work, original fixtures, candidate files and retained processes.

| ID | Completion condition / exact expected result | Layer / fixture / owner |
| --- | --- | --- |
| T-P26-FU01 | Notebook actions/help/errors use readable English with a clear consequence/action. No implementation-only terms or misleading claims; required SQL/type/format terms remain precise. Long explanation text wraps without hiding actions or focus. | Product copy/interaction units; Q representative real dialogs and independent human-read review3viewports |
| T-P26-FU02 | Saved/initial zoom changes the opening view, **not data removal/redaction**. HTML truthfully describes included overview/sample/detail data and its limits, offline interactions and included-data-only zoom. No Rust/backend jargon in user-facing explanation; no claim of full original exploration when only included data exists. | Unit copy semantics; Q export dialog+actual exported offline HTML, existing sample/provenance fixture; Root native export/offline fixed entrypoint |
| T-P26-FU03 | Current results and rerun-from-originals are distinct: current includes captured results/blocks; originals shares full needed source files/columns and successful SQL/read settings. Privacy controls cannot imply partial originals. Jupyter hides HTML-only initial-view control and explicitly says saved zoom/detail are not reconstructed; its independent Plotly/statistics differences remain disclosed. Mode changes preserve enforced SQL/source disclosures. | Existing exact share-control assertions adapted only for clearer copy; Q both modes/dialog focus, backend request flags unchanged; generator/kernel proofs reused if untouched |
| T-P26-FU04 | Execute successful SQL A, leave unexecuted draft B, save/reopen. UI clearly labels historical saved result versus current-source rerun; editorB/resultA provenance and typed row order unchanged. Opening does not execute SQL. | Existing A/B fixture/mock/native proofs plus Q visible copy/row/execute-count check; no precision/count relaxation |
| T-P26-FU05 | ViewReview explains saved/current column identity, omission and affected filters/sorts in plain English. Missing/renamed/type-changed/ambiguous columns still require explicit choice, never auto-connect incorrectly. Review/Cancel returns connected opener and preserves paused state. | Existing ordinal/type mapping fixture and units; Q missing/changed/paused/review states and focus; no wire/profile change |
| T-P26-FU06 | Fresh start has **zero Notebook rows/runtimes**, no active workspace/menu, and an actionable welcome surface. No implicit document/query/capture/write or placeholder Untitled allocation. New/Open/data entry points are reachable; global preferences may load without creating analysis. | Host reducer/lifecycle units; Q browser zero-state/backend probes; Root fresh-profile actual native |
| T-P26-FU07 | Closing final clean Notebook returns to zero welcome. Dirty final Cancel keeps its exact work; Discard or successful Save removes it only after existing approval/token checks. Background edits/late async responses cannot revive a closed notebook or silently discard changes. Window-close guards remain aggregate. | Product deterministic close/late-response units, existing signatures/leases; Q final clean/dirty/save/cancel; Root native Close/Cancel/zero |
| T-P26-FU08 | New uses the smallest available positive Untitled number among exact current open display names, without a monotonically increasing counter. Saved Untitled 1.dvnb is distinct from Untitled 1. Gaps/close/reopen/rename and rapid reservation stay unique. Cancelled/failed provisional Notebook opening consumes no number. | Pure naming/reducer units with1/2/3→close2→New2 and rapid reservation; Q visible gap reuse,64 cap unchanged/reused |
| T-P26-FU09 | From zero, chosen data/Notebook, startup event or drop creates intended work only and routes a batch once to one owner. Cancel Open stays zero; failed provisional dvnb is removed. An explicitly requested datafile failure may keep the new book and actionable error. A stale completion after close is released and cannot revive its old owner. | Product queued-event/picker race units; Q browser routing/identity probes; Root actual native picker/startup; actual OS drag remains its separate explicit gate |
| T-P26-FU10 | With zero notebooks, CtrlS/CtrlW/CtrlShiftW cannot save, close phantom state, crash or auto-create work. With active work, their existing file/Notebook/save meanings and row/context/busy guards remain. No deleted owner callback is rebound to a later Notebook. | Host/Controls keyboard units; Q zero/active hotkeys and callback counts; Root native smoke |
| T-P26-FU11 |1440×900/1024×768/800×600 show readable welcome, sidebar actions, dirty/result/source explanations and dialogs without page overflow, obscured controls or invalid focus. Existing docked220+5/rail40/narrow-overlay geometry, stable DataSQLCharts controls and SQL first-row+18px criteria remain. | Q actual interactions/DOM bounds/hit-tests/PNG image review; existing strict layout/navigation/selection regressions preserved |
| T-P26-FU12 | Frozen related/full frontend and applicable browser regression, static checks, new candidate actual native welcome/actions and actual offline HTML copy verification pass. Data/security/export format/runtime dependencies remain unchanged unless separately scoped. | Root fixed entrypoint/build/native; Q final FU01–12 table; no overallPhase26/promotion conclusion |

## Independent scenarios and fixtures

Use existing sql22 A/B/result/missing-source/paused-view fixtures and native clean
Sales analysis A/B copies. Add no large payload or duplicate original snapshots.
Mock probes record exact owner IDs, captures/writes/execute/open/dispose counts;
browser results never stand in for actual native IO or OS drag.

1. Fresh zero welcome: inspect role/name/focus/geometry; CtrlS/CtrlW/CtrlShiftW
   preserve zero and produce no work calls. Cancelled Open stays zero. Explicit
   New produces Untitled1; direct/guarded last close returns zero; New reuses1.
2. Open three empty books, close2, New reuses2. Preserve exact runtime owner
   identities, active ordering and dirty state. Unit matrix covers rapid creation,
   rename/saved basename collisions and64 cap without heavy64-book workloads.
3. Dirty final work: Cancel preserves SQL/editor/cards; Discard returns zero;
   saved final work closes without a new phantom book. Late picker/query/open
   responses are validated by deterministic owner/disposal units, not sleeps.
4. Existing savedA/draftB and missing/changed/paused-view flows: read actual new
   copy, check exact provenance and mapping semantics, focus and18px row geometry.
5. HTML/current/originals share dialogs: verify truthful included-data and privacy
   wording at all sizes, including zoom is not redaction, full originals and
   forced successful SQL. Use actual new-candidate HTML export in an offline
   browser to review the emitted help/metadata and included-data boundaries.

Three viewport evidence under `friendly-ui/ui/<project>/`: welcome0, first New,
last dirty guard, gap-reuse list, saved historical resultA/draftB, source/ViewReview
and representative HTML/Jupyter share states. Capture key DOM bounds, row/menu
owner and accessible focus; independently open PNGs. Reuse existing native
harness facilities for own-picker Open/cancel, guarded close and source hashes;
do not attach to or close prior retained windows.

## Preimplementation risks / closure

- Zero notebooks changes Host invariants: activeId/routes/default-owner adoption,
  queued native events, last close and stale asynchronous work need explicit unit
  coverage. Do not merely hide an existing Untitled runtime behind welcome.
- Smallest-unused naming requires synchronous reservation and clear saved-name
  occupancy rules; cancelled opens must not advance an invisible counter.
- Simpler copy must retain privacy and provenance meaning. Exact wording tests
  alone are insufficient; independent review checks consequences and controls.
- Root scope locks exact displayname occupancy and the distinction between failed
  provisional dvnb and explicitly requested datafile errors. No storage/security/
  format change is inferred from this request.

Root executes related checks during convergence, then applicable whole frontend/
browser once after freeze, one separate final build and real native/offline proof.
Only failed/affected retries follow repairs; retain failures/evidence and original
criteria. Required unexecuted gates remain BLOCKED. WholePhase26/manual OS-drop,
association/DPI and formal-promotion approval remain separate prior requirements.
