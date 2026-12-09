# Phase 26 browser UI independent visual/geometry review

Date: 2026-12-06. Reviewer: Quality Agent. Scope is browser mock UI only.
Source run: `artifacts/dev-check/2026-12-06T11-56-50-944Z-phase26-e2e.log`.
The run passed 12 cases: four scenarios at each of three viewports. Quality read
the log and independently opened all nine captured images below; it did not
duplicate the suite execution.

## Observed results

| State | 1440×900 | 1024×768 | 800×600 |
| --- | --- | --- | --- |
| Notebook menu | PASS | PASS | PASS |
| Save notebook options | PASS | PASS | PASS |
| Unsaved notebook changes | PASS | PASS | PASS |

All images were opened with the image-view tool, rather than inferred from test
success. Menu items, dialog headings, body text, checkboxes and footer buttons are
readable with consistent fonts, spacing and contrast. No new overlap or clipping
was observed. The menu overlay intentionally covers the underlying workspace.
The minimum toolbar intentionally truncates notebook status with an ellipsis;
its controls remain visible. The compact/minimum toolbar hides the brand text.

The save dialog lists three mock source versions, including two identical file
names; paths are available by hover as implemented. This review does not establish
correct native paths, byte estimates or payload inclusion. Its checkbox state
and visible source list are browser-double data.

## DOM geometry reviewed

Measurements come from the nine sibling `*-geometry.json` files. Every listed
container has scrollWidth equal to clientWidth, and its bounds remain within the
viewport. The corresponding E2E also asserts no unexpected page horizontal
overflow and focus restoration when the menu is dismissed.

| State | Viewport | Bounds (x,y,width,height), CSS px | scroll/client width |
| --- | --- | --- | --- |
| Menu | 1440×900 | 989.84,50.5,210,252 | 208/208 |
| Menu | 1024×768 | 573.84,50.5,210,252 | 208/208 |
| Menu | 800×600 | 369.5,50.5,210,252 | 208/208 |
| Save options | 1440×900 | 410,218.39,620,463.20 | 620/620 |
| Save options | 1024×768 | 202,152.39,620,463.20 | 620/620 |
| Save options | 800×600 | 90,74.39,620,451.20 | 620/620 |
| Unsaved prompt | 1440×900 | 410,367,620,166 | 620/620 |
| Unsaved prompt | 1024×768 | 202,301,620,166 | 620/620 |
| Unsaved prompt | 800×600 | 90,223,620,154 | 620/620 |

## Image locations actually reviewed

For each suffix `desktop-wide`, `desktop-compact`, and `desktop-minimum`:

- `test-results/phase26-notebook-T-P26-009-b6ac5-ons-without-layout-overflow-{suffix}/phase26-menu.png`
- `test-results/phase26-notebook-T-P26-009-d28d8-tion-preserves-the-analysis-{suffix}/phase26-save-options.png`
- `test-results/phase26-notebook-T-P26-010-08403--without-losing-state-early-{suffix}/phase26-unsaved.png`

The fourth browser scenario, successful SQL A plus editor B through Save/New/Open,
passed assertions in all three viewports but did not capture an additional image.
It is not claimed as a separately visually reviewed SQL screenshot.

## Remaining scope

T-P26-041 remains PARTIAL overall. This review covers the three states above.
New export privacy/scope controls, operation progress/error/conflict, Locate/
Source changed and saved-view review UI need their own interaction/geometry/
visual evidence at the applicable viewports. Native dialogs, close requests,
restart, reconnection and file association are separate Tauri/OS gates. No native
or offline HTML/Jupyter PASS follows from these browser screenshots.

Images and raw geometry stay local; no screenshot or generated JSON was added
to Git by Quality.
