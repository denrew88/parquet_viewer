# Multiple sheets / same-window notebooks — test plan

Execution mode: preimplementation test design, Phase26 follow-up, 2026-12-08.
Read updated `00-scope.md`: the user chose SAME-WINDOW Notebook tabs. The earlier
pending independent-window alternative is not an implementation branch.
Root must approve this plan before product GO. Q changes only tests/evidence;
other workers/user edits, prior human proofs and candidates are preserved.

## Fixtures and exact oracles

- Multi-sheet analysis:3 ordered sheets with3/1/3 cards; sheets1/3 have identical
  visible names, repeated chart titles and long/Unicode titles. Unique app IDs
  remain legal inside .dvnb; exported notebook code/metadata must not gain them.
  Select sheets1+3 in reverse click order: export still uses workspace order,
  keeps duplicate original names/card order, excludes middle sheet's exclusive
  source/SQL/point labels. Include a shared source/result, independent same-text
  SQL with different bindings, captured block, pinned and following charts.
- Independent A/B notebooks: physically distinct valid .dvnb files cloned with
  IDENTICAL persistent workspace/file/SQL/result/block/sheet/card IDs. Give them
  visibly different values, query drafts, names, chart settings and selections.
  Include the SAME underlying CSV path with different reading profiles, plus a
  different file in each book using the same SQL table alias. Runtime IDs/owner
  scopes must differ. This catches false isolation based merely on UUID rarity.
- A/B native resources: reuse representative saved results and a logical1M
  fixture. Both have live result ownership; A query/page/save/export can be held
  pending while switching to B, editing/running B or closing A. No eager whole
  dataset clones or graph save/reimport are permitted on tab switches.
- Defensive Notebook-tab cap64 is a pure state/count boundary test: exactly64
  accepted,65th rejected with no eviction/state loss. It is NOT a64-heavy-book
  performance promise. Use2–8 moderate books for state tests and2 for native.
  Existing global64-document/query/result/storage limits remain shared across
  owners and are not multiplied by opening Notebook tabs. Initial default owner
  adopts existing startup documents rather than dropping or reopening them.
- Hostile title/input/sheet corpus: quotes, Markdown brackets/backticks/newlines,
  HTML/JS delimiters, Python-shaped text, U+2028/U+2029. Compare exact safe text,
  no script/sentinel/network effects. Existing human typed8/13cols and independent
 23-calculation/literal8 oracles stay reusable when unaffected.

## Traceability and owners

