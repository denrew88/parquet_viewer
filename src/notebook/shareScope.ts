import type { NotebookWorkspace } from "./model";

/** Raw originals needed to reproduce the chosen sheets, excluding unrelated work. */
export function notebookSourceScope(
  workspace: NotebookWorkspace,
  sheetIds: readonly string[],
): Set<string> {
  const sources = new Set<string>();
  const results = new Set<string>();
  const blocks = new Set<string>();
  for (const sheet of workspace.state.charts) {
    if (!sheetIds.includes(sheet.id)) continue;
    for (const card of sheet.cards) {
      const binding = card.binding;
      if (binding?.kind === "file") sources.add(binding.sourceId);
      if (binding?.kind === "pinned") results.add(binding.resultId);
      if (binding?.kind === "block") blocks.add(binding.blockId);
      if (binding?.kind === "follow") {
        const result = workspace.state.sql.find((tab) => tab.id === binding.tabId)?.lastResultId;
        if (result) results.add(result);
      }
    }
  }
  for (const block of workspace.blocks)
    if (blocks.has(block.id)) {
      if (block.origin?.kind === "file") sources.add(block.origin.sourceId);
      if (block.origin?.kind === "sql") results.add(block.origin.resultId);
    }
  for (const result of workspace.results)
    if (results.has(result.id))
      for (const sourceId of result.referencedSourceIds) sources.add(sourceId);
  return sources;
}
