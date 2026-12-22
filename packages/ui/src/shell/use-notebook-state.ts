import { useRef, useState } from "react";
import type { CachedCellOutput, NotebookDocument } from "../ports";

/** The one notebook held in memory: its document, its unsaved flag, its cached runs and the focused cell. */
export function useNotebookState() {
  const [doc, setDoc] = useState<NotebookDocument | null>(null);
  // Runs cached for the cells of the notebook just opened, by cell id.
  const [cachedOutputs, setCachedOutputs] = useState<Record<string, CachedCellOutput>>({});
  // Edits since the notebook was opened or saved.
  const [dirty, setDirty] = useState(false);
  // The code cell the user last focused: the Inspector shows what is relevant to its language.
  const [activeCellId, setActiveCellId] = useState("");
  // Long-lived callbacks read the latest notebook through a ref.
  const docRef = useRef(doc);
  docRef.current = doc;
  // Until a cell is focused, the first code cell counts as the active one.
  const activeCell = doc?.cells.find((c) => c.id === activeCellId) ?? doc?.cells.find((c) => c.kind === "code");
  const activeCellLanguage = activeCell?.kind === "code" ? activeCell.language : undefined;

  return {
    doc,
    setDoc,
    docRef,
    cachedOutputs,
    setCachedOutputs,
    dirty,
    setDirty,
    activeCellId,
    setActiveCellId,
    activeCellLanguage,
  };
}

export type NotebookState = ReturnType<typeof useNotebookState>;
