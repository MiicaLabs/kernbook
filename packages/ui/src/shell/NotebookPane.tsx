import { FindReplaceBar } from "../components/FindReplaceBar";
import type { LanguageId } from "../lib/language-status";
import type { CachedCellOutput, NotebookDocument } from "../ports";
import { NotebookView } from "../views/NotebookView";
import type { CellEditing } from "./use-cell-editing";

/** The open notebook with its find bar; it stays mounted behind other views so cell outputs survive navigation. */
export function NotebookPane({
  hidden,
  doc,
  trusted,
  cachedOutputs,
  fullWidth,
  findMode,
  onCloseFind,
  cells,
  onOpenEditorSettings,
  onMirror,
  onFocusCell,
  onRunEnd,
  registerRun,
  onSetUpRuntime,
}: {
  hidden: boolean;
  doc: NotebookDocument;
  trusted: boolean;
  cachedOutputs: Record<string, CachedCellOutput>;
  fullWidth: boolean;
  findMode: "find" | "replace" | null;
  onCloseFind: () => void;
  cells: CellEditing;
  onOpenEditorSettings: () => void;
  onMirror: () => void;
  onFocusCell: (id: string) => void;
  onRunEnd: (ok: boolean) => void;
  registerRun: (id: string, run: (() => Promise<boolean>) | null) => void;
  onSetUpRuntime: (id: LanguageId) => void;
}) {
  return (
    <div hidden={hidden}>
      {/* The find bar is pinned to the top of the scroll pane; the negative margins cancel main's padding so nothing shows above it. */}
      {findMode && (
        <div className="sticky -top-5 z-20 -mx-6 -mt-5 bg-surface px-6 pt-5 pb-4">
          <FindReplaceBar
            cells={doc.cells.map((c) => ({ id: c.id, source: c.source, readonly: c.kind === "code" && c.readonly }))}
            withReplace={findMode === "replace"}
            onReplace={(id, source) => cells.updateCell(id, { source })}
            onClose={onCloseFind}
          />
        </div>
      )}
      <NotebookView
        trusted={trusted}
        doc={doc}
        cachedOutputs={cachedOutputs}
        fullWidth={fullWidth}
        onUpdateCell={cells.updateCell}
        onInsertCell={cells.insertCell}
        onDeleteCell={cells.deleteCell}
        onReorder={cells.reorder}
        onChangePin={cells.changePin}
        onPasteCell={cells.pasteCell}
        onOpenEditorSettings={onOpenEditorSettings}
        onMirror={onMirror}
        onFocusCell={onFocusCell}
        onRunEnd={onRunEnd}
        registerRun={registerRun}
        onSetUpRuntime={onSetUpRuntime}
      />
    </div>
  );
}
