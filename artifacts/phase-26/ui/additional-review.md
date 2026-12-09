# Additional browser UI review — first run

Source: `artifacts/dev-check/2026-12-06T12-09-22-410Z-phase26-e2e.log`.
Result:9 passed,3 failed. All3 failures are the HTML-sharing scenario's modal
focus return assertion, before reaching Jupyter mode. Test expectations were not
weakened. Quality examined the log/error contexts and product focus implementation.

All21 captured images were actually opened with the image-view tool.45 local
files(images, geometry, failure contexts) were preserved under
`additional-2026-12-06T12-09-22/` before a retry can replace test-results.

| State | Wide | Compact | Minimum | Independent observation |
| --- | --- | --- | --- | --- |
| Write progress | Visual PASS | Visual PASS | Visual PASS | Text and Cancel readable; intentional global toast overlay. |
| Write error | Visual PASS | Visual PASS | Visual PASS | Full message and dismiss action readable; draft remains shown. |
| External-write conflict | Visual PASS | Visual PASS | Visual PASS | Save as/reopen remedy fits and remains readable. |
| Missing source | Visual PASS | Visual PASS | FAIL | In800×600, fixed diagnostics overlap the central Retry button. |
| Changed-source confirmation | Visual PASS | Visual PASS | Visual PASS | Source-version/provenance notice and both actions readable. |
| Review saved view modal | Visual PASS | Visual PASS | Visual PASS | Old name/ordinal/type, combobox and actions fit. Behind it, paused-view banner is clipped in compact/minimum. |
| HTML sharing modal | Visual PASS | Visual PASS | Visual PASS | Scope warning, mandatory column, privacy controls and footer readable. Functional focus gate fails after Escape. |
| Jupyter source-mode modal | NOT REACHED | NOT REACHED | NOT REACHED | Execution stopped at HTML focus assertion. |

## Returned product findings

1. **MEDIUM focus:** menu action unmounts its focused menu item before Modal's
   mount effect records the previous element. Escape therefore does not return
   focus to Notebook. UX reports a minimal menu-trigger focus fix and14 unit
   passes; the original3-viewport assertion still needs its retry.
2. **MEDIUM overlap:** minimum missing-source diagnostics lie approximately at
   y397–464 while central Retry occupies y379–412. The lower part of the button
   is obscured. Root assigned the display/action correction to UX.
3. **MEDIUM clipping:** the paused-view banner's first line, including the fact
   that the new source is unfiltered, is clipped below the Data/Schema/Metadata
   strip in compact/minimum review images. Root was notified for one grouped fix.

The general landmark bounds helper did not detect the cross-element overlap or
ancestor text clipping. Quality added explicit assertions to the owned E2E:
notice-versus-Retry bounding boxes, and paused text fully inside overflow-clipping
ancestors before opening review and after Cancel. These tests have not been run
at the time of this note. They preserve the existing UI contract.

The source/view mocks intentionally supply missing and changed-schema responses.
The background SQL22 mock's known CSV-preparation warning is not a native input
defect. None of these browser results proves actual file IO, schema restoration,
source hashes, transaction preservation, OS dialogs or native process restart.

## Latest retry — browser scope PASS

Source: `artifacts/dev-check/2026-12-06T12-19-15-362Z-phase26-e2e.log`.
Result:12/12 passed, unchanged prior focus criteria plus explicit diagnostics/Retry
nonoverlap and paused-label ancestor clipping assertions. No Quality test rerun.
All33 latest screenshots were opened individually in small batches and all33
geometry files examined.66 evidence files are preserved locally in
`additional-2026-12-06T12-19-15/`.

| Latest state | Wide1440×900 | Compact1024×768 | Minimum800×600 | Observation |
| --- | --- | --- | --- | --- |
| Write progress | PASS | PASS | PASS | Progress and Cancel readable; draft retained. |
| Write error | PASS | PASS | PASS | Full failure explanation and dismissal readable. |
| External-write conflict | PASS | PASS | PASS | Complete Save as/reopen remedy fits. |
| Missing source | PASS | PASS | PASS | Diagnostics occupy reserved row below toolbar; Retry is unobscured. |
| Changed-source confirmation | PASS | PASS | PASS | Version warning and explicit actions fit. |
| Paused view, before review | PASS | PASS | PASS | Complete bold first line and review/discard controls visible. |
| Paused view, after Cancel | PASS | PASS | PASS | Pause and unfiltered-source notice retained without clipping. |
| Review saved view | PASS | PASS | PASS | Saved name/ordinal/type, mapping and actions readable. |
| HTML sharing | PASS | PASS | PASS | Dataset-versus-initial-view explanation and privacy controls visible. |
| Jupyter sharing | PASS | PASS | PASS | Full-original disclosure and mandatory SQL clear; minimum intentionally scrolls. |
| Jupyter footer | PASS | PASS | PASS | Footer buttons and required-column list reachable inside modal. |

Measured modal width is620px in all viewports, x410/202/90. HTML height527px
(wide/compact),515px(minimum). Jupyter height721.5px(wide/compact),568px(minimum),
with y16 and bottom584 in minimum; internal vertical scrolling is intentional.
Review-view height278.5px(wide/compact),247px(minimum). Changed-source height218px
(wide/compact),206px(minimum). Diagnostics row begins y56 and height64.59px;
no central action overlap remains. Toast heights44px and widths272.66/508.92/584.16px
fit even at800px. Measured containers have matching client/scroll widths.
Paused inline strong has client/scroll width0 by inline semantics; explicit
ancestor clipping assertions and images verify its21px text bounds instead.

The three MEDIUM browser defects above are resolved. No new geometry/focus
blocker was found. One nonblocking LOW copy observation remains: Jupyter rerun's
shared footer says 'HTML can explore included data and cannot query the complete
original file', while its mode-specific section correctly says originals are
shared in full. It should eventually use mode-specific wording to avoid mixing
the two export modes. Root was informed; Quality did not edit the product.

The mock CSV-preparation notification in paused-view backgrounds is an existing
browser-double limitation, not evidence about native CSV restore. Browser PASS
is limited to T-P26-041 and display/interaction portions of linked IDs. It does
not prove actual file IO, transactional preservation, source hashes, native
process restart, offline exported HTML or generated notebook execution.
