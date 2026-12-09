import { describe, expect, it } from "vitest";
import { notebookSqlBindings, notebookSqlSources } from "./sqlBindings";
import type { SqlTableBinding } from "../sql-workspace/backend";

const customer: SqlTableBinding = {
  documentId: "customer-doc",
  sessionId: "customer-session",
  alias: "customers",
  columnMode: "name",
};
const sales: SqlTableBinding = {
  documentId: "sales-new-doc",
  sessionId: "sales-new-session",
  alias: "sales",
  columnMode: "ordinal",
};
describe("notebook SQL editor bindings during source adoption", () => {
  it("keeps each restored tab's exact source order and aliases while new tabs discover the full catalog", () => {
    const alternate = {
      ...sales,
      documentId: "alternate",
      sessionId: "alternate-session",
      alias: "Alternate",
    };
    const middle = { ...sales, documentId: "middle", sessionId: "middle-session", alias: "Middle" };
    const catalog = [sales, customer, alternate, middle].map(({ documentId, sessionId }) => ({
      documentId,
      sessionId,
    }));
    for (const restored of [
      [sales, customer],
      [alternate, customer],
      [middle, customer],
    ]) {
      const selected = notebookSqlSources(catalog, restored, catalog);
      expect(selected).toEqual(
        restored.map(({ documentId, sessionId }) => ({ documentId, sessionId })),
      );
      expect(notebookSqlBindings([], restored, selected)).toEqual(restored);
    }
    expect(notebookSqlSources(catalog, undefined, catalog)).toEqual(catalog);
    expect(notebookSqlSources(catalog, [], catalog)).toEqual([]);
  });
  it("automatically adds only files intentionally opened after restore, including close/reopen", () => {
    const other = { documentId: "historical-other", sessionId: "historical-other-session" };
    const fresh = { documentId: "new-file", sessionId: "new-file-session" };
    const catalog = [sales, customer, other];
    expect(notebookSqlSources([...catalog, fresh], [sales, customer], catalog)).toEqual([
      sales,
      customer,
      fresh,
    ]);
    expect(notebookSqlSources(catalog, [sales, customer], catalog)).toEqual([sales, customer]);
    const reopened = { documentId: "reopened-file", sessionId: "reopened-session" };
    expect(notebookSqlSources([...catalog, reopened], [sales, customer], catalog)).toEqual([
      sales,
      customer,
      reopened,
    ]);
    expect(notebookSqlSources([...catalog, fresh], undefined, catalog)).toEqual([
      ...catalog,
      fresh,
    ]);
    expect(
      notebookSqlSources(
        [sales, customer, { ...other, sessionId: "new-generation" }],
        [sales, customer],
        catalog,
      ),
    ).toEqual([sales, customer]);
  });
  it("preserves the new sales alias and mode while an inactive workspace still describes only customers", () => {
    expect(notebookSqlBindings([customer], [sales, customer], [sales, customer])).toEqual([
      sales,
      customer,
    ]);
  });
  it("uses actual alias/mode edits after descriptions arrive and excludes the superseded generation", () => {
    const oldSales = { ...sales, documentId: "old-sales-doc", sessionId: "old-sales-session" };
    const edited = { ...sales, alias: "renamed_sales", columnMode: "name" as const };
    expect(
      notebookSqlBindings([oldSales, customer, edited], [sales, customer], [sales, customer]),
    ).toEqual([edited, customer]);
  });
});
