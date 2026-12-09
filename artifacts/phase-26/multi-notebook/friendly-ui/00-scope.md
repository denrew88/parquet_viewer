# Phase 26 follow-up — readable explanations and an empty notebook host

Candidate executable only; preserve existing work and all formal/candidate binaries.
Formal Phase26 record incorporation was explicitly authorized on2026-12-09.

## Contract

- English user-facing copy explains choices, included data and next actions without implementation jargon.
- Save: drafts and last successful SQL differ; optional last results vs required selection/pinned data; included originals vs external links; selected-source size is not final notebook size.
- HTML: offline interaction uses included chart data, possibly sampled/aggregated. Saved zoom also includes captured detail; both choices retain whole-chart overview. Initial zoom is not data redaction.
- Jupyter: editable Python ZIP, current tables vs full originals; selected blocks stay captured. Plotly does not restore app zoom and can differ statistically; do not imply the HTML Initial view applies to Jupyter.
- Sharing switches do not anonymize private text in data/SQL; needed chart columns remain included.
- Start and last close allow zero notebooks, with an intentional welcome screen. New/Open and incoming supported file/drop routes remain available. Cancelled Open leaves zero; failed notebook staging removes its provisional tab without replacing existing work. Data-open failure can show its error in the newly created data notebook after an explicit supported path request.
- New names are the smallest unused exact `Untitled N` among open notebook display names, starting at 1. A saved `Untitled 1.dvnb` is a distinct display name. Never rename an existing book. Reused names always have fresh runtime/owner IDs.
- Dirty guards, busy controls, stale response isolation, source/result identity, numerical calculations and export formats remain unchanged.

## Ownership and validation

- Root: NotebookControls/ViewReview/offlineRuntime/restored-result explanations; common docs and fixed validation/build scripts, integration.
- UI engineer: NotebookHost/notebookTabs/NotebookSidebar and relevant CSS/unit tests, zero state and routes.
- Quality: prerequisite traceable test plan, E2E and independent review/evidence only. No concurrent test/build/formatter commands.
- Required: affected units/static + browser preflight; frozen whole frontend/E2E; three viewport geometry/screenshots with independent image review; one separate release candidate and actual Tauri empty/create/close/unsaved/native-open/save/share checks; actual offline HTML if changed.
- No backend/runtime changes or distribution. Whole Phase26 remains in progress; replacing the formal executable needs separate authorization.
