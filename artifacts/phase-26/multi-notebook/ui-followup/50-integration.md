# Notebook UI follow-up integration draft — 2026-12-09

Root-approved NUI01–09 plan preceded the active-menu portal implementation.
Root owns CSS/build/native/copy/docs and the existing multi E2E; UI owns menu
TSX/unit changes; Q owns its new E2E and independent source/image review.

## Implemented scope

- Root:12px common font/16px line height, selected600/inactive400, smaller dirty
  dot and close/plus marks, neutral colors and inset keyboard focus. Row36px
  preserved. The old changing-width duplicate name caused all toolbar controls
  to move when returning to saved-clean Charts. A fixed-width regression fix was
  tested first, then superseded for hosted work by hiding the duplicate name
  accessibly and returning the toolbar to the existing symmetric grid.
- UI: one active menu portal into stable Host top-left slot outside the scrolling
  tablist, state/callbacks/hotkeys per runtime; lifecycle/focus guards and inline
  standalone fallback. Existing dialog/capture/dirty semantics preserved.
- Root: separate readable Sales analysis A/B preview ZIP copies, safe bounded
  payload copying and original SHA checks; no rewriting current user/manual
  work or product auto-filtering of titles. The hostile title remains in the
  original security tests as deliberately inert text. Preview titles and sheets
  are ordinary readable analysis names, drafts use actual saved successful SQL.

## Executed checks

- Early CSS/geometry subset3 PASS, then fixed-width toolbar subset3 PASS before
  the user additionally requested moving Notebook into the top row.
- Final full frontend:1122 PASS in68 files,95.69s, log
  `artifacts/dev-check/2026-12-09T01-19-11-770Z-phase26-multi-frontend-test.log`.
  Added2 portal ownership/focus/lifecycle tests; no lowered timeout/expectation.
- Full frontend format/lint/app+node+E2E typechecks PASS at01-19-11; final
  app/E2E/lint PASS at01-23-01. New E2E/CSS format PASS at01-22-35.
- Focused UI15 instances:14 passed,1 wide Root UI001 failed because Save as ran
  before the lazy Charts component mounted. Error explicitly said Charts were
  loading; Root now awaits visible Add chart before invoking Save as. Only that
  failed instance reran:1 PASS, `01-22-51-620Z-phase26-e2e-failed.log`.
  No product/capture behavior changed for this test-readiness correction.
- Q newNUI9 instances allPASS, real12 images opened (4 states ×3 viewports),
  all7 menu items hit-testable, row36px and no clipping/focus blockers. Details
  and source review in90-review.md. Wide/compact/min all valid.
- Readable preview generation PASS `01-14-58-819Z-phase26-tabs-preview.log`,
  index `../preview/index.json` (sibling under multi-notebook). All original
  security fixture SHA checks preserved. Native readable-preview proof pending.
- New native harness syntax PASS `01-18-53-530Z-phase26-tabs-syntax.log`.

Final product source frozen before one whole E2E and one draft build, both
started01-23-48. New target is candidates/phase-26-notebook-tabs/data-viewer.exe;
old multi97627, prior human and formal v0.25 stay unchanged. Native smoke will
use that binary on port9561, leaving original manual-drop process/port9554 alone.
It checks top menu/native Open picker, font/toolbar, dirty-close Cancel and opens
two separate readable previews; no whole data/backend/export rerun is required
because those modules/format/IPC are unchanged. Earlier required actual OS drop
and wholePhase26 association/DPI/promotion gates remain separate and pending.

## Final draft binary / actual native proof

Build PASS, `01-23-48-237Z-phase26-tabs-build.log`,8m36s native compile.
New candidate65,746,432 B, SHA256
`2C5FB08C82D9A2B9CE0EFBC2FE936CAC0E5F2BED1324DA00A7EFE54807803DF9`.
Formal v0.25 SHA176B5037 and previous multi97627C7B unchanged. No original
security fixture or current old/manual window was replaced.

