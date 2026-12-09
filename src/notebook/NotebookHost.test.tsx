import { StrictMode, useEffect, useRef, useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { NotebookWorkspaceProps } from "../App";
import { browserMockBackend, emitBrowserOpenDataRequest, DataViewerError } from "../backend";
import { browserDragDropAdapter, emitBrowserDragDropEvent } from "../dragDrop";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import { createNotebookMock } from "./backend";
import { NotebookHost } from "./NotebookHost";
import { emitBrowserNotebookCloseRequest } from "./browserEvents";
import { defaultAppSettings } from "../settings/model";
import type { NotebookBackend } from "./backend";
import type { NotebookControlStatus } from "./NotebookControls";
import { NotebookRuntimeAdapter } from "./runtimeAdapter";

function setup(strict = false, startWithNotebook = true) {
  const notebook = createNotebookMock();
  const closeWindow = vi.spyOn(notebook, "closeWindow");
  const capture = vi.spyOn(notebook, "beginCapture"),
    open = vi.spyOn(notebook, "open"),
    write = vi.spyOn(notebook, "write");
  const dispose = vi.fn(async (name?: string) => {
      void name;
    }),
    confirm = vi.fn(async (name: string) => Boolean(name)),
    retire = vi.fn(),
    opened: string[] = [];
  const notebookBackends = new Map<string, NotebookBackend>();
  const menuOpen = vi.fn();
  const statuses = new Map<string, (status: NotebookControlStatus) => void>();
  const initialOpenResults = new Map<
    string,
    NonNullable<NotebookWorkspaceProps["onInitialOpenResult"]>
  >();
  let globalSettings = defaultAppSettings();
  const backend = {
    ...browserMockBackend,
    openDataFile: vi.fn(browserMockBackend.openDataFile),
    selectDataFilePath: vi.fn(browserMockBackend.selectDataFilePath),
    closeDataFile: vi.fn(browserMockBackend.closeDataFile),
    cancelOpenRequest: vi.fn(browserMockBackend.cancelOpenRequest),
    getSettings: vi.fn(async () => globalSettings),
    updateSettings: vi.fn(async (next: typeof globalSettings) => {
      globalSettings = next;
      return next;
    }),
    configureCsv: vi.fn(browserMockBackend.configureCsv),
    applyCsvProfile: vi.fn(browserMockBackend.applyCsvProfile),
  };
  function Workspace(props: NotebookWorkspaceProps) {
    notebookBackends.set(props.runtimeId!, props.notebookBackend!);
    statuses.set(props.runtimeId!, props.onNotebookStatus!);
    initialOpenResults.set(props.runtimeId!, props.onInitialOpenResult!);
    const {
      subscribeAppSettings,
      backend: workspaceBackend,
      onNotebookStatus,
      initialNotebookPath,
    } = props;
    const [draft, setDraft] = useState("");
    const [view, setView] = useState("default view");
    const [settings, setSettings] = useState(defaultAppSettings);
    const currentSignature = useRef("");
    currentSignature.current = JSON.stringify([draft, view]);
    useEffect(() => subscribeAppSettings?.(setSettings), [subscribeAppSettings]);
    useEffect(() => {
      void workspaceBackend!.getSettings().then(setSettings);
    }, [workspaceBackend]);
    useEffect(() => {
      onNotebookStatus?.({
        dirty: Boolean(draft),
        busy: false,
        path: initialNotebookPath ?? null,
      });
    }, [draft, onNotebookStatus, initialNotebookPath]);
    if (props.runtimeHandle)
      props.runtimeHandle.current = {
        controls: {
          openMenuAt: (anchor, point) =>
            point
              ? menuOpen(props.notebookName, anchor, point)
              : menuOpen(props.notebookName, anchor),
          save: async () => true,
          confirmClose: async () =>
            (await confirm(props.notebookName!)) ? { signature: currentSignature.current } : null,
          validateClose: (approval) => approval.signature === currentSignature.current,
          dispose: async () => {},
        },
        dispose: () => dispose(props.notebookName),
        retire,
        resume: () => {},
      };
    useEffect(() => {
      let unsubscribe: (() => void) | undefined;
      void props
        .backend!.onOpenDataRequest(
          (request) => {
            opened.push(props.runtimeId!);
            void props.backend!.openDataFile(request);
          },
          () => {},
        )
        .then((value) => {
          unsubscribe = value;
        });
      return () => unsubscribe?.();
    }, [props.backend, props.runtimeId]);
    useEffect(() => {
      let unsubscribe: (() => void) | undefined;
      void props
        .dragDropAdapter!.onDragDropEvent((event) => {
          if (event.type === "drop") opened.push(props.runtimeId!);
        })
        .then((value) => {
          unsubscribe = value;
        });
      return () => unsubscribe?.();
    }, [props.dragDropAdapter, props.runtimeId]);
    return (
      <div>
        <input
          aria-label="Draft"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button onClick={props.onNewNotebook}>Create notebook</button>
        <button onClick={props.onOpenNotebook}>Open notebook</button>
        <input aria-label="View" value={view} onChange={(event) => setView(event.target.value)} />
        <button
          onClick={() =>
            void props.backend!.updateSettings({
              ...settings,
              copyPreset: "csv",
              displayFormats: { ...settings.displayFormats, integer: { grouping: "comma" } },
            })
          }
        >
          Apply global preferences
        </button>
        <span data-testid="global-preferences">
          {settings.copyPreset}/{settings.displayFormats.integer.grouping}
        </span>
        <span data-testid="source-profile">{props.runtimeId}-csv-profile</span>
        <span data-testid="file-id">{props.runtimeId}-file</span>
        <span>{props.runtimeId}</span>
      </div>
    );
  }
  const host = (
    <NotebookHost
      Workspace={Workspace}
      backend={backend}
      notebookBackend={notebook}
      dragDropAdapter={browserDragDropAdapter}
    />
  );
  const view = render(strict ? <StrictMode>{host}</StrictMode> : host);
  if (startWithNotebook)
    fireEvent.click(
      within(screen.getByTestId("notebook-sidebar")).getByRole("button", { name: "New notebook" }),
    );
  const activePanel = () => screen.getByRole("tabpanel");
  return {
    notebook,
    closeWindow,
    dispose,
    confirm,
    backend,
    opened,
    activePanel,
    capture,
    open,
    write,
    retire,
    notebookBackends,
    statuses,
    menuOpen,
    view,
    initialOpenResults,
  };
}

describe("retained Notebook host", () => {
  it("keeps typed welcome file errors actionable and retries without a placeholder notebook", async () => {
    const { backend, activePanel } = setup(false, false);
    backend.selectDataFilePath.mockRejectedValueOnce(
      new DataViewerError("InvalidParquet", "Footer is damaged."),
    );
    fireEvent.click(
      within(screen.getByTestId("notebook-welcome")).getByRole("button", { name: "Open file" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("InvalidParquet");
    expect(alert).toHaveTextContent("Footer is damaged.");
    expect(screen.queryByRole("tabpanel")).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(activePanel()).toBeInTheDocument());
    expect(backend.selectDataFilePath).toHaveBeenCalledTimes(2);
    expect(backend.openDataFile).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("forwards supported HDF5-family paths from zero through the existing data-format handler", async () => {
    const { backend } = setup(false, false);
    backend.openDataFile.mockImplementation(async (request) => ({
      requestId: request.requestId,
      origin: request.origin,
      opened: [],
      failures: [],
      activeDocumentId: null,
    }));
    act(() =>
      emitBrowserOpenDataRequest({
        requestId: "hdf5-zero",
        origin: "startupArg",
        paths: ["C:/signals.oes.h5", "C:/other.hdf5"],
      }),
    );
    await waitFor(() => expect(backend.openDataFile).toHaveBeenCalledTimes(1));
    expect(backend.openDataFile.mock.calls[0][0].paths).toEqual([
      "C:/signals.oes.h5",
      "C:/other.hdf5",
    ]);
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });
  it("starts truly empty, ignores empty shortcuts, cancels both pickers without a runtime, and reuses names with fresh owners", async () => {
    const { backend, notebook, capture, open, write, closeWindow, activePanel } = setup(
      false,
      false,
    );
    const welcome = screen.getByTestId("notebook-welcome");
    act(() =>
      emitBrowserDragDropEvent({
        type: "enter",
        paths: ["C:/A.csv"],
        position: new PhysicalPosition(20, 20),
      }),
    );
    expect(welcome).toHaveClass("notebook-welcome--drag");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(welcome).not.toHaveClass("notebook-welcome--drag");
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByRole("tabpanel")).not.toBeInTheDocument();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    for (const keyboard of [
      { key: "s", ctrlKey: true },
      { key: "w", ctrlKey: true },
      { key: "w", ctrlKey: true, shiftKey: true },
    ])
      fireEvent.keyDown(window, keyboard);
    expect(backend.openDataFile).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(closeWindow).not.toHaveBeenCalled();
    vi.spyOn(notebook, "choosePath").mockResolvedValue(null);
    fireEvent.click(within(welcome).getByRole("button", { name: "Open notebook" }));
    await act(async () => {});
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByRole("tabpanel")).not.toBeInTheDocument();
    backend.selectDataFilePath.mockResolvedValueOnce(null);
    fireEvent.click(within(welcome).getByRole("button", { name: "Open file" }));
    await waitFor(() =>
      expect(within(welcome).getByRole("button", { name: "Open file" })).toBeEnabled(),
    );
    expect(screen.queryByRole("tabpanel")).not.toBeInTheDocument();
    expect(backend.selectDataFilePath.mock.calls[0][1]).toBe("default");
    fireEvent.click(within(welcome).getByRole("button", { name: "New notebook" }));
    const first = activePanel().getAttribute("data-runtime-id");
    expect(activePanel().getAttribute("data-owner-id")).not.toBe("default");
    fireEvent.click(screen.getByRole("button", { name: "Close notebook Untitled 1" }));
    await screen.findByTestId("notebook-welcome");
    fireEvent.click(
      within(screen.getByTestId("notebook-welcome")).getByRole("button", { name: "New notebook" }),
    );
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toBeInTheDocument();
    expect(activePanel().getAttribute("data-runtime-id")).not.toBe(first);
  });
  it("reserves rapid names synchronously, fills a closed gap, and frees a saved display number", async () => {
    const { activePanel, statuses } = setup(false, false);
    const create = within(screen.getByTestId("notebook-sidebar")).getByRole("button", {
      name: "New notebook",
    });
    act(() => {
      for (let n = 0; n < 3; n++) create.click();
    });
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Untitled 1",
      "Untitled 2",
      "Untitled 3",
    ]);
    const oldSecond = screen
      .getByRole("tab", { name: "Untitled 2" })
      .getAttribute("data-notebook-id");
    fireEvent.click(screen.getByRole("button", { name: "Close notebook Untitled 2" }));
    await waitFor(() =>
      expect(screen.queryByRole("tab", { name: "Untitled 2" })).not.toBeInTheDocument(),
    );
    fireEvent.click(create);
    expect(
      screen.getByRole("tab", { name: "Untitled 2" }).getAttribute("data-notebook-id"),
    ).not.toBe(oldSecond);
    const first = screen.getByRole("tab", { name: "Untitled 1" }).getAttribute("data-notebook-id")!;
    act(() => statuses.get(first)!({ dirty: false, busy: false, path: "C:/Untitled 1.dvnb" }));
    fireEvent.click(create);
    expect(screen.getByRole("tab", { name: "Untitled 1.dvnb" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(activePanel().getAttribute("data-owner-id")).not.toBe("default");
  });
  it("hands a welcome picker response to one owner once without opening its files again", async () => {
    const { backend, activePanel, opened } = setup(false, false);
    fireEvent.click(
      within(screen.getByTestId("notebook-welcome")).getByRole("button", { name: "Open file" }),
    );
    await waitFor(() => expect(opened).toHaveLength(1));
    expect(backend.selectDataFilePath).toHaveBeenCalledTimes(1);
    expect(backend.openDataFile).not.toHaveBeenCalled();
    expect(activePanel()).toHaveAttribute("data-owner-id", "default");
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });
  it("releases a late welcome picker result once after unmount without creating a runtime", async () => {
    const { backend, view } = setup(false, false);
    let finish!: (response: Awaited<ReturnType<typeof backend.selectDataFilePath>>) => void;
    const held = new Promise<Awaited<ReturnType<typeof backend.selectDataFilePath>>>((resolve) => {
      finish = resolve;
    });
    backend.selectDataFilePath.mockReturnValueOnce(held);
    fireEvent.click(
      within(screen.getByTestId("notebook-welcome")).getByRole("button", { name: "Open file" }),
    );
    const [requestId, ownerId] = backend.selectDataFilePath.mock.calls[0];
    const response = await browserMockBackend.selectDataFilePath(requestId, ownerId);
    view.unmount();
    await act(async () => {
      finish(response);
      await held;
    });
    expect(backend.cancelOpenRequest).toHaveBeenCalledWith(requestId);
    const count = response && "opened" in response ? response.opened.length : response ? 1 : 0;
    expect(backend.closeDataFile).toHaveBeenCalledTimes(count);
    expect(backend.openDataFile).not.toHaveBeenCalled();
    expect(screen.queryByRole("tabpanel")).not.toBeInTheDocument();
  });
  it("creates one owner for an incoming data batch or drop and removes failed notebook staging back to welcome", async () => {
    const { backend, opened, activePanel, notebook, initialOpenResults } = setup(true, false);
    act(() =>
      emitBrowserOpenDataRequest({
        requestId: "zero-startup",
        origin: "startupArg",
        paths: ["C:/A.csv", "C:/B.parquet"],
      }),
    );
    await waitFor(() => expect(backend.openDataFile).toHaveBeenCalledTimes(1));
    expect(opened).toHaveLength(1);
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(backend.openDataFile.mock.calls[0][1]).toBe("default");
    fireEvent.click(screen.getByRole("button", { name: "Close notebook Untitled 1" }));
    await screen.findByTestId("notebook-welcome");
    act(() =>
      emitBrowserDragDropEvent({
        type: "drop",
        paths: ["C:/C.csv"],
        position: new PhysicalPosition(20, 20),
      }),
    );
    await waitFor(() => expect(backend.openDataFile).toHaveBeenCalledTimes(2));
    expect(activePanel().getAttribute("data-owner-id")).not.toBe("default");
    fireEvent.click(screen.getByRole("button", { name: "Close notebook Untitled 1" }));
    await screen.findByTestId("notebook-welcome");
    vi.spyOn(notebook, "choosePath").mockResolvedValue("C:/failed.dvnb");
    fireEvent.click(
      within(screen.getByTestId("notebook-welcome")).getByRole("button", { name: "Open notebook" }),
    );
    await screen.findByRole("tab", { name: "failed.dvnb" });
    const failed = activePanel().getAttribute("data-runtime-id")!;
    act(() => initialOpenResults.get(failed)!(false, "Source unavailable"));
    await screen.findByTestId("notebook-welcome");
    fireEvent.click(
      within(screen.getByTestId("notebook-sidebar")).getByRole("button", { name: "New notebook" }),
    );
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toBeInTheDocument();
    act(() => initialOpenResults.get(failed)!(false, "Late failure"));
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toBeInTheDocument();
    expect(screen.queryByText(/Late failure/)).not.toBeInTheDocument();
  });
  it("routes row pointer and keyboard context menus through that row's visible tab anchor", async () => {
    const { activePanel, menuOpen } = setup();
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), {
      target: { value: "A draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), {
      target: { value: "B draft" },
    });
    const first = screen.getByRole("tab", { name: "Untitled 1 · Unsaved changes" });
    expect(fireEvent.contextMenu(first, { clientX: 29, clientY: 140 })).toBe(false);
    await waitFor(() =>
      expect(menuOpen).toHaveBeenLastCalledWith("Untitled 1", first, { x: 29, y: 140 }),
    );
    expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("A draft");
    for (const keyboard of [{ key: "ContextMenu" }, { key: "F10", shiftKey: true }]) {
      fireEvent.click(screen.getByRole("tab", { name: "Untitled 2 · Unsaved changes" }));
      fireEvent.keyDown(first, keyboard);
      await waitFor(() => expect(menuOpen).toHaveBeenLastCalledWith("Untitled 1", first));
      expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("A draft");
    }
  });
  it("directly closes only the requested notebook and leaves welcome after the last closed book", async () => {
    const { activePanel, confirm, dispose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), {
      target: { value: "B draft" },
    });
    confirm.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "Close notebook Untitled 1" }));
    await waitFor(() => expect(confirm).toHaveBeenLastCalledWith("Untitled 1"));
    expect(dispose).not.toHaveBeenCalled();
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Close notebook Untitled 1" }));
    await waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
    expect(dispose).toHaveBeenLastCalledWith("Untitled 1");
    expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("B draft");
    fireEvent.click(screen.getByRole("button", { name: "Close notebook Untitled 2" }));
    await screen.findByTestId("notebook-welcome");
    expect(screen.queryByRole("tabpanel")).not.toBeInTheDocument();
  });
  it("disables only the busy owner's options and enables them after the operation ends", () => {
    const { activePanel, statuses, menuOpen } = setup();
    const id = activePanel().getAttribute("data-runtime-id")!;
    const options = screen.getByRole("button", { name: "Notebook options Untitled 1" });
    const close = screen.getByRole("button", { name: "Close notebook Untitled 1" });
    act(() => statuses.get(id)!({ dirty: false, busy: true, path: null }));
    expect(options).toBeDisabled();
    expect(close).toBeDisabled();
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toBeEnabled();
    expect(
      within(screen.getByTestId("notebook-sidebar")).getByRole("button", { name: "New notebook" }),
    ).toBeEnabled();
    expect(
      within(screen.getByTestId("notebook-sidebar")).getByRole("button", { name: "Open notebook" }),
    ).toBeEnabled();
    fireEvent.click(options);
    fireEvent.click(close);
    fireEvent.contextMenu(screen.getByRole("tab", { name: "Untitled 1" }));
    expect(menuOpen).not.toHaveBeenCalled();
    act(() => statuses.get(id)!({ dirty: false, busy: false, path: null }));
    expect(options).toBeEnabled();
    expect(close).toBeEnabled();
    fireEvent.click(options);
    expect(menuOpen).toHaveBeenCalledWith("Untitled 1", options);
  });
  it("activates an inactive row before opening its owned options and uses vertical keyboard focus", async () => {
    const { activePanel, menuOpen } = setup();
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), {
      target: { value: "A draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), {
      target: { value: "B draft" },
    });
    const options = screen.getByRole("button", { name: "Notebook options Untitled 1" });
    fireEvent.click(options);
    await waitFor(() => expect(menuOpen).toHaveBeenLastCalledWith("Untitled 1", options));
    expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("A draft");
    expect(screen.getByRole("tablist", { name: "Notebooks" })).toHaveAttribute(
      "aria-orientation",
      "vertical",
    );
    const first = screen.getByRole("tab", { name: "Untitled 1 · Unsaved changes" });
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(screen.getByRole("tab", { name: "Untitled 2 · Unsaved changes" })).toHaveFocus();
    expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("B draft");
  });
  it("commits Save As destination state before freeing the old path, even with delayed old status", async () => {
    const { notebook, activePanel, notebookBackends, statuses } = setup();
    const choose = vi.spyOn(notebook, "choosePath").mockResolvedValueOnce("C:/old.dvnb");
    fireEvent.click(within(activePanel()).getByRole("button", { name: "Open notebook" }));
    await screen.findByRole("tab", { name: "old.dvnb" });
    const savedOwner = activePanel().getAttribute("data-runtime-id")!;
    const workspace = new NotebookRuntimeAdapter().capture({
      files: [],
      surface: "files",
      activeFile: null,
    }).workspace;
    vi.spyOn(notebook, "write").mockResolvedValue({
      revision: 1,
      workspace,
      target: {
        path: "C:/new.dvnb",
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    });
    await act(async () => {
      await notebookBackends.get(savedOwner)!.write({
        operationId: "save",
        captureId: "capture",
        target: { path: "C:/new.dvnb", expected: null },
      });
    });
    act(() => statuses.get(savedOwner)!({ dirty: false, busy: false, path: "C:/old.dvnb" }));
    expect(screen.getByRole("tab", { name: "new.dvnb" })).toHaveAttribute("aria-selected", "true");
    choose.mockResolvedValueOnce("C:/old.dvnb");
    fireEvent.click(within(activePanel()).getByRole("button", { name: "Open notebook" }));
    await screen.findByRole("tab", { name: "old.dvnb" });
    const reopenedOwner = activePanel().getAttribute("data-runtime-id");
    expect(reopenedOwner).not.toBe(savedOwner);
    choose.mockResolvedValueOnce("C:/new.dvnb");
    fireEvent.click(within(activePanel()).getByRole("button", { name: "Open notebook" }));
    await waitFor(() => expect(activePanel()).toHaveAttribute("data-runtime-id", savedOwner));
    choose.mockResolvedValueOnce("C:/old.dvnb");
    fireEvent.click(within(activePanel()).getByRole("button", { name: "Open notebook" }));
    await waitFor(() => expect(activePanel()).toHaveAttribute("data-runtime-id", reopenedOwner));
    expect(screen.getAllByRole("tab")).toHaveLength(3);
  });
  it("aborts the whole close transaction when A changes while B's close decision is pending", async () => {
    const { activePanel, closeWindow, dispose, confirm, retire } = setup();
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), { target: { value: "A" } });
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), { target: { value: "B" } });
    let finishB!: (value: boolean) => void;
    const heldB = new Promise<boolean>((resolve) => {
      finishB = resolve;
    });
    confirm.mockResolvedValueOnce(true).mockReturnValueOnce(heldB);
    act(() => emitBrowserNotebookCloseRequest());
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    const firstPanel = document.querySelectorAll<HTMLElement>(".notebook-runtime")[0];
    fireEvent.change(within(firstPanel).getByLabelText("Draft"), {
      target: { value: "A background result" },
    });
    await act(async () => {
      finishB(true);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("changed during close review");
    expect(closeWindow).not.toHaveBeenCalled();
    expect(dispose).not.toHaveBeenCalled();
    expect(retire).not.toHaveBeenCalled();
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("A background result");
  });
  it("shares global display/copy preferences across retained runtimes without changing their analysis or sources", async () => {
    const { activePanel, backend, capture, open, write } = setup();
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), {
      target: { value: "A draft" },
    });
    fireEvent.change(within(activePanel()).getByLabelText("View"), { target: { value: "A view" } });
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), {
      target: { value: "B draft" },
    });
    fireEvent.change(within(activePanel()).getByLabelText("View"), { target: { value: "B view" } });
    const fileIds = screen.getAllByTestId("file-id").map((element) => element.textContent);
    const profiles = screen.getAllByTestId("source-profile").map((element) => element.textContent);
    fireEvent.click(
      within(activePanel()).getByRole("button", { name: "Apply global preferences" }),
    );
    await waitFor(() =>
      expect(
        screen.getAllByTestId("global-preferences").map((element) => element.textContent),
      ).toEqual(["csv/comma", "csv/comma"]),
    );
    expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("B draft");
    expect(within(activePanel()).getByLabelText("View")).toHaveValue("B view");
    fireEvent.click(screen.getByRole("tab", { name: "Untitled 1 · Unsaved changes" }));
    expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("A draft");
    expect(within(activePanel()).getByLabelText("View")).toHaveValue("A view");
    expect(screen.getAllByTestId("file-id").map((element) => element.textContent)).toEqual(fileIds);
    expect(screen.getAllByTestId("source-profile").map((element) => element.textContent)).toEqual(
      profiles,
    );
    expect(backend.updateSettings).toHaveBeenCalledOnce();
    for (const operation of [
      backend.openDataFile,
      backend.configureCsv,
      backend.applyCsvProfile,
      capture,
      open,
      write,
    ])
      expect(operation).not.toHaveBeenCalled();
  });
  it("preserves independent drafts/dirty markers and switches without capture, import, save or dispose", async () => {
    const { activePanel, capture, open, write, dispose } = setup();
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), {
      target: { value: "A draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), {
      target: { value: "B draft" },
    });
    const first = screen.getByRole("tab", { name: "Untitled 1 · Unsaved changes" });
    for (let n = 0; n < 20; n++) {
      fireEvent.click(first);
      expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("A draft");
      fireEvent.click(screen.getByRole("tab", { name: "Untitled 2 · Unsaved changes" }));
      expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("B draft");
    }
    expect(capture).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(dispose).not.toHaveBeenCalled();
    expect(document.querySelectorAll(".notebook-runtime[hidden][inert]")).toHaveLength(1);
  });
  it("routes native data and drop once to the active owner and uses distinct bound owners", async () => {
    const { activePanel, backend, opened } = setup(true);
    await act(async () => {});
    const firstId = activePanel().getAttribute("data-runtime-id");
    act(() =>
      emitBrowserOpenDataRequest({
        requestId: "host-A",
        origin: "startupArg",
        paths: ["C:/A.csv"],
      }),
    );
    await waitFor(() => expect(backend.openDataFile).toHaveBeenCalledTimes(1));
    expect(backend.openDataFile.mock.calls[0][1]).toBe("default");
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    const secondId = activePanel().getAttribute("data-runtime-id");
    act(() =>
      emitBrowserOpenDataRequest({
        requestId: "host-B",
        origin: "startupArg",
        paths: ["C:/B.csv"],
      }),
    );
    await waitFor(() => expect(backend.openDataFile).toHaveBeenCalledTimes(2));
    expect(backend.openDataFile.mock.calls[1][1]).toBe(secondId);
    act(() =>
      emitBrowserDragDropEvent({
        type: "drop",
        paths: ["C:/C.csv"],
        position: new PhysicalPosition(5, 5),
      }),
    );
    expect(opened).toEqual([firstId, secondId, secondId]);
  });
  it("reviews all notebooks before window close, preserving prior discards when a later notebook cancels", async () => {
    const { activePanel, closeWindow, dispose, confirm } = setup();
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), { target: { value: "A" } });
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.change(within(activePanel()).getByLabelText("Draft"), { target: { value: "B" } });
    confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    act(() => emitBrowserNotebookCloseRequest());
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    expect(closeWindow).not.toHaveBeenCalled();
    expect(dispose).not.toHaveBeenCalled();
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(within(activePanel()).getByLabelText("Draft")).toHaveValue("B");
    confirm.mockResolvedValue(true);
    act(() => emitBrowserNotebookCloseRequest());
    await waitFor(() => expect(closeWindow).toHaveBeenCalledOnce());
    expect(dispose).not.toHaveBeenCalled();
  });
  it("preserves plain Ctrl+W for files and Ctrl+Shift+W closes just the active notebook", async () => {
    const { dispose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.keyDown(window, { key: "w", ctrlKey: true });
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(dispose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "w", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(1));
    expect(dispose).toHaveBeenLastCalledWith("Untitled 2");
    fireEvent.keyDown(window, { key: "w", ctrlKey: true, shiftKey: true });
    await screen.findByTestId("notebook-welcome");
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(dispose).toHaveBeenCalledTimes(2);
  });
  it("opens/focuses one canonical notebook tab and uses keyboard activation", async () => {
    const { notebook, activePanel } = setup();
    vi.spyOn(notebook, "choosePath")
      .mockResolvedValueOnce("C:/Work/A.dvnb")
      .mockResolvedValueOnce("c:\\work\\a.dvnb");
    fireEvent.click(within(activePanel()).getByRole("button", { name: "Open notebook" }));
    const saved = await screen.findByRole("tab", { name: "A.dvnb" });
    fireEvent.click(screen.getByRole("tab", { name: "Untitled 1" }));
    fireEvent.click(within(activePanel()).getByRole("button", { name: "Open notebook" }));
    await waitFor(() => expect(saved).toHaveAttribute("aria-selected", "true"));
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    fireEvent.keyDown(saved, { key: "Home" });
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});
