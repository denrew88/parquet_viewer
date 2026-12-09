import { useState } from "react";
import type { NotebookAnalysisView, NotebookColumn } from "./model";
import { applyViewMapping, OMIT_COLUMN, suggestViewMapping, viewColumnIds } from "./viewRelink";
import { NotebookModal } from "./NotebookModal";

export function NotebookViewReview({
  view,
  oldColumns,
  columns,
  onApply,
  onClose,
}: {
  view: NotebookAnalysisView;
  oldColumns: readonly NotebookColumn[];
  columns: readonly NotebookColumn[];
  onApply(view: NotebookAnalysisView): void;
  onClose(): void;
}) {
  const [mapping, setMapping] = useState(() => suggestViewMapping(view, oldColumns, columns));
  const [error, setError] = useState<string | null>(null);
  return (
    <NotebookModal title="Review saved view" onCancel={onClose}>
      <p>
        The file's columns have changed, so its saved filters, sort order and column layout have not
        been applied. Match each saved column to a current column with the same data type. Column
        numbers help distinguish repeated names.
      </p>
      <p>
        If a column no longer exists, choose Omit to remove its saved settings. This does not delete
        any data. Cancel keeps the saved view paused so you can review it later.
      </p>
      <div className="notebook-view-mapping">
        {viewColumnIds(view).map((id) => {
          const previous = oldColumns.find((column) => column.id === id);
          return (
            <label key={id}>
              <span>
                {previous?.name || "Unnamed column"} · column {(previous?.ordinal ?? 0) + 1} ·{" "}
                {previous?.logicalType}
              </span>
              <select
                aria-label={`Map saved column ${(previous?.ordinal ?? 0) + 1}`}
                value={mapping[id]}
                onChange={(event) => setMapping({ ...mapping, [id]: event.target.value })}
              >
                <option value="">Choose a current column</option>
                <option value={OMIT_COLUMN}>Omit this column and its conditions</option>
                {columns
                  .filter((column) => column.logicalType === previous?.logicalType)
                  .map((column) => (
                    <option key={column.id} value={column.id}>
                      {column.name || "Unnamed column"} · column {column.ordinal + 1} ·{" "}
                      {column.logicalType}
                    </option>
                  ))}
              </select>
            </label>
          );
        })}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button
          onClick={() => {
            try {
              onApply(applyViewMapping(view, mapping, columns));
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : String(cause));
            }
          }}
        >
          Apply saved view
        </button>
        <button onClick={onClose}>Cancel</button>
      </footer>
    </NotebookModal>
  );
}
