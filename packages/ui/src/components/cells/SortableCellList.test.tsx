// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SortableCellList } from "./SortableCellList";
import { moveItem } from "./reorder";

afterEach(cleanup);

const cells = [
  { id: "a", kind: "markdown", source: "# hi" },
  { id: "b", kind: "code", source: "1+1", pin: "shortcut" },
  { id: "c", kind: "code", source: "2+2", pin: "background" },
];

function show(onReorder = vi.fn()) {
  render(
    <SortableCellList ids={cells.map((c) => c.id)} onReorder={onReorder}>
      {(id, { handle }) => (
        <article data-testid={`cell-${id}`}>
          {handle}
          <p>text of {id}</p>
        </article>
      )}
    </SortableCellList>,
  );
  return onReorder;
}

describe("SortableCellList", () => {
  it("gives every cell, markdown and code, its own drag handle", () => {
    show();
    expect(screen.getAllByTestId("cell-drag-handle")).toHaveLength(3);
  });

  it("reorders with Alt+Arrow on the handle and announces it", () => {
    const onReorder = show();
    const handles = screen.getAllByTestId("cell-drag-handle");
    fireEvent.keyDown(handles[1], { key: "ArrowUp", altKey: true });
    expect(onReorder).toHaveBeenCalledWith(1, 0);
    expect(screen.getByTestId("cell-reorder-status").textContent).toBe("Cell 2 moved to position 1 of 3");
    expect(screen.getByTestId("cell-reorder-status").getAttribute("aria-live")).toBe("polite");
    fireEvent.keyDown(handles[1], { key: "ArrowDown", altKey: true });
    expect(onReorder).toHaveBeenLastCalledWith(1, 2);
  });

  it("does nothing at the ends and offers Move up/down buttons", () => {
    const onReorder = show();
    fireEvent.keyDown(screen.getAllByTestId("cell-drag-handle")[0], { key: "ArrowUp", altKey: true });
    expect(onReorder).not.toHaveBeenCalled();
    expect((screen.getAllByTestId("cell-move-up")[0] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getAllByTestId("cell-move-down")[0]);
    expect(onReorder).toHaveBeenCalledWith(0, 1);
  });

  it("leaves plain keys and cell text alone", () => {
    const onReorder = show();
    fireEvent.keyDown(screen.getAllByTestId("cell-drag-handle")[1], { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByText("text of b"), { key: "ArrowUp", altKey: true });
    fireEvent.pointerDown(screen.getByText("text of b"));
    expect(onReorder).not.toHaveBeenCalled();
  });
});

describe("moveItem", () => {
  it("moves a cell with its pin and every other field intact", () => {
    const next = moveItem(cells, 2, 0);
    expect(next.map((c) => c.id)).toEqual(["c", "a", "b"]);
    expect(next[0]).toBe(cells[2]);
    expect(next[0].pin).toBe("background");
    expect(next[2].pin).toBe("shortcut");
    expect(cells.map((c) => c.id)).toEqual(["a", "b", "c"]);
  });

  it("ignores out-of-range moves", () => {
    expect(moveItem(cells, 0, 5)).toEqual(cells);
  });
});
