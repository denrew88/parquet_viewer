import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import {
  NotebookControls,
  type NotebookControlHandle,
  type NotebookCloseApproval,
} from "./NotebookControls";
import { createNotebookMock } from "./backend";
// Build the large virtual offline fixture during collection, before UI wait assertions.
import "./exportHtml";
import { NotebookRuntimeAdapter } from "./runtimeAdapter";
import { usePlotZoom, type PlotZoomCache } from "../chart-workspace/usePlotZoom";
import type { EChartsType } from "echarts/core";

function setup() {
  const backend = createNotebookMock();
  const adapter = new NotebookRuntimeAdapter();
  const current = adapter.capture({ files: [], surface: "files", activeFile: null });
  const props = {
    backend,
    revision: 0,
    capture: () => current,
    renderCards: vi.fn(async () => []),
    restore: vi.fn(async () => {}),
    reset: vi.fn(async () => {}),
    relink: vi.fn(async () => {}),
  };
  return { props, current, backend };
}

describe("Data Viewer Notebook controls", () => {
  it("ignores old retained-grid and popup scrolling but dismisses for viewport or anchor-ancestor scrolling", () => {
    const { props } = setup();
    const handle: { current: NotebookControlHandle | null } = { current: null };
    render(
      <>
        <div data-testid="anchor-list" data-layout="rail">
          <div data-notebook-row="A">
            <button role="tab" aria-selected="true">
              Current A
            </button>
          </div>
        </div>
        <div hidden data-runtime-id="old-B">
          <div className="virtual-grid" data-testid="old-grid" />
        </div>
        <NotebookControls {...props} sidebarMenu controlHandle={handle} />
      </>,
    );
    const anchor = screen.getByRole("tab", { name: "Current A" });
    const open = () => act(() => handle.current!.openMenuAt!(anchor));
    open();
    const menu = screen.getByRole("menu", { name: "Notebook" });
    fireEvent.scroll(screen.getByTestId("old-grid"));
    expect(menu).toBeInTheDocument();
    expect(anchor).toHaveAttribute("aria-selected", "true");
    fireEvent.scroll(menu);
    expect(menu).toBeInTheDocument();
    for (const [label, target] of [
      ["window", window],
      ["document", document],
      ["list", screen.getByTestId("anchor-list")],
    ] as const) {
      open();
      fireEvent.scroll(target);
      expect({
        label,
        menuOpen: Boolean(screen.queryByRole("menu", { name: "Notebook" })),
      }).toEqual({ label, menuOpen: false });
    }
  });
  it("opens context menus on a visible rail tab at clamped pointer coordinates and dismisses on layout transition", async () => {
    const { props } = setup();
    const handle: { current: NotebookControlHandle | null } = { current: null };
    const slots = render(
      <div data-testid="rail" data-layout="rail">
        <div data-notebook-row="A">
          <button role="tab" aria-selected="true">
            Rail book
          </button>
          <button>Hidden options</button>
        </div>
      </div>,
    );
    render(<NotebookControls {...props} sidebarMenu controlHandle={handle} />);
    const anchor = screen.getByRole("tab", { name: "Rail book" });
    act(() => handle.current!.openMenuAt!(screen.getByText("Hidden options")));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    for (const point of [
      { x: 35, y: 75 },
      { x: -1, y: -1 },
      { x: window.innerWidth + 1, y: window.innerHeight + 1 },
    ]) {
      act(() => handle.current!.openMenuAt!(anchor, point));
      const menu = screen.getByRole("menu", { name: "Notebook" });
      expect(parseFloat(menu.style.left)).toBe(
        Math.max(8, Math.min(point.x, window.innerWidth - 232 - 8)),
      );
      expect(parseFloat(menu.style.top)).toBe(
        Math.max(8, Math.min(point.y, window.innerHeight - 240 - 8)),
      );
      fireEvent.keyDown(menu, { key: "Escape" });
      expect(anchor).toHaveFocus();
    }
    act(() => handle.current!.openMenuAt!(anchor));
    fireEvent.click(screen.getByRole("menuitem", { name: "Save as" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(anchor).toHaveFocus());
    act(() => handle.current!.openMenuAt!(anchor));
    slots.getByTestId("rail").setAttribute("data-layout", "docked");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    act(() => handle.current!.openMenuAt!(anchor));
    slots.getByTestId("rail").setAttribute("data-layout", "rail");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    act(() => handle.current!.openMenuAt!(anchor));
    const stale = screen.getByRole("menuitem", { name: "Save" });
    anchor.setAttribute("aria-selected", "false");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    fireEvent.click(stale);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("dismisses row options before shortcut Save and close review and restores the row after Cancel", async () => {
    const { props, current } = setup();
    const handle: { current: NotebookControlHandle | null } = { current: null };
    render(
      <>
        <button>Row options</button>
        <NotebookControls {...props} sidebarMenu controlHandle={handle} />
      </>,
    );
    const anchor = screen.getByText("Row options");
    act(() => handle.current!.openMenuAt!(anchor));
    expect(screen.getByRole("menuitem", { name: "Save" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    const save = await screen.findByRole("dialog", { name: "Save notebook options" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(save).toContainElement(document.activeElement as HTMLElement);
    fireEvent.click(within(save).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(anchor).toHaveFocus());
    current.workspace.state.active.workspace = "charts";
    act(() => handle.current!.openMenuAt!(anchor));
    let decision!: Promise<unknown>;
    act(() => {
      decision = handle.current!.confirmClose();
    });
    const guard = await screen.findByRole("dialog", { name: "Unsaved notebook changes" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    fireEvent.click(within(guard).getByRole("button", { name: "Cancel" }));
    expect(await decision).toBeNull();
    await waitFor(() => expect(anchor).toHaveFocus());
  });
  it("opens row-owned options in the body, restores connected focus and retires switched or detached anchors", async () => {
    const a = setup(),
      b = setup(),
      closeA = vi.fn(),
      closeB = vi.fn();
    const handleA: { current: NotebookControlHandle | null } = { current: null },
      handleB: { current: NotebookControlHandle | null } = { current: null };
    const anchors = render(
      <>
        <button>Options A</button>
        <button>Options B</button>
      </>,
    );
    const anchorA = screen.getByText("Options A"),
      anchorB = screen.getByText("Options B");
    vi.spyOn(anchorA, "getBoundingClientRect").mockReturnValue(
      new DOMRect(window.innerWidth - 10, window.innerHeight - 10, 10, 10),
    );
    const controls = (activeA: boolean) => (
      <>
        <NotebookControls
          {...a.props}
          sidebarMenu
          active={activeA}
          controlHandle={handleA}
          onCloseNotebook={closeA}
        />
        <NotebookControls
          {...b.props}
          sidebarMenu
          active={!activeA}
          controlHandle={handleB}
          onCloseNotebook={closeB}
        />
      </>
    );
    const view = render(controls(true));
    expect(screen.queryByRole("button", { name: "Notebook" })).not.toBeInTheDocument();
    act(() => handleA.current!.openMenuAt!(anchorA));
    const menu = screen.getByRole("menu", { name: "Notebook" });
    expect(menu.parentElement).toBe(document.body);
    expect(parseFloat(menu.style.left) + 232).toBeLessThanOrEqual(window.innerWidth - 8);
    expect(parseFloat(menu.style.top) + 240).toBeLessThanOrEqual(window.innerHeight - 8);
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Save",
      "Save as",
      "Notebook sources",
      "Export sheet HTML",
      "Export Jupyter notebook",
      "Close notebook",
    ]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Save as" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(anchorA).toHaveFocus();
    act(() => handleA.current!.openMenuAt!(anchorA));
    const stale = screen.getByRole("menuitem", { name: "Close notebook" });
    view.rerender(controls(false));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    fireEvent.click(stale);
    expect(closeA).not.toHaveBeenCalled();
    act(() => handleB.current!.openMenuAt!(anchorB));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(anchorB).toHaveFocus();
    act(() => handleB.current!.openMenuAt!(anchorB));
    fireEvent.pointerDown(document.body);
    expect(anchorB).toHaveFocus();
    act(() => handleB.current!.openMenuAt!(anchorB));
    fireEvent.scroll(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    act(() => handleB.current!.openMenuAt!(anchorB));
    anchorB.setAttribute("data-layout", "rail");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    anchorB.removeAttribute("data-layout");
    act(() => handleB.current!.openMenuAt!(anchorB));
    anchors.unmount();
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(closeB).not.toHaveBeenCalled();
  });
  it("keeps standalone menus inline and portals hosted menus with their keyboard and modal focus ownership", async () => {
    const { props } = setup();
    const slots = render(
      <>
        <div data-testid="top-slot" />
        <div data-testid="other-slot" />
      </>,
    );
    const slot = slots.getByTestId("top-slot"),
      other = slots.getByTestId("other-slot");
    const view = render(<NotebookControls {...props} />);
    expect(view.container.querySelector(".notebook-menu-anchor")).not.toBeNull();
    view.rerender(<NotebookControls {...props} menuHost={null} />);
    expect(view.container.querySelector(".notebook-controls--hosted")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Notebook" })).not.toBeInTheDocument();
    view.rerender(<NotebookControls {...props} menuHost={slot} />);
    expect(view.container.querySelector(".notebook-menu-anchor")).toBeNull();
    const trigger = within(slot).getByRole("button", { name: "Notebook" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(within(slot).getByRole("menuitem", { name: "New notebook" })).toHaveFocus();
    fireEvent.keyDown(within(slot).getByRole("menu"), { key: "End" });
    expect(within(slot).getByRole("menuitem", { name: "Export Jupyter notebook" })).toHaveFocus();
    fireEvent.keyDown(within(slot).getByRole("menu"), { key: "Escape" });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(trigger, { key: "ArrowUp" });
    expect(within(slot).getByRole("menuitem", { name: "Export Jupyter notebook" })).toHaveFocus();
    fireEvent.click(within(slot).getByRole("menuitem", { name: "Save" }));
    const dialog = await screen.findByRole("dialog", { name: "Save notebook options" });
    expect(within(slot).queryByRole("menu")).not.toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(trigger).toHaveFocus());
    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(within(slot).queryByRole("menu")).not.toBeInTheDocument();
    fireEvent.click(trigger);
    view.rerender(<NotebookControls {...props} menuHost={other} />);
    expect(slot).toBeEmptyDOMElement();
    expect(within(other).getByRole("button", { name: "Notebook" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(within(other).queryByRole("menu")).not.toBeInTheDocument();
    expect(view.container.querySelector('[aria-label="Notebook status"]')).not.toBeNull();
    view.unmount();
    expect(other).toBeEmptyDOMElement();
  });
  it("exposes one active hosted trigger and clears old menus and refs when retained notebooks switch", () => {
    const a = setup(),
      b = setup(),
      addA = vi.fn(),
      addB = vi.fn();
    const slot = render(<div data-testid="slot" />).getByTestId("slot");
    const controls = (activeA: boolean) => (
      <>
        <NotebookControls {...a.props} active={activeA} menuHost={slot} onNewNotebook={addA} />
        <NotebookControls {...b.props} active={!activeA} menuHost={slot} onNewNotebook={addB} />
      </>
    );
    const view = render(controls(true));
    const oldTrigger = within(slot).getByRole("button", { name: "Notebook" });
    fireEvent.click(oldTrigger);
    const oldAction = within(slot).getByRole("menuitem", { name: "New notebook" });
    view.rerender(controls(false));
    expect(oldTrigger.isConnected).toBe(false);
    expect(oldAction.isConnected).toBe(false);
    expect(within(slot).getAllByRole("button", { name: "Notebook" })).toHaveLength(1);
    expect(within(slot).queryByRole("menu")).not.toBeInTheDocument();
    oldAction.click();
    fireEvent.click(within(slot).getByRole("button", { name: "Notebook" }));
    fireEvent.click(within(slot).getByRole("menuitem", { name: "New notebook" }));
    expect(addA).not.toHaveBeenCalled();
    expect(addB).toHaveBeenCalledOnce();
    for (let n = 0; n < 8; n++) {
      view.rerender(controls(n % 2 === 0));
      expect(within(slot).getAllByRole("button", { name: "Notebook" })).toHaveLength(1);
      expect(within(slot).queryByRole("menu")).not.toBeInTheDocument();
      expect(within(slot).getByRole("button", { name: "Notebook" })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
    }
    view.unmount();
    expect(slot).toBeEmptyDOMElement();
  });
  it("refuses close approval when a background result arrives after the saved capture", async () => {
    const { props, current, backend } = setup();
    const handle: { current: NotebookControlHandle | null } = { current: null };
    const view = render(<NotebookControls {...props} managed controlHandle={handle} />);
    const tabId = crypto.randomUUID();
    current.workspace.state.sql.push({
      id: tabId,
      name: "Query 1",
      sql: "SELECT 1",
      bindings: [],
      originSourceId: null,
      lastResultId: null,
      resultView: {
        draftPlan: { filters: [], sort: [], projection: [], search: null },
        committedPlan: { filters: [], sort: [], projection: [], search: null },
        grid: { order: [], hidden: [], widths: {} },
      },
    });
    view.rerender(<NotebookControls {...props} managed revision={1} controlHandle={handle} />);
    let resolveWrite!: (value: Awaited<ReturnType<typeof backend.write>>) => void;
    const held = new Promise<Awaited<ReturnType<typeof backend.write>>>((resolve) => {
      resolveWrite = resolve;
    });
    const write = vi.spyOn(backend, "write").mockReturnValue(held);
    let decision!: Promise<NotebookCloseApproval | null>;
    act(() => {
      decision = handle.current!.confirmClose();
    });
    fireEvent.click(await screen.findByRole("button", { name: "Save changes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save notebook" }));
    await waitFor(() => expect(write).toHaveBeenCalledOnce());
    const captured = structuredClone(current.workspace);
    const resultId = crypto.randomUUID();
    current.workspace.results.push({
      id: resultId,
      sql: "SELECT 1",
      bindings: [],
      referencedSourceIds: [],
      columns: [],
      rowCount: 1,
      capturedAt: "2026-12-08T00:00:00Z",
      snapshot: null,
    });
    current.workspace.state.sql[0].lastResultId = resultId;
    view.rerender(<NotebookControls {...props} managed revision={2} controlHandle={handle} />);
    await act(async () => {
      resolveWrite({
        revision: 1,
        workspace: captured,
        target: {
          path: "C:/notebooks/A.dvnb",
          fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
        },
      });
    });
    expect(await decision).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("changed while saving");
    expect(screen.getByLabelText("Notebook status")).toHaveTextContent("Unsaved changes");
    expect(current.workspace.state.sql[0].lastResultId).toBe(resultId);
  });
  it("invalidates a clean close approval immediately when authored state changes before the next render", async () => {
    const { props, current } = setup();
    const handle: { current: NotebookControlHandle | null } = { current: null };
    render(<NotebookControls {...props} managed controlHandle={handle} />);
    const approval = await handle.current!.confirmClose();
    expect(approval).not.toBeNull();
    current.workspace.results.push({
      id: crypto.randomUUID(),
      sql: "SELECT 2",
      bindings: [],
      referencedSourceIds: [],
      columns: [],
      rowCount: 1,
      capturedAt: "2026-12-08T00:00:00Z",
      snapshot: null,
    });
    expect(handle.current!.validateClose(approval!)).toBe(false);
  });
  it.each(["html", "jupyter"] as const)(
    "exports multiple %s sheets in workspace order, keeps duplicate names and refuses zero selection",
    async (kind) => {
      const { props, current, backend } = setup();
      const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
      current.workspace.state.active.sheetId = ids[1];
      current.workspace.state.charts = ids.map((id, index) => ({
        id,
        name: index === 1 ? "Private middle" : "분석 repeated",
        cards: [
          {
            id: crypto.randomUUID(),
            title: `Chart ${index + 1}`,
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
      }));
      const renderCards = vi.fn(async () =>
        current.workspace.state.charts.flatMap((sheet) =>
          sheet.cards.map((card) => ({
            cardId: card.id,
            data: {
              totalRows: 1,
              validRows: 1,
              excludedRows: 0,
              filteredRows: 0,
              sampled: false,
              groupsTruncated: false,
              points: [[1, 2]] as [number, number][],
            },
            xLabel: "X",
            yLabel: "Y",
            sourceDescription: "Example",
            sql: null,
            capturedAt: "2026-12-08T00:00:00Z",
          })),
        ),
      );
      const capture = vi.spyOn(backend, "beginCapture"),
        jupyter = vi.spyOn(backend, "exportJupyter"),
        html = vi.spyOn(backend, "exportHtml");
      render(<NotebookControls {...props} renderCards={renderCards} />);
      fireEvent.click(screen.getByRole("button", { name: "Notebook" }));
      fireEvent.click(
        screen.getByRole("menuitem", {
          name: kind === "html" ? "Export sheet HTML" : "Export Jupyter notebook",
        }),
      );
      expect(
        screen.getByRole("checkbox", { name: "Export sheet 2: Private middle" }),
      ).toBeChecked();
      fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
      expect(screen.getByRole("button", { name: "Export analysis" })).toBeDisabled();
      expect(screen.getByRole("alert")).toHaveTextContent("Select at least one sheet");
      expect(capture).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("checkbox", { name: "Export sheet 3: 분석 repeated" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Export sheet 1: 분석 repeated" }));
      fireEvent.click(screen.getByRole("button", { name: "Export analysis" }));
      await screen.findByText("Analysis exported.");
      expect(renderCards).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        [ids[0], ids[2]],
        expect.any(String),
        expect.any(String),
        "current",
      );
      if (kind === "jupyter")
        expect(jupyter).toHaveBeenCalledWith(
          expect.objectContaining({
            options: expect.objectContaining({ sheetIds: [ids[0], ids[2]] }),
          }),
          expect.any(String),
        );
      else {
        expect(html).toHaveBeenCalledOnce();
        const payload = html.mock.calls[0][1];
        expect(payload).toContain("Chart 1");
        expect(payload).toContain("Chart 3");
        expect(payload).not.toContain("Private middle");
        expect(payload).not.toContain("Chart 2");
      }
    },
  );
  it("routes Ctrl+S only to the active retained control", async () => {
    const a = setup(),
      b = setup();
    const writeA = vi.spyOn(a.backend, "beginCapture"),
      writeB = vi.spyOn(b.backend, "beginCapture");
    render(
      <>
        <NotebookControls {...a.props} active={false} managed />
        <NotebookControls {...b.props} active managed />
      </>,
    );
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    expect(
      await screen.findByRole("dialog", { name: "Save notebook options" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save notebook" }));
    await waitFor(() => expect(writeB).toHaveBeenCalledOnce());
    expect(writeA).not.toHaveBeenCalled();
  });
  it("keeps a fresh open clean when actual zoom-cache hydration records the equivalent full view and derived domain", async () => {
    const { props, current, backend } = setup();
    const card = {
      id: crypto.randomUUID(),
      title: "Histogram",
      kind: "histogram" as const,
      binding: null,
      x: null,
      y: null,
      filter: null,
      options: {},
      width: null,
      height: 270,
      view: null as import("../chart-workspace/usePlotZoom").PlotView | null,
      plotDomain: undefined as [number, number, number, number] | undefined,
    };
    current.workspace.state.charts.push({
      id: crypto.randomUUID(),
      name: "Analysis",
      cards: [card],
    });
    vi.spyOn(backend, "pendingOpen").mockResolvedValue("C:/analysis.dvnb");
    vi.spyOn(backend, "open").mockResolvedValue({
      ...current,
      stageId: "stage",
      sources: [],
      results: [],
      diagnostics: [],
      target: {
        path: "C:/analysis.dvnb",
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    });
    const view = render(<NotebookControls {...props} />);
    await screen.findByText("Notebook opened. Saved SQL has not been executed.");
    view.rerender(<NotebookControls {...props} revision={1} />);
    expect(screen.getByLabelText("Notebook status")).not.toHaveTextContent("Unsaved changes");
    const rawBefore = JSON.stringify({ ...current.workspace, savedAt: "" });
    const chart = { dispatchAction: vi.fn() } as unknown as EChartsType;
    const cache: PlotZoomCache = new Map();
    const zoom = renderHook(() => usePlotZoom({ current: chart }, cache, card.id, "restored-view"));
    act(() => zoom.result.current.restore(chart));
    card.view = cache.get(card.id)!.current;
    card.plotDomain = [0, 100, 0, 20];
    expect(rawBefore).not.toBe(JSON.stringify({ ...current.workspace, savedAt: "" }));
    view.rerender(<NotebookControls {...props} revision={2} />);
    await waitFor(() =>
      expect(screen.getByLabelText("Notebook status")).not.toHaveTextContent("Unsaved changes"),
    );
    act(() => zoom.result.current.onNativeZoom({ dataZoomId: "chart-x", start: 10, end: 70 }));
    card.view = cache.get(card.id)!.current;
    view.rerender(<NotebookControls {...props} revision={3} />);
    await waitFor(() =>
      expect(screen.getByLabelText("Notebook status")).toHaveTextContent("Unsaved changes"),
    );
    act(() => zoom.result.current.reset());
    card.view = cache.get(card.id)!.current;
    view.rerender(<NotebookControls {...props} revision={4} />);
    await waitFor(() =>
      expect(screen.getByLabelText("Notebook status")).not.toHaveTextContent("Unsaved changes"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Notebook" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "New notebook" }));
    await waitFor(() => expect(props.reset).toHaveBeenCalledOnce());
    expect(
      screen.queryByRole("dialog", { name: "Unsaved notebook changes" }),
    ).not.toBeInTheDocument();
  });
  it("places source diagnostics in the reserved host instead of floating over document actions", async () => {
    const { props, backend, current } = setup();
    const host = render(<div data-testid="diagnostics-host" />).container
      .firstElementChild as HTMLElement;
    vi.spyOn(backend, "pendingOpen").mockResolvedValue("C:/analysis.dvnb");
    vi.spyOn(backend, "open").mockResolvedValue({
      ...current,
      stageId: "stage",
      sources: [],
      results: [],
      diagnostics: [
        { sourceId: "source", ownerId: null, code: "missing", message: "Source file is missing." },
      ],
      target: {
        path: "C:/analysis.dvnb",
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    });
    render(<NotebookControls {...props} diagnosticsHost={host} />);
    await screen.findByText("1 notebook source or result notices");
    expect(host.querySelector(".notebook-diagnostics")).not.toBeNull();
    expect(document.querySelector(".notebook-controls .notebook-diagnostics")).toBeNull();
    fireEvent.click(screen.getByText("1 notebook source or result notices"));
    expect(screen.getByRole("button", { name: "Locate file" })).toBeVisible();
  });
  it.each(["Export sheet HTML", "Export Jupyter notebook", "Save", "Notebook sources"])(
    "restores Notebook focus after cancelling the %s menu dialog",
    async (action) => {
      const { props, current } = setup();
      const sheetId = crypto.randomUUID();
      current.workspace.state.active.sheetId = sheetId;
      current.workspace.state.charts.push({
        id: sheetId,
        name: "Analysis",
        cards: [
          {
            id: crypto.randomUUID(),
            title: "Chart",
            kind: "histogram",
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
      });
      render(
        <StrictMode>
          <NotebookControls {...props} />
        </StrictMode>,
      );
      const trigger = screen.getByRole("button", { name: "Notebook" });
      trigger.focus();
      fireEvent.click(trigger);
      const item = screen.getByRole("menuitem", { name: action });
      item.focus();
      fireEvent.click(item);
      const dialog = await screen.findByRole("dialog");
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(trigger).toHaveFocus();
    },
  );
  it("keeps the committed notebook and its stage when restore preparation fails", async () => {
    const { props, backend, current } = setup();
    const opened = (stageId: string) => ({
      ...current,
      stageId,
      sources: [],
      results: [],
      diagnostics: [],
      target: {
        path: `C:/${stageId}.dvnb`,
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    });
    vi.spyOn(backend, "pendingOpen").mockResolvedValue("C:/old.dvnb");
    vi.spyOn(backend, "choosePath").mockResolvedValue("C:/new.dvnb");
    vi.spyOn(backend, "open")
      .mockResolvedValueOnce(opened("old-stage"))
      .mockResolvedValueOnce(opened("new-stage"));
    const applyOld = vi.fn(async () => {});
    const prepareRestore = vi
      .fn()
      .mockReturnValueOnce(applyOld)
      .mockImplementationOnce(() => {
        throw new Error("Invalid restore reference");
      });
    const commit = vi.spyOn(backend, "commitOpen"),
      release = vi.spyOn(backend, "releaseStage");
    render(<NotebookControls {...props} prepareRestore={prepareRestore} />);
    await screen.findByText("Notebook opened. Saved SQL has not been executed.");
    fireEvent.click(screen.getByRole("button", { name: "Notebook" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Open notebook" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid restore reference");
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith("old-stage");
    expect(applyOld).toHaveBeenCalledOnce();
    expect(props.restore).not.toHaveBeenCalled();
    expect(props.reset).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith("new-stage");
    expect(release).not.toHaveBeenCalledWith("old-stage");
    expect(screen.getByLabelText("Notebook status")).toHaveTextContent("old-stage.dvnb");
  });
  it("never applies prepared state when native commit fails", async () => {
    const { props, backend, current } = setup();
    vi.spyOn(backend, "choosePath").mockResolvedValue("C:/new.dvnb");
    vi.spyOn(backend, "open").mockResolvedValue({
      ...current,
      stageId: "new-stage",
      sources: [],
      results: [],
      diagnostics: [],
      target: {
        path: "C:/new.dvnb",
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    });
    const apply = vi.fn(async () => {}),
      prepareRestore = vi.fn(() => apply);
    vi.spyOn(backend, "commitOpen").mockRejectedValue(new Error("Commit refused"));
    const release = vi.spyOn(backend, "releaseStage");
    render(<NotebookControls {...props} prepareRestore={prepareRestore} />);
    fireEvent.click(screen.getByRole("button", { name: "Notebook" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Open notebook" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Commit refused");
    expect(prepareRestore).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
    expect(props.restore).not.toHaveBeenCalled();
    expect(props.reset).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith("new-stage");
  });
  it("provides English actions and saves through a capture lease before writing", async () => {
    const { props, backend } = setup();
    const begin = vi.spyOn(backend, "beginCapture"),
      write = vi.spyOn(backend, "write"),
      release = vi.spyOn(backend, "releaseCapture");
    render(
      <StrictMode>
        <NotebookControls {...props} />
      </StrictMode>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Notebook" }));
    expect(screen.getByRole("menuitem", { name: "New notebook" })).toBeVisible();
    fireEvent.click(screen.getByRole("menuitem", { name: "Save" }));
    expect(screen.getByRole("dialog", { name: "Save notebook options" })).toBeVisible();
    expect(
      screen.getByRole("checkbox", { name: "Include last successful SQL results" }),
    ).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Save notebook" }));
    await screen.findByText("Notebook saved.");
    expect(begin).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(begin.mock.invocationCallOrder[0]).toBeLessThan(write.mock.invocationCallOrder[0]);
    expect(write.mock.invocationCallOrder[0]).toBeLessThan(release.mock.invocationCallOrder[0]);
  });
  it("routes Ctrl+S from an editor to notebook save without modifying text", async () => {
    const { props } = setup();
    render(
      <>
        <textarea aria-label="SQL editor" defaultValue="SELECT 1;" />
        <NotebookControls {...props} />
      </>,
    );
    const editor = screen.getByRole("textbox", { name: "SQL editor" });
    editor.focus();
    fireEvent.keyDown(editor, { key: "s", ctrlKey: true });
    expect(screen.getByRole("dialog", { name: "Save notebook options" })).toBeVisible();
    expect(editor).toHaveValue("SELECT 1;");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
  it("leaves edits made during a save dirty and releases the lease on write failure", async () => {
    const { props, backend, current } = setup();
    let rejectWrite: ((error: Error) => void) | undefined;
    vi.spyOn(backend, "write").mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectWrite = reject;
        }),
    );
    const release = vi.spyOn(backend, "releaseCapture");
    const view = render(<NotebookControls {...props} />);
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Save notebook" }));
    await waitFor(() => expect(rejectWrite).toBeDefined());
    current.workspace.state.charts.push({
      id: crypto.randomUUID(),
      name: "Edited during save",
      cards: [],
    });
    view.rerender(<NotebookControls {...props} revision={1} />);
    await waitFor(() =>
      expect(screen.getByLabelText("Notebook status")).toHaveTextContent("Unsaved changes"),
    );
    rejectWrite!(new Error("Disk full"));
    await screen.findByRole("alert");
    expect(screen.getByRole("alert")).toHaveTextContent("Disk full");
    await waitFor(() => expect(release).toHaveBeenCalledOnce());
    expect(screen.getByLabelText("Notebook status")).toHaveTextContent("Unsaved changes");
  });
  it("preserves current work when unsaved New is cancelled", async () => {
    const { props, current } = setup();
    const view = render(<NotebookControls {...props} />);
    current.workspace.state.charts.push({ id: crypto.randomUUID(), name: "Analysis", cards: [] });
    view.rerender(<NotebookControls {...props} revision={1} />);
    fireEvent.click(screen.getByRole("button", { name: "Notebook" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "New notebook" }));
    expect(screen.getByRole("dialog", { name: "Unsaved notebook changes" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(props.reset).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Notebook status")).toHaveTextContent("Unsaved changes");
  });
  it("rejects a late open response after cancellation and disposes only its staged state", async () => {
    const { props, backend, current } = setup();
    vi.spyOn(backend, "choosePath").mockResolvedValue("C:/analysis.dvnb");
    let finishOpen: ((opened: import("./model").NotebookOpenResponse) => void) | undefined;
    vi.spyOn(backend, "open").mockImplementation(
      () =>
        new Promise((resolve) => {
          finishOpen = resolve;
        }),
    );
    const commit = vi.spyOn(backend, "commitOpen"),
      dispose = vi.spyOn(backend, "releaseStage");
    render(<NotebookControls {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Notebook" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Open notebook" }));
    await waitFor(() => expect(finishOpen).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    finishOpen!({
      ...current,
      stageId: "late-stage",
      sources: [],
      results: [],
      diagnostics: [],
      target: {
        path: "C:/analysis.dvnb",
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    });
    await waitFor(() => expect(dispose).toHaveBeenCalledWith("late-stage"));
    expect(commit).not.toHaveBeenCalled();
    expect(props.restore).not.toHaveBeenCalled();
    expect(screen.getByText("Operation cancelled.")).toBeVisible();
  });
  it("guards only the source with a new streaming selection before Locate can change it", async () => {
    const { props, backend, current } = setup();
    const source = {
      id: crypto.randomUUID(),
      fileId: crypto.randomUUID(),
      label: "sales.parquet",
      format: "parquet" as const,
      path: "C:/sales.parquet",
      columns: [],
      rowCount: 10,
      csv: null,
      fingerprint: null,
      entry: null,
    };
    current.workspace.sources.push(source);
    current.runtime.blocks.push({
      blockId: crypto.randomUUID(),
      columnIds: ["value"],
      fileSelection: {
        sourceId: source.id,
        selection: { rowStart: 0, rowEndExclusive: 10, columnIds: ["value"] },
      },
    });
    vi.spyOn(backend, "pendingOpen").mockResolvedValue("C:/analysis.dvnb");
    vi.spyOn(backend, "open").mockResolvedValue({
      ...current,
      stageId: "opened-stage",
      sources: [],
      results: [],
      diagnostics: [
        { sourceId: source.id, ownerId: null, code: "missing", message: "Source missing" },
      ],
      target: {
        path: "C:/analysis.dvnb",
        fingerprint: { bytes: "1", modifiedNs: null, sha256: "0".repeat(64) },
      },
    });
    const choose = vi.spyOn(backend, "choosePath"),
      relink = vi.spyOn(backend, "relink");
    render(<NotebookControls {...props} />);
    await waitFor(() => expect(props.restore).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByText("1 notebook source or result notices"));
    fireEvent.click(screen.getByRole("button", { name: "Locate file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Save and reopen the notebook");
    expect(choose).not.toHaveBeenCalled();
    expect(relink).not.toHaveBeenCalled();
  });
});