Real native PASS (`01-32-59-629Z-phase26-tabs-native.log`), report
`../tabs-style-native/2fd5b58b-5f09-4919-ada7-97b0dc61e654/results.json`.
1180×760 WebView: row36px, tabs35px,12px font/16px line height, selected600 /
inactive400, dirty marker8px and app font family. Native top trigger and7 menu
items are visible/hit-testable, keyboard Escape restores the current trigger.
Actual owned native Open picker opens BOTH readable examples, dirty-close
Cancel preserves both workspaces, then only the harness's empty books retire.
Data/SQL/Charts/Files/Settings/Open positions stay within1px across actual
saved-clean Charts and dirty SQL/Data. Both preview archive hashes unchanged;
no hostile title appears in the active readable preview.

Q opened the actual3 native images (tabs/menu/readable Charts); no new clipping,
focus or typography issue. New readable A/B app window intentionally retained
for the user; its verified process metadata is in the native report. Original
manual-drop process remains separate. Q NUI08/native gates PASS; only current
full E2E remains pending for NUI09. No further product edits or rebuilds added.

## User-requested action-button distinction after first draft

The user then reported that the new flat Notebook/+ controls resembled dvnb
tabs. Root refined ONLY their CSS into inset white outlined27px buttons with5px
rounding; Notebook tabs remain35px and the bar36px. Hover/focus/disabled states
are explicit. No TSX, callbacks, data/format or library changes were made.

A fixed ownership-verified live CSS preview was applied to existing21144/9561
without editing its notebook/settings or replacing user work. Root and Q opened
the actual image and judged the action/tab distinction clear. This preview is
explicitly NOT final-binary proof. The source CSS was then updated at01-39-59.

Whole E2E ran once to completion:413 PASS /4 existing excluded (417 instances),
20.8m, `01-23-48-242Z-phase26-e2e-full.log`. Some early cases saw the first
button CSS, so the whole run is not misrepresented as uniform final-style proof.
Following AI_WORK_POLICY for user changes after a build, only affected final-CSS
cases reran:15/15 PASS across all3 viewports, `01-44-54-233Z-phase26-e2e.log`.
The Root geometry oracle now separately verifies both action buttons have a
usable>=24px inset height, positive border/radius and a different background
from the bar. Callback/focus/menu clipping and fixed toolbar assertions remain.
Final source static/format/lint/app+node+E2E checks PASS at01-41-22, with final
test-oracle app/E2E/lint PASS at01-44-54. Frontend1122 PASS is reused unchanged
because the subsequent production change is CSS only; no timeout lowering.

New final target candidates/phase-26-notebook-ui/data-viewer.exe is building
(`01-41-22-308Z-phase26-ui-build.log`). This avoids overwriting the first draft
which the user is currently using. Final native proof uses9562 and closes only
its fresh owned process; original manual9554 and live preview9561 stay intact.
Q native proof for this final style and NUI09 closure remain pending that build.

Final updated-button candidate build PASS7m06s, log01-41-22-308;65,746,432 B,
SHA5473DAE09F081966092189698FA5B2879AF9AA102DD5BCB24D6359B0A17B69CC,
path candidates/phase-26-notebook-ui/data-viewer.exe. Actual fresh native proof
PASS6.83s at01-49-03-010; report
../tabs-style-native/a0a0acaf-9ea1-4915-b3d4-2ed33abfd5ec/results.json.
Both action buttons27px/border1/radius5, all menu/font/focus/native picker/
ownership/toolbar/clean-preview checks PASS. Q opened all3 actual final native
images and marked NUI01–09/current bounded UI follow-up PASS in90-review.md.
The fresh9562 proof process closed; existing live9561 and original9554 were
preserved. Formal176B5037, oldmulti97627C7B and firsttabs2C5FB08C hashes remain
unchanged. No formal promotion or wholePhase26 completion is claimed.

Subsequent user discussion proposes a global LEFT Notebook navigator because
Notebook is the highest workspace level. That is a new layout direction for
discussion; this final proof describes the completed top-bar variant and does
not claim a left navigator has been implemented or approved for implementation.
