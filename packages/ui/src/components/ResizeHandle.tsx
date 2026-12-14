import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { Side } from "../lib/layout-store";

export const KEY_STEP = 16;

/**
 * The draggable edge between a sidebar and the editor. Dragging, the arrow keys (16 px) and a double click
 * report a new width through `onResize` / `onReset`; the caller keeps it inside the window.
 */
export function ResizeHandle({
  side,
  width,
  min,
  max,
  label,
  onResize,
  onReset,
}: {
  side: Side;
  width: number;
  min: number;
  max: number;
  label: string;
  onResize: (width: number) => void;
  onReset: () => void;
}) {
  // Moving the edge to the right widens the left sidebar and narrows the right one.
  const grow = side === "left" ? 1 : -1;
  const drag = useRef<{ x: number; width: number } | null>(null);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, width };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) onResize(drag.current.width + grow * (e.clientX - drag.current.x));
  };
  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    onResize(width + grow * (e.key === "ArrowRight" ? KEY_STEP : -KEY_STEP));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-testid={`resize-handle-${side}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className="relative z-10 -mx-0.5 w-1 shrink-0 cursor-col-resize touch-none bg-transparent outline-none transition-colors hover:bg-primary/40 focus-visible:bg-primary motion-reduce:transition-none"
    />
  );
}
