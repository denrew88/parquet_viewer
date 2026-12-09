import { describe, expect, it } from "vitest";
import cases from "../../fixtures/phase-26/export-request-id-cases.json";
import {
  assertNotebookChartRequestId,
  isNotebookChartRequestId,
  notebookChartRequestId,
} from "./requestId";

describe("native notebook chart request ID parity", () => {
  it.each(cases)("$name", ({ id, accepted }) => {
    expect(isNotebookChartRequestId(id)).toBe(accepted);
    if (accepted) expect(() => assertNotebookChartRequestId(id)).not.toThrow();
    else expect(() => assertNotebookChartRequestId(id)).toThrow("Invalid export chart request ID.");
  });
  it.each([null, 128, false, [], {}].map((value) => ({ value })))(
    "rejects a non-string request ID: $value",
    ({ value }) => {
      expect(isNotebookChartRequestId(value)).toBe(false);
    },
  );
  it("keeps request IDs fixed and unique within one operation even for a 128-character persistent card ID", () => {
    const operationId = crypto.randomUUID();
    const jobs = ["a".repeat(128), "another-valid-card", crypto.randomUUID()].map((cardId) => ({
      cardId,
      requestId: notebookChartRequestId(operationId),
    }));
    expect(jobs[0].cardId.length).toBe(128);
    expect(new Set(jobs.map((job) => job.requestId)).size).toBe(jobs.length);
    for (const job of jobs) {
      expect(job.requestId.startsWith(`${operationId}_`)).toBe(true);
      expect(job.requestId.length).toBe(73);
      expect(isNotebookChartRequestId(job.requestId)).toBe(true);
      expect(job.requestId).not.toContain(job.cardId);
    }
  });
});
