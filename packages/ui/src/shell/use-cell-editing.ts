import type { Dispatch, SetStateAction } from "react";
import { moveItem } from "../components/cells/reorder";
import type { Cell, NotebookDocument, PinMode } from "../ports";
import type { NewCellKind } from "../views/NotebookView";
import { newCell } from "./notebook-helpers";

/** Edits to the open notebook's cells and kernel; every edit marks the notebook unsaved. */
export function useCellEditing(
  setDoc: Dispatch<SetStateAction<NotebookDocument | null>>,
  setDirty: (dirty: boolean) => void,
) {
  const updateCells = (change: (cells: Cell[]) => Cell[]) => {
    setDoc((d) => (d ? { ...d, cells: change(d.cells) } : d));
    setDirty(true);
  };

  const updateCell = (id: string, patch: { source?: string; language?: string; readonly?: boolean }) =>
    updateCells((cells) =>
      cells.map((c) => {
        if (c.id !== id) return c;
        // A note has no language.
        return c.kind === "code" ? { ...c, ...patch } : { ...c, source: patch.source ?? c.source };
      }),
    );

  const insertCell = (afterIndex: number, kind: NewCellKind) => {
    const cell = newCell(kind);
    updateCells((cells) => [...cells.slice(0, afterIndex + 1), cell, ...cells.slice(afterIndex + 1)]);
    return cell.id;
  };

  // A pasted or duplicated cell gets a fresh id: ids identify cells for the session's outputs and runs.
  const pasteCell = (afterIndex: number, cell: Cell) => {
    const copy = { ...cell, id: crypto.randomUUID() };
    updateCells((cells) => [...cells.slice(0, afterIndex + 1), copy, ...cells.slice(afterIndex + 1)]);
    return copy.id;
  };

  const reorder = (from: number, to: number) => updateCells((cells) => moveItem(cells, from, to));

  const changePin = (id: string, pin: PinMode | null) =>
    updateCells((cells) => cells.map((c) => (c.kind === "code" && c.id === id ? { ...c, pin } : c)));

  const deleteCell = (id: string) => updateCells((cells) => cells.filter((c) => c.id !== id));

  const changeKernel = (name: string) => {
    setDoc((d) => d && { ...d, default_kernel: name });
    setDirty(true);
  };

  return { updateCell, insertCell, pasteCell, reorder, changePin, deleteCell, changeKernel };
}

export type CellEditing = ReturnType<typeof useCellEditing>;
