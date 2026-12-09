import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NotebookSidebar } from "./NotebookSidebar";

function viewport(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  fireEvent(window, new Event("resize"));
}
describe("Notebook sidebar interaction", () => {
  it("resizes with pointer, rolls back on Escape/cancel, resets, folds and retains analysis", () => {
    viewport(1440);
    const onNew = vi.fn(),
      onOpen = vi.fn();
    const view = render(
      <NotebookSidebar
        onNew={onNew}
        onOpen={onOpen}
        selectionVersion={0}
        analysis={<input aria-label="Analysis draft" defaultValue="retained" />}
      >
        <button>Book</button>
      </NotebookSidebar>,
    );
    const sidebar = screen.getByTestId("notebook-sidebar"),
      separator = screen.getByRole("separator");
    expect(sidebar).toHaveAttribute("data-layout", "docked");
    expect(separator).toHaveAttribute("aria-valuenow", "220");
    const pointer = (type: string, x: number) => {
      const event = new Event(type, { bubbles: true });
      Object.assign(event, { button: 0, pointerId: 1, clientX: x });
      fireEvent(separator, event);
    };
    pointer("pointerdown", 220);
    pointer("pointermove", 999);
    expect(separator).toHaveAttribute("aria-valuenow", "320");
    fireEvent.keyDown(separator, { key: "Escape" });
    expect(separator).toHaveAttribute("aria-valuenow", "220");
    pointer("pointerdown", 220);
    pointer("pointermove", 0);
    pointer("pointercancel", 0);
    expect(separator).toHaveAttribute("aria-valuenow", "220");
    fireEvent.keyDown(separator, { key: "Home" });
    expect(separator).toHaveAttribute("aria-valuenow", "160");
    fireEvent.keyDown(separator, { key: "End" });
    expect(separator).toHaveAttribute("aria-valuenow", "320");
    fireEvent.doubleClick(separator);
    expect(separator).toHaveAttribute("aria-valuenow", "220");
    fireEvent.click(screen.getByRole("button", { name: "Collapse notebook sidebar" }));
    expect(sidebar).toHaveAttribute("data-layout", "rail");
    expect(screen.getByLabelText("Analysis draft")).toHaveValue("retained");
    expect(onNew).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
    view.unmount();
    viewport(1024);
  });
  it("defaults narrow to rail, overlays expansion, isolates plain keys and preserves global shortcuts", () => {
    viewport(800);
    const globalKey = vi.fn();
    window.addEventListener("keydown", globalKey);
    const onNew = vi.fn(),
      onOpen = vi.fn();
    const content = (version: number) => (
      <NotebookSidebar
        onNew={onNew}
        onOpen={onOpen}
        selectionVersion={version}
        analysis={<div data-testid="analysis" />}
      >
        <button>Book</button>
      </NotebookSidebar>
    );
    const view = render(content(0));
    const sidebar = screen.getByTestId("notebook-sidebar");
    expect(sidebar).toHaveAttribute("data-layout", "rail");
    fireEvent.click(screen.getByRole("button", { name: "Expand notebook sidebar" }));
    expect(sidebar).toHaveAttribute("data-layout", "overlay");
    for (const key of ["ArrowUp", "ArrowDown", "Home", "End", "Delete", "Backspace"])
      fireEvent.keyDown(screen.getByText("Book"), { key });
    expect(globalKey).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByText("Book"), { key: "s", ctrlKey: true });
    expect(globalKey).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Collapse notebook sidebar overlay" }));
    expect(screen.getByRole("button", { name: "Expand notebook sidebar" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Expand notebook sidebar" }));
    view.rerender(content(1));
    expect(sidebar).toHaveAttribute("data-layout", "rail");
    fireEvent.click(screen.getByRole("button", { name: "New notebook" }));
    fireEvent.click(screen.getByRole("button", { name: "Open notebook" }));
    expect(onNew).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
    act(() => viewport(1440));
    expect(sidebar).toHaveAttribute("data-layout", "rail");
    window.removeEventListener("keydown", globalKey);
    view.unmount();
    viewport(1024);
  });
});
