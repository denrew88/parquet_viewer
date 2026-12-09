# Phase26 follow-up — multiple sheets and notebooks

2026-12-08. User approved actual chart titles/input descriptions in exported
Markdown, multiple-sheet export, and concurrent `.dvnb` work. Existing Phase26
and the completed human-notebook follow-up are the starting point; preserve
all existing dirty changes, original files, proofs and previous candidates.

## Contracts before implementation

1. Jupyter chart sections show the actual card title and human-readable input
   query/source/captured selection. No runtime IDs, app restoration graphs or
   generic unused calculation branches return to notebook code. Markdown and
   code literals remain injection-safe. Both analysis modes, exact raw types,
   successful SQL versus draft and fixed/following semantics remain intact.
2. Allow choosing multiple sheets in the export UI, at least one required,
   defaulting to the current sheet. Preserve workspace sheet order, sheet names
   and each sheet's card order. A Jupyter ZIP contains one analysis.ipynb:
   common input data and successful queries once, then visibly separated named
   sheet sections and their chart cells. Reused datasets are not duplicated.
   HTML scope/order and disclosure must remain coherent with its existing
   multiple-sheet-capable renderer; confirm and include both formats if the
   shared dialog is changed. Preview/privacy/required-source closure applies
   to exactly the selected sheets, not all sheets.
3. Concurrent notebooks must preserve independent files, draft SQL, successful
   results, sheets/cards, selections, dirty/path/save state and owned resources.
   Closing/replacing one must not clear another. Old async responses must never
   update another notebook. Avoid eager entire-file copies and unsafe shared
   session/epoch assumptions. User explicitly chose same-window Notebook tabs,
   each independently preserving Data/SQL/Charts. New/Open adds a notebook tab;
   opening another must not replace the current work. Closing a notebook handles
   that notebook's unsaved state. Closing the window reviews all dirty work;
   cancellation must not silently discard other notebooks. Native open/drop and
   Ctrl+S route once to the intended active notebook, not every mounted runtime.
   Reopening the same saved path focuses its existing tab. Switching must not
   save/reimport or copy whole result data. The notebook-set need not persist
   across process restarts; individual .dvnb persistence remains unchanged.
   The tab strip has a64-notebook defensive maximum, with clear refusal of the
   next tab and no automatic eviction; this is not a64-heavy-notebook performance
   promise. Existing global process document/query/result/storage limits remain
   shared rather than multiplying per notebook. New runtime scopes only where
   mutable ownership requires it; keep raw physical-path source protection
   process-wide. Existing startup documents belong to the initial default owner.

Root owns scope/contracts/shared docs/dev-check/build/integration. Platform
initially explores Rust exporters and notebook runtime isolation. UI engineer
initially explores App/NotebookControls ownership and lifecycle. Quality creates
a traceable plan BEFORE implementation, then independent E2E/native/export and
regression review. Product ownership and GO follow that plan. No overlapping
edits to shared models, App or NotebookControls. Root is the only Cargo/build
runner; no concurrent package managers, formatters or builds.

No new native runtime/library/security privilege, external publishing, user-data
deletion, Git history/index mutation or formal artifact replacement is included.
New separate draft candidate will be phase-26-notebook-multi. Whole Phase26
association/DPI/promotion gates remain separate and open.

## Locked integration API / owners — Root approved before GO

- Keep global native DocumentRegistry/QueryService/NotebookManager/ChartStore
  and global budgets. Document path reuse is scoped by runtime owner, while
  physical canonical-path write protection spans every owner.
- Optional outer IPC `ownerId` on open_data_file(path),
  open_data_paths(request), select_data_file(),
  select_data_file_paths(requestId), notebook_open(operationId,path) and
  notebook_commit_open(stageId). Omission normalizes to default; the initial
  Host explicitly supplies default, later notebooks their fresh runtime UUID.
  No persistent .dvnb schema/version or existing read/query/copy DTO changes.
- Stage ownership is fixed at open and checked on commit; relink derives it
  from its required stageId. Native IDs remain generated globally. Commit swaps
  only that owner's documents; imported documents never invalidate another
  owner. Explicit-owner publication uses normal final global17/8/32
  SQL-results/pinned-results/blocks quotas with atomic rollback. Once any
  explicit owner has used notebook open, legacy overlap is conservatively
  disabled for the process, so omission cannot bypass multi-notebook caps.
- Native pending stages<=3, committed stages<=64, total<=67; keep shared temp
  limits. Grants distinguish kind+canonicalPath so reopening a saved notebook
  cannot destroy its Save capability.
- Host owns active/list/canonical target claims, aggregate dirty revisions and
  final close/pending routing. Runtime-bound frontend wrappers capture owner
  once; they must not consult a later active tab for an asynchronous response.
  SaveAs claims canonical destinations synchronously before writing and rejects
  another notebook's target/reservation. Do not destroy runtimes while collecting
  window-close decisions. Switching retains state without save/import.
- Export retains existing12-sheet/288-card safety limits, with visible UI
  validation; no new schema. Inputs and successful result identities are reused
  once; distinct results are not merged merely because SQL text matches.
- Platform owns Rust session/commands/notebook service, narrow query/chart
  publication helpers/tests and human export title/sheet generation/tests.
  UI owns App/NotebookControls/new Host+tabs helpers, scoped frontend/native/mock
  backend adapters, DOM/request namespaces and directly affected frontend units.
  Root assigns these shared IPC files to those single owners under this locked
  contract; no Cargo/lib/manifest changes unless Root separately integrates.
  Quality owns independent e2e/native/offline/Jupyter fixtures/harness and review.

Root approves `10-test-plan.md` T-P26-MN01–18. Implementation GO follows this
contract; final source review precedes final suite/build/native validation.

Keyboard correction from existing PROJECT_SPEC.md327: keep Ctrl+W closing the
active Data file. Notebook close uses Ctrl+Shift+W and its tab close button.
The new feature must not silently override the established file shortcut.
Earlier tentative Notebook Ctrl+W design/test expectations are superseded.
