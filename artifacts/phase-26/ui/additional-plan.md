# Additional Phase 26 browser UI coverage

Root approved this bounded addition on 2026-12-06 before execution. Product code
is not owned or changed by Quality. The existing four tests retain their
expectations; four new scenarios run in the same three viewport projects.
Filter: `node scripts/dev-check.mjs phase26-e2e "additional UI"` (Root executes).

| Scenario | IDs | Assertions and capture states |
| --- | --- | --- |
| One configured histogram → HTML/Jupyter disclosure | T030/041 | Required column shown; paths default off; label/SQL controls editable; initial-view warning clear; source rerun forces SQL on and explains whole originals. HTML share, Jupyter share and scroll-to-footer captures. |
| Save baseline → edit draft → pending write/cancel/error/conflict/retry | T010/013/014/041 | Progress and cancellation visible; Cancel reaches backend once; failures keep draft/dirty; conflict gives Save as/reopen remedy; normal retry clears dirty. Progress, error and conflict captures. |
| Saved source becomes missing → Locate candidate changes schema | T020/021/041 | Missing diagnostic and Locate control; schema candidate needs explicit approval; Cancel keeps missing state; explicit acceptance clears old notice and marks dirty. Missing and changed-source captures. |
| Restored old/new source versions plus unresolved saved view | T021/041 | Paused view banner, old ordinal/name/type, same-type current options, no automatic renamed-column choice; Cancel preserves pause; explicit Omit applies and clears pause. Review-view capture. |

The probe imports the already active `/src/notebook/backend.ts` module and checks
`defaultNotebookBackend.isMock` before instrumentation. It wraps the real browser
double for normal save/capture/open, adds deterministic deferred/failing writes,
and supplies explicit missing/schema/view-state responses. No native boundary or
archive integrity claim follows from these fixtures. Native failures, source
content/schema correctness and transactional preservation remain separate gates.

All new images use the existing geometry helper: viewport bounds, container
scrollWidth/clientWidth and no page horizontal overflow. Vertical modal scrolling
is intentional; the source-mode footer is captured after scrolling it into view.
Escape/focus restoration and Cancel/Apply are exercised through the UI.

At writing time the tests are prepared, not executed. Root owns execution and
failure handoff; Quality will independently open the resulting images afterwards.
