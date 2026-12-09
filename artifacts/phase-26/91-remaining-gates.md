# Remaining unique Phase 26 acceptance gates

Independent review, 2026-12-06. This is a focused execution inventory, not a new
test standard or request to rerun passed suites. All43 original IDs remain in
10-test-plan; an ID may span several gates below. Root's latest integration
records native8 checkpoints PASS, but actual HTML export currently fails before
the picker. Evidence from that saved analysis must continue through the exports.

## Reuse without repetition

- Original frontend1015 tests, targeted notebook/wire/delegation retries, and
  full browser371 runnable instances plus4 preexisting skips already provide
  unit/regression evidence. Additional UI12 instances and33 latest image/geometry
  records plus original9 images close browser T041. Do not rerun for this review.
- Real Rust independent malformed model/archive/path corpus, allocation/depth
  guards, resized-card/duplicate-JSON tests, and staged block-conflict rollback
  are already exercised. The cross-process transaction test holds a real child
  writer lock, rejects a second writer, kills the child after staged sync, checks
  old bytes, recovers only the recorded partial, and commits a complete target.
  Reuse that result for T014/T016 rather than constructing another lock harness.
- Rust storage-full copy injection verifies previous-target preservation and1MiB
  requests. The in-process cancel/conflict unit checks precommit cancellation and
  external target mutation. These do not prove cancellation during every real
  snapshot/hash/open phase, nor crash at every pre/post-replace checkpoint.
- Native8 covers A48/B draft, actual Open/Save-cancel pickers, dirty New/native
  close cancellation, fresh process/profile restore, malformed open preservation,
  unchanged-content moved Locate, and embedded copied notebook with hints absent.
  Native creation of that analysis is explicitly real Rust IPC, not UI creation.
- Python18 numeric-oracle comparisons+6 views and4 IO tests remain calculation/IO
  evidence. They are not executed generated notebooks or offline HTML evidence.

## Focused unfinished work, grouped to avoid duplicate runs

| Gate | Original IDs | Reuse / exact remaining check | Existing execution path / owner |
| --- | --- | --- | --- |
| G01 Same-analysis real exports | 028–035,039 | Continue the recorded portable notebook, fix existing pre-picker failure, export actual six-chart HTML and both Jupyter modes. Check export-target picker cancellation and a real existing target on retry without erasing previous valid output. Preserve original run/hash/provenance chain. | Existing `phase26-native-export-resume`/native harness continuation; Root/Platform |
| G02 Offline HTML interaction/privacy/injection | 028–032,039 | Run actual native HTML with offline file:// harness. Six kinds/custom renderer, exact SQL A/settings/counts, current/reset/full included view, pointer hover/box zoom/Shift pan,0network/errors. Seed already contains hostile script strings; require sentinelPresent=true for injection coverage. Inspect SQL/path/label opt-out payload separately from display checkbox tests. | `phase26-offline`; Q harness/Root execution; saved bytes and screenshots reviewed independently |
| G03 Fresh Jupyter actual bundle execution | 033–038,039 | Execute both native ZIPs with documented command in prepared isolated environment; verify initial unexecuted counts/outputs, relative data/package versions, six-kind parity, then changed SQL/settings whole-cell rerun. No-original current-results must work. Confirm hostile text fixture is actually included before declaring injection coverage. | `phase26-jupyter-integration`, existing integration script; Root/Q review |
| G04 Remaining native schema/capture checkpoints | 004,011,020,021,027 | Existing native harness currently stops at export, so its later schema-change explicit-acceptance and capture-ACK→release-original-owners→six frozen compute→save checkpoints have not run. Continue them separately if export retry skips this tail. Add result/block owners/storage-before/after assertions instead of assuming release success. | Existing final two records in `scripts/phase26_native.mjs`; Platform |
| G05 Full typed/mixed/read-settings roundtrip | 003,006,007,021,037 | Native analysis currently uses two ordinary CSVs. Reuse generated typed8 boundary Parquet plus source CSV-profile fixtures: int64/uint64/decimal38,18/ns timezones/NULL-empty/duplicate-empty names/order must survive .dvnb snapshot+restore and current-result bundle. Reuse Rust/Python precision tests for computation; add exact raw-type+ordinal integrated checks only. Native views require nonempty filter/sort/order/hidden/width/zoom/settings roundtrip, not just default views. | Existing fixtures + focused actual native IPC record; Root/Data/Platform |
| G06 Optional results/orphans/follow semantics | 004,005,011,037 | Current seed includes ordinary result=true and pinned/block dependencies. Test includeLastResults=false with a second unpinned last result: omitted result gets explicit Run state; mandatory pinned/block survive originals absent. Run a changed SQL in restored app: follow changes, pinned/block stay fixed; closed-source/tab provenance remains. No separate full suite needed. | Reuse native seed/capture infrastructure + adapter units; focused native checkpoint |
| G07 Source capture identity/mutation races | 011,012,020 | Current native capture tail proves release protection, not in-flight edit/rerun/card-delete dirty-revision or same-size+mtime source replacement. At a deterministic barrier mutate own fixture before/during source materialization, restore timestamps, assert hash detection/old target intact. Capture revision must match A/settings-at-start while editor B/later deletion stays dirty. | Reuse capture leases + own fixture; narrow service barrier test/native record, not broad stress |
| G08 Atomic cancel/fault/crash gaps | 013–016,018,027,032 | Reuse existing child crash+ENOSPC+precommit/external conflict tests. Audit uncovered branch/checkpoint matrix, then add only missing cancellation during hash/snapshot/open and pre/post-flush/replace with old-or-new complete target. Existing corrupt open only checks a trivial malformed ZIP; late valid-manifest/bad-snapshot or cancelled staged open must preserve current graph/storage. | Existing transaction/staged service tests, scale cancel; Root targeted tests |
| G09 Windows real reparse source/destination | 024,026 | Pure spelling tests are not an actual Windows junction. New bounded local-only fixture checks explicit reparse rejection before source decode, unchanged live result/editor, existing target hash and no new destination/lock/stage. No UNC/device actual IO. | `scripts/phase26_reparse.mjs`, Root registration pending |
| G10 Scale resource/cancel acceptance | 023,027,040 | Execute prepared1M/10M typed and1GiB original scenarios; time/capture+write+open+export, scope RSS/private/CPU/process IO/temp,256MiB archive allowance and1MiB/8MiB IO/type-batch bounds. Cancel only counts if running write observed; fast success is not cancel PASS. Repeat last-owner cleanup at scale. Review prior lifetime peaks separately from scope increase, partial counter coverage and native transient children. | Existing `phase26-scale-typed`, `phase26-scale-original`, `phase26-scale-exports`; no re-generation |
| G11 Installed OS route/DPI and close guard completion | 009,010,042 | CLI startup is proven; actual installed `.dvnb` association/OS double-click is not. Check installer registration under approved installation scope and preserved CSV/Parquet routes. Existing native close cancelled only; save/discard success/error/cancel paths need focused native confirmation if no equivalent platform evidence. Record current DPI and required second supported scaling. | Platform native/installer gates; no browser substitute |
| G12 Final evidence/revision closure | 001,008,018,025,026,043 | Reconcile current logs with43 IDs, exact candidate SHA/version and source revision. Review latest security/resource caps and TS/Rust DTO boundary parity corpus; avoid marking unobserved off-by-ones PASS. Run only checks impacted by later fixes, retain earlier full regression evidence/known ignored counts. Finish usage/limits/format docs and independent final finding audit. | Root coordinates; Q final table. Formal artifact promotion remains a separate approval. |

