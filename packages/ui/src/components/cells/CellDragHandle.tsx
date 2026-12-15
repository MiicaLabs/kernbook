import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import type { HTMLAttributes, Ref } from "react";
import { Button } from "../../primitives/button";

/** What the sortable list hands the handle so a drag can start from it and nowhere else. */
export type DragActivator = HTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> };

/**
 * The only part of a cell that starts a drag, so text selection, copy and paste and editing inside the cell
 * are never captured. Alt+ArrowUp / Alt+ArrowDown on the grip, or the two buttons, move the cell by one.
 */
export function CellDragHandle({
  index,
  count,
  onMove,
  activator,
}: {
  index: number;
  count: number;
  onMove: (delta: -1 | 1) => void;
  activator?: DragActivator;
}) {
  const { ref, ...dragProps } = activator ?? {};
  const label = `Reorder cell ${index + 1} of ${count}`;
  return (
    <div role="group" aria-label={`Cell ${index + 1} position`} className="group/handle flex items-center gap-0.5">
      <button
        {...dragProps}
        ref={ref}
        type="button"
        data-testid="cell-drag-handle"
        aria-label={label}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        title={`${label}. Drag, or press Alt+Up / Alt+Down`}
        onKeyDown={(e) => {
          if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            e.preventDefault();
            e.stopPropagation();
            onMove(e.key === "ArrowUp" ? -1 : 1);
            return;
          }
          dragProps.onKeyDown?.(e);
        }}
        className="inline-flex size-6 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-md text-on-surface-muted outline-none hover:bg-surface-hover hover:text-on-surface focus-visible:ring-2 focus-visible:ring-primary active:cursor-grabbing"
      >
        <GripVertical aria-hidden className="size-3.5" />
      </button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Move cell up"
        data-testid="cell-move-up"
        disabled={index === 0}
        onClick={() => onMove(-1)}
        className="opacity-0 focus-visible:opacity-100 group-hover/handle:opacity-100 group-focus-within/handle:opacity-100"
      >
        <ChevronUp className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Move cell down"
        data-testid="cell-move-down"
        disabled={index === count - 1}
        onClick={() => onMove(1)}
        className="opacity-0 focus-visible:opacity-100 group-hover/handle:opacity-100 group-focus-within/handle:opacity-100"
      >
        <ChevronDown className="size-3.5" />
      </Button>
    </div>
  );
}
