// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ResizeHandle } from "./ResizeHandle";

afterEach(cleanup);

// jsdom has no pointer capture.
beforeAll(() => {
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
});

const setup = (side: "left" | "right") => {
  const onResize = vi.fn();
  const onReset = vi.fn();
  render(
    <ResizeHandle side={side} width={300} min={180} max={480} label="Resize" onResize={onResize} onReset={onReset} />,
  );
  return { handle: screen.getByRole("separator"), onResize, onReset };
};

describe("ResizeHandle", () => {
  it("is a focusable vertical separator that reports its width", () => {
    const { handle } = setup("left");
    expect(handle.getAttribute("aria-orientation")).toBe("vertical");
    expect(handle.getAttribute("aria-valuenow")).toBe("300");
    expect(handle.getAttribute("aria-valuemin")).toBe("180");
    expect(handle.getAttribute("aria-valuemax")).toBe("480");
    expect(handle.tabIndex).toBe(0);
    expect(handle.dataset.testid).toBe("resize-handle-left");
  });

  it("moves 16 px per arrow key, in the direction the edge moves", () => {
    const left = setup("left");
    fireEvent.keyDown(left.handle, { key: "ArrowRight" });
    fireEvent.keyDown(left.handle, { key: "ArrowLeft" });
    expect(left.onResize.mock.calls).toEqual([[316], [284]]);
    cleanup();

    const right = setup("right");
    fireEvent.keyDown(right.handle, { key: "ArrowLeft" });
    fireEvent.keyDown(right.handle, { key: "ArrowRight" });
    expect(right.onResize.mock.calls).toEqual([[316], [284]]);
  });

  it("ignores other keys", () => {
    const { handle, onResize } = setup("left");
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(onResize).not.toHaveBeenCalled();
  });

  it("captures the pointer and follows the drag until release", () => {
    const { handle, onResize } = setup("left");
    fireEvent.pointerMove(handle, { clientX: 500, pointerId: 1 });
    expect(onResize).not.toHaveBeenCalled();
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 });
    expect(handle.setPointerCapture).toHaveBeenCalledWith(1);
    fireEvent.pointerMove(handle, { clientX: 140, pointerId: 1 });
    expect(onResize).toHaveBeenLastCalledWith(340);
    fireEvent.pointerUp(handle, { pointerId: 1 });
    expect(handle.releasePointerCapture).toHaveBeenCalledWith(1);
    fireEvent.pointerMove(handle, { clientX: 400, pointerId: 1 });
    expect(onResize).toHaveBeenCalledTimes(1);
  });

  it("widens the right sidebar when dragged to the left", () => {
    const { handle, onResize } = setup("right");
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 60, pointerId: 1 });
    expect(onResize).toHaveBeenLastCalledWith(340);
  });

  it("resets on double click", () => {
    const { handle, onReset } = setup("left");
    fireEvent.doubleClick(handle);
    expect(onReset).toHaveBeenCalledOnce();
  });
});
