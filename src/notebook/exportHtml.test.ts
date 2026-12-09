import { describe, expect, it } from "vitest";
import { offlinePayload, safeScriptJson, buildNotebookHtml } from "./exportHtml";
import type { NotebookHtmlRequest } from "./model";
import { plotOption } from "../chart-workspace/plotOption";

function fixture(): NotebookHtmlRequest {
  return {
    operationId: "export-fixture",
    workspace: {
      format: "Data Viewer Notebook",
      formatVersion: 1,
      id: "notebook-1234",
      createdAt: "2026-12-06T00:00:00Z",
      savedAt: "2026-12-06T00:00:00Z",
      sources: [],
      results: [],
      blocks: [],
      state: {
        data: [],
        sql: [],
        charts: [
          {
            id: "sheet-1234",
            name: "Sales </script>",
            cards: [
              {
                id: "card-1234",
                title: "Counts",
                kind: "scatter",
                binding: null,
                x: null,
                y: null,
                filter: null,
                options: {},
                width: 50,
                height: 400,
                view: { x: { start: 20, end: 40 }, y: { start: 0, end: 100 } },
              },
            ],
          },
        ],
        active: {
          workspace: "charts",
          fileId: null,
          sqlTabId: null,
          sheetId: "sheet-1234",
          selectedCards: {},
        },
      },
    },
    cards: [
      {
        cardId: "card-1234",
        data: {
          totalRows: 2,
          validRows: 2,
          excludedRows: 0,
          filteredRows: 0,
          groupsTruncated: false,
          sampled: false,
          points: [[1, 2]],
          pointDetails: [{ row: 1, x: "1", y: "2", label: "private-label </script>" }],
        },
        xLabel: "X",
        yLabel: "Y",
        sourceDescription: "C:/private/secret.csv",
        sql: "SELECT 'private-sql'",
        capturedAt: "2026-12-06T00:00:00Z",
      },
    ],
    options: {
      sheetIds: ["sheet-1234"],
      extent: "current",
      includeLabels: false,
      includePaths: false,
      includeSql: false,
      includeSourceDescriptions: false,
    },
  };
}

describe("offline notebook export", () => {
  it("gives default scatter marks a visible size when a saved card omits appearance", () => {
    const option = plotOption({
      data: fixture().cards[0].data,
      kind: "scatter",
      x: "X",
      y: "Y",
      xScale: "linear",
      yScale: "linear",
    });
    expect((option.series as { symbolSize?: number }[])[0].symbolSize).toBe(5);
  });
  it("removes excluded sharing fields from the actual serialized payload", () => {
    const request = fixture();
    const payload = offlinePayload(request);
    const json = JSON.stringify(payload);
    expect(json).not.toContain("private-label");
    expect(json).not.toContain("private-sql");
    expect(json).not.toContain("C:/private");
    expect(payload.sheets[0].cards[0].card.view?.x).toEqual({ start: 20, end: 40 });
    request.options.extent = "entire";
    expect(offlinePayload(request).sheets[0].cards[0].card.view).toBeNull();
    expect(request.cards[0].data.pointDetails?.[0].label).toContain("private-label");
  });
  it("does not let strings escape the JSON script element", async () => {
    const malicious = "</script><img src=x onerror=alert(1)>\u2028\u2029&";
    expect(safeScriptJson({ malicious })).not.toContain("<");
    expect(JSON.parse(safeScriptJson({ malicious }))).toEqual({ malicious });
    const html = await buildNotebookHtml(fixture());
    expect(html).toContain('id="dvnb-payload"');
    expect(html).not.toContain("Sales </script>");
    expect(html).toContain("connect-src 'none'");
    expect(html).not.toMatch(/<script[^>]+src=/);
    expect(html).not.toContain("process.env.NODE_ENV");
    expect(html).not.toContain("private-label");
  });
  it("refuses to omit an uncalculated card silently", () => {
    const request = fixture();
    request.cards = [];
    expect(() => offlinePayload(request)).toThrow("has no captured data");
  });
  it("keeps captured rare zoom detail separate from the entire included overview", () => {
    const request = fixture();
    request.workspace.state.charts[0].cards[0].semanticDetail = { kind: "range", x: [1, 2] };
    request.workspace.state.charts[0].cards[0].plotDomain = [0, 100, 0, 100];
    request.cards[0].overviewData = {
      ...structuredClone(request.cards[0].data),
      points: [[20, 30]],
      pointDetails: [{ row: 20, x: "20", y: "30", label: "private-label overview" }],
    };
    const current = offlinePayload(request).sheets[0].cards[0];
    expect(current.rendered.data.points).toEqual([[1, 2]]);
    expect(current.rendered.overviewData?.points).toEqual([[20, 30]]);
    expect(JSON.stringify(current)).not.toContain("private-label");
    expect(current.card.plotDomain).toEqual([0, 100, 0, 100]);
    request.options.extent = "entire";
    const entire = offlinePayload(request).sheets[0].cards[0];
    expect(entire.rendered.data.points).toEqual([[20, 30]]);
    expect(entire.rendered.overviewData).toBeUndefined();
    expect(entire.card.plotDomain).toBeUndefined();
    expect(entire.card.semanticDetail).toBeUndefined();
  });
});
