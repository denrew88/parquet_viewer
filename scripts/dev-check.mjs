// Stable entry point for explicitly scoped, local development checks.
// No arbitrary shell, installs, Git index/history changes, deployment, or policy changes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;
const draftBinary = path.join(root, "artifacts/experiments/csv-native-parquet/data-viewer.exe");
const validationBinary = fs.existsSync(draftBinary) ? draftBinary : path.join(root, "src-tauri/target/release/data-viewer.exe");
const viewCandidate = path.join(root, "src-tauri/target/release/candidates/phase-20-utf8-view/data-viewer.exe");
const scripts = {
  backend: "artifacts/phase-20/storage-pressure/run_checks.ps1",
  build: "artifacts/phase-20/native/build.ps1",
  native: "artifacts/phase-20/storage-pressure/native_files.mjs",
  playwright: "node_modules/@playwright/test/cli.js",
};
const nodeStep = (name, entry, args = [], env = {}) => ({
  name, program: node, args: [entry, ...args], env,
});
const psStep = (name, entry, args = []) => ({
  name, program: "powershell", args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", entry, ...args], env: {},
});
const phase23Rust = (stage) => psStep(`phase23-${stage}`, "scripts/phase22_checks.ps1", ["-Phase", "23", "-Stage", stage]);
const phase24Rust = (stage) => psStep(`phase24-${stage}`, "scripts/phase22_checks.ps1", ["-Phase", "24", "-Stage", stage]);
const phase25Rust = (stage) => psStep(`phase25-${stage}`, "scripts/phase22_checks.ps1", ["-Phase", "25", "-Stage", stage]);
const frontendBuild = () => nodeStep("frontend-build", "node_modules/vite/bin/vite.js", ["build"]);
const tasks = {
  "phase26-native": () => [nodeStep("phase26-native", "scripts/phase26_native.mjs")],
  "phase26-readable-build": () => [psStep("phase26-readable-build", "scripts/phase26_checks.ps1", ["-Stage", "readable-build"])],
  "phase26-human-build": () => [psStep("phase26-human-build", "scripts/phase26_checks.ps1", ["-Stage", "human-build"])],
  "phase26-multi-build": () => [frontendBuild(), psStep("phase26-multi-build", "scripts/phase26_checks.ps1", ["-Stage", "multi-build"])],
  "phase26-tabs-build": () => [frontendBuild(), psStep("phase26-tabs-build", "scripts/phase26_checks.ps1", ["-Stage", "tabs-build"])],
  "phase26-ui-build": () => [frontendBuild(), psStep("phase26-ui-build", "scripts/phase26_checks.ps1", ["-Stage", "ui-build"])],
  "phase26-sidebar-build": () => [frontendBuild(), psStep("phase26-sidebar-build", "scripts/phase26_checks.ps1", ["-Stage", "sidebar-build"])],
  "phase26-sidebar-native": () => [nodeStep("phase26-sidebar-native", "scripts/phase26_sidebar_native.mjs")],
  "phase26-sidebar-final-build": () => [frontendBuild(), psStep("phase26-sidebar-final-build", "scripts/phase26_checks.ps1", ["-Stage", "sidebar-final-build"])],
  "phase26-sidebar-final-native": () => [nodeStep("phase26-sidebar-final-native", "scripts/phase26_sidebar_native.mjs", ["--final"])],
  "phase26-actions-chart-format": () => [nodeStep("phase26-actions-chart-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/chart-workspace/ChartCard{,.test}.tsx", "src/chart-workspace/ChartWorkspace.test.tsx"])],
  "phase26-actions-format": () => [nodeStep("phase26-actions-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/notebook/**/*.{ts,tsx,css}", "src/chart-workspace/ChartCard{,.test}.tsx", "src/chart-workspace/ChartWorkspace.test.tsx", "e2e/phase26-workspace-actions.spec.ts"])],
  "phase26-actions-unit": () => [nodeStep("phase26-actions-unit", "node_modules/vitest/vitest.mjs", ["run", "src/notebook", "src/chart-workspace/ChartCard.test.tsx", "src/chart-workspace/ChartWorkspace.test.tsx", "--maxWorkers=2"])],
  "phase26-actions-build": () => [frontendBuild(), psStep("phase26-actions-build", "scripts/phase26_checks.ps1", ["-Stage", "actions-build"])],
  "phase26-actions-native": () => [nodeStep("phase26-actions-native", "scripts/phase26_sidebar_native.mjs", ["--actions"])],
  "phase26-actions-fixed-build": () => [frontendBuild(), psStep("phase26-actions-fixed-build", "scripts/phase26_checks.ps1", ["-Stage", "actions-fixed-build"])],
  "phase26-actions-fixed-native": () => [nodeStep("phase26-actions-fixed-native", "scripts/phase26_sidebar_native.mjs", ["--actions-fixed"])],
  "phase26-friendly-build": () => [frontendBuild(), psStep("phase26-friendly-build", "scripts/phase26_checks.ps1", ["-Stage", "friendly-build"])],
  "phase26-friendly-final-build": () => [frontendBuild(), psStep("phase26-friendly-final-build", "scripts/phase26_checks.ps1", ["-Stage", "friendly-final-build"])],
  "phase26-friendly-final-native": () => [nodeStep("phase26-friendly-final-native", "scripts/phase26_friendly_native.mjs", ["--final"], { PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers") })],
  "phase26-friendly-final-native-analysis": () => [nodeStep("phase26-friendly-final-native-analysis", "scripts/phase26_friendly_native.mjs", ["--final", "--analysis"], { PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers") })],
  "phase26-friendly-final-native-finish": () => [nodeStep("phase26-friendly-final-native-finish", "scripts/phase26_friendly_native.mjs", ["--final", "--finish"], { PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers") })],
  "phase26-friendly-native": () => [nodeStep("phase26-friendly-native", "scripts/phase26_friendly_native.mjs", [], { PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers") })],
  "phase26-friendly-native-analysis": () => [nodeStep("phase26-friendly-native-analysis", "scripts/phase26_friendly_native.mjs", ["--analysis"], { PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers") })],
  "phase26-friendly-native-finish": () => [nodeStep("phase26-friendly-native-finish", "scripts/phase26_friendly_native.mjs", ["--finish"], { PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers") })],
  "phase26-friendly-native-syntax": () => [{ ...nodeStep("phase26-friendly-native-syntax", "--check", ["scripts/phase26_friendly_native.mjs"]), entry: "scripts/phase26_friendly_native.mjs" }],
  "phase26-friendly-format": () => [nodeStep("phase26-friendly-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/notebook/**/*.{ts,tsx,css}", "src/App{,.test}.tsx", "src/sql-workspace/SqlWorkspace.tsx", "e2e/**/*.ts"])],
  "phase26-sidebar-syntax": () => [
    { ...nodeStep("phase26-sidebar-syntax", "--check", ["scripts/phase26_sidebar_native.mjs"]), entry: "scripts/phase26_sidebar_native.mjs" },
    { ...nodeStep("phase26-native-client-syntax", "--check", ["scripts/phase26_native_client.mjs"]), entry: "scripts/phase26_native_client.mjs" },
  ],
  "phase26-sidebar-format": () => [nodeStep("phase26-sidebar-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/notebook/**/*.{ts,tsx,css}", "src/App{,.test}.tsx", "src/sql-workspace/SqlWorkspace.css", "e2e/phase26-notebook-sidebar.spec.ts", "e2e/phase26-notebook.spec.ts", "e2e/phase26-multi-notebook.spec.ts", "e2e/phase26-notebook-ui.spec.ts", "e2e/phase22-editor-layout.spec.ts"])],
  "phase26-sidebar-unit": () => [nodeStep("phase26-sidebar-unit", "node_modules/vitest/vitest.mjs", ["run", "src/notebook", "src/App.test.tsx", "--maxWorkers=2"])],
  "phase26-ui-native": () => [nodeStep("phase26-ui-native", "scripts/phase26_tabs_native.mjs", ["final"])],
  "phase26-tabs-format": () => [nodeStep("phase26-tabs-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/notebook/NotebookControls.css", "e2e/phase26-multi-notebook.spec.ts", "e2e/phase26-notebook-ui.spec.ts"])],
  "phase26-tabs-syntax": () => [{ ...nodeStep("phase26-tabs-syntax", "--check", ["scripts/phase26_tabs_native.mjs"]), entry: "scripts/phase26_tabs_native.mjs" }],
  "phase26-tabs-native": () => [nodeStep("phase26-tabs-native", "scripts/phase26_tabs_native.mjs", ["show"])],
  "phase26-tabs-preview": () => [{ name: "phase26-tabs-preview", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["fixtures/phase-26/notebook_preview.py"], env: {} }],
  "phase26-menu-preview": () => [nodeStep("phase26-menu-preview", "scripts/phase26_menu_preview.mjs")],
  "phase26-multi-fixtures": () => [{ name: "phase26-multi-fixtures", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["fixtures/phase-26/multi_notebook.py"], env: {} }],
  "phase26-multi-native": () => [nodeStep("phase26-multi-native", "scripts/phase26_multi_native.mjs")],
  "phase26-multi-drop-prepare": () => [nodeStep("phase26-multi-drop-prepare", "scripts/phase26_multi_native.mjs", ["prepare-drop"])],
  "phase26-multi-drop-verify": () => [nodeStep("phase26-multi-drop-verify", "scripts/phase26_multi_native.mjs", ["verify-drop"])],
  "phase26-multi-integration": () => [{ name: "phase26-multi-integration", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["scripts/phase26_multi_integration.py"], env: {} }],
  "phase26-multi-offline": () => [nodeStep("phase26-multi-offline", "scripts/phase26_multi_offline.mjs", [], { PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers") })],
  "phase26-multi-syntax": () => [...["scripts/phase26_multi_native.mjs", "scripts/phase26_multi_offline.mjs"].map((entry, index) => ({ ...nodeStep(`phase26-multi-syntax-${index}`, "--check", [entry]), entry })), { name: "phase26-multi-python-syntax", entry: "scripts/phase26_multi_integration.py", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["-m", "py_compile", "scripts/phase26_multi_integration.py", "fixtures/phase-26/multi_notebook.py"], env: {} }],
  "phase26-multi-ui-unit": (filter) => [nodeStep("phase26-multi-ui-unit", "node_modules/vitest/vitest.mjs", ["run", ...(filter ? [filter] : ["src/notebook", "src/App.test.tsx", "src/backend.test.ts", "src/VirtualDataGrid.test.tsx", "src/sql-workspace", "src/chart-workspace"]), "--maxWorkers=2"])],
  "phase26-multi-frontend-test": () => [nodeStep("phase26-multi-frontend-test", "node_modules/vitest/vitest.mjs", ["run", "--maxWorkers=2"])],
  "phase26-multi-test-format": () => [nodeStep("phase26-multi-test-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "e2e/phase26-multi-notebook.spec.ts", "e2e/phase26-notebook.spec.ts", "e2e/phase16.spec.ts", "e2e/workspace-ui.spec.ts", "e2e/phase24-charts.spec.ts", "e2e/phase24-sql-grid-navigation.spec.ts", "e2e/phase25-sql-scale.spec.ts"])],
  "phase26-multi-layout-format": () => [nodeStep("phase26-multi-layout-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/browserMockIdentity.ts", "src/backend{,.test}.ts", "src/sql-workspace/{mock,useVerticalSplitter,useVerticalSplitter.test}.ts", "src/sql-workspace/SqlWorkspace.css", "src/sql-workspace/SqlResults.tsx"])],
  "phase26-multi-layout-unit": () => [nodeStep("phase26-multi-layout-unit", "node_modules/vitest/vitest.mjs", ["run", "src/backend.test.ts", "src/sql-workspace/useVerticalSplitter.test.ts", "--maxWorkers=2"])],
  "phase26-multi-ui-format": () => [nodeStep("phase26-multi-ui-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/App{,.test}.tsx", "src/App.css", "src/backend{,.test}.ts", "src/VirtualDataGrid{,.test}.tsx", "src/components/RelatedWork{,.test}.tsx", "src/notebook/**/*.{ts,tsx,css}", "src/sql-workspace/**/*.{ts,tsx,css}", "src/chart-workspace/**/*.{ts,tsx,css}"])],
  "phase26-human-native": () => [nodeStep("phase26-human-native", "scripts/phase26_human_native.mjs")],
  "phase26-human-integration": () => [{ name: "phase26-human-integration", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["scripts/phase26_human_integration.py"], env: {} }],
  "phase26-human-integration-resume": () => [{ name: "phase26-human-integration-resume", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["scripts/phase26_human_integration.py", "--resume"], env: {} }],
  "phase26-human-calculations": () => [{ name: "phase26-human-calculations", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["scripts/phase26_human_integration.py", "--calculations-only"], env: {} }],
  "phase26-human-syntax": () => [{ ...nodeStep("phase26-human-native-syntax", "--check", ["scripts/phase26_human_native.mjs"]), entry: "scripts/phase26_human_native.mjs" }, { name: "phase26-human-python-syntax", entry: "scripts/phase26_human_integration.py", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["-m", "py_compile", "scripts/phase26_human_integration.py", "src/notebook/python_io.py"], env: {} }],
  "phase26-readable-native": () => [nodeStep("phase26-readable-native", "scripts/phase26_readable_native.mjs")],
  "phase26-readable-integration": () => [{ name: "phase26-readable-integration", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["scripts/phase26_readable_integration.py"], env: {} }],
  "phase26-readable-syntax": () => [{ ...nodeStep("phase26-readable-native-syntax", "--check", ["scripts/phase26_readable_native.mjs"]), entry: "scripts/phase26_readable_native.mjs" }, { name: "phase26-readable-python-syntax", entry: "scripts/phase26_readable_integration.py", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["-m", "py_compile", "scripts/phase26_readable_integration.py", "src/notebook/python_io.py"], env: {} }, { name: "phase26-readable-dependencies", entry: "src/notebook/python-requirements.txt", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["-m", "pip", "check"], env: {} }],
  "phase26-external-paths": () => [nodeStep("phase26-external-paths", "scripts/phase26_external_paths.mjs")],
  "phase26-external-reconnect": () => [nodeStep("phase26-external-reconnect", "scripts/phase26_external_paths.mjs", ["--reconnect-known-example"])],
  "phase26-sum-probe": () => [nodeStep("phase26-sum-probe", "scripts/phase26_sum_probe.mjs")],
  "phase26-sum-violin-before": () => [nodeStep("phase26-sum-violin-before", "scripts/phase26_sum_violin.mjs", ["--expect-rejection"])],
  "phase26-sum-violin": () => [nodeStep("phase26-sum-violin", "scripts/phase26_sum_violin.mjs")],
  "phase26-sumfix-verified": () => [psStep("phase26-clippy", "scripts/phase26_checks.ps1", ["-Stage", "clippy"]), psStep("phase26-rust-unit", "scripts/phase26_checks.ps1", ["-Stage", "unit"]), psStep("phase26-sumfix-build", "scripts/phase26_checks.ps1", ["-Stage", "sumfix-build"])],
  "phase26-contract-syntax": () => [{ ...nodeStep("phase26-contract-syntax", "--check", ["scripts/phase26_contract_native.mjs"]), entry: "scripts/phase26_contract_native.mjs" }],
  "phase26-contract-probe": () => [nodeStep("phase26-contract-probe", "scripts/phase26_contract_probe.mjs")],
  "phase26-contract-native": () => [nodeStep("phase26-contract-native", "scripts/phase26_contract_native.mjs", [], { P26_CONTRACT_MODE: "all" })],
  "phase26-contract-typed": () => [nodeStep("phase26-contract-typed", "scripts/phase26_contract_native.mjs", [], { P26_CONTRACT_MODE: "typed" })],
  "phase26-contract-semantics": () => [nodeStep("phase26-contract-semantics", "scripts/phase26_contract_native.mjs", [], { P26_CONTRACT_MODE: "semantics" })],
  "phase26-contract-tail": () => [nodeStep("phase26-contract-tail", "scripts/phase26_contract_native.mjs", [], { P26_CONTRACT_MODE: "tail" })],
  "phase26-contract-close": () => [nodeStep("phase26-contract-close", "scripts/phase26_contract_native.mjs", [], { P26_CONTRACT_MODE: "close" })],
  "phase26-contract-clean": () => [nodeStep("phase26-contract-clean", "scripts/phase26_contract_native.mjs", [], { P26_CONTRACT_MODE: "clean" })],
  "phase26-native-export-resume": () => [nodeStep("phase26-native-export-resume", "scripts/phase26_native.mjs", ["--resume-portable-export"])],
  "phase26-reparse-syntax": () => [{ ...nodeStep("phase26-reparse-syntax", "--check", ["scripts/phase26_reparse.mjs"]), entry: "scripts/phase26_reparse.mjs" }],
  "phase26-reparse-prepare": () => [nodeStep("phase26-reparse-prepare", "scripts/phase26_reparse.mjs", ["--prepare"])],
  "phase26-reparse-native": () => [nodeStep("phase26-reparse-native", "scripts/phase26_reparse.mjs", ["--native"])],
  "phase26-native-syntax": () => [{ ...nodeStep("phase26-native-syntax", "--check", ["scripts/phase26_native.mjs"]), entry: "scripts/phase26_native.mjs" }],
  "phase26-scale-syntax": () => ["scripts/phase26_scale.mjs", "scripts/phase26_native_client.mjs"].map((entry, index) => ({ ...nodeStep(`phase26-scale-syntax-${index}`, "--check", [entry]), entry })),
  "phase26-scale": () => [nodeStep("phase26-scale", "scripts/phase26_scale.mjs", [], { P26_SCALE_MODE: "all" })],
  "phase26-scale-stop": () => [nodeStep("phase26-scale-stop", "scripts/phase26_scale_stop.mjs")],
  "phase26-export-faults-syntax": () => [{ ...nodeStep("phase26-export-faults-syntax", "--check", ["scripts/phase26_export_faults.mjs"]), entry: "scripts/phase26_export_faults.mjs" }],
  "phase26-export-faults": () => [nodeStep("phase26-export-faults", "scripts/phase26_export_faults.mjs")],
  "phase26-installer-syntax": () => [psStep("phase26-installer-syntax", "scripts/phase26_installer.ps1", ["-Stage", "Syntax"])],
  "phase26-installer-plan": () => [psStep("phase26-installer-plan", "scripts/phase26_installer.ps1", ["-Stage", "Plan"])],
  "phase26-installer-bundle": () => [psStep("phase26-installer-bundle", "scripts/phase26_installer.ps1", ["-Stage", "Build"])],
  "phase26-installer-audit": () => [psStep("phase26-installer-audit", "scripts/phase26_installer.ps1", ["-Stage", "Audit"])],
  "phase26-installer-snapshot": () => [psStep("phase26-installer-snapshot", "scripts/phase26_installer.ps1", ["-Stage", "Snapshot"])],
  "phase26-scale-typed": () => [nodeStep("phase26-scale-typed", "scripts/phase26_scale.mjs", [], { P26_SCALE_MODE: "typed" })],
  "phase26-scale-original": () => [nodeStep("phase26-scale-original", "scripts/phase26_scale.mjs", [], { P26_SCALE_MODE: "original" })],
  "phase26-scale-exports": () => [nodeStep("phase26-scale-exports", "scripts/phase26_scale.mjs", [], { P26_SCALE_MODE: "exports" })],
  "phase26-offline": () => [nodeStep("phase26-offline", "scripts/phase26_offline_html.mjs", [".tmp/phase-26/native/analysis.html"], { PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers") })],
  "phase26-offline-preview": () => [nodeStep("phase26-offline-derived-prepare", ".tmp/phase-26/offline_preview.mjs"), nodeStep("phase26-offline-derived-check", "scripts/phase26_offline_html.mjs", [".tmp/phase-26/offline-preview/analysis.html"], { PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers") })],
  "phase26-jupyter-integration": () => [{ name: "phase26-jupyter-integration", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["scripts/phase26_jupyter_integration.py"], env: {} }],
  "phase26-jupyter-lifecycle": () => [{ name: "phase26-jupyter-lifecycle", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: [".tmp/phase-26/nbclient_lifecycle_probe.py"], env: {} }],
  "phase26-security-fixtures": () => [{ name: "phase26-security-fixtures", program: "C:/ProgramData/miniforge3/python.exe", args: ["fixtures/phase-26/security_cases.py"], env: {} }],
  "phase26-python-io": () => [{ name: "phase26-python-io", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["scripts/phase26_python_io_test.py"], env: {} }],
  "phase26-e2e": (filter) => [nodeStep("phase26-e2e", "scripts/phase22_e2e.mjs", [filter ?? "T-P26-"])],
  "phase26-e2e-full": () => [nodeStep("phase26-e2e-full", "scripts/phase22_e2e.mjs")],
  "phase26-e2e-failed": () => [nodeStep("phase26-e2e-failed", "scripts/phase22_e2e.mjs", ["--last-failed"])],
  "phase26-python-parity": () => [{ name: "phase26-python-parity", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: [".tmp/phase-26/test_python_analysis.py"], env: {} }],
  "phase26-fixtures": () => [{ name: "phase26-fixtures", program: "C:/ProgramData/miniforge3/python.exe", args: ["fixtures/phase-26/generate.py"], env: { PYTHONPATH: path.join(root, ".tmp/hdf5-fixture-python") } }],
  "phase26-scale-fixtures": () => [{ name: "phase26-scale-fixtures", program: "C:/ProgramData/miniforge3/python.exe", args: ["fixtures/phase-26/generate.py", "--output", ".tmp/phase-26/scale-fixtures", "--scale", "1000000", "--scale", "10000000", "--original-bytes", "1073741824"], env: { PYTHONPATH: path.join(root, ".tmp/hdf5-fixture-python") } }],
  "phase26-rust-format": () => [psStep("phase26-rust-format", "scripts/phase26_checks.ps1", ["-Stage", "format"])],
  "phase26-rust-check": () => [psStep("phase26-rust-check", "scripts/phase26_checks.ps1", ["-Stage", "check"])],
  "phase26-rust-unit": () => [psStep("phase26-rust-unit", "scripts/phase26_checks.ps1", ["-Stage", "unit"])],
  "phase26-rust-export": () => [psStep("phase26-rust-export", "scripts/phase26_checks.ps1", ["-Stage", "export-test"])],
  "phase26-rust-test": () => [psStep("phase26-rust-test", "scripts/phase26_checks.ps1", ["-Stage", "test"])],
  "phase26-clippy": () => [psStep("phase26-clippy", "scripts/phase26_checks.ps1", ["-Stage", "clippy"])],
  "phase26-rust-final-retry": () => [psStep("phase26-clippy", "scripts/phase26_checks.ps1", ["-Stage", "clippy"]), psStep("phase26-association-test", "scripts/phase26_checks.ps1", ["-Stage", "association-test"])],
  "phase26-lock": () => [psStep("phase26-lock", "scripts/phase26_checks.ps1", ["-Stage", "lock"])],
  "phase26-build": () => [frontendBuild(), psStep("phase26-build", "scripts/phase26_checks.ps1", ["-Stage", "build"])],
  "phase26-candidate-final": () => [psStep("phase26-clippy", "scripts/phase26_checks.ps1", ["-Stage", "clippy"]), psStep("phase26-transaction-test", "scripts/phase26_checks.ps1", ["-Stage", "transaction-test"]), frontendBuild(), psStep("phase26-build", "scripts/phase26_checks.ps1", ["-Stage", "build"])],
  "phase26-candidate-exports": () => [psStep("phase26-clippy", "scripts/phase26_checks.ps1", ["-Stage", "clippy"]), psStep("phase26-wire-test", "scripts/phase26_checks.ps1", ["-Stage", "wire-test"]), frontendBuild(), psStep("phase26-build", "scripts/phase26_checks.ps1", ["-Stage", "build"])],
  "phase26-candidate-complete": () => [psStep("phase26-clippy", "scripts/phase26_checks.ps1", ["-Stage", "clippy"]), psStep("phase26-lifecycle-test", "scripts/phase26_checks.ps1", ["-Stage", "lifecycle-test"]), frontendBuild(), psStep("phase26-build", "scripts/phase26_checks.ps1", ["-Stage", "build"])],
  "phase26-candidate-verified": () => [psStep("phase26-clippy", "scripts/phase26_checks.ps1", ["-Stage", "clippy"]), psStep("phase26-rust-unit", "scripts/phase26_checks.ps1", ["-Stage", "unit"]), frontendBuild(), psStep("phase26-build", "scripts/phase26_checks.ps1", ["-Stage", "build"])],
  "phase26-candidate-integrated": () => [psStep("phase26-clippy", "scripts/phase26_checks.ps1", ["-Stage", "clippy"]), psStep("phase26-rust-unit", "scripts/phase26_checks.ps1", ["-Stage", "unit"]), psStep("phase26-association-test", "scripts/phase26_checks.ps1", ["-Stage", "association-test"]), frontendBuild(), psStep("phase26-build", "scripts/phase26_checks.ps1", ["-Stage", "build"])],
  "phase26-production-candidate": () => [psStep("phase26-production-candidate", "scripts/phase26_checks.ps1", ["-Stage", "production-build"])],
  "phase26-boundary": () => [psStep("phase26-boundary", "scripts/phase26_checks.ps1", ["-Stage", "boundary-test"])],
  "phase26-boundary-production": () => [psStep("phase26-clippy", "scripts/phase26_checks.ps1", ["-Stage", "clippy"]), psStep("phase26-boundary", "scripts/phase26_checks.ps1", ["-Stage", "boundary-test"]), psStep("phase26-production-candidate", "scripts/phase26_checks.ps1", ["-Stage", "production-build"])],
  "phase26-python-hostile": () => [{ name: "phase26-python-hostile", program: path.join(root, ".tmp/phase-26/jupyter-env/Scripts/python.exe"), args: ["scripts/phase26_python_hostile.py"], env: {} }],
  "phase26-related-ui-unit": () => [nodeStep("phase26-related-ui-unit", "node_modules/vitest/vitest.mjs", ["run", "src/notebook", "src/chart-workspace", "--maxWorkers=2"])],
  "phase26-ui-format": () => [nodeStep("phase26-ui-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/notebook/**/*.{ts,tsx,css}", "src/backend{,.test}.ts", "src/App{,.test}.tsx", "src/App.css", "src/Workspaces.css", "src/VirtualDataGrid{,.test}.tsx", "src/chart-workspace/**/*.{ts,tsx,css}", "src/sql-workspace/**/*.{ts,tsx,css}", "e2e/phase26-notebook.spec.ts", "vite.config.ts"])],
  "phase26-last-ui-format": () => [nodeStep("phase26-last-ui-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/notebook/runtimeAdapter.test.ts"])],
  "phase26-ui-check": () => [nodeStep("phase26-types", "node_modules/typescript/bin/tsc", ["--noEmit"]),nodeStep("phase26-e2e-types", "node_modules/typescript/bin/tsc", ["-p", "tsconfig.e2e.json", "--noEmit"]),nodeStep("phase26-lint", "node_modules/eslint/bin/eslint.js", [".", "--max-warnings", "0"])],
  "phase26-zip-probe": () => [nodeStep("phase26-zip-probe", ".tmp/phase-26/zip_probe.mjs")],
  "phase25-settings-build": () => [frontendBuild(), { ...phase25Rust("workspace-draft-build"), env: { P25_SETTINGS_DRAFT: "1" } }],
  "phase25-settings-rust-unit": () => [phase25Rust("storage-folders-unit")],
  "phase25-settings-native": () => [nodeStep("phase25-settings-native", "scripts/phase24_native_smoke.mjs", [], { P25_SETTINGS: "1", P24_EXPECT_VERSION: "0.25.0", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-25-settings/data-viewer.exe") })],
  "phase25-settings-format": () => [nodeStep("phase25-settings-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/settings/**/*.{ts,tsx,css}", "src/App{,.test}.tsx", "src/backend{,.test}.ts", "e2e/settingsHelpers.ts", "e2e/phase25-settings.spec.ts", "e2e/phase{11,13,14,21}.spec.ts", "e2e/{ui-geometry,workspace-ui,phase22-join-completion,phase22-sql-storage}.spec.ts"])],
  "phase25-settings-native-format": () => [nodeStep("phase25-settings-native-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "scripts/native_phase25_settings.mjs"])],
  "phase25-sql-scale-fixtures": () => [{ name: "phase25-sql-scale-fixtures", program: "C:/ProgramData/miniforge3/python.exe", args: ["fixtures/phase-25/generate_sql_scale.py"], env: { PYTHONPATH: path.join(root, ".tmp/hdf5-fixture-python") } }],
  "phase25-sql-scale-build": () => [frontendBuild(), { ...phase25Rust("workspace-draft-build"), env: { P25_SQL_SCALE_DRAFT: "1" } }],
  "phase25-sql-scale-native": () => [nodeStep("phase25-sql-scale-native", "scripts/phase24_native_smoke.mjs", [], { P25_SQL_SCALE: "1", P24_EXPECT_VERSION: "0.25.0", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-25-sql-scale/data-viewer.exe") })],
  "phase25-sql-scale-ui-unit": () => [nodeStep("phase25-sql-scale-ui-unit", "node_modules/vitest/vitest.mjs", ["run", "src/sql-workspace", "src/chartTransport.test.ts", "--maxWorkers=2"])],
  "phase25-sql-scale-format": () => [nodeStep("phase25-sql-scale-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/App.tsx", "src/VirtualDataGrid{,.test}.tsx", "src/chartTransport{,.test}.ts", "src/sql-workspace/**/*.{ts,tsx,css}", "e2e/phase25-{sql-scale,workspaces}.spec.ts", "e2e/phase22-{editor-layout,editor-usability,sql}.spec.ts", "e2e/phase24-chart{s,-analysis,-options,-image-export}.spec.ts", "e2e/phase24-sql-grid-navigation.spec.ts", "scripts/native_phase25_sql_scale.mjs"])],
  "phase25-frontend-format": () => [nodeStep("phase25-frontend-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/App.tsx", "src/Workspaces.css", "src/workspaceNavigation.ts", "src/components/{LinkedCharts,RelatedWork,WorkspaceFiles,WorkspaceReference,WorkspaceReference.test}.tsx", "src/VirtualDataGrid*.tsx", "src/gridSelection*.ts", "src/gridHeaderSelection.css", "src/chart-workspace/**/*.{ts,tsx,css}", "src/sql-workspace/**/*.{ts,tsx,css}", "e2e/phase25-workspaces.spec.ts"])],
  "phase25-fidelity-format": () => [nodeStep("phase25-fidelity-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/chartTransport{,.test}.ts", "src/chart-workspace/chartFidelitySeries*.ts", "src/sql-workspace/SqlTabs.tsx", "src/sql-workspace/SqlWorkspace.css", "e2e/phase24-chart{s,-analysis,-options}.spec.ts", "e2e/phase25-chart-fidelity.spec.ts", "e2e/phase25-tooltip.spec.ts"])],
  "phase25-fidelity-ui-format": () => [nodeStep("phase25-fidelity-ui-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/chart-workspace/**/*.{ts,tsx,css}"])],
  "phase25-fidelity-fixtures": () => [{ name: "phase25-fidelity-fixtures", program: "C:/ProgramData/miniforge3/python.exe", args: ["fixtures/phase-25/generate_chart_fidelity.py"], env: { PYTHONPATH: path.join(root, ".tmp/hdf5-fixture-python") } }],
  "phase25-fidelity-build": () => [frontendBuild(), phase25Rust("chart-fidelity-build")],
  "phase25-fidelity-bundle": () => [phase25Rust("chart-fidelity-bundle")],
  "phase25-fidelity-native": () => [nodeStep("phase25-fidelity-native", "scripts/phase24_native_smoke.mjs", [], { P25_CHART_FIDELITY: "1", P24_EXPECT_VERSION: "0.25.0", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-25-chart-fidelity/data-viewer.exe") })],
  "phase25-card-native": () => [nodeStep("phase25-card-native", "scripts/phase24_native_smoke.mjs", [], { P25_CARD_INTERACTIONS: "1", P24_EXPECT_VERSION: "0.25.0", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-25-chart-fidelity/data-viewer.exe") })],
  "phase25-tooltip-build": () => [frontendBuild(), phase25Rust("scatter-tooltip-build")],
  "phase25-tooltip-bundle": () => [phase25Rust("scatter-tooltip-bundle")],
  "phase25-tooltip-native": () => [nodeStep("phase25-tooltip-native", "scripts/phase24_native_smoke.mjs", [], { P25_SCATTER_TOOLTIP: "1", P24_EXPECT_VERSION: "0.25.0", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-25-scatter-tooltip-opacity/data-viewer.exe") })],
  "phase25-tooltip-direct-native": () => [nodeStep("phase25-tooltip-direct-native", "scripts/phase24_native_smoke.mjs", [], { P25_SCATTER_TOOLTIP: "1", P24_REQUIRE_PRODUCT: "1", P24_EXPECT_VERSION: "0.25.0", P24_BINARY: path.join(root, "src-tauri/target/release/data-viewer.exe") })],
  "phase25-chart-unit": () => [phase25Rust("chart-unit")],
  "phase25-e2e": (filter) => [nodeStep("phase25-e2e", "scripts/phase22_e2e.mjs", [filter ?? "Phase 25"])],
  "phase25-app-test": (filter) => [nodeStep("phase25-app-test", "node_modules/vitest/vitest.mjs", ["run", "src/App.test.tsx", "--maxWorkers=1", ...(filter ? ["--testNamePattern", filter] : [])])],
  "phase25-clippy": () => [phase25Rust("clippy")],
  "phase25-format": () => [phase25Rust("format")],
  "phase25-sql-unit": () => [phase25Rust("sql-unit")],
  "phase25-rust-test": () => [phase25Rust("test")],
  "phase25-environment-retry": () => [phase25Rust("environment-retry")],
  "phase25-storage-retry": () => [phase25Rust("storage-reclaim-retry")],
  "phase25-draft-build": () => [frontendBuild(), phase25Rust("workspace-draft-build")],
  "phase25-draft-link": () => [phase25Rust("workspace-draft-build")],
  "phase25-draft-bundle": () => [phase25Rust("workspace-draft-bundle")],
  "phase25-direct-build": () => [frontendBuild(), phase25Rust("workspace-direct-build")],
  "phase25-direct-native": () => [nodeStep("phase25-direct-native", "scripts/phase24_native_smoke.mjs", [], { P25_WORKSPACES: "1", P24_REQUIRE_PRODUCT: "1", P24_EXPECT_VERSION: "0.25.0", P24_BINARY: path.join(root, "src-tauri/target/release/data-viewer.exe") })],
  "phase25-native": () => [nodeStep("phase25-native", "scripts/phase24_native_smoke.mjs", [], { P25_WORKSPACES: "1", P24_EXPECT_VERSION: "0.25.0", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-25-workspaces/data-viewer.exe") })],
  "phase24-format": () => [phase24Rust("format")],
  "phase24-check": () => [phase24Rust("check")],
  "phase24-clippy": () => [phase24Rust("clippy")],
  "phase24-test": () => [phase24Rust("test")],
  "phase24-chart-unit": () => [phase24Rust("chart-unit")],
  "phase24-chart-batch-audit": () => [phase24Rust("chart-batch-audit")],
  "phase24-native-build": () => [frontendBuild(), phase24Rust("native-build")],
  "phase24-chart-followup-build": () => [frontendBuild(), phase24Rust("chart-followup-build")],
  "phase24-chart-options-build": () => [frontendBuild(), phase24Rust("chart-options-build")],
  "phase24-chart-analysis-build": () => [frontendBuild(), phase24Rust("chart-analysis-build")],
  "phase24-chart-performance-build": () => [frontendBuild(), phase24Rust("chart-performance-build")],
  "phase24-chart-performance-smoke": () => [nodeStep("phase24-chart-performance-smoke", "scripts/phase24_native_smoke.mjs", [], { P24_CHART_PERFORMANCE: "1", P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24-chart-performance/data-viewer.exe") })],
  "phase24-chart-performance-ui": () => [nodeStep("phase24-chart-performance-ui", "scripts/phase24_native_smoke.mjs", ["--performance-ui-only"], { P24_CHART_PERFORMANCE: "1", P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24-chart-performance/data-viewer.exe") })],
  "chart-image-export-build": () => [frontendBuild(), phase24Rust("chart-image-export-build")],
  "chart-image-export-native": () => [nodeStep("chart-image-export-native", "scripts/phase24_native_smoke.mjs", [], { P24_CHART_IMAGE_EXPORT: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24-chart-image-export/data-viewer.exe") })],
  "chart-image-release-build": () => [frontendBuild(), phase24Rust("chart-image-release-build"), phase24Rust("chart-image-release-bundle")],
  "chart-image-release-native": () => [nodeStep("chart-image-release-native", "scripts/phase24_native_smoke.mjs", [], { P24_CHART_IMAGE_EXPORT: "1", P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24-chart-image-release/data-viewer.exe") })],
  "chart-image-direct-build": () => [frontendBuild(), phase24Rust("chart-image-direct-build")],
  "chart-image-direct-native": () => [nodeStep("chart-image-direct-native", "scripts/phase24_native_smoke.mjs", [], { P24_CHART_IMAGE_EXPORT: "1", P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/release/data-viewer.exe") })],
  "chart-image-rebuild": () => [frontendBuild(), phase24Rust("chart-image-rebuild")],
  "chart-image-rebuild-native": () => [nodeStep("chart-image-rebuild-native", "scripts/phase24_native_smoke.mjs", [], { P24_CHART_IMAGE_EXPORT: "1", P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/chart-image-rebuild/release/data-viewer.exe") })],
  "chart-image-rebuild-transaction": () => [nodeStep("chart-image-rebuild-transaction", "scripts/phase24_native_smoke.mjs", ["--chart-transaction-only"], { P24_CHART_IMAGE_EXPORT: "1", P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/chart-image-rebuild/release/data-viewer.exe") })],
  "chart-image-baseline-launch": () => [nodeStep("chart-image-baseline-launch", "scripts/phase24_native_smoke.mjs", [], { P24_LAUNCH_ONLY: "1", P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24-chart-analysis/data-viewer.exe") })],
  "sql-cte-native-build": () => [frontendBuild(), phase24Rust("cte-completion-build")],
  "sql-cte-native": () => [nodeStep("sql-cte-native", "scripts/phase24_native_smoke.mjs", [], { P24_CTE_COMPLETION: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24-cte-completion/data-viewer.exe") })],
  "sql-grid-navigation-build": () => [frontendBuild(), phase24Rust("sql-grid-navigation-build")],
  "sql-grid-navigation-native": () => [nodeStep("sql-grid-navigation-native", "scripts/phase24_native_smoke.mjs", [], { P24_SQL_GRID_NAVIGATION: "1", P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24-sql-grid-navigation/data-viewer.exe") })],
  "sql-editor-e2e": () => [nodeStep("sql-editor-e2e", "node_modules/@playwright/test/cli.js", ["test", "--config", "artifacts/phase-20/storage-decimal/playwright.config.ts", "--grep", "SQL tab naming|CTE completion", "--workers", "1", "--output", ".tmp/sql-editor-e2e", "--reporter", "list"], { PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers") })],
  "phase24-build": () => [frontendBuild(), phase24Rust("build")],
  "phase24-bundle": () => [phase24Rust("bundle")],
  "phase24-native": () => [nodeStep("phase24-native", "scripts/phase24_native_smoke.mjs", [], { P24_SCALE: "1" })],
  "phase24-chart-followup": () => [nodeStep("phase24-chart-followup", "scripts/phase24_native_smoke.mjs", [], { P24_CHART_FOLLOWUP: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24-chart-followup/data-viewer.exe") })],
  "phase24-chart-source": () => [nodeStep("phase24-chart-source", "scripts/phase24_native_smoke.mjs", [], { P24_CHART_SOURCE_ONLY: "1" })],
  "phase24-chart-options": () => [nodeStep("phase24-chart-options", "scripts/phase24_native_smoke.mjs", [], { P24_CHART_OPTIONS: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24-chart-options/data-viewer.exe") })],
  "phase24-chart-analysis": () => [nodeStep("phase24-chart-analysis", "scripts/phase24_native_smoke.mjs", [], { P24_CHART_ANALYSIS: "1", P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24-chart-analysis/data-viewer.exe") })],
  "phase24-native-commerce": () => [nodeStep("phase24-native-commerce", "scripts/phase24_native_smoke.mjs", [], { P24_COMMERCE_ONLY: "1" })],
  "phase24-product-smoke": () => [nodeStep("phase24-product-smoke", "scripts/phase24_native_smoke.mjs", [], { P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/release/candidates/phase-24/data-viewer.exe") })],
  "phase24-release-smoke": () => [nodeStep("phase24-release-smoke", "scripts/phase24_native_smoke.mjs", [], { P24_REQUIRE_PRODUCT: "1", P24_BINARY: path.join(root, "src-tauri/target/release/data-viewer.exe") })],
  "phase24-fixtures": () => [{name: "phase24-fixtures", program: "C:/ProgramData/miniforge3/python.exe", args: ["fixtures/phase-24/generate.py", "--scale"], env: {PYTHONPATH: path.join(root, ".tmp/hdf5-fixture-python")}}],
  "phase24-frontend-format": () => [nodeStep("phase24-frontend-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/App.tsx", "src/App.css", "src/VirtualDataGrid.tsx", "src/chartTransport.ts", "src/chart-workspace/**/*.{ts,tsx,css}", "src/sql-workspace/**/*.{ts,tsx,css}", "e2e/phase24-chart*.spec.ts"])],
  "phase24-e2e": (filter) => [nodeStep("phase24-e2e", "scripts/phase22_e2e.mjs", [filter ?? "Phase 24"])],
  "phase24-e2e-full": () => [nodeStep("phase24-e2e-full", "scripts/phase22_e2e.mjs")],
  "phase24-frontend-test": () => [nodeStep("phase24-frontend-test", "node_modules/vitest/vitest.mjs", ["run", "--maxWorkers=2"])],
  "phase23-format": () => [phase23Rust("format")],
  "phase23-check": () => [phase23Rust("check")],
  "phase23-clippy": () => [phase23Rust("clippy")],
  "phase23-test": () => [phase23Rust("test")],
  "phase23-sql-unit": () => [phase23Rust("sql-unit")],
  "phase23-build": () => [frontendBuild(), phase23Rust("build")],
  "phase23-native-build": () => [frontendBuild(), phase23Rust("native-build")],
  "phase23-storage-draft-build": () => [frontendBuild(), phase23Rust("storage-draft-build")],
  "phase23-storage-draft": () => [nodeStep("phase23-storage-draft", "scripts/native_phase23_results.mjs", ["--storage-draft"])],
  "phase23-storage-baseline": () => [nodeStep("phase23-storage-baseline", "scripts/native_phase23_results.mjs", ["--storage-baseline"])],
  "phase23-storage-precision": () => [nodeStep("phase23-storage-precision", "scripts/native_phase23_results.mjs", ["--timestamp-precision", "--storage-draft"])],
  "phase23-product-smoke": () => [nodeStep("phase23-product-smoke", "scripts/native_phase23_results.mjs", ["--product-smoke"])],
  "phase23-export-overwrite-build": () => [frontendBuild(), phase23Rust("export-overwrite-build")],
  "phase23-export-overwrite": () => [nodeStep("phase23-export-overwrite", "scripts/native_phase23_results.mjs", ["--export-overwrite"])],
  "phase23-native": () => [nodeStep("phase23-native", "scripts/native_phase23_results.mjs")],
  "phase23-native-timestamp": () => [nodeStep("phase23-native-timestamp", "scripts/native_phase23_results.mjs", ["--timestamp-followup"])],
  "phase23-native-precision": () => [nodeStep("phase23-native-precision", "scripts/native_phase23_results.mjs", ["--timestamp-precision"])],
  "phase23-frontend-format": () => [nodeStep("phase23-frontend-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/sql-workspace/**/*.{ts,tsx,css}", "src/VirtualDataGrid.tsx", "src/backend.ts", "src/query/QueryToolbar.tsx"])],
  "phase23-e2e-format": () => [nodeStep("phase23-e2e-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "e2e/phase23-results.spec.ts"])],
  "phase23-e2e": (filter) => [nodeStep("phase23-e2e", "scripts/phase22_e2e.mjs", filter ? [filter] : [])],
  "phase22-identifier-keywords": () => [nodeStep("phase22-identifier-keywords", "scripts/sync_sql_identifier_keywords.mjs")],
  "frontend-check": () => [
    nodeStep("format", "node_modules/prettier/bin/prettier.cjs", ["--check", "src/**/*.{ts,tsx,css}", "e2e/**/*.ts", "vite.config.ts", "playwright.config.ts", "tsconfig.e2e.json", "index.html"]),
    nodeStep("lint", "node_modules/eslint/bin/eslint.js", [".", "--ignore-pattern", ".tmp/", "--max-warnings", "0"]),
    nodeStep("types-app", "node_modules/typescript/bin/tsc", ["--noEmit"]),
    nodeStep("types-node", "node_modules/typescript/bin/tsc", ["-p", "tsconfig.node.json", "--noEmit"]),
    nodeStep("types-e2e", "node_modules/typescript/bin/tsc", ["-p", "tsconfig.e2e.json", "--noEmit"]),
  ],
  "phase21-frontend-format": () => [nodeStep("phase21-frontend-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/column-values/backend.ts", "src/column-values/backend.test.ts", "src/column-values/mock.ts", "src/column-values/mock.test.ts", "src/column-values/ColumnValuesPanel.tsx", "src/column-values/ColumnValuesPanel.test.tsx", "e2e/phase21.spec.ts"])],
  "frontend-test": (filter) => [nodeStep("frontend-test", "node_modules/vitest/vitest.mjs", ["run", ...(filter ? [filter] : [])])],
  "phase22-frontend-format": () => [nodeStep("phase22-frontend-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "src/sql-workspace/**/*.{ts,tsx,css}", "src/settings/**/*.{ts,tsx,css}", "src/App.tsx", "src/backend.ts", "src/backend.test.ts", "src/VirtualDataGrid.tsx", "src/VirtualDataGrid.test.tsx"])],
  "phase22-e2e-format": () => [nodeStep("phase22-e2e-format", "node_modules/prettier/bin/prettier.cjs", ["--write", "e2e/phase16.spec.ts", "e2e/phase22-sql.spec.ts", "e2e/phase22-sql-storage.spec.ts", "e2e/phase22-intellisense.spec.ts", "e2e/phase22-source-lifecycle.spec.ts", "e2e/phase22-join-completion.spec.ts", "e2e/phase22-editor-usability.spec.ts", "e2e/phase22-editor-layout.spec.ts", "e2e/phase24-sql-grid-navigation.spec.ts"])],
  "phase22-types": () => [nodeStep("phase22-types", "node_modules/typescript/bin/tsc", ["--noEmit"])],
  "phase22-fixtures": () => [{name: "phase22-fixtures", program: "C:/ProgramData/miniforge3/python.exe", args: ["fixtures/phase-22/generate.py"], env: {PYTHONPATH: path.join(root, ".tmp/hdf5-fixture-python")}}],
  "phase22-commerce-fixtures": () => [{name: "phase22-commerce-fixtures", program: "C:/ProgramData/miniforge3/python.exe", args: ["fixtures/phase-22/commerce/generate.py"], env: {PYTHONPATH: path.join(root, ".tmp/hdf5-fixture-python")}}],
  "phase22-join-fixtures": () => [{name: "phase22-join-fixtures", program: "C:/ProgramData/miniforge3/python.exe", args: ["fixtures/phase-22/join-completion/generate.py"], env: {PYTHONPATH: path.join(root, ".tmp/hdf5-fixture-python")}}],
  "phase22-stress-fixture": () => [{name: "phase22-stress-fixture", program: "C:/ProgramData/miniforge3/python.exe", args: ["scripts/phase22_stress_fixture.py"], env: {PYTHONPATH: path.join(root, ".tmp/hdf5-fixture-python")}}],
  "phase22-stress": (filter) => [nodeStep("phase22-stress", "scripts/native_phase22_stress.mjs", filter ? [filter] : [])],
  "phase22-sql-diagnostics": () => [psStep("phase22-sql-diagnostics", "scripts/phase22_diagnostics.ps1")],
  "phase22-csv-waiter": () => [psStep("phase22-csv-waiter", "scripts/phase22_checks.ps1", ["-Stage", "csv-waiter"])],
  "phase22-csv-corrupt": () => [psStep("phase22-csv-corrupt", "scripts/phase22_checks.ps1", ["-Stage", "csv-corrupt"])],
  "phase22-format": () => [psStep("phase22-format", "scripts/phase22_checks.ps1", ["-Stage", "format"])],
  "phase22-check": () => [psStep("phase22-check", "scripts/phase22_checks.ps1", ["-Stage", "check"])],
  "phase22-static-check": () => [psStep("phase22-static-check", "scripts/phase22_static_check.ps1")],
  "phase22-static-test-check": () => [psStep("phase22-static-test-check", "scripts/phase22_static_check.ps1", ["-Stage", "test-check"])],
  "phase22-static-clippy": () => [psStep("phase22-static-clippy", "scripts/phase22_static_check.ps1", ["-Stage", "clippy"])],
  "phase22-test": () => [psStep("phase22-test", "scripts/phase22_checks.ps1", ["-Stage", "test"])],
  "phase22-sql-unit": () => [psStep("phase22-sql-unit", "scripts/phase22_checks.ps1", ["-Stage", "sql-unit"])],
  "phase22-clippy": () => [psStep("phase22-clippy", "scripts/phase22_checks.ps1", ["-Stage", "clippy"])],
  "phase22-build": () => [nodeStep("frontend-build", "node_modules/vite/bin/vite.js", ["build"]), psStep("phase22-build", "scripts/phase22_checks.ps1", ["-Stage", "build"])],
  "phase22-native-build": () => [nodeStep("frontend-build", "node_modules/vite/bin/vite.js", ["build"]), psStep("phase22-native-build", "scripts/phase22_checks.ps1", ["-Stage", "native-build"])],
  "phase22-native": () => [nodeStep("phase22-native", "scripts/native_phase22_sql.mjs")],
  "phase22-native-export": () => [nodeStep("phase22-native-export", "scripts/native_phase22_sql.mjs", ["--export-only"])],
  "phase22-native-export-candidate": () => [nodeStep("phase22-native-export-candidate", "scripts/native_phase22_sql.mjs", ["--export-only", "--export-candidate"])],
  "phase22-bundle": () => [psStep("phase22-bundle", "scripts/phase22_checks.ps1", ["-Stage", "bundle"])],
  "phase22-e2e": (filter) => [nodeStep("phase22-e2e", "scripts/phase22_e2e.mjs", filter ? [filter] : [])],
  "phase22-restore-evidence": () => [nodeStep("phase22-restore-evidence", "scripts/phase22_restore_evidence.mjs")],
  "backend-test": () => [psStep("backend-test", scripts.backend, ["-Stage", "full"])],
  "backend-check": () => [psStep("backend-check", scripts.backend, ["-Stage", "clippy"])],
  "backend-format": () => [psStep("backend-format", scripts.backend, ["-Stage", "format"])],
  "backend-view": () => [psStep("backend-view", scripts.backend, ["-Stage", "utf8-view"])],
  e2e: (filter) => [nodeStep("e2e", scripts.playwright, ["test", "--config", "artifacts/phase-20/storage-decimal/playwright.config.ts", ...(filter ? ["--grep", filter] : [])], {
    PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".tmp/playwright-browsers"),
  })],
  "frontend-build": () => [nodeStep("frontend-build", "node_modules/vite/bin/vite.js", ["build"])],
  "native-build": () => [psStep("native-build", scripts.build)],
  "phase21-format": () => [psStep("phase21-format", "scripts/phase21_checks.ps1", ["-Stage", "format"])],
  "phase21-check": () => [psStep("phase21-check", "scripts/phase21_checks.ps1", ["-Stage", "check"])],
  "phase21-test": () => [psStep("phase21-test", "scripts/phase21_checks.ps1", ["-Stage", "test"])],
  "phase21-category": () => [psStep("phase21-category", "scripts/phase21_checks.ps1", ["-Stage", "category"])],
  "phase21-cursor": () => [psStep("phase21-cursor", "scripts/phase21_checks.ps1", ["-Stage", "cursor"])],
  "phase21-cursor-unit": () => [psStep("phase21-cursor-unit", "scripts/phase21_checks.ps1", ["-Stage", "cursor-unit"])],
  "phase21-cache-identity": () => [psStep("phase21-cache-identity", "scripts/phase21_checks.ps1", ["-Stage", "cache-identity"])],
  "phase21-clippy": () => [psStep("phase21-clippy", "scripts/phase21_checks.ps1", ["-Stage", "clippy"])],
  "phase21-build": () => [psStep("phase21-build", "scripts/phase21_checks.ps1", ["-Stage", "build"])],
  "phase21-native-build": () => [psStep("phase21-native-build", "scripts/phase21_checks.ps1", ["-Stage", "native-build"])],
  "phase21-e2e": (filter) => [nodeStep("phase21-e2e", "scripts/phase21_e2e.mjs", filter ? [filter] : [])],
  "phase21-native": () => [nodeStep("phase21-native", "scripts/native_phase21_smoke.mjs")],
  "phase21-native-migration": () => [nodeStep("phase21-native-migration", "scripts/native_phase21_smoke.mjs", ["--migration-only"])],
  "phase21-native-category": () => [nodeStep("phase21-native-category", "scripts/native_phase21_smoke.mjs", ["--category-only"])],
  "phase21-native-category-1g": () => [nodeStep("phase21-native-category-1g", "scripts/native_phase21_smoke.mjs", ["--category-only", "--category-1g"])],
  "phase21-native-cursor": () => [nodeStep("phase21-native-cursor", "scripts/native_phase21_smoke.mjs", ["--category-only", "--category-1g", "--cursor-regression"])],
  "phase21-native-cursor-copy": () => [nodeStep("phase21-native-cursor-copy", "scripts/native_phase21_smoke.mjs", ["--category-only", "--category-1g", "--cursor-regression", "--cursor-copy-only"])],
  "phase21-native-clipboard-probe": () => [nodeStep("phase21-native-clipboard-probe", "scripts/native_phase21_smoke.mjs", ["--clipboard-probe"])],
  "phase21-native-clipboard-os": () => [nodeStep("phase21-native-clipboard-os", "scripts/native_phase21_smoke.mjs", ["--clipboard-os-only"])],
  "phase21-native-probe": () => [nodeStep("phase21-native-probe", "scripts/native_phase21_smoke.mjs", ["--probe"])],
  "phase21-native-observer": () => [nodeStep("phase21-native-observer", "scripts/native_phase21_smoke.mjs", ["--bridge"])],
  "phase21-bundle": () => [psStep("phase21-bundle", "scripts/phase21_checks.ps1", ["-Stage", "bundle"])],
  "native-version": () => [nodeStep("native-version", "scripts/native_phase20_version_smoke.mjs", [], { DATA_VIEWER_TEST_BINARY: validationBinary })],
  "native-view": () => [nodeStep("native-view", "scripts/native_phase20_version_smoke.mjs", ["--utf8-view"], { DATA_VIEWER_TEST_BINARY: fs.existsSync(viewCandidate) ? viewCandidate : validationBinary })],
  "native-storage": () => [nodeStep("native-storage", scripts.native, ["fixed", "both", validationBinary])],
  "native-decimal": () => [nodeStep("native-decimal", scripts.native, ["decimal"], { DATA_VIEWER_TEST_BINARY: validationBinary })],
};

const args = process.argv.slice(2);
const dryRun = args[0] === "--dry-run";
if (dryRun) args.shift();
if (args.length === 1 && args[0] === "--list") {
  console.log(Object.keys(tasks).join("\n"));
  process.exit(0);
}
const [task, filter] = args;
if (!Object.hasOwn(tasks, task) || args.length > 2 ||
    (filter !== undefined && (!["frontend-test", "e2e", "phase21-e2e", "phase22-e2e", "phase23-e2e", "phase24-e2e", "phase25-e2e", "phase26-e2e", "phase26-multi-ui-unit", "phase25-app-test", "phase22-stress"].includes(task) || !filter || /^-/.test(filter) || /[\r\n\0]/.test(filter)))) {
  console.error("Usage: node scripts/dev-check.mjs [--dry-run] TASK [FILTER]\nUse --list for the fixed task list. Filters are supported only for frontend-test and e2e.");
  process.exit(2);
}
const steps = tasks[task](filter);
for (const step of steps) {
  const entry = step.entry ?? (step.program === node ? step.args[0] : step.args[step.args.indexOf("-File") + 1]);
  if (!fs.existsSync(path.join(root, entry))) throw new Error(`Required local entry is missing: ${entry}. No installation was attempted.`);
}
if (dryRun) {
  console.log(JSON.stringify({ task, cwd: root, steps }, null, 2));
  process.exit(0);
}

const logs = path.join(root, "artifacts/dev-check");
fs.mkdirSync(logs, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
function tail(file) {
  const handle = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(handle).size;
    const buffer = Buffer.alloc(Math.min(size, 16384));
    fs.readSync(handle, buffer, 0, buffer.length, size - buffer.length);
    return buffer.toString("utf8").split(/\r?\n/).slice(-18).join("\n");
  } finally { fs.closeSync(handle); }
}
for (const step of steps) {
  const log = path.join(logs, `${stamp}-${step.name}.log`);
  console.log(`Running ${step.name}; log: ${path.relative(root, log)}`);
  const handle = fs.openSync(log, "wx");
  let result;
  try {
    result = spawnSync(step.program, step.args, { cwd: root, env: { ...process.env, ...step.env }, windowsHide: true, shell: false, stdio: ["ignore", handle, handle] });
  } finally { fs.closeSync(handle); }
  console.log(tail(log));
  if (result.error || result.status !== 0) {
    console.error(result.error?.message || `Failed: ${step.name} (exit ${result.status}, signal ${result.signal})`);
    process.exit(result.status || 1);
  }
}
console.log(`PASS: ${task}`);
