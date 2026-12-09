export const MAX_NOTEBOOKS = 64;
export interface NotebookTab {
  id: string;
  ownerId: string;
  name: string;
  initialPath?: string;
  path: string | null;
  dirty: boolean;
  busy: boolean;
  operationBusy?: boolean;
}
export interface NotebookTabsState {
  tabs: NotebookTab[];
  activeId: string;
  notice: string | null;
}
export type NotebookTabsAction =
  | { type: "add"; tab: NotebookTab }
  | { type: "activate"; id: string }
  | { type: "remove"; id: string }
  | {
      type: "status";
      id: string;
      dirty: boolean;
      busy: boolean;
      operationBusy?: boolean;
      path: string | null;
    }
  | { type: "notice"; text: string | null };

/** Native dialog and open responses supply canonical paths. Normalize spelling only. */
export const notebookPathKey = (path: string) => {
  if (!/^[a-z]:[\\/]/i.test(path) && !path.startsWith("\\\\") && !path.startsWith("//"))
    return path;
  const normalized = path.replace(/\\/g, "/");
  return normalized.toLowerCase();
};
export const notebookBasename = (path: string) => path.split(/[\\/]/).pop() || path;
export function nextUntitledNotebookName(tabs: readonly Pick<NotebookTab, "name">[]) {
  const names = new Set(tabs.map((tab) => tab.name));
  let number = 1;
  while (names.has(`Untitled ${number}`)) number++;
  return `Untitled ${number}`;
}

export function notebookTabsReducer(
  state: NotebookTabsState,
  action: NotebookTabsAction,
): NotebookTabsState {
  switch (action.type) {
    case "add": {
      const existing =
        action.tab.path &&
        state.tabs.find(
          (tab) => tab.path && notebookPathKey(tab.path) === notebookPathKey(action.tab.path!),
        );
      if (existing) return { ...state, activeId: existing.id };
      if (state.tabs.length >= MAX_NOTEBOOKS)
        return {
          ...state,
          notice: "At most 64 notebooks can be open. Close a notebook before opening another.",
        };
      return { tabs: [...state.tabs, action.tab], activeId: action.tab.id, notice: null };
    }
    case "activate":
      return state.tabs.some((tab) => tab.id === action.id)
        ? { ...state, activeId: action.id }
        : state;
    case "remove": {
      const index = state.tabs.findIndex((tab) => tab.id === action.id);
      const tabs = state.tabs.filter((tab) => tab.id !== action.id);
      return {
        ...state,
        tabs,
        activeId:
          state.activeId === action.id
            ? (tabs[Math.min(index, tabs.length - 1)]?.id ?? "")
            : state.activeId,
      };
    }
    case "status": {
      const current = state.tabs.find((tab) => tab.id === action.id);
      const path = action.path ?? current?.path ?? null;
      if (
        !current ||
        (current.dirty === action.dirty &&
          current.busy === action.busy &&
          current.operationBusy === action.operationBusy &&
          current.path === path)
      )
        return state;
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.id
            ? {
                ...tab,
                dirty: action.dirty,
                busy: action.busy,
                operationBusy: action.operationBusy,
                path,
                name: path ? notebookBasename(path) : tab.name,
              }
            : tab,
        ),
      };
    }
    case "notice":
      return { ...state, notice: action.text };
  }
}

/** Synchronous reservation before the first write await prevents two Save As dialogs racing. */
export class NotebookPathClaims {
  private claims = new Map<string, string>();
  owner(path: string) {
    return this.claims.get(notebookPathKey(path));
  }
  claim(id: string, path: string): () => void {
    const key = notebookPathKey(path),
      owner = this.claims.get(key);
    if (owner && owner !== id)
      throw new Error("This notebook path is already open or being saved in another notebook tab.");
    this.claims.set(key, id);
    return () => {
      if (!owner && this.claims.get(key) === id) this.claims.delete(key);
    };
  }
  release(id: string, except?: string) {
    const keep = except && notebookPathKey(except);
    for (const [key, owner] of this.claims)
      if (owner === id && key !== keep) this.claims.delete(key);
  }
}
