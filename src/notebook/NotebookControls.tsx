import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ChevronDown } from "lucide-react";
import type { NotebookBackend } from "./backend";
import type {
  NotebookDiagnostic,
  NotebookOpenResponse,
  NotebookRenderedCard,
  NotebookRuntimeMap,
  NotebookSaveOptions,
  NotebookTargetFingerprint,
  NotebookWorkspace,
  NotebookShareOptions,
  NotebookRelinkResponse,
} from "./model";
import { notebookUuid } from "./runtimeAdapter";
import { notebookSourceScope } from "./shareScope";
import { notebookDirtySignature as signature } from "./dirtySignature";
import { NotebookModal as Modal } from "./NotebookModal";
import {
  notebookAnchorAvailable,
  notebookAnchorLayout,
  type NotebookMenuPoint,
} from "./menuAnchor";
import "./NotebookControls.css";

export interface NotebookCapture {
  workspace: NotebookWorkspace;
  runtime: NotebookRuntimeMap;
}
export interface NotebookControlHandle {
  openMenuAt?(anchor: HTMLElement, point?: NotebookMenuPoint): void;
  save(saveAs?: boolean): Promise<boolean>;
  confirmClose(): Promise<NotebookCloseApproval | null>;
  validateClose(approval: NotebookCloseApproval): boolean;
  dispose(): Promise<void>;
}
export interface NotebookCloseApproval {
  signature: string;
}
export interface NotebookControlStatus {
  dirty: boolean;
  busy: boolean;
  operationBusy?: boolean;
  path: string | null;
}
interface Props {
  menuHost?: HTMLElement | null;
  sidebarMenu?: boolean;
  active?: boolean;
  managed?: boolean;
  initialPath?: string;
  notebookName?: string;
  controlHandle?: MutableRefObject<NotebookControlHandle | null>;
  onInitialOpenResult?(success: boolean, error?: string): void;
  onStatusChange?(status: NotebookControlStatus): void;
  onNewNotebook?(): void;
  onOpenNotebook?(): void;
  onCloseNotebook?(): void;
  diagnosticsHost?: HTMLElement | null;
  backend: NotebookBackend;
  revision: number;
  capture(): NotebookCapture;
  prepareCapture?(captured: NotebookCapture): Promise<NotebookCapture>;
  renderCards(
    workspace: NotebookWorkspace,
    runtime: NotebookRuntimeMap,
    sheetIds: string[],
    operationId: string,
    captureId: string,
    extent: "current" | "entire",
  ): Promise<NotebookRenderedCard[]>;
  restore(opened: NotebookOpenResponse): Promise<void>;
  prepareRestore?(
    opened: NotebookOpenResponse,
  ): (() => void | Promise<void>) | Promise<() => void | Promise<void>>;
  reset(): Promise<void>;
  relink(previousSourceId: string, response: NotebookRelinkResponse): Promise<void>;
  onCaptureGate?(gated: boolean): void;
  cancelRendering?(operationId: string): void;
}
const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : error && typeof error === "object" && "message" in error
      ? String(error.message)
      : String(error);
const filename = (path: string) => path.split(/[\\/]/).slice(-1)[0] ?? path;
const emptyOptions = (): NotebookSaveOptions => ({
  includeSourceIds: [],
  includeLastResults: true,
});

