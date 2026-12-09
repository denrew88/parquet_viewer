import { describe, expect, it } from "vitest";
import {
  MAX_NOTEBOOKS,
  NotebookPathClaims,
  notebookPathKey,
  notebookTabsReducer,
  nextUntitledNotebookName,
  type NotebookTab,
  type NotebookTabsState,
} from "./notebookTabs";
const tab = (n: number, path: string | null = null): NotebookTab => ({
  id: `runtime-${n}`,
  ownerId: `owner-${n}`,
  name: `Untitled ${n}`,
  path,
  dirty: false,
  busy: false,
});
const initial = (): NotebookTabsState => ({ tabs: [tab(1)], activeId: "runtime-1", notice: null });

describe("Notebook tab state and canonical destination claims", () => {
  it("uses the smallest unused exact display number, including gaps and saved-name distinctions", () => {
    expect(nextUntitledNotebookName([])).toBe("Untitled 1");
    expect(nextUntitledNotebookName([{ name: "Untitled 1" }, { name: "Untitled 3" }])).toBe(
      "Untitled 2",
    );
    expect(
      nextUntitledNotebookName([
        { name: "Untitled 1.dvnb" },
        { name: "Untitled 01" },
        { name: "Untitled 2" },
      ]),
    ).toBe("Untitled 1");
    let state: NotebookTabsState = { tabs: [], activeId: "", notice: null };
    for (let n = 1; n <= MAX_NOTEBOOKS; n++) {
      const next = { ...tab(n), name: nextUntitledNotebookName(state.tabs) };
      state = notebookTabsReducer(state, { type: "add", tab: next });
    }
    state = notebookTabsReducer(state, { type: "remove", id: "runtime-2" });
    expect(nextUntitledNotebookName(state.tabs)).toBe("Untitled 2");
    state = notebookTabsReducer(
      { tabs: [tab(1)], activeId: "runtime-1", notice: null },
      { type: "remove", id: "runtime-1" },
    );
    expect(state.tabs).toEqual([]);
    expect(state.activeId).toBe("");
  });
  it("distinguishes modal busy from an operation without losing aggregate busy or status idempotence", () => {
    const modal = {
      type: "status" as const,
      id: "runtime-1",
      path: null,
      dirty: false,
      busy: true,
      operationBusy: false,
    };
    let state = notebookTabsReducer(initial(), modal);
    expect(state.tabs[0]).toMatchObject({ busy: true, operationBusy: false });
    expect(notebookTabsReducer(state, modal)).toBe(state);
    state = notebookTabsReducer(state, { ...modal, operationBusy: true });
    expect(state.tabs[0]).toMatchObject({ busy: true, operationBusy: true });
    state = notebookTabsReducer(state, { ...modal, busy: false });
    expect(state.tabs[0]).toMatchObject({ busy: false, operationBusy: false });
    state = notebookTabsReducer(state, {
      type: "status",
      id: "runtime-1",
      path: null,
      dirty: false,
      busy: true,
    });
    expect(state.tabs[0].operationBusy).toBeUndefined();
    expect(state.tabs[0].busy).toBe(true);
  });
  it("retains independent dirty/path state while switching and closing only the requested tab", () => {
    let state = notebookTabsReducer(initial(), { type: "add", tab: tab(2, "C:/B.dvnb") });
    state = notebookTabsReducer(state, {
      type: "status",
      id: "runtime-1",
      path: "C:/A.dvnb",
      dirty: true,
      busy: false,
    });
    state = notebookTabsReducer(state, { type: "activate", id: "runtime-1" });
    expect(state.tabs[0]).toMatchObject({ path: "C:/A.dvnb", dirty: true });
    expect(state.tabs[1]).toMatchObject({ path: "C:/B.dvnb", dirty: false });
    state = notebookTabsReducer(state, { type: "remove", id: "runtime-1" });
    expect(state.activeId).toBe("runtime-2");
    expect(state.tabs).toHaveLength(1);
  });
  it("accepts exactly 64 and refuses the 65th without eviction or changing the active notebook", () => {
    let state = initial();
    for (let n = 2; n <= MAX_NOTEBOOKS; n++)
      state = notebookTabsReducer(state, { type: "add", tab: tab(n) });
    const tabs = state.tabs;
    state = notebookTabsReducer(state, { type: "add", tab: tab(65) });
    expect(state.tabs).toBe(tabs);
    expect(state.activeId).toBe("runtime-64");
    expect(state.notice).toContain("64 notebooks");
  });
  it("focuses a canonical Windows target but preserves case-sensitive Unix targets", () => {
    let state = notebookTabsReducer(initial(), { type: "add", tab: tab(2, "C:\\Work\\A.dvnb") });
    state = notebookTabsReducer(state, { type: "add", tab: tab(3, "c:/work/a.dvnb") });
    expect(state.tabs).toHaveLength(2);
    expect(state.activeId).toBe("runtime-2");
    state = notebookTabsReducer(state, { type: "add", tab: tab(4, "/work/A.dvnb") });
    state = notebookTabsReducer(state, { type: "add", tab: tab(5, "/work/a.dvnb") });
    expect(state.tabs).toHaveLength(4);
    expect(notebookPathKey("\\\\Server\\Share\\A.dvnb")).toBe("//server/share/a.dvnb");
    expect(notebookPathKey("/work/A\\b.dvnb")).not.toBe(notebookPathKey("/work/A/b.dvnb"));
  });
  it("reserves a Save As target synchronously and rolls back only the new reservation", () => {
    const claims = new NotebookPathClaims();
    claims.claim("A", "C:/old.dvnb");
    claims.claim("B", "C:/B.dvnb");
    const rollback = claims.claim("A", "C:/new.dvnb");
    expect(() => claims.claim("B", "c:/NEW.dvnb")).toThrow("another notebook");
    expect(() => claims.claim("A", "c:/b.dvnb")).toThrow("another notebook");
    rollback();
    expect(claims.owner("C:/new.dvnb")).toBeUndefined();
    expect(claims.owner("C:/old.dvnb")).toBe("A");
    expect(claims.owner("C:/B.dvnb")).toBe("B");
    const existingRollback = claims.claim("A", "C:/old.dvnb");
    existingRollback();
    expect(claims.owner("C:/old.dvnb")).toBe("A");
  });
});
