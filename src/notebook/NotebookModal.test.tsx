import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NotebookModal } from "./NotebookModal";

function NestedDialogs({ title }: { title: string }) {
  const [child, setChild] = useState(false);
  return (
    <>
      <button>Notebook</button>
      <NotebookModal title="Parent dialog">
        <button onClick={() => setChild(true)}>Open child</button>
        {child && (
          <NotebookModal title={title} onCancel={() => setChild(false)}>
            <button>Child action</button>
          </NotebookModal>
        )}
      </NotebookModal>
    </>
  );
}
describe("notebook modal focus ownership", () => {
  it("keeps actions outside long scrolling content while preserving trap, handlers and Cancel return focus", () => {
    const save = vi.fn();
    function LongDialog() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open notebook options</button>
          {open && (
            <NotebookModal title="Long notebook options" onCancel={() => setOpen(false)}>
              <label>
                First choice
                <input aria-label="First choice" />
              </label>
              {Array.from({ length: 40 }, (_, index) => (
                <p key={index}>
                  Explanation {index + 1}: included data and saved choices remain available for
                  review.
                </p>
              ))}
              <label>
                Last choice
                <input aria-label="Last choice" />
              </label>
              <footer>
                <button disabled>Unavailable action</button>
                <button onClick={save}>Save notebook</button>
                <button onClick={() => setOpen(false)}>Cancel</button>
              </footer>
            </NotebookModal>
          )}
        </>
      );
    }
    render(<LongDialog />);
    const opener = screen.getByRole("button", { name: "Open notebook options" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Long notebook options" });
    const body = dialog.querySelector<HTMLElement>(".notebook-modal-body")!;
    const footer = dialog.querySelector<HTMLElement>(".notebook-modal-actions > footer")!;
    expect(body).toContainElement(screen.getByRole("textbox", { name: "Last choice" }));
    expect(body).not.toContainElement(footer);
    expect(body).not.toContainElement(
      screen.getByRole("heading", { name: "Long notebook options" }),
    );
    const first = screen.getByRole("textbox", { name: "First choice" });
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(cancel, { key: "Tab" });
    expect(first).toHaveFocus();
    body.scrollTop = 1000;
    fireEvent.scroll(body);
    expect(footer).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save notebook" }));
    expect(save).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
  it("does not restore focus into a notebook that became hidden", () => {
    const view = render(
      <div>
        <div data-testid="owner">
          <button>Old opener</button>
        </div>
        <button>Current notebook</button>
      </div>,
    );
    const opener = screen.getByRole("button", { name: "Old opener" });
    opener.focus();
    view.rerender(
      <div>
        <div data-testid="owner">
          <button>Old opener</button>
        </div>
        <button>Current notebook</button>
        <NotebookModal title="Saved dialog">
          <button>Dialog action</button>
        </NotebookModal>
      </div>,
    );
    screen.getByTestId("owner").setAttribute("hidden", "");
    screen.getByRole("button", { name: "Current notebook" }).focus();
    view.rerender(
      <div>
        <div data-testid="owner" hidden>
          <button>Old opener</button>
        </div>
        <button>Current notebook</button>
      </div>,
    );
    expect(screen.getByRole("button", { name: "Current notebook" })).toHaveFocus();
  });
  it.each(["Source changed", "Review saved view"])(
    "returns %s to its connected parent opener",
    (title) => {
      render(<NestedDialogs title={title} />);
      const opener = screen.getByRole("button", { name: "Open child" });
      opener.focus();
      fireEvent.click(opener);
      expect(screen.getByRole("button", { name: "Child action" })).toHaveFocus();
      fireEvent.keyDown(screen.getByRole("dialog", { name: title }), { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: title })).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
      expect(screen.getByRole("button", { name: "Notebook" })).not.toHaveFocus();
    },
  );
});
