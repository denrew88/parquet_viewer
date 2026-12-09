import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { notebookAnchorAvailable } from "./menuAnchor";

describe("Notebook popup and modal focus anchors", () => {
  it("allows only the selected visible rail tab and rejects hidden row controls", () => {
    const view = render(
      <div data-layout="rail">
        <div data-notebook-row="A">
          <button role="tab" aria-selected="true">
            Book A
          </button>
          <button>Options</button>
          <button>Close</button>
        </div>
      </div>,
    );
    const tab = screen.getByRole("tab");
    expect(notebookAnchorAvailable(tab)).toBe(true);
    expect(notebookAnchorAvailable(screen.getByText("Options"))).toBe(false);
    expect(notebookAnchorAvailable(screen.getByText("Close"))).toBe(false);
    tab.setAttribute("aria-selected", "false");
    expect(notebookAnchorAvailable(tab)).toBe(false);
    tab.setAttribute("aria-selected", "true");
    tab.setAttribute("disabled", "");
    expect(notebookAnchorAvailable(tab)).toBe(false);
    tab.removeAttribute("disabled");
    tab.parentElement!.style.display = "none";
    expect(notebookAnchorAvailable(tab)).toBe(false);
    tab.parentElement!.style.display = "";
    tab.parentElement!.setAttribute("inert", "");
    expect(notebookAnchorAvailable(tab)).toBe(false);
    tab.parentElement!.removeAttribute("inert");
    tab.parentElement!.setAttribute("hidden", "");
    expect(notebookAnchorAvailable(tab)).toBe(false);
    view.unmount();
    expect(notebookAnchorAvailable(tab)).toBe(false);
  });
});
