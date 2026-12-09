import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
} from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AppProps, NotebookWorkspaceProps } from "../App";
import { createDefaultBackend, type BackendAdapter, type OpenDataRequest } from "../backend";
import { createDefaultDragDropAdapter, type FileDragDropEvent } from "../dragDrop";
import { defaultNotebookBackend, type NotebookBackend } from "./backend";
import type { NotebookControlHandle, NotebookControlStatus } from "./NotebookControls";
import {
  MAX_NOTEBOOKS,
  NotebookPathClaims,
  notebookBasename,
  nextUntitledNotebookName,
  notebookTabsReducer,
  type NotebookTab,
} from "./notebookTabs";
import { onBrowserNotebookCloseRequest } from "./browserEvents";
import { WindowSettingsStore } from "./globalSettings";
import { NotebookSidebar } from "./NotebookSidebar";
import type { NotebookMenuPoint } from "./menuAnchor";

export interface NotebookRuntimeHandle {
  controls: NotebookControlHandle | null;
  retire(): void;
  resume(): void;
  dispose(): Promise<void>;
}
type DataListener = Parameters<BackendAdapter["onOpenDataRequest"]>[0];
type DataErrorListener = Parameters<BackendAdapter["onOpenDataRequest"]>[1];
type DropListener = (event: FileDragDropEvent) => void;
interface Routes {
  data: Map<string, { handler: DataListener; onError: DataErrorListener }>;
  drop: Map<string, DropListener>;
  queued: Map<string, OpenDataRequest[]>;
  prepared: Map<
    string,
    { ownerId: string; response: Awaited<ReturnType<BackendAdapter["openDataFile"]>> }
  >;
}
const overlay = <T extends object>(source: T, methods: Partial<T>): T =>
  new Proxy(source, {
    get: (target, key, receiver) =>
      key in methods ? Reflect.get(methods, key) : Reflect.get(target, key, receiver),
  });
const newTab = (tabs: readonly NotebookTab[], ownerId?: string, path?: string): NotebookTab => {
  const id = crypto.randomUUID();
  return {
    id,
    ownerId: ownerId ?? id,
    name: path ? notebookBasename(path) : nextUntitledNotebookName(tabs),
    initialPath: path,
    path: path ?? null,
    dirty: false,
    busy: false,
  };
};
const defaultDragDropAdapter = createDefaultDragDropAdapter();
const defaultBackend = createDefaultBackend();

