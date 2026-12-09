# Phase 26 follow-up: readable Jupyter analysis

User requirement (2026-12-07): follow the app's data preparation and charting by executing and editing visible notebook cells. Exact app statistical/rendering parity is secondary to understandable code.

Keep both existing export modes, typed data/provenance/privacy contracts, selection and pinned-result semantics, unexecuted outputs, safe Python literals and read-only SQL. No app UI controls or layout changes. No formal EXE/artifacts promotion.

Replace the shipped opaque chart runtime with readable per-chart cells: select included typed data and actual columns; filter and handle missing/invalid data; transform; aggregate or calculate explicit statistics; construct Plotly traces directly. Show intermediate data and counts. Actual successful SQL must be inline editable, separate from editor drafts. Original parsing/type adapters may remain in analysis_io.py. Use standard pandas, NumPy and Plotly. Explicitly disclose sampling/statistical/zoom differences and Python kernel memory use. Never silently omit an unsupported condition.

Ownership: Root common documents, dependencies, dev-check/build integration and IO adapters; Platform jupyter.rs generator/orchestration; Data new jupyter_chart_cells.rs templates with module tests; Quality plan first and independent generated notebook acceptance instrumentation. Shared edits are preserved; no concurrent Cargo/build/format by children.

Template API: jupyter_chart_cells::cells(card: &serde_json::Value, frame_expression: &str) -> Result<Vec<(bool,String)>, DataError>; bool=true is markdown. frame_expression refers to a pandas DataFrame whose columns are stable saved column IDs. Expose a visible COLUMN_LABELS mapping for readable labels and duplicates; each chart starts with df=FRAME.copy(), X/Y IDs and labels. Notebook imports pd,np,pa,duckdb,go,math,json. Platform owns data-frame construction and applies saved source-view semantics or raises explicit unsupported error. Data owns chart-specific filter/settings/statistics/rendering only. Values in all generated Python must be safely quoted; no raw interpolation of user strings.

Required checks: Rust fmt/clippy/notebook unit; generated native ZIP actual two-mode execution plus modified SQL/chart cells; all six chart kinds; typed precision/duplicate names/hostile strings; independent readable-source review. Build separate normal-ID draft candidate once code converges. Existing formal exe and prior candidates remain unchanged. Entire Phase26 remains in progress due separate pending OS/DPI gates.