| ID | Completion condition / fixture | Layer and expected result | Owner |
| --- | --- | --- | --- |
| T-P26-MN01 | Actual chart title + human input Markdown | Real exporter unit + actual generated ipynb manual/source inspection: heading uses original card title, description identifies human source/query/captured selection. Duplicate names stay distinct by sheet/position/context; no app IDs/runtime graph or irrelevant branches return. | Platform unit; Q source/native artifact |
| T-P26-MN02 | Multiple-sheet selection and zero selection | React unit + browser3 viewports + real native dialog: current sheet selected initially, checkbox keyboard/mouse selection works, zero selected gives clear disabled/error state without export IPC; cancel preserves selection/workspace state appropriately. At least1 required. | UI unit; Q E2E; Platform native |
| T-P26-MN03 | Sheet/card order and names | Actual Jupyter ZIP: exactly1 analysis.ipynb, visible named sheet sections in workspace order regardless click order; each card in original order. Duplicate/Unicode names preserved without merging charts or aliases. Human title/input text and all configured6 kinds remain readable. | Platform compiler unit; Q actual ZIP/manual |
| T-P26-MN04 | Shared inputs/query dedup + exact selected dependency closure | Both modes; select1+3. Shared physical payload/input configuration/query executes once where semantics identical; same SQL text with different source bindings is NOT incorrectly merged. No middle-only source/SQL/column/label/path leakage. Distinct CSV settings can share bytes but need independent readers/settings. | Platform/Data unit; Q ZIP/runtime inventories |
| T-P26-MN05 | HTML multi-sheet scope/order/privacy | Shared UI options affect actual HTML consistently. Actual offline browser renders selected sheet names, card order/titles/input context; excluded sheet absent. Existing tooltip/zoom/reset/custom6 chart behavior, safe serialization, no external requests/console errors remain. Browser UI mock is not native export evidence. | Platform exporter; Q offline harness |
| T-P26-MN06 | Jupyter full execution/edit/type/security continuity | Actual native multi-sheet bundles current+originals: pristine cells unexecuted; optional provenance removed; documented clean kernel whole execution; SQL schema reorder/addition and chart edit rerun. Fixed/selection exact values/types/order retained; following results update. Reuse exact Arrow typed, hostile/literal/calculation oracles rather than reimplement algorithms. | Platform unit; Root run; Q Python/native |
| T-P26-MN07 | New/Open add Notebook tabs; same-path focus/cap | Browser and native: existing work is retained; New/Open creates independent tab. Reopening same canonical saved path (normal path variants) focuses existing tab without duplicate load/resources. Initial default owner adopts startup/plain files. Pure state64-tab boundary accepts64/rejects65 without eviction; no heavy64-book test claim. File tabs inside a notebook are not confused with Notebook tabs. | UI/Platform unit; Q E2E/native |
| T-P26-MN08 | Independent Data/SQL/Charts state | A/B identical persistent IDs. Switching restores each book's file list/read profile, draftB/successA provenance, SQL tab order/name, source aliases, results, selected block, sheet/card order/settings/size, view/zoom, grid scroll/columns/selection, dirty marker and path. No save/capture/reimport on switching. | UI reducers/adapter units; Q browser/native |
| T-P26-MN09 | Active keyboard/focus/DOM ownership | Ctrl+S routes once to active notebook; Ctrl+Shift+W and x close intended Notebook tab, never every mounted app. Plain Ctrl+W retains existing active Data FILE close behavior (PROJECT_SPEC327); do not repurpose it for a Notebook. Inactive workspace is hidden/inert/aria-hidden and cannot handle global shortcuts or steal focus. Document IDs are unique even for identical saved IDs; label/aria-controls resolve to active correct targets. Tab focus navigation works and one active tab is exposed. | UI unit; Q browser3/native |
| T-P26-MN10 | Save/path/SaveAs isolation | A/B edited. Save A writes only A and clears only its captured revision; B remains dirty/path unchanged. A save in flight while B active still completes A. SaveAs to B's already-open path is rejected or explicitly resolves conflict safely WITHOUT overwriting B/current data. Same-target concurrent writes/external modification retain existing atomic/conflict guarantees. | UI/Platform unit; Q browser/native hash check |
| T-P26-MN11 | Close/New/Open and unsaved guards | Closing A asks about A only and does not clear B. Cancel leaves A/B and values/owners intact. Save failure/cancel preserves work; discard closes only target. New/Open adds instead of destructive replace. If replace operation remains, it affects target alone. Closing last notebook produces defined usable empty/default state. | UI/Platform unit; Q E2E/native |
| T-P26-MN12 | Aggregate window close transaction | A/B dirty. Window close reviews ALL dirty notebooks. Cancel at second book must not silently destroy/discard first book or its data; earlier explicit successful saves may remain saved. Failed/cancelled save leaves window and other work intact. Only after all choices resolve may tabs/resources/window close. Real native CloseRequested and cancellation are mandatory. | UI host/unit; Platform close; Q browser/native |
| T-P26-MN13 | Runtime identity and same-source settings isolation | A/B identical persistent IDs map to distinct runtime owners/sessions/runs/results/epochs. Reading/querying same CSV path under different profiles yields each expected type/value; sharing immutable caches requires correct lease/config identity. Closing/resetting source in A never invalidates B. Existing global budgets remain binding; quota failure is scoped to requester and never evicts another book. | Data/Platform focused unit; Q actual IPC |
| T-P26-MN14 | Stale async / cancellation / busy work | Delayed A open/page/query/save/export/progress success+failure arrive after switch/close; never overwrite B, clear B's busy/error/dirty state, or release B's owners. A cancellation cancels only A. B query can finish while A closes; cancelling aggregate close must leave both correct. Repeated identical client operation names must not collide across books. | UI/Data/Platform deterministic race units; Q controlled E2E/native |
| T-P26-MN15 | Native event routing exactly once | Actual same-window OS/open-dialog/drop/startup paths: CSV/Parquet routes only intended active notebook, .dvnb opens/focuses one Notebook tab. Mounted inactive runtimes do not each consume pending paths/events. One native picker result is consumed by its initiating owner even if active notebook later changes. New notebook path must not replace old saved/dirty work. | Platform host/unit; Q browser probe + actual native |
| T-P26-MN16 | Resource lifecycle / practical cost |20 A/B switches with representative data: zero capture/write/stage-import/release/reparse caused by switch; no eager whole result/selected data copy. Close A cancels/releases only A-owned jobs/pages/snapshots/staging; B pages/results still queryable. Close all returns owned handles/storage/query counts to baseline within documented cleanup bounds. Record time/RSS/temp/owner counts, no invented whole-Python/app memory equivalence. | Data/Platform unit; Root measured native; Q audit |
| T-P26-MN17 | Browser interaction/geometry/visual |1440x900,1024x768,800x600. Notebook row, inner Data/SQL/Charts tabs, toolbar/status and multi-sheet dialog do not overlap/clip/overflow. Long names scroll/ellipsis only where intentional. Focus/active/dirty/loading/disabled/error distinctions visible. Independent screenshots actually opened as images; DOM geometry evidence recorded. | UI unit/dev; Q independent E2E/image review |
| T-P26-MN18 | Final regression and scoped closure | Final fmt/clippy/Rust related and applicable full regression, frontend format/lint/tsc/unit and whole3-project E2E once frozen. New separate candidate phase-26-notebook-multi, actual native A/B isolation+export+close and offlineHTML/Jupyter acceptance. Seed/formal/prior candidate hashes preserved. All applicable IDs must pass before this follow-up closes; overall Phase26/OS association/DPI/promotion gates remain separate. | Root run/integration; Q independent verdict |

