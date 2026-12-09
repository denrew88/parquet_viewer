# Global left Notebook navigator — approved implementation scope

2026-12-09. User explicitly requested implementing the proposed left structure.
Replace the completed top Notebook bar; keep its proofs/history and all user
work. WholePhase26 remains in progress independently of this bounded UI work.

Notebook is the highest-level workspace. A global left navigator contains
New notebook/Open notebook, vertical Notebooks list, active/dirty/path state
and each row's options. The right side contains that book's retained
Data/SQL/Charts and contextual file/table/sheet navigation. No duplicate top
Notebook tabs/menu/name. Existing document/session/runtime owner/data model,
save/restore/export/source settings/resource limits remain unchanged.

Default220px sidebar, min160/max320, with pointer/keyboard resize, Escape
rollback and double-click220 reset. Docked width also clamps to leave>=800px
for analysis where possible. Folded rail40px; at<=1100 default folded and an
explicit expansion overlays rather than shrinks analysis. Width/fold/drawer
are host session UI, retained across book/view switches, not .dvnb/settings DTO.

Row options may first activate the target book, then open ONLY that book's
Save/Save as/Sources/HTML/Jupyter/Close menu. New/Open remain global direct
actions. Popup must escape list scrolling using fixed/body portal and live
anchor, clamp to viewport and close on target removal/switch. Preserve active
Ctrl+S, Ctrl+Shift+W and Data-file Ctrl+W. Up/Down/Home/End navigate notebooks;
plain navigation/Delete/Backspace in the sidebar cannot mutate table selection
or delete a chart. Maintain connected focus on dismissal/Cancel.

Root owns contracts/common docs/fixed checks/build/native harness/integration.
UI engineer owns product TSX/CSS/state and relevant unit tests, including the
narrow global chart shortcut guard if required. Q owns sidebar test plan,
new sidebar E2E and narrowly superseded old3 E2E helper/geometry contracts.
Other user/worker dirty edits are preserved. Root is sole formatter/check/build
runner. No Cargo/manifest/IPC/security dependency changes; no new agents needed.

Root approves Quality SB01–12 plan with the sidebar-focus safety amendment
before implementation GO. Reuse previous typed/data/export/security/native
ownership proofs. Required new static/unit, browser3 viewport interaction/
geometry/actual image review, applicable full regression once after freeze,
and real Tauri row Open/Save/Cancel/layout validation. No lowering first-row
18px clearance or callback/owner assertions.

New separate candidate phase-26-notebook-sidebar. Preserve formal176B5037,
oldmulti97627, tabs2C5F, latestUI5473, current live21144/9561, original manual
9554 and source/preview files. Native new proof uses its own process/port.
No formal promotion or wholePhase26 completion until their separate gates.