This inventory does not assert every unexecuted subcase requires a fresh GUI run:
deterministic Rust/TS units are preferable for branch faults/races, while actual
native/archive/export type boundaries and OS routes retain their required layer.
Root may attach already-existing exact evidence to close a subcase; it must not
reduce the expected behavior or combine unrelated mock successes into G01/G039.

## Reparse fixture safety and IPC contract

- `fixtures/phase-26/reparse_archive.py` copies only the known external native
  fixture. workspace<=16MiB,4096 entries, source ZIP<=128MiB, payload chunk1MiB.
  Only sources[0].path changes to an internal junction; no unsafe entry names or
  network paths are created and no entries are extracted.
- `scripts/phase26_reparse.mjs --prepare` exclusively creates a UUID-owned run,
  local target+link,5-byte invalid CSV and33-byte existing destination. An actual
  junction is verified with lstat/realpath. This is preparation, never native PASS.
- `--native` launches only the isolated candidate helper on port9537, opens and
  commits the known good included notebook, holds a valid capture, preserves a
  real SQL result and actual editor sentinel. Owned picker grants the patched
  notebook. notebook_open must fail with the explicit reparse error under current
  service policy. notebook_write of existing/new paths through the junction must
  produce the same guard error, not a later capture/grant/parser error.
- The current `open_inner` explicitly validates every source before allocating
  staging or decoding data; a future deliberate disabled-source contract would
  instead require unsafe runtime/page/table absent and no commit. Merely accepting
  an unsafe readable runtime would fail both contracts.
- Before/after target listing and SHA256 checks verify byte preservation/new-file0.
  Exact guard error+code ordering do not pretend to be OS read tracing/TOCTOU proof.
- Cleanup validates own bounded path, lstat link and resolved target then performs
  nonrecursive rmdir(link) only. Target, evidence and generated archive stay local.
  Link privilege errors are reported to Root as BLOCKED, never escalated by Q.

## Evidence update after final candidate4, 13:45 exports

The inventory above is historical planning, not the current PASS ledger.
Quality's latest evidence/43-ID statuses are in90-review.md.

- G01 successful native UI export continuation PASS for HTML and both ZIP files
  from the same portable analysis; cancellation/failure branches remain separate.
- G02 actual native HTML offline rendering/actions/hostile injection PASS. All8
  images and actual serialized payload independently examined; opt-out privacy
  uses passed serialized-output units in addition to the path-disabled actual file.
- G05 actual native typed8/13column precision+profile+nondefault view/zoom and
  current-result bundle oracle PASS. Full notebook execution remains G03.
- G07 deterministic real-service immutable capture/rerun/delete/revision and
  same-size/mtime mutation/hash diagnostics PASS in5 lifecycle tests. The larger
  native owner-release/storage tail remains G04 rather than being double counted.
- G08 late-valid-archive/bad-snapshot rollback, post-data snapshot/copy/extract
  cancellation, managed lease cleanup and late-success Cancel PASS. Record exact
  crash/checkpoint coverage honestly; large native cancel and export-specific
  cancellation/failure remain unclosed.
- G09 actual native junction-source/old+new destination rejection and raw result/
  editor/target preservation/link-only cleanup PASS; no OS read-trace/TOCTOU claim.
- G03/G04/G06/G10/G11 and finalG12 still await their separately assigned evidence.
  Python40+6 replaces the earlier18+6 numeric oracle, not an additional58-case set.