function RetainedNotebook({
  tab,
  active,
  Workspace,
  backend,
  notebookBackend,
  routes,
  claims,
  settings,
  onStatus,
  onNew,
  onOpen,
  onInitialOpenResult,
  onPathCommitted,
  onClose,
  register,
}: {
  tab: NotebookTab;
  active: boolean;
  Workspace: ComponentType<NotebookWorkspaceProps>;
  backend: BackendAdapter;
  notebookBackend: NotebookBackend;
  routes: Routes;
  claims: NotebookPathClaims;
  settings: WindowSettingsStore;
  onStatus(id: string, status: NotebookControlStatus): void;
  onNew(): void;
  onOpen(): void;
  onInitialOpenResult(id: string, success: boolean, error?: string): void;
  onPathCommitted(id: string, path: string): void;
  onClose(id: string): void;
  register(id: string, handle: NotebookRuntimeHandle | null): void;
}) {
  const handle = useRef<NotebookRuntimeHandle | null>(null);
  const boundBackend = useMemo(
    () =>
      overlay(backend, {
        getSettings: () => settings.load(() => backend.getSettings()),
        updateSettings: (next) => settings.update(() => backend.updateSettings(next)),
        openDataFile: (request: OpenDataRequest) => {
          const prepared = routes.prepared.get(request.requestId);
          if (prepared?.ownerId === tab.ownerId) {
            routes.prepared.delete(request.requestId);
            return Promise.resolve(prepared.response);
          }
          return backend.openDataFile(request, tab.ownerId);
        },
        selectDataFile: () => backend.selectDataFile(tab.ownerId),
        selectDataFilePath: (requestId: string) =>
          backend.selectDataFilePath(requestId, tab.ownerId),
        takePendingOpenRequests: async () => [],
        onOpenDataRequest: async (handler: DataListener, onError: DataErrorListener) => {
          routes.data.set(tab.id, { handler, onError });
          const queue = routes.queued.get(tab.id) ?? [];
          routes.queued.delete(tab.id);
          queue.forEach(handler);
          return () => {
            if (routes.data.get(tab.id)?.handler === handler) routes.data.delete(tab.id);
          };
        },
      }),
    [backend, routes, tab.id, tab.ownerId, settings],
  );
  const boundNotebook = useMemo(
    () =>
      overlay(notebookBackend, {
        open: (operationId: string, path: string) =>
          notebookBackend.open(operationId, path, tab.ownerId),
        commitOpen: (stageId: string) => notebookBackend.commitOpen(stageId, tab.ownerId),
        setDirty: async () => {},
        pendingOpen: async () => null,
        write: async (request: Parameters<NotebookBackend["write"]>[0]) => {
          const rollback = claims.claim(tab.id, request.target.path);
          try {
            const saved = await notebookBackend.write(request);
            onPathCommitted(tab.id, saved.target.path);
            return saved;
          } catch (error) {
            rollback();
            throw error;
          }
        },
      }),
    [notebookBackend, tab.id, tab.ownerId, claims, onPathCommitted],
  );
  const boundDrop = useMemo(
    () => ({
      onDragDropEvent: async (handler: DropListener) => {
        routes.drop.set(tab.id, handler);
        return () => {
          if (routes.drop.get(tab.id) === handler) routes.drop.delete(tab.id);
        };
      },
    }),
    [routes, tab.id],
  );
  const status = useCallback(
    (value: NotebookControlStatus) => onStatus(tab.id, value),
    [onStatus, tab.id],
  );
  const opened = useCallback(
    (success: boolean, error?: string) => onInitialOpenResult(tab.id, success, error),
    [onInitialOpenResult, tab.id],
  );
  useEffect(() => {
    register(tab.id, handle.current);
    return () => register(tab.id, null);
  }, [register, tab.id]);
  return (
    <div
      className="notebook-runtime"
      data-runtime-id={tab.id}
      data-owner-id={tab.ownerId}
      data-dirty={tab.dirty}
      data-busy={tab.busy}
      hidden={!active}
      inert={!active}
      aria-hidden={!active}
      role="tabpanel"
      id={`notebook-panel-${tab.id}`}
      aria-labelledby={`notebook-tab-${tab.id}`}
    >
      <Workspace
        notebookSidebarMenu
        subscribeAppSettings={settings.subscribe}
        backend={boundBackend}
        notebookBackend={boundNotebook}
        dragDropAdapter={boundDrop}
        runtimeId={tab.id}
        domNamespace={tab.ownerId === "default" ? "" : tab.id}
        runtimeActive={active}
        notebookName={tab.name}
        initialNotebookPath={tab.initialPath}
        runtimeHandle={handle}
        onNotebookStatus={status}
        onInitialOpenResult={opened}
        onNewNotebook={onNew}
        onOpenNotebook={onOpen}
        onCloseNotebook={() => onClose(tab.id)}
      />
    </div>
  );
}

