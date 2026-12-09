# Phase 26 isolated installer and second-DPI draft

Prepared source only. No installer bundle, install, registry mutation, display-setting
change, formal promotion or OS-association PASS was performed by preparing this plan.

## Immutable input and isolated build

- Input: `src-tauri/target/release/candidates/phase-26-notebook/data-viewer.exe`.
  Root must first identify the final already-verified candidate SHA256. The script
  refuses an existing bundle receipt rather than silently replacing old evidence.
- Local CLI inspected: `node node_modules/@tauri-apps/cli/tauri.js bundle --help`.
  `bundle` packages an already-built executable and does not invoke Cargo build.
- Reproducible override: `fixtures/phase-26/installer.acceptance.conf.json`.
  Previous local-only config here is historical draft and no longer used.
  No shared product config edit.
- Product: **Data Viewer Phase26 Acceptance**, version **0.26.0**.
- Embedded candidate/app identifier: `com.denrew88.data-viewer-phase26-acceptance`.
  Packaging cannot change an EXE's embedded config: use the final acceptance EXE,
  not the formal product executable. Existing native health tests prove its identifier.
- Packaging input: **data-viewer-phase26-acceptance.exe**, initially hash-identical copy.
  Tauri may temporarily patch its `__TAURI_BUNDLE_TYPE_VAR_UNK` marker to `...NSS`
  while making NSIS, then restore the input file. The final NSIS payload must be
  extracted and audited independently: only this exact contiguous3-byte patch is
  allowed, or no change. Original candidate SHA256 always stays unchanged. Source
  and payload SHA256 are separate receipt fields; installed hash must match payload.
  Renaming is necessary: default NSIS silent installation searches/kills processes
  by executable name, not full path. Never package it as `data-viewer.exe` here.
- Target/build products: `.tmp/phase-26/installer/target/release/` only.
  Installer: its `bundle/nsis/*.exe`; NSIS source: `nsis/x64/installer.nsi`.
- `CARGO_TARGET_DIR` is isolated above; existing local `CARGO_HOME`, stable toolchain
  and offline Cargo metadata. `beforeBuildCommand` / `beforeBundleCommand` empty.
  Bundle may require an already-cached NSIS tool; a download failure is a blocker,
  not permission to fetch a new runtime. Do not run concurrently with Root's GUI/build.
- `webviewInstallMode=skip`, no minimum runtime version: no download, installation
  or update of WebView2. Existing actual candidate execution proves WebView2 exists.
- NSIS currentUser + `RequestExecutionLevel user`; no admin. The script explicitly
  rejects elevated execution for all system-changing stages.
- Build audits generated product/manufacturer/main binary/bundle ID/install mode/
  WebView2 skip/three ProgIDs before writing a SHA256 bundle receipt. Root should
  also inspect all generated active registry/file/shortcut operations before install.
- Local CLI2.11.4 embedded template has an unquoted association EXE path, while its
  deep-link command quotes the executable. Shared `src-tauri/windows/installer-hooks.nsh`
  now quotes only the three existing command values in NSIS_HOOK_POSTINSTALL, after
  APP_ASSOCIATE and in the same SHCTX context. BUNDLEID chooses exactly the three
  acceptance or formal classes; unknown IDs fail compilation. Uninstall unchanged.
  Build records raw-template quoting separately and audits effective hook commands,
  source identity, inclusion and post-association order. Verify accepts only
  `"<absolute installed EXE>" "%1"`. This uses the existing registration scope.
- CLI2.11.4 emits configured WebView2 `skip` as `INSTALLWEBVIEW2MODE ""`, not
  literal `"skip"`. Audit requires that exact empty define and empty bootstrapper,
  installer and minimum-version defines: all three install branches and the update
  branch are compile-time false. Read-only Edge runtime version probes remain.
- `-Stage Audit` verifies an already-generated setup without running bundler again.
  It verifies resolved config equivalence and hook/config predating setup, then
  uses already-installed `C:/Program Files/7-Zip/7z.exe` to extract only the exact
  EXE payload under `payload-audit/<setup SHA256>/`. No installer code executes.
  A C# streaming comparator uses1MiB per input buffer, permits only the one marker
  patch, and proves embedded acceptance ID is present once at the same byte offset.
  All other mutation/length changes fail. .NET streaming SHA avoids shell module
  autoload assumptions. No new dependency is downloaded or installed.

Proposed safe dev-check registrations (Root owns `scripts/dev-check.mjs`):

