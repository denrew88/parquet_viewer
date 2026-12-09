import offlineRuntime, { chartNotices } from "virtual:dvnb-offline-runtime";
import type { NotebookHtmlRequest, NotebookCard, NotebookRenderedCard } from "./model";

export interface OfflineCard {
  card: NotebookCard;
  rendered: NotebookRenderedCard;
}
export interface OfflineSheet {
  name: string;
  cards: OfflineCard[];
}
export interface OfflinePayload {
  format: "Data Viewer Notebook HTML";
  exportedAt: string;
  extent: "current" | "entire";
  sheets: OfflineSheet[];
}

export function safeScriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function offlinePayload(request: NotebookHtmlRequest): OfflinePayload {
  const rendered = new Map(request.cards.map((card) => [card.cardId, card]));
  const wanted = new Set(request.options.sheetIds);
  const sheets = request.workspace.state.charts
    .filter((sheet) => wanted.has(sheet.id))
    .map((sheet) => ({
      name: sheet.name,
      cards: sheet.cards
        .filter((card) => card.kind !== null)
        .map((card): OfflineCard => {
          const data = rendered.get(card.id);
          if (!data)
            throw new Error(
              `Chart '${card.title}' has no captured data. Calculate it before exporting.`,
            );
          const copy = structuredClone(data);
          if (!request.options.includeLabels) {
            copy.data.pointDetails?.forEach((point) => {
              delete point.label;
            });
            copy.overviewData?.pointDetails?.forEach((point) => {
              delete point.label;
            });
          }
          if (!request.options.includeSql) copy.sql = null;
          if (!request.options.includeSourceDescriptions) copy.sourceDescription = "";
          else if (!request.options.includePaths) {
            // Use logical descriptors, never try to redact an arbitrary path string.
            const binding = card.binding;
            const source =
              binding?.kind === "file"
                ? request.workspace.sources.find((s) => s.id === binding.sourceId)
                : null;
            copy.sourceDescription = source
              ? `${source.label.split(/[\\/]/).pop()} (${source.format})`
              : binding?.kind === "block"
                ? "Saved selection"
                : "SQL result";
          }
          const settings = structuredClone(card);
          // Runtime graph, original paths and hidden SQL do not belong in HTML.
          settings.binding = null;
          for (const column of [
            settings.x,
            settings.y,
            settings.filter?.column,
            settings.options.scatterLabel,
          ]) {
            if (column) column.datasetId = "included-data";
          }
          if (!request.options.includeLabels) delete settings.options.scatterLabel;
          if (request.options.extent === "entire") {
            settings.view = null;
            delete settings.semanticDetail;
            delete settings.plotDomain;
            copy.data = copy.overviewData ?? copy.data;
            delete copy.overviewData;
          }
          return { card: settings, rendered: copy };
        }),
    }));
  if (!sheets.length || sheets.every((sheet) => !sheet.cards.length))
    throw new Error("Select a sheet containing a configured chart.");
  return {
    format: "Data Viewer Notebook HTML",
    exportedAt: new Date().toISOString(),
    extent: request.options.extent,
    sheets,
  };
}

export async function buildNotebookHtml(request: NotebookHtmlRequest): Promise<string> {
  const payload = safeScriptJson(offlinePayload(request));
  if (payload.length > 32 * 1024 * 1024)
    throw new Error(
      "The included chart data exceeds the 32 MiB HTML allowance. Export fewer sheets.",
    );
  const runtime = offlineRuntime.replace(/<\/script/gi, "<\\/script");
  const notices = chartNotices.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'"><title>Data Viewer Notebook</title><style>
*{box-sizing:border-box}body{margin:0;background:#edf3f4;color:#173a43;font:14px system-ui,sans-serif}main{max-width:1800px;margin:auto;padding:24px}h1{font-size:24px}h2{font-size:20px}section.sheet{display:flex;flex-wrap:wrap;gap:16px;margin-bottom:32px}article{background:white;border:1px solid #cbd9de;border-radius:12px;padding:16px;flex:0 1 auto;min-width:min(100%,320px);max-width:100%}h3{font-size:16px;margin:0 0 10px;overflow-wrap:anywhere}.plot{width:100%;position:relative;touch-action:none}.metadata{line-height:1.6;overflow-wrap:anywhere;color:#46606a;font-size:12px}.notice{padding:12px;background:#fff5da;border-radius:8px;line-height:1.6}button{font:inherit;background:#fff;border:1px solid #99b2bd;border-radius:6px;padding:6px 10px;cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f7f8;padding:10px}.selection{position:absolute;border:1px solid #286e9a;background:#4995be22;pointer-events:none}.toolbar{display:flex;gap:8px;margin:10px 0}
</style></head><body><main id="notebook"></main><details style="margin:24px"><summary>Third-party chart notices</summary><pre style="white-space:pre-wrap">${notices}</pre></details><script type="application/json" id="dvnb-payload">${payload}</script><script>${runtime}</script></body></html>`;
}
