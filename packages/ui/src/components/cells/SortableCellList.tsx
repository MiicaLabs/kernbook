import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { CellDragHandle } from "./CellDragHandle";

export interface SortableCellSlot {
  index: number;
  count: number;
  /** Render this in the cell header (the `dragHandle` slot of the cell components). */
  handle: ReactNode;
}

type DropLine = { id: string; edge: "before" | "after" } | null;

function Item({
  id,
  index,
  count,
  dropLine,
  onMove,
  children,
}: {
  id: string;
  index: number;
  count: number;
  dropLine: DropLine;
  onMove: (index: number, delta: -1 | 1) => void;
  children: (slot: SortableCellSlot) => ReactNode;
}) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      data-cell-id={id}
      style={{ transform: isDragging ? CSS.Translate.toString(transform) : undefined }}
      className={cn("relative", isDragging && "z-10 opacity-80 shadow-lg")}
    >
      {dropLine?.id === id && (
        <div
          aria-hidden
          data-testid="cell-drop-line"
          className={cn(
            "pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-primary",
            dropLine.edge === "before" ? "-top-1" : "-bottom-1",
          )}
        />
      )}
      {children({
        index,
        count,
        handle: (
          <CellDragHandle
            index={index}
            count={count}
            onMove={(delta) => onMove(index, delta)}
            activator={{ ...attributes, ...listeners, ref: setActivatorNodeRef }}
          />
        ),
      })}
    </div>
  );
}

/**
 * Cells that reorder by dragging their handle or with Alt+Arrow. The list reports `onReorder(from, to)` and
 * leaves the array to the caller (see `moveItem`), so cells keep every field they carry, pins included.
 * Every move is announced politely to screen readers.
 */
export function SortableCellList({
  ids,
  onReorder,
  children,
}: {
  ids: string[];
  onReorder: (fromIndex: number, toIndex: number) => void;
  children: (id: string, slot: SortableCellSlot) => ReactNode;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const [message, setMessage] = useState("");
  const [dropLine, setDropLine] = useState<DropLine>(null);
  const [focusId, setFocusId] = useState<string | null>(null);

  // A moved row is re-inserted into the DOM; put the focus back on its handle.
  useEffect(() => {
    if (!focusId) return;
    Array.from(document.querySelectorAll<HTMLElement>("[data-cell-id]"))
      .find((el) => el.dataset.cellId === focusId)
      ?.querySelector<HTMLElement>('[data-testid="cell-drag-handle"]')
      ?.focus();
    setFocusId(null);
  }, [focusId, ids]);

  const reorder = (from: number, to: number) => {
    onReorder(from, to);
    setMessage(`Cell ${from + 1} moved to position ${to + 1} of ${ids.length}`);
  };

  const move = (index: number, delta: -1 | 1) => {
    const to = index + delta;
    if (to < 0 || to >= ids.length) return;
    reorder(index, to);
    setFocusId(ids[index] ?? null);
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || over.id === active.id) return setDropLine(null);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    setDropLine({ id: String(over.id), edge: from > to ? "before" : "after" });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDropLine(null);
    if (!over || over.id === active.id) return;
    reorder(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={{
        announcements: {
          onDragStart: ({ active }: DragStartEvent) => void setMessage(`Picked up cell ${ids.indexOf(String(active.id)) + 1}`),
          onDragOver: () => undefined,
          onDragEnd: () => undefined,
          onDragCancel: () => undefined,
        },
      }}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDropLine(null)}
    >
      {/* Items shift only through the drop line, never by transform, so long cells never jump around. */}
      <SortableContext items={ids} strategy={() => null}>
        {ids.map((id, index) => (
          <Item key={id} id={id} index={index} count={ids.length} dropLine={dropLine} onMove={move}>
            {(slot) => children(id, slot)}
          </Item>
        ))}
      </SortableContext>
      <div role="status" aria-live="polite" aria-atomic className="sr-only" data-testid="cell-reorder-status">
        {message}
      </div>
    </DndContext>
  );
}