```js
"phase26-installer-syntax": () => [psStep("phase26-installer-syntax", "scripts/phase26_installer.ps1", ["-Stage", "Syntax"])],
"phase26-installer-plan": () => [psStep("phase26-installer-plan", "scripts/phase26_installer.ps1", ["-Stage", "Plan"])],
"phase26-installer-bundle": () => [psStep("phase26-installer-bundle", "scripts/phase26_installer.ps1", ["-Stage", "Build"])],
"phase26-installer-audit": () => [psStep("phase26-installer-audit", "scripts/phase26_installer.ps1", ["-Stage", "Audit"])],
"phase26-installer-snapshot": () => [psStep("phase26-installer-snapshot", "scripts/phase26_installer.ps1", ["-Stage", "Snapshot"])],
"phase26-installer-verify": () => [psStep("phase26-installer-verify", "scripts/phase26_installer.ps1", ["-Stage", "Verify"])],
```

Do **not** add Install/Uninstall/Restore to the existing general dev-check approval:
its contract explicitly excludes installation and security/system-setting changes.
Root should issue a separate concrete system-approval request after all other gates,
covering install + three extension changes + exact rollback/uninstall, once.

## Exact installer touch set

Install directory is fixed, workspace-owned and reparse-free:
`.tmp/phase-26/installer/installed/Data Viewer Phase26 Acceptance/`.
NSIS receives `/S /NS /D=<absolute fixed directory>`; `/D` is last and unquoted as
required by NSIS, and `/NS` suppresses desktop/start-menu shortcuts. Owned directory
must not exist before installation. No automatic existing-install upgrade/uninstall.

All registry accesses below use 64-bit view, matching generated NSIS SetContext.
No HKLM writes; no HKCU protected UserChoice writes:

| Exact HKCU scope | Install operation | Recovery |
| --- | --- | --- |
| `Software\Classes\.dvnb`, `.csv`, `.parquet` | Set default ProgID and `<ProgID>_backup` REG_SZ only | Save value existence/kind/data and complete bounded extension subtree. Restore only these two values; retain unrelated data. Delete empty newly created key only if absent initially. |
| `Software\Classes\DataViewer.Phase26.Acceptance.Notebook` | Description, DefaultIcon default, shell default=`open`, shell\open label, shell\open\command | Must be absent initially. Exact post-install owned-tree receipt; remove only unchanged owned tree. |
| `Software\Classes\DataViewer.Phase26.Acceptance.Csv` | Same | Same |
| `Software\Classes\DataViewer.Phase26.Acceptance.Parquet` | Same | Same |
| `Software\Microsoft\Windows\CurrentVersion\Uninstall\Data Viewer Phase26 Acceptance` | MainBinaryName, DisplayName, DisplayIcon, DisplayVersion, Publisher, InstallLocation, UninstallString, NoModify, NoRepair, EstimatedSize | Must be absent initially; standard uninstaller removes; exact-owned leftovers only. |
| `Software\denrew88\Data Viewer Phase26 Acceptance` | Install directory default; possible Installer Language/Start Menu Folder under generated template | Must be absent initially; standard uninstaller may retain it; exact-owned leftovers only. |
| `Software\Microsoft\Windows\CurrentVersion\Run` value `Data Viewer Phase26 Acceptance` | Install does not create autostart; uninstaller tries to delete this single named value | Must be absent initially. No broad Run-key writes or cleanup. |

`<ProgID>` values are precisely the three independent IDs in the table.
Existing CSV default (observed merged `HCell.Document.csv.130`) is real user state:
temporarily changing extension defaults requires explicit approval and exact recovery.
Snapshots preserve absent default versus empty default, unlike NSIS uninstall alone.
No registered normal Data Viewer ProgID/install key is reused.

Read-only snapshots also cover each extension's:

- `HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.<ext>\UserChoice`
- `HKLM\Software\Classes\.<ext>`

Permission-denied while reading any bounded required key blocks the stage. Never
interpret it as key absent. Protected UserChoice is never deleted, imported or set.
If it changes concurrently, stop and report, never try to recreate its protected hash.
Shell launch can cause normal OS recent-file/OpenWith bookkeeping; this script does
not erase Explorer history or modify unrelated FileExts subkeys.

## Execution after final candidate and separate system approval

1. Root runs syntax, plan, then Build only after final candidate is frozen. Inspect
   generated NSIS scope and receipt; no old formal bundle is overwritten.
2. Snapshot immediately before approved install. Prior target directory, any matching
   ProgID/product/uninstall key in HKCU/HKLM, backup value, or matching Run value means
   **stop**, not overwrite. Snapshot is immutable `registry-before.clixml`.
