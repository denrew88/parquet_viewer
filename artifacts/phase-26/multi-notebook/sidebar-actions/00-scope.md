# Notebook row actions and chart card selection — bounded Phase26 follow-up

User requests: Notebook row right-click exposes the same six owner-bound actions
as ⋯, a direct row Close button, and chart selection from non-plot card space.
Preserve current sidebar-final candidate/live12132/9571, first22364/9570, earlier
windows, formal176B5037 and all existing dirty source/user edits.

Notebook: expanded rows show a dedicated Close notebook button using existing
closeTab/unsaved guard. Right-click any row activates only that book, opens its
existing menu near pointer with viewport clamping, and preserves its callbacks,
busy guards and connected focus. Support visible folded-rail row context menu;
close/options buttons may remain hidden in40px rail. No browser native menu.
Keyboard context-menu activation should use the same row actions. Menu closes
on owner removal/switch/scroll; no stale popup or focus into inactive/hidden row.
No new delete shortcut, persisted fields, IO/API/security/dependency changes.

Chart: inspect existing card shell selection guard. Select from blank header,
card padding/border/footer and other noninteractive non-plot shell space. Keep
plot content, zoom/pan controls, export/settings buttons and resize/drag handles
on their existing actions; do not create extra selection callbacks or drag/zoom.
Preserve focus for keyboard Delete/context actions and existing selections.

Root owns chart implementation/unit, common docs/fixed checks/build/native and
integration. Existing UI agent owns src/notebook product and its units; Quality
owns preimplementation test plan/new E2E and independent review. Not alone:
preserve all other edits; no overlap in product ownership. Root alone runs all
commands/format/build; no concurrent Cargo/formatter; no App-heavy units during
build/full browser. Quality plan approval precedes implementation GO.

Required bounded unit/static,3viewport interaction/geometry/actual screenshots,
existing owner/close/focus/resize regression, applicable whole frontend/browser
once after convergence, then one separate candidate build and real native
right-click/direct Close Cancel/chart shell interactions. Reuse Rust/data/math/
storage proofs. Draft only; wholePhase26/manualOSdrop/association/DPI/promotion
remain separate. No formal executable/artifacts replacement is authorized.