export function NotebookHost({
  Workspace,
  backend = defaultBackend,
  notebookBackend = defaultNotebookBackend,
  dragDropAdapter = defaultDragDropAdapter,
}: AppProps & { Workspace: ComponentType<NotebookWorkspaceProps> }) {
  const [state, dispatch] = useReducer(notebookTabsReducer, {
    tabs: [],
    activeId: "",
    notice: null,
  });
  const current = useRef(state);
  current.current = state;
  const handles = useRef(new Map<string, NotebookRuntimeHandle>());
  const [claims] = useMemo(() => [new NotebookPathClaims()], []);
  const [settings] = useMemo(() => [new WindowSettingsStore()], []);
  const routes = useRef<Routes>({
    data: new Map(),
    drop: new Map(),
    queued: new Map(),
    prepared: new Map(),
  }).current;
  const initialOrigins = useRef(new Map<string, string>());
  const defaultOwnerUsed = useRef(false);
  const live = useRef(true);
  const pickerRequests = useRef(new Set<string>());
  const [welcomePicking, setWelcomePicking] = useState(false);
  const [welcomeDrag, setWelcomeDrag] = useState(false);
  const [welcomeFileError, setWelcomeFileError] = useState<{
    code?: string;
    message: string;
  } | null>(null);
  const releasedPickerResponses = useRef(new WeakSet<object>());
  const opening = useRef(false),
    closing = useRef(false),
    dirtySequence = useRef(0);
  const strip = useRef<HTMLDivElement>(null);
  const focusAfterClose = useRef(false);
  const [pendingMenu, setPendingMenu] = useState<{
    id: string;
    anchor: HTMLButtonElement;
    point?: NotebookMenuPoint;
  } | null>(null);
  const [selectionVersion, setSelectionVersion] = useState(0);
  const report = useCallback((text: string) => dispatch({ type: "notice", text }), []);
  const reserveTab = useCallback((path?: string) => {
    const tab = newTab(
      current.current.tabs,
      defaultOwnerUsed.current ? undefined : "default",
      path,
    );
    defaultOwnerUsed.current = true;
    return tab;
  }, []);
  const releasePickerResponse = useCallback(
    async (response: Awaited<ReturnType<BackendAdapter["openDataFile"]>>) => {
      if (releasedPickerResponses.current.has(response)) return;
      releasedPickerResponses.current.add(response);
      const opened =
        "opened" in response
          ? response.opened
          : [{ documentId: response.summary.sessionId, sessionId: response.summary.sessionId }];
      const identities = new Map(
        opened.map((item) => [JSON.stringify([item.documentId, item.sessionId]), item]),
      );
      await Promise.allSettled(
        [...identities.values()].map((item) =>
          backend.closeDataFile(item.documentId, item.sessionId),
        ),
      );
    },
    [backend],
  );
  useEffect(() => {
    live.current = true;
    const pendingPickers = pickerRequests.current;
    return () => {
      live.current = false;
      for (const requestId of pendingPickers)
        void backend.cancelOpenRequest(requestId).catch(() => {});
      for (const prepared of routes.prepared.values())
        void releasePickerResponse(prepared.response);
      routes.prepared.clear();
    };
  }, [backend, routes, releasePickerResponse]);
  const register = useCallback((id: string, handle: NotebookRuntimeHandle | null) => {
    if (handle) handles.current.set(id, handle);
    else handles.current.delete(id);
  }, []);
  const onStatus = useCallback((id: string, status: NotebookControlStatus) => {
    const tab = current.current.tabs.find((item) => item.id === id);
    // Destination ownership is committed synchronously with a successful write.
    // A delayed React status from before Save As cannot restore the old path.
    const action = { type: "status" as const, id, ...status, path: tab?.path ?? status.path };
    current.current = notebookTabsReducer(current.current, action);
    dispatch(action);
  }, []);
  const onPathCommitted = useCallback(
    (id: string, path: string) => {
      const tab = current.current.tabs.find((item) => item.id === id);
      if (!tab) throw new Error("The notebook was closed before its save completed.");
      claims.claim(id, path);
      const action = {
        type: "status" as const,
        id,
        dirty: tab.dirty,
        busy: tab.busy,
        operationBusy: tab.operationBusy,
        path,
      };
      current.current = notebookTabsReducer(current.current, action);
      dispatch(action);
      claims.release(id, path);
    },
    [claims],
  );
  const onInitialOpenResult = useCallback(
    (id: string, success: boolean, error?: string) => {
      const origin = initialOrigins.current.get(id);
      initialOrigins.current.delete(id);
      if (success) return;
      const tab = current.current.tabs.find((item) => item.id === id);
      if (!tab) return;
      claims.release(id);
      current.current = notebookTabsReducer(current.current, { type: "remove", id });
      dispatch({ type: "remove", id });
      if (origin) {
        current.current = notebookTabsReducer(current.current, { type: "activate", id: origin });
        dispatch({ type: "activate", id: origin });
      }
      report(
        `Could not open ${tab?.name ?? "notebook"}: ${error ?? "Opening failed."} Existing notebooks are unchanged. Use Open notebook to retry.`,
      );
    },
    [claims, report],
  );
  const activate = (id: string) => {
    if (closing.current) return;
    current.current = notebookTabsReducer(current.current, { type: "activate", id });
    dispatch({ type: "activate", id });
  };
  const add = useCallback(
    (path?: string, reserved?: NotebookTab): NotebookTab | null => {
      if (closing.current || !live.current) return null;
      const owner = path && claims.owner(path);
      if (owner) {
        dispatch({ type: "activate", id: owner });
        return current.current.tabs.find((tab) => tab.id === owner) ?? null;
      }
      if (current.current.tabs.length >= MAX_NOTEBOOKS) {
        report("At most 64 notebooks can be open. Close a notebook before opening another.");
        return null;
      }
      const tab = reserved
        ? { ...reserved, name: nextUntitledNotebookName(current.current.tabs) }
        : reserveTab(path);
      setWelcomeFileError(null);
      if (path) {
        claims.claim(tab.id, path);
        initialOrigins.current.set(tab.id, current.current.activeId);
      }
      // Reserve synchronously as native callbacks may arrive before React commits.
      current.current = notebookTabsReducer(current.current, { type: "add", tab });
      dispatch({ type: "add", tab });
      return tab;
    },
    [claims, report, reserveTab],
  );
  const openNotebook = useCallback(
    async (providedPath?: string) => {
      if (opening.current || closing.current) return;
      opening.current = true;
      try {
        const path = providedPath ?? (await notebookBackend.choosePath("open"));
        if (path) add(path);
      } catch (error) {
        report(error instanceof Error ? error.message : String(error));
      } finally {
        opening.current = false;
      }
    },
    [add, notebookBackend, report],
  );
  const requestOpen = useCallback(() => {
    void openNotebook();
  }, [openNotebook]);
  const requestNew = useCallback(() => add(), [add]);
  const requestOpenFile = useCallback(async () => {
    if (
      opening.current ||
      closing.current ||
      !live.current ||
      current.current.tabs.length >= MAX_NOTEBOOKS
    )
      return;
    opening.current = true;
    setWelcomePicking(true);
    setWelcomeFileError(null);
    const reserved = reserveTab();
    const requestId = `welcome-${crypto.randomUUID()}`;
    pickerRequests.current.add(requestId);
    try {
      const response = await backend.selectDataFilePath(requestId, reserved.ownerId);
      if (!response) return;
      if (!live.current || closing.current) {
        await releasePickerResponse(response);
        return;
      }
      const tab = add(undefined, reserved);
      if (!tab) {
        await releasePickerResponse(response);
        return;
      }
      routes.prepared.set(requestId, { ownerId: tab.ownerId, response });
      const request: OpenDataRequest = { requestId, origin: "dialog", paths: [] };
      const listener = routes.data.get(tab.id);
      if (listener) listener.handler(request);
      else routes.queued.set(tab.id, [...(routes.queued.get(tab.id) ?? []), request]);
    } catch (error) {
      if (live.current)
        setWelcomeFileError({
          code:
            error && typeof error === "object" && "code" in error ? String(error.code) : undefined,
          message:
            error instanceof Error
              ? error.message
              : error && typeof error === "object" && "message" in error
                ? String(error.message)
                : String(error),
        });
    } finally {
      pickerRequests.current.delete(requestId);
      opening.current = false;
      if (live.current) setWelcomePicking(false);
    }
  }, [backend, reserveTab, releasePickerResponse, add, routes]);
  const closeTab = useCallback(
    async (id: string) => {
      if (closing.current) return;
      closing.current = true;
      try {
        dispatch({ type: "activate", id });
        const handle = handles.current.get(id);
        const approval = await handle?.controls?.confirmClose();
        if (!handle || !approval) return;
        if (!handle.controls?.validateClose(approval)) {
          report("Notebook changed during close review. Review its changes before closing.");
          return;
        }
        handle.retire();
        await handle.dispose();
        claims.release(id);
        focusAfterClose.current = true;
        current.current = notebookTabsReducer(current.current, { type: "remove", id });
        dispatch({ type: "remove", id });
      } catch (error) {
        handles.current.get(id)?.resume();
        report(error instanceof Error ? error.message : String(error));
      } finally {
        closing.current = false;
      }
    },
    [claims, report],
  );
  const closeWindow = useRef<() => Promise<void>>(async () => {});
  closeWindow.current = async () => {
    if (closing.current) return;
    closing.current = true;
    try {
      const tabs = [...current.current.tabs];
      const approvals: {
        id: string;
        handle: NotebookRuntimeHandle;
        approval: import("./NotebookControls").NotebookCloseApproval;
      }[] = [];
      for (const tab of tabs) {
        dispatch({ type: "activate", id: tab.id });
        const handle = handles.current.get(tab.id);
        const approval = await handle?.controls?.confirmClose();
        if (!handle || !approval) return;
        approvals.push({ id: tab.id, handle, approval });
      }
      // No await between final validation and retirement: queued authored results
      // cannot land in an already approved notebook between these two steps.
      for (const item of approvals)
        if (!item.handle.controls?.validateClose(item.approval)) {
          dispatch({ type: "activate", id: item.id });
          report("Notebook changed during close review. Review its changes before closing.");
          return;
        }
      approvals.forEach((item) => item.handle.retire());
      for (const requestId of pickerRequests.current)
        void backend.cancelOpenRequest(requestId).catch(() => {});
      await notebookBackend.closeWindow();
      live.current = false;
    } catch (error) {
      handles.current.forEach((handle) => handle.resume());
      report(error instanceof Error ? error.message : String(error));
    } finally {
      closing.current = false;
    }
  };
  const dirty = state.tabs.some((tab) => tab.dirty);
  useEffect(() => {
    void notebookBackend.setDirty(dirty, ++dirtySequence.current).catch(() => {});
  }, [notebookBackend, dirty]);
  useEffect(() => {
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (!current.current.tabs.length && event.key === "Escape") setWelcomeDrag(false);
      if (
        !current.current.tabs.length &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        ["s", "w"].includes(event.key.toLowerCase())
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        !event.shiftKey ||
        event.key.toLowerCase() !== "w"
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (document.querySelector("[aria-modal='true']")) return;
      void closeTab(current.current.activeId);
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [closeTab]);
  useEffect(() => {
    let disposed = false;
    const unlisteners: (() => void)[] = [];
    const retain = (unlisten: () => void) => {
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    };
    const routeData = (request: OpenDataRequest) => {
      if (disposed) return;
      const notebooks = request.paths.filter((path) => /\.dvnb$/i.test(path));
      const data = { ...request, paths: request.paths.filter((path) => !/\.dvnb$/i.test(path)) };
      if (data.paths.length) {
        const tab =
          current.current.tabs.find((item) => item.id === current.current.activeId) ?? add();
        if (tab) {
          const listener = routes.data.get(tab.id);
          if (listener) listener.handler(data);
          else routes.queued.set(tab.id, [...(routes.queued.get(tab.id) ?? []), data]);
        }
      }
      void (async () => {
        for (const path of notebooks) await openNotebook(path);
      })();
    };
    void backend
      .onOpenDataRequest(routeData, (error) => {
        const listener = routes.data.get(current.current.activeId);
        if (listener) listener.onError(error);
        else report(error.message);
      })
      .then(retain)
      .catch((error) => report(String(error)));
    void Promise.resolve()
      .then(async () => {
        if (!disposed) (await backend.takePendingOpenRequests()).forEach(routeData);
      })
      .catch((error) => report(String(error)));
    let dragOwner: string | null = null;
    void dragDropAdapter
      .onDragDropEvent((event) => {
        if (disposed) return;
        if (event.type === "enter") {
          dragOwner = current.current.activeId || null;
          if (!current.current.tabs.length) setWelcomeDrag(event.paths.length > 0);
        }
        if (
          event.type === "drop" &&
          (!current.current.tabs.length || event.paths.some((path) => /\.dvnb$/i.test(path)))
        ) {
          routes.drop.get(dragOwner ?? current.current.activeId)?.({ type: "leave" });
          routeData({
            requestId: `notebook-drop-${crypto.randomUUID()}`,
            origin: "dragDrop",
            paths: event.paths,
          });
        } else routes.drop.get(dragOwner ?? current.current.activeId)?.(event);
        if (event.type === "leave" || event.type === "drop") {
          dragOwner = null;
          setWelcomeDrag(false);
        }
      })
      .then(retain)
      .catch((error) => report(String(error)));
    if (isTauri())
      void listen("notebook-close-requested", () => {
        void closeWindow.current();
      }).then(retain);
    const browserClose = () => {
      void closeWindow.current();
    };
    const stopBrowserClose = notebookBackend.isMock
      ? onBrowserNotebookCloseRequest(browserClose)
      : () => {};
    void Promise.resolve()
      .then(async () => {
        if (disposed) return;
        const path = await notebookBackend.pendingOpen();
        if (!disposed && path) await openNotebook(path);
      })
      .catch((error) => report(String(error)));
    const unload = (event: BeforeUnloadEvent) => {
      if (current.current.tabs.some((tab) => tab.dirty)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", unload);
    return () => {
      disposed = true;
      stopBrowserClose();
      unlisteners.forEach((unlisten) => unlisten());
      window.removeEventListener("beforeunload", unload);
    };
  }, [backend, notebookBackend, dragDropAdapter, routes, openNotebook, report, add]);
  useEffect(() => {
    strip.current
      ?.querySelector<HTMLElement>(`[data-notebook-id="${state.activeId}"]`)
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [state.activeId]);
  useEffect(() => {
    if (!focusAfterClose.current) return;
    focusAfterClose.current = false;
    const next =
      strip.current?.querySelector<HTMLElement>(`[data-notebook-id="${state.activeId}"]`) ??
      document.querySelector<HTMLElement>('[data-testid="notebook-welcome"] button');
    next?.focus();
  }, [state.tabs, state.activeId]);
  useEffect(() => {
    if (!pendingMenu || pendingMenu.id !== state.activeId) return;
    if (pendingMenu.anchor.isConnected)
      handles.current
        .get(pendingMenu.id)
        ?.controls?.openMenuAt?.(pendingMenu.anchor, pendingMenu.point);
    setPendingMenu(null);
  }, [pendingMenu, state.activeId]);
  function requestRowMenu(tab: NotebookTab, anchor: HTMLButtonElement, point?: NotebookMenuPoint) {
    if (closing.current || (tab.operationBusy ?? tab.busy)) return;
    activate(tab.id);
    setPendingMenu({ id: tab.id, anchor, point });
  }
  function tabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const target =
      event.key === "ArrowUp"
        ? (index + state.tabs.length - 1) % state.tabs.length
        : event.key === "ArrowDown"
          ? (index + 1) % state.tabs.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? state.tabs.length - 1
              : null;
    if (target === null) return;
    event.preventDefault();
    activate(state.tabs[target].id);
    setSelectionVersion((value) => value + 1);
    strip.current
      ?.querySelector<HTMLElement>(`[data-notebook-id="${state.tabs[target].id}"]`)
      ?.focus();
  }
  return (
    <NotebookSidebar
      onNew={requestNew}
      onOpen={requestOpen}
      selectionVersion={selectionVersion}
      analysis={
        <>
          {state.notice && (
            <div className="notebook-host-notice" role="alert">
              <span>{state.notice}</span>
              <button
                aria-label="Dismiss notebook tab message"
                onClick={() => dispatch({ type: "notice", text: null })}
              >
                ×
              </button>
            </div>
          )}
          <div className="notebook-runtime-container">
            {!state.tabs.length && (
              <main
                className={`notebook-welcome${welcomeDrag ? " notebook-welcome--drag" : ""}`}
                data-testid="notebook-welcome"
                aria-labelledby="notebook-welcome-title"
              >
                <div className="notebook-welcome-content">
                  <h1 id="notebook-welcome-title">Welcome to Data Viewer</h1>
                  <p>
                    Open a saved notebook or start a new analysis. CSV, Parquet and other supported
                    data files open in a new notebook.
                  </p>
                  <div className="notebook-welcome-actions">
                    <button onClick={requestNew}>New notebook</button>
                    <button onClick={requestOpen}>Open notebook</button>
                    <button disabled={welcomePicking} onClick={() => void requestOpenFile()}>
                      {welcomePicking ? "Opening file…" : "Open file"}
                    </button>
                  </div>
                  {welcomeFileError && (
                    <div className="notebook-welcome-error" role="alert">
                      <strong>
                        Could not open the file
                        {welcomeFileError.code ? ` (${welcomeFileError.code})` : ""}
                      </strong>
                      <p>{welcomeFileError.message}</p>
                      <button onClick={() => void requestOpenFile()} disabled={welcomePicking}>
                        Try again
                      </button>
                    </div>
                  )}
                  <p className="notebook-welcome-hint">
                    You can also drop supported data files or .dvnb notebooks here. Workspace
                    settings are available after opening a notebook.
                  </p>
                </div>
              </main>
            )}
            {state.tabs.map((tab) => (
              <RetainedNotebook
                key={tab.id}
                tab={tab}
                active={tab.id === state.activeId}
                Workspace={Workspace}
                backend={backend}
                notebookBackend={notebookBackend}
                routes={routes}
                claims={claims}
                settings={settings}
                onStatus={onStatus}
                onNew={requestNew}
                onOpen={requestOpen}
                onClose={closeTab}
                onInitialOpenResult={onInitialOpenResult}
                onPathCommitted={onPathCommitted}
                register={register}
              />
            ))}
          </div>
        </>
      }
    >
      <div
        className="notebook-tabs-list"
        role="tablist"
        aria-label="Notebooks"
        aria-orientation="vertical"
        ref={strip}
      >
        {state.tabs.map((tab, index) => (
          <div
            className="notebook-tab-item"
            data-notebook-row={tab.id}
            key={tab.id}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              const anchor = event.currentTarget.querySelector<HTMLButtonElement>("[role='tab']");
              if (anchor) requestRowMenu(tab, anchor, { x: event.clientX, y: event.clientY });
            }}
            onKeyDown={(event) => {
              if (
                event.key !== "ContextMenu" &&
                !(
                  event.key === "F10" &&
                  event.shiftKey &&
                  !event.ctrlKey &&
                  !event.metaKey &&
                  !event.altKey
                )
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              const anchor = event.currentTarget.querySelector<HTMLButtonElement>("[role='tab']");
              if (anchor) requestRowMenu(tab, anchor);
            }}
          >
            <button
              role="tab"
              id={`notebook-tab-${tab.id}`}
              data-notebook-id={tab.id}
              data-dirty={tab.dirty}
              aria-selected={state.activeId === tab.id}
              aria-haspopup="menu"
              aria-controls={`notebook-panel-${tab.id}`}
              aria-label={`${tab.name}${tab.dirty ? " · Unsaved changes" : ""}`}
              tabIndex={state.activeId === tab.id ? 0 : -1}
              title={tab.path ?? tab.name}
              onClick={() => {
                activate(tab.id);
                setSelectionVersion((value) => value + 1);
              }}
              onKeyDown={(event) => tabKey(event, index)}
            >
              <span>{tab.name}</span>
              {tab.dirty && <span aria-hidden="true">●</span>}
            </button>
            <button
              className="notebook-tab-options"
              disabled={tab.operationBusy ?? tab.busy}
              aria-label={`Notebook options ${tab.name}`}
              title={`Notebook options ${tab.name}`}
              aria-haspopup="menu"
              onClick={(event) => {
                requestRowMenu(tab, event.currentTarget);
              }}
            >
              ⋯
            </button>
            <button
              className="notebook-tab-close"
              aria-label={`Close notebook ${tab.name}`}
              title={`Close notebook ${tab.name}`}
              disabled={tab.operationBusy ?? tab.busy}
              onClick={() => void closeTab(tab.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </NotebookSidebar>
  );
}
