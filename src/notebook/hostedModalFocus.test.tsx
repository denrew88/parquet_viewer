import { useRef, useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { NotebookWorkspaceProps } from "../App";
import { browserMockBackend } from "../backend";
import { browserDragDropAdapter } from "../dragDrop";
import { createNotebookMock } from "./backend";
import {
  NotebookControls,
  type NotebookCapture,
  type NotebookControlHandle,
} from "./NotebookControls";
import { NotebookHost } from "./NotebookHost";
import { NotebookRuntimeAdapter } from "./runtimeAdapter";

function setupHosted() {
  const backend = createNotebookMock();
  const captures = new Map<string, NotebookCapture>();
  const controls = new Map<string, { current: NotebookControlHandle | null }>();
  function Workspace(props: NotebookWorkspaceProps) {
    const [current] = useState(() => {
      const captured = new NotebookRuntimeAdapter().capture({
        files: [],
        surface: "files",
        activeFile: null,
      });
      const sheetId = crypto.randomUUID();
      captured.workspace.state.active.sheetId = sheetId;
      captured.workspace.state.charts = [
        {
          id: sheetId,
          name: "Analysis",
          cards: [
            {
              id: crypto.randomUUID(),
              title: "Chart",
              kind: "scatter",
              binding: null,
              x: null,
              y: null,
              filter: null,
              options: {},
              width: null,
              height: 270,
              view: null,
            },
          ],
        },
      ];
      return captured;
    });
    const handle = useRef<NotebookControlHandle | null>(null);
    const [revision, setRevision] = useState(0);
    captures.set(props.runtimeId!, current);
    controls.set(props.runtimeId!, handle);
    if (props.runtimeHandle)
      props.runtimeHandle.current = {
        get controls() {
          return handle.current;
        },
        retire: () => {},
        resume: () => {},
        dispose: async () => {
          await handle.current?.dispose();
        },
      };
    return (
      <div>
        <button
          onClick={() => {
            current.workspace.state.active.workspace = "charts";
            setRevision((value) => value + 1);
          }}
        >
          Author change
        </button>
        <NotebookControls
          sidebarMenu={props.notebookSidebarMenu}
          active={props.runtimeActive}
          managed
          notebookName={props.notebookName}
          backend={props.notebookBackend!}
          controlHandle={handle}
          onStatusChange={props.onNotebookStatus}
          onCloseNotebook={props.onCloseNotebook}
          revision={revision}
          capture={() => current}
          renderCards={async () => []}
          restore={async () => {}}
          reset={async () => {}}
          relink={async () => {}}
        />
      </div>
    );
  }
  render(
    <NotebookHost
      Workspace={Workspace}
      backend={browserMockBackend}
      notebookBackend={backend}
      dragDropAdapter={browserDragDropAdapter}
    />,
  );
  fireEvent.click(
    within(screen.getByTestId("notebook-sidebar")).getByRole("button", { name: "New notebook" }),
  );
  const expand = () => {
    const button = screen.queryByRole("button", { name: "Expand notebook sidebar" });
    if (button) fireEvent.click(button);
  };
  const options = () =>
    within(screen.getByTestId("notebook-sidebar")).getByRole("button", {
      name: "Notebook options Untitled 1",
    });
  const openOptions = () => {
    expand();
    fireEvent.click(options());
  };
  return { backend, captures, controls, expand, options, openOptions };
}

describe("actual hosted notebook modal focus", () => {
  it("direct Close reviews the inactive owner and Cancel preserves both drafts and returns its Close button", async () => {
    const { captures, expand } = setupHosted();
    fireEvent.click(screen.getByRole("button", { name: "Author change" }));
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.click(screen.getByRole("button", { name: "Author change" }));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Untitled 2 · Unsaved changes" })).toBeInTheDocument(),
    );
    const authored = [...captures.entries()].map(([id, captured]) => [
      id,
      JSON.stringify(captured.workspace),
    ]);
    expand();
    const close = screen.getByRole("button", { name: "Close notebook Untitled 1" });
    close.focus();
    fireEvent.click(close);
    const guard = await screen.findByRole("dialog", { name: "Unsaved notebook changes" });
    expect(guard).toHaveTextContent("Untitled 1");
    expect(close).toBeEnabled();
    fireEvent.click(within(guard).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(close).toHaveFocus());
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(
      [...captures.entries()].map(([id, captured]) => [id, JSON.stringify(captured.workspace)]),
    ).toEqual(authored);
    fireEvent.click(close);
    fireEvent.click(await screen.findByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(1));
    expect(screen.getByRole("tab", { name: "Untitled 2 · Unsaved changes" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
  it("keeps the modal opener enabled for Save/Close/export Cancel, while a held write disables it", async () => {
    const { backend, captures, controls, options, openOptions } = setupHosted();
    const runtime = screen.getByRole("tabpanel");
    const id = runtime.getAttribute("data-runtime-id")!;
    openOptions();
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    const save = await screen.findByRole("dialog", { name: "Save notebook options" });
    await waitFor(() => expect(runtime).toHaveAttribute("data-busy", "true"));
    expect(options()).toBeEnabled();
    act(() => controls.get(id)!.current!.openMenuAt!(options()));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    fireEvent.click(within(save).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(options()).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "Author change" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Notebook status")).toHaveTextContent("Unsaved changes"),
    );
    openOptions();
    fireEvent.click(screen.getByRole("menuitem", { name: "Close notebook" }));
    const guard = await screen.findByRole("dialog", { name: "Unsaved notebook changes" });
    expect(options()).toBeEnabled();
    fireEvent.click(within(guard).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(options()).toHaveFocus());
    openOptions();
    fireEvent.click(screen.getByRole("menuitem", { name: "Export sheet HTML" }));
    const share = await screen.findByRole("dialog", { name: "Export sheet HTML" });
    expect(options()).toBeEnabled();
    fireEvent.keyDown(share, { key: "Escape" });
    await waitFor(() => expect(options()).toHaveFocus());
    vi.spyOn(backend, "choosePath").mockResolvedValue("C:/hosted-focus.dvnb");
    let finish!: () => void;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const write = vi.spyOn(backend, "write").mockImplementation(async () => {
      await held;
      return {
        revision: 1,
        workspace: structuredClone(captures.get(id)!.workspace),
        target: {
          path: "C:/hosted-focus.dvnb",
          fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
        },
      };
    });
    try {
      fireEvent.keyDown(window, { key: "s", ctrlKey: true });
      fireEvent.click(await screen.findByRole("button", { name: "Save notebook" }));
      await waitFor(() => expect(write).toHaveBeenCalledOnce());
      await waitFor(() => expect(options()).toBeDisabled());
      const close = screen.getByRole("button", { name: "Close notebook Untitled 1" });
      expect(close).toBeDisabled();
      const rowTab = screen.getByRole("tab", { name: "Untitled 1 · Unsaved changes" });
      fireEvent.contextMenu(rowTab, { clientX: 20, clientY: 120 });
      fireEvent.click(close);
      expect(
        screen.queryByRole("dialog", { name: "Unsaved notebook changes" }),
      ).not.toBeInTheDocument();
      act(() => controls.get(id)!.current!.openMenuAt!(options()));
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    } finally {
      await act(async () => {
        finish();
        await held;
      });
    }
    await waitFor(() =>
      expect(
        within(screen.getByTestId("notebook-sidebar")).getByRole("button", {
          name: "Notebook options hosted-focus.dvnb",
        }),
      ).toBeEnabled(),
    );
  });
  it("does not restore an inactive or folded row when its dialog unmounts", async () => {
    const { expand, openOptions } = setupHosted();
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.click(screen.getByRole("tab", { name: "Untitled 1" }));
    openOptions();
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await screen.findByRole("dialog", { name: "Save notebook options" });
    const second = screen.getByRole("tab", { name: "Untitled 2" });
    second.focus();
    fireEvent.click(second);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(second).toHaveFocus();
    fireEvent.click(screen.getByRole("tab", { name: "Untitled 1" }));
    const resumed = await screen.findByRole("dialog", { name: "Save notebook options" });
    fireEvent.keyDown(resumed, { key: "Escape" });
    openOptions();
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    const foldedDialog = await screen.findByRole("dialog", { name: "Save notebook options" });
    expand();
    fireEvent.click(screen.getByRole("button", { name: "Collapse notebook sidebar" }));
    const toggle = screen.getByRole("button", { name: "Expand notebook sidebar" });
    toggle.focus();
    fireEvent.keyDown(foldedDialog, { key: "Escape" });
    await waitFor(() => expect(toggle).toHaveFocus());
  });
});
