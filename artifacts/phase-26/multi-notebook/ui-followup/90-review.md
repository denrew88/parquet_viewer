# Independent review — top Notebook menu follow-up

Execution mode: independent verification preparation. Root approved the
NUI01–09 preimplementation plan before the portal implementation GO. This file
is draft evidence only; it does not change overall Phase26 or promotion status.

Q owns only the new `e2e/phase26-notebook-ui.spec.ts` and these review/plan files.
Product menu/portal/CSS belongs to Root/UI owner; original security fixtures,
current user/manual process and earlier native/export proofs are preserved.

| ID | Verdict | Required evidence |
| --- | --- | --- |
| NUI01 | PASS | Exactly one active top trigger;36px bar and no lower-toolbar trigger across3viewports and actual Tauri |
| NUI02 | PASS | Held A capture/write retained its exact owner/path; B Ctrl+S saved exactly once; prior real owner/native proof reused |
| NUI03 | PASS | Active-only portal/lifecycle units and9 browser instances preserve state, remove old menu and unique IDs |
| NUI04 | PASS | All7 items hit-tested and inside viewport; no bar/scroll clipping at3viewports |
| NUI05 | PASS | Enter/Arrow/Escape/outside/switch/dirty-Cancel focus passed in browser; actual native Arrow/Escape/dirty-Cancel passed |
| NUI06 | PASS | Genuine Save→Close→Open clean Charts then dirty SQL: rect shifts≤1px, accessible status clipped only visually; actual native geometry also passed |
| NUI07 | PASS | Drafts and pending save/guard ownership preserved through repeated switches; real native Open/Cancel verified |
| NUI08 | PASS | Separate clean previews with unchanged original SHAs; actual native friendly six-kind analysis opened and inspected |
| NUI09 | PASS |1122 frontend units/static PASS; whole413 PASS/4 existing SKIP; final CSS affected15 PASS and actual3viewport images reviewed; final5473... native smoke and actual images PASS |

Prepared browser acceptance has3 scenarios×3 viewports. It uses the existing
SQL22 browser fixture and a held write instrumented only on the mock backend.
Every captureId is mapped to its initiating owner before subsequent writes;
the test compares exact owner/path/call counts, not the currently visible tab.
Clean Charts state is produced by real browser Save→Close→Open; no dirty flag
is forced. New screenshots/geometry are preserved under `ui/<project>/`.

Existing read-only data/SQL/export/native lifecycle/precision evidence is linked
from `../90-review.md`; it is reused only where implementation is unchanged.
Browser mocks do not prove native pickers or actual OS drop. Prior manual drop
and overallPhase26 association/DPI/promotion gates are not closed here.

## First frozen-source browser and source review

`artifacts/dev-check/2026-12-09T01-21-05-063Z-phase26-e2e.log` ran15 instances:
all9 new NUI cases passed; old MN3 and UI001 compact/min passed. The sole old
UI001 wide failure clicked Save As before the lazy Charts workspace was ready,
producing explicit 'Charts are loading'. Root fixed that old test's setup to
wait for visible Add chart before saving; no product change or threshold
relaxation. Its narrow retry remains separate from the new9 passing cases.

Q opened all12 actual images (4 states×3 viewports) under `ui/<project>/` and
read all12 geometry/callback reports. Top bar is36px; toolbar starts36px;
slot right and tablist left both93.5px; tab font12px at every viewport. All7
dropdown items are inside/hit-testable, including below the bar. No clipped
menu, duplicate lower trigger, hidden-runtime focus, overlapping close controls
or inaccessible Cancel button was observed. Active/dirty state is legible;
long Unicode name uses intentional ellipsis. Data Viewer brand remains visible
at800px and workspace buttons keep their positions. New focus/routing checks
passed without synthetic native claims.

Independent bounded source review verified active-only portal rendering,
menu/host-change closure, physical detached-opener rejection and menu key/outside
handling. Status uses actual clip-path rather than display/aria exclusion.
The test oracle deliberately ignores display:contents zero-box ancestors when
checking clipping, so visible text cannot falsely pass as hidden. No product
blocker was found. Root's final frontend1122/68 files and static checks passed
in `01-19-11` logs. Build/full E2E may proceed after the old readiness retry.

Root's preview generator passed in `01-14-58-819Z-phase26-tabs-preview.log`.
`preview/index.json` records separate Sales analysis A/B copies and original
SHAs `ea4cdf3aad1aafc1d1c98a451e2cb71c8df4fba7edcabc28fbc2b42062138fba`
and `9af399bcae92cc115f9fb37e7e3ee85d31d99e50d3357ad5c2a892c98e3ac9ff`.
Original security fixtures and current manual process are not changed. Browser
PASS does not finish NUI09 until the new real candidate is exercised.

## Actual final Tauri candidate

`artifacts/dev-check/2026-12-09T01-32-59-629Z-phase26-tabs-native.log` passed
against the new separate candidate
`src-tauri/target/release/candidates/phase-26-notebook-tabs/data-viewer.exe`,
65,746,432 bytes, SHA
`2c5fb08c82d9a2b9ce0efbc2fe936cac0e5f2bed1324da00a7efe54807803df9`.
Report:
`tabs-style-native/2fd5b58b-5f09-4919-ada7-97b0dc61e654/results.json`.

