import { DataViewerError } from "../backend";

// Same bounded ASCII contract as native notebook/render.rs. ASCII validation
// also makes JS UTF-16 length and Rust UTF-8 byte length identical for valid IDs.
export function isNotebookChartRequestId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 128 &&
    !/[^A-Za-z0-9_-]/.test(value)
  );
}

export function assertNotebookChartRequestId(value: unknown): asserts value is string {
  if (!isNotebookChartRequestId(value))
    throw new DataViewerError("InvalidRequest", "Invalid export chart request ID.");
}

export function notebookChartRequestId(operationId: string): string {
  // Card IDs travel separately and can be 128 characters long. Use a fresh
  // runtime UUID so every job stays bounded independently of persistent IDs.
  const requestId = `${operationId}_${crypto.randomUUID()}`;
  assertNotebookChartRequestId(requestId);
  return requestId;
}
