# Actual native HTML export — independent offline review

Quality reviewed Root's actual final-candidate export and offline execution,
without rerunning GUI/build/tests or editing implementation.

- Native UI export log: `2026-12-06T13-45-18-221Z-phase26-native-export-resume.log`.
- Actual file: `.tmp/phase-26/native/analysis.html`,643508 bytes.
- SHA256: `49e229a7f1bb2d178ab4b1be95b14e763f63b707f8dfbf74fa3219716bea478e`.
- Offline result: `.tmp/phase-26/offline-html/49e229a7f1bb2d17/results.json`,
  Root fixed `phase26-offline` task at13:45:59. Chromium file://, offline context,
  HTTP abort guard,0 network attempts,0 page/console errors.
- This is the six-chart portable analysis opened after process restart and absent
  original path hints, not a derived preview or browser mock.

All8 actual screenshots were opened with the image-view tool: each of six cards,
the entire sheet and the scatter hostile-label tooltip. The two-column card
layout/titles/actions/axes/counters and metadata are readable, without unexpected
overlap or clipping at1440×900. Whole-sheet vertical scrolling is intentional.

| Evidence | Independent result |
| --- | --- |
| Scatter/line |48 valid/0 excluded,48 displayed points; actual outlier at id48/amount10000 visible. |
| Histogram |48 valid/0 excluded,9 displayed bins, file source sales.csv; extreme final bin visible. |
| Box |16-row saved selection,4 groups; custom box marks/quantiles painted. |
| Violin |48 valid/0 excluded,4 groups; custom density/central/outlier marks painted. |
| Bar |48 valid/0 excluded,4 sums; all category names visible. |
| Provenance |Saved executed SQL A visible on SQL/block cards; editor B never substituted. Result capture12:43:56 differs explicitly from recalculated file histogram13:45:21 and export13:45:23. |
| Included-data disclosure |Top notice explicitly states entire calculated overview regardless of initial view, local-only zoom/pan/tooltips, no app detail queries/group search, sample/summary rows may be incomplete. Each exact dataset is labelled. |
| Local interaction |Harness uses actual colored marks to hover and actual rectangle pointer drag/Shift drag; plot hashes change for zoom/pan and restore exactly after Reset saved view. Full included data action checks displayed valid/excluded counts. |
| Injection |Hostile payload actually present, tooltip displays the literal closing/opening script text, global sentinel remains absent, no injected img/iframe/object/embed/script-src or network. This closes the actual hostile-input case, rather than inferring it from a clean fixture. |

The actual JSON payload was independently inspected from the file. It has only
the selected Analysis sheet and6 cards, bindings are null and portable column
dataset IDs are `included-data`. The actual path-disabled export contains logical
descriptions (SQL result, Saved selection, sales.csv(csv)), not source absolute
paths. Point labels and SQL are intentionally included in this export.

Source review of `exportHtml.test.ts` verifies opt-out tests inspect serialized
payload and built HTML for absent private label/SQL/path, preserve caller data,
escape hostile script delimiters, and distinguish current detail from included
overview. Those passed unit results support privacy serialization; this actual
file itself does not exercise labels/SQL disabled. No actual view with different
detail/overview row counts or sampled=true was used in this small six-chart file.

T028/T031 PASS for actual six-kind/offline/hostile contract. T029 actual pointer
actions PASS; detail/overview divergence and sampling behavior rely on separate
unit/scale evidence. T030 display/scope/path exclusion PASS with serialized
opt-out unit evidence kept distinct from actual user choices. T032 native export
success PASS; cancellation/fault/immutable-export acceptance is separate from a
successful file and remains linked to lifecycle/transaction tests and native
cancel checks. This is not Phase completion or formal artifact promotion.

## Final candidate6 repeat

The actual native final HTML is now SHA256
`5eefabe5cf6d2039305f490027f94bf222e24cd930dfc5349158d492fc137d4e`.
The14:38:07 actual offline report again passes6 kinds, pointer hover/rectangle
zoom/Shift pan/reset/full, hostilePayloadPresent and sentinel unchanged, with0
network/errors. Quality actually opened all8 final images; all are readable with
correct48/16 counts, original SQL A and capture/export times. This is a final
source repeat, not reuse of the earlier49e229… visual evidence. The details of
privacy-layer coverage and included-data scope above still apply.