export function NotebookControls({
  menuHost,
  sidebarMenu = false,
  active = true,
  managed = false,
  initialPath,
  notebookName,
  controlHandle,
  onStatusChange,
  onNewNotebook,
  onOpenNotebook,
  onCloseNotebook,
  onInitialOpenResult,
  diagnosticsHost,
  backend,
  revision,
  capture,
  prepareCapture,
  renderCards,
  restore,
  prepareRestore,
  reset,
  relink,
  onCaptureGate,
  cancelRendering,
}: Props) {
  const [menu, setMenu] = useState(false);
  const menuPanel = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const [externalAnchor, setExternalAnchor] = useState<HTMLElement | null>(null);
  const [menuPoint, setMenuPoint] = useState<NotebookMenuPoint | null>(null);
  const [anchorLayout, setAnchorLayout] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState({ left: 8, top: 8 });
  const menuLocation = useRef(menuHost);
  const menuFocusLast = useRef(false);
  const menuVisible =
    menu &&
    active &&
    menuLocation.current === menuHost &&
    (!sidebarMenu || Boolean(externalAnchor?.isConnected));
  useEffect(() => {
    if (!active || menuLocation.current !== menuHost) setMenu(false);
    menuLocation.current = menuHost;
  }, [active, menuHost]);
  useLayoutEffect(() => {
    if (!menuVisible || !sidebarMenu || !externalAnchor) return;
    const position = () => {
      if (
        !notebookAnchorAvailable(externalAnchor) ||
        notebookAnchorLayout(externalAnchor) !== anchorLayout
      ) {
        setMenu(false);
        return;
      }
      const rect = externalAnchor.getBoundingClientRect();
      const popup = menuPanel.current?.getBoundingClientRect();
      setMenuPosition({
        left: Math.max(
          8,
          Math.min(menuPoint?.x ?? rect.right + 4, window.innerWidth - (popup?.width || 232) - 8),
        ),
        top: Math.max(
          8,
          Math.min(menuPoint?.y ?? rect.top, window.innerHeight - (popup?.height || 240) - 8),
        ),
      });
    };
    position();
    const scroll = (event: Event) => {
      const target = event.target;
      const ownerDocument = externalAnchor.ownerDocument;
      if (
        target === window ||
        target instanceof Window ||
        target === ownerDocument ||
        target === ownerDocument.defaultView ||
        (target instanceof Element && target.contains(externalAnchor))
      )
        setMenu(false);
    };
    window.addEventListener("resize", position);
    window.addEventListener("scroll", scroll, true);
    const observer = new MutationObserver(() => {
      if (
        !notebookAnchorAvailable(externalAnchor) ||
        notebookAnchorLayout(externalAnchor) !== anchorLayout
      )
        setMenu(false);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "hidden",
        "inert",
        "data-layout",
        "aria-selected",
        "disabled",
        "style",
        "class",
      ],
    });
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", scroll, true);
      observer.disconnect();
    };
  }, [menuVisible, sidebarMenu, externalAnchor, menuPoint, anchorLayout]);
  useEffect(() => {
    if (!menuVisible) return;
    const items = menuPanel.current?.querySelectorAll<HTMLButtonElement>("button");
    const target = menuFocusLast.current ? items?.[items.length - 1] : items?.[0];
    target?.focus();
  }, [menuVisible, menuHost, externalAnchor]);
  useEffect(() => {
    if (!menuVisible) return;
    const outside = (event: globalThis.PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menuPanel.current?.contains(event.target) &&
        !menuTrigger.current?.contains(event.target) &&
        !externalAnchor?.contains(event.target)
      ) {
        const opener = sidebarMenu ? externalAnchor : menuTrigger.current;
        if (menuPanel.current?.contains(document.activeElement) && notebookAnchorAvailable(opener))
          opener.focus();
        setMenu(false);
      }
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [menuVisible, externalAnchor, sidebarMenu]);
  const focusMenuTrigger = useCallback(() => {
    const trigger = sidebarMenu ? externalAnchor : menuTrigger.current;
    if (active && notebookAnchorAvailable(trigger)) trigger.focus();
  }, [active, sidebarMenu, externalAnchor]);
  const [dirty, setDirty] = useState(false);
  const [target, setTarget] = useState<{
    path: string;
    fingerprint: NotebookTargetFingerprint;
  } | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState<{ id: string; text: string } | null>(null);
  const [guard, setGuard] = useState<(() => void) | null>(null);
  const closeDecision = useRef<((accepted: NotebookCloseApproval | null) => void) | null>(null);
  const cancelGuard = () => {
    setGuard(null);
    closeDecision.current?.(null);
    closeDecision.current = null;
  };
  const [saveDialog, setSaveDialog] = useState<{
    workspace: NotebookWorkspace;
    resolve(value: NotebookSaveOptions | null): void;
    options: NotebookSaveOptions;
  } | null>(null);
  const [share, setShare] = useState<{
    kind: "html" | "jupyter";
    workspace: NotebookWorkspace;
    options: NotebookShareOptions;
    mode: "currentResults" | "rerunSources";
  } | null>(null);
  const [sourcePanel, setSourcePanel] = useState<NotebookWorkspace | null>(null);
  const [diagnostics, setDiagnostics] = useState<NotebookDiagnostic[]>([]);
  const [stageId, setStageId] = useState<string | null>(null);
  const stageRef = useRef<string | null>(null);
  const [changedSource, setChangedSource] = useState<{
    sourceId: string;
    path: string;
    text: string;
  } | null>(null);
  const [gate, setGate] = useState(false);
  const baseline = useRef<string | null>(null);
  const savedWorkspace = useRef<NotebookWorkspace | null>(null);
  const live = useRef({
    capture,
    prepareCapture,
    renderCards,
    restore,
    prepareRestore,
    reset,
    relink,
    revision,
    onCaptureGate,
  });
  live.current = {
    capture,
    prepareCapture,
    renderCards,
    restore,
    prepareRestore,
    reset,
    relink,
    revision,
    onCaptureGate,
  };
  const activeOperation = useRef<string | null>(null);
  const operationError = useRef<string | undefined>(undefined);
  const cancelledOperations = useRef(new Set<string>());
  const options = useRef(emptyOptions());
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const targetRef = useRef(target);
  targetRef.current = target;
  const mounted = useRef(true);
  const dirtyMessageSequence = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    try {
      const next = signature(live.current.capture().workspace);
      if (baseline.current === null) baseline.current = next;
      setDirty(next !== baseline.current);
    } catch {
      setDirty(true);
    }
  }, [revision]);
  useEffect(() => {
    if (!managed) void backend.setDirty(dirty, ++dirtyMessageSequence.current).catch(() => {});
  }, [backend, dirty, managed]);
  useEffect(() => {
    onStatusChange?.({
      dirty,
      busy: Boolean(busy || gate || saveDialog || share || guard || sourcePanel || changedSource),
      operationBusy: Boolean(busy),
      path: target?.path ?? null,
    });
  }, [
    dirty,
    busy,
    gate,
    saveDialog,
    share,
    guard,
    sourcePanel,
    changedSource,
    target,
    onStatusChange,
  ]);
  const busyId = busy?.id;
  useEffect(() => {
    if (!busyId) return;
    const timer = window.setInterval(() => {
      void backend
        .progress(busyId)
        .then((progress) => {
          if (activeOperation.current === busyId && progress.message)
            setBusy({ id: busyId, text: progress.message });
        })
        .catch(() => {});
    }, 300);
    return () => window.clearInterval(timer);
  }, [backend, busyId]);
  const setCaptureGate = useCallback((value: boolean) => {
    setGate(value);
    live.current.onCaptureGate?.(value);
  }, []);
  const cancelOperation = (operationId: string) => {
    cancelledOperations.current.add(operationId);
    cancelRendering?.(operationId);
    void backend.cancel(operationId);
  };
  const perform = useCallback(
    async <T,>(
      text: string,
      action: (operationId: string) => Promise<T>,
    ): Promise<T | undefined> => {
      if (activeOperation.current) return undefined;
      const id = notebookUuid();
      activeOperation.current = id;
      operationError.current = undefined;
      setBusy({ id, text });
      setNotice(null);
      setMenu(false);
      try {
        return await action(id);
      } catch (error) {
        operationError.current = cancelledOperations.current.has(id)
          ? "Operation cancelled."
          : message(error);
        if (mounted.current)
          setNotice({
            text: cancelledOperations.current.has(id) ? "Operation cancelled." : message(error),
            error: !cancelledOperations.current.has(id),
          });
        return undefined;
      } finally {
        cancelledOperations.current.delete(id);
        if (activeOperation.current === id) {
          activeOperation.current = null;
          if (mounted.current) {
            setBusy(null);
            setCaptureGate(false);
          }
        }
      }
    },
    [setCaptureGate],
  );
  const save = useCallback(
    async (saveAs = false): Promise<boolean> => {
      if (activeOperation.current) return false;
      let saveOptions = options.current;
      if (!targetRef.current || saveAs) {
        try {
          const workspace = live.current.capture().workspace;
          const selected = await new Promise<NotebookSaveOptions | null>((resolve) =>
            setSaveDialog({
              workspace,
              resolve,
              options: {
                ...options.current,
                includeSourceIds: [...options.current.includeSourceIds],
              },
            }),
          );
          if (!selected) return false;
          saveOptions = selected;
        } catch (error) {
          setNotice({ text: message(error), error: true });
          return false;
        }
      }
      const result = await perform("Preparing notebook to save…", async (operationId) => {
        setCaptureGate(true);
        const initialCapture = live.current.capture();
        const capturedRevision = live.current.revision;
        const captured = (await live.current.prepareCapture?.(initialCapture)) ?? initialCapture;
        const capturedSignature = signature(captured.workspace);
        const lease = await backend.beginCapture({
          operationId,
          revision: capturedRevision,
          ...captured,
          options: saveOptions,
        });
        setCaptureGate(false);
        try {
          if (cancelledOperations.current.has(operationId)) throw new Error("Save cancelled.");
          const path =
            !targetRef.current || saveAs
              ? await backend.choosePath(
                  "save",
                  targetRef.current ? filename(targetRef.current.path) : "Untitled.dvnb",
                )
              : targetRef.current.path;
          if (!path) return false;
          if (cancelledOperations.current.has(operationId)) throw new Error("Save cancelled.");
          const saved = await backend.write({
            operationId,
            captureId: lease.captureId,
            target: {
              path,
              expected: targetRef.current?.path === path ? targetRef.current.fingerprint : null,
            },
          });
          if (!mounted.current) return false;
          targetRef.current = saved.target;
          savedWorkspace.current = saved.workspace;
          setTarget(saved.target);
          options.current = saveOptions;
          baseline.current = capturedSignature;
          setDirty(signature(live.current.capture().workspace) !== capturedSignature);
          setNotice({ text: "Notebook saved." });
          return true;
        } finally {
          await backend.releaseCapture(lease.captureId).catch(() => {});
        }
      });
      return result === true;
    },
    [backend, perform, setCaptureGate],
  );
  const guarded = (action: () => void) => {
    setMenu(false);
    if (activeOperation.current || saveDialog) return;
    if (dirtyRef.current) setGuard(() => action);
    else action();
  };
  const open = async (providedPath?: string) => {
    const result = await perform("Opening notebook…", async (operationId) => {
      const path = providedPath ?? (await backend.choosePath("open"));
      if (!path) return;
      setGate(true);
      const opened = await backend.open(operationId, path);
      let committed = false;
      try {
        if (cancelledOperations.current.has(operationId)) throw new Error("Open cancelled.");
        const previousStage = stageRef.current;
        const preparedApply = live.current.prepareRestore
          ? await live.current.prepareRestore(opened)
          : () => live.current.restore(opened);
        const restoredOptions = {
          includeSourceIds: opened.workspace.sources
            .filter((source) => source.entry)
            .map((source) => source.id),
          includeLastResults: true,
        };
        if (cancelledOperations.current.has(operationId)) throw new Error("Open cancelled.");
        await backend.commitOpen(opened.stageId);
        await preparedApply();
        committed = true;
        setTarget(opened.target);
        targetRef.current = opened.target;
        savedWorkspace.current = opened.workspace;
        stageRef.current = opened.stageId;
        setStageId(opened.stageId);
        setDiagnostics(opened.diagnostics);
        if (previousStage && previousStage !== opened.stageId)
          await backend.releaseStage(previousStage).catch(() => {});
        options.current = restoredOptions;
        baseline.current = null;
        setDirty(false);
        setNotice({ text: "Notebook opened. Saved SQL has not been executed." });
        return true;
      } finally {
        if (!committed) await backend.releaseStage(opened.stageId).catch(() => {});
      }
    });
    return result === true;
  };
  const newNotebook = async () => {
    await live.current.reset();
    if (stageRef.current) await backend.releaseStage(stageRef.current).catch(() => {});
    stageRef.current = null;
    savedWorkspace.current = null;
    setTarget(null);
    targetRef.current = null;
    setStageId(null);
    setDiagnostics([]);
    options.current = emptyOptions();
    baseline.current = null;
    setDirty(false);
    setNotice(null);
  };
  if (controlHandle)
    controlHandle.current = {
      openMenuAt: (anchor, point) => {
        if (
          !active ||
          !notebookAnchorAvailable(anchor) ||
          activeOperation.current ||
          busy ||
          gate ||
          saveDialog ||
          share ||
          guard ||
          sourcePanel ||
          changedSource
        )
          return;
        setExternalAnchor(anchor);
        setMenuPoint(point ?? null);
        setAnchorLayout(notebookAnchorLayout(anchor));
        menuFocusLast.current = false;
        setMenu(true);
      },
      save,
      confirmClose: async () => {
        if (activeOperation.current || saveDialog || share || guard || sourcePanel || changedSource)
          return null;
        if (menuVisible) focusMenuTrigger();
        setMenu(false);
        let current: string;
        try {
          current = signature(live.current.capture().workspace);
        } catch (error) {
          setNotice({ text: message(error), error: true });
          return null;
        }
        if (current === baseline.current) return { signature: current };
        return new Promise<NotebookCloseApproval | null>((resolve) => {
          closeDecision.current = resolve;
          setGuard(() => () => {
            try {
              closeDecision.current?.({ signature: signature(live.current.capture().workspace) });
            } catch (error) {
              setNotice({ text: message(error), error: true });
              closeDecision.current?.(null);
            }
            closeDecision.current = null;
          });
        });
      },
      validateClose: (approval) => {
        try {
          return (
            !activeOperation.current &&
            signature(live.current.capture().workspace) === approval.signature
          );
        } catch {
          return false;
        }
      },
      dispose: async () => {
        const stage = stageRef.current;
        stageRef.current = null;
        if (stage) await backend.releaseStage(stage);
      },
    };
  const initialOpened = useRef(false);
  useEffect(() => {
    if (!initialPath || initialOpened.current) return;
    initialOpened.current = true;
    void open(initialPath).then((success) =>
      onInitialOpenResult?.(success, operationError.current),
    );
    // Initial loading happens once for this retained runtime, including StrictMode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPath]);
  useEffect(() => {
    const handle = (event: globalThis.KeyboardEvent) => {
      if (!active) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (document.querySelector("[aria-modal='true']")) return;
        if (!saveDialog && !share && !guard && !activeOperation.current) {
          if (menuVisible) focusMenuTrigger();
          setMenu(false);
          void save(event.shiftKey);
        }
      }
    };
    window.addEventListener("keydown", handle, true);
    return () => window.removeEventListener("keydown", handle, true);
  }, [save, saveDialog, share, guard, active, menuVisible, focusMenuTrigger]);
  const requestClose = useRef<() => void>(() => {});
  requestClose.current = () =>
    guarded(() => {
      void backend.closeWindow();
    });
  useEffect(() => {
    if (managed) return;
    const unload = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", unload);
    let dispose: (() => void) | undefined;
    let cancelled = false;
    if (isTauri())
      void listen("notebook-close-requested", () => requestClose.current()).then((unlisten) => {
        if (cancelled) unlisten();
        else dispose = unlisten;
      });
    void Promise.resolve()
      .then(async () => {
        if (cancelled) return;
        const path = await backend.pendingOpen();
        if (path && !cancelled)
          guarded(() => {
            void open(path);
          });
      })
      .catch((error) => {
        if (!cancelled) setNotice({ text: message(error), error: true });
      });
    return () => {
      cancelled = true;
      dispose?.();
      window.removeEventListener("beforeunload", unload);
    };
    // Mount-scoped native listener delegates to current guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, managed]);
  const beginShare = (kind: "html" | "jupyter") => {
    setMenu(false);
    try {
      const workspace = capture().workspace;
      if (!workspace.state.charts.some((sheet) => sheet.cards.length))
        throw new Error("Create a chart before exporting an analysis.");
      setShare({
        kind,
        workspace,
        options: {
          sheetIds: workspace.state.active.sheetId
            ? [workspace.state.active.sheetId]
            : [workspace.state.charts[0].id],
          extent: "current",
          includeLabels: true,
          includeSql: true,
          includePaths: false,
          includeSourceDescriptions: true,
        },
        mode: "currentResults",
      });
    } catch (error) {
      setNotice({ text: message(error), error: true });
    }
  };
  const exportShare = async () => {
    if (!share) return;
    const selection = share;
    setShare(null);
    await perform("Preparing export…", async (operationId) => {
      setCaptureGate(true);
      const initialCapture = live.current.capture();
      const captured = (await live.current.prepareCapture?.(initialCapture)) ?? initialCapture;
      const unavailable = captured.workspace.state.charts
        .filter((sheet) => selection.options.sheetIds.includes(sheet.id))
        .flatMap((sheet) => sheet.cards)
        .find((card) => card.binding?.kind === "unavailable");
      if (unavailable)
        throw new Error(
          `Reconnect the SQL source for '${unavailable.title}' before exporting this sheet.`,
        );
      const originals = notebookSourceScope(captured.workspace, selection.options.sheetIds);
      if (
        selection.kind === "jupyter" &&
        selection.mode === "rerunSources" &&
        captured.workspace.sources.some(
          (source) => originals.has(source.id) && source.format === "oefH5",
        )
      )
        throw new Error(
          "Jupyter cannot read OEF H5 originals with the supplied setup. Choose Current results to export the data already read by this app.",
        );
      const lease = await backend.beginCapture({
        operationId,
        revision: live.current.revision,
        ...captured,
        options: {
          includeSourceIds:
            selection.kind === "jupyter" && selection.mode === "rerunSources" ? [...originals] : [],
          includeLastResults: true,
        },
      });
      setCaptureGate(false);
      try {
        if (cancelledOperations.current.has(operationId)) throw new Error("Export cancelled.");
        const cards = await live.current.renderCards(
          captured.workspace,
          captured.runtime,
          selection.options.sheetIds,
          operationId,
          lease.captureId,
          selection.options.extent,
        );
        const path = await backend.choosePath(
          selection.kind,
          selection.kind === "html" ? "analysis.html" : "analysis.zip",
        );
        if (!path) return;
        if (cancelledOperations.current.has(operationId)) throw new Error("Export cancelled.");
        const request = {
          operationId,
          workspace: captured.workspace,
          cards,
          options: selection.options,
        };
        let success: boolean;
        if (selection.kind === "html") {
          const { buildNotebookHtml } = await import("./exportHtml");
          success = await backend.exportHtml(operationId, await buildNotebookHtml(request), path);
        } else
          success = await backend.exportJupyter(
            {
              ...request,
              captureId: lease.captureId,
              runtime: captured.runtime,
              options: { ...selection.options, mode: selection.mode },
            },
            path,
          );
        setNotice({ text: success ? "Analysis exported." : "Export cancelled." });
      } finally {
        await backend.releaseCapture(lease.captureId).catch(() => {});
      }
    });
  };
  const locate = async (sourceId: string, selectedPath?: string, acceptContentChange = false) => {
    if (!stageId) return;
    try {
      if (capture().runtime.blocks.some((block) => block.fileSelection?.sourceId === sourceId))
        throw new Error(
          "Save and reopen the notebook to freeze the new file selections before reconnecting this source. Existing saved selections remain available without the source.",
        );
    } catch (error) {
      setNotice({ text: message(error), error: true });
      return;
    }
    await perform("Checking source…", async (operationId) => {
      const path = selectedPath ?? (await backend.choosePath("source"));
      if (!path) return;
      setCaptureGate(true);
      const response = await backend.relink({
        operationId,
        stageId,
        sourceId,
        path,
        acceptContentChange,
      });
      if (
        !response.runtime &&
        !acceptContentChange &&
        response.diagnostics.some((item) =>
          ["contentChanged", "metadataOnly", "metadataChanged", "schemaChanged"].includes(
            item.code,
          ),
        )
      ) {
        setChangedSource({
          sourceId,
          path,
          text: response.diagnostics.map((item) => item.message).join(" "),
        });
        return;
      }
      await live.current.relink(sourceId, response);
      setDiagnostics((old) => [
        ...old.filter((item) => item.sourceId !== sourceId),
        ...response.diagnostics,
      ]);
      setDirty(true);
    });
  };
  const renderMenu = (panel: ReactNode) =>
    sidebarMenu ? createPortal(panel, document.body) : panel;
  const menuContent = (
    <div className="notebook-menu-anchor">
      {!sidebarMenu && (
        <button
          ref={menuTrigger}
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuVisible}
          onClick={() => {
            menuFocusLast.current = false;
            setMenu(!menuVisible);
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            menuFocusLast.current = event.key === "ArrowUp";
            setMenu(true);
          }}
          disabled={Boolean(busy)}
        >
          Notebook
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      )}
      {menuVisible &&
        renderMenu(
          <div
            ref={menuPanel}
            role="menu"
            aria-label="Notebook"
            className={`notebook-menu${sidebarMenu ? " notebook-menu--sidebar" : ""}`}
            style={sidebarMenu ? menuPosition : undefined}
            onClickCapture={(event) => {
              // The clicked item is about to unmount. Give dialogs a stable
              // return target without changing nested-dialog focus restoration.
              if (event.target instanceof Element && event.target.closest("[role='menuitem']"))
                focusMenuTrigger();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                setMenu(false);
                focusMenuTrigger();
              }
              const items = [
                ...(menuPanel.current?.querySelectorAll<HTMLButtonElement>("button") ?? []),
              ];
              const index = items.indexOf(document.activeElement as HTMLButtonElement);
              const targetIndex =
                event.key === "ArrowDown"
                  ? (index + 1) % items.length
                  : event.key === "ArrowUp"
                    ? (index + items.length - 1) % items.length
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? items.length - 1
                        : null;
              if (targetIndex !== null) {
                event.preventDefault();
                event.stopPropagation();
                items[targetIndex]?.focus();
              }
            }}
          >
            {!sidebarMenu && (
              <>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(false);
                    return onNewNotebook
                      ? onNewNotebook()
                      : guarded(() => {
                          void newNotebook();
                        });
                  }}
                >
                  New notebook
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(false);
                    return onOpenNotebook
                      ? onOpenNotebook()
                      : guarded(() => {
                          void open();
                        });
                  }}
                >
                  Open notebook
                </button>
              </>
            )}
            <button
              role="menuitem"
              onClick={() => {
                setMenu(false);
                void save();
              }}
            >
              Save
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setMenu(false);
                void save(true);
              }}
            >
              Save as
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setMenu(false);
                try {
                  const current = capture().workspace;
                  current.sources = current.sources.map((source) => {
                    const saved = savedWorkspace.current?.sources.find(
                      (item) => item.id === source.id,
                    );
                    return saved
                      ? { ...source, fingerprint: saved.fingerprint, entry: saved.entry }
                      : source;
                  });
                  setSourcePanel(current);
                } catch (error) {
                  setNotice({ text: message(error), error: true });
                }
              }}
            >
              Notebook sources
            </button>
            <button role="menuitem" onClick={() => beginShare("html")}>
              Export sheet HTML
            </button>
            <button role="menuitem" onClick={() => beginShare("jupyter")}>
              Export Jupyter notebook
            </button>
            {sidebarMenu && onCloseNotebook && (
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  onCloseNotebook();
                }}
              >
                Close notebook
              </button>
            )}
          </div>,
        )}
    </div>
  );
  return (
    <div
      className={`notebook-controls${sidebarMenu || menuHost !== undefined ? " notebook-controls--hosted" : ""}`}
    >
      {sidebarMenu || menuHost === undefined
        ? menuContent
        : active && menuHost
          ? createPortal(menuContent, menuHost)
          : null}
      <span className="notebook-name" aria-label="Notebook status" title={target?.path}>
        {target ? filename(target.path) : (notebookName ?? "Untitled notebook")}
        {dirty ? " · Unsaved changes" : ""}
      </span>
      {notice && (
        <div
          className={`notebook-notice${notice.error ? " notebook-notice--error" : ""}`}
          role={notice.error ? "alert" : "status"}
        >
          <span>{notice.text}</span>
          <button aria-label="Dismiss notebook message" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}
      {busy && !gate && (
        <div className="notebook-progress" role="status">
          <span>{busy.text}</span>
          <button onClick={() => cancelOperation(busy.id)}>Cancel</button>
        </div>
      )}
      {diagnostics.length > 0 &&
        (() => {
          const panel = (
            <details className="notebook-diagnostics">
              <summary>{diagnostics.length} notebook source or result notices</summary>
              {diagnostics.map((item, index) => (
                <div key={`${item.code}-${index}`}>
                  <span>{item.message}</span>
                  {item.sourceId && stageId && (
                    <button onClick={() => void locate(item.sourceId!)}>Locate file</button>
                  )}
                </div>
              ))}
            </details>
          );
          return diagnosticsHost ? createPortal(panel, diagnosticsHost) : panel;
        })()}
      {active && gate && (
        <Modal
          title="Preparing notebook to save"
          onCancel={() => {
            if (busy) cancelOperation(busy.id);
          }}
        >
          <p>{busy?.text ?? "Preparing your analysis and the data needed to reopen it…"}</p>
          <footer>
            <button
              onClick={() => {
                if (busy) cancelOperation(busy.id);
              }}
            >
              Cancel
            </button>
          </footer>
        </Modal>
      )}
      {active && changedSource && (
        <Modal title="Source changed" onCancel={() => setChangedSource(null)}>
          <p>{changedSource.text}</p>
          <p>
            If you use this file, new queries will read it. Results already saved in the notebook
            stay unchanged and keep the SQL that produced them. If columns have changed, you may
            need to match them before using saved views or charts.
          </p>
          <footer>
            <button
              onClick={() => {
                const changed = changedSource;
                setChangedSource(null);
                void locate(changed.sourceId, changed.path, true);
              }}
            >
              Use changed source
            </button>
            <button onClick={() => setChangedSource(null)}>Cancel</button>
          </footer>
        </Modal>
      )}
      {active && sourcePanel && (
        <Modal title="Notebook sources" onCancel={() => setSourcePanel(null)}>
          <p>
            These files supply the data for this analysis. Use Locate file if a file has moved or
            you want to reconnect it to a different copy.
          </p>
          {sourcePanel.sources.length ? (
            sourcePanel.sources.map((source) => (
              <div className="notebook-source-item" key={source.id}>
                <strong>{source.label}</strong>
                <small>{source.path ?? "Copy saved inside this notebook"}</small>
                <p>
                  {source.entry ? "Copy included in the notebook" : "Linked to a file on disk"} ·{" "}
                  {source.fingerprint?.sha256
                    ? "A content fingerprint was saved for checking file changes."
                    : "File size and modified time were recorded; these alone do not verify the contents."}
                </p>
                <button
                  disabled={!stageId}
                  onClick={() => {
                    setSourcePanel(null);
                    void locate(source.id);
                  }}
                >
                  Locate file
                </button>
              </div>
            ))
          ) : (
            <p>No source files in this notebook.</p>
          )}
          {!stageId && <p>To reconnect a source, first save this notebook and reopen it.</p>}
          <footer>
            <button onClick={() => setSourcePanel(null)}>Close</button>
          </footer>
        </Modal>
      )}
      {active && guard && (
        <Modal title="Unsaved notebook changes" onCancel={cancelGuard}>
          <p>
            Save {notebookName ?? (target ? filename(target.path) : "the current analysis")} before
            continuing?
          </p>
          <footer>
            <button
              onClick={() => {
                const action = guard;
                setGuard(null);
                void save().then((saved) => {
                  if (!saved) {
                    closeDecision.current?.(null);
                    closeDecision.current = null;
                    return;
                  }
                  try {
                    if (signature(live.current.capture().workspace) === baseline.current) {
                      action();
                      return;
                    }
                  } catch {
                    /* Keep the live work when a fresh capture is unavailable. */
                  }
                  setNotice({
                    text: "Notebook changed while saving. Review the new changes before closing.",
                    error: true,
                  });
                  dirtyRef.current = true;
                  setDirty(true);
                  closeDecision.current?.(null);
                  closeDecision.current = null;
                });
              }}
            >
              Save changes
            </button>
            <button
              onClick={() => {
                const action = guard;
                setGuard(null);
                action();
              }}
            >
              Discard changes
            </button>
            <button onClick={cancelGuard}>Cancel</button>
          </footer>
        </Modal>
      )}
      {active && saveDialog && (
        <Modal
          title="Save notebook options"
          onCancel={() => {
            saveDialog.resolve(null);
            setSaveDialog(null);
          }}
        >
          <p>
            Save your analysis, SQL tabs and chart sheets as a Data Viewer Notebook (.dvnb) to
            continue working later. Your SQL drafts are saved separately from the SQL that produced
            each result. Opening a notebook does not run its SQL. Selected data blocks and results
            pinned to charts are always included, even without the original files.
          </p>
          {saveDialog.workspace.blocks.length > 0 && (
            <p>
              {saveDialog.workspace.blocks.length} selected data blocks ({" "}
              {saveDialog.workspace.blocks
                .reduce((rows, block) => rows + block.rowCount, 0)
                .toLocaleString()}{" "}
              rows) will be included, with their selected columns.
            </p>
          )}
          <label>
            <input
              type="checkbox"
              checked={saveDialog.options.includeLastResults}
              onChange={(event) =>
                setSaveDialog({
                  ...saveDialog,
                  options: { ...saveDialog.options, includeLastResults: event.target.checked },
                })
              }
            />
            Include last successful SQL results
          </label>
          <p>
            Keep completed results to view them without rerunning SQL. If unchecked, results not
            pinned to charts will be unavailable after reopening. A new run uses the editor's
            current SQL, which may differ from the query that produced the previous result.
          </p>
          <p>
            <strong>Original files</strong> — check a file to copy it into this notebook in its
            original format. Leave it unchecked to save only its location; that file must still be
            available to browse it or run queries. Choose Locate file after reopening if it has
            moved.
          </p>
          <div className="notebook-source-options">
            {saveDialog.workspace.sources.map((source) => (
              <label key={source.id} title={source.path ?? undefined}>
                <input
                  type="checkbox"
                  aria-label={`Include ${source.label}`}
                  checked={saveDialog.options.includeSourceIds.includes(source.id)}
                  onChange={(event) =>
                    setSaveDialog({
                      ...saveDialog,
                      options: {
                        ...saveDialog.options,
                        includeSourceIds: event.target.checked
                          ? [...saveDialog.options.includeSourceIds, source.id]
                          : saveDialog.options.includeSourceIds.filter((id) => id !== source.id),
                      },
                    })
                  }
                />
                <span>{source.label}</span>
                <small>
                  {source.fingerprint?.bytes
                    ? `${BigInt(source.fingerprint.bytes).toLocaleString()} bytes`
                    : "Size unknown"}{" "}
                  ·{" "}
                  {saveDialog.options.includeSourceIds.includes(source.id)
                    ? "Copy into this notebook"
                    : "Keep an external file link"}
                  {source.csv
                    ? ` · CSV: ${source.csv.profile.mode === "auto" ? "detected column types" : source.csv.profile.mode === "allText" ? "all columns as text" : "custom column types"}, ${source.csv.headerUsed ? "with a header row" : "without a header row"}`
                    : ` · ${source.format}`}
                </small>
              </label>
            ))}
          </div>
          <p>
            Known size of selected original files:{" "}
            {saveDialog.workspace.sources
              .filter((source) => saveDialog.options.includeSourceIds.includes(source.id))
              .reduce((bytes, source) => bytes + BigInt(source.fingerprint?.bytes ?? "0"), 0n)
              .toLocaleString()}{" "}
            bytes. The notebook will also contain your analysis settings and included results. Files
            with an unknown size are not counted here. Large originals are copied without further
            compression.
          </p>
          <footer>
            <button
              onClick={() => {
                saveDialog.resolve(saveDialog.options);
                setSaveDialog(null);
              }}
            >
              Save notebook
            </button>
            <button
              onClick={() => {
                saveDialog.resolve(null);
                setSaveDialog(null);
              }}
            >
              Cancel
            </button>
          </footer>
        </Modal>
      )}
      {active && share && (
        <Modal
          title={share.kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook"}
          onCancel={() => setShare(null)}
        >
          <p>
            {share.kind === "html"
              ? "Share the selected chart sheets as one HTML file. Recipients can open it in a browser without this app or an internet connection."
              : "Share an editable Python notebook (.ipynb) in a ZIP with its data and setup instructions. Recipients install the listed packages, open analysis.ipynb in Jupyter and run the cells. Nothing is run during export."}
          </p>
          <fieldset className="notebook-sheet-options">
            <legend>Sheets</legend>
            <div className="notebook-sheet-actions">
              <button
                onClick={() =>
                  setShare({
                    ...share,
                    options: {
                      ...share.options,
                      sheetIds: share.workspace.state.charts.map((sheet) => sheet.id),
                    },
                  })
                }
              >
                Select all
              </button>
              <button
                onClick={() => setShare({ ...share, options: { ...share.options, sheetIds: [] } })}
              >
                Clear all
              </button>
              <span>{share.options.sheetIds.length} selected</span>
            </div>
            <div className="notebook-sheet-list">
              {share.workspace.state.charts.map((sheet, index) => (
                <label key={sheet.id}>
                  <input
                    type="checkbox"
                    aria-label={`Export sheet ${index + 1}: ${sheet.name}`}
                    checked={share.options.sheetIds.includes(sheet.id)}
                    onChange={(event) => {
                      const selected = new Set(share.options.sheetIds);
                      if (event.target.checked) selected.add(sheet.id);
                      else selected.delete(sheet.id);
                      setShare({
                        ...share,
                        options: {
                          ...share.options,
                          sheetIds: share.workspace.state.charts
                            .filter((candidate) => selected.has(candidate.id))
                            .map((candidate) => candidate.id),
                        },
                      });
                    }}
                  />
                  <span>
                    {index + 1}. {sheet.name}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {!share.options.sheetIds.length && <p role="alert">Select at least one sheet.</p>}
          {(share.options.sheetIds.length > 12 ||
            share.workspace.state.charts
              .filter((sheet) => share.options.sheetIds.includes(sheet.id))
              .reduce((sum, sheet) => sum + sheet.cards.length, 0) > 288) && (
            <p role="alert">Export supports up to 12 sheets and 288 charts. Select fewer sheets.</p>
          )}
          {share.kind === "html" && (
            <>
              <label>
                Open charts at
                <select
                  aria-label="Export initial view"
                  value={share.options.extent}
                  onChange={(event) =>
                    setShare({
                      ...share,
                      options: {
                        ...share.options,
                        extent: event.target.value as "current" | "entire",
                      },
                    })
                  }
                >
                  <option value="current">Saved zoom</option>
                  <option value="entire">Whole chart</option>
                </select>
              </label>
              <p>
                Both choices include a whole-chart view, which may use sampled points or summaries.
                Saved zoom also includes any extra detail already loaded for that view. In the HTML,
                you can zoom, move and inspect tooltips using the included data, but cannot load
                more from the original files.
              </p>
              <p>
                <strong>Starting at a zoomed-in view does not hide data outside it.</strong> This
                choice changes the opening view, not which part of the overview is shared.
              </p>
            </>
          )}
          {share.kind === "jupyter" && (
            <label>
              Start from
              <select
                aria-label="Notebook analysis mode"
                value={share.mode}
                onChange={(event) =>
                  setShare({
                    ...share,
                    mode: event.target.value as "currentResults" | "rerunSources",
                    options: {
                      ...share.options,
                      includeSql:
                        event.target.value === "rerunSources" ? true : share.options.includeSql,
                    },
                  })
                }
              >
                <option value="currentResults">Current results</option>
                <option value="rerunSources">Rerun from original sources</option>
              </select>
            </label>
          )}
          {share.kind === "jupyter" && (
            <p>
              {share.mode === "currentResults"
                ? "Start with the tables used by these charts. All rows and the required chart columns are included, not just plotted points. Selected blocks contain only their selected rows and columns. You can change the analysis without the original files."
                : "Start with copies of the original files and the SQL that produced the results. You can change the queries and run the analysis again. Selected blocks and pinned results keep their saved data."}{" "}
              Charts are rebuilt with Plotly. Their appearance and some statistical calculations may
              differ from the app; the generated cells explain these differences. App zoom settings
              are not restored. Use Plotly to zoom after running the cells.
            </p>
          )}
          {share.kind === "jupyter" && share.mode === "rerunSources" && (
            <div role="note">
              <strong>Original files are shared in full.</strong>
              <ul>
                {share.workspace.sources
                  .filter((source) =>
                    notebookSourceScope(share.workspace, share.options.sheetIds).has(source.id),
                  )
                  .map((source) => (
                    <li key={source.id}>
                      {source.label} · {source.fingerprint?.bytes ?? "Unknown"} bytes
                    </li>
                  ))}
              </ul>
              <p>
                Every row and column in these files is included, even if the selected charts use
                only a small part of them. Check the files for private data before sharing.
              </p>
            </div>
          )}
          {(
            [
              ["includeLabels", "Include point labels"],
              ["includeSql", "Include executed SQL"],
              ["includeSourceDescriptions", "Include source descriptions"],
              ["includePaths", "Include original source paths"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={share.options[key]}
                disabled={
                  key === "includeSql" && share.kind === "jupyter" && share.mode === "rerunSources"
                }
                onChange={(event) =>
                  setShare({ ...share, options: { ...share.options, [key]: event.target.checked } })
                }
              />
              {label}
            </label>
          ))}
          {share.kind === "jupyter" && share.mode === "rerunSources" && (
            <p>
              The SQL that produced the results is required to run from originals. Choose Current
              results if you want to leave SQL out.
            </p>
          )}
          <p>
            <strong>Check what you share.</strong> Chart values are always included. The options
            above control extra labels, SQL and source information; they do not remove private text
            already present in data or SQL that is included. Hiding original paths removes the app's
            path descriptions, not paths written in your data or queries.
          </p>
          <p>
            <strong>Columns used by the selected charts</strong>
          </p>
          <ul className="notebook-share-columns">
            {share.workspace.state.charts
              .filter((sheet) => share.options.sheetIds.includes(sheet.id))
              .flatMap((sheet) => sheet.cards)
              .map((card) => (
                <li key={card.id}>
                  {card.title}:{" "}
                  {[
                    card.x?.name,
                    card.y?.name,
                    card.filter?.column.name,
                    ...(share.options.includeLabels ? [card.options.scatterLabel?.name] : []),
                  ]
                    .filter(Boolean)
                    .join(", ") || "No columns selected"}
                </li>
              ))}
          </ul>
          <footer>
            <button
              disabled={
                !share.options.sheetIds.length ||
                share.options.sheetIds.length > 12 ||
                share.workspace.state.charts
                  .filter((sheet) => share.options.sheetIds.includes(sheet.id))
                  .reduce((sum, sheet) => sum + sheet.cards.length, 0) > 288
              }
              onClick={() => void exportShare()}
            >
              Export analysis
            </button>
            <button onClick={() => setShare(null)}>Cancel</button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