## UI evidence and exact interactions

Browser tests use actual clicks/keyboard and state-based waits, backend spies or
controlled promises solely for deliberate races. Do not weaken existing mock
expectations or replace native IO with browser metadata claims. Test controls by
role/accessibility name; assert actual active owner, SQL/value/selection, dirty,
path and command counts, not only successful clicks.

At all3 required viewports capture:2 populated notebook tabs (one dirty) with
long/duplicate names; active Data/SQL/Charts restored; multi-sheet list default,
selected1+3 and zero-selection; close/window guard at later cancellation; busy
save/query while switching; source/open error preserving the other book.
Share/privacy contents need explicit required-source/estimated data scope for
selected sheets, not all sheets. Capture only meaningful changed states, reuse
unchanged human export math/type proofs, and keep native screenshot separate.

Geometry assertions: no unintended page-level horizontal overflow, notebook
tab row does not cover toolbar/inner tabs/status; active tab and close control
visible/focusable, dialogs fit minimum viewport with explicit internal scroll;
buttons/checkbox labels not clipped; grid header/cell positions remain within
1px and selection outline within2px after switch. Inactive retained workspaces
must have no layout footprint, focus target, competing shortcut or duplicate
document IDs. Intentional tab/list/grid scroll surfaces and title ellipsis are
named exceptions, never blanket overflow waivers.

Quality stores only draft evidence under `.tmp/phase-26/multi-notebook/ui/` with
interaction, geometry and image-review records. Root registers bounded fixed
dev-check tasks. No package manager/Cargo/build/GUI/approval is run by Quality
until assigned actual validation; Root is the sole build/suite runner.

## Implementation versus independent tests

UI owner writes host/list/active/guard/focus/shortcut/race unit tests. Platform
owner writes event/IPC owner scopes, exporter title/order/dependency/literal
units. Data owner writes session/result/refcount/epoch/cancel isolation tests.
Root locks shared API/runtime IDs and lifecycle before parallel product edits.
Q owns fixtures with deliberately identical persistent IDs, controlled browser
E2E, actual native acceptance and Python/offline HTML harness changes, plus final
independent source/visual/evidence review. Old human scripts/proofs stay intact.

Native acceptance must exercise real save/open/picker, actual two notebook
runtime values and actual CloseRequested/window cancellation. At least one
real OS/drop delivery is required to prove the central dispatch change; browser
drop wrappers alone do not prove it. Existing installer/Explorer association
and extra-DPI gates are not widened or declared passed here. If native event
automation cannot run, record BLOCKED with concrete reason rather than approve
from DOM mocks. No new security/runtime privilege is presupposed.

## Pre-GO risks to resolve in Root's architecture contract

1. Mounted Apps currently share native event listeners, singleton manager or
   global SQL epoch/cancel state. A unique UI tab key alone does not isolate them.
2. Same source canonical path may deduplicate sessions incorrectly across CSV
   profiles/owners. Releasing one runtime cannot destroy another's resources.
3. Process-wide64-document,17 SQL-result,8 pinned-result and32 block limits plus
   existing storage budgets cannot silently reset/multiply per tab or evict
   another owner. Root fixed64 Notebook defensive cap separately;
   verify requester-only quota errors and no false64-heavy-book performance claim.
4. Aggregate close must not commit a prior discard before a later Cancel; saved
   results/captured selections also require retained owners during the guard.
5. SaveAs path already open in another tab needs a concrete safe policy before
   testing; unchanged atomic writer alone cannot protect the other live editor.
6. Export sheet IDs are app-only selection identities; resolve selected closure
   in Rust, reuse the same result identity once, keep distinct result identities
   separate even when SQL text matches, and keep human code/metadata free of app
   IDs. Identical physical payload bytes can be deduplicated independently of
   those result identities and historical binding configurations.

This is a preimplementation plan. No tests or native behavior are marked PASS.
