import type { SqlSourceIdentity, SqlTableBinding } from "../sql-workspace/backend";
import { sourceKey } from "../sql-workspace/model";

/** Saved SQL tabs keep their own configured inputs. Only genuinely new files
 * opened after restoration participate in the usual automatic discovery. */
export function notebookSqlSources(
  sources: readonly SqlSourceIdentity[],
  restored: readonly SqlTableBinding[] | undefined,
  restoredCatalog: readonly SqlSourceIdentity[],
): SqlSourceIdentity[] {
  if (!restored) return [...sources];
  const byIdentity = new Map(sources.map((source) => [sourceKey(source), source]));
  const byDocument = new Map(sources.map((source) => [source.documentId, source]));
  const selected = restored.flatMap((binding) => {
    const current = byIdentity.get(sourceKey(binding)) ?? byDocument.get(binding.documentId);
    return current ? [current] : [];
  });
  const configured = new Set(selected.map((source) => source.documentId));
  const known = new Set(restoredCatalog.map((source) => source.documentId));
  return [
    ...selected,
    ...sources.filter(
      (source) => !known.has(source.documentId) && !configured.has(source.documentId),
    ),
  ];
}

// Table descriptions are lazy and may still belong to the previous source
// generation. Editor configuration must survive independently of that UI cache.
export function notebookSqlBindings(
  current: readonly SqlTableBinding[],
  restored: readonly SqlTableBinding[],
  sources: readonly SqlSourceIdentity[],
): SqlTableBinding[] {
  const configured = new Map(
    [...restored, ...current].map((binding) => [sourceKey(binding), binding]),
  );
  return sources.flatMap((source) => {
    const binding = configured.get(sourceKey(source));
    return binding ? [{ ...binding }] : [];
  });
}