3. Root performs the separately approved `Install -PermitAssociationChanges` stage.
   Recheck snapshot immediately before install; reject concurrent changes. Never run
   another Viewer acceptance process with the unique executable name concurrently.
4. `Verify`: compare installed SHA256 to strictly audited packaged-EXE SHA256;
   original candidate SHA remains separately unchanged. Compare extension/command
   paths and unchanged UserChoice/HKLM. Record uninstall and manufacturer keys.
   Registry success is **not** actual OS launch success.
5. Root uses real Explorer double-click or ShellExecute on an owned Unicode `.dvnb`
   copy, **not** `installed.exe notebook.dvnb` as substitute. Observe installed PID,
   exact executable path/hash, restored SQL B / successful SQL A48 / block16 / sheets,
   screenshot. Existing UserChoice may override .dvnb: if so stop, report BLOCKED and
   obtain a normal Windows user-default choice; do not bypass protected UserChoice.
6. Exercise installed CSV and Parquet OS routes if Windows UserChoice permits. Existing
   protected CSV UserChoice may intentionally keep Hancom: preserve it and record this
   as preserved route, not fake automatic default takeover. Validate own explicit
   ProgID context route separately if available. Formal product defaults never reused.
7. Close only the installed acceptance process. `Uninstall -PermitAssociationChanges`
   runs the owned uninstaller silently, **no delete-app-data switch**. Script never
   terminates arbitrary user processes. NSIS self-copy may finish asynchronously;
   if a residual file remains, retain it for review; do not recursively delete.
8. `Restore -PermitAssociationChanges`: preflight ALL current trees/defaults first.
   Unexpected or concurrent edits stop before any registry writes. Restore the two
   touched extension values exactly and remove unchanged isolated keys only. Compare
   exact extension trees and unchanged UserChoice/HKLM. No recursive filesystem delete;
   remove empty owned install directory only, keep snapshots/logs/bundles/evidence.
9. Recheck CSV/Parquet default routing matches pre-install (including effective
   UserChoice) and final `.dvnb` prior absent/present state. Standard uninstall's
   `_backup` leftovers alone do not count as restored.

Expected files: EXE, THIRD_PARTY_NOTICES.md, uninstall.exe; actual emitted file set
must be audited. Installed app may create files in the already-used acceptance-ID
app-data/cache; no formal app-data deletion. Do not claim installer recovery of OS
recent-files, caches, or Windows UserChoice; these are outside the mutation scope.

## Actual second Windows DPI procedure (no setting change executed)

Current read-only evidence: one monitor3440×1440, monitor scale100%. Caller-unaware
GetDpiForMonitor=96 is virtualized and does not prove candidate window DPI.
No second physical monitor is available, so browser viewport/DPR emulation is not
equivalent to native Windows scaling.

After concrete approval to temporarily change and restore this monitor's scale:

1. Record currently selected Windows Settings > System > Display > Scale (100%)
   and monitor identity/resolution. Keep normal resolution3440×1440. Do not use
   custom scaling, registry changes, driver changes, or reboot/sign-out options.
2. Launch exact installed acceptance EXE with unique WebView profile, own fixture,
   record PID/path/hash/start time. Run read-only
   `scripts/phase26_dpi_probe.ps1 -OwnedProcessId PID`;
   expected `OsWindowDpi=96`, `OsWindowScalePercent=100`, `MonitorScalePercent=100`,
   HRESULT0. Capture actual WebView `window.devicePixelRatio` and CSS viewport.
3. Through normal Windows Settings UI choose offered **150%** (or125% if150% not
   offered). If Windows demands sign-out or fails, stop, reset offered100%, mark
   second scale BLOCKED. Never pretend `--force-device-scale-factor` meets OS DPI.
4. Move/resize or restart only own installed acceptance app as required for actual
   Windows PerMonitorV2 notification. Probe same owned window: expected144DPI/150%
   (or120DPI/125%). Record native DPI plus WebView DPR; discrepancy is failure to
   investigate, not assumed success. Capture actual layout/no clipping, table/chart/
   SQL controls, actual notebook open/save picker, restore/cancel. Use existing UI
   geometry contract; do not rely only on screenshots or only on browser DPI.
5. Return Windows offered Scale to exact original100% immediately, including on
   test failure. Read-only probe again96DPI/100%; record resolution unchanged and
   setting screenshot. Close only owned acceptance app and continue uninstall/recovery.

Probe uses existing user32/shcore runtime APIs only, no dependencies or writes.
No new persistent permission, Tauri capability or native runtime is needed. Root
must not present prepared source/procedure as observed installed/DPI PASS.