Q read the actual report and opened all3 successful native WebView images:
`notebook-tabs.png`, `top-notebook-menu.png`, `clean-sales-preview.png`.
At1180×760, bar36px/tab35px, both tabs use12px/16px font and the same Inter/system
family as the root; selected weight600 versus400 and dirty dot8px are clear.
The top-left Notebook dropdown has all7 rows exposed, and native Arrow/Escape,
item hit testing and dirty-Cancel passed. The lower toolbar has no duplicate
menu/status footprint; Data/SQL/Charts keep their positions when clean Charts
and dirty SQL are toggled. Real owned native pickers opened both preview copies.

The actual Sales analysis B view has readable Revenue comparison, Revenue trend
and Order amount distribution cards, and Sales overview/Segment analysis/
Customer analysis sheets. No security-test literal is visible in this clean
preview. The original fixtures and old manual9554 process were not modified or
closed. The new friendly native window is also retained for the user. No HWND
resize, installer, DPI change or formal artifact promotion was performed.

Native gate and NUI08 are PASS. The overall narrow UI follow-up still awaits
the running whole E2E result; it is not marked complete in this draft yet.

## User refinement during whole regression — action buttons versus tabs

User feedback at01:37 requested that Notebook and + look like actions rather
than more .dvnb tabs. Root changed only their CSS: inset white outlined27px
buttons with5px radius inside the unchanged36px bar/font12. No TSX/backend,
source graph, keyboard or event ownership code changed. Q read this bounded CSS
and opened `menu-action-live-preview.png`. The two buttons are now visibly
separate from the full-height notebook tabs; the surrounding bar, labels,
charts and header remain coherent. No new visual blocker was found.

This image is known CSS applied to the retained preview window, explicitly
**not** evidence of the new executable. Geometry acceptance uses actual trigger
bounds and the36px bar/slot/tab relation; it does not hardcode the old35px
trigger. The27px button therefore fits the existing oracle, with native target
minimum24px preserved. No new test or product edit was made by Quality.

The whole E2E run began before that cosmetic feedback and continues once. Root
will rerun affected NUI9/UI0013/fonts-MN3 across all3 viewports after it ends,
then exercise the new separate `phase-26-notebook-ui` native candidate. Earlier
functional data/export/type proofs and the existing manual9554/live preview
processes are preserved. NUI09 remains pending those final CSS/native results;
no partial CSS live preview is promoted to final binary PASS.

## Final CSS browser closure

Whole regression completed413 PASS /4 existing SKIP in
`2026-12-09T01-23-48-242Z-phase26-e2e-full.log` (417 instances). Because the user
requested the CSS refinement during that run, Root then ran the bounded affected
15 cases against final CSS at all3 viewports:
`2026-12-09T01-44-54-233Z-phase26-e2e.log`,15 PASS. Static checks also passed;
1122 frontend units remain applicable because no JS/TSX changed in this final
cosmetic refinement. No redundant full417 repeat is required for these two
action-button styles.

Q opened the3 latest `top-menu-open.png` images from final CSS and read their
geometry: bar36px, toolbar top36px, slot right=tablist left108.21875px, font12px;
all7 menu rows hit-test successfully without clipping at every viewport. The
inset outlined Notebook and + are clearly action buttons beside full-height
file-like tabs. Root's added action-style oracle verifies both targets are
at least24px but shorter than bar minus4px, with positive border/radius and a
background distinct from the bar; this tests the user's visual distinction,
not only snapshot existence. No visual blocker or new source issue remains.

All browser/source/static/unit gates are now PASS. NUI09 remains pending only
the new `phase-26-notebook-ui` executable's actual native smoke; the earlier
2C5... executable and live CSS preview are not used as that binary proof.

## Final independent UI verdict: PASS

Final executable evidence is
`tabs-style-native/a0a0acaf-9ea1-4915-b3d4-2ed33abfd5ec/results.json`,
`2026-12-09T01-49-03-010Z-phase26-ui-native.log`,6.83s PASS.
Binary: `src-tauri/target/release/candidates/phase-26-notebook-ui/data-viewer.exe`,
65,746,432 bytes, SHA
`5473dae09f081966092189698fa5b2879af9aa102dd5bcb24d6359b0a17b69cc`.

Q read this final report and actually opened its3 images: notebook-tabs,
top-notebook-menu and clean-sales-preview. Both action targets are27px with1px
border/5px radius, visually distinct from full-height file tabs; bar36px,
font12px/16px, selected weight600/unselected400 remain correct. The7-item menu
is exposed without clipping; actual keyboard/Escape, dirty Cancel, native
Open of both clean previews and fixed workspace toolbar passed. The clean
Charts view uses friendly titles; exact preview/original hashes remain intact.
No visual or behavioral blocker remains for NUI01–09.

The fresh9562 proof process was closed by Root's runner after acceptance. The
user's retained21144/9561 preview and old manual9554 window were preserved;
Quality performed no GUI or process actions. This is the final executable's
native evidence, unlike the earlier live CSS preview.

All applicable gates for this **bounded Notebook UI follow-up are PASS**.
WholePhase26 actual OS-drop/association/DPI and formal-promotion gates remain
separate, and this UI verdict neither completes that phase nor promotes or
replaces any formal artifact. No further test/source/scope work is required
for the accepted UI request.
